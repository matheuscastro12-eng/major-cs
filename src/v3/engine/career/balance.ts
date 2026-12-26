// As contas que a tela mostra depois do jogo: a campanha num evento, o dinheiro da semana, a porta de cada evento, o corte do Major e o ano que acabou.
// Só leitura: nada aqui muda o save.
import { getCalendarWeek, getEntryEventsForWeek, homeRegion, MAJOR_FIELD, planFor, SEASON_CALENDAR, seriesOf } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { majorIdOf } from './competition.ts';
import { prizeShare } from './formats.ts';
import { fallen, risenThisYear } from './growth.ts';
import { getUserClub } from './shared.ts';
import type { FmCareerState, FmHonour, FmLedgerEntry, FmMatchRecord, FmSeasonReview } from './types.ts';
import { closeYear, judgeYear } from './yearAsk.ts';

// ─── Campanha ────────────────────────────────────────────────────────────────

/** Do prêmio que a organização paga, o que fica no caixa do clube. O Major paga inteiro. */
export const CLUB_PRIZE_SHARE = 0.6;
/** O que entra no caixa por uma colocação. */
export const clubPrizeK = (t: Pick<Tournament, 'kind' | 'prizePoolK'>, place: [number, number]): number => {
  const share = prizeShare(place);
  return share ? Math.max(1, Math.round(t.prizePoolK * share * (t.kind === 'MAJOR' ? 1 : CLUB_PRIZE_SHARE))) : 0;
};

/** O que o clube fez num evento, com todas as séries somadas. */
export interface FmCampaign {
  /** Edição do evento. Registro antigo tem só o torneio da semana. */
  id: string;
  name: string;
  /** null enquanto o clube segue vivo. */
  place: [number, number] | null;
  wins: number;
  series: number;
  vrs: number;
  prizeK: number;
  /** Só no Major. */
  stickersK: number;
}

const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((s, x) => s + of(x), 0);
const editionOf = (m: FmMatchRecord) => m.competitionId ?? m.tournamentId;
export const isTitle = (x: { place?: [number, number] | null }) => x.place?.[1] === 1;

export function campaignOf(state: FmCareerState, id: string, season = state.season): FmCampaign | null {
  const played = state.matchHistory.filter((m) => m.season === season && editionOf(m) === id);
  const [last] = played;
  return last ? {
    id, name: last.tournamentName, place: last.place ?? null, wins: played.filter((m) => m.result === 'V').length, series: played.length,
    vrs: sum(played, (m) => m.vrsDelta), prizeK: sum(played, (m) => m.prizeK),
    stickersK: sum(state.majorStickers.history.filter((h) => h.season === season && h.majorName === last.tournamentName), (h) => h.paidK),
  } : null;
}

const weekRecords = (state: FmCareerState) => state.matchHistory.filter((m) => m.season === state.season && m.week === state.week);

/** As campanhas em que o clube jogou nesta semana. O título vem primeiro. */
export const weekCampaigns = (state: FmCareerState): FmCampaign[] => [...new Set(weekRecords(state).map(editionOf))].flatMap((id) => campaignOf(state, id) ?? [])
  .sort((a, b) => Number(isTitle(b)) - Number(isTitle(a)) || b.prizeK - a.prizeK);

/** O que entrou no caixa nesta semana, linha por linha, e a soma do que saiu. */
export function weekMoney(state: FmCareerState): { income: FmLedgerEntry[]; spentK: number } {
  const rows = state.finances.ledger.filter((l) => l.season === state.season && l.week === state.week);
  return { income: rows.filter((l) => l.amountK > 0), spentK: sum(rows, (l) => Math.min(0, l.amountK)) };
}

// ─── Porta do evento ─────────────────────────────────────────────────────────

const pointsAt = (state: FmCareerState, rank: number) => state.clubs.find((c) => c.vrsRank === rank)?.vrsPoints ?? 0;
/** Pontos que faltam para tomar a posição de quem está nela hoje. */
export const pointsTo = (state: FmCareerState, rank: number) => Math.max(1, Math.ceil(pointsAt(state, rank) - getUserClub(state).vrsPoints + 1));

export type EntryBar =
  | { why: 'REGION' }
  /** Falta subir: a posição que abre a porta e os pontos até ela. */
  | { why: 'RANK'; rank: number; points: number }
  /** O clube já passou da faixa do evento. */
  | { why: 'ABOVE'; rank: number }
  /** O corte do Major já fechou sem o clube. */
  | { why: 'CUT' };

/** O que impede o clube de entrar neste evento: o ranking de hoje, a menos que ele já tenha a vaga. null = entra. */
export function entryBar(state: FmCareerState, t: Tournament): EntryBar | null {
  const { vrsRank, tier } = getUserClub(state);
  if (t.kind === 'MAJOR' && state.majorInvites && state.majorInvites.cycle === t.majorCycle) return state.majorInvites.clubIds.includes(state.userClubId) ? null : { why: 'CUT' };
  // Vaga ganha vale mesmo que o clube tenha se mudado depois.
  if (state.spots?.some((x) => x.clubId === state.userClubId && x.season === state.season && x.tournamentId === t.id)) return null;
  if (t.regions.length && !t.regions.includes(homeRegion(state))) return { why: 'REGION' };
  if (vrsRank > t.maxVrsRank) return { why: 'RANK', rank: t.maxVrsRank, points: pointsTo(state, t.maxVrsRank) };
  return vrsRank >= t.minVrsRank || (t.tier === 3 && tier === 3) ? null : { why: 'ABOVE', rank: t.minVrsRank };
}

