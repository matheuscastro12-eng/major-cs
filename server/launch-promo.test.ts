// Promoção da 1ª semana da v3: a tela, o Pix e o cartão dizem R$ 30,00, e quem pagou esse valor entra, mesmo que o dinheiro
// caia depois do fim. O relógio é fixo: o resultado não muda com o dia em que a suíte roda.
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import test, { afterEach, beforeEach } from 'node:test';
import type Stripe from 'stripe';
import account from '../api/account.js';
import wooviWebhook from '../api/woovi-webhook.js';
import { priceCents, promoNow, takePrice } from '../src/state/price.js';
import { signAccountToken } from './auth.js';
import { FakeNeonHttp } from './neon-fetch.mock.js';
import { accountCheckoutParams, accountPixChargeUse, accountPriceCents, accountPriceOut, checkoutHasExpectedPrice, LAUNCH_PROMO, legacyCheckoutUrl } from './payments.js';
import { __resetRateLimitForTests } from './rate-limit.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
process.env.OPENPIX_APP_ID = 'app-id-de-teste';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE;
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
process.env.WOOVI_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();

const END = Date.parse(LAUNCH_PROMO.endsAt), HOUR = 3600_000, EMAIL = 'promo@x.com';
const clock = Date.now, web = globalThis.fetch, env = process.env.PIX_PRICE_CENTS;
const at = (ms: number) => { Date.now = () => ms; };
beforeEach(() => { process.env.PIX_PRICE_CENTS = '3500'; at(END - 24 * HOUR); __resetRateLimitForTests(); });
afterEach(() => {
  Date.now = clock; globalThis.fetch = web;
  if (env === undefined) delete process.env.PIX_PRICE_CENTS; else process.env.PIX_PRICE_CENTS = env;
});

async function ask(req: Record<string, unknown>) {
  const out = { code: 0, body: {} as Record<string, unknown> };
  await account({ headers: {}, ...req }, { status: (code: number) => ({ json: (b: unknown) => { out.code = code; out.body = b as Record<string, unknown>; } }), setHeader: () => {} });
  return out;
}
/** O Pix que o servidor pede ao Woovi, e o que ele responde ao jogo. */
async function pix(existing?: Record<string, unknown>) {
  const asked: Record<string, unknown>[] = [], off = new FakeNeonHttp(() => []).install();
  globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'GET') return existing ? Response.json({ charge: existing }) : Response.json({}, { status: 400 });
    const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
    asked.push(b);
    return Response.json({ charge: { ...b, status: 'ACTIVE', brCode: 'codigo', expiresDate: new Date(Date.now() + 24 * HOUR).toISOString() } });
  }) as typeof fetch;
  try { return { asked, ...(await ask({ method: 'POST', body: { action: 'pix', token: signAccountToken(EMAIL) } })) }; } finally { off(); }
}
/** O aviso do Woovi: a conta foi liberada? */
async function paid(value: number, chargedAt: number): Promise<boolean> {
  const raw = JSON.stringify({ event: 'OPENPIX:CHARGE_COMPLETED', charge: { correlationID: `rtm-${EMAIL}-${Math.floor(chargedAt / 1000)}`, value }, pix: { value, endToEndId: `E${value}${chargedAt}` } });
  const released: string[] = [], error = console.error;
  const off = new FakeNeonHttp((q) => {
    if (q.text.startsWith('INSERT INTO rtm_paid_emails')) released.push(String(q.params[0]));
    return q.text.startsWith('INSERT INTO rtm_webhook_events') ? [{ event_key: 'k' }] : [];
  }).install();
  console.error = () => {};
  try {
    const sign = createSign('sha256').update(raw).sign(privateKey, 'base64');
    await wooviWebhook.fetch(new Request('https://example.com/api/woovi-webhook', { method: 'POST', headers: { 'x-webhook-signature': sign }, body: raw }));
    return released.includes(EMAIL);
  } finally { console.error = error; off(); }
}
const card = (amount: number, created: number) => ({ metadata: { kind: 'account' }, currency: 'brl', amount_total: amount, created: Math.floor(created / 1000) }) as unknown as Stripe.Checkout.Session;

