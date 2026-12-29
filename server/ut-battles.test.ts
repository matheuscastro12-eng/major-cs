// Squad Battles no servidor: simulação rápida, sessão da partida assistida e rotação publicada, contra o Postgres em memória.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { reportOf } from '../src/v3/engine/ut/battleReport.testkit.ts';
import { hydrateUtStateFromServer } from '../src/v3/engine/ut/clubSync.ts';
import { cardFromId } from '../src/v3/engine/ut/cards.ts';
import { UT_SPECIAL_COACHES } from '../src/v3/engine/ut/chemistry.ts';
import { FEATURED_SQUADS, featuredPay, featuredPoints, getFeaturedSquads } from '../src/v3/engine/ut/featuredBattles.ts';
import { totwBattle, weekOf } from '../src/v3/engine/ut/totw.ts';
import { createUtState, squadBattleCoins } from '../src/v3/engine/ut/utEngine.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { SB_DAILY_CAP, SB_SESSION_MS } from './ut-battles.ts';
import { bootstrapAuthoritativeClub, loadAuthoritativeClub, quickSellAuthoritativeCards, updateAuthoritativeLineup } from './ut-club.ts';
import type { AuthoritativeClubSnapshot } from './ut-club.ts';
import { executeAuthoritativeEconomyAction, publishBattles } from './ut-economy.ts';
import type { EconomyActionResult } from './ut-economy.ts';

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
const report = (us: number, them: number) => ({ scoreUser: us, scoreOpponent: them, report: reportOf(us, them, club.activeSquad) });
async function watch(ref: Record<string, unknown>, at = NOW): Promise<Record<string, unknown>> {
  const opened = await act('sb-start-match', { mapId: 'de_nuke', ...ref }, at);
  if (!opened.ok) throw new Error(opened.message);
  return { ...ref, sessionToken: opened.sessionToken };
}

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
    await act('sb-record-match', { ...await watch({ battleId, isFeatured: true, difficulty: 'MAJOR' }), ...report(13, 0) }, NOW + 60_000);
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
    expect(activeSbSession?.token).toBe(open.sessionToken);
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
    const { functions } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { functions: Record<string, { memory: number; includeFiles?: string }> };
    expect(functions['api/ut-club.ts']).toMatchObject({ memory: 1024, includeFiles: 'public/maps3d/de_*_meta.json' });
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
  it('a sessão vale uma vez: repetir o registro devolve o recibo, e a sessão usada não paga outra partida', async () => {
    const [one, two] = club.economyState.squadBattles!, ref = await watch({ battleId: one.id });
    const twins = await Promise.all([1, 2].map(() => act('sb-record-match', { ...ref, ...report(13, 7) }, NOW + 60_000)));
    expect(twins.map(code)).toEqual(['OK', 'OK']);
    expect((await load()).coins).toBe(club.coins + one.rewardCoins);
    expect((await load()).progressionState.battlesPlayed).toBe(1);
    const reused = await act('sb-record-match', { ...ref, battleId: two.id, ...report(13, 7) }, NOW + 120_000);
    expect(reused.ok && reused.changed).toBe(false);
    expect((await load()).coins).toBe(club.coins + one.rewardCoins);
  }, LIMIT);

  it('recusa placar sem resumo ou com resumo que não fecha, e não gasta a sessão', async () => {
    const ref = await watch({ battleId: featuredIds()[0], isFeatured: true, difficulty: 'ELITE' }), at = NOW + 60_000;
    expect(code(await act('sb-record-match', { ...ref, scoreUser: 13, scoreOpponent: 7 }, at))).toBe('BAD_REPORT');
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 7), scoreOpponent: 2 }, at))).toBe('BAD_REPORT');
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 7), report: reportOf(13, 7, ['a', 'b', 'c', 'd', 'e']) }, at))).toBe('BAD_REPORT');
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 7) }, at))).toBe('OK');
  }, LIMIT);

  it('o tempo mínimo cresce com os rounds, e a recusa diz quanto falta', async () => {
    const ref = await watch({ battleId: featuredIds()[0], isFeatured: true, difficulty: 'ELITE' });
    const early = await act('sb-record-match', { ...ref, ...report(13, 11) }, NOW + 15_000);
    expect(early).toMatchObject({ ok: false, code: 'SB_TOO_FAST', retryInMs: 9_000 });
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 11) }, NOW + 24_000))).toBe('OK');
  }, LIMIT);

  it('subir a dificuldade depois de abrir a sessão não aumenta o prêmio', async () => {
    const [battle] = club.economyState.squadBattles!, ref = await watch({ battleId: battle.id });
    await act('sb-set-difficulty', { battleId: battle.id, difficulty: 'ULTIMATE' });
    const res = await act('sb-record-match', { ...ref, ...report(13, 7) }, NOW + 60_000);
    expect(res.ok && res.coinsAwarded).toBe(battle.rewardCoins);
  }, LIMIT);

  it('paga o que a tela promete: derrota pelo placar, e a liga pelo multiplicador da dificuldade', async () => {
    const battle = club.economyState.squadBattles!.find((b) => b.difficulty === 'ULTIMATE')!;
    const res = await act('sb-record-match', { ...await watch({ battleId: battle.id }), ...report(9, 13) }, NOW + 60_000);
    expect(res.ok && res.coinsAwarded).toBe(squadBattleCoins(battle.rewardCoins, false, 9));
    expect((await load()).economyState.featuredBattles?.points).toBe(featuredPoints(false, 9, 13, 3.2));
  }, LIMIT);

  it('a abertura calcula a chance do confronto, e a marca da conta sobe com vitória improvável', async () => {
    const ref = await watch({ battleId: featuredIds()[0], isFeatured: true, difficulty: 'MAJOR' });
    const { chance } = (await load()).economyState.activeSbSession!;
    expect(chance).toBeGreaterThan(0);
    expect(chance).toBeLessThan(0.15);
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 9) }, NOW + 60_000))).toBe('OK');
    expect((await load()).economyState.sbAudit!.mark).toBeGreaterThan(1.5);
  }, LIMIT);

  it('vitórias inventadas em sequência fecham a partida assistida, e simulações do servidor a devolvem', async () => {
    let at = NOW, forged = 0;
    // Só vence, sempre contra o nível mais alto, trocando de adversário e de dia para escapar do teto diário.
    for (;; forged++) {
      at += forged % 10 ? 120_000 : DAY;
      await act('sb-refresh-battles', {}, at);
      const { featuredBattles } = (await load()).economyState, battleId = featuredBattles!.squadIds.find((id) => !featuredBattles!.played[id])!;
      const opened = await act('sb-start-match', { battleId, isFeatured: true, difficulty: 'MAJOR', mapId: 'de_nuke' }, at);
      if (!opened.ok) {
        expect(opened.code).toBe('SB_REVIEW');
        break;
      }
      const ref = { battleId, isFeatured: true, difficulty: 'MAJOR', sessionToken: opened.sessionToken };
      // O registro que fecha a sequência ainda paga: a recusa vem antes da próxima partida, e nunca depois de jogada.
      expect(code(await act('sb-record-match', { ...ref, ...report(13, 9) }, at + 60_000))).toBe('OK');
      expect(code(await act('sb-record-match', { ...ref, ...report(13, 9) }, at + 61_000))).toBe('OK');
    }
    expect(forged).toBeLessThanOrEqual(20);
    const { left } = (await load()).economyState.sbAudit!;
    for (let i = 0; i < left!; i++) {
      expect(code(await quick((await load()).economyState.squadBattles!.find((b) => !b.result)!.id, undefined, { isFeatured: false }, at + 1000 * i))).toBe('OK');
    }
    const free = (await load()).economyState.squadBattles!.find((b) => !b.result)!;
    expect(code(await act('sb-start-match', { battleId: free.id, mapId: 'de_nuke' }, at + 60_000))).toBe('OK');
  }, LIMIT);

  it('partida que atravessa a virada da semana ainda paga', async () => {
    const sunday = Date.parse('2026-12-27T23:50:00Z'), monday = sunday + 20 * 60_000, totw = totwBattle(weekOf(sunday)).id;
    expect(weekOf(monday)).not.toBe(weekOf(sunday));
    const ref = await watch({ battleId: totw }, sunday);
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 5) }, monday))).toBe('OK');
    expect((await load()).economyState.totwPaid).toEqual([weekOf(sunday)]);
  }, LIMIT);

  it('elenco em destaque jogado na virada soma na semana em que começou, antes de ela ser paga', async () => {
    const sunday = Date.parse('2026-12-27T23:50:00Z'), monday = sunday + 20 * 60_000;
    const ref = await watch({ battleId: featuredIds()[0], isFeatured: true, difficulty: 'ELITE' }, sunday), before = (await load()).coins;
    const res = await act('sb-record-match', { ...ref, ...report(13, 5) }, monday);
    expect(res.ok && res.coinsAwarded).toBe(featuredPay(2.4).coins);
    const after = await load();
    expect(after.coins).toBeGreaterThan(before + featuredPay(2.4).coins);
    expect(after.economyState.featuredBattles).toMatchObject({ week: weekOf(monday), points: 0 });
  }, LIMIT);

  it('semana já fechada por outra ação: a partida antiga não paga a liga de novo nem apaga a semana atual', async () => {
    const sunday = Date.parse('2026-12-27T23:50:00Z'), monday = sunday + 15 * 60_000, [one, two] = featuredIds();
    await act('sb-record-match', { ...await watch({ battleId: one, isFeatured: true, difficulty: 'MAJOR' }), ...report(13, 0) }, NOW + 60_000);
    const ref = await watch({ battleId: two, isFeatured: true, difficulty: 'ELITE' }, sunday);
    // Recarregar a página depois da virada fecha a semana; uma partida nova já pontua na atual.
    const synced = await publishBattles(sql, await load(), monday);
    await quick(synced.economyState.featuredBattles!.squadIds[0], undefined, {}, monday);
    const before = await load();
    expect(before.economyState.featuredBattles!.points).toBeGreaterThan(0);
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 5) }, monday + 60_000))).toBe('SB_EXPIRED');
    expect(await load()).toEqual(before);
  }, LIMIT);

  it('sessão vencida não registra nem é devolvida: abre outra', async () => {
    const battle = { battleId: featuredIds()[0], isFeatured: true, difficulty: 'ELITE' }, ref = await watch(battle), late = NOW + SB_SESSION_MS;
    expect(code(await act('sb-record-match', { ...ref, ...report(13, 5) }, late))).toBe('SB_NO_SESSION');
    const again = await watch(battle, late);
    expect(again.sessionToken).not.toBe(ref.sessionToken);
    expect(code(await act('sb-record-match', { ...again, ...report(13, 5) }, late + 60_000))).toBe('OK');
  }, LIMIT);
});
