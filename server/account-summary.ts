// Resumo da conta para a própria pessoa: desde quando, o que ela pagou e o que está guardado na nuvem.
// Só mostra pagamento com prova no banco (as mesmas provas de paidMethodEvidence). Valor desconhecido vai null, nunca o preço de hoje.
import type { NeonQueryFunction } from '@neondatabase/serverless';
import { checkoutKey, productOfTier } from './purchase-event.js';

export interface AccountPayment {
  /** Marca curta da cobrança. O número dela na Woovi leva o e-mail, e não sai daqui. */
  reference: string;
  /** Unix em ms. */
  at: number;
  item: 'account' | 'coins' | 'pass';
  method: 'pix' | 'card' | 'gift';
  cents: number | null;
}
export interface AccountSummary {
  createdAt: number;
  /** Mais recente primeiro. */
  payments: AccountPayment[];
  saves: { slot: string; updatedAt: number; bytes: number }[];
}

const ms = (value: unknown): number => new Date(value as string | Date).getTime() || 0;

/** null: a conta não existe. */
export async function loadAccountSummary(sql: NeonQueryFunction<false, false>, email: string): Promise<AccountSummary | null> {
  const [accounts, cards, pix, orders, saves] = await sql.transaction([
    sql`SELECT a.created_at, a.payment_method, v.courtesy_at FROM rtm_accounts a LEFT JOIN rtm_access_overrides v ON v.email = a.email WHERE a.email=${email}`,
    sql`SELECT session_id AS corr, created_at AS at FROM rtm_payment_sessions WHERE email=${email}`,
    sql`SELECT correlation_id AS corr, min(created_at) AS at FROM rtm_webhook_events WHERE provider='woovi' AND correlation_id LIKE 'rtm-%'
      AND lower(regexp_replace(correlation_id, '-[0-9]+$', '')) = 'rtm-' || ${email}::text GROUP BY correlation_id`,
    sql`SELECT correlation_id AS corr, tier, cents, method, COALESCE(paid_at, created_at) AS at FROM rtm_coin_orders WHERE email=${email} AND status IN ('paid', 'claimed')`,
    sql`SELECT slot, updated_at::float8 AS ms, CASE WHEN data LIKE 'gz1:%' THEN split_part(left(data, 16), ':', 2)::int ELSE octet_length(data) END AS bytes FROM rtm_saves WHERE email=${email} AND data <> '' ORDER BY slot`,
  ], { readOnly: true });
  if (!accounts.length) return null;

  const [{ created_at, payment_method, courtesy_at }] = accounts,
    account = [...cards.map((r) => ({ ...r, method: 'card' as const })), ...pix.map((r) => ({ ...r, method: 'pix' as const }))] as { corr: string; at: unknown; method: 'card' | 'pix' }[],
    paid = await paidCents(sql, account.map((r) => checkoutKey(r.corr))),
    payments: AccountPayment[] = account.map(({ corr, at, method }) => ({ reference: checkoutKey(corr), at: ms(at), item: 'account', method, cents: paid.get(checkoutKey(corr)) ?? null }));
  if (courtesy_at) payments.push({ reference: 'gift', at: ms(courtesy_at), item: 'account', method: 'gift', cents: null });
  // Conta de antes de estas provas existirem: o meio de pagamento é o que ficou anotado nela.
  else if (!payments.length && payment_method)
    payments.push({ reference: 'account', at: ms(created_at), item: 'account', method: payment_method === 'pix' ? 'pix' : payment_method === 'stripe' ? 'card' : 'gift', cents: null });
  for (const o of orders)
    // Pedido de valor zero é presente da equipe.
    payments.push({ reference: checkoutKey(String(o.corr)), at: ms(o.at), item: productOfTier(String(o.tier)), method: !Number(o.cents) ? 'gift' : o.method === 'stripe' ? 'card' : 'pix', cents: Number(o.cents) || null });

  return {
    createdAt: ms(created_at),
    payments: payments.sort((a, b) => b.at - a.at),
    saves: saves.map((s) => ({ slot: String(s.slot), updatedAt: Number(s.ms), bytes: Number(s.bytes) })),
  };
}

/** O valor de cada cobrança, que o webhook deixou no funil. A tabela é da telemetria: sem ela, ninguém sabe o valor. */
async function paidCents(sql: NeonQueryFunction<false, false>, keys: string[]): Promise<Map<string, number>> {
  if (!keys.length) return new Map();
  try {
    const rows = await sql`SELECT data->>'ck' AS ck, (data->>'cents')::int AS cents FROM events WHERE type='purchase_done' AND data->>'ck' = ANY(${keys}) AND data->>'cents' ~ '^[0-9]{1,8}$'`;
    return new Map(rows.map((r) => [String(r.ck), Number(r.cents)]));
  } catch {
    return new Map();
  }
}
