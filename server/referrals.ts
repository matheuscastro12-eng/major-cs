// Indicação de amigos. As regras:
// - 1 amigo comprou a vitalícia: quem indicou ganha mais uma temporada na hora. O segundo dá mais uma;
// - 2 amigos compraram: conta vitalícia de graça 8 dias depois do segundo pagamento, porque o reembolso é de 7;
// - quem já é vitalício ganha uma conta para dar de presente a cada 2 pagantes, até 5.
// Os webhooks não sabem de nada disto: eles gravam o pagamento, e a conta é feita aqui, quando alguém pergunta.
// Só conta quem está com a conta paga agora, por cartão ou Pix, com pagamento depois da indicação. Cortesia, presente e
// acesso revogado não contam. Quem teve o próprio acesso revogado não ganha nada sozinho: vai para o suporte.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { grantPremium, type CrmSql } from './admin-crm.js';
import { mailConfigured, sendMail } from './mail.js';

export const REFUND_WAIT_DAYS = 8;
export const MAX_GIFTS = 5;
export const REVIEW_AT = 5;
const WAIT_MS = REFUND_WAIT_DAYS * 86_400_000;

// Sem i, l, o, 0 e 1: o código pode ser lido em voz alta. O prefixo separa dos outros ?ref= que os links já usam.
const LETTERS = '23456789abcdefghjkmnpqrstuvwxyz';
export const isInviteCode = (v: unknown): v is string => typeof v === 'string' && /^a-[2-9a-hjkmnp-z]{6}$/.test(v);
const newCode = () => `a-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** A caixa que recebe a carta: o que vem depois do + e, no Gmail, os pontos não fazem outro e-mail. */
export function mailbox(email: string): string {
  const [name = '', host = ''] = email.trim().toLowerCase().split('@'),
    user = name.split('+')[0];
  return /^(gmail|googlemail)\.com$/.test(host) ? `${user.replaceAll('.', '')}@gmail.com` : `${user}@${host}`;
}

/** Tabela que ainda não existe: a migration não rodou, e a indicação está desligada. */
export const referralsOff = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === '42P01';

/** Guarda quem indicou este cadastro. Nunca lança: cadastro e pagamento não dependem disto. */
export async function recordReferral(sql: CrmSql, email: string, code: unknown): Promise<void> {
  if (!isInviteCode(code)) return;
  try {
    const [owner] = await sql`SELECT owner_email FROM rtm_referral_codes WHERE code = ${code}`;
    if (!owner || mailbox(String(owner.owner_email)) === mailbox(email)) return;
    await sql`INSERT INTO rtm_referrals (referred_email, code)
      SELECT ${email}, ${code}
      WHERE NOT EXISTS (SELECT 1 FROM rtm_accounts WHERE email = ${email}) AND NOT EXISTS (SELECT 1 FROM rtm_paid_emails WHERE email = ${email})
      ON CONFLICT (referred_email) DO NOTHING`;
  } catch (e) {
    if (!referralsOff(e)) console.error('referral_record_failed', e instanceof Error ? e.message : e);
  }
}

/** O que a tela mostra. Nada aqui diz quem são os amigos. */
export interface InviteStatus {
  code: string;
  /** Amigos com a conta paga agora. */
  paid: number;
  /** Temporadas além da primeira. */
  extraSeasons: number;
  /** Quem indicou já tem a conta vitalícia, comprada ou ganha. */
  lifetime: boolean;
  /** Quando sai o próximo prêmio que já está garantido e só espera o prazo do reembolso. */
  readyAt: string | null;
  gifts: { left: number; given: number; max: number };
}

/** Quando cada amigo que conta pagou, do primeiro ao último. */
async function payments(sql: CrmSql, code: string, owner: string): Promise<number[]> {
  const rows = await sql`SELECT r.referred_email AS email, extract(epoch FROM p.at)::float8 * 1000 AS at
    FROM rtm_referrals r
    JOIN rtm_accounts a ON a.email = r.referred_email AND a.paid AND a.payment_method IN ('stripe', 'pix')
    LEFT JOIN rtm_access_overrides v ON v.email = r.referred_email
    CROSS JOIN LATERAL (SELECT max(x.at) AS at FROM (
      SELECT s.created_at AS at FROM rtm_payment_sessions s WHERE s.email = r.referred_email
      UNION ALL
      SELECT w.created_at FROM rtm_webhook_events w WHERE w.provider = 'woovi' AND w.correlation_id LIKE 'rtm-%'
        AND lower(regexp_replace(w.correlation_id, '-[0-9]+$', '')) = 'rtm-' || r.referred_email
    ) x WHERE x.at >= r.created_at AND x.at > COALESCE(v.revoked_at, '-infinity'::timestamptz)) p
    WHERE r.code = ${code} AND p.at IS NOT NULL
    ORDER BY p.at`;
  return rows.filter((r) => mailbox(String(r.email)) !== mailbox(owner)).map((r) => Number(r.at));
}

async function standing(sql: CrmSql, email: string): Promise<{ lifetime: boolean; revoked: boolean }> {
  const [r] = await sql`SELECT EXISTS (SELECT 1 FROM rtm_accounts WHERE email = ${email} AND paid) OR EXISTS (SELECT 1 FROM rtm_paid_emails WHERE email = ${email}) AS lifetime,
    EXISTS (SELECT 1 FROM rtm_access_overrides WHERE email = ${email} AND revoked_at IS NOT NULL) AS revoked`;
  // Quem foi revogado e pagou de novo está ativo.
  return { lifetime: Boolean(r.lifetime), revoked: Boolean(r.revoked) && !r.lifetime };
}

/** O e-mail diz como entrar: a conta que nasce de um prêmio não tem senha. */
async function tell(email: string, gift: boolean): Promise<void> {
  if (!mailConfigured()) return;
  await sendMail({
    to: email,
    subject: gift ? 'Você ganhou uma conta vitalícia no Road to Major' : 'Sua conta vitalícia do Road to Major saiu',
    text: `${gift ? 'Um amigo te deu de presente a conta vitalícia do Road to Major.' : 'Dois amigos seus compraram a conta vitalícia, e a sua saiu de graça.'}\n\nPara entrar, abra https://roadtomajor.com.br/#entrar/senha, escreva este e-mail e crie a sua senha com o código que chega aqui.\n\nSe você não conhece o jogo, ignore este e-mail.`,
  }).catch(() => false);
}

