// Salas da carreira com um amigo: criar, entrar, jogar a semana e virar. Tudo o que muda o jogo é refeito aqui pelo motor; o
// navegador só manda ordens. Cada gravação é uma instrução SQL só, que confere a versão lida: duas viradas ao mesmo tempo não
// viram duas semanas.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { decodeCloudSavePayload, MAX_CLOUD_SAVE_BYTES } from './cloud-save-codec.js';
import { hasBlockedTerm, NICK_MIN, normalizeNick } from './nick.js';
import * as engine from './room-engine.js';
import type { Outcome, RoomDuel, RoomOffer, Table } from './room-engine.js';

/** Uma consulta com `$1, $2…`: serve ao driver do Neon e ao Postgres dos testes. */
export type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
export interface Reply { status: number; body: Record<string, unknown> }

const DEADLINE_HOURS = 48;
const TRIES = 3;
/** Uma multa paga segura a próxima por seis semanas: as propostas antigas ainda contam. */
const OFFER_WEEKS = 7;
const DUELS = 60;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE = /^[A-HJ-NP-Z2-9]{6}$/;

const reply = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const no = (status: number, error: string): Reply => reply(status, { error });
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

// ─── gzip ────────────────────────────────────────────────────────────────────

/** Objeto → gzip em base64, que o Postgres guarda em BYTEA. */
export function pack(value: unknown): string {
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) > MAX_CLOUD_SAVE_BYTES) throw new Error('sala grande demais');
  return gzipSync(json).toString('base64');
}
/** O tamanho original fica nos quatro últimos bytes do gzip: é com ele que o leitor do save na nuvem confere o conteúdo. */
export function unpack<T>(wire: string): T {
  const base64 = wire.replace(/\s/g, ''), bytes = Buffer.from(base64, 'base64');
  return JSON.parse(decodeCloudSavePayload(base64, 'gzip-base64', bytes.readUInt32LE(bytes.length - 4))) as T;
}

// ─── Ler e gravar ────────────────────────────────────────────────────────────

interface Seat { seat: number; nick: string; clubId: string; readyWeek: number | null; seenAgo: number }
interface Loaded { code: string; version: number; due: boolean; deadline: string | null; seats: Seat[]; table: Table }
interface Auth { seat: number; version: number; status: string; engineRev: number; due: boolean }

