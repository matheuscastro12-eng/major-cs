// O cartão na trava da segunda temporada: do aviso assinado do Stripe até a conta que guarda carreiras.
import assert from 'node:assert/strict';
import test from 'node:test';
import Stripe from 'stripe';
import { vi } from 'vitest';
import cloudSave from '../api/cloud-save.js';
import webhook from '../api/stripe-webhook.js';
import { signAccountToken } from './auth.js';
import { captureRes } from './neon-http.mock.js';
import { FakeNeonHttp } from './neon-fetch.mock.js';
import { accountPriceCents, accountReference } from './payments.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
process.env.STRIPE_SECRET_KEY = 'sk_test_local';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_local';
const EMAIL = 'tecnico@exemplo.test', stripe = new Stripe('sk_test_local');

const sessionOf = (over: Record<string, unknown> = {}) => ({
  id: 'cs_test_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', currency: 'brl', amount_total: accountPriceCents(),
  customer_email: EMAIL, client_reference_id: accountReference(EMAIL), metadata: { kind: 'account', email: EMAIL }, line_items: { data: [] }, ...over,
});
/** O Stripe responde por aqui: nenhum pedido sai da máquina. */
function world(session = sessionOf()) {
  const spy = vi.spyOn(Object.getPrototypeOf(stripe.checkout.sessions) as typeof stripe.checkout.sessions, 'retrieve').mockImplementation((async () => session) as never);
  const pending = new Set([EMAIL]), paid = new Set<string>(), sessions = new Set<string>(), sales: unknown[] = [];
  const fake = new FakeNeonHttp(({ text, params }) => {
    if (text.startsWith('INSERT INTO rtm_payment_sessions')) {
      const id = String(params[0]);
      if (sessions.has(id)) return [];
      sessions.add(id);
      return [{ session_id: id }];
    }
    if (text.startsWith('INSERT INTO rtm_accounts') && text.includes('FROM rtm_pending_signups') && params.includes(EMAIL) && pending.has(EMAIL)) paid.add(EMAIL);
    if (text.startsWith('DELETE FROM rtm_pending_signups')) pending.delete(String(params[0]));
    if (text.startsWith('SELECT paid FROM rtm_accounts')) return [{ paid: paid.has(String(params[0])) }];
    if (text.includes('INTO rtm_events') || text.includes('purchase_done')) sales.push(params);
    return [];
  });
  const uninstall = fake.install();
  return { paid, sessions, sales, end: () => { uninstall(); spy.mockRestore(); } };
}
function notice(type = 'checkout.session.completed', { secret = 'whsec_local', at = Math.floor(Date.now() / 1000), sign = true, swap = (raw: string) => raw } = {}) {
  const raw = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object: { id: 'cs_test_1', object: 'checkout.session' } } }),
    signature = stripe.webhooks.generateTestHeaderString({ payload: raw, secret, timestamp: at });
  return webhook.fetch(new Request('https://exemplo.test/api/stripe-webhook', { method: 'POST', headers: sign ? { 'stripe-signature': signature } : {}, body: swap(raw) }));
}
async function keeps() {
  const res = captureRes();
  await cloudSave({ method: 'POST', body: { action: 'pull', token: signAccountToken(EMAIL), slot: 'v3-manager-2' } }, res);
  return res.statusCode;
}

test('pago no cartão: a conta passa a guardar as cinco carreiras na hora, e o aviso repetido não vende de novo', async () => {
  const w = world();
  try {
    assert.equal(await keeps(), 403);
    assert.deepEqual(await (await notice()).json(), { received: true, processed: true });
    assert.equal(await keeps(), 200);
    const sold = w.sales.length;
    assert.equal((await notice()).status, 200);
    assert.equal((await notice('checkout.session.async_payment_succeeded')).status, 200);
    assert.equal(w.sessions.size, 1);
    assert.equal(w.sales.length, sold);
    assert.ok(sold > 0);
  } finally { w.end(); }
});
test('aviso sem assinatura, com outra chave, velho ou mexido no caminho não libera nada', async () => {
  const w = world();
  try {
    for (const bad of [{ sign: false }, { secret: 'whsec_outra' }, { at: Math.floor(Date.now() / 1000) - 3600 }, { swap: (raw: string) => raw.replace('cs_test_1', 'cs_test_2') }])
      assert.equal((await notice(undefined, bad)).status, 400);
    assert.equal(w.paid.size, 0);
    assert.equal(await keeps(), 403);
  } finally { w.end(); }
});
test('desistir, vencer, não ter sido pago ou valer menos que o preço não libera a conta', async () => {
  for (const [type, over] of [
    ['checkout.session.expired', { payment_status: 'unpaid' }],
    ['checkout.session.async_payment_failed', { payment_status: 'unpaid' }],
    ['checkout.session.completed', { payment_status: 'unpaid' }],
    ['checkout.session.completed', { amount_total: accountPriceCents() - 1 }],
  ] as const) {
    const w = world(sessionOf(over));
    try {
      assert.deepEqual(await (await notice(type)).json(), { received: true, processed: false });
      assert.equal(await keeps(), 403);
    } finally { w.end(); }
  }
});

test('moeda local: a venda convertida do BRL libera a conta e entra no funil em reais; a sem conversão é recusada e vai para o log', async () => {
  const cents = accountPriceCents(), local = (currency_conversion: unknown) => sessionOf({ currency: 'usd', amount_total: 545, currency_conversion }),
    good = world(local({ source_currency: 'brl', amount_total: cents, amount_subtotal: cents, fx_rate: '5.5' }));
  try {
    assert.deepEqual(await (await notice()).json(), { received: true, processed: true });
    assert.equal(await keeps(), 200);
    assert.ok(JSON.stringify(good.sales).includes(String(cents)));
    assert.ok(!JSON.stringify(good.sales).includes('-1'));
  } finally { good.end(); }
  const bad = world(local(null)), said: unknown[][] = [], error = console.error;
  console.error = (...x: unknown[]) => { said.push(x); };
  try {
    assert.deepEqual(await (await notice()).json(), { received: true, processed: false });
    assert.equal(await keeps(), 403);
    assert.deepEqual(said, [['account_price_mismatch', 'cs_test_1', 'usd', 545]]);
  } finally { console.error = error; bad.end(); }
});
