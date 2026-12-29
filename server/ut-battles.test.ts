// Squad Battles no servidor: simulação rápida, sessão da partida assistida e rotação publicada, contra o Postgres em memória.
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { playMs } from '../src/v3/engine/minigames/matchMinigames.ts';
import { ENGINE_REV } from '../src/v3/engine/proof.ts';
import { SUSPICION_LIMIT } from '../src/v3/engine/ut/battleAudit.ts';
import { hydrateUtStateFromServer } from '../src/v3/engine/ut/clubSync.ts';
import { cardFromId } from '../src/v3/engine/ut/cards.ts';
import { UT_SPECIAL_COACHES } from '../src/v3/engine/ut/chemistry.ts';
import { FEATURED_SQUADS, featuredPay, featuredPoints, getFeaturedSquads } from '../src/v3/engine/ut/featuredBattles.ts';
import { totwBattle, weekOf } from '../src/v3/engine/ut/totw.ts';
import { createUtState, finishUtMatch, squadBattleCoins } from '../src/v3/engine/ut/utEngine.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import type { LiveMatchState } from '../src/v3/types.ts';
import { SB_DAILY_CAP, SB_OPEN_CAP, SB_SESSION_MS } from './ut-battles.ts';
import { bootstrapAuthoritativeClub, loadAuthoritativeClub, quickSellAuthoritativeCards, updateAuthoritativeLineup } from './ut-club.ts';
import type { AuthoritativeClubSnapshot } from './ut-club.ts';
import { executeAuthoritativeEconomyAction, publishBattles } from './ut-economy.ts';
import type { EconomyActionResult } from './ut-economy.ts';
import { claimOf, playWatched } from './watched.testkit.ts';

const LIMIT = 120_000, NOW = Date.UTC(2026, 11, 25, 18), DAY = 86_400_000, email = 'sb@rtm.test';
let db: PGlite, close: () => Promise<void>, sql: RateSql, club: AuthoritativeClubSnapshot;

