// Validade da sessão de admin guardada no navegador ("adm.<corpo>.<assinatura>",
// corpo = base64url de "admin|email|exp"). Só evita mandar uma sessão vencida:
// quem autoriza é sempre o servidor (server/admin-auth.ts).
export const ADMIN_RENEW_MS = 6 * 3_600_000; // a sessão dura 12h

export function adminSessionAlive(token: string | null, now = Date.now()): boolean {
  if (token === 'dev') return true; // dev local, sem backend
  if (!token?.startsWith('adm.')) return false;
  try {
    const body = atob(token.slice(4).split('.')[0].replace(/-/g, '+').replace(/_/g, '/'));
    return Number(body.split('|')[2]) * 1000 > now + 60_000;
  } catch { return false; }
}
