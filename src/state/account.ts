import { sessionAttribution } from './track';
import { offerVariant } from './offerAb';
// Conta do jogador (e-mail + senha) + entitlement da conta vitalícia (preço: state/price.ts).
// Token fica no localStorage; o backend (api/account.ts) valida e diz se é paga.
//
// [O0-10/O1-33] Estado da conta é UM só (store Zustand `useAccountStore`): um
// /me deduplicado, refresh e logout globais e o último Account válido em cache.
// O token só é apagado num 401 explícito do servidor ("Sessão inválida" /
// "Conta não encontrada"). Rede caída, timeout ou 5xx do Neon mantêm o token e
// o Account em cache (status 'offline'): o pagante não vira grátis por um blip,
// e o polling do Pix continua de onde estava quando a rede volta.
import { trackUltFunnel } from './track';
import { useEffect } from 'react';
import { create } from 'zustand';
import { ct } from './career-i18n';
import { CloudError, pullSave } from './cloudWire';
import { invitedBy } from './inviteLink';
import { payLocales } from './payLocale';
import { takePrice } from './price';

const TOKEN_KEY = 'rtm-acct-token-v1';
const CACHE_KEY = 'rtm-acct-cache-v1';
const ME_TIMEOUT_MS = 10_000;
export interface Account {
  email: string; nick: string; paid: boolean; founder: boolean; founderNo: number | null; admin: boolean;
  /** [paywall v2] conta criada no Pix em 1 passo (só e-mail) e ainda sem senha */
  needsPassword?: boolean;
  /** Apoio mensal opcional. Não decide acesso: quem paga a vitalícia tem tudo sem ele. */
  supporter?: Supporter;
  /** O valor do mês, em centavos, quando o servidor está aceitando apoio. */
  supporterOffer?: number;
}
/** active: em dia. ending: cancelado, vale até `until`. late: a renovação não passou. Datas em ms. */
export interface Supporter { state: 'active' | 'ending' | 'late'; since: number; until: number; cents: number }
const toSupporter = (v: unknown): Supporter | undefined => {
  const s = v as Supporter | null | undefined;
  return s && ['active', 'ending', 'late'].includes(s.state) ? { state: s.state, since: Number(s.since) || 0, until: Number(s.until) || 0, cents: Number(s.cents) || 0 } : undefined;
};

export function getToken(): string | null { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
function setToken(t: string) { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* sem storage */ } }
export function clearToken() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* sem storage */ } }

// Erro do /api/account com o status HTTP. status 0 = nem chegou no servidor
// (offline, troca de rede, timeout). Quem chama decide o que fazer com cada um.
export class AccountError extends Error {
  readonly status: number;
  /** corpo da resposta de erro (ex.: { login: true } no 409 do emailSignup) */
  readonly data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'AccountError';
    this.status = status;
    this.data = data;
  }
}

async function post(body: Record<string, unknown>, timeoutMs = 0): Promise<Record<string, unknown>> {
  const ctrl = timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let r: Response;
  try {
    r = await fetch('/api/account', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl?.signal });
  } catch {
    throw new AccountError(ct('Erro de conexão. Tente de novo.'), 0);
  } finally {
    if (timer) clearTimeout(timer);
  }
  const data = await r.json().catch(() => ({}));
  // [paywall] o servidor manda o preço cobrado agora e a promoção junto: a tela mostra o mesmo valor que o checkout cobra.
  if (data && typeof data === 'object' && 'priceCents' in data) takePrice(data as Record<string, unknown>);
  if (!r.ok) throw new AccountError(typeof data?.error === 'string' ? data.error : ct('Erro de conexão. Tente de novo.'), r.status, data && typeof data === 'object' ? data as Record<string, unknown> : {});
  return data as Record<string, unknown>;
}
/** Para o que mora fora daqui e fala com o mesmo endereço (state/invite.ts). Recusa vira AccountError. */
export { post as askAccount };
const toAcct = (d: Record<string, unknown>): Account => ({ email: String(d.email ?? ''), nick: String(d.nick ?? ''), paid: !!d.paid, founder: !!d.founder, founderNo: d.founderNo != null ? Number(d.founderNo) : null, admin: !!d.admin, ...(d.needsPassword ? { needsPassword: true } : {}), ...(toSupporter(d.supporter) && { supporter: toSupporter(d.supporter) }), ...(Number(d.supporterOffer) > 0 ? { supporterOffer: Number(d.supporterOffer) } : {}) });

