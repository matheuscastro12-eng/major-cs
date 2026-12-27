// A porta do servidor. Vira um arquivo só (server/room-engine.js): a função da Vercel não carrega o motor arquivo por arquivo.
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import { absWeek } from '../shared.ts';
import type { FmBestOf } from '../types.ts';
import { readCommand, readDraft, readOrders, runCommand } from './commands.ts';
import type { CommandRefusal } from './commands.ts';
import { resolveDuel } from './duel.ts';
import { acceptTrade, offerBlocker } from './offers.ts';
import type { OfferRefusal, RoomOffer } from './offers.ts';
import { marketOf, panelOf } from './panel.ts';
import type { MarketRow, PastDuels, RoomDuel, SeatPanel } from './panel.ts';
import { viewOf } from './state.ts';
import type { DuelOrders, Room } from './state.ts';
import { advanceRoomWeek, createRoom } from './turn.ts';
import type { TurnReport } from './turn.ts';

/** Sobe quando o formato da sala muda. Servidor velho não abre sala nova. */
export const ENGINE_REV = 1;

/** Tudo o que a sala é entre uma gravação e outra. */
export interface Table { room: Room; offers: RoomOffer[]; duels: RoomDuel[]; last: TurnReport | null; past?: PastDuels }
export type Outcome = { table: Table } | { refusal: OfferRefusal | CommandRefusal | 'LIMITE_AMISTOSO' };

export const isClub = (id: unknown): id is string => typeof id === 'string' && REAL_CLUBS.some((c) => c.id === id);
export const openTable = (seed: string, clubIds: readonly string[]): Table => ({ room: createRoom(seed, clubIds), offers: [], duels: [], last: null });
export const weekOf = ({ room }: Table) => ({ season: room.world.season, week: room.world.week, absWeek: absWeek(room.world) });
export const panel = (t: Table, seat: number): SeatPanel => panelOf(t.room, t.offers, t.duels, t.last, seat, t.past);
export const market = (t: Table, seat: number): MarketRow[] => marketOf(t.room, t.offers, seat);

export function command(table: Table, seat: number, raw: unknown): Outcome {
  const order = readCommand(raw);
  if (!order) return { refusal: 'INVALIDO' };
  const done = runCommand(table.room, table.offers, seat, order);
  return 'refusal' in done ? done : { table: { ...table, room: done.room } };
}

// ─── Propostas ───────────────────────────────────────────────────────────────

/** `id` é sorteado por quem chama: o motor não tem relógio nem sorteio próprio. */
export function propose(table: Table, seat: number, raw: unknown, id: string): Outcome {
  const draft = readDraft(raw);
  if (!draft) return { refusal: 'INVALIDO' };
  const refusal = offerBlocker(table.room, table.offers, seat, draft);
  if (refusal) return { refusal };
  return { table: { ...table, offers: [...table.offers, { ...draft, id, seat, week: absWeek(table.room.world), status: 'ABERTA' }] } };
}

const mark = (table: Table, id: string, status: RoomOffer['status']): Table => ({ ...table, offers: table.offers.map((o) => (o.id === id ? { ...o, status } : o)) });

export function withdraw(table: Table, seat: number, id: unknown): Outcome {
  const offer = table.offers.find((o) => o.id === id && o.seat === seat && o.status === 'ABERTA');
  return offer ? { table: mark(table, offer.id, 'RETIRADA') } : { refusal: 'INVALIDO' };
}

/** Resposta do amigo a uma troca. A contraproposta é uma troca nova, no sentido contrário. */
export function answer(table: Table, seat: number, id: unknown, reply: unknown, raw: unknown, newId: string): Outcome {
  const offer = table.offers.find((o) => o.id === id && o.kind === 'TROCA' && o.seat !== seat && o.status === 'ABERTA');
  if (!offer) return { refusal: 'INVALIDO' };
  if (reply === 'RECUSAR') return { table: mark(table, offer.id, 'RECUSADA') };
  if (reply === 'CONTRAPROPOR') {
    const draft = readDraft(raw);
    return draft?.kind === 'TROCA' ? propose(mark(table, offer.id, 'CONTRAPROPOSTA'), seat, draft, newId) : { refusal: 'INVALIDO' };
  }
  if (reply !== 'ACEITAR') return { refusal: 'INVALIDO' };
  const done = acceptTrade(table.room, table.offers, offer);
  return 'refusal' in done ? done : { table: mark({ ...table, room: done.room }, offer.id, 'ACEITA') };
}

