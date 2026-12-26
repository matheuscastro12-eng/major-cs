// Sessão de conta ligada à credencial que a criou.
//
// O token de conta continua "email|exp" assinado (server/auth.ts) e ganha um
// terceiro campo opcional: a marca da credencial (hash da senha, ou da chave de
// configuração) que estava no cadastro quando o token foi emitido. Quem lê só
// os dois primeiros campos (versão anterior do site) continua aceitando.
//
// Quando um cadastro pendente vira conta paga, o e-mail ganha um piso de sessão
// (rtm_session_floor): a hora e a marca da credencial que a conta herdou do
// cadastro. Token emitido antes do piso só segue valendo com essa marca; token
// emitido depois vale como sempre. Troca de senha pelo código do e-mail ou pelo
// suporte sobe o piso sem marca: toda sessão anterior termina. Conta que nunca
// passou por isso não tem piso e nenhuma sessão dela muda.
import { createHash, randomBytes } from 'node:crypto';
import { ACCOUNT_TOKEN_TTL_SEC, signAccountToken, verifyAccountToken } from './auth.js';
import { SETUP_PREFIX } from './setup-password.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = any;

export const sessionFloorDdl = (sql: Sql) =>
  sql`CREATE TABLE IF NOT EXISTS rtm_session_floor (email TEXT PRIMARY KEY, not_before TIMESTAMPTZ NOT NULL, tag TEXT)`;

/** marca curta da credencial guardada (pass_hash). Vazia sem credencial. */
export function credentialTag(passHash: unknown): string {
  const h = typeof passHash === 'string' ? passHash : '';
  if (!h) return '';
  return createHash('sha256').update(`rtm-cred|${h}`).digest('base64url').slice(0, 16);
}

/** token de conta com a marca da credencial atual */
export function issueAccountToken(email: string, passHash: unknown): string {
  return signAccountToken(email, ACCOUNT_TOKEN_TTL_SEC, credentialTag(passHash));
}

/** credencial que ninguém conhece: nenhuma senha nem chave de configuração casa com ela
 *  (sem o "sal:" que a verificação exige). A dona define a senha pela recuperação ou pelo suporte. */
export function unknownCredential(): string {
  return `${SETUP_PREFIX}none-${randomBytes(24).toString('hex')}`;
}

export function readTokenParts(token: string): { email: string; iat: number; tag: string } | null {
  const email = verifyAccountToken(token);
  if (!email) return null;
  const body = Buffer.from(String(token).split('.')[0] ?? '', 'base64url').toString();
  const parts = body.split('|');
  return { email, iat: Number(parts[1]) - ACCOUNT_TOKEN_TTL_SEC, tag: parts[2] ?? '' };
}

/** regra pura: o token ainda vale diante do piso? Antes do piso, só com a marca da credencial que ficou com a conta
 *  no pagamento (floor.tag) ou da credencial que a conta tem agora (currentTag: só quem a tem recebe token dela). */
export function sessionAllowed(t: { iat: number; tag: string }, floor: { at: number; tag: string } | null, currentTag = ''): boolean {
  if (!floor) return true;
  // iat tem segundos inteiros: o token do mesmo segundo do piso não passa por aqui (só pela marca)
  if (t.iat > floor.at) return true;
  return t.tag !== '' && (t.tag === floor.tag || t.tag === currentTag);
}

/** e-mail da sessão, ou null (assinatura inválida, vencida, ou anterior ao piso sem a marca da credencial) */
export async function sessionEmail(sql: Sql, token: string): Promise<string | null> {
  const t = readTokenParts(String(token ?? ''));
  if (!t) return null;
  let rows: Array<Record<string, unknown>> = [];
  try {
    rows = await sql`SELECT EXTRACT(EPOCH FROM not_before)::float8 AS at, tag FROM rtm_session_floor WHERE email=${t.email}`;
  } catch (error) {
    // tabela ainda não criada: nenhum e-mail tem piso
    if (!/rtm_session_floor/.test(String((error as Error)?.message ?? ''))) throw error;
  }
  if (!rows.length) return t.email;
  const floor = { at: Number(rows[0].at), tag: String(rows[0].tag ?? '') };
  if (sessionAllowed(t, floor)) return t.email;
  if (!t.tag) return null;
  const cred = await sql`SELECT pass_hash FROM rtm_accounts WHERE email=${t.email}
    UNION ALL SELECT pass_hash FROM rtm_pending_signups WHERE email=${t.email} LIMIT 1`;
  return sessionAllowed(t, floor, credentialTag(cred[0]?.pass_hash)) ? t.email : null;
}

/** a mesma marca de credentialTag, calculada no banco sobre a coluna pass_hash */
const TAG_SQL = `substr(translate(encode(sha256(convert_to('rtm-cred|' || pass_hash, 'UTF8')), 'base64'), '+/', '-_'), 1, 16)`;

/** sobe o piso do e-mail para agora, sem marca: toda sessão anterior termina. Statement para transação. */
export const raiseSessionFloor = (sql: Sql, email: string) =>
  sql`INSERT INTO rtm_session_floor (email, not_before, tag) VALUES (${email}, now(), NULL)
      ON CONFLICT (email) DO UPDATE SET not_before = GREATEST(rtm_session_floor.not_before, EXCLUDED.not_before), tag = NULL`;

/** piso da promoção do cadastro pendente (só se ele ainda existe). keepCredential: a conta herda a senha do
 *  cadastro, e as sessões emitidas para ela seguem; sem isso, nenhuma sessão anterior segue. */
export const raiseSessionFloorIfPending = (sql: Sql, email: string, keepCredential = true) =>
  sql.query(`INSERT INTO rtm_session_floor (email, not_before, tag)
      SELECT email, now(), CASE WHEN $2::boolean THEN ${TAG_SQL} END FROM rtm_pending_signups WHERE email=$1
      ON CONFLICT (email) DO UPDATE SET not_before = GREATEST(rtm_session_floor.not_before, EXCLUDED.not_before), tag = EXCLUDED.tag`,
  [email, keepCredential]);
