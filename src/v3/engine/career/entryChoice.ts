// A inscrição da semana. O calendário já põe o clube no evento mais forte aberto a ele; aqui o técnico troca de evento ou fica em casa.
// Só nas semanas que ainda vêm: na segunda-feira a lista fecha e o evento abre.
import { getActiveTournamentForWeek, getCalendarWeek, getEntryEventsForWeek, isDip, opensTwoWeeks, planFor, SEASON_WEEKS } from '../../data/tournaments.ts';
import type { EventPlan, Tournament } from '../../data/tournaments.ts';
import { campaignOf, invitedMajor, likelyEvent } from './balance.ts';
import { competitionIdOf, weekEvents } from './competition.ts';
import { WORN } from './depth/staff.ts';
import { getDiary, MATCH_DAY } from './diary.ts';
import { dipNear, noteDip } from './dips.ts';
import { carryForecasts, forecastEvent } from './forecast.ts';
import type { EventForecast } from './forecast.ts';
import { isAlive } from './formats.ts';
import { absWeek, getUserClub, isBuilding, mean, pushInbox, shiftBoard, startersOf } from './shared.ts';
import type { FmCareerState } from './types.ts';

export interface EntryOption {
  /** null = ficar em casa e treinar. */
  event: Tournament | null;
  /** O que o calendário daria sem escolha nenhuma. */
  usual: boolean;
  chosen: boolean;
  /** Evento abaixo do nosso nível que não nos aceita nesta semana: a semana do outro, que ocupa o lugar dele. */
  shut?: number;
}
export interface WeekEntry {
  season: number;
  week: number;
  /** Os eventos abertos ao clube, do mais forte ao mais fraco, e por último ficar em casa. */
  options: EntryOption[];
  /** Evento de duas semanas que pode chegar até esta: se o clube passar de fase nele, a semana é dele e a escolha cai. */
  pending: Tournament | null;
}

/** O evento da semana anterior que pode seguir nesta, e se já é certo que segue. */
function heldOver(state: FmCareerState, week: number): { event: Tournament; sure: boolean } | null {
  if (week > state.week + 1) {
    const before = likelyEvent(state, week - 1);
    return before && opensTwoWeeks(before) ? { event: before, sure: false } : null;
  }
  const running = weekEvents(state).find((e) => e.continues && isAlive(e.edition, state.userClubId));
  return running ? { event: running.tournament, sure: state.lastMatchAbsWeek === absWeek(state) } : null;
}

/** O que dá para escolher numa semana desta temporada que ainda não chegou. null quando não há escolha: pausa, Major, playoffs garantidos ou nenhum evento aberto. */
export function weekEntry(state: FmCareerState, week: number): WeekEntry | null {
  if (week <= state.week || week > SEASON_WEEKS || isBuilding(state) || invitedMajor(state, week)) return null;
  const events = getEntryEventsForWeek(state, week);
  const held = heldOver(state, week);
  if (!events.length || held?.sure) return null;
  const chosen = likelyEvent(state, week);
  const near = dipNear(state, week);
  return {
    season: state.season, week, pending: held?.event ?? null,
    options: [...events, null].map((event, i) => ({
      event, usual: i === 0, chosen: event === chosen, ...(near && event && event !== chosen && isDip(state, event, week) && { shut: near }),
    })),
  };
}

/** Até onde olhar atrás de uma escolha: mais longe que isso o ranking ainda muda a lista. */
const CHOICES_AHEAD = 3;
/** A próxima semana com mais de um evento aberto ao clube, depois de `from`: o que está marcado nela e quantos são. */
export function nextChoice(state: FmCareerState, from = state.week): { week: number; event: Tournament | null; count: number } | null {
  if (isBuilding(state)) return null;
  for (let week = from + 1; week <= state.week + CHOICES_AHEAD; week++) {
    const options = weekEntry(state, week)?.options ?? [];
    const count = options.filter((o) => o.event && !o.shut).length;
    if (count > 1) return { week, count, event: options.find((o) => o.chosen)?.event ?? null };
  }
  return null;
}

