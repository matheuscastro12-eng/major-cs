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

/**
 * Quanto a sessão cobrou, em centavos de real, ou -1 se não dá para saber. É o único valor que decide se a conta libera.
 *
 * A moeda local (Adaptive Pricing) está DESLIGADA em stripeBrlPresentation. Se um dia ela for ligada, o Stripe conta a venda
 * de um destes dois jeitos, e os dois já entram aqui:
 * - API de 2025-03-31 em diante: currency e amount_total continuam em BRL; o que a pessoa viu vai em presentment_details;
 * - API anterior: currency e amount_total vêm na moeda dela, e o valor em BRL, em currency_conversion.
 * O valor na moeda estrangeira nunca decide sozinho: sem a conversão a partir do BRL, a sessão é recusada. Preço próprio por
 * moeda (currency_options) não passa por aqui: precisa de uma tabela de moeda e valor antes de ser ligado.
 */
export function checkoutBrlCents(session: Pick<Stripe.Checkout.Session, 'currency' | 'amount_total' | 'currency_conversion'>): number {
  const from = session.currency_conversion,
    local = String(session.currency ?? '').toLowerCase();
  if (local === 'brl') return session.amount_total ?? -1;
  if (!/^[a-z]{3}$/.test(local) || !(Number(session.amount_total) > 0) || String(from?.source_currency ?? '').toLowerCase() !== 'brl') return -1;
  return from?.amount_total ?? -1;
}

