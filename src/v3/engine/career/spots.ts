// Vagas de qualificatório: o evento que cada colocação abre, quem ficou com o lugar e a carta que conta de onde ele veio.
import { getActiveTournamentForWeek, getCalendarWeek, getSaturdayEvent, SEASON_CALENDAR, SEASON_WEEKS, spotFor } from '../../data/tournaments.ts';
import type { EventSpot, Tournament } from '../../data/tournaments.ts';
import { formatMoneyK } from '../career.ts';
import { clubPrizeK, likelyEvent, pointsTo } from './balance.ts';
import { competitionIdOf, getCompetitionView } from './competition.ts';
import { absWeek, book, getUserClub, pushInbox } from './shared.ts';
import type { FmCareerState } from './types.ts';

/** Onde a colocação num qualificatório leva, e o que o lugar põe no caixa. */
export interface QualifierPrize {
  season: number;
  week: number;
  event: Tournament;
  /** Cota de quem veio do qualificatório: entra na segunda-feira do evento, com qualquer resultado. */
  feeK: number;
  /** O que a taça dele paga. */
  titleK: number;
}

/** Da premiação do evento, o que a organização paga para levar quem veio do qualificatório. Outro qualificatório não paga. */
const FEE_SHARE = 0.04;
export const spotFeeK = (event: Tournament): number => (event.kind === 'QUALIFICATORIO' ? 0 : Math.round(event.prizePoolK * FEE_SHARE));

/** Evento só para os oito melhores: o qualificatório só abre o lugar nele para quem já entra em todos os outros. */
const INVITE_ONLY = 8;
/** O campeão sobe um degrau de evento. O vice do aberto entra no próximo fechado; o do fechado fica sem nada. */
const opens = (from: Tournament, place: 1 | 2) => (t: Tournament): boolean => t.tier === from.tier - 1 && !t.opensAt
  && (place === 2 ? t.kind === 'QUALIFICATORIO' : t.kind !== 'QUALIFICATORIO' && t.kind !== 'MAJOR' && t.kind !== 'PAUSA');

const weekOfEvent = (id: string) => SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.id === id))!.week;
/** Vaga que saiu deste mesmo qualificatório, nesta temporada. */
const cameFrom = (state: FmCareerState, spot: EventSpot, from: Tournament) => spot.from.tournamentId === from.id && spot.from.season === state.season;

/**
 * O que vale vencer (ou ser vice de) um qualificatório: o próximo evento um degrau acima que o ranking não abre. Quem já
 * entra em todos garante o primeiro deles, ainda que caia até lá. A posição que conta é a da entrada no qualificatório:
 * o prêmio não muda no meio dele.
 */
export function qualifierPrize(state: FmCareerState, from: Tournament, place: 1 | 2 = 1): QualifierPrize | null {
  if (from.kind !== 'QUALIFICATORIO') return null;
  const week = weekOfEvent(from.id);
  const rank = (state.entry?.week === week && state.entry.tournamentId === from.id && state.entry.rank) || getUserClub(state).vrsRank;
  const held = (state.spots ?? []).filter((x) => x.clubId === state.userClubId && !cameFrom(state, x, from));
  let wildcard: QualifierPrize | null = null;
  let sure: QualifierPrize | null = null;
  for (let ahead = 1; ahead <= SEASON_WEEKS; ahead++) {
    const season = state.season + Number(week + ahead > SEASON_WEEKS);
    const cal = getCalendarWeek(week + ahead);
    const event = cal.tournaments.find(opens(from, place));
    if (!event || held.some((x) => x.season === season && x.week === cal.week)) continue;
    const prize: QualifierPrize = { season, week: cal.week, event, feeK: spotFeeK(event), titleK: clubPrizeK(event, [1, 1]) };
    if (event.maxVrsRank <= INVITE_ONLY) wildcard ??= rank > event.maxVrsRank ? prize : null;
    else if (rank > event.maxVrsRank) return prize;
    else sure ??= prize;
  }
  return wildcard ?? sure;
}