/** Grava a escolha. Voltar ao padrão apaga a anotação: o save fica como o de quem nunca mexeu. */
export function chooseEntry(state: FmCareerState, week: number, tournamentId: string | null): FmCareerState {
  const option = weekEntry(state, week)?.options.find((o) => (o.event?.id ?? null) === tournamentId);
  if (!option || option.chosen || option.shut) return state;
  const rest = (state.plans ?? []).filter((x) => x.season !== state.season || x.week !== week);
  return carryForecasts(state, withPlans(state, option.usual ? rest : [...rest, { season: state.season, week, tournamentId }]));
}

function withPlans(state: FmCareerState, plans: EventPlan[]): FmCareerState {
  const next: FmCareerState = { ...state, plans };
  if (!plans.length) delete next.plans;
  return next;
}

// ─── Segunda-feira ───────────────────────────────────────────────────────────

/** Ficar em casa é escolha livre uma vez; da segunda em diante, dentro destas semanas, a diretoria cobra. */
export const HOME_HABIT = { weeks: 6, loss: 3 } as const;
/** Semanas em casa por escolha, na conta da diretoria, terminando na semana pedida. */
const homeStreak = (state: FmCareerState, at: Pick<EventPlan, 'season' | 'week'>): number => (state.plans ?? [])
  .filter((x) => x.tournamentId === null && absWeek(x) <= absWeek(at) && absWeek(at) - absWeek(x) < HOME_HABIT.weeks).length;

/** O que uma semana em casa custa com a diretoria: quantas já seriam, e a confiança que cai. */
export function homeToll(state: FmCareerState, week: number): { count: number; loss: number } {
  const at = { season: state.season, week };
  const count = homeStreak(state, at) + Number(planFor(state, week)?.tournamentId !== null);
  return { count, loss: HOME_HABIT.loss * (count - 1) };
}

/**
 * A lista fechou. A escolha que vale ganha a média do que o padrão daria, para a conta do fim da campanha; a que o Major,
 * os playoffs ou o ranking derrubaram sai do save.
 */
export function closeEntry(state: FmCareerState): FmCareerState {
  if (!state.plans) return state;
  const now = absWeek(state);
  const kept = withPlans(state, state.plans.filter((x) => x.season === state.season || now - absWeek(x) < HOME_HABIT.weeks));
  const plan = planFor(kept, kept.week);
  if (!plan) return kept;
  const [usual] = getEntryEventsForWeek(kept, kept.week);
  const active = getActiveTournamentForWeek(kept);
  const others = kept.plans!.filter((x) => x !== plan);
  if (active?.kind === 'MAJOR' || active?.opensAt || !usual || active === usual) {
    const next = withPlans(kept, others);
    return plan.tournamentId && active === usual && usual.id !== plan.tournamentId ? tellShut(next, plan.tournamentId, usual) : next;
  }
  const { mean: average } = forecastEvent(kept, usual, { season: kept.season, week: kept.week });
  const next = withPlans(kept, [...others, { ...plan, usual: { tournamentId: usual.id, prizeK: tenth(average.prizeK), points: tenth(average.points) } }]);
  return active ? (isDip(kept, active) ? noteDip(next) : next) : tellHome(next);
}
const tenth = (n: number): number => Math.round(n * 10) / 10;

/** A porta do evento escolhido fechou antes da semana chegar. */
function tellShut(state: FmCareerState, eventId: string, usual: Tournament): FmCareerState {
  const event = getCalendarWeek(state.week).tournaments.find((t) => t.id === eventId)!;
  const { vrsRank } = getUserClub(state);
  return pushInbox(state, {
    from: 'TORNEIO', senderName: 'Operações do clube', link: 'CALENDARIO', choices: [], subject: `A inscrição no ${event.name} caiu`,
    body: `${vrsRank > event.maxVrsRank ? `Só entra o top ${event.maxVrsRank}` : `Só entra quem está do #${event.minVrsRank} para baixo`}, e estamos em #${vrsRank}. Vamos ao ${usual.name}.`,
  });
}

