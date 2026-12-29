// O PvP pela função da Vercel: dois jogadores perguntando a instâncias diferentes, com a sala no Postgres. O banco é de
// verdade (PGlite, com a migration do repo) e o relógio é do teste.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyPatch } from '../src/v3/engine/ut/delta.ts';
import type { OnlineReply } from '../src/v3/engine/ut/pollSocket.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { ClientMessage, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { TapeReader } from '../src/v3/engine/ut/tape.ts';
import type { MapId } from '../src/v3/types.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { createOnline, packTable, unpackTable } from './ut-online.ts';
import { Room, ROOM_DEFAULTS } from './ut-room.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import { clubOf } from './wire.testkit.ts';

const LIMIT = 120_000;
const verified = (seed: number) => verifyOnlineClub(clubOf(seed))!;
const MAP: MapId = 'de_mirage';
const MIGRATION = readFileSync(new URL('../scripts/migrations/2026-12-27-ut-online.sql', import.meta.url), 'utf8');
type State = Extract<ServerMessage, { type: 'MATCH_STATE' }>;
type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let db: PGlite, close: () => Promise<void>, sql: RateSql, now = 0;
beforeAll(async () => {
  ({ db, close } = await openDb());
  sql = neon('postgresql://u:p@fake-neon.test/db') as unknown as RateSql;
}, LIMIT);
afterAll(() => close());
beforeEach(async () => {
  now = 1_000_000;
  await db.exec(MIGRATION);
  // De novo: rodar duas vezes não pode dar erro.
  await db.exec(MIGRATION);
  await db.exec('TRUNCATE rtm_ult_rooms, rtm_ult_queue; DROP TABLE IF EXISTS rtm_rate_limits');
});

type Online = ReturnType<typeof createOnline>;
const instance = (options = {}): Online => createOnline({ sql, options: { vetoTurnMs: 60_000, ...options }, clock: () => now });

/** Uma aba: pergunta, guarda o que ouviu e remonta a partida como o cliente do navegador. */
class Tab {
  conn = randomUUID() as string;
  room: string | undefined;
  ack = 0;
  sent = 0;
  log: ServerMessage[] = [];
  closed = false;
  state: State | null = null;
  reader = new TapeReader();
  via: Online;
  constructor(via: Online) { this.via = via; }

  raw(extra: Record<string, unknown> = {}) {
    return { conn: this.conn, room: this.room, ack: this.ack, send: [] as [number, ClientMessage][], ...extra };
  }
  async post(body: Record<string, unknown>): Promise<OnlineReply> {
    // Como na rede: nada de referência compartilhada.
    const { reply } = await this.via.ask(JSON.parse(JSON.stringify(body)) as Record<string, unknown>, '1.2.3.4');
    this.take(JSON.parse(JSON.stringify(reply)) as OnlineReply);
    return reply;
  }
  ask(...messages: object[]) {
    return this.post(this.raw({ send: messages.map((m) => [++this.sent, m]) }));
  }
  take(reply: OnlineReply) {
    this.room = reply.room ?? this.room;
    this.closed = reply.closed === true;
    for (const [n, message] of reply.out) {
      if (n <= this.ack && !reply.closed) continue;
      this.ack = n;
      this.log.push(message);
      if (message.type === 'MATCH_STATE') this.state = message;
      else if (message.type === 'DELTA') {
        expect(message.base).toBe(this.state!.seq);
        this.state = { ...(message.patch ? applyPatch(this.state!, message.patch) : this.state!), seq: message.seq };
      } else continue;
      if (message.tape) expect(this.reader.read(message.tape, this.state!.match.units.map((u) => u.side), this.state!.match.units.map((u) => u.weapon))).toBe(true);
    }
  }
  all<T extends ServerMessage['type']>(type: T) { return this.log.filter((m): m is Of<T> => m.type === type); }
  last<T extends ServerMessage['type']>(type: T) { return this.all(type).at(-1); }
}

const enter = (type: string, seed: number, extra = {}) => ({ type, club: clubOf(seed), protocol: PROTOCOL, delta: true, ...extra });
/** Os dois perguntam a cada `ms`, com meio passo entre eles, até acontecer. */
async function run(tabs: Tab[], test: () => boolean, ms = 400, most = 6000) {
  for (let i = 0; i < most; i++) {
    if (test()) return;
    for (const tab of tabs) {
      now += ms / tabs.length;
      await tab.ask();
    }
  }
  throw new Error('não aconteceu');
}
const phase = (tab: Tab) => tab.state?.phase;

