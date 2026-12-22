export type DesktopDemoMode = 'checking' | 'login' | 'no_premium' | 'offline' | 'ready';

export type UpdateStatus = 'up-to-date' | 'available' | 'checking' | 'unavailable';

export interface DesktopUpdateInfo {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
}

interface TauriInternals {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isDesktopLauncherMode(): boolean {
  if (isTauriRuntime()) return true;
  if (import.meta.env.VITE_DESKTOP_LAUNCHER === '1') return true;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('desktop_launcher') === '1') return true;
  }
  return false;
}

export function getDesktopDemoMode(): DesktopDemoMode | null {
  if (isTauriRuntime()) return null;
  if (typeof window === 'undefined') return null;
  const val = new URLSearchParams(window.location.search).get('launcher_demo');
  const valid: ReadonlySet<string> = new Set(['checking', 'login', 'no_premium', 'offline', 'ready']);
  return valid.has(val ?? '') ? (val as DesktopDemoMode) : null;
}

export async function getMachineFingerprint(): Promise<string> {
  if (isTauriRuntime()) {
    const fp = await window.__TAURI_INTERNALS__!.invoke('get_device_fingerprint');
    return fp as string;
  }
  const raw = [
    navigator.userAgent,
    navigator.language,
    String(navigator.hardwareConcurrency ?? ''),
    String(screen?.width ?? ''),
    String(screen?.height ?? ''),
    String(screen?.colorDepth ?? ''),
  ].join('|');
  const encoded = new TextEncoder().encode(raw);
  const hash = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function checkDesktopUpdate(): Promise<DesktopUpdateInfo> {
  if (isTauriRuntime()) {
    try {
      const result = await window.__TAURI_INTERNALS__!.invoke('plugin:updater|check');
      const r = result as { available?: boolean; version?: string; body?: string; currentVersion?: string } | null;
      if (!r) return { status: 'unavailable', currentVersion: '0.0.0' };
      return {
        status: r.available ? 'available' : 'up-to-date',
        currentVersion: r.currentVersion ?? '0.0.0',
        latestVersion: r.version,
        releaseNotes: r.body,
      };
    } catch {
      return { status: 'unavailable', currentVersion: '0.0.0' };
    }
  }
  return { status: 'unavailable', currentVersion: '0.0.0-web' };
}

export function openExternalUrl(url: string): void {
  if (isTauriRuntime()) {
    void window.__TAURI_INTERNALS__!.invoke('plugin:shell|open', { path: url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
