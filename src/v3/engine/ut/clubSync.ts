// Sincronização do clube do Road to Ultimate com o endpoint autoritativo /api/ut-club.
// Quando há sessão ativa, hidrata o estado local a partir do Postgres e envia alterações de elenco,
// pacotes, venda rápida, Draft, Weekend Major, Objetivos e Trilha de Estreia para o servidor.
// Nunca bloqueia o jogador em ambiente local/offline ou sem sessão ativa.
import { getToken } from '../../../state/account.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { applyEvoToCard } from './cardEvo.ts';
import { cardFromId } from './cards.ts';
import { getActiveSquad } from './club.ts';
import type { DebutStepId } from './objectives.ts';
import type { UtCard, UtDivision, UtPackId, UtState } from './types.ts';

export interface ServerOwnedCardRecord {
  id: string;
  templateId: string;
  evo?: {
    trackId: string;
    stage: number;
    progress?: number[];
    completed?: boolean;
    baseOverall?: number;
  } | null;
}

export interface ServerProgressionSnapshot {
  day?: string;
  week?: string;
  dailyClaimed?: string[];
  weeklyClaimed?: string[];
  milestoneClaimed?: string[];
  dailyProgress?: Record<string, number>;
  weeklyProgress?: Record<string, number>;
  debutClaimed?: DebutStepId[];
  packsOpened?: number;
  rivalsPlayed?: number;
  totalWins?: number;
  passXp?: number;
  unopenedPacks?: Partial<Record<UtPackId, number>>;
}

export interface ServerClubSnapshot {
  email: string;
  clubName: string;
  clubTag: string;
  coachId: string | null;
  coins: number;
  elo: number;
  division: UtDivision;
  rivalsPoints: number;
  rivalsStreak: number;
  rivalsBestStreak: number;
  ownedCards: ServerOwnedCardRecord[];
  activeSquad: string[];
  weekendState: { week: string; wins: number; losses: number; played: number; claimed: boolean; results: ('VITORIA' | 'DERROTA')[] } | null;
  draftState: { active: boolean; round: number; wins: number; losses: number; squad: string[]; claimed: boolean } | null;
  draftOffers?: Record<string, string[]> | null;
  progressionState?: ServerProgressionSnapshot;
  version: number;
}

async function postClub<T extends Record<string, unknown>>(payload: Record<string, unknown>): Promise<T | null> {
  const token = getToken();
  if (!token || typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/ut-club', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, token }),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function reconstructClientCard(record: ServerOwnedCardRecord, existingById: Map<string, UtCard>): UtCard | null {
  const prev = existingById.get(record.id);
  const base = cardFromId(record.templateId.includes('~') ? record.templateId : `${record.templateId}~1`);
  if (!base) return prev ?? null;
  const merged: UtCard = prev
    ? { ...base, ...prev, id: record.id, templateId: record.templateId }
    : { ...base, id: record.id };
  return record.evo ? applyEvoToCard(merged, record.evo) : merged;
}

/**
 * Hidrata o estado local do Road to Ultimate com o snapshot autoritativo do Postgres.
 * Moedas, ELO, divisão, pontos, cartas possuídas, EVOs e recompensas resgatadas prevalecem do servidor.
 */
export function hydrateUtStateFromServer(state: UtState, snap: ServerClubSnapshot): UtState {
  const existingById = new Map(state.clubCards.map((c) => [c.id, c]));
  const nextCards: UtCard[] = [];
  if (Array.isArray(snap.ownedCards) && snap.ownedCards.length >= 5) {
    for (const rec of snap.ownedCards) {
      const card = reconstructClientCard(rec, existingById);
      if (card) nextCards.push(card);
    }
  }
  const clubCards = nextCards.length >= 5 ? nextCards : state.clubCards;
  const cardById = new Map(clubCards.map((c) => [c.id, c]));

  const nextActiveSquad = { ...state.activeSquad };
  if (Array.isArray(snap.activeSquad) && snap.activeSquad.length === 5) {
    const rebuilt: Partial<UtState['activeSquad']> = {};
    for (const id of snap.activeSquad) {
      const card = cardById.get(id);
      if (card && !rebuilt[card.role]) rebuilt[card.role] = card.id;
    }
    if (PLAYER_ROLES.every((r) => !!rebuilt[r])) {
      for (const r of PLAYER_ROLES) nextActiveSquad[r] = rebuilt[r]!;
    }
  }

  const prog = snap.progressionState;
  const nextUnopenedPacks = { ...state.unopenedPacks };
  if (prog?.unopenedPacks) {
    for (const [k, v] of Object.entries(prog.unopenedPacks)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        nextUnopenedPacks[k as UtPackId] = Math.max(0, Math.round(v));
      }
    }
  }

  const nextDebut = prog?.debutClaimed?.length
    ? {
        ...(state.debutTrail ?? { claimed: [] }),
        claimed: Array.from(new Set([...(state.debutTrail?.claimed ?? []), ...prog.debutClaimed])),
        packsOpened: Math.max(state.debutTrail?.packsOpened ?? 0, prog.packsOpened ?? 0),
      }
    : state.debutTrail;

  const nextObjectives = prog && state.objectives
    ? {
        ...state.objectives,
        dailyClaimed: Array.from(new Set([...state.objectives.dailyClaimed, ...(prog.dailyClaimed ?? [])])),
        weeklyClaimed: Array.from(new Set([...state.objectives.weeklyClaimed, ...(prog.weeklyClaimed ?? [])])),
        milestoneClaimed: Array.from(new Set([...state.objectives.milestoneClaimed, ...(prog.milestoneClaimed ?? [])])),
      }
    : state.objectives;

  return {
    ...state,
    clubName: snap.clubName || state.clubName,
    clubTag: snap.clubTag || state.clubTag,
    coachId: snap.coachId ?? state.coachId,
    utCoins: snap.coins,
    elo: snap.elo,
    division: snap.division,
    rivalsPoints: snap.rivalsPoints,
    clubCards,
    activeSquad: nextActiveSquad,
    unopenedPacks: nextUnopenedPacks,
    debutTrail: nextDebut,
    objectives: nextObjectives,
  };
}