/** Sala privada, veto feito, os dois no freeze-time do primeiro round. Cada um fala com uma instância. */
async function duel(options = {}) {
  const [one, two] = [instance(options), instance(options)];
  const [a, b] = [new Tab(one), new Tab(two)];
  await a.ask(enter('CREATE_ROOM', 1));
  const { roomCode, token } = a.last('ROOM_CREATED')!;
  await b.ask(enter('JOIN_ROOM', 2, { roomCode: roomCode.toLowerCase() }));
  await a.ask();
  while (!a.last('VETO_STATE')!.veto.completed) {
    for (const tab of [a, b]) {
      const veto = tab.last('VETO_STATE')!;
      if (veto.yourTurn) await tab.ask({ type: 'VETO_BAN', mapId: veto.veto.available.find((id) => id !== MAP) });
      else await tab.ask();
    }
    await Promise.all([a.ask(), b.ask()]);
  }
  await run([a, b], () => phase(a) === 'FREEZE' && phase(b) === 'FREEZE');
  const [tr, ct] = a.last('FREEZE_START')!.side === 'TR' ? [a, b] : [b, a];
  return { a, b, tr, ct, roomCode, token, one, two };
}
const ready = async (tr: Tab, ct: Tab, trCall = 'DEFAULT', ctCall = 'DEFAULT') => {
  const { round } = tr.last('FREEZE_START')!;
  const buyType = round === 1 || round === 13 ? 'FORCE' : 'FULL';
  await tr.ask({ type: 'FREEZE_DECISION', round, buyType, opening: trCall });
  await ct.ask({ type: 'FREEZE_DECISION', round, buyType, opening: ctCall });
  await run([tr, ct], () => phase(tr) === 'LIVE' && phase(ct) === 'LIVE');
};