// ─── Clássico ────────────────────────────────────────────────────────────────

const FRIENDLIES_A_WEEK = 3;
/** Chama o amigo para um amistoso. Vale a qualquer hora e não mexe em ranking, caixa nem cansaço. */
export function challenge(table: Table, seat: number, bestOf: unknown, orders: unknown, id: string): Outcome {
  if (bestOf !== 1 && bestOf !== 3 && bestOf !== 5) return { refusal: 'INVALIDO' };
  const { season, week, absWeek: now } = weekOf(table);
  const recent = table.duels.filter((d) => d.kind === 'AMISTOSO' && (d.status === 'ABERTO' || (d.status === 'JOGADO' && d.week === now)));
  if (recent.some((d) => d.status === 'ABERTO') || recent.length >= FRIENDLIES_A_WEEK) return { refusal: 'LIMITE_AMISTOSO' };
  const duel: RoomDuel = { id, week: now, seatA: seat, seatB: 1 - seat, kind: 'AMISTOSO', status: 'ABERTO', bestOf, orders: readOrders(orders), result: null, season, seasonWeek: week, event: null };
  return { table: { ...table, duels: [duel, ...table.duels] } };
}

export function answerChallenge(table: Table, seat: number, id: unknown, reply: unknown, orders: unknown): Outcome {
  const duel = table.duels.find((d) => d.id === id && d.kind === 'AMISTOSO' && d.status === 'ABERTO');
  if (!duel || (duel.seatA === seat) !== (reply === 'RETIRAR')) return { refusal: 'INVALIDO' };
  const set = (change: Partial<RoomDuel>): Outcome => ({ table: { ...table, duels: table.duels.map((d) => (d === duel ? { ...d, ...change } : d)) } });
  if (reply === 'RETIRAR') return set({ status: 'RETIRADO' });
  if (reply === 'RECUSAR') return set({ status: 'RECUSADO' });
  if (reply !== 'ACEITAR') return { refusal: 'INVALIDO' };
  return set({ status: 'JOGADO', ...weekStamp(table), result: friendly(table, duel, readOrders(orders)) });
}
const weekStamp = (table: Table) => { const { season, week, absWeek: now } = weekOf(table); return { season, seasonWeek: week, week: now }; };
const friendly = ({ room }: Table, { id, seatA, seatB, bestOf, orders }: RoomDuel, theirs: DuelOrders) =>
  resolveDuel({ view: viewOf(room, seatA), orders: orders! }, { view: viewOf(room, seatB), orders: theirs }, bestOf as FmBestOf, `amistoso-${id}`);

// ─── Virada ──────────────────────────────────────────────────────────────────

/** Vira a semana. `ids` dá nome aos confrontos oficiais que saírem dela. */
export function turnWeek(table: Table, assisted: readonly number[], newId: () => string): Table {
  const now = absWeek(table.room.world);
  const { room, offers, report } = advanceRoomWeek(table.room, { offers: table.offers, assisted });
  const friendId = room.world.humanClubIds![1];
  // O histórico vem do mais novo ao mais velho; os confrontos, na ordem em que saíram.
  const events = report.seats[0].matches.filter((m) => m.opponentId === friendId).map((m) => m.tournamentName).reverse();
  const official = report.duels.map((result, i): RoomDuel => ({
    id: newId(), week: now, seatA: 0, seatB: 1, kind: 'OFICIAL', status: 'JOGADO', bestOf: result.bestOf, orders: null, result, season: report.season, seasonWeek: report.week, event: events[i] ?? null,
  }));
  return { ...table, room, offers, duels: [...official.reverse(), ...table.duels], last: report };
}
