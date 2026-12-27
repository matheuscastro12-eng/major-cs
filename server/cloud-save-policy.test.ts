// Save na nuvem (O0-29): updatedAt limitado, allowlist de slots e 409 quando o
// servidor tem versão mais nova (antes: ok:true e perda silenciosa).
import assert from 'node:assert/strict';
import test from 'node:test';
import cloudSave from '../api/cloud-save.js';
import { signAccountToken } from './auth.js';
import { CLOUD_MAX_FUTURE_MS, clampUpdatedAt, cloudSlotAllowed } from './cloud-save-policy.js';
import { FakeNeonHttp, type SeenQuery } from './neon-fetch.mock.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

test('clampUpdatedAt: futuro vira agora+5min; lixo vira agora', () => {
  const now = 1_700_000_000_000;
  assert.equal(clampUpdatedAt(9e15, now), now + CLOUD_MAX_FUTURE_MS);
  assert.equal(clampUpdatedAt(now - 1000, now), now - 1000);
  assert.equal(clampUpdatedAt('abc', now), now);
  assert.equal(clampUpdatedAt(-5, now), now);
  assert.equal(clampUpdatedAt(undefined, now), now);
});

test('cloudSlotAllowed: só os slots do jogo', () => {
  for (const ok of ['career', 'career-2', 'career-5', 'rtp', 'online', 'ultimate', 'v3-profile', 'v3-manager', 'v3-manager-2', 'v3-manager-5', 'v3-solo', 'v3-ut']) assert.ok(cloudSlotAllowed(ok), ok);
  for (const bad of ['career-6', 'career-99', 'lixo', 'career ', '', 'ultimate2', 'v3', 'v3-', 'v3-career', 'v3-ut-2', 'v3-manager-1', 'v3-manager-6', 'v3-solo-2', 'x'.repeat(40)]) assert.ok(!cloudSlotAllowed(bad), bad);
});

// banco de 1 linha por slot com a semântica do UPSERT condicional da rota
function setup(stored: { updatedAt: number } | null) {
  const inserts: SeenQuery[] = [];
  const row = stored ? { ...stored } : null;
  const db = new FakeNeonHttp((q) => {
    if (q.text.startsWith('SELECT paid FROM rtm_accounts')) return [{ paid: true }];
    if (q.text.startsWith('INSERT INTO rtm_saves')) {
      inserts.push(q);
      const incoming = Number(q.params[3]);
      const poisonedAfter = Number(q.params[4]);
      if (!row || incoming >= row.updatedAt || row.updatedAt > poisonedAfter) {
        if (row) row.updatedAt = incoming;
        return [{ updated_at: incoming }];
      }
      return [];
    }
    if (q.text.startsWith('SELECT updated_at FROM rtm_saves')) return row ? [{ updated_at: row.updatedAt }] : [];
    return [];
  });
  return { inserts, row, uninstall: db.install() };
}

let ipSeq = 0;
async function push(body: Record<string, unknown>) {
  const out = { code: 0, body: {} as Record<string, unknown> };
  ipSeq += 1;
  await cloudSave({ method: 'POST', body: { action: 'push', token: signAccountToken(`p${ipSeq}@example.com`), data: '', ...body }, headers: { 'x-forwarded-for': `198.51.100.${ipSeq}` } }, {
    status: (code: number) => ({ json: (b: unknown) => { out.code = code; out.body = b as Record<string, unknown>; } }),
    setHeader: () => {},
  });
  return out;
}

test('push com relógio adiantado grava no máximo agora+5min', async () => {
  const { inserts, uninstall } = setup(null);
  try {
    const before = Date.now();
    const r = await push({ slot: 'career', updatedAt: 9e15 });
    assert.equal(r.code, 200);
    assert.ok(Number(inserts[0].params[3]) <= before + CLOUD_MAX_FUTURE_MS + 5_000);
  } finally { uninstall(); }
});

test('push mais velho que o servidor dá 409 com o timestamp atual (não some em silêncio)', async () => {
  const serverTs = Date.now() - 1_000;
  const { uninstall } = setup({ updatedAt: serverTs });
  try {
    const r = await push({ slot: 'career-2', updatedAt: serverTs - 60_000 });
    assert.equal(r.code, 409);
    assert.equal(r.body.conflict, true);
    assert.equal(r.body.updatedAt, serverTs);
  } finally { uninstall(); }
});

test('linha envenenada (updated_at no futuro distante) aceita ser sobrescrita', async () => {
  const { row, uninstall } = setup({ updatedAt: 9e15 });
  try {
    const r = await push({ slot: 'ultimate', updatedAt: Date.now() });
    assert.equal(r.code, 200);
    assert.ok(row && row.updatedAt < 9e15);
  } finally { uninstall(); }
});

test('slot desconhecido dá 400 e não grava', async () => {
  const { inserts, uninstall } = setup(null);
  try {
    assert.equal((await push({ slot: 'meu-slot-infinito-123' })).code, 400);
    assert.equal(inserts.length, 0);
  } finally { uninstall(); }
});

// ── Jogo novo: só grava quem descende do que está na conta ───────────────────