describe('partida pela função', () => {
  it('os dois veem o mesmo round, cada um do seu lado, e a chamada de um não chega ao outro', async () => {
    const { tr, ct } = await duel();
    await ready(tr, ct, 'RUSH_B', 'STACK_A');
    expect([tr.state!.opening, ct.state!.opening]).toEqual(['RUSH_B', 'STACK_A']);
    await run([tr, ct], () => ct.state!.match.roundElapsedSec > 6);
    // Os dois chamam no mesmo instante, em instâncias diferentes.
    await Promise.all([tr.ask({ type: 'QUICK_CALL', call: 'CONTATO', wanted: 'B' }), ct.ask({ type: 'QUICK_CALL', call: 'ROTACIONAR', wanted: 'B' })]);
    await run([tr, ct], () => tr.all('QUICK_CALL_ACK').length === 1 && ct.all('QUICK_CALL_ACK').length === 1);
    expect(tr.last('QUICK_CALL_ACK')).toMatchObject({ call: 'CONTATO', site: 'B' });
    expect(ct.last('QUICK_CALL_ACK')).toMatchObject({ call: 'ROTACIONAR', site: 'B' });
    await run([tr, ct], () => tr.last('FREEZE_START')!.round === 2 && ct.last('FREEZE_START')!.round === 2);
    // Mesmo placar, mesmos vivos, mesmo quadro final.
    const [mine, theirs] = [tr.state!.match, ct.state!.match];
    expect([mine.scoreTR, mine.scoreCT]).toEqual([theirs.scoreTR, theirs.scoreCT]);
    expect(mine.units.map((u) => [u.id, u.hp])).toEqual([...theirs.units.slice(5), ...theirs.units.slice(0, 5)].map((u) => [u.id, u.hp]));
    expect(tr.reader.t).toBe(ct.reader.t);
    // Antes do fim do round, nada do que um escolheu aparece para o outro.
    for (const [tab, secrets] of [[tr, ['STACK_A', '"ROTACIONAR"']], [ct, ['RUSH_B', '"CONTATO"']]] as const) {
      const heard = JSON.stringify(tab.log.slice(0, tab.log.findIndex((m) => m.type === 'FREEZE_START' && m.round === 2)));
      for (const secret of secrets) expect(heard).not.toContain(secret);
    }
    expect(tr.last('FREEZE_START')!.duel!.opening).toEqual({ you: 'RUSH_B', opponent: 'STACK_A' });
  }, LIMIT);

  it('pedido repetido pela rede vale uma vez, e resposta perdida chega na próxima', async () => {
    const { tr, ct } = await duel();
    await ready(tr, ct);
    await run([tr, ct], () => tr.state!.match.roundElapsedSec > 2);
    const again = tr.raw({ send: [[++tr.sent, { type: 'REQUEST_TIMEOUT' }]] });
    // A primeira resposta se perde: o cliente não a leu, e pergunta de novo igual.
    await tr.via.ask(JSON.parse(JSON.stringify(again)) as Record<string, unknown>, 'x');
    await tr.post(again);
    await ct.ask();
    expect(tr.all('TIMEOUT_SCHEDULED')).toHaveLength(1);
    expect(tr.last('TIMEOUT_SCHEDULED')!.timeoutsLeft).toEqual({ you: 3, opponent: 4 });
    expect(tr.all('ERROR')).toEqual([]);
  }, LIMIT);

  it('dois na fila viram uma partida só, e o ELO distante espera', async () => {
    const [one, two] = [instance(), instance()], [a, b, far] = [new Tab(one), new Tab(two), new Tab(one)];
    await far.ask({ ...enter('JOIN_QUEUE', 3), club: clubOf(3, { elo: 3000, division: 'ELITE' }) });
    await Promise.all([a.ask(enter('JOIN_QUEUE', 1)), b.ask(enter('JOIN_QUEUE', 2))]);
    expect(a.last('QUEUED')).toBeTruthy();
    // Os dois procuram no mesmo instante: a fila só entrega um par.
    await Promise.all([a.ask(), b.ask()]);
    await run([a, b, far], () => !!a.last('VETO_STATE') && !!b.last('VETO_STATE'));
    expect(a.room).toBe(b.room);
    expect(a.last('ROOM_JOINED')!.opponent.clubName).toBe(clubOf(2).clubName);
    expect(far.room).toBeUndefined();
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM rtm_ult_rooms');
    expect(rows[0].n).toBe(1);
  }, LIMIT);

  it('recusa versão velha, elenco inventado, sala cheia e código errado sem derrubar ninguém', async () => {
    const { roomCode, one } = await duel();
    const code = async (message: object) => { const tab = new Tab(one); await tab.ask(message); expect(tab.closed).toBe(true); return tab.last('ERROR')!.code; };
    expect(await code({ ...enter('CREATE_ROOM', 3), protocol: PROTOCOL - 1 })).toBe('OUTDATED');
    expect(await code({ ...enter('CREATE_ROOM', 3), club: { clubName: 'x', squad: ['a'] } })).toBe('BAD_SQUAD');
    expect(await code(enter('JOIN_ROOM', 3, { roomCode }))).toBe('ROOM_FULL');
    expect(await code(enter('JOIN_ROOM', 3, { roomCode: 'ZZZZZZ' }))).toBe('ROOM_NOT_FOUND');
    expect(await code({ type: 'REJOIN', protocol: PROTOCOL, roomCode, reconnectToken: 'chute' })).toBe('ROOM_NOT_FOUND');
    for (const junk of [null, {}, { conn: 'curta' }, { conn: randomUUID(), send: 'x' }, { conn: randomUUID(), ack: 0, send: [], room: "' OR 1=1" }]) {
      expect((await one.ask(junk, 'x')).reply).toMatchObject({ closed: true, out: [[1, { code: 'BAD_MESSAGE' }]] });
    }
    // Quem não tem a conexão da sala não lê a sala.
    const spy = new Tab(one);
    spy.room = roomCode;
    expect((await spy.ask()).out).toEqual([[1, expect.objectContaining({ code: 'REPLACED' })]]);
  }, LIMIT);

  it('sem a tabela diz que não foi ativado, e não cria nada', async () => {
    await db.exec('DROP TABLE rtm_ult_rooms, rtm_ult_queue');
    const { status, reply } = await instance().ask({ conn: randomUUID(), ack: 0, send: [[1, enter('CREATE_ROOM', 1)]] }, 'x');
    expect([status, reply.closed, (reply.out[0][1] as Of<'ERROR'>).code]).toEqual([503, true, 'ONLINE_OFF']);
    expect((await db.query("SELECT 1 FROM pg_tables WHERE tablename LIKE 'rtm_ult%'")).rows).toEqual([]);
  });
});

