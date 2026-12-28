// Economia e progressão autoritativas do Road to Ultimate no servidor.
// Reutiliza as regras puras de src/v3/engine/ut/* diretamente sobre o snapshot do Postgres,
// sem duplicar fórmulas de Mercado, DME, Cápsulas, Cosméticos, Passe, Squad Battles, EVO ou Objetivos.
import { randomBytes, randomUUID } from 'node:crypto';
import { PLAYER_ROLES } from '../src/v3/data/realTeams.ts';
import type { MapId } from '../src/v3/types.ts';
import { hashSeed } from '../src/v3/engine/career.ts';
import { roundsToWin } from '../src/v3/engine/overtime.ts';
import { openCapsule, tradeUp } from '../src/v3/engine/ut/capsules.ts';
import type { UtCapsuleId } from '../src/v3/engine/ut/capsules.ts';
import { recordEvoMatchProgress, startCardEvolution } from '../src/v3/engine/ut/cardEvo.ts';
import { squadProblem } from '../src/v3/engine/ut/cards.ts';
import { equipUtCosmetic, unlockUtCosmetic } from '../src/v3/engine/ut/cosmetics.ts';
import type { UtCosmeticKind } from '../src/v3/engine/ut/cosmetics.ts';
import { startEvolution } from '../src/v3/engine/ut/evolution.ts';
import type { UtEvolutions } from '../src/v3/engine/ut/evolution.ts';
import {
  addSquadBattlePoints,
  claimSquadBattlesReward,
  FEATURED_DIFFICULTIES,
  featuredPay,
  featuredPoints,
  getFeaturedSquads,
  getSquadBattlesWeek,
  refreshFeaturedSquads,
} from '../src/v3/engine/ut/featuredBattles.ts';
import type { FeaturedDifficulty, SquadBattlesWeek } from '../src/v3/engine/ut/featuredBattles.ts';
import {
  buyNowListing,
  createMarket,
  listCardForAuction,
  placeMarketBid,
  resolveExpiredAuctions,
  toggleWatchlist,
} from '../src/v3/engine/ut/market.ts';
import {
  claimAllObjectives,
  claimDebutStep,
  claimObjective,
  getDebutTrail,
  getObjectives,
  recordObjectiveMatch,
} from '../src/v3/engine/ut/objectives.ts';
import type { DebutStepId } from '../src/v3/engine/ut/objectives.ts';
import { openDailyDeal, openTotwPack } from '../src/v3/engine/ut/packs.ts';
import { claimRivalsCheckpoint, claimRivalsWeeklyReward } from '../src/v3/engine/ut/rivals.ts';
import { completeSbc } from '../src/v3/engine/ut/sbcChallenges.ts';
import {
  addSeasonPassXp,
  claimAllSeasonPass,
  claimSeasonPassPremiumTier,
  claimSeasonPassTier,
  unlockPremiumPass,
} from '../src/v3/engine/ut/seasonPass.ts';
import { swissWindow } from '../src/v3/engine/ut/swiss.ts';
import { signTotwPlayer, totwBattle, weekOf } from '../src/v3/engine/ut/totw.ts';
import type {
  UtCard,
  UtDifficulty,
  UtDivision,
  UtMatchRecord,
  UtSquad,
  UtState,
} from '../src/v3/engine/ut/types.ts';
import { refreshSquadBattles, setSquadBattleDifficulty } from '../src/v3/engine/ut/utEngine.ts';
import { WEEKEND_MAJOR_MATCHES, WEEKEND_QUALIFY_POINTS } from '../src/v3/engine/ut/weekendMajor.ts';
import type { RateSql } from './rate-limit.ts';
import {
  loadAuthoritativeClub,
  reconstructOwnedCard,
  updateClubColumnsAtomic,
} from './ut-club.ts';
import type {
  AuthoritativeClubSnapshot,
  OwnedCardRecord,
  ServerEconomyState,
  ServerProgressionState,
  ServerWeekendState,
} from './ut-club.ts';

/** Limites anti-farming para Squad Battles offline registrados no servidor. */
export const SB_DAILY_CAP = 16;
export const SB_COOLDOWN_MS = 20_000;
/** Tempo mínimo entre início (sb-start-match) e conclusão (sb-record-match) no servidor. */
export const SB_MIN_MATCH_MS = 10_000;

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

function cryptoSeed(): number {
  return randomBytes(4).readUInt32BE(0) || 1;
}

const VALID_MAPS = new Set<string>(['de_mirage', 'de_inferno', 'de_nuke', 'de_ancient', 'de_anubis', 'de_dust2', 'de_vertigo', 'de_train', 'de_overpass']);

