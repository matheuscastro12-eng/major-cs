// CRM de contas (/admin/receita): a lógica do painel num lugar só.
//
// Uma leitura consistente do banco (loadCrmSnapshot, transação só de leitura)
// vira uma lista de PESSOAS (buildPeople), e tudo sai dela: busca, filtros,
// ordenação, paginação, KPIs, integridade e plano de reparo. Contador e lista
// não divergem porque são a mesma conta. A base tem ~600 contas e ~500
// pendentes; filtrar em memória é barato até algumas dezenas de milhares.
//
// As escritas são transações SQL com a condição repetida no WHERE: mesmo que o
// dado mude entre a leitura e a gravação, nada é aplicado fora da regra.
import type { NeonQueryFunction } from '@neondatabase/serverless';
import { ATTENTION_STATUSES } from './order-settle.js';
import { accessOverridesDdl, accountReference, erasedSalesDdl, paidMethodEvidence } from './payments.js';
import { checkoutKey } from './purchase-event.js';
import { rtmEmailFromCorrelation } from './woovi.js';
import { raiseSessionFloorIfPending, sessionFloorDdl, unknownCredential } from './session.js';

export type CrmSql = NeonQueryFunction<false, false>;
type Row = Record<string, unknown>;

// ------------------------------------------------------------------ datas

const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo é UTC-3 fixo desde 2019
const DAY_MS = 86_400_000;

