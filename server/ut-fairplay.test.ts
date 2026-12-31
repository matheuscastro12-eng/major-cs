// Desistência combinada: o que a vitória por abandono deixa de dar, e quem vai para revisão.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildOnlineResult, FORFEIT_MIN_ROUNDS } from '../src/v3/engine/ut/pvp.ts';
import type { OnlineMatchResult, OnlineOpponent } from '../src/v3/engine/ut/protocol.ts';
import { applyOnlineResult, createUtState } from '../src/v3/engine/ut/utEngine.ts';
import { getDebutTrail } from '../src/v3/engine/ut/objectives.ts';
import { rivalsStreak } from '../src/v3/engine/ut/rivals.ts';
import type { LiveMatchState } from '../src/v3/types.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { bootstrapAuthoritativeClub, loadAuthoritativeClub, recordOnlineMatchResult } from './ut-club.ts';
import type { AuthoritativeClubSnapshot } from './ut-club.ts';
import { clubToUtState, utStateToClubPatch } from './ut-economy.ts';
import { judgeForfeit } from './ut-fairplay.ts';
import { Arena, ARENA_DEFAULTS } from './ut-arena.mjs';
import { Room, ROOM_DEFAULTS } from './ut-room.ts';

const LIMIT = 120_000, HOUR = 3_600_000, DAY = 24 * HOUR, T0 = Date.parse('2026-12-04T20:00:00Z');
const ANA = 'ana@fair.test', BIA = 'bia@fair.test', CAIO = 'caio@fair.test';
const migration = (name: string) => readFileSync(new URL(`../scripts/migrations/${name}.sql`, import.meta.url), 'utf8');

describe('julgamento de uma desistência', () => {
  const at = (ago: number, winner = 'a') => ({ winner, at: T0 - ago });
  it.each([
    ['cedo demais', 0, [], 'EARLY', []],
    ['no quinto round', FORFEIT_MIN_ROUNDS - 1, [], 'EARLY', []],
    ['com seis rounds', FORFEIT_MIN_ROUNDS, [], undefined, []],
    ['a segunda do par no mesmo dia', 12, [at(23 * HOUR)], 'REPEAT', []],
    ['a segunda do par dois dias depois', 12, [at(2 * DAY)], undefined, []],
    ['revezando quem ganha', 12, [at(3 * DAY, 'b')], 'REPEAT', ['SWAP']],
    ['revezando, mas há mais de uma semana', 12, [at(8 * DAY, 'b')], undefined, []],
    ['a terceira do par em duas semanas', 12, [at(4 * DAY + 5 * HOUR), at(9 * DAY + 9 * HOUR)], undefined, ['PAIR']],
    ['toda semana na mesma hora', 12, [at(8 * DAY + HOUR / 4), at(16 * DAY - HOUR / 4)], undefined, ['CLOCK']],
    ['três em horas diferentes, longe uma da outra', 12, [at(15 * DAY + 3 * HOUR), at(25 * DAY + 7 * HOUR)], undefined, []],
  ] as const)('%s', (_, rounds, past, voided, review) => {
    expect(judgeForfeit('a', rounds, T0, [...past])).toEqual({ ...(voided && { voided }), review });
  });

  it('no Draft a vitória vale sempre, e o par ainda vai para revisão', () => {
    const past = [at(HOUR), at(3 * DAY + 5 * HOUR, 'b'), at(9 * DAY + 9 * HOUR)];
    expect(judgeForfeit('a', 0, T0, past).voided).toBe('REPEAT');
    expect(judgeForfeit('a', 0, T0, past, true)).toEqual({ review: ['PAIR', 'SWAP'] });
  });
  it('desistência no Draft não anula vitória em Rivals, mas conta para a revisão', () => {
    const past = [{ ...at(HOUR), draft: true }, { ...at(3 * DAY + 5 * HOUR, 'b'), draft: true }];
    expect(judgeForfeit('a', 12, T0, past)).toEqual({ review: ['PAIR', 'SWAP'] });
  });

  it('a hora do dia dá a volta na meia-noite', () => {
    const midnight = Date.parse('2026-12-20T00:05:00Z');
    expect(judgeForfeit('a', 12, midnight, [{ winner: 'a', at: midnight - 8 * DAY - HOUR / 4 }, { winner: 'a', at: midnight - 15 * DAY }]).review).toEqual(['CLOCK']);
  });
});

