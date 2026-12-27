// CRM de contas (server/admin-crm.ts): busca, filtros, paginação, KPIs, receita,
// integridade e plano de reparo (puros), e a rota api/admin-accounts.ts contra um
// Neon falso (contrato, validação e as travas que vão no SQL).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import adminAccounts from '../api/admin-accounts.js';
import adminLogin from '../api/admin-login.js';
import beta from '../api/beta.js';
import { requestAccess } from '../src/state/beta.js';
import { adminSessionAlive } from '../src/state/adminSession.js';
import {
  buildPeople, buildTrend, computeKpis, CRM_FILTERS, FILTER_TESTS, isoDay, lifetimeSales, listOrders, listPeople, matchesSearch, parseListQuery, planRepairs, LAUNCH_AT, salesAfterLaunch,
  ORDER_FILTERS, salesByMethod, spDay, toIso, type ConfirmedSale, type CrmSnapshot, type Order, type OrderTotal, type Person,
} from './admin-crm.js';
import { signAdminSession } from './auth.js';
import { FakeNeonHttp, rateLimitRoute, type Row, type SeenQuery } from './neon-fetch.mock.js';
import { checkoutKey } from './purchase-event.js';
import { __resetRateLimitForTests } from './rate-limit.js';

process.env.APP_SECRET = 'test-secret';
process.env.ADMIN_PASSWORD = 'senha-mestra-forte';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
delete process.env.PIX_PRICE_CENTS; // preço padrão: 2000

