// Conversa com o servidor sobre a recompensa de veterano. Carregado só por quem tem o que receber.
import { AccountError, getToken, login } from '../../state/account.ts';
import type { VeteranAnswer } from './veteran.ts';

const TIMEOUT_MS = 10_000;

export async function claimVeteran(claimId: string): Promise<VeteranAnswer> {
  const token = getToken();
  if (!token) return { kind: 'LOGIN' };
  try {
    const r = await fetch('/api/account', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'veteranClaim', token, claimId }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (r.status === 401) return { kind: 'LOGIN' };
    if (!r.ok) return { kind: 'FALHA' };
    const data = (await r.json()) as { veteran?: unknown; pack?: unknown; packId?: unknown };
    if (typeof data?.veteran !== 'boolean') return { kind: 'FALHA' };
    return { kind: 'RESPOSTA', veteran: data.veteran, pack: data.pack === true, packId: String(data.packId ?? '') };
  } catch {
    return { kind: 'FALHA' };
  }
}

export async function loginVeteran(email: string, password: string): Promise<'OK' | 'SENHA' | 'FALHA'> {
  try {
    await login(email.trim(), password);
    return 'OK';
  } catch (e) {
    return e instanceof AccountError && e.status === 401 ? 'SENHA' : 'FALHA';
  }
}
