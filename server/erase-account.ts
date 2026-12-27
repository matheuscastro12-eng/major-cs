// Exclusão da conta (api/account.ts, ação delete). A política de privacidade promete tirar a pessoa do jogo e guardar
// só o registro financeiro:
// - coluna `email`: a linha é da pessoa e sai. Qualquer outra coluna de e-mail (quem comprou a carta, quem foi
//   ultrapassado, os dois lados de uma partida): a linha também é de outra pessoa, então fica, com um código no lugar
//   do e-mail. Quem diz onde há e-mail é o catálogo do banco: tabela nova não fica de fora;
// - o que foge dessa regra está em `special`;
// - a venda fica com valor, data e meio, sem o e-mail: a da conta em rtm_erased_sales, a de coins e passe no pedido;
// - a referência do Pix da conta tem o e-mail no nome e vira 'rtm-excluida'. A linha fica: é ela que impede o mesmo
//   Pix, repetido pela Woovi, de ser creditado de novo;
// - acesso revogado (reembolso, fraude) continua em rtm_access_overrides: sem essa linha, o pagamento antigo devolveria
//   o acesso a quem voltasse com o mesmo e-mail.
import { randomBytes } from 'node:crypto';
import {
  buildPeople, ensureCrmSchema, loadConfirmedSales, loadCrmSnapshot, publicMethod, spDay, type ConfirmedSale, type CrmSnapshot, type CrmSql, type ErasedSale,
} from './admin-crm.js';
import { checkoutKey } from './purchase-event.js';

const newKey = () => randomBytes(8).toString('hex');

/** As vendas da conta desta pessoa, como o CRM já contava. A chave do Pix é um hash do e-mail com a hora, que dá para
 *  confirmar por tentativa: vira outra, e `was` guarda a antiga. A do cartão vem da sessão do Stripe e fica. */
export function salesToKeep(snap: CrmSnapshot, confirmed: ConfirmedSale[], email: string): (ErasedSale & { was?: string })[] {
  const person = buildPeople(snap).find((p) => p.email === email);
  if (!person) return [];
  const cards = ((snap.sessions.find((r) => r.email === email)?.ids ?? []) as string[]).map(checkoutKey);
  const recorded = confirmed.filter((c) => person.charges.includes(c.ck));
  if (recorded.length) return recorded.map((c) => (cards.includes(c.ck) ? c : { ...c, ck: newKey(), was: c.ck }));
  if (person.method === null || person.method === 'admin') return [];
  return [{ ck: cards[0] ?? newKey(), day: person.paidAt && spDay(person.paidAt), method: publicMethod(person.method), cents: null }];
}

