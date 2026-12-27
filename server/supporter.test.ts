// O apoio mensal contra um Postgres de verdade: as rotas da conta, o webhook assinado e a migration. O Stripe é uma
// memória que se comporta como ele: nenhum pedido sai da máquina.
import type { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { scryptSync } from 'node:crypto';
import Stripe from 'stripe';
import { neon } from '@neondatabase/serverless';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import account from '../api/account.js';
import adminAccounts from '../api/admin-accounts.js';
import cloudSave from '../api/cloud-save.js';
import webhook from '../api/stripe-webhook.js';
import { ensureCrmSchema } from './admin-crm.js';
import { signAccountToken } from './auth.js';
import { captureRes } from './neon-http.mock.js';
import { openDb } from './pglite.testkit.js';
import { paidUntil, supporterView, SUPPORTER_PRICE_CENTS } from './supporter.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
process.env.ADMIN_PASSWORD = 'senha-mestra-de-teste';
process.env.STRIPE_SECRET_KEY = 'sk_test_local';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_local';
for (const k of ['RESEND_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'OPENPIX_APP_ID']) delete process.env[k];

const MIGRATION = readFileSync('scripts/migrations/2026-12-27-apoiador.sql', 'utf8'), stripe = new Stripe('sk_test_local'),
  FOUNDER = 'fundador@exemplo.test', FREE = 'gratis@exemplo.test', PASSWORD = 'senha-de-teste',
  DAY = 86_400, NOW = Math.floor(Date.now() / 1000);
type Body = Record<string, unknown>;
type Sub = { id: string; customer: string; status: string; created: number; ended_at: number | null; cancel_at: number | null; cancel_at_period_end: boolean; metadata: Body; items: { data: Body[] } };
let db: PGlite, close: () => Promise<void>, ip = 0, evt = 0;
let subs: Sub[], sessions: Body[], customers: Body[], down = false;

const plan = (over: Body = {}) => ({ currency: 'brl', unit_amount: 990, recurring: { interval: 'month', interval_count: 1 }, ...over });
function newSub(customer: string, over: Partial<Sub> = {}, price: Body = plan()): Sub {
  const sub: Sub = { id: `sub_${subs.length + 1}`, customer, status: 'active', created: NOW, ended_at: null, cancel_at: null, cancel_at_period_end: false, metadata: { kind: 'supporter' },
    items: { data: [{ price, current_period_start: NOW, current_period_end: NOW + 30 * DAY }] }, ...over };
  subs.push(sub);
  return sub;
}
const proto = <T extends object>(o: T) => Object.getPrototypeOf(o) as T;
const up = <A extends unknown[], R>(run: (...a: A) => R) => (async (...a: A) => { if (down) throw new Error('stripe fora do ar'); return run(...a); }) as never;

beforeAll(async () => {
  ({ db, close } = await openDb());
  await ensureCrmSchema(neon(process.env.DATABASE_URL!));
  await db.exec(`CREATE TABLE IF NOT EXISTS events (id BIGSERIAL PRIMARY KEY, type TEXT, sid TEXT, data JSONB, created_at TIMESTAMPTZ DEFAULT now())`);
  vi.spyOn(proto(stripe.customers), 'create').mockImplementation(up((p: Body) => { const c = { id: `cus_${customers.length + 1}`, ...p }; customers.push(c); return c; }));
  vi.spyOn(proto(stripe.subscriptions), 'list').mockImplementation(up(({ customer }: Body) => {
    if (!customers.some((c) => c.id === customer)) throw Object.assign(new Error('No such customer'), { code: 'resource_missing' });
    return { data: subs.filter((s) => s.customer === customer).map((s) => structuredClone(s)) };
  }));
  vi.spyOn(proto(stripe.subscriptions), 'update').mockImplementation(up((id: string, p: Partial<Sub>) => Object.assign(subs.find((s) => s.id === id)!, p)));
  vi.spyOn(proto(stripe.subscriptions), 'cancel').mockImplementation(up((id: string) => Object.assign(subs.find((s) => s.id === id)!, { status: 'canceled', ended_at: NOW })));
  vi.spyOn(proto(stripe.invoices), 'list').mockImplementation(up(() => ({ data: [{ hosted_invoice_url: 'https://invoice.stripe.test/1' }] })));
  vi.spyOn(proto(stripe.checkout.sessions), 'list').mockImplementation(up(({ customer }: Body) => ({ data: sessions.filter((s) => s.customer === customer && s.status === 'open') })));
  vi.spyOn(proto(stripe.checkout.sessions), 'expire').mockImplementation(up((id: string) => Object.assign(sessions.find((s) => s.id === id)!, { status: 'expired' })));
  vi.spyOn(proto(stripe.checkout.sessions), 'retrieve').mockImplementation(up((id: string) => sessions.find((s) => s.id === id)));
  vi.spyOn(proto(stripe.checkout.sessions), 'create').mockImplementation(up((p: Body) => {
    const s = { ...p, id: `cs_${sessions.length + 1}`, status: 'open', url: `https://checkout.stripe.test/${sessions.length + 1}` };
    sessions.push(s);
    return s;
  }));
  await call({ action: 'login', email: 'x@x.com', password: 'x' }); // cria as tabelas da conta
}, 60_000);
afterAll(async () => { vi.restoreAllMocks(); await close(); });
beforeEach(async () => {
  [subs, sessions, customers, down] = [[], [], [], false];
  process.env.SUPPORTER_ENABLED = '1';
  await db.exec('DROP TABLE IF EXISTS rtm_supporters');
  await db.exec('TRUNCATE rtm_accounts, rtm_paid_emails, rtm_pending_signups, rtm_payment_sessions, rtm_webhook_events, rtm_access_overrides, rtm_rate_limits, rtm_session_floor, rtm_erased_sales, events');
  const hash = `aa:${scryptSync(PASSWORD, 'aa', 64).toString('hex')}`;
  await db.query(`INSERT INTO rtm_accounts (email, nick, pass_hash, paid, payment_method, is_founder, founder_no) VALUES ($1, 'Fundador', $3, true, 'pix', true, 12), ($2, 'Gratis', $3, false, null, false, null)`, [FOUNDER, FREE, hash]);
  await db.query(`INSERT INTO rtm_paid_emails (email) VALUES ($1)`, [FOUNDER]);
});

async function call(body: Body, route: typeof account = account) {
  const res = captureRes();
  await route({ method: 'POST', url: '/api/account', body, headers: { 'x-forwarded-for': `10.1.${ip >> 8}.${ip++ & 255}` } }, res);
  return { code: res.statusCode, body: res.body as Body };
}
const as = (email: string, action: string, more: Body = {}) => call({ action, token: signAccountToken(email), ...more });
const mine = async (email = FOUNDER) => (await as(email, 'me')).body.supporter as { state: string; until: number } | null;
const row = async () => (await db.query<Body>('SELECT * FROM rtm_supporters')).rows[0];
const sales = async () => (await db.query<{ data: Body }>(`SELECT data FROM events WHERE type = 'purchase_done'`)).rows.map((r) => r.data);
async function notice(type: string, object: Body, secret = 'whsec_local') {
  const raw = JSON.stringify({ id: `evt_${++evt}`, object: 'event', type, data: { object } });
  const r = await webhook.fetch(new Request('https://exemplo.test/api/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload: raw, secret }) }, body: raw }));
  return { code: r.status, body: (await r.json()) as Body };
}
const invoice = (over: Body = {}) => ({ id: 'in_1', customer: 'cus_1', currency: 'brl', amount_paid: 990, ...over });
/** Abriu o checkout, pagou, e o Stripe avisou. */
async function join() {
  await as(FOUNDER, 'supporterCheckout');
  const sub = newSub('cus_1');
  sessions[0].status = 'complete';
  await notice('invoice.paid', invoice());
  return sub;
}

test('o servidor cobra R$ 9,90 por mês, em real e no cartão, mande o que o navegador mandar', async () => {
  const r = await as(FOUNDER, 'supporterCheckout', { cents: 1, value: 1, unit_amount: 1, origin: 'https://golpe.test' });
  expect(r).toMatchObject({ code: 200, body: { url: 'https://checkout.stripe.test/1' } });
  expect(SUPPORTER_PRICE_CENTS).toBe(990);
  expect(sessions[0]).toMatchObject({
    mode: 'subscription', customer: 'cus_1', payment_method_types: ['card'], success_url: 'https://roadtomajor.com.br/jogar?apoio=ok',
    line_items: [{ quantity: 1, price_data: { currency: 'brl', unit_amount: 990, recurring: { interval: 'month' } } }], subscription_data: { metadata: { kind: 'supporter' } },
  });
  expect(sessions[0]).not.toHaveProperty('payment_intent_data');
  expect(await mine(), 'abrir o checkout não é apoiar').toBeNull();
  // Clicou de novo: o mesmo checkout, e não um segundo que viraria outra assinatura.
  expect((await as(FOUNDER, 'supporterCheckout')).body.url).toBe('https://checkout.stripe.test/1');
  expect([sessions.length, customers.length]).toEqual([1, 1]);
});

test('só conta vitalícia assina, e o convite só existe com a chave ligada', async () => {
  expect((await as(FREE, 'supporterCheckout')).code).toBe(403);
  expect((await as('ninguem@exemplo.test', 'supporterCheckout')).code).toBe(403);
  expect((await call({ action: 'supporterCheckout', token: 'mexido' })).code).toBe(401);
  expect((await as(FOUNDER, 'me')).body.supporterOffer).toBe(990);
  delete process.env.SUPPORTER_ENABLED;
  expect((await as(FOUNDER, 'me')).body.supporterOffer).toBe(0);
  expect((await as(FOUNDER, 'supporterCheckout')).code).toBe(503);
  expect([sessions.length, customers.length]).toEqual([0, 0]);
});

test('assinou, cancelou e o mês acabou: a conta vitalícia é a mesma o tempo todo', async () => {
  const same = async () => {
    const { body } = await as(FOUNDER, 'me'), save = captureRes();
    await cloudSave({ method: 'POST', body: { action: 'pull', token: signAccountToken(FOUNDER), slot: 'v3-manager-2' } }, save);
    expect([body.paid, body.founder, body.founderNo, save.statusCode]).toEqual([true, true, 12, 200]);
  };
  await same();
  const sub = await join();
  expect(await mine()).toMatchObject({ state: 'active', until: (NOW + 30 * DAY) * 1000, cents: 990 });
  await same();
  expect((await as(FOUNDER, 'supporterCheckout')).body, 'quem já apoia não abre outra assinatura').toMatchObject({ already: true, supporter: { state: 'active' } });
  expect((await as(FOUNDER, 'supporterCancel')).body).toMatchObject({ supporter: { state: 'ending', until: (NOW + 30 * DAY) * 1000 } });
  expect(sub).toMatchObject({ status: 'active', cancel_at_period_end: true });
  expect((await as(FOUNDER, 'supporterResume')).body).toMatchObject({ supporter: { state: 'active' } });
  await as(FOUNDER, 'supporterCancel');
  Object.assign(sub, { status: 'canceled', ended_at: NOW });
  await notice('customer.subscription.deleted', { id: sub.id, customer: 'cus_1' });
  expect(await mine()).toBeNull();
  await same();
});

test('renovação que falha: a conta segue igual, a fatura tem página, e cancelar para na hora', async () => {
  const sub = await join();
  Object.assign(sub, { status: 'past_due' });
  Object.assign(sub.items.data[0], { current_period_start: NOW - DAY, current_period_end: NOW + 29 * DAY });
  expect((await notice('invoice.payment_failed', invoice({ id: 'in_2', amount_paid: 0 }))).body).toMatchObject({ supporter: true });
  expect(await mine()).toMatchObject({ state: 'late', until: (NOW - DAY) * 1000 });
  expect((await as(FOUNDER, 'me')).body).toMatchObject({ paid: true, founder: true });
  expect((await as(FOUNDER, 'supporterPay')).body.url).toBe('https://invoice.stripe.test/1');
  expect((await as(FOUNDER, 'supporterCancel')).body.supporter).toBeNull();
  expect(sub.status).toBe('canceled');
});

test('cada fatura paga conta uma vez, e aviso repetido ou atrasado não desfaz o estado', async () => {
  const sub = await join();
  await notice('invoice.paid', invoice());
  await notice('invoice.paid', invoice({ id: 'in_2' }));
  expect((await sales()).map((s) => [s.product, s.cents, s.method])).toEqual([['supporter', 990, 'stripe'], ['supporter', 990, 'stripe']]);
  // Cancelou, assinou de novo, e o fim da antiga só chega agora.
  Object.assign(sub, { status: 'canceled', ended_at: NOW });
  newSub('cus_1', { created: NOW + 5 });
  await notice('customer.subscription.deleted', { id: sub.id, customer: 'cus_1', status: 'canceled' });
  expect(await mine()).toMatchObject({ state: 'active' });
  expect((await row()).subscription_id).toBe('sub_2');
});

test('aviso com assinatura errada, de outro cliente ou com outro valor não dá selo', async () => {
  await as(FOUNDER, 'supporterCheckout');
  newSub('cus_1');
  expect((await notice('invoice.paid', invoice(), 'whsec_outra')).code).toBe(400);
  expect(await mine()).toBeNull();
  expect((await notice('invoice.paid', invoice({ customer: 'cus_outro_produto' }))).body).toEqual({ received: true, processed: false });
  for (const bad of [{ unit_amount: 100 }, { currency: 'usd' }, { recurring: { interval: 'year', interval_count: 1 } }]) {
    subs = [];
    newSub('cus_1', {}, plan(bad));
    await notice('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' });
    expect(await mine(), JSON.stringify(bad)).toBeNull();
  }
  expect(await sales()).toEqual([]);
});

test('o checkout do apoio nunca vira conta vitalícia', async () => {
  await as(FOUNDER, 'supporterCheckout');
  Object.assign(sessions[0], { mode: 'subscription', payment_status: 'paid', currency: 'brl', amount_total: 999_999, customer_email: FREE, metadata: { kind: 'account' }, line_items: { data: [] } });
  expect((await as(FREE, 'claim', { cs: 'cs_1' })).body).toEqual({ paid: false });
  await notice('checkout.session.completed', { id: 'cs_1', customer: null });
  expect((await db.query<{ paid: boolean }>('SELECT paid FROM rtm_accounts WHERE email = $1', [FREE])).rows[0].paid).toBe(false);
});

test('excluir a conta cancela o apoio antes, e sem o Stripe a conta não some', async () => {
  const sub = await join(), left = async () => (await db.query('SELECT 1 FROM rtm_accounts WHERE email = $1', [FOUNDER])).rows.length;
  expect((await as(FOUNDER, 'export')).body.supporter).toMatchObject({ state: 'active' });
  down = true;
  expect((await as(FOUNDER, 'delete', { password: PASSWORD })).code).toBe(502);
  expect([await left(), sub.status]).toEqual([1, 'active']);
  down = false;
  expect((await as(FOUNDER, 'delete', { password: PASSWORD })).body).toEqual({ deleted: true });
  expect([await left(), sub.status, await row()]).toEqual([0, 'canceled', undefined]);
  // O aviso do cancelamento chega depois: não recria nada.
  expect((await notice('customer.subscription.deleted', { id: sub.id, customer: 'cus_1' })).body).toEqual({ received: true, processed: false });
});

test('acesso revogado no CRM para a cobrança', async () => {
  const sub = await join();
  expect((await call({ action: 'revoke', email: FOUNDER, password: process.env.ADMIN_PASSWORD }, adminAccounts)).code).toBe(200);
  expect(sub.status).toBe('canceled');
});

test('sem a tabela tudo segue; a migration roda duas vezes e é a mesma tabela que o checkout cria', async () => {
  expect((await as(FOUNDER, 'me')).body).toMatchObject({ paid: true, supporter: null });
  expect((await as(FOUNDER, 'supporterCancel')).body).toEqual({ supporter: null });
  const shape = async () => (await db.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'rtm_supporters' ORDER BY ordinal_position`)).rows;
  await as(FOUNDER, 'supporterCheckout');
  const lazy = await shape();
  await db.exec('DROP TABLE rtm_supporters');
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
  expect(await shape()).toEqual(lazy);
});

test('cliente apagado no Stripe: o checkout começa de novo com outro', async () => {
  await as(FOUNDER, 'supporterCheckout');
  customers = [{ id: 'cus_de_outra_pessoa' }];
  expect((await as(FOUNDER, 'supporterCheckout')).code).toBe(200);
  expect((await row()).customer_id).toBe('cus_2');
});

test('o que está pago e o que a tela mostra', () => {
  const at = (v: number) => new Date(v).toISOString(), item = { current_period_start: 10, current_period_end: 40 };
  const until = (status: string, ended_at: number | null = null) => paidUntil({ status, ended_at, items: { data: [item] } } as unknown as Stripe.Subscription);
  expect([until('active'), until('past_due'), until('canceled', 25)]).toEqual([40, 10, 25]);
  const view = (status: string, ending: boolean, end: number) => supporterView({ status, ending, since: at(0), paid_until: at(end) }, 1_000)?.state ?? null;
  expect([view('active', false, 5_000), view('active', true, 5_000), view('active', true, 500), view('past_due', false, 500), view('unpaid', false, 500), view('canceled', false, 5_000), view('none', false, 0), view('incomplete', false, 5_000)])
    .toEqual(['active', 'ending', null, 'late', 'late', null, null, null]);
});
