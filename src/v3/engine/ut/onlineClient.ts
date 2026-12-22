// Cliente do PvP para o navegador. Cuida de conexão, reconexão e da queda para Squad Battles quando não há servidor ou
// adversário. Não guarda estado de partida: cada instantâneo do servidor substitui o anterior.
import type { BuyType, LiveQuickCall, MapId } from '../../types.ts';
import { DEFAULT_UT_SERVER_PORT } from './protocol.ts';
import type { ClientMessage, OnlineClub, OnlineErrorCode, OnlineMatchResult, OnlineOpponent, ServerMessage } from './protocol.ts';
import type { UtSquadBattle } from './types.ts';

export type OnlineStatus = 'IDLE' | 'CONNECTING' | 'QUEUED' | 'WAITING_FRIEND' | 'PLAYING' | 'RECONNECTING' | 'FINISHED' | 'FALLBACK' | 'CLOSED';
export type FallbackReason = 'SERVER_UNREACHABLE' | 'QUEUE_TIMEOUT' | 'CONNECTION_LOST';

type Message<T extends ServerMessage['type']> = Omit<Extract<ServerMessage, { type: T }>, 'type'>;

/** Guarde em sessionStorage para voltar à partida depois de recarregar a página. */
export interface OnlineSession {
  roomCode: string;
  token: string;
}

export interface OnlineCallbacks {
  onStatus?(status: OnlineStatus): void;
  onQueued?(position: number): void;
  /** Sala privada pronta: mostre o código para o amigo. */
  onRoomCreated?(roomCode: string): void;
  /** Chega de novo a cada reconexão. */
  onOpponent?(opponent: OnlineOpponent, session: OnlineSession): void;
  onVeto?(veto: Message<'VETO_STATE'>): void;
  onFreezeStart?(freeze: Message<'FREEZE_START'>): void;
  onFreezeAck?(ack: Message<'FREEZE_ACK'>): void;
  onOpponentReady?(round: number): void;
  onMatchState?(state: Message<'MATCH_STATE'>): void;
  onQuickCallAck?(call: LiveQuickCall, round: number): void;
  onTimeoutStart?(timeout: Message<'TIMEOUT_START'>): void;
  onTimeoutEnd?(): void;
  /** graceSeconds: quanto o rival ainda tem para voltar antes de perder. */
  onOpponentConnection?(connected: boolean, graceSeconds: number): void;
  onMatchEnd?(result: OnlineMatchResult): void;
  /** Ação recusada. A conexão continua de pé. */
  onError?(code: OnlineErrorCode, message: string): void;
  /** Sem online agora: ofereça estes adversários offline. Dispara uma vez por tentativa. */
  onFallback?(fallback: { reason: FallbackReason; battles: UtSquadBattle[] }): void;
}

export interface OnlineClientOptions {
  /** Padrão: VITE_UT_SERVER_URL, ou a porta 8787 do mesmo host. */
  url?: string;
  club: OnlineClub;
  callbacks: OnlineCallbacks;
  /** Os Squad Battles do save. */
  fallbackBattles: () => UtSquadBattle[];
  connectTimeoutMs?: number;
  /** Rede de segurança: o servidor avisa antes. */
  queueTimeoutMs?: number;
  maxReconnects?: number;
  /** Dobra a cada tentativa, até 5 s. */
  reconnectDelayMs?: number;
}

export interface UtOnlineClient {
  readonly status: OnlineStatus;
  readonly session: OnlineSession | null;
  joinQueue(): void;
  createRoom(): void;
  joinRoom(roomCode: string): void;
  /** Volta a uma partida guardada antes de recarregar a página. */
  resume(session: OnlineSession): void;
  banMap(mapId: MapId): void;
  decideFreeze(round: number, buyType: BuyType, planId: string | null): void;
  quickCall(call: LiveQuickCall): void;
  requestTimeout(): void;
  resumeTimeout(planId?: string | null): void;
  /** Sai de vez. No meio da partida, conta como derrota. */
  leave(): void;
  /** Fecha a conexão sem desistir: dá para voltar com resume dentro do prazo. */
  disconnect(): void;
}

export function defaultUtServerUrl(): string {
  const configured: unknown = import.meta.env?.VITE_UT_SERVER_URL;
  if (typeof configured === 'string' && configured) return configured;
  const page = (globalThis as { location?: { hostname?: string; protocol?: string } }).location;
  // Página https só pode abrir socket seguro.
  return `${page?.protocol === 'https:' ? 'wss' : 'ws'}://${page?.hostname || 'localhost'}:${DEFAULT_UT_SERVER_PORT}`;
}

const MAX_RECONNECT_DELAY_MS = 5000;

