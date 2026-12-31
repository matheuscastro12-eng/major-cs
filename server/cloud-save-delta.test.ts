// O envio só do que mudou, do jogo ao banco: o cliente e a rota de verdade, com Postgres em memória.
import { gunzipSync } from 'node:zlib';
import { neonConfig } from '@neondatabase/serverless';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { makeDelta } from '../src/state/cloudDelta';
import { CloudError, pullSave, pushSave, wrap } from '../src/state/cloudWire';
import { advanceCareerWeek, createFmCareer, stepCareerDay } from '../src/v3/engine/career/fmCareer';
import { signAccountToken } from './auth';
import { openSave, packSave } from './cloud-save-codec';
import { RecentSaves } from './cloud-save-delta';
import { captureRes } from './neon-http.mock';
import { openDb } from './pglite.testkit';

type Handler = typeof import('../api/cloud-save').default;
interface Sent { action: string; slot: string; bytes: number; keepalive: boolean; status: number }
let handler: Handler, db: Awaited<ReturnType<typeof openDb>>['db'], close: () => Promise<void>;
let sent: Sent[], reads: number, email: string, token: string, tests = 0;
/** Mexe no pedido antes de ele chegar, como um servidor anterior ou um defeito no caminho. */
let before: (body: Record<string, unknown>) => Response | void;

const first = advanceCareerWeek(createFmCareer('furia'));
const day = stepCareerDay(first).state;
const [one, two, week] = [first, day, advanceCareerWeek(day)].map((s) => JSON.stringify(s));
const box = (save: string, when = 1) => wrap({ device: 'Chrome 143, Windows', when }, save);
const SLOT = 'v3-manager';
const row = async () => (await db.query<{ data: string; updated_at: number }>('SELECT data, updated_at FROM rtm_saves WHERE email = $1 AND slot = $2', [email, SLOT])).rows[0];
/** Outra instância da função: a memória dela começa vazia. */
const coldStart = async () => {
  vi.resetModules();
  handler = (await import('../api/cloud-save')).default;
};
const post = async (body: Record<string, unknown>) => {
  const res = captureRes();
  await handler({ method: 'POST', body: { token, ...body }, headers: { 'x-forwarded-for': `10.1.0.${tests}` } }, res);
  return { code: res.statusCode, body: res.body as Record<string, unknown> };
};

beforeAll(async () => {
  process.env.APP_SECRET = 'test-secret';
  process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
  ({ db, close } = await openDb());
  await db.exec('CREATE TABLE rtm_accounts (email TEXT PRIMARY KEY, pass_hash TEXT, paid BOOLEAN); CREATE TABLE rtm_session_floor (email TEXT PRIMARY KEY, not_before TIMESTAMPTZ NOT NULL, tag TEXT)');
  const run = neonConfig.fetchFunction as (url: string, init: { body: string }) => Promise<Response>;
  neonConfig.fetchFunction = (url: string, init: { body: string }) => {
    if (/SELECT data/.test(init.body)) reads++;
    return run(url, init);
  };
});
afterAll(async () => { vi.unstubAllGlobals(); await close(); });
beforeEach(async () => {
  await coldStart();
  [sent, reads, before] = [[], 0, () => {}];
  email = `delta${++tests}@exemplo.test`;
  token = signAccountToken(email);
  await db.query('INSERT INTO rtm_accounts (email, paid) VALUES ($1, true)', [email]);
  vi.stubGlobal('fetch', async (_: string, init: { body: string; keepalive: boolean }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    let answer = before(body);
    if (!answer) {
      const r = await post(body);
      answer = Response.json(r.body, { status: r.code });
    }
    sent.push({ action: String(body.action), slot: String(body.slot), bytes: init.body.length, keepalive: init.keepalive, status: answer.status });
    return answer;
  });
});

it('um dia de carreira sobe em poucos KB, cabe no envio de quem fecha a aba, e o banco guarda o save inteiro no formato de sempre', async () => {
  const at = await pushSave(token, SLOT, box(one), 0);
  const next = await pushSave(token, SLOT, box(two, 2), at, true, one);
  expect(sent.map((x) => x.action)).toEqual(['push', 'push-delta']);
  expect(sent[0].bytes).toBeGreaterThan(100_000);
  expect(sent[1].bytes).toBeLessThan(5_000);
  expect(sent[1].keepalive).toBe(true);
  const { data, updated_at } = await row();
  expect(data).toBe(packSave(box(two, 2)));
  // Um servidor anterior lê exatamente isto.
  const [, bytes, body] = data.split(':');
  expect(gunzipSync(Buffer.from(body, 'base64')).toString()).toBe(box(two, 2));
  expect(Number(bytes)).toBe(Buffer.byteLength(box(two, 2)));
  expect(updated_at).toBe(next);
  expect(await pullSave(token, SLOT, 0)).toEqual({ at: next, data: box(two, 2) });
  // A base estava na memória da função: o save não saiu do banco para isso.
  expect(reads).toBe(0);
});

it('três envios em sequência, virando a semana, chegam iguais ao envio inteiro', async () => {
  let at = await pushSave(token, SLOT, box(one), 0);
  at = await pushSave(token, SLOT, box(two), at, false, one);
  await pushSave(token, SLOT, box(week), at, false, two);
  expect(sent.map((x) => [x.action, x.status])).toEqual([['push', 200], ['push-delta', 200], ['push-delta', 200]]);
  expect(sent[2].bytes).toBeLessThan(sent[0].bytes * 0.6);
  expect(openSave((await row()).data)).toBe(box(week));
});

