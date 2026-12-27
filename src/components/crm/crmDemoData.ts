import type { live } from './api';
import type {
  AccountsKpis,
  AdminAccount,
  AccountFilter,
  Order,
  OrderFilter,
  RepairOp,
} from '../../state/adminAccounts';
import type { BetaRequest } from '../../state/beta';
const ago = (days: number) =>
  new Date(Date.now() - 86400000 * days).toISOString();
const people: AdminAccount[] = Array.from({ length: 1112 }, (_, i) => {
  const nick =
    ['Vortex', 'Nebula', 'Kaito', 'Mira', 'Pixel', 'Raptor', 'Echo', 'Tundra'][
      i % 8
    ] +
    (Math.floor(i / 8) + 10);
  const paid = i < 594,
    missing = i < 214,
    method =
      !paid || missing ? null : i < 454 ? 'pix' : i < 584 ? 'stripe' : 'admin';
  return {
    nick: i >= 581 && i < 598 ? null : nick,
    email: nick.toLowerCase() + '@exemplo.gg',
    kind: i < 598 ? 'conta' : i < 608 ? 'pago_sem_conta' : 'pendente',
    paid,
    isFounder: i < 500,
    founderNo: i < 500 ? 500 - i : null,
    isAdmin: i === 2,
    created_at: i < 598 ? ago(i / 5) : null,
    paidAt: i < 594 || (i >= 598 && i < 608) ? ago(i / 5) : null,
    pendingAt: i >= 608 ? ago(i / 12) : null,
    hasRef: i === 0 || method === 'stripe',
    paymentMethod: method,
    method: missing ? 'desconhecido' : method,
    evidence: i === 0 ? 'stripe' : method,
    needsPassword: false,
    savesCount: paid ? 1 : 0,
    lastSaveAt: paid ? ago(i / 8) : null,
    lastActiveAt: paid ? ago(i / 8) : null,
    streak: { current: 1, best: 5, lastDay: null },
    revokedAt: null,
    issues: missing
      ? [{ code: 'sem_metodo', severity: 'aviso' }]
      : i >= 598 && i < 608
        ? [{ code: 'pago_sem_conta', severity: 'erro' }]
        : [],
  };
});
const tests: Record<AccountFilter, (a: AdminAccount) => boolean> = {
  todos: (a) => a.kind === 'conta',
  premium: (a) => a.paid,
  gratuito: (a) => a.kind === 'conta' && !a.paid,
  fundador: (a) => a.isFounder,
  pos_lancamento: (a) => a.paid && !!a.paidAt && a.paidAt >= '2026-12-27T14:08:35.000Z',
  admin: (a) => a.isAdmin,
  pendente: (a) => a.kind === 'pendente',
  sem_conta: (a) => a.kind === 'pago_sem_conta',
  sem_nick: (a) => !a.nick,
  sem_metodo: (a) => a.method === 'desconhecido',
  inconsistente: (a) => a.issues.some((i) => i.severity === 'erro'),
};
const byMethod = [
  { method: 'pix', n: 240 },
  { method: 'stripe', n: 130 },
  { method: 'admin', n: 10 },
  { method: 'desconhecido', n: 224 },
];
const days = Array.from({ length: 60 }, (_, i) => ({
  day: ago(59 - i).slice(0, 10),
  vitPix: 2 + ((i * 7) % 5),
  vitStripe: (i * 5) % 3,
  vitOther: 0,
  vitAdmin: i % 9 === 4 ? 1 : 0,
  vitCents: (2 + ((i * 7) % 5) + ((i * 5) % 3)) * 2990,
  vitStripeCents: ((i * 5) % 3) * 2990,
  vitEstCents: 0,
  orders: 3,
  ordPixCents: 1500,
  ordStripeCents: 2000,
  coinsCents: 500 * (i % 6),
  passeCents: 3500 - 500 * (i % 6),
  visitors: 120 + i + ((i * 37) % 50),
}));
const kpis: AccountsKpis = {
  totalContas: 598,
  premiumAtivos: 594,
  gratuitas: 4,
  fundadores: 500,
  vagasFundadorUsadas: 500,
  limiteFundador: 500,
  posLancamento: { compras: 12, cents: 42000 },
  admins: 1,
  pendentes: 504,
  pagosSemConta: 10,
  semNick: 17,
  semMetodo: 214,
  inconsistentes: 10,
  ativos7d: 56,
  ativos30d: 240,
  pagantes: 594,
  cortesias: 10,
  conversaoPct: 53.9,
  porMetodo: byMethod,
  receita: {
    precoCents: 2990,
    confirmadaCents: 1106300,
    confirmadaVendas: 370,
    estimadaCents: 669760,
    estimadaVendas: 224,
    contasCents: 1776060,
    coinsCents: 135000,
    passeCents: 180000,
    pedidosCoins: 135,
    pedidosPasse: 90,
    totalCents: 2091060,
  },
};
const packs: [tier: string, coins: number, cents: number][] = [
  ['p10', 30000, 1000],
  ['p15', 50000, 1500],
  ['p30', 120000, 3000],
  ['pass-s2', 0, 3000],
];
const orders: Order[] = Array.from({ length: 96 }, (_, i) => {
  const [tier, coins, cents] = packs[i % 4],
    a = people[i * 3],
    status =
      i % 24 === 7
        ? 'duplicate'
        : i % 48 === 9
          ? 'value_mismatch'
          : i % 5 === 1
            ? 'pending'
            : i % 9 === 2
              ? 'paid'
              : 'claimed';
  return {
    id: 'ultcoins:' + tier + ':demo' + i,
    email: a.email,
    nick: a.nick,
    known: i !== 12,
    tier,
    coins,
    cents,
    method: i % 7 === 3 ? 'stripe' : 'pix',
    status,
    createdAt: ago(i / 2 + 0.01),
    paidAt: status === 'pending' ? null : ago(i / 2),
    claimedAt: status === 'claimed' ? ago(i / 2 - 0.01) : null,
  };
});
const inFilter: Record<OrderFilter, (o: Order) => boolean> = {
  todos: () => true,
  resolver: (o) => ['duplicate', 'value_mismatch'].includes(o.status),
  resgatar: (o) => o.status === 'paid',
  entregue: (o) => o.status === 'claimed',
  nao_pago: (o) => o.status === 'pending',
};
const beta: BetaRequest[] = people
  .slice(4, 20)
  .map((a, i) => ({
    nick: a.nick!,
    status: i < 6 ? 'pending' : i < 12 ? 'approved' : 'rejected',
    created_at: ago(i),
    updated_at: ago(i),
  }));