const NOW = Date.parse('2026-12-22T15:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000);
const acc = (email: string, extra: Row = {}): Row => ({ email, nick: email.split('@')[0], paid: true, is_founder: false, founder_no: null, is_admin: false, created_at: ago(60), payment_method: 'pix', needs_password: false, ...extra });
const snap = (s: Partial<CrmSnapshot> = {}): CrmSnapshot => ({ accounts: [], paidEmails: [], pending: [], sessions: [], pixEvents: [], saves: [], overrides: [], ...s });
/** contas pagas com o registro em rtm_paid_emails, como deve ser */
const synced = (accounts: Row[], rest: Partial<CrmSnapshot> = {}) => snap({ ...rest, accounts, paidEmails: [...accounts.filter((a) => a.paid).map((a) => ({ email: a.email, created_at: a.created_at })), ...(rest.paidEmails ?? [])] });
const people = (s: CrmSnapshot) => buildPeople(s, NOW);
const emails = (l: Person[]) => l.map((p) => p.email);
const codes = (p: Person | undefined) => (p?.issues ?? []).map((i) => i.code);

// ── lista ───────────────────────────────────────────────────────────────────
test('filtro "gratuito" acha as contas grátis mesmo com centenas de pagas na frente', () => {
  const all = people(synced([
    ...Array.from({ length: 594 }, (_, i) => acc(`p${i}@x.com`)),
    ...Array.from({ length: 4 }, (_, i) => acc(`g${i}@x.com`, { paid: false, payment_method: null })),
  ]));
  const r = listPeople(all, parseListQuery({ filter: 'gratuito', page: 1 }));
  assert.equal(r.total, 4);
  assert.deepEqual(emails(r.rows).sort(), ['g0@x.com', 'g1@x.com', 'g2@x.com', 'g3@x.com']);
  assert.equal(r.facets.todos, 598);
  assert.equal(listPeople(all, parseListQuery({ filter: 'free' })).total, 4, 'nome antigo do filtro');
});

test('cada filtro devolve só quem cabe nele', () => {
  const all = people(synced([
    acc('fund@x.com', { is_founder: true, founder_no: 1 }),
    acc('chefe@x.com', { is_admin: true }),
    acc('semnick@x.com', { nick: '  ' }),
    acc('semmetodo@x.com', { payment_method: null }),
    acc('gratis@x.com', { paid: false, payment_method: null }),
  ], { paidEmails: [{ email: 'orfao@x.com', created_at: ago(3) }], pending: [{ email: 'pend@x.com', nick: 'Pend', created_at: ago(1) }] }));
  const of = (filter: string) => emails(listPeople(all, parseListQuery({ filter, sort: 'email', page: 1 })).rows);
  assert.deepEqual(of('fundador'), ['fund@x.com']);
  assert.deepEqual(of('admin'), ['chefe@x.com']);
  assert.deepEqual(of('sem_nick'), ['semnick@x.com']);
  assert.deepEqual(of('sem_metodo'), ['orfao@x.com', 'semmetodo@x.com']);
  assert.deepEqual(of('gratuito'), ['gratis@x.com']);
  assert.deepEqual(of('pendente'), ['pend@x.com']);
  assert.deepEqual(of('sem_conta'), ['orfao@x.com']);
  assert.deepEqual(of('inconsistente'), ['orfao@x.com']); // sem método é aviso, não erro
  assert.equal(of('premium').length, 4);
  assert.equal(of('todos').length, 5);
  assert.equal(of('nao-existe').length, 5, 'filtro desconhecido = todos');
});

test('"Sem método" é o mesmo número na lista, nos métodos de pagamento e na receita', () => {
  const all = people(synced([
    acc('gravado@x.com'),
    acc('provado@x.com', { payment_method: null }),
    acc('nada@x.com', { payment_method: null }),
    acc('legado@x.com', { payment_method: 'legacy' }),
    acc('gratis@x.com', { paid: false, payment_method: null }),
  ], { sessions: [{ email: 'provado@x.com', last_at: ago(60) }], paidEmails: [{ email: 'orfao@x.com', created_at: ago(3) }] }));
  const r = listPeople(all, parseListQuery({ filter: 'sem_metodo', sort: 'email', page: 1 }));
  assert.deepEqual(emails(r.rows), ['legado@x.com', 'nada@x.com', 'orfao@x.com']);
  assert.equal(computeKpis(all, 2000).porMetodo.find((m) => m.method === 'desconhecido')?.n, r.facets.sem_metodo);
  assert.equal(salesByMethod(lifetimeSales(all, 2000)).find((m) => m.method === 'desconhecido')?.n, r.facets.sem_metodo);
  // quem tem a cobrança mas não o método gravado sai do filtro e continua no reparo
  assert.deepEqual(planRepairs(all, ['inferir_metodo'])[0].emails, ['provado@x.com']);
});

test('busca: nick sem acento/maiúscula, "_" e "%" literais, "#N" = Fundador', () => {
  const all = people(synced([acc('a_b@x.com', { nick: 'João' }), acc('axb@x.com', { nick: 'Zé', is_founder: true, founder_no: 12 })]));
  const find = (q: string) => emails(all.filter((p) => matchesSearch(p, q)));
  assert.deepEqual(find('joao'), ['a_b@x.com']);
  assert.deepEqual(find('A_B'), ['a_b@x.com']);
  assert.deepEqual(find('%'), []);
  assert.deepEqual(find('#012'), ['axb@x.com']);
  assert.equal(find('  ').length, 2);
});

test('paginação: percorrer tudo não repete nem perde ninguém, mesmo com datas iguais', () => {
  const same = ago(5);
  const all = people(synced(Array.from({ length: 123 }, (_, i) => acc(`u${i}@x.com`, { created_at: same }))));
  const seen: string[] = [];
  for (let page = 1; page <= 3; page++) {
    const r = listPeople(all, parseListQuery({ page, pageSize: 50 }));
    assert.equal(r.pages, 3);
    seen.push(...emails(r.rows));
  }
  assert.equal(seen.length, 123);
  assert.equal(new Set(seen).size, 123);
  const last = listPeople(all, parseListQuery({ page: 99, pageSize: 50 }));
  assert.equal(last.page, 3, 'página que não existe cai na última');
  assert.equal(last.rows.length, 23);
  const empty = listPeople(all, parseListQuery({ page: 1, query: 'ninguem' }));
  assert.deepEqual([empty.total, empty.pages, empty.page], [0, 1, 1]);
});

test('parseListQuery: entrada torta vira padrão seguro', () => {
  const q = parseListQuery({ page: -3, pageSize: 1e9, sort: 'pass_hash; DROP', dir: 'x', filter: null });
  assert.deepEqual([q.page, q.pageSize, q.sort, q.dir, q.filter], [1, 200, 'created_at', 'desc', 'todos']);
  assert.equal(parseListQuery({}).pageSize, 200, 'cliente antigo sem página recebe o máximo');
  assert.equal(parseListQuery({ page: 'abc' }).pageSize, 50);
});

test('ordenação: vazios ficam no fim nos dois sentidos', () => {
  const all = people(synced([acc('b@x.com', { founder_no: 2, is_founder: true }), acc('n@x.com'), acc('a@x.com', { founder_no: 1, is_founder: true })]));
  const by = (dir: string) => emails(listPeople(all, parseListQuery({ sort: 'founder_no', dir, page: 1 })).rows);
  assert.deepEqual(by('asc'), ['a@x.com', 'b@x.com', 'n@x.com']);
  assert.deepEqual(by('desc'), ['b@x.com', 'a@x.com', 'n@x.com']);
});

// ── KPIs e receita ──────────────────────────────────────────────────────────
test('KPIs batem com os filtros e a conversão conta quem não pagou', () => {
  const all = people(synced([
    acc('pix@x.com', { is_founder: true, founder_no: 7 }), acc('card@x.com', { payment_method: 'stripe' }),
    acc('amigo@x.com', { payment_method: 'admin', is_admin: true }), acc('gratis@x.com', { paid: false, payment_method: null }),
  ], { paidEmails: [{ email: 'orfao@x.com', created_at: ago(2) }], pending: Array.from({ length: 4 }, (_, i) => ({ email: `pend${i}@x.com`, created_at: ago(1) })) }));
  const k = computeKpis(all, 2000, undefined, undefined, NOW);
  const facets = listPeople(all, parseListQuery({})).facets;
  assert.deepEqual([k.totalContas, k.premiumAtivos, k.gratuitas, k.fundadores, k.admins, k.pendentes, k.pagosSemConta], [4, 3, 1, 1, 1, 4, 1]);
  assert.deepEqual([facets.todos, facets.premium, facets.gratuito, facets.fundador, facets.admin, facets.pendente, facets.sem_conta], [4, 3, 1, 1, 1, 4, 1]);
  assert.equal(k.vagasFundadorUsadas, 7);
  // 3 pagantes (pix, cartão, órfão) de 8 pessoas; a cortesia fica fora dos dois lados
  assert.deepEqual([k.pagantes, k.cortesias, k.conversaoPct], [3, 1, 37.5]);
  assert.equal(k.receita.totalCents, 3 * 2000, 'cortesia não é receita');
});

// cobrança como o webhook grava: a linha de rtm_webhook_events e o purchase_done com o hash dela
const pixOf = (email: string, n = 1) => `rtm-${email}-176640000${n}`;
const paid = (email: string, cents: number, days = 60, n = 1): { event: Row; sale: ConfirmedSale } =>
  ({ event: { correlation_id: pixOf(email, n), created_at: ago(days) }, sale: { ck: checkoutKey(pixOf(email, n)), day: spDay(ago(days).getTime()), method: 'pix', cents } });
const receita = (l: Person[], price: number, sales: ConfirmedSale[], orders: OrderTotal[] = []) => computeKpis(l, price, lifetimeSales(l, price, sales), orders, NOW).receita;

test('pós-lançamento: só quem pagou depois, sem cortesia, com o valor que entrou', () => {
  const at = (min: number) => new Date(Date.parse(LAUNCH_AT) + min * 60_000);
  const sale = (email: string, cents: number): { event: Row; sale: ConfirmedSale } => ({ event: { correlation_id: pixOf(email), created_at: at(5) }, sale: { ck: checkoutKey(pixOf(email)), day: spDay(at(5).getTime()), method: 'pix', cents } });
  const real = sale('valor@x.com', 3000);
  const all = buildPeople(snap({
    accounts: ['antes', 'valor', 'preco', 'amigo'].map((n) => acc(`${n}@x.com`, n === 'amigo' ? { payment_method: 'admin' } : {})),
    paidEmails: [{ email: 'antes@x.com', created_at: at(-1) }, { email: 'valor@x.com', created_at: at(5) }, { email: 'preco@x.com', created_at: at(9) }, { email: 'amigo@x.com', created_at: at(9) }, { email: 'orfao@x.com', created_at: at(20) }],
    pixEvents: [real.event],
  }), Date.parse(LAUNCH_AT) + 86_400_000);
  const day = spDay(LAUNCH_AT), next = spDay(at(1440).getTime());
  assert.deepEqual(salesAfterLaunch(all, 3500, [real.sale]), { compras: 3, cents: 3000 + 2 * 3500 });
  assert.equal(listPeople(all, parseListQuery({})).facets.pos_lancamento, 3, 'o filtro da lista mostra as mesmas pessoas');
  // quem comprou e excluiu a conta: do dia seguinte em diante é certo que foi depois
  const gone = [{ ck: 'a', day, method: 'pix', cents: 3500 }, { ck: 'b', day: next, method: 'pix', cents: null }, { ck: 'c', day: null, method: 'pix', cents: 3500 }];
  assert.deepEqual(salesAfterLaunch([], 3500, [], gone), { compras: 1, cents: 3500 });
});

test('receita: valor real das vendas confirmadas + preço atual só pras antigas', () => {
  const real = [paid('p0@x.com', 2000), paid('p1@x.com', 2000)];
  const all = people(synced(Array.from({ length: 5 }, (_, i) => acc(`p${i}@x.com`)), { pixEvents: real.map((r) => r.event) }));
  assert.deepEqual(receita(all, 3500, real.map((r) => r.sale)), {
    totalCents: 14_500, contasCents: 14_500, coinsCents: 0, passeCents: 0, pedidosCoins: 0, pedidosPasse: 0,
    precoCents: 3500, confirmadaCents: 4000, confirmadaVendas: 2, estimadaCents: 3 * 3500, estimadaVendas: 3,
  });
  assert.equal(computeKpis([], 2000, undefined, undefined, NOW).conversaoPct, 0);
});

test('receita total = contas + coins + passe, cada um com os seus pedidos', () => {
  const r = receita(people(synced([acc('a@x.com'), acc('b@x.com', { payment_method: 'admin' })])), 3000, [], [
    { method: 'pix', product: 'coins', orders: 3, cents: 4000 }, { method: 'stripe', product: 'coins', orders: 1, cents: 1500 }, { method: 'pix', product: 'passe', orders: 2, cents: 6000 },
  ]);
  assert.deepEqual([r.contasCents, r.coinsCents, r.passeCents, r.pedidosCoins, r.pedidosPasse], [3000, 5500, 6000, 4, 2]);
  assert.equal(r.totalCents, r.contasCents + r.coinsCents + r.passeCents);
});

test('receita: quem foi revogado não some com a venda de outra pessoa', () => {
  const gone = paid('saiu@x.com', 2000);
  // saiu@ pagou e perdeu o acesso; velha@ pagou antes de o valor ser gravado
  const all = people(synced([acc('velha@x.com'), acc('saiu@x.com', { paid: false })], { pixEvents: [gone.event] }));
  const r = receita(all, 3000, [gone.sale]);
  assert.deepEqual([r.confirmadaCents, r.estimadaCents, r.totalCents], [2000, 3000, 5000]);
});

test('receita: cortesia que virou pagante, cobrança em dobro e cartão entram uma vez cada', () => {
  const later = paid('amigo@x.com', 2990, 2), twice = [paid('dobro@x.com', 2990, 9, 1), paid('dobro@x.com', 2990, 9, 2)];
  const card: ConfirmedSale = { ck: checkoutKey('cs_live_1'), day: '2026-12-01', method: 'stripe', cents: 2990 };
  const all = people(synced([acc('amigo@x.com'), acc('dobro@x.com'), acc('cartao@x.com', { payment_method: 'stripe' })], {
    pixEvents: [later, ...twice].map((r) => r.event), sessions: [{ email: 'cartao@x.com', last_at: ago(21), ids: ['cs_live_0', 'cs_live_1'] }],
  }));
  const r = receita(all, 5000, [later.sale, ...twice.map((x) => x.sale), card]);
  assert.deepEqual([r.confirmadaVendas, r.confirmadaCents, r.estimadaVendas], [4, 4 * 2990, 0]);
});

test('receita: cobrança sem dono conhecido desconta a estimada do mesmo dia, e só ela', () => {
  const lost = paid('some@x.com', 2000, 60).sale;
  const all = people(synced([acc('hoje@x.com', { created_at: ago(0) }), acc('mesmo-dia@x.com')])); // synced: pagou no dia em que criou a conta
  assert.deepEqual(lifetimeSales(all, 3000, [lost]).map((s) => [s.cents, s.confirmed]), [[2000, true], [3000, false]]);
  assert.equal(lifetimeSales(all, 3000, [{ ...lost, day: '2026-01-01' }]).length, 3);
});

test('receita: por dia e por método somam o mesmo total', () => {
  const real = [paid('a@x.com', 2000, 3), paid('b@x.com', 2990, 1)];
  const all = people(synced([acc('a@x.com'), acc('b@x.com'), acc('c@x.com', { payment_method: null }), acc('d@x.com', { payment_method: 'admin' }), acc('e@x.com', { payment_method: 'stripe' })], { pixEvents: real.map((r) => r.event) }));
  const sales = lifetimeSales(all, 3500, real.map((r) => r.sale));
  const total = computeKpis(all, 3500, sales, undefined, NOW).receita.totalCents;
  assert.equal(total, 2000 + 2990 + 2 * 3500);
  assert.equal(sales.reduce((s, v) => s + v.cents, 0), total);
  assert.deepEqual(salesByMethod(sales), [{ method: 'pix', n: 2, cents: 4990 }, { method: 'desconhecido', n: 1, cents: 3500 }, { method: 'stripe', n: 1, cents: 3500 }]);
  assert.ok(sales.every((s) => s.day));
});

test('método por pessoa: prova de pagamento classifica, e "legacy" aparece como desconhecido', () => {
  const all = people(synced([
    acc('card@x.com', { payment_method: null }), acc('pix-a@x.com', { payment_method: null }), acc('nada@x.com', { payment_method: null }), acc('old@x.com', { payment_method: 'legacy' }),
  ], { sessions: [{ email: 'card@x.com', last_at: ago(60) }], pixEvents: [{ correlation_id: 'rtm-Pix-A@x.com-1766400000', created_at: ago(60) }, { correlation_id: 'lixo', created_at: ago(1) }] }));
  assert.deepEqual(all.map((p) => p.method), ['stripe', 'pix', 'desconhecido', 'legacy']);
  assert.deepEqual(computeKpis(all, 2000, undefined, undefined, NOW).porMetodo, [{ method: 'desconhecido', n: 2 }, { method: 'stripe', n: 1 }, { method: 'pix', n: 1 }]);
});

test('cortesia sem conta não vira venda; pagamento posterior vira', () => {
  const base = { paidEmails: [{ email: 'c@x.com', created_at: ago(5) }], overrides: [{ email: 'c@x.com', courtesy_at: ago(5) }] };
  assert.equal(people(snap(base))[0].method, 'admin');
  assert.equal(people(snap({ ...base, sessions: [{ email: 'c@x.com', last_at: ago(1) }] }))[0].method, 'stripe');
  assert.equal(people(snap({ ...base, sessions: [{ email: 'c@x.com', last_at: ago(9) }] }))[0].method, 'admin', 'pagamento de antes da cortesia não conta');
});

test('ativos 7d/30d: usa o save (ms do cliente) e o streak; relógio no futuro não vaza', () => {
  const all = people(synced([acc('s3@x.com'), acc('s20@x.com'), acc('st@x.com', { streak_last_day: '2026-12-21' }), acc('fut@x.com'), acc('nunca@x.com')], {
    saves: [{ email: 's3@x.com', n: 2, last_ms: ago(3).getTime() }, { email: 's20@x.com', n: 1, last_ms: ago(20).getTime() }, { email: 'fut@x.com', n: 1, last_ms: NOW * 2 }],
  }));
  const k = computeKpis(all, 2000, undefined, undefined, NOW);
  assert.deepEqual([k.ativos7d, k.ativos30d], [3, 4]);
  assert.equal(all.find((p) => p.email === 'fut@x.com')?.lastActiveAt, new Date(NOW).toISOString());
  assert.equal(all.find((p) => p.email === 'nunca@x.com')?.lastActiveAt, null);
});

test('tendência no fuso de São Paulo, com pendentes nos cadastros e sem cortesia nas vendas', () => {
  // 01h UTC do dia 22 ainda é dia 21 em São Paulo
  const at = new Date('2026-12-22T01:00:00Z');
  const t = buildTrend(people(synced([acc('a@x.com', { created_at: at }), acc('b@x.com', { created_at: at, payment_method: 'admin' })], { pending: [{ email: 'p@x.com', created_at: at }] })), 30, NOW);
  assert.equal(t.length, 30);
  assert.equal(t[29].day, '2026-12-22');
  assert.deepEqual(t.find((d) => d.day === '2026-12-21'), { day: '2026-12-21', signups: 3, sales: 1 });
  assert.equal(t[29].signups, 0);
});

test('datas: nulo e inválido viram null, nunca "Invalid Date"', () => {
  assert.equal(toIso(null), null);
  assert.equal(toIso('abc'), null);
  assert.equal(toIso(new Date(NOW)), '2026-12-22T15:00:00.000Z');
  assert.equal(isoDay(new Date(2026, 11, 5)), '2026-12-05');
  assert.equal(isoDay('2026-12-05T00:00:00Z'), '2026-12-05');
  assert.equal(spDay('2026-12-22T02:59:59Z'), '2026-12-21');
  const p = people(snap({ accounts: [acc('n@x.com', { created_at: null, nick: null, paid: null, payment_method: null, streak_current: null })] }))[0];
  assert.deepEqual([p.createdAt, p.nick, p.paid, p.method, p.streak.current], [null, null, false, null, 0]);
  assert.doesNotThrow(() => listPeople([p], parseListQuery({ query: 'x', page: 1 })));
});

// ── integridade e reparo ────────────────────────────────────────────────────
const broken = () => people(snap({
  accounts: [
    acc('semreg@x.com'), acc('semprem@x.com', { paid: false }), acc('dup1@x.com', { founder_no: 5, is_founder: true }), acc('dup2@x.com', { founder_no: 5, is_founder: true }),
    acc('selo@x.com', { paid: false, payment_method: null, is_founder: true, founder_no: 9 }), acc('troca@x.com', { payment_method: 'stripe' }),
    acc('infere@x.com', { payment_method: null }), acc('legado@x.com', { payment_method: null }), acc('adm@x.com', { is_admin: true, paid: false, payment_method: null }),
  ],
  paidEmails: ['semprem', 'dup1', 'dup2', 'troca', 'infere', 'legado', 'orfao', 'orfaopend'].map((n) => ({ email: `${n}@x.com`, created_at: ago(30) })),
  pending: [{ email: 'orfaopend@x.com', created_at: ago(31) }, { email: 'dup1@x.com', created_at: ago(40) }, { email: 'soPend@x.com', created_at: ago(2) }],
  sessions: [{ email: 'infere@x.com', last_at: ago(30) }],
  pixEvents: [{ correlation_id: 'rtm-troca@x.com-1766400000', created_at: ago(30) }],
}));

test('inconsistências: cada dessincronia ganha o seu código', () => {
  const by = new Map(broken().map((p) => [p.email, p]));
  assert.deepEqual(codes(by.get('semreg@x.com')), ['premium_sem_registro']);
  assert.deepEqual(codes(by.get('semprem@x.com')), ['registro_sem_premium']);
  assert.deepEqual(codes(by.get('dup1@x.com')), ['pendente_convertido', 'fundador_duplicado']);
  assert.deepEqual(codes(by.get('selo@x.com')), ['fundador_sem_premium']);
  assert.deepEqual(codes(by.get('troca@x.com')), ['metodo_divergente']);
  assert.deepEqual(codes(by.get('adm@x.com')), ['admin_sem_premium']);
  assert.deepEqual(codes(by.get('orfao@x.com')), ['pago_sem_conta']);
  assert.deepEqual(codes(by.get('soPend@x.com')), []);
  assert.deepEqual(codes(people(synced([acc('ok@x.com')]))[0]), []);
});

test('plano de reparo: só quem precisa, sem inventar conta nem método', () => {
  const plan = Object.fromEntries(planRepairs(broken()).map((p) => [p.op, p.emails]));
  assert.deepEqual(plan, {
    registrar_pagos: ['semreg@x.com'], ativar_premium: ['semprem@x.com'],
    promover_pendentes: ['orfaopend@x.com'], // orfao@ não tem senha: fica de fora
    limpar_pendentes: ['dup1@x.com'],        // soPend@ é lead de verdade: fica
    inferir_metodo: ['infere@x.com'], corrigir_fundador: ['selo@x.com'],
  }, 'marcar_legacy não entra sem ser pedido');
  assert.deepEqual(planRepairs(broken(), ['marcar_legacy']), [{ op: 'marcar_legacy', emails: ['legado@x.com'] }]);
  assert.deepEqual(planRepairs(broken(), ['limpar_pendentes'], 'outro@x.com'), [{ op: 'limpar_pendentes', emails: [] }]);
});

// ── rota ────────────────────────────────────────────────────────────────────
type Out = { code: number; body: Record<string, unknown>; headers: Record<string, string> };
function mkRes() {
  const out: Out = { code: 0, body: {}, headers: {} };
  return { out, res: {
    status: (code: number) => ({ json: (b: unknown) => { out.code = code; out.body = b as Record<string, unknown>; } }),
    setHeader: (k: string, v: string) => { out.headers[k] = v; },
  } };
}
const boss = () => signAdminSession('boss@x.com');
function setup(route: (q: SeenQuery) => Row[] | undefined = () => undefined) {
  __resetRateLimitForTests();
  const rl = rateLimitRoute(new Map());
  const db = new FakeNeonHttp((q) => rl(q) ?? route(q) ?? (q.text.startsWith('SELECT is_admin FROM rtm_accounts') ? [{ is_admin: q.params[0] === 'boss@x.com' }] : []));
  return { db, uninstall: db.install() };
}
async function call(body: Record<string, unknown> | string, headers: Record<string, string> = {}) {
  const { out, res } = mkRes();
  await adminAccounts({ method: 'POST', body: typeof body === 'string' ? body : { password: boss(), ...body }, headers }, res);
  return out;
}

test('rota list: página, KPIs e campos antigos saem da mesma conta', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => acc(`u${String(i).padStart(2, '0')}@x.com`, { created_at: new Date() }));
  const { db, uninstall } = setup((q) => {
    if (q.text.startsWith('SELECT email, nick, paid')) return rows;
    if (q.text.startsWith('SELECT email, created_at FROM rtm_paid_emails')) return [...rows, { email: 'orfao@x.com' }].map((r) => ({ email: r.email, created_at: new Date() }));
    return undefined;
  });
  try {
    const r = await call({ action: 'list', page: 2, pageSize: 50, sort: 'email' });
    assert.equal(r.code, 200);
    const b = r.body as { accounts: Row[]; page: Row; kpis: Row; orphanPaid: Row[]; total: number; paidTotal: number; trend: Row[] };
    assert.deepEqual(b.page, { page: 2, pageSize: 50, pages: 2, total: 60 });
    assert.equal(b.accounts.length, 10);
    assert.equal(b.accounts[0].email, 'u50@x.com');
    assert.equal(b.kpis.pagosSemConta, 1);
    assert.deepEqual([b.total, b.paidTotal, b.orphanPaid.length, b.trend.length], [60, 60, 1, 30]);
    assert.ok(!JSON.stringify(r.body).includes('pass_hash'));
    assert.ok(!db.texts().some((t) => /SELECT[^()]*\bpass_hash\b(?! LIKE)[^()]*FROM rtm_accounts/.test(t)), 'hash de senha não sai do banco');
  } finally { uninstall(); }
});