describe('pausa tática', () => {
  it('pedida no round espera o freeze, conta igual para os dois, e acaba quando os dois querem', async () => {
    const { tr, ct } = await duel();
    await ready(tr, ct);
    await tr.ask({ type: 'REQUEST_TIMEOUT' });
    await ct.ask({ type: 'REQUEST_TIMEOUT' });
    await run([tr, ct], () => tr.state!.pauseNext.opponent && ct.state!.pauseNext.opponent);
    const at = tr.state!.match.roundElapsedSec;
    await run([tr, ct], () => tr.state!.match.roundElapsedSec > at + 1);
    // As duas, uma depois da outra, no mesmo freeze-time.
    await run([tr, ct], () => phase(tr) === 'TIMEOUT' && phase(ct) === 'TIMEOUT');
    expect([tr.state!.pause!.by, ct.state!.pause!.by]).toEqual(['YOU', 'OPPONENT']);
    expect(tr.state!.match.round).toBe(ct.state!.match.round);
    await run([tr, ct], () => tr.state!.secondsLeft === 25 && ct.state!.secondsLeft === 25, 200);
    await tr.ask({ type: 'RESUME_TIMEOUT' });
    await run([tr, ct], () => ct.state!.pause?.ready.opponent === true);
    expect(phase(ct)).toBe('TIMEOUT');
    await ct.ask({ type: 'RESUME_TIMEOUT' });
    await run([tr, ct], () => ct.state!.pause?.by === 'YOU' && tr.state!.pause?.by === 'OPPONENT');
    expect(tr.state!.pause!.ready).toEqual({ you: false, opponent: false });
    // A segunda ninguém encerra: acaba sozinha em 30 s, e o freeze-time continua de onde estava.
    const started = now;
    await run([tr, ct], () => phase(tr) === 'FREEZE' && phase(ct) === 'FREEZE');
    expect(now - started).toBeGreaterThan(28_000);
    expect(now - started).toBeLessThan(32_000);
    expect(tr.state!.secondsLeft).toBeGreaterThanOrEqual(13);
  }, LIMIT);

  it('quatro por time: a quinta é recusada, e as do rival continuam lá', async () => {
    const { tr, ct } = await duel();
    for (let i = 0; i < 4; i++) {
      await tr.ask({ type: 'REQUEST_TIMEOUT' });
      await run([tr, ct], () => phase(tr) === 'TIMEOUT');
      await tr.ask({ type: 'RESUME_TIMEOUT' });
      await ct.ask({ type: 'RESUME_TIMEOUT' });
      await run([tr, ct], () => phase(tr) === 'FREEZE');
    }
    await tr.ask({ type: 'REQUEST_TIMEOUT' });
    expect(tr.last('ERROR')!.code).toBe('NO_TIMEOUTS');
    expect(tr.state!.timeoutsLeft).toEqual({ you: 0, opponent: 4 });
  }, LIMIT);
});

