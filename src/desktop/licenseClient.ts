import { isTauriRuntime } from './tauriBridge.ts';

export type DesktopLicenseErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'NO_PREMIUM'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_INVALID'
  | 'DEVICE_MISMATCH'
  | 'OFFLINE_REQUIRED'
  | 'SERVER_MISCONFIGURED'
  | 'INVALID_REQUEST';

export interface DesktopAccountInfo {
  email: string;
  nick: string | null;
  plan: 'premium' | 'founder' | 'admin' | 'beta' | 'free';
}

export interface LicenseOk {
  ok: true;
  licenseToken: string;
  expiresAt: number;
  account: DesktopAccountInfo;
}

export interface LicenseError {
  ok: false;
  code: DesktopLicenseErrorCode;
  message?: string;
  account?: DesktopAccountInfo;
  upgradeUrl?: string;
}

export type LicenseResult = LicenseOk | LicenseError;

const API_PATH = '/api/desktop-license';

function apiBase(): string {
  const override = import.meta.env.VITE_DESKTOP_API_BASE;
  return override ? `${override}${API_PATH}` : API_PATH;
}

let currentToken: string | null = null;
let currentExpiresAt = 0;

const REMEMBERED_EMAIL_KEY = 'rtm_desktop_last_email';

export function getRememberedEmail(): string | null {
  try { return localStorage.getItem(REMEMBERED_EMAIL_KEY); } catch { return null; }
}

export function setRememberedEmail(email: string | null): void {
  try {
    if (email) localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
    else localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  } catch { /* noop */ }
}

export function computeSessionRemainingSec(): number {
  if (!currentToken || !currentExpiresAt) return 0;
  return Math.max(0, currentExpiresAt - Math.floor(Date.now() / 1000));
}

export function clearLicenseState(): void {
  currentToken = null;
  currentExpiresAt = 0;
}

export function getCurrentToken(): string | null {
  return currentToken;
}

function offlineError(): LicenseError {
  return { ok: false, code: 'OFFLINE_REQUIRED', message: 'No network connection' };
}

async function callApi(body: Record<string, unknown>): Promise<LicenseResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return offlineError();
  try {
    const res = await fetch(apiBase(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await res.json() as LicenseResult;
  } catch {
    return offlineError();
  }
}

export async function loginDesktopLicense(
  params: { email: string; password: string; deviceId: string } | { sessionToken: string; deviceId: string },
): Promise<LicenseResult> {
  const result = await callApi({ action: 'login', ...params });
  if (result.ok) {
    currentToken = result.licenseToken;
    currentExpiresAt = result.expiresAt;
    setRememberedEmail(result.account.email);
  }
  return result;
}

export async function refreshDesktopLicense(deviceId: string): Promise<LicenseResult> {
  if (!currentToken) return { ok: false, code: 'TOKEN_INVALID', message: 'No active session' };
  const result = await callApi({ action: 'refresh', licenseToken: currentToken, deviceId });
  if (result.ok) {
    currentToken = result.licenseToken;
    currentExpiresAt = result.expiresAt;
  } else {
    clearLicenseState();
  }
  return result;
}

export async function verifyDesktopOnline(deviceId: string): Promise<LicenseResult> {
  if (!currentToken) return { ok: false, code: 'TOKEN_INVALID', message: 'No active session' };
  const result = await callApi({ action: 'verify', licenseToken: currentToken, deviceId });
  if (!result.ok) clearLicenseState();
  return result;
}

export function isDemoModeDisabled(): boolean {
  return isTauriRuntime();
}
