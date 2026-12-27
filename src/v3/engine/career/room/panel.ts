// O que cada técnico recebe do servidor. Montado campo a campo: o que não está aqui não sai, e a semente, a mesa e os lances
// fechados do amigo não estão.
import type { RealPlayer } from '../../../data/realTeams.ts';
import type { PlayerRole } from '../../../types.ts';
import type { MapId } from '../../../types.ts';
import { currentFixtureNode } from '../competition.ts';
import { releaseBlocker, severanceK } from '../depth/selling.ts';
import { deskLock } from '../depth/window.ts';
import { MAX_STAFF_LEVEL, renewalAskFor, staffCostK, transferAskK } from '../market.ts';
import { trainingFocus } from '../playWeek.ts';
import { getUserClub, hiredStaffLevel, MAX_ROSTER } from '../shared.ts';
import type { FmBestOf, FmTrainingFocus, StaffRole } from '../types.ts';
import { STAFF } from './commands.ts';
import type { DuelResult, DuelStep } from './duel.ts';
import { freeAskK, freeCashK, MAX_OPEN, offerBlocker, raidPriceK, reservedK } from './offers.ts';
import type { OfferDraft, OfferRefusal, RoomOffer } from './offers.ts';
import { viewOf } from './state.ts';
import type { DuelOrders, DuelStyle, Room } from './state.ts';
import type { TurnReport } from './turn.ts';

export type DuelKind = 'AMISTOSO' | 'OFICIAL';
export type DuelStatus = 'ABERTO' | 'JOGADO' | 'RECUSADO' | 'RETIRADO';
/** Um confronto entre os dois, do jeito que o banco guarda. `seatA` é quem chamou. */
export interface RoomDuel {
  id: string; week: number; seatA: number; seatB: number; kind: DuelKind; status: DuelStatus; bestOf: FmBestOf;
  /** Ordens de quem chamou. O amigo só sabe que elas existem. */
  orders: DuelOrders | null;
  result: DuelResult | null;
  season: number; seasonWeek: number; event: string | null;
}

/** Vitórias por assento nos confrontos antigos demais para a lista: [todas, oficiais, mapas], cada uma na ordem dos assentos. */
export interface PastDuels { wins: [number, number]; official: [number, number]; maps: [number, number] }

export interface PlayerRow { id: string; nick: string; nationality: string; role: PlayerRole; age: number; overall: number; potential: number; isStarter: boolean; salaryK: number }
export interface SquadRow extends PlayerRow {
  morale: number; fatigue: number; contractMonths: number; rating: number;
  /** Salário pedido para renovar por 12 e por 24 meses. */
  renewal: { 12: number; 24: number }; severanceK: number; canRelease: boolean; loaned: boolean;
}
export interface RivalRow extends PlayerRow { raidK: number; raidBlocked: OfferRefusal | null }
export interface MarketRow extends PlayerRow { clubId: string | null; clubTag: string | null; askK: number; blocked: OfferRefusal | null }
export interface MatchRow { opponentId: string; opponentName: string; event: string; score: [number, number]; won: boolean; friend: boolean; prizeK: number }
export interface RankRow { clubId: string; name: string; tag: string; rank: number; points: number; seat: number | null }
export interface MailRow { id: string; senderName: string; subject: string; body: string; season: number; week: number }
export interface DuelRow {
  id: string; kind: DuelKind; status: DuelStatus; bestOf: FmBestOf; season: number; week: number; event: string | null; mine: boolean;
  score?: [number, number]; maps?: { mapId: MapId; score: [number, number] }[]; steps?: (Omit<DuelStep, 'clubId'> & { by: 'EU' | 'AMIGO' | null })[];
  styles?: [DuelStyle, DuelStyle]; mvp?: { nick: string; rating: number; mine: boolean };
}
export interface OfferRow { id: string; kind: RoomOffer['kind']; mine: boolean; week: number; status: RoomOffer['status']; note: OfferRefusal | null; terms: RoomOffer['terms']; playerId: string | null; nick: string | null }
export interface SeatPanel {
  season: number; week: number;
  club: { id: string; name: string; tag: string; rank: number; points: number };
  friend: { id: string; name: string; tag: string; rank: number; points: number; squad: RivalRow[] };
  money: { balanceK: number; freeK: number; reservedK: number; sponsorK: number; payrollK: number };
  squad: SquadRow[]; maxRoster: number;
  training: FmTrainingFocus | null;
  staff: { role: StaffRole; level: number; costK: number | null }[];
  confidence: number; ultimatum: boolean;
  market: { closed: boolean; openOffers: number; maxOffers: number };
  next: { event: string; opponentId: string; opponentName: string; opponentRank: number; bestOf: FmBestOf; friend: boolean } | null;
  last: { season: number; week: number; mine: MatchRow[]; friend: MatchRow[]; rank: [number, number]; friendRank: [number, number]; balance: [number, number]; assisted: boolean; friendAssisted: boolean } | null;
  offers: OfferRow[]; duels: DuelRow[]; orders: DuelOrders;
  h2h: { wins: number; losses: number; official: [number, number]; maps: [number, number] };
  ranking: RankRow[]; mail: MailRow[];
}