test('rota: a mesma venda vale o mesmo em list, finance e revenue', async () => {
  const at = new Date().toISOString(), day = spDay(at); // texto: o banco de mentira não devolve Date
  const { uninstall } = setup((q) => {
    if (q.text.startsWith('SELECT email, nick, paid')) return [acc('real@x.com', { created_at: at }), acc('antiga@x.com', { created_at: at, payment_method: 'stripe' }), acc('amigo@x.com', { created_at: at, payment_method: 'admin' })];
    if (q.text.startsWith('SELECT email, created_at FROM rtm_paid_emails')) return ['real', 'antiga', 'amigo'].map((n) => ({ email: `${n}@x.com`, created_at: at }));
    if (q.text.startsWith('SELECT correlation_id, created_at FROM rtm_webhook_events')) return [{ correlation_id: pixOf('real@x.com'), created_at: at }];
    if (q.text.startsWith('SELECT DISTINCT ON')) return [{ ck: checkoutKey(pixOf('real@x.com')), method: 'pix', cents: 1490, created_at: at }];
    if (q.text.startsWith('WITH days AS') && q.text.includes('ordd')) return [{ day, orders: 0, ord_pix_cents: 0, ord_stripe_cents: 0, coins_cents: 0, passe_cents: 0 }];
    if (q.text.startsWith("SELECT COALESCE(method, 'pix') AS method, CASE")) return [{ method: 'pix', product: 'passe', orders: 1, cents: 3000 }];
    return undefined;
  });
  try {
    const [list, finance, revenue] = [await call({ action: 'list' }), await call({ action: 'finance' }), await call({ action: 'revenue' })].map((r) => r.body as Record<string, Row>);
    const total = 1490 + 2000; // o que entrou + o preço de hoje na venda sem valor gravado
    const { receita } = list.kpis as { receita: Row };
    assert.deepEqual([receita.contasCents, receita.passeCents, receita.totalCents, revenue.allTime.totalCents], [total, 3000, total + 3000, total + 3000]);
    assert.equal(finance.lifetime.revenueCents, total, 'finance.lifetime é só a vitalícia');
    const days = revenue.days as unknown as Row[], methods = revenue.allTime.vitByMethod as Row[];
    assert.deepEqual([days[0].vitCents, days[0].vitStripeCents, days[0].vitEstCents], [total, 2000, 2000]);
    assert.deepEqual([days[0].vitPix, days[0].vitStripe, days[0].vitAdmin], [1, 1, 1]);
    assert.deepEqual(methods, [{ method: 'stripe', n: 1, cents: 2000 }, { method: 'pix', n: 1, cents: 1490 }, { method: 'admin', n: 1, cents: 0 }]);
  } finally { uninstall(); }
});

