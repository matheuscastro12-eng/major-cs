// O ritmo dos packs: quantos se abrem por dia, quando chega o pack ganho e quanto o sorteio segura a carta alta num clube
// novo. Loja, servidor e simulação leem daqui, e a chance mostrada na tela sai do mesmo pack que vai a sorteio.
import { createUtCard, getUtTemplate, PULL, rarityRank, UT_RARITIES } from './cards.ts';
import type { UtCardTemplate, UtPack, UtPackId, UtRarity, UtState } from './types.ts';

export interface PacePhase {
  /** Último dia de clube em que a fase vale. O dia 1 é o da criação. */
  until: number;
  /** Packs que se abrem por dia, ganhos ou comprados. */
  packsPerDay: number;
  /** Dias entre um pack ganho e o próximo. 0: chega na hora. */
  wonEvery: number;
  /** Dias entre uma carta de prêmio e a próxima. 0: chega na hora. */
  cardEvery: number;
  /** Quanto cada ponto de overall encarece a carta dentro da raridade. */
  pull: number;
  /** Quanto resta da chance de MVP EVENTO para cima. O que sai vai para a raridade mais comum do pack. */
  rare: number;
  /** Quanto cada ponto de overall acima de STOCK_FROM rareia a carta no estoque do mercado. 1: todas aparecem igual. O preço não muda. */
  stock: number;
}

export const STOCK_FROM = 84;
/** Dia de clube em que chega a primeira carta de prêmio. */
export const FIRST_CARD_DAY = 10;

export const PACE_PHASES: readonly PacePhase[] = [
  { until: 7, packsPerDay: 2, wonEvery: 2, cardEvery: 7, pull: 1.8, rare: 0.35, stock: 1.7 },
  { until: 14, packsPerDay: 2, wonEvery: 2, cardEvery: 7, pull: 1.65, rare: 0.45, stock: 1.6 },
  { until: 21, packsPerDay: 3, wonEvery: 1, cardEvery: 7, pull: 1.5, rare: 0.7, stock: 1.3 },
  // O sorteio e os packs já são os de sempre. Só as cartas de prêmio ainda chegam uma por semana.
  { until: 42, packsPerDay: 5, wonEvery: 0, cardEvery: 7, pull: PULL, rare: 1, stock: 1.15 },
  { until: Infinity, packsPerDay: 5, wonEvery: 0, cardEvery: 0, pull: PULL, rare: 1, stock: 1.15 },
];
const SETTLED = PACE_PHASES[PACE_PHASES.length - 1];
/** A fase mexe no sorteio dos packs? */
const isTuned = (p: PacePhase) => p.pull !== PULL || p.rare !== 1;

export interface PackWait {
  id: UtPackId;
  /** Dia em que o pack chega ao estoque. */
  day: string;
}

/** O peso de uma carta no estoque do mercado, na fase do clube. */
export const stockWeight = (stock: number) => (t: { overall: number }): number => stock ** Math.min(0, STOCK_FROM - t.overall);

export interface CardWait {
  templateId: string;
  day: string;
}

/** Tudo o que o clube guarda do ritmo. O servidor grava em economy_state. */
export interface PackPace {
  /** Dia da criação. Clube de antes desta regra não tem: ele já passou das primeiras semanas. */
  founded?: string;
  /** Dia a que `opened` se refere. */
  day?: string;
  opened?: number;
  /** Packs ganhos que ainda não chegaram, na ordem de chegada. */
  queue?: PackWait[];
  /** O dia do último pack ganho já marcado, na fila ou entregue. */
  last?: string;
  /** Cartas de prêmio que ainda não chegaram, já sorteadas. */
  cards?: CardWait[];
  lastCard?: string;
}

const DAY = 86_400_000;
export const paceDay = (now: number): string => new Date(now).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => paceDay(Date.parse(day) + n * DAY);
const ageOn = (founded: string, day: string) => Math.max(1, Math.round((Date.parse(day) - Date.parse(founded)) / DAY) + 1);
const phaseOn = (founded: string | undefined, day: string): PacePhase => {
  const age = founded ? ageOn(founded, day) : Infinity;
  return PACE_PHASES.find((p) => age <= p.until) ?? SETTLED;
};

export const pacePhase = (state: Pick<UtState, 'packPace'>, now = Date.now()): PacePhase => phaseOn(state.packPace?.founded, paceDay(now));

/** Quando o sorteio dos packs passa a ser o de sempre. null: já é. */
export function fullOddsAt(state: Pick<UtState, 'packPace'>, now = Date.now()): number | null {
  const founded = state.packPace?.founded;
  if (!founded || !isTuned(pacePhase(state, now))) return null;
  return Date.parse(addDays(founded, PACE_PHASES.filter(isTuned).at(-1)!.until));
}

// ─── Teto do dia ─────────────────────────────────────────────────────────────

export function packsToday(state: Pick<UtState, 'packPace'>, now = Date.now()): { opened: number; max: number; left: number } {
  const { day, opened: count = 0 } = state.packPace ?? {}, max = pacePhase(state, now).packsPerDay, opened = day === paceDay(now) ? count : 0;
  return { opened, max, left: Math.max(0, max - opened) };
}

/** Quando a conta do dia recomeça. */
export const nextPackDay = (now = Date.now()): number => Date.parse(addDays(paceDay(now), 1));

export const packLimitMessage = (state: Pick<UtState, 'packPace'>, now = Date.now()): string => `Você já abriu os ${packsToday(state, now).max} packs de hoje. Amanhã tem mais.`;

/** Todo pack aberto passa por aqui uma vez, ganho, comprado, da oferta ou da Seleção. */
export const countPack = (state: UtState, now: number): UtState =>
  ({ ...state, packPace: { ...state.packPace, day: paceDay(now), opened: packsToday(state, now).opened + 1 } });

