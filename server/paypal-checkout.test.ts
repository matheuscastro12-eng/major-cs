import assert from 'node:assert/strict';
import test from 'node:test';
import Stripe from 'stripe';
process.env.APP_SECRET ??= 'test-app-secret';
import { accountCheckoutParams, createCheckoutSession, paypalRefused, resetPaypalRefusal } from './payments.js';

// O erro sai das classes do SDK: nelas `type` é o nome da classe, e não o tipo da API.
const refusal = () => new Stripe.errors.StripeInvalidRequestError({
  type: 'invalid_request_error',
  param: 'payment_method_types',
  message: 'The payment method type "paypal" is invalid. Please ensure the provided type is activated in your dashboard',
});
// Stripe de mentira: guarda o que cada sessão pediu e recusa o PayPal quando mandado.
function fakeStripe(refusePaypal: boolean | 'other') {
  const calls: Stripe.Checkout.SessionCreateParams[] = [];
  const stripe = {
    checkout: {
      sessions: {
        create: async (params: Stripe.Checkout.SessionCreateParams) => {
          calls.push(params);
          if (refusePaypal && params.payment_method_types?.includes('paypal')) {
            if (refusePaypal === 'other') throw new Stripe.errors.StripeAPIError({ type: 'api_error', message: 'Stripe fora do ar' });
            throw refusal();
          }
          return { id: `cs_${calls.length}`, url: 'https://checkout.stripe.test' } as Stripe.Checkout.Session;
        },
      },
    },
  } as unknown as Pick<Stripe, 'checkout'>;
  return { stripe, calls };
}

const params = () => accountCheckoutParams('player@example.com', 'https://roadtomajor.com.br', 'pl');

test('sem STRIPE_PAYPAL o checkout segue igual: nenhuma lista de formas de pagamento', async () => {
  delete process.env.STRIPE_PAYPAL;
  resetPaypalRefusal();
  const { stripe, calls } = fakeStripe(false);
  await createCheckoutSession(stripe, params());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payment_method_types, undefined);
  assert.equal(calls[0].line_items?.[0].price_data?.currency, 'brl');
});

test('com STRIPE_PAYPAL=1 e PayPal aceito, a sessão pede cartão e PayPal', async () => {
  process.env.STRIPE_PAYPAL = '1';
  resetPaypalRefusal();
  const { stripe, calls } = fakeStripe(false);
  const session = await createCheckoutSession(stripe, params());
  assert.equal(session.url, 'https://checkout.stripe.test');
  assert.deepEqual(calls.map((c) => c.payment_method_types), [['card', 'paypal']]);
  delete process.env.STRIPE_PAYPAL;
});

test('com STRIPE_PAYPAL=1 e PayPal recusado (conta BR cobrando em BRL), o cartão abre mesmo assim', async () => {
  process.env.STRIPE_PAYPAL = '1';
  resetPaypalRefusal();
  const { stripe, calls } = fakeStripe(true);
  const session = await createCheckoutSession(stripe, { ...params(), payment_method_types: ['card'] }, 1_000);
  assert.equal(session.url, 'https://checkout.stripe.test');
  assert.deepEqual(calls.map((c) => c.payment_method_types), [['card', 'paypal'], ['card']]);
  // Recusa lembrada: a próxima sessão vai direto ao pedido de sempre.
  await createCheckoutSession(stripe, params(), 2_000);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].payment_method_types, undefined);
  // Passados 10 minutos, tenta o PayPal de novo.
  await createCheckoutSession(stripe, params(), 1_000 + 600_001);
  assert.deepEqual(calls[3].payment_method_types, ['card', 'paypal']);
  delete process.env.STRIPE_PAYPAL;
  resetPaypalRefusal();
});

test('assinatura sem PayPal não tira o PayPal da compra', async () => {
  process.env.STRIPE_PAYPAL = '1';
  resetPaypalRefusal();
  await createCheckoutSession(fakeStripe(true).stripe, { ...params(), mode: 'subscription', payment_method_types: ['card'] }, 1_000);
  const { stripe, calls } = fakeStripe(false);
  await createCheckoutSession(stripe, params(), 2_000);
  assert.deepEqual(calls.map((c) => c.payment_method_types), [['card', 'paypal']]);
  delete process.env.STRIPE_PAYPAL;
  resetPaypalRefusal();
});

test('erro do Stripe que não é recusa do PayPal continua subindo', async () => {
  process.env.STRIPE_PAYPAL = '1';
  resetPaypalRefusal();
  const { stripe, calls } = fakeStripe('other');
  await assert.rejects(createCheckoutSession(stripe, params()), /fora do ar/);
  assert.equal(calls.length, 1);
  delete process.env.STRIPE_PAYPAL;
});

test('paypalRefused reconhece a recusa do Stripe e ignora outras falhas', () => {
  assert.equal(paypalRefused(refusal()), true);
  assert.equal(paypalRefused(new Stripe.errors.StripeInvalidRequestError({ type: 'invalid_request_error', param: 'success_url', message: 'Not a valid URL' })), false);
  assert.equal(paypalRefused({ type: 'invalid_request_error', param: 'payment_method_types', message: 'The payment method type "paypal" is invalid.' }), true);
  assert.equal(paypalRefused({ type: 'invalid_request_error', message: 'Invalid currency: brl is not supported for paypal' }), true);
  assert.equal(paypalRefused({ type: 'card_error', message: 'card declined' }), false);
  assert.equal(paypalRefused(null), false);
});