/** Confere os pagamentos, entrega o que já venceu o prazo e devolve o placar. null: esta pessoa não tem código. */
export async function inviteStatus(sql: CrmSql, owner: string, now = Date.now()): Promise<InviteStatus | null> {
  const [row] = await sql`SELECT code, rewarded_at, gifts_given, review_at FROM rtm_referral_codes WHERE owner_email = ${owner}`;
  if (!row) return null;
  const code = String(row.code),
    [dates, who] = await Promise.all([payments(sql, code, owner), standing(sql, owner)]),
    /** Cada par conta a partir do segundo pagamento dele. */
    pairs = dates.filter((_, i) => i % 2 === 1).map((at) => at + WAIT_MS),
    due = pairs.filter((at) => at <= now).length;
  let { lifetime } = who,
    rewarded = row.rewarded_at !== null;
  if (due > 0 && !lifetime && !rewarded && !who.revoked) {
    const [won] = await sql`UPDATE rtm_referral_codes SET rewarded_at = now() WHERE code = ${code} AND rewarded_at IS NULL RETURNING code`;
    if (won) {
      try {
        await grantPremium(sql, owner, `indicacao:${code}`);
      } catch (e) {
        await sql`UPDATE rtm_referral_codes SET rewarded_at = NULL WHERE code = ${code}`;
        throw e;
      }
      await tell(owner, false);
    }
    lifetime = rewarded = true;
  }
  if (dates.length >= REVIEW_AT && row.review_at === null) {
    await sql`UPDATE rtm_referral_codes SET review_at = now() WHERE code = ${code} AND review_at IS NULL`;
    console.warn('referral_review', code, dates.length);
  }
  const given = Number(row.gifts_given),
    earned = lifetime ? Math.min(MAX_GIFTS, Math.max(0, due - (rewarded ? 1 : 0))) : 0,
    // Depois do último presente, não há mais o que esperar.
    more = !who.revoked && (lifetime ? earned < MAX_GIFTS : !rewarded),
    next = pairs[due];
  return {
    code,
    paid: dates.length,
    extraSeasons: who.revoked ? 0 : Math.min(2, dates.length),
    lifetime,
    readyAt: more && next ? new Date(next).toISOString() : null,
    gifts: { left: Math.max(0, earned - given), given, max: MAX_GIFTS },
  };
}