// Só um 401 prova que o token morreu. Qualquer outra falha (0 = rede, 429,
// 5xx, 4xx inesperado) é "não sei agora": mantém o token e o cache.
export function meFailureKind(status: number): 'unauthorized' | 'offline' {
  return status === 401 ? 'unauthorized' : 'offline';
}

// Último Account confirmado pelo servidor. Serve de verdade provisória quando
// o /me não responde (e evita o flash de "grátis" no boot do pagante).
export function readCachedAccount(): Account | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Record<string, unknown>;
    return d && typeof d === 'object' && typeof d.email === 'string' ? toAcct(d) : null;
  } catch { return null; }
}
function writeCachedAccount(a: Account): void { try { localStorage.setItem(CACHE_KEY, JSON.stringify(a)); } catch { /* cache é best-effort */ } }
function clearCachedAccount(): void { try { localStorage.removeItem(CACHE_KEY); } catch { /* sem storage */ } }

// Resultado do /me já classificado. 'offline' carrega o Account em cache (ou
// null se este aparelho nunca viu um /me bom desta conta).
export type MeOutcome =
  | { kind: 'online'; account: Account }
  | { kind: 'anon' }
  | { kind: 'offline'; account: Account | null };

export async function fetchMeOutcome(): Promise<MeOutcome> {
  const token = getToken(); if (!token) return { kind: 'anon' };
  try {
    const raw = await post({ action: 'me', token }, ME_TIMEOUT_MS);
    // troca de chave do servidor (#107): o `me` devolve um token novo para guardar
    if (typeof raw.token === 'string' && raw.token) setToken(raw.token);
    const account = toAcct(raw);
    writeCachedAccount(account);
    return { kind: 'online', account };
  } catch (e) {
    const status = e instanceof AccountError ? e.status : 0;
    if (meFailureKind(status) === 'unauthorized') {
      clearToken();
      clearCachedAccount();
      return { kind: 'anon' };
    }
    return { kind: 'offline', account: readCachedAccount() };
  }
}

// ── Store única da conta ─────────────────────────────────────────────────────
// status: 'checking' (tem token, /me em voo), 'online' (confirmado agora),
// 'offline' (tem token mas o servidor não respondeu: vale o cache) e 'anon'
// (sem token). `ready` = já dá pra decidir demo/paywall (tudo menos checking).
export type AccountStatus = 'checking' | 'online' | 'offline' | 'anon';
interface AccountStoreState { account: Account | null; status: AccountStatus; ready: boolean }

function initialAccountState(): AccountStoreState {
  if (!getToken()) return { account: null, status: 'anon', ready: true };
  return { account: readCachedAccount(), status: 'checking', ready: false };
}

export const useAccountStore = create<AccountStoreState>(() => initialAccountState());

function applyOutcome(o: MeOutcome): Account | null {
  if (o.kind === 'online') { useAccountStore.setState({ account: o.account, status: 'online', ready: true }); return o.account; }
  if (o.kind === 'anon') { useAccountStore.setState({ account: null, status: 'anon', ready: true }); return null; }
  useAccountStore.setState({ account: o.account, status: 'offline', ready: true });
  return o.account;
}

// Um /me por vez no app inteiro: chamadas concorrentes (6 telas montando, o
// polling do Pix, o refresh pós-pagamento) dividem a mesma promise.
let meInFlight: Promise<Account | null> | null = null;
export function refreshAccount(): Promise<Account | null> {
  if (!meInFlight) {
    meInFlight = fetchMeOutcome().then(applyOutcome).finally(() => { meInFlight = null; });
  }
  return meInFlight;
}