describe('resultado que a sala monta', () => {
  const who: OnlineOpponent = { clubName: 'X', clubTag: 'X', elo: 1000, division: 'DIV_10', avgOverall: 78, chemistry: 20 };
  const view = (user: number, rival: number) => ({ userSide: 'TR', scoreTR: user, scoreCT: rival, mapId: 'de_mirage', highlights: [] }) as unknown as LiveMatchState;
  const end = (won: boolean, [you, them]: [number, number], ...rest: [boolean?, boolean?, ('rivals' | 'weekend' | 'draft')?]) => buildOnlineResult('m', view(you, them), won, who, who, true, ...rest);

  it('desistência cedo não rende a quem fica e custa a quem sai', () => {
    expect(end(true, [3, 2])).toMatchObject({ voided: 'EARLY', eloDelta: 0, points: 0 });
    const left = end(false, [2, 3]);
    expect(left).toMatchObject({ eloDelta: -16, points: -12, coins: 0 });
    expect(left.voided).toBeUndefined();
    expect(end(true, [3, 2], false, false, 'weekend').voided).toBe('EARLY');
  });
  it('a partir de seis rounds a vitória vale, e o Draft segue como era', () => {
    expect(end(true, [4, 2])).toMatchObject({ eloDelta: 16, points: 30 });
    expect(end(true, [4, 2]).voided).toBeUndefined();
    expect(end(true, [0, 0], false, false, 'draft').voided).toBeUndefined();
  });
  it('amistoso continua sem valer nada, com ou sem desistência', () => {
    const friendly = end(true, [0, 0], false, true);
    expect(friendly).toMatchObject({ friendly: true, ranked: false, eloDelta: 0, points: 0, coins: 0 });
    expect(friendly.voided).toBeUndefined();
  });
});

