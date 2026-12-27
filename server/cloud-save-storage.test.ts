// O save comprimido no banco e a conferência de vários saves num pedido só (CEN-310).
import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import cloudSave from '../api/cloud-save.js';
import { signAccountToken } from './auth.js';
import { openSave, packSave, packsSlot, sendSave } from './cloud-save-codec.js';
import { FakeNeonHttp, type SeenQuery } from './neon-fetch.mock.js';
import { captureRes } from './neon-http.mock.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

const SAVE = JSON.stringify({ rtm: 1, nome: 'Faísca ç 🏆', time: Array.from({ length: 200 }, (_, i) => ({ id: i, nick: `jogador${i}`, ovr: 70 + (i % 20) })) });
const b64 = (text: string) => gzipSync(text).toString('base64');

test('o save volta igual, letra por letra, e ocupa bem menos', () => {
  const stored = packSave(SAVE);
  assert.ok(stored.startsWith(`gz1:${Buffer.byteLength(SAVE)}:`));
  assert.ok(stored.length < SAVE.length / 3);
  assert.equal(openSave(stored), SAVE);
});

test('save antigo, gravado aberto, lápide e save pequeno passam sem mudar', () => {
  for (const text of ['', '{"a":1}', SAVE]) assert.equal(openSave(text), text);
  for (const text of ['', '{"a":1}']) assert.equal(packSave(text), text);
});

test('sendSave: comprimido só para quem sabe abrir, venha a linha aberta ou não', () => {
  for (const stored of [SAVE, packSave(SAVE)]) {
    assert.deepEqual(sendSave(stored, false), { data: SAVE });
    assert.deepEqual(sendSave(stored, true), { data: packSave(SAVE).split(':')[2], encoding: 'gzip-base64', originalBytes: Buffer.byteLength(SAVE) });
  }
  assert.deepEqual(sendSave('', true), { data: '' });
});

test('packsSlot: nem o site anterior, nem a prévia, nem com a chave desligada', () => {
  assert.equal(packsSlot('v3-manager', {}), true);
  assert.equal(packsSlot('v3-manager', { VERCEL_ENV: 'production' }), true);
  for (const slot of ['career', 'career-2', 'rtp', 'ultimate', 'online']) assert.equal(packsSlot(slot, {}), false, slot);
  assert.equal(packsSlot('v3-manager', { VERCEL_ENV: 'preview' }), false);
  assert.equal(packsSlot('v3-manager', { CLOUD_SAVE_GZIP: '0' }), false);
});

let seq = 0;
async function call(body: Record<string, unknown>, route: (q: SeenQuery) => Record<string, unknown>[] | undefined, paid = true) {
  const db = new FakeNeonHttp((q) => (q.text.startsWith('SELECT paid FROM rtm_accounts') ? [{ paid }] : route(q)));
  const undo = db.install();
  const res = captureRes();
  try {
    await cloudSave({ method: 'POST', body: { token: signAccountToken(`s${++seq}@example.com`), ...body }, headers: { 'x-forwarded-for': `203.0.113.${seq}` } }, res);
  } finally { undo(); }
  return { code: res.statusCode, body: res.body as Record<string, unknown>, db };
}

test('push: o que o navegador comprimiu é o que fica no banco, só nos slots do jogo novo', async () => {
  const wire = { data: b64(SAVE), encoding: 'gzip-base64', originalBytes: Buffer.byteLength(SAVE) };
  const written = async (body: Record<string, unknown>) => {
    const { code, db } = await call({ action: 'push', ...wire, ...body }, (q) => (q.text.startsWith('INSERT INTO rtm_saves') ? [{ updated_at: 5 }] : []));
    assert.equal(code, 200);
    return String(db.seen.find((q) => q.text.startsWith('INSERT INTO rtm_saves'))!.params[2]);
  };
  assert.equal(await written({ slot: 'v3-manager', base: 0 }), `gz1:${wire.originalBytes}:${wire.data}`);
  assert.equal(await written({ slot: 'career', updatedAt: 5 }), SAVE);
  // Apagar continua sendo gravar vazio.
  assert.equal(await written({ slot: 'v3-manager', base: 0, data: '', encoding: undefined }), '');
});