const DB = {
  auth: `SELECT s.seat, r.version, r.status, r.engine_rev, COALESCE(r.deadline_at < now(), false) AS due
         FROM rooms r JOIN room_seats s ON s.code = r.code WHERE r.code = $1 AND s.token_hash = $2`,
  // Presença: uma gravação por minuto, no máximo.
  seen: `UPDATE room_seats SET seen_at = now() WHERE code = $1 AND seat = $2 AND seen_at < now() - interval '60 seconds'`,
  seats: `SELECT seat, nick, club_id, ready_week, EXTRACT(EPOCH FROM now() - seen_at)::int AS seen_ago FROM room_seats WHERE code = $1 ORDER BY seat`,
  room: `SELECT version, status, engine_rev, COALESCE(deadline_at < now(), false) AS due,
           to_char(deadline_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS deadline,
           encode(world, 'base64') AS world,
           (SELECT json_agg(json_build_object('seat', seat, 'nick', nick, 'clubId', club_id, 'readyWeek', ready_week, 'desk', encode(desk, 'base64'),
             'seenAgo', EXTRACT(EPOCH FROM now() - seen_at)::int) ORDER BY seat) FROM room_seats s WHERE s.code = r.code) AS seats,
           (SELECT json_agg(json_build_object('id', id, 'week', week, 'seat', seat, 'playerId', player_id, 'kind', kind, 'terms', terms, 'status', status, 'note', note) ORDER BY created_at, id)
             FROM room_offers o WHERE o.code = r.code AND (o.status = 'ABERTA' OR o.week > (r.season - 1) * 26 + r.week - ${OFFER_WEEKS})) AS offers,
           (SELECT json_agg(d ORDER BY created_at DESC, id) FROM (SELECT * FROM room_duels d WHERE d.code = r.code ORDER BY created_at DESC, id LIMIT ${DUELS}) d) AS duels,
           -- O placar geral conta também os que saíram da lista, sem trazer os jogos.
           (SELECT json_build_object(
               'wins', json_build_array(count(*) FILTER (WHERE a > b), count(*) FILTER (WHERE b > a)),
               'official', json_build_array(count(*) FILTER (WHERE a > b AND kind = 'OFICIAL'), count(*) FILTER (WHERE b > a AND kind = 'OFICIAL')),
               'maps', json_build_array(COALESCE(sum(a), 0), COALESCE(sum(b), 0)))
             FROM (SELECT kind, (result->'score'->>(CASE WHEN home THEN 0 ELSE 1 END))::int AS a, (result->'score'->>(CASE WHEN home THEN 1 ELSE 0 END))::int AS b
               FROM (SELECT d.kind, d.result, d.result->'clubIds'->>0 = (SELECT club_id FROM room_seats s WHERE s.code = d.code AND s.seat = 0) AS home
                 FROM room_duels d WHERE d.code = r.code ORDER BY d.created_at DESC, d.id OFFSET ${DUELS}) old WHERE result IS NOT NULL) tally) AS past
         FROM rooms r WHERE code = $1`,
  // Tudo ou nada: se a versão andou, nenhuma linha muda.
  save: `WITH r AS (
           UPDATE rooms SET version = version + 1, season = $3, week = $4, world = COALESCE(decode($5, 'base64'), world), engine_rev = $6, updated_at = now(),
             deadline_at = CASE WHEN $7 THEN now() + interval '${DEADLINE_HOURS} hours' ELSE deadline_at END
           WHERE code = $1 AND version = $2 RETURNING code, version
         ), s AS (
           UPDATE room_seats t SET desk = COALESCE(decode(x.desk, 'base64'), t.desk), ready_week = x.ready_week
           FROM r, jsonb_to_recordset($8::jsonb) AS x(seat INT, desk TEXT, ready_week INT) WHERE t.code = r.code AND t.seat = x.seat
         ), o AS (
           INSERT INTO room_offers (id, code, week, seat, player_id, kind, terms, status, note)
           SELECT x.id, r.code, x.week, x.seat, x.player_id, x.kind, x.terms, x.status, x.note
           FROM r, jsonb_to_recordset($9::jsonb) AS x(id TEXT, week INT, seat INT, player_id TEXT, kind TEXT, terms JSONB, status TEXT, note TEXT)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note
         ), d AS (
           INSERT INTO room_duels (id, code, week, seat_a, seat_b, kind, status, best_of, season, season_week, event, orders, result)
           SELECT x.id, r.code, x.week, x.seat_a, x.seat_b, x.kind, x.status, x.best_of, x.season, x.season_week, x.event, x.orders, x.result
           FROM r, jsonb_to_recordset($10::jsonb) AS x(id TEXT, week INT, seat_a INT, seat_b INT, kind TEXT, status TEXT, best_of INT, season INT, season_week INT, event TEXT, orders JSONB, result JSONB)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, result = EXCLUDED.result, week = EXCLUDED.week, season = EXCLUDED.season, season_week = EXCLUDED.season_week
         ) SELECT version FROM r`,
  create: `WITH r AS (INSERT INTO rooms (code, seed, engine_rev) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING code)
           INSERT INTO room_seats (code, seat, nick, token_hash, club_id) SELECT code, 0, $4, $5, $6 FROM r RETURNING code`,
  // O clube repetido derruba a instrução inteira (UNIQUE), e a sala continua esperando.
  join: `WITH r AS (
           UPDATE rooms SET status = 'ATIVA', version = version + 1, world = decode($2, 'base64'), engine_rev = $3, updated_at = now(), deadline_at = now() + interval '${DEADLINE_HOURS} hours'
           WHERE code = $1 AND status = 'LOBBY' RETURNING code
         ), a AS (UPDATE room_seats t SET desk = decode($4, 'base64') FROM r WHERE t.code = r.code AND t.seat = 0)
         INSERT INTO room_seats (code, seat, nick, token_hash, club_id, desk) SELECT code, 1, $5, $6, $7, decode($8, 'base64') FROM r RETURNING code`,
};

