// Cliente do PvP para o navegador. Cuida de conexão, reconexão, sinal de vida e da queda para Arena ou Squad Battles
// quando não há servidor ou adversário. O servidor manda só o que mudou; daqui a partida sai sempre inteira, com o round
// gravado do lado e no compasso do servidor, chegue a rede como chegar.
import type { BuyType, LiveQuickCall, MapId, OpeningCall } from '../../types.ts';
import { nearestCommunity } from './arena.ts';
import type { ArenaCredentials, ArenaOpponent } from './arena.ts';
import { createUtArenaClient } from './arenaClient.ts';
import type { ArenaClientOptions, UtArenaClient } from './arenaClient.ts';
import { applyPatch } from './delta.ts';
import { Pacer, POLLED } from './pacer.ts';
import { PollSocket } from './pollSocket.ts';
import type { Wire } from './pollSocket.ts';
import { DEFAULT_UT_SERVER_PORT, PROTOCOL } from './protocol.ts';
import type { ClientMessage, OnlineClub, OnlineErrorCode, OnlineMatchResult, OnlineOpponent, ServerMessage, UtQueueMode } from './protocol.ts';
import { SAMPLE_RATE, TapeReader } from './tape.ts';
import type { TapePacket } from './tape.ts';
import type { UtSquadBattle } from './types.ts';

export type { ArenaResponse, UtArenaClient } from './arenaClient.ts';

export type OnlineStatus = 'IDLE' | 'CONNECTING' | 'QUEUED' | 'WAITING_FRIEND' | 'PLAYING' | 'RECONNECTING' | 'FINISHED' | 'FALLBACK' | 'CLOSED';
/** MATCH_LOST: a conexão caiu no meio da partida e não voltou. MATCH_ANNULLED: o servidor encerrou a partida, sem vencedor. */
export type FallbackReason = 'SERVER_UNREACHABLE' | 'QUEUE_TIMEOUT' | 'CONNECTION_LOST' | 'MATCH_LOST' | 'MATCH_ANNULLED';

type Message<T extends ServerMessage['type']> = Omit<Extract<ServerMessage, { type: T }>, 'type'>;

/** De onde a partida veio. Só RANKED vale pontos de divisão e ELO. */
export type OnlineMode = 'RANKED' | 'FRIENDLY' | 'PRACTICE';

export interface OnlineSession {
  roomCode: string;
  /** O reconnectToken do servidor. Não mostre nem mande a ninguém. */
  token: string;
  /** Guardado para a volta depois de recarregar saber se a partida era ranked. */
  mode?: OnlineMode;
}

export interface OnlineCallbacks {
  onStatus?(status: OnlineStatus): void;
  onQueued?(position: number): void;
  /** Sala privada pronta: mostre o código para o amigo. */
  onRoomCreated?(roomCode: string): void;
  /** Chega de novo a cada reconexão. */
  onOpponent?(opponent: OnlineOpponent): void;
  /** Guarde em sessionStorage para voltar depois de recarregar a página. null: não há mais partida para voltar. */
  onSession?(session: OnlineSession | null): void;
  onVeto?(veto: Message<'VETO_STATE'>): void;
  onFreezeStart?(freeze: Message<'FREEZE_START'>): void;
  onFreezeAck?(ack: Message<'FREEZE_ACK'>): void;
  onOpponentReady?(round: number): void;
  onMatchState?(state: Message<'MATCH_STATE'>): void;
  /** O time ouviu a chamada. site é o bomb que ela mexe. Chega na hora, antes de a tela mostrar o time cumprindo. */
  onQuickCallAck?(call: LiveQuickCall, round: number, site: 'A' | 'B' | null): void;
  /** Alguém pediu pausa com o round rolando: ela começa no próximo freeze-time. */
  onTimeoutScheduled?(timeout: Message<'TIMEOUT_SCHEDULED'>): void;
  onTimeoutStart?(timeout: Message<'TIMEOUT_START'>): void;
  onTimeoutEnd?(): void;
  /** Repete a cada segundo com o rival fora. graceSeconds: quanto ele tem para voltar. excused: se não voltar, a partida não conta. */
  onOpponentConnection?(connected: boolean, graceSeconds: number, excused: boolean): void;
  /** A partida parou de receber do servidor. Repete a cada segundo com o que falta para ela sair da tela; null quando volta. */
  onSilence?(secondsLeft: number | null): void;
  onMatchEnd?(result: OnlineMatchResult): void;
  /** Ação recusada. A conexão continua de pé. */
  onError?(code: OnlineErrorCode, message: string): void;
  /** A fila está demorando: ofereça um ataque na Arena. A busca continua. */
  onArenaOffer?(opponents: ArenaOpponent[]): void;
  /** Sem online agora: ofereça estes adversários. Dispara uma vez por tentativa. arena traz só clubes da casa sem servidor. */
  onFallback?(fallback: { reason: FallbackReason; battles: UtSquadBattle[]; arena: ArenaOpponent[] }): void;
}