/** timestamptz do driver (Date), texto ou epoch em ms → ISO; inválido/ausente → null */
export function toIso(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(typeof v === 'bigint' ? Number(v) : (v as string | number));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** dia "YYYY-MM-DD" no fuso de São Paulo */
export const spDay = (iso: string | number): string => new Date(new Date(iso).getTime() - SP_OFFSET_MS).toISOString().slice(0, 10);

/** coluna ::date. O driver devolve Date à meia-noite LOCAL: ler em UTC erra o
 *  dia quando o processo roda num fuso à frente de UTC. */
export function isoDay(v: unknown): string {
  const p = (n: number) => String(n).padStart(2, '0');
  if (v instanceof Date) return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  const s = String(v ?? '');
  return /^\d{4}-\d{2}-\d{2}/.exec(s)?.[0] ?? s;
}

// ------------------------------------------------------------------ modelo

export const PAYMENT_METHODS = ['pix', 'stripe', 'admin', 'legacy'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const isPaymentMethod = (v: unknown): v is PaymentMethod => (PAYMENT_METHODS as readonly unknown[]).includes(v);

export type PersonKind = 'conta' | 'pago_sem_conta' | 'pendente';

export type IssueCode =
  | 'pago_sem_conta'          // pagou e a conta não nasceu
  | 'premium_sem_registro'    // conta paga fora de rtm_paid_emails
  | 'registro_sem_premium'    // em rtm_paid_emails com a conta grátis
  | 'pendente_convertido'     // cadastro pendente de quem já tem conta paga
  | 'fundador_sem_premium'    // selo de Fundador em conta grátis
  | 'fundador_sem_numero'
  | 'fundador_duplicado'      // dois donos do mesmo número
  | 'admin_sem_premium'       // o login recusa conta grátis: o admin fica de fora
  | 'sem_metodo'
  | 'metodo_divergente';      // o método gravado contradiz a prova de pagamento
export interface Issue { code: IssueCode; severity: 'erro' | 'aviso' }

const WARNINGS: readonly IssueCode[] = ['sem_metodo', 'metodo_divergente', 'fundador_sem_numero'];
const issue = (code: IssueCode): Issue => ({ code, severity: WARNINGS.includes(code) ? 'aviso' : 'erro' });

export interface Person {
  kind: PersonKind;
  email: string;
  nick: string | null;
  paid: boolean;                      // tem acesso Premium de fato (conta paga)
  isFounder: boolean;
  founderNo: number | null;
  isAdmin: boolean;
  createdAt: string | null;           // conta; sem conta, a 1ª data conhecida
  paidAt: string | null;              // rtm_paid_emails.created_at
  pendingAt: string | null;           // existe em rtm_pending_signups
  paymentMethod: string | null;       // o que está gravado
  evidence: PaymentMethod | null;     // o que os registros de pagamento provam
  /** método pra exibir e somar: gravado → prova → 'desconhecido'; null = nunca pagou */
  method: PaymentMethod | 'desconhecido' | null;
  hasPaymentSession: boolean;
  charges: string[];                  // checkoutKey de cada cobrança da vitalícia desta pessoa
  needsPassword: boolean;
  savesCount: number;
  lastSaveAt: string | null;
  lastActiveAt: string | null;
  streak: { current: number; best: number; lastDay: string | null };
  revokedAt: string | null;
  issues: Issue[];
}

export interface CrmSnapshot {
  accounts: Row[]; paidEmails: Row[]; pending: Row[]; sessions: Row[];
  pixEvents: Row[]; saves: Row[]; overrides: Row[];
}

const text = (v: unknown): string | null => { const s = String(v ?? '').trim(); return s || null; };
const later = (a: string | null, b: string | null): string | null => (!a ? b : !b ? a : a > b ? a : b);

export function buildPeople(snap: CrmSnapshot, now = Date.now()): Person[] {
  const by = (rows: Row[]) => new Map(rows.map((r) => [String(r.email), r]));
  const paid = by(snap.paidEmails);
  const pending = by(snap.pending);
  const sessions = by(snap.sessions);
  const saves = by(snap.saves);
  const overrides = by(snap.overrides);
  const accounts = by(snap.accounts);
  const charges = new Map<string, string[]>();
  const charged = (email: string, corr: unknown) => charges.set(email, [...(charges.get(email) ?? []), checkoutKey(String(corr))]);
  for (const r of snap.sessions) for (const id of (r.ids as string[] | undefined) ?? []) charged(String(r.email), id);
  const pix = new Map<string, string>(); // e-mail → último Pix processado
  for (const r of snap.pixEvents) {
    const email = rtmEmailFromCorrelation(String(r.correlation_id ?? ''));
    if (!email) continue;
    pix.set(email, later(pix.get(email) ?? null, toIso(r.created_at)) ?? '');
    charged(email, r.correlation_id);
  }
  const founderNos = new Map<number, number>();
  for (const a of snap.accounts) if (a.founder_no != null) founderNos.set(Number(a.founder_no), (founderNos.get(Number(a.founder_no)) ?? 0) + 1);

  // relógio adiantado do cliente não vira atividade no futuro
  const clamp = (iso: string | null) => (iso && new Date(iso).getTime() > now ? new Date(now).toISOString() : iso);

  const evidenceOf = (email: string): PaymentMethod | null => {
    const courtesy = toIso(overrides.get(email)?.courtesy_at);
    const session = toIso(sessions.get(email)?.last_at);
    if (sessions.has(email) && (!courtesy || (session ?? '') > courtesy)) return 'stripe';
    if (pix.has(email) && (!courtesy || (pix.get(email) ?? '') > courtesy)) return 'pix';
    return courtesy ? 'admin' : null;
  };

  const make = (kind: PersonKind, email: string): Person => {
    const a = accounts.get(email);
    const p = paid.get(email);
    const w = pending.get(email);
    const s = saves.get(email);
    const isPaid = Boolean(a?.paid);
    const recorded = a ? text(a.payment_method) : null;
    const evidence = evidenceOf(email);
    const lastSaveAt = clamp(toIso(Number(s?.last_ms ?? 0) || null));
    const lastDay = text(a?.streak_last_day);
    const streakAt = lastDay && /^\d{4}-\d{2}-\d{2}$/.test(lastDay) ? toIso(`${lastDay}T00:00:00-03:00`) : null;
    const founderNo = a?.founder_no != null ? Number(a.founder_no) : null;
    const issues: Issue[] = [];
    if (kind === 'pago_sem_conta') issues.push(issue('pago_sem_conta'));
    if (a) {
      if (isPaid && !p) issues.push(issue('premium_sem_registro'));
      if (!isPaid && p) issues.push(issue('registro_sem_premium'));
      if (isPaid && w) issues.push(issue('pendente_convertido'));
      if (a.is_founder && !isPaid) issues.push(issue('fundador_sem_premium'));
      if (a.is_founder && founderNo === null) issues.push(issue('fundador_sem_numero'));
      if (founderNo !== null && (founderNos.get(founderNo) ?? 0) > 1) issues.push(issue('fundador_duplicado'));
      if (a.is_admin && !isPaid) issues.push(issue('admin_sem_premium'));
      if (isPaid && !recorded) issues.push(issue('sem_metodo'));
      if (isPaid && recorded && evidence && evidence !== 'admin' && recorded !== evidence) issues.push(issue('metodo_divergente'));
    }
    return {
      kind, email,
      nick: text(a?.nick ?? w?.nick),
      paid: isPaid,
      isFounder: Boolean(a?.is_founder),
      founderNo,
      isAdmin: Boolean(a?.is_admin),
      createdAt: toIso(a?.created_at) ?? toIso(w?.created_at) ?? toIso(p?.created_at),
      paidAt: toIso(p?.created_at),
      pendingAt: toIso(w?.created_at),
      paymentMethod: recorded,
      evidence,
      method: isPaid || p ? (isPaymentMethod(recorded) ? recorded : evidence ?? 'desconhecido') : null,
      hasPaymentSession: sessions.has(email),
      charges: charges.get(email) ?? [],
      needsPassword: Boolean(a?.needs_password ?? w?.needs_password),
      savesCount: Number(s?.n ?? 0),
      lastSaveAt,
      lastActiveAt: clamp(later(lastSaveAt, streakAt)),
      streak: { current: Number(a?.streak_current ?? 0), best: Number(a?.streak_best ?? 0), lastDay },
      revokedAt: toIso(overrides.get(email)?.revoked_at),
      issues,
    };
  };

  return [
    ...[...accounts.keys()].map((e) => make('conta', e)),
    ...[...paid.keys()].filter((e) => !accounts.has(e)).map((e) => make('pago_sem_conta', e)),
    ...[...pending.keys()].filter((e) => !accounts.has(e) && !paid.has(e)).map((e) => make('pendente', e)),
  ];
}

// ------------------------------------------------------------------ filtros

export const CRM_FILTERS = ['todos', 'premium', 'gratuito', 'fundador', 'pos_lancamento', 'admin', 'pendente', 'sem_conta', 'sem_nick', 'sem_metodo', 'inconsistente'] as const;
export type CrmFilter = (typeof CRM_FILTERS)[number];
const FILTER_ALIASES: Record<string, CrmFilter> = { all: 'todos', paid: 'premium', pago: 'premium', free: 'gratuito', gratis: 'gratuito', founder: 'fundador', pending: 'pendente' };

const isAccount = (p: Person) => p.kind === 'conta';
/** A versão nova entrou no ar neste instante. É daqui que sai o contador de quem comprou depois dela. */
export const LAUNCH_AT = '2026-12-27T14:08:35.000Z';
/** Pagou depois do lançamento. Acesso dado pelo painel não é compra. */
const boughtAfterLaunch = (p: Person) => p.method !== null && p.method !== 'admin' && p.paidAt !== null && p.paidAt >= LAUNCH_AT;

export const FILTER_TESTS: Record<CrmFilter, (p: Person) => boolean> = {
  todos: isAccount,
  premium: (p) => isAccount(p) && p.paid,
  gratuito: (p) => isAccount(p) && !p.paid,
  fundador: (p) => isAccount(p) && p.isFounder,
  pos_lancamento: boughtAfterLaunch,
  admin: (p) => isAccount(p) && p.isAdmin,
  pendente: (p) => p.kind === 'pendente',
  sem_conta: (p) => p.kind === 'pago_sem_conta',
  sem_nick: (p) => isAccount(p) && !p.nick,
  // quem a lista mostra como "Sem método": o mesmo grupo dos métodos de pagamento e da receita
  sem_metodo: (p) => p.method !== null && publicMethod(p.method) === 'desconhecido',
  inconsistente: (p) => p.issues.some((i) => i.severity === 'erro'),
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** busca por e-mail ou nick (sem acento/maiúscula; %, _ são texto) ou "#12" = Fundador 12 */
export function matchesSearch(p: Person, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const no = /^#0*(\d+)$/.exec(q);
  if (no) return p.founderNo === Number(no[1]);
  return fold(p.email).includes(q) || fold(p.nick ?? '').includes(q);
}

export const CRM_SORTS = ['created_at', 'email', 'nick', 'status', 'founder_no', 'last_active'] as const;
export type CrmSort = (typeof CRM_SORTS)[number];
const rank = (p: Person) => (p.isFounder ? 3 : p.paid ? 2 : p.kind === 'pago_sem_conta' ? 1 : 0);
const SORT_KEYS: Record<CrmSort, (p: Person) => string | number | null> = {
  created_at: (p) => p.createdAt,
  email: (p) => p.email,
  nick: (p) => (p.nick ? fold(p.nick) : null),
  status: rank,
  founder_no: (p) => p.founderNo,
  last_active: (p) => p.lastActiveAt,
};

/** vazios sempre no fim; e-mail desempata, pra nenhuma linha repetir ou sumir entre páginas */
export function sortPeople(people: Person[], sort: CrmSort, dir: 'asc' | 'desc'): Person[] {
  const key = SORT_KEYS[sort];
  const sign = dir === 'asc' ? 1 : -1;
  return [...people].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * sign;
    }
    return a.email < b.email ? -1 : a.email > b.email ? 1 : 0;
  });
}

