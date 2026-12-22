import { describe, expect, it } from 'vitest';
import {
  COSMETIC_SHOP,
  PACK_CATALOG,
  SBC_CATALOG,
  assignCardToSlot,
  buyCosmetic,
  buyMarketListing,
  calculateUTChemistry,
  claimSeasonReward,
  createCheckoutIntent,
  createInitialUTState,
  evaluateSBC,
  getUTCardById,
  getUTCardCatalog,
  openUTPack,
  placeBid,
  playWeekendLeagueMatch,
  quickSellCard,
  submitSBC,
} from '../ultimateTeam';
import {
  MAP_LAYOUTS_3D,
  buildFloorMesh,
  buildRoundTimeline,
  buildWallMesh,
  createDemoHighlightRound,
  sampleOperators,
  selectKeyRounds,
} from '../arena3d/mapLayouts3d';
import type { MapId } from '../types';

describe('Ultimate Team v2 Engine', () => {
  it('hydrates real 2026 catalog + historical Era Icons with HLTV 2026 calibration', () => {
    const catalog = getUTCardCatalog();
    expect(catalog.length).toBeGreaterThan(350);
    const donk = catalog.find((c) => c.nick.toLowerCase() === 'donk');
    const zywoo = catalog.find((c) => c.nick.toLowerCase() === 'zywoo');
    const coldIcon = catalog.find((c) => c.id === 'ut_icon_sk2016_coldzera');
    expect(donk?.ovr).toBeGreaterThanOrEqual(95);
    expect(zywoo?.ovr).toBeGreaterThanOrEqual(94);
    expect(coldIcon?.rarity).toBe('era_icon');
    for (const c of catalog.slice(0, 50)) {
      expect(Number.isNaN(c.ovr)).toBe(false);
      expect(c.marketPrice).toBeGreaterThan(0);
    }
  });

  it('computes real CS2 chemistry and applies severe penalty when missing a natural IGL', () => {
    const init = createInitialUTState();
    const withIgl = calculateUTChemistry(init.lineup);
    expect(withIgl.hasNaturalIgl).toBe(true);
    expect(withIgl.iglPenaltyApplied).toBe(false);
    expect(withIgl.score).toBeGreaterThan(60);
    expect(withIgl.links).toHaveLength(5);

    const nonIgl = getUTCardCatalog().find((c) => c.role === 'Entry' && !Object.values(init.lineup).includes(c.id))!;
    const noIglState = assignCardToSlot(init, 'IGL', nonIgl.id);
    const withoutIgl = calculateUTChemistry(noIglState.lineup);
    expect(withoutIgl.hasNaturalIgl).toBe(false);
    expect(withoutIgl.iglPenaltyApplied).toBe(true);
    expect(withoutIgl.score).toBeLessThan(withIgl.score);
  });

  it('opens packs with cinematic walkout steps and updates coins & collection', () => {
    const state = createInitialUTState();
    const res = openUTPack(state, 'major_legends');
    expect(res).not.toBeNull();
    expect(res!.cards).toHaveLength(5);
    expect(res!.walkoutSteps).toHaveLength(6);
    expect(res!.state.coins).toBe(state.coins - PACK_CATALOG.find((p) => p.id === 'major_legends')!.costCoins);
  });

  it('evaluates and completes an SBC rewarding Coins + Pack', () => {
    const catalog = getUTCardCatalog();
    const saByTeam = new Map<string, typeof catalog>();
    for (const c of catalog) {
      if (c.region !== 'SA') continue;
      const arr = saByTeam.get(c.teamName) ?? [];
      arr.push(c);
      saByTeam.set(c.teamName, arr);
    }
    const fullSaTeam = [...saByTeam.values()].find((arr) => arr.length >= 5 && arr.some((p) => p.role === 'IGL'))!;
    const saCards = fullSaTeam.slice(0, 5);
    let state = createInitialUTState();
    state = { ...state, ownedCardIds: [...new Set([...state.ownedCardIds, ...saCards.map((c) => c.id)])] };
    const sbc = SBC_CATALOG.find((s) => s.id === 'sbc_sa_core')!;
    const ev = evaluateSBC(sbc, saCards.map((c) => c.id));
    expect(ev.valid).toBe(true);
    const done = submitSBC(state, sbc.id, saCards.map((c) => c.id));
    expect(done).not.toBeNull();
    expect(done!.state.completedSbcs).toContain(sbc.id);
    expect(done!.state.coins).toBeGreaterThan(state.coins);
  });

  it('runs Weekend League matches with OVR-band matchmaking and 3D highlight rounds', () => {
    let state = createInitialUTState();
    const played = playWeekendLeagueMatch(state);
    expect(played).not.toBeNull();
    expect(played!.match.highlightRound.frames.length).toBeGreaterThanOrEqual(2);
    expect(played!.state.weekendLeague.played).toBe(1);
    expect(played!.state.coins).toBeGreaterThan(state.coins);
  });

  it('supports Transfer Market bids, buy-now, quick-sell, Season Pass, Cosmetics & CheckoutIntent', () => {
    let state = { ...createInitialUTState(), coins: 80000 };
    const target = state.marketListings[0]!;
    const afterBid = placeBid(state, target.id);
    expect(afterBid).not.toBeNull();
    const afterBuy = buyMarketListing(state, target.id);
    expect(afterBuy).not.toBeNull();
    expect(afterBuy!.coins).toBe(state.coins - target.buyNow);

    const card = getUTCardById(target.cardId)!;
    const afterSell = quickSellCard(afterBuy!, card.id);
    expect(afterSell!.coins).toBe(afterBuy!.coins + card.quickSellValue);

    const claimed = claimSeasonReward(state, 1, 'free');
    expect(claimed).not.toBeNull();

    const cosmetic = COSMETIC_SHOP[0]!;
    const withCosmetic = buyCosmetic(state, cosmetic.id);
    expect(withCosmetic!.ownedCosmetics).toContain(cosmetic.id);

    const intent = createCheckoutIntent('season_pass_s1');
    expect(intent.amountBrl).toBe(19.9);
    expect(intent.methods).toContain('pix');
  });
});

describe('3D Arena Geometry & Key-Round Highlights', () => {
  const ALL_MAPS: MapId[] = ['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'train'];

  it('builds valid 3D wall/floor meshes and demo highlight timelines for all 7 active CS2 maps', () => {
    for (const mapId of ALL_MAPS) {
      expect(MAP_LAYOUTS_3D[mapId]).toBeDefined();
      const walls = buildWallMesh(mapId);
      const floor = buildFloorMesh(mapId);
      expect(walls.positions.length).toBeGreaterThan(100);
      expect(floor.positions.length).toBeGreaterThan(100);

      const round = createDemoHighlightRound(mapId, 'A');
      const tl = buildRoundTimeline(mapId, round);
      expect(tl.duration).toBeGreaterThan(2);
      const ops = sampleOperators(tl, tl.duration * 0.5);
      expect(ops).toHaveLength(10);
      const keys = selectKeyRounds([round]);
      expect(keys.length).toBeGreaterThan(0);
    }
  });
});
