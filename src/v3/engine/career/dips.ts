// Jogar abaixo do nível: a base do circuito aceita um clube grande de vez em quando, e a taça dela não vira rotina.
import { getCalendarWeek, isDip } from '../../data/tournaments.ts';
import { absWeek, weekOfYear } from './shared.ts';
import type { FmCareerState } from './types.ts';

/** De quantas em quantas semanas os organizadores da base aceitam um clube acima do nível deles. */
export const DIP_WEEKS = 4;
/** A semana do outro evento abaixo do nosso nível, jogado ou marcado, que fecha esta para mais um. null com o caminho livre. `sameWeek`: o de sábado também conta, para quem quer a copa de domingo. */
export function dipNear(state: FmCareerState, week: number, sameWeek = false): number | null {
  const at = absWeek({ season: state.season, week });
  const planned = (state.plans ?? []).flatMap((x) => {
    const event = x.season === state.season && x.week > state.week && x.tournamentId ? getCalendarWeek(x.week).tournaments.find((t) => t.id === x.tournamentId) : null;
    return event && isDip(state, event, x.week) ? [absWeek(x)] : [];
  });
  const near = [...(state.dips ?? []), ...planned].find((x) => (sameWeek || x !== at) && Math.abs(x - at) < DIP_WEEKS);
  return near === undefined ? null : weekOfYear(near);
}
/** Anota que o clube jogou abaixo do nível nesta semana. */
export const noteDip = (state: FmCareerState): FmCareerState => {
  const now = absWeek(state);
  return { ...state, dips: [...(state.dips ?? []).filter((x) => x !== now && now - x < DIP_WEEKS), now] };
};
