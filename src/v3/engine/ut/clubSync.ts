// Sincronização do clube do Road to Ultimate com o endpoint autoritativo /api/ut-club.
// Quando há sessão ativa, o servidor é a fonte única de verdade para moedas, cartas, EVOs, pacotes,
// Mercado, DME, Cápsulas, Cosméticos, Passe, Squad Battles, Rivals, Draft, Weekend Major e Objetivos.
import { getToken } from '../../../state/account.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import type { MapId } from '../../types.ts';
import type { UtCapsuleId } from './capsules.ts';
import { applyEvoToCard } from './cardEvo.ts';
import { cardFromId } from './cards.ts';
import { getActiveSquad } from './club.ts';
import type { UtCosmeticKind, UtEquippedCosmetics } from './cosmetics.ts';
import type { UtEvolutions } from './evolution.ts';
import type { FeaturedDifficulty, SquadBattlesWeek } from './featuredBattles.ts';
import type { DebutStepId } from './objectives.ts';
import type { UtMatchLine } from './performance.ts';
import type { RivalsWeek } from './rivals.ts';
import type { SeasonPassState } from './seasonPass.ts';
import type {
  UtCard,
  UtDifficulty,
  UtDivision,
  UtMarket,
  UtPackId,
  UtSquadBattle,
  UtState,
} from './types.ts';

export interface ServerOwnedCardRecord {
  id: string;
  templateId: string;
  untradeable?: boolean;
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
  marketMoves?: number;
  battlesPlayed?: number;
  rivalsPlayed?: number;
  totalWins?: number;
  passXp?: number;
  unopenedPacks?: Partial<Record<UtPackId, number>>;
}

export interface ServerEconomySnapshot {
  market?: UtMarket;
  completedSbcs?: Record<string, number>;
  unopenedCapsules?: Partial<Record<UtCapsuleId, number>>;
  unlockedCosmetics?: string[];
  equippedCosmetics?: UtEquippedCosmetics;
  unlockedCoaches?: string[];
  evoTickets?: number;
  seasonPass?: SeasonPassState;
  featuredBattles?: SquadBattlesWeek;
  squadBattles?: UtSquadBattle[];
  battleRotation?: number;
  evolutions?: UtEvolutions & { cardIds: Record<string, string> };
  rivalsCheckpoints?: UtDivision[];
  rivalsWeek?: RivalsWeek;
  totwPaid?: string[];
  packDealDay?: string;
  watchlist?: string[];
  nextSerial?: number;
  firstPack?: boolean;
  record?: { wins: number; losses: number };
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
  economyState?: ServerEconomySnapshot;
  version: number;
}

export type ClubActionResponse<T = Record<string, unknown>> =
  | ({ ok: true; club: ServerClubSnapshot; message?: string; cards?: UtCard[] } & T)
  | { ok: false; code?: string; error: string };

export const isUtAuthenticated = (): boolean => Boolean(getToken());

async function postClubRaw<T extends Record<string, unknown>>(
  payload: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; code?: string; error: string }> {
  const token = getToken();
  if (!token || typeof fetch !== 'function') {
    return { ok: false, code: 'NO_AUTH', error: 'Entre na sua conta para sincronizar com o servidor.' };
  }
  try {
    const res = await fetch('/api/ut-club', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, token }),
    });
    const json = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string; message?: string; code?: string }) | null;
    if (!res.ok || !json || json.ok === false) {
      return {
        ok: false,
        code: json?.code,
        error: json?.message || json?.error || 'Não foi possível sincronizar com o servidor. Tente novamente.',
      };
    }
    return { ok: true, data: json };
  } catch {
    return { ok: false, code: 'NETWORK', error: 'Sem resposta do servidor do Ultimate. Tente novamente.' };
  }
}

