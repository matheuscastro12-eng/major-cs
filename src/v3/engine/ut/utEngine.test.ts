import { afterEach, describe, expect, it } from 'vitest';
import { startUtMatchServer } from '../../../../server/ut-match-server.mjs';
import type { UtServerHandle, UtServerOptions } from '../../../../server/ut-match-server.mjs';
import { makeRng } from '../../../engine/rng.ts';
import { findPlan, MAP_IDS, MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapMeta } from '../../types.ts';
import {
  createLiveMatchFromLineups, getOpponentScore, getPlanSite, getUserScore, startNextRound, tickLiveMatch, WEAPONS,
} from '../liveMatch.ts';
import type { SaveStorage } from '../storage.ts';
import { cardFromId, createUtCard, getUtTemplate, UT_CARD_CATALOG } from './cards.ts';
import { createUtOnlineClient } from './onlineClient.ts';
import type { FallbackReason, OnlineCallbacks, OnlineSession } from './onlineClient.ts';
import type { ClientMessage, OnlineClub, OnlineMatchResult, ServerMessage } from './protocol.ts';
import { comparePlans, eloDelta, mirrorMatch, READ_BONUS, redactMatch, utClubInfo, utLineup, verifyOnlineClub } from './pvp.ts';
import { rollPack } from './store.ts';
import {
  applyOnlineResult, AUCTION_TAX, auctionPriceRange, autoBuildSquad, buyNowAuction, completeSbc, computeUtChemistry, createSquadBattleMatch,
  createUtState, DIVISION_THRESHOLDS, divisionForPoints, evaluateSbc, finishSquadBattle, getActiveSquad, getUtPack, listCardOnAuction,
  loadUtState, minNextBid, openUtPack, packChanceOf, placeAuctionBid, quickSellCards, saveUtState, setSquadCard, squadPower, tickAuctionMarket,
  toOnlineClub, UT_PACK_CATALOG, UT_RARITIES, UT_SAVE_KEY, UT_SBC_CATALOG, utMarketValue,
} from './utEngine.ts';
import type { UtCard, UtState } from './utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (mapId: string) => metaFiles[`/public/maps3d/${mapId}_meta.json`];

let copies = 0;
const card = (templateId: string): UtCard => {
  const template = getUtTemplate(templateId);
  if (!template) throw new Error(`modelo desconhecido: ${templateId}`);
  return createUtCard(template, 1, `t${++copies}`);
};
const cards = (...ids: string[]) => ids.map(card);
const club = (seed = 5): UtState => createUtState({ clubName: 'Brasa', clubTag: 'brs', seed });
const give = (state: UtState, ...added: UtCard[]): UtState => ({ ...state, clubCards: [...state.clubCards, ...added] });
const ASTRALIS = ['lenda-gla1ve', 'lenda-dev1ce', 'lenda-dupreeh', 'lenda-magisk', 'lenda-xyp9x'];