// Mantém a assinatura antiga (Account | null). Em rede/5xx devolve o Account em
// cache e NÃO apaga o token: o polling do Pix sobrevive à queda de rede.
export function fetchMe(): Promise<Account | null> { return refreshAccount(); }

export function setAccount(a: Account | null): void {
  if (a) { writeCachedAccount(a); useAccountStore.setState({ account: a, status: 'online', ready: true }); }
  else useAccountStore.setState({ account: null, status: getToken() ? 'offline' : 'anon', ready: true });
}

export function logoutAccount(): void {
  clearToken();
  clearCachedAccount();
  useAccountStore.setState({ account: null, status: 'anon', ready: true });
}

let bootLoaded = false;
let reconnectInstalled = false;
function ensureAccountLoaded(): void {
  if (!bootLoaded) { bootLoaded = true; void refreshAccount(); }
  if (reconnectInstalled || typeof window === 'undefined') return;
  reconnectInstalled = true;
  // voltou a rede com a conta em modo offline: confirma de novo com o servidor
  window.addEventListener('online', () => { if (useAccountStore.getState().status === 'offline') void refreshAccount(); });
}

// Conta admin troca o token pela chave do CRM (ADMIN_PASSWORD). Devolve null se
// não for admin (ou offline). O AdminGate usa isso pra destravar sem senha digitada.
export async function fetchAdminKey(): Promise<string | null> {
  const token = getToken(); if (!token) return null;
  // [O0-16] a "chave" agora é uma SESSÃO de admin curta (12h), conferida contra
  // is_admin no banco — a ADMIN_PASSWORD nunca mais vem pro browser. Ela vai em
  // body.password nas rotas admin, como a senha ia.
  try { const d = await post({ action: 'adminSession', token }); return typeof d.session === 'string' ? d.session : null; } catch { return null; }
}

export async function signup(email: string, password: string, nick: string): Promise<Account> {
  // Refazer o cadastro que ainda não foi pago: o token guardado prova que é a mesma pessoa.
  const d = await post({ action: 'signup', email, password, nick, token: getToken() ?? undefined, origin: window.location.origin, locale: payLocales(), invite: invitedBy(), attr: { ...sessionAttribution(), offerVariant: offerVariant() } });
  setToken(String(d.token));
  const a = toAcct(d); setAccount(a); return a;
}
// ── [paywall v2] Pix em 1 passo: cadastro só com e-mail ─────────────────────
// O servidor cria o cadastro PENDENTE sem senha, preso a uma chave aleatória
// gerada AQUI (fica no localStorage deste navegador). Depois do pagamento, a
// senha é criada com essa chave (setInitialPassword). Sem a chave (outro
// aparelho, cache limpo): "Esqueci minha senha" cria a senha pelo e-mail.
// Uma chave por e-mail: quem tenta outro e-mail e volta ao primeiro continua sendo a mesma pessoa para o servidor.
const SETUP_KEYS = 'rtm-setup-keys-v2';
/** O formato antigo guardava um e-mail só. Ele continua valendo na leitura e nunca é sobrescrito. */
const OLD_SETUP_KEY = 'rtm-setup-key-v1';
const KEPT_KEYS = 20;
const cleanEmail = (email: string) => email.trim().toLowerCase();
/** Sem armazenamento, a chave vale enquanto a página está aberta. */
const memoryKeys = new Map<string, string>();
function readSetupKeys(): Map<string, string> {
  const keys = new Map<string, string>();
  try {
    const old = JSON.parse(localStorage.getItem(OLD_SETUP_KEY) || 'null') as { email?: unknown; key?: unknown } | null;
    if (old && typeof old.email === 'string' && typeof old.key === 'string') keys.set(cleanEmail(old.email), old.key);
  } catch { /* registro antigo estragado: valem os outros */ }
  try {
    const all = JSON.parse(localStorage.getItem(SETUP_KEYS) || 'null') as Record<string, unknown> | null;
    for (const [email, key] of Object.entries(all ?? {})) if (typeof key === 'string') { keys.delete(email); keys.set(email, key); }
  } catch { /* idem */ }
  for (const [email, key] of memoryKeys) keys.set(email, key);
  return keys;
}
function writeSetupKeys(keys: Map<string, string>): void {
  try { localStorage.setItem(SETUP_KEYS, JSON.stringify(Object.fromEntries([...keys].slice(-KEPT_KEYS)))); } catch { /* sem storage: a senha sai pelo reset por e-mail */ }
}
function setupKeyFor(email: string): string {
  const keys = readSetupKeys(), had = keys.get(email);
  if (had) return had;
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  memoryKeys.set(email, key);
  writeSetupKeys(keys.set(email, key));
  return key;
}
/** A senha foi criada: a chave deste e-mail não serve mais. As dos outros ficam. */
function dropSetupKey(email: string): void {
  memoryKeys.delete(email);
  const keys = readSetupKeys();
  keys.delete(email);
  writeSetupKeys(keys);
  try {
    const old = JSON.parse(localStorage.getItem(OLD_SETUP_KEY) || 'null') as { email?: unknown } | null;
    if (typeof old?.email === 'string' && cleanEmail(old.email) === email) localStorage.removeItem(OLD_SETUP_KEY);
  } catch { /* sem storage */ }
}
/** este navegador tem a chave pra criar a senha desta conta? */
export function hasSetupKey(email: string): boolean { return readSetupKeys().has(cleanEmail(email)); }