describe('gravação no banco', () => {
  let db: PGlite, close: () => Promise<void>, sql: RateSql, n = 0;
  beforeAll(async () => {
    ({ db, close } = await openDb());
    sql = neon('postgresql://u:p@fake-neon.test/db') as unknown as RateSql;
    for (const name of ['2026-12-27-ut-online', '2026-12-28-ut-authoritative', '2026-12-28-ut-progression']) await db.exec(migration(name));
  }, LIMIT);
  afterAll(() => close());
  beforeEach(async () => {
    await db.exec('TRUNCATE rtm_ult_clubs, rtm_ult_matches');
    for (const [email, tag] of [[ANA, 'ANA'], [BIA, 'BIA'], [CAIO, 'CAI']]) await bootstrapAuthoritativeClub(sql, email, { clubName: `Clube ${tag}`, clubTag: tag });
  }, LIMIT);

  type Mode = 'rivals' | 'weekend' | 'draft' | 'friendly';
  const club = async (email: string) => (await loadAuthoritativeClub(sql, email))!;
  const play = (winner: string, loser: string, now: number, { score = [8, 4], mode = 'rivals', forfeit = true, id = `m${++n}` }: { score?: [number, number]; mode?: Mode; forfeit?: boolean; id?: string } = {}) =>
    recordOnlineMatchResult(sql, {
      matchId: id, mode, roomCode: 'ABCDEF', mapId: 'de_mirage', now, forfeit,
      seats: [
        { email: winner, score: score[0], won: true, eloDelta: 16, coins: 1000, points: 30 },
        { email: loser, score: score[1], won: false, eloDelta: -16, coins: 0, points: -12 },
      ],
    });
  /** Tudo o que uma vitória anulada não pode mexer. */
  const progress = ({ elo, rivalsPoints, rivalsStreak: streak, weekendState, weeklyTargets, progressionState, economyState, ownedCards }: AuthoritativeClubSnapshot) =>
    ({ elo, rivalsPoints, streak, weekendState, weeklyTargets, progressionState, pass: economyState.seasonPass, ownedCards });

  it('cedo demais: quem ficou só leva as moedas, quem saiu perde ELO', async () => {
    const before = await club(ANA), lost = await club(BIA);
    const [won] = await play(ANA, BIA, T0, { score: [2, 1] });
    expect(won).toMatchObject({ voided: 'EARLY', coinsAwarded: 1000, elo: before.elo });
    const after = await club(ANA);
    expect(progress(after)).toEqual(progress(before));
    expect(after.coins).toBe(before.coins + 1000);
    expect((await club(BIA)).elo).toBe(lost.elo - 16);
  }, LIMIT);

  it('uma queda com o jogo andado vale a vitória e não marca ninguém', async () => {
    const before = await club(ANA);
    const [won] = await play(ANA, BIA, T0);
    expect(won).toMatchObject({ elo: before.elo + 16, rivalsPoints: before.rivalsPoints + 30 });
    expect(won!.voided).toBeUndefined();
    expect([(await club(ANA)).economyState.review, (await club(BIA)).economyState.review]).toEqual([undefined, undefined]);
  }, LIMIT);

  it('a segunda do par em 24 h não paga nada, e o reenvio também não', async () => {
    await play(ANA, BIA, T0);
    const before = await club(ANA), lost = await club(BIA);
    const [won] = await play(ANA, BIA, T0 + 5 * HOUR, { id: 'segunda' });
    expect(won).toMatchObject({ voided: 'REPEAT', coinsAwarded: 0 });
    expect(await play(ANA, BIA, T0 + 5 * HOUR, { id: 'segunda' })).toEqual([null, null]);
    const after = await club(ANA);
    expect([progress(after), after.coins]).toEqual([progress(before), before.coins]);
    expect((await club(BIA)).elo).toBe(lost.elo - 16);
    const [row] = await sql`SELECT elo_delta_a, points_a, coins_a, elo_delta_b, points_b FROM rtm_ult_matches WHERE match_id = 'segunda'`;
    expect(row).toMatchObject({ elo_delta_a: 0, points_a: 0, coins_a: 0, elo_delta_b: -16, points_b: -12 });
  }, LIMIT);

  it('revezar quem ganha anula e marca as duas contas, sem tirar nada delas', async () => {
    await play(ANA, BIA, T0);
    const before = await club(BIA);
    const [won] = await play(BIA, ANA, T0 + 3 * DAY, { id: 'troca' });
    expect(won).toMatchObject({ voided: 'REPEAT', elo: before.elo, coins: before.coins });
    for (const email of [ANA, BIA]) expect((await club(email)).economyState.review).toEqual({ reasons: ['SWAP'], firstAt: T0 + 3 * DAY, lastAt: T0 + 3 * DAY, matches: ['troca'] });
  }, LIMIT);

  it('a repetição marca o par, a marca se acumula e sobrevive às ações da economia', async () => {
    for (let i = 0; i < 3; i++) await play(ANA, BIA, T0 + i * 2 * DAY, { id: `serie-${i}` });
    const marked = await club(ANA);
    expect(marked.economyState.review).toMatchObject({ reasons: ['PAIR', 'CLOCK'], matches: ['serie-2'] });
    const patch = utStateToClubPatch(clubToUtState(marked, T0), marked);
    expect(patch.economyState!.review).toEqual(marked.economyState.review);
    await play(BIA, ANA, T0 + 5 * DAY, { id: 'serie-3' });
    expect((await club(ANA)).economyState.review).toMatchObject({ reasons: ['PAIR', 'CLOCK', 'SWAP'], firstAt: T0 + 4 * DAY, matches: ['serie-2', 'serie-3'] });
  }, LIMIT);

  it('rival diferente e partida jogada até o fim não contam como repetição', async () => {
    await play(ANA, BIA, T0, { forfeit: false, score: [13, 5] });
    await play(ANA, CAIO, T0 + HOUR);
    const [won] = await play(ANA, BIA, T0 + 2 * HOUR);
    expect(won!.voided).toBeUndefined();
    const [full] = await play(ANA, BIA, T0 + 3 * HOUR, { forfeit: false, score: [13, 9] });
    expect(full!.voided).toBeUndefined();
  }, LIMIT);

  it('no Weekend Major a vitória anulada não conta nem gasta partida; a derrota de quem saiu conta', async () => {
    const [won] = await play(ANA, BIA, T0, { mode: 'weekend', score: [0, 0] });
    expect(won!.voided).toBe('EARLY');
    expect((await club(ANA)).weekendState).toBeNull();
    expect((await club(BIA)).weekendState).toMatchObject({ wins: 0, losses: 1, played: 1 });
    await play(ANA, CAIO, T0 + HOUR, { mode: 'weekend' });
    expect((await club(ANA)).weekendState).toMatchObject({ wins: 1, played: 1 });
  }, LIMIT);

  /** O que quem sai deixa de ganhar. */
  const earned = ({ weeklyTargets, progressionState: p, economyState, ownedCards }: AuthoritativeClubSnapshot) =>
    ({ weeklyTargets, daily: p?.dailyProgress?.matches ?? 0, rivalsPlayed: p?.rivalsPlayed ?? 0, xp: economyState.seasonPass?.xp ?? 0, ownedCards });

  it.each([['cedo', [0, 0]], ['com o jogo andado', [12, 9]]] as const)('quem sai %s não ganha passe nem missão, e perde como antes', async (_, score) => {
    const before = await club(BIA);
    const [won, lost] = await play(ANA, BIA, T0, { score: [...score] });
    const after = await club(BIA);
    expect(earned(after)).toEqual(earned(before));
    expect(lost).toMatchObject({ passXpAwarded: 0, elo: before.elo - 16, rivalsStreak: 0 });
    expect(after.elo).toBe(before.elo - 16);
    // Quem ficou recebe o que a vitória vale; a cedo demais já não valia.
    if (score[0]) expect(won!.passXpAwarded).toBeGreaterThan(0);
  }, LIMIT);

  it('quem perde jogando até o fim continua somando passe, missões e semana', async () => {
    const before = await club(BIA);
    const [, lost] = await play(ANA, BIA, T0, { forfeit: false, score: [13, 9] });
    const after = earned(await club(BIA));
    expect(lost!.passXpAwarded).toBeGreaterThan(0);
    expect(after).toMatchObject({ daily: earned(before).daily + 1, rivalsPlayed: earned(before).rivalsPlayed + 1, weeklyTargets: { matches: 1, wins: 0 } });
    expect(after.xp).toBeGreaterThan(earned(before).xp);
  }, LIMIT);

  describe('UT Draft', () => {
    const enter = (email: string) => sql`UPDATE rtm_ult_clubs SET draft_state = ${JSON.stringify({ active: true, round: 1, wins: 1, losses: 0, squad: [], claimed: false })}::jsonb WHERE email = ${email}`;

    it('abandonado no veto, e de novo pelo mesmo rival, quem ficou recebe tudo; quem saiu encerra a campanha sem passe', async () => {
      await enter(ANA);
      for (let i = 0; i < 2; i++) {
        await enter(BIA);
        const before = await club(ANA), quitter = await club(BIA);
        const [won, lost] = await play(ANA, BIA, T0 + i * HOUR, { mode: 'draft', score: [0, 0], id: `draft-${i}` });
        expect(won!.voided).toBeUndefined();
        expect(won).toMatchObject({ coinsAwarded: 1000, draftState: { active: true, wins: 2 + i, round: 2 + i, losses: 0 } });
        expect(won!.passXpAwarded).toBeGreaterThan(0);
        expect(earned(await club(ANA)).daily).toBe(earned(before).daily + 1);
        expect(lost).toMatchObject({ passXpAwarded: 0, draftState: { active: false, wins: 1, losses: 1 } });
        expect(earned(await club(BIA))).toEqual(earned(quitter));
      }
    }, LIMIT);

    it('o par que reveza no Draft vai para revisão, e a vitória dele em Rivals continua valendo', async () => {
      for (const [w, l, at] of [[ANA, BIA, 0], [BIA, ANA, DAY]] as const) {
        await enter(w); await enter(l);
        expect((await play(w, l, T0 + at, { mode: 'draft', id: `rev-${at}` }))[0]!.voided).toBeUndefined();
      }
      for (const email of [ANA, BIA]) expect((await club(email)).economyState.review).toMatchObject({ reasons: ['SWAP'], matches: [`rev-${DAY}`] });
      expect((await play(ANA, BIA, T0 + DAY + 3 * HOUR))[0]!.voided).toBeUndefined();
    }, LIMIT);
  });

  it('amistoso não grava, não paga e não entra na conta de repetição', async () => {
    expect(await play(ANA, BIA, T0, { mode: 'friendly' })).toEqual([null, null]);
    expect((await play(ANA, BIA, T0 + HOUR))[0]!.voided).toBeUndefined();
  }, LIMIT);
});

