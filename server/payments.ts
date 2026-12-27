import type { NeonQueryFunction } from '@neondatabase/serverless';
import { createHmac } from 'node:crypto';
import Stripe from 'stripe';
import { referenceSecret } from './auth.js';

const DEFAULT_PAYMENT_LINK = 'https://buy.stripe.com/4gM3cv4zGa2Vfcx5jQ1RC01';
export const DEFAULT_PRICE_ID = 'price_1Tkp7NEHvCNyCbcUcYzHFZvK';

export const cleanEnv = (value?: string): string => value?.replace(/^\uFEFF/, '').trim() ?? '';

// teto do selo de Fundador (numerados; o resto paga e joga, s\u00F3 n\u00E3o ganha n\u00FAmero).
export const founderLimit = (): number => Number(cleanEnv(process.env.FOUNDER_LIMIT) || '500') || 500;

// cliente sql do neon (template tag + transaction), o mesmo das rotas.
type FounderSql = NeonQueryFunction<false, false>;

// Decisões manuais do admin que os pagamentos precisam respeitar (tabela aditiva):
// - revoked_at: acesso revogado. A reconciliação com o Stripe ignora pagamento
//   anterior a esta data — antes o login seguinte devolvia o acesso revogado;
// - courtesy_at: acesso concedido SEM pagamento. Distingue cortesia de venda
//   quando o e-mail ainda não tem conta (onde não há payment_method);
// - founder_removed_at: selo de Fundador retirado à mão; não volta sozinho.
export function accessOverridesDdl(sql: FounderSql) {
  return sql`CREATE TABLE IF NOT EXISTS rtm_access_overrides (email TEXT PRIMARY KEY, revoked_at TIMESTAMPTZ, courtesy_at TIMESTAMPTZ, founder_removed_at TIMESTAMPTZ, actor TEXT, updated_at TIMESTAMPTZ DEFAULT now())`;
}

// Venda da conta de quem excluiu a conta (server/erase-account.ts): valor, data e meio, sem dizer de quem é.
// ck = a chave da cobrança no funil (server/purchase-event.ts); cents NULL = o webhook não gravou o valor.
export function erasedSalesDdl(sql: FounderSql) {
  return sql`CREATE TABLE IF NOT EXISTS rtm_erased_sales (ck TEXT PRIMARY KEY, day DATE, method TEXT NOT NULL, cents INT)`;
}

// Método de pagamento PROVADO da vitalícia, como subconsulta SQL (NULL = sem
// prova). stripe_ref NÃO serve de prova: é um HMAC do e-mail gravado em todo
// login, inclusive de quem pagou por Pix. As provas são a sessão de checkout
// paga (Stripe) e a cobrança "rtm-<email>-<unix>" processada pelo webhook (Pix).
// Só vale pagamento posterior à cortesia; sem ele, cortesia = 'admin'.
export function paidMethodEvidence(sql: FounderSql, email: unknown) {
  return sql`(SELECT CASE
      WHEN EXISTS (SELECT 1 FROM rtm_payment_sessions s WHERE s.email = k.email AND s.created_at > COALESCE(v.courtesy_at, '-infinity'::timestamptz)) THEN 'stripe'
      WHEN EXISTS (SELECT 1 FROM rtm_webhook_events w WHERE w.provider = 'woovi' AND w.correlation_id LIKE 'rtm-%'
        AND lower(regexp_replace(w.correlation_id, '-[0-9]+$', '')) = 'rtm-' || k.email AND w.created_at > COALESCE(v.courtesy_at, '-infinity'::timestamptz)) THEN 'pix'
      WHEN v.courtesy_at IS NOT NULL THEN 'admin'
    END FROM (SELECT ${email}::text AS email) k LEFT JOIN rtm_access_overrides v ON v.email = k.email)`;
}

