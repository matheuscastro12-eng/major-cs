// Vitrine da loja: chance por faixa de overall, destaques, oferta do dia e o pack da Seleção da Semana. O sorteio dos
// quatro packs fixos continua em store.ts.
import { makeRng, pick, weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { hashSeed } from '../career.ts';
import { createUtCard, getUtTemplate, PRINT_RUN, rarityRank, UT_RARITIES } from './cards.ts';
import { getActiveSquad } from './club.ts';
import { auctionNet } from './market.ts';
import { cardPoints, TEAM_WORTH } from './power.ts';
import { recordObjectivePack } from './objectives.ts';
import { countPack, packLimitMessage, packNow, packsToday, pacePhase, releasePacks } from './pacing.ts';
import { advanceMissions } from './seasonPass.ts';
import { getUtPack, openUtPack, packPool, packWeights, rollPack, UT_PACK_CATALOG } from './store.ts';
import { nextDayReset, nextWeekReset, teamOfTheWeek, weekOf } from './totw.ts';
import type { UtCard, UtCardTemplate, UtPack, UtPackId, UtRarity, UtResult, UtState } from './types.ts';

// ─── Chances por overall ─────────────────────────────────────────────────────

export type OverallBandId = '88+' | '84-87' | '80-83' | '<80';
const BANDS: { id: OverallBandId; min: number }[] = [{ id: '88+', min: 88 }, { id: '84-87', min: 84 }, { id: '80-83', min: 80 }, { id: '<80', min: 0 }];

export interface OverallBand {
  id: OverallBandId;
  /** Chance de cada carta cair na faixa. */
  perCard: number;
  /** Chance de sair ao menos uma no pack. */
  perPack: number;
}

const bandOf = (overall: number): OverallBandId => BANDS.find((b) => overall >= b.min)!.id;

const chancesOf = new WeakMap<UtPack, [UtCardTemplate, number][]>();
/** Cada carta que o pack pode dar e a chance dela por carta aberta. É a mesma conta do sorteio, sem simulação. */
function pullChances(pack: UtPack): [UtCardTemplate, number][] {
  const known = chancesOf.get(pack);
  if (known) return known;
  // Raridade sem carta no recorte é sorteada de novo: a chance dela se divide entre as outras.
  const pools = UT_RARITIES.map((r) => ({ odds: pack.odds[r], pool: packPool(pack, r) })).filter((p) => p.odds > 0 && p.pool.length);
  const totalOdds = pools.reduce((sum, p) => sum + p.odds, 0);
  const chances = pools.flatMap(({ odds, pool }) => {
    const weights = packWeights(pack, pool), total = weights.reduce((sum, w) => sum + w, 0);
    return pool.map((t, i): [UtCardTemplate, number] => [t, (odds / totalOdds) * (weights[i] / total)]);
  });
  chancesOf.set(pack, chances);
  return chances;
}
const atLeastOne = (perCard: number, cards: number) => 1 - (1 - perCard) ** cards;
type Pick = (t: UtCardTemplate) => boolean;
const chanceOf = (chances: [UtCardTemplate, number][], is: Pick) => chances.reduce((sum, [t, p]) => sum + (is(t) ? p : 0), 0);

/** A chance de sair quem `is` escolhe, por carta e no pack. Com `sure`, só nos packs que trazem ao menos uma dessas cartas. */
function pullOdds(pack: UtPack, is: Pick, sure?: Promised): { perCard: number; perPack: number } {
  const chances = pullChances(pack), one = chanceOf(chances, is), n = pack.cards;
  if (!sure) return { perCard: one, perPack: atLeastOne(one, n) };
  const hit = chanceOf(chances, (t) => sure.has(t)), both = chanceOf(chances, (t) => sure.has(t) && is(t)), kept = atLeastOne(hit, n);
  return { perCard: (both + (one - both) * atLeastOne(hit, n - 1)) / kept, perPack: 1 - ((1 - one) ** n - (1 - one - hit + both) ** n) / kept };
}

/** Quanto o pack deixa em média, aberto e vendido inteiro no leilão. */
export const packResale = (pack: UtPack): number => pack.cards * pullChances(pack).reduce((sum, [t, p]) => sum + p * auctionNet(t), 0);

/** A chance de cada faixa de overall e de cada raridade. */
export const packOverallBands = (pack: UtPack, sure?: Promised): OverallBand[] => BANDS.map(({ id }) => ({ id, ...pullOdds(pack, (t) => bandOf(t.overall) === id, sure) }));
export const packRarities = (pack: UtPack, sure?: Promised) => UT_RARITIES.map((id) => ({ id, ...pullOdds(pack, (t) => t.rarity === id, sure) }));

/** Chance de vir ao menos uma carta de overall maior que o do titular da função dela. */
export function packUpgrade(state: UtState, pack: UtPack): number {
  const five = state.clubCards.filter((c) => state.activeSquad[c.role] === c.id);
  return pullOdds(pack, (t) => !five.some((c) => (c.role === t.role ? c.overall >= t.overall : c.playerId === t.playerId))).perPack;
}

/** As melhores cartas que podem sair, um jogador por vez. */
export function packHighlights(pack: UtPack, count = 5): UtCardTemplate[] {
  return UT_RARITIES.filter((r) => pack.odds[r] > 0).flatMap((r) => packPool(pack, r))
    .sort((a, b) => b.overall - a.overall || rarityRank(b.rarity) - rarityRank(a.rarity))
    .filter((t, i, all) => all.findIndex((x) => x.nick === t.nick) === i).slice(0, count);
}

// ─── Pack de boas-vindas ─────────────────────────────────────────────────────

/** Os modelos que o pack de boas-vindas promete, ao menos um. null quando não há promessa. */
export type Promised = Set<UtCardTemplate> | null;
const promises = new WeakMap<UtState, { week: string; sure: Promised }>();

/**
 * O primeiro pack do clube traz alguém para o quinteto de hoje: uma carta que se sente na partida, ou que fecha a vaga
 * aberta. A tela diz isso no lugar da chance, e a chance do resto é a dos packs que cumprem.
 */
export function promisedCards(state: UtState, packId: UtPackId, now = Date.now()): Promised {
  if (packId !== 'BRONZE' || !state.firstPack || !state.unopenedPacks.BRONZE) return null;
  const known = promises.get(state), week = weekOf(now);
  if (known?.week === week) return known.sure;
  const five = getActiveSquad(state), open = PLAYER_ROLES.filter((r) => !five.some((c) => c.id === state.activeSquad[r]));
  const enters = (t: UtCardTemplate) => (open.length
    ? open.includes(t.role) && !five.some((c) => c.playerId === t.playerId)
    : (cardPoints(state, createUtCard(t, 1, 0), now)?.points ?? 0) >= TEAM_WORTH);
  const cards = pullChances(packNow(state, getUtPack(packId)!, now)).map(([t]) => t).filter(enters), sure = cards.length ? new Set(cards) : null;
  promises.set(state, { week, sure });
  return sure;
}

/** O sorteio de sempre, contando só os packs em que vem alguém de `sure`. */
function rollPromised(pack: UtPack, sure: Set<UtCardTemplate>, rng: Rng): UtCardTemplate[] {
  const chances = pullChances(pack), hit = chanceOf(chances, (t) => sure.has(t)), pulled: UtCardTemplate[] = [];
  while (pulled.length < pack.cards) {
    // Enquanto falta quem foi prometido, a vez dele é a chance de sair agora entre as cartas que restam. Na última, é certa.
    const left = pack.cards - pulled.length;
    const now = pulled.some((t) => sure.has(t)) ? null : left === 1 || rng() < hit / atLeastOne(hit, left);
    const pool = chances.filter(([t]) => !pulled.includes(t) && (now === null || sure.has(t) === now));
    pulled.push(pool[weightedIndex(rng, pool.map(([, p]) => p))][0]);
  }
  return pulled;
}

// ─── Pack da Seleção da Semana ───────────────────────────────────────────────

export interface TotwPack {
  name: string;
  description: string;
  price: number;
  cards: number;
  /** Chance de cada carta ser uma das cinco da Seleção. */
  totwChance: number;
  /** O resto segue as chances deste pack. */
  base: UtPackId;
}

/** Fica fora de UT_PACK_CATALOG: as cartas mudam toda segunda e a da Seleção sai intransferível. */
export const TOTW_PACK: TotwPack = {
  name: 'Pack Seleção da Semana', description: 'Quatro cartas no nível do Ouro RMR, cada uma com chance de ser da Seleção.', price: 50_000, cards: 4, totwChance: 0.08, base: 'OURO_RMR',
};

/** Nas primeiras semanas do clube, a carta da Seleção também sai menos. */
const totwChanceNow = (state: UtState, now: number) => TOTW_PACK.totwChance * pacePhase(state, now).rare;

/** O mesmo formato dos packs fixos, para a tela mostrar as chances sem a parte da Seleção. */
export const totwPackOdds = (state: UtState, now = Date.now()): { totw: number; odds: Record<UtRarity, number>; bands: OverallBand[] } => {
  const base = packNow(state, getUtPack(TOTW_PACK.base)!, now);
  const totw = totwChanceNow(state, now), rest = 1 - totw;
  const stars = totwTemplates(now);
  const bands = packOverallBands(base).map(({ id, perCard }) => {
    const chance = perCard * rest + (totw * stars.filter((t) => bandOf(t.overall) === id).length) / stars.length;
    return { id, perCard: chance, perPack: 1 - (1 - chance) ** TOTW_PACK.cards };
  });
  return { totw, odds: Object.fromEntries(UT_RARITIES.map((r) => [r, base.odds[r] * rest])) as Record<UtRarity, number>, bands };
};

export const totwTemplates = (now: number): UtCardTemplate[] => teamOfTheWeek(weekOf(now)).map((p) => getUtTemplate(`totw-${p.playerId}`)!);

type Opened = UtResult<{ cards: UtCard[] }>;
/** Todo pack aberto conta no teto do dia e nos marcos da temporada. */
const counted = (result: Opened, now: number): Opened => (result.ok ? { ...result, state: recordObjectivePack(advanceMissions(countPack(result.state, now), { packs: 1 }, now), now) } : result);

export function openTotwPack(state: UtState, now = Date.now(), seed?: number): Opened {
  const { price, cards: size, base, name } = TOTW_PACK, totwChance = totwChanceNow(state, now);
  if (!packsToday(state, now).left) return { state, ok: false, cards: [], message: packLimitMessage(state, now) };
  if (state.utCoins < price) return { state, ok: false, cards: [], message: `Faltam ${(price - state.utCoins).toLocaleString('pt-BR')} moedas.` };
  const rng = makeRng(seed ?? hashSeed(`${state.seed}-pack-totw-${state.nextSerial}`));
  const stars = totwTemplates(now);
  const templates = rollPack({ ...packNow(state, getUtPack(base)!, now), cards: size }, rng);
  for (let i = 0; i < templates.length; i++) {
    const free = stars.filter((t) => !templates.includes(t));
    if (rng() < totwChance && free.length) templates[i] = pick(rng, free);
  }
  const cards = templates.map((t, i) => createUtCard(t, 1 + Math.floor(rng() * PRINT_RUN[t.rarity]), state.nextSerial + i, t.edition === 'TOTW'));
  const star = cards.find((c) => c.edition === 'TOTW');
  const best = star ?? [...cards].sort((a, b) => b.overall - a.overall)[0];
  return counted({
    cards, ok: true, message: `${name}: ${best.nick} ${star ? 'da Seleção' : best.rarity} de overall ${best.overall}.`,
    state: { ...state, utCoins: state.utCoins - price, nextSerial: state.nextSerial + cards.length, clubCards: [...state.clubCards, ...cards] },
  }, now);
}

// ─── Oferta do dia ───────────────────────────────────────────────────────────

export const DAILY_DEAL_DISCOUNT = 0.2;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

export interface PackDeal {
  pack: UtPack;
  price: number;
  /** Já comprada hoje. */
  used: boolean;
  endsAt: number;
}

/** Um pack por dia com desconto, uma compra por clube. */
export function dailyPackDeal(state: UtState, now = Date.now()): PackDeal {
  const pack = UT_PACK_CATALOG[hashSeed(`oferta-${dayOf(now)}`) % UT_PACK_CATALOG.length];
  return { pack, price: Math.round((pack.price * (1 - DAILY_DEAL_DISCOUNT)) / 50) * 50, used: state.packDealDay === dayOf(now), endsAt: nextDayReset(now) };
}

export function openDailyDeal(state: UtState, now = Date.now(), seed?: number): Opened {
  const deal = dailyPackDeal(state, now);
  const refuse = (message: string): Opened => ({ state, ok: false, cards: [], message });
  if (deal.used) return refuse('A oferta de hoje já foi sua. Amanhã tem outra.');
  if (!packsToday(state, now).left) return refuse(packLimitMessage(state, now));
  if (state.utCoins < deal.price) return refuse(`Faltam ${(deal.price - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  const { id } = deal.pack;
  // Entra no estoque e sai dele na mesma ação: quem já tinha packs guardados fica com a mesma quantidade.
  const paid: UtState = { ...state, utCoins: state.utCoins - deal.price, packDealDay: dayOf(now), unopenedPacks: { ...state.unopenedPacks, [id]: (state.unopenedPacks[id] ?? 0) + 1 } };
  return counted(openUtPack(paid, id, seed, (pack, rng) => rollPack(packNow(state, pack, now), rng)), now);
}

/** openUtPack com o ritmo do clube, o progresso da temporada e a promessa do pack de boas-vindas. É o que a loja e o servidor usam. */
export function openStorePack(before: UtState, packId: UtPackId, now = Date.now(), seed?: number): Opened {
  const state = releasePacks(before, now);
  if (!packsToday(state, now).left) return { state: before, ok: false, cards: [], message: packLimitMessage(state, now) };
  const sure = promisedCards(state, packId, now);
  const opened = counted(openUtPack(state, packId, seed, (base, rng) => {
    const pack = packNow(state, base, now);
    return sure ? rollPromised(pack, sure, rng) : rollPack(pack, rng);
  }), now);
  if (!opened.ok) return { ...opened, state: before };
  return state.firstPack && packId === 'BRONZE' ? { ...opened, state: { ...opened.state, firstPack: undefined } } : opened;
}

export const totwPackEndsAt = nextWeekReset;