// ─── Fila dos prêmios ───────────────────────────────────────────────────

const addPack = (owned: UtState['unopenedPacks'], id: UtPackId, n = 1): UtState['unopenedPacks'] => ({ ...owned, [id]: (owned[id] ?? 0) + n });

/** Guarda os packs de um prêmio. Num clube novo eles chegam um de cada vez, na ordem em que foram ganhos. */
export function grantPacks(state: UtState, packs: Partial<Record<UtPackId, number>>, now = Date.now()): UtState {
  const today = paceDay(now), { founded } = state.packPace ?? {};
  let { unopenedPacks } = state, last = state.packPace?.last;
  const queue = [...(state.packPace?.queue ?? [])];
  for (const [id, n] of Object.entries(packs) as [UtPackId, number][]) {
    if (!founded || phaseOn(founded, today) === SETTLED) {
      unopenedPacks = addPack(unopenedPacks, id, n);
      continue;
    }
    for (let i = 0; i < n; i++) {
      const next = last ? addDays(last, phaseOn(founded, last).wonEvery) : today;
      last = next > today ? next : today;
      if (last === today) unopenedPacks = addPack(unopenedPacks, id);
      else queue.push({ id, day: last });
    }
  }
  if (last === state.packPace?.last) return { ...state, unopenedPacks };
  return { ...state, unopenedPacks, packPace: { ...state.packPace, last, queue } };
}

/** Carta de prêmio num clube novo: devolve as que chegam agora e deixa as outras na fila. */
export function holdCards(state: UtState, templates: UtCardTemplate[], now = Date.now()): { state: UtState; now: UtCardTemplate[] } {
  const today = paceDay(now), { founded, cards = [] } = state.packPace ?? {}, here: UtCardTemplate[] = [], queue = [...cards];
  if (!founded || phaseOn(founded, today) === SETTLED) return { state, now: templates };
  let last = state.packPace?.lastCard;
  for (const t of templates) {
    const next = last ? addDays(last, phaseOn(founded, last).cardEvery) : addDays(founded, FIRST_CARD_DAY - 1);
    last = next > today ? next : today;
    if (last === today) here.push(t);
    else queue.push({ templateId: t.templateId, day: last });
  }
  return { state: { ...state, packPace: { ...state.packPace, lastCard: last, cards: queue } }, now: here };
}

/** Entrega o que já chegou: packs ao estoque, cartas ao clube. Sem nada para entregar, devolve o mesmo clube. */
export function releasePacks(state: UtState, now = Date.now()): UtState {
  const { queue = [], cards = [] } = state.packPace ?? {}, today = paceDay(now), here = (w: { day: string }) => w.day <= today;
  if (!queue.some(here) && !cards.some(here)) return state;
  const arrived = cards.filter(here).flatMap((w) => getUtTemplate(w.templateId) ?? []);
  return {
    ...state, unopenedPacks: queue.filter(here).reduce((owned, w) => addPack(owned, w.id), state.unopenedPacks),
    ...(arrived.length ? { nextSerial: state.nextSerial + arrived.length, clubCards: [...state.clubCards, ...arrived.map((t, i) => createUtCard(t, 1 + state.nextSerial + i, state.nextSerial + i, true))] } : {}),
    packPace: { ...state.packPace, queue: queue.filter((w) => !here(w)), cards: cards.filter((w) => !here(w)) },
  };
}

/** As cartas de prêmio que ainda vão chegar, da primeira à última. */
export const cardsOnTheWay = (state: Pick<UtState, 'packPace'>, now = Date.now()): { card: UtCardTemplate; at: number }[] =>
  (state.packPace?.cards ?? []).filter((w) => w.day > paceDay(now)).flatMap((w) => {
    const card = getUtTemplate(w.templateId);
    return card ? [{ card, at: Date.parse(w.day) }] : [];
  });

/** Os packs ganhos que ainda vão chegar, do primeiro ao último. */
export const packsOnTheWay = (state: Pick<UtState, 'packPace'>, now = Date.now()): (PackWait & { at: number })[] =>
  (state.packPace?.queue ?? []).filter((w) => w.day > paceDay(now)).map((w) => ({ ...w, at: Date.parse(w.day) }));

export const prizesOnTheWay = (state: Pick<UtState, 'packPace'>): number => (state.packPace?.queue?.length ?? 0) + (state.packPace?.cards?.length ?? 0);
export const HELD_MESSAGE = 'Prêmio de clube novo chega aos poucos: veja as datas em Packs, Estoque.';

// ─── Sorteio das primeiras semanas ───────────────────────────────────────────

const RARE_FROM = rarityRank('MVP EVENTO');
const tuned = new WeakMap<UtPack, Map<PacePhase, UtPack>>();

/** O pack como ele sai hoje para este clube. É este que vai a sorteio, e é dele que a tela tira as chances. */
export function packNow(state: Pick<UtState, 'packPace'>, pack: UtPack, now = Date.now()): UtPack {
  const phase = pacePhase(state, now);
  if (!isTuned(phase)) return pack;
  const known = tuned.get(pack) ?? new Map<PacePhase, UtPack>();
  tuned.set(pack, known);
  let next = known.get(phase);
  if (!next) {
    const common = UT_RARITIES.find((r) => pack.odds[r] > 0)!, odds: Record<UtRarity, number> = { ...pack.odds };
    for (const r of UT_RARITIES.slice(RARE_FROM)) {
      odds[common] += odds[r] * (1 - phase.rare);
      odds[r] *= phase.rare;
    }
    next = { ...pack, odds, pull: phase.pull };
    known.set(phase, next);
  }
  return next;
}
