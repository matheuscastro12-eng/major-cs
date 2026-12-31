// A chamada que abre o round: o técnico a dá no freeze-time, e ela decide onde cada um começa, a que horas o time entra e
// quantos esperam em cada bomb. Nada aqui soma chance: o que ela rende é o que acontecer em campo.
import type { CtOpening, MapId, OpeningCall, Side, TrOpening } from '../types.ts';
import { pathMetres, siteLandmark, trSpots } from './liveMatch.ts';
import type { TrShape, TrTempo, Zone } from './tactics/demoPlaybooks.ts';
import * as exact from './exact.ts';

export interface TrOpeningPlan {
  site?: 'A' | 'B';
  shape: TrShape;
  tempo?: TrTempo;
  /** Larga na hora, sem parar no ponto de espera. */
  rush?: true;
  /** Quantos vão tomar o meio antes de escolher o bomb. */
  mid?: number;
}
export const TR_OPENINGS: Readonly<Record<TrOpening, TrOpeningPlan>> = {
  DEFAULT: { shape: 'default' },
  VAI_A: { site: 'A', shape: 'grouped', tempo: 'mid' },
  VAI_B: { site: 'B', shape: 'grouped', tempo: 'mid' },
  SPLIT_A: { site: 'A', shape: 'split', tempo: 'mid' },
  SPLIT_B: { site: 'B', shape: 'split', tempo: 'mid' },
  RUSH_A: { site: 'A', shape: 'grouped', tempo: 'fast', rush: true },
  RUSH_B: { site: 'B', shape: 'grouped', tempo: 'fast', rush: true },
  MEIO: { shape: 'default', mid: 3 },
};

export interface CtOpeningPlan {
  /** Quantos começam em cada zona. Sem isto, o setup é um dos que os profissionais usam com aquela compra. */
  counts?: Readonly<Record<Zone, number>>;
  /** Postos adiantados, na direção deles, ou colados no bomb. */
  lean?: 'AHEAD' | 'BACK';
  /** Parte da espera de sempre até alguém ir buscar a briga. */
  brave?: number;
}
export const CT_OPENINGS: Readonly<Record<CtOpening, CtOpeningPlan>> = {
  DEFAULT: {},
  STACK_A: { counts: { A: 4, M: 0, B: 1 } },
  STACK_B: { counts: { A: 1, M: 0, B: 4 } },
  MEIO: { counts: { A: 1, M: 3, B: 1 } },
  AGRESSIVO: { lean: 'AHEAD', brave: 0.45 },
  RECUADO: { counts: { A: 2, M: 0, B: 3 }, lean: 'BACK', brave: 1.6 },
};

const BOOK: Record<Side, readonly OpeningCall[]> = { TR: Object.keys(TR_OPENINGS) as TrOpening[], CT: Object.keys(CT_OPENINGS) as CtOpening[] };
/** O que dá para chamar neste mapa. Onde o TR não tem lugar no meio, ninguém promete tomá-lo. */
export const openingsFor = (mapId: MapId, side: Side): OpeningCall[] => BOOK[side].filter((call) => call !== 'MEIO' || side === 'CT' || trSpots(mapId, 'M').length > 0);
export const isOpening = (mapId: MapId, side: Side, call: unknown): call is OpeningCall => openingsFor(mapId, side).includes(call as OpeningCall);

/** Metros em que a preferência por um posto adiantado ou recuado cai a um terço. */
const LEAN_M = 22;
/** Quanto pesa cada posto da defesa nesta chamada. */
export function postLean(mapId: MapId, lean: CtOpeningPlan['lean']): (zone: Zone, landmark: string) => number {
  if (!lean) return () => 1;
  return (zone, landmark) => {
    const metres = lean === 'AHEAD' ? pathMetres(mapId, landmark, 'TSpawn')
      : Math.min(...(zone === 'M' ? (['A', 'B'] as const) : [zone]).map((site) => pathMetres(mapId, landmark, siteLandmark(mapId, site))));
    return exact.exp(-metres / LEAN_M);
  };
}
