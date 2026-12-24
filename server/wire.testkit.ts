// Só para os testes do servidor.
import type { TestContext } from 'vitest';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { ClientMessage, OnlineClub, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { createUtState, toOnlineClub } from '../src/v3/engine/ut/utEngine.ts';
import { startUtMatchServer } from './ut-match-server.mjs';
import type { UtServerHealth, UtServerOptions } from './ut-match-server.mjs';

export const save = (seed: number, clubName = `Clube ${seed}`) => createUtState({ clubName, clubTag: 'tst', seed });
export const clubOf = (seed: number, extra: Partial<OnlineClub> = {}): OnlineClub => ({ ...toOnlineClub(save(seed))!, ...extra });
export const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function until(test: () => boolean, what: string) {
  for (const limit = Date.now() + 15_000; !test();) {
    if (Date.now() > limit) throw new Error(`não aconteceu: ${what}`);
    await sleep(5);
  }
}

/** A limpeza sai do contexto do teste: em describe.concurrent, o onTestFinished global cai em quem estiver rodando e fecha o servidor alheio. */
export async function boot(t: TestContext, options: UtServerOptions = {}) {
  const server = await startUtMatchServer(0, { tickMs: 10, simSpeed: 4000, freezeMs: 20, vetoTurnMs: 20, ...options });
  t.onTestFinished(() => server.close());
  const http = server.url.replace('ws', 'http');
  const wire = async () => {
    const w = new Wire(server.url);
    await w.open();
    return w;
  };
  return { ...server, http, wire, health: async () => (await (await fetch(`${http}/health`)).json()) as UtServerHealth };
}

/** Cliente cru do protocolo: guarda tudo o que chegou e espera por mensagens. */
export class Wire {
  readonly socket: WebSocket;
  readonly log: ServerMessage[] = [];
  private waiters: (() => void)[] = [];
  private heardAt = 0;

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.onmessage = (e) => {
      this.heardAt = Date.now();
      this.log.push(JSON.parse(String(e.data)) as ServerMessage);
      for (const wake of this.waiters.splice(0)) wake();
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

  /**
   * Primeira mensagem do tipo, a partir da posição from, que passa no filtro. Desiste com 8 s de servidor calado: uma
   * partida inteira pode passar disso em máquina carregada, e o limite do próprio teste cobre o resto.
   */
  async next<T extends ServerMessage['type']>(
    type: T, test: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const start = Date.now();
    for (;;) {
      const found = this.log.slice(from).find((m) => m.type === type && test(m as Extract<ServerMessage, { type: T }>));
      if (found) return found as Extract<ServerMessage, { type: T }>;
      if (Date.now() - Math.max(start, this.heardAt) > 8000) throw new Error(`${type} não chegou. Últimas: ${this.log.slice(-5).map((m) => m.type).join(', ')}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 250);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }
}