function reconstructClientCard(record: ServerOwnedCardRecord, existingById: Map<string, UtCard>): UtCard | null {
  const prev = existingById.get(record.id);
  const base = cardFromId(record.templateId.includes('~') ? record.templateId : `${record.templateId}~1`);
  if (!base) return prev ?? null;
  const merged: UtCard = prev
    ? { ...base, ...prev, id: record.id, templateId: record.templateId, ...(record.untradeable !== undefined ? { untradeable: record.untradeable } : {}) }
    : { ...base, id: record.id, ...(record.untradeable ? { untradeable: true } : {}) };
  if (!record.evo) {
    if (!merged.evo) return merged;
    const clean = { ...merged };
    delete clean.evo;
    return clean;
  }
  const applied = applyEvoToCard(merged, record.evo);
  return {
    ...applied,
    evo: {
      trackId: record.evo.trackId,
      stage: record.evo.stage,
      progress: Array.isArray(record.evo.progress) ? [...record.evo.progress] : [],
      completed: Boolean(record.evo.completed),
      baseOverall: record.evo.baseOverall ?? base.overall,
    },
  };
}

/**
 * Hidrata o estado local do Road to Ultimate com o snapshot autoritativo do Postgres.
 * Moedas, ELO, divisão, pontos, cartas possuídas, EVOs, mercado, DME, cápsulas, cosméticos,
 * Passe, Squad Battles, Objetivos e Trilha de Estreia prevalecem do servidor.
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
  const eco = snap.economyState;

  const nextUnopenedPacks: Partial<Record<UtPackId, number>> = prog?.unopenedPacks
    ? Object.fromEntries(
        Object.entries(prog.unopenedPacks)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0)
          .map(([k, v]) => [k, Math.round(v as number)]),
      ) as Partial<Record<UtPackId, number>>
    : { ...state.unopenedPacks };

  const nextDebut = prog
    ? {
        ...(state.debutTrail ?? { claimed: [] }),
        claimed: Array.isArray(prog.debutClaimed) ? [...prog.debutClaimed] : (state.debutTrail?.claimed ?? []),
        packsOpened: Math.max(state.debutTrail?.packsOpened ?? 0, prog.packsOpened ?? 0),
        marketMoves: Math.max(state.debutTrail?.marketMoves ?? 0, prog.marketMoves ?? 0),
      }
    : state.debutTrail;

  const nextObjectives = prog?.day && prog?.week
    ? {
        day: prog.day,
        week: prog.week,
        dailyClaimed: [...(prog.dailyClaimed ?? [])],
        weeklyClaimed: [...(prog.weeklyClaimed ?? [])],
        milestoneClaimed: [...(prog.milestoneClaimed ?? [])],
        dailyProgress: { ...(prog.dailyProgress ?? {}) },
        weeklyProgress: { ...(prog.weeklyProgress ?? {}) },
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
    ...(eco?.market ? { market: eco.market } : {}),
    ...(eco?.completedSbcs ? { completedSbcs: eco.completedSbcs } : {}),
    ...(eco?.unopenedCapsules ? { unopenedCapsules: eco.unopenedCapsules } : {}),
    ...(eco?.unlockedCosmetics ? { unlockedCosmetics: eco.unlockedCosmetics } : {}),
    ...(eco?.equippedCosmetics ? { equippedCosmetics: eco.equippedCosmetics } : {}),
    ...(eco?.unlockedCoaches ? { unlockedCoaches: eco.unlockedCoaches } : {}),
    ...(eco?.evoTickets !== undefined ? { evoTickets: eco.evoTickets } : {}),
    ...(eco?.seasonPass ? { seasonPass: eco.seasonPass } : {}),
    ...(eco?.featuredBattles ? { featuredBattles: eco.featuredBattles } : {}),
    ...(Array.isArray(eco?.squadBattles) && eco.squadBattles.length ? { squadBattles: eco.squadBattles } : {}),
    ...(eco?.battleRotation !== undefined ? { battleRotation: eco.battleRotation } : {}),
    ...(eco?.evolutions ? { evolutions: eco.evolutions } : {}),
    ...(eco?.rivalsCheckpoints ? { rivalsCheckpoints: eco.rivalsCheckpoints } : {}),
    ...(eco?.rivalsWeek ? { rivalsWeek: eco.rivalsWeek } : {}),
    ...(eco?.totwPaid ? { totwPaid: eco.totwPaid } : {}),
    ...(eco?.packDealDay !== undefined ? { packDealDay: eco.packDealDay } : {}),
    ...(eco?.watchlist ? { watchlist: eco.watchlist } : {}),
    ...(eco?.nextSerial !== undefined ? { nextSerial: eco.nextSerial } : {}),
    ...(eco?.firstPack !== undefined ? { firstPack: eco.firstPack || undefined } : {}),
    ...(eco?.record ? { record: eco.record } : {}),
    // Campanha do Weekend Major aberta no servidor: sem isso, recarregar a página perdia a série já iniciada.
    ...(snap.weekendState
      ? {
          weekendMajor: weekendFromServer(snap.weekendState, state.weekendMajor),
        }
      : {}),
  };
}

function weekendFromServer(
  w: NonNullable<ServerClubSnapshot['weekendState']>,
  local: UtState['weekendMajor'],
): NonNullable<UtState['weekendMajor']> {
  const same = local?.week === w.week ? local : undefined;
  const results = w.results.map((r, i) => same?.results[i] ?? {
    matchId: `srv-weekend-${w.week}-${i}`,
    opponentName: 'Weekend Major',
    mapId: 'de_mirage' as MapId,
    won: r === 'VITORIA',
    scoreUser: r === 'VITORIA' ? 13 : 8,
    scoreOpponent: r === 'VITORIA' ? 8 : 13,
  });
  return {
    week: w.week,
    closesAt: same?.closesAt ?? Date.parse(`${w.week}T15:00:00Z`) + 63 * 3_600_000,
    wins: w.wins,
    losses: w.losses,
    results,
    claimed: w.claimed,
  };
}

/** Inicializa ou carrega o clube autoritativo no Postgres na entrada do Road to Ultimate. */
export async function syncUtClubBootstrap(state: UtState): Promise<ServerClubSnapshot | null> {
  const activeSquad = getActiveSquad(state).map((c) => c.id);
  const res = await postClubRaw<{ club?: ServerClubSnapshot }>({
    action: 'bootstrap',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    coins: state.utCoins,
    ownedCards: state.clubCards.map((c) => ({ id: c.id, templateId: c.templateId })),
    activeSquad,
  });
  return res.ok && res.data.club ? res.data.club : null;
}

