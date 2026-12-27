// O catálogo das atividades fora do jogo. Trocar ou acrescentar uma é mexer aqui e nos textos; o minigame dela é um arquivo em games/.
import type { Temper } from '../story/types.ts';
import type { OutingId, TwistCode } from './types.ts';

export interface OutingSpec {
  /** Quantos jogadores cabem. */
  min: number;
  max: number;
  /** Preço em mil: fixo e por cabeça. */
  baseK: number;
  headK: number;
  /** Pontos que cada dupla presente soma, antes da nota, do gosto e da repetição. */
  pull: number;
  /** Cansaço a mais que a noite comum. */
  tires?: number;
  /** Moral de quem foi. */
  morale?: number;
  /** Risco de burnout que sai de quem foi. */
  relief?: number;
  /** Relação de cada um com o técnico, que senta junto. */
  bond?: number;
  /** Gostos de outras atividades que a conversa revela. */
  reveals?: number;
  /** Pontos de idioma para quem ainda se perde na call. */
  language?: number;
  /** Quantas vezes mais as duplas com o IGL ganham. */
  caller?: number;
  /** Chance de cada imprevisto. */
  risk: Partial<Record<TwistCode, number>>;
  /** Quem costuma gostar mais ou menos. */
  leans: Partial<Record<Temper, number>>;
}

export const OUTINGS: Record<OutingId, OutingSpec> = {
  jogos: { min: 3, max: 8, baseK: 1, headK: 0.4, pull: 3.2, risk: { ATRASO: 0.04, TRETA: 0.02 }, leans: { GOZADOR: 0.15, PRODIGIO: 0.1, ESTRELA: -0.1 } },
  quem: { min: 4, max: 8, baseK: 0.5, headK: 0.1, pull: 2.3, reveals: 2, risk: { TRETA: 0.02 }, leans: { LIDER: 0.15, CASCUDO: 0.1, CALADO: -0.1 } },
  karaoke: { min: 2, max: 2, baseK: 1, headK: 0.5, pull: 9, risk: { VAZOU: 0.08 }, leans: { GOZADOR: 0.25, ESTRELA: 0.15, CALADO: -0.2, METODICO: -0.1 } },
  cartas: { min: 3, max: 5, baseK: 1, headK: 0.2, pull: 3.6, bond: 2, risk: { ATRASO: 0.04, TRETA: 0.03 }, leans: { METODICO: 0.15, CASCUDO: 0.15, ESQUENTADO: -0.15 } },
  churrasco: { min: 4, max: 8, baseK: 2, headK: 0.4, pull: 2.8, morale: 2, relief: 3, risk: { ATRASO: 0.06, VAZOU: 0.03 }, leans: { CASCUDO: 0.2, LIDER: 0.1, PRODIGIO: -0.05 } },
  boliche: { min: 4, max: 6, baseK: 1.5, headK: 0.4, pull: 3.5, tires: 1, risk: { ATRASO: 0.03, TRETA: 0.03 }, leans: { GOZADOR: 0.1, ESTRELA: 0.05, METODICO: 0.05 } },
  kart: { min: 2, max: 6, baseK: 2, headK: 0.8, pull: 3.2, tires: 1, morale: 3, risk: { TRETA: 0.07, VAZOU: 0.03 }, leans: { ESQUENTADO: 0.2, PRODIGIO: 0.15, METODICO: -0.1 } },
  escape: { min: 3, max: 5, baseK: 1.5, headK: 0.4, pull: 3.6, caller: 1.5, risk: { TRETA: 0.04 }, leans: { METODICO: 0.2, LIDER: 0.15, ESQUENTADO: -0.15 } },
  idioma: { min: 2, max: 8, baseK: 0.8, headK: 0.1, pull: 1.8, language: 6, risk: {}, leans: { METODICO: 0.1, CALADO: 0.1, ESTRELA: -0.15 } },
};
export const OUTING_IDS = Object.keys(OUTINGS) as OutingId[];
/** Save com atividade que saiu do catálogo abre igual: ela só não aparece. */
export const outingSpec = (what: string): OutingSpec | undefined => (Object.hasOwn(OUTINGS, what) ? OUTINGS[what as OutingId] : undefined);