export async function emailSignup(email: string): Promise<Account> {
  const em = cleanEmail(email);
  const d = await post({ action: 'emailSignup', email: em, setupKey: setupKeyFor(em), origin: window.location.origin, invite: invitedBy(), attr: { ...sessionAttribution(), offerVariant: offerVariant() } });
  setToken(String(d.token));
  const a = toAcct(d); setAccount(a); return a;
}
export async function setInitialPassword(email: string, password: string, nick: string): Promise<void> {
  const token = getToken(), em = cleanEmail(email), setupKey = readSetupKeys().get(em);
  if (!token || !setupKey) throw new AccountError(ct('Use "Esqueci minha senha" com o seu e-mail.'), 403, { reset: true });
  const d = await post({ action: 'setPassword', token, setupKey, password, nick });
  // A sessão antiga morre quando a senha muda: a que vale agora vem na resposta.
  if (typeof d.token === 'string' && d.token) setToken(d.token);
  dropSetupKey(em);
  await refreshAccount();
}

// Reset de senha em 2 passos: pede o código por e-mail e confirma com a nova
// senha. As duas lançam Error com mensagem amigável do servidor.
export async function requestPasswordReset(email: string): Promise<void> {
  await post({ action: 'resetRequest', email });
}
/** true: o e-mail ainda não pagou. A compra começada em outro navegador passa para este, já com a sessão dela. */
export async function confirmPasswordReset(email: string, code: string, password: string): Promise<boolean> {
  const d = await post({ action: 'resetConfirm', email, code, password });
  if (!d.pending || typeof d.token !== 'string' || !d.token) return false;
  setToken(d.token);
  // A senha já existe: a chave deste e-mail não cria mais nenhuma.
  dropSetupKey(cleanEmail(email));
  setAccount(toAcct(d));
  return true;
}

export async function login(email: string, password: string): Promise<Account> {
  const d = await post({ action: 'login', email, password, origin: window.location.origin, locale: payLocales() });
  setToken(String(d.token));
  const a = toAcct(d); setAccount(a); return a;
}
export async function claim(cs: string): Promise<boolean> {
  const token = getToken(); if (!token) return false;
  try { const d = await post({ action: 'claim', token, cs }); return !!d.paid; } catch { return false; }
}
export async function beginCheckout(): Promise<string | null> {
  const token = getToken(); if (!token) throw new Error(ct('Faça login antes de pagar.'));
  const d = await post({ action: 'checkout', token, origin: window.location.origin, locale: payLocales(), invite: invitedBy() });
  if (d.paid) return null;
  if (typeof d.url !== 'string' || !d.url) throw new Error(ct('Checkout indisponível. Tente de novo.'));
  return d.url;
}