/** Atualiza o quinteto titular no servidor (validado contra as cartas possuídas no Postgres). */
export async function syncUtClubLineup(state: UtState): Promise<ClubActionResponse> {
  const activeSquad = getActiveSquad(state).map((c) => c.id);
  if (activeSquad.length !== 5) return { ok: false, error: 'Complete o quinteto com 5 cartas.' };
  const res = await postClubRaw<{ club: ServerClubSnapshot }>({
    action: 'set-lineup',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    activeSquad,
  });
  return res.ok ? { ok: true, club: res.data.club } : res;
}

/** Abre um pacote da loja no servidor, retornando as cartas sorteadas e o clube atualizado. */
export async function syncUtClubOpenPack(packId: UtPackId): Promise<ClubActionResponse<{ cards: UtCard[]; usedFreePack?: boolean }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; cards: UtCard[]; usedFreePack?: boolean }>({
    action: 'open-pack',
    packId,
  });
  return res.ok ? { ok: true, club: res.data.club, cards: res.data.cards ?? [], usedFreePack: res.data.usedFreePack } : res;
}

export async function syncUtClubOpenTotwPack(): Promise<ClubActionResponse<{ cards: UtCard[] }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; cards?: UtCard[]; message?: string }>({ action: 'open-totw-pack' });
  return res.ok ? { ok: true, club: res.data.club, cards: res.data.cards ?? [], message: res.data.message } : res;
}

export async function syncUtClubOpenDailyDeal(): Promise<ClubActionResponse<{ cards: UtCard[] }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; cards?: UtCard[]; message?: string }>({ action: 'open-daily-deal' });
  return res.ok ? { ok: true, club: res.data.club, cards: res.data.cards ?? [], message: res.data.message } : res;
}