function cardToOwnedRecord(card: UtCard): OwnedCardRecord {
  return {
    id: card.id,
    templateId: card.templateId,
    ...(card.untradeable ? { untradeable: true } : {}),
    ...(card.evo ? {
      evo: {
        trackId: card.evo.trackId,
        stage: card.evo.stage,
        progress: card.evo.progress,
        completed: card.evo.completed,
        baseOverall: card.evo.baseOverall,
      },
    } : {}),
  };
}

/** Reconstrói um UtState fiel a partir do snapshot autoritativo do Postgres. */
export function clubToUtState(club: AuthoritativeClubSnapshot, now = Date.now()): UtState {
  const seed = hashSeed(`rtu-club-${club.email}`);
  const eco: ServerEconomyState = club.economyState ?? {};
  const prog: ServerProgressionState = club.progressionState ?? {};
  const clubCards: UtCard[] = club.ownedCards
    .map((r) => reconstructOwnedCard(r))
    .filter((c): c is UtCard => !!c);

  const byId = new Map(clubCards.map((c) => [c.id, c]));
  const activeSquad: UtSquad = { IGL: null, AWP: null, ENTRY: null, LURKER: null, ANCHOR: null };
  for (const id of club.activeSquad) {
    const c = byId.get(id);
    if (c && !activeSquad[c.role]) activeSquad[c.role] = c.id;
  }

  // Histórico sintético mínimo para que isDebutStepDone e marcos leiam o progresso real do servidor.
  const history: UtMatchRecord[] = [];
  if ((prog.battlesPlayed ?? 0) > 0) {
    history.push({
      id: 'srv-sb', mode: 'SQUAD_BATTLE', opponentName: 'Squad Battles', mapId: 'de_mirage',
      scoreUser: 13, scoreOpponent: 8, result: 'V', coins: 0, points: 0, eloDelta: 0, forfeit: false,
    });
  }
  if ((prog.rivalsPlayed ?? 0) > 0) {
    history.push({
      id: 'srv-rivals', mode: 'RIVALS', opponentName: 'Division Rivals', mapId: 'de_mirage',
      scoreUser: 13, scoreOpponent: 8, result: 'V', coins: 0, points: 0, eloDelta: 0, forfeit: false,
    });
  }

  const day = dayOf(now);
  const week = weekOf(now);
  const sameDay = prog.day === day;
  const sameWeek = prog.week === week;

  const baseState: UtState = {
    version: 1,
    seed,
    clubName: club.clubName,
    clubTag: club.clubTag,
    utCoins: club.coins,
    rivalsPoints: club.rivalsPoints,
    division: club.division,
    elo: club.elo,
    record: {
      wins: Math.max(prog.totalWins ?? 0, eco.record?.wins ?? 0),
      losses: eco.record?.losses ?? 0,
    },
    activeSquad,
    clubCards,
    unopenedPacks: { ...(prog.unopenedPacks ?? {}) },
    ...((eco.firstPack ?? ((prog.packsOpened ?? 0) === 0)) ? { firstPack: true } : {}),
    completedSbcs: { ...(eco.completedSbcs ?? {}) },
    market: eco.market ?? createMarket(seed ^ 0x5f3759df),
    squadBattles: Array.isArray(eco.squadBattles) ? eco.squadBattles : [],
    battleRotation: eco.battleRotation ?? 0,
    liveMatch: null,
    history,
    nextSerial: Math.max(eco.nextSerial ?? 1000, clubCards.length + 1000),
    ...(club.coachId ? { coachId: club.coachId } : {}),
    ...(eco.unopenedCapsules ? { unopenedCapsules: { ...eco.unopenedCapsules } } : {}),
    ...(eco.evolutions ? { evolutions: eco.evolutions as UtEvolutions & { cardIds: Record<string, string> } } : {}),
    ...(eco.unlockedCosmetics ? { unlockedCosmetics: [...eco.unlockedCosmetics] } : {}),
    ...(eco.equippedCosmetics ? { equippedCosmetics: { ...eco.equippedCosmetics } } : {}),
    ...(eco.unlockedCoaches ? { unlockedCoaches: [...eco.unlockedCoaches] } : {}),
    ...(eco.evoTickets !== undefined ? { evoTickets: eco.evoTickets } : {}),
    ...(eco.watchlist ? { watchlist: [...eco.watchlist] } : {}),
    ...(eco.packDealDay ? { packDealDay: eco.packDealDay } : {}),
    ...(eco.totwPaid ? { totwPaid: [...eco.totwPaid] } : {}),
    ...(eco.rivalsCheckpoints ? { rivalsCheckpoints: [...eco.rivalsCheckpoints] } : {}),
    ...(eco.featuredBattles ? { featuredBattles: eco.featuredBattles } : {}),
    rivalsWeek: eco.rivalsWeek?.week === week
      ? {
          ...eco.rivalsWeek,
          wins: Math.max(eco.rivalsWeek.wins, club.weeklyTargets?.week === week ? club.weeklyTargets.wins : 0),
          division: club.division,
        }
      : {
          week,
          wins: club.weeklyTargets?.week === week ? club.weeklyTargets.wins : 0,
          losses: 0,
          claimed: [],
          division: club.division,
        },
    seasonPass: eco.seasonPass
      ? { ...eco.seasonPass, xp: Math.max(eco.seasonPass.xp, prog.passXp ?? 0) }
      : {
          seasonId: 's1',
          day,
          week,
          xp: prog.passXp ?? 0,
          claimed: [],
          missions: {},
        },
    debutTrail: {
      claimed: [...(prog.debutClaimed ?? [])],
      packsOpened: prog.packsOpened ?? 0,
      marketMoves: prog.marketMoves ?? 0,
    },
    objectives: {
      day,
      week,
      dailyClaimed: sameDay ? [...(prog.dailyClaimed ?? [])] : [],
      weeklyClaimed: sameWeek ? [...(prog.weeklyClaimed ?? [])] : [],
      milestoneClaimed: [...(prog.milestoneClaimed ?? [])],
      dailyProgress: sameDay ? { ...(prog.dailyProgress ?? {}) } : {},
      weeklyProgress: sameWeek ? { ...(prog.weeklyProgress ?? {}) } : {},
    },
  };

  return baseState.squadBattles.length ? baseState : refreshSquadBattles(baseState);
}

