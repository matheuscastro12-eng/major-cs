// Apoiador: assinatura mensal OPCIONAL de quem já tem a conta vitalícia, para ajudar a pagar os servidores.
// Regras:
// - nunca decide acesso. Quem é vitalício (rtm_accounts.paid) tem tudo, com ou sem apoio, e nada daqui escreve em `paid`;
// - só conta vitalícia assina, e o valor é o desta constante: o navegador não manda preço;
// - o estado vem sempre do Stripe. Aviso, volta do checkout e cancelamento releem as assinaturas do cliente e gravam o
//   que está lá agora: aviso repetido ou fora de ordem não estraga nada;
// - cada conta tem um cliente só dela no Stripe, gravado antes do checkout. Aviso de cliente desconhecido é de outro
//   produto da mesma conta Stripe e é ignorado;
// - cancelar vale até o fim do mês já pago.
import type { NeonQueryFunction } from '@neondatabase/serverless';
import type Stripe from 'stripe';
import { checkoutBase, cleanEnv, createCheckoutSession, stripeBrlPresentation } from './payments.js';
import { recordPurchase } from './purchase-event.js';

export const SUPPORTER_PRICE_CENTS = 990; // R$ 9,90 por mês
export const SUPPORTER_KIND = 'supporter';

type Sql = NeonQueryFunction<false, false>;

/** active: em dia. ending: cancelada, vale até `until`. late: a renovação não passou, e o mês novo não foi pago. */
export interface Supporter { state: 'active' | 'ending' | 'late'; since: number; until: number; cents: number }

/** O preço do convite, ou 0 sem convite. Só convida com a chave ligada à mão: antes dela, o webhook do Stripe precisa ouvir os avisos de assinatura. */
export const supporterOffer = (): number =>
  cleanEnv(process.env.SUPPORTER_ENABLED) === '1' && (cleanEnv(process.env.STRIPE_SECRET_KEY) || cleanEnv(process.env.STRIPE)) && cleanEnv(process.env.STRIPE_WEBHOOK_SECRET)
    ? SUPPORTER_PRICE_CENTS : 0;

