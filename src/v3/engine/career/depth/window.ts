// Quando o mercado existe. Quem está vivo num campeonato não negocia; do corte ao fim do Major, quem foi convidado não mexe no time titular.
import { FREE_AGENT_CLUB_ID } from '../../../data/realTeams.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek, isSundayCup, opensTwoWeeks, SEASON_CALENDAR } from '../../../data/tournaments.ts';
import { likelyEvent } from '../balance.ts';
import { weekEvents } from '../competition.ts';
import type { WeekEvent } from '../competition.ts';
import { CLOSING_DAY, DAYS_PER_WEEK, firstDayOf, getDiary, MATCH_DAY } from '../diary.ts';
import { isAlive, partOfNode } from '../formats.ts';
import { absWeek, getUserClub } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { findPlayer } from './state.ts';
import type { NegotiationTable, TableKind } from './types.ts';

export type MarketPhase = 'ABERTA' | 'RETA_FINAL' | 'TRAVADA';
export interface MarketWindow {
  phase: MarketPhase;
  /** Semanas até a trava, contando esta; na trava, até reabrir. */
  weeks: number;
}

/** Do corte ao fim do Major: quem foi convidado não mexe no time titular. */
const LOCKS = SEASON_CALENDAR.flatMap(({ week: cut, cutFor }) => {
  const stages = cutFor ? SEASON_CALENDAR.flatMap((w) => w.tournaments.filter((t) => t.kind === 'MAJOR' && t.majorCycle === cutFor).map((t) => ({ week: w.week, name: t.name }))) : [];
  return stages.length ? [{ cut, end: Math.max(...stages.map((x) => x.week)), name: stages[0].name }] : [];
});
const lockAt = (week: number) => LOCKS.find((l) => week > l.cut && week <= l.end);

export function getMarketWindow(week: number): MarketWindow {
  const lock = lockAt(week);
  if (lock) return { phase: 'TRAVADA', weeks: lock.end - week + 1 };
  const cut = LOCKS.find((l) => week <= l.cut)?.cut ?? week;
  return { phase: cut - week <= 1 ? 'RETA_FINAL' : 'ABERTA', weeks: cut - week + 1 };
}

/** Titular de clube classificado, do corte ao fim do Major: não sai nem com o clube já eliminado. */
export const heldByMajor = (state: FmCareerState, player: RealPlayer): boolean =>
  player.isStarter && getMarketWindow(state.week).phase === 'TRAVADA' && !!state.majorInvites?.clubIds.includes(player.clubId);

// ─── A mesa ──────────────────────────────────────────────────────────────────

/** Mesa fechada: o campeonato que fechou e quando ela reabre. */
export interface DeskLock {
  /** Edição, para a tela levar até ela. null em save de antes das chaves. */
  eventId: string | null;
  name: string;
  /** Dias absolutos: o primeiro em que ela pode abrir, se o clube cair no próximo jogo, e o último. Iguais quando já se sabe. */
  from: number;
  until: number;
}

/** O clube jogou, joga ou ainda pode jogar nesta semana do evento. */
const playsIn = ({ edition, second }: WeekEvent, clubId: string) =>
  isAlive(edition, clubId) || edition.nodes.some((n) => partOfNode(edition, n) === Number(second) && n.slots.includes(clubId));

/**
 * A regra: a mesa fecha no dia do primeiro jogo do clube no evento e abre no dia seguinte ao último. Os jogos são no
 * sábado, então um evento de uma semana fecha um dia, e um de duas fecha até o domingo dos playoffs para quem passou. A
 * copa de domingo fecha o domingo.
 */
function lockIn(state: FmCareerState, event: WeekEvent, clubId: string, day: number): DeskLock | null {
  const { edition, tournament, second, continues } = event;
  if (!edition.field.some((f) => f.clubId === clubId)) return null;
  const alive = isAlive(edition, clubId);
  if (isSundayCup(state) && tournament.id === state.entry!.tournamentId) {
    const monday = firstDayOf(absWeek(state) + 1);
    return day === CLOSING_DAY && playsIn(event, clubId) ? { eventId: edition.id, name: tournament.name, from: monday, until: monday } : null;
  }
  // Antes do sábado, só a segunda semana está fechada; quem já caiu nela passou os dias anteriores em campo.
  if (!(day < MATCH_DAY ? second && playsIn(event, clubId) : day === MATCH_DAY ? playsIn(event, clubId) : continues && alive)) return null;
  const sunday = firstDayOf(absWeek(state)) + CLOSING_DAY;
  const until = continues && alive ? sunday + DAYS_PER_WEEK : sunday;
  const undecided = until > sunday && edition.nodes.some((n) => !n.winnerId && partOfNode(edition, n) === 0);
  // O resultado dos outros só sai na virada da semana.
  return { eventId: edition.id, name: tournament.name, from: undecided ? sunday + Number(clubId !== state.userClubId) : until, until };
}

const locks = new WeakMap<FmCareerState, Map<string, DeskLock | null>>();
/** Por que este clube não compra, não vende e não assina neste dia da semana. null = mesa aberta. Toda porta do mercado pergunta aqui. */
export function deskLock(state: FmCareerState, clubId = state.userClubId, day: number = getDiary(state).day): DeskLock | null {
  let known = locks.get(state);
  if (!known) locks.set(state, (known = new Map()));
  const key = `${day} ${clubId}`;
  let lock = known.get(key);
  if (lock === undefined) known.set(key, (lock = readLock(state, clubId, day)));
  return lock;
}
function readLock(state: FmCareerState, clubId: string, day: number): DeskLock | null {
  const [lock] = weekEvents(state).flatMap((event) => lockIn(state, event, clubId, day) ?? []).sort((a, b) => b.until - a.until);
  if (lock || clubId !== state.userClubId || day !== MATCH_DAY) return lock ?? null;
  // Save de antes das chaves: só se sabe do jogo de sábado.
  const tournament = getActiveTournamentForWeek(state);
  const sunday = firstDayOf(absWeek(state)) + CLOSING_DAY;
  return tournament && (state.nextOpponentId || state.lastMatchAbsWeek === absWeek(state)) ? { eventId: null, name: tournament.name, from: sunday, until: sunday } : null;
}