/** O Major que começa naquela semana, quando o clube entra nele. O convite do corte vale mesmo que o ranking caia depois. */
export function invitedMajor(state: FmCareerState, week: number): Tournament | null {
  const major = getCalendarWeek(week).tournaments.find((t) => t.kind === 'MAJOR' && t.majorStage !== 'LEGENDS');
  return major && entryBar(state, major) === null ? major : null;
}
/** O evento que o calendário daria ao clube naquela semana, sem escolha nenhuma: o mais forte aberto a ele. */
export const usualEvent = (state: FmCareerState, week: number): Tournament | null => invitedMajor(state, week) ?? getEntryEventsForWeek(state, week)[0] ?? null;

/** O evento que o clube jogaria naquela semana com o ranking de hoje, as vagas que já tem e o que o técnico escolheu. null = semana sem jogo. */
export function likelyEvent(state: FmCareerState, week: number): Tournament | null {
  // Semana que já passou neste ano é a do ano que vem: a escolha antiga não vale para ela.
  const plan = week >= state.week ? planFor(state, week) : undefined;
  if (!plan || invitedMajor(state, week)) return usualEvent(state, week);
  return plan.tournamentId === null ? null : getEntryEventsForWeek(state, week).find((t) => t.id === plan.tournamentId) ?? usualEvent(state, week);
}

/** A próxima posição do ranking que abre eventos novos, e quais são: a edição seguinte de cada um, da mais perto à mais longe. null para quem já entra em todos. */
export function nextDoor(state: FmCareerState): { rank: number; points: number; events: string[] } | null {
  const { vrsRank } = getUserClub(state), region = homeRegion(state);
  // Da semana que vem até a volta do calendário: o que já passou neste ano só reabre no próximo.
  const ahead = [...SEASON_CALENDAR.slice(state.week), ...SEASON_CALENDAR.slice(0, state.week)];
  const shut = ahead.flatMap((w) => w.tournaments).filter((t) => t.kind !== 'PAUSA' && t.kind !== 'MAJOR' && !t.opensAt && vrsRank > t.maxVrsRank && (!t.regions.length || t.regions.includes(region)));
  if (!shut.length) return null;
  const rank = Math.max(...shut.map((t) => t.maxVrsRank)), opens = shut.filter((t) => t.maxVrsRank === rank);
  return { rank, points: pointsTo(state, rank), events: opens.filter((t, i) => opens.findIndex((x) => seriesOf(x.id) === seriesOf(t.id)) === i).map((t) => t.name) };
}

// ─── Corte do Major ──────────────────────────────────────────────────────────

export interface CutLine {
  /** Edição do Major. */
  id: string;
  name: string;
  /** Semana em que o ranking fecha a lista, e a da primeira fase. */
  week: number;
  startWeek: number;
  rank: number;
  inside: boolean;
  /** Dentro: vantagem sobre o primeiro que fica fora. Fora: o que falta para a última vaga. */
  points: number;
}

/** A linha do corte que fecha naquela semana, pelo ranking de hoje. */
export function cutLine(state: FmCareerState, week: number): CutLine | null {
  const cycle = week >= 1 && week <= SEASON_CALENDAR.length ? getCalendarWeek(week).cutFor : undefined;
  const start = cycle && SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.majorCycle === cycle));
  if (!cycle || !start) return null;
  const { vrsRank: rank, vrsPoints } = getUserClub(state);
  const inside = state.majorInvites?.cycle === cycle ? state.majorInvites.clubIds.includes(state.userClubId) : rank <= MAJOR_FIELD;
  return {
    id: majorIdOf(state.season, cycle), name: start.tournaments.find((t) => t.majorCycle === cycle)!.name, week, startWeek: start.week, rank, inside,
    points: inside ? Math.max(0, Math.round(vrsPoints - pointsAt(state, MAJOR_FIELD + 1))) : pointsTo(state, MAJOR_FIELD),
  };
}

// ─── Temporada ───────────────────────────────────────────────────────────────

const seasonHonours = (state: FmCareerState, season: number): FmHonour[] => (state.honours ?? []).filter((h) => h.season === season && h.place);
/** Taças do ano, da mais recente à mais antiga. */
export const seasonTitles = (state: FmCareerState, season: number): FmHonour[] => seasonHonours(state, season).filter(isTitle);
/** Até onde o clube foi em cada Major do ano. */
export const seasonMajors = (state: FmCareerState, season: number): FmHonour[] => seasonHonours(state, season).filter((h) => h.id.startsWith(`t${season}-major-`)).reverse();

/** O ano que acabou, contra o que a diretoria tinha pedido. `after` já traz o pedido novo. */
export function reviewSeason(before: FmCareerState, after: FmCareerState): FmSeasonReview {
  const { season, boardroom } = before;
  const played = before.matchHistory.filter((m) => m.season === season);
  return {
    season, fromRank: boardroom.startRank, toRank: getUserClub(before).vrsRank, askedRank: boardroom.expectedRank, nextRank: after.boardroom.expectedRank,
    wins: played.filter((m) => m.result === 'V').length, series: played.length, prizeK: sum(played, (m) => m.prizeK),
    stickersK: sum(before.majorStickers.history.filter((h) => h.season === season), (h) => h.paidK),
    sponsorK: [getUserClub(before).monthlySponsorK, getUserClub(after).monthlySponsorK],
    ask: boardroom.met?.ask ?? before.board.expectation, verdict: boardroom.met ? 'CUMPRIU' : closeYear(before),
    trust: [before.board.confidence, after.board.confidence],
    ...(boardroom.met && { early: { ask: before.board.expectation, done: judgeYear(before) === 'CUMPRIU' } }),
    levels: { up: risenThisYear(before), down: fallen(getUserClub(before).players, getUserClub(after).players) },
  };
}