export async function syncUtClubSignTotw(playerId: string, week: string): Promise<ClubActionResponse> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; cards?: UtCard[]; message?: string }>({ action: 'totw-sign', playerId, week });
  return res.ok ? { ok: true, club: res.data.club, cards: res.data.cards, message: res.data.message } : res;
}

/** Venda rápida autoritativa de cartas no servidor. */
export async function syncUtClubQuickSell(cardIds: string[]): Promise<ClubActionResponse<{ coinsAwarded: number }>> {
  if (!cardIds.length) return { ok: false, error: 'Selecione ao menos uma carta.' };
  const res = await postClubRaw<{ club: ServerClubSnapshot; coinsAwarded?: number }>({ action: 'quick-sell', cardIds });
  return res.ok ? { ok: true, club: res.data.club, coinsAwarded: res.data.coinsAwarded ?? 0 } : res;
}

/** Sorteia (ou recupera) as ofertas do UT Draft no servidor sem permitir reroll gratuito. */
export async function syncUtClubRollDraft(): Promise<ClubActionResponse<{ offers: Record<string, string[]> }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; offers: Record<string, string[]> }>({ action: 'roll-draft' });
  return res.ok ? { ok: true, club: res.data.club, offers: res.data.offers } : res;
}

/** Confirma o elenco sorteado do UT Draft Online no servidor e cobra a taxa de entrada. */
export async function syncUtClubStartDraft(squadTemplateIds: string[]): Promise<ClubActionResponse> {
  if (squadTemplateIds.length !== 5) return { ok: false, error: 'O elenco do UT Draft precisa de 5 cartas.' };
  const res = await postClubRaw<{ club: ServerClubSnapshot }>({ action: 'start-draft', squad: squadTemplateIds });
  return res.ok ? { ok: true, club: res.data.club } : res;
}

/** Inicia a campanha da Weekend Major no servidor (valida janela + classificação no Rivals). */
export async function syncUtClubStartWeekend(): Promise<ClubActionResponse> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; message?: string }>({ action: 'start-weekend' });
  return res.ok ? { ok: true, club: res.data.club, message: res.data.message } : res;
}

/** Resgata o prêmio autoritativo da Weekend Major ou do UT Draft no servidor. */
export async function syncUtClubClaimReward(kind: 'weekend' | 'draft'): Promise<ClubActionResponse<{ coinsAwarded: number }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; coinsAwarded?: number }>({
    action: kind === 'weekend' ? 'claim-weekend' : 'claim-draft',
  });
  return res.ok ? { ok: true, club: res.data.club, coinsAwarded: res.data.coinsAwarded ?? 0 } : res;
}

/** Resgata um objetivo da Central de Objetivos no servidor (valida conclusão real + atomicidade). */
export async function syncUtClubClaimObjective(objectiveId: string): Promise<ClubActionResponse<{ coinsAwarded: number; xpAwarded: number }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; coinsAwarded?: number; xpAwarded?: number; message?: string }>({
    action: 'claim-objective',
    objectiveId,
  });
  return res.ok ? { ok: true, club: res.data.club, coinsAwarded: res.data.coinsAwarded ?? 0, xpAwarded: res.data.xpAwarded ?? 0, message: res.data.message } : res;
}

/** Resgata todos os objetivos concluídos em uma única chamada atômica no servidor. */
export async function syncUtClubClaimAllObjectives(): Promise<ClubActionResponse<{ coinsAwarded: number; xpAwarded: number }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; coinsAwarded?: number; xpAwarded?: number; message?: string }>({
    action: 'claim-all-objectives',
  });
  return res.ok ? { ok: true, club: res.data.club, coinsAwarded: res.data.coinsAwarded ?? 0, xpAwarded: res.data.xpAwarded ?? 0, message: res.data.message } : res;
}

