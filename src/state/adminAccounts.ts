// Cliente do CRM de contas pagas (admin). Manda a senha de admin em cada chamada.
import { ct } from './career-i18n';
export type PersonKind = 'conta' | 'pago_sem_conta' | 'pendente';
export type PaymentMethod = 'pix' | 'stripe' | 'admin' | 'legacy';
export interface AccountIssue { code: string; severity: 'erro' | 'aviso'; }
export interface AdminAccount {
  kind: PersonKind; email: string; nick: string | null; paid: boolean; isFounder: boolean; founderNo: number | null; isAdmin: boolean;
  created_at: string | null; paidAt: string | null; pendingAt: string | null;
  /** tem checkout pago no Stripe */
  hasRef: boolean;
  /** gravado na conta · pra exibir (gravado → provado → 'desconhecido'; null = nunca pagou) · provado */
  paymentMethod: PaymentMethod | null; method: string | null; evidence: PaymentMethod | null;
  needsPassword: boolean; savesCount: number; lastSaveAt: string | null; lastActiveAt: string | null;
  streak: { current: number; best: number; lastDay: string | null };
  revokedAt: string | null; issues: AccountIssue[];
}
export type AccountFilter = 'todos' | 'premium' | 'gratuito' | 'fundador' | 'pos_lancamento' | 'admin' | 'pendente' | 'sem_conta' | 'sem_nick' | 'sem_metodo' | 'inconsistente';
export type AccountSort = 'created_at' | 'email' | 'nick' | 'status' | 'founder_no' | 'last_active';
export interface AccountsQuery { query?: string; filter?: AccountFilter; sort?: AccountSort; dir?: 'asc' | 'desc'; page?: number; pageSize?: number; }
export interface AccountsKpis {
  totalContas: number; premiumAtivos: number; gratuitas: number; fundadores: number; vagasFundadorUsadas: number; limiteFundador: number;
  /** vitalícias vendidas depois que a versão nova entrou no ar */
  posLancamento: { compras: number; cents: number }; admins: number;
  pendentes: number; pagosSemConta: number; semNick: number; semMetodo: number; inconsistentes: number;
  ativos7d: number; ativos30d: number; pagantes: number; cortesias: number; conversaoPct: number;
  porMetodo: { method: string; n: number }[];
  /** total = contas + coins + passe. Confirmada e estimada são o que há por dentro das contas. */
  receita: {
    totalCents: number; contasCents: number; coinsCents: number; passeCents: number; pedidosCoins: number; pedidosPasse: number;
    precoCents: number; confirmadaCents: number; confirmadaVendas: number; estimadaCents: number; estimadaVendas: number;
  };
}
export interface OrphanPaid { email: string; created_at: string; }
export interface TrendPoint { day: string; signups: number; sales: number; }
export interface AccountsList {
  accounts: AdminAccount[]; page: { page: number; pageSize: number; pages: number; total: number };
  facets: Record<AccountFilter, number>; kpis: AccountsKpis;
  orphanPaid: OrphanPaid[]; total: number; paidTotal: number; foundersTotal?: number; founderLimit?: number; new7?: number; new30?: number; paid30?: number; orphanTotal?: number; withRefTotal?: number; trend?: TrendPoint[]; }
export interface StripeLookup { found: boolean; sessionId?: string; amount?: number | null; currency?: string | null; created?: number | null; paymentStatus?: string | null; error?: string; }

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch('/api/admin-accounts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data?.error === 'string' ? data.error : (r.status === 401 ? ct('Login de admin necessário.') : ct('erro')));
  return data as Record<string, unknown>;
}