describe('Arena antiga (ut-match-server)', () => {
  /** Uma Arena com as duas contas, o relógio na mão e, com `dir`, o disco. */
  const arenaWith = (dir: string | null = null) => {
    let now = T0;
    const arena = new Arena({ ...ARENA_DEFAULTS, dataDir: dir }, () => now);
    const signUp = (seed: number) => {
      const { clubName, clubTag, elo, division, activeSquad } = createUtState({ clubName: `C${seed}`, clubTag: `C${seed}`, seed });
      return arena.register({ club: { clubName, clubTag, elo, division, squad: Object.values(activeSquad) as string[] } }).profile.id;
    };
    return { arena, join: signUp, go: (ms: number) => { now = T0 + ms; } };
  };

  it('repetição, revezamento e revisão valem com a mesma regra do ut-online', () => {
    const { arena, join, go } = arenaWith(), [a, b, c] = [join(1), join(2), join(3)];
    expect(arena.judgeLive(a, b, 12, 'm1')).toBeUndefined();
    go(HOUR);
    expect(arena.judgeLive(a, c, 12, 'm2')).toBeUndefined();
    expect(arena.judgeLive(a, b, 12, 'm3')).toBe('REPEAT');
    go(3 * DAY + 5 * HOUR);
    expect(arena.judgeLive(a, b, 2, 'm4')).toBe('EARLY');
    go(5 * DAY + 10 * HOUR);
    expect(arena.judgeLive(b, a, 12, 'm5')).toBe('REPEAT');
    for (const id of [a, b]) expect(arena.store.get(id)!.review).toMatchObject({ reasons: ['PAIR', 'SWAP'], matches: ['m4', 'm5'] });
    expect(arena.store.get(c)!.review).toBeUndefined();
    // A marca é para uma pessoa olhar no servidor: não vai para o navegador.
    expect(arena.profile(arena.store.get(a)!)).not.toHaveProperty('review');
    expect(arena.profile(arena.store.get(a)!)).not.toHaveProperty('forfeits');
  });

  it('o histórico e a marca sobrevivem ao reinício, e conta gravada antes da regra continua abrindo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ut-fair-'));
    try {
      const first = arenaWith(dir), [a, b] = [first.join(1), first.join(2)];
      await first.arena.close();
      const second = arenaWith(dir);
      expect(second.arena.store.get(a)!.forfeits).toBeUndefined();
      second.arena.judgeLive(a, b, 12, 'm1');
      second.go(HOUR);
      second.arena.judgeLive(b, a, 12, 'm2');
      await second.arena.close();
      const third = arenaWith(dir);
      third.go(2 * HOUR);
      expect(third.arena.store.get(b)!.review).toMatchObject({ reasons: ['SWAP'], matches: ['m2'] });
      expect(third.arena.judgeLive(a, b, 12, 'm3')).toBe('REPEAT');
      await third.arena.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('na sala, a repetição zera o prêmio de quem ficou, e quem saiu perde ELO', () => {
    const { arena, join, go } = arenaWith(), [a, b] = [join(1), join(2)];
    const end = () => {
      const room = new Room('ABCDEF', ROOM_DEFAULTS, () => {}, arena);
      for (const id of [a, b]) {
        const account = arena.store.get(id)!;
        room.addSeat(null, arena.liveClub(account, account)!, false);
      }
      room.start();
      const quitter = room.seats.find((s) => s.accountId === b)!;
      room.leave(quitter);
      return { won: room.rival(quitter).result!, lost: quitter.result! };
    };
    expect(end()).toMatchObject({ won: { voided: 'EARLY', eloDelta: 0, account: { elo: 1000, ranked: false } }, lost: { eloDelta: -16, account: { elo: 984, ranked: true } } });
    go(HOUR);
    const again = end();
    expect(again).toMatchObject({ won: { voided: 'REPEAT', eloDelta: 0, points: 0, coins: 0, account: { elo: 1000 } }, lost: { account: { ranked: true } } });
    expect(again.lost.account!.elo).toBeLessThan(984);
    expect(arena.store.get(a)!.rivals).toEqual({ wins: 0, losses: 0 });
  });
});

