// O ritmo dos packs no servidor: teto do dia em todo caminho que abre pack, fila de prêmios gravada e DME de fim de jogo.
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UT_CARD_CATALOG } from '../src/v3/engine/ut/cards.ts';
import { ENDGAME_SBC } from '../src/v3/engine/ut/endgameSbc.ts';
import { FIRST_CARD_DAY, PACE_PHASES } from '../src/v3/engine/ut/pacing.ts';
import { createUtState } from '../src/v3/engine/ut/utEngine.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { bootstrapAuthoritativeClub, claimAuthoritativeDebutStep, loadAuthoritativeClub, openAuthoritativePack, STARTER_COINS_CAP, updateAuthoritativeLineup } from './ut-club.ts';
import type { ServerEconomyState } from './ut-club.ts';
import { clubToUtState, executeAuthoritativeEconomyAction } from './ut-economy.ts';

const LIMIT = 120_000, DAY = 86_400_000;
const migration = (name: string) => readFileSync(new URL(`../scripts/migrations/${name}.sql`, import.meta.url), 'utf8');
const MIGRATIONS = ['2026-12-27-ut-online', '2026-12-28-ut-authoritative', '2026-12-28-ut-progression'].map(migration);
const NOW = Date.UTC(2027, 0, 4, 12);
const email = 'ritmo@rtm.test';
const EARLY = PACE_PHASES[0].packsPerDay, SETTLED = PACE_PHASES.at(-1)!.packsPerDay;

let db: PGlite, close: () => Promise<void>, sql: RateSql;
beforeAll(async () => {
  ({ db, close } = await openDb());
  sql = neon('postgresql://u:p@fake-neon.test/db') as unknown as RateSql;
}, LIMIT);
afterAll(() => close());
beforeEach(async () => {
  for (const m of MIGRATIONS) await db.exec(m);
  await db.exec('TRUNCATE rtm_ult_rooms, rtm_ult_queue, rtm_ult_clubs, rtm_ult_matches');
});

const rich = async (now = NOW) => {
  await bootstrapAuthoritativeClub(sql, email, { clubName: 'Ritmo FC', clubTag: 'RIT', coins: 999_999 }, now);
  await sql`UPDATE rtm_ult_clubs SET coins = 5000000 WHERE email = ${email}`;
};
const economy = (state: ServerEconomyState) => sql`UPDATE rtm_ult_clubs SET economy_state = ${JSON.stringify(state)}::jsonb WHERE email = ${email}`;
const club = async () => (await loadAuthoritativeClub(sql, email))!;
const act = (action: string, payload = {}, now = NOW) => executeAuthoritativeEconomyAction(sql, email, action, payload, now);