const worldBlob = ({ room, last }: Table) => ({ world: room.world, last });

async function load(query: Query, code: string): Promise<Loaded | null> {
  const [row] = await query(DB.room, [code]);
  if (!row?.world) return null;
  const { world, last } = unpack<{ world: object; last: object | null }>(String(row.world));
  const seats = row.seats as (Seat & { desk: string })[];
  const offers = ((row.offers ?? []) as (RoomOffer & { note: string | null })[]).map(({ note, ...o }) => ({ ...o, ...(note && { note }) }));
  const duels = ((row.duels ?? []) as Record<string, never>[]).map((d): RoomDuel => ({
    id: d.id, week: d.week, seatA: d.seat_a, seatB: d.seat_b, kind: d.kind, status: d.status, bestOf: d.best_of, orders: d.orders, result: d.result, season: d.season, seasonWeek: d.season_week, event: d.event,
  }));
  return {
    code, version: Number(row.version), due: row.due === true, deadline: row.deadline as string | null, seats: seats.map(({ seat, nick, clubId, readyWeek, seenAgo }) => ({ seat, nick, clubId, readyWeek, seenAgo })),
    table: { room: { world, seats: seats.map((s) => unpack<object>(s.desk)) }, offers, duels, last, past: row.past as object },
  };
}

type Next = { table: Table; ready: (number | null)[]; turned: boolean };

/** false: alguém gravou antes. Quem chama lê de novo. */
async function save(query: Query, was: Loaded, { table, ready, turned }: Next): Promise<boolean> {
  const { season, week } = engine.weekOf(table);
  const changed = <T>(now: T[], before: T[]) => now.filter((x) => !before.includes(x));
  const { room } = table;
  const rows = await query(DB.save, [
    was.code, was.version, season, week, room.world === was.table.room.world && table.last === was.table.last ? null : pack(worldBlob(table)), engine.ENGINE_REV, turned,
    JSON.stringify(room.seats.map((s, i) => ({ seat: i, desk: s === was.table.room.seats[i] ? null : pack(s), ready_week: ready[i] }))),
    JSON.stringify(changed(table.offers, was.table.offers).map((o) => ({ ...o, player_id: o.playerId }))),
    JSON.stringify(changed(table.duels, was.table.duels).map((d) => ({ ...d, seat_a: d.seatA, seat_b: d.seatB, best_of: d.bestOf, season_week: d.seasonWeek }))),
  ]);
  return rows.length > 0;
}

/** A semana vira com os dois prontos, ou com um pronto e o prazo vencido: aí o assistente assume pelo outro. */
function settle(now: Loaded, table: Table, ready: (number | null)[]): Next {
  const { absWeek } = engine.weekOf(table);
  const away = ready.flatMap((w, i) => (w === absWeek ? [] : [i]));
  if (away.length === ready.length || (away.length && !now.due)) return { table, ready, turned: false };
  return { table: engine.turnWeek(table, away, randomUUID), ready: ready.map(() => null), turned: true };
}

type Change = (now: Loaded) => { table: Table; ready?: (number | null)[] } | { refusal: string };

/** Lê, muda e grava. Se alguém gravou no meio, refaz a mudança sobre o que ficou. */
async function mutate(query: Query, code: string, seat: number, change: Change): Promise<Reply> {
  for (let i = 0; i < TRIES; i++) {
    const now = await load(query, code);
    if (!now) return no(404, 'SALA_NAO_EXISTE');
    const done = change(now);
    if ('refusal' in done) return reply(422, { error: 'RECUSADO', reason: done.refusal });
    const next = settle(now, done.table, done.ready ?? now.seats.map((s) => s.readyWeek));
    if (await save(query, now, next)) return show(query, code, seat);
  }
  return no(409, 'TENTE_DE_NOVO');
}

