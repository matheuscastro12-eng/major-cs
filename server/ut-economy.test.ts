// Testes autoritativos da economia, progressão, objetivos, Draft, Weekend Major e anti-farming do Road to Ultimate.
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EVO_TRACKS } from '../src/v3/engine/ut/cardEvo.ts';
import { UT_CARD_CATALOG } from '../src/v3/engine/ut/cards.ts';
import { reportOf } from '../src/v3/engine/ut/battleReport.testkit.ts';
import { hydrateUtStateFromServer } from '../src/v3/engine/ut/clubSync.ts';
import { UT_CAPSULE_CATALOG } from '../src/v3/engine/ut/capsules.ts';
import { UT_COSMETICS } from '../src/v3/engine/ut/cosmetics.ts';
import { auctionPriceRange, getMarketListings } from '../src/v3/engine/ut/market.ts';
import { listSbcs, suggestSbcCards } from '../src/v3/engine/ut/sbcChallenges.ts';
import { getFeaturedSquads } from '../src/v3/engine/ut/featuredBattles.ts';
import { PREMIUM_PASS_PRICE } from '../src/v3/engine/ut/seasonPass.ts';
import { teamOfTheWeek, weekOf } from '../src/v3/engine/ut/totw.ts';
import { createUtState } from '../src/v3/engine/ut/utEngine.ts';
import { WEEKEND_QUALIFY_POINTS } from '../src/v3/engine/ut/weekendMajor.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { issueAccountToken } from './session.js';
import { SB_COOLDOWN_MS, SB_DAILY_CAP } from './ut-battles.ts';
import {
  bootstrapAuthoritativeClub,
  claimAllAuthoritativeObjectives,
  claimAuthoritativeDebutStep,
  claimAuthoritativeObjective,
  loadAuthoritativeClub,
  openAuthoritativePack,
  resolveOnlineClub,
  updateAuthoritativeLineup,
} from './ut-club.ts';
import {
  clubToUtState,
  executeAuthoritativeEconomyAction,
} from './ut-economy.ts';

const LIMIT = 120_000;
const MIG_ONLINE = readFileSync(new URL('../scripts/migrations/2026-12-27-ut-online.sql', import.meta.url), 'utf8');
const MIG_AUTH = readFileSync(new URL('../scripts/migrations/2026-12-28-ut-authoritative.sql', import.meta.url), 'utf8');
const MIG_PROG = readFileSync(new URL('../scripts/migrations/2026-12-28-ut-progression.sql', import.meta.url), 'utf8');

let db: PGlite, close: () => Promise<void>, sql: RateSql;
// Sexta-feira 18:00 UTC (janela da Weekend Major aberta)
const FRIDAY = Date.UTC(2026, 11, 25, 18, 0, 0);
const prevSecret = process.env.APP_SECRET;

beforeAll(async () => {
  process.env.APP_SECRET = 'test-secret-ut-economy-2026';
  ({ db, close } = await openDb());
  sql = neon('postgresql://u:p@fake-neon.test/db') as unknown as RateSql;
}, LIMIT);

afterAll(async () => {
  if (prevSecret === undefined) delete process.env.APP_SECRET;
  else process.env.APP_SECRET = prevSecret;
  await close();
});

beforeEach(async () => {
  await db.exec(MIG_ONLINE);
  await db.exec(MIG_AUTH);
  await db.exec(MIG_PROG);
  await db.exec('TRUNCATE rtm_ult_rooms, rtm_ult_queue, rtm_ult_clubs, rtm_ult_matches');
});

