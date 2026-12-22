import { createHmac, createHash, scryptSync, timingSafeEqual } from 'node:crypto';

// ── Constants ────────────────────────────────────────────────────────────────

export const DESKTOP_LICENSE_TTL_SEC = 1200;
export const DESKTOP_REFRESH_INTERVAL_MS = 600_000;

// ── Types ────────────────────────────────────────────────────────────────────

export type DesktopLicenseErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'NO_PREMIUM'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_INVALID'
  | 'DEVICE_MISMATCH'
  | 'OFFLINE_REQUIRED'
  | 'SERVER_MISCONFIGURED'
  | 'INVALID_REQUEST';

export type PlanTier = 'free' | 'premium' | 'founder' | 'admin' | 'beta';
type ActivePlan = 'premium' | 'founder' | 'admin' | 'beta';

export interface DesktopLicensePayload {
  email: string;
  nick: string | null;
  plan: ActivePlan;
  deviceHash: string;
  iat: number;
  exp: number;
}

export interface DesktopAccountInfo {
  email: string;
  nick: string | null;
  plan: PlanTier;
}

export interface EntitlementLookupResult {
  found: boolean;
  account: DesktopAccountInfo | null;
  passwordHash: string | null;
}

export type DesktopLicenseResponse =
  | { ok: true; licenseToken: string; expiresAt: number; account: DesktopAccountInfo }
  | { ok: true; action: 'status'; version: string }
  | { ok: true; action: 'verify'; account: DesktopAccountInfo; expiresAt: number }
  | { ok: false; code: DesktopLicenseErrorCode; message: string; account?: DesktopAccountInfo; upgradeUrl?: string };

// ── Helpers ──────────────────────────────────────────────────────────────────

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

// ── Public functions ─────────────────────────────────────────────────────────

export function hashDeviceId(deviceId: string): string {
  return createHash('sha256').update(deviceId.trim().toLowerCase()).digest('hex');
}

export function signDesktopLicenseToken(params: {
  email: string;
  nick: string | null;
  plan: ActivePlan;
  deviceId: string;
  secret: string;
  nowMs?: number;
  ttlSec?: number;
}): { token: string; expiresAt: number; issuedAt: number; deviceHash: string } {
  const nowMs = params.nowMs ?? Date.now();
  const ttlSec = params.ttlSec ?? DESKTOP_LICENSE_TTL_SEC;
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttlSec;
  const deviceHash = hashDeviceId(params.deviceId);

  const payload: DesktopLicensePayload = {
    email: params.email,
    nick: params.nick,
    plan: params.plan,
    deviceHash,
    iat,
    exp,
  };

  const payloadB64 = toBase64Url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = toBase64Url(
    createHmac('sha256', params.secret).update(payloadB64).digest() as Buffer,
  );

  return { token: `${payloadB64}.${sig}`, expiresAt: exp, issuedAt: iat, deviceHash };
}

export function verifyDesktopLicenseToken(
  token: string,
  deviceId: string,
  secret: string,
  nowMs?: number,
): { ok: true; payload: DesktopLicensePayload } | { ok: false; code: 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'DEVICE_MISMATCH' } {
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, code: 'TOKEN_INVALID' };

  const [payloadB64, sigB64] = parts;

  const expectedSig = createHmac('sha256', secret).update(payloadB64).digest() as Buffer;
  let actualSig: Buffer;
  try {
    actualSig = fromBase64Url(sigB64);
  } catch {
    return { ok: false, code: 'TOKEN_INVALID' };
  }

  if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
    return { ok: false, code: 'TOKEN_INVALID' };
  }

  let payload: DesktopLicensePayload;
  try {
    payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8')) as DesktopLicensePayload;
  } catch {
    return { ok: false, code: 'TOKEN_INVALID' };
  }

  const nowSec = Math.floor((nowMs ?? Date.now()) / 1000);
  if (nowSec >= payload.exp) return { ok: false, code: 'TOKEN_EXPIRED' };

  const deviceHash = hashDeviceId(deviceId);
  if (deviceHash !== payload.deviceHash) return { ok: false, code: 'DEVICE_MISMATCH' };

  return { ok: true, payload };
}

export function verifyScryptPassword(password: string, storedHash: string): boolean {
  const sepIdx = storedHash.indexOf(':');
  if (sepIdx === -1) return false;
  const salt = storedHash.slice(0, sepIdx);
  const expected = storedHash.slice(sepIdx + 1);
  const derived = (scryptSync(password, salt, 64) as Buffer).toString('hex');
  return derived === expected;
}

// ── Evaluate request (dependency-injected) ───────────────────────────────────

