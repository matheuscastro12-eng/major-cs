// Só para os testes do servidor. O relógio dele fica na mão do teste: anda uma batida de cada vez, e só depois que tudo o
// que já foi dito chegou aos dois lados. Máquina cheia demora mais e não muda o resultado.
import { vi } from 'vitest';
import type { TestContext } from 'vitest';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { ClientMessage, OnlineClub, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { createUtState, toOnlineClub } from '../src/v3/engine/ut/utEngine.ts';
import { startUtMatchServer } from './ut-match-server.mjs';
import type { UtServerHealth, UtServerOptions } from './ut-match-server.mjs';

/** Teto de cada teste: só pega o que travou de vez. */
export const LIMIT = 240_000;
/** Relógio do servidor que uma espera aceita antes de desistir. */
const PATIENCE_MS = 5 * 60_000;

export const save = (seed: number, clubName = `Clube ${seed}`) => createUtState({ clubName, clubTag: 'tst', seed });
export const clubOf = (seed: number, extra: Partial<OnlineClub> = {}): OnlineClub => ({ ...toOnlineClub(save(seed))!, ...extra });

// ─── Relógio ─────────────────────────────────────────────────────────────────

const PONG = JSON.stringify({ type: 'PONG' });
/** Conexões que o relógio espera. Uma muda não responde a nada, e por isso fica de fora. */
const open = new Set<TrackedSocket>();
class TrackedSocket extends WebSocket {
  mute = false;
  constructor(url: string | URL) {
    super(url);
    open.add(this);
    this.addEventListener('close', () => open.delete(this));
  }
}

const breathe = () => new Promise<void>((resolve) => { setImmediate(resolve); });

/** Espera a rede com o relógio do servidor parado. */
export async function arrives(test: () => boolean) {
  while (!test()) await breathe();
}

/** O servidor já leu o que esta conexão mandou, e ela já leu a resposta. */
const caughtUp = (socket: TrackedSocket) => new Promise<void>((resolve) => {
  const done = () => {
    socket.removeEventListener('message', hear);
    socket.removeEventListener('close', done);
    resolve();
  };
  const hear = (e: MessageEvent) => { if (e.data === PONG) done(); };
  socket.addEventListener('message', hear);
  socket.addEventListener('close', done);
  socket.send('{"type":"PING"}');
});

/** Nada mais a caminho, em nenhum sentido. */
export async function settle() {
  await breathe();
  await arrives(() => [...open].every((s) => s.readyState === 1));
  await Promise.all([...open].filter((s) => !s.mute).map(caughtUp));
}

/** Adianta o relógio do servidor, parando a cada segundo para todos se ouvirem. */
export async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 1000) {
    vi.advanceTimersByTime(Math.min(1000, left));
    await settle();
  }
}

/** O processo fica este tempo sem rodar: o relógio salta, e nada do servidor corre no meio. */
export function freeze(ms: number) {
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + ms);
}

/** Anda o relógio de batida em batida até acontecer. */
export async function until(test: () => boolean, what: string | (() => string), step = 10) {
  for (const limit = performance.now() + PATIENCE_MS; ;) {
    await settle();
    if (test()) return;
    if (performance.now() > limit) throw new Error(`não aconteceu: ${typeof what === 'string' ? what : what()}`);
    vi.advanceTimersByTime(step);
  }
}

// ─── Servidor e conexões ─────────────────────────────────────────────────────

export async function boot(t: TestContext, options: UtServerOptions = {}) {
  // setTimeout continua de verdade: é dele que a rede precisa. O limite do HTTP parado também, e uma conta longa do teste o estouraria.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance', 'Date'] });
  vi.stubGlobal('WebSocket', TrackedSocket);
  const server = await startUtMatchServer(0, { tickMs: 10, simSpeed: 4000, freezeMs: 20, vetoTurnMs: 20, messageBurst: 1e9, keepAliveMs: LIMIT, now: () => Date.now(), ...options });
  t.onTestFinished(async () => {
    await server.close();
    open.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const http = server.url.replace('ws', 'http');
  const wire = async () => {
    const w = new Wire(server.url);
    await w.open();
    return w;
  };
  /** Derruba a conexão e espera o servidor perceber, com o relógio dele parado. */
  const drop = async (w: Wire) => {
    const { clients } = server.stats();
    w.socket.close();
    await arrives(() => server.stats().clients < clients);
  };
  return { ...server, http, wire, drop, health: async () => (await (await fetch(`${http}/health`)).json()) as UtServerHealth };
}

/** Cliente cru do protocolo: guarda tudo o que chegou e espera por mensagens. */
export class Wire {
  readonly socket: TrackedSocket;
  readonly log: ServerMessage[] = [];

  constructor(url: string) {
    this.socket = new TrackedSocket(url);
    this.socket.onmessage = (e) => {
      // As respostas ao relógio não são da conversa do teste.
      if (this.socket.mute || e.data !== PONG) this.log.push(JSON.parse(String(e.data)) as ServerMessage);
    };
  }

  open() {
    return new Promise<void>((resolve, reject) => {
      this.socket.onopen = () => resolve();
      this.socket.onerror = () => reject(new Error('sem conexão'));
    });
  }

  /** Fala a versão de hoje. Para fingir ser antigo, mande `protocol` na mensagem. */
  send(message: ClientMessage | Record<string, unknown>) {
    this.socket.send(JSON.stringify({ protocol: PROTOCOL, ...message }));
  }

  /** Primeira mensagem do tipo, a partir da posição from, que passa no filtro. */
  async next<T extends ServerMessage['type']>(
    type: T, test: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    let found: ServerMessage | undefined;
    await until(() => {
      found = this.log.slice(from).find((m) => m.type === type && test(m as Extract<ServerMessage, { type: T }>));
      return !!found;
    }, () => `${type}. Últimas: ${this.log.slice(-5).map((m) => m.type).join(', ')}`);
    return found as Extract<ServerMessage, { type: T }>;
  }
}