describe('clube e cartas', () => {
  it('começa com 85 mil moedas, ELO 1000 e quinteto completo', () => {
    const s = club();
    expect(s).toMatchObject({ utCoins: 85_000, elo: 1000, division: 'DIV_10', rivalsPoints: 0, clubTag: 'BRS' });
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
    const clash = computeUtChemistry(cards('base-vitality-zywoo', 'base-mouz-torzsi', 'base-g2-sunpayus', 'base-virtuspro-b1st', 'base-furia-molodoy'));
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
    expect(UT_PACK_CATALOG.map((p) => p.price)).toEqual([7_500, 25_000, 65_000, 95_000]);
    expect(packChanceOf(getUtPack('LENDAS_BR')!, 'LENDA')).toBeCloseTo(1 - 0.88 ** 3, 10);
  });

  it('cobra, entrega cartas novas e repete com a mesma seed', () => {
    const s = club();
    const opened = openUtPack(s, 'OURO_RMR', 42);
    expect(opened.ok).toBe(true);
    expect(opened.cards).toHaveLength(4);
    expect(opened.state.utCoins).toBe(60_000);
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
  const u23 = () => cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-fa-nqz', 'base-fa-danoco');

  it('explica cada critério que falta', () => {
    const weak = evaluateSbc(sbc('lenda-do-major'), cards('base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-fa-nqz', 'base-fa-danoco'));
    expect(weak.valid).toBe(false);
    expect(weak.reasons.join(' ')).toMatch(/Overall médio/);
    expect(weak.reasons.join(' ')).toMatch(/0 de 3 cartas com raridade MVP EVENTO/);
    expect(evaluateSbc(sbc('base-ao-palco'), u23().slice(0, 4)).reasons[0]).toMatch(/cinco cartas/);
    // Danoco tem 29 anos: quatro sub-23 bastam, três não.
    expect(evaluateSbc(sbc('brasil-sub23'), u23()).valid).toBe(true);
    const old = evaluateSbc(sbc('brasil-sub23'), cards('base-fa-nicks', 'base-fa-lucas1', 'base-fa-mlhzin', 'base-fa-nqz', 'base-fa-wood7'));
    expect(old.reasons.some((r) => r.startsWith('3 de 4'))).toBe(true);
  });

  it('todos os DMEs têm solução com cartas do catálogo', () => {
    const solutions: Record<string, string[]> = {
      'base-ao-palco': ['base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-fa-nqz', 'base-fa-danoco'],
      'brasil-sub23': ['base-fa-nicks', 'base-fa-juve', 'base-fa-mlhzin', 'base-fa-nqz', 'base-fa-danoco'],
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
    const defender = redactMatch(mirrorMatch(m, homeClub), { planId: null, comms: [] });
    expect(defender).toMatchObject({ rngState: 0, roundPlanId: '', executeAtClockSec: 0, activePlanId: null, tacticalBonus: 0, quickCall: null, targetSite: 'A' });
    expect(defender.units.slice(5).every((u) => !u.route.length && !u.hasC4 && !u.utilities.length)).toBe(true);
    expect(JSON.stringify(defender)).not.toContain(plan.id);
    const attacker = redactMatch(m, { planId: plan.id, comms: [] });
    expect(attacker).toMatchObject({ roundPlanId: plan.id, activePlanId: plan.id, tacticalBonus: plan.winProbBonus, rngState: 0 });
    expect(attacker.units.some((u) => u.hasC4)).toBe(true);
  });

  it('compra: ECO guarda tudo, FORCE gasta, FULL espera o dinheiro', () => {
    const after = playRound(start());
    const poor = { ...after, units: after.units.map((u) => ({ ...u, alive: false, money: 2500 })) };
    const buy = (type: 'ECO' | 'FORCE' | 'FULL') => startNextRound(poor, { buy: { TR: type, CT: type } }).units;
    expect(buy('ECO').every((u) => u.money === 2500 && WEAPONS[u.weapon].price === 0)).toBe(true);
    expect(buy('FULL').every((u) => u.money === 2500)).toBe(true);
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
    expect(checked.profile).toMatchObject({ clubName: 'Brasa', clubTag: 'BRS', avgOverall: 85.4 });
    expect(checked.profile.chemistry).toBe(computeUtChemistry(away).total);
    const ids = valid.squad;
    for (const squad of [ids.slice(1), [...ids.slice(1), ids[1]], [...ids.slice(1), 'base-inventado~1'], [...ids.slice(0, 4), 'foil-furia-kscerato~2'], 'x', [1, 2, 3, 4, 5]]) {
      expect(verifyOnlineClub({ ...valid, squad })).toBeNull();
    }
    for (const junk of [null, 7, 'oi', {}, { ...valid, clubName: '  ' }]) expect(verifyOnlineClub(junk)).toBeNull();
  });
});

// ─── Servidor de verdade, com sockets de verdade ─────────────────────────────

/** Cliente cru do protocolo: guarda tudo o que chegou e espera por mensagens. */
class Wire {
  readonly socket: WebSocket;
  readonly log: ServerMessage[] = [];
  private waiters: (() => void)[] = [];

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.onmessage = (e) => {
      this.log.push(JSON.parse(String(e.data)) as ServerMessage);
      for (const wake of this.waiters.splice(0)) wake();
    };
  }

  open() {
    return new Promise<void>((resolve, reject) => {
      this.socket.onopen = () => resolve();
      this.socket.onerror = () => reject(new Error('sem conexão'));
    });
  }

  send(message: ClientMessage | Record<string, unknown>) {
    this.socket.send(JSON.stringify(message));
  }

  /** Primeira mensagem do tipo, a partir da posição from, que passa no filtro. */
  async next<T extends ServerMessage['type']>(
    type: T, test: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const limit = Date.now() + 8000;
    for (;;) {
      const found = this.log.slice(from).find((m) => m.type === type && test(m as Extract<ServerMessage, { type: T }>));
      if (found) return found as Extract<ServerMessage, { type: T }>;
      if (Date.now() > limit) throw new Error(`${type} não chegou. Últimas: ${this.log.slice(-5).map((m) => m.type).join(', ')}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 250);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }
}

describe('servidor PvP', () => {
  let server: UtServerHandle | null = null;
  const boot = async (options: UtServerOptions = {}) => {
    server = await startUtMatchServer(0, { tickMs: 10, simSpeed: 20, ...options });
    return server;
  };
  afterEach(async () => {
    await server?.close();
    server = null;
  });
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

  it('sala → veto BO1 → freeze secreto → round no servidor → chamada rápida → timeout', async () => {
    const { url } = await boot({ simSpeed: 3 });
    const { a, b } = await pair(url);
    const mapId = await veto(a, b);

    const [fa, fb] = await Promise.all([a.next('FREEZE_START'), b.next('FREEZE_START')]);
    expect([fa.mapId, fa.round, fb.round]).toEqual([mapId, 1, 1]);
    expect(new Set([fa.side, fb.side])).toEqual(new Set(['TR', 'CT']));
    expect(fa.secondsLeft).toBe(10);
    const [tr, ct] = fa.side === 'TR' ? [a, b] : [b, a];
    const plan = MAP_TACTICAL_PLANS[mapId][0];
    tr.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FORCE', planId: 'plano-falso' });
    expect((await tr.next('ERROR', (m) => m.code === 'BAD_MESSAGE')).message).toMatch(/plano/);
    tr.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FORCE', planId: plan.id });
    await tr.next('FREEZE_ACK', (m) => m.planId === plan.id);
    await ct.next('OPPONENT_READY');
    ct.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'ECO', planId: null });

    // Os dois lados recebem o mesmo instantâneo, cada um na sua perspectiva.
    const live = await tr.next('MATCH_STATE', (m) => m.phase === 'LIVE');
    const other = await ct.next('MATCH_STATE', (m) => m.seq === live.seq);
    expect(live.match).toMatchObject({ mapId, round: 1, userSide: 'TR', activePlanId: plan.id, rngState: 0 });
    expect(other.match).toMatchObject({ mapId, round: 1, userSide: 'CT', activePlanId: null, roundClockSec: live.match.roundClockSec });
    expect(other.match.units.slice(5).map((u) => u.id)).toEqual(live.match.units.slice(0, 5).map((u) => u.id));
    // A ECO do CT foi respeitada e o plano do TR não vazou em mensagem nenhuma.
    expect(other.match.units.slice(0, 5).every((u) => u.weapon === 'USP-S' && u.money === 800)).toBe(true);
    expect(JSON.stringify(ct.log)).not.toContain(plan.id);
    await tr.next('MATCH_STATE', (m) => m.phase === 'LIVE' && m.match.roundClockSec < live.match.roundClockSec);

    tr.send({ type: 'QUICK_CALL', call: 'SAVE' });
    expect(await tr.next('QUICK_CALL_ACK')).toMatchObject({ call: 'SAVE', round: 1 });
    const saving = await tr.next('MATCH_STATE', (m) => m.match.quickCall?.call === 'SAVE');
    expect(saving.match.liveComms.some((c) => c.speaker === 'IGL' && /save/i.test(c.text))).toBe(true);
    const enemyView = await ct.next('MATCH_STATE', (m) => m.seq === saving.seq);
    expect(enemyView.match.quickCall).toBeNull();
    expect(enemyView.match.liveComms.some((c) => c.speaker === 'IGL')).toBe(false);

    // Quem pede o timeout é o segundo lado, que a engine só entende espelhado.
    ct.send({ type: 'REQUEST_TIMEOUT' });
    const [mine, theirs] = await Promise.all([ct.next('TIMEOUT_START'), tr.next('TIMEOUT_START')]);
    expect(mine).toMatchObject({ by: 'YOU', secondsLeft: 30, timeoutsLeft: { you: 1, opponent: 2 } });
    expect(theirs).toMatchObject({ by: 'OPPONENT', timeoutsLeft: { you: 2, opponent: 1 } });
    const frozen = await tr.next('MATCH_STATE', (m) => m.phase === 'TIMEOUT');
    expect(frozen.match.paused).toBe(true);
    tr.send({ type: 'RESUME_TIMEOUT' });
    await tr.next('ERROR', (m) => m.code === 'NOT_ALLOWED');
    const mark = ct.log.length;
    const answer = MAP_TACTICAL_PLANS[mapId][1];
    ct.send({ type: 'RESUME_TIMEOUT', planId: answer.id });
    await Promise.all([ct.next('TIMEOUT_END'), tr.next('TIMEOUT_END')]);
    const resumed = await ct.next('MATCH_STATE', (m) => m.phase === 'LIVE', mark);
    expect(resumed.match).toMatchObject({ activePlanId: answer.id, activeCalloutLabel: findPlan(mapId, answer.id)!.name, paused: false });
    // O relógio não andou durante a pausa.
    expect(frozen.match.roundClockSec - resumed.match.roundClockSec).toBeLessThan(1);
    expect(JSON.stringify(tr.log)).not.toContain(`"activePlanId":"${answer.id}"`);
    a.socket.close();
    b.socket.close();
  }, 20_000);

  it('limita os timeouts, joga até o fim e entrega o mesmo placar aos dois', async () => {
    const { url } = await boot({ simSpeed: 400, freezeMs: 20, timeoutMs: 30, vetoTurnMs: 20 });
    const { a, b } = await pair(url);
    const asked = { count: 0 };
    a.socket.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data)) as ServerMessage;
      if (m.type === 'MATCH_STATE' && m.phase === 'LIVE' && asked.count < 6) {
        asked.count++;
        a.send({ type: 'REQUEST_TIMEOUT' });
      }
    });
    // Ninguém age: veto, freeze e timeout andam pelo relógio.
    const [ra, rb] = await Promise.all([a.next('MATCH_END'), b.next('MATCH_END')]).then((ends) => ends.map((e) => e.result));
    expect(a.log.filter((m) => m.type === 'VETO_STATE' && m.autoBan)).toHaveLength(6);
    expect(a.log.filter((m) => m.type === 'TIMEOUT_START').length).toBe(2);
    expect(ra.won).toBe(!rb.won);
    expect([ra.scoreYou, ra.scoreOpponent]).toEqual([rb.scoreOpponent, rb.scoreYou]);
    expect(Math.max(ra.scoreYou, ra.scoreOpponent)).toBe(13);
    expect(ra.eloDelta + rb.eloDelta).toBe(0);
    expect(ra.summary!.players).toHaveLength(10);
    expect(ra.summary!.mvp.nick).toBe(rb.summary!.mvp.nick);
    expect(ra.forfeit).toBe(false);
    const applied = applyOnlineResult(club(1), ra).state;
    expect(applied.elo).toBe(1000 + ra.eloDelta);
    // A troca de lado aconteceu depois do round 12.
    const sides = a.log.flatMap((m) => (m.type === 'FREEZE_START' ? [[m.round, m.side] as const] : []));
    const first = sides[0][1];
    for (const [round, side] of sides) expect(side === first).toBe(round <= 12);
  }, 20_000);

  it('queda pausa a partida, a chave traz o jogador de volta e a ausência longa perde', async () => {
    const { url } = await boot({ simSpeed: 1, freezeMs: 20, vetoTurnMs: 20, reconnectGraceMs: 1200 });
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
    expect(result).toMatchObject({ won: true, forfeit: true });
    expect(result.eloDelta).toBeGreaterThan(0);
  }, 20_000);

  it('quem volta no freeze encontra a decisão ainda trancada', async () => {
    const { url } = await boot({ vetoTurnMs: 20 });
    const { a, b, roomCode, tokens } = await pair(url);
    await Promise.all([a.next('FREEZE_START'), b.next('FREEZE_START')]);
    a.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'ECO', planId: null });
    await b.next('OPPONENT_READY');
    a.socket.close();
    await b.next('OPPONENT_DISCONNECTED');
    const back = new Wire(url);
    await back.open();
    back.send({ type: 'REJOIN', roomCode, token: tokens.a });
    expect(await back.next('FREEZE_ACK')).toMatchObject({ round: 1, buyType: 'ECO', planId: null });
    expect(back.log.some((m) => m.type === 'FREEZE_START')).toBe(true);
    expect(back.log.some((m) => m.type === 'OPPONENT_READY')).toBe(false);
  }, 20_000);

  it('pareia pela fila e aguenta mensagem malformada sem cair', async () => {
    const { url, stats } = await boot({ queueTimeoutMs: 400 });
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
  }, 20_000);

  // ─── O cliente do navegador contra o servidor ──────────────────────────────

  function browser(url: string, seed: number, callbacks: OnlineCallbacks, extra = {}) {
    const state = club(seed);
    return createUtOnlineClient({ url, club: toOnlineClub(state)!, callbacks, fallbackBattles: () => state.squadBattles, reconnectDelayMs: 20, ...extra });
  }

  it('onlineClient joga pela sala, reconecta sozinho e recebe o resultado', async () => {
    const { url } = await boot({ simSpeed: 400, freezeMs: 20, vetoTurnMs: 200 });
    const rounds = new Set<number>();
    const statuses: string[] = [];
    let session: OnlineSession | null = null;
    let dropped = false;
    const results = await new Promise<OnlineMatchResult[]>((resolve) => {
      const ends: OnlineMatchResult[] = [];
      const onMatchEnd = (r: OnlineMatchResult) => { if (ends.push(r) === 2) resolve(ends); };
      const guest = browser(url, 2, { onMatchEnd, onVeto: (v) => { if (v.yourTurn) guest.banMap(v.veto.available[0]); } });
      const host = browser(url, 1, {
        onStatus: (s) => statuses.push(s), onMatchEnd,
        onRoomCreated: (code) => guest.joinRoom(` ${code.toLowerCase()} `),
        onOpponent: (_, s) => { session = s; },
        onVeto: (v) => { if (v.yourTurn) host.banMap(v.veto.available[0]); },
        onFreezeStart: (f) => {
          rounds.add(f.round);
          host.decideFreeze(f.round, 'FULL', MAP_TACTICAL_PLANS[f.mapId][0].id);
          // Uma queda de rede no meio: outro socket assume a chave e o servidor fecha o deste cliente.
          // Uma vez só: quem volta durante o freeze recebe o FREEZE_START de novo.
          if (f.round === 3 && !dropped && session) {
            dropped = true;
            const thief = new WebSocket(url);
            const { roomCode, token } = session;
            thief.onopen = () => thief.send(JSON.stringify({ type: 'REJOIN', roomCode, token }));
          }
        },
      });
      host.createRoom();
    });
    expect(results[0].won).toBe(!results[1].won);
    expect(rounds.size).toBeGreaterThanOrEqual(13);
    expect(statuses).toEqual(['CONNECTING', 'WAITING_FRIEND', 'PLAYING', 'RECONNECTING', 'PLAYING', 'FINISHED']);
  }, 20_000);

  it('sem servidor ou sem adversário, cai para os Squad Battles', async () => {
    const fallback = (url: string, extra = {}) => new Promise<{ reason: FallbackReason; battles: number; status: string }>((resolve) => {
      const c = browser(url, 1, { onFallback: ({ reason, battles }) => resolve({ reason, battles: battles.length, status: c.status }) }, extra);
      c.joinQueue();
    });
    const { url, close } = await boot({ queueTimeoutMs: 60 });
    expect(await fallback(url)).toEqual({ reason: 'QUEUE_TIMEOUT', battles: 4, status: 'FALLBACK' });
    await close();
    server = null;
    expect(await fallback(url)).toEqual({ reason: 'SERVER_UNREACHABLE', battles: 4, status: 'FALLBACK' });
    expect(await fallback('isto não é url')).toMatchObject({ reason: 'SERVER_UNREACHABLE' });
  }, 20_000);
});