function isActivePlan(plan: PlanTier): plan is ActivePlan {
  return plan !== 'free';
}

export interface DesktopLicenseRequestDeps {
  lookupEntitlement(email: string): Promise<EntitlementLookupResult>;
  verifySessionToken?(sessionToken: string): Promise<{ email: string; nick: string | null } | null>;
  secret: string;
}

export type DesktopLicenseAction = 'login' | 'verify' | 'refresh' | 'status';

export interface LoginInput {
  action: 'login';
  email?: string;
  password?: string;
  sessionToken?: string;
  deviceId: string;
}

export interface TokenInput {
  action: 'verify' | 'refresh';
  licenseToken: string;
  deviceId: string;
}

export interface StatusInput {
  action: 'status';
}

export type DesktopLicenseInput = LoginInput | TokenInput | StatusInput;

export async function evaluateDesktopLicenseRequest(
  input: DesktopLicenseInput,
  deps: DesktopLicenseRequestDeps,
): Promise<DesktopLicenseResponse> {
  if (!deps.secret) {
    return { ok: false, code: 'SERVER_MISCONFIGURED', message: 'License secret not configured.' };
  }

  if (input.action === 'status') {
    return { ok: true, action: 'status', version: '1.0.0' };
  }

  if (input.action === 'login') {
    return handleLogin(input, deps);
  }

  if (input.action === 'verify' || input.action === 'refresh') {
    return handleVerifyOrRefresh(input, deps);
  }

  return { ok: false, code: 'INVALID_REQUEST', message: 'Unknown action.' };
}

async function handleLogin(
  input: LoginInput,
  deps: DesktopLicenseRequestDeps,
): Promise<DesktopLicenseResponse> {
  if (!input.deviceId) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'deviceId is required.' };
  }

  let resolvedEmail: string | undefined;
  let resolvedNick: string | null = null;

  if (input.sessionToken && deps.verifySessionToken) {
    const session = await deps.verifySessionToken(input.sessionToken);
    if (!session) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Session token is invalid or expired.' };
    }
    resolvedEmail = session.email;
    resolvedNick = session.nick;
  } else if (input.email) {
    resolvedEmail = input.email;
  }

  if (!resolvedEmail) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'email or sessionToken is required.' };
  }

  const entitlement = await deps.lookupEntitlement(resolvedEmail);

  if (!entitlement.found || !entitlement.account) {
    return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Account not found.' };
  }

  if (!input.sessionToken && input.password) {
    if (!entitlement.passwordHash) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'No password set for account.' };
    }
    if (!verifyScryptPassword(input.password, entitlement.passwordHash)) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Invalid password.' };
    }
  } else if (!input.sessionToken) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'password or sessionToken is required.' };
  }

  const account = entitlement.account;
  if (resolvedNick) account.nick = resolvedNick;

  if (!isActivePlan(account.plan)) {
    return {
      ok: false,
      code: 'NO_PREMIUM',
      message: 'Active premium subscription required.',
      account,
      upgradeUrl: 'https://roadtomajor.com.br/premium',
    };
  }

  const signed = signDesktopLicenseToken({
    email: account.email,
    nick: account.nick,
    plan: account.plan,
    deviceId: input.deviceId,
    secret: deps.secret,
  });

  return { ok: true, licenseToken: signed.token, expiresAt: signed.expiresAt, account };
}

async function handleVerifyOrRefresh(
  input: TokenInput,
  deps: DesktopLicenseRequestDeps,
): Promise<DesktopLicenseResponse> {
  if (!input.licenseToken || !input.deviceId) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'licenseToken and deviceId are required.' };
  }

  const verified = verifyDesktopLicenseToken(input.licenseToken, input.deviceId, deps.secret);
  if (!verified.ok) {
    return { ok: false, code: verified.code, message: `Token verification failed: ${verified.code}` };
  }

  const entitlement = await deps.lookupEntitlement(verified.payload.email);
  if (!entitlement.found || !entitlement.account) {
    return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Account no longer exists.' };
  }

  const account = entitlement.account;

  if (!isActivePlan(account.plan)) {
    return {
      ok: false,
      code: 'NO_PREMIUM',
      message: 'Subscription expired or downgraded.',
      account,
      upgradeUrl: 'https://roadtomajor.com.br/premium',
    };
  }

  if (input.action === 'verify') {
    return { ok: true, action: 'verify', account, expiresAt: verified.payload.exp };
  }

  const signed = signDesktopLicenseToken({
    email: account.email,
    nick: account.nick,
    plan: account.plan,
    deviceId: input.deviceId,
    secret: deps.secret,
  });

  return { ok: true, licenseToken: signed.token, expiresAt: signed.expiresAt, account };
}