export async function listAccounts(password: string, q: AccountsQuery = {}): Promise<AccountsList | null> {
  try { return (await post({ action: 'list', password, page: 1, pageSize: 50, ...q })) as unknown as AccountsList; } catch { return null; }
}
/** applied=false no grant: acesso guardado, mas a pessoa ainda não criou a conta */
export interface ActionOutcome { ok: boolean; applied?: boolean; error?: string; }
async function act(body: Record<string, unknown>): Promise<ActionOutcome> {
  try { const d = await post(body); return { ok: d.ok === true, applied: d.applied !== false }; }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : ct('erro') }; }
}
export const grantAccess = (password: string, email: string, method?: PaymentMethod) => act({ action: 'grant', password, email, ...(method ? { method } : {}) });
export const revokeAccess = (password: string, email: string) => act({ action: 'revoke', password, email });
export const setAccountNick = (password: string, email: string, nick: string) => act({ action: 'setnick', password, email, nick });
export const setAccountMethod = (password: string, email: string, method: PaymentMethod) => act({ action: 'setmethod', password, email, method });
export const setAccountFounder = (password: string, email: string, value: boolean) => act({ action: 'setfounder', password, email, value });
export const setAccountAdmin = (password: string, email: string, value: boolean) => act({ action: 'setadmin', password, email, value });

export interface AccountDetails {
  account: AdminAccount & { stripeRef: string | null };
  saves: { slot: string; updatedAt: string | null; bytes: number; deleted: boolean }[];
  paymentSessions: { sessionId: string; createdAt: string | null }[];
  orders: { tier: string; coins: number; cents: number; method: string; status: string; at: string | null }[];
  /** reparos que se aplicam a esta pessoa */
  repairs: RepairOp[];
}
export async function getAccountDetails(password: string, email: string): Promise<AccountDetails | null> {
  try { return (await post({ action: 'details', password, email })) as unknown as AccountDetails; } catch { return null; }
}

export type RepairOp = 'registrar_pagos' | 'ativar_premium' | 'promover_pendentes' | 'limpar_pendentes' | 'inferir_metodo' | 'marcar_legacy' | 'corrigir_fundador';
export interface RepairStep { op: RepairOp; count: number; emails: string[]; }
export interface RepairResult { ok: boolean; applied?: boolean; plan?: RepairStep[]; done?: RepairStep[]; error?: string; }
/** simula por padrão; grava só com apply: true */
export async function repairAccounts(password: string, opts: { ops?: RepairOp[]; email?: string; apply?: boolean } = {}): Promise<RepairResult> {
  try { return (await post({ action: 'repair', password, ...opts })) as unknown as RepairResult; }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : ct('erro') }; }
}
// reseta/define a senha de um usuário (suporte: pagou e esqueceu a senha)
export async function setUserPassword(password: string, email: string, newPassword: string): Promise<{ ok: boolean; applied?: boolean; error?: string }> {
  try { const d = await post({ action: 'setpassword', password, email, newPassword }); return { ok: !!d.ok, applied: !!d.applied, error: d.error as string | undefined }; }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : ct('erro') }; }
}
export async function lookupStripe(password: string, email: string): Promise<StripeLookup> {
  try { return (await post({ action: 'stripe', password, email })) as unknown as StripeLookup; }
  catch (e) { return { found: false, error: e instanceof Error ? e.message : ct('erro') }; }
}

// ── CRM financeiro: contas vitalícias por método de pagamento + compras de coins ──
export interface MethodCount { method: string; n: number; }
export interface CoinMethodRow { method: string; orders: number; coins: number; cents: number; }
export interface CoinTierRow { tier: string; orders: number; coins: number; cents: number; }
export interface CoinOrderRow { email: string; tier: string; coins: number; cents: number; method: string; status: string; at: string; }
export interface CoinTrendPoint { day: string; orders: number; cents: number; }
export interface FinanceData {
  kpis: AccountsKpis;
  lifetime: { paid: number; founders: number; total: number; revenueCents: number; byMethod: MethodCount[]; };
  coins: {
    paidOrders: number; coinsSold: number; revenueCents: number; pendingOrders: number; buyers: number;
    byMethod: CoinMethodRow[]; byTier: CoinTierRow[]; recent: CoinOrderRow[]; trend: CoinTrendPoint[];
    attention?: CoinOrderRow[]; // pagos que não creditaram (passe em dobro / valor divergente) — reembolsar
  };
}
export async function getFinance(password: string): Promise<FinanceData | null> {
  try { return (await post({ action: 'finance', password })) as unknown as FinanceData; } catch { return null; }
}