test('na promoção, a tela, o Pix e o cartão dizem exatamente 3000, com o cheio de 3500 riscado', async () => {
  const { body } = await ask({ method: 'GET', url: '/api/account?price=1' });
  takePrice(body);
  const charge = await pix();
  assert.deepEqual([body.priceCents, priceCents(), charge.asked[0].value, charge.body.priceCents], [3000, 3000, 3000, 3000]);
  assert.equal(accountCheckoutParams(EMAIL, 'https://x').line_items[0].price_data.unit_amount, 3000);
  assert.equal(promoNow()?.fullCents, 3500);
  // o preço cheio, que os termos e a receita estimada usam, não muda
  assert.equal(accountPriceCents(), 3500);
});

test('acabou: tudo volta a 3500 sozinho, inclusive na aba aberta que só conhece a resposta antiga', async () => {
  takePrice(accountPriceOut());
  at(END);
  assert.deepEqual([priceCents(), promoNow()], [3500, null]);
  const { body } = await ask({ method: 'GET', url: '/api/account?price=1' }), charge = await pix();
  assert.deepEqual([body.priceCents, body.promo, charge.asked[0].value], [3500, null, 3500]);
  assert.equal(accountCheckoutParams(EMAIL, 'https://x').line_items[0].price_data.unit_amount, 3500);
});

test('Pix de R$ 30 libera a conta na promoção, e depois dela se foi gerado antes do fim', async () => {
  assert.equal(await paid(3000, Date.now()), true);
  assert.equal(await paid(2999, Date.now()), false);
  at(END + 20 * HOUR);
  assert.equal(await paid(3000, END - HOUR), true);
  assert.equal(await paid(3000, END + HOUR), false);
  assert.equal(await paid(3500, END + HOUR), true);
});

test('cartão de R$ 30 segue a mesma regra, também no login meses depois', () => {
  assert.equal(checkoutHasExpectedPrice(card(3000, Date.now())), true);
  at(END + 2000 * HOUR);
  assert.deepEqual([card(3000, END - HOUR), card(3000, END + HOUR), card(3500, END + HOUR), card(2000, END - HOUR)].map(checkoutHasExpectedPrice), [true, false, true, false]);
});

test('pagou R$ 30 e a promoção acabou antes do aviso do banco: não nasce uma segunda cobrança', async () => {
  at(END + HOUR);
  const { asked, body } = await pix({ value: 3000, status: 'COMPLETED', brCode: 'pago' });
  assert.deepEqual([asked.length, body.processing], [0, true]);
  assert.equal(accountPixChargeUse({ value: 3000, status: 'ACTIVE', expiresDate: new Date(END + 9 * HOUR).toISOString() }, 3500, Date.now())?.use, 'stale');
});

test('o link antigo do Stripe tem preço próprio: na promoção ele não é usado', async () => {
  assert.throws(() => legacyCheckoutUrl(EMAIL));
  const off = new FakeNeonHttp(() => []).install(), error = console.error;
  console.error = () => {};
  try {
    const r = await ask({ method: 'POST', body: { action: 'checkout', token: signAccountToken(EMAIL) } });
    assert.deepEqual([r.code, r.body.url], [502, undefined]);
  } finally { console.error = error; off(); }
  at(END);
  assert.match(legacyCheckoutUrl(EMAIL), /^https:\/\/buy\.stripe\.com\//);
});

test('preço cheio igual ou menor que o da promoção: nada é riscado, e ninguém paga mais', () => {
  for (const full of ['2000', '3000']) {
    process.env.PIX_PRICE_CENTS = full;
    assert.deepEqual(accountPriceOut(), { priceCents: Number(full), promo: null });
  }
});