export interface OnlineClientOptions {
  /** ws:// ou wss:// fala com o servidor próprio; outro endereço, por HTTP. Padrão: utServerUrl(). */
  url?: string;
  club: OnlineClub;
  callbacks: OnlineCallbacks;
  /** Conta da Arena (state.arena.credentials). Com ela, a fila vale o ELO da conta e a Cria da Base evolui. */
  account?: ArenaCredentials | null;
  /** Token da conta oficial (rtm_accounts) para validação autoritativa de clube, cartas, EVOs e ELO no Postgres. */
  accountToken?: string | null;
  /** Os Squad Battles do save. */
  fallbackBattles: () => UtSquadBattle[];
  connectTimeoutMs?: number;
  /** Rede de segurança: o servidor avisa antes. */
  queueTimeoutMs?: number;
  maxReconnects?: number;
  /** Dobra a cada tentativa, até 5 s. */
  reconnectDelayMs?: number;
  /** De quanto em quanto tempo perguntar se o servidor está lá. */
  pingMs?: number;
  /** Pergunta sem resposta por este tempo conta como queda. No celular a conexão morre sem avisar. */
  silenceMs?: number;
  /** Na partida, tempo sem nada do servidor até avisar e abrir outra conexão. */
  stallMs?: number;
  /** Na partida, tempo sem nada do servidor até desistir dela. */
  giveUpMs?: number;
}

export interface UtOnlineClient {
  readonly status: OnlineStatus;
  readonly session: OnlineSession | null;
  /** De onde a partida veio. Antes de o servidor dizer, vale o que o jogador escolheu; voltando, o que ficou guardado. */
  readonly mode: OnlineMode;
  joinQueue(queueMode?: UtQueueMode): void;
  createRoom(): void;
  /** Treino contra a máquina. Não vale nada além da prática. */
  playBot(): void;
  joinRoom(roomCode: string): void;
  /** Volta a uma partida guardada antes de recarregar a página. */
  resume(session: OnlineSession): void;
  banMap(mapId: MapId): void;
  decideFreeze(round: number, buyType: BuyType, opening: OpeningCall): void;
  /** O que está marcado e ainda não foi confirmado. Vale se o tempo acabar. */
  draftFreeze(round: number, buyType: BuyType, opening: OpeningCall): void;
  /** wanted: o bomb da chamada, para as que pedem um. */
  quickCall(call: LiveQuickCall, wanted?: 'A' | 'B'): void;
  /** Com o round rolando, a pausa fica para o próximo freeze-time. */
  requestTimeout(): void;
  /** Pronto para voltar. A pausa acaba quando os dois disserem. */
  resumeTimeout(): void;
  /** Sai de vez. No meio da partida, conta como derrota. */
  leave(): void;
  /** Fecha a conexão sem desistir: dá para voltar com resume dentro do prazo. */
  disconnect(): void;
}

const configuredUrl = (): string | null => {
  const url: unknown = import.meta.env?.VITE_UT_SERVER_URL;
  return typeof url === 'string' && url ? url : null;
};
/** A Arena assíncrona só existe no servidor de WebSocket. Um endereço http(s) é o online por perguntas (docs/ONLINE-HOSPEDAGEM.md). */
export const isWsUrl = (url: string | null): boolean => url !== null && /^wss?:/i.test(url);
/** Onde a partida ao vivo é jogada: o servidor próprio, se houver um configurado, ou a função do próprio site. */
export const hasUtWsServer = (): boolean => isWsUrl(configuredUrl());
export const utServerUrl = (): string => configuredUrl() ?? '/api/ut-online';
export function defaultUtServerUrl(): string {
  const configured = configuredUrl();
  if (configured) return configured;
  const page = (globalThis as { location?: { hostname?: string; protocol?: string } }).location;
  // Página https só pode abrir socket seguro.
  return `${page?.protocol === 'https:' ? 'wss' : 'ws'}://${page?.hostname || 'localhost'}:${DEFAULT_UT_SERVER_PORT}`;
}

