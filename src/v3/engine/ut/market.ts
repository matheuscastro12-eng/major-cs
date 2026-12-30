import { recordObjectiveMarket } from './objectives.ts';
// Leilão do Ultimate Team. O relógio é do save (market.clockSec): resolveExpiredAuctions leva o mercado até a hora real.
import { makeRng, pick, weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { clamp, hashSeed } from '../career.ts';
import { pastLog, sealsOf } from './cardLog.ts';
import { createUtCard, drawWeights, getUtTemplate, PRINT_RUN, UT_CARD_CATALOG, UT_RARITIES, utMarketValue } from './cards.ts';
import { lineupRegionOf } from './chemistry.ts';
import type { LineupRegion } from './chemistry.ts';
import { PACE_PHASES, pacePhase, stockWeight } from './pacing.ts';
import type { PlayerRole } from '../../types.ts';
import type { UtRarity, UtAuctionEvent, UtCard, UtCardTemplate, UtListing, UtMarket, UtPricePoint, UtResult, UtState } from './types.ts';

export const MARKET_SIZE = 14;
export const MAX_USER_LISTINGS = 8;
/** Retida na venda, como em todo leilão que se preze. */
export const AUCTION_TAX = 0.05;
const LISTING_SECONDS = 3600;
/** A disputa dos bots é decidida em passos. Ausência longa usa passos maiores, nunca mais que MAX_STEPS. */
const STEP_SEC = 15;
const MAX_STEPS = 400;

const SELLERS = ['Bang do Zé', 'clutch_minister', 'Loja da Dona Lu', 'xX_ecoRush_Xx', 'Banana Control FC', 'smokeCT', 'Vovó do Dust2', 'mid_or_feed', 'Galpão 13', 'tapaNaCara'];
const STOCK_WEIGHTS = [72, 19, 6.5, 2, 0.5];

const roundCoins = (v: number) => Math.round(v / 50) * 50;

/** O que cada selo soma ao preço: o bastante para pagar a taxa da venda. */
export const SEAL_VALUE = 0.05;
type Priced = Pick<UtCard, 'overall' | 'rarity' | 'log'>;
/** Preço de referência desta cópia, com os selos dela. */
const valueOf = (card: Priced): number => roundCoins(utMarketValue(card) * (1 + SEAL_VALUE * sealsOf(card).length));

/**
 * O que os clubes da casa pagam numa carta sua, em cima do preço de referência. Vender por menos do que se compra é o que impede
 * a revenda de virar máquina de moedas: os compradores daqui não têm saldo que acabe.
 */
export const HOUSE_PAYS = 0.45;

/** O que a carta costuma deixar vendida no leilão, já sem a taxa. Presa ao clube não vende. */
export const auctionNet = (card: Priced & Pick<UtCard, 'untradeable'>): number => (card.untradeable ? 0 : valueOf(card) * HOUSE_PAYS * (1 - AUCTION_TAX));

/** Menor lance aceito agora: o inicial, ou 5% acima do atual. */
export const minNextBid = (l: UtListing) => (l.currentBid ? Math.max(l.currentBid + 50, roundCoins(l.currentBid * 1.05)) : l.startBid);

/** Faixa de preço por carta. Impede vender carta comum por fortuna. */
export function auctionPriceRange(card: Priced): { min: number; max: number } {
  const value = valueOf(card);
  return { min: Math.max(100, roundCoins(value * 0.4)), max: roundCoins(value * 2.5) };
}

function spawnListing(clockSec: number, serial: number, rng: Rng, stock: number, seasoned = false): UtListing {
  const rarity = UT_RARITIES[weightedIndex(rng, STOCK_WEIGHTS)];
  const pool = UT_CARD_CATALOG.filter((t) => t.rarity === rarity);
  const template = pool[weightedIndex(rng, drawWeights(pool, stockWeight(stock)))];
  const log = pastLog(`${serial}-${template.templateId}`);
  const value = valueOf({ ...template, log });
  const buyNowPrice = roundCoins(value * (0.95 + rng() * 0.55));
  return {
    id: `leilao-${serial}`, card: { ...createUtCard(template, 1 + Math.floor(rng() * PRINT_RUN[rarity]), `m${serial}`), ...(log && { log }) },
    startBid: roundCoins(value * (0.45 + rng() * 0.25)), currentBid: 0, buyNowPrice, sellerName: pick(rng, SELLERS),
    // No primeiro dia o mercado já está andando, com cartas perto de fechar.
    expiresAtSec: clockSec + Math.round((seasoned ? 90 : 600) + rng() * (seasoned ? 2400 : 2700)), isUserListing: false, userIsHighBidder: false,
  };
}

const nextState = (rng: Rng) => Math.floor(rng() * 4294967296);

/** `stock`: quanto a carta alta rareia, conforme a idade do clube (pacing.ts). */
export function createMarket(seed: number, stock = PACE_PHASES[0].stock): UtMarket {
  const rng = makeRng(seed);
  return { clockSec: 0, listings: Array.from({ length: MARKET_SIZE }, (_, i) => spawnListing(0, i + 1, rng, stock, true)), rngState: nextState(rng) };
}

const fail = (state: UtState, message: string): UtResult => ({ state, ok: false, message });
const find = (state: UtState, id: string) => state.market.listings.find((l) => l.id === id);
const withListings = (state: UtState, listings: UtListing[]): UtState => ({ ...state, market: { ...state.market, listings } });

// ─── Histórico de preço ──────────────────────────────────────────────────────

const SALES_PER_CARD = 8;
const MAX_TRACKED_CARDS = 150;
const HISTORY_DAYS = 6;
/** Novidades guardadas para a aba de vendas. */
const LOG_LIMIT = 20;

function recordSale(state: UtState, templateId: string, price: number): UtState {
  const { [templateId]: old = [], ...others } = state.market.sales ?? {};
  const point: UtPricePoint = { label: `Dia ${Math.floor(state.market.clockSec / 86_400) + 1}`, price };
  // A carta vendida agora vai para o fim: quem sai, quando enche, é a que não vende há mais tempo.
  const kept = Object.entries(others).slice(-(MAX_TRACKED_CARDS - 1));
  return { ...state, market: { ...state.market, sales: { ...Object.fromEntries(kept), [templateId]: [...old, point].slice(-SALES_PER_CARD) } } };
}

/**
 * Preço da carta ao longo do tempo: seis dias de referência da casa e depois as vendas que fecharam neste mercado.
 * A referência é fixa por carta e por clube: não prevê nem empurra o preço dos leilões.
 */
export function priceHistory(state: UtState, card: Priced & Pick<UtCard, 'templateId'>): UtPricePoint[] {
  const value = valueOf(card);
  const rng = makeRng(hashSeed(`${state.seed}-preco-${card.templateId}`));
  const reference = Array.from({ length: HISTORY_DAYS }, (_, i): UtPricePoint => ({ label: `D-${HISTORY_DAYS - i}`, price: roundCoins(value * (0.88 + rng() * 0.24)) }));
  return [...reference, ...(state.market.sales?.[card.templateId] ?? [])];
}

function takeCard(before: UtState, listing: UtListing, price: number): UtState {
  const state = recordSale(before, listing.card.templateId, price);
  return {
    ...withListings(state, state.market.listings.filter((l) => l.id !== listing.id)),
    nextSerial: state.nextSerial + 1,
    // Id novo do clube: o do mercado poderia repetir depois de uma revenda.
    clubCards: [...state.clubCards, { ...listing.card, id: `${listing.card.templateId}~${state.nextSerial}` }],
  };
}

/** Compra na hora. O lance que o usuário já tinha na carta volta junto. */
export function buyNowAuction(state: UtState, listingId: string): UtResult {
  const listing = find(state, listingId);
  if (!listing) return fail(state, 'Este leilão já terminou.');
  if (listing.isUserListing) return fail(state, 'Esta carta já é sua.');
  const held = listing.userIsHighBidder ? listing.currentBid : 0;
  if (state.utCoins + held < listing.buyNowPrice) return fail(state, 'Moedas insuficientes.');
  return {
    state: recordObjectiveMarket(takeCard({ ...state, utCoins: state.utCoins + held - listing.buyNowPrice }, listing, listing.buyNowPrice)), ok: true,
    message: `${listing.card.nick} é do seu clube.`,
  };
}

/** O lance fica retido até você ser superado ou levar a carta. Lance do tamanho do preço fixo compra na hora. */
export function placeAuctionBid(state: UtState, listingId: string, bidCoins: number): UtResult {
  const listing = find(state, listingId);
  if (!listing) return fail(state, 'Este leilão já terminou.');
  if (listing.isUserListing) return fail(state, 'Você não pode dar lance na própria carta.');
  if (!Number.isInteger(bidCoins) || bidCoins < minNextBid(listing)) {
    return fail(state, `O lance mínimo é ${minNextBid(listing).toLocaleString('pt-BR')}.`);
  }
  if (bidCoins >= listing.buyNowPrice) return buyNowAuction(state, listingId);
  const held = listing.userIsHighBidder ? listing.currentBid : 0;
  if (state.utCoins + held < bidCoins) return fail(state, 'Moedas insuficientes.');
  return {
    state: recordObjectiveMarket(withListings({ ...state, utCoins: state.utCoins + held - bidCoins }, state.market.listings.map((l) => (
      l.id === listingId ? { ...l, currentBid: bidCoins, userIsHighBidder: true, bidCount: (l.bidCount ?? 0) + 1 } : l)))),
    ok: true, message: `Lance de ${bidCoins.toLocaleString('pt-BR')} em ${listing.card.nick}.`,
  };
}

/** A carta sai do clube e volta se ninguém comprar. */
export function listCardOnAuction(state: UtState, cardId: string, startBid: number, buyNow: number): UtResult {
  const card = state.clubCards.find((c) => c.id === cardId);
  if (!card) return fail(state, 'Esta carta não é do seu clube.');
  if (card.untradeable) return fail(state, 'Carta intransferível.');
  if (Object.values(state.activeSquad).includes(cardId)) return fail(state, 'Tire a carta do quinteto titular antes de vender.');
  if (state.market.listings.filter((l) => l.isUserListing).length >= MAX_USER_LISTINGS) return fail(state, `Limite de ${MAX_USER_LISTINGS} cartas à venda.`);
  const { min, max } = auctionPriceRange(card);
  if (!Number.isInteger(startBid) || !Number.isInteger(buyNow) || startBid < min || buyNow > max || buyNow <= startBid) {
    return fail(state, `Lance inicial a partir de ${min.toLocaleString('pt-BR')} e preço fixo até ${max.toLocaleString('pt-BR')}, maior que o lance.`);
  }
  const listing: UtListing = {
    id: `leilao-u${state.nextSerial}`, card, startBid, currentBid: 0, buyNowPrice: buyNow, sellerName: state.clubName,
    expiresAtSec: state.market.clockSec + LISTING_SECONDS, isUserListing: true, userIsHighBidder: false,
  };
  return {
    state: recordObjectiveMarket({
      ...withListings(state, [listing, ...state.market.listings]), nextSerial: state.nextSerial + 1,
      clubCards: state.clubCards.filter((c) => c.id !== cardId),
    }),
    ok: true, message: `${card.nick} está no leilão.`,
  };
}

/** Teto que os bots pagam nesta carta. Fixo por leilão: esperar não muda a avaliação deles. */
const botCap = (l: UtListing) => valueOf(l.card) * (l.isUserListing ? HOUSE_PAYS : 1) * (0.78 + (hashSeed(l.id + l.card.id) % 1000) / 1000 * 0.42);

/**
 * Passa o tempo do mercado: bots disputam, leilões vencidos fecham e entram cartas novas. Devolve as moedas de
 * lances superados e paga as vendas, já sem a taxa.
 */
export function tickAuctionMarket(state: UtState, elapsedSec: number): UtResult<{ events: UtAuctionEvent[] }> {
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return { state, ok: false, message: 'Nada mudou.', events: [] };
  const events: UtAuctionEvent[] = [];
  const rng = makeRng(state.market.rngState);
  const { stock } = pacePhase(state, state.market.syncedAt);
  const stepSec = Math.max(STEP_SEC, elapsedSec / MAX_STEPS);
  let next = state;
  const pay = (listing: UtListing, kind: UtAuctionEvent['kind'], coins: number) => {
    next = { ...next, utCoins: next.utCoins + coins };
    events.push({ kind, listingId: listing.id, nick: listing.card.nick, coins });
  };
  const drop = (id: string) => { next = withListings(next, next.market.listings.filter((l) => l.id !== id)); };
  const sell = (listing: UtListing, price: number) => {
    drop(listing.id);
    next = recordSale(next, listing.card.templateId, price);
    if (listing.isUserListing) pay(listing, 'VENDIDA', Math.floor(price * (1 - AUCTION_TAX)));
  };

  for (let left = elapsedSec; left > 1e-9; left -= stepSec) {
    const dt = Math.min(stepSec, left);
    const clockSec = next.market.clockSec + dt;
    next = { ...next, market: { ...next.market, clockSec } };
    for (const listing of [...next.market.listings]) {
      if (listing.expiresAtSec <= clockSec) {
        if (listing.userIsHighBidder) {
          next = takeCard(next, listing, listing.currentBid);
          events.push({ kind: 'ARREMATADA', listingId: listing.id, nick: listing.card.nick, coins: 0 });
        } else if (listing.currentBid) {
          sell(listing, listing.currentBid);
        } else {
          drop(listing.id);
          if (listing.isUserListing) {
            next = { ...next, clubCards: [...next.clubCards, listing.card] };
            events.push({ kind: 'NAO_VENDIDA', listingId: listing.id, nick: listing.card.nick, coins: 0 });
          }
        }
        continue;
      }
      // Quanto mais perto do fim, mais gente olhando.
      const heat = clamp(1 - (listing.expiresAtSec - clockSec) / LISTING_SECONDS, 0, 1);
      const roll = rng();
      const rate = (perMinute: number) => 1 - Math.exp((-perMinute * dt) / 60);
      if (roll < rate(0.03 + heat * 0.06) && listing.buyNowPrice <= botCap(listing)) {
        if (listing.userIsHighBidder) pay(listing, 'LANCE_SUPERADO', listing.currentBid);
        sell(listing, listing.buyNowPrice);
      } else if (roll > 1 - rate(0.05 + heat * 0.3) && minNextBid(listing) <= botCap(listing) && minNextBid(listing) < listing.buyNowPrice) {
        if (listing.userIsHighBidder) pay(listing, 'LANCE_SUPERADO', listing.currentBid);
        const bid = minNextBid(listing);
        next = withListings(next, next.market.listings.map((l) => (l.id === listing.id ? { ...l, currentBid: bid, userIsHighBidder: false, bidCount: (l.bidCount ?? 0) + 1 } : l)));
      }
    }
    while (next.market.listings.filter((l) => !l.isUserListing).length < MARKET_SIZE) {
      const fresh = spawnListing(clockSec, next.nextSerial, rng, stock);
      next = { ...withListings(next, [...next.market.listings, fresh]), nextSerial: next.nextSerial + 1 };
    }
  }
  const { syncedAt } = next.market;
  next = {
    ...next, market: { ...next.market, rngState: nextState(rng), ...(syncedAt === undefined ? {} : { syncedAt: syncedAt + elapsedSec * 1000 }),
      ...(events.length ? { log: [...[...events].reverse(), ...(next.market.log ?? [])].slice(0, LOG_LIMIT) } : {}) },
  };
  return { state: next, ok: true, message: events.length ? `${events.length} novidades no leilão.` : 'Mercado atualizado.', events };
}

// ─── Mercado de transferências ───────────────────────────────────────────────
// O mesmo leilão, com hora real, contagem de lances e histórico prontos para a tela.

export interface UtMarketListing extends UtListing {
  secondsLeft: number;
  /** Hora real em que fecha. */
  expiresAt: number;
  bidCount: number;
  isUserHighBidder: boolean;
  minNextBid: number;
  priceHistory: UtPricePoint[];
}

export const getMarketListings = (state: UtState, now = Date.now()): UtMarketListing[] => state.market.listings.map((l) => {
  const secondsLeft = Math.max(0, l.expiresAtSec - state.market.clockSec);
  return {
    ...l, secondsLeft, expiresAt: now + secondsLeft * 1000, bidCount: l.bidCount ?? Number(l.currentBid > 0), isUserHighBidder: l.userIsHighBidder,
    minNextBid: minNextBid(l), priceHistory: priceHistory(state, l.card),
  };
});

export const placeMarketBid = placeAuctionBid;
export const buyNowListing = buyNowAuction;
export const listCardForAuction = listCardOnAuction;

const isMine = (l: UtListing) => l.isUserListing || l.userIsHighBidder;
/** O clube tem carta à venda ou lance na frente. Sem isso o mercado anda e nada muda para a pessoa. */
export const inAuction = (state: UtState): boolean => state.market.listings.some(isMine);

/**
 * O mercado na hora `now`, segundo a segundo a partir do que está gravado: a mesma hora dá sempre no mesmo, com a tela aberta
 * ou fechada, e por isso olhar não precisa gravar. Save que nunca marcou a hora só marca. Nenhum leilão dura mais de uma
 * hora: o que era da pessoa fecha nela, e daí em diante o estoque sai pronto, com uma hora de disputa nas costas.
 */
export function resolveExpiredAuctions(state: UtState, now = Date.now()): UtResult<{ events: UtAuctionEvent[] }> {
  const { clockSec, rngState, syncedAt = now } = state.market, events: UtAuctionEvent[] = [];
  const elapsed = Math.max(0, Math.floor((now - syncedAt) / 1000)), hours = Math.floor(elapsed / LISTING_SECONDS);
  let next = state.market.syncedAt === undefined ? { ...state, market: { ...state.market, syncedAt } } : state;
  const pass = (seconds: number) => {
    const ticked = tickAuctionMarket(next, seconds);
    next = ticked.state;
    events.push(...ticked.events);
  };
  if (hours) {
    for (let i = 0; i < LISTING_SECONDS && inAuction(next); i++) pass(1);
    const before = (hours - 1) * LISTING_SECONDS;
    next = { ...next, market: { ...next.market, listings: next.market.listings.filter(isMine), clockSec: clockSec + before, syncedAt: syncedAt + before * 1000, rngState: hashSeed(`${rngState}-${hours}`) } };
    pass(LISTING_SECONDS);
  }
  for (let i = hours * LISTING_SECONDS; i < elapsed; i++) pass(1);
  return { state: next, ok: true, message: events.length ? `${events.length} novidades no leilão.` : 'Mercado em dia.', events };
}

// ─── Busca, tendência e favoritos ────────────────────────────────────────────

export type PriceVerdict = 'ABAIXO' | 'NA_MEDIA' | 'ACIMA';

export interface PriceTrend {
  average: number;
  low: number;
  high: number;
  /** Última venda ou referência contra a média, em %. */
  changePct: number;
}

export function priceTrend(points: UtPricePoint[]): PriceTrend {
  const prices = points.map((p) => p.price);
  if (!prices.length) return { average: 0, low: 0, high: 0, changePct: 0 };
  const average = roundCoins(prices.reduce((sum, p) => sum + p, 0) / prices.length);
  return { average, low: Math.min(...prices), high: Math.max(...prices), changePct: average ? Math.round((prices.at(-1)! / average - 1) * 100) : 0 };
}

/** O preço pedido contra a média da carta. Até 5% de diferença é estar na média. */
export function priceVerdict(price: number, average: number): { verdict: PriceVerdict; pct: number } {
  const pct = average ? Math.round((price / average - 1) * 100) : 0;
  return { pct, verdict: pct < -5 ? 'ABAIXO' : pct > 5 ? 'ACIMA' : 'NA_MEDIA' };
}

export type MarketSort = 'TERMINANDO' | 'PRECO_MENOR' | 'PRECO_MAIOR' | 'OVERALL' | 'DESCONTO';

export interface MarketFilters {
  /** Nome do jogador ou do clube, sem ligar para acento e caixa. */
  query?: string;
  role?: PlayerRole;
  region?: LineupRegion;
  rarity?: UtRarity;
  minOverall?: number;
  maxOverall?: number;
  /** Teto da compra na hora. */
  maxPrice?: number;
  /** Só modelos favoritados. */
  watchlist?: string[];
  sort?: MarketSort;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function filterMarketListings(listings: UtMarketListing[], f: MarketFilters): UtMarketListing[] {
  const query = plain(f.query ?? '');
  const discount = (l: UtMarketListing) => l.buyNowPrice / Math.max(1, priceTrend(l.priceHistory).average);
  const order: Record<MarketSort, (a: UtMarketListing, b: UtMarketListing) => number> = {
    TERMINANDO: (a, b) => a.secondsLeft - b.secondsLeft, PRECO_MENOR: (a, b) => a.buyNowPrice - b.buyNowPrice, PRECO_MAIOR: (a, b) => b.buyNowPrice - a.buyNowPrice,
    OVERALL: (a, b) => b.card.overall - a.card.overall, DESCONTO: (a, b) => discount(a) - discount(b),
  };
  return listings.filter(({ card, buyNowPrice }) => (!query || plain(card.nick).includes(query) || plain(card.realClubName).includes(query))
    && (!f.role || card.role === f.role) && (!f.region || lineupRegionOf(card) === f.region) && (!f.rarity || card.rarity === f.rarity)
    && card.overall >= (f.minOverall ?? 0) && card.overall <= (f.maxOverall ?? 99) && buyNowPrice <= (f.maxPrice ?? Infinity)
    && (!f.watchlist || f.watchlist.includes(card.templateId))).sort(order[f.sort ?? 'TERMINANDO']);
}

export const MAX_WATCHLIST = 30;

/** Favorita ou solta um modelo de carta. O leilão fecha em uma hora; o favorito fica para os próximos. */
export function toggleWatchlist(state: UtState, templateId: string): UtResult {
  const watched = state.watchlist ?? [];
  if (watched.includes(templateId)) return { state: { ...state, watchlist: watched.filter((id) => id !== templateId) }, ok: true, message: 'Fora da watchlist.' };
  const template = getUtTemplate(templateId);
  if (!template) return fail(state, 'Carta desconhecida.');
  if (watched.length >= MAX_WATCHLIST) return fail(state, `Limite de ${MAX_WATCHLIST} cartas na watchlist.`);
  return { state: { ...state, watchlist: [templateId, ...watched] }, ok: true, message: `${template.nick} ${template.rarity} na watchlist.` };
}

/** Cada favorita com a tendência dela e os anúncios abertos agora. */
export function watchlistRows(state: UtState, now = Date.now()): { template: UtCardTemplate; trend: PriceTrend; history: UtPricePoint[]; listings: UtMarketListing[] }[] {
  const open = getMarketListings(state, now);
  return (state.watchlist ?? []).flatMap((id) => {
    const template = getUtTemplate(id);
    if (!template) return [];
    const history = priceHistory(state, template);
    return [{ template, history, trend: priceTrend(history), listings: open.filter((l) => l.card.templateId === id && !l.isUserListing) }];
  });
}
