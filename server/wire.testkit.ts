// Só para os testes do servidor.
import type { ClientMessage, ServerMessage } from '../src/v3/engine/ut/protocol.ts';

/** Cliente cru do protocolo: guarda tudo o que chegou e espera por mensagens. */
export class Wire {
  readonly socket: WebSocket;
  readonly log: ServerMessage[] = [];
  private waiters: (() => void)[] = [];

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.onmessage = (e) => {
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

  send(message: ClientMessage | Record<string, unknown>) {
    this.socket.send(JSON.stringify(message));
  }

  /** Primeira mensagem do tipo, a partir da posição from, que passa no filtro. */
  async next<T extends ServerMessage['type']>(
    type: T, test: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const limit = Date.now() + 8000;
    for (;;) {
      const found = this.log.slice(from).find((m) => m.type === type && test(m as Extract<ServerMessage, { type: T }>));
      if (found) return found as Extract<ServerMessage, { type: T }>;
      if (Date.now() > limit) throw new Error(`${type} não chegou. Últimas: ${this.log.slice(-5).map((m) => m.type).join(', ')}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 250);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }
}
