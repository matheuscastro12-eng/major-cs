import { scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  hashDeviceId,
  signDesktopLicenseToken,
  verifyDesktopLicenseToken,
  verifyScryptPassword,
  evaluateDesktopLicenseRequest,
  DESKTOP_LICENSE_TTL_SEC,
} from '../server/desktop-license.ts';
import type {
  DesktopLicenseRequestDeps,
  EntitlementLookupResult,
  DesktopLicenseResponse,
} from '../server/desktop-license.ts';

const SECRET = 'test-secret-key-32bytes-longenough';
const DEVICE = 'My-Desktop-PC';
const EMAIL = 'player@example.com';
const NICK = 'ProPlayer';

function makePasswordHash(password: string, salt: string): string {
  const derived = (scryptSync(password, salt, 64) as Buffer).toString('hex');
  return `${salt}:${derived}`;
}

const SALT = 'randomsalt123';
const PASSWORD = 'hunter2';
const STORED_HASH = makePasswordHash(PASSWORD, SALT);

function premiumAccount(plan: 'premium' | 'founder' | 'admin' | 'beta' = 'premium'): EntitlementLookupResult {
  return {
    found: true,
    account: { email: EMAIL, nick: NICK, plan },
    passwordHash: STORED_HASH,
  };
}

function freeAccount(): EntitlementLookupResult {
  return { found: true, account: { email: EMAIL, nick: NICK, plan: 'free' }, passwordHash: STORED_HASH };
}

function notFound(): EntitlementLookupResult {
  return { found: false, account: null, passwordHash: null };
}

function makeDeps(entitlement: EntitlementLookupResult, extra?: Partial<DesktopLicenseRequestDeps>): DesktopLicenseRequestDeps {
  return {
    lookupEntitlement: async () => entitlement,
    secret: SECRET,
    ...extra,
  };
}

// ── hashDeviceId ────────────────────────────────────────────────────────

describe('hashDeviceId', () => {
  it('normalizes whitespace and case before hashing', () => {
    const a = hashDeviceId('  My-Desktop-PC  ');
    const b = hashDeviceId('my-desktop-pc');
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('produces hex string', () => {
    expect(hashDeviceId('x')).toMatch(/^[0-9a-f]{64}$/);
  });
});

// ── signDesktopLicenseToken ─────────────────────────────────────────────

describe('signDesktopLicenseToken', () => {
  it('creates a token with two base64url parts', () => {
    const { token } = signDesktopLicenseToken({
      email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET,
    });
    const parts = token.split('.');
    expect(parts).toHaveLength(2);
    expect(parts[0].length).toBeGreaterThan(10);
  });

  it('sets correct expiry based on TTL', () => {
    const now = 1_700_000_000_000;
    const { expiresAt, issuedAt } = signDesktopLicenseToken({
      email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET, nowMs: now,
    });
    expect(issuedAt).toBe(Math.floor(now / 1000));
    expect(expiresAt).toBe(issuedAt + DESKTOP_LICENSE_TTL_SEC);
  });
});

// ── verifyDesktopLicenseToken ───────────────────────────────────────────

describe('verifyDesktopLicenseToken', () => {
  const now = 1_700_000_000_000;

  it('accepts a valid token', () => {
    const { token } = signDesktopLicenseToken({
      email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET, nowMs: now,
    });
    const result = verifyDesktopLicenseToken(token, DEVICE, SECRET, now + 5000);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.email).toBe(EMAIL);
      expect(result.payload.plan).toBe('premium');
    }
  });

  it('rejects tampered signature', () => {
    const { token } = signDesktopLicenseToken({
      email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET, nowMs: now,
    });
    const tampered = token.slice(0, -3) + 'XYZ';
    const result = verifyDesktopLicenseToken(tampered, DEVICE, SECRET, now + 5000);
    expect(result).toEqual({ ok: false, code: 'TOKEN_INVALID' });
  });

  it('rejects expired token', () => {
    const { token } = signDesktopLicenseToken({
      email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET, nowMs: now,
    });
    const farFuture = now + (DESKTOP_LICENSE_TTL_SEC + 1) * 1000;
    const result = verifyDesktopLicenseToken(token, DEVICE, SECRET, farFuture);
    expect(result).toEqual({ ok: false, code: 'TOKEN_EXPIRED' });
  });

  it('rejects device mismatch', () => {
    const { token } = signDesktopLicenseToken({
      email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET, nowMs: now,
    });
    const result = verifyDesktopLicenseToken(token, 'other-device', SECRET, now + 5000);
    expect(result).toEqual({ ok: false, code: 'DEVICE_MISMATCH' });
  });
});

// ── verifyScryptPassword ────────────────────────────────────────────────

