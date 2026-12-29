// Mensagens do PvP. O cliente só manda intenções e ids de cartas; overall, química e resultado são do servidor.
import type { BuyType, HighlightClip, LiveMatchState, LiveQuickCall, MapId, OpeningCall, Side, VetoState } from '../../types.ts';
import type { HltvMatchSummary } from '../liveMatch.ts';
import type { ArenaCredentials, ArenaOpponent } from './arena.ts';
import type { Patch } from './delta.ts';
import type { TapePacket } from './tape.ts';
import type { UtEvolutions } from './evolution.ts';
import type { UtDivision } from './types.ts';

export const DEFAULT_UT_SERVER_PORT = 8787;
/**
 * Versão da conversa. O servidor recusa quem entra com outra, com um aviso que o cliente antigo já sabe mostrar.
 * 2: o round vem num registro à parte (TapePacket), e a partida não traz mais o lugar de ninguém.
 * 3: chamada de abertura no freeze-time, o livro de chamadas no meio do round, e a pausa que espera o próximo freeze-time.
 */
export const PROTOCOL = 3;
export const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

/** Filas online dedicadas no padrão FIFA/EA FC: Rivals (ELO), Weekend Major (forma) e UT Draft (rodada). */
export type UtQueueMode = 'rivals' | 'weekend' | 'draft';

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
  protocol?: number;
  delta?: boolean;
  /** Conta da Arena: o servidor usa o ELO dela e ignora o declarado. */
  account?: ArenaCredentials;
  /** Token da conta oficial (rtm_accounts) para validação autoritativa de clube, cartas, EVOs e ELO no Postgres. */
  accountToken?: string;
}

export type ClientMessage =
  | { type: 'JOIN_QUEUE'; club: OnlineClub; queueMode?: UtQueueMode } & JoinOptions
  | { type: 'LEAVE_QUEUE' }
  /** Sala privada por código: amistoso com amigo. Não vale ELO, pontos, moedas nem metas. */
  | { type: 'CREATE_ROOM'; club: OnlineClub } & JoinOptions
  /** Treino contra o time da máquina, no nível do seu. Não vale ELO, pontos nem moedas. */
  | { type: 'CREATE_BOT'; club: OnlineClub } & JoinOptions
  /** Entra numa sala privada pelo código: amistoso, sem pontos ranked. */
  | { type: 'JOIN_ROOM'; roomCode: string; club: OnlineClub } & JoinOptions
  /** token é o nome antigo de reconnectToken. O servidor aceita os dois. */
  | { type: 'REJOIN'; roomCode: string; reconnectToken: string } & Omit<JoinOptions, 'account'>
  | { type: 'REJOIN'; roomCode: string; token: string } & Omit<JoinOptions, 'account'>
  /** O delta não encaixou no que o cliente tem: pede o estado inteiro. */
  | { type: 'RESYNC' }
  | { type: 'VETO_BAN'; mapId: MapId }
  /** draft: só o que está marcado na tela. Vale se o tempo acabar antes de o jogador confirmar, e não avisa o rival. */
  | { type: 'FREEZE_DECISION'; round: number; buyType: BuyType; opening?: OpeningCall; draft?: boolean }
  /** wanted: o bomb da chamada. As que pedem um bomb são recusadas sem ele; nas outras, o time escolhe. */
  | { type: 'QUICK_CALL'; call: LiveQuickCall; wanted?: 'A' | 'B' }
  /** Com o round rolando, a pausa fica para o próximo freeze-time. Dentro dele, começa na hora. */
  | { type: 'REQUEST_TIMEOUT' }
  /** Pronto para voltar. A pausa acaba antes da hora quando os dois disserem. */
  | { type: 'RESUME_TIMEOUT' }
  /** Desiste: conta como derrota se a partida já começou. Com ela acabada, confirma que o resultado chegou. */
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

/** Por que a vitória por desistência não vale. EARLY: cedo demais. REPEAT: o mesmo par de novo. */
export type VoidedReason = 'EARLY' | 'REPEAT';

export interface OnlineMatchResult {
  matchId: string;
  won: boolean;
  forfeit: boolean;
  /** Só para quem venceu por desistência: sem pontos, ELO, campanha ou progresso. A partida fica no histórico. */
  voided?: VoidedReason;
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
  /** Contra a máquina: não entra no histórico nem paga nada. */
  practice?: boolean;
  /** Amistoso em sala privada por código: não entra no histórico nem mexe em ELO, divisão, pontos, sequência ou metas. */
  friendly?: boolean;
  /** Veio da fila competitiva online (Rivals, Weekend Major ou UT Draft). */
  ranked?: boolean;
  /** Fila competitiva que originou esta partida. */
  queueMode?: UtQueueMode;
  /** Estado autoritativo atualizado pelo servidor no fim da partida. */
  serverClub?: {
    elo: number;
    division: UtDivision;
    rivalsPoints: number;
    rivalsStreak: number;
    coins: number;
    weekendState?: unknown;
    draftState?: unknown;
  };
  /** Só para quem entrou com a conta da Arena numa partida da fila. */
  account?: { elo: number; level: number; ranked: boolean; evolutions: UtEvolutions };
}

