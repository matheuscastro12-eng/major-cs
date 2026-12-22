// Mensagens do PvP. O cliente só manda intenções e ids de cartas; overall, química e resultado são do servidor.
import type { BuyType, HighlightClip, LiveMatchState, LiveQuickCall, MapId, Side, VetoState } from '../../types.ts';
import type { HltvMatchSummary } from '../liveMatch.ts';
import type { UtDivision } from './types.ts';

export const DEFAULT_UT_SERVER_PORT = 8787;
export const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

/** Cartão de visita do clube. squad são os ids das cartas, na ordem IGL, AWP, ENTRY, LURKER, ANCHOR. */
export interface OnlineClub {
  clubName: string;
  clubTag: string;
  elo: number;
  division: UtDivision;
  squad: string[];
}

export type ClientMessage =
  | { type: 'JOIN_QUEUE'; club: OnlineClub }
  | { type: 'LEAVE_QUEUE' }
  | { type: 'CREATE_ROOM'; club: OnlineClub }
  | { type: 'JOIN_ROOM'; roomCode: string; club: OnlineClub }
  | { type: 'REJOIN'; roomCode: string; token: string }
  | { type: 'VETO_BAN'; mapId: MapId }
  | { type: 'FREEZE_DECISION'; round: number; buyType: BuyType; planId: string | null }
  | { type: 'QUICK_CALL'; call: LiveQuickCall }
  | { type: 'REQUEST_TIMEOUT' }
  | { type: 'RESUME_TIMEOUT'; planId?: string | null }
  /** Desiste: conta como derrota se a partida já começou. */
  | { type: 'LEAVE' }
  | { type: 'PING' };

export type OnlinePhase = 'LOBBY' | 'VETO' | 'FREEZE' | 'LIVE' | 'TIMEOUT' | 'FINISHED';
export type OnlineSeat = 'YOU' | 'OPPONENT';

export interface OnlineOpponent {
  clubName: string;
  clubTag: string;
  elo: number;
  division: UtDivision;
  avgOverall: number;
  chemistry: number;
}

export interface OnlineMatchResult {
  matchId: string;
  won: boolean;
  forfeit: boolean;
  mapId: MapId | null;
  scoreYou: number;
  scoreOpponent: number;
  opponent: OnlineOpponent;
  eloDelta: number;
  coins: number;
  /** Pontos de Rivals: positivo ou negativo. */
  points: number;
  summary: HltvMatchSummary | null;
  highlights: HighlightClip[];
}

export type OnlineErrorCode =
  | 'BAD_MESSAGE' | 'BAD_SQUAD' | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'ALREADY_IN_ROOM' | 'NOT_YOUR_TURN' | 'NOT_ALLOWED' | 'NO_TIMEOUTS'
  | 'SERVER_FULL' | 'RATE_LIMIT';

export type ServerMessage =
  | { type: 'QUEUED'; position: number }
  | { type: 'QUEUE_TIMEOUT' }
  | { type: 'QUEUE_LEFT' }
  /** token é a chave da reconexão: não mostre nem mande a ninguém. */
  | { type: 'ROOM_CREATED'; roomCode: string; token: string }
  | { type: 'ROOM_JOINED'; roomCode: string; token: string; opponent: OnlineOpponent }
  | { type: 'VETO_STATE'; veto: VetoState; yourTurn: boolean; secondsLeft: number; autoBan: boolean }
  | { type: 'FREEZE_START'; round: number; mapId: MapId; side: Side; secondsLeft: number; scoreYou: number; scoreOpponent: number }
  | { type: 'FREEZE_ACK'; round: number; buyType: BuyType; planId: string | null }
  /** Só avisa que o rival decidiu. O que ele decidiu nunca sai do servidor. */
  | { type: 'OPPONENT_READY'; round: number }
  | {
    type: 'MATCH_STATE'; seq: number; phase: OnlinePhase; secondsLeft: number; opponentConnected: boolean;
    timeoutsLeft: { you: number; opponent: number };
    /** Já na sua perspectiva: units 0..4 são as suas e userSide é o seu lado. */
    match: LiveMatchState;
  }
  | { type: 'QUICK_CALL_ACK'; call: LiveQuickCall; round: number }
  | { type: 'TIMEOUT_START'; by: OnlineSeat; secondsLeft: number; timeoutsLeft: { you: number; opponent: number } }
  | { type: 'TIMEOUT_END' }
  | { type: 'OPPONENT_DISCONNECTED'; graceSeconds: number }
  | { type: 'OPPONENT_RECONNECTED' }
  | { type: 'MATCH_END'; result: OnlineMatchResult }
  | { type: 'ROOM_CLOSED' }
  | { type: 'ERROR'; code: OnlineErrorCode; message: string }
  | { type: 'PONG' };
