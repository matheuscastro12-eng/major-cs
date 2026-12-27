// /api/room de ponta a ponta com o driver do Neon de verdade: só a rede é trocada, por um Postgres em memória.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { neonConfig } from '@neondatabase/serverless';
import { afterAll, beforeAll, expect, test } from 'vitest';
import handler from '../api/room.js';
import { __resetRateLimitForTests } from './rate-limit.js';

process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
let pg: PGlite;
const before = neonConfig.fetchFunction;
/** Como o Neon responde por HTTP: todo valor em texto, com o tipo da coluna ao lado. */
const raw = new Proxy({}, { get: () => (v: string) => v }) as Record<number, (v: string) => string>;
beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(readFileSync(new URL('../scripts/migrations/2026-12-26-sala-com-amigo.sql', import.meta.url), 'utf8'));
  neonConfig.fetchFunction = async (_url: string, init: { body: string }) => {
    const { query, params } = JSON.parse(init.body) as { query: string; params: unknown[] };
    try {
      const r = await pg.query<unknown[]>(query, params, { rowMode: 'array', parsers: raw, serializers: raw as never });
      return Response.json({ fields: r.fields, rows: r.rows, rowCount: r.rows.length, command: 'SELECT', rowAsArray: true });
    } catch (e) { return Response.json({ message: (e as Error).message }, { status: 400 }); }
  };
});
afterAll(async () => { neonConfig.fetchFunction = before; await pg.close(); });

async function send(body: unknown, { method = 'POST', ip = '203.0.113.1' } = {}) {
  const out = { code: 0, body: {} as Record<string, never>, headers: {} as Record<string, string> };
  await handler({ method, body: body as Record<string, unknown>, headers: { 'x-forwarded-for': ip } }, {
    status: (code) => ({ json: (b) => { out.code = code; out.body = b as Record<string, never>; } }), setHeader: (k, v) => { out.headers[k] = v; },
  });
  return out;
}

test('criar, entrar, dar Pronto e virar a semana pela rota', async () => {
  const host = (await send({ action: 'criar', nick: 'Dono', clubId: 'furia' })).body, { code } = host;
  const guest = (await send(JSON.stringify({ action: 'entrar', code, nick: 'Amigo', clubId: 'mouz' }))).body;
  const pronto = (token: string) => send({ action: 'pronto', code, token, season: 1, week: 1 });
  expect((await pronto(host.token)).body.panel).toMatchObject({ week: 1 });
  const done = await pronto(guest.token);
  expect(done).toMatchObject({ code: 200, headers: { 'Cache-Control': 'no-store' }, body: { panel: { week: 2 } } });
  const { version } = done.body;
  expect((await send({ action: 'ver', code, token: host.token, since: version })).body).toMatchObject({ unchanged: true });
});

test('método, corpo e tamanho errados não chegam ao banco', async () => {
  expect((await send({}, { method: 'GET' })).code).toBe(405);
  expect((await send('{quebrado')).code).toBe(400);
  expect((await send(`"${'x'.repeat(9000)}"`)).code).toBe(413);
  expect((await send({ action: 'constructor', code: 'ABCDEF' })).code).toBe(401);
});

test('criar salas em série leva 429', async () => {
  __resetRateLimitForTests();
  const codes: number[] = [];
  for (let i = 0; i < 11; i++) codes.push((await send({ action: 'criar', nick: 'Dono', clubId: 'furia' }, { ip: '203.0.113.9' })).code);
  expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
  expect(codes[10]).toBe(429);
});