// ── pedidos de coins e passe, em qualquer situação ──
export type OrderFilter = 'todos' | 'resolver' | 'resgatar' | 'entregue' | 'nao_pago';
export interface Order {
  /** referência da cobrança, a mesma na Woovi e no Stripe · a pessoa ainda está no CRM */
  id: string; email: string; nick: string | null; known: boolean;
  tier: string; coins: number; cents: number; method: string; status: string;
  createdAt: string | null; paidAt: string | null; claimedAt: string | null;
}
export interface OrdersList { orders: Order[]; page: AccountsList['page']; facets: Record<OrderFilter, number>; }
export async function listOrders(password: string, q: { query?: string; filter?: OrderFilter; page?: number; pageSize?: number } = {}): Promise<OrdersList | null> {
  try { return (await post({ action: 'orders', password, page: 1, ...q })) as unknown as OrdersList; } catch { return null; }
}

// ── CRM de receita unificado (/admin/receita): série diária crua de 60 dias ──
// A API devolve contagens/centavos por dia; janelas (7d/30d), splits e a
// previsão são derivadas no cliente (ver RevenueCRM.tsx).
export interface RevenueDay {
  day: string;
  vitPix: number; vitStripe: number; vitOther: number; vitAdmin: number;
  /** o que as vitalícias do dia valeram · quanto disso foi no cartão · quanto é estimado pelo preço de hoje */
  vitCents: number; vitStripeCents: number; vitEstCents: number;
  orders: number; ordPixCents: number; ordStripeCents: number;
  coinsCents: number; passeCents: number;
  visitors: number;
}
export interface RevenueAllTimeOrder { method: string; product: string; orders: number; cents: number; }
// funil de conversão (iter39): sids distintos por dia × tipo × origem, 28d
export interface FunnelEventDay { day: string; type: string; src: string; n: number; }
/** teste A/B dos cartões de oferta (state/offerAb.ts): visitas distintas por passo × origem × versão, 28d */
export interface OfferEvent { type: string; src: string; variant: string; n: number; }
export interface RevenueData {
  vitPriceCents: number;
  visitorsAvailable: boolean;
  days: RevenueDay[];
  allTime: { totalCents: number; vitByMethod: (MethodCount & { cents: number })[]; orders: RevenueAllTimeOrder[] };
  /** até onde cada pessoa foi na Carreira, 28d. far = semanas corridas, 0 = só criou */
  career?: { weeks: number; people: { far: number; free: number; paid: number }[] };
  /** opcional: servidor antigo (sem o funil deployado) não devolve o campo */
  funnel?: { available: boolean; days: FunnelEventDay[]; ab?: OfferEvent[] };
}
export async function getRevenue(password: string): Promise<RevenueData | null> {
  try { return (await post({ action: 'revenue', password })) as unknown as RevenueData; } catch { return null; }
}

// ── Integridade do ranking PvP: conflitos de report (fraude/bug) e reports órfãos ──
export interface IntegrityStatusRow { status: string; total: number; last7: number; }
export interface ConflictReport { email: string; nick: string; won: boolean; at: string; }
export interface ConflictMatch { code: string; at: string; reports: ConflictReport[]; }
export interface IntegrityOffender { email: string; nick: string; conflicts: number; applied: number; lastConflict: string | null; }
export interface IntegrityData {
  byStatus: IntegrityStatusRow[];
  matches: { total: number; conflicts: number; total7: number; conflicts7: number };
  stalePending: number;
  conflicts: ConflictMatch[];
  offenders: IntegrityOffender[];
}
/** Indicação: quem mais traz pagantes. reviewAt: passou do limite que pede conferência à mão. */
export interface ReferralCode { code: string; email: string; invited: number; paid: number; gifts: number; rewardedAt: string | null; reviewAt: string | null; }
export interface ReferralData { off: boolean; reviewAt: number; codes: ReferralCode[]; }
export async function getReferrals(password: string): Promise<ReferralData | null> {
  try { return (await post({ action: 'referrals', password })) as unknown as ReferralData; } catch { return null; }
}
export async function getRankingIntegrity(password: string): Promise<IntegrityData | null> {
  try { return (await post({ action: 'integrity', password })) as unknown as IntegrityData; } catch { return null; }
}
