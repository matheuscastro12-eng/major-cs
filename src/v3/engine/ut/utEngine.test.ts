import { describe, expect, it, vi } from 'vitest';
import { arrives, boot, LIMIT, until, Wire } from '../../../../server/wire.testkit.ts';
import { makeRng } from '../../../engine/rng.ts';
import { MAP_IDS, MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapMeta } from '../../types.ts';
import {
  applyLiveQuickCall, createLiveMatchFromLineups, getOpponentScore, getPlanSite, getUserScore, startNextRound, tickLiveMatch, WEAPONS,
} from '../liveMatch.ts';
import { isMapOver, swapsBy } from '../overtime.ts';
import { createProfile, recordMatchToProfile } from '../profile.ts';
import { formSwing, tradeChance } from '../roleplay.ts';
import type { SaveStorage } from '../storage.ts';
import { arenaElo } from './arena.ts';
import { averageOverall, cardFromId, createUtCard, getUtTemplate, UT_CARD_CATALOG } from './cards.ts';
import { addPairGames } from './chemistry.ts';
import { applyPatch, compact, diff } from './delta.ts';
import { activateEvolution, advanceEvolutions, createEvolutions } from './evolution.ts';
import { createUtOnlineClient } from './onlineClient.ts';
import type { FallbackReason, OnlineCallbacks, OnlineSession } from './onlineClient.ts';
import type { OnlineClub, OnlineMatchResult, ServerMessage } from './protocol.ts';
import { comparePlans, eloDelta, mirrorMatch, READ_BONUS, redactMatch, utClubInfo, utLineup, verifyOnlineClub } from './pvp.ts';
import { rollPack } from './store.ts';
import { createSwissRun, pickSwissOpponent, recordSwissRound } from './swiss.ts';
import {
  applyOnlineResult, AUCTION_TAX, auctionPriceRange, autoBuildSquad, buyNowAuction, completeSbc, computeUtChemistry, createSquadBattleMatch,
  createUtState, DIVISION_THRESHOLDS, divisionForPoints, evaluateSbc, finishSquadBattle, getActiveSquad, getUtPack, listCardOnAuction,
  loadUtState, minNextBid, openUtPack, packChanceOf, placeAuctionBid, quickSellCards, saveUtState, setSquadCard, squadPower, tickAuctionMarket,
  toOnlineClub, UT_PACK_CATALOG, UT_RARITIES, UT_SAVE_KEY, UT_SBC_CATALOG, utMarketValue,
  applyArenaAttack, applySwissPlay, capsuleTierOf, communityOpponents, computeCsChemistry, DOUBLE_AWP_PENALTY, evolutionLevel, evolvedTemplateId,
  faceitLevel, faceitProgress, FIRE_BOOST, getSquadChemistry, HISTORIC_ICONS, languagesOf, linkArena, nearestCommunity, NO_IGL_PENALTY, openCapsule,
  REEL_LENGTH, setCoach, spinCapsule, startEvolution, SWISS_FRAME, swissWindow, syncSwissRun, teamOfTheWeek, toProfileMatch, tradeUp, trainOffline,
  UT_CAPSULE_CATALOG, weekOf, withFire,
} from './utEngine.ts';
import type { CapsuleTier, UtCard, UtState } from './utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (mapId: string) => metaFiles[`/public/maps3d/${mapId}_meta.json`];

let copies = 0;
const card = (templateId: string): UtCard => {
  const template = getUtTemplate(templateId);
  if (!template) throw new Error(`modelo desconhecido: ${templateId}`);
  return createUtCard(template, 1, `t${++copies}`);
};
const cards = (...ids: string[]) => ids.map(card);
/** Clube que já passou das primeiras semanas (prêmio na hora, chances cheias). O clube novo está em pacing.test.ts. */
const club = (seed = 5): UtState => createUtState({ clubName: 'Brasa', clubTag: 'brs', seed, now: Date.UTC(2026, 0, 1) });
const give = (state: UtState, ...added: UtCard[]): UtState => ({ ...state, clubCards: [...state.clubCards, ...added] });
const ASTRALIS = ['lenda-gla1ve', 'lenda-dev1ce', 'lenda-dupreeh', 'lenda-magisk', 'lenda-xyp9x'];

describe('clube e cartas', () => {
  it('começa com 25 mil moedas, ELO 1000 e quinteto completo', () => {
    const s = club();
    expect(s).toMatchObject({ utCoins: 25_000, elo: 1000, division: 'DIV_10', rivalsPoints: 0, clubTag: 'BRS' });
    expect(getActiveSquad(s).map((c) => c.role)).toEqual(['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR']);
    expect(s.clubCards).toHaveLength(10);
    expect(UT_SAVE_KEY).toBe('rtm-v3-ut');
  });

  it('o catálogo tem jogadores reais, lendas e id único', () => {
    expect(new Set(UT_CARD_CATALOG.map((t) => t.templateId)).size).toBe(UT_CARD_CATALOG.length);
    const nicks = UT_CARD_CATALOG.map((t) => t.nick);
    expect(nicks).toEqual(expect.arrayContaining(['FalleN', 'coldzera', 'fer', 'KSCERATO', 'ZywOo', 's1mple', 'donk', 'm0NESY', 'NiKo', 'dev1ce']));
    expect(UT_CARD_CATALOG.every((t) => t.age >= 18 && t.overall <= 99 && t.attributes.every((v) => v <= 99))).toBe(true);
    for (const rarity of UT_RARITIES) expect(UT_CARD_CATALOG.some((t) => t.rarity === rarity)).toBe(true);
    const [foil, base] = [getUtTemplate('foil-furia-kscerato')!, getUtTemplate('base-furia-kscerato')!];
    expect(foil.overall).toBe(base.overall + 6);
    expect(cardFromId('foil-furia-kscerato~9')).toMatchObject({ overall: foil.overall, rarity: 'MAJOR FOIL' });
    for (const bad of ['', 'x~1', 'foil-furia-kscerato', 'foil-furia-kscerato~1~2']) expect(cardFromId(bad)).toBeNull();
  });

  it('escala, troca de vaga e barra a mesma pessoa duas vezes', () => {
    const kscerato = card('base-furia-kscerato');
    const foil = card('foil-furia-kscerato');
    let s = give(club(), kscerato, foil);
    s = setSquadCard(s, 'LURKER', kscerato.id).state;
    expect(s.activeSquad.LURKER).toBe(kscerato.id);
    expect(setSquadCard(s, 'IGL', foil.id)).toMatchObject({ ok: false, state: s });
    const oldIgl = s.activeSquad.IGL;
    const swapped = setSquadCard(s, 'IGL', kscerato.id).state;
    expect([swapped.activeSquad.IGL, swapped.activeSquad.LURKER]).toEqual([kscerato.id, oldIgl]);
    expect(setSquadCard(s, 'AWP', 'nao-tenho').ok).toBe(false);
    const auto = autoBuildSquad(give(club(), ...cards(...ASTRALIS)));
    expect(getActiveSquad(auto.state).map((c) => c.templateId)).toEqual(ASTRALIS);
    expect(squadPower(getActiveSquad(auto.state))).toBeGreaterThan(94);
  });

  it('save vai e volta, e save quebrado vira null', () => {
    const data = new Map<string, string>();
    const storage: SaveStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    const s = club();
    expect(saveUtState(s, storage)).toBe(true);
    expect(loadUtState(storage)).toEqual(s);
    data.set(UT_SAVE_KEY, 'lixo');
    expect(loadUtState(storage)).toBeNull();
  });
});

describe('química 0 a 33', () => {
  it('cinco compatriotas do mesmo time, um por função, dão exatamente 33', () => {
    const squad = cards(...ASTRALIS);
    const chem = computeUtChemistry(squad);
    expect(chem.total).toBe(33);
    expect(Object.values(chem.perPlayer)).toEqual([6, 6, 6, 6, 6]);
    expect(chem.breakdown).toEqual({ nationalityLinks: 15, clubLinks: 10, positionPoints: 5, roleBonus: 3 });
    expect(chem.attributeBoost[squad[0].id]).toBe(5);
  });

  it('estranhos na mesma função dão zero ou quase', () => {
    const clash = computeUtChemistry(cards('base-vitality-zywoo', 'base-mouz-torzsi', 'base-g2-r1nkle', 'base-virtuspro-b1st', 'base-furia-molodoy'));
    expect(clash.breakdown).toMatchObject({ nationalityLinks: 0, clubLinks: 0, roleBonus: 0 });
    // Só o dono da função pontua.
    expect(clash.total).toBe(1);
    expect(computeUtChemistry([]).total).toBe(0);
  });

  it('caso do meio, conferido na mão: três da FURIA, dois brasileiros', () => {
    // FalleN BR, KSCERATO BR e yuurih BR (FURIA), ZywOo FR e flameZ IL (Vitality).
    const squad = cards('base-furia-fallen', 'base-vitality-zywoo', 'base-vitality-flamez', 'base-furia-kscerato', 'base-furia-yuurih');
    const chem = computeUtChemistry(squad);
    expect(squad.map((c) => chem.perPlayer[c.id])).toEqual([5, 2, 2, 5, 5]);
    expect(chem.total).toBe(22);
  });

  it('improviso custa ponto, e a soma das parcelas é sempre o total', () => {
    const right = computeUtChemistry(cards('lenda-fallen', 'lenda-cogu', 'lenda-fer', 'lenda-coldzera', 'lenda-taco'));
    const wrong = computeUtChemistry(cards('lenda-fallen', 'base-fa-land1n', 'lenda-fer', 'lenda-coldzera', 'lenda-taco'));
    expect(right.breakdown.roleBonus).toBe(3);
    expect(wrong.breakdown.roleBonus).toBe(0);
    expect(wrong.total).toBeLessThan(right.total);
    const rng = makeRng(99);
    for (let i = 0; i < 400; i++) {
      const squad = Array.from({ length: 5 }, () => createUtCard(UT_CARD_CATALOG[Math.floor(rng() * UT_CARD_CATALOG.length)], 1, `p${i}-${rng()}`));
      const { total, breakdown: b, perPlayer } = computeUtChemistry(squad);
      expect(total).toBe(b.nationalityLinks + b.clubLinks + b.positionPoints + b.roleBonus);
      expect(total).toBeGreaterThanOrEqual(0);
      expect(total).toBeLessThanOrEqual(33);
      expect(Object.values(perPlayer).every((v) => v >= 0 && v <= 6)).toBe(true);
      expect(computeUtChemistry([...squad].reverse()).total).toBe(total);
    }
  });
});

