// Só para os testes do servidor.
import type { ClientMessage, ServerMessage } from '../src/v3/engine/ut/protocol.ts';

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

  send(message: ClientMessage | Record<string, unknown>) {
    this.socket.send(JSON.stringify(message));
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