export interface ListQuery { query: string; filter: CrmFilter; sort: CrmSort; dir: 'asc' | 'desc'; page: number; pageSize: number }
export const MAX_PAGE_SIZE = 200;

export function parseListQuery(body: Row): ListQuery {
  const f = String(body.filter ?? 'todos').trim().toLowerCase();
  const filter = (CRM_FILTERS as readonly string[]).includes(f) ? f as CrmFilter : FILTER_ALIASES[f] ?? 'todos';
  const sort = (CRM_SORTS as readonly unknown[]).includes(body.sort) ? body.sort as CrmSort : 'created_at';
  const int = (v: unknown, fallback: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 ? n : fallback; };
  return {
    query: String(body.query ?? '').slice(0, 200),
    filter, sort,
    dir: body.dir === 'asc' || body.dir === 'desc' ? body.dir : sort === 'email' || sort === 'nick' || sort === 'founder_no' ? 'asc' : 'desc',
    page: int(body.page, 1),
    // cliente antigo (sem `page`) não sabe paginar: recebe o máximo de uma vez
    pageSize: Math.min(MAX_PAGE_SIZE, int(body.pageSize, body.page === undefined ? MAX_PAGE_SIZE : 50)),
  };
}

export interface Page<T> { rows: T[]; total: number; page: number; pageSize: number; pages: number }
function pageOf<T>(rows: T[], q: Pick<ListQuery, 'page' | 'pageSize'>): Page<T> {
  const pages = Math.max(1, Math.ceil(rows.length / q.pageSize));
  const page = Math.min(q.page, pages); // página que deixou de existir → a última
  return { rows: rows.slice((page - 1) * q.pageSize, page * q.pageSize), total: rows.length, page, pageSize: q.pageSize, pages };
}

export interface PeoplePage extends Page<Person> {
  /** quantos a busca atual acha em CADA filtro (os números dos chips) */
  facets: Record<CrmFilter, number>;
}

export function listPeople(people: Person[], q: ListQuery): PeoplePage {
  const found = people.filter((p) => matchesSearch(p, q.query));
  const facets = Object.fromEntries(CRM_FILTERS.map((f) => [f, found.filter(FILTER_TESTS[f]).length])) as Record<CrmFilter, number>;
  return { ...pageOf(sortPeople(found.filter(FILTER_TESTS[q.filter]), q.sort, q.dir), q), facets };
}

// ------------------------------------------------------------------ pedidos

/** pedido de coins ou de passe (rtm_coin_orders), em qualquer situação */
export interface Order {
  id: string;                         // a referência que a Woovi e o Stripe também guardam
  email: string; nick: string | null;
  known: boolean;                     // a pessoa ainda está no CRM: tem gaveta pra abrir
  tier: string; coins: number; cents: number; method: string; status: string;
  createdAt: string | null; paidAt: string | null; claimedAt: string | null;
}

export const ORDER_FILTERS = ['todos', 'resolver', 'resgatar', 'entregue', 'nao_pago'] as const;
export type OrderFilter = (typeof ORDER_FILTERS)[number];
const ORDER_TESTS: Record<OrderFilter, (o: Order) => boolean> = {
  todos: () => true,
  resolver: (o) => (ATTENTION_STATUSES as readonly string[]).includes(o.status), // entrou dinheiro e nada foi liberado
  resgatar: (o) => o.status === 'paid',
  entregue: (o) => o.status === 'claimed',
  nao_pago: (o) => o.status === 'pending',
};

/** do mais novo pro mais antigo, com a busca por e-mail, nick ou referência */
export function listOrders(orders: Order[], body: Row): Page<Order> & { facets: Record<OrderFilter, number> } {
  const q = parseListQuery(body), wanted = fold(q.query.trim());
  const found = orders.filter((o) => [o.email, o.nick ?? '', o.id].some((v) => fold(v).includes(wanted)));
  const facets = Object.fromEntries(ORDER_FILTERS.map((f) => [f, found.filter(ORDER_TESTS[f]).length])) as Record<OrderFilter, number>;
  const at = (o: Order) => o.paidAt ?? o.createdAt ?? '';
  const rows = found.filter(ORDER_TESTS[ORDER_FILTERS.find((f) => f === body.filter) ?? 'todos'])
    .sort((a, b) => at(b).localeCompare(at(a)) || a.id.localeCompare(b.id));
  return { ...pageOf(rows, q), facets };
}

// ------------------------------------------------------------------ receita