/** Clubes com a mesa fechada neste dia da semana. */
export const closedDesks = (state: FmCareerState, day: number = getDiary(state).day): Set<string> =>
  new Set(weekEvents(state).flatMap((event) => event.edition.field.map((f) => f.clubId).filter((id) => lockIn(state, event, id, day))));

/** A trava do Major sobre este titular, nosso ou de outro classificado: o torneio e a segunda em que ele volta a poder sair. null = livre. */
export function majorLock(state: FmCareerState, player: RealPlayer | undefined): DeskLock | null {
  if (!player || !heldByMajor(state, player)) return null;
  const opens = firstDayOf(absWeek(state) + getMarketWindow(state.week).weeks);
  return { eventId: null, name: lockAt(state.week)!.name, from: opens, until: opens };
}
/** A mesma trava, para quem só tem o nome de um jogador nosso. */
export const ourMajorLock = (state: FmCareerState, playerId: string): DeskLock | null => majorLock(state, getUserClub(state).players.find((p) => p.id === playerId));

/** O que deixa uma conversa parada: a nossa mesa fechada ou o outro clube em campo. */
export const talkLock = (state: FmCareerState, kind: TableKind, clubId: string, day?: number): DeskLock | null =>
  (kind === 'EMPRESTIMO' && needsCover(state) ? null : deskLock(state, undefined, day))
  ?? (clubId === state.userClubId || clubId === FREE_AGENT_CLUB_ID ? null : deskLock(state, clubId, day));

/** O campeonato que segura esta conversa hoje. null = ela anda. Venda e compra param também com o titular que o Major travou, dos dois lados. */
export const tableLock = (state: FmCareerState, table: Pick<NegotiationTable, 'kind' | 'clubId' | 'playerId'>): DeskLock | null =>
  (table.kind === 'VENDA' || table.kind === 'COMPRA' ? majorLock(state, findPlayer(state, table.playerId)?.player) : null) ?? talkLock(state, table.kind, table.clubId);

/** A semana inteira sem mesa: o clube começou ela vivo nos playoffs. */
export const isShutWeek = (state: FmCareerState): boolean => weekEvents(state).some((event) => event.second && playsIn(event, state.userClubId));

export type DeskDay = 'ABERTA' | 'FECHADA' | 'TALVEZ';
/** A mesa de segunda a domingo desta semana. TALVEZ: abre se o clube cair antes. */
export const deskWeek = (state: FmCareerState): DeskDay[] => Array.from({ length: DAYS_PER_WEEK }, (_, day) => {
  const lock = deskLock(state, undefined, day);
  return !lock ? 'ABERTA' : lock.from <= firstDayOf(absWeek(state)) + day ? 'TALVEZ' : 'FECHADA';
});

/** Último dia, de 0 a 6, em que dá para negociar antes do próximo jogo. null quando a mesa já fechou ou não fecha nesta semana. */
export function lastOpenDay(state: FmCareerState): number | null {
  const today = getDiary(state).day;
  const shut = deskWeek(state).findIndex((d, day) => day >= today && d !== 'ABERTA');
  return shut > today ? shut - 1 : null;
}

/** O dia desta semana em que ela abre, depois de ter fechado. `sure` é falso enquanto depender de o clube cair. */
export function openingDay(state: FmCareerState): { day: number; sure: boolean } | null {
  const week = deskWeek(state);
  const day = week.findIndex((x, i) => x !== 'FECHADA' && week[i - 1] === 'FECHADA');
  return day < 0 ? null : { day, sure: week[day] === 'ABERTA' };
}

/** ABERTA a semana toda, fechada no SABADO do jogo, do sábado ao fim dos PLAYOFFS para quem passar, ou CONTINUA fechada para quem passou na semana anterior. */
export type DeskPlan = 'ABERTA' | 'SABADO' | 'PLAYOFFS' | 'CONTINUA';
/** O que esperar da mesa numa semana que ainda vem, pelos eventos que o clube deve jogar. */
export function deskPlan(state: FmCareerState, week: number): DeskPlan {
  const last = likelyEvent(state, week - 1);
  // Da semana que vem já se sabe: ou o clube ainda está vivo, ou não está.
  if (week === state.week + 1 ? deskLock(state, undefined, CLOSING_DAY) : last && opensTwoWeeks(last)) return 'CONTINUA';
  const event = likelyEvent(state, week);
  return !event ? 'ABERTA' : opensTwoWeeks(event) ? 'PLAYOFFS' : 'SABADO';
}

// ─── Falta gente ─────────────────────────────────────────────────────────────

/** Semanas do empréstimo que cobre um buraco no meio de um campeonato. */
export const COVER_WEEKS = 4;

/** Menos de cinco jogadores: a vaga foi tapada por um garoto chamado às pressas. A base e um empréstimo curto valem mesmo com a mesa fechada. */
export function needsCover(state: FmCareerState): boolean {
  const club = getUserClub(state);
  const prefix = `youth-${club.id}-`;
  // O garoto chamado por ensureFiveStarters leva o motivo e a vaga no id; os do clube criado, só o número.
  return club.players.filter((p) => !(p.id.startsWith(prefix) && p.id.slice(prefix.length).includes('-'))).length < 5;
}
