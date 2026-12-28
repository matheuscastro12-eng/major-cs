// Sincronização silenciosa do clube do Road to Ultimate com o endpoint autoritativo /api/ut-club.
// Nunca bloqueia o jogador em ambiente local/offline ou sem sessão ativa.
import { getToken } from '../../../state/account.ts';
import { getActiveSquad } from './club.ts';
import type { UtState } from './types.ts';

async function postClub(payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const token = getToken();
  if (!token || typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/ut-club', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, token }),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Inicializa o clube no Postgres na primeira vez que a conta entra no Road to Ultimate. */
export async function syncUtClubBootstrap(state: UtState): Promise<void> {
  const activeSquad = getActiveSquad(state).map((c) => c.id);
  await postClub({
    action: 'bootstrap',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    coins: state.utCoins,
    ownedCards: state.clubCards.map((c) => ({ id: c.id, templateId: c.templateId })),
    activeSquad,
  });
}

/** Atualiza o quinteto titular no servidor (validado contra as cartas possuídas no Postgres). */
export async function syncUtClubLineup(state: UtState): Promise<void> {
  const activeSquad = getActiveSquad(state).map((c) => c.id);
  if (activeSquad.length !== 5) return;
  await postClub({
    action: 'set-lineup',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    activeSquad,
  });
}

/** Registra o elenco sorteado do UT Draft Online no servidor antes de entrar na fila do Draft. */
export async function syncUtClubStartDraft(squadTemplateIds: string[]): Promise<void> {
  if (squadTemplateIds.length !== 5) return;
  await postClub({ action: 'start-draft', squad: squadTemplateIds });
}