// Gera uma cobrança Pix no Woovi pra esta conta. O webhook libera o acesso
// automaticamente quando o Pix cair (casado por correlationID/e-mail).
export interface PixCharge {
  qrCodeImage: string | null; brCode: string | null; paymentLinkUrl: string | null; expiresIn: number | null;
  /** o banco já avisou que recebeu, e falta a confirmação: não é hora de pagar de novo */
  processing?: boolean;
}
export async function beginPix(): Promise<PixCharge | null> {
  const token = getToken(); if (!token) throw new Error(ct('Faça login antes de pagar.'));
  const d = await post({ action: 'pix', token, invite: invitedBy() });
  if (d.paid) return null;
  return {
    qrCodeImage: (d.qrCodeImage as string) ?? null,
    brCode: (d.brCode as string) ?? null,
    paymentLinkUrl: (d.paymentLinkUrl as string) ?? null,
    expiresIn: (d.expiresIn as number) ?? null,
    ...(d.processing ? { processing: true } : {}),
  };
}

// Compra de coins do Ultimate via Pix (Woovi). Tiers definidos no servidor
// (api/account.ts COIN_TIERS): p10 → 30k, p15 → 50k, p30 → 120k coins.
export type CoinTierId = 'p10' | 'p15' | 'p30';
export interface CoinCharge extends PixCharge { coins: number; correlationID: string }
export async function beginCoinsPix(tier: CoinTierId): Promise<CoinCharge> {
  const token = getToken(); if (!token) throw new Error(ct('Faça login antes de comprar coins.'));
  const d = await post({ action: 'coinsPix', token, tier, attr: { ...sessionAttribution(), offerVariant: offerVariant() } });
  return {
    coins: Number(d.coins) || 0,
    correlationID: String(d.correlationID ?? ''),
    qrCodeImage: (d.qrCodeImage as string) ?? null,
    brCode: (d.brCode as string) ?? null,
    paymentLinkUrl: (d.paymentLinkUrl as string) ?? null,
    expiresIn: (d.expiresIn as number) ?? null,
  };
}
// Compra de coins com CARTÃO (Stripe) — pra quem não tem Pix (gringos). Cria uma
// Checkout Session no servidor e devolve a URL; o app redireciona pra lá. Na volta
// (/ultimate?coins=ok) o webhook já marcou o pedido pago e o claim (paidClaim.ts) credita.
export async function beginCoinsCheckout(tier: CoinTierId): Promise<string> {
  const token = getToken(); if (!token) throw new Error(ct('Faça login antes de comprar coins.'));
  let origin = ''; try { origin = window.location.origin; } catch { /* sem window */ }
  const d = await post({ action: 'coinsCheckout', token, tier, origin, locale: payLocales(), attr: { ...sessionAttribution(), offerVariant: offerVariant() } });
  if (typeof d.url !== 'string' || !d.url) throw new Error(ct('Checkout indisponível. Tente de novo.'));
  return d.url;
}

// [O0-46] Crédito pago que o SERVIDOR já gravou no ledger do Ultimate
// (opId coins:<corr> | pass:<season>). O save absorve cada voucher 1× (srvSeen).
export interface PaidVoucher { opId: string; kind: 'coins' | 'pass'; credits: number; season?: number; orderId: string }

function parseVouchers(raw: unknown): PaidVoucher[] {
  if (!Array.isArray(raw)) return [];
  const out: PaidVoucher[] = [];
  for (const v of raw) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const opId = typeof o.opId === 'string' ? o.opId : '';
    const kind = o.kind === 'coins' || o.kind === 'pass' ? o.kind : null;
    if (!opId || !kind) continue;
    const season = Number(o.season);
    out.push({
      opId, kind,
      credits: Math.max(0, Math.trunc(Number(o.credits) || 0)),
      ...(Number.isInteger(season) && season > 0 ? { season } : {}),
      orderId: typeof o.orderId === 'string' ? o.orderId : '',
    });
  }
  return out;
}

