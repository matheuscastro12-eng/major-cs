// O PvP ao vivo sem servidor ligado o tempo todo: a sala mora numa linha do Postgres, e quem pergunta adianta o relógio dela.
// Cada pedido traz o que o jogador fez e leva o que aconteceu desde o último. As regras são as da mesma Room do WebSocket.
//
// Dois pedidos ao mesmo tempo: a linha tem versão, e só grava quem leu a última. Quem perdeu a corrida relê e refaz.
// Sem a tabela (scripts/migrations/2026-12-27-ut-online.sql), responde que o online não foi ativado; nunca a cria sozinha.
import { randomInt } from 'node:crypto';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ClientMessage, OnlineClub, OnlineErrorCode, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { PROTOCOL, ROOM_CODE_PATTERN } from '../src/v3/engine/ut/protocol.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import type { VerifiedClub } from '../src/v3/engine/ut/pvp.ts';
import type { OnlineReply, OnlineRequest } from '../src/v3/engine/ut/pollSocket.ts';
import { rateLimitHit } from './rate-limit.ts';
import type { RateSql } from './rate-limit.ts';
import { seatBot } from './ut-bot.ts';
import { canMeet, eloGap, roomCode } from './ut-queue.ts';
import { handleSeat, isSeatMessage, Room, ROOM_DEFAULTS } from './ut-room.ts';
import type { Link, RoomOptions, Seat } from './ut-room.ts';

/** O passo do relógio, o mesmo do servidor de WebSocket: cada um vira um pedaço do round na tela. */
const STEP_MS = 200;
/** Abaixo disto a sala não anda nem grava: os dois jogadores perguntam quase juntos, e uma conta serve aos dois. */
const LEAST_ADVANCE_MS = 300;
/** Sem perguntar por este tempo, caiu. A aba escondida pergunta uma vez por segundo. */
const AWAY_MS = 4000;
/** Quem só leu ainda precisa provar que está lá antes de contar como queda. */
const PROOF_MS = 1500;
/** Sala parada por mais que isto acabou para todo mundo. */
const DEAD_MS = 15 * 60_000;
const QUEUE_TIMEOUT_MS = 45_000;
const QUEUE_AWAY_SEC = 6;
const MAX_ROOMS = 200;
const MAX_TRIES = 6;
const MAX_CACHED = 24;
const MAX_LETTERS = 20;
/** Mensagens na caixa de quem não vem buscar antes de parar de mandar o round. */
const FULL_BOX = 45;
/** Entradas por IP. Operadora de celular põe muita gente atrás do mesmo. */
const ENTRY_RATE = { limit: 60, windowSec: 600 };
const CONN = /^[\w-]{20,64}$/;

/** Correio de um lugar: o que ele ainda não confirmou que recebeu, e até onde o servidor já o ouviu. */
class Mailbox implements Link {
  room: Room | null = null;
  seat: Seat | null = null;
  readonly conn: string;
  seen: number;
  open = true;
  next = 1;
  /** Número do último pedido dele já feito. O mesmo pedido repetido pela rede não vale duas vezes. */
  heard: number;
  out: [number, ServerMessage][] = [];

  constructor(conn: string, seen: number, heard: number) {
    this.conn = conn;
    this.seen = seen;
    this.heard = heard;
  }

  send(message: ServerMessage): void { this.out.push([this.next++, message]); }
  congested(): boolean { return this.out.length > FULL_BOX; }
  stand(): void { this.room = this.seat = null; }
  close(): void { this.open = false; }
}

/** A sala com o correio de cada lugar, e até que hora do banco o relógio dela já andou. */
interface Table { room: Room; clockAt: number; mail: Map<string, Mailbox> }
interface Saved { room: object; clockAt: number; mail: { box: Mailbox; seat: number }[] }

export function packTable({ room, clockAt, mail }: Table): string {
  const boxes = [...mail.values()].map((box) => ({ box: { ...box, room: null, seat: null }, seat: box.seat ? room.seats.indexOf(box.seat) : -1 }));
  return gzipSync(serialize({ room: room.save(), clockAt, mail: boxes }), { level: 4 }).toString('base64');
}
export function unpackTable(state: string, options: RoomOptions): Table {
  const saved = deserialize(gunzipSync(Buffer.from(state, 'base64'))) as Saved;
  const room = Room.restore(saved.room, options);
  const mail = new Map(saved.mail.map(({ box, seat }) => {
    Object.setPrototypeOf(box, Mailbox.prototype);
    if (seat >= 0) {
      Object.assign(box, { room, seat: room.seats[seat] });
      if (box.open) room.seats[seat].client = box;
    }
    return [box.conn, box];
  }));
  return { room, clockAt: saved.clockAt, mail };
}