/** Uma linha de rtm_saves, com o que cada instrução da rota faz nela. */
function account(row: { data: string; at: number } | null = null) {
  const bank = { row };
  const db = new FakeNeonHttp(({ text, params }) => {
    if (text.startsWith('SELECT paid FROM rtm_accounts')) return [{ paid: true }];
    if (text.startsWith('INSERT INTO rtm_saves')) {
      const [, , data, at, poisonedAfter] = params as [string, string, string, string, string?];
      if (bank.row && (text.includes('DO NOTHING') || !(Number(at) >= bank.row.at || bank.row.at > Number(poisonedAfter)))) return [];
      bank.row = { data, at: Number(at) };
      return [{ updated_at: bank.row.at }];
    }
    if (text.startsWith('UPDATE rtm_saves')) {
      const [data, at, , , base] = params as string[];
      if (bank.row?.at !== Number(base)) return [];
      bank.row = { data, at: Number(at) };
      return [{ updated_at: bank.row.at }];
    }
    if (/^SELECT (data, )?updated_at FROM rtm_saves/.test(text)) return bank.row ? [{ data: bank.row.data, updated_at: bank.row.at }] : [];
    return [];
  });
  return { bank, uninstall: db.install() };
}
const save = (n: number) => JSON.stringify({ rtm: 1, n });

test('com base: o primeiro save entra, o seguinte entra por cima do que conhece, e a versão sempre anda', async () => {
  const { bank, uninstall } = account();
  try {
    const first = await push({ slot: 'v3-manager', base: 0, data: save(1) });
    assert.equal(first.code, 200);
    // A mesma hora do relógio, ou um relógio que voltou: a versão nova é maior assim mesmo.
    const ahead = Date.now() + 60_000;
    bank.row = { data: save(1), at: ahead };
    const second = await push({ slot: 'v3-manager', base: ahead, data: save(2) });
    assert.equal(second.code, 200);
    assert.equal(second.body.updatedAt, ahead + 1);
    assert.deepEqual(bank.row, { data: save(2), at: ahead + 1 });
  } finally { uninstall(); }
});

test('com base que não bate: nada é gravado e a resposta traz o save da conta', async () => {
  const there = { data: save(7), at: Date.now() - 5_000 };
  const { bank, uninstall } = account({ ...there });
  try {
    for (const base of [0, there.at - 1, there.at + 1]) {
      const r = await push({ slot: 'v3-manager', base, updatedAt: Date.now() + 1e6, data: save(8) });
      assert.equal(r.code, 409, String(base));
      assert.deepEqual(r.body, { error: 'conflict', conflict: true, updatedAt: there.at, data: there.data });
      assert.deepEqual(bank.row, there);
    }
  } finally { uninstall(); }
});

test('a conta perdeu a linha: quem lembra de uma versão antiga não grava às cegas, e recomeça do zero', async () => {
  const { bank, uninstall } = account();
  try {
    const r = await push({ slot: 'v3-solo', base: 123, data: save(1) });
    assert.equal(r.code, 409);
    assert.deepEqual([r.body.updatedAt, r.body.data], [0, null]);
    assert.equal(bank.row, null);
    assert.equal((await push({ slot: 'v3-solo', base: 0, data: save(1) })).code, 200);
  } finally { uninstall(); }
});

test('save do jogo novo sem base, ou com base que não é versão, é recusado', async () => {
  const there = { data: save(7), at: Date.now() - 5_000 };
  const { bank, uninstall } = account({ ...there });
  try {
    for (const base of [undefined, null, -1, 1.5, '0', {}]) assert.equal((await push({ slot: 'v3-ut', base, data: save(8) })).code, 400, String(base));
    assert.deepEqual(bank.row, there);
  } finally { uninstall(); }
});

test('site anterior: sem base, vale o relógio, e o 409 dele não muda', async () => {
  const at = Date.now() - 60_000;
  const { bank, uninstall } = account({ data: save(1), at });
  try {
    assert.equal((await push({ slot: 'career', updatedAt: at + 1, data: save(2) })).code, 200);
    assert.deepEqual(bank.row, { data: save(2), at: at + 1 });
    const late = await push({ slot: 'career', updatedAt: at, data: save(3) });
    assert.deepEqual([late.code, late.body], [409, { error: 'conflict', conflict: true, updatedAt: at + 1 }]);
    assert.deepEqual(bank.row, { data: save(2), at: at + 1 });
  } finally { uninstall(); }
});

test('mil gravações de cinco aparelhos: toda troca foi feita por quem tinha visto o que estava lá', async () => {
  const { bank, uninstall } = account();
  // Sorteio com semente: a falha se repete.
  let seed = 20261224;
  const roll = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 4294967296) * n); };
  const devices = Array.from({ length: 5 }, () => ({ at: 0, data: null as string | null }));
  try {
    for (let n = 1; n <= 1000; n++) {
      const d = devices[roll(5)];
      const before = bank.row && { ...bank.row };
      const r = await push({ slot: 'v3-manager', base: d.at, data: save(n) });
      if (r.code === 200) {
        assert.equal(d.data, before?.data ?? null, 'trocou um save que não conhecia');
        assert.ok(bank.row!.at > (before?.at ?? 0));
        Object.assign(d, { at: bank.row!.at, data: save(n) });
      } else {
        assert.equal(r.code, 409);
        assert.deepEqual(bank.row, before);
        // Recebe o da conta e, às vezes, só fica sabendo depois.
        if (roll(3)) Object.assign(d, { at: r.body.updatedAt, data: r.body.data });
      }
    }
  } finally { uninstall(); }
});