/** Extrai o patch das colunas do Postgres a partir do UtState resultante de uma ação do engine. */
export function utStateToClubPatch(
  next: UtState,
  prevClub: AuthoritativeClubSnapshot,
  extra?: {
    battlesPlayedDelta?: number;
    sbDailyCount?: { day: string; count: number; lastAt: number };
    activeSbSession?: ServerEconomyState['activeSbSession'];
    weekendState?: ServerWeekendState | null;
  },
): {
  coins: number;
  ownedCards: OwnedCardRecord[];
  activeSquad: string[];
  coachId: string | null;
  progressionState: ServerProgressionState;
  economyState: ServerEconomyState;
  weekendState?: ServerWeekendState | null;
} {
  const prevProg = prevClub.progressionState ?? {};
  const prevEco = prevClub.economyState ?? {};
  const activeSquad = PLAYER_ROLES.map((r) => next.activeSquad[r]).filter((id): id is string => !!id);

  const progressionState: ServerProgressionState = {
    day: next.objectives?.day ?? prevProg.day,
    week: next.objectives?.week ?? prevProg.week,
    dailyClaimed: next.objectives?.dailyClaimed ?? prevProg.dailyClaimed ?? [],
    weeklyClaimed: next.objectives?.weeklyClaimed ?? prevProg.weeklyClaimed ?? [],
    milestoneClaimed: next.objectives?.milestoneClaimed ?? prevProg.milestoneClaimed ?? [],
    dailyProgress: next.objectives?.dailyProgress ?? prevProg.dailyProgress ?? {},
    weeklyProgress: next.objectives?.weeklyProgress ?? prevProg.weeklyProgress ?? {},
    debutClaimed: next.debutTrail?.claimed ?? prevProg.debutClaimed ?? [],
    packsOpened: Math.max(next.debutTrail?.packsOpened ?? 0, prevProg.packsOpened ?? 0),
    marketMoves: Math.max(next.debutTrail?.marketMoves ?? 0, prevProg.marketMoves ?? 0),
    battlesPlayed: (prevProg.battlesPlayed ?? 0) + (extra?.battlesPlayedDelta ?? 0),
    rivalsPlayed: prevProg.rivalsPlayed ?? 0,
    totalWins: Math.max(next.record.wins, prevProg.totalWins ?? 0),
    passXp: Math.max(next.seasonPass?.xp ?? 0, prevProg.passXp ?? 0),
    unopenedPacks: { ...next.unopenedPacks },
  };

  const economyState: ServerEconomyState = {
    market: next.market,
    completedSbcs: next.completedSbcs,
    unopenedCapsules: next.unopenedCapsules,
    unlockedCosmetics: next.unlockedCosmetics,
    equippedCosmetics: next.equippedCosmetics,
    unlockedCoaches: next.unlockedCoaches,
    evoTickets: next.evoTickets,
    seasonPass: next.seasonPass,
    featuredBattles: next.featuredBattles,
    squadBattles: next.squadBattles,
    battleRotation: next.battleRotation,
    evolutions: next.evolutions,
    rivalsCheckpoints: next.rivalsCheckpoints,
    rivalsWeek: next.rivalsWeek,
    totwPaid: next.totwPaid,
    packDealDay: next.packDealDay,
    watchlist: next.watchlist,
    nextSerial: next.nextSerial,
    firstPack: next.firstPack,
    record: next.record,
    sbDailyCount: extra?.sbDailyCount ?? prevEco.sbDailyCount,
    activeSbSession: extra?.activeSbSession !== undefined ? extra.activeSbSession : prevEco.activeSbSession,
  };

  return {
    coins: Math.max(0, Math.round(next.utCoins)),
    ownedCards: next.clubCards.map(cardToOwnedRecord),
    activeSquad,
    coachId: next.coachId ?? null,
    progressionState,
    economyState,
    ...(extra?.weekendState !== undefined ? { weekendState: extra.weekendState } : {}),
  };
}