/** A sala como este assento a vê. É a única saída do mundo para o navegador. */
async function show(query: Query, code: string, seat: number): Promise<Reply> {
  const now = await load(query, code);
  return now ? reply(200, { ...head(now, seat), panel: engine.panel(now.table, seat) }) : no(404, 'SALA_NAO_EXISTE');
}
const head = ({ code, version, deadline, seats, table }: Loaded, seat: number) => {
  const { absWeek } = engine.weekOf(table);
  return { code, version, status: 'ATIVA', seat, deadline, seats: seats.map(({ readyWeek, ...s }) => ({ ...s, ready: readyWeek === absWeek })) };
};

// ─── Pedidos ─────────────────────────────────────────────────────────────────

const nickOf = (raw: unknown): string | null => { const nick = normalizeNick(raw, 16); return nick.length >= NICK_MIN && !hasBlockedTerm(nick) ? nick : null; };

async function create(query: Query, body: Record<string, unknown>): Promise<Reply> {
  const nick = nickOf(body.nick);
  if (!nick) return no(400, 'APELIDO');
  if (!engine.isClub(body.clubId)) return no(400, 'CLUBE');
  const token = randomBytes(32).toString('base64url');
  for (let i = 0; i < TRIES; i++) {
    const code = newCode();
    const made = await query(DB.create, [code, randomBytes(16).toString('hex'), engine.ENGINE_REV, nick, hashOf(token), body.clubId]);
    if (made.length) return reply(200, { code, token });
  }
  return no(409, 'TENTE_DE_NOVO');
}

/** Quem está na sala, para a tela de entrada. Só o que o convite já conta. */
async function peek(query: Query, code: string): Promise<Reply> {
  const seats = await query(DB.seats, [code]);
  return seats.length ? reply(200, { code, full: seats.length > 1, host: seats[0].nick, taken: seats.map((s) => s.club_id) }) : no(404, 'SALA_NAO_EXISTE');
}

async function join(query: Query, code: string, body: Record<string, unknown>): Promise<Reply> {
  const nick = nickOf(body.nick);
  if (!nick) return no(400, 'APELIDO');
  if (!engine.isClub(body.clubId)) return no(400, 'CLUBE');
  const [room] = await query('SELECT r.seed, r.status, r.engine_rev, s.club_id, s.nick FROM rooms r JOIN room_seats s ON s.code = r.code AND s.seat = 0 WHERE r.code = $1', [code]);
  if (!room) return no(404, 'SALA_NAO_EXISTE');
  if (Number(room.engine_rev) > engine.ENGINE_REV) return no(409, 'ATUALIZE');
  if (room.status !== 'LOBBY') return no(409, 'SALA_CHEIA');
  if (room.club_id === body.clubId) return no(409, 'CLUBE_OCUPADO');
  if (String(room.nick).toLowerCase() === nick.toLowerCase()) return no(409, 'APELIDO_REPETIDO');
  const token = randomBytes(32).toString('base64url');
  const table = engine.openTable(String(room.seed), [String(room.club_id), body.clubId]);
  const [host, guest] = table.room.seats.map(pack);
  const made = await query(DB.join, [code, pack(worldBlob(table)), engine.ENGINE_REV, host, nick, hashOf(token), body.clubId, guest]);
  return made.length ? reply(200, { code, token }) : no(409, 'SALA_CHEIA');
}

const moves: Record<string, (body: Record<string, unknown>, seat: number) => (t: Table) => Outcome> = {
  ordem: (b, seat) => (t) => engine.command(t, seat, b.command),
  propor: (b, seat) => (t) => engine.propose(t, seat, b.offer, randomUUID()),
  retirar: (b, seat) => (t) => engine.withdraw(t, seat, b.id),
  responder: (b, seat) => (t) => engine.answer(t, seat, b.id, b.reply, b.offer, randomUUID()),
  desafiar: (b, seat) => (t) => engine.challenge(t, seat, b.bestOf, b.orders, randomUUID()),
  desafio: (b, seat) => (t) => engine.answerChallenge(t, seat, b.id, b.reply, b.orders),
};