function give(state: FmCareerState, clubId: string, from: Tournament, place: 1 | 2): FmCareerState {
  const prize = qualifierPrize(state, from, place);
  if (!prize || state.spots?.some((x) => x.clubId === clubId && cameFrom(state, x, from))) return state;
  return {
    ...state,
    spots: [...(state.spots ?? []), {
      clubId, season: prize.season, week: prize.week, tournamentId: prize.event.id,
      from: { tournamentId: from.id, name: from.name, season: state.season, week: state.week, place },
    }],
  };
}

const whenText = (state: FmCareerState, { season, week }: Pick<QualifierPrize, 'season' | 'week'>) =>
  (season > state.season ? `na semana ${week} da temporada ${season}` : week === state.week ? 'nesta semana' : `na semana ${week}`);
const payText = (event: Tournament) =>
  `O lugar vale ${formatMoneyK(spotFeeK(event))} de cota e a chance de uma taça de ${formatMoneyK(clubPrizeK(event, [1, 1]))}.`;

const SENDER = { from: 'TORNEIO', senderName: 'Operações do clube', link: 'CALENDARIO' } as const;

/** A campanha do clube acabou num qualificatório. Se valeu vaga, ela entra no calendário e a carta diz de onde veio. */
export function takeSpot(state: FmCareerState, from: Tournament, place: [number, number] | null): FmCareerState {
  const at = place?.[1] === 1 ? 1 : place?.[1] === 2 ? 2 : null;
  const prize = at && qualifierPrize(state, from, at);
  if (!at || !prize) return state;
  const { event } = prize;
  const { vrsRank } = getUserClub(state);
  return pushInbox(give(state, state.userClubId, from, at), {
    ...SENDER, choices: [], subject: `Vaga garantida: ${event.name}`,
    body: [
      `O ${at === 1 ? 'título' : 'vice'} do ${from.name} valeu a vaga: ${event.name}, ${whenText(state, prize)}.`,
      vrsRank > event.maxVrsRank ? `Pelo ranking só entra o top ${event.maxVrsRank}, e estamos em #${vrsRank}.`
        : 'Hoje entraríamos também pelo ranking; com a vaga, uma queda até lá não tira o nosso lugar.',
      // O fechado vale pelo que o título dele abre.
      at === 1 ? payText(event) : `Quem vence ali vai ao ${qualifierPrize(state, event)!.event.name}.`,
    ].join(' '),
  });
}

/** Fim da semana, com a chave completa: o que o clube não levou no qualificatório vai para quem ganhou. */
export function awardSpots(state: FmCareerState): FmCareerState {
  const from = getSaturdayEvent(state);
  const v = from?.kind === 'QUALIFICATORIO' ? getCompetitionView(state, competitionIdOf(state.season, from)) : null;
  if (!from || !v) return state;
  return ([[v.championId, 1], [v.runnerUpId, 2]] as const)
    .reduce((s, [clubId, place]) => (clubId && clubId !== s.userClubId ? give(s, clubId, from, place) : s), state);
}

/** O evento de uma vaga, onde quer que ele esteja no calendário. */
const eventOf = (spot: EventSpot) => getCalendarWeek(spot.week).tournaments.find((t) => t.id === spot.tournamentId);

/**
 * Segunda-feira: as vagas que já passaram saem do save, e quem perdeu a sua no qualificatório da semana que acabou recebe
 * a conta do que ficou para trás: quem entrou no lugar, quanto valia e por onde ainda dá para chegar.
 */
