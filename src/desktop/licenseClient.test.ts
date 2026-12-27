import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loginDesktopLicense,
  refreshDesktopLicense,
  clearLicenseState,
  isDemoModeDisabled,
} from './licenseClient.ts';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: online, writable: true, configurable: true });
}

beforeEach(() => {
  setOnline(true);
  mockFetch.mockReset();
  clearLicenseState();
});

afterEach(() => { vi.restoreAllMocks(); });

function okResponse(token = 'tok.sig') {
  return {
    ok: true,
    licenseToken: token,
    expiresAt: Math.floor(Date.now() / 1000) + 1200,
    account: { email: 'a@b.com', nick: 'P', plan: 'premium' },
  };
}

describe('loginDesktopLicense', () => {
  it('returns license on successful login', async () => {
    mockFetch.mockResolvedValueOnce({ json: async () => okResponse() });
    const r = await loginDesktopLicense({ email: 'a@b.com', password: 'pw', deviceId: 'dev' });
    expect(r.ok).toBe(true);
  });

  it('returns OFFLINE_REQUIRED when navigator.onLine is false', async () => {
    setOnline(false);
    const r = await loginDesktopLicense({ email: 'a@b.com', password: 'pw', deviceId: 'dev' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('OFFLINE_REQUIRED');
  });

  it('returns OFFLINE_REQUIRED on fetch network error', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const r = await loginDesktopLicense({ email: 'a@b.com', password: 'pw', deviceId: 'dev' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('OFFLINE_REQUIRED');
  });
});

describe('refreshDesktopLicense', () => {
  it('refreshes with current token', async () => {
    mockFetch.mockResolvedValueOnce({ json: async () => okResponse('old.sig') });
    await loginDesktopLicense({ email: 'a@b.com', password: 'pw', deviceId: 'dev' });
    mockFetch.mockResolvedValueOnce({ json: async () => okResponse('new.sig') });
    const r = await refreshDesktopLicense('dev');
    expect(r.ok).toBe(true);
  });

  it('returns TOKEN_INVALID without prior login', async () => {
    const r = await refreshDesktopLicense('dev');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('TOKEN_INVALID');
  });
});

describe('isDemoModeDisabled', () => {
  it('returns false when not in Tauri', () => {
    expect(isDemoModeDisabled()).toBe(false);
  });
});
