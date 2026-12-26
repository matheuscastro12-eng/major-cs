// A história da carta: o que cada partida soma, quando o selo sai, quanto ele vale contra a casa e por onde ela passa inteira.
import { describe, expect, it } from 'vitest';
import type { LiveMatchState } from '../../types.ts';
import { logMatch, pastLog } from './cardLog.ts';
import type { UtCardLog } from './cardLog.ts';
import { cardFromId, createUtCard, getUtTemplate, utMarketValue } from './cards.ts';
import type { UtMatchLine } from './performance.ts';
import { utLineup } from './pvp.ts';
import * as U from './utEngine.ts';
import type { UtCard, UtMatchRecord, UtState } from './utEngine.ts';

const WEDNESDAY = Date.UTC(2026, 11, 23, 16);
const club = (seed = 5): UtState => U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed });
const line = (card: UtCard, kills: number, clutches = 0): UtMatchLine => ({ cardId: card.id, kills, clutches, entryKills: 0, flashAssists: 0, headshots: 0, awpKills: 0 });
const match = (won: boolean, over: Partial<UtMatchRecord> = {}): UtMatchRecord => ({
  id: 'm', mode: 'RIVALS', result: won ? 'V' : 'D', opponentName: 'Sem Kit', scoreUser: won ? 13 : 7, scoreOpponent: won ? 7 : 13, mapId: 'de_mirage', coins: 0, points: 0, eloDelta: 0, forfeit: false, ...over,
});
const lived = (over: Partial<UtCardLog> = {}): UtCardLog => ({
  games: 0, kills: 0, clutches: 0, mvps: 0, best: { kills: 20, rival: 'Sem Kit', mapId: 'de_nuke', score: [13, 9] }, ...over,
});
/** O clube com a mesma história em todo titular. */
const veterans = (s: UtState, log: UtCardLog): UtState => ({ ...s, clubCards: s.clubCards.map((c) => (s.activeSquad[c.role] === c.id ? { ...c, log } : c)) });
const VETERAN = U.UT_SEALS.find((x) => x.id === 'VETERAN')!.target;
const EVERY_SEAL = lived(Object.fromEntries(U.UT_SEALS.map((x) => [x.counts, x.target])));

describe('a partida na história', () => {
  it('soma para quem jogou, guarda a melhor partida e a última, e não toca no resto do clube', () => {
    const s = club();
    const [a, b, ...others] = U.getActiveSquad(s);
    const play = (cards: UtCard[], won: boolean, kills: number, over = {}) =>
      logMatch(cards, match(won, over), [line(a, kills, 1), line(b, 9), ...others.map((c) => line(c, 5))]);
    let cards = play(s.clubCards, true, 21);
    cards = play(cards, false, 30, { mapId: 'de_nuke', opponentName: 'Aurora' });
    cards = play(cards, true, 12);
    const of = (card: UtCard) => cards.find((c) => c.id === card.id)!;
    expect(of(a).log).toEqual({
      games: 3, kills: 63, clutches: 3, mvps: 2, last: { games: 1, kills: 12, clutches: 1, mvps: 1 },
      best: { kills: 30, rival: 'Aurora', mapId: 'de_nuke', score: [7, 13] },
      mates: Object.fromEntries([b, ...others].map((c) => [c.playerId, 3])),
    });
    // Só o melhor da vitória é o MVP.
    expect(of(b).log).toMatchObject({ games: 3, kills: 27, mvps: 0 });
    for (const c of s.clubCards) if (s.activeSquad[c.role] !== c.id) expect(of(c)).toBe(c);
    // Quinteto que nunca mudou empata: são os quatro. Mudou, fica quem mais jogou.
    expect(U.matesOf(of(a)).sort()).toEqual([b, ...others].map((c) => c.nick).sort());
    cards = logMatch(cards, match(true), [line(a, 10), line(b, 9)]);
    expect(U.matesOf(of(a))).toEqual([b.nick]);
    expect(U.matesOf(s.clubCards[0])).toEqual([]);
  });

  it('toda partida que paga conta, treino não', () => {
    const s = club();
    const over = (live: LiveMatchState): LiveMatchState => ({ ...live, finished: true, winner: 'USER', scoreTR: 13, scoreCT: 7, userSide: 'TR' });
    const rivals: UtState = { ...s, liveMatch: U.createRivalsMatch(s, WEDNESDAY) };
    const training: UtState = { ...s, liveMatch: U.createTrainingMatch(s, 'casa-4', 'de_dust2', 3, WEDNESDAY) };
    const games = (state: UtState) => U.finishUtMatch(state, over(state.liveMatch!), WEDNESDAY).state.clubCards.map((c) => c.log?.games ?? 0);
    expect(games(rivals).reduce((x, y) => x + y)).toBe(5);
    expect(games(training).reduce((x, y) => x + y)).toBe(0);
  });
});