/** Resgata um passo da Trilha de Estreia no servidor (valida conclusão real + atomicidade). */
export async function syncUtClubClaimDebutStep(stepId: DebutStepId): Promise<ClubActionResponse<{ coinsAwarded: number; xpAwarded: number }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; coinsAwarded?: number; xpAwarded?: number; message?: string }>({
    action: 'claim-debut',
    stepId,
  });
  return res.ok ? { ok: true, club: res.data.club, coinsAwarded: res.data.coinsAwarded ?? 0, xpAwarded: res.data.xpAwarded ?? 0, message: res.data.message } : res;
}

// ─── Mercado, DME, Cápsulas, Cosméticos, Passe, Squad Battles, Rivals e EVO ───

async function postEco(action: string, payload: Record<string, unknown> = {}): Promise<ClubActionResponse<{ changed?: boolean; sessionToken?: string }>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; message?: string; cards?: UtCard[]; changed?: boolean; sessionToken?: string }>({ action, ...payload });
  return res.ok ? { ok: true, club: res.data.club, message: res.data.message, cards: res.data.cards, changed: res.data.changed, sessionToken: res.data.sessionToken } : res;
}

export const syncUtClubMarketSync = () => postEco('market-sync');
export const syncUtClubMarketBuyNow = (listingId: string) => postEco('market-buy-now', { listingId });
export const syncUtClubMarketBid = (listingId: string, amount: number) => postEco('market-bid', { listingId, amount });
export const syncUtClubMarketList = (cardId: string, startPrice: number, buyNowPrice: number) => postEco('market-list', { cardId, startPrice, buyNowPrice });
export const syncUtClubMarketWatchlist = (templateId: string) => postEco('market-watchlist', { templateId });

export const syncUtClubCompleteSbc = (challengeId: string, cardIds: string[], confirmActiveSquad = false) =>
  postEco('sbc-complete', { challengeId, cardIds, confirmActiveSquad });

export const syncUtClubOpenCapsule = (capsuleId: UtCapsuleId) => postEco('capsule-open', { capsuleId });
export const syncUtClubTradeUp = (cardIds: string[]) => postEco('capsule-trade-up', { cardIds });

export const syncUtClubUnlockCosmetic = (cosmeticId: string) => postEco('cosmetic-unlock', { cosmeticId });
export const syncUtClubEquipCosmetic = (cosmeticId: string | null, kind?: UtCosmeticKind) => postEco('cosmetic-equip', { cosmeticId, kind });

export const syncUtClubPassClaimTier = (level: number) => postEco('pass-claim-tier', { level });
export const syncUtClubPassClaimPremiumTier = (level: number) => postEco('pass-claim-premium-tier', { level });
export const syncUtClubPassUnlockPremium = () => postEco('pass-unlock-premium');
export const syncUtClubPassClaimAll = () => postEco('pass-claim-all');

// Squad Battles: o servidor só credita partida com sessão aberta nele, uma por vez, e com intervalo entre registros.

export interface SquadBattleRef {
  battleId: string;
  difficulty?: FeaturedDifficulty | UtDifficulty;
  isFeatured?: boolean;
  isTotw?: boolean;
}

/** Qual batalha é esta partida, pelo id dela. null se não é de Squad Battles nem o desafio da Seleção da Semana. */
export function squadBattleOf(matchId: string): SquadBattleRef | null {
  // fsb-<seed>-<ano>-W<semana>-<rotação>-<elenco>.<dificuldade>; o elenco pode ter hífen (selecao-br).
  const featured = /^fsb-.+-\d{4}-W\d{2}-\d+-(.+)\.([^.]+)$/.exec(matchId);
  if (featured) return { battleId: featured[1], difficulty: featured[2] as FeaturedDifficulty, isFeatured: true };
  // ut-<seed>-sb-<rotação>-<vaga> ou ut-<seed>-totw-<semana>.
  const listed = /^ut-.+?-((sb|totw)-.+)$/.exec(matchId);
  return listed ? { battleId: listed[1], ...(listed[2] === 'totw' ? { isTotw: true } : {}) } : null;
}