/** Porta única de /api/room. `body.action` diz o que é; tudo menos criar, espiar e entrar pede o token do assento. */
export async function roomRequest(query: Query, body: Record<string, unknown>): Promise<Reply> {
  const { action } = body;
  if (action === 'criar') return create(query, body);
  const code = String(body.code ?? '').toUpperCase();
  if (!CODE.test(code)) return no(404, 'SALA_NAO_EXISTE');
  if (action === 'espiar') return peek(query, code);
  if (action === 'entrar') return join(query, code, body);

  const token = typeof body.token === 'string' && body.token.length <= 64 ? body.token : '';
  const [row] = token ? await query(DB.auth, [code, hashOf(token)]) : [];
  if (!row) return no(401, 'ASSENTO');
  const me: Auth = { seat: Number(row.seat), version: Number(row.version), status: String(row.status), engineRev: Number(row.engine_rev), due: row.due === true };
  if (me.engineRev > engine.ENGINE_REV) return no(409, 'ATUALIZE');
  if (action === 'ver') return see(query, code, me, body.since);
  if (me.status === 'LOBBY') return no(409, 'FALTA_O_AMIGO');
  if (action === 'mercado') {
    const now = await load(query, code);
    return now ? reply(200, { version: now.version, market: engine.market(now.table, me.seat) }) : no(404, 'SALA_NAO_EXISTE');
  }
  if (action === 'pronto') {
    // O Pronto vale para a semana que a tela mostrou: um clique atrasado não abre mão da semana seguinte.
    return mutate(query, code, me.seat, ({ table, seats }) => {
      const { absWeek, season, week } = engine.weekOf(table);
      if (body.season !== season || body.week !== week) return { refusal: 'SEMANA_VIROU' };
      return { table, ready: seats.map((s) => (s.seat === me.seat ? (body.ready === false ? null : absWeek) : s.readyWeek)) };
    });
  }
  const move = typeof action === 'string' && Object.hasOwn(moves, action) ? moves[action](body, me.seat) : null;
  return move ? mutate(query, code, me.seat, ({ table }) => move(table)) : no(400, 'PEDIDO');
}

/** A consulta de sempre. Sem novidade, responde só isso e não lê o mundo. Com o prazo vencido, quem consulta vira a semana. */
async function see(query: Query, code: string, me: Auth, since: unknown): Promise<Reply> {
  await query(DB.seen, [code, me.seat]);
  const seats = me.due || me.version === since ? await query(DB.seats, [code]) : [];
  if (me.due && seats.some((s) => s.ready_week !== null)) {
    // Outra consulta pode ter virado antes: a mudança vazia, com a semana já nova, não vira de novo.
    const turned = await turnIfDue(query, code);
    if (turned) return show(query, code, me.seat);
  }
  if (me.version === since) return reply(200, { unchanged: true, version: me.version, seen: seats.map((s) => s.seen_ago) });
  if (me.status !== 'LOBBY') return show(query, code, me.seat);
  const waiting = await query(DB.seats, [code]);
  return reply(200, { code, version: me.version, status: 'LOBBY', seat: me.seat, deadline: null, seats: waiting.map((s) => ({ seat: s.seat, nick: s.nick, clubId: s.club_id, ready: false, seenAgo: s.seen_ago })) });
}

async function turnIfDue(query: Query, code: string): Promise<boolean> {
  const now = await load(query, code);
  if (!now?.due) return true;
  const next = settle(now, now.table, now.seats.map((s) => s.readyWeek));
  // Perdeu a corrida: quem ganhou já virou, e a leitura seguinte traz a semana nova.
  if (next.turned) await save(query, now, next);
  return next.turned;
}
