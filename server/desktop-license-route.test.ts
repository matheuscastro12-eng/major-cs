// A rota do launcher contra o banco de mentira: quem entra pelo site entra por aqui, com a mesma senha e os mesmos limites.
import { randomBytes, scryptSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import account from '../api/account.js';
import license from '../api/desktop-license.js';
import { FakeNeonHttp, rateLimitRoute, type Row } from './neon-fetch.mock.js';
import { __resetRateLimitForTests } from './rate-limit.js';
import { issueAccountToken } from './session.js';

process.env.APP_SECRET = 'segredo-de-teste';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

const hash = (password: string) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`; };
const HASH = hash('senha-certa');
const conta = (extra: Row = {}): Row => ({ nick: 'fallen', pass_hash: HASH, is_founder: false, is_admin: false, paid: true, ...extra });

let uninstall = () => {};
afterEach(() => { uninstall(); vi.restoreAllMocks(); });

function banco(contas: Record<string, Row>, fora = false) {
  __resetRateLimitForTests();
  const limites = rateLimitRoute(new Map());
  uninstall = new FakeNeonHttp((q) => {
    const limite = limites(q);
    if (limite) return limite;
    if (fora) throw new Error('password authentication failed for user "neondb_owner"');
    if (!q.text.includes('FROM rtm_accounts WHERE email=')) return [];
    const linha = contas[String(q.params[0])];
    return linha ? [linha] : [];
  }).install();
}

async function pede(rota: typeof license | typeof account, body: unknown) {
  const out = { code: 0, body: {} as Record<string, unknown>, headers: {} as Record<string, unknown> };
  const corpo = { json: (b: unknown) => { out.body = b as Record<string, unknown>; }, end: () => {} };
  await (rota as typeof license)({ method: 'POST', body: body as string, headers: { 'x-forwarded-for': '203.0.113.7' } }, { status: (code) => { out.code = code; return corpo; }, setHeader: (k, v) => { out.headers[k] = v; } });
  return out;
}
const entra = (email: string, extra: Record<string, unknown> = {}) => pede(license, { action: 'login', email, password: 'senha-certa', deviceId: 'pc', ...extra });

it.each([['premium', {}], ['founder', { is_founder: true }], ['admin', { is_admin: true, paid: false }]])('assinante entra com a senha do site: %s', async (plan, extra) => {
  banco({ 'a@x.com': conta(extra) });
  const r = await entra(' A@X.com ');
  expect(r.code).toBe(200);
  expect(r.body.account).toEqual({ email: 'a@x.com', nick: 'fallen', plan });
  const renova = await pede(license, { action: 'refresh', licenseToken: r.body.licenseToken, deviceId: 'pc' });
  expect(renova.code).toBe(200);
});

it('conta sem acesso recebe o convite para assinar, e a licença aberta para na renovação', async () => {
  banco({ 'a@x.com': conta() });
  const { licenseToken } = (await entra('a@x.com')).body;
  uninstall();
  banco({ 'a@x.com': conta({ paid: false }) });
  expect((await entra('a@x.com')).body).toMatchObject({ ok: false, code: 'NO_PREMIUM' });
  expect((await pede(license, { action: 'refresh', licenseToken, deviceId: 'pc' })).code).toBe(403);
});

it('senha errada, conta que não existe e conta ainda sem senha respondem igual', async () => {
  banco({ 'a@x.com': conta(), 'nova@x.com': conta({ pass_hash: `setup:${HASH}` }) });
  const respostas = [await entra('a@x.com', { password: 'errada' }), await entra('ninguem@x.com'), await entra('nova@x.com')];
  expect(respostas.map((r) => r.code)).toEqual([401, 401, 401]);
  expect(new Set(respostas.map((r) => JSON.stringify(r.body))).size).toBe(1);
});

it('token de sessão que o servidor não sabe conferir não substitui a senha', async () => {
  banco({ 'a@x.com': conta() });
  const r = await entra('a@x.com', { password: undefined, sessionToken: 'qualquer-coisa' });
  expect(r.code).toBe(401);
  expect(r.body.licenseToken).toBeUndefined();
});

it('o token da conta do site entra no launcher; token de outro provedor não', async () => {
  banco({ 'a@x.com': conta() });
  const site = await entra('', { email: undefined, password: undefined, sessionToken: issueAccountToken('a@x.com', HASH) });
  expect(site.code).toBe(200);
  expect(site.body.account).toEqual({ email: 'a@x.com', nick: 'fallen', plan: 'premium' });

  process.env.SUPABASE_URL = 'https://outro.test';
  process.env.SUPABASE_ANON_KEY = 'chave';
  const fora = vi.spyOn(globalThis, 'fetch');
  try {
    fora.mockImplementation(async (url) => String(url).startsWith('https://outro.test')
      ? new Response(JSON.stringify({ email: 'a@x.com' }), { status: 200 })
      : Promise.reject(new Error('rede')));
    const r = await entra('', { email: undefined, password: undefined, sessionToken: 'token-de-outro-provedor' });
    expect(r.code).toBe(401);
    expect(r.body.licenseToken).toBeUndefined();
  } finally {
    delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY;
  }
});

it('banco fora do ar vira "tente de novo", sem contar o motivo interno', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  banco({}, true);
  const r = await entra('a@x.com');
  expect(r.code).toBe(503);
  expect(r.body.code).toBe('OFFLINE_REQUIRED');
  expect(JSON.stringify(r.body)).not.toContain('neondb_owner');
});

it('senha errada no site e no launcher soma no mesmo limite', async () => {
  banco({ 'a@x.com': conta() });
  for (let i = 0; i < 5; i++) {
    expect((await entra('a@x.com', { password: `errada-${i}` })).code).toBe(401);
    expect((await pede(account, { action: 'login', email: 'a@x.com', password: `errada-${i}` })).code).toBe(401);
  }
  const r = await entra('a@x.com');
  expect(r.code).toBe(429);
  expect(Number(r.headers['Retry-After'])).toBeGreaterThan(0);
});

it('corpo quebrado responde 400', async () => {
  banco({});
  expect((await pede(license, '{quebrado')).code).toBe(400);
  expect((await pede(license, { action: 'login', email: { a: 1 }, password: 7, deviceId: 'pc' })).code).toBe(400);
});
