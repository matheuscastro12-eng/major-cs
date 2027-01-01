import assert from 'node:assert/strict';
import test from 'node:test';
import Stripe from 'stripe';
import stripeWebhook from '../api/stripe-webhook.js';
import {
  accountReference,
  checkoutBelongsToAccount,
  checkoutHasExpectedPrice,
  checkoutIsPaid,
  checkoutUrl,
  DEFAULT_PRICE_ID,
  findPaidCheckoutForEmail,
  parsePassTier,
  passTier,
  PASS_PRICE_CENTS,
} from './payments.js';

// accountReference assina com APP_SECRET, que agora é obrigatória (falha
// fechada, SEGU-10) — sem ela o módulo lança em vez de cair num fallback.
process.env.APP_SECRET ??= 'test-app-secret';

const session = (overrides: Partial<Stripe.Checkout.Session> = {}): Stripe.Checkout.Session => ({
  id: 'cs_test_123',
  mode: 'payment',
  payment_status: 'paid',
  line_items: {
    object: 'list',
    data: [{ price: { id: DEFAULT_PRICE_ID } } as Stripe.LineItem],
    has_more: false,
    url: '/v1/checkout/sessions/cs_test_123/line_items',
  },
  ...overrides,
} as Stripe.Checkout.Session);

test('account reference is deterministic and accepted by Payment Links', () => {
  const ref = accountReference(' Player@Example.COM ');
  assert.equal(ref, accountReference('player@example.com'));
  assert.match(ref, /^acct_[a-f0-9]{64}$/);
});

test('checkout URL carries an opaque account reference', () => {
  const url = new URL(checkoutUrl('player@example.com'));
  assert.equal(url.searchParams.get('prefilled_email'), 'player@example.com');
  assert.equal(url.searchParams.get('client_reference_id'), accountReference('player@example.com'));
  assert.doesNotMatch(url.searchParams.get('client_reference_id') ?? '', /@/);
});

test('only paid one-time checkout sessions are fulfillable', () => {
  assert.equal(checkoutIsPaid(session()), true);
  assert.equal(checkoutIsPaid(session({ payment_status: 'unpaid' })), false);
  assert.equal(checkoutIsPaid(session({ mode: 'subscription' })), false);
});

test('checkout must contain the account price', () => {
  assert.equal(checkoutHasExpectedPrice(session()), true);
  assert.equal(checkoutHasExpectedPrice(session({ line_items: undefined })), false);
  assert.equal(checkoutHasExpectedPrice(session({
    line_items: {
      object: 'list', data: [{ price: { id: 'price_other' } } as Stripe.LineItem], has_more: false, url: '',
    },
  })), false);
});

test('checkout must belong to the authenticated account', () => {
  assert.equal(checkoutBelongsToAccount(session({
    client_reference_id: accountReference('account@example.com'),
    customer_details: { email: 'receipt@example.com' } as NonNullable<Stripe.Checkout.Session['customer_details']>,
  }), 'account@example.com'), true);
  assert.equal(checkoutBelongsToAccount(session({
    client_reference_id: 'legacy_nick',
    customer_details: { email: 'account@example.com' } as NonNullable<Stripe.Checkout.Session['customer_details']>,
  }), 'account@example.com'), true);
  assert.equal(checkoutBelongsToAccount(session({
    client_reference_id: 'legacy_nick',
    customer_details: { email: 'other@example.com' } as NonNullable<Stripe.Checkout.Session['customer_details']>,
  }), 'account@example.com'), false);
});

test('reconciliation filters by email and returns only the account product', async () => {
  const wrongProduct = session({
    id: 'cs_wrong',
    line_items: { object: 'list', data: [{ price: { id: 'price_other' } } as Stripe.LineItem], has_more: false, url: '' },
  });
  const expected = session({ id: 'cs_expected' });
  const stripe = {
    checkout: {
      sessions: {
        list: async (params: Stripe.Checkout.SessionListParams) => {
          assert.equal(params.customer_details?.email, 'account@example.com');
          assert.equal(params.status, 'complete');
          return { data: [wrongProduct, expected] };
        },
      },
    },
  } as unknown as Stripe;
  assert.equal((await findPaidCheckoutForEmail(stripe, ' Account@Example.com '))?.id, 'cs_expected');
});