// Numeração de FUNDADOR estável (O0-42/ECON-13). Antes o renumber reordenava
// TODOS os pagos a cada pagamento, revogação ou grant: um revoke deslocava todo
// mundo depois dele e podia tirar o selo do #500, que é o que foi vendido.
// Agora:
// - founder_no é atribuído UMA vez (MAX+1 sob advisory lock), na ordem do
//   pagamento, só pra quem ainda não tem número; número dado nunca muda;
// - o teto vale pro MAIOR número emitido: número de conta revogada fica
//   aposentado (não volta pra fila) e o #500 é o último pra sempre;
// - conta concedida pelo admin (payment_method 'admin') não consome vaga;
// - quem tem número e voltou a ser pago recupera o selo (is_founder).
// Idempotente e barato quando não há ninguém sem número (UPDATE de 0 linhas).
export async function assignFounderNumbers(sql: FounderSql, limit = founderLimit()): Promise<void> {
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext('rtm_founder_no'))`,
    sql`
      WITH base AS (SELECT COALESCE(MAX(founder_no), 0) AS top FROM rtm_accounts),
      queue AS (
        SELECT a.email,
               row_number() OVER (ORDER BY COALESCE(pe.created_at, a.created_at), a.created_at, a.email) AS rn
        FROM rtm_accounts a
        LEFT JOIN rtm_paid_emails pe ON pe.email = a.email
        WHERE a.paid AND a.founder_no IS NULL AND COALESCE(a.payment_method, '') <> 'admin'
          AND NOT EXISTS (SELECT 1 FROM rtm_access_overrides v WHERE v.email = a.email AND v.founder_removed_at IS NOT NULL)
      )
      UPDATE rtm_accounts a
      SET founder_no = (base.top + q.rn)::int, is_founder = true
      FROM queue q, base
      WHERE a.email = q.email AND base.top + q.rn <= ${limit}`,
    sql`UPDATE rtm_accounts a SET is_founder = true WHERE paid AND founder_no IS NOT NULL AND NOT COALESCE(is_founder, false)
        AND NOT EXISTS (SELECT 1 FROM rtm_access_overrides v WHERE v.email = a.email AND v.founder_removed_at IS NOT NULL)`,
  ]);
}

export function normalizeEmail(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().slice(0, 200);
}

// assinado com o segredo estável das referências (server/auth.ts referenceSecret):
// a referência já gravada não muda quando a APP_SECRET entrar (falha fechada: sem segredo, lança).
export function accountReference(email: string): string {
  const digest = createHmac('sha256', referenceSecret()).update(normalizeEmail(email)).digest('hex');
  return `acct_${digest}`;
}

export function checkoutUrl(email: string): string {
  const url = new URL(cleanEnv(process.env.STRIPE_PAYMENT_LINK_URL) || DEFAULT_PAYMENT_LINK);
  url.searchParams.set('prefilled_email', normalizeEmail(email));
  url.searchParams.set('client_reference_id', accountReference(email));
  return url.toString();
}

export function stripeClient(): Stripe {
  const key = cleanEnv(process.env.STRIPE_SECRET_KEY) || cleanEnv(process.env.STRIPE);
  if (!key) throw new Error('STRIPE_SECRET_KEY/STRIPE não configurada');
  return new Stripe(key);
}

export function checkoutEmail(session: Stripe.Checkout.Session): string {
  return normalizeEmail(session.customer_details?.email ?? session.customer_email);
}

export function checkoutBelongsToAccount(session: Stripe.Checkout.Session, email: string): boolean {
  const normalizedEmail = normalizeEmail(email);
  return session.client_reference_id === accountReference(normalizedEmail)
    || checkoutEmail(session) === normalizedEmail;
}

export function checkoutIsPaid(session: Stripe.Checkout.Session): boolean {
  return session.mode === 'payment'
    && (session.payment_status === 'paid' || session.payment_status === 'no_payment_required');
}

// Conta vitalícia: aceita (a) o Payment Link legado (price id fixo do dashboard)
// ou (b) a Checkout Session dinâmica criada por accountCheckoutSession, marcada
// com metadata.kind='account' e paga com pelo menos o preço configurado.
export function checkoutHasExpectedPrice(session: Stripe.Checkout.Session): boolean {
  const expectedPrice = cleanEnv(process.env.STRIPE_ACCOUNT_PRICE_ID) || DEFAULT_PRICE_ID;
  if (session.line_items?.data.some((item) => item.price?.id === expectedPrice)) return true;
  return session.metadata?.kind === ACCOUNT_CHECKOUT_KIND
    && session.currency === 'brl'
    && Number(session.amount_total ?? 0) >= accountPriceCents();
}

export async function retrieveCheckout(stripe: Stripe, sessionId: string): Promise<Stripe.Checkout.Session> {
  return stripe.checkout.sessions.retrieve(sessionId, { expand: ['line_items'] });
}

// ── Passe Premium do Ultimate (dinheiro real, R$ 30,00) ──────────────────────
// O pedido REUSA rtm_coin_orders com tier "pass-s<N>" (coins=0, cents=3000):
// o ciclo pending → paid (webhook) → claimed é idêntico ao de coins, e o N do
// tier grava a TEMPORADA comprada (o premium do passe vale só naquela season).
// O correlationID mantém o prefixo "ultcoins:" — é ele que roteia os webhooks
// (Stripe/Woovi) pro caminho de pedidos sem NENHUMA mudança no caminho feliz.
// Stripe usa Checkout Session dinâmica (price_data em BRL) igual aos coins —
// não há price id pra configurar no dashboard.
export const PASS_PRICE_CENTS = 3000; // R$ 30,00

export function passTier(season: number): string {
  return `pass-s${Math.floor(season)}`;
}

// temporada de um tier de passe ("pass-s3" → 3), ou null se não for de passe.
export function parsePassTier(tier: string): number | null {
  const m = /^pass-s(\d+)$/.exec(tier ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

// Tiers de coins do Ultimate (Pix via Woovi ou cartão via Stripe). Valor cresce
// por real gasto pra recompensar o tier maior: R$10 → 30k, R$15 → 50k (+11%),
// R$30 → 120k (+33%). Fonte única: api/account.ts cobra e o woovi-webhook
// reconstrói pedido órfão com os MESMOS valores (antes era uma cópia à mão).
export const COIN_TIERS: Record<string, { cents: number; coins: number; label: string }> = {
  p10: { cents: 1000, coins: 30000, label: 'Pacote Arsenal' },
  p15: { cents: 1500, coins: 50000, label: 'Pacote Elite' },
  p30: { cents: 3000, coins: 120000, label: 'Pacote Lendário' },
};

// Preço da conta vitalícia em CENTAVOS — FONTE ÚNICA (Pix, Stripe, receita do
// admin e o texto do front via GET /api/account → priceCents). Env
// PIX_PRICE_CENTS (nome legado; vale pra todos os meios). Padrão R$ 20,00.
export const DEFAULT_ACCOUNT_PRICE_CENTS = 2000;
export const accountPriceCents = (): number => {
  const n = Math.round(Number(cleanEnv(process.env.PIX_PRICE_CENTS)));
  return Number.isFinite(n) && n >= 100 ? n : DEFAULT_ACCOUNT_PRICE_CENTS;
};
/** @deprecated alias de accountPriceCents (o preço não é mais só do Pix). */
export const pixAccountPriceCents = accountPriceCents;

// ── Pix da conta vitalícia: a MESMA cobrança enquanto ela vale ──────────────
// Antes cada abertura do modal criava uma cobrança nova no Woovi
// ("rtm-<email>-<unix de agora>"): com dois QR abertos dava pra pagar a conta
// 2×. Sem tabela nem coluna nova: o correlationID fica estável por conta e por
// janela de 24 h ("rtm-<email>-<unix do início da janela>", o mesmo formato que
// o webhook já lê), a cobrança vale a janela + 5 min, e o servidor pergunta ao
// Woovi pela cobrança da janela anterior e da atual antes de criar outra. Como
// nenhuma cobrança vive mais que uma janela + margem, essas duas cobrem todas
// as que ainda podem estar abertas.
export const ACCOUNT_PIX_WINDOW_SEC = 86_400;
// cobrança que expira em menos disso não é devolvida (QR morto na mão do
// jogador); é também a sobra da validade além da janela
export const ACCOUNT_PIX_MARGIN_SEC = 300;
export const ACCOUNT_PIX_EXPIRES_SEC = ACCOUNT_PIX_WINDOW_SEC + ACCOUNT_PIX_MARGIN_SEC;

export function accountPixCorrelations(email: string, nowMs: number): { previous: string; current: string } {
  const start = Math.floor(nowMs / 1000 / ACCOUNT_PIX_WINDOW_SEC) * ACCOUNT_PIX_WINDOW_SEC;
  return { previous: `rtm-${email}-${start - ACCOUNT_PIX_WINDOW_SEC}`, current: `rtm-${email}-${start}` };
}

// O que fazer com uma cobrança que o Woovi devolveu:
// - reuse: aberta, no preço de agora e com tempo pra pagar → devolve ela;
// - paid: já paga (o webhook ainda vai creditar) → não cria outra;
// - stale: expirada, perto de expirar, cancelada ou com preço antigo → precisa de outra;
// - null: sem dado pra decidir (sem status/validade legível).
export type AccountPixUse = { use: 'reuse' | 'paid' | 'stale'; expiresIn: number } | null;
export function accountPixChargeUse(charge: Record<string, unknown> | null | undefined, priceCents: number, nowMs: number): AccountPixUse {
  if (!charge || !Object.keys(charge).length) return null;
  if (Math.round(Number(charge.value)) !== priceCents) return { use: 'stale', expiresIn: 0 };
  const status = String(charge.status ?? '').toUpperCase();
  if (status === 'COMPLETED') return { use: 'paid', expiresIn: 0 };
  if (status && status !== 'ACTIVE') return { use: 'stale', expiresIn: 0 };
  let endMs = Date.parse(String(charge.expiresDate ?? ''));
  if (!Number.isFinite(endMs)) endMs = Date.parse(String(charge.createdAt ?? '')) + Number(charge.expiresIn) * 1000;
  if (!Number.isFinite(endMs)) return null;
  const left = Math.floor((endMs - nowMs) / 1000);
  return left >= ACCOUNT_PIX_MARGIN_SEC ? { use: 'reuse', expiresIn: left } : { use: 'stale', expiresIn: 0 };
}

export const ACCOUNT_CHECKOUT_KIND = 'account';

// [paywall] Apresentação comum de TODO checkout do Stripe (vitalícia, coins, passe):
// - adaptive_pricing desligado: com ele ligado na conta, o Stripe converte o
//   price_data em BRL pra moeda do cartão/IP (aparecia "$6.46" em USD) e a
//   sessão pode vir com currency != 'brl' (o webhook só aceita 'brl').
// - locale pt-BR: a página do Checkout em português.
// - statement_descriptor_suffix: "ROAD TO MAJOR" na fatura do cartão (máx. 22
//   chars, sem < > \ ' " *). O nome no TOPO do Checkout ("PreceptorAPG") é o
//   nome público da conta Stripe — config do dashboard, não dá por código (ver NOTES-PR.md).
export const STRIPE_STATEMENT_SUFFIX = 'ROAD TO MAJOR';
export const stripeBrlPresentation = {
  adaptive_pricing: { enabled: false },
  locale: 'pt-BR',
  payment_intent_data: { statement_descriptor_suffix: STRIPE_STATEMENT_SUFFIX },
} satisfies Pick<Stripe.Checkout.SessionCreateParams, 'adaptive_pricing' | 'locale' | 'payment_intent_data'>;

// Checkout de cartão da vitalícia com o preço configurado (price_data em BRL,
// igual coins/passe). Sem chave do Stripe, cai no Payment Link legado.
export async function accountCheckoutUrl(email: string, origin?: unknown): Promise<string> {
  let stripe: Stripe;
  try { stripe = stripeClient(); } catch { return checkoutUrl(email); }
  const em = normalizeEmail(email);
  const base = checkoutBase(origin);
  const session = await stripe.checkout.sessions.create({
    ...stripeBrlPresentation,
    mode: 'payment',
    customer_email: em,
    client_reference_id: accountReference(em),
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'brl',
        unit_amount: accountPriceCents(),
        product_data: { name: 'Road to Major · Conta vitalícia', description: 'Campeonatos sem limite, 5 carreiras salvas e história completa, pagamento único' },
      },
    }],
    metadata: { kind: ACCOUNT_CHECKOUT_KIND, email: em },
    success_url: `${base}/jogar?conta=ok&cs={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/jogar?conta=cancelada`,
  });
  return session.url || checkoutUrl(email);
}

// Base do success_url/cancel_url do checkout (O0-40/ECON-11). Antes qualquer
// origin https do body servia: um link de golpe criava um checkout legítimo da
// Stripe que, depois do pagamento, mandava a vítima pro domínio do golpista.
// Agora só o domínio oficial, o próprio deploy (VERCEL_URL/VERCEL_BRANCH_URL,
// que a Vercel injeta — cobre os previews), os de APP_ORIGINS (lista separada
// por vírgula) e localhost fora de produção; o resto cai no oficial.
export const OFFICIAL_ORIGIN = 'https://roadtomajor.com.br';
export function checkoutBase(origin: unknown): string {
  const raw = String(origin ?? '').trim().replace(/\/+$/, '');
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return OFFICIAL_ORIGIN; }
  // só a origem (sem path, query, user:senha@) — e comparada por igualdade exata
  const clean = parsed.origin;
  const allowed = new Set([
    OFFICIAL_ORIGIN,
    'https://www.roadtomajor.com.br',
    ...[process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].map(cleanEnv).filter(Boolean).map((h) => `https://${h}`),
    ...cleanEnv(process.env.APP_ORIGINS).split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
  ]);
  if (allowed.has(clean)) return clean;
  if (process.env.VERCEL_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(clean)) return clean;
  return OFFICIAL_ORIGIN;
}

export async function findPaidCheckoutForEmail(
  stripe: Stripe,
  email: string,
  createdAfterMs = 0, // ignora pagamento anterior a uma revogação do admin
): Promise<Stripe.Checkout.Session | null> {
  const sessions = await stripe.checkout.sessions.list({
    customer_details: { email: normalizeEmail(email) },
    status: 'complete',
    limit: 100,
    expand: ['data.line_items'],
  });
  return sessions.data.find((session) => checkoutIsPaid(session) && checkoutHasExpectedPrice(session)
    && (!createdAfterMs || session.created * 1000 > createdAfterMs)) ?? null;
}
