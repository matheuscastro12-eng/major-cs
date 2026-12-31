import { neon } from '@neondatabase/serverless';
import type Stripe from 'stripe';
import { expectedOrder, logSettleAttention, settleOrder, stripePaidCents } from '../server/order-settle.js';
import { checkoutKey, productOfTier, recordPurchase } from '../server/purchase-event.js';
import {
  accessOverridesDdl,
  accountReference,
  ACCOUNT_CHECKOUT_KIND,
  assignFounderNumbers,
  checkoutBrlCents,
  checkoutEmail,
  checkoutHasExpectedPrice,
  checkoutIsPaid,
  cleanEnv,
  erasedSalesDdl,
  normalizeEmail,
  retrieveCheckout,
  stripeClient,
} from '../server/payments.js';
import { raiseSessionFloorIfPending, sessionFloorDdl } from '../server/session.js';
import { supporterEvent, SUPPORTER_EVENTS } from '../server/supporter.js';

const PAYMENT_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);

async function fetchHandler(request: Request): Promise<Response> {
  if (request.method !== 'POST') return Response.json({ error: 'method' }, { status: 405 });

  const webhookSecret = cleanEnv(process.env.STRIPE_WEBHOOK_SECRET);
  const databaseUrl = cleanEnv(process.env.DATABASE_URL);
  if (!webhookSecret || !databaseUrl) {
    return Response.json({ error: 'Webhook não configurado' }, { status: 500 });
  }

  const signature = request.headers.get('stripe-signature');
  if (!signature) return Response.json({ error: 'Assinatura ausente' }, { status: 400 });

  const stripe = stripeClient();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), signature, webhookSecret);
  } catch {
    return Response.json({ error: 'Assinatura inválida' }, { status: 400 });
  }

  if (!PAYMENT_EVENTS.has(event.type) && !SUPPORTER_EVENTS.has(event.type)) return Response.json({ received: true, processed: false });

  const sql = neon(databaseUrl);
  // apoio mensal: assinatura e faturas. Nunca passa pelo caminho da vitalícia
  if (await supporterEvent(sql, stripe, event)) return Response.json({ received: true, processed: true, supporter: true });
  if (!PAYMENT_EVENTS.has(event.type)) return Response.json({ received: true, processed: false });

  const eventSession = event.data.object as Stripe.Checkout.Session;
  const session = await retrieveCheckout(stripe, eventSession.id);
  if (!checkoutIsPaid(session)) {
    return Response.json({ received: true, processed: false });
  }

  // Compra de COINS do Ultimate ou do PASSE Premium (cartão): metadata.kind
  // 'coins'/'pass' ou client_reference_id "ultcoins:...". Marca o pedido pago
  // (method='stripe') e PARA aqui — pedidos NÃO ativam conta vitalícia.
  // Espelha o caminho do woovi-webhook. O passe reusa rtm_coin_orders com
  // tier "pass-s<N>" (coins=0) — mesmo ciclo pending → paid → claimed.
  const coinCorr = String(session.metadata?.correlationID ?? session.client_reference_id ?? '');
  if (session.metadata?.kind === 'coins' || session.metadata?.kind === 'pass' || coinCorr.startsWith('ultcoins:')) {
    await sql`CREATE TABLE IF NOT EXISTS rtm_coin_orders (correlation_id TEXT PRIMARY KEY, email TEXT NOT NULL, tier TEXT NOT NULL, coins INT NOT NULL, cents INT NOT NULL, status TEXT DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT now(), paid_at TIMESTAMPTZ, claimed_at TIMESTAMPTZ, method TEXT DEFAULT 'pix')`;
    await sql`ALTER TABLE rtm_coin_orders ADD COLUMN IF NOT EXISTS method TEXT DEFAULT 'pix'`;
    // valor cobrado tem de bater com o pedido; passe já pago da temporada vira
    // 'duplicate' (O0-41) — regras em server/order-settle.ts, iguais às do Pix.
    const cents = stripePaidCents(session); // BRL obrigatório; outra moeda = -1 (value_mismatch)
    // rede de segurança: sessão paga sem pedido registrado (falha entre criar a
    // sessão e gravar o pedido). Reconstrói pelo tier com a TABELA do servidor
    // (valor e coins), igual ao Woovi — não pelo valor pago nem pelo metadata.
    const tier = String(session.metadata?.tier ?? coinCorr.split(':')[1] ?? '');
    const exp = expectedOrder(tier);
    const orphan = exp && {
      email: normalizeEmail(String(session.metadata?.email ?? checkoutEmail(session) ?? '')),
      tier,
      coins: exp.coins,
      cents: exp.cents,
    };
    const r = await settleOrder(sql, coinCorr, cents, 'stripe', orphan);
    logSettleAttention('stripe', coinCorr, cents, r);
    // funil: só a baixa nova ('already' = o Stripe reenviou o evento)
    if (r.status === 'paid') await recordPurchase(sql, { provider: 'stripe', product: productOfTier(tier), tier, cents, corr: coinCorr });
    return Response.json({ received: true, processed: r.status === 'paid' || r.status === 'already', coins: true, status: r.status });
  }

  // Conta vitalícia: exige o preço esperado do produto de conta.
  if (!checkoutHasExpectedPrice(session)) {
    // Paga, nossa e recusada: alguém pagou e ficou sem a conta. Vai para o log, sem o e-mail.
    if (session.metadata?.kind === ACCOUNT_CHECKOUT_KIND) console.error('account_price_mismatch', session.id, session.currency, session.amount_total);
    return Response.json({ received: true, processed: false });
  }

  await sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS rtm_accounts (email TEXT PRIMARY KEY, nick TEXT, pass_hash TEXT NOT NULL, paid BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now())`,
    sql`ALTER TABLE rtm_accounts ADD COLUMN IF NOT EXISTS stripe_ref TEXT`,
    sql`ALTER TABLE rtm_accounts ADD COLUMN IF NOT EXISTS is_founder BOOLEAN DEFAULT false`,
    sql`ALTER TABLE rtm_accounts ADD COLUMN IF NOT EXISTS founder_no INT`,
    sql`ALTER TABLE rtm_accounts ADD COLUMN IF NOT EXISTS payment_method TEXT`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS rtm_accounts_stripe_ref_idx ON rtm_accounts (stripe_ref) WHERE stripe_ref IS NOT NULL`,
    sql`CREATE TABLE IF NOT EXISTS rtm_paid_emails (email TEXT PRIMARY KEY, created_at TIMESTAMPTZ DEFAULT now())`,
    sql`CREATE TABLE IF NOT EXISTS rtm_payment_sessions (session_id TEXT PRIMARY KEY, email TEXT NOT NULL, stripe_event_id TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
    sql`CREATE TABLE IF NOT EXISTS rtm_pending_signups (email TEXT PRIMARY KEY, nick TEXT, pass_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
    sessionFloorDdl(sql),
    accessOverridesDdl(sql), // assignFounderNumbers consulta
    erasedSalesDdl(sql),
  ]);

  // a pessoa excluiu a conta, e a venda já está guardada sem ela: o Stripe repetir o aviso não traz o e-mail de volta
  const erased = await sql`SELECT 1 FROM rtm_erased_sales WHERE ck = ${checkoutKey(session.id)}`;
  if (erased.length) return Response.json({ received: true, processed: false });

  let email = '';
  if (session.client_reference_id) {
    const account = await sql`SELECT email FROM rtm_accounts WHERE stripe_ref=${session.client_reference_id} LIMIT 1`;
    email = account.length ? String(account[0].email) : '';
  }
  if (!email) email = checkoutEmail(session);
  if (!/\S+@\S+\.\S+/.test(email)) {
    return Response.json({ received: true, processed: false });
  }

  const [newSession] = await sql.transaction([
    sql`INSERT INTO rtm_payment_sessions (session_id, email, stripe_event_id) VALUES (${session.id}, ${email}, ${event.id}) ON CONFLICT (session_id) DO NOTHING RETURNING session_id`,
    sql`INSERT INTO rtm_paid_emails (email) VALUES (${email}) ON CONFLICT DO NOTHING`,
    // sessões abertas antes do pagamento só seguem com a credencial que a conta herda (server/session.ts)
    raiseSessionFloorIfPending(sql, email),
    // promove o cadastro pendente em conta paga (só pago tem conta)
    sql`INSERT INTO rtm_accounts (email, nick, pass_hash, paid, stripe_ref)
        SELECT email, nick, pass_hash, true, ${accountReference(email)} FROM rtm_pending_signups WHERE email=${email}
        ON CONFLICT (email) DO UPDATE SET paid=true`,
    // método real vence o 'admin' de um grant antigo (senão a conta nunca entraria na fila de Fundador)
    sql`UPDATE rtm_accounts SET paid=true, stripe_ref=COALESCE(stripe_ref, ${accountReference(email)}),
        payment_method=CASE WHEN payment_method IS NULL OR payment_method='admin' THEN 'stripe' ELSE payment_method END
        WHERE email=${email}`,
    sql`DELETE FROM rtm_pending_signups WHERE email=${email}`,
  ]);

  // número de Fundador na ordem do pagamento, atribuído uma vez só (O0-42).
  await assignFounderNumbers(sql);
  // funil: 1 purchase_done por sessão paga (o reenvio do Stripe não insere a sessão de novo)
  if (newSession.length) await recordPurchase(sql, { provider: 'stripe', product: 'vitalicia', cents: checkoutBrlCents(session), corr: session.id });

  return Response.json({ received: true, processed: true });
}

export default { fetch: fetchHandler };