beforeAll(async () => {
  ({ db, close } = await openDb());
  sql = neon('postgresql://u:p@fake-neon.test/db') as unknown as RateSql;
  for (const name of ['2026-12-27-ut-online', '2026-12-28-ut-authoritative', '2026-12-28-ut-progression']) {
    await db.exec(readFileSync(new URL(`../scripts/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
}, LIMIT);
afterAll(() => close());
beforeEach(async () => {
  await db.exec('TRUNCATE rtm_ult_clubs');
  club = await publishBattles(sql, await bootstrapAuthoritativeClub(sql, email, { clubName: 'SB FC', clubTag: 'SBF', coins: 10_000 }), NOW);
});

const act = (action: string, payload: Record<string, unknown> = {}, at = NOW) => executeAuthoritativeEconomyAction(sql, email, action, payload, at);
const load = async () => (await loadAuthoritativeClub(sql, email))!;
const featuredIds = () => club.economyState.featuredBattles!.squadIds;
const quick = (battleId: string, requestId: string = randomUUID(), extra: Record<string, unknown> = {}, at = NOW) =>
  act('sb-quick-match', { battleId, difficulty: 'AMADOR', mapId: 'de_ancient', isFeatured: true, requestId, ...extra }, at);
const code = (r: EconomyActionResult) => (r.ok ? 'OK' : r.code);
const setEconomy = (key: string, value: unknown) => sql`UPDATE rtm_ult_clubs SET economy_state = jsonb_set(economy_state, ${`{${key}}`}::text[], ${JSON.stringify(value)}::jsonb)`;
const FEATURED = { isFeatured: true, difficulty: 'ELITE' };
/** Abre a sessão e devolve a partida como ela chega ao navegador. */
async function watch(ref: Record<string, unknown>, at = NOW): Promise<LiveMatchState> {
  const opened = await act('sb-start-match', { mapId: 'de_nuke', engine: ENGINE_REV, ...ref }, at);
  if (!opened.ok) throw new Error(opened.message);
  return JSON.parse(JSON.stringify(opened.match)) as LiveMatchState;
}
/** Manda a partida, e repete enquanto o servidor confere. */
async function send(payload: Record<string, unknown>, at = NOW + 60_000): Promise<EconomyActionResult & { parts: number }> {
  for (let parts = 1; ; parts++) {
    const res = await act('sb-record-match', payload, at);
    if (!res.ok || !res.checking) return { ...res, parts };
  }
}
const won = (r: EconomyActionResult) => r.ok && r.battle!.record.result === 'V';

describe('adversários publicados pelo servidor', () => {
  it('a tela mostra os mesmos que o servidor aceita, seja qual for a semente do navegador', async () => {
    for (const seed of [1, 2, 3]) {
      const local = createUtState({ clubName: 'Local', clubTag: 'LCL', seed }), shown = hydrateUtStateFromServer(local, club);
      expect(getFeaturedSquads(shown, NOW).map((f) => f.id)).toEqual(featuredIds());
      expect(shown.squadBattles).toEqual(club.economyState.squadBattles);
    }
    // Publicar de novo não troca nem grava nada.
    expect((await publishBattles(sql, club, NOW)).version).toBe(club.version);
  }, LIMIT);

  it('trocar os adversários calibrados passa pelo servidor', async () => {
    const res = await act('sb-refresh-battles');
    expect(res.ok && res.club.economyState.battleRotation).toBe(club.economyState.battleRotation! + 1);
    expect(code(await quick(club.economyState.squadBattles![0].id, undefined, { isFeatured: false }))).toBe('BAD_BATTLE');
  }, LIMIT);

  it('semana nova: o prêmio esquecido é pago uma vez, por qualquer ação', async () => {
    const [battleId] = featuredIds();
    await send({ battleId, ...claimOf(playWatched(await watch({ battleId, isFeatured: true, difficulty: 'MAJOR' }))) });
    const before = await load(), monday = NOW + 7 * DAY;
    await act('sb-refresh-battles', {}, monday);
    const after = await load();
    expect(after.coins).toBeGreaterThan(before.coins);
    expect(after.economyState.featuredBattles).toMatchObject({ week: weekOf(monday), points: 0 });
    await act('sb-refresh-battles', {}, monday + 1000);
    expect((await load()).coins).toBe(after.coins);
  }, LIMIT);
});

describe('simulação rápida', () => {
  it('uma chamada joga, paga e grava; repetir o pedido devolve o mesmo resultado sem pagar de novo', async () => {
    const [battleId] = featuredIds(), requestId = randomUUID();
    const first = await quick(battleId, requestId);
    if (!first.ok) throw new Error(first.message);
    const { record, lines } = first.battle!, saved = await load();
    expect(saved).toEqual(first.club);
    expect(Math.max(record.scoreUser, record.scoreOpponent)).toBeGreaterThanOrEqual(13);
    expect(record.coins).toBe(record.result === 'V' ? featuredPay(1).coins : 500);
    expect(saved.coins).toBe(club.coins + record.coins);
    expect(saved.economyState.featuredBattles).toMatchObject({
      points: featuredPoints(record.result === 'V', record.scoreUser, record.scoreOpponent, 1), played: { [battleId]: { won: record.result === 'V' } },
    });
    expect(lines.map((l) => l.cardId).sort()).toEqual([...club.activeSquad].sort());
    expect(saved.progressionState.battlesPlayed).toBe(1);
    expect(Object.keys(saved.economyState.pairGames ?? {})).toHaveLength(10);

    // Outra ação no meio não pode apagar o recibo.
    await act('sb-set-difficulty', { battleId: null, difficulty: 'PRO' });
    const now = await load(), again = await quick(battleId, requestId);
    expect(again.ok && again.battle).toEqual(first.battle);
    expect(await load()).toEqual(now);
    expect(code(await quick(battleId))).toBe('ALREADY_PLAYED');
  }, LIMIT);

  it('o mesmo pedido em paralelo paga uma vez, e dois pedidos diferentes ao mesmo tempo também', async () => {
    const [one, two] = featuredIds(), requestId = randomUUID();
    const twins = await Promise.all([quick(one, requestId), quick(one, requestId), quick(one, requestId)]);
    expect(twins.map(code)).toEqual(['OK', 'OK', 'OK']);
    const scores = twins.map((r) => (r.ok ? r.battle!.record : null));
    expect(scores[1]).toEqual(scores[0]);
    expect(scores[2]).toEqual(scores[0]);
    expect((await load()).coins).toBe(club.coins + scores[0]!.coins);
    expect((await Promise.all([quick(two), quick(two)])).map(code).sort()).toEqual(['ALREADY_PLAYED', 'OK']);
    expect((await load()).progressionState.battlesPlayed).toBe(2);
  }, LIMIT);

  it('depois dos quatro elencos entra a rotação seguinte, e a sessão aberta de outra partida continua valendo', async () => {
    const open = await watch({ battleId: club.economyState.squadBattles![0].id });
    for (const id of featuredIds()) expect(code(await quick(id))).toBe('OK');
    const { featuredBattles, activeSbSession } = (await load()).economyState;
    expect(featuredBattles).toMatchObject({ rotation: 2, played: {} });
    expect(activeSbSession?.token).toBe(open.proof!.token);
  }, LIMIT);

  it('recusa pedido sem chave, mapa sem ficha, elenco fora da rotação e o que passa do teto diário', async () => {
    const [battleId] = featuredIds(), outside = FEATURED_SQUADS.find((f) => !featuredIds().includes(f.id))!.id;
    expect(code(await quick(battleId, 'curta'))).toBe('BAD_REQUEST');
    expect(code(await quick(battleId, undefined, { mapId: 'de_vertigo' }))).toBe('BAD_MAP');
    expect(code(await quick(battleId, undefined, { difficulty: 'IMPOSSIVEL' }))).toBe('BAD_BATTLE');
    expect(code(await quick(outside))).toBe('BAD_BATTLE');
    expect(code(await quick('totw-2020-W01', undefined, { isFeatured: false }))).toBe('BAD_BATTLE');
    await sql`UPDATE rtm_ult_clubs SET economy_state = jsonb_set(economy_state, '{sbDailyCount}', ${JSON.stringify({ day: '2026-12-25', count: SB_DAILY_CAP, lastAt: 0 })}::jsonb)`;
    expect(code(await quick(battleId))).toBe('SB_DAILY_CAP');
    expect((await load()).coins).toBe(club.coins);
  }, LIMIT);

  it('joga com o quinteto da tela, mesmo antes de a escalação nova chegar, e só com carta do clube', async () => {
    const [battleId] = featuredIds(), five = club.activeSquad, bench = club.ownedCards.filter((c) => !five.includes(c.id));
    const roleOf = (id: string) => cardFromId(club.ownedCards.find((c) => c.id === id)!.templateId + '~1')!.role;
    const sub = bench.find((c) => five.some((id) => roleOf(id) === roleOf(c.id)))!;
    const activeSquad = five.map((id) => (roleOf(id) === roleOf(sub.id) ? sub.id : id));
    expect(code(await quick(battleId, undefined, { activeSquad: [...five.slice(0, 4), 'foil-spirit-donk~9'] }))).toBe('UNOWNED_CARD');
    const res = await quick(battleId, undefined, { activeSquad });
    expect(res.ok && res.battle!.lines.map((l) => l.cardId).sort()).toEqual([...activeSquad].sort());
    expect([...(await load()).activeSquad].sort()).toEqual([...activeSquad].sort());
  }, LIMIT);

  it('a função publicada leva as fichas dos mapas e memória para a engine', () => {
    const { functions } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { functions: Record<string, { memory: number; includeFiles?: string; excludeFiles?: string }> };
    // A conferência da partida assistida roda no mesmo mundo 3D do online: as duas levam os mesmos arquivos.
    const { includeFiles, excludeFiles } = functions['api/ut-online.ts'];
    expect(functions['api/ut-club.ts']).toMatchObject({ memory: 1024, includeFiles, excludeFiles });
    // A primeira regra que casa é a que vale: a do clube precisa vir antes da que pega todas.
    expect(Object.keys(functions).indexOf('api/ut-club.ts')).toBeLessThan(Object.keys(functions).indexOf('api/*.ts'));
  });
});

describe('brechas do clube', () => {
  it('carta intransferível não vira moeda, nem a do kit inicial', async () => {
    const spare = club.ownedCards.find((c) => !club.activeSquad.includes(c.id))!;
    expect(spare.untradeable).toBe(true);
    expect(await quickSellAuthoritativeCards(sql, email, [spare.id])).toMatchObject({ ok: false, code: 'UNTRADEABLE' });
    expect((await load()).coins).toBe(club.coins);
  }, LIMIT);

  it('técnico especial só entra depois do DME dele', async () => {
    const special = UT_SPECIAL_COACHES[0].id, ask = () => updateAuthoritativeLineup(sql, email, { activeSquad: club.activeSquad, coachId: special }, NOW);
    const locked = await ask();
    expect(locked.ok && locked.club.coachId).toBeNull();
    await sql`UPDATE rtm_ult_clubs SET economy_state = jsonb_set(economy_state, '{unlockedCoaches}', ${JSON.stringify([special])}::jsonb)`;
    const open = await ask();
    expect(open.ok && open.club.coachId).toBe(special);
  }, LIMIT);
});

describe('partida assistida', () => {
  it('na engine 3D, com chamadas, pausas, ordens, reload e round no minimapa, o servidor chega ao mesmo placar, em partes', async () => {
    const run = promisify(execFile)(process.execPath, [fileURLToPath(new URL('./watched3d.testrun.ts', import.meta.url)), 'de_mirage,de_nuke']);
    const { games, reference } = JSON.parse((await run).stdout) as { games: { mapId: string; client: number[]; server: number[]; drift: number; kinds: string[]; parts: number }[]; reference: number[] };
    expect(games).toHaveLength(2);
    for (const g of games) {
      expect(g.server, g.mapId).toEqual(g.client);
      expect(g.drift).toBe(0);
      expect(g.parts).toBeGreaterThan(1);
      expect(g.kinds).toEqual(expect.arrayContaining(['call', 'plan', 'order', 'bench', 'guide', 'stage', 'load']));
    }
    // Mudou? A engine 3D joga outra partida: suba ENGINE_REV (src/v3/engine/proof.ts) e troque os números. Sem isso, quem abriu a
    // partida antes do deploy a perderia no placar refeito.
    expect({ rev: ENGINE_REV, reference }).toEqual({ rev: 2, reference: [13, 5, 18480, 4019709203] });
  }, LIMIT);

  it('partidas legítimas sem o mundo 3D também fecham, em vários mapas e jeitos de jogar', async () => {
    const maps = ['de_ancient', 'de_dust2', 'de_inferno', 'de_train'] as const, battles = club.economyState.squadBattles!;
    for (const [i, mapId] of maps.entries()) {
      const at = NOW + i * 120_000, battleId = battles[i].id, claim = claimOf(playWatched(await watch({ battleId, mapId }, at), { busy: true, seed: i + 1 }));
      const res = await send({ battleId, ...claim }, at + 90_000);
      expect(res.ok && res.battle!.record).toMatchObject({ scoreUser: claim.scoreUser, scoreOpponent: claim.scoreOpponent, mapId });
    }
    expect((await load()).economyState.sbDrift).toBeUndefined();
  }, LIMIT);

  it('vitória inventada, com placar plausível, vira o resultado que a partida teve', async () => {
    let lied = 0;
    for (const [i, battleId] of featuredIds().entries()) {
      const at = NOW + i * 120_000, m = playWatched(await watch({ battleId, isFeatured: true, difficulty: 'MAJOR' }, at)), claim = claimOf(m);
      if (m.winner === 'USER') continue;
      const before = await load(), res = await send({ battleId, ...claim, scoreUser: 13, scoreOpponent: 9 }, at + 60_000);
      if (!res.ok) throw new Error(res.message);
      expect(res.battle!.record).toMatchObject({ result: 'D', scoreUser: claim.scoreUser, scoreOpponent: claim.scoreOpponent });
      expect(res.message).toMatch(/^O servidor refez a partida e ela terminou \d+ a 13\. /);
      const after = await load();
      expect(after.coins).toBe(before.coins + Math.round(500 * 3.2));
      expect(after.economyState.featuredBattles!.wins).toBe(before.economyState.featuredBattles!.wins);
      expect(after.economyState.sbDrift!.count).toBe(++lied);
    }
    expect(lied).toBeGreaterThan(0);
  }, LIMIT);

  it('abates de mini-game, chamada fora de hora e decisão que ninguém ofereceu não entram na conta', async () => {
    const battleId = featuredIds()[0], start = await watch({ battleId, ...FEATURED }), clean = claimOf(playWatched(start));
    const forged = [[5, 'game', 'mouse', 1, []], [6, 'game', 'touch', 1, [0.5, 0.5, 2000]], [7, 'bench', 'TUDO_OU_NADA', 'TECNICO']];
    const res = await send({ battleId, ...clean, proof: { ...clean.proof, moves: [...clean.proof.moves.filter((x) => x[0] === 0), ...forged, ...clean.proof.moves.filter((x) => Number(x[0]) > 7)] } });
    expect(res.ok && res.battle!.record).toMatchObject({ scoreUser: clean.scoreUser, scoreOpponent: clean.scoreOpponent });
    expect((await load()).economyState.sbDrift?.count).toBe(1);
  }, LIMIT);

  it('recusa registro ausente ou malformado sem pagar nem gastar a sessão', async () => {
    const battleId = featuredIds()[0], claim = claimOf(playWatched(await watch({ battleId, ...FEATURED }))), { proof } = claim;
    const bad: unknown[] = [undefined, null, 'x', { steps: -1, moves: [] }, { steps: 1e9, moves: [] }, { steps: 10, moves: [[11, 'skip']] }, { steps: 10, moves: [[5, 'skip'], [4, 'skip']] },
      { ...proof, moves: [[0, 'call', 'GANHAR', 'A']] }, { ...proof, moves: [[0, 'order', { style: 'DEUS' }]] }, { ...proof, moves: [[0, 'order', { __proto__: null, userMorale: 100 }]] },
      { ...proof, moves: [[0, 'game', 'LASER', 1]] }, { ...proof, moves: [[0, 'kill', 'r1']] }, { ...proof, moves: Array.from({ length: 2_001 }, () => [0, 'skip']) }];
    for (const x of bad) expect(code(await send({ battleId, ...claim, proof: x }))).toBe('BAD_PROOF');
    expect((await load()).coins).toBe(club.coins);
    expect(code(await send({ battleId, ...claim }))).toBe('OK');
  }, LIMIT);

  it('com a conferência no meio, as decisões não mudam mais', async () => {
    const battleId = featuredIds()[0], m = playWatched(await watch({ battleId, ...FEATURED }), { busy: true }), claim = claimOf(m);
    // Relógio que pula um segundo por leitura: cada pedido confere um round só.
    let clock = 0;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1000));
    const first = await act('sb-record-match', { battleId, ...claim }, NOW + 60_000);
    expect(first).toMatchObject({ ok: true, checking: true });
    expect((await load()).coins).toBe(club.coins);
    expect(code(await act('sb-record-match', { battleId, ...claim, proof: { ...claim.proof, moves: [...claim.proof.moves, [claim.proof.steps, 'skip']] } }, NOW + 61_000))).toBe('BAD_PROOF');
    const res = await send({ battleId, ...claim });
    spy.mockRestore();
    expect(res.parts).toBe(m.roundLog.length - 1);
    expect(res.ok && res.battle!.record).toMatchObject({ scoreUser: claim.scoreUser, scoreOpponent: claim.scoreOpponent });
    expect((await load()).economyState.sbDrift).toBeUndefined();
  }, LIMIT);

  it('reenviar não paga de novo, nem em paralelo, e a sessão usada não paga outra partida', async () => {
    const [one, two] = club.economyState.squadBattles!, claim = claimOf(playWatched(await watch({ battleId: one.id })));
    const twins = await Promise.all([1, 2].map(() => send({ battleId: one.id, ...claim })));
    expect(twins.map(code)).toEqual(['OK', 'OK']);
    const paid = await load();
    expect(paid.coins).toBe(club.coins + squadBattleCoins(one.rewardCoins, won(twins[0]), claim.scoreUser));
    expect(paid.progressionState.battlesPlayed).toBe(1);
    const reused = await send({ battleId: two.id, ...claim }, NOW + 120_000);
    expect(reused.ok && reused.changed).toBe(false);
    expect((await load()).coins).toBe(paid.coins);
  }, LIMIT);

  it('a partida vem do servidor: pedir de novo devolve a mesma, e cada abertura nova sorteia outra, até o teto do dia', async () => {
    const [one, two] = club.economyState.squadBattles!, ref = { battleId: one.id, matchId: `ut-99-${one.id}` }, first = await watch(ref);
    expect(first.id).toMatch(new RegExp(`^ut-99-${one.id}#[0-9a-f]{8}$`));
    expect(await watch(ref, NOW + 1000)).toEqual(first);
    await watch({ battleId: two.id });
    const again = await watch(ref);
    expect(again.id).not.toBe(first.id);
    expect(again.rngState).not.toBe(first.rngState);
    await setEconomy('sbOpened', { day: '2026-12-25', count: SB_OPEN_CAP });
    expect(await watch(ref)).toEqual(again);
    expect(code(await act('sb-start-match', { battleId: two.id, mapId: 'de_nuke', engine: ENGINE_REV }))).toBe('SB_OPEN_CAP');
    expect(code(await act('sb-start-match', { battleId: two.id, mapId: 'de_nuke', engine: ENGINE_REV }, NOW + DAY))).toBe('OK');
  }, LIMIT);

  it('a partida aberta em um aparelho fecha em outro da mesma conta, que tem outra semente no save', async () => {
    const [squadId] = featuredIds(), [listed] = club.economyState.squadBattles!, { week } = club.economyState.featuredBattles!;
    for (const ref of [
      { battleId: squadId, isFeatured: true, difficulty: 'ELITE', name: `${week}-1-${squadId}.ELITE`, prefix: 'fsb' },
      { battleId: listed.id, name: listed.id, prefix: 'ut' },
    ]) {
      const first = await watch({ ...ref, matchId: `${ref.prefix}-111-${ref.name}` }), other = await watch({ ...ref, matchId: `${ref.prefix}-222-${ref.name}` });
      expect(other).toEqual(first);
      const local = { ...hydrateUtStateFromServer(createUtState({ clubName: 'SB FC', clubTag: 'SBF', seed: 222 }), await load()), liveMatch: other };
      const done = finishUtMatch(local, { ...other, finished: true, winner: 'USER', scoreTR: 13, scoreCT: 13 - 6 }, NOW);
      expect(done).toMatchObject({ ok: true, state: { liveMatch: null } });
    }
  }, LIMIT);

  it('navegador ou sessão de outra versão da engine: não paga, e o adversário continua disponível', async () => {
    const [{ id: battleId }] = club.economyState.squadBattles!;
    expect(code(await act('sb-start-match', { battleId, mapId: 'de_nuke', engine: ENGINE_REV - 1 }))).toBe('SB_OUTDATED');
    const claim = claimOf(playWatched(await watch({ battleId })));
    await setEconomy('activeSbSession', { ...(await load()).economyState.activeSbSession, rev: ENGINE_REV - 1 });
    expect(code(await send({ battleId, ...claim }))).toBe('SB_OUTDATED');
    expect((await load()).coins).toBe(club.coins);
    expect((await watch({ battleId })).proof!.token).not.toBe(claim.sessionToken);
  }, LIMIT);

  it('o tempo mínimo cresce com a partida, e a recusa diz quanto falta', async () => {
    const battleId = featuredIds()[0], claim = claimOf(playWatched(await watch({ battleId, ...FEATURED }))), least = Math.max(10_000, claim.proof.steps);
    expect(await act('sb-record-match', { battleId, ...claim }, NOW + 1_000)).toMatchObject({ ok: false, code: 'SB_TOO_FAST', retryInMs: least - 1_000 });
    expect(code(await send({ battleId, ...claim }, NOW + least))).toBe('OK');
  }, LIMIT);

  it('quem joga o mini-game limpo recebe o placar da tela, e o tempo do gesto entra no mínimo', async () => {
    // Uma partida em que a pessoa jogou algum clutch.
    const battles = club.economyState.squadBattles!;
    let found = false;
    for (const [i, battle] of battles.entries()) {
      const at = NOW + i * 200_000, m = playWatched(await watch({ battleId: battle.id }, at), { busy: true, seed: i + 21 }), claim = claimOf(m);
      const games = claim.proof.moves.filter((x) => x[1] === 'game');
      if (!games.length) continue;
      found = true;
      const gestures = games.reduce((ms, x) => ms + playMs(x[4] as number[]), 0), least = Math.max(10_000, claim.proof.steps + gestures);
      expect(await act('sb-record-match', { battleId: battle.id, ...claim }, at + 1_000)).toMatchObject({ code: 'SB_TOO_FAST', retryInMs: least - 1_000 });
      const res = await send({ battleId: battle.id, ...claim }, at + Math.max(least, 90_000));
      expect(res.ok && res.battle!.record).toMatchObject({ scoreUser: claim.scoreUser, scoreOpponent: claim.scoreOpponent });
      expect((await load()).economyState.sbDrift).toBeUndefined();
      break;
    }
    expect(found).toBe(true);
  }, LIMIT);

  it('paga o que a tela promete, pela dificuldade da abertura: subir depois não aumenta o prêmio', async () => {
    const [battle] = club.economyState.squadBattles!, claim = claimOf(playWatched(await watch({ battleId: battle.id })));
    await act('sb-set-difficulty', { battleId: battle.id, difficulty: 'ULTIMATE' });
    const res = await send({ battleId: battle.id, ...claim });
    expect(res.ok && res.coinsAwarded).toBe(squadBattleCoins(battle.rewardCoins, won(res), claim.scoreUser));
  }, LIMIT);

  it('a sequência da conta continua auditada: em revisão não assiste, e simulações do servidor devolvem', async () => {
    const battleId = featuredIds()[0], m = playWatched(await watch({ battleId, isFeatured: true, difficulty: 'MAJOR' }));
    const { chance } = (await load()).economyState.activeSbSession!;
    expect(chance).toBeGreaterThan(0);
    expect(chance).toBeLessThan(0.15);
    await setEconomy('sbAudit', { mark: SUSPICION_LIMIT - 1 });
    expect(code(await send({ battleId, ...claimOf(m) }))).toBe('OK');
    const { sbAudit } = (await load()).economyState;
    if (m.winner === 'USER') expect(sbAudit!.left).toBe(5);
    else expect(sbAudit!.mark).toBeLessThan(SUSPICION_LIMIT / 2);
    await setEconomy('sbAudit', { mark: 1, reviews: 1, left: 1 });
    const [one, two] = club.economyState.squadBattles!, open = () => act('sb-start-match', { battleId: two.id, mapId: 'de_nuke', engine: ENGINE_REV }, NOW + 90_000);
    expect(code(await open())).toBe('SB_REVIEW');
    expect(code(await quick(one.id, undefined, { isFeatured: false }, NOW + 90_000))).toBe('OK');
    expect(code(await open())).toBe('OK');
  }, LIMIT);

  it('partida que atravessa a virada da semana ainda paga', async () => {
    const sunday = Date.parse('2026-12-27T23:50:00Z'), monday = sunday + 20 * 60_000, battleId = totwBattle(weekOf(sunday)).id;
    expect(weekOf(monday)).not.toBe(weekOf(sunday));
    expect(code(await send({ battleId, ...claimOf(playWatched(await watch({ battleId }, sunday))) }, monday))).toBe('OK');
    expect((await load()).economyState.totwPaid).toEqual([weekOf(sunday)]);
  }, LIMIT);

  it('elenco em destaque jogado na virada soma na semana em que começou, antes de ela ser paga', async () => {
    const sunday = Date.parse('2026-12-27T23:50:00Z'), monday = sunday + 20 * 60_000, battleId = featuredIds()[0];
    const claim = claimOf(playWatched(await watch({ battleId, ...FEATURED }, sunday))), before = (await load()).coins;
    const res = await send({ battleId, ...claim }, monday), coins = won(res) ? featuredPay(2.4).coins : Math.round(500 * 2.4);
    expect(res.ok && res.coinsAwarded).toBe(coins);
    const after = await load();
    expect(after.coins).toBeGreaterThan(before + coins);
    expect(after.economyState.featuredBattles).toMatchObject({ week: weekOf(monday), points: 0 });
  }, LIMIT);

  it('semana já fechada por outra ação: a partida antiga não paga a liga de novo nem apaga a semana atual', async () => {
    const sunday = Date.parse('2026-12-27T23:50:00Z'), monday = sunday + 15 * 60_000, [one, two] = featuredIds();
    await send({ battleId: one, ...claimOf(playWatched(await watch({ battleId: one, isFeatured: true, difficulty: 'MAJOR' }))) });
    const claim = claimOf(playWatched(await watch({ battleId: two, ...FEATURED }, sunday)));
    // Recarregar a página depois da virada fecha a semana; uma partida nova já pontua na atual.
    const synced = await publishBattles(sql, await load(), monday);
    await quick(synced.economyState.featuredBattles!.squadIds[0], undefined, {}, monday);
    const before = await load();
    expect(before.economyState.featuredBattles!.points).toBeGreaterThan(0);
    expect(code(await send({ battleId: two, ...claim }, monday + 60_000))).toBe('SB_EXPIRED');
    expect(await load()).toEqual(before);
  }, LIMIT);

  it('sessão vencida não registra nem é devolvida: abre outra', async () => {
    const ref = { battleId: featuredIds()[0], ...FEATURED }, claim = claimOf(playWatched(await watch(ref))), late = NOW + SB_SESSION_MS;
    expect(code(await send({ battleId: ref.battleId, ...claim }, late))).toBe('SB_NO_SESSION');
    const again = claimOf(playWatched(await watch(ref, late)));
    expect(again.sessionToken).not.toBe(claim.sessionToken);
    expect(code(await send({ battleId: ref.battleId, ...again }, late + 60_000))).toBe('OK');
  }, LIMIT);
});