export type EconomyActionResult =
  | { ok: true; club: AuthoritativeClubSnapshot; message: string; cards?: UtCard[]; changed?: boolean; coinsAwarded?: number; xpAwarded?: number; sessionToken?: string }
  | { ok: false; code: string; message: string };

/** Registra o resultado de uma partida offline de Squad Battles / Elenco em Destaque / TOTW no servidor com teto diário e cooldown. */
function applySquadBattleServer(
  state: UtState,
  prevClub: AuthoritativeClubSnapshot,
  payload: Record<string, unknown>,
  now: number,
): { ok: true; state: UtState; message: string; coinsAwarded: number; sbDailyCount: { day: string; count: number; lastAt: number } }
  | { ok: false; code: string; message: string } {
  const day = dayOf(now);
  const prevSb = prevClub.economyState?.sbDailyCount;
  const countToday = prevSb?.day === day ? prevSb.count : 0;
  if (countToday >= SB_DAILY_CAP) {
    return { ok: false, code: 'SB_DAILY_CAP', message: `Limite diário de ${SB_DAILY_CAP} partidas de Squad Battles atingido.` };
  }
  if (prevSb && now - prevSb.lastAt < SB_COOLDOWN_MS && now >= prevSb.lastAt) {
    return { ok: false, code: 'SB_COOLDOWN', message: 'Aguarde alguns segundos antes de registrar outra partida de Squad Battles.' };
  }

  const sessionToken = typeof payload.sessionToken === 'string' ? payload.sessionToken.trim() : '';
  const activeSession = prevClub.economyState?.activeSbSession;
  if (!sessionToken || !activeSession || activeSession.token !== sessionToken) {
    return { ok: false, code: 'SB_NO_SESSION', message: 'Sessão de Squad Battles inválida ou expirada. Inicie a partida novamente.' };
  }
  const battleIdCheck = String(payload.battleId ?? '');
  if (activeSession.battleId !== battleIdCheck) {
    return { ok: false, code: 'SB_SESSION_MISMATCH', message: 'A sessão de Squad Battles não corresponde a esta partida.' };
  }
  if (now - activeSession.startedAt < SB_MIN_MATCH_MS && now >= activeSession.startedAt) {
    return { ok: false, code: 'SB_TOO_FAST', message: 'Tempo mínimo de partida não atingido para validar Squad Battles.' };
  }

  const scoreUser = Math.trunc(Number(payload.scoreUser));
  const scoreOpponent = Math.trunc(Number(payload.scoreOpponent));
  if (!Number.isFinite(scoreUser) || !Number.isFinite(scoreOpponent) || scoreUser < 0 || scoreOpponent < 0 || scoreUser > 30 || scoreOpponent > 30 || scoreUser === scoreOpponent) {
    return { ok: false, code: 'BAD_SCORE', message: 'Placar de Squad Battles inválido.' };
  }
  const topScore = Math.max(scoreUser, scoreOpponent);
  const expectedWin = roundsToWin(scoreUser, scoreOpponent);
  if (topScore !== expectedWin) {
    return { ok: false, code: 'BAD_SCORE', message: 'Placar incompatível com as regras MR12/prorrogação do CS2.' };
  }

  const won = scoreUser > scoreOpponent;
  // Mapa, tipo e dificuldade são os travados na abertura da sessão, nunca os que chegam junto do placar.
  const { battleId, isFeatured, isTotw, difficulty } = activeSession;
  const mapId = activeSession.mapId as MapId;

  let coinsAwarded: number;
  let nextState = state;
  let message: string;

  if (isFeatured) {
    const w = getSquadBattlesWeek(state, now);
    const featured = getFeaturedSquads(state, now).find((f) => f.id === battleId);
    const diff = FEATURED_DIFFICULTIES.find((d) => d.id === difficulty);
    if (!featured || !diff) return { ok: false, code: 'BAD_BATTLE', message: 'Elenco em destaque ou dificuldade inválida.' };
    if (w.played[battleId]) return { ok: false, code: 'ALREADY_PLAYED', message: 'Este elenco em destaque já foi jogado nesta rotação.' };

    coinsAwarded = won ? featuredPay(diff.multiplier).coins : Math.round(500 * diff.multiplier);
    const points = featuredPoints(won, scoreUser, scoreOpponent, diff.multiplier);
    const nextWeek: SquadBattlesWeek = {
      ...w,
      points: w.points + points,
      wins: w.wins + (won ? 1 : 0),
      losses: w.losses + (won ? 0 : 1),
      played: { ...w.played, [battleId]: { difficulty: diff.id as FeaturedDifficulty, won, points } },
    };
    nextState = {
      ...state,
      utCoins: state.utCoins + coinsAwarded,
      record: { wins: state.record.wins + (won ? 1 : 0), losses: state.record.losses + (won ? 0 : 1) },
      featuredBattles: nextWeek,
    };
    message = `Squad Battles registrado: +${coinsAwarded.toLocaleString('pt-BR')} moedas e +${points.toLocaleString('pt-BR')} pts.`;
  } else if (isTotw) {
    const week = weekOf(now);
    if ((state.totwPaid ?? []).includes(week)) {
      return { ok: false, code: 'ALREADY_PLAYED', message: 'O desafio da Seleção da Semana já foi registrado nesta semana.' };
    }
    const battle = totwBattle(week);
    coinsAwarded = won ? battle.rewardCoins : Math.round(battle.rewardCoins * 0.25);
    nextState = {
      ...state,
      utCoins: state.utCoins + coinsAwarded,
      record: { wins: state.record.wins + (won ? 1 : 0), losses: state.record.losses + (won ? 0 : 1) },
      totwPaid: [week, ...(state.totwPaid ?? [])].slice(0, 12),
    };
    message = `Desafio TOTW registrado: +${coinsAwarded.toLocaleString('pt-BR')} moedas.`;
  } else {
    const battle = state.squadBattles.find((b) => b.id === battleId);
    if (!battle) return { ok: false, code: 'BAD_BATTLE', message: 'Partida de Squad Battles não encontrada.' };
    if (battle.result) return { ok: false, code: 'ALREADY_PLAYED', message: 'Esta partida de Squad Battles já foi jogada.' };
    coinsAwarded = won ? battle.rewardCoins : Math.round(battle.rewardCoins * 0.25);
    const mult = battle.difficulty === 'ULTIMATE' ? 2.2 : battle.difficulty === 'LENDARIO' ? 1.6 : battle.difficulty === 'PRO' ? 1.2 : 1;
    const leaguePoints = featuredPoints(won, scoreUser, scoreOpponent, mult);
    const withPoints = addSquadBattlePoints({
      ...state,
      utCoins: state.utCoins + coinsAwarded,
      record: { wins: state.record.wins + (won ? 1 : 0), losses: state.record.losses + (won ? 0 : 1) },
      squadBattles: state.squadBattles.map((b) => (b.id === battle.id ? { ...b, result: won ? 'V' : 'D' } : b)),
    }, leaguePoints, won, now);
    nextState = withPoints.squadBattles.every((b) => b.result) ? refreshSquadBattles(withPoints) : withPoints;
    message = `Squad Battles registrado: +${coinsAwarded.toLocaleString('pt-BR')} moedas.`;
  }

  // Avança EVOs ativas das cartas titulares a partir da partida jogada (com limites sensatos por partida).
  const activeIds = PLAYER_ROLES.map((r) => nextState.activeSquad[r]).filter((id): id is string => !!id);
  const rawLines = Array.isArray(payload.lines) ? payload.lines : [];
  const lineById = new Map<string, Record<string, unknown>>();
  for (const l of rawLines) {
    if (l && typeof l === 'object' && typeof (l as { cardId?: unknown }).cardId === 'string') {
      lineById.set((l as { cardId: string }).cardId, l as Record<string, unknown>);
    }
  }
  const clampStat = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.trunc(Number(v) || 0)));
  const evoLines = activeIds.map((cardId) => {
    const src = lineById.get(cardId);
    return {
      cardId,
      kills: clampStat(src?.kills ?? (won ? 16 : 11), 40),
      entryKills: clampStat(src?.entryKills ?? (won ? 3 : 1), 15),
      clutches: clampStat(src?.clutches ?? 0, 5),
      flashAssists: clampStat(src?.flashAssists ?? 1, 15),
      headshots: clampStat(src?.headshots ?? (won ? 7 : 5), 30),
      awpKills: clampStat(src?.awpKills ?? 0, 30),
    };
  });
  nextState = recordEvoMatchProgress(nextState, { matchId: `sb-${now}`, mapId, won, lines: evoLines }).state;

  // Atualiza objetivos (diários + semanais + marcos) e XP do Passe.
  nextState = recordObjectiveMatch(nextState, 'SQUAD_BATTLE', won, now);
  nextState = addSeasonPassXp(nextState, won ? 120 : 60, now);

  return {
    ok: true,
    state: nextState,
    message,
    coinsAwarded,
    sbDailyCount: { day, count: countToday + 1, lastAt: now },
  };
}