export async function eraseAccount(sql: CrmSql, email: string): Promise<void> {
  await ensureCrmSchema(sql);
  const [snap, confirmed, columns] = await Promise.all([
    loadCrmSnapshot(sql),
    loadConfirmedSales(sql),
    sql`SELECT quote_ident(c.table_name) AS t, quote_ident(c.column_name) AS c
        FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND b.table_type = 'BASE TABLE' AND c.data_type IN ('text', 'character varying')`,
  ]);
  const code = `excluida-${newKey()}`; // um por exclusão: os pedidos da mesma pessoa continuam juntos, sem dizer de quem
  const nobody = 'Conta excluída', league = `acc:${email}`, rate = `:${email}`;
  // o nome de quem saiu, em tabela com os dois lados (email_a e nick_a, email_b e nick_b)
  const sides = (on: string) => ['a', 'b'].map((s) => ({ on, run: sql.query(`UPDATE ${on} SET nick_${s} = $2 WHERE email_${s} = $1`, [email, nobody]) }));
  // o que foge da regra geral: dinheiro, nome ou e-mail em coluna de outro nome e a carta que ninguém comprou.
  // As tabelas que só o site anterior usava continuam no banco; onde alguma não existe, o comando dela não vai
  const special = [
    { on: 'rtm_webhook_events', run: sql`UPDATE rtm_webhook_events SET correlation_id = 'rtm-excluida' WHERE lower(regexp_replace(correlation_id, '-[0-9]+$', '')) = ${`rtm-${email}`}` },
    // também o pedido em aberto: pago depois, o aviso acha este pedido em vez de refazer um com o e-mail da cobrança
    { on: 'rtm_coin_orders', run: sql`UPDATE rtm_coin_orders SET email = ${code}, pay_ref = NULL WHERE email = ${email}` },
    { on: 'rtm_access_overrides', run: sql`DELETE FROM rtm_access_overrides WHERE email = ${email} AND revoked_at IS NULL` },
    { on: 'rtm_access_overrides', run: sql`UPDATE rtm_access_overrides SET actor = ${code} WHERE actor = ${email}` },
    // a indicação sai inteira, a de quem indicou e a de quem foi indicado: não é registro financeiro
    { on: 'rtm_referrals', run: sql`DELETE FROM rtm_referrals WHERE referred_email = ${email} OR code IN (SELECT code FROM rtm_referral_codes WHERE owner_email = ${email})` },
    { on: 'rtm_referral_codes', run: sql`DELETE FROM rtm_referral_codes WHERE owner_email = ${email}` },
    { on: 'rtm_rate_limits', run: sql`DELETE FROM rtm_rate_limits WHERE right(key, ${rate.length}) = ${rate}` },
    { on: 'rtm_liveops', run: sql`UPDATE rtm_liveops SET created_by = ${code} WHERE created_by = ${email}` },
    { on: 'rtm_pickem_prizes', run: sql`UPDATE rtm_pickem_prizes SET email = ${code}, nick = ${nobody} WHERE email = ${email}` },
    { on: 'rtm_pickem_prizes', run: sql`UPDATE rtm_pickem_prizes SET decided_by = ${code} WHERE decided_by = ${email}` },
    { on: 'rtm_ult_listings', run: sql`DELETE FROM rtm_ult_listings WHERE seller_email = ${email} AND buyer_email IS NULL` },
    { on: 'rtm_overtakes', run: sql`UPDATE rtm_overtakes SET by_nick = ${nobody} WHERE by_email = ${email}` },
    { on: 'rtm_rivalries', run: sql`UPDATE rtm_rivalries SET pair = CASE WHEN email_a = ${email} THEN ${`${code}|`} || email_b ELSE email_a || ${`|${code}`} END WHERE ${email} IN (email_a, email_b)` },
    ...sides('rtm_rivalries'), ...sides('ult_match'),
    { on: 'rtm_wl_reports', run: sql`UPDATE rtm_wl_reports o SET opp_nick = ${nobody} FROM rtm_wl_reports m WHERE m.email = ${email} AND o.email <> m.email AND (o.window_id, o.match_code) = (m.window_id, m.match_code)` },
    { on: 'rtm_community_contrib', run: sql`DELETE FROM rtm_community_contrib WHERE account_id = ${email}` },
    { on: 'rtm_major_leagues', run: sql`UPDATE rtm_major_leagues SET owner_key = ${code} WHERE owner_key = ${league}` },
    { on: 'rtm_major_league_entries', run: sql`DELETE FROM rtm_major_league_entries WHERE member_key = ${league}` },
  ];
  await sql.transaction([
    sql`SELECT 1 FROM rtm_accounts WHERE email = ${email} FOR UPDATE`, // dois pedidos juntos: o segundo espera e não acha mais a conta
    ...salesToKeep(snap, confirmed, email).flatMap((s) => [
      sql`INSERT INTO rtm_erased_sales (ck, day, method, cents) SELECT ${s.ck}, ${s.day}::date, ${s.method}, ${s.cents}::int
          WHERE EXISTS (SELECT 1 FROM rtm_accounts WHERE email = ${email}) ON CONFLICT DO NOTHING`,
      ...(s.was ? [sql`UPDATE events SET data = jsonb_set(data, '{ck}', to_jsonb(${s.ck}::text)) WHERE type = 'purchase_done' AND data->>'ck' = ${s.was}`] : []),
    ]),
    ...special.filter((s) => columns.some((c) => c.t === s.on)).map((s) => s.run),
    ...columns.filter((c) => /(^|_)email(_|$)/.test(String(c.c)) && c.t !== 'rtm_access_overrides').map((c) => (c.c === 'email'
      ? sql.query(`DELETE FROM ${c.t} WHERE email = $1`, [email])
      : sql.query(`UPDATE ${c.t} SET ${c.c} = $2 WHERE ${c.c} = $1`, [email, code]))),
  ]);
}
