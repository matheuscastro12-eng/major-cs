// O servidor ligado o tempo todo (scripts/ut-online-server.ts): salas na memória, fila num processo só e a entrega ao dono da sala.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { OnlineReply } from '../src/v3/engine/ut/pollSocket.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { RateSql } from './rate-limit.ts';
import { createOnline } from './ut-online.ts';
import { clubOf } from './wire.testkit.ts';

/** Um banco que não pode ser tocado: se a sala ou a fila encostarem nele, o teste cai. */
const noBank = (() => Promise.reject(new Error('o banco foi consultado'))) as unknown as RateSql;
const enter = (seed: number, type = 'JOIN_QUEUE', extra = {}) =>
  ({ conn: randomUUID() as string, ack: 0, send: [[1, { type, protocol: PROTOCOL, club: clubOf(seed), ...extra }]] });
const types = (reply: OnlineReply) => reply.out.map(([, m]) => m.type);

describe('salas e fila na memória', () => {
  /** Dois processos: a sala é do segundo quando `far` diz que sim. */
  function pair(far: boolean) {
    let now = 1_000_000;
    const clock = () => now, handed: string[] = [];
    const second = createOnline({ sql: noBank, clock, memory: { owns: () => far } });
    const first = createOnline({ sql: noBank, clock, memory: { owns: () => !far, hand: async (code, state) => { handed.push(code); second.adopt(code, state); } } });
    return { first, second, handed, pass: (ms: number) => { now += ms; } };
  }
  const say = async (online: ReturnType<typeof createOnline>, body: object) => (await online.ask(JSON.parse(JSON.stringify(body)) as Record<string, unknown>, '1.2.3.4')).reply;

  it.each([['neste processo', false], ['em outro processo', true]])('a fila pareia dois jogadores e a sala abre %s, sem tocar no banco', async (_, far) => {
    const { first, second, handed, pass } = pair(far), [a, b] = [enter(1), enter(2)];
    expect(types(await say(first, a))).toContain('QUEUED');
    expect(first.counts().queue).toBe(1);
    await say(first, b);
    pass(1100);
    const [toB, toA] = [await say(first, { conn: b.conn, ack: 0, send: [] }), await say(first, { conn: a.conn, ack: 0, send: [] })];
    expect(toA.room).toBeTruthy();
    expect(toB.room).toBe(toA.room);
    expect(handed).toEqual(far ? [toA.room] : []);
    const home = far ? second : first;
    expect(home.counts()).toMatchObject({ rooms: 1 });
    expect(first.counts().queue).toBe(0);
    for (const conn of [a.conn, b.conn]) {
      pass(400);
      const reply = await say(home, { conn, room: toA.room, ack: 0, send: [] });
      expect(reply.closed).toBeFalsy();
      expect(types(reply).length).toBeGreaterThan(0);
    }
  });

  it('sair da fila tira a pessoa dela, e quem não está nela recebe o fim', async () => {
    const { first } = pair(false), a = enter(1);
    await say(first, a);
    expect(types(await say(first, { conn: a.conn, ack: 0, send: [[2, { type: 'LEAVE_QUEUE' }]] }))).toEqual(['QUEUE_LEFT']);
    expect(first.counts().queue).toBe(0);
    expect((await say(first, { conn: a.conn, ack: 0, send: [] })).closed).toBe(true);
  });

  it('com o teto de salas batido, a próxima é recusada com aviso', async () => {
    const online = createOnline({ sql: noBank, clock: () => 1_000_000, maxRooms: 1, memory: {} });
    expect(types(await say(online, enter(1, 'CREATE_ROOM')))).toContain('ROOM_CREATED');
    expect((await say(online, enter(2, 'CREATE_ROOM'))).out[0][1]).toMatchObject({ type: 'ERROR', code: 'SERVER_FULL' });
  });
});

describe('scripts/ut-online-server.ts', () => {
  let child: ChildProcess | null = null;
  afterEach(() => { child?.kill('SIGKILL'); });

  it('sobe com dois processos, atende /health e CORS, abre sala por código, recusa fila sem conta e sai com SIGTERM', async () => {
    const run = child = spawn(process.execPath, ['scripts/ut-online-server.ts'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)), env: { PATH: process.env.PATH, PORT: '0', UT_WORKERS: '2', UT_ORIGINS: 'https://jogo.exemplo' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    run.stderr!.on('data', (d) => { log += d; });
    const base = await new Promise<string>((resolve, reject) => {
      run.stdout!.on('data', (d) => {
        log += d;
        const url = /http:\/\/127\.0\.0\.1:\d+/.exec(log);
        if (url) resolve(url[0]);
      });
      run.once('exit', () => reject(new Error(log)));
    });
    const health = async () => (await fetch(`${base}/health`)).json() as Promise<Record<string, unknown>>;
    expect(await health()).toMatchObject({ ok: true, storage: 'MEMORY', ranked: false, workers: 2, rooms: 0 });

    const preflight = (origin: string) => fetch(`${base}/api/ut-online`, { method: 'OPTIONS', headers: { Origin: origin } });
    expect((await preflight('https://jogo.exemplo')).headers.get('access-control-allow-origin')).toBe('https://jogo.exemplo');
    expect((await preflight('https://outro.exemplo')).headers.get('access-control-allow-origin')).toBeNull();
    expect((await fetch(`${base}/api/ut-online`)).status).toBe(405);
    expect((await fetch(`${base}/api/ut-online`, { method: 'POST', body: '{' })).status).toBe(400);

    const ask = async (body: object) => (await (await fetch(`${base}/api/ut-online`, { method: 'POST', body: JSON.stringify(body) })).json()) as OnlineReply;
    // Quatro salas caem nos dois processos, e quem entra pelo código acha a sala certa em qualquer um.
    for (let i = 0; i < 4; i++) {
      const created = (await ask(enter(1, 'CREATE_ROOM'))).out.map(([, m]) => m).find((m) => m.type === 'ROOM_CREATED')!;
      const joined = await ask(enter(2, 'JOIN_ROOM', { roomCode: created.roomCode.toLowerCase() }));
      expect(joined.room).toBe(created.roomCode);
    }
    expect(await health()).toMatchObject({ rooms: 4 });
    expect(types(await ask(enter(3)))).toEqual(['ERROR']);

    run.kill('SIGTERM');
    const [exit] = await once(run, 'exit') as [number | null];
    expect(exit, log).toBe(0);
  }, 60_000);
});