/** venda da vitalícia com o valor que entrou, gravada pelo webhook (purchase_done) */
export interface ConfirmedSale { ck: string; day: string; method: string; cents: number }
/** coins e passe pagos (rtm_coin_orders), sempre pelo valor do pedido */
export interface OrderTotal { method: string; product: 'coins' | 'passe'; orders: number; cents: number }
/** venda da vitalícia de quem excluiu a conta (rtm_erased_sales). cents = null: o webhook não gravou o valor */
export interface ErasedSale { ck: string; day: string | null; method: string; cents: number | null }
/** uma venda da vitalícia. day = null: conta paga sem a data do pagamento */
export interface LifetimeSale { day: string | null; method: string; cents: number; confirmed: boolean }

/** quem excluiu a conta e voltou com a mesma compra já é contado como pessoa */
export function goneSales(people: Person[], erased: ErasedSale[]): ErasedSale[] {
  const back = new Set(people.flatMap((p) => p.charges));
  return erased.filter((e) => !back.has(e.ck));
}

/** Todas as vendas da vitalícia, cada uma com um valor só: o que entrou, quando o webhook gravou; o preço de
 *  hoje, nas de antes desse registro. Receita total, do dia e por método somam esta lista, então não divergem. */
export function lifetimeSales(people: Person[], priceCents: number, confirmed: ConfirmedSale[] = [], gone: ErasedSale[] = []): LifetimeSale[] {
  const recorded = new Set(confirmed.map((c) => c.ck));
  const known = new Set([...people.flatMap((p) => p.charges), ...gone.map((g) => g.ck)]);
  const left = gone.filter((g) => !recorded.has(g.ck)).map(({ day, method, cents }) => ({ day, method, cents: cents ?? priceCents, confirmed: cents !== null }));
  const estimated = [
    ...people
      .filter((p) => p.method !== null && p.method !== 'admin' && !p.charges.some((ck) => recorded.has(ck)))
      .map((p) => ({ day: p.paidAt && spDay(p.paidAt), method: publicMethod(p.method), cents: priceCents, confirmed: false })),
    ...left.filter((s) => !s.confirmed),
  ];
  // cobrança sem dono conhecido: é a venda de alguém do mesmo dia, que não pode entrar também como estimada
  for (const c of confirmed.filter((s) => !known.has(s.ck))) {
    const same = estimated.findIndex((e) => e.day === c.day && (e.method === c.method || e.method === 'desconhecido'));
    if (same >= 0) estimated.splice(same, 1);
  }
  return [...confirmed.map(({ day, method, cents }) => ({ day, method, cents, confirmed: true })), ...left.filter((s) => s.confirmed), ...estimated];
}

/** Quem comprou a vitalícia depois do lançamento e quanto entrou: o valor gravado pelo webhook, ou o preço de hoje quando não
 *  há registro. Quem comprou e já excluiu a conta entra também; dele só se sabe o dia, então conta do dia seguinte em diante. */
export function salesAfterLaunch(people: Person[], priceCents: number, confirmed: ConfirmedSale[] = [], gone: ErasedSale[] = []): { compras: number; cents: number } {
  const value = new Map(confirmed.map((c) => [c.ck, c.cents]));
  const list = [
    ...people.filter(boughtAfterLaunch).map((p) => p.charges.map((ck) => value.get(ck)).find((c) => c !== undefined) ?? priceCents),
    ...gone.filter((g) => g.day !== null && g.day > spDay(LAUNCH_AT)).map((g) => value.get(g.ck) ?? g.cents ?? priceCents),
  ];
  return { compras: list.length, cents: list.reduce((s, c) => s + c, 0) };
}

export function salesByMethod(sales: LifetimeSale[]): { method: string; n: number; cents: number }[] {
  const out = new Map<string, { method: string; n: number; cents: number }>();
  for (const s of sales) {
    const m = out.get(s.method) ?? { method: s.method, n: 0, cents: 0 };
    out.set(s.method, { ...m, n: m.n + 1, cents: m.cents + s.cents });
  }
  return [...out.values()].sort((a, b) => b.cents - a.cents);
}

// ------------------------------------------------------------------ KPIs

export interface CrmKpis {
  totalContas: number; premiumAtivos: number; gratuitas: number; fundadores: number; vagasFundadorUsadas: number; admins: number;
  pendentes: number; pagosSemConta: number; semNick: number; semMetodo: number; inconsistentes: number;
  ativos7d: number; ativos30d: number;
  pagantes: number; cortesias: number;
  /** pagantes ÷ todos que deixaram e-mail (conta, pago ou pendente), sem as cortesias. 0..100 */
  conversaoPct: number;
  porMetodo: { method: string; n: number }[];
  receita: {
    totalCents: number;                                // contas + coins + passe
    contasCents: number; coinsCents: number; passeCents: number;
    pedidosCoins: number; pedidosPasse: number;
    // por dentro das contas (vitalícia)
    precoCents: number;
    confirmadaCents: number; confirmadaVendas: number; // valor real
    estimadaCents: number; estimadaVendas: number;     // sem valor gravado: preço atual
  };
}