type Sql = RateSql;
interface Cached { version: number; table: Table }
type Entry = Extract<ClientMessage, { type: 'JOIN_QUEUE' | 'CREATE_ROOM' | 'CREATE_BOT' | 'JOIN_ROOM' }>;
const ENTRIES = new Set(['JOIN_QUEUE', 'CREATE_ROOM', 'CREATE_BOT', 'JOIN_ROOM']);

class Refused extends Error {
  readonly code: OnlineErrorCode;
  constructor(code: OnlineErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
const refuse = (code: OnlineErrorCode, message: string): never => { throw new Refused(code, message); };
const goodbye = (code: OnlineErrorCode, message: string): OnlineReply => ({ heard: 0, out: [[1, { type: 'ERROR', code, message }]], closed: true });
const NO_ROOM = 'Esta partida não existe mais.';

function checkRequest(body: Record<string, unknown> | null): OnlineRequest {
  const { conn, room, ack = 0, send = [], bye, hold = 0 } = body ?? {};
  const letters = Array.isArray(send) && send.length <= MAX_LETTERS
    && send.every((s: unknown) => Array.isArray(s) && Number.isInteger(s[0]) && typeof s[1] === 'object' && s[1] !== null);
  if (typeof conn !== 'string' || !CONN.test(conn) || !letters || !Number.isInteger(ack) || typeof hold !== 'number') return refuse('BAD_MESSAGE', 'Pedido inválido.');
  if (room !== undefined && (typeof room !== 'string' || !ROOM_CODE_PATTERN.test(room))) return refuse('BAD_MESSAGE', 'Pedido inválido.');
  return { conn, room, ack: ack as number, send: send as OnlineRequest['send'], bye: bye === true, hold };
}

const errorCode = (error: unknown) => (error as { code?: string } | null)?.code;

export interface OnlineDeps {
  sql: Sql;
  options?: Partial<RoomOptions>;
  /** Relógio dos testes. Sem ele vale o do banco: instâncias diferentes não têm a mesma hora. */
  clock?: () => number;
}

export function createOnline({ sql, options: overrides, clock }: OnlineDeps) {
  const options = { ...ROOM_DEFAULTS, ...overrides };
  /** Salas já abertas nesta instância: só relê do banco quem mudou em outra. */
  const cache = new Map<string, Cached>();
  /** Um pedido por sala de cada vez dentro da instância; entre instâncias, quem decide é a versão. */
  const lines = new Map<string, Promise<unknown>>();

  function inLine<T>(code: string, job: () => Promise<T>): Promise<T> {
    const turn = (lines.get(code) ?? Promise.resolve()).then(job, job);
    const done = turn.catch(() => {}).finally(() => { if (lines.get(code) === done) lines.delete(code); });
    lines.set(code, done);
    return turn;
  }

  function keep(code: string, entry: Cached): void {
    cache.delete(code);
    cache.set(code, entry);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }

  // ─── Sala ────────────────────────────────────────────────────────────────

  /** Anda o relógio até agora, e nota quem parou de perguntar no meio do caminho. */
  function advance(table: Table, now: number): void {
    const { room, mail } = table;
    if (now - table.clockAt > DEAD_MS) room.close();
    try {
      while (now - table.clockAt >= STEP_MS && !room.closed) {
        table.clockAt += STEP_MS;
        for (const box of mail.values()) if (box.seat && box.open && table.clockAt - box.seen > AWAY_MS) hangUp(box);
        if (!room.closed) room.update(STEP_MS);
      }
    } catch (error) {
      // Sala com defeito fecha sozinha, e ninguém perde por isso.
      console.error(`[ut-online] sala ${room.code}`, error);
      room.close();
    }
    if (room.closed) table.clockAt = now;
  }

  function hangUp(box: Mailbox): void {
    const { room, seat } = box;
    box.open = false;
    box.out = [];
    if (room && seat) room.disconnect(seat);
  }

  /** Lê a sala, deixa `act` mexer nela e grava. Se outra instância gravou antes, tudo recomeça da versão nova. */
  const withRoom = <T>(code: string, act: (table: Table, now: number) => { save: boolean; value: T }): Promise<T> => inLine(code, async () => {
    for (let tries = 0; tries < MAX_TRIES; tries++) {
      const known = cache.get(code);
      const [row] = await sql`
        SELECT version, CASE WHEN version = ${known?.version ?? -1} THEN NULL ELSE state END AS state,
               (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now
          FROM rtm_ult_rooms WHERE code = ${code}`;
      if (!row) {
        cache.delete(code);
        return refuse('ROOM_NOT_FOUND', NO_ROOM);
      }
      const version = Number(row.version);
      const table = row.state === null ? known!.table : unpackTable(String(row.state), options);
      // O que está na memória só vale depois de gravado.
      cache.delete(code);
      const { save, value } = act(table, clock?.() ?? Number(row.now));
      if (!save) {
        keep(code, { version, table });
        return value;
      }
      const saved = await sql`
        UPDATE rtm_ult_rooms SET state = ${packTable(table)}, version = version + 1, updated_at = now()
         WHERE code = ${code} AND version = ${version} RETURNING version`;
      if (saved.length) {
        keep(code, { version: version + 1, table });
        return value;
      }
    }
    return refuse('SERVER_FULL', 'O servidor está ocupado. Tente de novo em instantes.');
  });

  const reply = (box: Mailbox, code: string): OnlineReply => ({ heard: box.heard, room: code, out: [...box.out], ...(box.seat ? {} : { closed: true }) });

  function obey(box: Mailbox, send: OnlineRequest['send']): void {
    for (const [n, message] of send) {
      if (n <= box.heard) continue;
      box.heard = n;
      const { room, seat } = box, { type } = message as { type?: unknown };
      if (!room || !seat) return;
      if (type === 'PING') box.send({ type: 'PONG' });
      else {
        const refusal = isSeatMessage(type) ? handleSeat(room, seat, message as Parameters<typeof handleSeat>[2]) : (['BAD_MESSAGE', 'Mensagem desconhecida.'] as const);
        if (refusal) box.send({ type: 'ERROR', code: refusal[0], message: refusal[1] });
      }
    }
  }

  const visit = (code: string, request: OnlineRequest): Promise<OnlineReply> => withRoom(code, (table, now) => {
    const box = table.mail.get(request.conn);
    if (!box) return refuse('REPLACED', 'Esta partida foi aberta em outra aba.');
    box.out = box.out.filter(([n]) => n > request.ack);
    const fresh = request.send.some(([n]) => n > box.heard);
    const due = now - table.clockAt >= LEAST_ADVANCE_MS && !table.room.closed;
    if (!due && !fresh && !request.bye && box.open && now - box.seen < PROOF_MS) return { save: false, value: reply(box, code) };
    advance(table, now);
    box.seen = now;
    // A sala acabou enquanto esta conexão estava fora: não há lugar para onde voltar.
    if (table.room.closed && !box.open) box.seat = null;
    // Ficou quieto demais e voltou sem trocar de conexão: senta de novo e recebe tudo do começo.
    if (!box.open && box.seat && !request.bye) {
      box.open = true;
      box.seat.client = null;
      table.room.rejoin(box.seat, box, box.seat.delta);
    }
    obey(box, request.send);
    if (request.bye && box.open && box.seat) hangUp(box);
    return { save: true, value: reply(box, code) };
  });

  // ─── Entrada ─────────────────────────────────────────────────────────────

  function sit(table: Table, conn: string, now: number, heard: number, club: VerifiedClub, delta: boolean): Mailbox {
    const box = new Mailbox(conn, now, heard);
    table.mail.set(conn, box);
    table.room.addSeat(box, club, delta);
    return box;
  }

  /** Abre uma sala nova com quem `fill` sentar nela. */
  async function open(fill: (table: Table, now: number) => void): Promise<string> {
    const [{ now, rooms }] = await sql`
      WITH old AS (DELETE FROM rtm_ult_rooms WHERE updated_at < now() - interval '15 minutes' RETURNING 1)
      SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now,
             (SELECT count(*) FROM rtm_ult_rooms WHERE updated_at > now() - interval '1 minute')::int AS rooms`;
    if (Number(rooms) >= MAX_ROOMS) refuse('SERVER_FULL', 'Servidor cheio. Tente de novo em instantes.');
    for (;;) {
      const code = roomCode(randomInt), at = clock?.() ?? Number(now);
      const table: Table = { room: new Room(code, options), clockAt: at, mail: new Map() };
      fill(table, at);
      const made = await sql`INSERT INTO rtm_ult_rooms (code, state) VALUES (${code}, ${packTable(table)}) ON CONFLICT DO NOTHING RETURNING version`;
      if (!made.length) continue;
      keep(code, { version: Number(made[0].version), table });
      return code;
    }
  }

  async function enter(message: Entry, n: number, request: OnlineRequest, ip: string): Promise<OnlineReply> {
    if (message.protocol !== PROTOCOL) refuse('OUTDATED', 'Esta versão do jogo é antiga. Recarregue a página para jogar online.');
    const club = verifyOnlineClub(message.club);
    if (!club) return refuse('BAD_SQUAD', 'Quinteto inválido: são cinco cartas de jogadores diferentes.');
    const rate = await rateLimitHit(sql, [{ key: `ut-online:ip:${ip}`, ...ENTRY_RATE }]);
    if (rate.limited) refuse('RATE_LIMIT', 'Muitas entradas seguidas. Espere um minuto.');
    const { conn } = request, delta = message.delta === true;
    if (message.type === 'JOIN_QUEUE') return joinQueue(club, delta, n, conn);
    if (message.type === 'JOIN_ROOM') {
      const code = String(message.roomCode ?? '').toUpperCase();
      if (!ROOM_CODE_PATTERN.test(code)) refuse('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
      return withRoom(code, (table, now) => {
        advance(table, now);
        if (table.room.closed) refuse('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
        if (table.room.phase !== 'LOBBY' || table.room.seats.length !== 1) refuse('ROOM_FULL', 'Esta sala já está completa.');
        // Quem espera alguém pelo código abriu um amistoso, mesmo que a sala tenha sido gravada antes desta regra.
        table.room.friendly = true;
        const box = sit(table, conn, now, n, club, delta);
        table.room.start();
        return { save: true, value: reply(box, code) };
      });
    }
    const code = await open((table, now) => {
      // Sala por código é amistoso: não vale pontos ranked. O treino já não vale, por ser contra a máquina.
      if (message.type === 'CREATE_ROOM') table.room.friendly = true;
      const box = sit(table, conn, now, n, club, delta);
      if (message.type === 'CREATE_BOT') {
        seatBot(table.room);
        table.room.start();
      } else box.send(table.room.createdMessage(box.seat!));
    });
    return visit(code, { ...request, send: [] });
  }

  /** Aba recarregada ou rede nova: a chave devolve o lugar, e a conexão antiga perde a vez. */
  const comeBack = (message: Extract<ClientMessage, { type: 'REJOIN' }>, n: number, { conn }: OnlineRequest): Promise<OnlineReply> => {
    const { roomCode: code, delta, protocol } = message, key = 'reconnectToken' in message ? message.reconnectToken : message.token;
    if (protocol !== PROTOCOL) refuse('OUTDATED', 'Esta versão do jogo é antiga. Recarregue a página para jogar online.');
    if (typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) refuse('ROOM_NOT_FOUND', NO_ROOM);
    return withRoom(code, (table, now) => {
      const seat = typeof key === 'string' ? table.room.seats.find((s) => s.token === key && !s.bot) : undefined;
      if (!seat) return refuse('ROOM_NOT_FOUND', NO_ROOM);
      advance(table, now);
      if (table.room.closed) refuse('ROOM_NOT_FOUND', NO_ROOM);
      for (const [id, old] of table.mail) if (old.seat === seat && id !== conn) table.mail.delete(id);
      const box = new Mailbox(conn, now, n);
      table.mail.set(conn, box);
      table.room.rejoin(seat, box, delta === true);
      return { save: true, value: reply(box, code) };
    });
  };

  // ─── Fila ────────────────────────────────────────────────────────────────

  async function joinQueue({ profile, squad, coachId }: VerifiedClub, delta: boolean, heard: number, conn: string): Promise<OnlineReply> {
    const { clubName, clubTag, elo, division } = profile;
    const club: OnlineClub = { clubName, clubTag, elo, division, squad: squad.map((c) => c.id), ...(coachId && { coachId }) };
    await sql`
      WITH old AS (DELETE FROM rtm_ult_queue WHERE seen < now() - interval '2 minutes' RETURNING 1)
      INSERT INTO rtm_ult_queue (conn, club, elo, delta, heard) VALUES (${conn}, ${JSON.stringify(club)}, ${elo}, ${delta}, ${heard})
      ON CONFLICT (conn) DO UPDATE SET club = EXCLUDED.club, elo = EXCLUDED.elo, heard = EXCLUDED.heard, since = now(), seen = now(), room_code = NULL`;
    return { heard, out: [[1, { type: 'QUEUED', position: 1 }]] };
  }

  /** Quem está na fila pergunta, e é a pergunta que procura o par. */
  async function wait(request: OnlineRequest): Promise<OnlineReply> {
    const { conn } = request;
    if (request.bye || request.send.some(([, m]) => m.type === 'LEAVE_QUEUE')) {
      await sql`DELETE FROM rtm_ult_queue WHERE conn = ${conn}`;
      return { heard: request.send.at(-1)?.[0] ?? 0, out: [[2, { type: 'QUEUE_LEFT' }]], closed: true };
    }
    const heard = request.send.at(-1)?.[0] ?? 0;
    const [me] = await sql`
      UPDATE rtm_ult_queue SET seen = now() WHERE conn = ${conn}
      RETURNING club, delta, heard, room_code, (extract(epoch FROM now() - since) * 1000)::float8 AS waited`;
    if (!me) return { heard, out: [], closed: true };
    if (me.room_code) return visit(String(me.room_code), { ...request, send: [], ack: 0 });
    if (Number(me.waited) >= QUEUE_TIMEOUT_MS) {
      await sql`DELETE FROM rtm_ult_queue WHERE conn = ${conn} AND room_code IS NULL`;
      return { heard, out: [[2, { type: 'QUEUE_TIMEOUT' }]], closed: true };
    }
    const others = await sql`
      SELECT conn, club, delta, heard, (extract(epoch FROM now() - since) * 1000)::float8 AS waited FROM rtm_ult_queue
       WHERE conn <> ${conn} AND room_code IS NULL AND seen > now() - make_interval(secs => ${QUEUE_AWAY_SEC})
       ORDER BY since LIMIT 60`;
    const read = (row: Record<string, unknown>) => ({
      conn: String(row.conn), delta: row.delta === true, heard: Number(row.heard), waited: Number(row.waited),
      club: verifyOnlineClub(typeof row.club === 'string' ? JSON.parse(row.club) : row.club)!,
    });
    const mine = read({ ...me, conn });
    const [rival] = others.map(read).filter((q) => q.club && canMeet(mine.club.profile, q.club.profile, Math.max(mine.waited, q.waited)))
      .sort((a, b) => eloGap(mine.club.profile, a.club.profile) - eloGap(mine.club.profile, b.club.profile));
    if (!rival) return { heard, out: [] };
    // A sala nasce antes de alguém ser levado a ela. Se um dos dois já foi pareado por outro pedido, ela não serve para nada.
    const code = await open((table, now) => {
      // A fila é a única ranked.
      table.room.friendly = false;
      // O correio da sala continua a contagem de quem já ouviu a fila.
      for (const q of [mine, rival]) sit(table, q.conn, now, q.heard, q.club, q.delta).next = 10;
      table.room.start();
    });
    const pair = [conn, rival.conn];
    const taken = await sql`
      WITH pair AS (SELECT conn FROM rtm_ult_queue WHERE conn = ANY(${pair}::text[]) AND room_code IS NULL ORDER BY conn FOR UPDATE)
      UPDATE rtm_ult_queue SET room_code = ${code} WHERE conn IN (SELECT conn FROM pair) AND (SELECT count(*) FROM pair) = 2 RETURNING conn`;
    if (taken.length === 2) return visit(code, { ...request, send: [], ack: 0 });
    cache.delete(code);
    await sql`DELETE FROM rtm_ult_rooms WHERE code = ${code}`;
    return { heard, out: [] };
  }

  /** Um pedido de um jogador. Recusas viram mensagem; só o que é defeito nosso vira exceção. */
  async function ask(body: Record<string, unknown> | null, ip: string): Promise<{ status: number; reply: OnlineReply }> {
    try {
      const request = checkRequest(body);
      const [n, first] = request.send[0] ?? [0, null];
      // Aba escondida: o navegador segura os timers dela, e quem marca o passo é a demora da resposta.
      if (request.hold) await new Promise((resolve) => { setTimeout(resolve, Math.min(1000, Math.max(0, request.hold!))); });
      if (request.room) return { status: 200, reply: await visit(request.room, request) };
      if (first?.type === 'REJOIN') return { status: 200, reply: await comeBack(first, n, request) };
      if (first && ENTRIES.has(first.type)) return { status: 200, reply: await enter(first as Entry, n, request, ip) };
      return { status: 200, reply: await wait(request) };
    } catch (error) {
      if (error instanceof Refused) return { status: 200, reply: goodbye(error.code, error.message) };
      if (errorCode(error) === '42P01') return { status: 503, reply: goodbye('ONLINE_OFF', 'O online ainda não foi ativado neste servidor.') };
      throw error;
    }
  }
  return { ask };
}