test('rota: falha ao ler as vendas confirmadas é erro, nunca um total calado', async () => {
  const err = console.error; console.error = () => {};
  const { uninstall } = setup((q) => { if (q.text.startsWith('SELECT DISTINCT ON')) throw new Error('conexão caiu'); return undefined; });
  try { assert.equal((await call({ action: 'list' })).code, 500); } finally { uninstall(); console.error = err; }
});

test('rota: JSON quebrado é 400 (não conta como senha errada), e-mail ruim é 400, erro do banco é 500 genérico', async () => {
  const s = setup();
  try {
    for (let i = 0; i < 12; i++) assert.equal((await call('{quebrado')).code, 400);
    assert.equal((await call({ action: 'list' })).code, 200);
    for (const action of ['details', 'grant', 'revoke', 'setadmin', 'setnick', 'setpassword', 'stripe']) assert.equal((await call({ action, email: 'x' })).code, 400, action);
    assert.equal((await call({ action: 'setadmin', email: 'a@x.com', value: 'false' })).code, 400, '"false" em texto não pode virar true');
    assert.equal((await call({ action: 'grant', email: 'a@x.com', method: 'boleto' })).code, 400);
    assert.equal((await call({ action: 'repair', ops: ['apagar_tudo'] })).code, 400);
  } finally { s.uninstall(); }
  const err = console.error; console.error = () => {};
  const bad = setup((q) => { if (q.text.startsWith('SELECT email, nick, paid')) throw new Error('relation "segredo" does not exist'); return undefined; });
  try {
    const r = await call({ action: 'list' });
    assert.equal(r.code, 500);
    assert.ok(!JSON.stringify(r.body).includes('segredo'));
  } finally { bad.uninstall(); console.error = err; }
});