export function createUtOnlineClient(options: OnlineClientOptions): UtOnlineClient {
  const {
    club, callbacks: on, fallbackBattles, connectTimeoutMs = 5000, queueTimeoutMs = 60_000, maxReconnects = 6, reconnectDelayMs = 500,
  } = options;
  let status: OnlineStatus = 'IDLE';
  let session: OnlineSession | null = null;
  let socket: WebSocket | null = null;
  let attempts = 0;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let queueTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (next: OnlineStatus) => {
    if (status === next) return;
    status = next;
    on.onStatus?.(next);
  };
  const clearTimers = () => {
    clearTimeout(connectTimer);
    clearTimeout(queueTimer);
    clearTimeout(retryTimer);
  };
  const send = (message: ClientMessage) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };

  /** Solta o socket atual: eventos atrasados dele são ignorados. */
  function drop() {
    const old = socket;
    socket = null;
    try {
      old?.close();
    } catch {
      // Já estava fechado.
    }
  }

  function stop(next: OnlineStatus) {
    clearTimers();
    drop();
    setStatus(next);
  }

  function fallBack(reason: FallbackReason) {
    if (status === 'FALLBACK' || status === 'CLOSED' || status === 'FINISHED') return;
    session = null;
    stop('FALLBACK');
    on.onFallback?.({ reason, battles: fallbackBattles() });
  }

  /** A conexão caiu ou nem abriu. */
  function lost(opened: boolean) {
    clearTimeout(connectTimer);
    if (!session) return fallBack(opened ? 'CONNECTION_LOST' : 'SERVER_UNREACHABLE');
    if (attempts >= maxReconnects) return fallBack('CONNECTION_LOST');
    setStatus('RECONNECTING');
    const { roomCode, token } = session;
    retryTimer = setTimeout(() => connect({ type: 'REJOIN', roomCode, token }), Math.min(MAX_RECONNECT_DELAY_MS, reconnectDelayMs * 2 ** attempts));
    attempts++;
  }

  function connect(first: ClientMessage) {
    clearTimers();
    drop();
    let opened = false;
    let current: WebSocket;
    try {
      current = new WebSocket(options.url ?? defaultUtServerUrl());
    } catch {
      // URL inválida ou bloqueada pelo navegador.
      return lost(false);
    }
    socket = current;
    connectTimer = setTimeout(() => {
      if (socket !== current || opened) return;
      drop();
      lost(false);
    }, connectTimeoutMs);
    current.onopen = () => {
      if (socket !== current) return;
      opened = true;
      clearTimeout(connectTimer);
      send(first);
    };
    current.onmessage = (event) => {
      if (socket !== current) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      receive(message);
    };
    // onerror sempre vem seguido de onclose.
    current.onclose = () => {
      if (socket !== current) return;
      socket = null;
      lost(opened);
    };
  }

  function receive(message: ServerMessage) {
    switch (message.type) {
      case 'QUEUED':
        setStatus('QUEUED');
        queueTimer = setTimeout(() => fallBack('QUEUE_TIMEOUT'), queueTimeoutMs);
        return on.onQueued?.(message.position);
      case 'QUEUE_TIMEOUT':
        return fallBack('QUEUE_TIMEOUT');
      case 'ROOM_CREATED':
        setStatus('WAITING_FRIEND');
        return on.onRoomCreated?.(message.roomCode);
      case 'ROOM_JOINED':
        clearTimeout(queueTimer);
        attempts = 0;
        session = { roomCode: message.roomCode, token: message.token };
        setStatus('PLAYING');
        return on.onOpponent?.(message.opponent, session);
      case 'VETO_STATE': return on.onVeto?.(message);
      case 'FREEZE_START': return on.onFreezeStart?.(message);
      case 'FREEZE_ACK': return on.onFreezeAck?.(message);
      case 'OPPONENT_READY': return on.onOpponentReady?.(message.round);
      case 'MATCH_STATE': return on.onMatchState?.(message);
      case 'QUICK_CALL_ACK': return on.onQuickCallAck?.(message.call, message.round);
      case 'TIMEOUT_START': return on.onTimeoutStart?.(message);
      case 'TIMEOUT_END': return on.onTimeoutEnd?.();
      case 'OPPONENT_DISCONNECTED': return on.onOpponentConnection?.(false, message.graceSeconds);
      case 'OPPONENT_RECONNECTED': return on.onOpponentConnection?.(true, 0);
      case 'MATCH_END':
        session = null;
        stop('FINISHED');
        return on.onMatchEnd?.(message.result);
      case 'ROOM_CLOSED':
        session = null;
        return stop('CLOSED');
      case 'ERROR':
        // A sala sumiu enquanto a conexão estava fora: não há para onde voltar.
        if (status === 'RECONNECTING' && message.code === 'ROOM_NOT_FOUND') return fallBack('CONNECTION_LOST');
        // Entrada recusada: volta ao começo para o jogador tentar outra sala.
        if (status === 'CONNECTING') stop('IDLE');
        return on.onError?.(message.code, message.message);
      case 'QUEUE_LEFT':
      case 'PONG':
        return undefined;
    }
  }

  function begin(first: ClientMessage) {
    // Uma partida por vez.
    if (['CONNECTING', 'QUEUED', 'WAITING_FRIEND', 'PLAYING', 'RECONNECTING'].includes(status)) return;
    attempts = 0;
    setStatus('CONNECTING');
    connect(first);
  }

  return {
    get status() { return status; },
    get session() { return session; },
    joinQueue: () => begin({ type: 'JOIN_QUEUE', club }),
    createRoom: () => begin({ type: 'CREATE_ROOM', club }),
    joinRoom: (roomCode) => begin({ type: 'JOIN_ROOM', roomCode: roomCode.trim().toUpperCase(), club }),
    resume: (saved) => {
      if (status !== 'IDLE' && status !== 'CLOSED') return;
      session = saved;
      attempts = 0;
      setStatus('RECONNECTING');
      connect({ type: 'REJOIN', ...saved });
    },
    banMap: (mapId) => send({ type: 'VETO_BAN', mapId }),
    decideFreeze: (round, buyType, planId) => send({ type: 'FREEZE_DECISION', round, buyType, planId }),
    quickCall: (call) => send({ type: 'QUICK_CALL', call }),
    requestTimeout: () => send({ type: 'REQUEST_TIMEOUT' }),
    resumeTimeout: (planId = null) => send({ type: 'RESUME_TIMEOUT', planId }),
    leave: () => {
      send({ type: status === 'QUEUED' ? 'LEAVE_QUEUE' : 'LEAVE' });
      session = null;
      stop('CLOSED');
    },
    disconnect: () => stop('CLOSED'),
  };
}