/**
 * Executa qualquer ação autoritativa de economia/progressão no servidor com concorrência otimista (version check).
 */
export async function executeAuthoritativeEconomyAction(
  sql: RateSql,
  email: string,
  action: string,
  payload: Record<string, unknown> = {},
  now = Date.now(),
): Promise<EconomyActionResult> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };

  const state = clubToUtState(club, now);
  const seed = cryptoSeed();
  let next: UtState;
  let message: string;
  let cards: UtCard[] | undefined;
  let coinsAwarded: number | undefined;
  let xpAwarded: number | undefined;
  let extra: { battlesPlayedDelta?: number; sbDailyCount?: { day: string; count: number; lastAt: number }; activeSbSession?: ServerEconomyState['activeSbSession']; weekendState?: ServerWeekendState | null } | undefined;
  let sessionToken: string | undefined;

  switch (action) {
    case 'open-totw-pack': {
      const res = openTotwPack(state, now, seed);
      if (!res.ok) return { ok: false, code: 'PACK_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'open-daily-deal': {
      const res = openDailyDeal(state, now, seed);
      if (!res.ok) return { ok: false, code: 'DEAL_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'totw-sign': {
      const playerId = String(payload.playerId ?? '');
      const week = String(payload.week ?? weekOf(now));
      const res = signTotwPlayer(state, playerId, week);
      if (!res.ok) return { ok: false, code: 'TOTW_REJECTED', message: res.message };
      next = res.state;
      cards = res.card ? [res.card] : undefined;
      message = res.message;
      break;
    }
    case 'market-sync': {
      const res = resolveExpiredAuctions(state, now);
      const changed = res.events.length > 0 || res.state.utCoins !== state.utCoins || res.state.clubCards.length !== state.clubCards.length;
      if (!changed) return { ok: true, club, message: '', changed: false };
      next = res.state;
      message = res.message;
      break;
    }
    case 'market-buy-now': {
      const synced = resolveExpiredAuctions(state, now).state;
      const res = buyNowListing(synced, String(payload.listingId ?? ''));
      if (!res.ok) return { ok: false, code: 'MARKET_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'market-bid': {
      const synced = resolveExpiredAuctions(state, now).state;
      const res = placeMarketBid(synced, String(payload.listingId ?? ''), Math.trunc(Number(payload.amount ?? 0)));
      if (!res.ok) return { ok: false, code: 'MARKET_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'market-list': {
      const synced = resolveExpiredAuctions(state, now).state;
      const res = listCardForAuction(
        synced,
        String(payload.cardId ?? ''),
        Math.trunc(Number(payload.startPrice ?? 0)),
        Math.trunc(Number(payload.buyNowPrice ?? 0)),
      );
      if (!res.ok) return { ok: false, code: 'MARKET_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'market-watchlist': {
      const res = toggleWatchlist(state, String(payload.templateId ?? ''));
      if (!res.ok) return { ok: false, code: 'MARKET_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'sbc-complete': {
      const challengeId = String(payload.challengeId ?? '');
      const cardIds = Array.isArray(payload.cardIds) ? payload.cardIds.filter((x): x is string => typeof x === 'string') : [];
      const confirmActiveSquad = Boolean(payload.confirmActiveSquad);
      const res = completeSbc(state, challengeId, cardIds, { confirmActiveSquad, now });
      if (!res.ok) return { ok: false, code: 'SBC_REJECTED', message: res.message };
      next = res.state;
      cards = res.rewardCards;
      message = res.message;
      break;
    }
    case 'capsule-open': {
      const capsuleId = String(payload.capsuleId ?? '') as UtCapsuleId;
      const res = openCapsule(state, capsuleId, seed);
      if (!res.ok) return { ok: false, code: 'CAPSULE_REJECTED', message: res.message };
      next = res.state;
      cards = res.card ? [res.card] : undefined;
      message = res.message;
      break;
    }
    case 'capsule-trade-up': {
      const cardIds = Array.isArray(payload.cardIds) ? payload.cardIds.filter((x): x is string => typeof x === 'string') : [];
      const res = tradeUp(state, cardIds, seed);
      if (!res.ok) return { ok: false, code: 'TRADEUP_REJECTED', message: res.message };
      next = res.state;
      cards = res.card ? [res.card] : undefined;
      message = res.message;
      break;
    }
    case 'cosmetic-unlock': {
      const res = unlockUtCosmetic(state, String(payload.cosmeticId ?? ''));
      if (!res.ok) return { ok: false, code: 'COSMETIC_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'cosmetic-equip': {
      const cosmeticId = payload.cosmeticId === null ? null : String(payload.cosmeticId ?? '');
      const kind = payload.kind ? (String(payload.kind) as UtCosmeticKind) : undefined;
      const res = equipUtCosmetic(state, cosmeticId, kind);
      if (!res.ok) return { ok: false, code: 'COSMETIC_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'pass-claim-tier': {
      const res = claimSeasonPassTier(state, Math.trunc(Number(payload.level ?? 0)), now);
      if (!res.ok) return { ok: false, code: 'PASS_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'pass-claim-premium-tier': {
      const res = claimSeasonPassPremiumTier(state, Math.trunc(Number(payload.level ?? 0)), now);
      if (!res.ok) return { ok: false, code: 'PASS_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'pass-unlock-premium': {
      const res = unlockPremiumPass(state, now);
      if (!res.ok) return { ok: false, code: 'PASS_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'pass-claim-all': {
      const res = claimAllSeasonPass(state, now);
      if (!res.ok) return { ok: false, code: 'PASS_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'sb-start-match': {
      const day = dayOf(now);
      const prevSb = club.economyState?.sbDailyCount;
      const countToday = prevSb?.day === day ? prevSb.count : 0;
      if (countToday >= SB_DAILY_CAP) {
        return { ok: false, code: 'SB_DAILY_CAP', message: `Limite diário de ${SB_DAILY_CAP} partidas de Squad Battles atingido.` };
      }
      const battleId = String(payload.battleId ?? '');
      const isFeatured = Boolean(payload.isFeatured);
      const isTotw = Boolean(payload.isTotw) || battleId.startsWith('totw-');
      const mapId = VALID_MAPS.has(String(payload.mapId ?? '')) ? String(payload.mapId) : 'de_mirage';
      if (isFeatured) {
        const w = getSquadBattlesWeek(state, now);
        const featured = getFeaturedSquads(state, now).find((f) => f.id === battleId);
        const diff = FEATURED_DIFFICULTIES.find((d) => d.id === String(payload.difficulty ?? ''));
        if (!featured || !diff) return { ok: false, code: 'BAD_BATTLE', message: 'Elenco em destaque ou dificuldade inválida.' };
        if (w.played[battleId]) return { ok: false, code: 'ALREADY_PLAYED', message: 'Este elenco em destaque já foi jogado nesta rotação.' };
      } else if (isTotw) {
        if ((state.totwPaid ?? []).includes(weekOf(now))) {
          return { ok: false, code: 'ALREADY_PLAYED', message: 'O desafio da Seleção da Semana já foi registrado nesta semana.' };
        }
      } else {
        const battle = state.squadBattles.find((b) => b.id === battleId);
        if (!battle) return { ok: false, code: 'BAD_BATTLE', message: 'Partida de Squad Battles não encontrada.' };
        if (battle.result) return { ok: false, code: 'ALREADY_PLAYED', message: 'Esta partida de Squad Battles já foi jogada.' };
      }
      sessionToken = randomUUID();
      next = state;
      extra = {
        activeSbSession: {
          token: sessionToken,
          battleId,
          isFeatured,
          isTotw,
          ...(payload.difficulty ? { difficulty: String(payload.difficulty) } : {}),
          mapId,
          startedAt: now,
        },
      };
      message = 'Sessão de Squad Battles iniciada no servidor.';
      break;
    }
    case 'sb-record-match': {
      const res = applySquadBattleServer(state, club, payload, now);
      if (!res.ok) return res;
      next = res.state;
      message = res.message;
      coinsAwarded = res.coinsAwarded;
      extra = { battlesPlayedDelta: 1, sbDailyCount: res.sbDailyCount, activeSbSession: null };
      break;
    }
    case 'sb-claim-reward': {
      const res = claimSquadBattlesReward(state, now);
      if (!res.ok) return { ok: false, code: 'SB_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'sb-refresh-featured': {
      const res = refreshFeaturedSquads(state, now);
      if (!res.ok) return { ok: false, code: 'SB_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'sb-set-difficulty': {
      const battleId = payload.battleId === null || payload.battleId === undefined ? null : String(payload.battleId);
      const difficulty = String(payload.difficulty ?? '') as UtDifficulty;
      const res = setSquadBattleDifficulty(state, battleId, difficulty);
      if (!res.ok) return { ok: false, code: 'SB_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'rivals-claim-checkpoint': {
      const division = String(payload.division ?? '') as UtDivision;
      const res = claimRivalsCheckpoint(state, division, now);
      if (!res.ok) return { ok: false, code: 'RIVALS_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'rivals-claim-weekly': {
      const res = claimRivalsWeeklyReward(state, now);
      if (!res.ok) return { ok: false, code: 'RIVALS_REJECTED', message: res.message };
      next = res.state;
      cards = res.cards;
      message = res.message;
      break;
    }
    case 'evo-start-card': {
      const res = startCardEvolution(state, String(payload.cardId ?? ''), String(payload.trackId ?? ''));
      if (!res.ok) return { ok: false, code: 'EVO_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'evo-start-club': {
      const res = startEvolution(state, String(payload.cardId ?? ''));
      if (!res.ok) return { ok: false, code: 'EVO_REJECTED', message: res.message };
      next = res.state;
      message = res.message;
      break;
    }
    case 'claim-objective': {
      const id = String(payload.objectiveId ?? '');
      const view = getObjectives(state, now).find((o) => o.id === id);
      if (!view) return { ok: false, code: 'NOT_FOUND', message: 'Objetivo não encontrado.' };
      if (view.claimed) return { ok: false, code: 'ALREADY_CLAIMED', message: 'Objetivo já resgatado neste ciclo.' };
      if (!view.done) return { ok: false, code: 'NOT_COMPLETED', message: 'Conclua o objetivo antes de resgatar a recompensa.' };
      const res = claimObjective(state, id, now);
      if (!res.ok) return { ok: false, code: 'NOT_COMPLETED', message: res.message };
      next = res.state;
      coinsAwarded = view.coins;
      xpAwarded = view.xp;
      message = res.message;
      break;
    }
    case 'claim-all-objectives': {
      const ready = getObjectives(state, now).filter((o) => o.claimable);
      if (!ready.length) return { ok: false, code: 'NOTHING_TO_CLAIM', message: 'Nenhum objetivo pronto para resgatar.' };
      const res = claimAllObjectives(state, now);
      if (!res.ok) return { ok: false, code: 'NOTHING_TO_CLAIM', message: res.message };
      next = res.state;
      coinsAwarded = ready.reduce((s, o) => s + o.coins, 0);
      xpAwarded = ready.reduce((s, o) => s + o.xp, 0);
      message = res.message;
      break;
    }
    case 'claim-debut': {
      const stepId = String(payload.stepId ?? '') as DebutStepId;
      const step = getDebutTrail(state).steps.find((s) => s.id === stepId);
      if (!step) return { ok: false, code: 'NOT_FOUND', message: 'Passo da Trilha de Estreia não encontrado.' };
      if (step.claimed) return { ok: false, code: 'ALREADY_CLAIMED', message: 'Passo da Trilha de Estreia já resgatado.' };
      if (!step.done) return { ok: false, code: 'NOT_COMPLETED', message: 'Conclua este marco antes de resgatar.' };
      const res = claimDebutStep(state, stepId, now);
      if (!res.ok) return { ok: false, code: 'NOT_COMPLETED', message: res.message };
      next = res.state;
      coinsAwarded = step.reward.coins ?? 0;
      xpAwarded = step.xp;
      cards = res.rewardCards;
      message = res.message;
      break;
    }
    case 'start-weekend': {
      const slot = swissWindow(now);
      if (!slot.open) return { ok: false, code: 'CLOSED', message: 'O Weekend Major abre na sexta ao meio-dia.' };
      const old = club.weekendState;
      if (old?.week === slot.week) {
        return { ok: false, code: 'ALREADY_STARTED', message: old.claimed ? 'Você já jogou o Weekend Major deste fim de semana.' : 'A campanha deste fim de semana já começou.' };
      }
      if (old && !old.claimed && old.played > 0) {
        return { ok: false, code: 'UNCLAIMED_REWARD', message: 'Resgate o prêmio do fim de semana passado primeiro.' };
      }
      if (club.rivalsPoints < WEEKEND_QUALIFY_POINTS) {
        return {
          ok: false,
          code: 'NOT_QUALIFIED',
          message: `Faltam ${WEEKEND_QUALIFY_POINTS - club.rivalsPoints} pontos no Division Rivals para classificar ao Weekend Major (${WEEKEND_QUALIFY_POINTS} pts).`,
        };
      }
      const five = state.clubCards.filter((c) => PLAYER_ROLES.some((r) => state.activeSquad[r] === c.id));
      const problem = squadProblem(five);
      if (problem) return { ok: false, code: 'BAD_SQUAD', message: problem };
      next = state;
      extra = {
        weekendState: { week: slot.week, wins: 0, losses: 0, played: 0, claimed: false, results: [] },
      };
      message = `Weekend Major aberto: ${WEEKEND_MAJOR_MATCHES} partidas online até segunda.`;
      break;
    }
    default:
      return { ok: false, code: 'UNKNOWN_ACTION', message: 'Ação desconhecida.' };
  }

  const patch = utStateToClubPatch(next, club, extra);
  const updated = await updateClubColumnsAtomic(sql, email, club.version, patch);
  if (!updated) {
    return { ok: false, code: 'CONFLICT', message: 'O estado do clube foi atualizado por outra requisição. Tente novamente.' };
  }
  return {
    ok: true,
    club: updated,
    message,
    changed: true,
    ...(cards ? { cards } : {}),
    ...(coinsAwarded !== undefined ? { coinsAwarded } : {}),
    ...(xpAwarded !== undefined ? { xpAwarded } : {}),
    ...(sessionToken ? { sessionToken } : {}),
  };
}