test('grant e revoke mexem em rtm_accounts e rtm_paid_emails na MESMA transação', async () => {
  const batches: string[][] = [];
  const { db, uninstall } = setup();
  const { neonConfig } = await import('@neondatabase/serverless');
  const inner = neonConfig.fetchFunction as (u: string, i: { body: string }) => Promise<Response>;
  neonConfig.fetchFunction = (u: string, i: { body: string }) => {
    const p = JSON.parse(i.body) as { queries?: { query: string }[] };
    if (p.queries) batches.push(p.queries.map((q) => q.query.replace(/\s+/g, ' ').trim()));
    return inner(u, i);
  };
  try {
    await call({ action: 'grant', email: ' Amigo@X.com ' });
    const grant = batches.find((b) => b.some((t) => t.startsWith('INSERT INTO rtm_paid_emails')));
    assert.ok(grant?.some((t) => t.startsWith('UPDATE rtm_accounts SET paid=true')) && grant.some((t) => t.startsWith('DELETE FROM rtm_pending_signups')));
    assert.ok(db.seen.some((q) => q.text.startsWith('INSERT INTO rtm_paid_emails') && q.params[0] === 'amigo@x.com'), 'e-mail normalizado');
    batches.length = 0;
    await call({ action: 'revoke', email: 'amigo@x.com' });
    const revoke = batches.find((b) => b.some((t) => t.startsWith('DELETE FROM rtm_paid_emails')));
    assert.ok(revoke?.some((t) => t.startsWith('UPDATE rtm_accounts SET paid=false')) && revoke.some((t) => t.includes('revoked_at')));
    assert.ok(!revoke?.some((t) => t.includes('rtm_pending_signups')), 'o cadastro pendente é mantido');
  } finally { uninstall(); }
});