export function computeKpis(people: Person[], priceCents: number, sales: LifetimeSale[] = lifetimeSales(people, priceCents), orders: OrderTotal[] = [], now = Date.now()): CrmKpis {
  const n = (f: (p: Person) => boolean) => people.filter(f).length;
  const access = people.filter((p) => p.method !== null); // conta paga ou e-mail pago
  const cortesias = access.filter((p) => p.method === 'admin').length;
  const pagantes = access.length - cortesias;
  const leads = people.length - cortesias;
  const active = (days: number) => n((p) => isAccount(p) && p.lastActiveAt !== null && now - new Date(p.lastActiveAt).getTime() <= days * DAY_MS);
  const methods = new Map<string, number>();
  for (const p of access) {
    const m = publicMethod(p.method);
    methods.set(m, (methods.get(m) ?? 0) + 1);
  }
  const cents = (l: { cents: number }[]) => l.reduce((s, v) => s + v.cents, 0);
  const real = sales.filter((s) => s.confirmed), estimated = sales.filter((s) => !s.confirmed);
  const coins = orders.filter((o) => o.product === 'coins'), passe = orders.filter((o) => o.product === 'passe');
  return {
    totalContas: n(FILTER_TESTS.todos), premiumAtivos: n(FILTER_TESTS.premium), gratuitas: n(FILTER_TESTS.gratuito),
    fundadores: n(FILTER_TESTS.fundador), vagasFundadorUsadas: people.reduce((m, p) => Math.max(m, p.founderNo ?? 0), 0), admins: n(FILTER_TESTS.admin),
    pendentes: n(FILTER_TESTS.pendente), pagosSemConta: n(FILTER_TESTS.sem_conta), semNick: n(FILTER_TESTS.sem_nick),
    semMetodo: n(FILTER_TESTS.sem_metodo), inconsistentes: n(FILTER_TESTS.inconsistente),
    ativos7d: active(7), ativos30d: active(30),
    pagantes, cortesias,
    conversaoPct: leads > 0 ? Math.round((pagantes / leads) * 1000) / 10 : 0,
    porMetodo: [...methods].map(([method, count]) => ({ method, n: count })).sort((a, b) => b.n - a.n),
    receita: {
      totalCents: cents(sales) + cents(coins) + cents(passe),
      contasCents: cents(sales), coinsCents: cents(coins), passeCents: cents(passe),
      pedidosCoins: coins.reduce((s, o) => s + o.orders, 0), pedidosPasse: passe.reduce((s, o) => s + o.orders, 0),
      precoCents: priceCents, confirmadaCents: cents(real), confirmadaVendas: real.length, estimadaCents: cents(estimated), estimadaVendas: estimated.length,
    },
  };
}

/** 'legacy' (marcado no reparo) e 'desconhecido' são a mesma coisa pro painel */
export const publicMethod = (m: string | null): string => (!m || m === 'legacy' ? 'desconhecido' : m);

/** cadastros × vendas por dia (fuso de SP). Cadastro = 1ª vez que o e-mail aparece, pagando ou não. */
export function buildTrend(people: Person[], days = 30, now = Date.now(), gone: ErasedSale[] = []): { day: string; signups: number; sales: number }[] {
  const out = new Map<string, { day: string; signups: number; sales: number }>();
  for (let i = days - 1; i >= 0; i--) { const day = spDay(now - i * DAY_MS); out.set(day, { day, signups: 0, sales: 0 }); }
  for (const p of people) {
    const s = p.createdAt && out.get(spDay(p.createdAt));
    if (s) s.signups += 1;
    const v = p.paidAt && p.method !== 'admin' && out.get(spDay(p.paidAt));
    if (v) v.sales += 1;
  }
  for (const g of gone) {
    const v = g.day && out.get(g.day);
    if (v) v.sales += 1;
  }
  return [...out.values()];
}

// ------------------------------------------------------------------ reparo

export const REPAIR_OPS = ['registrar_pagos', 'ativar_premium', 'promover_pendentes', 'limpar_pendentes', 'inferir_metodo', 'marcar_legacy', 'corrigir_fundador'] as const;
export type RepairOp = (typeof REPAIR_OPS)[number];
/** 'marcar_legacy' só roda quando pedido pelo nome */
export const DEFAULT_REPAIRS: RepairOp[] = REPAIR_OPS.filter((o) => o !== 'marcar_legacy');

const REPAIR_TESTS: Record<RepairOp, (p: Person) => boolean> = {
  registrar_pagos: (p) => p.issues.some((i) => i.code === 'premium_sem_registro'),
  ativar_premium: (p) => p.issues.some((i) => i.code === 'registro_sem_premium'),
  // sem cadastro pendente não há senha: a conta nasce quando a pessoa entrar
  promover_pendentes: (p) => p.kind === 'pago_sem_conta' && p.pendingAt !== null,
  limpar_pendentes: (p) => p.issues.some((i) => i.code === 'pendente_convertido'),
  inferir_metodo: (p) => p.issues.some((i) => i.code === 'sem_metodo') && p.evidence !== null,
  marcar_legacy: (p) => p.issues.some((i) => i.code === 'sem_metodo') && p.evidence === null,
  corrigir_fundador: (p) => p.issues.some((i) => i.code === 'fundador_sem_premium'),
};

export function planRepairs(people: Person[], ops: readonly RepairOp[] = DEFAULT_REPAIRS, email?: string): { op: RepairOp; emails: string[] }[] {
  const scope = email ? people.filter((p) => p.email === email) : people;
  return REPAIR_OPS.filter((o) => ops.includes(o)).map((op) => ({ op, emails: scope.filter(REPAIR_TESTS[op]).map((p) => p.email) }));
}

// ------------------------------------------------------------------ banco

let schemaPromise: Promise<void> | null = null;
/** DDL aditiva e idempotente, 1× por instância. Rodava em TODA chamada do CRM, e
 *  cada ALTER TABLE pega lock exclusivo em rtm_accounts (fila pra login e webhook). */