test('pass tier encodes the season and costs R$ 30,00', () => {
  assert.equal(PASS_PRICE_CENTS, 3000); // R$ 30,00 — preço do Passe Premium
  assert.equal(passTier(3), 'pass-s3');
  assert.equal(passTier(12.9), 'pass-s12'); // floor defensivo
  // roundtrip: o tier do pedido devolve a temporada comprada
  assert.equal(parsePassTier(passTier(1)), 1);
  assert.equal(parsePassTier(passTier(42)), 42);
});

test('parsePassTier rejects everything that is not a pass order tier', () => {
  // tiers de COINS nunca podem ser lidos como passe (o coinsClaim os coleta)
  assert.equal(parsePassTier('p10'), null);
  assert.equal(parsePassTier('p30'), null);
  assert.equal(parsePassTier(''), null);
  assert.equal(parsePassTier('pass-s'), null);
  assert.equal(parsePassTier('pass-s0'), null);   // temporada começa em 1
  assert.equal(parsePassTier('pass-sX'), null);
  assert.equal(parsePassTier('pass-s3x'), null);
  assert.equal(parsePassTier('xpass-s3'), null);
});

test('pass correlation ids route through the ultcoins order path and match the pass LIKE filter', () => {
  // o prefixo "ultcoins:" é o que faz os webhooks (Stripe/Woovi) tratarem o
  // pagamento como PEDIDO (pending→paid) e nunca como conta vitalícia; o
  // padrão "pass-s%" é o que separa passClaim (passe) de coinsClaim (coins).
  const corr = `ultcoins:${passTier(7)}:abc:def`;
  assert.ok(corr.startsWith('ultcoins:'));
  assert.ok(passTier(7).startsWith('pass-s')); // LIKE 'pass-s%'
  assert.equal(parsePassTier(corr.split(':')[1]), 7);
});