/** Segunda semana em casa em pouco tempo: o conselho lembra que o clube vive de jogar. */
function tellHome(state: FmCareerState): FmCareerState {
  const { count, loss } = homeToll(state, state.week);
  return loss ? pushInbox(shiftBoard(state, -loss), {
    from: 'DIRETORIA', senderName: 'Conselho do clube', link: 'CALENDARIO', choices: [], subject: 'De novo sem jogar',
    body: `É a semana em casa número ${count} em ${HOME_HABIT.weeks}. O clube vive de prêmio e de aparecer no palco: a confiança da diretoria caiu ${loss}.`,
  }) : state;
}

// ─── O resultado da escolha ──────────────────────────────────────────────────

export interface EntryResult {
  /** null = a semana em casa. */
  event: Tournament | null;
  usual: Tournament;
  /** O que a campanha rendeu. */
  prizeK: number;
  points: number;
  /** O que o padrão daria em média. */
  usualPrizeK: number;
  usualPoints: number;
}
/** O que a escolha de uma semana rendeu, ao lado do que o padrão daria. null sem escolha, ou com a campanha em aberto. */
export function entryResult(state: FmCareerState, week: number = state.week): EntryResult | null {
  const plan = planFor(state, week);
  const { tournaments } = getCalendarWeek(week);
  const usual = plan?.usual && tournaments.find((t) => t.id === plan.usual!.tournamentId);
  if (!plan?.usual || !usual) return null;
  const event = tournaments.find((t) => t.id === plan.tournamentId) ?? null;
  const run = event && campaignOf(state, competitionIdOf(state.season, event));
  if (event ? !run?.place : week === state.week && getDiary(state).day < MATCH_DAY) return null;
  return { event, usual, prizeK: run?.prizeK ?? 0, points: run?.vrs ?? 0, usualPrizeK: plan.usual.prizeK, usualPoints: plan.usual.points };
}

// ─── A fala da comissão ──────────────────────────────────────────────────────

/** Sem chance real de taça em evento nenhum, a pergunta é para que jogar. */
const LONG_SHOT = 0.2;
/** Onde a semana rende mais para quem não vai levantar taça: o evento que mais soma pontos na média, ou ficar em casa quando todos tiram. null com taça ao alcance. undefined na lista = evento fechado para nós. */
export function bestUse(reads: readonly (EventForecast | null | undefined)[]): number | null {
  const events = reads.flatMap((read, i) => (read ? [{ i, read }] : []));
  if (events.some(({ read }) => read.title >= LONG_SHOT)) return null;
  const best = events.reduce((a, b) => (b.read.mean.points > a.read.mean.points ? b : a));
  return Math.round(best.read.mean.points) > 0 ? best.i : reads.indexOf(null);
}

/** ABOVE e BELOW: evento muito acima ou muito abaixo do nosso nível. TIRED e FRESH: ficar em casa com o time gasto ou inteiro. */
export interface EntryAdvice {
  code: 'ABOVE' | 'BELOW' | 'TIRED' | 'FRESH';
  name: string;
  /** Sem assistente contratado, quem fala é o capitão. */
  playerId?: string;
}
/** Chance de cair cedo que põe o evento acima de nós, e de título que o põe abaixo. */
const FAR_ABOVE = 0.6;
const FAR_BELOW = 0.5;

/** O que o assistente, ou o capitão, diz de uma escolha que destoa do nosso nível. null quando não há o que dizer. */
export function entryAdvice(state: FmCareerState, option: EntryOption, read: EventForecast | null): EntryAdvice | null {
  const starters = startersOf(getUserClub(state));
  const code = !option.event ? (mean(starters.map((p) => p.fatigue)) >= WORN ? 'TIRED' : 'FRESH')
    : read && read.early >= FAR_ABOVE && read.title < 0.05 ? 'ABOVE' : read && read.title >= FAR_BELOW ? 'BELOW' : null;
  if (!code) return null;
  return { code, ...entryVoice(state) };
}

/** Quem opina sobre a inscrição: o assistente tático ou, com a vaga aberta, o capitão. */
export function entryVoice(state: FmCareerState): { name: string; playerId?: string } {
  const assistant = state.staff.find((m) => m.role === 'ASSISTENTE_TATICO');
  if (assistant) return { name: assistant.name };
  const starters = startersOf(getUserClub(state));
  const captain = starters.find((p) => p.role === 'IGL') ?? starters[0];
  return { name: captain.nick, playerId: captain.id };
}
