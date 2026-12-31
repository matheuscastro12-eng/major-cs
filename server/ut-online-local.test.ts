// `npm run ut-online` no Node puro: sobe, responde a saúde, pareia dois jogadores de verdade e encerra limpo.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import type { OnlineReply } from '../src/v3/engine/ut/pollSocket.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import { clubOf } from './wire.testkit.ts';

let child: ChildProcess | null = null;
afterEach(() => { child?.kill('SIGKILL'); });

it('sobe sem tsx, atende /health e a fila, e sai com SIGTERM', async () => {
  // Sem as variáveis do ambiente: nem NODE_OPTIONS com um carregador, nem endereço de banco de verdade.
  const run = child = spawn(process.execPath, ['scripts/ut-online-local.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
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

  expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ ok: true, storage: 'PGLITE', rooms: 0, queue: 0 });
  expect((await fetch(`${base}/api/ut-online`)).status).toBe(405);
  expect((await fetch(`${base}/api/ut-online`, { method: 'POST', body: '{' })).status).toBe(400);

  const ask = async (body: object) => {
    const res = await fetch(`${base}/api/ut-online`, { method: 'POST', body: JSON.stringify(body) });
    expect(res.status).toBe(200);
    return (await res.json()) as OnlineReply;
  };
  const enter = (seed: number) => ({ conn: randomUUID(), ack: 0, send: [[1, { type: 'JOIN_QUEUE', protocol: PROTOCOL, club: clubOf(seed) }]] });
  const [a, b] = [enter(1), enter(2)];
  expect((await ask(a)).out.map(([, m]) => m.type)).toContain('QUEUED');
  expect((await (await fetch(`${base}/health`)).json()).queue).toBe(1);
  await ask(b);
  const found = await ask({ conn: b.conn, ack: 0, send: [] });
  expect(found.room).toBeTruthy();
  expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ rooms: 1, queue: 0 });

  run.kill('SIGTERM');
  const [exit] = await once(run, 'exit') as [number | null];
  expect(exit).toBe(0);
  await expect(fetch(`${base}/health`)).rejects.toThrow();
}, 120_000);
