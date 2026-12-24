// Janela do circuito: o mercado respira entre um Major e o corte do ranking seguinte.
import { SEASON_CALENDAR } from '../../../data/tournaments.ts';

export type MarketPhase = 'ABERTA' | 'RETA_FINAL' | 'TRAVADA';
export interface MarketWindow {
  phase: MarketPhase;
  /** Semanas até a trava, contando esta; na trava, até reabrir. */
  weeks: number;
}

/** Do corte ao fim do Major: quem foi convidado não mexe no time titular. */
const LOCKS = SEASON_CALENDAR.flatMap(({ week: cut, cutFor }) => (cutFor
  ? [{ cut, end: Math.max(...SEASON_CALENDAR.filter((w) => w.tournaments.some((t) => t.kind === 'MAJOR' && t.majorCycle === cutFor)).map((w) => w.week)) }] : []));

export function getMarketWindow(week: number): MarketWindow {
  const lock = LOCKS.find((l) => week > l.cut && week <= l.end);
  if (lock) return { phase: 'TRAVADA', weeks: lock.end - week + 1 };
  const cut = LOCKS.find((l) => week <= l.cut)?.cut ?? week;
  return { phase: cut - week <= 1 ? 'RETA_FINAL' : 'ABERTA', weeks: cut - week + 1 };
}
