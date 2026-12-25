// Exclusão da conta (server/erase-account.ts e a ação delete de api/account.ts): o que fica da venda, a receita do CRM
// que não pode mudar porque alguém saiu, e os comandos que vão para o banco.
import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';
import { test } from 'vitest';
import account from '../api/account.js';
import { buildPeople, buildTrend, goneSales, lifetimeSales, salesByMethod, spDay, type ConfirmedSale, type CrmSnapshot, type ErasedSale } from './admin-crm.js';
import { signAccountToken } from './auth.js';
import { salesToKeep } from './erase-account.js';
import { FakeNeonHttp, rateLimitRoute, type Row } from './neon-fetch.mock.js';
import { checkoutKey } from './purchase-event.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

const NOW = Date.parse('2026-12-22T15:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000);
const pixRef = (email: string, n = 1) => `rtm-${email}-176640000${n}`;
const real = (corr: string, days: number, method: string, cents: number): ConfirmedSale => ({ ck: checkoutKey(corr), day: spDay(ago(days).getTime()), method, cents });
const acc = (name: string, days: number, method: string | null, paid = true): Row => ({ email: `${name}@x.com`, paid, created_at: ago(days), payment_method: method });

const accounts = [
  acc('pix', 3, 'pix'), acc('pix-antigo', 9, 'pix'), acc('cartao', 3, 'stripe'), acc('cartao-antigo', 9, 'stripe'), acc('dobro', 5, 'pix'),
  acc('sem-metodo', 9, null), acc('cortesia', 4, 'admin'), acc('revogada', 6, 'pix', false), acc('gratis', 2, null, false),
];
const confirmed = [
  real(pixRef('pix@x.com'), 3, 'pix', 2990), real('cs_1', 3, 'stripe', 2490), real(pixRef('dobro@x.com', 1), 5, 'pix', 2990), real(pixRef('dobro@x.com', 2), 5, 'pix', 2990),
  real(pixRef('revogada@x.com'), 6, 'pix', 1990),
];
const pixOf = (email: string, days: number, n = 1): Row => ({ correlation_id: pixRef(email, n), created_at: ago(days) });
const base: CrmSnapshot = {
  accounts, paidEmails: accounts.filter((a) => a.paid).map((a) => ({ email: a.email, created_at: a.created_at })), pending: [], saves: [], overrides: [],
  sessions: [{ email: 'cartao@x.com', last_at: ago(3), ids: ['cs_1'] }, { email: 'cartao-antigo@x.com', last_at: ago(9), ids: ['cs_0'] }],
  pixEvents: [pixOf('pix@x.com', 3), pixOf('pix-antigo@x.com', 9), pixOf('dobro@x.com', 5, 1), pixOf('dobro@x.com', 5, 2), pixOf('revogada@x.com', 6)],
};
/** o banco depois da exclusão: as linhas da pessoa saem e a chave do Pix dela muda no funil */
const erase = (email: string) => {
  const kept = salesToKeep(base, confirmed, email);
  const others = (rows: Row[]) => rows.filter((r) => r.email !== email);
  const snap = { ...base, accounts: others(base.accounts), paidEmails: others(base.paidEmails), sessions: others(base.sessions), pixEvents: base.pixEvents.filter((r) => !String(r.correlation_id).includes(`-${email}-`)) };
  return { kept, snap, confirmed: confirmed.map((c) => ({ ...c, ck: kept.find((k) => k.was === c.ck)?.ck ?? c.ck })) };
};
const books = (snap: CrmSnapshot, sales: ConfirmedSale[], erased: ErasedSale[] = []) => {
  const people = buildPeople(snap, NOW), gone = goneSales(people, erased), list = lifetimeSales(people, 3500, sales, gone);
  const days = new Map<string | null, number>();
  for (const s of list) days.set(s.day, (days.get(s.day) ?? 0) + s.cents);
  return { methods: salesByMethod(list).sort((a, b) => a.method.localeCompare(b.method)), days: [...days].sort(), trend: buildTrend(people, 30, NOW, gone).map((d) => d.sales) };
};

test('a receita, por método e por dia, não muda quando alguém exclui a conta', () => {
  const before = books(base, confirmed);
  for (const { email } of accounts) {
    const after = erase(String(email));
    const now = books(after.snap, after.confirmed, after.kept);
    assert.deepEqual([now.methods, now.days], [before.methods, before.days], String(email));
    // o número de vendas do dia conta pessoas: quem pagou em dobro valia uma e quem foi revogado, nenhuma
    if (!['dobro@x.com', 'revogada@x.com'].includes(String(email))) assert.deepEqual(now.trend, before.trend, String(email));
    // e continua igual quando o funil passa dos 24 meses e o purchase_done sai: o valor está na venda guardada
    const purged = after.confirmed.filter((c) => !after.kept.some((k) => k.ck === c.ck));
    assert.deepEqual(books(after.snap, purged, after.kept).methods, before.methods, String(email));
  }
});

test('a venda guardada tem valor, dia e meio, e a chave não leva de volta ao e-mail', () => {
  const kept = (name: string) => salesToKeep(base, confirmed, `${name}@x.com`);
  const [pix] = kept('pix');
  assert.deepEqual({ ...pix, ck: '' }, { ck: '', day: '2026-12-19', method: 'pix', cents: 2990, was: checkoutKey(pixRef('pix@x.com')) });
  assert.match(pix.ck, /^[0-9a-f]{16}$/);
  assert.notEqual(pix.ck, pix.was);
  assert.deepEqual(kept('cartao'), [{ ck: checkoutKey('cs_1'), day: '2026-12-19', method: 'stripe', cents: 2490 }], 'a sessão do Stripe não diz quem é');
  assert.deepEqual(kept('cartao-antigo'), [{ ck: checkoutKey('cs_0'), day: '2026-12-13', method: 'stripe', cents: null }]);
  assert.deepEqual(kept('sem-metodo').map((k) => [k.day, k.method, k.cents]), [['2026-12-13', 'desconhecido', null]]);
  assert.deepEqual([kept('dobro').length, kept('revogada').length, kept('cortesia').length, kept('gratis').length, kept('ninguem').length], [2, 1, 0, 0, 0]);
});

test('quem volta com a mesma compra do cartão conta uma venda só', () => {
  const { kept } = erase('cartao-antigo@x.com');
  assert.deepEqual(books(base, confirmed, kept), books(base, confirmed));
});

// ── a rota ──────────────────────────────────────────────────────────────────
const email = 'sai_1@x.com', password = 'senha-de-teste';
const hash = `aa:${scryptSync(password, 'aa', 64).toString('hex')}`;
async function remove(body: Row, tables: Row[]) {
  const limits = rateLimitRoute(new Map()), when = ago(3).toISOString(); // texto: o banco de mentira não devolve Date
  const db = new FakeNeonHttp((q) => limits(q) ?? (
    q.text.startsWith('SELECT email, nick, pass_hash, paid') ? [{ email, nick: 'Sai', pass_hash: hash, paid: true }]
      : q.text.startsWith('SELECT email, nick, paid, is_founder') ? [{ email, nick: 'Sai', paid: true, payment_method: 'pix', created_at: when }]
        : q.text.startsWith('SELECT correlation_id, created_at') ? [{ correlation_id: pixRef(email), created_at: when }]
          : q.text.startsWith("SELECT DISTINCT ON (data->>'ck')") ? [{ ck: checkoutKey(pixRef(email)), method: 'pix', cents: 2990, created_at: when }]
            : q.text.includes('information_schema') ? tables : []));
  const undo = db.install();
  const out = { code: 0, body: null as unknown };
  try {
    await account({ method: 'POST', body: { action: 'delete', token: signAccountToken(email), ...body }, headers: {} }, { status: (code) => ({ json: (b) => { out.code = code; out.body = b; } }), setHeader: () => undefined });
  } finally { undo(); }
  return { ...out, writes: db.seen.filter((q) => /^(DELETE|UPDATE|INSERT)/.test(q.text) && q.params.length > 0) };
}
const at = (t: string, c = 'email'): Row => ({ t, c });

test('rota delete: senha errada não apaga nada', async () => {
  const r = await remove({ password: 'outra' }, [at('rtm_saves')]);
  assert.deepEqual([r.code, r.writes], [403, []]);
});

test('rota delete: toda coluna de e-mail do banco é limpa, e o dinheiro fica sem a pessoa', async () => {
  const r = await remove({ password }, [
    at('rtm_accounts'), at('rtm_accounts', 'nick'), at('rtm_saves'), at('tabela_que_nem_existe_hoje'), at('rtm_access_overrides'), at('rtm_access_overrides', 'actor'),
    at('rtm_coin_orders'), at('rtm_webhook_events', 'correlation_id'), at('events', 'type'),
  ]);
  assert.deepEqual([r.code, r.body], [200, { deleted: true }]);
  const texts = r.writes.map((q) => q.text);
  assert.deepEqual(texts.filter((t) => t.startsWith('DELETE')), [
    'DELETE FROM rtm_access_overrides WHERE email = $1 AND revoked_at IS NULL', // acesso revogado continua na lista
    'DELETE FROM rtm_accounts WHERE email = $1', 'DELETE FROM rtm_saves WHERE email = $1',
    'DELETE FROM tabela_que_nem_existe_hoje WHERE email = $1', 'DELETE FROM rtm_coin_orders WHERE email = $1',
  ]);
  const order = (start: string) => texts.findIndex((t) => t.startsWith(start));
  assert.ok(order('INSERT INTO rtm_erased_sales') < order('DELETE FROM rtm_accounts'), 'a venda é guardada enquanto a conta existe');
  assert.ok(order('UPDATE rtm_coin_orders') < order('DELETE FROM rtm_coin_orders'), 'o pedido perde o e-mail em vez de sair');
  assert.ok(order("UPDATE rtm_webhook_events SET correlation_id = 'rtm-excluida'") >= 0);
  assert.equal(order('UPDATE rtm_major_leagues'), -1, 'tabela que não existe no banco não recebe comando');
  const sale = r.writes[order('INSERT INTO rtm_erased_sales')].params, funnel = r.writes[order('UPDATE events')].params;
  assert.deepEqual(sale.slice(1).map(String), ['2026-12-19', 'pix', '2990', email]);
  assert.deepEqual(funnel, [sale[0], checkoutKey(pixRef(email))], 'o funil passa a usar a mesma chave da venda');
});

test('rota delete: linha que também é de outra pessoa fica, sem o e-mail e sem o nome de quem saiu', async () => {
  const pair = ['email_a', 'email_b', 'nick_a', 'nick_b'];
  const r = await remove({ password }, [
    at('rtm_accounts'), at('sala_que_nem_existe_hoje', 'guest_email'), at('rtm_overtakes', 'victim_email'), at('rtm_overtakes', 'by_email'),
    ...pair.map((c) => at('rtm_rivalries', c)), ...pair.map((c) => at('ult_match', c)), at('rtm_ult_listings', 'seller_email'), at('rtm_ult_listings', 'buyer_email'),
    at('rtm_wl_reports'), at('rtm_wl_reports', 'opp_nick'),
  ]);
  const code = String(r.writes.find((q) => q.text.startsWith('UPDATE sala_que'))?.params[1]);
  assert.match(code, /^excluida-[0-9a-f]{16}$/);
  const swap = (t: string, ...cols: string[]) => cols.map((c) => [`UPDATE ${t} SET ${c} = $2 WHERE ${c} = $1`, email, code]);
  const nick = (t: string) => ['a', 'b'].map((s) => [`UPDATE ${t} SET nick_${s} = $2 WHERE email_${s} = $1`, email, 'Conta excluída']);
  const sent = r.writes.map((q) => [q.text, ...q.params]).filter(([t]) => /sala_|overtakes|rivalries|ult_|wl_/.test(String(t)));
  assert.deepEqual(sent, [
    ['DELETE FROM rtm_ult_listings WHERE seller_email = $1 AND buyer_email IS NULL', email], // carta sem comprador é só de quem pôs à venda
    ['UPDATE rtm_overtakes SET by_nick = $1 WHERE by_email = $2', 'Conta excluída', email],
    ['UPDATE rtm_rivalries SET pair = CASE WHEN email_a = $1 THEN $2 || email_b ELSE email_a || $3 END WHERE $4 IN (email_a, email_b)', email, `${code}|`, `|${code}`, email],
    ...nick('rtm_rivalries'), ...nick('ult_match'),
    ['UPDATE rtm_wl_reports o SET opp_nick = $1 FROM rtm_wl_reports m WHERE m.email = $2 AND o.email <> m.email AND (o.window_id, o.match_code) = (m.window_id, m.match_code)', 'Conta excluída', email],
    ...swap('sala_que_nem_existe_hoje', 'guest_email'), ...swap('rtm_overtakes', 'victim_email', 'by_email'),
    ...swap('rtm_rivalries', 'email_a', 'email_b'), ...swap('ult_match', 'email_a', 'email_b'), ...swap('rtm_ult_listings', 'seller_email', 'buyer_email'),
    ['DELETE FROM rtm_wl_reports WHERE email = $1', email],
  ], 'o nome sai enquanto a linha ainda diz de quem é');
});