describe('queda e volta', () => {
  it('parou de perguntar: pausa técnica; recarregou a página: volta ao mesmo round, com placar e dinheiro', async () => {
    const { tr, ct, a, b, roomCode, token, two } = await duel();
    await ready(tr, ct);
    await run([tr, ct], () => a.last('FREEZE_START')!.round === 2 && phase(a) === 'FREEZE');
    await ready(tr, ct);
    await run([tr, ct], () => a.state!.match.roundElapsedSec > 8);
    // a some. Em poucos segundos b sabe, e o round para onde estava.
    await run([b], () => !!b.last('OPPONENT_DISCONNECTED'));
    expect(b.state!.match.paused).toBe(true);
    const frozen = b.state!.match;
    await run([b], () => b.last('OPPONENT_DISCONNECTED')!.graceSeconds <= 30);
    expect(b.state!.match.roundElapsedSec).toBe(frozen.roundElapsedSec);

    const back = new Tab(two);
    await back.ask({ type: 'REJOIN', protocol: PROTOCOL, roomCode, reconnectToken: token, delta: true });
    expect(back.last('ROOM_JOINED')).toMatchObject({ roomCode, token });
    const m = back.state!.match;
    expect([m.round, m.scoreTR, m.scoreCT, m.roundElapsedSec]).toEqual([frozen.round, frozen.scoreTR, frozen.scoreCT, frozen.roundElapsedSec]);
    expect(m.units.slice(0, 5).map((u) => [u.id, u.money, u.weapon, u.hp])).toEqual(frozen.units.slice(5).map((u) => [u.id, u.money, u.weapon, u.hp]));
    // Contagem curta para os dois antes de o round andar.
    expect(back.state!.resumeIn).toBe(3);
    await run([back, b], () => back.state!.resumeIn === 0 && b.state!.resumeIn === 0, 200);
    expect(b.last('OPPONENT_RECONNECTED')).toBeTruthy();
    await run([back, b], () => back.state!.match.roundElapsedSec > m.roundElapsedSec + 2);
    // A aba velha perdeu a vez e não a toma de volta.
    await a.ask();
    expect(a.closed && a.last('ERROR')!.code).toBe('REPLACED');
    await back.ask();
    expect(back.closed).toBe(false);
  }, LIMIT);

  it('fechar a página avisa na hora, e a mesma conexão que só engasgou volta sozinha', async () => {
    const { tr, ct, a, b } = await duel();
    await ready(tr, ct);
    await a.post(a.raw({ bye: true }));
    await b.ask();
    expect(b.last('OPPONENT_DISCONNECTED')).toBeTruthy();
    await a.ask();
    await run([a, b], () => phase(a) === 'LIVE' && !a.state!.match.paused && !b.state!.match.paused);
    expect(a.closed).toBe(false);
  }, LIMIT);

  it('quem não volta em 45 s perde; se os dois somem, ninguém perde', async () => {
    const first = await duel();
    await ready(first.tr, first.ct);
    await run([first.b], () => !!first.b.last('MATCH_END'));
    expect(first.b.last('MATCH_END')!.result).toMatchObject({ won: true, forfeit: true });
    const second = await duel();
    await ready(second.tr, second.ct);
    now += 80_000;
    await second.b.ask();
    expect(second.b.all('MATCH_END')).toEqual([]);
    expect(second.b.closed).toBe(true);
  }, LIMIT);
});

describe('treino contra a máquina', () => {
  it('ela veta, compra, chama e joga até o fim, sem valer nada', async () => {
    const me = new Tab(instance({ simSpeed: 4, vetoTurnMs: 1000 }));
    await me.ask(enter('CREATE_BOT', 1));
    const openings = new Set<string>();
    await run([me], () => !!me.last('MATCH_END'), 800, 8000);
    for (const f of me.all('FREEZE_START')) if (f.duel) openings.add(f.duel.opening.opponent);
    const { result } = me.last('MATCH_END')!;
    expect(result).toMatchObject({ practice: true, eloDelta: 0, coins: 0, points: 0, forfeit: false });
    expect(Math.max(result.scoreYou, result.scoreOpponent)).toBeGreaterThanOrEqual(13);
    // Não repete sempre a mesma abertura.
    expect(openings.size).toBeGreaterThan(3);
  }, LIMIT);

  it('a pausa acaba assim que você quiser', async () => {
    const me = new Tab(instance({ vetoTurnMs: 1000 }));
    await me.ask(enter('CREATE_BOT', 1));
    await run([me], () => phase(me) === 'FREEZE');
    await me.ask({ type: 'REQUEST_TIMEOUT' });
    await run([me], () => phase(me) === 'TIMEOUT' && me.state!.pause!.ready.opponent);
    await me.ask({ type: 'RESUME_TIMEOUT' });
    expect(phase(me)).toBe('FREEZE');
  }, LIMIT);
});