export type OnlineErrorCode =
  | 'BAD_MESSAGE' | 'BAD_SQUAD' | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'ALREADY_IN_ROOM' | 'NOT_YOUR_TURN' | 'NOT_ALLOWED' | 'NO_TIMEOUTS'
  | 'SERVER_FULL' | 'RATE_LIMIT' | 'BAD_ACCOUNT' | 'OUTDATED' | 'ONLINE_OFF' | 'REPLACED';

/** O que cada um chamou no round que acabou. Só sai do servidor com o round decidido. */
export interface OnlineDuel {
  round: number;
  won: boolean;
  opening: { you: OpeningCall; opponent: OpeningCall };
}

export type ServerMessage =
  | { type: 'QUEUED'; position: number }
  /** arena: adversários prontos para jogar agora, sem esperar ninguém. */
  | { type: 'QUEUE_TIMEOUT'; arena?: ArenaOpponent[] }
  /** A fila está demorando. O jogador continua nela enquanto escolhe. */
  | { type: 'ARENA_OFFER'; opponents: ArenaOpponent[] }
  | { type: 'QUEUE_LEFT' }
  /** reconnectToken é a chave da reconexão: não mostre nem mande a ninguém. token é o nome antigo, com o mesmo valor. */
  /** ranked e friendly dizem de onde a partida veio: fila ranked, amistoso por código ou treino. Ausentes em servidor antigo. */
  | { type: 'ROOM_CREATED'; roomCode: string; token: string; reconnectToken?: string; protocol?: number; ranked?: boolean; friendly?: boolean }
  | {
    type: 'ROOM_JOINED'; roomCode: string; token: string; reconnectToken?: string; opponent: OnlineOpponent; protocol?: number;
    ranked?: boolean; friendly?: boolean;
  }
  | { type: 'VETO_STATE'; veto: VetoState; yourTurn: boolean; secondsLeft: number; autoBan: boolean }
  | {
    type: 'FREEZE_START'; round: number; mapId: MapId; side: Side; secondsLeft: number; scoreYou: number; scoreOpponent: number;
    /** O duelo do round anterior. null no primeiro. */
    duel?: OnlineDuel | null;
  }
  | { type: 'FREEZE_ACK'; round: number; buyType: BuyType; opening: OpeningCall }
  /** Só avisa que o rival decidiu. O que ele decidiu nunca sai do servidor. */
  | { type: 'OPPONENT_READY'; round: number }
  | {
    type: 'MATCH_STATE'; seq: number; phase: OnlinePhase; secondsLeft: number; opponentConnected: boolean;
    timeoutsLeft: { you: number; opponent: number };
    /** Pausa pedida com o round rolando, à espera do freeze-time. */
    pauseNext: { you: boolean; opponent: boolean };
    /** A pausa em andamento e quem já está pronto para voltar. */
    pause: { by: OnlineSeat; ready: { you: boolean; opponent: boolean } } | null;
    /** Alguém voltou de uma queda: segundos até o round andar de novo. */
    resumeIn: number;
    /** A sua chamada de abertura neste round. A do rival só vem no duelo, com o round decidido. */
    opening: OpeningCall;
    /** Já na sua perspectiva: units 0..4 são as suas e userSide é o seu lado. */
    match: LiveMatchState;
    /** O round desde o último envio (ut/tape.ts). O lugar de cada um só vem aqui, e só de quem o time vê. */
    tape?: TapePacket;
  }
  /** Só o que mudou desde a mensagem de número base. Junta com applyPatch sobre o último MATCH_STATE. */
  | { type: 'DELTA'; seq: number; base: number; patch?: Patch; tape?: TapePacket }
  | { type: 'QUICK_CALL_ACK'; call: LiveQuickCall; round: number; site?: 'A' | 'B' | null }
  | { type: 'TIMEOUT_SCHEDULED'; by: OnlineSeat; timeoutsLeft: { you: number; opponent: number } }
  | { type: 'TIMEOUT_START'; by: OnlineSeat; secondsLeft: number; timeoutsLeft: { you: number; opponent: number } }
  | { type: 'TIMEOUT_END' }
  /** Repete a cada segundo. excused: foi o servidor que o derrubou, e se ele não voltar a partida não conta para ninguém. */
  | { type: 'OPPONENT_DISCONNECTED'; graceSeconds: number; excused?: boolean }
  | { type: 'OPPONENT_RECONNECTED' }
  /** Quem voltar recebe de novo, até confirmar com LEAVE. */
  | { type: 'MATCH_END'; result: OnlineMatchResult }
  /** Com a partida em andamento, ela não conta para ninguém. */
  | { type: 'ROOM_CLOSED' }
  /** A sala está viva e não há nada novo para mostrar. */
  | { type: 'BEAT' }
  | { type: 'ERROR'; code: OnlineErrorCode; message: string }
  | { type: 'PONG' };