// Conta vitalícia: aceita (a) o Payment Link legado (price id fixo do dashboard)
// ou (b) a Checkout Session dinâmica criada por accountCheckoutSession, marcada
// com metadata.kind='account' e paga com pelo menos o preço configurado.
export function checkoutHasExpectedPrice(session: Stripe.Checkout.Session): boolean {
  const expectedPrice = cleanEnv(process.env.STRIPE_ACCOUNT_PRICE_ID) || DEFAULT_PRICE_ID;
  if (session.line_items?.data.some((item) => item.price?.id === expectedPrice)) return true;
  // vale o preço de quando a sessão nasceu: quem abriu o cartão na promoção e pagou depois dela entra
  return session.metadata?.kind === ACCOUNT_CHECKOUT_KIND
    && checkoutBrlCents(session) >= accountAcceptedCents(session.created ? session.created * 1000 : Date.now());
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

// Preço CHEIO da conta vitalícia em CENTAVOS (receita estimada do admin e termos).
// O que se COBRA hoje, com a promoção, é accountChargeCents, logo abaixo. Env
// PIX_PRICE_CENTS (nome legado; vale pra todos os meios). Padrão R$ 20,00.
export const DEFAULT_ACCOUNT_PRICE_CENTS = 2000;
export const accountPriceCents = (): number => {
  const n = Math.round(Number(cleanEnv(process.env.PIX_PRICE_CENTS)));
  return Number.isFinite(n) && n >= 100 ? n : DEFAULT_ACCOUNT_PRICE_CENTS;
};

// ── Promoção da 1ª semana de lançamento da v3 ───────────────────────────────
// Único lugar com o valor e o fim da promoção: Pix, cartão, webhooks e a tela
// (GET /api/account → priceCents + promo) saem daqui. Ela acaba sozinha em
// endsAt (3/1/2027, 23:59:59 em Brasília) e o preço volta para PIX_PRICE_CENTS.
// Para encerrar antes: troque endsAt pelo momento do deploy. NÃO apague a
// constante nem ponha data anterior a cobranças já feitas: é ela que faz o
// webhook e o login aceitarem R$ 30 de quem gerou a cobrança na promoção e
// pagou depois.
export const LAUNCH_PROMO = { cents: 3000, endsAt: '2027-01-04T02:59:59.000Z' } as const;

/** O valor cobrado de quem gera a cobrança em `at`: o da promoção, se ela vale e é menor que o cheio. */
export function accountChargeCents(at = Date.now()): number {
  const full = accountPriceCents();
  return at < Date.parse(LAUNCH_PROMO.endsAt) ? Math.min(LAUNCH_PROMO.cents, full) : full;
}
/** O preço como toda resposta da conta o manda. promo null: não há desconto, e a tela não risca valor nenhum. */
export function accountPriceOut(at = Date.now()): { priceCents: number; promo: { fullCents: number; endsAt: string } | null } {
  const priceCents = accountChargeCents(at), fullCents = accountPriceCents();
  return { priceCents, promo: priceCents < fullCents ? { fullCents, endsAt: LAUNCH_PROMO.endsAt } : null };
}
/** O mínimo que libera a conta para uma cobrança gerada em `at`. Os dez minutos cobrem a virada: o preço é lido antes de o Woovi ou o Stripe datarem a cobrança. */
export const accountAcceptedCents = (at = Date.now()): number => accountChargeCents(at - 600_000);
/** Quando a cobrança Pix da conta foi gerada: o sufixo do correlationID ("rtm-<email>-<unix>"), ou o início da janela dela. */
export function accountPixChargedAt(corr: string): number {
  const sec = Number(/-(\d+)$/.exec(corr)?.[1]);
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : Date.now();
}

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
  const status = String(charge.status ?? '').toUpperCase();
  // antes do valor: quem pagou R$ 30 no fim da promoção não recebe uma segunda cobrança, de R$ 35
  if (status === 'COMPLETED') return { use: 'paid', expiresIn: 0 };
  if (Math.round(Number(charge.value)) !== priceCents) return { use: 'stale', expiresIn: 0 };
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
// - locale: o idioma de quem paga (stripeLocale). Sem nenhum que o Stripe fale, 'auto': ele lê o do navegador.
// - statement_descriptor_suffix: "ROAD TO MAJOR" na fatura do cartão (máx. 22
//   chars, sem < > \ ' " *). O nome no TOPO do Checkout ("PreceptorAPG") é o
//   nome público da conta Stripe — config do dashboard, não dá por código (ver NOTES-PR.md).
export const STRIPE_STATEMENT_SUFFIX = 'ROAD TO MAJOR';
const STRIPE_LOCALES = ['bg', 'cs', 'da', 'de', 'el', 'en', 'en-GB', 'es', 'es-419', 'et', 'fi', 'fil', 'fr', 'fr-CA', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'ms', 'mt', 'nb', 'nl', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sk', 'sl', 'sv', 'th', 'tr', 'vi', 'zh', 'zh-HK', 'zh-TW'] as const;
export type StripeLocale = (typeof STRIPE_LOCALES)[number] | 'auto';
/** Nomes que o navegador usa e o Stripe chama de outro jeito. */
const STRIPE_ALIASES = new Map<string, StripeLocale>([['pt-pt', 'pt'], ['pt', 'pt-BR'], ['no', 'nb'], ['nn', 'nb'], ['tl', 'fil'], ['es-es', 'es'], ['zh-hant', 'zh-TW']]);
/** O primeiro idioma pedido que o Stripe fala. O pedido vem do navegador: só sai daqui o que está na lista. */
export function stripeLocale(asked: unknown): StripeLocale {
  for (const raw of (Array.isArray(asked) ? asked : [asked]).slice(0, 8)) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().toLowerCase().replaceAll('_', '-'), [lang, region] = tag.split('-'),
      exact = STRIPE_ALIASES.get(tag) ?? STRIPE_LOCALES.find((l) => l.toLowerCase() === tag);
    if (exact) return exact;
    // Espanhol de fora da Espanha é o latino-americano.
    if (lang === 'es' && region) return 'es-419';
    const near = STRIPE_ALIASES.get(lang) ?? STRIPE_LOCALES.find((l) => l === lang);
    if (near) return near;
  }
  return 'auto';
}
export const stripeBrlPresentation = (locale?: unknown) => ({
  adaptive_pricing: { enabled: false },
  locale: stripeLocale(locale),
  payment_intent_data: { statement_descriptor_suffix: STRIPE_STATEMENT_SUFFIX },
} satisfies Pick<Stripe.Checkout.SessionCreateParams, 'adaptive_pricing' | 'locale' | 'payment_intent_data'>);

/** O Payment Link legado tem preço próprio, fixo no painel do Stripe. Na promoção ele cobraria outro valor: melhor falhar. */
export function legacyCheckoutUrl(email: string): string {
  if (accountPriceOut().promo) throw new Error('cartão indisponível: o Payment Link não cobra o preço da promoção');
  return checkoutUrl(email);
}

// PayPal no Checkout do Stripe.
// - Sem STRIPE_PAYPAL, a sessão sai como sempre saiu: o Stripe mostra as formas ligadas no painel (cartão, Link, carteiras).
// - Com STRIPE_PAYPAL=1, a sessão pede cartão e PayPal. O Stripe só aceita PayPal para conta de empresa em país europeu
//   aceito e cobrança em AUD, CAD, CHF, CZK, DKK, EUR, GBP, HKD, NOK, NZD, PLN, SEK, SGD ou USD. Conta brasileira cobrando
//   em BRL recebe erro, e aí a sessão é refeita sem a lista: o cartão nunca deixa de abrir por causa do PayPal.
// - Depois de uma recusa, as próximas sessões do mesmo tipo nem tentam o PayPal por 10 minutos, nesta instância. Compra e
//   assinatura contam separado: a conta pode ter PayPal para uma e não para a outra.
// - A lista explícita tira o Link e as carteiras que o painel mostraria: vale só para quem ligar STRIPE_PAYPAL.
const PAYPAL_RETRY_MS = 600_000;
const paypalRefusedAt = new Map<string, number>();
export const paypalWanted = (): boolean => /^(1|true|on|sim)$/i.test(cleanEnv(process.env.STRIPE_PAYPAL));
export function paypalRefused(error: unknown): boolean {
  const e = error as { type?: string; rawType?: string; param?: string; message?: string } | null;
  if (!e || typeof e !== 'object') return false;
  const text = `${e.param ?? ''} ${e.message ?? ''}`;
  // O SDK põe o nome da classe em `type` (StripeInvalidRequestError) e o tipo da API em `rawType` (invalid_request_error).
  const type = e.rawType ?? e.type;
  return /payment_method_types|paypal/i.test(text) && (type === undefined || /invalid_?request/i.test(type));
}
export async function createCheckoutSession(
  stripe: Pick<Stripe, 'checkout'>,
  params: Stripe.Checkout.SessionCreateParams,
  now = Date.now(),
): Promise<Stripe.Checkout.Session> {
  const mode = params.mode ?? 'payment';
  if (paypalWanted() && now - (paypalRefusedAt.get(mode) ?? Number.NEGATIVE_INFINITY) >= PAYPAL_RETRY_MS) {
    const base = (params.payment_method_types ?? ['card']) as Stripe.Checkout.SessionCreateParams.PaymentMethodType[];
    const types = base.includes('paypal') ? base : [...base, 'paypal' as const];
    try {
      return await stripe.checkout.sessions.create({ ...params, payment_method_types: types });
    } catch (error) {
      if (!paypalRefused(error)) throw error;
      paypalRefusedAt.set(mode, now);
      console.warn('stripe_paypal_refused', error instanceof Error ? error.message : error);
    }
  }
  return stripe.checkout.sessions.create(params);
}
export const resetPaypalRefusal = (): void => paypalRefusedAt.clear();

// Checkout de cartão da vitalícia com o preço configurado (price_data em BRL,
// igual coins/passe). Sem chave do Stripe, cai no Payment Link legado.
export async function accountCheckoutUrl(email: string, origin?: unknown, locale?: unknown): Promise<string> {
  let stripe: Stripe;
  try { stripe = stripeClient(); } catch { return legacyCheckoutUrl(email); }
  const session = await createCheckoutSession(stripe, accountCheckoutParams(email, checkoutBase(origin), locale));
  return session.url || legacyCheckoutUrl(email);
}

/** O nome e a descrição da conta na página do Stripe e no recibo. Os idiomas do jogo. */
const ACCOUNT_PRODUCT: Record<string, readonly [name: string, description: string]> = {
  'pt-BR': ['Road to Major · Conta vitalícia', 'Campeonatos sem limite, 5 carreiras salvas e história completa, pagamento único'],
  pt: ['Road to Major · Conta vitalícia', 'Campeonatos sem limite, 5 carreiras guardadas e história completa, pagamento único'],
  en: ['Road to Major · Lifetime account', 'Unlimited tournaments, 5 saved careers and full history, one-time payment'],
  es: ['Road to Major · Cuenta vitalicia', 'Torneos sin límite, 5 carreras guardadas e historia completa, pago único'],
  fr: ['Road to Major · Compte à vie', 'Tournois illimités, 5 carrières sauvegardées et historique complet, paiement unique'],
  de: ['Road to Major · Lebenslanges Konto', 'Unbegrenzte Turniere, 5 gespeicherte Karrieren und komplette Historie, einmalige Zahlung'],
  ru: ['Road to Major · Аккаунт навсегда', 'Турниры без ограничений, 5 сохранённых карьер и полная история, разовый платёж'],
  ja: ['Road to Major · 無期限アカウント', '大会は無制限、キャリア保存5件、全履歴の閲覧。買い切り'],
  zh: ['Road to Major · 终身账号', '赛事不限次数，5 个生涯存档，完整历史记录，一次性付费'],
  kk: ['Road to Major · Өмірлік аккаунт', 'Шектеусіз турнирлер, 5 сақталған мансап және толық тарих, бір реттік төлем'],
  pl: ['Road to Major · Konto na zawsze', 'Turnieje bez limitu, 5 zapisanych karier i pełna historia, jednorazowa płatność'],
  tr: ['Road to Major · Ömür boyu hesap', 'Sınırsız turnuva, 5 kayıtlı kariyer ve tüm geçmiş, tek seferlik ödeme'],
};
/** O texto no mesmo idioma em que o Stripe abre a página. Idioma que o Stripe não fala e o jogo sim (cazaque) vale pelo pedido;
 *  os que só o Stripe fala leem em inglês. Sem pedido nenhum, é uma aba antiga: português, como sempre foi. */
export function accountProduct(asked?: unknown): { name: string; description: string } {
  const page = stripeLocale(asked),
    first = (Array.isArray(asked) ? asked : [asked]).find((x): x is string => typeof x === 'string' && !!x.trim()),
    tag = page !== 'auto' ? page : first ? first.trim().toLowerCase().split(/[-_]/)[0] : 'pt-BR',
    known = (key: string) => (Object.hasOwn(ACCOUNT_PRODUCT, key) ? ACCOUNT_PRODUCT[key] : undefined),
    [name, description] = known(tag) ?? known(tag.split('-')[0]) ?? ACCOUNT_PRODUCT.en;
  return { name, description };
}

/** O que o Stripe recebe para cobrar a conta. Sem payment_method_types: os meios do cartão (Apple Pay e Google Pay também)
 *  são os que estiverem ligados no painel do Stripe. */
export function accountCheckoutParams(email: string, base: string, locale?: unknown) {
  const em = normalizeEmail(email);
  return {
    ...stripeBrlPresentation(locale),
    mode: 'payment',
    customer_email: em,
    client_reference_id: accountReference(em),
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'brl',
        unit_amount: accountChargeCents(),
        product_data: accountProduct(locale),
      },
    }],
    metadata: { kind: ACCOUNT_CHECKOUT_KIND, email: em },
    success_url: `${base}/jogar?conta=ok&cs={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/jogar?conta=cancelada`,
  } satisfies Stripe.Checkout.SessionCreateParams;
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
