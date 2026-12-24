import { neon } from '@neondatabase/serverless';
import {
  evaluateDesktopLicenseRequest,
  type DesktopLicenseErrorCode,
  type DesktopLicenseResponse,
  type EntitlementLookupResult,
} from '../server/desktop-license.js';

interface Res {
  status: (code: number) => { json: (body: unknown) => void; end: (s?: string) => void };
  setHeader: (k: string, v: string | string[]) => void;
}

type PlanString = 'premium' | 'founder' | 'admin' | 'beta' | 'free';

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

async function lookupEntitlementFromDb(
  sql: ReturnType<typeof neon>,
  email: string,
): Promise<EntitlementLookupResult> {
  const lowerEmail = email.toLowerCase().trim();

  let accountRow: Record<string, unknown> | undefined;
  try {
    const rows = await sql`SELECT nick, plan, password_hash FROM rtm_accounts WHERE LOWER(email) = ${lowerEmail} LIMIT 1`;
    accountRow = rows[0] as Record<string, unknown> | undefined;
  } catch {
    // table may not exist
  }

  let overrideRow: Record<string, unknown> | undefined;
  try {
    const rows = await sql`SELECT plan FROM rtm_access_overrides WHERE LOWER(email) = ${lowerEmail} AND active = true LIMIT 1`;
    overrideRow = rows[0] as Record<string, unknown> | undefined;
  } catch {
    // table may not exist
  }

  let paidRow: Record<string, unknown> | undefined;
  try {
    const rows = await sql`SELECT plan, expires_at FROM rtm_paid_emails WHERE LOWER(email) = ${lowerEmail} LIMIT 1`;
    paidRow = rows[0] as Record<string, unknown> | undefined;
  } catch {
    // table may not exist
  }

  if (!accountRow && !overrideRow && !paidRow) {
    return { found: false, account: null, passwordHash: null };
  }

  const nick = (accountRow?.nick as string | null) ?? null;
  const passwordHash = (accountRow?.password_hash as string | null) ?? null;

  let plan: PlanString = 'free';

  if (overrideRow) {
    const p = overrideRow.plan as string;
    if (p === 'admin' || p === 'founder' || p === 'premium' || p === 'beta') plan = p;
  }

  if (plan === 'free' && paidRow) {
    const p = paidRow.plan as string;
    const expiresAt = paidRow.expires_at ? new Date(paidRow.expires_at as string) : null;
    const active = !expiresAt || expiresAt.getTime() > Date.now();
    if (active && (p === 'premium' || p === 'founder' || p === 'admin' || p === 'beta')) plan = p;
  }

  if (plan === 'free' && accountRow) {
    const p = (accountRow.plan as string) ?? 'free';
    if (p === 'premium' || p === 'founder' || p === 'admin' || p === 'beta') plan = p;
  }

  return { found: true, account: { email: lowerEmail, nick, plan }, passwordHash };
}

async function lookupViaSupabase(
  supabaseUrl: string,
  supabaseKey: string,
  bearerToken: string,
  sql: ReturnType<typeof neon> | null,
): Promise<{ email: string; nick: string | null } | null> {
  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${bearerToken}`, apikey: supabaseKey },
  });
  if (!resp.ok) return null;
  const user = (await resp.json()) as {
    email?: string;
    user_metadata?: { nick?: string };
    app_metadata?: { nick?: string };
  };
  if (!user.email) return null;
  const nick = user.user_metadata?.nick ?? user.app_metadata?.nick ?? null;

  if (sql) {
    const existing = await lookupEntitlementFromDb(sql, user.email);
    if (existing) return { email: user.email, nick: nick ?? existing.nick };
  }
  return { email: user.email, nick };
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
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/^\uFEFF/, '').trim();
  const supabaseKey = process.env.SUPABASE_ANON_KEY?.replace(/^\uFEFF/, '').trim();

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as {
    action?: string;
    email?: string;
    password?: string;
    deviceId?: string;
    licenseToken?: string;
    sessionToken?: string;
  };

  const authHeader = Array.isArray(req.headers?.authorization) ? req.headers.authorization[0] : req.headers?.authorization;
  const bearerToken = body.sessionToken ?? (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined);

  try {
    const input = {
      action: (body.action ?? 'status') as 'login' | 'verify' | 'refresh' | 'status',
      email: body.email,
      password: body.password,
      deviceId: body.deviceId ?? '',
      licenseToken: body.licenseToken ?? '',
      sessionToken: bearerToken,
    };
    const result: DesktopLicenseResponse = await evaluateDesktopLicenseRequest(
      input as Parameters<typeof evaluateDesktopLicenseRequest>[0],
      {
        secret,
        lookupEntitlement: async (email: string): Promise<EntitlementLookupResult> => {
          if (!sql) return { found: false, account: null, passwordHash: null };
          return lookupEntitlementFromDb(sql, email);
        },
        verifySessionToken: (supabaseUrl && supabaseKey)
          ? async (token: string): Promise<{ email: string; nick: string | null } | null> => {
              return lookupViaSupabase(supabaseUrl, supabaseKey, token, sql);
            }
          : undefined,
      },
    );

    if (result.ok) {
      res.status(200).json(result);
    } else {
      res.status(httpStatus(result.code)).json(result);
    }
  } catch (e) {
    res.status(500).json({ ok: false, code: 'SERVER_MISCONFIGURED', error: String(e) });
  }
}