describe('packs', () => {
  it('as chances publicadas somam 1 e são as do sorteio', () => {
    for (const pack of UT_PACK_CATALOG) {
      expect(UT_RARITIES.reduce((s, r) => s + pack.odds[r], 0)).toBeCloseTo(1, 12);
      expect(pack.cards).toBeGreaterThanOrEqual(3);
      expect(pack.cards).toBeLessThanOrEqual(5);
      const rng = makeRng(2026);
      const n = 6000;
      const seen = Object.fromEntries(UT_RARITIES.map((r) => [r, 0]));
      let value = 0;
      for (let i = 0; i < n; i++) {
        for (const t of rollPack(pack, rng)) {
          seen[t.rarity]++;
          value += utMarketValue(t);
          if (pack.nationality) expect(t.nationality).toBe(pack.nationality);
        }
      }
      for (const r of UT_RARITIES) {
        const p = pack.odds[r];
        // Quatro desvios-padrão.
        expect(Math.abs(seen[r] / (n * pack.cards) - p)).toBeLessThanOrEqual(4 * Math.sqrt((p * (1 - p)) / (n * pack.cards)) + 1e-9);
      }
      // Abrir pack para revender tudo dá prejuízo: não existe máquina de moedas.
      expect(value / n).toBeLessThan(pack.price);
      expect(value / n).toBeGreaterThan(pack.price * 0.4);
    }
    expect(UT_PACK_CATALOG.map((p) => p.price)).toEqual([9_400, 31_250, 81_250, 118_750]);
    expect(packChanceOf(getUtPack('LENDAS_BR')!, 'LENDA')).toBeCloseTo(1 - 0.93 ** 3, 10);
  });

  it('cobra, entrega cartas novas e repete com a mesma seed', () => {
    const s = { ...club(), utCoins: 85_000 };
    const opened = openUtPack(s, 'OURO_RMR', 42);
    expect(opened.ok).toBe(true);
    expect(opened.cards).toHaveLength(4);
    expect(opened.state.utCoins).toBe(85_000 - 31_250);
    expect(opened.state.clubCards).toHaveLength(14);
    expect(new Set(opened.state.clubCards.map((c) => c.id)).size).toBe(14);
    expect(openUtPack(s, 'OURO_RMR', 42).cards).toEqual(opened.cards);
    expect(new Set(opened.cards.map((c) => c.templateId)).size).toBe(4);
  });

  it('sem moedas nada muda, e pack ganho sai de graça', () => {
    const s = club();
    expect(openUtPack(s, 'LENDAS_BR')).toMatchObject({ ok: false, state: s, cards: [] });
    const free = openUtPack({ ...s, utCoins: 0 }, 'BRONZE');
    expect(free.ok).toBe(true);
    expect([free.state.utCoins, free.state.unopenedPacks.BRONZE]).toEqual([0, 0]);
    expect(openUtPack(free.state, 'BRONZE').ok).toBe(false);
  });
});

