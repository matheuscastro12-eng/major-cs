// CRM de contas (admin): lista, detalhe, concessão/revogação, cargos, reparo de
// integridade e receita. A lógica mora em server/admin-crm.ts; aqui é só a rota.
// Credencial: sessão de admin da conta ou senha mestra (server/admin-auth.ts).
// Ações (POST body.action):
//   leitura: list | details | orders | finance | revenue | integrity | referrals | stripe | abandonedCheckouts
//   escrita: grant | revoke | setpassword | setnick | setmethod | setfounder | setadmin | repair
// Erro sempre em { ok:false, error }.
import { neon } from '@neondatabase/serverless';
import { randomBytes, scryptSync } from 'node:crypto';
import { accountPriceCents, accountReference, assignFounderNumbers, cleanEnv, findPaidCheckoutForEmail, normalizeEmail, paidMethodEvidence, stripeClient } from '../server/payments.js';
import { ATTENTION_STATUSES } from '../server/order-settle.js';
import { authorizeAdmin } from '../server/admin-auth.js';
import {
  applyRepairs, buildPeople, buildTrend, computeKpis, DEFAULT_REPAIRS, ensureCrmSchema, goneSales, grantPremium, isoDay, isPaymentMethod, lifetimeSales, salesAfterLaunch, listOrders, listPeople,
  loadConfirmedSales, loadCrmSnapshot, loadErasedSales, loadOrders, loadOrderTotals, parseListQuery, PAYMENT_METHODS, planRepairs, publicMethod, REPAIR_OPS, revokePremium,
  salesByMethod, setAdmin, setFounder, setPaymentMethod, spDay, toIso, type ActionResult, type Person, type RepairOp,
} from '../server/admin-crm.js';
import { parseJsonBody } from '../server/http.js';
import { internalError } from '../server/internalError.js';
import { listReferrals, REVIEW_AT } from '../server/referrals.js';
import { nickProblem, nickTaken, normalizeNick } from '../server/nick.js';
import type { RateSql } from '../server/rate-limit.js';
import { raiseSessionFloor, sessionFloorDdl } from '../server/session.js';
import { stopSupporter } from '../server/supporter.js';

// mesmo formato "salt:hash" (scrypt) do api/account.ts, pro login validar igual.
function hashPw(pw: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
}

interface Res { status: (code: number) => { json: (b: unknown) => void }; setHeader: (k: string, v: string) => void; }

// mesmo teto da Edição Fundador usado em api/account.ts
const FOUNDER_LIMIT = Number(cleanEnv(process.env.FOUNDER_LIMIT) || '500') || 500;

// linha da lista. Os nomes antigos (created_at, hasRef) seguem valendo.
const accountRow = (p: Person) => ({
  kind: p.kind, email: p.email, nick: p.nick, paid: p.paid, isFounder: p.isFounder, founderNo: p.founderNo, isAdmin: p.isAdmin,
  created_at: p.createdAt, paidAt: p.paidAt, pendingAt: p.pendingAt,
  // sessão de checkout paga — não o stripe_ref, que toda conta tem
  hasRef: p.hasPaymentSession,
  paymentMethod: p.paymentMethod, method: p.method === null ? null : publicMethod(p.method), evidence: p.evidence,
  needsPassword: p.needsPassword, savesCount: p.savesCount, lastSaveAt: p.lastSaveAt, lastActiveAt: p.lastActiveAt,
  streak: p.streak, revokedAt: p.revokedAt, issues: p.issues,
});

type Req = { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> };

export default async function handler(req: Req, res: Res) {
  try { await route(req, res); } catch (e) { internalError(res, 'admin-accounts', e); }
}