describe('selo', () => {
  it('sai no alvo e vale em campo contra a casa; online, a carta é a do catálogo', () => {
    const [card] = U.getActiveSquad(club());
    const skill = (log?: UtCardLog) => utLineup([{ ...card, log }], 'u')[0].skill;
    expect(U.sealsOf(card)).toEqual([]);
    expect(U.sealsOf({ log: lived({ games: VETERAN - 1 }) })).toEqual([]);
    expect(U.sealsOf({ log: lived({ games: VETERAN }) }).map((x) => x.id)).toEqual(['VETERAN']);
    expect(skill(EVERY_SEAL) - skill()).toBe(U.UT_SEALS.length * U.SEAL_BOOST);
    expect(cardFromId(card.id)).not.toHaveProperty('log');
  });

  it('os pontos que o recibo conta são os que a chance do próximo jogo ganha, e carta no teto não ganha nada', () => {
    const s = club();
    const after = veterans(s, lived({ games: VETERAN }));
    const won = { seal: U.UT_SEALS[0], cards: U.getActiveSquad(after) };
    const { rival } = U.rivalsFixture(s, WEDNESDAY);
    const chance = (state: UtState) => U.utChance(U.clubFixture(state, rival, undefined, WEDNESDAY))!;
    const points = U.sealPoints(after, won, WEDNESDAY);
    expect(points).toBeCloseTo(U.evenPoints(U.SEAL_BOOST), 5);
    // Contra este rival o jogo não é parelho: a mesma força rende um pouco menos.
    const real = (chance(after) - chance(s)) * 100;
    expect(real).toBeGreaterThan(points * 0.6);
    expect(real).toBeLessThan(points * 1.02);
    const full: UtState = { ...after, clubCards: after.clubCards.map((c) => ({ ...c, overall: 99 })) };
    expect(U.sealPoints(full, { ...won, cards: U.getActiveSquad(full) }, WEDNESDAY)).toBeCloseTo(0, 5);
  });

  it('entra no preço, e a carta que chega ao leilão com história mostra a dela', () => {
    const [card] = U.getActiveSquad(club());
    const plain = U.auctionPriceRange(card).max;
    expect(U.auctionPriceRange({ ...card, log: EVERY_SEAL }).max / plain).toBeCloseTo(1 + U.UT_SEALS.length * U.SEAL_VALUE, 1);
    const listings = Array.from({ length: 12 }, (_, i) => club(i + 1).market.listings).flat();
    const known = listings.filter((l) => l.card.log);
    expect(known.length / listings.length).toBeGreaterThan(0.1);
    expect(known.length / listings.length).toBeLessThan(0.4);
    for (const { card: c, buyNowPrice } of known) {
      expect(c.log!.kills).toBeGreaterThan(c.log!.games * 5);
      expect(buyNowPrice).toBeLessThan(utMarketValue(c) * 1.8);
    }
    expect(pastLog('a')).toEqual(pastLog('a'));
  });

  it('vai junto quando a carta é vendida, comprada ou evolui', () => {
    const s = club();
    const card: UtCard = { ...createUtCard(getUtTemplate('base-fa-danoco')!, 1, 'x'), log: EVERY_SEAL };
    const { min, max } = U.auctionPriceRange(card);
    const listed = U.listCardForAuction({ ...s, clubCards: [...s.clubCards, card] }, card.id, min, max);
    expect(listed.ok).toBe(true);
    expect(listed.state.market.listings[0].card.log).toEqual(EVERY_SEAL);
    const offer = club(3).market.listings.find((l) => l.card.log)!;
    const bought = U.buyNowListing({ ...club(3), utCoins: 1e7 }, offer.id).state;
    expect(bought.clubCards.at(-1)!.log).toEqual(offer.card.log);

    const started = U.startEvolution({ ...s, clubCards: [...s.clubCards.filter((c) => c.playerId !== card.playerId), card] }, card.id);
    expect(started.ok).toBe(true);
    const { evolved } = U.syncEvolutions(started.state, { active: null, tracks: { 'fa-danoco': { level: 3, progress: { matches: 0, wins: 0, kills: 0, clutches: 0, goodRatings: 0 } } } });
    expect(evolved.map((c) => c.log)).toEqual([EVERY_SEAL]);
  });

  it('carta com selo não entra na sugestão do DME', () => {
    const s = club();
    const suggest = (state: UtState, id: string) => U.suggestSbcCards(state, id, WEDNESDAY).ids;
    for (const { challenge: { id } } of U.listSbcs(s, WEDNESDAY)) {
      const [first] = suggest(s, id);
      const kept: UtState = { ...s, clubCards: s.clubCards.map((c) => (c.id === first ? { ...c, log: EVERY_SEAL } : c)) };
      expect(suggest(kept, id), id).not.toContain(first);
    }
  });
});