describe('DMEs', () => {
  const sbc = (id: string) => UT_SBC_CATALOG.find((x) => x.id === id)!;
  const u23 = () => cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-danoco');

  it('explica cada critério que falta', () => {
    const weak = evaluateSbc(sbc('lenda-do-major'), cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-danoco'));
    expect(weak.valid).toBe(false);
    expect(weak.reasons.join(' ')).toMatch(/Overall médio/);
    expect(weak.reasons.join(' ')).toMatch(/0 de 3 cartas com raridade MVP EVENTO/);
    expect(evaluateSbc(sbc('base-ao-palco'), u23().slice(0, 4)).reasons[0]).toMatch(/cinco cartas/);
    // Danoco tem 29 anos: quatro sub-23 bastam, três não.
    expect(evaluateSbc(sbc('brasil-sub23'), u23()).valid).toBe(true);
    const old = evaluateSbc(sbc('brasil-sub23'), cards('base-fa-nicks', 'base-fa-lucas1', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-wood7'));
    expect(old.reasons.some((r) => r.startsWith('3 de 4'))).toBe(true);
  });

  it('todos os DMEs têm solução com cartas do catálogo', () => {
    const solutions: Record<string, string[]> = {
      'base-ao-palco': ['base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-danoco'],
      'brasil-sub23': ['base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-danoco'],
      'tier1-europa': ['base-vitality-apex', 'base-vitality-zywoo', 'base-vitality-flamez', 'base-vitality-ropz', 'base-vitality-mezii'],
      'lenda-do-major': ['mvp-furia-fallen', 'base-furia-molodoy', 'base-furia-yekindar', 'mvp-furia-kscerato', 'mvp-furia-yuurih'],
    };
    for (const s of UT_SBC_CATALOG) expect(evaluateSbc(s, cards(...solutions[s.id]))).toMatchObject({ valid: true, reasons: [] });
  });

  it('consome as cartas, paga o prêmio e respeita o limite', () => {
    const five = u23();
    const s = give(club(), ...five);
    const done = completeSbc(s, 'brasil-sub23', five.map((c) => c.id));
    expect(done.ok).toBe(true);
    expect(done.state.utCoins).toBe(s.utCoins + 8_000);
    expect(done.state.clubCards.some((c) => five.includes(c))).toBe(false);
    expect(done.state.unopenedPacks.OURO_RMR).toBe(1);
    expect(completeSbc(give(done.state, ...five), 'brasil-sub23', five.map((c) => c.id)).ok).toBe(false);

    const stars = cards('mvp-furia-fallen', 'base-furia-molodoy', 'base-furia-yekindar', 'mvp-furia-kscerato', 'mvp-furia-yuurih');
    const legend = completeSbc(give(club(), ...stars), 'lenda-do-major', stars.map((c) => c.id));
    expect(legend.rewardCards).toMatchObject([{ nick: 'coldzera', rarity: 'LENDA', untradeable: true, quickSellCoins: 0 }]);
    expect(legend.state.clubCards).toContainEqual(legend.rewardCards[0]);
  });

  it('recusa carta repetida, alheia ou titular, sem mudar nada', () => {
    const five = u23();
    const s = give(club(), ...five);
    const ids = five.map((c) => c.id);
    for (const bad of [[ids[0], ids[0], ids[1], ids[2], ids[3]], [...ids.slice(0, 4), 'de-outro'], [...ids.slice(0, 4), s.activeSquad.IGL!]]) {
      expect(completeSbc(s, 'brasil-sub23', bad)).toMatchObject({ ok: false, state: s });
    }
    expect(completeSbc(s, 'nao-existe', ids).ok).toBe(false);
  });
});

describe('leilão', () => {
  const rich = (seed = 5): UtState => ({ ...club(seed), utCoins: 5_000_000 });
  /** Moedas livres mais as retidas em lances. */
  const wealth = (s: UtState) => s.utCoins + s.market.listings.reduce((sum, l) => sum + (l.userIsHighBidder ? l.currentBid : 0), 0);

  it('compra na hora desconta o preço e entrega a carta', () => {
    const s = rich();
    const [target] = s.market.listings;
    const done = buyNowAuction(s, target.id);
    expect(done.state.utCoins).toBe(s.utCoins - target.buyNowPrice);
    expect(done.state.clubCards.some((c) => c.templateId === target.card.templateId && !s.clubCards.includes(c))).toBe(true);
    expect(done.state.market.listings.some((l) => l.id === target.id)).toBe(false);
    expect(buyNowAuction(done.state, target.id).ok).toBe(false);
    expect(buyNowAuction({ ...s, utCoins: 0 }, target.id).ok).toBe(false);
  });

  it('lance fica retido, exige o mínimo e o segundo lance devolve o primeiro', () => {
    const s = rich();
    const target = s.market.listings.find((l) => l.buyNowPrice > l.startBid * 1.5)!;
    expect(placeAuctionBid(s, target.id, target.startBid - 1).ok).toBe(false);
    expect(placeAuctionBid(s, target.id, target.startBid + 0.5).ok).toBe(false);
    const first = placeAuctionBid(s, target.id, target.startBid).state;
    expect(first.utCoins).toBe(s.utCoins - target.startBid);
    const raised = minNextBid(first.market.listings.find((l) => l.id === target.id)!);
    expect(raised).toBeGreaterThan(target.startBid);
    const second = placeAuctionBid(first, target.id, raised).state;
    expect(second.utCoins).toBe(s.utCoins - raised);
    expect(wealth(second)).toBe(s.utCoins);
    const bought = placeAuctionBid(second, target.id, target.buyNowPrice + 1).state;
    expect(bought.utCoins).toBe(s.utCoins - target.buyNowPrice);
  });

  it('com o tempo cada lance vira carta ou volta inteiro', () => {
    let s = rich();
    const bids = s.market.listings.filter((l) => l.startBid < l.buyNowPrice);
    for (const l of bids) s = placeAuctionBid(s, l.id, l.startBid).state;
    const before = s;
    const done = tickAuctionMarket(s, 6 * 3600);
    const won = done.events.filter((e) => e.kind === 'ARREMATADA');
    const refunded = done.events.filter((e) => e.kind === 'LANCE_SUPERADO');
    expect(won.length + refunded.length).toBe(bids.length);
    expect(won.length).toBeGreaterThan(0);
    expect(refunded.length).toBeGreaterThan(0);
    const paid = won.reduce((sum, e) => sum + bids.find((l) => l.id === e.listingId)!.startBid, 0);
    expect(done.state.utCoins).toBe(wealth(before) - paid);
    expect(done.state.clubCards).toHaveLength(before.clubCards.length + won.length);
    expect(new Set(done.state.clubCards.map((c) => c.id)).size).toBe(done.state.clubCards.length);
    expect(done.state.market.listings).toHaveLength(14);
    expect(done.state.market.listings.every((l) => l.expiresAtSec > done.state.market.clockSec)).toBe(true);
  });

  it('vende a própria carta com taxa, ou devolve se ninguém quis', () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const mine = card('destaque-furia-kscerato');
      const s = give(club(seed), mine);
      const { min, max } = auctionPriceRange(mine);
      const cheap = seed % 2 === 0;
      const listed = listCardOnAuction(s, mine.id, cheap ? min : max - 50, cheap ? min * 2 : max);
      expect(listed.ok).toBe(true);
      expect(listed.state.clubCards.some((c) => c.id === mine.id)).toBe(false);
      const { state, events } = tickAuctionMarket(listed.state, 3700);
      const [event] = events.filter((e) => e.nick === 'KSCERATO');
      outcomes.add(event.kind);
      expect(state.utCoins).toBe(s.utCoins + event.coins);
      expect(state.clubCards.some((c) => c.id === mine.id)).toBe(event.kind === 'NAO_VENDIDA');
      if (event.kind === 'VENDIDA') expect(event.coins).toBeLessThanOrEqual(min * 2 * (1 - AUCTION_TAX));
    }
    expect(outcomes).toEqual(new Set(['VENDIDA', 'NAO_VENDIDA']));
  });

  it('recusa preço fora da faixa, titular e intransferível', () => {
    const mine = card('base-furia-kscerato');
    const s = give(club(), mine);
    const { min, max } = auctionPriceRange(mine);
    for (const [start, buy] of [[min - 50, max], [min, max + 50], [min, min], [Number.NaN, max]]) {
      expect(listCardOnAuction(s, mine.id, start, buy)).toMatchObject({ ok: false, state: s });
    }
    expect(listCardOnAuction(s, s.activeSquad.AWP!, min, max).ok).toBe(false);
    expect(quickSellCards(s, [s.activeSquad.AWP!]).ok).toBe(false);
    expect(quickSellCards(s, [mine.id])).toMatchObject({ ok: true, coins: mine.quickSellCoins });
    expect(tickAuctionMarket(s, -5)).toMatchObject({ ok: false, state: s });
  });
});

describe('cápsulas e contrato de troca', () => {
  it('as chances publicadas somam 1, são as do sorteio e não pagam a revenda', () => {
    for (const capsule of UT_CAPSULE_CATALOG) {
      const tiers = Object.entries(capsule.odds) as [CapsuleTier, number][];
      expect(tiers.reduce((sum, [, p]) => sum + p, 0)).toBeCloseTo(1, 12);
      const seen: Partial<Record<CapsuleTier, number>> = {};
      let [value, n] = [0, 0];
      for (let seed = 1; seed <= 400; seed++) {
        for (const drop of spinCapsule(capsule.id, seed)!.reel) {
          const tier = capsuleTierOf(drop.rarity);
          seen[tier] = (seen[tier] ?? 0) + 1;
          value += utMarketValue(drop);
          n++;
        }
      }
      for (const [tier, p] of tiers) expect(Math.abs((seen[tier] ?? 0) / n - p)).toBeLessThanOrEqual(4 * Math.sqrt((p * (1 - p)) / n) + 1e-9);
      if (capsule.price) expect(value / n).toBeLessThan(capsule.price);
    }
  });

  it('a roleta para no prêmio, repete com a mesma seed e entrega a carta', () => {
    const s = club();
    const spin = openCapsule(s, 'MAJOR', 77);
    expect(spin.reel).toHaveLength(REEL_LENGTH);
    expect(spin.reel[spin.winnerIndex]).toBe(spin.reward);
    expect(spin.winnerIndex).toBeLessThan(REEL_LENGTH - 4);
    expect(spin.card).toMatchObject({ templateId: spin.reward!.templateId, rarity: spin.reward!.rarity });
    expect(spin.state.utCoins).toBe(s.utCoins - 6_000);
    expect(spin.state.clubCards).toContainEqual(spin.card);
    expect(openCapsule(s, 'MAJOR', 77).reward).toEqual(spin.reward);
    expect(openCapsule({ ...s, utCoins: 5_999 }, 'MAJOR')).toMatchObject({ ok: false, reel: [], card: null });
    // A do suíço não se compra; ganha, sai de graça e no mínimo HOLO.
    expect(openCapsule({ ...s, utCoins: 9e9 }, 'SUICO').ok).toBe(false);
    const prize = openCapsule({ ...s, utCoins: 0, unopenedCapsules: { SUICO: 1 } }, 'SUICO');
    expect([prize.ok, prize.state.utCoins, prize.state.unopenedCapsules!.SUICO]).toEqual([true, 0, 0]);
    expect(['HOLO', 'GOLD', 'ICONE']).toContain(capsuleTierOf(prize.reward!.rarity));
  });

  it('os quatro ícones históricos existem e saem na cápsula', () => {
    expect(HISTORIC_ICONS.map((id) => getUtTemplate(id)!).map((t) => `${t.nick} ${t.realClubName}`))
      .toEqual(['FalleN SK 2016', 'coldzera SK 2016', 's1mple NAVI 2021', 'donk Spirit 2024']);
    const icons = new Set<string>();
    for (let seed = 0; seed < 60; seed++) for (const d of spinCapsule('ICONES', seed)!.reel) if (d.isIcon) icons.add(d.templateId);
    expect([...icons]).toEqual(expect.arrayContaining(HISTORIC_ICONS));
  });

  it('cinco ou dez iguais sobem uma raridade, sem virar moeda', () => {
    const five = cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-danoco');
    const s = give(club(), ...five);
    const ids = five.map((c) => c.id);
    const done = tradeUp(s, ids, 3);
    expect(done.card).toMatchObject({ rarity: 'DESTAQUE', untradeable: true, quickSellCoins: 0 });
    expect(done.state.clubCards).toHaveLength(s.clubCards.length - 4);
    expect(done.state.utCoins).toBe(s.utCoins);
    const ten = [...five, ...cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz', 'base-fa-danoco')];
    const median = UT_CARD_CATALOG.filter((t) => t.rarity === 'DESTAQUE').map((t) => t.overall).sort((a, b) => a - b);
    expect(tradeUp(give(club(), ...ten), ten.map((c) => c.id), 3).card!.overall).toBeGreaterThanOrEqual(median[Math.floor(median.length / 2) - 1]);

    const foil = card('foil-furia-kscerato');
    const legends = cards(...ASTRALIS);
    const mixed = give(s, foil, ...legends);
    for (const bad of [ids.slice(1), [ids[0], ...ids.slice(0, 4)], [...ids.slice(1), foil.id], [...ids.slice(1), 'de-outro'],
      [...ids.slice(1), mixed.activeSquad.AWP!], legends.map((c) => c.id)]) {
      expect(tradeUp(mixed, bad)).toMatchObject({ ok: false, state: mixed, card: null });
    }
  });
});

describe('química de CS', () => {
  const codes = (squad: UtCard[], context = {}) => {
    const { penalties, bonuses } = computeCsChemistry(squad, context);
    return [...penalties, ...bonuses].map((n) => n.code);
  };

  it('idioma, função e entrosamento: time fechado chega ao topo', () => {
    const chem = computeCsChemistry(cards(...ASTRALIS));
    expect(chem).toMatchObject({ total: 33, languageScore: 12, roleScore: 11, synergyScore: 10, teamLanguage: 'DA', penalties: [], bonuses: [], boost: 5 });
    expect(computeCsChemistry([]).total).toBe(0);
  });

  it('sem IGL e com dois AWPers, cada erro custa o publicado', () => {
    const right = cards('lenda-fallen', 'lenda-cogu', 'lenda-fer', 'lenda-coldzera', 'lenda-taco');
    const twoAwps = [card('base-fa-hen1'), ...right.slice(1)];
    expect(twoAwps.filter((c) => c.role === 'AWP')).toHaveLength(2);
    const chem = computeCsChemistry(twoAwps);
    expect(chem.penalties.map((p) => [p.code, p.points])).toEqual([['SEM_IGL', -NO_IGL_PENALTY], ['DOIS_AWPERS', -DOUBLE_AWP_PENALTY]]);
    expect(chem.total).toBe(chem.languageScore + chem.roleScore + chem.synergyScore - NO_IGL_PENALTY - DOUBLE_AWP_PENALTY);
    expect(squadPower(twoAwps)).toBeLessThan(squadPower(right));
    expect(codes(right)).toEqual([]);
  });

  it('IGL ou coach bilíngue traduz para quem não fala o idioma do time', () => {
    // Três brasileiros, FalleN com inglês, e dev1ce que só fala dinamarquês e inglês.
    const mixed = cards('lenda-fallen', 'lenda-dev1ce', 'base-mibr-nqz', 'base-fa-mlhzin', 'base-fa-danoco');
    expect(codes(mixed)).toEqual(expect.arrayContaining(['IDIOMAS_MISTOS', 'IGL_BILINGUE']));
    const monoglot = cards('base-fa-nicks', 'lenda-dev1ce', 'base-mibr-nqz', 'base-fa-mlhzin', 'base-fa-danoco');
    expect(languagesOf(monoglot.find((c) => c.role === 'IGL')!)).toEqual(['PT-BR']);
    expect(codes(monoglot)).not.toContain('IGL_BILINGUE');
    expect(codes(monoglot, { coachId: 'zews' })).toContain('COACH_BILINGUE');
    expect(codes(monoglot, { coachId: 'zonic' })).not.toContain('COACH_BILINGUE');
    expect(computeCsChemistry(monoglot, { coachId: 'zews' }).total).toBeGreaterThan(computeCsChemistry(monoglot).total);
  });

  it('jogar junto entrosa: meio ponto com 3 partidas, um com 10', () => {
    const squad = cards('lenda-cogu', 'lenda-gla1ve', 'lenda-fer', 'lenda-getright', 'lenda-taco');
    let games: Record<string, number> = {};
    const synergy = () => computeCsChemistry(squad, { pairGames: games }).synergyScore;
    const cold = synergy();
    for (let i = 0; i < 10; i++) games = addPairGames(games, squad);
    expect(Object.values(games)).toEqual(Array(10).fill(10));
    expect(cold).toBeLessThan(synergy());
    expect(synergy()).toBe(10);
    expect(setCoach(club(), 'ninguem').ok).toBe(false);
    expect(toOnlineClub(setCoach(club(), 'zews').state)!.coachId).toBe('zews');
  });
});

describe('Em Chamas', () => {
  it('uma carta por função, a mesma seleção para todo mundo, e outra na semana seguinte', () => {
    const now = Date.UTC(2026, 11, 22);
    expect(weekOf(now)).toBe('2026-W52');
    // Virada de ano: a semana é a da quinta-feira.
    expect([weekOf(Date.UTC(2027, 0, 1)), weekOf(Date.UTC(2027, 0, 4))]).toEqual(['2026-W53', '2027-W01']);
    const team = teamOfTheWeek('2026-W52');
    expect(team.map((p) => p.role)).toEqual(['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR']);
    const other = teamOfTheWeek('2027-W01').map((p) => p.playerId);
    expect(other).not.toEqual(team.map((p) => p.playerId));
    expect(teamOfTheWeek('2026-W52')).toEqual(team);
  });

  it('o bônus vale na partida só durante a semana, e a marca some depois', () => {
    const [star] = teamOfTheWeek('2026-W52');
    const hot = card(`base-${star.playerId}`);
    const skill = (week: string | null) => utLineup([hot], 'u', { week })[0].skill;
    expect(skill('2026-W52') - skill(null)).toBe(FIRE_BOOST);
    const marked = withFire([hot, card('lenda-cogu')], '2026-W52');
    expect(marked[0]).toMatchObject({ isOnFire: true, fireBoost: FIRE_BOOST, totwWeek: '2026-W52' });
    expect(marked[1].isOnFire).toBeUndefined();
    const cold = Array.from({ length: 30 }, (_, i) => `2027-W${String(i + 1).padStart(2, '0')}`)
      .find((w) => !teamOfTheWeek(w).some((p) => p.playerId === star.playerId))!;
    expect(withFire(marked, cold)[0]).toEqual(hot);
  });
});

describe('Cria da Base', () => {
  const played = (over = {}) => ({ playerId: 'fa-danoco', won: true, kills: 60, clutches: 3, rating: 1.4, ...over });

  it('vai de 70 e poucos a 90+ em três etapas, e só com quem jogou', () => {
    const base = getUtTemplate('base-fa-danoco')!;
    expect(base.overall).toBeLessThanOrEqual(75);
    let evo = activateEvolution(createEvolutions(), 'fa-danoco')!;
    expect(advanceEvolutions(evo, [played({ playerId: 'outro' })])).toBe(evo);
    const reached: number[] = [];
    for (let matches = 1; matches <= 60 && evo.active; matches++) {
      const level = evolutionLevel(evo, 'fa-danoco');
      evo = advanceEvolutions(evo, [played()]);
      if (evolutionLevel(evo, 'fa-danoco') > level) reached.push(matches);
    }
    expect(reached).toEqual([3, 9, 19]);
    const overalls = [1, 2, 3, 4].map((l) => getUtTemplate(evolvedTemplateId('fa-danoco', l))!.overall);
    expect(overalls).toEqual([...overalls].sort((a, b) => a - b));
    expect(overalls[3]).toBeGreaterThanOrEqual(90);
    expect(advanceEvolutions(evo, [played()])).toBe(evo);
    expect(activateEvolution(evo, 'fa-danoco')).toBeNull();
    for (const id of ['vitality-zywoo', 'nao-existe', '__proto__']) expect(activateEvolution(createEvolutions(), id)).toBeNull();
    expect(UT_CARD_CATALOG.some((t) => t.templateId.startsWith('cria'))).toBe(false);
  });

  it('no clube: prende a carta, troca pela evoluída na mesma vaga e nunca rebaixa', () => {
    const mine = card('base-fa-danoco');
    let s = give(club(), mine);
    s = setSquadCard(s, mine.role, mine.id).state;
    const started = startEvolution(s, mine.id);
    expect(started.ok).toBe(true);
    s = started.state;
    expect(s.clubCards.find((c) => c.id === mine.id)).toMatchObject({ untradeable: true, quickSellCoins: 0 });
    expect(startEvolution(s, s.clubCards.find((c) => c.overall > 75)?.id ?? 'x').ok).toBe(false);
    const level = (n: number) => ({ active: 'fa-danoco', tracks: { 'fa-danoco': { level: n, progress: { matches: 0, wins: 0, kills: 0, clutches: 0, goodRatings: 0 } } } });
    const credentials = { playerId: 'p', secret: 's' };
    const profile = (n: number) => ({
      id: 'p', clubName: 'Brasa', clubTag: 'BRS', elo: 1100, level: 5, squad: [], attacks: { wins: 0, losses: 0 }, defenses: { wins: 0, losses: 0 },
      rivals: { wins: 0, losses: 0 }, frame: null, evolutions: level(n), defenseSeq: 0,
    });
    s = linkArena(s, credentials, profile(3));
    const evolved = s.clubCards.find((c) => c.playerId === 'fa-danoco')!;
    expect(evolved).toMatchObject({ rarity: 'MVP EVENTO', untradeable: true });
    expect(s.activeSquad[mine.role]).toBe(evolved.id);
    expect(s.clubCards.some((c) => c.id === mine.id)).toBe(false);
    // Servidor zerado, conta nova no nível 1: a carta fica.
    expect(linkArena(s, { ...credentials, playerId: 'q' }, profile(1)).clubCards).toEqual(s.clubCards);

    // Presa à trilha, não vai para DME nem contrato.
    const benched = setSquadCard(s, mine.role, null).state;
    const four = cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz');
    expect(completeSbc(give(benched, ...four), 'base-ao-palco', [...four.map((c) => c.id), evolved.id]).message).toMatch(/Cria da Base/);
    expect(quickSellCards(benched, [evolved.id]).ok).toBe(false);
  });
});

describe('Arena no clube', () => {
  it('nível Faceit de 1 a 10 e ELO: quem defende arrisca metade', () => {
    expect([0, 100, 500, 501, 1000, 1051, 2000, 2001, 3500].map(faceitLevel)).toEqual([1, 1, 1, 2, 4, 5, 9, 10, 10]);
    expect(faceitProgress(1000)).toEqual({ level: 4, floor: 901, ceiling: 1050, toNext: 51 });
    expect(faceitProgress(2500)).toMatchObject({ level: 10, ceiling: null, toNext: null });
    expect(arenaElo(1000, 1000, true)).toEqual({ attacker: 1016, defender: 992 });
    expect(arenaElo(1000, 1000, false)).toEqual({ attacker: 984, defender: 1008 });
    expect(arenaElo(100, 100, false).attacker).toBe(100);
    for (const o of communityOpponents()) {
      expect(o).toMatchObject({ isCommunity: true, level: faceitLevel(o.elo) });
      expect(verifyOnlineClub({ clubName: o.clubName, squad: o.squad })).not.toBeNull();
    }
  });

  it('treino offline roda sem servidor, repete com a mesma seed e não paga nada', () => {
    const s = club();
    const [opponent] = nearestCommunity(s.elo, 1);
    const result = trainOffline(s, opponent.id, metaOf('de_mirage'), 12)!;
    expect(trainOffline(s, opponent.id, metaOf('de_mirage'), 12)).toEqual(result);
    expect(result).toMatchObject({ ranked: false, coins: 0, points: 0, eloDelta: 0, mapId: 'de_mirage', evolutions: null });
    // Treze, ou mais quando vai à prorrogação.
    expect(Math.max(result.scoreYou, result.scoreOpponent)).toBeGreaterThanOrEqual(13);
    expect(result.scoreYou).not.toBe(result.scoreOpponent);
    const after = applyArenaAttack(s, result);
    expect(after.message).toMatch(/treino offline/);
    expect(after.state).toMatchObject({ utCoins: s.utCoins, elo: s.elo, rivalsPoints: 0 });
    expect(after.state.pairGames).toBeUndefined();
    expect(trainOffline(s, 'casa-99', metaOf('de_mirage'))).toBeNull();
  });
});

describe('Major de Fim de Semana', () => {
  const FRIDAY = Date.UTC(2026, 11, 25, 15);
  const HOUR = 3_600_000;
  const round = (i: number, won: boolean) => ({ matchId: `s${i}`, opponentId: `o${i}`, opponentName: `Rival ${i}`, won, scoreYou: won ? 13 : 7, scoreOpponent: won ? 7 : 13 });

  it('abre na sexta ao meio-dia e fecha na segunda às 3h, de Brasília', () => {
    const at = (ms: number) => swissWindow(ms);
    expect([at(FRIDAY - 1).open, at(FRIDAY).open, at(FRIDAY + 63 * HOUR - 1).open, at(FRIDAY + 63 * HOUR).open]).toEqual([false, true, true, false]);
    expect([at(FRIDAY - 1).week, at(FRIDAY).week, at(FRIDAY + 63 * HOUR).week]).toEqual(['2026-12-25', '2026-12-25', '2027-01-01']);
  });

  it('três vitórias classificam, três derrotas eliminam, e os cruzamentos são por campanha', () => {
    for (let bits = 0; bits < 32; bits++) {
      let run = createSwissRun('w');
      for (let i = 0; i < 5; i++) run = recordSwissRound(run, round(i, !!(bits & (1 << i))));
      expect(Math.max(run.wins, run.losses)).toBe(3);
      expect(run.status).toBe(run.wins === 3 ? 'CLASSIFICADO' : 'ELIMINADO');
      expect(recordSwissRound(run, round(9, true))).toBe(run);
    }
    const mine = recordSwissRound(createSwissRun('w'), round(1, true));
    const run = (won: boolean, week = 'w') => recordSwissRound(createSwissRun(week), round(5, won));
    const pool = [
      { id: 'eu', elo: 1000, run: mine }, { id: 'perdeu', elo: 1000, run: run(false) }, { id: 'o1', elo: 1000, run: run(true) },
      { id: 'velho', elo: 1000, run: run(true, 'antes') }, { id: 'certo', elo: 1400, run: run(true) }, { id: 'fora', elo: 1000, run: null },
    ];
    expect(pickSwissOpponent(pool, { id: 'eu', elo: 1000, run: mine }, makeRng(1))?.id).toBe('certo');
    expect(pickSwissOpponent(pool.slice(0, 4), { id: 'eu', elo: 1000, run: mine }, makeRng(1))).toBeNull();
  });

  it('a terceira vitória dá troféu no perfil, moldura e cápsula, uma vez só', () => {
    let s = club();
    let run = createSwissRun('2026-12-25');
    const [opponent] = nearestCommunity(1000, 1);
    let trophy: string | null = null;
    for (let i = 0; i < 3; i++) {
      run = recordSwissRound(run, round(i, true));
      const applied = applySwissPlay(s, {
        matchId: `s${i}`, won: true, mapId: 'de_nuke', scoreYou: 13, scoreOpponent: 7, opponent, eloDelta: 9, elo: 1009, level: 4, coins: 2200, points: 12,
        players: [], ranked: true, evolutions: null, run,
        replay: { matchId: `s${i}`, mapId: 'de_nuke', seed: 1, week: null, attacker: { clubName: 'a', clubTag: 'a', elo: 1, squad: [] }, defender: { clubName: 'b', clubTag: 'b', elo: 1, squad: [] } },
      });
      ({ state: s, trophy } = applied);
      expect(!!trophy).toBe(i === 2);
    }
    expect(s).toMatchObject({ rankingFrame: SWISS_FRAME, unopenedCapsules: { SUICO: 1 }, swiss: { status: 'CLASSIFICADO' } });
    expect(s.utCoins).toBe(25_000 + 3 * 2200 + 12_000);
    expect(s.trophies).toHaveLength(1);
    expect(syncSwissRun(s, run)).toMatchObject({ trophy: null, state: { utCoins: s.utCoins, trophies: s.trophies } });
    // A resposta da última rodada se perdeu: abrir a tela entrega o prêmio.
    expect(syncSwissRun(club(), run).trophy).toBe(trophy);

    const profile = recordMatchToProfile(createProfile(), toProfileMatch(s, 's2', trophy)!);
    expect(profile.trophies).toMatchObject([{ label: trophy, mode: 'UT_SQUAD_BATTLE' }]);
    expect(profile.achievements.PRIMEIRO_TROFEU).toBeDefined();
    // O suíço não é o Major de verdade, nem uma vitória ao vivo.
    expect(profile.achievements.CAMPEAO_DO_MAJOR).toBeUndefined();
    expect(profile.achievements.PRIMEIRA_VITORIA_ONLINE).toBeUndefined();
    expect(toProfileMatch(s, 'nao-existe')).toBeNull();
  });
});

describe('save antigo', () => {
  const stored = (value: unknown) => loadUtState({ getItem: () => JSON.stringify(value), setItem: () => {} });

  it('save da primeira versão abre intacto e já joga as mecânicas novas', () => {
    // O formato do commit cfcf325: nenhum campo novo.
    const { coachId, ...old } = club(8);
    expect(coachId).toBeDefined();
    for (const key of ['unopenedCapsules', 'evolutions', 'arena', 'swiss', 'trophies', 'rankingFrame', 'coachId', 'pairGames']) expect(old).not.toHaveProperty(key);
    const s = stored(old)!;
    expect(s).toEqual(old);
    expect(openCapsule(s, 'MAJOR').ok).toBe(true);
    expect(getSquadChemistry(s).total).toBeGreaterThan(0);
    expect(s.clubCards.some((c) => startEvolution(s, c.id).ok)).toBe(true);
    expect(syncSwissRun(s, createSwissRun('w')).ok).toBe(true);
    expect(trainOffline(s, 'casa-3', metaOf('de_nuke'), 1)).not.toBeNull();
    expect(createSquadBattleMatch(s, s.squadBattles[0].id)).not.toBeNull();
  });

  it('campo que falta ganha padrão e mecânica quebrada some, sem perder moeda nem carta', () => {
    const full = club(9);
    const bare = Object.fromEntries(Object.entries(full).filter(([k]) => ['version', 'seed', 'clubName', 'clubTag', 'utCoins', 'clubCards', 'activeSquad', 'market'].includes(k)));
    const s = stored({
      ...bare, activeSquad: { ...full.activeSquad, AWP: 'sumiu~1' }, evolutions: 'x', arena: { elo: 1 }, swiss: [], trophies: {}, pairGames: 3, unopenedCapsules: null,
    })!;
    expect(s).toMatchObject({ utCoins: 25_000, clubCards: full.clubCards, elo: 1000, division: 'DIV_10', history: [], unopenedPacks: {} });
    expect(s.activeSquad).toEqual({ ...full.activeSquad, AWP: null });
    expect(s.squadBattles).toHaveLength(4);
    for (const key of ['evolutions', 'arena', 'swiss', 'trophies', 'pairGames', 'unopenedCapsules']) expect(s).not.toHaveProperty(key);
    const next = openCapsule(s, 'MAJOR').state.clubCards.map((c) => c.id);
    expect(new Set(next).size).toBe(next.length);
    expect(stored({ version: 2 })).toBeNull();
  });
});

describe('delta', () => {
  it('ida e volta para qualquer par de estados', () => {
    const rng = makeRng(7);
    const value = (depth: number): unknown => {
      const roll = rng();
      if (depth && roll < 0.3) return Object.fromEntries(['id', 'b', 'c', 'd'].filter(() => rng() < 0.7).map((k) => [k, value(depth - 1)]));
      if (depth && roll < 0.55) return Array.from({ length: Math.floor(rng() * 4) }, () => value(depth - 1));
      return roll < 0.7 ? Math.round(rng() * 4) : roll < 0.8 ? null : roll < 0.9 ? `t${Math.floor(rng() * 3)}` : rng() * 10;
    };
    const state = () => compact({ a: value(3), b: value(3), c: value(3) }) as Record<string, unknown>;
    for (let i = 0; i < 3000; i++) {
      const [a, b] = [state(), state()];
      const frozen = JSON.stringify(a);
      const patch = diff(a, b);
      // O patch atravessa a rede em JSON.
      expect(patch ? applyPatch(a, JSON.parse(JSON.stringify(patch))) : a).toEqual(b);
      expect(JSON.stringify(a)).toBe(frozen);
      expect(diff(b, b)).toBeNull();
      // Compactar sobre a base só muda as referências, nunca o conteúdo.
      const reused = compact(b, a);
      expect(reused).toEqual(b);
      expect(diff(a, reused)).toEqual(patch);
      expect(compact(structuredClone(a), a)).toBe(a);
    }
    expect(compact({ a: undefined, b: Number.NaN, c: -0, d: 1.23456, e: [undefined] })).toEqual({ b: null, c: 0, d: 1.235, e: [null] });
  });
});

describe('Squad Battles', () => {
  it('quatro rivais legítimos, do mais fraco ao mais forte', () => {
    const { squadBattles } = club();
    expect(squadBattles.map((b) => b.difficulty)).toEqual(['AMADOR', 'PRO', 'LENDARIO', 'ULTIMATE']);
    for (const b of squadBattles) {
      expect(new Set(b.squad.map((c) => c.role)).size).toBe(5);
      expect(new Set(b.squad.map((c) => c.playerId)).size).toBe(5);
      expect(b.chemistry).toBe(computeUtChemistry(b.squad).total);
      expect(b.chemistry).toBeGreaterThanOrEqual(8);
    }
    expect(squadBattles[3].avgOverall).toBeGreaterThan(squadBattles[0].avgOverall + 6);
    expect(squadBattles[3].rewardCoins).toBeGreaterThan(squadBattles[0].rewardCoins);
  });

  it('joga no 3D até o fim, paga uma vez e renova depois das quatro', () => {
    let s = club();
    const first = s.squadBattles;
    let m = createSquadBattleMatch(s, first[0].id, 'de_mirage')!;
    expect(m.units).toHaveLength(10);
    while (!m.finished) m = tickLiveMatch(m, 20, metaOf('de_mirage'));
    const done = finishSquadBattle(s, m);
    expect(done.record).toMatchObject({ scoreUser: getUserScore(m), scoreOpponent: getOpponentScore(m) });
    expect(done.state.utCoins).toBe(s.utCoins + done.record!.coins);
    expect(done.state.rivalsPoints).toBeGreaterThan(0);
    expect(finishSquadBattle(done.state, m).ok).toBe(false);
    expect(createSquadBattleMatch(done.state, first[0].id)).toBeNull();
    s = done.state;
    for (const b of first.slice(1)) {
      const match = createSquadBattleMatch(s, b.id)!;
      s = finishSquadBattle(s, { ...match, finished: true, winner: 'USER', scoreTR: 13 }).state;
    }
    expect(s.squadBattles.every((b) => !b.result && !first.some((f) => f.id === b.id))).toBe(true);
    expect(s.history).toHaveLength(4);
  });
});

describe('Rivals', () => {
  const result = (won: boolean, id = 'pvp-1'): OnlineMatchResult => ({
    matchId: id, won, forfeit: false, mapId: 'de_nuke', scoreYou: won ? 13 : 9, scoreOpponent: won ? 9 : 13,
    opponent: { clubName: 'Rival', clubTag: 'RVL', elo: 1000, division: 'DIV_10', avgOverall: 80, chemistry: 20 },
    eloDelta: eloDelta(1000, 1000, won), coins: won ? 3500 : 1700, points: won ? 30 : -12, summary: null, highlights: [],
  });

  it('ELO é de soma zero entre iguais, e zebra vale mais', () => {
    expect([eloDelta(1000, 1000, true), eloDelta(1000, 1000, false)]).toEqual([16, -16]);
    expect(eloDelta(1000, 1400, true)).toBeGreaterThan(eloDelta(1400, 1000, true));
    expect(eloDelta(3000, 100, true)).toBe(1);
  });

  it('sobe de divisão, não cai abaixo dela e não conta o mesmo resultado duas vezes', () => {
    let s = club();
    for (let i = 0; i < 3; i++) s = applyOnlineResult(s, result(true, `v${i}`)).state;
    expect(s).toMatchObject({ rivalsPoints: 90, division: 'DIV_9', elo: 1048, record: { wins: 3, losses: 0 } });
    expect(applyOnlineResult(s, result(true, 'v0'))).toMatchObject({ ok: false, state: s });
    for (let i = 0; i < 5; i++) s = applyOnlineResult(s, result(false, `d${i}`)).state;
    expect(s).toMatchObject({ rivalsPoints: 80, division: 'DIV_9' });
    expect(divisionForPoints(0)).toBe('DIV_10');
    expect(divisionForPoints(DIVISION_THRESHOLDS[10])).toBe('ELITE');
  });

  it('amistoso por código e treino não mexem no clube, mesmo que o resultado traga pontos', () => {
    const s = club();
    for (const extra of [{ friendly: true, ranked: false }, { practice: true }, { ranked: false }]) {
      expect(applyOnlineResult(s, { ...result(true, 'sem-pontos'), ...extra }).state).toBe(s);
    }
    expect(applyOnlineResult(s, { ...result(true, 'ranked'), ranked: true }).state).not.toBe(s);
  });
});

// ─── Regras do servidor ──────────────────────────────────────────────────────

describe('regras do PvP', () => {
  const home = cards(...ASTRALIS);
  const away = cards('base-furia-fallen', 'base-furia-molodoy', 'base-furia-yekindar', 'base-furia-kscerato', 'base-furia-yuurih');
  const [homeClub, awayClub] = [utClubInfo('ut-a', 'Casa', 'CASA', 1000), utClubInfo('ut-b', 'Fora', 'FORA', 1000)];
  const start = (orders = {}): LiveMatchState => createLiveMatchFromLineups({
    id: 'pvp-t', mapId: 'de_mirage', opponent: awayClub, stageLabel: 'T', user: utLineup(home, 'a'), rival: utLineup(away, 'b'), userMorale: 70,
    startRound: 1, seed: 9, orders,
  });
  const playRound = (m: LiveMatchState) => {
    let next = m;
    while (next.roundPhase !== 'ended' && !next.finished) next = tickLiveMatch(next, 0.4, metaOf('de_mirage'));
    return next;
  };

  it('espelhar duas vezes devolve a mesma partida', () => {
    let m = playRound(start());
    m = playRound(startNextRound({ ...m, tacticalBonus: 5, userMorale: 74 }));
    const mirrored = mirrorMatch(m, homeClub);
    expect(mirrored.userSide).not.toBe(m.userSide);
    expect(getUserScore(mirrored)).toBe(getOpponentScore(m));
    expect(mirrored.units[0].id).toBe(m.units[5].id);
    expect(mirrored.roundLog[0].winner).not.toBe(m.roundLog[0].winner);
    expect(mirrorMatch(mirrored, awayClub)).toEqual({ ...m, antiStratBonus: 0, coachSpeechBonus: 0, roundBonus: 0 });
  });

  it('o cliente não recebe plano, rota, C4 nem o sorteio do rival', () => {
    const plan = MAP_TACTICAL_PLANS.de_mirage[1];
    const m = { ...start({ trPlanId: plan.id }), quickCall: { side: 'TR' as const, call: 'FAKE' as const } };
    const defender = redactMatch(mirrorMatch(m, homeClub), { comms: [] });
    expect(defender).toMatchObject({ rngState: 0, roundPlanId: '', executeAtClockSec: 0, activePlanId: null, tacticalBonus: 0, quickCall: null, targetSite: 'A' });
    expect(defender.units.slice(5).every((u) => !u.route.length && !u.hasC4 && !u.utilities.length)).toBe(true);
    expect(JSON.stringify(defender)).not.toContain(plan.id);
    const attacker = redactMatch(m, { comms: [] });
    // No PvP nenhuma chamada vira bônus: quem ganha o round é quem joga melhor em campo.
    expect(attacker).toMatchObject({ roundPlanId: plan.id, activePlanId: null, tacticalBonus: 0, rngState: 0 });
    expect(attacker.units.some((u) => u.hasC4)).toBe(true);
  });

  it('a chamada de um lado não chega ao outro, e quem chamou só sabe o efeito no fim do round', () => {
    let m = start();
    while (m.roundElapsedSec < 12) m = tickLiveMatch(m, 0.4, metaOf('de_mirage'));
    m = applyLiveQuickCall(m, 'TR', 'FAKE');
    const call = m.calls![0];
    m = { ...m, calls: [{ ...call, foesThen: 2, foesThere: 1, testedAt: 14, fooled: ['x'], noticedAt: 15, fit: -1 }] };
    const [caller, rival] = m.userSide === 'TR' ? [m, mirrorMatch(m, homeClub)] : [mirrorMatch(m, homeClub), m];
    const secrets = { comms: [] };
    const blind = redactMatch(rival, secrets);
    expect(blind).toMatchObject({ calls: [], quickCall: null });
    for (const hidden of ['hushed', 'noticedClockSec']) expect(blind).not.toHaveProperty(hidden);
    expect(redactMatch(caller, secrets).calls).toEqual([{ ...call, foesThen: 0, foesThere: null, testedAt: null, fooled: [], noticedAt: null }]);
    // `fit` diria se há gente no bomb: também espera o fim do round.
    expect(redactMatch(caller, secrets).calls![0].fit).toBeUndefined();
    expect(redactMatch({ ...caller, roundPhase: 'ended' }, secrets).calls![0]).toMatchObject({ foesThen: 2, fooled: ['x'] });
  });

  it('compra: ECO guarda tudo, FORCE gasta, FULL espera o dinheiro', () => {
    const after = playRound(start());
    const poor = { ...after, units: after.units.map((u) => ({ ...u, alive: false, money: 2500 })) };
    const buy = (type: 'ECO' | 'FORCE' | 'FULL') => startNextRound(poor, { buy: { TR: type, CT: type } }).units;
    expect(buy('ECO').every((u) => u.money === 2500 && WEAPONS[u.weapon].price === 0)).toBe(true);
    // Quem ganhou o round anterior compra o que der; quem perdeu espera a compra cheia.
    const winner = after.roundLog[0].winnerSide;
    expect(buy('FULL').every((u) => (u.side === winner ? u.money < 2500 : u.money === 2500))).toBe(true);
    expect(buy('FORCE').every((u) => u.money < 2500)).toBe(true);
    const wealthy = startNextRound({ ...poor, units: poor.units.map((u) => ({ ...u, money: 9000 })) }, { buy: { TR: 'FULL', CT: 'FULL' } });
    expect(wealthy.units.every((u) => WEAPONS[u.weapon].price >= 1700 && u.armor === 'helmet')).toBe(true);
    expect(startNextRound(start())).toEqual(start());
  });

  it('ler o plano do rival vale para quem defende', () => {
    for (const mapId of MAP_IDS) {
      const plans = MAP_TACTICAL_PLANS[mapId];
      for (const tr of plans) {
        for (const ct of plans) {
          const read = getPlanSite(tr) && getPlanSite(ct) ? (getPlanSite(tr) === getPlanSite(ct) ? -READ_BONUS : READ_BONUS) : 0;
          expect(comparePlans(mapId, tr.id, ct.id)).toBe(tr.winProbBonus - ct.winProbBonus + read);
        }
      }
    }
    expect(comparePlans('de_nuke', null, null)).toBe(0);
  });

  it('confere o elenco pelo catálogo e ignora número inventado', () => {
    const valid: OnlineClub = { clubName: 'Brasa\u0007', clubTag: 'brs', elo: 1100, division: 'DIV_8', squad: away.map((c) => c.id) };
    const checked = verifyOnlineClub({ ...valid, avgOverall: 99, chemistry: 33 })!;
    expect(checked.profile).toMatchObject({ clubName: 'Brasa', clubTag: 'BRS', avgOverall: averageOverall(away) });
    expect(checked.profile.chemistry).toBe(computeUtChemistry(away).total);
    const ids = valid.squad;
    for (const squad of [ids.slice(1), [...ids.slice(1), ids[1]], [...ids.slice(1), 'base-inventado~1'], [...ids.slice(0, 4), 'foil-furia-kscerato~2'], 'x', [1, 2, 3, 4, 5]]) {
      expect(verifyOnlineClub({ ...valid, squad })).toBeNull();
    }
    for (const junk of [null, 7, 'oi', {}, { ...valid, clubName: '  ' }]) expect(verifyOnlineClub(junk)).toBeNull();
  });

  it('a carta evoluída joga online com os atributos do nível que a conta tem', () => {
    const squad = ['cria4-fa-danoco', 'base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-mibr-nqz'].map((id) => `${id}~1`);
    const enter = (level: number) => {
      const track = { level, progress: { matches: 0, wins: 0, kills: 0, clutches: 0, goodRatings: 0 } };
      return utLineup(verifyOnlineClub({ clubName: 'Brasa', squad }, { active: null, tracks: { 'fa-danoco': track } })!.squad, 'a')[0];
    };
    const [grown, claimed] = [enter(4), enter(1)];
    expect(grown.attributes).toEqual(getUtTemplate('cria4-fa-danoco')!.attributes);
    // Nível que a conta não tem não vale: entra a carta original, nos atributos também.
    expect(claimed.attributes).toEqual(getUtTemplate('base-fa-danoco')!.attributes);
    // Em campo: ela varia menos de um dia para o outro e troca mais o companheiro.
    expect(formSwing(grown.attributes)).toBeLessThan(formSwing(claimed.attributes) - 0.2);
    expect(tradeChance(grown.attributes, 0.6)).toBeGreaterThan(tradeChance(claimed.attributes, 0.6) + 0.1);
  });
});

// ─── Servidor de verdade, com sockets de verdade ─────────────────────────────

describe('servidor PvP', () => {
  const onlineClub = (seed: number, name: string): OnlineClub => ({ ...toOnlineClub(club(seed))!, clubName: name });

  async function pair(url: string) {
    const [a, b] = [new Wire(url), new Wire(url)];
    await Promise.all([a.open(), b.open()]);
    a.send({ type: 'CREATE_ROOM', club: onlineClub(1, 'Alfa') });
    const { roomCode } = await a.next('ROOM_CREATED');
    expect(roomCode).toMatch(/^[A-Z2-9]{6}$/);
    b.send({ type: 'JOIN_ROOM', roomCode: roomCode.toLowerCase(), club: onlineClub(2, 'Bravo') });
    const [joinedA, joinedB] = await Promise.all([a.next('ROOM_JOINED'), b.next('ROOM_JOINED')]);
    expect([joinedA.opponent.clubName, joinedB.opponent.clubName]).toEqual(['Bravo', 'Alfa']);
    return { a, b, roomCode, tokens: { a: joinedA.token, b: joinedB.token } };
  }

  async function veto(a: Wire, b: Wire) {
    for (let bans = 0; bans < 6; bans++) {
      const [va, vb] = await Promise.all([a, b].map((w) => w.next('VETO_STATE', (m) => m.veto.steps.length === bans)));
      expect(va.yourTurn).toBe(!vb.yourTurn);
      expect(va.veto.available).toEqual(vb.veto.available);
      const [turn, waiting] = va.yourTurn ? [a, b] : [b, a];
      if (bans === 0) {
        waiting.send({ type: 'VETO_BAN', mapId: va.veto.available[0] });
        expect((await waiting.next('ERROR')).code).toBe('NOT_YOUR_TURN');
      }
      turn.send({ type: 'VETO_BAN', mapId: va.veto.available[0] });
    }
    const [da, db] = await Promise.all([a, b].map((w) => w.next('VETO_STATE', (m) => m.veto.completed)));
    expect(da.veto.pickedMaps).toEqual(db.veto.pickedMaps);
    expect(da.veto.steps).toHaveLength(7);
    return da.veto.pickedMaps[0];
  }

  it('sala → veto BO1 → freeze secreto → round no servidor → chamada rápida → pausa agendada', async (t) => {
    const { url } = await boot(t, { simSpeed: 3, freezeMs: 10_000, vetoTurnMs: 15_000 });
    const { a, b } = await pair(url);
    const mapId = await veto(a, b);

    const [fa, fb] = await Promise.all([a.next('FREEZE_START'), b.next('FREEZE_START')]);
    expect([fa.mapId, fa.round, fb.round]).toEqual([mapId, 1, 1]);
    expect(new Set([fa.side, fb.side])).toEqual(new Set(['TR', 'CT']));
    expect(fa.secondsLeft).toBe(10);
    const [tr, ct] = fa.side === 'TR' ? [a, b] : [b, a];
    tr.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FORCE', opening: 'CHAMADA_FALSA' });
    expect((await tr.next('ERROR', (m) => m.code === 'BAD_MESSAGE')).message).toMatch(/chamada/);
    tr.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FORCE', opening: 'VAI_B' });
    await tr.next('FREEZE_ACK', (m) => m.opening === 'VAI_B');
    await ct.next('OPPONENT_READY');
    ct.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'ECO', opening: 'DEFAULT' });

    // Os dois lados recebem o mesmo instantâneo, cada um na sua perspectiva.
    const live = await tr.next('MATCH_STATE', (m) => m.phase === 'LIVE');
    const other = await ct.next('MATCH_STATE', (m) => m.seq === live.seq);
    expect(live.match).toMatchObject({ mapId, round: 1, userSide: 'TR', rngState: 0 });
    expect([live.opening, other.opening]).toEqual(['VAI_B', 'DEFAULT']);
    expect(other.match).toMatchObject({ mapId, round: 1, userSide: 'CT', roundClockSec: live.match.roundClockSec });
    expect(other.match.units.slice(5).map((u) => u.id)).toEqual(live.match.units.slice(0, 5).map((u) => u.id));
    // A ECO do CT foi respeitada e a chamada do TR não vazou em mensagem nenhuma.
    expect(other.match.units.slice(0, 5).every((u) => u.weapon === 'USP-S' && u.money === 800)).toBe(true);
    expect(JSON.stringify(ct.log)).not.toContain('VAI_B');
    await tr.next('MATCH_STATE', (m) => m.phase === 'LIVE' && m.match.roundClockSec < live.match.roundClockSec);

    tr.send({ type: 'QUICK_CALL', call: 'SAVE' });
    expect(await tr.next('QUICK_CALL_ACK')).toMatchObject({ call: 'SAVE', round: 1 });
    const saving = await tr.next('MATCH_STATE', (m) => m.match.quickCall?.call === 'SAVE');
    expect(saving.match.liveComms.some((c) => c.speaker === 'IGL' && /save/i.test(c.text))).toBe(true);
    const enemyView = await ct.next('MATCH_STATE', (m) => m.seq === saving.seq);
    expect(enemyView.match.quickCall).toBeNull();
    expect(enemyView.match.liveComms.some((c) => c.speaker === 'IGL')).toBe(false);

    // Com o round rolando a pausa fica marcada para o freeze-time, os dois sabem, e o round segue.
    ct.send({ type: 'REQUEST_TIMEOUT' });
    const [mine, theirs] = await Promise.all([ct.next('TIMEOUT_SCHEDULED'), tr.next('TIMEOUT_SCHEDULED')]);
    expect(mine).toMatchObject({ by: 'YOU', timeoutsLeft: { you: 3, opponent: 4 } });
    expect(theirs).toMatchObject({ by: 'OPPONENT', timeoutsLeft: { you: 4, opponent: 3 } });
    expect(await tr.next('MATCH_STATE', (m) => m.pauseNext.opponent)).toMatchObject({ phase: 'LIVE', pause: null, match: { paused: false } });
    ct.send({ type: 'REQUEST_TIMEOUT' });
    await ct.next('ERROR', (m) => /já pediu/.test(m.message));
    ct.send({ type: 'RESUME_TIMEOUT' });
    await ct.next('ERROR', (m) => /Não há pausa/.test(m.message));

    // Acabou o round: a pausa começa com o freeze-time, e só acaba antes da hora quando os dois disserem.
    const [start, seen] = await Promise.all([ct.next('TIMEOUT_START'), tr.next('TIMEOUT_START')]);
    expect(start).toMatchObject({ by: 'YOU', secondsLeft: 30 });
    expect(seen).toMatchObject({ by: 'OPPONENT', secondsLeft: 30 });
    expect(tr.log.findIndex((m) => m.type === 'FREEZE_START' && m.round === 2)).toBeLessThan(tr.log.indexOf(seen));
    const frozen = await tr.next('MATCH_STATE', (m) => m.phase === 'TIMEOUT');
    expect(frozen).toMatchObject({ pause: { by: 'OPPONENT', ready: { you: false, opponent: false } }, match: { paused: true } });
    ct.send({ type: 'RESUME_TIMEOUT' });
    await tr.next('MATCH_STATE', (m) => m.pause?.ready.opponent === true && !m.pause.ready.you);
    // Dá para combinar a jogada com o relógio parado.
    tr.send({ type: 'FREEZE_DECISION', round: 2, buyType: 'ECO', opening: 'SPLIT_A' });
    await tr.next('FREEZE_ACK', (m) => m.round === 2);
    expect(tr.log.some((m) => m.type === 'TIMEOUT_END')).toBe(false);
    const mark = tr.log.length;
    tr.send({ type: 'RESUME_TIMEOUT' });
    await Promise.all([ct.next('TIMEOUT_END'), tr.next('TIMEOUT_END')]);
    const back = await tr.next('MATCH_STATE', (m) => m.phase === 'FREEZE', mark);
    // O freeze-time volta de onde parou.
    expect(back.secondsLeft).toBeGreaterThanOrEqual(9);
    // Dentro dele, a pausa é na hora.
    const from = tr.log.length;
    tr.send({ type: 'REQUEST_TIMEOUT' });
    expect(await tr.next('TIMEOUT_START', () => true, from)).toMatchObject({ by: 'YOU', timeoutsLeft: { you: 3, opponent: 3 } });
    a.socket.close();
    b.socket.close();
  }, LIMIT);

  it('limita as pausas em quatro por time, joga até o fim e entrega o mesmo placar aos dois', async (t) => {
    const { url } = await boot(t, { simSpeed: 400, timeoutMs: 30 });
    const { a, b } = await pair(url);
    // Uma por round, seis vezes: as duas últimas são recusadas.
    const asked = new Set<number>();
    a.socket.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data)) as ServerMessage;
      if (m.type === 'MATCH_STATE' && m.phase === 'LIVE' && asked.size < 6 && !asked.has(m.match.round)) {
        asked.add(m.match.round);
        a.send({ type: 'REQUEST_TIMEOUT' });
      }
    });
    // Ninguém age: veto, freeze e pausa andam pelo relógio.
    const [ra, rb] = await Promise.all([a.next('MATCH_END'), b.next('MATCH_END')]).then((ends) => ends.map((e) => e.result));
    expect(a.log.filter((m) => m.type === 'VETO_STATE' && m.autoBan)).toHaveLength(6);
    expect(a.log.filter((m) => m.type === 'TIMEOUT_START').length).toBe(4);
    expect(a.log.filter((m) => m.type === 'ERROR' && m.code === 'NO_TIMEOUTS')).toHaveLength(2);
    expect(ra.won).toBe(!rb.won);
    expect([ra.scoreYou, ra.scoreOpponent]).toEqual([rb.scoreOpponent, rb.scoreYou]);
    // O servidor sorteia a partida, e ela pode ir para a prorrogação.
    expect(isMapOver(ra.scoreYou, ra.scoreOpponent)).toBe(true);
    expect(ra.eloDelta + rb.eloDelta).toBe(0);
    expect(ra.summary!.players).toHaveLength(10);
    expect(ra.summary!.mvp.nick).toBe(rb.summary!.mvp.nick);
    expect(ra.forfeit).toBe(false);
    const applied = applyOnlineResult(club(1), ra).state;
    expect(applied.elo).toBe(1000 + ra.eloDelta);
    const sides = a.log.flatMap((m) => (m.type === 'FREEZE_START' ? [[m.round, m.side] as const] : []));
    const first = sides[0][1];
    for (const [round, side] of sides) expect(side === first).toBe(swapsBy(round) % 2 === 0);
  }, LIMIT);

  it('queda pausa a partida, a chave traz o jogador de volta e a ausência longa perde', async (t) => {
    const { url } = await boot(t, { simSpeed: 1, reconnectGraceMs: 1200 });
    const { a, b, roomCode, tokens } = await pair(url);
    await b.next('MATCH_STATE', (m) => m.phase === 'LIVE');
    a.socket.close();
    expect((await b.next('OPPONENT_DISCONNECTED')).graceSeconds).toBeGreaterThan(0);
    const paused = await b.next('MATCH_STATE', (m) => !m.opponentConnected);
    expect(paused.match.paused).toBe(true);

    const intruder = new Wire(url);
    await intruder.open();
    intruder.send({ type: 'REJOIN', roomCode, token: 'chute' });
    expect((await intruder.next('ERROR')).code).toBe('ROOM_NOT_FOUND');
    intruder.send({ type: 'JOIN_ROOM', roomCode, club: onlineClub(3, 'Intruso') });
    await intruder.next('ERROR', (m) => m.code === 'ROOM_FULL');

    const back = new Wire(url);
    await back.open();
    back.send({ type: 'REJOIN', roomCode, token: tokens.a });
    await Promise.all([back.next('ROOM_JOINED'), b.next('OPPONENT_RECONNECTED')]);
    const resumed = await back.next('MATCH_STATE', (m) => m.phase === 'LIVE');
    expect(paused.match.roundClockSec - resumed.match.roundClockSec).toBeLessThan(1);

    back.socket.close();
    const { result } = await b.next('MATCH_END');
    // Sala por código é amistoso: a ausência longa encerra a partida, mas não tira nem dá ELO.
    expect(result).toMatchObject({ won: true, forfeit: true, friendly: true, ranked: false, eloDelta: 0, points: 0 });
  }, LIMIT);

  it('quem volta no freeze encontra a decisão ainda trancada', async (t) => {
    const { url } = await boot(t, { freezeMs: 10_000 });
    const { a, b, roomCode, tokens } = await pair(url);
    await Promise.all([a.next('FREEZE_START'), b.next('FREEZE_START')]);
    a.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'ECO', opening: 'DEFAULT' });
    await b.next('OPPONENT_READY');
    a.socket.close();
    await b.next('OPPONENT_DISCONNECTED');
    const back = new Wire(url);
    await back.open();
    back.send({ type: 'REJOIN', roomCode, token: tokens.a });
    expect(await back.next('FREEZE_ACK')).toMatchObject({ round: 1, buyType: 'ECO', opening: 'DEFAULT' });
    expect(back.log.some((m) => m.type === 'FREEZE_START')).toBe(true);
    expect(back.log.some((m) => m.type === 'OPPONENT_READY')).toBe(false);
  }, LIMIT);

  it('pareia pela fila e aguenta mensagem malformada sem cair', async (t) => {
    const { url, stats } = await boot(t, { queueTimeoutMs: 400, vetoTurnMs: 15_000 });
    const wires = [new Wire(url), new Wire(url), new Wire(url)];
    await Promise.all(wires.map((w) => w.open()));
    const [a, b, far] = wires;
    for (const junk of ['{', 'null', '[]', '7', '{"type":"__proto__"}', '{"type":"constructor"}', '{"type":"VETO_BAN"}']) a.socket.send(junk);
    a.send({ type: 'JOIN_QUEUE', club: { ...onlineClub(1, 'Alfa'), squad: ['x'] } });
    expect((await a.next('ERROR', (m) => m.code === 'BAD_SQUAD')).message).toMatch(/cinco/);
    far.send({ type: 'JOIN_QUEUE', club: { ...onlineClub(3, 'Longe'), elo: 3000, division: 'ELITE' } });
    a.send({ type: 'JOIN_QUEUE', club: onlineClub(1, 'Alfa') });
    await a.next('QUEUED');
    a.send({ type: 'JOIN_QUEUE', club: onlineClub(1, 'Alfa') });
    await a.next('ERROR', (m) => m.code === 'ALREADY_IN_ROOM');
    b.send({ type: 'JOIN_QUEUE', club: { ...onlineClub(2, 'Bravo'), elo: 1040 } });
    expect((await a.next('ROOM_JOINED')).opponent.clubName).toBe('Bravo');
    await far.next('QUEUE_TIMEOUT');
    expect(stats()).toMatchObject({ rooms: 1, queue: 0, clients: 3 });
  }, LIMIT);

  // ─── O cliente do navegador contra o servidor ──────────────────────────────

  function browser(url: string, seed: number, callbacks: OnlineCallbacks) {
    const state = club(seed);
    return createUtOnlineClient({ url, club: toOnlineClub(state)!, callbacks, fallbackBattles: () => state.squadBattles, reconnectDelayMs: 20, connectTimeoutMs: LIMIT });
  }

  it('onlineClient joga pela sala, reconecta sozinho e recebe o resultado', async (t) => {
    const { url } = await boot(t, { simSpeed: 400, vetoTurnMs: 200 });
    const rounds = new Set<number>();
    const statuses: string[] = [];
    const sessions: (OnlineSession | null)[] = [];
    const sockets: WebSocket[] = [];
    vi.stubGlobal('WebSocket', class extends WebSocket { constructor(at: string) { super(at); sockets.push(this); } });
    let dropped = false;
    const results: OnlineMatchResult[] = [];
    const onMatchEnd = (r: OnlineMatchResult) => void results.push(r);
    const guest = browser(url, 2, { onMatchEnd, onVeto: (v) => { if (v.yourTurn) guest.banMap(v.veto.available[0]); } });
    const host = browser(url, 1, {
      onStatus: (s) => statuses.push(s), onMatchEnd,
      onRoomCreated: (code) => guest.joinRoom(` ${code.toLowerCase()} `),
      onSession: (s) => sessions.push(s),
      onVeto: (v) => { if (v.yourTurn) host.banMap(v.veto.available[0]); },
      onFreezeStart: (f) => {
        rounds.add(f.round);
        host.decideFreeze(f.round, 'FULL', 'DEFAULT');
        // Uma queda de rede no meio: a conexão de quem criou a sala, que foi a primeira, fecha.
        // Uma vez só: quem volta durante o freeze recebe o FREEZE_START de novo.
        if (f.round === 3 && !dropped) {
          dropped = true;
          sockets[0].close();
        }
      },
    });
    host.createRoom();
    await until(() => results.length === 2, 'os dois receberem o resultado');
    expect(results[0].won).toBe(!results[1].won);
    expect(rounds.size).toBeGreaterThanOrEqual(13);
    expect(statuses).toEqual(['CONNECTING', 'WAITING_FRIEND', 'PLAYING', 'RECONNECTING', 'PLAYING', 'FINISHED']);
    // A chave para recarregar a página: chega com a sala, é a mesma na volta, e some com o resultado.
    expect(sessions.at(-1)).toBeNull();
    expect(new Set(sessions.slice(0, -1).map((s) => s!.token)).size).toBe(1);
  }, LIMIT);

  it('sem servidor ou sem adversário, cai para os Squad Battles', async (t) => {
    const queueUp = (url: string) => {
      const ends: { reason: FallbackReason; battles: number; status: string }[] = [];
      const c = browser(url, 1, { onFallback: ({ reason, battles }) => void ends.push({ reason, battles: battles.length, status: c.status }) });
      c.joinQueue();
      return ends;
    };
    const { url, close } = await boot(t, { queueTimeoutMs: 60 });
    const alone = queueUp(url);
    await until(() => alone.length > 0, 'a fila desistir');
    expect(alone).toEqual([{ reason: 'QUEUE_TIMEOUT', battles: 4, status: 'FALLBACK' }]);
    await close();
    for (const nowhere of [url, 'isto não é url']) {
      const ends = queueUp(nowhere);
      await arrives(() => ends.length > 0);
      expect(ends).toEqual([{ reason: 'SERVER_UNREACHABLE', battles: 4, status: 'FALLBACK' }]);
    }
  }, LIMIT);
});