export function tellSpots(state: FmCareerState, ended: Pick<FmCareerState, 'season' | 'week'>): FmCareerState {
  if (!state.spots?.length) return state;
  const spots = state.spots.filter((x) => absWeek(x) >= absWeek(state));
  const next = spots.length === state.spots.length ? state : { ...state, spots };
  const lost = spots.find((x) => x.from.place === 1 && x.clubId !== state.userClubId && x.from.season === ended.season && x.from.week === ended.week);
  const event = lost && eventOf(lost);
  if (!lost || !event) return next;
  const winner = state.clubs.find((c) => c.id === lost.clubId)!;
  const place = state.honours?.find((h) => h.id === `t${ended.season}-${lost.from.tournamentId}`)?.place;
  // Na sala, a vaga pode ter saído do qualificatório que só o amigo jogou.
  if (state.humanClubIds && !place) return next;
  const { vrsRank } = getUserClub(state);
  const again = SEASON_CALENDAR.find((w) => w.week >= state.week && likelyEvent(state, w.week)?.kind === 'QUALIFICATORIO');
  return pushInbox(next, {
    ...SENDER, choices: [], opponentId: winner.id, subject: `A vaga no ${event.name} ficou com ${winner.name}`,
    body: [
      `${winner.name} venceu o ${lost.from.name} e joga o ${event.name}, ${whenText(state, lost)}.`,
      ...(place ? [`Nossa campanha acabou em ${place[0] === place[1] ? place[0] : `${place[0]}–${place[1]}`}º.`] : []),
      payText(event),
      vrsRank > event.maxVrsRank ? `Pelo ranking faltam ${pointsTo(state, event.maxVrsRank)} pontos para o top ${event.maxVrsRank}, que entra direto.`
        : 'Pelo ranking de hoje ainda entramos: é segurar a posição até lá.',
      ...(again ? [`O próximo qualificatório ao nosso alcance é na semana ${again.week}.`] : []),
    ].join(' '),
  });
}

/** Segunda-feira do evento: quem entrou pela vaga recebe a cota, e a carta lembra de onde ela veio. */
export function arriveBySpot(state: FmCareerState): FmCareerState {
  const spot = spotFor(state, state.week);
  const event = getActiveTournamentForWeek(state);
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!spot || !event || event.id !== spot.tournamentId || !rival) return state;
  const { from } = spot;
  const feeK = spotFeeK(event);
  return pushInbox(feeK ? book(state, `Cota de participação: ${event.name}`, feeK, 'PREMIACAO') : state, {
    ...SENDER, choices: [], opponentId: rival.id, subject: `Chegou a semana do ${event.name}`,
    body: [
      `Entramos pela vaga do ${from.name}, ganha na semana ${from.week}${from.season < state.season ? ` da temporada ${from.season}` : ''}.`,
      ...(feeK ? [`A cota de ${formatMoneyK(feeK)} já está no caixa.`] : []),
      `A estreia é contra ${rival.name}, #${rival.vrsRank} do ranking.`,
    ].join(' '),
  });
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

/** Lugar que um clube tem num evento por causa de um qualificatório. */
export interface HeldSpot { spot: EventSpot; event: Tournament }
const readSpots = (state: FmCareerState): HeldSpot[] => (state.spots ?? []).flatMap((spot) => {
  const event = eventOf(spot);
  return event ? [{ spot, event }] : [];
}).sort((a, b) => absWeek(a.spot) - absWeek(b.spot));

/** Vagas que o clube tem na mão, da mais próxima à mais distante. A da semana em curso entra. */
export const heldSpots = (state: FmCareerState): HeldSpot[] => readSpots(state).filter(({ spot }) => spot.clubId === state.userClubId);
/** Rival que levou a vaga de um evento desta temporada no qualificatório que o clube jogou. */
export const lostSpot = (state: FmCareerState, eventId: string): HeldSpot | undefined =>
  readSpots(state).find(({ spot }) => spot.clubId !== state.userClubId && spot.tournamentId === eventId && spot.season === state.season && spot.from.place === 1);

/** O qualificatório que o clube joga nesta semana: o que o título e o vice valem e, com a campanha encerrada, a vaga que veio. */
export function weekQualifier(state: FmCareerState): { prize: QualifierPrize; second: QualifierPrize | null; won: HeldSpot | null } | null {
  const from = getSaturdayEvent(state);
  const prize = from && qualifierPrize(state, from);
  if (!from || !prize) return null;
  return { prize, second: qualifierPrize(state, from, 2), won: heldSpots(state).find(({ spot }) => cameFrom(state, spot, from)) ?? null };
}