describe('economia e progressão autoritativas do Road to Ultimate', () => {
  it('rejeita resgates incompletos de Objetivos e Trilha de Estreia, e faz claim-all atômico', async () => {
    const email = 'obj@rtm.test';
    await bootstrapAuthoritativeClub(sql, email, { clubName: 'Obj FC', clubTag: 'OBJ', coins: 20_000 });

    // Sem concluir nenhum objetivo nem passo da estreia -> todos devem ser recusados!
    const badObj = await claimAuthoritativeObjective(sql, email, 'obj-d-play', FRIDAY);
    expect(badObj.ok).toBe(false);
    if (!badObj.ok) expect(badObj.code).toBe('NOT_COMPLETED');

    const badDebut = await claimAuthoritativeDebutStep(sql, email, 'first-pack', FRIDAY);
    expect(badDebut.ok).toBe(false);
    if (!badDebut.ok) expect(badDebut.code).toBe('NOT_COMPLETED');

    // Nenhum objetivo diário foi concluído ainda -> não podem ser resgatados individualmente.
    const badWin = await claimAuthoritativeObjective(sql, email, 'obj-d-win', FRIDAY);
    expect(badWin.ok).toBe(false);
    const badMilestone = await claimAuthoritativeObjective(sql, email, 'obj-m-wins-10', FRIDAY);
    expect(badMilestone.ok).toBe(false);

    // Conclui 1 pack + 1 Squad Battle -> libera first-pack, first-battle, obj-d-club, obj-d-play, obj-d-win.
    const packRes = await openAuthoritativePack(sql, email, 'BRONZE', FRIDAY);
    expect(packRes.ok).toBe(true);
    const loaded = (await loadAuthoritativeClub(sql, email))!;
    const featured = getFeaturedSquads(clubToUtState(loaded, FRIDAY), FRIDAY)[0];
    const sbStart1 = await executeAuthoritativeEconomyAction(sql, email, 'sb-start-match', {
      battleId: featured.id,
      difficulty: 'PROFISSIONAL',
      mapId: 'de_mirage',
      isFeatured: true,
    }, FRIDAY + 10_000);
    expect(sbStart1.ok).toBe(true);
    const sbToken1 = sbStart1.ok ? sbStart1.sessionToken : undefined;
    const sbRes = await executeAuthoritativeEconomyAction(sql, email, 'sb-record-match', {
      battleId: featured.id,
      difficulty: 'PROFISSIONAL',
      scoreUser: 13,
      scoreOpponent: 7,
      mapId: 'de_mirage',
      isFeatured: true,
      sessionToken: sbToken1,
      report: reportOf(13, 7, loaded.activeSquad),
    }, FRIDAY + 30_000);
    expect(sbRes.ok).toBe(true);

    // Resgate de Trilha de Estreia concluída funciona uma vez e recusa duplicata.
    const okDebut = await claimAuthoritativeDebutStep(sql, email, 'first-pack', FRIDAY + 31_000);
    expect(okDebut.ok).toBe(true);
    const dupDebut = await claimAuthoritativeDebutStep(sql, email, 'first-pack', FRIDAY + 32_000);
    expect(dupDebut.ok).toBe(false);

    // Claim-all resgata os 3 diários concluídos (obj-d-play, obj-d-win, obj-d-club) em uma única chamada.
    const allRes = await claimAllAuthoritativeObjectives(sql, email, FRIDAY + 33_000);
    expect(allRes.ok).toBe(true);
    if (allRes.ok) {
      expect(allRes.coinsAwarded).toBeGreaterThanOrEqual(3_500);
      expect(allRes.club.progressionState.dailyClaimed).toEqual(expect.arrayContaining(['obj-d-play', 'obj-d-win', 'obj-d-club']));
    }
    const allAgain = await claimAllAuthoritativeObjectives(sql, email, FRIDAY + 34_000);
    expect(allAgain.ok).toBe(false);
  }, LIMIT);

  it('persiste Mercado, TOTW, Oferta do Dia, Cápsula, Cosmético, Passe, EVO e Squad Battles (com anti-farming) no servidor', async () => {
    const email = 'econ@rtm.test';
    await bootstrapAuthoritativeClub(sql, email, { clubName: 'Econ FC', clubTag: 'ECN', coins: 85_000 });
    // Dá moedas suficientes para testar todas as ações em sequência no Postgres.
    await sql`UPDATE rtm_ult_clubs SET coins = 500000 WHERE email = ${email}`;

    // 1. Oferta do dia (funciona 1x por dia e bloqueia 2ª compra no mesmo dia)
    const deal1 = await executeAuthoritativeEconomyAction(sql, email, 'open-daily-deal', {}, FRIDAY);
    expect(deal1.ok).toBe(true);
    const deal2 = await executeAuthoritativeEconomyAction(sql, email, 'open-daily-deal', {}, FRIDAY + 1000);
    expect(deal2.ok).toBe(false);

    // 2. Pack TOTW + contratação TOTW
    const totwPack = await executeAuthoritativeEconomyAction(sql, email, 'open-totw-pack', {}, FRIDAY + 2000);
    expect(totwPack.ok).toBe(true);
    const week = weekOf(FRIDAY);
    const star = teamOfTheWeek(week)[0];
    const totwSign = await executeAuthoritativeEconomyAction(sql, email, 'totw-sign', { playerId: star.playerId, week }, FRIDAY + 3000);
    expect(totwSign.ok).toBe(true);

    // 3. Mercado: buy-now, bid, list, watchlist, sync sem write ocioso
    const clubAfterTotw = (await loadAuthoritativeClub(sql, email))!;
    const utSnap = clubToUtState(clubAfterTotw, FRIDAY + 4000);
    const openListings = getMarketListings(utSnap, FRIDAY + 4000);
    const listing1 = openListings[0];
    const listing2 = openListings[1];

    const watchRes = await executeAuthoritativeEconomyAction(sql, email, 'market-watchlist', { templateId: listing1.card.templateId }, FRIDAY + 4000);
    expect(watchRes.ok).toBe(true);

    const buyRes = await executeAuthoritativeEconomyAction(sql, email, 'market-buy-now', { listingId: listing1.id }, FRIDAY + 5000);
    expect(buyRes.ok).toBe(true);
    const bidRes = await executeAuthoritativeEconomyAction(sql, email, 'market-bid', { listingId: listing2.id, amount: listing2.minNextBid }, FRIDAY + 6000);
    expect(bidRes.ok).toBe(true);

    const clubForList = (await loadAuthoritativeClub(sql, email))!;
    const activeSet = new Set(clubForList.activeSquad);
    const utForList = clubToUtState(clubForList, FRIDAY + 7000);
    const tradableBench = utForList.clubCards.find((c) => !activeSet.has(c.id) && !c.untradeable)!;
    const band = auctionPriceRange(tradableBench);
    const listRes = await executeAuthoritativeEconomyAction(sql, email, 'market-list', {
      cardId: tradableBench.id,
      startPrice: band.min,
      buyNowPrice: band.max,
    }, FRIDAY + 7000);
    expect(listRes.ok).toBe(true);

    // market-sync sem leilões expirados não incrementa version (zero write ocioso)
    const beforeSyncVer = (await loadAuthoritativeClub(sql, email))!.version;
    const syncNoop = await executeAuthoritativeEconomyAction(sql, email, 'market-sync', {}, FRIDAY + 7500);
    expect(syncNoop.ok).toBe(true);
    if (syncNoop.ok) expect(syncNoop.changed).toBe(false);
    expect((await loadAuthoritativeClub(sql, email))!.version).toBe(beforeSyncVer);

    // 4. Cápsula + DME/SBC
    const capRes = await executeAuthoritativeEconomyAction(sql, email, 'capsule-open', { capsuleId: UT_CAPSULE_CATALOG[0].id }, FRIDAY + 8000);
    expect(capRes.ok).toBe(true);

    // Abre packs extras para garantir cartas reservas elegíveis a um DME/SBC e completa no servidor.
    for (let i = 0; i < 4; i++) {
      await openAuthoritativePack(sql, email, 'BRONZE', FRIDAY + 8100 + i * 10);
    }
    const clubForSbc = (await loadAuthoritativeClub(sql, email))!;
    const utForSbc = clubToUtState(clubForSbc, FRIDAY + 8500);
    const doableSbc = listSbcs(utForSbc, FRIDAY + 8500).find((e) => suggestSbcCards(utForSbc, e.challenge.id).valid);
    if (doableSbc) {
      const ids = suggestSbcCards(utForSbc, doableSbc.challenge.id).ids;
      const sbcRes = await executeAuthoritativeEconomyAction(sql, email, 'sbc-complete', {
        challengeId: doableSbc.challenge.id,
        cardIds: ids,
      }, FRIDAY + 8600);
      expect(sbcRes.ok).toBe(true);
      if (sbcRes.ok) expect(sbcRes.club.economyState.completedSbcs?.[doableSbc.challenge.id]).toBeGreaterThanOrEqual(1);
    }

    // 5. Cosméticos (desbloquear + equipar)
    const shopCosm = UT_COSMETICS.find((c) => c.price !== null)!;
    const unlockCosm = await executeAuthoritativeEconomyAction(sql, email, 'cosmetic-unlock', { cosmeticId: shopCosm.id }, FRIDAY + 9000);
    expect(unlockCosm.ok).toBe(true);
    const equipCosm = await executeAuthoritativeEconomyAction(sql, email, 'cosmetic-equip', { cosmeticId: shopCosm.id, kind: shopCosm.kind }, FRIDAY + 9500);
    expect(equipCosm.ok).toBe(true);

    // 6. Passe de Temporada (premium + claim-all)
    const premRes = await executeAuthoritativeEconomyAction(sql, email, 'pass-unlock-premium', {}, FRIDAY + 10_000);
    expect(premRes.ok).toBe(true);
    if (premRes.ok) expect(premRes.club.economyState.seasonPass?.premiumUnlocked).toBe(true);
    expect(PREMIUM_PASS_PRICE).toBeGreaterThan(0);

    // 7. EVO de carta (iniciar + progredir em Squad Battles + persistir no Postgres)
    const evoTrack = EVO_TRACKS.find((t) => t.id === 'ministerio-do-clutch')!;
    const evoTpl = UT_CARD_CATALOG.find((c) => c.rarity === 'BASE' && c.overall >= evoTrack.minOverall && c.overall <= evoTrack.maxOverall)!;
    const clubBeforeEvo = (await loadAuthoritativeClub(sql, email))!;
    const evoCardId = `${evoTpl.templateId}~evotest`;
    const withEvoCard = [...clubBeforeEvo.ownedCards, { id: evoCardId, templateId: evoTpl.templateId }];
    await sql`UPDATE rtm_ult_clubs SET owned_cards = ${JSON.stringify(withEvoCard)}::jsonb WHERE email = ${email}`;
    const startEvo = await executeAuthoritativeEconomyAction(sql, email, 'evo-start-card', { cardId: evoCardId, trackId: evoTrack.id }, FRIDAY + 11_000);
    expect(startEvo.ok).toBe(true);
    if (startEvo.ok) {
      expect(startEvo.club.ownedCards.find((c) => c.id === evoCardId)?.evo?.trackId).toBe(evoTrack.id);
    }

    // 8. Squad Battles anti-farming: sessão obrigatória, tempo mínimo, placar MR12, replay e cooldown
    const clubForSb = (await loadAuthoritativeClub(sql, email))!;
    const sbSquads = getFeaturedSquads(clubToUtState(clubForSb, FRIDAY + 12_000), FRIDAY + 12_000);

    // Sem sessão iniciada no servidor -> rejeita
    const noSession = await executeAuthoritativeEconomyAction(sql, email, 'sb-record-match', {
      battleId: sbSquads[0].id,
      difficulty: 'PROFISSIONAL',
      scoreUser: 13,
      scoreOpponent: 6,
      mapId: 'de_mirage',
      isFeatured: true,
    }, FRIDAY + 12_000);
    expect(noSession.ok).toBe(false);
    if (!noSession.ok) expect(noSession.code).toBe('SB_NO_SESSION');

    // Inicia sessão no servidor
    const sbStart = await executeAuthoritativeEconomyAction(sql, email, 'sb-start-match', {
      battleId: sbSquads[0].id,
      difficulty: 'PROFISSIONAL',
      mapId: 'de_mirage',
      isFeatured: true,
    }, FRIDAY + 12_000);
    expect(sbStart.ok).toBe(true);
    const sbTok = sbStart.ok ? sbStart.sessionToken : undefined;
    expect(sbTok).toBeTruthy();

    // Tempo mínimo (< 10s) -> rejeita fabricação instantânea
    const instantWin = await executeAuthoritativeEconomyAction(sql, email, 'sb-record-match', {
      battleId: sbSquads[0].id,
      difficulty: 'PROFISSIONAL',
      scoreUser: 13,
      scoreOpponent: 6,
      mapId: 'de_mirage',
      isFeatured: true,
      sessionToken: sbTok,
      report: reportOf(13, 6, clubForSb.activeSquad),
    }, FRIDAY + 14_000);
    expect(instantWin.ok).toBe(false);
    if (!instantWin.ok) expect(instantWin.code).toBe('SB_TOO_FAST');

    // Placar impossível em MR12 (25x0 ou 5x2) -> rejeita
    const badScore = await executeAuthoritativeEconomyAction(sql, email, 'sb-record-match', {
      battleId: sbSquads[0].id,
      difficulty: 'PROFISSIONAL',
      scoreUser: 25,
      scoreOpponent: 0,
      mapId: 'de_mirage',
      isFeatured: true,
      sessionToken: sbTok,
      report: reportOf(13, 6, clubForSb.activeSquad),
    }, FRIDAY + 25_000);
    expect(badScore.ok).toBe(false);
    if (!badScore.ok) expect(badScore.code).toBe('BAD_SCORE');

    // Registro legítimo após tempo mínimo e placar MR12 válido -> aceita
    // A dificuldade que paga é a da sessão: trocar no registro não aumenta o prêmio.
    const okSb = await executeAuthoritativeEconomyAction(sql, email, 'sb-record-match', {
      battleId: sbSquads[0].id,
      difficulty: 'MAJOR',
      scoreUser: 13,
      scoreOpponent: 6,
      mapId: 'de_mirage',
      isFeatured: true,
      sessionToken: sbTok,
      report: reportOf(13, 6, clubForSb.activeSquad),
    }, FRIDAY + 35_000);
    expect(okSb.ok).toBe(true);
    if (okSb.ok) expect(okSb.club.economyState.featuredBattles?.played[sbSquads[0].id]).toMatchObject({ difficulty: 'PROFISSIONAL', won: true });

    // Cooldown bloqueia registro imediato (< SB_COOLDOWN_MS)
    const second = { battleId: sbSquads[1].id, difficulty: 'PROFISSIONAL', mapId: 'de_nuke', isFeatured: true };
    const sbStart2 = await executeAuthoritativeEconomyAction(sql, email, 'sb-start-match', second, FRIDAY + 35_000);
    const tooFast = await executeAuthoritativeEconomyAction(sql, email, 'sb-record-match', {
      ...second,
      scoreUser: 13,
      scoreOpponent: 0,
      sessionToken: sbStart2.ok ? sbStart2.sessionToken : undefined,
      report: reportOf(13, 0, clubForSb.activeSquad),
    }, FRIDAY + 35_000 + SB_COOLDOWN_MS - 1_000);
    expect(tooFast.ok).toBe(false);
    if (!tooFast.ok) expect(tooFast.code).toBe('SB_COOLDOWN');

    // Resgate do ranking semanal do Squad Battles persiste
    const sbClaim = await executeAuthoritativeEconomyAction(sql, email, 'sb-claim-reward', {}, FRIDAY + 60_000);
    expect(sbClaim.ok).toBe(true);

    // Hidratação final no cliente preserva todas as aquisições do servidor
    const finalSnap = (await loadAuthoritativeClub(sql, email))!;
    const hydrated = hydrateUtStateFromServer(createUtState({ clubName: 'Local', clubTag: 'LCL', seed: 9 }), finalSnap);
    expect(hydrated.utCoins).toBe(finalSnap.coins);
    expect(hydrated.unlockedCosmetics).toContain(shopCosm.id);
    expect(hydrated.seasonPass?.premiumUnlocked).toBe(true);
    expect(hydrated.featuredBattles?.claimed).toBe(true);
    expect(hydrated.packDealDay).toBe('2026-12-25');
    expect(SB_DAILY_CAP).toBe(16);
  }, LIMIT);

  it('impõe classificação do Weekend Major por pontos no Division Rivals no servidor', async () => {
    const email = 'wm@rtm.test';
    const token = issueAccountToken(email, 'salt:hash-wm');
    const boot = await bootstrapAuthoritativeClub(sql, email, { clubName: 'WM FC', clubTag: 'WMF', coins: 20_000 });
    await updateAuthoritativeLineup(sql, email, { activeSquad: boot.activeSquad }, FRIDAY);

    // Com 0 pts no Rivals, não pode abrir Weekend Major nem entrar na fila weekend.
    const blockedStart = await executeAuthoritativeEconomyAction(sql, email, 'start-weekend', {}, FRIDAY);
    expect(blockedStart.ok).toBe(false);
    if (!blockedStart.ok) expect(blockedStart.code).toBe('NOT_QUALIFIED');

    const blockedQueue = await resolveOnlineClub(sql, {
      token,
      requestedClub: { clubName: 'WM FC', clubTag: 'WMF', elo: 1000, division: 'DIV_10', squad: boot.activeSquad },
      mode: 'weekend',
      now: FRIDAY,
      requireAuthForRanked: true,
    });
    expect(blockedQueue.ok).toBe(false);

    // Com 150 pts no Rivals, classifica e consegue abrir e entrar na fila weekend.
    await sql`UPDATE rtm_ult_clubs SET rivals_points = ${WEEKEND_QUALIFY_POINTS} WHERE email = ${email}`;
    const okStart = await executeAuthoritativeEconomyAction(sql, email, 'start-weekend', {}, FRIDAY);
    expect(okStart.ok).toBe(true);

    const okQueue = await resolveOnlineClub(sql, {
      token,
      requestedClub: { clubName: 'WM FC', clubTag: 'WMF', elo: 1000, division: 'DIV_10', squad: boot.activeSquad },
      mode: 'weekend',
      now: FRIDAY,
      requireAuthForRanked: true,
    });
    expect(okQueue.ok).toBe(true);
  }, LIMIT);
});
