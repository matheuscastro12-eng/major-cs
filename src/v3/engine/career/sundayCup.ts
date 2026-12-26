// A copa online de domingo: quem caiu no sábado antes da final ainda pode jogar a copa aberta da semana, com o time de sempre
// ou com o banco em campo. Ninguém entra sozinho: sem resposta, o domingo é de descanso.
import type { RealPlayer } from '../../data/realTeams.ts';
import { getActiveTournamentForWeek, getEntryEventsForWeek, isCashCup, isDip, isSundayCup } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { enterSunday } from './competition.ts';
import { CLOSING_DAY, getDiary } from './diary.ts';
import { dipNear, noteDip } from './dips.ts';
import { absWeek, benchOf, getUserClub, startersOf, updateUserPlayers } from './shared.ts';
import type { FmCareerState } from './types.ts';

/** Um reserva em campo e o titular que ele poupa. */
export interface SundaySub { in: RealPlayer; out: RealPlayer }
export interface SundayOffer {
  event: Tournament;
  /** Quem entraria com o banco em campo. Vazio em clube sem reserva. */
  subs: SundaySub[];
  /** A copa não nos aceita hoje: a semana em que já jogamos, ou marcamos, outro evento abaixo do nosso nível. */
  shut?: number;
}

/** O banco inteiro em campo: cada reserva entra na função dele e poupa o mais cansado dela; sem ninguém nela, o mais cansado do time. */
function benchPlan(state: FmCareerState): SundaySub[] {
  const club = getUserClub(state);
  const tired = [...startersOf(club)].sort((a, b) => b.fatigue - a.fatigue);
  return benchOf(club).flatMap((reserve) => {
    const at = tired.findIndex((p) => p.role === reserve.role);
    const [out] = tired.splice(Math.max(0, at), 1);
    return out ? [{ in: reserve, out }] : [];
  });
}

/** A copa que ainda aceita o clube hoje. null fora do domingo, para quem foi à final, segue vivo num evento de duas semanas, jogou o Major ou a própria copa, ou está acima do limite dela no ranking. */
export function sundayCup(state: FmCareerState): SundayOffer | null {
  if (getDiary(state).day !== CLOSING_DAY || state.liveMatch || state.lastMatchAbsWeek !== absWeek(state) || isSundayCup(state) || state.entry?.week !== state.week) return null;
  const played = getActiveTournamentForWeek(state);
  const { place } = state.matchHistory[0];
  if (!played || played.kind === 'MAJOR' || isCashCup(played) || !place || place[0] <= 2) return null;
  const event = getEntryEventsForWeek(state, state.week).find(isCashCup);
  if (!event) return null;
  const shut = isDip(state, event) && dipNear(state, state.week, true);
  return { event, subs: benchPlan(state), ...(shut && { shut }) };
}

const swapIn = (state: FmCareerState, pairs: readonly { in: string; out: string }[]): FmCareerState => {
  const up = new Set(pairs.map((x) => x.in)), down = new Set(pairs.map((x) => x.out));
  return pairs.length ? updateUserPlayers(state, (p) => (up.has(p.id) ? { ...p, isStarter: true } : down.has(p.id) ? { ...p, isStarter: false } : p)) : state;
};
/** O time com o banco em campo, sem entrar em copa nenhuma. */
export const fielded = (state: FmCareerState, { subs }: SundayOffer): FmCareerState => swapIn(state, subs.map((x) => ({ in: x.in.id, out: x.out.id })));

/** Inscreve o clube na copa de hoje. O jogo ainda precisa ser aberto por quem chama. */
export function enterSundayCup(state: FmCareerState, bench: boolean): FmCareerState {
  const offer = sundayCup(state);
  if (!offer || offer.shut || (bench && !offer.subs.length)) return state;
  const noted = isDip(state, offer.event) ? noteDip(state) : state;
  return bench ? enterSunday(fielded(noted, offer), offer.event, offer.subs.map((x) => ({ in: x.in.id, out: x.out.id }))) : enterSunday(noted, offer.event, undefined);
}

/** A copa acabou: quem foi poupado volta ao time titular. Se a escalação mudou no meio dela, fica como o técnico deixou. */
export function endSundayCup(state: FmCareerState): FmCareerState {
  if (!isSundayCup(state)) return state;
  const at = new Map(getUserClub(state).players.map((p) => [p.id, p.isStarter]));
  return swapIn(state, (state.entry!.subs ?? []).filter((x) => at.get(x.in) === true && at.get(x.out) === false).map((x) => ({ in: x.out, out: x.in })));
}

/** O reserva jogou a copa desta semana: ela conta para ele como semana de titular. */
export const playedSunday = (state: FmCareerState, playerId: string): boolean => isSundayCup(state) && !!state.entry!.subs?.some((x) => x.in === playerId);