test('último admin: tirar o cargo dá 409; revogar o Premium de admin também', async () => {
  const { db, uninstall } = setup((q) => {
    if (q.text.startsWith('SELECT email, is_admin AS admin_role')) return [{ email: 'boss@x.com', admin_role: true }];
    if (q.text.startsWith('SELECT email FROM rtm_accounts WHERE email')) return [{ email: 'boss@x.com' }];
    return undefined; // o UPDATE condicional não acha outro admin: 0 linhas
  });
  try {
    const r = await call({ action: 'setadmin', email: 'boss@x.com', value: false });
    assert.equal(r.code, 409);
    assert.match(String(r.body.error), /último admin/);
    const upd = db.texts().find((t) => t.startsWith('UPDATE rtm_accounts SET is_admin=false'));
    assert.match(String(upd), /EXISTS \(SELECT 1 FROM rtm_accounts o WHERE o\.is_admin AND o\.paid AND o\.email <> /);
    assert.equal((await call({ action: 'revoke', email: 'boss@x.com' })).code, 409);
    assert.ok(!db.texts().some((t) => t.startsWith('DELETE FROM rtm_paid_emails')));
  } finally { uninstall(); }
});

test('repair simula por padrão e só grava com apply: true', async () => {
  const { db, uninstall } = setup((q) => {
    if (q.text.startsWith('SELECT email, nick, paid')) return [acc('semreg@x.com')];
    if (q.text.startsWith('INSERT INTO rtm_paid_emails (email, created_at)')) return [{ email: 'semreg@x.com' }];
    return undefined;
  });
  const wrote = () => db.texts().some((t) => t.startsWith('INSERT INTO rtm_paid_emails'));
  try {
    const dry = await call({ action: 'repair', apply: 'true' });
    assert.equal(dry.body.applied, false);
    assert.equal((dry.body.plan as Row[])[0].count, 1);
    assert.ok(!wrote());
    const real = await call({ action: 'repair', apply: true });
    assert.deepEqual(real.body.done, [{ op: 'registrar_pagos', count: 1, emails: ['semreg@x.com'] }]);
    assert.ok(wrote());
  } finally { uninstall(); }
});

// ── pedidos ─────────────────────────────────────────────────────────────────
const order = (id: string, status: string, extra: Partial<Order> = {}): Order => ({
  id, status, email: `${id}@x.com`, nick: null, known: true, tier: 'p10', coins: 30000, cents: 1000, method: 'pix',
  createdAt: ago(9).toISOString(), paidAt: status === 'pending' ? null : ago(8).toISOString(), claimedAt: null, ...extra,
});

test('pedidos: cada situação cai num filtro só, e os filtros somam o total', () => {
  const all = [order('a', 'pending'), order('b', 'paid'), order('c', 'claimed'), order('d', 'duplicate'), order('e', 'value_mismatch')];
  const { todos, ...each } = listOrders(all, {}).facets;
  assert.deepEqual([todos, each], [5, { resolver: 2, resgatar: 1, entregue: 1, nao_pago: 1 }]);
  for (const filter of ORDER_FILTERS) assert.equal(listOrders(all, { filter, page: 1 }).total, listOrders(all, {}).facets[filter], filter);
  assert.equal(listOrders(all, { filter: 'apagar' }).total, 5, 'filtro desconhecido = todos');
});

test('pedidos: do pagamento mais novo pro mais antigo, sem repetir nem perder entre páginas', () => {
  const all = Array.from({ length: 45 }, (_, i) => order(`p${String(i).padStart(2, '0')}`, 'claimed', { paidAt: ago(i % 3).toISOString() }));
  all.push(order('novo', 'pending', { createdAt: ago(-1).toISOString() }));
  const seen = [1, 2, 3].flatMap((page) => listOrders(all, { page, pageSize: 20 }).rows.map((o) => o.id));
  assert.equal(seen[0], 'novo');
  assert.equal(new Set(seen).size, 46);
  const last = listOrders(all, { page: 9, pageSize: 20 });
  assert.deepEqual([last.page, last.pages, last.rows.length], [3, 3, 6], 'página que não existe mais = a última');
});

test('pedidos: busca por e-mail, nick sem acento e referência', () => {
  const all = [order('ultcoins:p10:abc', 'paid', { email: 'lia@x.com', nick: 'Líria' }), order('ultcoins:p30:xyz', 'paid', { email: 'rui@x.com' })];
  const ids = (query: string) => listOrders(all, { query }).rows.map((o) => o.email);
  assert.deepEqual([ids('LIA@'), ids(' liria '), ids('p30:xyz'), ids('%')], [['lia@x.com'], ['lia@x.com'], ['rui@x.com'], []]);
  assert.equal(listOrders(all, { query: 'lia' }).facets.todos, 1, 'os números dos filtros acompanham a busca');
});

test('rota orders: datas em ISO, valor em número e pessoa fora do CRM marcada', async () => {
  const at = '2026-12-20T12:00:00.000Z';
  const { uninstall } = setup((q) => (q.text.startsWith('SELECT o.correlation_id')
    ? [{ correlation_id: 'ultcoins:pass-s2:x', email: 'foi@x.com', nick: null, known: false, tier: 'pass-s2', coins: 0, cents: 3000, method: 'stripe', status: 'duplicate', created_at: at, paid_at: at, claimed_at: null }] : undefined));
  try {
    const r = await call({ action: 'orders', filter: 'resolver', page: 1 });
    assert.equal(r.code, 200);
    assert.deepEqual(r.body.orders, [{ id: 'ultcoins:pass-s2:x', email: 'foi@x.com', nick: null, known: false, tier: 'pass-s2', coins: 0, cents: 3000, method: 'stripe', status: 'duplicate', createdAt: at, paidAt: at, claimedAt: null }]);
    assert.deepEqual(r.body.page, { total: 1, page: 1, pageSize: 50, pages: 1 });
  } finally { uninstall(); }
});

// ── credencial, beta e estado do cliente ────────────────────────────────────
test('sessão vencida, vazia ou de ex-admin dá 401 sem trancar o IP; banco fora dá 503', async () => {
  const login = async (password: string) => { const { out, res } = mkRes(); await adminLogin({ method: 'POST', body: { password }, headers: { 'x-forwarded-for': '203.0.113.9' } }, res); return out; };
  const s = setup();
  try {
    for (let i = 0; i < 15; i++) assert.equal((await login(['', signAdminSession('boss@x.com', -5), signAdminSession('ex@x.com')][i % 3])).code, 401);
    assert.equal((await login(boss())).code, 200, 'o admin de verdade continua entrando');
    for (let i = 0; i < 10; i++) await login(`adm.forjada${i}.x`);
    assert.equal((await login(boss())).code, 429, 'sessão forjada continua sendo força bruta');
  } finally { s.uninstall(); }
  const err = console.error; console.error = () => {};
  const down = setup((q) => { if (q.text.startsWith('SELECT is_admin')) throw new Error('down'); return undefined; });
  try { assert.equal((await login(boss())).code, 503); } finally { down.uninstall(); console.error = err; }
});

test('adminSessionAlive lê a validade da sessão que o servidor assina', () => {
  assert.equal(adminSessionAlive(signAdminSession('joão@x.com')), true);
  assert.equal(adminSessionAlive(signAdminSession('boss@x.com', -5)), false);
  assert.equal(adminSessionAlive(boss(), Date.now() + 13 * 3_600_000), false);
  for (const t of [null, '', 'adm.', 'adm.%%%.x', 'senha-antiga']) assert.equal(adminSessionAlive(t), false);
});

test('beta: decidir nick inexistente é 404, e pedido que falhou não aparece como "pendente"', async () => {
  const { uninstall } = setup();
  try {
    const { out, res } = mkRes();
    await beta({ method: 'POST', body: { action: 'decide', password: boss(), nick: 'fantasma', decision: 'approve' }, headers: {} }, res);
    assert.equal(out.code, 404);
  } finally { uninstall(); }
  const f = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{"error":"Erro interno"}', { status: 500 })) as typeof fetch;
  try { await assert.rejects(requestAccess('nick'), /Erro interno/); } finally { globalThis.fetch = f; }
});

test('todo filtro tem regra', () => { for (const f of CRM_FILTERS) assert.equal(typeof FILTER_TESTS[f], 'function'); });