test('push recusado devolve o save da conta aberto, ou comprimido para quem pede', async () => {
  const bank = (q: SeenQuery) => (q.text.startsWith('SELECT data, updated_at') ? [{ data: packSave(SAVE), updated_at: 9 }] : []);
  const plain = await call({ action: 'push', slot: 'v3-solo', base: 3, data: '{}' }, bank);
  assert.deepEqual([plain.code, plain.body.data, plain.body.updatedAt], [409, SAVE, 9]);
  const small = await call({ action: 'push', slot: 'v3-solo', base: 3, data: '{}', accept: 'gzip-base64' }, bank);
  assert.deepEqual([small.code, small.body.encoding, small.body.data], [409, 'gzip-base64', b64(SAVE)]);
});

test('pull: o banco decide se o texto sai, e o cliente antigo recebe o JSON de sempre', async () => {
  const same = await call({ action: 'pull', slot: 'v3-ut', since: 9 }, (q) => (q.text.startsWith('SELECT CASE WHEN') ? [{ data: null, updated_at: 9 }] : []));
  assert.deepEqual(same.body, { unchanged: true, updatedAt: 9 });
  const old = await call({ action: 'pull', slot: 'v3-ut' }, (q) => (q.text.startsWith('SELECT CASE WHEN') ? [{ data: packSave(SAVE), updated_at: 9 }] : []));
  assert.deepEqual(old.body, { data: SAVE, updatedAt: 9 });
  assert.deepEqual((await call({ action: 'pull', slot: 'v3-ut' }, () => [])).body, { data: null, updatedAt: 0 });
});

test('pull-many: uma consulta de saves para todos, na ordem do pedido', async () => {
  const { code, body, db } = await call(
    { action: 'pull-many', accept: 'gzip-base64', saves: [{ slot: 'v3-ut', since: 9 }, { slot: 'v3-manager' }, { slot: 'v3-solo' }, { slot: 'v3-profile', since: 2 }, { slot: 'v3-manager-2' }] },
    (q) => (q.text.startsWith('SELECT slot, updated_at, fresh') ? [
      { slot: 'v3-manager', updated_at: 7, fresh: true, data: packSave(SAVE) },
      { slot: 'v3-manager-2', updated_at: 6, fresh: true, data: '' },
      { slot: 'v3-profile', updated_at: 4, fresh: true, data: null },
      { slot: 'v3-ut', updated_at: 9, fresh: false, data: null },
    ] : []),
  );
  assert.equal(code, 200);
  assert.deepEqual(body.saves, [
    { slot: 'v3-ut', unchanged: true, updatedAt: 9 },
    { slot: 'v3-manager', data: b64(SAVE), encoding: 'gzip-base64', originalBytes: Buffer.byteLength(SAVE), updatedAt: 7 },
    { slot: 'v3-solo', data: null, updatedAt: 0 },
    { slot: 'v3-profile', later: true },
    { slot: 'v3-manager-2', data: '', updatedAt: 6 },
  ]);
  assert.equal(db.texts().filter((t) => t.includes('FROM rtm_saves')).length, 1);
});

test('pull-many: slot desconhecido, lista vazia ou enorme e conta sem a vitalícia não leem save nenhum', async () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ slot: `v3-manager-${i}` }));
  for (const saves of [undefined, [], [{ slot: 'lixo' }], [null], many(40)]) {
    const { code, db } = await call({ action: 'pull-many', saves }, () => []);
    assert.equal(code, 400);
    assert.ok(!db.texts().some((t) => t.includes('FROM rtm_saves')));
  }
  assert.equal((await call({ action: 'pull-many', saves: [{ slot: 'v3-ut' }] }, () => [], false)).code, 403);
});
