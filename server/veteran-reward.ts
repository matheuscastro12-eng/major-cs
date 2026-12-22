// Recompensa de veterano da v3: quem já tinha conta (ou save na nuvem) antes do
// lançamento ganha um item visual e um pack do Ultimate, UMA vez por conta.
//
// A entrega é uma linha no ledger que já existe (rtm_ult_ledger, op_id fixo).
// O UNIQUE (email, op_id) decide a corrida: dois pedidos juntos, ou dois
// aparelhos, gravam uma linha só. A linha guarda o claimId do navegador que
// chegou primeiro, e só ele recebe o pack (repetir o pedido devolve o mesmo:
// resposta perdida na rede não perde o prêmio). O item visual volta em qualquer
// aparelho da conta, porque não vale moeda nem força.
//
// Nada aqui lê, altera ou apaga os saves antigos.
import type { SqlTag } from './ultimate-economy.js';

export const VETERAN_OP_ID = 'veteran:v3';
/** Id em UT_VETERAN_COSMETICS (src/v3/engine/ut/cosmetics.ts). */
export const VETERAN_COSMETIC_ID = 'luva-pioneiro';
/** Id em UT_PACK_CATALOG (src/v3/engine/ut/store.ts). */
export const VETERAN_PACK_ID = 'OURO_RMR';

/** VETERAN_CUTOFF: data e hora ISO com fuso do lançamento da v3. Ausente ou inválida = null (ninguém recebe ainda). */
export function veteranCutoff(raw = process.env.VETERAN_CUTOFF): Date | null {
  const value = raw?.replace(/^\uFEFF/, '').trim() ?? '';
  // Sem fuso, o corte mudaria conforme o relógio do servidor.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const validClaimId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{16,64}$/.test(v);

export type VeteranClaim = { veteran: false } | { veteran: true; cosmeticId: string; packId: string; pack: boolean };

export async function claimVeteranReward(sql: SqlTag, email: string, claimId: string, cutoff: Date): Promise<VeteranClaim> {
  const meta = JSON.stringify({ src: 'veteran-v3', claimId, cosmeticId: VETERAN_COSMETIC_ID, packId: VETERAN_PACK_ID });
  await sql`INSERT INTO rtm_ult_ledger (email, op_id, kind, credits_delta, meta)
    SELECT ${email}, ${VETERAN_OP_ID}, 'grant', 0, ${meta}::jsonb
    WHERE EXISTS (SELECT 1 FROM rtm_accounts WHERE email=${email} AND created_at < ${cutoff.toISOString()}::timestamptz)
       OR EXISTS (SELECT 1 FROM rtm_saves WHERE email=${email} AND updated_at > 0 AND updated_at < ${cutoff.getTime()}::bigint)
    ON CONFLICT (email, op_id) DO NOTHING`;
  // Leitura separada: quem perdeu a corrida precisa ver a linha do vencedor.
  const rows = await sql`SELECT meta FROM rtm_ult_ledger WHERE email=${email} AND op_id=${VETERAN_OP_ID}`;
  if (!rows.length) return { veteran: false };
  const won = (rows[0].meta && typeof rows[0].meta === 'object' ? rows[0].meta : {}) as Record<string, unknown>;
  return { veteran: true, cosmeticId: String(won.cosmeticId ?? ''), packId: String(won.packId ?? ''), pack: won.claimId === claimId };
}