/** Entrega o que venceu para quem não voltou ao aparelho em que criou o link. Quem chama limita a frequência. */
export async function settleDue(sql: CrmSql): Promise<void> {
  const due = await sql`SELECT c.owner_email FROM rtm_referral_codes c
    JOIN rtm_referrals r ON r.code = c.code
    JOIN rtm_accounts a ON a.email = r.referred_email AND a.paid AND a.payment_method IN ('stripe', 'pix')
    WHERE c.rewarded_at IS NULL AND NOT EXISTS (SELECT 1 FROM rtm_paid_emails p WHERE p.email = c.owner_email)
      AND NOT EXISTS (SELECT 1 FROM rtm_access_overrides v WHERE v.email = c.owner_email AND v.revoked_at IS NOT NULL)
    GROUP BY c.owner_email HAVING count(*) > 1 ORDER BY min(r.created_at) LIMIT 20`;
  for (const { owner_email } of due) await inviteStatus(sql, String(owner_email));
}

/** Garante o código desta pessoa. true: nasceu agora. */
async function codeFor(sql: CrmSql, email: string, secretHash: string | null): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    const made = await sql`INSERT INTO rtm_referral_codes (code, owner_email, secret_hash) VALUES (${newCode()}, ${email}, ${secretHash}) ON CONFLICT DO NOTHING RETURNING code`;
    if (made.length) return true;
    // Ou a pessoa já tem código, ou o sorteio repetiu um: aí sorteia de novo.
    if ((await sql`SELECT 1 FROM rtm_referral_codes WHERE owner_email = ${email}`).length) return false;
  }
  throw new Error('sem código de indicação livre');
}

export type InviteReply = { status: number; body: Record<string, unknown> };
const no = (status: number, error: string, more: Record<string, unknown> = {}): InviteReply => ({ status, body: { error, ...more } });

/**
 * Abre ou lê o link de quem pergunta. Com a conta paga aberta, o link é dela. Sem conta, basta um e-mail: a chave que volta
 * fica no aparelho e é ela que mostra o progresso depois.
 */
export async function openInvite(sql: CrmSql, ask: { account: string | null; email: string; code: unknown; secret: unknown; /** Já respondeu que foram pedidos demais. */ tooMany: () => Promise<boolean> }): Promise<InviteReply | null> {
  if (ask.account) {
    await codeFor(sql, ask.account, null);
    return { status: 200, body: { ...(await inviteStatus(sql, ask.account)) } };
  }
  if (isInviteCode(ask.code) && typeof ask.secret === 'string') {
    const [row] = await sql`SELECT owner_email, secret_hash FROM rtm_referral_codes WHERE code = ${ask.code}`,
      want = Buffer.from(String(row?.secret_hash ?? '')),
      got = Buffer.from(hashOf(ask.secret));
    if (!row || want.length !== got.length || !timingSafeEqual(want, got)) return no(403, 'Este link não é deste aparelho.', { lost: true });
    return { status: 200, body: { ...(await inviteStatus(sql, String(row.owner_email))) } };
  }
  if (!ask.email) {
    await sql`SELECT 1 FROM rtm_referral_codes LIMIT 1`; // só para saber se a indicação está ligada
    return { status: 200, body: { on: true } };
  }
  if (!/^\S+@\S+\.\S+$/.test(ask.email)) return no(400, 'E-mail inválido.');
  if (await ask.tooMany()) return null;
  if ((await standing(sql, ask.email)).lifetime) return no(409, 'Esse e-mail já tem conta. Entre nela para ver o seu link.', { login: true });
  const secret = randomBytes(24).toString('hex');
  if (!(await codeFor(sql, ask.email, hashOf(secret)))) return no(409, 'Esse e-mail já tem um link, criado em outro aparelho.', { taken: true });
  return { status: 200, body: { ...(await inviteStatus(sql, ask.email)), secret } };
}