const rowOf = ({ id, nick, nationality, role, age, overall, potential, isStarter, salaryK }: RealPlayer): PlayerRow => ({ id, nick, nationality, role, age, overall, potential, isStarter, salaryK });
const flip = ([a, b]: [number, number], keep: boolean): [number, number] => (keep ? [a, b] : [b, a]);

function duelRow(d: RoomDuel, seat: number, clubId: string): DuelRow {
  const base = { id: d.id, kind: d.kind, status: d.status, bestOf: d.bestOf, season: d.season, week: d.seasonWeek, event: d.event, mine: d.seatA === seat };
  const r = d.status === 'JOGADO' ? d.result : null;
  if (!r) return base;
  const first = r.clubIds[0] === clubId;
  return {
    ...base, score: flip(r.score, first), maps: r.maps.map((m) => ({ mapId: m.mapId, score: flip(m.score, first) })),
    steps: r.steps.map(({ clubId: by, action, mapId }) => ({ by: by === null ? null : by === clubId ? 'EU' as const : 'AMIGO' as const, action, mapId })),
    styles: first ? r.styles : [r.styles[1], r.styles[0]], mvp: { nick: r.mvp.nick, rating: r.mvp.rating, mine: r.mvp.clubId === clubId },
  };
}

/** O amigo vê a troca que recebeu e a multa que ameaça o elenco dele. Lance em clube de fora e agente livre ficam fechados. */
const canSee = (o: RoomOffer, seat: number): boolean => o.seat === seat || o.kind === 'TROCA' || o.kind === 'MULTA';