it.each([['aberto', box(one)], ['gz1:', packSave(box(one))]])('save já gravado, %s, serve de base em outra instância, com uma leitura do banco', async (_, stored) => {
  await db.query('INSERT INTO rtm_saves (email, slot, data, updated_at) VALUES ($1, $2, $3, 50)', [email, SLOT, stored]);
  expect(await pullSave(token, SLOT, 0)).toEqual({ at: 50, data: box(one) });
  await pushSave(token, SLOT, box(two), 50, false, one);
  expect(sent.map((x) => [x.action, x.status])).toEqual([['pull', 200], ['push-delta', 200]]);
  expect(reads).toBe(1);
  expect((await row()).data).toBe(packSave(box(two)));
});

it('a conta andou: 409 com o save que está lá, e nada é gravado, com a base na memória ou não', async () => {
  for (const cold of [false, true]) {
    const old = (await row())?.updated_at ?? 0;
    const at = await pushSave(token, SLOT, box(one), old);
    // Outra instância gravou por cima; esta ainda lembra da versão anterior.
    await db.query('UPDATE rtm_saves SET data = $3, updated_at = $4 WHERE email = $1 AND slot = $2', [email, SLOT, packSave(box(week)), at + 9]);
    if (cold) await coldStart();
    const e = await pushSave(token, SLOT, box(two), at, false, one).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(CloudError);
    expect(e).toMatchObject({ status: 409, there: { at: at + 9, data: box(week) } });
    expect(sent.at(-1)!.action).toBe('push-delta');
    expect(await row()).toEqual({ data: packSave(box(week)), updated_at: at + 9 });
  }
});

it('dois envios com a mesma base ao mesmo tempo: só um passa', async () => {
  const at = await pushSave(token, SLOT, box(one), 0);
  const all = await Promise.allSettled([pushSave(token, SLOT, box(two), at, false, one), pushSave(token, SLOT, box(week), at, false, one)]);
  expect(all.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
});

it('base com a mesma versão e outro conteúdo: o servidor não grava, pede o save inteiro, e ele chega', async () => {
  const at = await pushSave(token, SLOT, box(one), 0);
  await pushSave(token, SLOT, box(week), at, false, two);
  expect(sent.map((x) => [x.action, x.status])).toEqual([['push', 200], ['push-delta', 422], ['push', 200]]);
  expect(openSave((await row()).data)).toBe(box(week));
});

it('receita estragada ou ausente nunca encosta no que está gravado', async () => {
  const at = await pushSave(token, SLOT, box(one), 0), was = await row();
  const delta = JSON.stringify(makeDelta(one, box(two)));
  for (const bad of [{}, { delta: '' }, { delta: '[]', hash: 'x' }, { delta, hash: '0'.repeat(64) }, { delta: '{', hash: '' }, { delta: 'AAAA', encoding: 'gzip-base64', originalBytes: 9 }]) {
    expect((await post({ action: 'push-delta', slot: SLOT, base: at, ...bad })).code).toBe(422);
  }
  for (const bad of [{ base: 0 }, { base: undefined }, { base: -1 }, { slot: 'career' }]) expect((await post({ action: 'push-delta', slot: SLOT, base: at, delta, ...bad })).code).toBe(400);
  expect(await row()).toEqual(was);
});

it('servidor anterior, ou com defeito no caminho novo: vai o save inteiro na mesma hora', async () => {
  let at = await pushSave(token, SLOT, box(one), 0);
  for (const status of [400, 413, 500]) {
    before = (body) => (body.action === 'push-delta' ? Response.json({ error: 'ação desconhecida' }, { status }) : undefined);
    at = await pushSave(token, SLOT, box(two, status), at, false, one);
    expect(sent.at(-1)!.action).toBe('push');
    expect(openSave((await row()).data)).toBe(box(two, status));
  }
});

it('sem rede, sessão encerrada ou excesso de pedidos: não insiste com o save inteiro', async () => {
  const at = await pushSave(token, SLOT, box(one), 0);
  for (const status of [401, 403, 429]) {
    sent = [];
    before = () => Response.json({}, { status });
    await expect(pushSave(token, SLOT, box(two), at, false, one)).rejects.toMatchObject({ status });
    expect(sent).toHaveLength(1);
  }
});

it('o jogo já aberto no navegador, que só conhece push, continua gravando entre envios do jogo novo', async () => {
  let at = await pushSave(token, SLOT, box(one), 0);
  at = await pushSave(token, SLOT, box(two), at, false, one);
  const old = await post({ action: 'push', slot: SLOT, base: at, data: box(week) });
  expect(old.code).toBe(200);
  expect((await post({ action: 'pull', slot: SLOT })).body.data).toBe(box(week));
  // E apagar continua sendo gravar vazio.
  const gone = await post({ action: 'push', slot: SLOT, base: old.body.updatedAt, data: '' });
  expect(gone.body.deleted).toBe(true);
  expect((await post({ action: 'push-delta', slot: SLOT, base: gone.body.updatedAt, delta: '[]', hash: '' })).code).toBe(422);
  expect((await row()).data).toBe('');
});

it('a memória da função tem teto, e só responde pela versão pedida', () => {
  const recent = new RecentSaves(100);
  recent.put('a', 1, 'x'.repeat(60));
  expect([recent.get('a', 1)?.length, recent.get('a', 2)]).toEqual([60, null]);
  recent.put('b', 1, 'y'.repeat(60));
  expect([recent.get('a', 1), recent.get('b', 1)?.length]).toEqual([null, 60]);
  recent.put('c', 1, 'z'.repeat(101));
  expect([recent.get('c', 1), recent.get('b', 1)?.length]).toEqual([null, 60]);
  recent.drop('b');
  recent.put('d', 1, 'w'.repeat(100));
  expect(recent.get('d', 1)?.length).toBe(100);
});
