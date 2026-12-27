// A sala tem um mundo só (clubes, chaves, mercado) e uma mesa por técnico (caixa, caixa de entrada, treino, portal).
// Para jogar, cada técnico recebe uma carreira comum, montada das duas partes: telas e regras não sabem que há mais alguém.
import type { MapId } from '../../../types.ts';
import { getDepth } from '../depth/state.ts';
import type { FmDepthState, MarketMove } from '../depth/types.ts';
import type { FmCareerState } from '../types.ts';

/** O que é do circuito. Todo o resto é da mesa. */
export const WORLD_KEYS = [
  'seed', 'matchSalt', 'humanClubIds', 'careerMode', 'ratingsRev', 'season', 'week', 'clubs', 'freeAgents', 'competitions', 'honours', 'majorInvites', 'spots',
] as const;
type WorldKey = (typeof WORLD_KEYS)[number];

export type RoomWorld = Pick<FmCareerState, WorldKey> & {
  /** Negócios dos outros clubes, sem o que cada portal já contou deles. */
  moves: MarketMove[];
  shelf: FmDepthState['shelf'];
};
export type RoomDesk = Omit<FmCareerState, WorldKey | 'roomEntries' | 'depth'> & {
  depth: Omit<FmDepthState, 'moves' | 'shelf'>;
  /** O que o portal deste técnico já contou de cada negócio. */
  told: Record<string, Pick<MarketMove, 'told' | 'quiet'>>;
};

export type DuelStyle = 'PADRAO' | 'AGRESSIVO' | 'LENTO' | 'ANTI_STRAT';
export const DUEL_STYLES: readonly DuelStyle[] = ['PADRAO', 'AGRESSIVO', 'LENTO', 'ANTI_STRAT'];
/** O que o técnico deixa pronto para enfrentar o amigo. Lista curta ou vazia: o assistente completa. */
export interface DuelOrders { bans: MapId[]; picks: MapId[]; style: DuelStyle }
export const NO_ORDERS: DuelOrders = { bans: [], picks: [], style: 'PADRAO' };

export interface RoomSeat { desk: RoomDesk; orders: DuelOrders }
/** `seats` na ordem de `world.humanClubIds`. */
export interface Room { world: RoomWorld; seats: RoomSeat[] }

function split<T extends object, K extends keyof T>(from: T, keys: readonly K[]): [Pick<T, K>, Omit<T, K>] {
  const rest = { ...from };
  const taken = {} as Pick<T, K>;
  for (const key of keys) {
    if (key in from) taken[key] = from[key];
    delete rest[key];
  }
  return [taken, rest];
}

export function worldOf(state: FmCareerState): RoomWorld {
  const [world] = split(state, WORLD_KEYS);
  const { moves, shelf } = getDepth(state);
  return {
    ...world, shelf, moves: moves.map((m) => split(m, ['told', 'quiet'])[1]),
    ...(world.honours && { honours: world.honours.map((h) => split(h, ['place'])[1]) }),
  };
}

export function deskOf(state: FmCareerState): RoomDesk {
  const [, own] = split(state, [...WORLD_KEYS, 'roomEntries', 'depth']);
  const depth = getDepth(state);
  const told = Object.fromEntries(depth.moves.flatMap((m) => (m.told === undefined && !m.quiet ? [] : [[m.id, split(m, ['told', 'quiet'])[0]] as const])));
  return { ...own, depth: split(depth, ['moves', 'shelf'])[1], told };
}

/** A carreira de um técnico da sala. */
export function viewFor({ moves, shelf, ...world }: RoomWorld, { told, depth, ...desk }: RoomDesk): FmCareerState {
  const me = desk.userClubId;
  return {
    ...desk, ...world, depth: { ...depth, shelf, moves: moves.map((m) => ({ ...m, ...told[m.id] })) },
    ...(world.honours && { honours: world.honours.map((h) => (h.places?.[me] ? { ...h, place: h.places[me] } : h)) }),
  };
}

export const viewOf = (room: Room, seat: number): FmCareerState => viewFor(room.world, room.seats[seat].desk);
/** Guarda o que um técnico fez: a mesa é dele, e o que mudou no mundo vale para todos. */
export const keepView = (room: Room, seat: number, view: FmCareerState): Room =>
  ({ world: worldOf(view), seats: room.seats.map((s, i) => (i === seat ? { ...s, desk: deskOf(view) } : s)) });
export const viewsOf = (room: Room): FmCareerState[] => room.seats.map((_, i) => viewOf(room, i));