describe('verifyScryptPassword', () => {
  it('verifies correct password', () => {
    expect(verifyScryptPassword(PASSWORD, STORED_HASH)).toBe(true);
  });

  it('rejects wrong password', () => {
    expect(verifyScryptPassword('wrongpass', STORED_HASH)).toBe(false);
  });

  it('rejects malformed hash (no colon)', () => {
    expect(verifyScryptPassword(PASSWORD, 'nocolonhere')).toBe(false);
  });
});

// ── evaluateDesktopLicenseRequest ───────────────────────────────────────

describe('evaluateDesktopLicenseRequest', () => {
  it('returns SERVER_MISCONFIGURED when secret is empty', async () => {
    const result = await evaluateDesktopLicenseRequest(
      { action: 'login', email: EMAIL, password: PASSWORD, deviceId: DEVICE },
      { lookupEntitlement: async () => premiumAccount(), secret: '' },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('SERVER_MISCONFIGURED');
  });

  it('status returns version', async () => {
    const result = await evaluateDesktopLicenseRequest(
      { action: 'status' },
      makeDeps(premiumAccount()),
    );
    expect(result).toEqual({ ok: true, action: 'status', version: '1.0.0' });
  });

  describe('login', () => {
    it('succeeds for active premium account', async () => {
      const result = await evaluateDesktopLicenseRequest(
        { action: 'login', email: EMAIL, password: PASSWORD, deviceId: DEVICE },
        makeDeps(premiumAccount()),
      );
      expect(result.ok).toBe(true);
      if (result.ok && 'licenseToken' in result) {
        expect(result.licenseToken).toBeTruthy();
        expect(result.account.plan).toBe('premium');
      }
    });

    it('returns NO_PREMIUM for free account', async () => {
      const result = await evaluateDesktopLicenseRequest(
        { action: 'login', email: EMAIL, password: PASSWORD, deviceId: DEVICE },
        makeDeps(freeAccount()),
      );
      assertError(result, 'NO_PREMIUM');
      if (!result.ok) expect(result.upgradeUrl).toBeTruthy();
    });

    it('returns INVALID_CREDENTIALS for unknown account', async () => {
      const result = await evaluateDesktopLicenseRequest(
        { action: 'login', email: 'nobody@test.com', password: 'x', deviceId: DEVICE },
        makeDeps(notFound()),
      );
      assertError(result, 'INVALID_CREDENTIALS');
    });

    it('rejects wrong password', async () => {
      const result = await evaluateDesktopLicenseRequest(
        { action: 'login', email: EMAIL, password: 'wrongpw', deviceId: DEVICE },
        makeDeps(premiumAccount()),
      );
      assertError(result, 'INVALID_CREDENTIALS');
    });

    it('supports Supabase session token login', async () => {
      const result = await evaluateDesktopLicenseRequest(
        { action: 'login', sessionToken: 'supabase-jwt-token', deviceId: DEVICE },
        makeDeps(premiumAccount(), {
          verifySessionToken: async () => ({ email: EMAIL, nick: 'SupaUser' }),
        }),
      );
      expect(result.ok).toBe(true);
      if (result.ok && 'account' in result) {
        expect(result.account.nick).toBe('SupaUser');
      }
    });

    it('rejects invalid session token', async () => {
      const result = await evaluateDesktopLicenseRequest(
        { action: 'login', sessionToken: 'bad-token', deviceId: DEVICE },
        makeDeps(premiumAccount(), {
          verifySessionToken: async () => null,
        }),
      );
      assertError(result, 'INVALID_CREDENTIALS');
    });
  });

  describe('verify', () => {
    it('verifies valid token with active entitlement', async () => {
      const { token } = signDesktopLicenseToken({
        email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET,
      });
      const result = await evaluateDesktopLicenseRequest(
        { action: 'verify', licenseToken: token, deviceId: DEVICE },
        makeDeps(premiumAccount()),
      );
      expect(result.ok).toBe(true);
      if (result.ok && 'action' in result) {
        expect(result.action).toBe('verify');
      }
    });
  });

  describe('refresh', () => {
    it('returns fresh token on refresh', async () => {
      const { token } = signDesktopLicenseToken({
        email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET,
      });
      const result = await evaluateDesktopLicenseRequest(
        { action: 'refresh', licenseToken: token, deviceId: DEVICE },
        makeDeps(premiumAccount()),
      );
      expect(result.ok).toBe(true);
      if (result.ok && 'licenseToken' in result) {
        expect(result.licenseToken).toBeTruthy();
        expect(result.account.plan).toBe('premium');
      }
    });

    it('blocks immediately when subscription revoked', async () => {
      const { token } = signDesktopLicenseToken({
        email: EMAIL, nick: NICK, plan: 'premium', deviceId: DEVICE, secret: SECRET,
      });
      const result = await evaluateDesktopLicenseRequest(
        { action: 'refresh', licenseToken: token, deviceId: DEVICE },
        makeDeps(freeAccount()),
      );
      assertError(result, 'NO_PREMIUM');
    });
  });
});

function assertError(result: DesktopLicenseResponse, code: string): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.code).toBe(code);
}
