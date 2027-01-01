// A compra que começou em um navegador e continua em outro: a trava de 25 h não cede a quem só sabe o e-mail, e sai para quem
// prova que ele é seu. Rotas de verdade contra um Postgres em memória.
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import test from 'node:test';
import Stripe from 'stripe';
import { vi } from 'vitest';
import account from '../api/account.js';
import webhook from '../api/stripe-webhook.js';
import { accountPriceCents, accountReference } from './payments.js';
import { openDb } from './pglite.testkit.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_local';

const EMAIL = 'dona@example.com', FIRST = 'a'.repeat(64), OTHER = 'b'.repeat(64), CODE = '123456';
const call = async (body: Record<string, unknown>) => {
  const out = { code: 0, body: {} as Record<string, unknown> };
  await account({ method: 'POST', body, headers: { 'x-forwarded-for': '203.0.113.7' } }, {
    status: (code) => ({ json: (b) => { out.code = code; out.body = b as Record<string, unknown>; } }), setHeader: () => undefined,
  });
  return out;
};
const signup = (setupKey: string) => call({ action: 'emailSignup', email: EMAIL, setupKey });
const me = (token: unknown) => call({ action: 'me', token });

test('outro navegador só assume a compra com o código do e-mail, e a conta paga fica com a senha dele', async () => {
  const { db, close } = await openDb(), error = console.error, stripe = new Stripe('sk_test_local');
  // Sem Stripe: a conferência de pagamento do `me` só registra que não conseguiu perguntar.
  delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE;
  console.error = () => undefined;
  const mailed = async (code = CODE) => {
    const salt = randomBytes(16).toString('hex');
    await db.query(`INSERT INTO rtm_password_resets (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '30 minutes')
      ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0`, [EMAIL, `${salt}:${scryptSync(code, salt, 64).toString('hex')}`]);
  };
  try {
    const first = await signup(FIRST);
    assert.equal(first.code, 200);
    await db.query('UPDATE rtm_pending_signups SET held_at = now()');

    // Só com o e-mail: recusado, e nada muda para quem está pagando.
    const refused = await signup(OTHER);
    assert.deepEqual([refused.code, refused.body.reason, refused.body.token], [409, 'pagamento-aberto', undefined]);
    await mailed();
    const guess = await call({ action: 'resetConfirm', email: EMAIL, code: '654321', password: 'senha-de-fora' });
    assert.deepEqual([guess.code, guess.body.token], [401, undefined]);
    assert.equal((await me(first.body.token)).body.pending, true);
    assert.equal((await signup(FIRST)).code, 200);

    // Com o código: sessão do cadastro pendente, ainda sem pagar. A do primeiro navegador termina.
    const proved = await call({ action: 'resetConfirm', email: EMAIL, code: CODE, password: 'minha-senha' });
    assert.deepEqual([proved.code, proved.body.pending, proved.body.paid], [200, true, false]);
    const seen = await me(proved.body.token);
    assert.deepEqual([seen.code, seen.body.pending, seen.body.needsPassword], [200, true, false]);
    assert.equal((await me(first.body.token)).code, 401);
    assert.equal((await call({ action: 'setPassword', token: first.body.token, setupKey: FIRST, password: 'tomada', nick: 'x12' })).code, 403);

    // O pagamento cai: a sessão continua, a senha entra, e a chave antiga não abre nada.
    process.env.STRIPE_SECRET_KEY = 'sk_test_local';
    const paid = { id: 'cs_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', currency: 'brl', amount_total: accountPriceCents(), customer_email: EMAIL, client_reference_id: accountReference(EMAIL), metadata: { kind: 'account' }, line_items: { data: [] } };
    const spy = vi.spyOn(Object.getPrototypeOf(stripe.checkout.sessions) as typeof stripe.checkout.sessions, 'retrieve').mockImplementation((async () => paid) as never);
    const raw = JSON.stringify({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_1', object: 'checkout.session' } } });
    const told = await webhook.fetch(new Request('https://exemplo.test/api/stripe-webhook', { method: 'POST', body: raw, headers: { 'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload: raw, secret: 'whsec_local' }) } }));
    spy.mockRestore();
    assert.deepEqual(await told.json(), { received: true, processed: true });
    assert.equal((await me(proved.body.token)).body.paid, true);
    assert.equal((await call({ action: 'login', email: EMAIL, password: 'minha-senha' })).code, 200);
    assert.equal((await signup(FIRST)).body.reason, 'ja-tem-conta');

    // Conta que já existe: trocar a senha pelo código não devolve sessão de cadastro.
    await mailed();
    assert.deepEqual((await call({ action: 'resetConfirm', email: EMAIL, code: CODE, password: 'outra-senha' })).body, { ok: true });
  } finally { console.error = error; delete process.env.STRIPE_SECRET_KEY; await close(); }
});