/** A mesma tabela de scripts/migrations/2026-12-27-apoiador.sql. Só o primeiro checkout a cria. */
export function supportersDdl(sql: Sql) {
  return sql`CREATE TABLE IF NOT EXISTS rtm_supporters (email TEXT PRIMARY KEY, customer_id TEXT NOT NULL UNIQUE, subscription_id TEXT, status TEXT NOT NULL DEFAULT 'none',
    since TIMESTAMPTZ, paid_until TIMESTAMPTZ, ending BOOLEAN NOT NULL DEFAULT false, synced_at TIMESTAMPTZ NOT NULL DEFAULT '-infinity', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
}

/** Sem a tabela, ninguém apoia ainda. Qualquer outro erro do banco sobe. */
const noTable = (error: unknown) => (error as { code?: string })?.code === '42P01';
const orNone = async <T>(rows: Promise<T[]>): Promise<T[]> => rows.catch((e) => { if (noTable(e)) return []; throw e; });
const missing = (error: unknown) => (error as { code?: string })?.code === 'resource_missing';

interface Saved { status: unknown; since: unknown; paid_until: unknown; ending: unknown }
export function supporterView(row: Saved | undefined, now = Date.now()): Supporter | null {
  if (!row) return null;
  const ms = (v: unknown) => new Date(v as string | Date).getTime() || 0,
    status = String(row.status), facts = { since: ms(row.since), until: ms(row.paid_until), cents: SUPPORTER_PRICE_CENTS };
  if (status === 'past_due' || status === 'unpaid') return { state: 'late', ...facts };
  if (status !== 'active') return null;
  if (!row.ending) return { state: 'active', ...facts };
  return facts.until > now ? { state: 'ending', ...facts } : null;
}
export async function supporterOf(sql: Sql, email: string): Promise<Supporter | null> {
  const rows = await orNone(sql`SELECT status, since, paid_until, ending FROM rtm_supporters WHERE email=${email}`);
  return supporterView(rows[0] as Saved | undefined);
}
const customerOf = async (sql: Sql, email: string): Promise<string | null> => {
  const rows = await orNone(sql`SELECT customer_id FROM rtm_supporters WHERE email=${email}`);
  return rows.length ? String(rows[0].customer_id) : null;
};

/** A assinatura é a nossa: a marca, a moeda, o valor e o mês. */
export function isSupporterSub(sub: Stripe.Subscription): boolean {
  const price = sub.items.data[0]?.price;
  return sub.metadata?.kind === SUPPORTER_KIND && sub.items.data.length === 1
    && price?.currency === 'brl' && price.unit_amount === SUPPORTER_PRICE_CENTS
    && price.recurring?.interval === 'month' && price.recurring.interval_count === 1;
}
const DUE = ['past_due', 'unpaid'], LIVE = ['active', ...DUE];
const rank = (s: Stripe.Subscription) => (s.status === 'active' ? 2 : DUE.includes(s.status) ? 1 : 0);
/** Até quando está pago. Na renovação que falhou, o Stripe já anda o período: o que foi pago acaba onde ele começa. */
export function paidUntil(sub: Stripe.Subscription): number {
  const item = sub.items.data[0];
  if (sub.status === 'active') return item.current_period_end;
  return sub.ended_at ?? item.current_period_start;
}

/** As assinaturas de apoio do cliente, a que vale primeiro. */
async function subsOf(stripe: Stripe, customer: string): Promise<Stripe.Subscription[]> {
  const { data } = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 });
  return data.filter(isSupporterSub).sort((a, b) => rank(b) - rank(a) || b.created - a.created);
}

/** Lê o Stripe e grava. Duas leituras juntas: fica a que começou depois. */
export async function syncSupporter(sql: Sql, stripe: Stripe, customer: string): Promise<Stripe.Subscription[]> {
  const asked = new Date().toISOString(),
    subs = await subsOf(stripe, customer), sub = subs[0];
  if (sub)
    await sql`UPDATE rtm_supporters SET subscription_id=${sub.id}, status=${sub.status}, since=LEAST(since, to_timestamp(${sub.created}::float8)),
      paid_until=to_timestamp(${paidUntil(sub)}::float8), ending=${sub.cancel_at_period_end || sub.cancel_at !== null}, synced_at=${asked}::timestamptz
      WHERE customer_id=${customer} AND synced_at <= ${asked}::timestamptz`;
  return subs;
}

export const SUPPORTER_ACTIONS = ['supporterCheckout', 'supporterCancel', 'supporterResume', 'supporterPay', 'supporterSync'];
type Reply = { status: number; body: Record<string, unknown> };
const no = (status: number, error: string): Reply => ({ status, body: { error } });

/** O que a própria pessoa faz com o apoio. Cancelar e ver o estado funcionam mesmo com o convite desligado. */
export async function supporterAction(sql: Sql, stripe: Stripe, action: string, email: string, origin: unknown, locale?: unknown): Promise<Reply> {
  const now = async (extra = {}): Promise<Reply> => ({ status: 200, body: { supporter: await supporterOf(sql, email), ...extra } });
  if (action === 'supporterCheckout') return checkout(sql, stripe, email, origin, locale, now);
  const customer = await customerOf(sql, email);
  if (!customer) return now();
  const subs = await syncSupporter(sql, stripe, customer);
  if (action === 'supporterSync') return now();
  if (action === 'supporterPay') {
    // A página da fatura é do próprio Stripe, e aceita outro cartão.
    const late = subs.find((s) => DUE.includes(s.status)),
      open = late && (await stripe.invoices.list({ subscription: late.id, status: 'open', limit: 1 })).data[0];
    return open?.hosted_invoice_url ? now({ url: open.hosted_invoice_url }) : now();
  }
  if (action === 'supporterCancel')
    for (const sub of subs) {
      if (sub.status === 'active' && !sub.cancel_at_period_end) await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true });
      // O mês novo não foi pago: não há o que esperar, e ninguém tenta cobrar de novo.
      else if (DUE.includes(sub.status)) await stripe.subscriptions.cancel(sub.id);
    }
  // Só a que vale volta: se um dia houver duas, desistir de cancelar não religa a outra.
  if (action === 'supporterResume' && subs[0]?.status === 'active' && subs[0].cancel_at_period_end)
    await stripe.subscriptions.update(subs[0].id, { cancel_at_period_end: false });
  await syncSupporter(sql, stripe, customer);
  return now();
}

async function checkout(sql: Sql, stripe: Stripe, email: string, origin: unknown, locale: unknown, now: (extra?: object) => Promise<Reply>): Promise<Reply> {
  const account = await sql`SELECT nick FROM rtm_accounts WHERE email=${email} AND paid`;
  if (!account.length) return no(403, 'O apoio mensal é para quem já tem a conta vitalícia.');
  if (!supporterOffer()) return no(503, 'O apoio mensal ainda não está disponível.');
  await supportersDdl(sql);
  let customer = await customerOf(sql, email);
  if (customer) {
    try {
      if ((await syncSupporter(sql, stripe, customer)).some((s) => LIVE.includes(s.status))) return now({ already: true });
      // Um checkout aberto por vez: dois abertos poderiam virar duas assinaturas.
      const { data } = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 10 });
      const open = data.find((s) => s.metadata?.kind === SUPPORTER_KIND && s.url);
      if (open) return now({ url: open.url });
    } catch (e) {
      if (!missing(e)) throw e;
      // apagado no painel do Stripe, ou criado com outra chave: começa de novo
      await sql`DELETE FROM rtm_supporters WHERE customer_id=${customer}`;
      customer = null;
    }
  }
  if (!customer) {
    const made = await stripe.customers.create({ email, name: String(account[0].nick ?? '') || undefined, metadata: { kind: SUPPORTER_KIND } });
    // Dois cliques juntos: vale o cliente gravado primeiro.
    const [row] = await sql`INSERT INTO rtm_supporters AS s (email, customer_id) VALUES (${email}, ${made.id})
      ON CONFLICT (email) DO UPDATE SET customer_id = s.customer_id RETURNING customer_id`;
    customer = String(row.customer_id);
  }
  const base = checkoutBase(origin), metadata = { kind: SUPPORTER_KIND }, { adaptive_pricing, locale: language } = stripeBrlPresentation(locale);
  const session = await createCheckoutSession(stripe, {
    // payment_intent_data não existe em assinatura: vão só a moeda sem conversão e o idioma
    adaptive_pricing, locale: language,
    mode: 'subscription',
    payment_method_types: ['card'],
    customer,
    metadata,
    subscription_data: { metadata, description: 'Road to Major · Apoiador' },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'brl',
        unit_amount: SUPPORTER_PRICE_CENTS,
        recurring: { interval: 'month' },
        product_data: { name: 'Road to Major · Apoiador', description: 'Apoio mensal opcional. A conta vitalícia continua sua, com ou sem ele.' },
      },
    }],
    success_url: `${base}/jogar?apoio=ok`,
    cancel_url: `${base}/jogar?apoio=cancelado`,
  });
  return session.url ? now({ url: session.url }) : no(502, 'Não consegui falar com o Stripe agora.');
}

/** Os avisos que o webhook do Stripe precisa ouvir para o apoio funcionar. */
export const SUPPORTER_EVENTS = new Set([
  'checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed',
]);
/** O aviso do Stripe, já com a assinatura conferida. false: não é de um apoiador, e o webhook segue o caminho de sempre. */
export async function supporterEvent(sql: Sql, stripe: Stripe, event: Stripe.Event): Promise<boolean> {
  if (!SUPPORTER_EVENTS.has(event.type)) return false;
  const about = event.data.object as { id: string; customer?: string | { id: string } | null; amount_paid?: number; currency?: string },
    customer = typeof about.customer === 'string' ? about.customer : about.customer?.id;
  if (!customer) return false;
  const known = await orNone(sql`SELECT 1 FROM rtm_supporters WHERE customer_id=${customer}`);
  if (!known.length) return false;
  await syncSupporter(sql, stripe, customer);
  if (event.type === 'invoice.paid' && about.currency === 'brl' && Number(about.amount_paid) > 0) {
    // funil: uma venda por fatura, mesmo com o aviso repetido
    const fresh = await sql`INSERT INTO rtm_webhook_events (provider, event_key) VALUES ('stripe', ${about.id}) ON CONFLICT DO NOTHING RETURNING event_key`;
    if (fresh.length) await recordPurchase(sql, { provider: 'stripe', product: 'supporter', cents: Number(about.amount_paid), corr: about.id });
  }
  return true;
}

/** A conta saiu ou perdeu o acesso: nada mais é cobrado, a partir de agora. Lança se o Stripe não confirmar. */
export async function stopSupporter(sql: Sql, stripe: () => Stripe, email: string): Promise<void> {
  const customer = await customerOf(sql, email);
  if (!customer) return;
  const api = stripe();
  try {
    for (const sub of await subsOf(api, customer)) if (LIVE.includes(sub.status)) await api.subscriptions.cancel(sub.id);
    // Quem deixou o checkout aberto em outra aba não assina depois.
    for (const s of (await api.checkout.sessions.list({ customer, status: 'open', limit: 10 })).data) await api.checkout.sessions.expire(s.id);
    await syncSupporter(sql, api, customer);
  } catch (e) {
    if (!missing(e)) throw e;
  }
}