/** Dá uma conta vitalícia a um amigo. Reserva o presente antes, para dois cliques não darem dois. */
export async function giveAccount(sql: CrmSql, owner: string, friend: string): Promise<InviteReply> {
  const at = await inviteStatus(sql, owner);
  if (!/^\S+@\S+\.\S+$/.test(friend)) return no(400, 'E-mail inválido.');
  if (!at || !at.lifetime || !at.gifts.left) return no(409, 'Você ainda não tem uma conta para dar.', { empty: true });
  const to = await standing(sql, friend);
  if (to.lifetime) return no(409, 'Esse e-mail já tem conta.', { has: true });
  if (to.revoked || mailbox(friend) === mailbox(owner)) return no(409, 'Esse e-mail não pode receber o presente.', { blocked: true });
  const claimed = await sql`UPDATE rtm_referral_codes SET gifts_given = gifts_given + 1 WHERE code = ${at.code} AND gifts_given = ${at.gifts.given} RETURNING code`;
  if (!claimed.length) return no(409, 'Você ainda não tem uma conta para dar.', { empty: true });
  try {
    await grantPremium(sql, friend, `presente:${at.code}`);
  } catch (e) {
    await sql`UPDATE rtm_referral_codes SET gifts_given = gifts_given - 1 WHERE code = ${at.code}`;
    throw e;
  }
  await tell(friend, true);
  return { status: 200, body: { ...(await inviteStatus(sql, owner)) } };
}

/** O que a exportação de dados leva. Sem a migration, nada. */
export async function exportReferrals(sql: CrmSql, email: string): Promise<Record<string, unknown> | null> {
  try {
    const [[mine], [by]] = await Promise.all([
      sql`SELECT code, created_at, rewarded_at, gifts_given FROM rtm_referral_codes WHERE owner_email = ${email}`,
      sql`SELECT code, created_at FROM rtm_referrals WHERE referred_email = ${email}`,
    ]);
    return { myLink: mine ?? null, invitedBy: by ?? null };
  } catch (e) {
    if (referralsOff(e)) return null;
    throw e;
  }
}

export interface ReferralRow { code: string; email: string; invited: number; paid: number; gifts: number; rewardedAt: string | null; reviewAt: string | null }
/** Para o CRM: os códigos com mais pagantes primeiro. null: a migration não rodou. */
export async function listReferrals(sql: CrmSql): Promise<ReferralRow[] | null> {
  try {
    const rows = await sql`SELECT c.code, c.owner_email, c.gifts_given, c.rewarded_at, c.review_at, count(r.code)::int AS invited,
        count(a.email) FILTER (WHERE a.paid AND a.payment_method IN ('stripe', 'pix'))::int AS paid
      FROM rtm_referral_codes c LEFT JOIN rtm_referrals r ON r.code = c.code LEFT JOIN rtm_accounts a ON a.email = r.referred_email
      GROUP BY c.code HAVING count(r.code) > 0 ORDER BY paid DESC, invited DESC, c.code LIMIT 100`;
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    return rows.map((r) => ({ code: String(r.code), email: String(r.owner_email), invited: Number(r.invited), paid: Number(r.paid), gifts: Number(r.gifts_given), rewardedAt: iso(r.rewarded_at), reviewAt: iso(r.review_at) }));
  } catch (e) {
    if (referralsOff(e)) return null;
    throw e;
  }
}
