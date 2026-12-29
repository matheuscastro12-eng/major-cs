// O PvP ao vivo sem servidor ligado o tempo todo: a sala mora numa linha do Postgres, e quem pergunta adianta o relógio dela.
// Cada pedido traz o que o jogador fez e leva o que aconteceu desde o último. As regras são as da mesma Room do WebSocket.
//
// Dois pedidos ao mesmo tempo: a linha tem versão, e só grava quem leu a última. Quem perdeu a corrida relê e refaz.
// Sem a tabela (scripts/migrations/2026-12-27-ut-online.sql), responde que o online não foi ativado; nunca a cria sozinha.
import { randomInt } from 'node:crypto';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ClientMessage, OnlineClub, OnlineErrorCode, OnlinePhase, ServerMessage, UtQueueMode } from '../src/v3/engine/ut/protocol.ts';
import { PROTOCOL, ROOM_CODE_PATTERN } from '../src/v3/engine/ut/protocol.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import type { VerifiedClub } from '../src/v3/engine/ut/pvp.ts';
import type { OnlineReply, OnlineRequest } from '../src/v3/engine/ut/pollSocket.ts';
import { rateLimitHit } from './rate-limit.ts';
import type { RateSql } from './rate-limit.ts';
import { seatBot } from './ut-bot.ts';
import { recordOnlineMatchResult, resolveOnlineClub } from './ut-club.ts';
import type { UtOnlineMatchMode } from './ut-club.ts';
import { canMeet, canMeetDraft, canMeetWeekend, eloGap, roomCode } from './ut-queue.ts';
import { handleSeat, isSeatMessage, Room, ROOM_DEFAULTS } from './ut-room.ts';
import type { Link, RoomOptions, Seat } from './ut-room.ts';

/** O passo do relógio, o mesmo do servidor de WebSocket: cada um vira um pedaço do round na tela. */
const STEP_MS = 200;
/** Abaixo disto a sala não anda nem grava durante o round ao vivo. */
const LIVE_ADVANCE_MS = 350;
/** Em freeze/veto/pause o relógio só muda de segundo em segundo: evita reescrever Postgres 3x/s sem necessidade. */
const CALM_ADVANCE_MS = 900;
/** Sem perguntar por este tempo, caiu. A aba escondida pergunta uma vez por segundo. */
const AWAY_MS = 4000;
/** Quem só leu ainda precisa provar que está lá antes de contar como queda. */
const PROOF_MS = 1800;
/** Sala parada por mais que isto acabou para todo mundo. */
const DEAD_MS = 15 * 60_000;
const QUEUE_TIMEOUT_MS = 45_000;
const QUEUE_AWAY_SEC = 6;
const QUEUE_SEEN_REFRESH_MS = 2000;
/** Limpeza periódica de salas expiradas e fila ociosa (no máximo 1x a cada 30s por instância). */
const CLEANUP_EVERY_MS = 30_000;
const MAX_ROOMS = 200;
const MAX_TRIES = 6;
const MAX_CACHED = 24;
const MAX_LETTERS = 20;
/** Mensagens na caixa de quem não vem buscar antes de parar de mandar o round. */
const FULL_BOX = 45;
/** Entradas por IP. Operadora de celular põe muita gente atrás do mesmo. */
const ENTRY_RATE = { limit: 60, windowSec: 600 };
const CONN = /^[\w-]{20,64}$/;
const QUEUE_MODES = new Set<UtQueueMode>(['rivals', 'weekend', 'draft']);

/** Intervalo sugerido para o cliente conforme a fase da partida (reduz req/s no Neon fora do LIVE). */
function pollHintFor(phase: OnlinePhase): number {
  if (phase === 'LIVE') return 450;
  if (phase === 'FREEZE' || phase === 'VETO' || phase === 'TIMEOUT') return 950;
  if (phase === 'LOBBY') return 1100;
  return 1500;
}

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

/** Envelope gravado em rtm_ult_queue.club para preservar fila, e-mail autenticado, forma e cartas EVO verificadas. */
interface QueuedEnvelope extends OnlineClub {
  queueMode?: UtQueueMode;
  accountEmail?: string | null;
  matchForm?: number;
  verifiedClub?: VerifiedClub;
}

