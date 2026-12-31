// O PvP por HTTP com a cara de um WebSocket: o cliente da partida não sabe por onde fala. Pergunta várias vezes por segundo
// com o round rolando e devagar no resto; o que o jogador faz sai na hora, sem esperar a próxima pergunta.
import type { ClientMessage, ServerMessage } from './protocol.ts';

/** O que vai em cada pergunta. Os números deixam a rede repetir sem que nada valha duas vezes. */
export interface OnlineRequest {
  /** Sorteada por conexão: quem a tem fala pelo lugar. */
  conn: string;
  room?: string;
  /** Número da última mensagem recebida. */
  ack: number;
  send: [number, ClientMessage][];
  /** A página está fechando: o rival não precisa esperar para saber. */
  bye?: boolean;
  /** Quanto o servidor segura a resposta, em ms. */
  hold?: number;
}
export interface OnlineReply {
  /** Número do último pedido já feito. */
  heard: number;
  room?: string;
  out: [number, ServerMessage][];
  closed?: true;
  /** Intervalo sugerido pelo servidor (ms) para o próximo poll conforme a fase da partida. */
  pollMs?: number;
}

/** O pedaço de WebSocket que o cliente usa. */
export interface Wire {
  readonly readyState: number;
  /** Abriu sem falar com ninguém: por HTTP só a primeira resposta diz que o servidor existe. */
  readonly unheard?: boolean;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

/** De quanto em quanto tempo perguntar, em ms. */
export const LIVE_MS = 450;
export const CALM_MS = 950;
export const LOBBY_MS = 1100;
const HIDDEN_MS = 900;
const HIDDEN_QUEUE_MS = 2200;
/** Pergunta sem resposta por este tempo volta a ser feita; com a rede fora por GIVE_UP_MS, a conexão caiu. */
const ASK_TIMEOUT_MS = 6000;
const FIRST_TIMEOUT_MS = 15_000;
const RETRY_MS = 400;
const GIVE_UP_MS = 4000;

export class PollSocket implements Wire {
  readyState = 0;
  onopen: Wire['onopen'] = null;
  onmessage: Wire['onmessage'] = null;
  onclose: Wire['onclose'] = null;
  private readonly url: string;
  private readonly conn = crypto.randomUUID();
  private room: string | undefined;
  private ack = 0;
  private count = 0;
  private waiting: [number, ClientMessage][] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private asking = false;
  private first = true;
  private pace = LOBBY_MS;
  private failingSince = 0;
  private readonly leaving = () => this.bye();

  constructor(url: string) {
    this.url = url;
    globalThis.addEventListener?.('pagehide', this.leaving);
    this.timer = setTimeout(() => {
      this.readyState = 1;
      this.onopen?.({});
    });
  }

  get unheard(): boolean { return this.first; }

  send(data: string): void {
    if (this.readyState !== 1) return;
    const message = JSON.parse(data) as ClientMessage;
    // O sinal de vida é a própria pergunta.
    if (message.type === 'PING') return void setTimeout(() => this.tell({ type: 'PONG' }));
    this.waiting.push([++this.count, message]);
    if (!this.asking) this.soon(0);
  }

  close(): void {
    if (this.readyState === 3) return;
    this.bye();
    this.finish();
  }

  /** Sai sem esperar resposta. O que ficou por mandar vai junto: desistir da partida é uma dessas mensagens. */
  private bye(): void {
    if (this.readyState !== 1 || this.first) return;
    const body = JSON.stringify(this.request({ bye: true }));
    void fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  }

  private request(more: Partial<OnlineRequest> = {}): OnlineRequest {
    return { conn: this.conn, room: this.room, ack: this.ack, send: this.waiting.slice(0, 20), ...more };
  }

  private finish(): void {
    this.readyState = 3;
    clearTimeout(this.timer);
    globalThis.removeEventListener?.('pagehide', this.leaving);
  }

  private tell(message: ServerMessage): void {
    if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(message) });
  }

  private soon(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.poll(), ms);
  }

  private drop(): void {
    if (this.readyState === 3) return;
    this.finish();
    this.onclose?.({});
  }

  private async poll(): Promise<void> {
    if (this.readyState !== 1 || this.asking) return;
    this.asking = true;
    const startedAt = performance.now();
    const hidden = globalThis.document?.visibilityState === 'hidden' && this.room && !this.waiting.length;
    let reply: OnlineReply | null = null;
    try {
      const response = await fetch(this.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(this.request(hidden ? { hold: HIDDEN_MS } : {})),
        signal: AbortSignal.timeout(this.first ? FIRST_TIMEOUT_MS : ASK_TIMEOUT_MS),
      });
      const body = (await response.json()) as OnlineReply;
      // 503 com mensagem é resposta: o online não foi ligado naquele servidor.
      if (Array.isArray(body?.out)) reply = body;
    } catch {
      // Sem rede, ou uma página de erro no lugar da resposta.
    }
    this.asking = false;
    if (this.readyState !== 1) return;
    if (!reply) {
      this.failingSince ||= startedAt;
      // A entrada não se repete sozinha: abriria outra sala.
      if (this.first || performance.now() - this.failingSince >= GIVE_UP_MS) return this.drop();
      return this.soon(RETRY_MS);
    }
    this.failingSince = 0;
    this.first = false;
    this.room = reply.room ?? this.room;
    if (typeof reply.pollMs === 'number' && Number.isFinite(reply.pollMs)) {
      this.pace = Math.max(400, Math.min(2000, Math.round(reply.pollMs)));
    }
    this.waiting = this.waiting.filter(([n]) => n > reply.heard);
    for (const [n, message] of reply.out) {
      // No aviso de saída a numeração não importa: a conexão acaba ali.
      if (n <= this.ack && !reply.closed) continue;
      this.ack = Math.max(this.ack, n);
      this.listen(message);
      this.tell(message);
    }
    if (this.readyState !== 1) return;
    if (reply.closed) return this.drop();
    const hiddenQueue = globalThis.document?.visibilityState === 'hidden' && !this.room && !this.waiting.length;
    const waitMs = hidden || this.waiting.length ? 0 : Math.max(0, (hiddenQueue ? HIDDEN_QUEUE_MS : this.pace) - (performance.now() - startedAt));
    this.soon(waitMs);
  }

  /** A fase da partida dita o ritmo das perguntas. */
  private listen(message: ServerMessage): void {
    const phase = message.type === 'MATCH_STATE' ? message.phase : message.type === 'DELTA' ? message.patch?.s?.phase : undefined;
    if (phase) this.pace = phase === 'LIVE' ? LIVE_MS : CALM_MS;
    else if (message.type === 'QUEUED' || message.type === 'VETO_STATE') this.pace = CALM_MS;
  }
}
