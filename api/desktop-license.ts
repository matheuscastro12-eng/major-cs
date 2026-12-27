import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import {
  evaluateDesktopLicenseRequest,
  type DesktopLicenseErrorCode,
  type DesktopLicenseResponse,
  type EntitlementLookupResult,
} from '../server/desktop-license.js';
import { parseJsonBody } from '../server/http.js';
import { sessionEmail } from '../server/session.js';
import { clientIp, loginRules, rateLimitHit, type RateSql } from '../server/rate-limit.js';

type Sql = NeonQueryFunction<false, false>;

interface Res {
  status: (code: number) => { json: (body: unknown) => void; end: (s?: string) => void };
  setHeader: (k: string, v: string | string[]) => void;
}

const ALLOWED_ORIGINS = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
];

function corsOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  if (ALLOWED_ORIGINS.includes(origin)) return origin;
  if (/^http:\/\/localhost(:\d+)?$/.test(origin)) return origin;
  return null;
}

function setCors(res: Res, origin: string | undefined) {
  const allowed = corsOrigin(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', allowed);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

// Mesma regra do login do site: vale quem está pago na conta ou na lista de e-mails pagos.
// Banco fora do ar sobe como erro: virar "conta não encontrada" mandaria o assinante trocar de senha à toa.
async function lookupEntitlementFromDb(sql: Sql, email: string): Promise<EntitlementLookupResult> {
  const lowerEmail = email.toLowerCase().trim();
  const rows = await sql`SELECT nick, pass_hash, is_founder, is_admin,
      (paid OR EXISTS (SELECT 1 FROM rtm_paid_emails p WHERE p.email = rtm_accounts.email)) AS paid
    FROM rtm_accounts WHERE email=${lowerEmail}`;
  const row = rows[0];
  if (!row) return { found: false, account: null, passwordHash: null };
  const plan = row.is_admin ? 'admin' : !row.paid ? 'free' : row.is_founder ? 'founder' : 'premium';
  return { found: true, account: { email: lowerEmail, nick: row.nick ? String(row.nick) : null, plan }, passwordHash: String(row.pass_hash) };
}

const STATUS_MAP: Record<string, number> = {
  INVALID_CREDENTIALS: 401,
  NO_PREMIUM: 403,
  TOKEN_EXPIRED: 401,
  TOKEN_INVALID: 401,
  DEVICE_MISMATCH: 403,
  OFFLINE_REQUIRED: 503,
  SERVER_MISCONFIGURED: 500,
  INVALID_REQUEST: 400,
};

function httpStatus(code: DesktopLicenseErrorCode | undefined): number {
  return (code && STATUS_MAP[code]) || 400;
}

export default async function handler(
  req: { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> },
  res: Res,
) {
  res.setHeader('Cache-Control', 'no-store');
  const origin = Array.isArray(req.headers?.origin) ? req.headers.origin[0] : req.headers?.origin;
  setCors(res, origin);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const secret = process.env.DESKTOP_LICENSE_SECRET ?? process.env.APP_SECRET;
  if (!secret) {
    res.status(500).json({ ok: false, code: 'SERVER_MISCONFIGURED' as const });
    return;
  }

  const dbUrl = process.env.DATABASE_URL?.replace(/^\uFEFF/, '').trim();
  const sql = dbUrl ? neon(dbUrl) : null;

  const parsed = parseJsonBody(req.body);
  if (!parsed) {
    res.status(400).json({ ok: false, code: 'INVALID_REQUEST' as const });
    return;
  }
  const text = (key: string): string => (typeof parsed[key] === 'string' ? parsed[key] : '');
  const action = text('action') || 'status';
  const email = text('email').toLowerCase().trim();

  const authHeader = Array.isArray(req.headers?.authorization) ? req.headers.authorization[0] : req.headers?.authorization;
  const sessionToken = text('sessionToken') || (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '');

  try {
    if (action === 'login') {
      const rate = await rateLimitHit(sql as unknown as RateSql | null, loginRules(clientIp(req.headers), email));
      if (rate.limited) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({ ok: false, code: 'INVALID_REQUEST', message: 'Muitas tentativas. Espere alguns minutos e tente de novo.' });
        return;
      }
    }
    const input = { action, email, password: text('password'), deviceId: text('deviceId'), licenseToken: text('licenseToken'), sessionToken };
    const result: DesktopLicenseResponse = await evaluateDesktopLicenseRequest(
      input as Parameters<typeof evaluateDesktopLicenseRequest>[0],
      {
        secret,
        lookupEntitlement: async (email: string): Promise<EntitlementLookupResult> => {
          if (!sql) throw new Error('DATABASE_URL não configurada');
          return lookupEntitlementFromDb(sql, email);
        },
        // O token aceito é o da conta do site, com as mesmas regras de sessão (server/session.ts).
        verifySessionToken: sql
          ? async (token: string): Promise<{ email: string; nick: string | null } | null> => {
              const email = await sessionEmail(sql, token);
              return email ? { email, nick: null } : null;
            }
          : undefined,
      },
    );

    if (result.ok) {
      res.status(200).json(result);
    } else {
      res.status(httpStatus(result.code)).json(result);
    }
  } catch (error) {
    console.error('desktop_license_failed', error instanceof Error ? error.message : error);
    res.status(503).json({ ok: false, code: 'OFFLINE_REQUIRED', message: 'O servidor não respondeu agora. Tente de novo em instantes.' });
  }
}