export function ensureCrmSchema(sql: CrmSql): Promise<void> {
  schemaPromise ??= sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS rtm_accounts (email TEXT PRIMARY KEY, nick TEXT, pass_hash TEXT NOT NULL, paid BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now())`,
    sql`ALTER TABLE rtm_accounts ADD COLUMN IF NOT EXISTS stripe_ref TEXT, ADD COLUMN IF NOT EXISTS is_founder BOOLEAN DEFAULT false, ADD COLUMN IF NOT EXISTS founder_no INT,
        ADD COLUMN IF NOT EXISTS payment_method TEXT, ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS streak_current INT DEFAULT 0, ADD COLUMN IF NOT EXISTS streak_best INT DEFAULT 0, ADD COLUMN IF NOT EXISTS streak_last_day TEXT`,
    sql`CREATE TABLE IF NOT EXISTS rtm_paid_emails (email TEXT PRIMARY KEY, created_at TIMESTAMPTZ DEFAULT now())`,
    sql`CREATE TABLE IF NOT EXISTS rtm_pending_signups (email TEXT PRIMARY KEY, nick TEXT, pass_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
    sessionFloorDdl(sql),
    sql`CREATE TABLE IF NOT EXISTS rtm_payment_sessions (session_id TEXT PRIMARY KEY, email TEXT NOT NULL, stripe_event_id TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
    sql`CREATE TABLE IF NOT EXISTS rtm_webhook_events (provider TEXT NOT NULL, event_key TEXT NOT NULL, correlation_id TEXT, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (provider, event_key))`,
    sql`CREATE TABLE IF NOT EXISTS rtm_saves (email TEXT, slot TEXT, data TEXT, updated_at BIGINT DEFAULT 0, PRIMARY KEY (email, slot))`,
    sql`CREATE TABLE IF NOT EXISTS rtm_coin_orders (correlation_id TEXT PRIMARY KEY, email TEXT NOT NULL, tier TEXT NOT NULL, coins INT NOT NULL, cents INT NOT NULL, status TEXT DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT now(), paid_at TIMESTAMPTZ, claimed_at TIMESTAMPTZ)`,
    sql`ALTER TABLE rtm_coin_orders ADD COLUMN IF NOT EXISTS method TEXT DEFAULT 'pix'`,
    // mesma DDL do api/ranking.ts — garante a tabela mesmo se o ranking nunca rodou nesta instância
    sql`CREATE TABLE IF NOT EXISTS rtm_match_reports (code TEXT, email TEXT, nick TEXT, won BOOLEAN NOT NULL, status TEXT DEFAULT 'pending', reported_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (code, email))`,
    accessOverridesDdl(sql),
    erasedSalesDdl(sql),
  ]).then(() => undefined).catch((e) => { schemaPromise = null; throw e; });
  return schemaPromise;
}

/** tudo que o CRM precisa, numa transação só de leitura. Nunca lê hash de senha nem o conteúdo do save. */
export async function loadCrmSnapshot(sql: CrmSql): Promise<CrmSnapshot> {
  const [accounts, paidEmails, pending, sessions, pixEvents, saves, overrides] = await sql.transaction([
    sql`SELECT email, nick, paid, is_founder, founder_no, is_admin, created_at, payment_method, streak_current, streak_best, streak_last_day,
               pass_hash LIKE 'setup:%' AS needs_password FROM rtm_accounts`,
    sql`SELECT email, created_at FROM rtm_paid_emails`,
    sql`SELECT email, nick, created_at, pass_hash LIKE 'setup:%' AS needs_password FROM rtm_pending_signups`,
    sql`SELECT email, max(created_at) AS last_at, array_agg(session_id) AS ids FROM rtm_payment_sessions GROUP BY email`,
    sql`SELECT correlation_id, created_at FROM rtm_webhook_events WHERE provider = 'woovi' AND correlation_id LIKE 'rtm-%'`,
    // save apagado fica como lápide (data = ''): não conta como save
    sql`SELECT email, count(*) FILTER (WHERE data <> '')::int AS n, max(updated_at)::float8 AS last_ms FROM rtm_saves GROUP BY email`,
    sql`SELECT email, revoked_at, courtesy_at, founder_removed_at FROM rtm_access_overrides`,
  ], { readOnly: true, isolationLevel: 'RepeatableRead' });
  return { accounts, paidEmails, pending, sessions, pixEvents, saves, overrides };
}

/** vendas confirmadas com valor. A tabela é da telemetria: se ela não existe, nenhuma. Outra falha sobe: número errado calado, não. */
export async function loadConfirmedSales(sql: CrmSql): Promise<ConfirmedSale[]> {
  try {
    // ck = hash da cobrança; DISTINCT protege de evento repetido
    const r = await sql`SELECT DISTINCT ON (data->>'ck') data->>'ck' AS ck, data->>'method' AS method, (data->>'cents')::int AS cents, created_at FROM events
        WHERE type = 'purchase_done' AND data->>'product' = 'vitalicia' AND data->>'cents' ~ '^[0-9]{1,8}$'
        ORDER BY data->>'ck', created_at`;
    return r.map((v) => ({ ck: String(v.ck), day: spDay(toIso(v.created_at) ?? 0), method: publicMethod(text(v.method)), cents: Number(v.cents) }));
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') return [];
    throw e;
  }
}

export async function loadErasedSales(sql: CrmSql): Promise<ErasedSale[]> {
  const r = await sql`SELECT ck, day::text AS day, method, cents FROM rtm_erased_sales`;
  return r.map((v) => ({ ck: String(v.ck), day: text(v.day), method: String(v.method), cents: v.cents === null ? null : Number(v.cents) }));
}

export async function loadOrderTotals(sql: CrmSql): Promise<OrderTotal[]> {
  const r = await sql`SELECT COALESCE(method, 'pix') AS method, CASE WHEN tier LIKE 'pass-%' THEN 'passe' ELSE 'coins' END AS product,
      count(*)::int AS orders, COALESCE(sum(cents), 0)::bigint AS cents
    FROM rtm_coin_orders WHERE status IN ('paid','claimed') AND cents > 0 GROUP BY 1, 2`;
  return r.map((o) => ({ method: String(o.method), product: o.product === 'passe' ? 'passe' : 'coins', orders: Number(o.orders), cents: Number(o.cents) }));
}

export async function loadOrders(sql: CrmSql): Promise<Order[]> {
  const r = await sql`SELECT o.correlation_id, o.email, COALESCE(a.nick, w.nick) AS nick,
      a.email IS NOT NULL OR w.email IS NOT NULL OR p.email IS NOT NULL AS known,
      o.tier, o.coins, o.cents, COALESCE(o.method, 'pix') AS method, o.status, o.created_at, o.paid_at, o.claimed_at
    FROM rtm_coin_orders o LEFT JOIN rtm_accounts a ON a.email = o.email
      LEFT JOIN rtm_pending_signups w ON w.email = o.email LEFT JOIN rtm_paid_emails p ON p.email = o.email`;
  return r.map((o) => ({
    id: String(o.correlation_id), email: String(o.email), nick: text(o.nick), known: Boolean(o.known),
    tier: String(o.tier), coins: Number(o.coins), cents: Number(o.cents), method: String(o.method), status: String(o.status),
    createdAt: toIso(o.created_at), paidAt: toIso(o.paid_at), claimedAt: toIso(o.claimed_at),
  }));
}

// ------------------------------------------------------------------ ações

export type ActionResult = { ok: true; [k: string]: unknown } | { ok: false; status: 400 | 404 | 409; error: string };
const fail = (status: 400 | 404 | 409, error: string): ActionResult => ({ ok: false, status, error });

/** concede Premium. Quem já é Premium não muda (não vira cortesia nem perde o método). */
export async function grantPremium(sql: CrmSql, email: string, actor: string, method?: PaymentMethod): Promise<ActionResult> {
  const evidence = paidMethodEvidence(sql, email);
  await sql.transaction([
    // cortesia = sem registro de pagamento e sem prova (ou voltando de uma revogação)
    sql`INSERT INTO rtm_access_overrides (email, courtesy_at, actor)
        SELECT ${email}, now(), ${actor}
        WHERE ${!method || method === 'admin'}::boolean
          AND NOT EXISTS (SELECT 1 FROM rtm_paid_emails WHERE email=${email})
          AND NOT EXISTS (SELECT 1 FROM rtm_accounts WHERE email=${email} AND (paid OR payment_method IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM rtm_access_overrides WHERE email=${email} AND revoked_at IS NOT NULL))
          AND (${evidence} IS NULL OR EXISTS (SELECT 1 FROM rtm_access_overrides WHERE email=${email} AND revoked_at IS NOT NULL))
        ON CONFLICT (email) DO UPDATE SET courtesy_at=now(), actor=EXCLUDED.actor, updated_at=now()`,
    sql`INSERT INTO rtm_paid_emails (email) VALUES (${email}) ON CONFLICT DO NOTHING`,
    // cadastro pendente vira conta; o UPDATE abaixo ativa. A senha do pendente não
    // vem junto (nada prova que é de quem recebeu a cortesia): a pessoa define a
    // dela pela recuperação ou pelo suporte, e as sessões do pendente se encerram.
    raiseSessionFloorIfPending(sql, email, false),
    sql`INSERT INTO rtm_accounts (email, nick, pass_hash, paid, stripe_ref)
        SELECT email, nick, ${unknownCredential()}, false, ${accountReference(email)} FROM rtm_pending_signups WHERE email=${email}
        ON CONFLICT (email) DO NOTHING`,
    sql`UPDATE rtm_accounts SET paid=true, payment_method=CASE
          WHEN ${method ?? null}::text IS NOT NULL THEN ${method ?? null}::text
          WHEN paid THEN payment_method
          WHEN EXISTS (SELECT 1 FROM rtm_access_overrides WHERE email=${email} AND revoked_at IS NOT NULL) THEN 'admin'
          ELSE COALESCE(${evidence}, payment_method, 'admin') END
        WHERE email=${email}`,
    sql`DELETE FROM rtm_pending_signups WHERE email=${email}`,
    sql`UPDATE rtm_access_overrides SET revoked_at=NULL, actor=${actor}, updated_at=now() WHERE email=${email} AND revoked_at IS NOT NULL`,
  ]);
  const account = await sql`SELECT 1 FROM rtm_accounts WHERE email=${email}`;
  return { ok: true, email, applied: account.length > 0 }; // applied=false: falta a pessoa criar a conta
}

/** revoga Premium. Fica registrado, senão o login seguinte acharia o pagamento
 *  antigo no Stripe e devolveria o acesso. O cadastro pendente é mantido: sem
 *  ele, um Pix pago depois não teria conta pra ativar. */
export async function revokePremium(sql: CrmSql, email: string, actor: string): Promise<ActionResult> {
  const adminError = 'Esta conta é admin. Tire o cargo de admin antes de revogar o Premium.';
  const known = await sql`SELECT email, is_admin AS admin_role FROM rtm_accounts WHERE email=${email}`;
  if (known[0]?.admin_role) return fail(409, adminError);
  const [, , emails, accounts] = await sql.transaction([
    // mesma trava do cargo de admin: ninguém é promovido no meio da revogação
    sql`SELECT pg_advisory_xact_lock(hashtext('rtm_admin_role'))`,
    sql`INSERT INTO rtm_access_overrides (email, revoked_at, actor)
        SELECT ${email}, now(), ${actor} WHERE NOT EXISTS (SELECT 1 FROM rtm_accounts WHERE email=${email} AND is_admin)
        ON CONFLICT (email) DO UPDATE SET revoked_at=now(), courtesy_at=NULL, actor=EXCLUDED.actor, updated_at=now()`,
    sql`DELETE FROM rtm_paid_emails WHERE email=${email} AND NOT EXISTS (SELECT 1 FROM rtm_accounts WHERE email=${email} AND is_admin) RETURNING email`,
    // perde o selo; o founder_no fica aposentado (ninguém herda o número nem
    // anda uma posição na fila — O0-42)
    sql`UPDATE rtm_accounts SET paid=false, is_founder=false WHERE email=${email} AND NOT COALESCE(is_admin, false) RETURNING email`,
  ]);
  if (known.length && !accounts.length) {
    const now = await sql`SELECT email, is_admin AS admin_role FROM rtm_accounts WHERE email=${email}`;
    if (now[0]?.admin_role) return fail(409, adminError);
  }
  return { ok: true, email, applied: accounts.length > 0 || emails.length > 0 };
}

/** dá ou tira o cargo. Nunca deixa o sistema sem admin que consiga entrar (o login recusa conta grátis). */
export async function setAdmin(sql: CrmSql, email: string, value: boolean): Promise<ActionResult> {
  const lock = sql`SELECT pg_advisory_xact_lock(hashtext('rtm_admin_role'))`; // dois admins se rebaixando ao mesmo tempo
  const [, rows] = value
    ? await sql.transaction([lock, sql`UPDATE rtm_accounts SET is_admin=true WHERE email=${email} AND paid RETURNING email`])
    : await sql.transaction([lock, sql`UPDATE rtm_accounts SET is_admin=false WHERE email=${email}
        AND (NOT COALESCE(is_admin, false) OR EXISTS (SELECT 1 FROM rtm_accounts o WHERE o.is_admin AND o.paid AND o.email <> ${email})) RETURNING email`]);
  if (rows.length) return { ok: true, email, isAdmin: value };
  const known = await sql`SELECT email FROM rtm_accounts WHERE email=${email}`;
  if (!known.length) return fail(404, 'Conta não encontrada.');
  return value
    ? fail(409, 'Só conta Premium pode ser admin (o login recusa conta grátis). Conceda o Premium antes.')
    : fail(409, 'Este é o último admin. Promova outra conta antes de tirar o cargo.');
}

/** dá ou tira o selo de Fundador. O número dado é da conta pra sempre. */
export async function setFounder(sql: CrmSql, email: string, value: boolean, actor: string): Promise<ActionResult> {
  const known = await sql`SELECT email, paid FROM rtm_accounts WHERE email=${email}`;
  if (!known.length) return fail(404, 'Conta não encontrada.');
  if (!value) {
    await sql.transaction([
      sql`INSERT INTO rtm_access_overrides (email, founder_removed_at, actor) VALUES (${email}, now(), ${actor})
          ON CONFLICT (email) DO UPDATE SET founder_removed_at=now(), actor=EXCLUDED.actor, updated_at=now()`,
      sql`UPDATE rtm_accounts SET is_founder=false WHERE email=${email}`,
    ]);
    return { ok: true, email, isFounder: false };
  }
  if (!known[0].paid) return fail(409, 'Só conta Premium pode ser Fundador.');
  const [, rows] = await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext('rtm_founder_no'))`, // a mesma trava do assignFounderNumbers
    sql`WITH top AS (SELECT COALESCE(MAX(founder_no), 0) AS n FROM rtm_accounts)
        UPDATE rtm_accounts a SET is_founder=true, founder_no=COALESCE(a.founder_no, top.n + 1) FROM top
        WHERE a.email=${email} AND a.paid RETURNING a.founder_no`,
  ]);
  if (!rows.length) return fail(409, 'Só conta Premium pode ser Fundador.');
  await sql`UPDATE rtm_access_overrides SET founder_removed_at=NULL, actor=${actor}, updated_at=now() WHERE email=${email}`;
  return { ok: true, email, isFounder: true, founderNo: Number(rows[0].founder_no) };
}