export function panelOf(room: Room, offers: readonly RoomOffer[], duels: readonly RoomDuel[], last: TurnReport | null, seat: number, past?: PastDuels): SeatPanel {
  const view = viewOf(room, seat), other = 1 - seat, theirs = viewOf(room, other);
  const club = getUserClub(view), rival = getUserClub(theirs);
  const everyone = new Map([...view.clubs.flatMap((c) => c.players), ...view.freeAgents].map((p) => [p.id, p]));
  const at = currentFixtureNode(view), foe = at && view.clubs.find((c) => c.id === at.opponentId);
  const matches = (of: number): MatchRow[] => (last?.seats[of].matches ?? []).map((m) => ({
    opponentId: m.opponentId, opponentName: m.opponentName, event: m.tournamentName, score: [m.scoreUser, m.scoreOpponent] as [number, number], won: m.result === 'V',
    friend: m.opponentId === (of === seat ? rival.id : club.id), prizeK: of === seat ? m.prizeK : 0,
  })).reverse();
  const played = duels.map((d) => duelRow(d, seat, club.id)), done = played.filter((d) => d.score);
  const wins = (list: DuelRow[]): [number, number] => [list.filter((d) => d.score![0] > d.score![1]).length, list.filter((d) => d.score![0] < d.score![1]).length];
  const maps = done.flatMap((d) => d.maps!);
  const plus = ([a, b]: [number, number], old: [number, number] = [0, 0]): [number, number] => [a + old[seat], b + old[other]];
  const all = plus(wins(done), past?.wins);
  const ranked = [...view.clubs].sort((a, b) => a.vrsRank - b.vrsRank);
  const raid = (p: RealPlayer): RivalRow => {
    const raidK = raidPriceK(theirs, p);
    return { ...rowOf(p), raidK, raidBlocked: offerBlocker(room, offers, seat, { kind: 'MULTA', playerId: p.id, terms: { cashK: raidK, salaryK: p.salaryK, months: 12 } }) };
  };
  const brief = ({ id, name, tag, vrsRank: rank, vrsPoints }: typeof club) => ({ id, name, tag, rank, points: Math.round(vrsPoints) });
  return {
    season: view.season, week: view.week, club: brief(club),
    friend: { ...brief(rival), squad: rival.players.map(raid) },
    money: { balanceK: club.balanceK, freeK: freeCashK(room, offers, seat), reservedK: reservedK(offers, seat), sponsorK: club.monthlySponsorK, payrollK: club.players.reduce((s, p) => s + p.salaryK, 0) },
    squad: club.players.map((p) => ({
      ...rowOf(p), morale: Math.round(p.morale), fatigue: Math.round(p.fatigue), contractMonths: p.contractMonths, rating: p.stats.rating,
      renewal: { 12: renewalAskFor(view, p, 12), 24: renewalAskFor(view, p, 24) }, severanceK: severanceK(p), canRelease: !releaseBlocker(view, p), loaned: !!p.loan,
    })),
    maxRoster: MAX_ROSTER, training: trainingFocus(view),
    staff: STAFF.map((role) => { const level = hiredStaffLevel(view, role); return { role, level, costK: level < MAX_STAFF_LEVEL ? staffCostK(level + 1) : null }; }),
    confidence: Math.round(view.board.confidence), ultimatum: !!view.boardroom.ultimatum,
    market: { closed: !!deskLock(view), openOffers: offers.filter((o) => o.seat === seat && o.status === 'ABERTA').length, maxOffers: MAX_OPEN },
    next: at && foe ? { event: at.tournament.name, opponentId: foe.id, opponentName: foe.name, opponentRank: foe.vrsRank, bestOf: at.bestOf, friend: foe.id === rival.id } : null,
    last: last && {
      season: last.season, week: last.week, mine: matches(seat), friend: matches(other),
      rank: [last.seats[seat].rankFrom, last.seats[seat].rankTo], friendRank: [last.seats[other].rankFrom, last.seats[other].rankTo],
      balance: [last.seats[seat].balanceFromK, last.seats[seat].balanceToK], assisted: last.seats[seat].assisted, friendAssisted: last.seats[other].assisted,
    },
    offers: offers.filter((o) => canSee(o, seat)).map((o) => ({
      id: o.id, kind: o.kind, mine: o.seat === seat, week: o.week, status: o.status, note: o.note ?? null, terms: o.terms, playerId: o.playerId, nick: (o.playerId && everyone.get(o.playerId)?.nick) || null,
    })),
    duels: played, orders: room.seats[seat].orders,
    h2h: { wins: all[0], losses: all[1], official: plus(wins(done.filter((d) => d.kind === 'OFICIAL')), past?.official), maps: plus([maps.filter((m) => m.score[0] > m.score[1]).length, maps.filter((m) => m.score[0] < m.score[1]).length], past?.maps) },
    ranking: ranked.filter((c, i) => i < 12 || c.id === club.id || c.id === rival.id)
      .map((c) => ({ clubId: c.id, name: c.name, tag: c.tag, rank: c.vrsRank, points: Math.round(c.vrsPoints), seat: c.id === club.id ? seat : c.id === rival.id ? other : null })),
    // Carta que pede resposta é das telas da carreira solo: aqui ela vence sozinha.
    mail: view.inbox.filter((m) => !m.choices.length).slice(0, 12).map(({ id, senderName, subject, body, season, week }) => ({ id, senderName, subject, body, season, week })),
  };
}

/** Quem dá para contratar, do melhor ao pior, com o preço e o que impede. */
export function marketOf(room: Room, offers: readonly RoomOffer[], seat: number): MarketRow[] {
  const view = viewOf(room, seat);
  const price = (kind: OfferDraft['kind'], p: RealPlayer, cashK: number, salaryK: number) => offerBlocker(room, offers, seat, { kind, playerId: p.id, terms: { cashK, salaryK, months: 12 } });
  const clubs = view.clubs.filter((c) => !view.humanClubIds!.includes(c.id));
  return [
    ...clubs.flatMap((c) => c.players.filter((p) => !p.loan).map((p): MarketRow => { const askK = transferAskK(c, p); return { ...rowOf(p), clubId: c.id, clubTag: c.tag, askK, blocked: price('LANCE', p, askK, p.salaryK) }; })),
    ...view.freeAgents.map((p): MarketRow => { const salaryK = freeAskK(view, p); return { ...rowOf(p), salaryK, clubId: null, clubTag: null, askK: 0, blocked: price('LIVRE', p, 0, salaryK) }; }),
  ].sort((a, b) => b.overall - a.overall || (a.nick < b.nick ? -1 : 1));
}