// Coleta pedidos pagos (idempotente no servidor, que JÁ credita no ledger).
// Devolve os pedidos recém-claimados + TODOS os vouchers de coins da conta —
// quem soma no save é o serviço único (src/state/paidClaim.ts), só com os
// vouchers que o save ainda não viu. null = offline/deslogado (nada perdido:
// o próximo claim devolve os mesmos vouchers).
export interface PaidCoinsClaim { orders: { orderId: string; coins: number }[]; vouchers: PaidVoucher[] }
export async function claimPaidCoins(): Promise<PaidCoinsClaim | null> {
  const token = getToken(); if (!token) return null;
  try {
    const d = await post({ action: 'coinsClaim', token });
    // [U02] purchase_fulfilled só aqui: o servidor acabou de marcar o pedido como
    // 'claimed' (confirmação autoritativa, 1x por pedido). Sem valor pago, sem e-mail.
    const orders = (Array.isArray(d.orders) ? (d.orders as { orderId?: unknown; coins?: unknown }[]) : [])
      .map((o) => ({ orderId: String(o.orderId ?? ''), coins: Number(o.coins) || 0 }))
      .filter((o) => o.orderId);
    for (const o of orders) trackUltFunnel('purchase_fulfilled', { product_kind: 'coins', orderId: o.orderId });
    return { orders, vouchers: parseVouchers(d.vouchers) };
  } catch { return null; }
}

// ── Passe Premium do Ultimate (R$ 30,00 · dinheiro real) ────────────────────
// Mesmo funil dos coins: pedido pending → paid (webhook Pix/Stripe) → claimed.
// `already: true` = já existe pedido PAGO desta temporada (pula direto pro claim).
export interface PassCharge extends PixCharge { correlationID: string; season: number; already?: boolean }
export async function beginPassPix(season: number): Promise<PassCharge> {
  const token = getToken(); if (!token) throw new Error(ct('Faça login antes de comprar o passe.'));
  const d = await post({ action: 'passPix', token, season });
  return {
    correlationID: String(d.correlationID ?? ''),
    season: Number(d.season) || season,
    already: !!d.already,
    qrCodeImage: (d.qrCodeImage as string) ?? null,
    brCode: (d.brCode as string) ?? null,
    paymentLinkUrl: (d.paymentLinkUrl as string) ?? null,
    expiresIn: (d.expiresIn as number) ?? null,
  };
}
// Passe Premium com CARTÃO (Stripe): Checkout Session dinâmica; na volta
// (/ultimate?pass=ok) o webhook já marcou pago e claimPaidPassOrders desbloqueia.
// Devolve null se o pedido já está pago (already) — basta coletar.
export async function beginPassCheckout(season: number): Promise<string | null> {
  const token = getToken(); if (!token) throw new Error(ct('Faça login antes de comprar o passe.'));
  let origin = ''; try { origin = window.location.origin; } catch { /* sem window */ }
  const d = await post({ action: 'passCheckout', token, season, origin, locale: payLocales() });
  if (d.already) return null;
  if (typeof d.url !== 'string' || !d.url) throw new Error(ct('Checkout indisponível. Tente de novo.'));
  return d.url;
}
// Coleta pedidos de passe pagos e ainda não claimados (idempotente no servidor,
// que JÁ grava pass:<season> no ledger). Devolve os pedidos recém-claimados +
// os vouchers da conta; o premium é ligado pelo serviço único (paidClaim.ts).
export interface PaidPassOrder { orderId: string; season: number }
export interface PaidPassClaim { orders: PaidPassOrder[]; vouchers: PaidVoucher[] }
export async function claimPaidPassOrders(): Promise<PaidPassClaim | null> {
  const token = getToken(); if (!token) return null;
  try {
    const d = await post({ action: 'passClaim', token });
    const arr = Array.isArray(d.orders) ? (d.orders as { orderId?: unknown; season?: unknown }[]) : [];
    const orders = arr
      .map((o) => ({ orderId: String(o.orderId ?? ''), season: Number(o.season) || 0 }))
      .filter((o) => o.orderId && o.season > 0);
    for (const o of orders) trackUltFunnel('purchase_fulfilled', { product_kind: 'pass', orderId: o.orderId }); // [U02] confirmação do servidor
    return { orders, vouchers: parseVouchers(d.vouchers) };
  } catch { return null; }
}