const repairs = (a: AdminAccount): RepairOp[] =>
  tests.sem_metodo(a) ? [a.evidence ? 'inferir_metodo' : 'marcar_legacy'] : [];
const readOnly = async () => ({
  ok: false,
  error: 'Demonstração · alterações administrativas desativadas.',
});
/** Cada atualização depois da primeira traz uma venda, para ver o painel se mexer. */
let asked = 0;
function sell() {
  if (!asked++) return;
  const buyer = people[593 + asked],
    today = days[days.length - 1];
  if (!buyer || asked > 5) return;
  const now = new Date().toISOString();
  Object.assign(buyer, { paid: true, paidAt: now, method: 'pix', paymentMethod: 'pix' });
  today.vitPix++;
  today.vitCents += 3500;
  kpis.posLancamento = {
    compras: kpis.posLancamento.compras + 1,
    cents: kpis.posLancamento.cents + 3500,
  };
}
export const demoApi: typeof live = {
  password: () => '',
  grantAccess: readOnly,
  revokeAccess: readOnly,
  setAccountNick: readOnly,
  setUserPassword: readOnly,
  setAccountFounder: readOnly,
  setAccountAdmin: readOnly,
  setAccountMethod: readOnly,
  async listAccounts(
    _,
    {
      query = '',
      sort = 'created_at',
      dir,
      filter = 'todos',
      page = 1,
      pageSize = 20,
    } = {},
  ) {
    if (pageSize === 12 && filter === 'todos') sell();
    const matches = people.filter((a) =>
      (a.email + ' ' + a.nick).toLowerCase().includes(query.toLowerCase()),
    );
    const facets = Object.fromEntries(
      Object.entries(tests).map(([k, test]) => [
        k,
        matches.filter(test).length,
      ]),
    ) as Record<AccountFilter, number>;
    const val = (a: AdminAccount) =>
      String(
        {
          created_at: a.created_at || a.pendingAt || a.paidAt,
          email: a.email,
          nick: a.nick,
          last_active: a.lastActiveAt,
          status: a.paid,
          founder_no: a.founderNo,
        }[sort] ?? '',
      );
    const rows = matches
      .filter(tests[filter])
      .sort(
        (a, b) =>
          val(a).localeCompare(val(b), 'pt', { numeric: true }) *
          (dir === 'asc' ? 1 : -1),
      );
    return {
      accounts: rows.slice((page - 1) * pageSize, page * pageSize),
      facets,
      page: {
        page,
        pageSize,
        pages: Math.ceil(rows.length / pageSize),
        total: rows.length,
      },
      total: 598,
      paidTotal: 594,
      orphanPaid: [],
      trend: days
        .slice(-30)
        .map((d, i) => ({
          day: d.day,
          signups: 5 + ((i * 7) % 11),
          sales: d.vitPix + d.vitStripe,
        })),
      kpis: { ...kpis },
    };
  },
  async getAccountDetails(_, email) {
    const a = people.find((p) => p.email === email)!;
    return {
      account: { ...a, stripeRef: a.hasRef ? 'cs_demo_0042' : null },
      saves: a.paid
        ? [
            {
              slot: 'Carreira 01',
              updatedAt: a.lastSaveAt,
              bytes: 84201,
              deleted: false,
            },
          ]
        : [],
      paymentSessions: a.hasRef
        ? [{ sessionId: 'cs_demo_0042', createdAt: a.paidAt }]
        : [],
      orders: a.paid
        ? [
            {
              tier: 'p10',
              coins: 1000,
              cents: 1000,
              method: 'pix',
              status: 'paid',
              at: ago(1),
            },
          ]
        : [],
      repairs: repairs(a),
    };
  },
  async lookupStripe(_, e) {
    return {
      found: !!people.find((a) => a.email === e)?.hasRef,
      sessionId: 'cs_demo_0042',
      paymentStatus: 'paid',
      amount: 2990,
      currency: 'BRL',
    };
  },
  async repairAccounts(_, { ops = [], email, apply } = {}) {
    if (apply) return readOnly();
    return {
      ok: true,
      plan: ops.map((op) => {
        const emails = people
          .filter(
            (a) => (!email || a.email === email) && repairs(a).includes(op),
          )
          .map((a) => a.email);
        return { op, count: emails.length, emails };
      }),
    };
  },
  async listRequests() {
    return beta;
  },
  async decideAccess(_, nick, d) {
    beta.find((r) => r.nick === nick)!.status =
      d === 'approve' ? 'approved' : 'rejected';
    return true;
  },
  async getRevenue() {
    return {
      days,
      vitPriceCents: 2990,
      visitorsAvailable: true,
      allTime: {
        totalCents: 2091060,
        vitByMethod: byMethod.map((m) => ({
          ...m,
          cents: m.method === 'admin' ? 0 : m.n * 2990,
        })),
        orders: [
          { method: 'pix', product: 'coins', orders: 135, cents: 135000 },
          { method: 'stripe', product: 'passe', orders: 90, cents: 180000 },
        ],
      },
      career: {
        weeks: 26,
        people: [
          { far: 0, free: 210, paid: 14 },
          { far: 4, free: 120, paid: 18 },
          { far: 10, free: 74, paid: 21 },
          { far: 26, free: 31, paid: 9 },
          { far: 27, free: 12, paid: 26 },
        ],
      },
      funnel: {
        available: true,
        days: [
          ['v3-hub', 1180, 164],
          ['v3-campanha', 320, 58],
          ['v3-campeonatos', 510, 131],
          ['v3-online', 160, 26],
        ].flatMap(([src, views, opens]) =>
          days.slice(-28).flatMap(({ day }, i) =>
            [
              { type: 'paywall_view', n: Number(views) },
              { type: 'checkout_open', n: Number(opens) },
            ].map((e) => ({
              type: e.type,
              src: String(src),
              day,
              n: Math.round((e.n * (20 + i)) / 938),
            })),
          ),
        ),
        ab: (
          [
            ['landing-pricing', 'A', 604, 3, 21],
            ['landing-pricing', 'B', 588, 14, 26],
            ['home-rtp', 'A', 551, 0, 4],
            ['home-rtp', 'B', 562, 6, 7],
          ] as const
        ).flatMap(([src, variant, views, opens, signups]) => [
          { type: 'paywall_view', src, variant, n: views },
          { type: 'checkout_open', src, variant, n: opens },
          { type: 'signup_done', src, variant, n: signups },
        ]),
      },
    };
  },
  async listOrders(
    _,
    { query = '', filter = 'todos', page = 1, pageSize = 20 } = {},
  ) {
    const found = orders.filter((o) =>
        [o.email, o.nick, o.id].join(' ').includes(query.toLowerCase()),
      ),
      rows = found.filter(inFilter[filter]);
    return {
      orders: rows.slice((page - 1) * pageSize, page * pageSize),
      facets: Object.fromEntries(
        Object.entries(inFilter).map(([k, test]) => [
          k,
          found.filter(test).length,
        ]),
      ) as Record<OrderFilter, number>,
      page: {
        page,
        pageSize,
        pages: Math.max(1, Math.ceil(rows.length / pageSize)),
        total: rows.length,
      },
    };
  },
  async getFinance() {
    const paid = orders.filter((o) => ['paid', 'claimed'].includes(o.status)),
      total = (rows: Order[]) => ({
        orders: rows.length,
        coins: rows.reduce((n, o) => n + o.coins, 0),
        cents: rows.reduce((n, o) => n + o.cents, 0),
      }),
      all = total(paid);
    return {
      kpis,
      lifetime: {
        paid: 594,
        founders: 500,
        total: 598,
        revenueCents: 1776060,
        byMethod,
      },
      coins: {
        paidOrders: all.orders,
        coinsSold: all.coins,
        revenueCents: all.cents,
        pendingOrders: orders.filter(inFilter.nao_pago).length,
        buyers: new Set(paid.map((o) => o.email)).size,
        byMethod: ['pix', 'stripe'].map((method) => ({
          method,
          ...total(paid.filter((o) => o.method === method)),
        })),
        byTier: packs.map(([tier]) => ({
          tier,
          ...total(paid.filter((o) => o.tier === tier)),
        })),
        recent: [],
        trend: days.slice(-30).map(({ day }) => {
          const { orders, cents } = total(
            paid.filter((o) => o.paidAt?.startsWith(day)),
          );
          return { day, orders, cents };
        }),
        attention: orders
          .filter(inFilter.resolver)
          .map((o) => ({ ...o, at: o.paidAt! })),
      },
    };
  },
  async getReferrals() {
    return {
      off: false,
      reviewAt: 5,
      codes: [
        { code: 'a-7k2m9q', email: 'exemplo1@teste.com', invited: 9, paid: 6, gifts: 1, rewardedAt: null, reviewAt: '2026-12-20T12:00:00Z' },
        { code: 'a-3hx8vn', email: 'exemplo2@teste.com', invited: 3, paid: 2, gifts: 0, rewardedAt: '2026-12-18T12:00:00Z', reviewAt: null },
      ],
    };
  },
  async getRankingIntegrity() {
    return {
      byStatus: [],
      matches: { total: 820, conflicts: 0, total7: 98, conflicts7: 0 },
      stalePending: 2,
      conflicts: [],
      offenders: [],
    };
  },
};