async function route(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  const dbUrl = cleanEnv(process.env.DATABASE_URL);
  if (!dbUrl) { res.status(500).json({ error: 'DATABASE_URL não configurada' }); return; }

  const body = parseJsonBody(req.body);
  if (!body) { res.status(400).json({ ok: false, error: 'JSON inválido' }); return; }

  // auth admin: sessão da conta admin ou senha mestra, tempo constante + rate
  // limit por IP (server/admin-auth.ts, O0-16).
  const sql = neon(dbUrl);
  const admin = await authorizeAdmin(sql as unknown as RateSql, body, req, res);
  if (!admin) return;
  await ensureCrmSchema(sql);

  const action = String(body.action ?? '');
  const email = normalizeEmail(String(body.email ?? ''));
  const emailValid = /\S+@\S+\.\S+/.test(email);

  const respond = (r: ActionResult) => {
    if (r.ok) { res.status(200).json(r); return; }
    res.status(r.status).json({ ok: false, error: r.error });
  };
  const loadPeople = async () => buildPeople(await loadCrmSnapshot(sql));
  const price = accountPriceCents();
  /** as pessoas, as vendas delas e os pedidos pagos: toda aba que fala de dinheiro soma isto */
  const loadSales = async () => {
    const [people, confirmed, orders, erased] = await Promise.all([loadPeople(), loadConfirmedSales(sql), loadOrderTotals(sql), loadErasedSales(sql)]);
    const gone = goneSales(people, erased), sales = lifetimeSales(people, price, confirmed, gone);
    return { people, gone, sales, orders, kpis: { ...computeKpis(people, price, sales, orders), posLancamento: salesAfterLaunch(people, price, confirmed, gone) } };
  };

  // list: { query, filter, sort, dir, page, pageSize } → página + chips + KPIs.
  // Os campos soltos (total, paidTotal, orphanPaid…) são do painel antigo.
  if (action === 'list') {
    const { people, gone, kpis } = await loadSales();
    const q = parseListQuery(body);
    const page = listPeople(people, q);
    const accounts = people.filter((p) => p.kind === 'conta');
    const orphans = people.filter((p) => p.kind === 'pago_sem_conta').sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
    const since = (iso: string | null, days: number) => iso !== null && Date.now() - new Date(iso).getTime() <= days * 86_400_000;
    res.status(200).json({
      ok: true,
      accounts: page.rows.map(accountRow),
      page: { page: page.page, pageSize: page.pageSize, pages: page.pages, total: page.total },
      query: { query: q.query, filter: q.filter, sort: q.sort, dir: q.dir },
      facets: page.facets,
      kpis: { ...kpis, limiteFundador: FOUNDER_LIMIT },
      orphanPaid: orphans.slice(0, 200).map((p) => ({ email: p.email, created_at: p.paidAt })),
      total: kpis.totalContas, paidTotal: kpis.premiumAtivos, foundersTotal: kpis.vagasFundadorUsadas, founderLimit: FOUNDER_LIMIT,
      withRefTotal: accounts.filter((p) => p.hasPaymentSession).length,
      new7: accounts.filter((p) => since(p.createdAt, 7)).length, new30: accounts.filter((p) => since(p.createdAt, 30)).length,
      paid30: people.filter((p) => p.method !== null && p.method !== 'admin' && since(p.paidAt, 30)).length,
      orphanTotal: orphans.length,
      trend: buildTrend(people, 30, Date.now(), gone),
    });
    return;
  }

  // repair: simula por padrão; só grava com apply:true. `ops` escolhe os reparos
  // e `email` limita a uma pessoa. 'marcar_legacy' só entra pedido pelo nome.
  if (action === 'repair') {
    if (body.ops !== undefined && (!Array.isArray(body.ops) || !body.ops.length || body.ops.some((o) => !(REPAIR_OPS as readonly unknown[]).includes(o)))) {
      res.status(400).json({ ok: false, error: `ops precisa ser uma lista com: ${REPAIR_OPS.join(', ')}` });
      return;
    }
    if (body.email !== undefined && !emailValid) { res.status(400).json({ ok: false, error: 'e-mail inválido' }); return; }
    const plan = planRepairs(await loadPeople(), (body.ops as RepairOp[] | undefined) ?? DEFAULT_REPAIRS, body.email === undefined ? undefined : email);
    const out = (l: { op: RepairOp; emails: string[] }[]) => l.map((p) => ({ op: p.op, count: p.emails.length, emails: p.emails }));
    if (body.apply !== true) { res.status(200).json({ ok: true, applied: false, plan: out(plan) }); return; }
    const done = await applyRepairs(sql, plan);
    if (done.some((d) => d.emails.length)) await assignFounderNumbers(sql, FOUNDER_LIMIT);
    res.status(200).json({ ok: true, applied: true, plan: out(plan), done: out(done) });
    return;
  }

  // daqui até o fim das ações por pessoa, o e-mail é obrigatório
  if (['details', 'grant', 'revoke', 'setpassword', 'setnick', 'setmethod', 'setfounder', 'setadmin', 'stripe'].includes(action) && !emailValid) {
    res.status(400).json({ ok: false, error: 'e-mail inválido' });
    return;
  }

  if (action === 'details') {
    const person = (await loadPeople()).find((p) => p.email === email);
    if (!person) { res.status(404).json({ ok: false, error: 'E-mail não encontrado.' }); return; }
    const [saves, sessions, orders, ref] = await sql.transaction([
      sql`SELECT slot, updated_at::float8 AS ms, CASE WHEN data LIKE 'gz1:%' THEN split_part(left(data, 16), ':', 2)::int ELSE octet_length(data) END AS bytes FROM rtm_saves WHERE email=${email} ORDER BY updated_at DESC`,
      sql`SELECT session_id, created_at FROM rtm_payment_sessions WHERE email=${email} ORDER BY created_at DESC`,
      sql`SELECT tier, coins, cents, COALESCE(method, 'pix') AS method, status, COALESCE(paid_at, created_at) AS at FROM rtm_coin_orders WHERE email=${email} ORDER BY created_at DESC LIMIT 50`,
      sql`SELECT stripe_ref FROM rtm_accounts WHERE email=${email}`,
    ]);
    res.status(200).json({
      ok: true,
      account: { ...accountRow(person), stripeRef: ref[0]?.stripe_ref ? String(ref[0].stripe_ref) : null },
      saves: saves.map((s) => ({ slot: String(s.slot), updatedAt: toIso(Number(s.ms) || null), bytes: Number(s.bytes ?? 0), deleted: Number(s.bytes ?? 0) === 0 })),
      paymentSessions: sessions.map((s) => ({ sessionId: String(s.session_id), createdAt: toIso(s.created_at) })),
      orders: orders.map((o) => ({ tier: String(o.tier), coins: Number(o.coins), cents: Number(o.cents), method: String(o.method), status: String(o.status), at: toIso(o.at) })),
      repairs: planRepairs([person], REPAIR_OPS).filter((p) => p.emails.length).map((p) => p.op),
    });
    return;
  }

  if (action === 'grant' || action === 'setmethod') {
    const method = body.method;
    if ((action === 'setmethod' || method !== undefined) && !isPaymentMethod(method)) {
      res.status(400).json({ ok: false, error: `método precisa ser um de: ${PAYMENT_METHODS.join(', ')}` });
      return;
    }
    const r = action === 'grant'
      ? await grantPremium(sql, email, admin.actor, isPaymentMethod(method) ? method : undefined)
      : await setPaymentMethod(sql, email, method as (typeof PAYMENT_METHODS)[number]);
    // Edição Fundador (O0-42): acesso concedido NÃO consome vaga de Fundador
    // (payment_method 'admin' fica fora da fila). Quem já tinha número de um
    // pagamento anterior recupera o selo, com o MESMO número.
    if (r.ok) await assignFounderNumbers(sql, FOUNDER_LIMIT);
    respond(r);
    return;
  }
  if (action === 'revoke') {
    const r = await revokePremium(sql, email, admin.actor);
    // sem a conta, a pessoa não tem onde cancelar o apoio mensal: ele para junto
    if (r.ok) try { await stopSupporter(sql, stripeClient, email); } catch (e) {
      console.error('supporter_stop_failed', e instanceof Error ? e.message : e);
      res.status(502).json({ ok: false, error: 'Acesso revogado, mas o apoio mensal não foi cancelado. Cancele a assinatura no Stripe ou tente de novo.' });
      return;
    }
    respond(r);
    return;
  }

  if (action === 'setadmin' || action === 'setfounder') {
    if (typeof body.value !== 'boolean') { res.status(400).json({ ok: false, error: 'value precisa ser true ou false' }); return; }
    respond(action === 'setadmin' ? await setAdmin(sql, email, body.value) : await setFounder(sql, email, body.value, admin.actor));
    return;
  }

  // mesmas regras do setNick do jogador (api/account.ts)
  if (action === 'setnick') {
    const nick = normalizeNick(body.nick);
    const problem = nickProblem(nick);
    if (problem) { res.status(400).json({ ok: false, error: problem, field: 'nick' }); return; }
    if (await nickTaken(sql, nick, email)) { res.status(409).json({ ok: false, error: 'Esse nick já está em uso.', field: 'nick' }); return; }
    const acc = await sql`UPDATE rtm_accounts SET nick=${nick} WHERE email=${email} RETURNING email`;
    const pend = acc.length ? [] : await sql`UPDATE rtm_pending_signups SET nick=${nick} WHERE email=${email} RETURNING email`;
    if (!acc.length && !pend.length) { res.status(404).json({ ok: false, error: 'Conta não encontrada.' }); return; }
    res.status(200).json({ ok: true, email, nick });
    return;
  }

  // define/reseta a senha de um usuário (suporte: quem pagou e esqueceu a senha).
  // O admin digita a nova senha no painel; aqui ela é HASHEADA (scrypt) e gravada.
  if (action === 'setpassword') {
    const newPass = String(body.newPassword ?? '');
    if (newPass.length < 6) { res.status(400).json({ error: 'senha precisa de ao menos 6 caracteres' }); return; }
    const hash = hashPw(newPass);
    // senha nova definida pelo suporte: as sessões abertas antes deixam de valer
    await sessionFloorDdl(sql);
    await raiseSessionFloor(sql, email);
    const upd = await sql`UPDATE rtm_accounts SET pass_hash=${hash} WHERE email=${email} RETURNING email`;
    // se ainda for só cadastro pendente (pagou mas conta não nasceu), atualiza lá também
    const pend = await sql`UPDATE rtm_pending_signups SET pass_hash=${hash} WHERE email=${email} RETURNING email`;
    // e-mail pago sem conta nem cadastro (cortesia ou pagamento antes do cadastro): a conta nasce aqui
    const born = upd.length || pend.length ? [] : await sql`INSERT INTO rtm_accounts (email, pass_hash, paid, stripe_ref, payment_method)
      SELECT p.email, ${hash}, true, ${accountReference(email)}, ${paidMethodEvidence(sql, email)} FROM rtm_paid_emails p WHERE p.email=${email}
      ON CONFLICT (email) DO NOTHING RETURNING email`;
    if (!upd.length && !pend.length && !born.length) { res.status(404).json({ ok: false, error: 'Este e-mail não tem conta, cadastro pendente nem pagamento.' }); return; }
    if (born.length) await assignFounderNumbers(sql, FOUNDER_LIMIT);
    res.status(200).json({ ok: true, email, applied: upd.length > 0 || born.length > 0 });
    return;
  }

  // consulta o pagamento real no Stripe por e-mail
  if (action === 'stripe') {
    try {
      const session = await findPaidCheckoutForEmail(stripeClient(), email);
      if (!session) { res.status(200).json({ found: false }); return; }
      res.status(200).json({
        found: true,
        sessionId: session.id,
        amount: session.amount_total ?? null,
        currency: session.currency ?? null,
        created: session.created ?? null,
        paymentStatus: session.payment_status ?? null,
      });
    } catch (error) {
      console.error('admin_stripe_lookup_failed', error instanceof Error ? error.message : error);
      res.status(502).json({ ok: false, error: 'Não consegui consultar o Stripe agora.' });
    }
    return;
  }

  // orders: { query, filter, page, pageSize } → pedidos de coins e passe em qualquer situação
  if (action === 'orders') {
    const { rows, facets, ...page } = listOrders(await loadOrders(sql), body);
    res.status(200).json({ ok: true, orders: rows, page, facets });
    return;
  }

  // finance: métricas de receita — contas vitalícias por método de pagamento +
  // compras de coins do Ultimate (total, por método, por tier, recentes, tendência).
  if (action === 'finance') {
    const { kpis } = await loadSales();
    const coinSummary = await sql`
      SELECT
        count(*) FILTER (WHERE status IN ('paid', 'claimed') AND cents > 0)::int AS paid_orders,
        COALESCE(sum(coins) FILTER (WHERE status IN ('paid', 'claimed') AND cents > 0), 0)::bigint AS coins_sold,
        COALESCE(sum(cents) FILTER (WHERE status IN ('paid', 'claimed') AND cents > 0), 0)::bigint AS revenue_cents,
        count(*) FILTER (WHERE status = 'pending')::int AS pending_orders,
        count(DISTINCT email) FILTER (WHERE status IN ('paid', 'claimed') AND cents > 0)::int AS buyers
      FROM rtm_coin_orders`;
    const coinByMethod = await sql`
      SELECT COALESCE(method, 'pix') AS method, count(*)::int AS orders,
             COALESCE(sum(coins), 0)::bigint AS coins, COALESCE(sum(cents), 0)::bigint AS cents
      FROM rtm_coin_orders WHERE status IN ('paid', 'claimed') AND cents > 0 GROUP BY 1 ORDER BY cents DESC`;
    const coinByTier = await sql`
      SELECT tier, count(*)::int AS orders,
             COALESCE(sum(coins), 0)::bigint AS coins, COALESCE(sum(cents), 0)::bigint AS cents
      FROM rtm_coin_orders WHERE status IN ('paid', 'claimed') AND cents > 0 GROUP BY 1 ORDER BY cents DESC`;
    const coinRecent = await sql`
      SELECT email, tier, coins, cents, COALESCE(method, 'pix') AS method, status, COALESCE(paid_at, created_at) AS at
      FROM rtm_coin_orders WHERE status IN ('paid', 'claimed') AND cents > 0 ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 25`;
    // [O0-24/O0-41] dinheiro que entrou e NÃO creditou nada: passe pago 2× na
    // mesma temporada ou valor divergente do pedido. O CRM mostra pra reembolsar.
    const coinAttention = await sql`
      SELECT email, tier, coins, cents, COALESCE(method, 'pix') AS method, status, COALESCE(paid_at, created_at) AS at
      FROM rtm_coin_orders WHERE status = ANY(${[...ATTENTION_STATUSES]}) ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 50`;
    const coinTrend = await sql`
      WITH days AS (
        SELECT generate_series((now() AT TIME ZONE 'America/Sao_Paulo')::date - 29, (now() AT TIME ZONE 'America/Sao_Paulo')::date, interval '1 day')::date AS day
      ),
      orders AS (
        SELECT (COALESCE(paid_at, created_at) AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(*)::int AS n, COALESCE(sum(cents), 0)::bigint AS cents
        FROM rtm_coin_orders WHERE status IN ('paid', 'claimed') AND cents > 0 AND COALESCE(paid_at, created_at) > now() - interval '31 days' GROUP BY 1
      )
      SELECT d.day, COALESCE(o.n, 0)::int AS orders, COALESCE(o.cents, 0)::bigint AS cents
      FROM days d LEFT JOIN orders o ON o.day = d.day ORDER BY d.day`;

    res.status(200).json({
      kpis: { ...kpis, limiteFundador: FOUNDER_LIMIT },
      lifetime: {
        paid: kpis.premiumAtivos,
        founders: kpis.fundadores,
        total: kpis.totalContas,
        // valor real das vendas confirmadas + preço atual pras antigas; cortesia não é receita
        revenueCents: kpis.receita.contasCents,
        receita: kpis.receita,
        byMethod: kpis.porMetodo,
      },
      coins: {
        paidOrders: Number(coinSummary[0]?.paid_orders ?? 0),
        coinsSold: Number(coinSummary[0]?.coins_sold ?? 0),
        revenueCents: Number(coinSummary[0]?.revenue_cents ?? 0),
        pendingOrders: Number(coinSummary[0]?.pending_orders ?? 0),
        buyers: Number(coinSummary[0]?.buyers ?? 0),
        byMethod: coinByMethod.map((r) => ({ method: String(r.method), orders: Number(r.orders), coins: Number(r.coins), cents: Number(r.cents) })),
        byTier: coinByTier.map((r) => ({ tier: String(r.tier), orders: Number(r.orders), coins: Number(r.coins), cents: Number(r.cents) })),
        recent: coinRecent.map((r) => ({ email: String(r.email), tier: String(r.tier), coins: Number(r.coins), cents: Number(r.cents), method: String(r.method), status: String(r.status), at: r.at })),
        attention: coinAttention.map((r) => ({ email: String(r.email), tier: String(r.tier), coins: Number(r.coins), cents: Number(r.cents), method: String(r.method), status: String(r.status), at: r.at })),
        trend: coinTrend.map((r) => ({ day: isoDay(r.day), orders: Number(r.orders), cents: Number(r.cents) })),
      },
    });
    return;
  }

  // revenue: série diária unificada de receita (60 dias) pro CRM /admin/receita.
  // Cada dia traz: vendas de vitalícia POR MÉTODO (pix/stripe/outro/admin) e o
  // valor delas, pedidos pagos de coins+passe (rtm_coin_orders) com centavos por
  // método e por produto, e visitantes únicos (events type='visit'). As somas de
  // janela (7d/30d) ficam no cliente.
  //
  // Sinais usados:
  // - Vitalícia: rtm_paid_emails.created_at é a DATA da venda (o webhook insere
  //   na hora do pagamento). O MÉTODO é o gravado na conta; sem ele, o provado
  //   pelos registros de pagamento; senão 'desconhecido' (server/admin-crm.ts).
  //   O VALOR vem de lifetimeSales, o mesmo dos KPIs: o que entrou, quando o
  //   webhook gravou, e o preço de hoje nas de antes (vitEstCents).
  //   Contas 'admin' (concedidas) contam como conta, mas receita zero.
  // - Coins + Passe: rtm_coin_orders com status paid/claimed; dia = paid_at
  //   (fallback created_at); método 'pix'/'stripe'; tier 'pass-s<N>' = passe.
  // - Visitantes: events (type='visit', sid distinto/dia) — mesma fonte do
  //   api/metrics.ts, estendida de 14 pra 60 dias, fuso America/Sao_Paulo.
  if (action === 'revenue') {
    // vitalícias: as mesmas pessoas, o mesmo método e o mesmo valor da lista e dos KPIs, e a venda de quem excluiu a conta
    const { people, gone, sales, orders, kpis } = await loadSales();
    const NO_SALES = { vitPix: 0, vitStripe: 0, vitOther: 0, vitAdmin: 0, vitCents: 0, vitStripeCents: 0, vitEstCents: 0 };
    const vit = new Map<string, typeof NO_SALES>();
    const on = (day: string) => {
      const v = vit.get(day) ?? { ...NO_SALES };
      vit.set(day, v);
      return v;
    };
    for (const { day, method } of [...people.map((p) => ({ day: p.paidAt && spDay(p.paidAt), method: p.method })), ...gone]) {
      if (day) on(day)[method === 'pix' ? 'vitPix' : method === 'stripe' ? 'vitStripe' : method === 'admin' ? 'vitAdmin' : 'vitOther'] += 1;
    }
    for (const s of sales) {
      if (!s.day) continue;
      const v = on(s.day);
      v.vitCents += s.cents;
      if (s.method === 'stripe') v.vitStripeCents += s.cents;
      if (!s.confirmed) v.vitEstCents += s.cents;
    }
    // pedidos (coins/passe) por dia, método e produto
    const days = await sql`
      WITH days AS (
        SELECT generate_series((now() AT TIME ZONE 'America/Sao_Paulo')::date - 59, (now() AT TIME ZONE 'America/Sao_Paulo')::date, interval '1 day')::date AS day
      ),
      ord AS (
        SELECT (COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'America/Sao_Paulo')::date AS day,
               COALESCE(o.method, 'pix') AS method, o.cents,
               CASE WHEN o.tier LIKE 'pass-%' THEN 'passe' ELSE 'coins' END AS product
        FROM rtm_coin_orders o
        WHERE o.status IN ('paid','claimed') AND o.cents > 0 AND COALESCE(o.paid_at, o.created_at) > now() - interval '61 days'
      ),
      ordd AS (
        SELECT day, count(*)::int AS orders,
          COALESCE(sum(cents) FILTER (WHERE method = 'pix'), 0)::bigint AS ord_pix_cents,
          COALESCE(sum(cents) FILTER (WHERE method <> 'pix'), 0)::bigint AS ord_stripe_cents,
          COALESCE(sum(cents) FILTER (WHERE product = 'coins'), 0)::bigint AS coins_cents,
          COALESCE(sum(cents) FILTER (WHERE product = 'passe'), 0)::bigint AS passe_cents
        FROM ord GROUP BY 1
      )
      SELECT d.day,
        COALESCE(o.orders, 0)::int AS orders,
        COALESCE(o.ord_pix_cents, 0)::bigint AS ord_pix_cents, COALESCE(o.ord_stripe_cents, 0)::bigint AS ord_stripe_cents,
        COALESCE(o.coins_cents, 0)::bigint AS coins_cents, COALESCE(o.passe_cents, 0)::bigint AS passe_cents
      FROM days d LEFT JOIN ordd o ON o.day = d.day
      ORDER BY d.day`;
    // visitantes únicos/dia (60d). Query separada com try/catch: a tabela events
    // pertence à telemetria (api/track.ts) e pode não existir numa instância nova
    // — o funil fica indisponível, mas a receita continua funcionando.
    let visitors: { day: string; visitors: number }[] = [];
    let visitorsAvailable = true;
    try {
      const vis = await sql`
        SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(DISTINCT sid)::int AS visitors
        FROM events WHERE type = 'visit' AND created_at > now() - interval '61 days'
        GROUP BY 1 ORDER BY 1`;
      visitors = vis.map((r) => ({ day: isoDay(r.day), visitors: Number(r.visitors) }));
    } catch { visitorsAvailable = false; }
    const visByDay = new Map(visitors.map((v) => [v.day, v.visitors]));
    // FUNIL (iter39): paywall_view/checkout_open por dia × src, sid DISTINTO por
    // dia (mesma convenção dos visitantes: recorrente conta de novo em outro dia).
    // Janela de 28d fechada aqui — o cliente só agrega. try/catch: eventos são da
    // telemetria e podem não existir; o funil fica indisponível sem quebrar nada.
    let funnelDays: { day: string; type: string; src: string; n: number }[] = [];
    // [A/B oferta] mesma janela, por variante (offerVariant A/B) × src
    let funnelAb: { type: string; src: string; variant: string; n: number }[] = [];
    let funnelAvailable = true;
    try {
      const fu = await sql`
        SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day, type,
               COALESCE(NULLIF(data->>'src', ''), 'direto') AS src,
               count(DISTINCT sid)::int AS n
        FROM events
        WHERE type IN ('paywall_view', 'checkout_open') AND created_at >= (((now() AT TIME ZONE 'America/Sao_Paulo')::date - 27)::timestamp AT TIME ZONE 'America/Sao_Paulo')
        GROUP BY 1, 2, 3 ORDER BY 1`;
      funnelDays = fu.map((r) => ({ day: isoDay(r.day), type: String(r.type), src: String(r.src).slice(0, 40), n: Number(r.n) }));
    } catch { funnelAvailable = false; }
    try {
      const ab = await sql`
        SELECT type, COALESCE(NULLIF(data->>'src', ''), 'direto') AS src, data->>'offerVariant' AS variant,
               count(DISTINCT sid)::int AS n
        FROM events
        WHERE type IN ('paywall_view', 'checkout_open', 'signup_done') AND data->>'offerVariant' IN ('A', 'B')
          AND created_at >= (((now() AT TIME ZONE 'America/Sao_Paulo')::date - 27)::timestamp AT TIME ZONE 'America/Sao_Paulo')
        GROUP BY 1, 2, 3`;
      funnelAb = ab.map((r) => ({ type: String(r.type), src: String(r.src).slice(0, 40), variant: String(r.variant), n: Number(r.n) }));
    } catch { /* sem A/B: o bloco não aparece */ }
    // Até onde cada pessoa foi na Carreira: o ponto mais longe de cada navegador, em semanas corridas (0 = só criou).
    let career: { weeks: number; people: { far: number; free: number; paid: number }[] } | undefined;
    try {
      const steps = await sql`
        SELECT far, count(*) FILTER (WHERE NOT paid)::int AS free, count(*) FILTER (WHERE paid)::int AS paid FROM (
          SELECT sid, max((data->>'far')::int) AS far, bool_or(data->>'paid' = 'true') AS paid
          FROM events
          WHERE type = 'career_step' AND data->>'far' ~ '^[0-9]{1,4}$' AND created_at >= (((now() AT TIME ZONE 'America/Sao_Paulo')::date - 27)::timestamp AT TIME ZONE 'America/Sao_Paulo')
          GROUP BY sid) s
        GROUP BY far ORDER BY far`;
      career = { weeks: 26, people: steps.map((r) => ({ far: Number(r.far), free: Number(r.free), paid: Number(r.paid) })) };
    } catch { /* sem telemetria: o bloco não aparece */ }
    res.status(200).json({
      career,
      vitPriceCents: price,
      visitorsAvailable,
      days: days.map((r) => {
        const day = isoDay(r.day);
        return {
          day,
          ...(vit.get(day) ?? NO_SALES),
          orders: Number(r.orders),
          ordPixCents: Number(r.ord_pix_cents), ordStripeCents: Number(r.ord_stripe_cents),
          coinsCents: Number(r.coins_cents), passeCents: Number(r.passe_cents),
          visitors: visByDay.get(day) ?? 0,
        };
      }),
      // o histórico inteiro (a série cobre 60 dias), com o mesmo total dos KPIs
      allTime: { totalCents: kpis.receita.totalCents, vitByMethod: [...salesByMethod(sales), { method: 'admin', n: kpis.cortesias, cents: 0 }], orders },
      // funil visit → paywall_view → checkout_open → venda (janela de 28d)
      funnel: { available: funnelAvailable, days: funnelDays, ab: funnelAb },
    });
    return;
  }

  // integrity: saúde do ranking PvP (rtm_match_reports). `conflict` = os dois
  // jogadores reclamaram o MESMO resultado (tentativa de fraude ou bug) — a
  // partida não conta. Reincidência de conflito é o sinal forte de fraude.
  // abandonedCheckouts: candidatos ao lembrete de checkout abandonado — SÓ
  // LEITURA, nada é enviado (server/abandoned-checkout.ts, REMINDER_SEND_ENABLED=false).
  if (action === 'abandonedCheckouts') {
    const { listReminderCandidates, REMINDER_SEND_ENABLED } = await import('../server/abandoned-checkout.js');
    const r = await listReminderCandidates(sql as never);
    res.status(200).json({ ...r, count: r.candidates.length, sendEnabled: REMINDER_SEND_ENABLED });
    return;
  }

  // referrals: quem mais indica, e os códigos que pedem conferência à mão. off = a migration não rodou
  if (action === 'referrals') {
    const rows = await listReferrals(sql);
    res.status(200).json({ ok: true, off: rows === null, reviewAt: REVIEW_AT, codes: rows ?? [] });
    return;
  }

  if (action === 'integrity') {
    // contagens por status (total e últimos 7 dias)
    const byStatus = await sql`
      SELECT status, count(*)::int AS total,
             count(*) FILTER (WHERE reported_at > now() - interval '7 days')::int AS last7
      FROM rtm_match_reports GROUP BY status`;
    // partidas (codes distintos) totais x em conflito, pra % de partidas sujas
    const matches = await sql`
      SELECT count(DISTINCT code)::int AS total,
             count(DISTINCT code) FILTER (WHERE status = 'conflict')::int AS conflicts,
             count(DISTINCT code) FILTER (WHERE reported_at > now() - interval '7 days')::int AS total7,
             count(DISTINCT code) FILTER (WHERE status = 'conflict' AND reported_at > now() - interval '7 days')::int AS conflicts7
      FROM rtm_match_reports`;
    // reports 'pending' velhos (>1h): já passaram da carência do solo-apply e
    // ninguém os resolveu — órfãos, métrica de saúde do pareamento.
    const stale = await sql`SELECT count(*)::int AS n FROM rtm_match_reports WHERE status = 'pending' AND reported_at < now() - interval '1 hour'`;
    // últimas ~20 partidas em conflito, com os 2 reports de cada uma
    const conflictRows = await sql`
      SELECT r.code, r.email, r.nick, r.won, r.reported_at, c.last
      FROM rtm_match_reports r
      JOIN (
        SELECT code, max(reported_at) AS last FROM rtm_match_reports
        WHERE status = 'conflict' GROUP BY code ORDER BY last DESC LIMIT 20
      ) c ON c.code = r.code
      WHERE r.status = 'conflict'
      ORDER BY c.last DESC, r.code, r.reported_at`;
    // top jogadores por nº de conflitos (reincidência), com partidas aplicadas de contraste
    const offenders = await sql`
      SELECT email, max(nick) AS nick,
             count(*) FILTER (WHERE status = 'conflict')::int AS conflicts,
             count(*) FILTER (WHERE status IN ('applied', 'applied-solo'))::int AS applied,
             max(reported_at) FILTER (WHERE status = 'conflict') AS last_conflict
      FROM rtm_match_reports GROUP BY email
      HAVING count(*) FILTER (WHERE status = 'conflict') > 0
      ORDER BY 3 DESC, 5 DESC LIMIT 10`;

    // agrupa os reports de conflito por partida (code), preservando a ordem (mais recente primeiro)
    const byCode = new Map<string, { code: string; at: string; reports: { email: string; nick: string; won: boolean; at: string }[] }>();
    for (const r of conflictRows) {
      const code = String(r.code);
      const entry = byCode.get(code) ?? { code, at: toIso(r.last) ?? '', reports: [] };
      entry.reports.push({ email: String(r.email), nick: String(r.nick ?? 'manager'), won: !!r.won, at: toIso(r.reported_at) ?? '' });
      byCode.set(code, entry);
    }

    res.status(200).json({
      byStatus: byStatus.map((r) => ({ status: String(r.status ?? 'pending'), total: Number(r.total), last7: Number(r.last7) })),
      matches: {
        total: Number(matches[0]?.total ?? 0),
        conflicts: Number(matches[0]?.conflicts ?? 0),
        total7: Number(matches[0]?.total7 ?? 0),
        conflicts7: Number(matches[0]?.conflicts7 ?? 0),
      },
      stalePending: Number(stale[0]?.n ?? 0),
      conflicts: [...byCode.values()],
      offenders: offenders.map((r) => ({
        email: String(r.email), nick: String(r.nick ?? 'manager'),
        conflicts: Number(r.conflicts), applied: Number(r.applied),
        lastConflict: toIso(r.last_conflict),
      })),
    });
    return;
  }

  res.status(400).json({ ok: false, error: 'ação inválida' });
}