export async function setPaymentMethod(sql: CrmSql, email: string, method: PaymentMethod): Promise<ActionResult> {
  const r = await sql`UPDATE rtm_accounts SET payment_method=${method} WHERE email=${email} AND paid RETURNING email`;
  if (r.length) return { ok: true, email, paymentMethod: method };
  const known = await sql`SELECT email FROM rtm_accounts WHERE email=${email}`;
  return known.length ? fail(409, 'Conta grátis não tem método de pagamento.') : fail(404, 'Conta não encontrada.');
}

/** aplica o plano. A condição se repete no WHERE: o que mudou desde o plano fica como está. */
export async function applyRepairs(sql: CrmSql, plan: { op: RepairOp; emails: string[] }[]): Promise<{ op: RepairOp; emails: string[] }[]> {
  const query = (op: RepairOp, emails: string[]) => {
    switch (op) {
      // data da venda = criação da conta; now() inventaria um pico de vendas hoje
      case 'registrar_pagos': return sql`INSERT INTO rtm_paid_emails (email, created_at)
        SELECT email, created_at FROM rtm_accounts WHERE paid AND email = ANY(${emails}::text[]) ON CONFLICT DO NOTHING RETURNING email`;
      case 'ativar_premium': return sql`UPDATE rtm_accounts a SET paid=true, payment_method=COALESCE(a.payment_method, ${paidMethodEvidence(sql, sql.unsafe('a.email'))})
        WHERE a.email = ANY(${emails}::text[]) AND NOT COALESCE(a.paid, false) AND EXISTS (SELECT 1 FROM rtm_paid_emails p WHERE p.email = a.email) RETURNING a.email`;
      case 'promover_pendentes': return sql`WITH moved AS (
          DELETE FROM rtm_pending_signups s USING rtm_paid_emails p WHERE p.email = s.email AND s.email = ANY(${emails}::text[])
            AND NOT EXISTS (SELECT 1 FROM rtm_accounts a WHERE a.email = s.email) RETURNING s.email, s.nick, s.pass_hash, s.created_at)
        INSERT INTO rtm_accounts (email, nick, pass_hash, paid, created_at, payment_method)
        SELECT m.email, m.nick, m.pass_hash, true, m.created_at, ${paidMethodEvidence(sql, sql.unsafe('m.email'))} FROM moved m RETURNING email`;
      case 'limpar_pendentes': return sql`DELETE FROM rtm_pending_signups s USING rtm_accounts a
        WHERE a.email = s.email AND a.paid AND s.email = ANY(${emails}::text[]) RETURNING s.email`;
      case 'inferir_metodo': return sql`WITH e AS (SELECT a.email, ${paidMethodEvidence(sql, sql.unsafe('a.email'))} AS method FROM rtm_accounts a WHERE a.email = ANY(${emails}::text[]))
        UPDATE rtm_accounts a SET payment_method=e.method FROM e WHERE a.email = e.email AND a.paid AND a.payment_method IS NULL AND e.method IS NOT NULL RETURNING a.email`;
      case 'marcar_legacy': return sql`UPDATE rtm_accounts a SET payment_method='legacy'
        WHERE a.email = ANY(${emails}::text[]) AND a.paid AND a.payment_method IS NULL AND ${paidMethodEvidence(sql, sql.unsafe('a.email'))} IS NULL RETURNING a.email`;
      case 'corrigir_fundador': return sql`UPDATE rtm_accounts SET is_founder=false
        WHERE email = ANY(${emails}::text[]) AND is_founder AND NOT COALESCE(paid, false) RETURNING email`;
    }
  };
  const todo = plan.filter((p) => p.emails.length);
  if (!todo.length) return [];
  const results = await sql.transaction(todo.map((p) => query(p.op, p.emails))); // tudo ou nada
  return todo.map((p, i) => ({ op: p.op, emails: results[i].map((r) => String(r.email)) }));
}
