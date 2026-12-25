// Vitrine da loja: chance por faixa de overall, destaques, oferta do dia e o pack da Seleção da Semana. O sorteio dos
// quatro packs fixos continua em store.ts.
import { makeRng, pick } from '../../../engine/rng.ts';
import { hashSeed } from '../career.ts';
import { createUtCard, drawWeights, getUtTemplate, PRINT_RUN, rarityRank, UT_RARITIES } from './cards.ts';
import { auctionNet } from './market.ts';
import { advanceMissions } from './seasonPass.ts';
import { getUtPack, openUtPack, packPool, rollPack, UT_PACK_CATALOG } from './store.ts';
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

/** Cada carta que o pack pode dar e a chance dela por carta aberta. É a mesma conta do sorteio, sem simulação. */
function pullChances(pack: UtPack): [UtCardTemplate, number][] {
  // Raridade sem carta no recorte é sorteada de novo: a chance dela se divide entre as outras.
  const pools = UT_RARITIES.map((r) => ({ odds: pack.odds[r], pool: packPool(pack, r) })).filter((p) => p.odds > 0 && p.pool.length);
  const totalOdds = pools.reduce((sum, p) => sum + p.odds, 0);
  return pools.flatMap(({ odds, pool }) => {
    const weights = drawWeights(pool), total = weights.reduce((sum, w) => sum + w, 0);
    return pool.map((t, i): [UtCardTemplate, number] => [t, (odds / totalOdds) * (weights[i] / total)]);
  });
}
const atLeastOne = (perCard: number, pack: UtPack) => 1 - (1 - perCard) ** pack.cards;

/** Quanto o pack deixa em média, aberto e vendido inteiro no leilão. */
export const packResale = (pack: UtPack): number => pack.cards * pullChances(pack).reduce((sum, [t, p]) => sum + p * auctionNet(t), 0);

/** A chance de cada faixa de overall, somada carta a carta. */
export function packOverallBands(pack: UtPack): OverallBand[] {
  const chance: Record<OverallBandId, number> = { '88+': 0, '84-87': 0, '80-83': 0, '<80': 0 };
  for (const [t, p] of pullChances(pack)) chance[bandOf(t.overall)] += p;
  return BANDS.map(({ id }) => ({ id, perCard: chance[id], perPack: atLeastOne(chance[id], pack) }));
}

/** Chance de vir ao menos uma carta de overall maior que o do titular da função dela. */
export function packUpgrade(state: UtState, pack: UtPack): number {
  const five = state.clubCards.filter((c) => state.activeSquad[c.role] === c.id);
  const better = ([t]: [UtCardTemplate, number]) => !five.some((c) => (c.role === t.role ? c.overall >= t.overall : c.playerId === t.playerId));
  return atLeastOne(pullChances(pack).filter(better).reduce((sum, [, p]) => sum + p, 0), pack);
}

/** As melhores cartas que podem sair, um jogador por vez. */
export function packHighlights(pack: UtPack, count = 5): UtCardTemplate[] {
  return UT_RARITIES.filter((r) => pack.odds[r] > 0).flatMap((r) => packPool(pack, r))
    .sort((a, b) => b.overall - a.overall || rarityRank(b.rarity) - rarityRank(a.rarity))
    .filter((t, i, all) => all.findIndex((x) => x.nick === t.nick) === i).slice(0, count);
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
  name: 'Pack Seleção da Semana', description: 'Quatro cartas no nível do Ouro RMR, cada uma com chance de ser da Seleção.', price: 40_000, cards: 4, totwChance: 0.08, base: 'OURO_RMR',
};

/** O mesmo formato dos packs fixos, para a tela mostrar as chances sem a parte da Seleção. */
export const totwPackOdds = (): { totw: number; odds: Record<UtRarity, number>; bands: OverallBand[] } => {
  const base = getUtPack(TOTW_PACK.base)!;
  const rest = 1 - TOTW_PACK.totwChance;
  const stars = totwTemplates(Date.now());
  const bands = packOverallBands(base).map(({ id, perCard }) => {
    const chance = perCard * rest + (TOTW_PACK.totwChance * stars.filter((t) => bandOf(t.overall) === id).length) / stars.length;
    return { id, perCard: chance, perPack: 1 - (1 - chance) ** TOTW_PACK.cards };
  });
  return { totw: TOTW_PACK.totwChance, odds: Object.fromEntries(UT_RARITIES.map((r) => [r, base.odds[r] * rest])) as Record<UtRarity, number>, bands };
};

export const totwTemplates = (now: number): UtCardTemplate[] => teamOfTheWeek(weekOf(now)).map((p) => getUtTemplate(`totw-${p.playerId}`)!);

type Opened = UtResult<{ cards: UtCard[] }>;
/** Todo pack aberto conta nos marcos da temporada. */
const counted = (result: Opened, now: number): Opened => (result.ok ? { ...result, state: advanceMissions(result.state, { packs: 1 }, now) } : result);

export function openTotwPack(state: UtState, now = Date.now(), seed?: number): Opened {
  const { price, cards: size, totwChance, base, name } = TOTW_PACK;
  if (state.utCoins < price) return { state, ok: false, cards: [], message: `Faltam ${(price - state.utCoins).toLocaleString('pt-BR')} moedas.` };
  const rng = makeRng(seed ?? hashSeed(`${state.seed}-pack-totw-${state.nextSerial}`));
  const stars = totwTemplates(now);
  const templates = rollPack({ ...getUtPack(base)!, cards: size }, rng);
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
  if (state.utCoins < deal.price) return refuse(`Faltam ${(deal.price - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  const { id } = deal.pack;
  // Entra no estoque e sai dele na mesma ação: quem já tinha packs guardados fica com a mesma quantidade.
  const paid: UtState = { ...state, utCoins: state.utCoins - deal.price, packDealDay: dayOf(now), unopenedPacks: { ...state.unopenedPacks, [id]: (state.unopenedPacks[id] ?? 0) + 1 } };
  return counted(openUtPack(paid, id, seed), now);
}

/** openUtPack com o progresso da temporada. É o que a loja usa. */
export const openStorePack = (state: UtState, packId: UtPackId, now = Date.now(), seed?: number): Opened => counted(openUtPack(state, packId, seed), now);

export const totwPackEndsAt = nextWeekReset;
