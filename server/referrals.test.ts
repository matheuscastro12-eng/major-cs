// A indicação contra um Postgres de verdade: as rotas da conta, os webhooks e a migration, sem nada de mentira no meio.
import type { PGlite } from '@electric-sql/pglite';
import { neon } from '@neondatabase/serverless';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import account from '../api/account.js';
import adminAccounts from '../api/admin-accounts.js';
import liveops from '../api/liveops.js';
import { ensureCrmSchema, grantPremium, revokePremium } from './admin-crm.js';
import { signAccountToken } from './auth.js';
import { captureRes } from './neon-http.mock.js';
import { openDb } from './pglite.testkit.js';
import { inviteStatus, isInviteCode, mailbox, recordReferral, settleDue } from './referrals.js';
import { tweetId } from './support-post.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
process.env.ADMIN_PASSWORD = 'senha-mestra-de-teste';
for (const k of ['RESEND_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'STRIPE_SECRET_KEY', 'OPENPIX_APP_ID']) delete process.env[k];

const MIGRATION = readFileSync('scripts/migrations/2026-12-26-referrals.sql', 'utf8'),
  sql = neon(process.env.DATABASE_URL),
  KEY = 'c'.repeat(64);
let db: PGlite, close: () => Promise<void>, ip = 0;

type Body = Record<string, unknown>;
async function call(body: Body, route: typeof account = account) {
  const res = captureRes();
  // Um endereço por pedido: o limite por IP tem os próprios testes.
  await route({ method: 'POST', url: '/api/account', body, headers: { 'x-forwarded-for': `10.0.${ip >> 8}.${ip++ & 255}` } }, res);
  return { code: res.statusCode, body: res.body as Body };
}
const count = async (query: string, ...params: unknown[]) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${query}`, params)).rows[0].n;
const invite = async (email: string) => (await call({ action: 'invite', email })).body as { code: string; secret: string };
/** Um amigo chega pelo link, se cadastra e paga, como o webhook grava. `days`: há quantos dias. */
async function friend(email: string, code: string | null, days = 0, by: 'pix' | 'stripe' = 'pix') {
  expect((await call({ action: 'emailSignup', email, setupKey: KEY, ...(code && { invite: code }) })).code).toBe(200);
  await pay(email, days, by);
}
async function pay(email: string, days = 0, by: 'pix' | 'stripe' = 'pix') {
  await db.query(`INSERT INTO rtm_accounts (email, pass_hash, paid, payment_method) SELECT email, pass_hash, true, $2 FROM rtm_pending_signups WHERE email = $1`, [email, by]);
  await db.query(`DELETE FROM rtm_pending_signups WHERE email = $1`, [email]);
  await db.query(`INSERT INTO rtm_paid_emails (email) VALUES ($1) ON CONFLICT DO NOTHING`, [email]);
  await db.query(`UPDATE rtm_referrals SET created_at = now() - make_interval(days => $2::int, hours => 1) WHERE referred_email = $1`, [email, days]);
  if (by === 'pix') await db.query(`INSERT INTO rtm_webhook_events (provider, event_key, correlation_id, created_at) VALUES ('woovi', $1, 'rtm-' || $1 || '-1766400000', now() - make_interval(days => $2::int))`, [email, days]);
  else await db.query(`INSERT INTO rtm_payment_sessions (session_id, email, created_at) VALUES ('cs_' || $1, $1, now() - make_interval(days => $2::int))`, [email, days]);
}
async function lifetime(email: string) {
  await db.query(`INSERT INTO rtm_accounts (email, pass_hash, paid, payment_method) VALUES ($1, 'x:y', true, 'pix')`, [email]);
  await db.query(`INSERT INTO rtm_paid_emails (email) VALUES ($1)`, [email]);
  return signAccountToken(email);
}

beforeAll(async () => {
  ({ db, close } = await openDb());
  await ensureCrmSchema(sql);
  await call({ action: 'login', email: 'x@x.com', password: 'x' }); // o resto das tabelas da conta e a do limite
});
afterAll(() => close());
beforeEach(async () => {
  await db.exec(MIGRATION);
  await db.exec('TRUNCATE rtm_referral_codes, rtm_referrals, rtm_settings, rtm_accounts, rtm_paid_emails, rtm_pending_signups, rtm_payment_sessions, rtm_webhook_events, rtm_access_overrides, rtm_rate_limits, rtm_session_floor');
});

test('o driver recebe do banco de teste os mesmos tipos que recebe do Neon', async () => {
  const [r] = await sql`SELECT now() AS at, true AS yes, 7 AS n, ARRAY['a','b'] AS list, '{"a":1}'::jsonb AS obj, NULL::text AS none, ${'x'}::text AS text, ${3}::int AS num, ${['p', 'q']}::text[] AS sent`;
  expect(r.at).toBeInstanceOf(Date);
  expect({ ...r, at: 0 }).toEqual({ at: 0, yes: true, n: 7, list: ['a', 'b'], obj: { a: 1 }, none: null, text: 'x', num: 3, sent: ['p', 'q'] });
});

test('a migration roda duas vezes sem perder nada', async () => {
  const { code } = await invite('dono@x.com');
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
  expect((await inviteStatus(sql, 'dono@x.com'))!.code).toBe(code);
});

test('sem a migration a indicação responde desligada, e cadastro, exportação e exclusão seguem iguais', async () => {
  await db.exec('DROP TABLE rtm_referral_codes, rtm_referrals, rtm_settings');
  expect(await call({ action: 'invite' })).toEqual({ code: 503, body: { error: expect.any(String), off: true } });
  expect((await call({ action: 'emailSignup', email: 'novo@x.com', setupKey: KEY, invite: 'a-222222' })).code).toBe(200);
  const token = await lifetime('pago@x.com');
  expect((await call({ action: 'export', token })).body.invites).toBeNull();
  const admin = await call({ action: 'referrals', password: process.env.ADMIN_PASSWORD }, adminAccounts as never);
  expect(admin.body).toMatchObject({ ok: true, off: true, codes: [] });
  expect(await count('information_schema.tables WHERE table_name LIKE $1', 'rtm_referral%')).toBe(0); // nenhuma rota cria as tabelas sozinha
});

test('quem não tem conta abre o link com o e-mail, e só a chave do aparelho mostra o progresso', async () => {
  const mine = await invite('dono@x.com');
  expect(isInviteCode(mine.code)).toBe(true);
  expect(mine).toMatchObject({ paid: 0, extraSeasons: 0, lifetime: false, readyAt: null, gifts: { left: 0, given: 0, max: 5 } });
  expect(await call({ action: 'invite', email: 'DONO@x.com' })).toMatchObject({ code: 409, body: { taken: true } });
  expect((await call({ action: 'invite', code: mine.code, secret: mine.secret })).body).toMatchObject({ code: mine.code, paid: 0 });
  expect(await call({ action: 'invite', code: mine.code, secret: 'outra' })).toMatchObject({ code: 403, body: { lost: true } });
  const stored = (await db.query<{ secret_hash: string }>('SELECT secret_hash FROM rtm_referral_codes')).rows[0].secret_hash;
  expect(stored).not.toContain(mine.secret);
  await lifetime('pago@x.com');
  expect(await call({ action: 'invite', email: 'pago@x.com' })).toMatchObject({ code: 409, body: { login: true } });
  expect((await call({ action: 'invite', email: 'sem-arroba' })).code).toBe(400);
  expect((await call({ action: 'invite', token: 'vencido' })).code).toBe(401);
});

test('1 amigo pagante libera a segunda temporada na hora; cadastro sem pagamento não', async () => {
  const { code, secret } = await invite('dono@x.com'),
    read = async () => (await call({ action: 'invite', code, secret })).body;
  await call({ action: 'emailSignup', email: 'amigo@x.com', setupKey: KEY, invite: code });
  expect(await read()).toMatchObject({ paid: 0, extraSeasons: 0 });
  await pay('amigo@x.com', 0, 'stripe');
  expect(await read()).toMatchObject({ paid: 1, extraSeasons: 1, lifetime: false, readyAt: null });
  expect(JSON.stringify(await read())).not.toContain('amigo');
});

test('2 amigos: a vitalícia sai 8 dias depois do segundo pagamento, uma vez, sem número de Fundador', async () => {
  const { code, secret } = await invite('dono@x.com'),
    read = async () => (await call({ action: 'invite', code, secret })).body;
  await friend('a@x.com', code, 20);
  await friend('b@x.com', code, 7, 'stripe');
  const waiting = await read();
  expect(waiting).toMatchObject({ paid: 2, extraSeasons: 2, lifetime: false });
  expect(new Date(waiting.readyAt as string).getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);
  expect(new Date(waiting.readyAt as string).getTime() - Date.now()).toBeLessThan(25 * 3_600_000);
  expect(await count('rtm_paid_emails WHERE email = $1', 'dono@x.com')).toBe(0);

  await db.query(`UPDATE rtm_payment_sessions SET created_at = now() - interval '8 days 1 minute'; `);
  await db.query(`UPDATE rtm_referrals SET created_at = now() - interval '30 days'`);
  const [won] = await Promise.all([read(), read()]);
  expect(won).toMatchObject({ lifetime: true, readyAt: null, gifts: { left: 0 } });
  expect(await count('rtm_paid_emails WHERE email = $1', 'dono@x.com')).toBe(1);
  expect((await db.query('SELECT actor, courtesy_at IS NOT NULL AS gift FROM rtm_access_overrides')).rows).toEqual([{ actor: `indicacao:${code}`, gift: true }]);
  // a conta nasce pelo código do e-mail, como cortesia
  await db.query(`INSERT INTO rtm_password_resets (email, code_hash, expires_at) SELECT 'dono@x.com', 'aa:' || $1, now() + interval '1 hour'`, [(await import('node:crypto')).scryptSync('123456', 'aa', 64).toString('hex')]);
  expect((await call({ action: 'resetConfirm', email: 'dono@x.com', code: '123456', password: 'senha-nova' })).code).toBe(200);
  const login = await call({ action: 'login', email: 'dono@x.com', password: 'senha-nova' });
  expect(login.body).toMatchObject({ paid: true, founder: false, founderNo: null });
});

test('reembolso antes do prazo desfaz a conta: revogado não vale, e quem paga de novo volta a valer do novo pagamento', async () => {
  const { code } = await invite('dono@x.com'),
    read = () => inviteStatus(sql, 'dono@x.com');
  await friend('a@x.com', code, 20);
  await friend('b@x.com', code, 9);
  await revokePremium(sql, 'b@x.com', 'suporte');
  expect(await read()).toMatchObject({ paid: 1, extraSeasons: 1, lifetime: false, readyAt: null });
  await db.query(`UPDATE rtm_accounts SET paid = true WHERE email = 'b@x.com'`);
  expect(await read()).toMatchObject({ paid: 1 }); // o pagamento antigo é de antes da revogação
  await db.query(`INSERT INTO rtm_payment_sessions (session_id, email, created_at) VALUES ('cs_2', 'b@x.com', now() + interval '1 second')`);
  expect(await read()).toMatchObject({ paid: 2, lifetime: false });
});

test('quem teve o acesso revogado não recebe a conta de volta por indicação', async () => {
  const { code } = await invite('dono@x.com');
  await revokePremium(sql, 'dono@x.com', 'suporte');
  await friend('a@x.com', code, 20);
  await friend('b@x.com', code, 20);
  expect(await inviteStatus(sql, 'dono@x.com')).toMatchObject({ paid: 2, extraSeasons: 0, lifetime: false, readyAt: null });
  await settleDue(sql);
  expect(await count('rtm_paid_emails WHERE email = $1', 'dono@x.com')).toBe(0);
});

test('o prêmio sai mesmo se a pessoa perdeu o aparelho: pela varredura ou ao recuperar a senha', async () => {
  for (const [owner, wake] of [['um@x.com', () => settleDue(sql)], ['dois@x.com', () => call({ action: 'resetRequest', email: 'dois@x.com' })]] as const) {
    const { code } = await invite(owner);
    await friend(`a.${owner}`, code, 20);
    await friend(`b.${owner}`, code, 20);
    process.env.RESEND_API_KEY = 'chave-de-teste';
    const sent: { to: string[]; text: string }[] = [];
    vi.stubGlobal('fetch', async (_: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return Response.json({}); });
    try { await wake(); } finally { vi.unstubAllGlobals(); delete process.env.RESEND_API_KEY; }
    expect(sent[0]).toMatchObject({ to: [owner], text: expect.stringContaining('#entrar/senha') });
    expect(await count('rtm_paid_emails WHERE email = $1', owner)).toBe(1);
  }
});

test('vitalício ganha um presente a cada 2 pagantes, até 5, e cada presente vale uma vez', async () => {
  const token = await lifetime('dono@x.com'),
    { code } = (await call({ action: 'invite', token })).body as { code: string },
    left = async () => ((await call({ action: 'invite', token })).body.gifts as { left: number }).left;
  await friend('f1@x.com', code, 10);
  expect(await left()).toBe(0);
  await friend('f2@x.com', code, 3);
  expect(await left()).toBe(0); // o prazo do reembolso vale aqui também
  await db.query(`UPDATE rtm_webhook_events SET created_at = now() - interval '9 days'`);
  await db.query(`UPDATE rtm_referrals SET created_at = now() - interval '30 days'`);
  expect(await left()).toBe(1);
  expect((await call({ action: 'inviteGift', email: 'sortudo@x.com' })).code).toBe(401);
  expect(await call({ action: 'inviteGift', token, email: 'f1@x.com' })).toMatchObject({ code: 409, body: { has: true } });
  expect(await call({ action: 'inviteGift', token, email: 'dono+2@x.com' })).toMatchObject({ code: 409, body: { blocked: true } });
  const twice = await Promise.all([call({ action: 'inviteGift', token, email: 'sortudo@x.com' }), call({ action: 'inviteGift', token, email: 'outro@x.com' })]);
  expect(twice.map((r) => r.code).sort()).toEqual([200, 409]);
  expect(await count(`rtm_paid_emails WHERE email IN ('sortudo@x.com', 'outro@x.com')`)).toBe(1);
  expect(await call({ action: 'inviteGift', token, email: 'mais@x.com' })).toMatchObject({ code: 409, body: { empty: true } });
  for (let i = 3; i <= 14; i++) await friend(`f${i}@x.com`, code, 9);
  expect((await call({ action: 'invite', token })).body).toMatchObject({ paid: 14, readyAt: null, gifts: { left: 4, given: 1, max: 5 } });
});

test('quem ganhou a conta indicando começa os presentes no par seguinte', async () => {
  const { code } = await invite('dono@x.com');
  for (const n of [1, 2, 3, 4]) await friend(`f${n}@x.com`, code, 9);
  expect(await inviteStatus(sql, 'dono@x.com')).toMatchObject({ lifetime: true, gifts: { left: 1 } });
});

test('presente e cortesia não contam como pagante', async () => {
  const { code } = await invite('dono@x.com');
  await call({ action: 'emailSignup', email: 'cortesia@x.com', setupKey: KEY, invite: code });
  await grantPremium(sql, 'cortesia@x.com', 'suporte');
  expect(await inviteStatus(sql, 'dono@x.com')).toMatchObject({ paid: 0 });
});

test('mesmo e-mail, com ponto ou + no meio, não indica a si mesmo; o primeiro link vale; quem já tem conta não conta', async () => {
  expect([mailbox('Jo.ao+cs@Gmail.com'), mailbox('jo.ao+cs@x.com')]).toEqual(['joao@gmail.com', 'jo.ao@x.com']);
  const one = await invite('joao@gmail.com'), two = await invite('dois@x.com');
  for (const self of ['joao@gmail.com', 'jo.ao@gmail.com', 'joao+2@gmail.com']) await call({ action: 'emailSignup', email: self, setupKey: KEY, invite: one.code });
  expect(await count('rtm_referrals')).toBe(0);
  await call({ action: 'signup', email: 'amigo@x.com', password: 'segredo1', nick: 'Amigo', invite: one.code });
  await call({ action: 'signup', email: 'amigo@x.com', password: 'segredo1', nick: 'Amigo', invite: two.code });
  expect((await db.query('SELECT referred_email, code FROM rtm_referrals')).rows).toEqual([{ referred_email: 'amigo@x.com', code: one.code }]);
  await lifetime('antigo@x.com');
  await recordReferral(sql, 'antigo@x.com', one.code);
  for (const bad of ['daily', 'a-000000', "a-'; DROP", null, 7, 'a-222222']) await recordReferral(sql, 'novo@x.com', bad);
  expect(await count('rtm_referrals')).toBe(1);
});

test('quem se cadastrou antes de abrir o link entra na conta ao pagar, por Pix ou cartão', async () => {
  const { code } = await invite('dono@x.com');
  for (const [email, action] of [['a@x.com', 'pix'], ['b@x.com', 'checkout']] as const) {
    const { token } = (await call({ action: 'emailSignup', email, setupKey: KEY })).body;
    await call({ action, token, invite: code });
  }
  expect(await count('rtm_referrals WHERE code = $1', code)).toBe(2);
});

test('5 pagantes no mesmo código acendem a conferência manual, que aparece no CRM', async () => {
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {}),
    { code } = await invite('dono@x.com');
  for (let i = 1; i <= 4; i++) await friend(`f${i}@x.com`, code);
  await inviteStatus(sql, 'dono@x.com');
  const list = async () => (await call({ action: 'referrals', password: process.env.ADMIN_PASSWORD }, adminAccounts as never)).body.codes as Body[];
  expect((await list())[0]).toMatchObject({ code, email: 'dono@x.com', paid: 4, reviewAt: null });
  await friend('f5@x.com', code);
  await inviteStatus(sql, 'dono@x.com');
  await inviteStatus(sql, 'dono@x.com');
  expect((await list())[0]).toMatchObject({ paid: 5, reviewAt: expect.any(String) });
  expect(quiet).toHaveBeenCalledTimes(1);
  quiet.mockRestore();
  expect((await call({ action: 'referrals', password: 'errada' }, adminAccounts as never)).code).toBe(401);
});

test('apagar a conta leva a indicação junto, dos dois lados', async () => {
  const token = await lifetime('dono@x.com'),
    { code } = (await call({ action: 'invite', token })).body as { code: string },
    other = await invite('outro@x.com');
  await friend('amigo@x.com', code);
  await db.query(`INSERT INTO rtm_referrals (referred_email, code) VALUES ('dono@x.com', $1), ('de-fora@x.com', $1)`, [other.code]);
  expect((await call({ action: 'export', token })).body.invites).toMatchObject({ myLink: { code }, invitedBy: { code: other.code } });
  const { scryptSync } = await import('node:crypto');
  await db.query(`UPDATE rtm_accounts SET pass_hash = $1 WHERE email = 'dono@x.com'`, [`aa:${scryptSync('segredo1', 'aa', 64).toString('hex')}`]);
  expect((await call({ action: 'delete', token: (await call({ action: 'login', email: 'dono@x.com', password: 'segredo1' })).body.token, password: 'segredo1' })).body).toEqual({ deleted: true });
  expect((await db.query('SELECT owner_email FROM rtm_referral_codes')).rows).toEqual([{ owner_email: 'outro@x.com' }]);
  expect((await db.query('SELECT referred_email FROM rtm_referrals')).rows).toEqual([{ referred_email: 'de-fora@x.com' }]);
  expect(await count('rtm_accounts WHERE email = $1', 'amigo@x.com')).toBe(1);
});

test('criar link tem limite por IP', async () => {
  const codes: number[] = [];
  for (let i = 0; i < 12; i++) {
    const res = captureRes();
    await account({ method: 'POST', body: { action: 'invite', email: `n${i}@x.com` }, headers: { 'x-forwarded-for': '10.9.9.9' } }, res);
    codes.push(res.statusCode);
  }
  expect([codes.slice(0, 10).every((c) => c === 200), codes[10], codes[11]]).toEqual([true, 429, 429]);
});

test('o post de apoio vem de rtm_settings, sem deploy; sem número, desligado', async () => {
  const get = async () => { const res = captureRes(); await liveops({ method: 'GET', headers: {} }, res as never); return (res.body as Body).supportTweet; };
  expect(await get()).toBeNull();
  await db.query(`INSERT INTO rtm_settings (key, value) VALUES ('support_tweet_id', ' 1871234567890123456 ')`);
  expect(await get()).toBe('1871234567890123456');
  await db.query(`UPDATE rtm_settings SET value = 'https://x.com/a/status/1'`);
  expect(await get()).toBeNull();
  expect([tweetId('1'), tweetId(null), tweetId('12345')]).toEqual([null, null, '12345']);
});