/** O apoio mensal. O servidor confere quem pode, cobra o valor dele e devolve como o apoio ficou. `url`: a página do Stripe para seguir. */
export async function askSupporter(what: 'Checkout' | 'Cancel' | 'Resume' | 'Pay' | 'Sync'): Promise<string | null> {
  const token = getToken();
  if (!token) throw new AccountError(ct('Entre novamente na conta.'), 401);
  const d = await post({ action: `supporter${what}`, token, origin: window.location.origin, locale: payLocales() });
  const { account } = useAccountStore.getState();
  if (account) setAccount({ ...account, supporter: toSupporter(d.supporter) });
  return typeof d.url === 'string' ? d.url : null;
}

/** Troca o nick da conta. O servidor aceita até cinco trocas por dia. */
export async function setNick(nick: string): Promise<void> {
  const token = getToken();
  if (!token) throw new AccountError(ct('Entre novamente na conta.'), 401);
  await post({ action: 'setNick', token, nick });
  const { account } = useAccountStore.getState();
  if (account) setAccount({ ...account, nick });
}

export interface AccountSummary {
  createdAt: number | null;
  payments: { reference: string; at: number; item: 'account' | 'coins' | 'pass'; method: 'pix' | 'card' | 'gift'; cents: number | null }[];
  saves: { slot: string; updatedAt: number }[];
}
/** Desde quando, o que pagou e o que está guardado na conta. null: o servidor não respondeu, ou ainda não sabe responder. */
export async function accountSummary(): Promise<AccountSummary | null> {
  const token = getToken();
  if (!token) return null;
  const when = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) || null : null);
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  try {
    const d = await post({ action: 'summary', token }, ME_TIMEOUT_MS);
    return {
      createdAt: when(d.createdAt),
      payments: list(d.payments).map((p) => ({
        reference: String(p.reference ?? ''), at: when(p.at) ?? 0,
        item: p.item === 'coins' || p.item === 'pass' ? p.item : 'account',
        method: p.method === 'card' || p.method === 'gift' ? p.method : 'pix',
        cents: typeof p.cents === 'number' ? p.cents : null,
      })),
      saves: list(d.saves).map((x) => ({ slot: String(x.slot ?? ''), updatedAt: when(x.updatedAt) ?? 0 })),
    };
  } catch { return null; }
}

// [O0-04] "Recuperar compras" (coinsSummary/coinsRestore) saiu: com o O0-46 a
// compra já mora no ledger do servidor e os vouchers voltam em todo claim.

/** Tudo que o servidor guarda da pessoa. O texto dos saves vem um por vez: juntos, eles podem passar do teto de uma resposta. */
export async function exportAccountData(): Promise<Record<string, unknown>> {
  const token = getToken();
  if (!token) throw new AccountError(ct('Entre novamente na conta para exportar seus dados.'), 401);
  const all = await post({ action: 'export', token, light: true });
  for (const save of Array.isArray(all.cloudSaves) ? (all.cloudSaves as { slot: string; data?: string | null }[]) : []) {
    if (save.data !== undefined) continue;
    try {
      save.data = (await pullSave(token, save.slot, 0)).data;
    } catch (e) {
      throw new AccountError(ct('Erro de conexão. Tente de novo.'), e instanceof CloudError ? e.status : 0);
    }
  }
  return all;
}

export async function deleteAccount(password: string): Promise<void> {
  const token = getToken();
  if (!token) throw new AccountError(ct('Entre novamente na conta para excluí-la.'), 401);
  await post({ action: 'delete', token, password });
  logoutAccount();
}

// Hook fino sobre a store: todas as telas leem o MESMO estado. O primeiro
// mount dispara o /me do boot (uma vez só, deduplicado).
export function useAccount() {
  const account = useAccountStore((s) => s.account);
  const ready = useAccountStore((s) => s.ready);
  const status = useAccountStore((s) => s.status);
  useEffect(() => { ensureAccountLoaded(); }, []);
  return { account, ready, status, setAccount, refresh: refreshAccount, logout: logoutAccount };
}