describe('o que a partida escreveu', () => {
  const news = (log: UtCardLog, kills: number, clutches = 0) => {
    const { clubCards, activeSquad } = club();
    const before = clubCards.map((c) => (c.id === activeSquad.AWP ? { ...c, log } : c));
    const card = before.find((c) => c.id === activeSquad.AWP)!;
    return U.logNews(before, logMatch(before, match(false), [line(card, kills, clutches)]));
  };

  it('o selo que saiu, o recorde de quem já jogou bastante e o selo que ficou perto', () => {
    expect(news(lived({ games: VETERAN - 1 }), 5).seals.map(({ seal, cards }) => [seal.id, cards.length])).toEqual([['VETERAN', 1]]);
    expect(news(lived({ games: VETERAN }), 5).seals).toEqual([]);
    expect(news(lived({ games: 9 }), 27).record).toMatchObject({ from: 20, kills: 27 });
    expect(news(lived({ games: 2 }), 27).record).toBeNull();
    expect(news(lived({ games: 9 }), 20).record).toBeNull();
    expect(news(lived({ games: 12 }), 5).next).toMatchObject({ seal: { id: 'VETERAN' }, from: 12, count: 13 });
    expect(news(lived({ games: 2 }), 5).next).toBeNull();
    // O clutch está mais perto, mas só aparece quando a partida o fez andar.
    const { target } = U.UT_SEALS.find((x) => x.id === 'CLUTCH')!;
    expect(news(lived({ games: 12, clutches: target - 2 }), 5, 0).next).toMatchObject({ seal: { id: 'VETERAN' } });
    expect(news(lived({ games: 12, clutches: target - 2 }), 5, 1).next).toMatchObject({ seal: { id: 'CLUTCH' }, count: target - 1 });
  });
});

describe('save', () => {
  const stored = (value: unknown) => U.loadUtState({ getItem: () => JSON.stringify(value), setItem: () => {} })!;

  it('história boa volta igual, quebrada recomeça sem levar a carta junto', () => {
    const s = veterans(club(), { ...EVERY_SEAL, last: { games: 1, kills: 20, clutches: 0, mvps: 0 }, mates: { 'fa-danoco': 3 } });
    expect(stored(s)).toEqual(s);
    for (const broken of ['x', [], { games: 3 }, { ...EVERY_SEAL, kills: null }, { ...EVERY_SEAL, best: { kills: 3 } }, { ...EVERY_SEAL, mates: { a: 'b' } }, { ...EVERY_SEAL, last: 3 }]) {
      const back = stored({ ...s, clubCards: s.clubCards.map((c) => ({ ...c, log: broken })) });
      expect(back.clubCards).toEqual(s.clubCards.map((c) => ({ ...c, log: undefined })));
    }
  });
});