describe('a sala no banco', () => {
  it('guardada e reaberta a cada passo, joga exatamente o mesmo round', () => {
    const table = () => {
      const room = new Room('ABCDEF', ROOM_DEFAULTS);
      for (const seed of [1, 2]) room.addSeat(null, { ...verified(seed) }, false);
      room.phase = 'VETO';
      for (const id of ['de_dust2', 'de_nuke', 'de_inferno', 'de_train', 'de_ancient', 'de_anubis'] as const) room.ban(id);
      return { room, clockAt: 0, mail: new Map() };
    };
    const kept = table(), moved = unpackTable(packTable(kept), ROOM_DEFAULTS);
    let other = moved;
    const link = () => ({ room: null, seat: null, send: () => {}, congested: () => false, stand: () => {}, close: () => {} });
    // Só com alguém sentado o relógio anda.
    const seat = (t: typeof kept) => t.room.seats.forEach((s) => { s.client ??= link(); });
    for (let i = 0; i < 400; i++) {
      for (const t of [kept, other]) {
        seat(t);
        t.room.update(200);
      }
      if (i % 5 === 0) other = unpackTable(packTable(other), ROOM_DEFAULTS);
    }
    // Jogou de verdade: ou o round vai longe, ou já virou outro.
    expect(kept.room.match!.roundLog.length * 100 + kept.room.match!.roundElapsedSec).toBeGreaterThan(20);
    const { sim: a, ...mine } = kept.room.match!, { sim: b, ...theirs } = other.room.match!;
    expect(theirs).toEqual(mine);
    expect(b!.bots.map((x) => [x.x, x.z, x.hp])).toEqual(a!.bots.map((x) => [x.x, x.z, x.hp]));
  }, LIMIT);
});

describe('fila ranked e amistoso por código', () => {
  it('a fila ranked cria partida ranked, e sair no primeiro round custa a quem saiu e não rende a quem ficou', async () => {
    const [one, two] = [instance(), instance()], [a, b] = [new Tab(one), new Tab(two)];
    await Promise.all([a.ask(enter('JOIN_QUEUE', 1)), b.ask(enter('JOIN_QUEUE', 2))]);
    await run([a, b], () => !!a.last('ROOM_JOINED') && !!b.last('ROOM_JOINED'));
    for (const tab of [a, b]) expect(tab.last('ROOM_JOINED')).toMatchObject({ ranked: true, friendly: false });
    await run([a, b], () => phase(a) === 'FREEZE' && phase(b) === 'FREEZE');
    await a.ask({ type: 'LEAVE' });
    await run([b], () => !!b.last('MATCH_END'));
    const [ra, rb] = [a.last('MATCH_END')!.result, b.last('MATCH_END')!.result];
    expect(ra).toMatchObject({ ranked: true, won: false, forfeit: true });
    expect(rb).toMatchObject({ ranked: true, won: true, forfeit: true });
    expect(ra.friendly).toBeUndefined();
    expect(rb.friendly).toBeUndefined();
    expect(ra.eloDelta).toBeLessThan(0);
    expect(ra.points).toBe(-12);
    expect(rb).toMatchObject({ voided: 'EARLY', eloDelta: 0, points: 0 });
  }, LIMIT);

  it('criar sala e entrar por código é amistoso: não vale ELO, pontos nem moedas, nem na desistência', async () => {
    const [one, two] = [instance(), instance()], [a, b] = [new Tab(one), new Tab(two)];
    await a.ask(enter('CREATE_ROOM', 1));
    expect(a.last('ROOM_CREATED')).toMatchObject({ ranked: false, friendly: true });
    const { roomCode } = a.last('ROOM_CREATED')!;
    await b.ask(enter('JOIN_ROOM', 2, { roomCode }));
    await a.ask();
    for (const tab of [a, b]) expect(tab.last('ROOM_JOINED')).toMatchObject({ ranked: false, friendly: true });
    await run([a, b], () => phase(a) === 'FREEZE' && phase(b) === 'FREEZE');
    await a.ask({ type: 'LEAVE' });
    await run([b], () => !!b.last('MATCH_END'));
    for (const tab of [a, b]) {
      const { result } = tab.last('MATCH_END')!;
      expect(result).toMatchObject({ friendly: true, ranked: false, eloDelta: 0, coins: 0, points: 0 });
      expect(result.practice).toBeUndefined();
    }
  }, LIMIT);

  it('o amistoso guardado no banco continua amistoso depois de reabrir a sala', async () => {
    const room = new Room('ABCDEF', ROOM_DEFAULTS);
    room.friendly = true;
    const back = unpackTable(packTable({ room, clockAt: 0, mail: new Map() }), ROOM_DEFAULTS).room;
    expect([back.friendly, back.ranked]).toEqual([true, false]);
  });
});