export function packTable({ room, clockAt, mail }: Table): string {
  const boxes = [...mail.values()].map((box) => ({ box: { ...box, room: null, seat: null }, seat: box.seat ? room.seats.indexOf(box.seat) : -1 }));
  return gzipSync(serialize({ room: room.save(), clockAt, mail: boxes }), { level: 4 }).toString('base64');
}
export function unpackTable(state: string, options: RoomOptions): Table {
  const saved = deserialize(gunzipSync(Buffer.from(state, 'base64'))) as Saved;
  const room = Room.restore(saved.room, options);
  const mail = new Map<string, Mailbox>();
  for (const { box: raw, seat: index } of saved.mail) {
    const box = Object.setPrototypeOf(raw, Mailbox.prototype) as Mailbox;
    const seat = room.seats[index] ?? null;
    box.room = seat ? room : null;
    box.seat = seat;
    if (seat && box.open) seat.client = box;
    mail.set(box.conn, box);
  }
  return { room, clockAt: saved.clockAt, mail };
}

class Refused extends Error {
  readonly code: OnlineErrorCode;
  constructor(code: OnlineErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
const refuse = (code: OnlineErrorCode, message: string): never => { throw new Refused(code, message); };
const goodbye = (code: OnlineErrorCode, message: string): OnlineReply => ({ heard: 0, out: [[1, { type: 'ERROR', code, message }]], closed: true });
const errorCode = (e: unknown): string => String((e as { code?: string; cause?: { code?: string } })?.code
  ?? (e as { cause?: { code?: string } })?.cause?.code ?? '');
const NO_ROOM = 'Esta partida não existe mais.';

const ENTRIES = new Set<ClientMessage['type']>(['CREATE_ROOM', 'CREATE_BOT', 'JOIN_ROOM', 'JOIN_QUEUE']);
type Entry = Extract<ClientMessage, { type: 'CREATE_ROOM' | 'CREATE_BOT' | 'JOIN_ROOM' | 'JOIN_QUEUE' }>;

function checkRequest(body: Record<string, unknown> | null): OnlineRequest {
  if (!body) refuse('BAD_MESSAGE', 'Mensagem inválida.');
  const { conn, room, ack, send, bye, hold } = body!;
  if (typeof conn !== 'string' || !CONN.test(conn)) return refuse('BAD_MESSAGE', 'Conexão inválida.');
  if (room !== undefined && (typeof room !== 'string' || !ROOM_CODE_PATTERN.test(room))) return refuse('BAD_MESSAGE', 'Mensagem inválida.');
  if (!Number.isSafeInteger(ack) || (ack as number) < 0) refuse('BAD_MESSAGE', 'Mensagem inválida.');
  if (!Array.isArray(send) || send.length > MAX_LETTERS) return refuse('BAD_MESSAGE', 'Mensagem inválida.');
  for (const item of send) {
    if (!Array.isArray(item) || item.length !== 2 || !Number.isSafeInteger(item[0]) || item[0] <= 0 || !item[1] || typeof item[1] !== 'object') {
      refuse('BAD_MESSAGE', 'Mensagem inválida.');
    }
  }
  return {
    conn, room, ack: ack as number, send: send as [number, ClientMessage][],
    ...(bye === true && { bye: true }), ...(typeof hold === 'number' && Number.isFinite(hold) && { hold }),
  };
}

function parseQueueMode(raw: unknown): UtQueueMode {
  return typeof raw === 'string' && QUEUE_MODES.has(raw as UtQueueMode) ? (raw as UtQueueMode) : 'rivals';
}

export interface CreateOnlineOptions {
  sql: RateSql;
  options?: Partial<RoomOptions>;
  /** Só para testes: substitui o relógio do banco. */
  clock?: () => number;
  /** Só para testes: permite pular a checagem de janela sexta–domingo na Weekend Major. */
  enforceWeekendWindow?: boolean;
  /** Em produção (api/ut-online.ts), exige conta autenticada + clube autoritativo nas filas ranqueadas. */
  requireAuthForRanked?: boolean;
  /** Teto de salas abertas ao mesmo tempo. */
  maxRooms?: number;
  /** Servidor ligado o tempo todo (scripts/ut-online-server.ts): salas e fila moram neste processo, e o banco só vê conta e resultado. */
  memory?: OnlineMemory;
}

/** Como este processo divide as salas com os outros. Sozinho, não precisa de nada. */
export interface OnlineMemory {
  /** A sala deste código é daqui? */
  owns?: (code: string) => boolean;
  /** Entrega uma sala pareada aqui ao processo que é dono do código. */
  hand?: (code: string, state: string) => Promise<void>;
}
/** Um lugar na fila guardada na memória. */
interface Waiting { conn: string; club: VerifiedClub; delta: boolean; heard: number; queueMode: UtQueueMode; email: string | null; matchForm: number; since: number; seen: number; room: string | null; pairing?: boolean }
/** Sala encerrada continua respondendo por este tempo a quem ainda não leu o fim. */
const CLOSED_KEPT_MS = 60_000;

export function createOnline({ sql, options: custom, clock, enforceWeekendWindow = true, requireAuthForRanked = false, maxRooms = MAX_ROOMS, memory }: CreateOnlineOptions) {
  const options: RoomOptions = { ...ROOM_DEFAULTS, ...custom };
  /** Uma instância quente não desempacota a mesma sala duas vezes quando a versão não mudou. */
  const cache = new Map<string, { version: number; table: Table }>();
  /** Pedidos para a mesma sala nesta instância esperam em fila, para não brigarem no banco. */
  const busy = new Map<string, Promise<unknown>>();
  const shelf = new Map<string, Table>();
  const line = new Map<string, Waiting>();
  const time = (): number => clock?.() ?? Date.now();
  let lastRoomCleanupAt = 0;
  let lastQueueCleanupAt = 0;

  const keep = (code: string, entry: { version: number; table: Table }) => {
    cache.delete(code);
    cache.set(code, entry);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  };
  function inLine<T>(key: string, work: () => Promise<T>): Promise<T> {
    const next = (busy.get(key) ?? Promise.resolve()).then(work, work);
    const done = next.then(() => { if (busy.get(key) === done) busy.delete(key); }, () => { if (busy.get(key) === done) busy.delete(key); });
    busy.set(key, done);
    return next;
  }

  /** Adianta a sala até now em passos de STEP_MS, e marca como caída quem parou de perguntar. */
  function advance(table: Table, now: number): void {
    const { room } = table;
    if (room.closed) return;
    if (now - table.clockAt > DEAD_MS) {
      room.close();
      table.clockAt = now;
      return;
    }
    while (table.clockAt + STEP_MS <= now && !room.closed) {
      table.clockAt += STEP_MS;
      for (const box of table.mail.values()) if (box.open && table.clockAt - box.seen >= AWAY_MS) hangUp(box);
      room.update(STEP_MS);
    }
    if (room.closed) table.clockAt = now;
  }

  function hangUp(box: Mailbox): void {
    const { room, seat } = box;
    box.open = false;
    box.out = [];
    if (room && seat) room.disconnect(seat);
  }

  /** Quando a sala termina, grava o resultado autoritativo no Postgres e anexa o estado atualizado ao MATCH_END. */
  async function settleIfFinished(table: Table, now: number): Promise<void> {
    const { room } = table;
    if (room.phase !== 'FINISHED' || room.recorded || room.seats.length !== 2) return;
    room.recorded = true;
    const [s0, s1] = room.seats;
    if (!s0.result || !s1.result) return;
    const mode: UtOnlineMatchMode = room.practice ? 'practice' : room.friendly ? 'friendly' : room.queueMode;
    const updates = await recordOnlineMatchResult(sql, {
      matchId: room.matchId,
      mode,
      roomCode: room.code,
      mapId: room.mapId,
      now,
      forfeit: s0.result.forfeit,
      seats: [
        { email: s0.email ?? null, score: s0.result.scoreYou, won: s0.result.won, eloDelta: s0.result.eloDelta, coins: s0.result.coins, points: s0.result.points },
        { email: s1.email ?? null, score: s1.result.scoreYou, won: s1.result.won, eloDelta: s1.result.eloDelta, coins: s1.result.coins, points: s1.result.points },
      ],
    }).catch((error: unknown) => {
      // Banco fora por um instante: na memória a sala continua viva, e a próxima pergunta tenta gravar de novo.
      room.recorded = false;
      throw error;
    });
    for (let i = 0; i < 2; i++) {
      const upd = updates[i];
      const seat = room.seats[i];
      if (!upd || !seat.result) continue;
      const { voided, coinsAwarded, ...serverClub } = upd;
      // A repetição do par só aparece no histórico do banco: a sala ainda não sabia dela.
      seat.result = { ...seat.result, serverClub, ...(voided && { voided, eloDelta: 0, points: 0, coins: coinsAwarded }) };
      for (const box of table.mail.values()) {
        if (box.seat !== seat) continue;
        for (const entry of box.out) {
          if (entry[1].type === 'MATCH_END') entry[1] = { type: 'MATCH_END', result: seat.result };
        }
      }
    }
  }

  /** Lê a sala, deixa act mexer nela e grava. Se outra instância gravou antes, tudo recomeça da versão nova. */
  const withRoom = <T>(code: string, act: (table: Table, now: number) => Promise<{ save: boolean; value: T }> | { save: boolean; value: T }): Promise<T> => inLine(code, async () => {
    if (memory) return (await act(shelf.get(code) ?? refuse('ROOM_NOT_FOUND', NO_ROOM), time())).value;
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
      const { save, value } = await act(table, clock?.() ?? Number(row.now));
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

  const reply = (box: Mailbox, code: string, phase: OnlinePhase): OnlineReply => ({
    heard: box.heard,
    room: code,
    out: [...box.out],
    pollMs: pollHintFor(phase),
    ...(box.seat ? {} : { closed: true }),
  });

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

  const visit = (code: string, request: OnlineRequest): Promise<OnlineReply> => withRoom(code, async (table, now) => {
    const box = table.mail.get(request.conn);
    if (!box) return refuse('REPLACED', 'Esta partida foi aberta em outra aba.');
    const beforeOut = box.out.length;
    box.out = box.out.filter(([n]) => n > request.ack);
    const acked = box.out.length !== beforeOut;
    const fresh = request.send.some(([n]) => n > box.heard);
    const { phase, closed } = table.room;
    const advanceThreshold = phase === 'LIVE' ? LIVE_ADVANCE_MS : CALM_ADVANCE_MS;
    // Em LOBBY e FINISHED o relógio só precisa rodar quando está perto de expirar ou se alguém mandou ação/bye.
    const passivePhase = phase === 'LOBBY' || phase === 'FINISHED';
    const due = !closed && (passivePhase ? now - table.clockAt >= DEAD_MS : now - table.clockAt >= advanceThreshold);
    const needsProof = !passivePhase && now - box.seen >= PROOF_MS;
    if (!due && !fresh && !request.bye && box.open && !needsProof && !acked) {
      return { save: false, value: reply(box, code, phase) };
    }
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
    await settleIfFinished(table, now);
    return { save: true, value: reply(box, code, table.room.phase) };
  });

  // ─── Entrada ─────────────────────────────────────────────────────────────

  function sit(table: Table, conn: string, now: number, heard: number, club: VerifiedClub, delta: boolean, email: string | null = null): Mailbox {
    const box = new Mailbox(conn, now, heard);
    table.mail.set(conn, box);
    const seat = table.room.addSeat(box, club, delta);
    seat.email = email;
    return box;
  }

  /** Tira da memória as salas acabadas, as abandonadas e quem largou a fila. */
  function sweep(): void {
    const now = time();
    if (now - lastRoomCleanupAt < CLEANUP_EVERY_MS) return;
    lastRoomCleanupAt = now;
    for (const [code, { room, clockAt }] of shelf) if (now - clockAt > (room.closed ? CLOSED_KEPT_MS : DEAD_MS)) shelf.delete(code);
    for (const [conn, { seen }] of line) if (now - seen > 120_000) line.delete(conn);
  }

  /** Abre uma sala nova com quem fill sentar nela. Limpeza periódica no máximo 1x/30s para economizar Postgres. */
  async function open(fill: (table: Table, now: number) => void, anywhere = false): Promise<string> {
    if (memory) {
      sweep();
      if (shelf.size >= maxRooms) refuse('SERVER_FULL', 'Servidor cheio. Tente de novo em instantes.');
      const mine = memory.owns ?? (() => true);
      let code: string;
      do code = roomCode(randomInt); while (shelf.has(code) || (!anywhere && !mine(code)));
      const at = time(), table: Table = { room: new Room(code, options), clockAt: at, mail: new Map() };
      fill(table, at);
      if (mine(code)) shelf.set(code, table);
      else await memory.hand!(code, packTable(table));
      return code;
    }
    const wall = Date.now();
    const shouldClean = wall - lastRoomCleanupAt >= CLEANUP_EVERY_MS;
    if (shouldClean) lastRoomCleanupAt = wall;
    const [{ now, rooms }] = shouldClean
      ? await sql`
          WITH old AS (DELETE FROM rtm_ult_rooms WHERE updated_at < now() - interval '15 minutes' RETURNING 1)
          SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now,
                 (SELECT count(*) FROM rtm_ult_rooms WHERE updated_at > now() - interval '1 minute')::int AS rooms`
      : await sql`
          SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now,
                 (SELECT count(*) FROM rtm_ult_rooms WHERE updated_at > now() - interval '1 minute')::int AS rooms`;
    if (Number(rooms) >= maxRooms) refuse('SERVER_FULL', 'Servidor cheio. Tente de novo em instantes.');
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
    const queueMode = message.type === 'JOIN_QUEUE' ? parseQueueMode(message.queueMode) : 'rivals';
    const mode: UtOnlineMatchMode = message.type === 'JOIN_QUEUE'
      ? queueMode
      : message.type === 'CREATE_BOT'
        ? 'practice'
        : 'friendly';
    const resolved = await resolveOnlineClub(sql, {
      token: message.accountToken,
      requestedClub: message.club,
      mode,
      now: clock?.() ?? Date.now(),
      enforceWeekendWindow,
      requireAuthForRanked,
    });
    if (!resolved.ok) return refuse(resolved.code, resolved.message);
    const { club, email, matchForm } = resolved;

    const rate = await rateLimitHit(memory ? null : sql, [{ key: `ut-online:ip:${ip}`, ...ENTRY_RATE }]);
    if (rate.limited) refuse('RATE_LIMIT', 'Muitas entradas seguidas. Espere um minuto.');
    const { conn } = request, delta = message.delta === true;
    if (message.type === 'JOIN_QUEUE') return joinQueue(club, delta, n, conn, queueMode, email, matchForm);
    if (message.type === 'JOIN_ROOM') {
      const code = String(message.roomCode ?? '').toUpperCase();
      if (!ROOM_CODE_PATTERN.test(code)) refuse('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
      return withRoom(code, (table, now) => {
        advance(table, now);
        if (table.room.closed) refuse('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
        if (table.room.phase !== 'LOBBY' || table.room.seats.length !== 1) refuse('ROOM_FULL', 'Esta sala já está completa.');
        // Quem espera alguém pelo código abriu um amistoso, mesmo que a sala tenha sido gravada antes desta regra.
        table.room.friendly = true;
        const box = sit(table, conn, now, n, club, delta, email);
        table.room.start();
        return { save: true, value: reply(box, code, table.room.phase) };
      });
    }
    const code = await open((table, now) => {
      // Sala por código é amistoso: não vale pontos ranked. O treino já não vale, por ser contra a máquina.
      if (message.type === 'CREATE_ROOM') table.room.friendly = true;
      const box = sit(table, conn, now, n, club, delta, email);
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
      return { save: true, value: reply(box, code, table.room.phase) };
    });
  };

  // ─── Fila ────────────────────────────────────────────────────────────────

  async function joinQueue(
    verifiedClub: VerifiedClub,
    delta: boolean,
    heard: number,
    conn: string,
    queueMode: UtQueueMode,
    email: string | null,
    matchForm: number,
  ): Promise<OnlineReply> {
    if (memory) {
      const now = time();
      sweep();
      line.set(conn, { conn, club: verifiedClub, delta, heard, queueMode, email, matchForm, since: now, seen: now, room: null });
      return { heard, out: [[1, { type: 'QUEUED', position: 1 }]], pollMs: 1100 };
    }
    const { profile, squad, coachId } = verifiedClub;
    const { clubName, clubTag, elo, division } = profile;
    const envelope: QueuedEnvelope = {
      clubName, clubTag, elo, division, squad: squad.map((c) => c.id),
      ...(coachId && { coachId }),
      queueMode,
      accountEmail: email,
      matchForm,
      verifiedClub,
    };
    const wall = Date.now();
    const shouldClean = wall - lastQueueCleanupAt >= CLEANUP_EVERY_MS;
    if (shouldClean) lastQueueCleanupAt = wall;
    const payload = JSON.stringify(envelope);
    try {
      if (shouldClean) {
        await sql`
          WITH old AS (DELETE FROM rtm_ult_queue WHERE seen < now() - interval '2 minutes' RETURNING 1)
          INSERT INTO rtm_ult_queue (conn, club, elo, delta, heard, queue_mode, account_email, match_form)
          VALUES (${conn}, ${payload}, ${elo}, ${delta}, ${heard}, ${queueMode}, ${email}, ${matchForm})
          ON CONFLICT (conn) DO UPDATE
            SET club = EXCLUDED.club, elo = EXCLUDED.elo, heard = EXCLUDED.heard,
                queue_mode = EXCLUDED.queue_mode, account_email = EXCLUDED.account_email, match_form = EXCLUDED.match_form,
                since = now(), seen = now(), room_code = NULL`;
      } else {
        await sql`
          INSERT INTO rtm_ult_queue (conn, club, elo, delta, heard, queue_mode, account_email, match_form)
          VALUES (${conn}, ${payload}, ${elo}, ${delta}, ${heard}, ${queueMode}, ${email}, ${matchForm})
          ON CONFLICT (conn) DO UPDATE
            SET club = EXCLUDED.club, elo = EXCLUDED.elo, heard = EXCLUDED.heard,
                queue_mode = EXCLUDED.queue_mode, account_email = EXCLUDED.account_email, match_form = EXCLUDED.match_form,
                since = now(), seen = now(), room_code = NULL`;
      }
    } catch (error) {
      // Compatibilidade com schema 2026-12-27-ut-online.sql sem as colunas novas (os metadados também estão em club JSON).
      if (errorCode(error) !== '42703') throw error;
      await sql`
        WITH old AS (DELETE FROM rtm_ult_queue WHERE seen < now() - interval '2 minutes' RETURNING 1)
        INSERT INTO rtm_ult_queue (conn, club, elo, delta, heard) VALUES (${conn}, ${payload}, ${elo}, ${delta}, ${heard})
        ON CONFLICT (conn) DO UPDATE SET club = EXCLUDED.club, elo = EXCLUDED.elo, heard = EXCLUDED.heard, since = now(), seen = now(), room_code = NULL`;
    }
    return { heard, out: [[1, { type: 'QUEUED', position: 1 }]], pollMs: 1100 };
  }

  function decodeQueued(row: Record<string, unknown>) {
    const raw = (typeof row.club === 'string' ? JSON.parse(row.club) : row.club) as QueuedEnvelope;
    const queueMode = parseQueueMode(row.queue_mode ?? raw?.queueMode);
    const email = typeof row.account_email === 'string' ? row.account_email : (typeof raw?.accountEmail === 'string' ? raw.accountEmail : null);
    const matchForm = Number.isFinite(Number(row.match_form)) ? Number(row.match_form) : (Number.isFinite(Number(raw?.matchForm)) ? Number(raw.matchForm) : 0);
    const club = raw?.verifiedClub && Array.isArray(raw.verifiedClub.squad) && raw.verifiedClub.squad.length === 5
      ? raw.verifiedClub
      : verifyOnlineClub(raw)!;
    return {
      conn: String(row.conn),
      delta: row.delta === true,
      heard: Number(row.heard),
      waited: Number(row.waited),
      queueMode,
      email,
      matchForm,
      club,
    };
  }

  type Queued = Pick<Waiting, 'conn' | 'club' | 'delta' | 'heard' | 'queueMode' | 'email' | 'matchForm'> & { waited: number };
  /** O melhor adversário da mesma fila que já pode jogar com este. */
  function matchFor(mine: Queued, others: Queued[]): Queued | undefined {
    const gap = (q: Queued) => (mine.queueMode === 'rivals' ? eloGap(mine.club.profile, q.club.profile) : Math.abs(mine.matchForm - q.matchForm));
    return others.filter((q) => {
      if (!q.club || q.queueMode !== mine.queueMode) return false;
      // Evita parear a mesma conta contra ela mesma em duas abas.
      if (mine.email && q.email && mine.email === q.email) return false;
      const waited = Math.max(mine.waited, q.waited);
      if (mine.queueMode === 'weekend') return canMeetWeekend(mine.matchForm, q.matchForm, waited);
      if (mine.queueMode === 'draft') return canMeetDraft(mine.matchForm, q.matchForm, waited);
      return canMeet(mine.club.profile, q.club.profile, waited);
    }).sort((a, b) => gap(a) - gap(b))[0];
  }
  /** A sala dos dois. O correio dela continua a contagem de quem já ouviu a fila. */
  const pairUp = (mine: Queued, rival: Queued) => (table: Table, now: number): void => {
    // A fila é a única ranked.
    table.room.friendly = false;
    table.room.queueMode = mine.queueMode;
    for (const q of [mine, rival]) sit(table, q.conn, now, q.heard, q.club, q.delta, q.email).next = 10;
    table.room.start();
  };

  /** A mesma espera, com a fila na memória. */
  async function waitHere(request: OnlineRequest): Promise<OnlineReply> {
    const { conn, send, bye } = request, heard = send.at(-1)?.[0] ?? 0, me = line.get(conn), now = time();
    if (bye || send.some(([, m]) => m.type === 'LEAVE_QUEUE')) {
      line.delete(conn);
      return { heard, out: [[2, { type: 'QUEUE_LEFT' }]], closed: true };
    }
    if (!me) return { heard, out: [], closed: true };
    // A sala pode ser de outro processo: a próxima pergunta já vai com o código dela.
    const go = (code: string): Promise<OnlineReply> | OnlineReply => (shelf.has(code) ? visit(code, { ...request, send: [], ack: 0 }) : { heard, out: [], room: code, pollMs: 400 });
    me.seen = now;
    if (me.room) return go(me.room);
    if (now - me.since >= QUEUE_TIMEOUT_MS) {
      line.delete(conn);
      return { heard, out: [[2, { type: 'QUEUE_TIMEOUT' }]], closed: true };
    }
    const here = (q: Waiting): Queued => ({ ...q, waited: now - q.since });
    const found = matchFor(here(me), [...line.values()].filter((q) => q !== me && !q.room && !q.pairing && now - q.seen < QUEUE_AWAY_SEC * 1000).map(here));
    const rival = found && line.get(found.conn);
    if (!rival || me.pairing) return { heard, out: [], pollMs: 1100 };
    // Enquanto a sala vai para o processo dela, nenhum dos dois é pareado de novo.
    me.pairing = rival.pairing = true;
    try {
      me.room = rival.room = await open(pairUp(here(me), here(rival)), true);
    } finally {
      me.pairing = rival.pairing = false;
    }
    return go(me.room);
  }

  /** Quem está na fila pergunta, e é a pergunta que procura o par. */
  async function wait(request: OnlineRequest): Promise<OnlineReply> {
    if (memory) return waitHere(request);
    const { conn } = request;
    if (request.bye || request.send.some(([, m]) => m.type === 'LEAVE_QUEUE')) {
      await sql`DELETE FROM rtm_ult_queue WHERE conn = ${conn}`;
      return { heard: request.send.at(-1)?.[0] ?? 0, out: [[2, { type: 'QUEUE_LEFT' }]], closed: true };
    }
    const heard = request.send.at(-1)?.[0] ?? 0;
    // Lê primeiro para evitar UPDATE de seen em todo poll (só renova seen quando passa de QUEUE_SEEN_REFRESH_MS).
    const [me] = await sql`
      SELECT club, delta, heard, room_code,
             (extract(epoch FROM now() - since) * 1000)::float8 AS waited,
             (extract(epoch FROM now() - seen) * 1000)::float8 AS since_seen
        FROM rtm_ult_queue WHERE conn = ${conn}`;
    if (!me) return { heard, out: [], closed: true };
    if (me.room_code) return visit(String(me.room_code), { ...request, send: [], ack: 0 });
    if (Number(me.waited) >= QUEUE_TIMEOUT_MS) {
      await sql`DELETE FROM rtm_ult_queue WHERE conn = ${conn} AND room_code IS NULL`;
      return { heard, out: [[2, { type: 'QUEUE_TIMEOUT' }]], closed: true };
    }
    if (Number(me.since_seen) >= QUEUE_SEEN_REFRESH_MS) {
      await sql`UPDATE rtm_ult_queue SET seen = now() WHERE conn = ${conn}`;
    }
    const mine = decodeQueued({ ...me, conn });
    let others: Record<string, unknown>[];
    try {
      others = await sql`
        SELECT conn, club, delta, heard, queue_mode, account_email, match_form,
               (extract(epoch FROM now() - since) * 1000)::float8 AS waited
          FROM rtm_ult_queue
         WHERE conn <> ${conn} AND room_code IS NULL AND queue_mode = ${mine.queueMode}
           AND seen > now() - make_interval(secs => ${QUEUE_AWAY_SEC})
         ORDER BY since LIMIT 60`;
    } catch (error) {
      if (errorCode(error) !== '42703') throw error;
      others = await sql`
        SELECT conn, club, delta, heard, (extract(epoch FROM now() - since) * 1000)::float8 AS waited
          FROM rtm_ult_queue
         WHERE conn <> ${conn} AND room_code IS NULL AND seen > now() - make_interval(secs => ${QUEUE_AWAY_SEC})
         ORDER BY since LIMIT 60`;
    }

    const rival = matchFor(mine, others.map(decodeQueued));
    if (!rival) return { heard, out: [], pollMs: 1100 };
    // A sala nasce antes de alguém ser levado a ela. Se um dos dois já foi pareado por outro pedido, ela não serve para nada.
    const code = await open(pairUp(mine, rival));
    const pair = [conn, rival.conn];
    const taken = await sql`
      WITH pair AS (SELECT conn FROM rtm_ult_queue WHERE conn = ANY(${pair}::text[]) AND room_code IS NULL ORDER BY conn FOR UPDATE)
      UPDATE rtm_ult_queue SET room_code = ${code} WHERE conn IN (SELECT conn FROM pair) AND (SELECT count(*) FROM pair) = 2 RETURNING conn`;
    if (taken.length === 2) return visit(code, { ...request, send: [], ack: 0 });
    cache.delete(code);
    await sql`DELETE FROM rtm_ult_rooms WHERE code = ${code}`;
    return { heard, out: [], pollMs: 1100 };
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
  return {
    ask,
    /** Só com as salas na memória: recebe uma sala pareada em outro processo. */
    adopt: (code: string, state: string): void => void shelf.set(code, unpackTable(state, options)),
    counts: () => ({ rooms: [...shelf.values()].filter(({ room }) => !room.closed).length, playing: [...shelf.values()].filter(({ room }) => room.playing).length, queue: [...line.values()].filter((q) => !q.room).length }),
    /** Desligando: avisa quem está jogando. Partida interrompida não conta para ninguém. */
    closeAll: (): void => { for (const { room } of shelf.values()) room.close(); },
  };
}