describe('no navegador', () => {
  const result = (over: Partial<OnlineMatchResult>): OnlineMatchResult => ({
    matchId: 'v1', won: true, forfeit: true, voided: 'EARLY', mapId: 'de_mirage', scoreYou: 2, scoreOpponent: 1, eloDelta: 0, coins: 580, points: 0,
    opponent: { clubName: 'Rival', clubTag: 'RIV', elo: 1000, division: 'DIV_10', avgOverall: 78, chemistry: 20 }, summary: null, highlights: [], ranked: true, queueMode: 'rivals', ...over,
  });
  it.each(['rivals', 'weekend'] as const)('em %s a vitória anulada só entra no histórico, com as moedas', (queueMode) => {
    const s = createUtState({ clubName: 'P1', clubTag: 'P1', seed: 1 });
    const { state } = applyOnlineResult(s, result({ queueMode }), T0);
    expect({ ...state, history: s.history, utCoins: s.utCoins }).toEqual(s);
    expect(state.utCoins).toBe(s.utCoins + 580);
    expect(state.history[0]).toMatchObject({ id: 'v1', voided: true, points: 0, eloDelta: 0 });
    expect(rivalsStreak(state).current).toBe(0);
    expect(applyOnlineResult(state, result({ queueMode }), T0).ok).toBe(false);
  });
  it('sair da partida não conta como ter jogado Rivals na trilha de estreia; perder jogando conta', () => {
    const s = createUtState({ clubName: 'P1', clubTag: 'P1', seed: 1 });
    const step = (over: Partial<OnlineMatchResult>) => getDebutTrail(applyOnlineResult(s, result({ voided: undefined, won: false, eloDelta: -16, points: -12, coins: 0, ...over }), T0).state).steps.find((x) => x.id === 'first-rivals')!.done;
    expect(step({})).toBe(false);
    expect(step({ forfeit: false })).toBe(true);
  });
});