describe('ritmo dos packs no servidor', () => {
  it('clube novo nasce com data de criação e no máximo as moedas iniciais', async () => {
    const boot = await bootstrapAuthoritativeClub(sql, email, { clubName: 'Ritmo FC', clubTag: 'RIT', coins: 999_999 }, NOW);
    expect(boot.coins).toBe(STARTER_COINS_CAP);
    expect(boot.economyState.packPace).toEqual({ founded: '2027-01-04' });
  }, LIMIT);

  it('pack comprado, oferta e Seleção param no teto, sem cobrar, e voltam no dia seguinte', async () => {
    await rich();
    for (let i = 0; i < EARLY; i++) expect((await openAuthoritativePack(sql, email, 'BRONZE', NOW)).ok).toBe(true);
    const before = await club();
    expect(await openAuthoritativePack(sql, email, 'BRONZE', NOW)).toMatchObject({ ok: false, code: 'PACK_LIMIT' });
    expect(await act('open-daily-deal')).toMatchObject({ ok: false, code: 'PACK_LIMIT' });
    expect(await act('open-totw-pack')).toMatchObject({ ok: false, code: 'PACK_LIMIT' });
    expect(await club()).toEqual(before);
    expect((await act('open-daily-deal', {}, NOW + DAY)).ok).toBe(true);
    expect((await act('open-totw-pack', {}, NOW + DAY)).ok).toBe(true);
    expect(await openAuthoritativePack(sql, email, 'BRONZE', NOW + DAY)).toMatchObject({ ok: false, code: 'PACK_LIMIT' });
  }, LIMIT);

  it('pack guardado também para no teto, e continua guardado', async () => {
    await rich();
    await sql`UPDATE rtm_ult_clubs SET progression_state = ${JSON.stringify({ unopenedPacks: { OURO_RMR: 9 } })}::jsonb WHERE email = ${email}`;
    const { coins } = await club();
    for (let i = 0; i < EARLY; i++) expect(await openAuthoritativePack(sql, email, 'OURO_RMR', NOW)).toMatchObject({ ok: true, usedFreePack: true });
    expect(await openAuthoritativePack(sql, email, 'OURO_RMR', NOW)).toMatchObject({ ok: false, code: 'PACK_LIMIT' });
    expect(await club()).toMatchObject({ coins, progressionState: { unopenedPacks: { OURO_RMR: 9 - EARLY } } });
  }, LIMIT);

  it('pedidos ao mesmo tempo não passam do teto', async () => {
    await rich();
    const all = await Promise.all(Array.from({ length: 8 }, () => openAuthoritativePack(sql, email, 'BRONZE', NOW)));
    expect(all.filter((r) => r.ok).length).toBeLessThanOrEqual(EARLY);
    expect((await club()).economyState.packPace?.opened).toBe(all.filter((r) => r.ok).length);
  }, LIMIT);

  it('clube de antes da regra abre no teto maduro e não perde pack guardado nem moeda', async () => {
    await rich();
    await economy({});
    await sql`UPDATE rtm_ult_clubs SET progression_state = ${JSON.stringify({ unopenedPacks: { MAJOR_FOIL: 7 } })}::jsonb WHERE email = ${email}`;
    for (let i = 0; i < SETTLED; i++) expect((await openAuthoritativePack(sql, email, 'MAJOR_FOIL', NOW)).ok).toBe(true);
    expect(await openAuthoritativePack(sql, email, 'MAJOR_FOIL', NOW)).toMatchObject({ ok: false, code: 'PACK_LIMIT' });
    const saved = await club();
    expect(saved.progressionState.unopenedPacks?.MAJOR_FOIL).toBe(7 - SETTLED);
    expect(saved.economyState.packPace?.founded).toBeUndefined();
  }, LIMIT);

  it('pack ganho entra na fila, e o servidor o entrega no dia marcado', async () => {
    await rich();
    await openAuthoritativePack(sql, email, 'BRONZE', NOW);
    await economy({ ...(await club()).economyState, packPace: { ...(await club()).economyState.packPace, last: '2027-01-04' } });
    expect((await claimAuthoritativeDebutStep(sql, email, 'first-pack', NOW)).ok).toBe(true);
    const held = await club();
    expect(held.progressionState.unopenedPacks?.BRONZE ?? 0).toBe(0);
    expect(held.economyState.packPace?.queue).toEqual([{ id: 'BRONZE', day: '2027-01-06' }]);
    expect(await openAuthoritativePack(sql, email, 'BRONZE', NOW + DAY)).toMatchObject({ ok: true, usedFreePack: false });
    expect(await openAuthoritativePack(sql, email, 'BRONZE', NOW + 2 * DAY)).toMatchObject({ ok: true, usedFreePack: true });
    expect((await club()).economyState.packPace?.queue).toEqual([]);
  }, LIMIT);

  it('carta de prêmio que chegou hoje já pode ser escalada, e só entra uma vez', async () => {
    await rich();
    const start = await club(), icon = UT_CARD_CATALOG.find((c) => c.templateId === 'lenda-dev1ce')!;
    const day = new Date(NOW + (FIRST_CARD_DAY - 1) * DAY).toISOString().slice(0, 10), later = NOW + (FIRST_CARD_DAY - 1) * DAY;
    await economy({ ...start.economyState, packPace: { founded: '2027-01-04', cards: [{ templateId: icon.templateId, day }] } });
    const arrived = clubToUtState(await club(), later).clubCards.find((c) => c.templateId === icon.templateId)!;
    const squad = start.activeSquad.map((id) => (UT_CARD_CATALOG.find((t) => id.startsWith(`${t.templateId}~`))?.role === icon.role ? arrived.id : id));
    expect((await updateAuthoritativeLineup(sql, email, { activeSquad: squad }, later - DAY)).ok).toBe(false);
    expect((await updateAuthoritativeLineup(sql, email, { activeSquad: squad }, later)).ok).toBe(true);
    await bootstrapAuthoritativeClub(sql, email, {}, later);
    const saved = await club();
    expect(saved.ownedCards.filter((c) => c.templateId === icon.templateId)).toEqual([{ id: arrived.id, templateId: icon.templateId, untradeable: true }]);
    expect(saved.economyState.packPace?.cards).toEqual([]);
  }, LIMIT);

  it('DME de fim de jogo cobra a taxa, consome as cartas e recusa quinteto baixo', async () => {
    await rich();
    const local = createUtState({ clubName: 'x', clubTag: 'x', seed: 3 }), roles = Object.keys(local.activeSquad), used = new Set<string>();
    const top = (role: string, min: number, max: number) => {
      const t = UT_CARD_CATALOG.filter((c) => c.role === role && c.overall >= min && c.overall <= max && !used.has(c.playerId)).sort((a, b) => b.overall - a.overall)[0];
      used.add(t.playerId);
      return { id: `${t.templateId}~${used.size}`, templateId: t.templateId };
    };
    const five = roles.map((r) => top(r, 88, 99)), spare = [top('AWP', ENDGAME_SBC.minOverall, 88), top('AWP', ENDGAME_SBC.minOverall, 88)], ids = spare.map((c) => c.id);
    await sql`UPDATE rtm_ult_clubs SET owned_cards = ${JSON.stringify([...five, ...spare])}::jsonb, active_squad = ${JSON.stringify(five.map((c) => c.id))}::jsonb WHERE email = ${email}`;
    expect(await act('sbc-endgame', { cardIds: [five[0].id, ids[0]] })).toMatchObject({ ok: false, code: 'SBC_REJECTED' });
    const before = await club(), done = await act('sbc-endgame', { cardIds: ids });
    expect(done.ok).toBe(true);
    const saved = await club();
    expect(saved.coins).toBe(before.coins - ENDGAME_SBC.fee);
    expect(saved.ownedCards.map((c) => c.id)).toEqual(five.map((c) => c.id));
    expect(await act('sbc-endgame', { cardIds: ids })).toMatchObject({ ok: false, code: 'SBC_REJECTED' });
  }, LIMIT);
});
