// Mensagens do PvP. O cliente só manda intenções e ids de cartas; overall, química e resultado são do servidor.
import type { BuyType, HighlightClip, LiveMatchState, LiveQuickCall, MapId, Side, TeamStyle, VetoState } from '../../types.ts';
import type { HltvMatchSummary } from '../liveMatch.ts';
import type { ArenaCredentials, ArenaOpponent } from './arena.ts';
import type { Patch } from './delta.ts';
import type { UtEvolutions } from './evolution.ts';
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
  /** Id de UT_COACHES. */
  coachId?: string;
}

/** Vai em toda entrada. Quem não pede delta continua recebendo MATCH_STATE inteiro. */
export interface JoinOptions {
  delta?: boolean;
  /** Conta da Arena: o servidor usa o ELO dela e ignora o declarado. */
  account?: ArenaCredentials;
}

export type ClientMessage =
  | { type: 'JOIN_QUEUE'; club: OnlineClub } & JoinOptions
  | { type: 'LEAVE_QUEUE' }
  | { type: 'CREATE_ROOM'; club: OnlineClub } & JoinOptions
  | { type: 'JOIN_ROOM'; roomCode: string; club: OnlineClub } & JoinOptions
  /** token é o nome antigo de reconnectToken. O servidor aceita os dois. */
  | { type: 'REJOIN'; roomCode: string; reconnectToken: string; delta?: boolean }
  | { type: 'REJOIN'; roomCode: string; token: string; delta?: boolean }
  /** O delta não encaixou no que o cliente tem: pede o estado inteiro. */
  | { type: 'RESYNC' }
  | { type: 'VETO_BAN'; mapId: MapId }
  | { type: 'FREEZE_DECISION'; round: number; buyType: BuyType; planId: string | null; style?: TeamStyle }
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
  /** Química de CS, a que entra na força. Ausente em servidor antigo. */
  csChemistry?: number;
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
  /** Só para quem entrou com a conta da Arena numa partida da fila. */
  account?: { elo: number; level: number; ranked: boolean; evolutions: UtEvolutions };
}

export type OnlineErrorCode =
  | 'BAD_MESSAGE' | 'BAD_SQUAD' | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'ALREADY_IN_ROOM' | 'NOT_YOUR_TURN' | 'NOT_ALLOWED' | 'NO_TIMEOUTS'
  | 'SERVER_FULL' | 'RATE_LIMIT' | 'BAD_ACCOUNT';

export type ServerMessage =
  | { type: 'QUEUED'; position: number }
  /** arena: adversários prontos para jogar agora, sem esperar ninguém. */
  | { type: 'QUEUE_TIMEOUT'; arena?: ArenaOpponent[] }
  /** A fila está demorando. O jogador continua nela enquanto escolhe. */
  | { type: 'ARENA_OFFER'; opponents: ArenaOpponent[] }
  | { type: 'QUEUE_LEFT' }
  /** reconnectToken é a chave da reconexão: não mostre nem mande a ninguém. token é o nome antigo, com o mesmo valor. */
  | { type: 'ROOM_CREATED'; roomCode: string; token: string; reconnectToken?: string }
  | { type: 'ROOM_JOINED'; roomCode: string; token: string; reconnectToken?: string; opponent: OnlineOpponent }
  | { type: 'VETO_STATE'; veto: VetoState; yourTurn: boolean; secondsLeft: number; autoBan: boolean }
  | {
    type: 'FREEZE_START'; round: number; mapId: MapId; side: Side; secondsLeft: number; scoreYou: number; scoreOpponent: number;
    /** Como o rival jogou o round anterior. null no primeiro; ausente em servidor que ainda não conhece estilos. */
    rivalStyle?: TeamStyle | null;
  }
  | { type: 'FREEZE_ACK'; round: number; buyType: BuyType; planId: string | null; style?: TeamStyle }
  /** Só avisa que o rival decidiu. O que ele decidiu nunca sai do servidor. */
  | { type: 'OPPONENT_READY'; round: number }
  | {
    type: 'MATCH_STATE'; seq: number; phase: OnlinePhase; secondsLeft: number; opponentConnected: boolean;
    timeoutsLeft: { you: number; opponent: number };
    /** Já na sua perspectiva: units 0..4 são as suas e userSide é o seu lado. */
    match: LiveMatchState;
  }
  /** Só o que mudou desde a mensagem de número base. Junta com applyPatch sobre o último MATCH_STATE. */
  | { type: 'DELTA'; seq: number; base: number; patch: Patch }
  | { type: 'QUICK_CALL_ACK'; call: LiveQuickCall; round: number }
  | { type: 'TIMEOUT_START'; by: OnlineSeat; secondsLeft: number; timeoutsLeft: { you: number; opponent: number } }
  | { type: 'TIMEOUT_END' }
  | { type: 'OPPONENT_DISCONNECTED'; graceSeconds: number }
  | { type: 'OPPONENT_RECONNECTED' }
  | { type: 'MATCH_END'; result: OnlineMatchResult }
  | { type: 'ROOM_CLOSED' }
  | { type: 'ERROR'; code: OnlineErrorCode; message: string }
  | { type: 'PONG' };
