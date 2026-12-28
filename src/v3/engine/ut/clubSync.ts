// Sincronização do clube do Road to Ultimate com o endpoint autoritativo /api/ut-club.
// Quando há sessão ativa, o servidor é a fonte única de verdade para moedas, cartas, EVOs, pacotes,
// Mercado, DME, Cápsulas, Cosméticos, Passe, Squad Battles, Rivals, Draft, Weekend Major e Objetivos.
import { getToken, readCachedAccount } from '../../../state/account.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import type { MapId } from '../../types.ts';
import type { BattleReport } from './battleReport.ts';
import type { UtCapsuleId } from './capsules.ts';
import { applyEvoToCard } from './cardEvo.ts';
import type { EvoUpgrade } from './cardEvo.ts';
import { cardFromId } from './cards.ts';
import { getActiveSquad } from './club.ts';
import type { UtCosmeticKind, UtEquippedCosmetics } from './cosmetics.ts';
import type { UtEvolutions } from './evolution.ts';
import type { FeaturedDifficulty, SquadBattlesWeek } from './featuredBattles.ts';
import type { DebutStepId } from './objectives.ts';
import type { UtMatchLine, UtMoment } from './performance.ts';
import type { RivalsWeek } from './rivals.ts';
import type { SeasonPassState } from './seasonPass.ts';
import type {
  UtCard,
  UtDifficulty,
  UtDivision,
  UtMarket,
  UtMatchRecord,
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
  pairGames?: Record<string, number>;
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
  | ClubActionRefusal;

export interface ClubActionRefusal {
  ok: false;
  code?: string;
  error: string;
  /** O servidor aceita o mesmo pedido depois deste tempo. */
  retryInMs?: number;
  /** Não se sabe se o servidor atendeu: a rede caiu ou ele falhou no meio. */
  unsure?: boolean;
}

export const isUtAuthenticated = (): boolean => Boolean(getToken());

async function postClubRaw<T extends Record<string, unknown>>(
  payload: Record<string, unknown>,
  /** O pedido segue até o fim mesmo que a aba feche logo depois. */
  keepalive = false,
): Promise<{ ok: true; data: T } | ClubActionRefusal> {
  const token = getToken();
  if (!token || typeof fetch !== 'function') {
    return { ok: false, code: 'NO_AUTH', error: 'Entre na sua conta para sincronizar com o servidor.' };
  }
  try {
    const res = await fetch('/api/ut-club', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, token }),
      ...(keepalive ? { keepalive } : {}),
    });
    const json = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string; message?: string; code?: string; retryInMs?: number }) | null;
    if (!res.ok || !json || json.ok === false) {
      return {
        ok: false,
        code: json?.code,
        error: json?.message || json?.error || 'Não foi possível sincronizar com o servidor. Tente novamente.',
        ...(json?.retryInMs ? { retryInMs: json.retryInMs } : {}),
        ...(res.ok || res.status >= 500 || res.status === 429 ? { unsure: true } : {}),
      };
    }
    return { ok: true, data: json };
  } catch {
    return { ok: false, code: 'NETWORK', unsure: true, error: 'Sem resposta do servidor do Ultimate. Tente novamente.' };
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
    ...(eco?.pairGames ? { pairGames: mostGames(state.pairGames, eco.pairGames) } : {}),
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

/** O servidor só conta as partidas de Squad Battles; as online contam aqui. Vale a maior das duas contas de cada dupla. */
const mostGames = (local: Record<string, number> = {}, server: Record<string, number>): Record<string, number> => {
  const most = { ...local };
  for (const [pair, n] of Object.entries(server)) most[pair] = Math.max(most[pair] ?? 0, n);
  return most;
};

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
  const send = () => postClubRaw<{ club: ServerClubSnapshot }>({
    action: 'set-lineup',
    clubName: state.clubName,
    clubTag: state.clubTag,
    coachId: state.coachId ?? null,
    activeSquad,
  });
  let res = await send();
  // Outra ação gravou o clube no mesmo instante: sem repetir, a escalação ficava só no navegador.
  if (!res.ok && res.code === 'CONFLICT') res = await send();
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

type EcoReply = { changed?: boolean; sessionToken?: string; battle?: ServerBattle };

async function postEco(action: string, payload: Record<string, unknown> = {}, keepalive = false): Promise<ClubActionResponse<EcoReply>> {
  const res = await postClubRaw<{ club: ServerClubSnapshot; message?: string; cards?: UtCard[] } & EcoReply>({ action, ...payload }, keepalive);
  if (!res.ok) return res;
  const { club, message, cards, changed, sessionToken, battle } = res.data;
  return { ok: true, club, message, cards, changed, sessionToken, battle };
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

/** O resultado de uma partida como o servidor a pagou. */
export interface ServerBattle { record: UtMatchRecord; lines: UtMatchLine[]; upgrades: EvoUpgrade[]; moment: UtMoment | null }

const SB_SESSION_KEY = 'rtm-ut-sb-session';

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

/** `activeSquad`: os cinco em campo. O servidor confere a posse e trava estes na partida. */
type SbStart = SquadBattleRef & { mapId: MapId; activeSquad?: string[] };

async function openSbSession({ battleId, difficulty, mapId, isFeatured, isTotw, activeSquad }: SbStart) {
  const res = await postEco('sb-start-match', { battleId, difficulty, mapId, isFeatured, isTotw, activeSquad });
  if (res.ok && res.sessionToken) sbSession.write(battleId, res.sessionToken);
  return res;
}

/** Abre a sessão quando a partida entra na tela. Voltar para uma partida já aberta não abre outra. */
export const syncUtClubStartSquadBattle = (input: SbStart) =>
  inSbLine(async () => (sbSession.read(input.battleId) ? null : openSbSession(input)));

type SbRecord = SbStart & { scoreUser: number; scoreOpponent: number; report: BattleReport };
/** O que ainda não teve resposta do servidor. `owner` é a conta que jogou. */
type SbPending = { owner: string } & ({ kind: 'QUICK'; requestId: string; input: SbStart } | { kind: 'RECORD'; input: SbRecord });

const SB_PENDING_KEY = 'rtm-ut-sb-pending';
/**
 * Partidas mandadas e ainda sem resposta. A aba pode fechar antes da resposta ou no meio da espera: na próxima entrada elas vão
 * de novo, e o servidor reconhece as que já pagou pelo `requestId` ou pela sessão.
 */
const sbPending = {
  all(): SbPending[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(SB_PENDING_KEY) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  },
  save(list: SbPending[]) {
    try {
      if (list.length) localStorage.setItem(SB_PENDING_KEY, JSON.stringify(list.slice(-8)));
      else localStorage.removeItem(SB_PENDING_KEY);
    } catch { /* sem armazenamento, resta o keepalive */ }
  },
  mine: (): SbPending[] => sbPending.all().filter((p) => p.owner === accountKey()),
  put(entry: SbPending) { sbPending.save([...sbPending.all().filter((p) => !sameBattle(p, entry)), entry]); },
  drop(entry: SbPending) { sbPending.save(sbPending.all().filter((p) => !sameBattle(p, entry))); },
};
/** As que esta aba está mandando agora: voltar à tela no meio da espera não pode mandá-las outra vez. */
const sending = new Set<string>();
const accountKey = () => readCachedAccount()?.email ?? '';
const pendingId = (p: SbPending) => `${p.kind}:${p.input.battleId}`;
async function track<T>(entry: SbPending, job: () => Promise<T>): Promise<T> {
  sending.add(pendingId(entry));
  try {
    return await job();
  } finally {
    sending.delete(pendingId(entry));
  }
}
const sameBattle = (a: SbPending, b: SbPending) => a.owner === b.owner && a.kind === b.kind && a.input.battleId === b.input.battleId;

/**
 * Simulação rápida jogada e paga no servidor, num pedido só: quando a resposta chega, o prêmio já está gravado. Um pedido sem
 * resposta é repetido com a mesma chave, e o servidor devolve o mesmo resultado sem pagar de novo.
 */
export async function syncUtClubQuickBattle(input: SbStart): Promise<ClubActionResponse<EcoReply>> {
  const owner = accountKey();
  const asked = sbPending.mine().find((p) => p.kind === 'QUICK' && p.input.battleId === input.battleId);
  const entry: SbPending = { owner, kind: 'QUICK', requestId: asked?.kind === 'QUICK' ? asked.requestId : crypto.randomUUID(), input };
  sbPending.put(entry);
  return track(entry, async () => {
    const send = () => postEco('sb-quick-match', { ...input, requestId: entry.requestId }, true);
    let res = await send();
    if (!res.ok && res.unsure) res = await send();
    if (res.ok || !res.unsure) sbPending.drop(entry);
    return res;
  });
}

/**
 * Registra o placar de uma partida assistida, com o resumo dos rounds. Sem sessão (outro aparelho, por exemplo), abre uma; se o
 * servidor pede para esperar, espera e tenta de novo. Fechar a aba no meio não perde a partida: ela fica em sbPending.
 */
export const syncUtClubRecordSquadBattle = (input: SbRecord) => {
  const entry: SbPending = { owner: accountKey(), kind: 'RECORD', input };
  sbPending.put(entry);
  return track(entry, () => inSbLine(async () => {
    for (let tries = 1; ; tries++) {
      let sessionToken = sbSession.read(input.battleId), opened: ClubActionResponse<EcoReply> | null = null;
      if (!sessionToken) {
        // O quinteto que jogou é o do resumo.
        opened = await openSbSession({ ...input, activeSquad: input.report.lines.map((l) => l.cardId) });
        sessionToken = opened.ok ? opened.sessionToken ?? null : null;
      }
      const res = opened && !opened.ok ? opened : await postEco('sb-record-match', { ...input, sessionToken }, true);
      if (res.ok) {
        sbSession.clear();
        sbPending.drop(entry);
        return res;
      }
      const lost = res.code === 'SB_NO_SESSION' || res.code === 'SB_SESSION_MISMATCH';
      if (lost) sbSession.clear();
      const again = lost || res.unsure || !!res.retryInMs;
      if (!again) {
        sbSession.clear();
        sbPending.drop(entry);
      }
      if (!again || tries === 4) return res;
      if (!lost) await new Promise((done) => setTimeout(done, (res.retryInMs ?? 2_000) + 250));
    }
  }));
};

/** Manda de novo o que ficou sem resposta na última visita desta conta. Devolve o clube mais novo, ou null se não havia nada. */
export async function flushSquadBattles(): Promise<ServerClubSnapshot | null> {
  if (!isUtAuthenticated()) return null;
  let club: ServerClubSnapshot | null = null;
  for (const p of sbPending.mine().filter((x) => !sending.has(pendingId(x)))) {
    const res = await (p.kind === 'QUICK' ? syncUtClubQuickBattle(p.input) : syncUtClubRecordSquadBattle(p.input));
    if (res.ok) club = res.club;
  }
  return club;
}

export const syncUtClubClaimSquadBattlesReward = () => postEco('sb-claim-reward');
export const syncUtClubRefreshFeaturedSquads = () => postEco('sb-refresh-featured');
export const syncUtClubRefreshBattles = () => postEco('sb-refresh-battles');
export const syncUtClubSetSquadBattleDifficulty = (battleId: string | null, difficulty: UtDifficulty) =>
  postEco('sb-set-difficulty', { battleId, difficulty });

export const syncUtClubClaimRivalsCheckpoint = (division: UtDivision) => postEco('rivals-claim-checkpoint', { division });
export const syncUtClubClaimRivalsWeekly = () => postEco('rivals-claim-weekly');

export const syncUtClubStartCardEvo = (cardId: string, trackId: string) => postEco('evo-start-card', { cardId, trackId });
export const syncUtClubStartClubEvo = (cardId: string) => postEco('evo-start-club', { cardId });