/** Inicializa ou carrega o clube autoritativo no Postgres na entrada do Road to Ultimate. */
export async function syncUtClubBootstrap(state: UtState): Promise<ServerClubSnapshot | null> {
  const activeSquad = getActiveSquad(state).map((c) => c.id);
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot }>({
    action: 'bootstrap',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    coins: state.utCoins,
    ownedCards: state.clubCards.map((c) => ({ id: c.id, templateId: c.templateId })),
    activeSquad,
  });
  return res?.ok && res.club ? res.club : null;
}

/** Atualiza o quinteto titular no servidor (validado contra as cartas possuídas no Postgres). */
export async function syncUtClubLineup(state: UtState): Promise<ServerClubSnapshot | null> {
  const activeSquad = getActiveSquad(state).map((c) => c.id);
  if (activeSquad.length !== 5) return null;
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot }>({
    action: 'set-lineup',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    activeSquad,
  });
  return res?.ok && res.club ? res.club : null;
}

/** Abre um pacote da loja no servidor, retornando as cartas sorteadas e o clube atualizado. */
export async function syncUtClubOpenPack(packId: UtPackId): Promise<{ club: ServerClubSnapshot; cards: UtCard[] } | null> {
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot; cards?: UtCard[] }>({
    action: 'open-pack',
    packId,
  });
  return res?.ok && res.club && Array.isArray(res.cards) ? { club: res.club, cards: res.cards } : null;
}

/** Venda rápida autoritativa de cartas no servidor. */
export async function syncUtClubQuickSell(cardIds: string[]): Promise<{ club: ServerClubSnapshot; coinsAwarded: number } | null> {
  if (!cardIds.length) return null;
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot; coinsAwarded?: number }>({
    action: 'quick-sell',
    cardIds,
  });
  return res?.ok && res.club ? { club: res.club, coinsAwarded: res.coinsAwarded ?? 0 } : null;
}

/** Sorteia as ofertas do UT Draft no servidor. */
export async function syncUtClubRollDraft(): Promise<{ club: ServerClubSnapshot; offers: Record<string, string[]> } | null> {
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot; offers?: Record<string, string[]> }>({
    action: 'roll-draft',
  });
  return res?.ok && res.club && res.offers ? { club: res.club, offers: res.offers } : null;
}

/** Registra o elenco sorteado do UT Draft Online no servidor antes de entrar na fila do Draft. */
export async function syncUtClubStartDraft(squadTemplateIds: string[]): Promise<ServerClubSnapshot | null> {
  if (squadTemplateIds.length !== 5) return null;
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot }>({ action: 'start-draft', squad: squadTemplateIds });
  return res?.ok && res.club ? res.club : null;
}

/** Resgata o prêmio autoritativo da Weekend Major ou do UT Draft no servidor. */
export async function syncUtClubClaimReward(kind: 'weekend' | 'draft'): Promise<{ club: ServerClubSnapshot; coinsAwarded: number } | null> {
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot; coinsAwarded?: number }>({
    action: kind === 'weekend' ? 'claim-weekend' : 'claim-draft',
  });
  return res?.ok && res.club ? { club: res.club, coinsAwarded: res.coinsAwarded ?? 0 } : null;
}

/** Resgata um objetivo da Central de Objetivos (#298) no servidor. */
export async function syncUtClubClaimObjective(objectiveId: string): Promise<{ club: ServerClubSnapshot; coinsAwarded: number; xpAwarded: number } | null> {
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot; coinsAwarded?: number; xpAwarded?: number }>({
    action: 'claim-objective',
    objectiveId,
  });
  return res?.ok && res.club ? { club: res.club, coinsAwarded: res.coinsAwarded ?? 0, xpAwarded: res.xpAwarded ?? 0 } : null;
}

/** Resgata um passo da Trilha de Estreia (#298) no servidor. */
export async function syncUtClubClaimDebutStep(stepId: DebutStepId): Promise<{ club: ServerClubSnapshot; coinsAwarded: number; xpAwarded: number } | null> {
  const res = await postClub<{ ok?: boolean; club?: ServerClubSnapshot; coinsAwarded?: number; xpAwarded?: number }>({
    action: 'claim-debut',
    stepId,
  });
  return res?.ok && res.club ? { club: res.club, coinsAwarded: res.coinsAwarded ?? 0, xpAwarded: res.xpAwarded ?? 0 } : null;
}
