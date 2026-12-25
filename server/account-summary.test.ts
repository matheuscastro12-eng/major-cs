// "Sua conta": o resumo que o servidor manda, a sessão nova de quem cria a senha e o aviso de que existe conta.
import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';
import test from 'node:test';
import account from '../api/account.js';
import type { AccountSummary } from './account-summary.js';
import { signAccountToken, verifyAccountToken } from './auth.js';
import { FakeNeonHttp, rateLimitRoute, type Row } from './neon-fetch.mock.js';
import { checkoutKey } from './purchase-event.js';
import { __resetRateLimitForTests } from './rate-limit.js';
import { makeSetupHash } from './setup-password.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

const EMAIL = 'dona@exemplo.test';
/** Em texto: o banco falso não sabe devolver data. */
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T12:00:00.000Z`;
const ms = (n: number) => Date.parse(day(n));

async function call(req: { method: string; url?: string; body?: Record<string, unknown> }) {
  const out = { code: 0, body: {} as Record<string, unknown> };
  await account({ ...req, headers: { 'x-forwarded-for': '203.0.113.7' } }, { status: (code) => ({ json: (b) => { out.code = code; out.body = JSON.parse(JSON.stringify(b)) as Record<string, unknown>; } }), setHeader: () => {} });
  return out;
}
/** Cada tabela que o resumo lê, pelo começo da consulta. */
async function summary(tables: { account?: Row; cards?: Row[]; pix?: Row[]; orders?: Row[]; saves?: Row[]; events?: Row[] | 'fora' }, token = signAccountToken(EMAIL)) {
  __resetRateLimitForTests();
  const limit = rateLimitRoute(new Map());
  const db = new FakeNeonHttp((q) => {
    const at = (start: string) => q.text.startsWith(start);
    if (at('SELECT a.created_at')) return tables.account ? [{ courtesy_at: null, payment_method: null, ...tables.account }] : [];
    if (at('SELECT session_id AS corr')) return tables.cards ?? [];
    if (at('SELECT correlation_id AS corr, min')) return tables.pix ?? [];
    if (at('SELECT correlation_id AS corr, tier')) return tables.orders ?? [];
    if (at('SELECT slot, updated_at::float8')) return tables.saves ?? [];
    if (at("SELECT data->>'ck'")) {
      if (tables.events === 'fora') throw new Error('relation "events" does not exist');
      return tables.events ?? [];
    }
    return limit(q) ?? [];
  });
  const uninstall = db.install();
  try {
    const r = await call({ method: 'POST', body: { action: 'summary', token } });
    return { ...r, body: r.body as unknown as AccountSummary, seen: db.texts() };
  } finally { uninstall(); }
}

test('sem sessão, ou sem conta, não há resumo', async () => {
  assert.equal((await summary({ account: { created_at: day(3) } }, 'lixo')).code, 401);
  assert.equal((await summary({})).code, 401);
});

test('junta tudo que a pessoa pagou, do mais novo para o mais velho, e o valor só aparece quando se sabe qual foi', async () => {
  const pix = `rtm-${EMAIL}-1793700000`;
  const { code, body } = await summary({
    account: { created_at: day(3), payment_method: 'pix' },
    pix: [{ corr: pix, at: day(3) }],
    cards: [{ corr: 'cs_test_1', at: day(5) }],
    orders: [{ corr: `ultcoins:${EMAIL}:1`, tier: 'p30', cents: 3000, method: 'stripe', at: day(9) }, { corr: `ultcoins:${EMAIL}:2`, tier: 'pass-s2', cents: 3000, method: 'pix', at: day(7) }],
    events: [{ ck: checkoutKey(pix), cents: 2000 }],
    saves: [{ slot: 'career', ms: 10, bytes: 900 }, { slot: 'v3-manager', ms: 20, bytes: 700_000 }],
  });
  assert.equal(code, 200);
  assert.deepEqual(body.payments.map(({ at, item, method, cents }) => [new Date(at).getUTCDate(), item, method, cents]), [
    [9, 'coins', 'card', 3000],
    [7, 'pass', 'pix', 3000],
    [5, 'account', 'card', null],
    [3, 'account', 'pix', 2000],
  ]);
  assert.equal(body.createdAt, ms(3));
  assert.deepEqual(body.saves, [{ slot: 'career', updatedAt: 10, bytes: 900 }, { slot: 'v3-manager', updatedAt: 20, bytes: 700_000 }]);
  assert.ok(!JSON.stringify(body).includes(EMAIL), 'o número da cobrança leva o e-mail, e não pode sair');
});

test('cortesia e conta de antes dos registros aparecem sem inventar valor', async () => {
  const gift = await summary({ account: { created_at: day(1), payment_method: 'admin', courtesy_at: day(2) } });
  assert.deepEqual(gift.body.payments, [{ reference: 'gift', at: ms(2), item: 'account', method: 'gift', cents: null }]);
  const old = await summary({ account: { created_at: day(1), payment_method: 'stripe' } });
  assert.deepEqual(old.body.payments, [{ reference: 'account', at: ms(1), item: 'account', method: 'card', cents: null }]);
  assert.deepEqual((await summary({ account: { created_at: day(1) } })).body.payments, []);
  const coins = await summary({ account: { created_at: day(1) }, orders: [{ corr: 'ultcoins:1', tier: 'p10', cents: 0, method: 'pix', at: day(4) }] });
  assert.deepEqual(coins.body.payments.map(({ item, method, cents }) => [item, method, cents]), [['coins', 'gift', null]]);
});

test('sem a tabela do funil, o resumo sai sem os valores', async () => {
  const { code, body } = await summary({ account: { created_at: day(3) }, cards: [{ corr: 'cs_test_1', at: day(5) }], events: 'fora' });
  assert.equal(code, 200);
  assert.equal(body.payments[0].cents, null);
});

test('baixar os dados sem o texto dos saves: eles vêm um por vez, e a resposta não passa do teto', async () => {
  __resetRateLimitForTests();
  const limit = rateLimitRoute(new Map());
  const db = new FakeNeonHttp((q) => {
    if (q.text.startsWith('SELECT email, nick, pass_hash')) return [{ email: EMAIL, nick: 'Dona', pass_hash: 'x', paid: true, is_founder: true, founder_no: 2, created_at: day(1) }];
    if (q.text.includes('FROM rtm_saves')) return [{ slot: 'v3-manager', updated_at: 20, ...(q.text.includes('data') ? { data: '{"a":1}' } : {}) }];
    return limit(q) ?? [];
  });
  const uninstall = db.install();
  try {
    const ask = (more: Record<string, unknown>) => call({ method: 'POST', body: { action: 'export', token: signAccountToken(EMAIL), ...more } });
    assert.deepEqual((await ask({ light: true })).body.cloudSaves, [{ slot: 'v3-manager', updatedAt: 20 }]);
    assert.deepEqual((await ask({})).body.cloudSaves, [{ slot: 'v3-manager', data: '{"a":1}', updatedAt: 20 }]);
  } finally { uninstall(); }
});

test('o preço diz se há conta neste endereço, sem tocar no banco', async () => {
  const url = process.env.DATABASE_URL;
  const db = new FakeNeonHttp();
  const uninstall = db.install();
  try {
    assert.equal((await call({ method: 'GET', url: '/api/account?price=1' })).body.accounts, true);
    delete process.env.DATABASE_URL;
    const r = await call({ method: 'GET', url: '/api/account?price=1' });
    assert.deepEqual([r.code, r.body.accounts], [200, false]);
    assert.equal(db.seen.length, 0);
  } finally { process.env.DATABASE_URL = url; uninstall(); }
});

test('quem cria a senha recebe uma sessão nova, e só com a chave do navegador que pagou', async () => {
  __resetRateLimitForTests();
  const limit = rateLimitRoute(new Map());
  const key = 'ab'.repeat(20);
  const stored = makeSetupHash(key, (pw) => `sal:${scryptSync(pw, 'sal', 64).toString('hex')}`);
  const db = new FakeNeonHttp((q) => {
    if (q.text.startsWith('SELECT pass_hash FROM rtm_accounts')) return [{ pass_hash: stored }];
    if (q.text.startsWith('UPDATE rtm_accounts SET pass_hash')) return [{ email: EMAIL }];
    return limit(q) ?? [];
  });
  const uninstall = db.install();
  try {
    const create = (setupKey: string) => call({ method: 'POST', body: { action: 'setPassword', token: signAccountToken(EMAIL), password: 'uma-senha-nova', nick: 'Dona', setupKey } });
    const refused = await create('cd'.repeat(20));
    assert.deepEqual([refused.code, refused.body.token], [403, undefined]);
    const done = await create(key);
    assert.deepEqual([done.code, done.body.nick], [200, 'Dona']);
    assert.equal(verifyAccountToken(String(done.body.token)), EMAIL);
  } finally { uninstall(); }
});