const SB_SESSION_KEY = 'rtm-ut-sb-session';
/** Quanto esperar quando o servidor pede calma: tempo mínimo de partida e intervalo entre registros. */
const SB_WAIT_MS: Record<string, number> = { SB_TOO_FAST: 10_500, SB_COOLDOWN: 20_500 };

/** Fica no navegador: recarregar a página no meio da partida não pode custar o prêmio. */
const sbSession = {
  read(battleId: string): string | null {
    try {
      const saved = JSON.parse(localStorage.getItem(SB_SESSION_KEY) ?? 'null') as { battleId?: string; token?: string } | null;
      return saved?.battleId === battleId ? saved.token ?? null : null;
    } catch {
      return null;
    }
  },
  write(battleId: string, token: string) {
    try { localStorage.setItem(SB_SESSION_KEY, JSON.stringify({ battleId, token })); } catch { /* sem armazenamento, a sessão é aberta de novo no registro */ }
  },
  clear() {
    try { localStorage.removeItem(SB_SESSION_KEY); } catch { /* idem */ }
  },
};

let sbLine: Promise<unknown> = Promise.resolve();
/** Uma de cada vez: a sessão no servidor é única, e simular dois elencos seguidos não pode derrubar a do primeiro. */
function inSbLine<T>(job: () => Promise<T>): Promise<T> {
  const next = sbLine.then(job, job);
  sbLine = next.catch(() => {});
  return next;
}

type SbStart = SquadBattleRef & { mapId: MapId };

async function openSbSession({ battleId, difficulty, mapId, isFeatured, isTotw }: SbStart) {
  const res = await postEco('sb-start-match', { battleId, difficulty, mapId, isFeatured, isTotw });
  if (res.ok && res.sessionToken) sbSession.write(battleId, res.sessionToken);
  return res;
}

/** Abre a sessão quando a partida entra na tela. Voltar para uma partida já aberta não abre outra. */
export const syncUtClubStartSquadBattle = (input: SbStart) =>
  inSbLine(async () => (sbSession.read(input.battleId) ? null : openSbSession(input)));

/** Registra o placar. Sem sessão (simulação rápida, outro aparelho), abre uma; se o servidor pede para esperar, espera e tenta de novo. */
export const syncUtClubRecordSquadBattle = (input: SbStart & { scoreUser: number; scoreOpponent: number; lines?: UtMatchLine[] }) =>
  inSbLine(async () => {
    for (let tries = 1; ; tries++) {
      let sessionToken = sbSession.read(input.battleId);
      if (!sessionToken) {
        const opened = await openSbSession(input);
        if (!opened.ok) return opened;
        sessionToken = opened.sessionToken ?? null;
      }
      const res = await postEco('sb-record-match', { ...input, sessionToken });
      const code = res.ok ? '' : res.code ?? '';
      const lost = code === 'SB_NO_SESSION' || code === 'SB_SESSION_MISMATCH';
      if (res.ok || lost || !(code in SB_WAIT_MS)) sbSession.clear();
      if (tries === 4 || !(lost || code in SB_WAIT_MS)) return res;
      if (!lost) await new Promise((done) => setTimeout(done, SB_WAIT_MS[code]));
    }
  });

export const syncUtClubClaimSquadBattlesReward = () => postEco('sb-claim-reward');
export const syncUtClubRefreshFeaturedSquads = () => postEco('sb-refresh-featured');
export const syncUtClubSetSquadBattleDifficulty = (battleId: string | null, difficulty: UtDifficulty) =>
  postEco('sb-set-difficulty', { battleId, difficulty });

export const syncUtClubClaimRivalsCheckpoint = (division: UtDivision) => postEco('rivals-claim-checkpoint', { division });
export const syncUtClubClaimRivalsWeekly = () => postEco('rivals-claim-weekly');

export const syncUtClubStartCardEvo = (cardId: string, trackId: string) => postEco('evo-start-card', { cardId, trackId });
export const syncUtClubStartClubEvo = (cardId: string) => postEco('evo-start-club', { cardId });