test('webhook rejects altered payloads and accepts a valid Stripe signature', async () => {
  const previous = {
    databaseUrl: process.env.DATABASE_URL,
    stripeKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  };
  process.env.DATABASE_URL = 'postgresql://unused-for-this-event';
  process.env.STRIPE_SECRET_KEY = 'sk_test_signature_only';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';

  try {
    const payload = JSON.stringify({
      id: 'evt_test_123',
      object: 'event',
      type: 'customer.created',
      data: { object: { id: 'cus_test_123', object: 'customer' } },
    });
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    const valid = await stripeWebhook.fetch(new Request('https://example.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signature },
      body: payload,
    }));
    assert.equal(valid.status, 200);

    const altered = await stripeWebhook.fetch(new Request('https://example.com/api/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signature },
      body: `${payload} `,
    }));
    assert.equal(altered.status, 400);
  } finally {
    if (previous.databaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous.databaseUrl;
    if (previous.stripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previous.stripeKey;
    if (previous.webhookSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previous.webhookSecret;
  }
});

test('account price comes from PIX_PRICE_CENTS (default 2000)', async () => {
  const { accountPriceCents } = await import('./payments.js');
  const prev = process.env.PIX_PRICE_CENTS;
  try {
    delete process.env.PIX_PRICE_CENTS;
    assert.equal(accountPriceCents(), 2000);
    process.env.PIX_PRICE_CENTS = '3500';
    assert.equal(accountPriceCents(), 3500);
    process.env.PIX_PRICE_CENTS = 'lixo';
    assert.equal(accountPriceCents(), 2000);
    // sessão dinâmica (metadata.kind=account) vale se pagou >= preço atual
    process.env.PIX_PRICE_CENTS = '3500';
    const dyn = (amount: number) => session({ line_items: undefined, metadata: { kind: 'account' }, currency: 'brl', amount_total: amount });
    assert.equal(checkoutHasExpectedPrice(dyn(3500)), true);
    assert.equal(checkoutHasExpectedPrice(dyn(2000)), false);
    assert.equal(checkoutHasExpectedPrice(session({ line_items: undefined, amount_total: 3500, currency: 'brl' })), false);
  } finally {
    if (prev === undefined) delete process.env.PIX_PRICE_CENTS; else process.env.PIX_PRICE_CENTS = prev;
  }
});

test('account checkout falls back to the legacy Payment Link without Stripe key', async () => {
  const { accountCheckoutUrl } = await import('./payments.js');
  const prev = [process.env.STRIPE_SECRET_KEY, process.env.STRIPE];
  delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE;
  try {
    assert.equal(await accountCheckoutUrl('player@example.com'), checkoutUrl('player@example.com'));
  } finally {
    if (prev[0] !== undefined) process.env.STRIPE_SECRET_KEY = prev[0];
    if (prev[1] !== undefined) process.env.STRIPE = prev[1];
  }
});

// [paywall] todo checkout do Stripe sai em BRL (sem Adaptive Pricing → USD),
// no idioma de quem paga e com "ROAD TO MAJOR" na fatura (sufixo válido: ≤ 22, sem < > \ ' " *).
test('checkout do Stripe: BRL sem adaptive pricing e sufixo de fatura válido em qualquer idioma', async () => {
  const { stripeBrlPresentation, STRIPE_STATEMENT_SUFFIX } = await import('./payments.js');
  for (const [asked, locale] of [['pt-BR', 'pt-BR'], [['de'], 'de'], [undefined, 'auto']] as const) {
    const shown = stripeBrlPresentation(asked);
    assert.deepEqual(shown.adaptive_pricing, { enabled: false });
    assert.equal(shown.locale, locale);
    assert.equal(shown.payment_intent_data.statement_descriptor_suffix, STRIPE_STATEMENT_SUFFIX);
  }
  assert.ok(STRIPE_STATEMENT_SUFFIX.length <= 22);
  assert.ok(!/[<>\\'"*]/.test(STRIPE_STATEMENT_SUFFIX));
  assert.ok(/[a-z]/i.test(STRIPE_STATEMENT_SUFFIX));
});

test('idioma do Stripe: os dez do jogo, os que só o navegador fala e o que ninguém fala', async () => {
  const { stripeLocale } = await import('./payments.js');
  const cases: [unknown, string][] = [
    ['pt-BR', 'pt-BR'], ['pt-PT', 'pt'], ['en', 'en'], ['es', 'es'], ['fr', 'fr'], ['de', 'de'], ['ru', 'ru'], ['zh-CN', 'zh'], ['ja', 'ja'],
    // O Stripe não fala cazaque: vale o próximo idioma da pessoa ou, sem outro, o do navegador.
    [['kk', 'ru-KZ'], 'ru'], ['kk', 'auto'],
    [['cs-CZ', 'en'], 'cs'], ['pl', 'pl'], ['tr', 'tr'], ['pt', 'pt-BR'], ['pt-AO', 'pt-BR'], ['es-UY', 'es-419'], ['es-ES', 'es'], ['en-US', 'en'], ['en_GB', 'en-GB'], ['nn-NO', 'nb'], ['zh-TW', 'zh-TW'],
    [undefined, 'auto'], [null, 'auto'], ['', 'auto'], [[], 'auto'], [{}, 'auto'], [[1, 'xx', '<script>'], 'auto'], ['constructor', 'auto'],
  ];
  for (const [asked, locale] of cases) assert.equal(stripeLocale(asked), locale, JSON.stringify(asked));
});

test('checkout da conta leva o idioma pedido, e a volta sem pagar avisa o jogo', async () => {
  const { accountCheckoutParams } = await import('./payments.js');
  const params = accountCheckoutParams('player@example.com', 'https://roadtomajor.com.br', ['fr-FR']);
  assert.equal(params.locale, 'fr');
  assert.equal(params.line_items[0].price_data.currency, 'brl');
  assert.equal(params.cancel_url, 'https://roadtomajor.com.br/jogar?conta=cancelada');
  assert.equal(accountCheckoutParams('player@example.com', 'https://roadtomajor.com.br').locale, 'auto');
});

test('preço esperado: BRL certo passa; moeda local só com a conversão do Stripe a partir do BRL certo', async () => {
  const { checkoutBrlCents, LAUNCH_PROMO } = await import('./payments.js');
  const prev = process.env.PIX_PRICE_CENTS;
  process.env.PIX_PRICE_CENTS = '3500';
  try {
    const created = Date.parse(LAUNCH_PROMO.endsAt) / 1000 - 86_400, // na promoção: R$ 30
      from = (source_currency: string, amount_total: number) => ({ source_currency, amount_total, amount_subtotal: amount_total, fx_rate: '5.5' }),
      paid = (currency: string | null, amount_total: number | null, currency_conversion: unknown = null, extra: object = {}) =>
        session({ line_items: undefined, metadata: { kind: 'account' }, created, currency, amount_total, currency_conversion, ...extra } as Partial<Stripe.Checkout.Session>);
    const cases: [string, Stripe.Checkout.Session, boolean, number][] = [
      ['BRL certo', paid('brl', 3000), true, 3000],
      ['BRL a menos', paid('brl', 2999), false, 2999],
      ['BRL sem valor', paid('brl', null), false, -1],
      // API de 2025-03-31 em diante: a sessão segue em BRL, e a moeda da pessoa vai à parte
      ['dólar apresentado, BRL certo', paid('brl', 3000, null, { presentment_details: { presentment_amount: 545, presentment_currency: 'usd' } }), true, 3000],
      ['dólar apresentado, BRL a menos', paid('brl', 100, null, { presentment_details: { presentment_amount: 99_999, presentment_currency: 'usd' } }), false, 100],
      // API anterior: a sessão vem na moeda da pessoa, e o BRL fica em currency_conversion
      ['dólar convertido do BRL certo', paid('usd', 545, from('brl', 3000)), true, 3000],
      ['iene convertido do BRL certo', paid('jpy', 820, from('BRL', 3000)), true, 3000],
      ['dólar convertido de BRL a menos', paid('usd', 545, from('brl', 1000)), false, 1000],
      ['dólar sem conversão, por maior que seja', paid('usd', 999_999), false, -1],
      ['dólar convertido de outra moeda', paid('usd', 999_999, from('eur', 999_999)), false, -1],
      ['dólar de valor zero', paid('usd', 0, from('brl', 3000)), false, -1],
      ['sem moeda', paid(null, 3000, from('brl', 3000)), false, -1],
    ];
    for (const [name, s, ok, cents] of cases) assert.deepEqual([checkoutHasExpectedPrice(s), checkoutBrlCents(s)], [ok, cents], name);
    // Sem a marca do produto, nem a conversão certa libera a conta.
    assert.equal(checkoutHasExpectedPrice(paid('usd', 545, from('brl', 3000), { metadata: {} })), false);
  } finally { if (prev === undefined) delete process.env.PIX_PRICE_CENTS; else process.env.PIX_PRICE_CENTS = prev; }
});

test('o produto no Stripe sai no idioma da página, e quem o jogo não fala lê em inglês', async () => {
  const { accountCheckoutParams, accountProduct } = await import('./payments.js');
  const names = (asked?: unknown) => accountProduct(asked).name.replace('Road to Major · ', '');
  const cases: [unknown, string][] = [
    [['pt-BR'], 'Conta vitalícia'], [['pt-PT'], 'Conta vitalícia'], [['en-GB'], 'Lifetime account'], [['es-MX'], 'Cuenta vitalicia'], [['fr-CA'], 'Compte à vie'],
    [['de-AT'], 'Lebenslanges Konto'], [['ru'], 'Аккаунт навсегда'], [['ja'], '無期限アカウント'], [['zh-CN'], '终身账号'], [['zh-TW'], '终身账号'],
    [['kk'], 'Өмірлік аккаунт'], [['kk', 'ru-KZ'], 'Аккаунт навсегда'], [['cs-CZ'], 'Lifetime account'], [['xx'], 'Lifetime account'], [['constructor'], 'Lifetime account'],
    [undefined, 'Conta vitalícia'], [[], 'Conta vitalícia'],
  ];
  for (const [asked, name] of cases) assert.equal(names(asked), name, JSON.stringify(asked));
  const { price_data } = accountCheckoutParams('player@example.com', 'https://roadtomajor.com.br', ['de']).line_items[0];
  assert.deepEqual([price_data.currency, price_data.product_data], ['brl', accountProduct('de')]);
  // Quem escolhe os meios de pagamento é o painel do Stripe: é assim que Apple Pay e Google Pay aparecem.
  assert.equal('payment_method_types' in accountCheckoutParams('player@example.com', 'https://roadtomajor.com.br'), false);
});