/** Cliente da Arena no mesmo servidor do PvP. */
export const connectArena = (options: Partial<ArenaClientOptions> = {}): UtArenaClient =>
  createUtArenaClient({ ...options, url: options.url ?? defaultUtServerUrl() });

const MAX_RECONNECT_DELAY_MS = 5000;
const FALLBACK_OPPONENTS = 6;
const QUEUE_RECONNECTS = 3;
const WATCH_MS = 1000;
/** Com a conexão fechada, quanto a tela fica parada antes do aviso. */
const CLOSED_MS = 2000;
/** Respostas ao que o cliente pediu: provam que o servidor atende, e não que a partida anda. */
const ANSWERS = new Set<ServerMessage['type']>(['PONG', 'ERROR', 'FREEZE_ACK', 'QUICK_CALL_ACK']);

export function createUtOnlineClient(options: OnlineClientOptions): UtOnlineClient {
  const {
    club, callbacks: on, fallbackBattles, connectTimeoutMs = 5000, queueTimeoutMs = 60_000, maxReconnects = 10, reconnectDelayMs = 500,
    pingMs = 10_000, silenceMs = 15_000, stallMs = 6000, giveUpMs = 40_000,
  } = options;
  const entry = { protocol: PROTOCOL, club, delta: true, ...(options.account ? { account: options.account } : {}), ...(options.accountToken ? { accountToken: options.accountToken } : {}) };
  let activeQueueMode: UtQueueMode = 'rivals';
  let status: OnlineStatus = 'IDLE';
  let session: OnlineSession | null = null;
  let mode: OnlineMode = 'RANKED';
  const url = options.url ?? utServerUrl();
  const polled = !/^wss?:/i.test(url);
  const freshPacer = () => new Pacer(...(polled ? POLLED : []));
  let socket: Wire | null = null;
  let attempts = 0;
  /** Última partida recebida, base do próximo delta. */
  let state: Omit<Message<'MATCH_STATE'>, 'tape'> | null = null;
  /** O último pedaço não encaixou e o estado inteiro já foi pedido. */
  let resyncing = false;
  /** O servidor manda o round gravado. Os de antes da versão 2 não mandam. */
  let taped = false;
  let reader = new TapeReader();
  let pacer = freshPacer();
  /** O que já chegou e espera a hora de aparecer, na ordem. */
  const line: { due: number; show: () => void }[] = [];
  let lastDue = 0;
  let lineTimer: ReturnType<typeof setTimeout> | undefined;
  let heardAt = 0;
  /** Está na fila: uma queda agora volta para ela, em vez de desistir. */
  let searching = false;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let queueTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Corre da entrada na partida até o fim dela, com ou sem conexão. */
  let watchTimer: ReturnType<typeof setInterval> | undefined;
  let quietMs = 0;
  let warned = false;

  const setStatus = (next: OnlineStatus) => {
    if (status === next) return;
    status = next;
    on.onStatus?.(next);
  };
  const setSession = (next: OnlineSession | null) => {
    session = next;
    on.onSession?.(next);
  };
  /** O servidor diz de onde a partida veio. Servidor antigo não diz: fica o que o jogador escolheu. */
  const learnMode = (message: { ranked?: boolean; friendly?: boolean }) => {
    if (message.friendly === true) mode = 'FRIENDLY';
    else if (message.ranked === true) mode = 'RANKED';
    else if (message.ranked === false && mode !== 'PRACTICE') mode = 'FRIENDLY';
    if (session && session.mode !== mode) setSession({ ...session, mode });
  };
  const clearTimers = () => {
    clearTimeout(connectTimer);
    clearTimeout(queueTimer);
    clearTimeout(retryTimer);
    clearInterval(pingTimer);
  };
  const send = (message: ClientMessage) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };

  // ─── A fila da tela ────────────────────────────────────────────────────────

  /** Uma tela que falha num estado não segura os que vêm atrás. */
  function showNext() {
    try {
      line.shift()!.show();
    } catch (error) {
      console.error(error);
    }
  }
  function pump() {
    clearTimeout(lineTimer);
    while (line.length && line[0].due <= performance.now()) showNext();
    if (line.length) lineTimer = setTimeout(pump, line[0].due - performance.now());
  }
  /** Mostra agora tudo o que esperava. */
  function flush() {
    while (line.length) showNext();
  }
  /** Mostra depois de tudo o que já está na fila, e não antes de `due`. */
  function queue(show: () => void, due = 0) {
    // A rede travou e entregou tudo junto: o que ficou para trás sai já, e a tela salta.
    if (due && due < lastDue) {
      flush();
      lastDue = 0;
    }
    lastDue = Math.max(lastDue, due);
    line.push({ due: lastDue, show });
    if (line.length === 1) pump();
  }
  /** Conexão nova: nada do que veio pela outra serve de base. */
  function forget() {
    clearTimeout(lineTimer);
    line.length = 0;
    lastDue = 0;
    state = null;
    resyncing = false;
    reader = new TapeReader();
    pacer = freshPacer();
  }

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

  /** O servidor falou da partida. */
  function heard() {
    quietMs = 0;
    if (!warned) return;
    warned = false;
    on.onSilence?.(null);
  }

  /** Tela parada não fica calada: avisa, abre outra conexão e, sem resposta, desiste da partida. */
  function watch() {
    let last = performance.now();
    watchTimer ??= setInterval(() => {
      const now = performance.now();
      // Aba dormindo acorda com um salto no relógio, que não é silêncio do servidor.
      quietMs += Math.min(now - last, 2 * WATCH_MS);
      last = now;
      if (quietMs >= giveUpMs) return fallBack('MATCH_LOST');
      // Conexão que fechou já se sabe que caiu: só espera a volta rápida.
      if (quietMs < (status === 'RECONNECTING' ? CLOSED_MS : stallMs)) return;
      if (status === 'PLAYING') {
        drop();
        lost(true);
      }
      // O fim da partida podia estar na fila da tela.
      if (!watchTimer) return;
      warned = true;
      on.onSilence?.(Math.ceil((giveUpMs - quietMs) / 1000));
    }, WATCH_MS);
  }

  function stop(next: OnlineStatus) {
    clearTimers();
    clearInterval(watchTimer);
    watchTimer = undefined;
    heard();
    searching = false;
    forget();
    drop();
    setStatus(next);
  }

  function fallBack(reason: FallbackReason, arena = nearestCommunity(club.elo, FALLBACK_OPPONENTS)) {
    if (status === 'FALLBACK' || status === 'CLOSED' || status === 'FINISHED') return;
    setSession(null);
    stop('FALLBACK');
    on.onFallback?.({ reason, battles: fallbackBattles(), arena });
  }

  /** A conexão caiu ou nem abriu. */
  function lost(opened: boolean) {
    clearTimeout(connectTimer);
    clearInterval(pingTimer);
    // O fim da partida pode estar na fila: com ele na tela, não há para onde voltar.
    flush();
    if (status === 'FINISHED' || status === 'CLOSED') return;
    if (!session && !searching) return fallBack(opened ? 'CONNECTION_LOST' : 'SERVER_UNREACHABLE');
    // Na partida, quem decide a hora de desistir é watch(). Quem só estava na fila não perde nada: melhor oferecer outra coisa logo.
    const most = watchTimer ? Infinity : session ? maxReconnects : Math.min(QUEUE_RECONNECTS, maxReconnects);
    if (attempts >= most) return fallBack('CONNECTION_LOST');
    setStatus('RECONNECTING');
    const again: ClientMessage = session
      ? { type: 'REJOIN', protocol: PROTOCOL, roomCode: session.roomCode, reconnectToken: session.token, delta: true } : { type: 'JOIN_QUEUE', queueMode: activeQueueMode, ...entry };
    retryTimer = setTimeout(() => connect(again), Math.min(MAX_RECONNECT_DELAY_MS, reconnectDelayMs * 2 ** attempts));
    attempts++;
  }

  function connect(first: ClientMessage) {
    clearTimers();
    drop();
    forget();
    let opened = false;
    let current: Wire;
    try {
      current = polled ? new PollSocket(url) : (new WebSocket(url) as Wire);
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
      heardAt = Date.now();
      // Só conta silêncio depois de uma pergunta sem resposta: aba em segundo plano atrasa o timer e não é queda.
      let askedAt = 0;
      pingTimer = setInterval(() => {
        const waiting = askedAt > heardAt;
        if (waiting && Date.now() - askedAt >= silenceMs) {
          // Trocou de Wi-Fi para 4G: o navegador ainda acha que está conectado.
          drop();
          return lost(true);
        }
        if (!waiting) askedAt = Date.now();
        return send({ type: 'PING' });
      }, pingMs);
    };
    current.onmessage = (event) => {
      if (socket !== current) return;
      heardAt = Date.now();
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (watchTimer && !ANSWERS.has(message.type)) heard();
      receive(message);
    };
    // onerror sempre vem seguido de onclose.
    current.onclose = () => {
      if (socket !== current) return;
      socket = null;
      lost(opened && !current.unheard);
    };
  }

  function receive(message: ServerMessage) {
    switch (message.type) {
      case 'MATCH_STATE': {
        const { tape, ...rest } = message;
        state = rest;
        resyncing = false;
        return advance(tape);
      }
      case 'DELTA':
        if (!state || state.seq !== message.base) return resync();
        state = { ...(message.patch ? applyPatch(state, message.patch) : state), seq: message.seq };
        return advance(message.tape);
      // Resposta a quem jogou: chega na hora, sem esperar a tela.
      case 'QUICK_CALL_ACK': case 'ERROR': return handle(message);
      case 'MATCH_END':
        // O servidor guarda o resultado até saber que ele chegou.
        send({ type: 'LEAVE' });
        return queue(() => handle(message));
      default: return queue(() => handle(message));
    }
  }

  /** Um pedido só: os envios seguintes também não vão encaixar até o estado inteiro chegar. */
  function resync() {
    if (!resyncing) send({ type: 'RESYNC' });
    resyncing = true;
  }

  /** Emenda o pedaço do round que veio junto e marca a hora de mostrar a partida. */
  function advance(tape?: TapePacket) {
    const { match, phase } = state!;
    let due = 0;
    if (tape) {
      const from = tape.from ? tape.at / SAMPLE_RATE : reader.t;
      if (!reader.read(tape, match.units.map((u) => u.side), match.units.map((u) => u.weapon))) return resync();
      if (tape.from) pacer = pacer.fork();
      due = pacer.due(performance.now(), from, reader.t, match.speed);
    }
    // Round que abriu sem o primeiro quadro: espera por ele, em vez de mostrar dez bonecos sem lugar.
    else if (taped && phase === 'LIVE' && reader.round !== match.round) return undefined;
    const now = withTape(state!);
    return queue(() => on.onMatchState?.(now), due);
  }

  /** A partida com o registro do round e o lugar de quem o jogador vê. */
  function withTape(whole: NonNullable<typeof state>): Message<'MATCH_STATE'> {
    const { match } = whole;
    const { log, t, metre, round } = reader;
    if (!log || round !== match.round) return whole;
    const pace = pacer;
    const units = match.units.map((u, i) => {
      const pos = reader.place(i, t);
      return pos ? { ...u, pos } : { ...u, unseen: true };
    });
    return { ...whole, match: { ...match, units, tape: { log, metre, at: (now) => pace.at(now) } } };
  }

  function handle(message: ServerMessage) {
    switch (message.type) {
      case 'QUEUED':
        searching = true;
        setStatus('QUEUED');
        clearTimeout(queueTimer);
        queueTimer = setTimeout(() => fallBack('QUEUE_TIMEOUT'), queueTimeoutMs);
        return on.onQueued?.(message.position);
      case 'QUEUE_TIMEOUT':
        return fallBack('QUEUE_TIMEOUT', message.arena);
      case 'ARENA_OFFER': return on.onArenaOffer?.(message.opponents);
      case 'ROOM_CREATED':
        // Sair do navegador para mandar o código ao amigo derruba a conexão no celular: a chave traz de volta.
        attempts = 0;
        setSession({ roomCode: message.roomCode, token: message.reconnectToken ?? message.token, mode });
        learnMode(message);
        setStatus('WAITING_FRIEND');
        return on.onRoomCreated?.(message.roomCode);
      case 'ROOM_JOINED':
        clearTimeout(queueTimer);
        searching = false;
        taped = (message.protocol ?? 1) >= 2;
        attempts = 0;
        setSession({ roomCode: message.roomCode, token: message.reconnectToken ?? message.token, mode });
        learnMode(message);
        setStatus('PLAYING');
        watch();
        return on.onOpponent?.(message.opponent);
      case 'VETO_STATE': return on.onVeto?.(message);
      case 'FREEZE_START': return on.onFreezeStart?.(message);
      case 'FREEZE_ACK': return on.onFreezeAck?.(message);
      case 'OPPONENT_READY': return on.onOpponentReady?.(message.round);
      case 'QUICK_CALL_ACK': return on.onQuickCallAck?.(message.call, message.round, message.site ?? null);
      case 'TIMEOUT_SCHEDULED': return on.onTimeoutScheduled?.(message);
      case 'TIMEOUT_START': return on.onTimeoutStart?.(message);
      case 'TIMEOUT_END': return on.onTimeoutEnd?.();
      case 'OPPONENT_DISCONNECTED': return on.onOpponentConnection?.(false, message.graceSeconds, message.excused === true);
      case 'OPPONENT_RECONNECTED': return on.onOpponentConnection?.(true, 0, false);
      case 'MATCH_END': {
        setSession(null);
        stop('FINISHED');
        // Amistoso e treino nunca chegam à tela como ranked, mesmo se um servidor antigo mandar pontos neles.
        const r = message.result;
        const friendly = r.friendly === true || mode === 'FRIENDLY';
        const practice = r.practice === true || mode === 'PRACTICE';
        if (!friendly && !practice) return on.onMatchEnd?.(r);
        return on.onMatchEnd?.({ ...r, eloDelta: 0, coins: 0, points: 0, ranked: false, ...(friendly && !practice ? { friendly: true } : { practice: true }) });
      }
      case 'ROOM_CLOSED':
        if (watchTimer) return fallBack('MATCH_ANNULLED');
        setSession(null);
        return stop('CLOSED');
      case 'ERROR':
        // Outra aba assumiu o lugar: esta sai sem brigar por ele, e sem apagar a chave que a outra usa.
        if (message.code === 'REPLACED') {
          session = null;
          stop('CLOSED');
          return on.onError?.(message.code, message.message);
        }
        // A sala sumiu enquanto a conexão estava fora: não há para onde voltar.
        if (status === 'RECONNECTING' && message.code === 'ROOM_NOT_FOUND') return fallBack(watchTimer ? 'MATCH_LOST' : 'CONNECTION_LOST');
        // Entrada recusada: volta ao começo para o jogador tentar outra sala.
        if (status === 'CONNECTING' || (status === 'RECONNECTING' && !session)) stop('IDLE');
        return on.onError?.(message.code, message.message);
      default:
        return undefined;
    }
  }

  function begin(first: ClientMessage, chosen: OnlineMode) {
    // Uma partida por vez.
    if (['CONNECTING', 'QUEUED', 'WAITING_FRIEND', 'PLAYING', 'RECONNECTING'].includes(status)) return;
    mode = chosen;
    attempts = 0;
    setStatus('CONNECTING');
    connect(first);
  }

  return {
    get status() { return status; },
    get session() { return session; },
    get mode() { return mode; },
    joinQueue: (queueMode: UtQueueMode = 'rivals') => { activeQueueMode = queueMode; begin({ type: 'JOIN_QUEUE', queueMode, ...entry }, 'RANKED'); },
    createRoom: () => begin({ type: 'CREATE_ROOM', ...entry }, 'FRIENDLY'),
    playBot: () => begin({ type: 'CREATE_BOT', ...entry }, 'PRACTICE'),
    joinRoom: (roomCode) => begin({ type: 'JOIN_ROOM', roomCode: roomCode.trim().toUpperCase(), ...entry }, 'FRIENDLY'),
    resume: (saved) => {
      if (status !== 'IDLE' && status !== 'CLOSED') return;
      session = saved;
      // Sem o modo guardado, a volta não supõe ranked: o servidor diz ao reenviar ROOM_JOINED.
      mode = saved.mode ?? 'FRIENDLY';
      attempts = 0;
      setStatus('RECONNECTING');
      connect({ type: 'REJOIN', protocol: PROTOCOL, roomCode: saved.roomCode, reconnectToken: saved.token, delta: true });
    },
    banMap: (mapId) => send({ type: 'VETO_BAN', mapId }),
    decideFreeze: (round, buyType, opening) => send({ type: 'FREEZE_DECISION', round, buyType, opening }),
    draftFreeze: (round, buyType, opening) => send({ type: 'FREEZE_DECISION', round, buyType, opening, draft: true }),
    quickCall: (call, wanted) => send({ type: 'QUICK_CALL', call, ...(wanted && { wanted }) }),
    requestTimeout: () => send({ type: 'REQUEST_TIMEOUT' }),
    resumeTimeout: () => send({ type: 'RESUME_TIMEOUT' }),
    leave: () => {
      send({ type: status === 'QUEUED' ? 'LEAVE_QUEUE' : 'LEAVE' });
      setSession(null);
      stop('CLOSED');
    },
    disconnect: () => stop('CLOSED'),
  };
}
