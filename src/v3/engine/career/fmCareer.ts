// Carreira FM: criação do save, semana, treino, bootcamp, Major e partida. Ponto de entrada do módulo.
// Importe sempre por este caminho; ../career.ts é a engine antiga, com cartas.
import { createVetoState } from '../../data/initialState.ts';
import { MAP_IDS } from '../../data/maps.ts';
import {
  ACADEMY_PROSPECTS_POOL, createCustomClub, FREE_AGENTS_BR, marketSalaryK, REAL_CLUBS,
} from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import {
  BRAZIL_JOURNEY_MILESTONES, getActiveTournamentForWeek, getCalendarWeek, SEASON_WEEKS, VENUE_THEMES,
} from '../../data/tournaments.ts';
import type { MajorStage, Tournament, VenueThemeId } from '../../data/tournaments.ts';
import type { CoachPlan, FormResult, LiveMatchState, MapId, PlayerAttributes, Side, VetoFormat } from '../../types.ts';
import { createCoach, MATCHUP_PP, matchupPp, rivalHomeStyle } from '../coach.ts';
import { adviseVeto, answerVeto } from '../mapVeto.ts';
import { hashSeed, ATTR, clamp, formatMoneyK, mapDisplayName } from '../career.ts';
import { computeHltvPostMatchSummary, createLiveMatchFromLineups, getOpponentScore, getUserScore } from '../liveMatch.ts';
import { readSave, writeSave } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import { fanRevenueK } from './board.ts';
import { openDemoReview } from './demo.ts';
import { createLegacyStaff, playerMetaDelta, retireVeterans } from './depthMechanics.ts';
import {
  closeDepthWeek, canRunSchedule, depthStrengthGap, getMatchBonuses, openDepthWeek, recordDepthMatch, rivalSkillDelta, runWeeklySchedule, sendPressConference, tiltFactorOf,
  userSkillDelta,
} from './depth/index.ts';
import { sendWeeklyInbox, sendWelcomeInbox } from './inbox.ts';
import {
  advanceFmWorld, combinePrep, livingMoraleShift, livingSkillBonus, livingStrengthGap, migrateFmCareer, spreadCircuitRound, spreadFmMatch,
} from './living.ts';
import type { CoreFmCareer, RivalPairing } from './living.ts';
import { closeCompetitions, prepareCompetition, recordCompetitionMatch } from './competition.ts';
import { openPostMatchStory } from './dailyEvents.ts';
import { rebaseDiary, stepDay } from './day.ts';
import { expireWorkPlan, planFocus, planStrength, reviewMatch } from './review.ts';
import type { DayStep } from './day.ts';
import { getAdvanceStops, getDayContext, syncDecisions } from './decisions.ts';
import { addNote, CLOSING_DAY, createDiary, getDiary, isNewerSave, MATCH_DAY, trainedDays, withDiary } from './diary.ts';
import { advanceScouting, settleLoans } from './market.ts';
import { resolveFmSidePlan, resolveTeamBoard } from './tactics.ts';
import {
  absWeek, ageGrowthFactor, book, changeOverall, completeMilestone, computeFmTeamRating, ensureFiveStarters,
  getUserClub, lineupStrength, mean, pushInbox, pushNews, rankClubs, rngFor, shiftBoard, shiftChemistry, staffLevel,
  startersOf, syncFinances, toClubInfo, toFreeAgent, updateClub, updateUserPlayers, vrsExpectation, winProbability,
} from './shared.ts';
import type {
  CreateFmCareerOptions, FmCareerState, FmMatchRecord, FmTrainingFocus, MajorStickerReport,
} from './types.ts';

export type * from './types.ts';
export { HALF_ROUNDS, REGULATION_ROUNDS, quickRounds, quickSides } from './quickMatch.ts';
export { generateOpponentHeatmap, openDemoReview, selectAntiStrat } from './demo.ts';
export { answerInboxMessage, markInboxRead } from './inbox.ts';
export {
  getFmTactics, orderedStarters, resetFmSidePlan, resolveFmSidePlan, setFmMapTag, setFmSidePlan, suggestFmMapTags,
  hasFmSidePlan, resolveTeamBoard,
} from './tactics.ts';
export { BOARD_ROUNDS } from '../liveMatch.ts';
export {
  hireOrUpgradeStaff, launchScoutingMission, loanFeeK, LOAN_WEEKS, MAX_STAFF_LEVEL, negotiateContractRenewal,
  promoteAcademyProspect, renewalAskK, SCOUTING_COST_K, signFreeAgent, STAFF_CATALOG, staffCostK, submitTransferBid,
  completeLineup, swapValueK, toggleStarterStatus, transferAskK,
} from './market.ts';
export { absWeek, computeFmTeamRating, getUserClub, MAX_ROSTER, staffLevel, toClubInfo } from './shared.ts';
export {
  buildFinanceReport, computeOrgPressure, fanRevenueK, getBoardReport, getDismissalRisk, isMarketFrozen, RISK_LABEL,
} from './board.ts';
export type { BoardReport, FinanceReport } from './board.ts';
export {
  analyzeDemo, answerLeakedComms, clubMetaEdge, correctOwnVice, counterBonusPct, demoSessionsLeft, dismissLegacyStaff, getActiveCounter,
  getHiddenVices, getRevealedVices, hireLegacyStaff, LEGACY_CATALOG, legacyHireCostK, playerMetaDelta, prepareCounter, rankMetaRoles,
} from './depthMechanics.ts';
export {
  addFmGraffiti, answerFmInterview, answerFmPhone, equipFmSticker, fmPickemWorld, readFmPhone, setFmPickem, getFmCoverage, getFmMatchPickem, getFmStatLeaders, getFmWorldRanking, migrateFmCareer,
} from './living.ts';

export * from './depth/index.ts';
export { boardFix, drillDays, dropWorkPlan, isPlanReady, openWorkPlan, planFocus, reviewPlayerId, TOPIC_BLOCK, weekCauses } from './review.ts';
export { fixtureKeyOf, getAdvanceStops, getDayContext, getDecisionChoices, getDeferredDecisions, isLineupValid, resolveDecision, syncDecisions, trainingNeed } from './decisions.ts';
export type { DecisionChoice, DecisionResult, FmDayContext, FmFixture, FmPhase, FmStop, FmStopKind } from './decisions.ts';
export { absDay, CLOSING_DAY, findDecision, getDiary, isPending, MATCH_DAY, trainedDays } from './diary.ts';
export type { DayStep } from './day.ts';
export { competitionIdOf, currentCompetitionId, getCompetitionView, majorIdOf, standingsAfter, SWISS_ROUNDS } from './competition.ts';
export type { FmCampaignStatus, FmCompetitionView } from './competition.ts';

export const FM_SAVE_KEY = 'rtm-v3-manager';

/** false quando não gravou: sem espaço, sem armazenamento ou arquivo de uma versão mais nova do jogo. */
export const saveFmCareer = (state: FmCareerState, storage?: SaveStorage): boolean => !isNewerSave(state) && writeSave(FM_SAVE_KEY, state, storage);

/** Lê o save e completa o que uma versão antiga não gravava. */
export function loadFmCareer(storage?: SaveStorage): FmCareerState | null {
  const saved = readSave<CoreFmCareer>(
    FM_SAVE_KEY, (v) => v.clubs?.length === 40 && !!v.veto && v.clubs.some((c) => c.id === v.userClubId) && Array.isArray(v.matchHistory), storage,
  );
  return saved && migrateFmCareer(saved);
}

const WEEKS_PER_MONTH = 4;
const pushForm = (form: FormResult[], result: FormResult) => [...form, result].slice(-5);

// ─── Criação ─────────────────────────────────────────────────────────────────

/** O clube novo ocupa a vaga do pior clube de outra região. Os jogadores dele ficam livres. */
function enterCustomClub(clubs: RealClub[], custom: RealClub): { clubs: RealClub[]; released: RealPlayer[] } {
  const leaving = [...clubs].reverse().find((c) => c.region !== custom.region)!;
  const last = Math.min(...clubs.map((c) => c.vrsPoints));
  return {
    clubs: rankClubs([...clubs.filter((c) => c.id !== leaving.id), { ...custom, vrsPoints: last - 20 }]),
    released: leaving.players.filter((p) => !p.academy).map(toFreeAgent),
  };
}

/**
 * Save novo com um clube real (id de REAL_CLUBS) ou com options.customClub; neste caso o primeiro
 * argumento é ignorado. BRASIL_MAJOR só existe para clube BR/SA: em outra região, a carreira vira GLOBAL.
 */
export function createFmCareer(clubIdOrCustom: string, options: CreateFmCareerOptions = {}): FmCareerState {
  const { customClub, careerMode: requested = 'GLOBAL', matchSalt } = options;
  let clubs = structuredClone(REAL_CLUBS);
  let freeAgents = structuredClone(FREE_AGENTS_BR);
  let userClubId = clubIdOrCustom;
  if (customClub) {
    const custom = createCustomClub(
      customClub.name, customClub.tag, customClub.region,
      { primary: customClub.primaryColor, secondary: customClub.secondaryColor }, requested === 'BRASIL_MAJOR',
    );
    const signed = new Set(custom.players.map((p) => p.id));
    const league = enterCustomClub(clubs, custom);
    clubs = league.clubs;
    freeAgents = [...freeAgents.filter((p) => !signed.has(p.id)), ...league.released];
    userClubId = custom.id;
  }
  const club = clubs.find((c) => c.id === userClubId);
  if (!club) throw new Error(`Clube desconhecido: ${clubIdOrCustom}`);
  const careerMode = requested === 'BRASIL_MAJOR' && club.region === 'BR/SA' ? 'BRASIL_MAJOR' : 'GLOBAL';
  const best = MAP_IDS.reduce((a, b) => (club.mapWinrates[b] > club.mapWinrates[a] ? b : a));

  const base: CoreFmCareer = {
    ...(matchSalt && { matchSalt }),
    careerMode, season: 1, week: 1, userClubId, clubs, freeAgents,
    staff: [],
    academy: structuredClone(ACADEMY_PROSPECTS_POOL.filter((p) => p.region === club.region).slice(-2)),
    scoutingMissions: [], negotiations: [],
    finances: {
      balanceK: 0, monthlyPayrollK: 0, monthlyStaffK: 0, monthlySponsorK: 0, prizeMoneyK: 0, stickerMoneyK: 0, ledger: [],
    },
    majorStickers: { totalK: 0, history: [] },
    board: { confidence: 60, mood: 'SATISFEITA', expectation: club.boardExpectation },
    chemistry: customClub ? 48 : 62,
    weeklyPlan: {
      focus: 'UTILITARIO', targetMapId: null, lastTrainedAbsWeek: null, proficiency: { utility: 50, retake: 50, antiEco: 50 },
    },
    demoReview: null, activeVenuePreview: null,
    europeBootcamp: { activeWeeks: 0, totalCompleted: 0, cooldownWeeks: 0, costK: BOOTCAMP_COST_K },
    brazilMilestones: careerMode === 'BRASIL_MAJOR' ? BRAZIL_JOURNEY_MILESTONES.map((m) => ({ ...m, completed: false })) : [],
    majorSpot: null, majorRun: null,
    nextOpponentId: null, lastMatchAbsWeek: null,
    veto: createVetoState('BO1'), selectedMapId: best, liveMatch: null,
    news: [], inbox: [], matchHistory: [], nextSerial: 1,
    // Caixa e demo já perguntam pela comissão; o resto do mundo vivo precisa do adversário definido.
    legacy: createLegacyStaff(),
  };
  const opened = pushNews(migrateFmCareer(prepareWeek(syncFinances(base as FmCareerState))), {
    category: 'Circuito', title: `${club.name} abre a temporada em #${club.vrsRank} no VRS`,
    body: careerMode === 'BRASIL_MAJOR'
      ? 'A Jornada Brasil começa no servidor. O destino é o palco do Major.'
      : `Meta da diretoria: ${club.boardExpectation.toLowerCase()}.`,
  });
  const started = sendWelcomeInbox(opened);
  return { ...started, diary: createDiary(started) };
}

// ─── Adversário e veto ───────────────────────────────────────────────────────

/** Rival da mesma chave: região do torneio, ranking próximo e pouco enfrentado. */
function chooseOpponent(state: FmCareerState, tournament: Tournament): string {
  const user = getUserClub(state);
  const rng = rngFor(state, 'adversario');
  const home = tournament.tier === 3 ? [user.region] : tournament.regions;
  const rivals = state.clubs.filter((c) => c.id !== user.id);
  const regional = rivals.filter((c) => !home.length || home.includes(c.region));
  // RMR e Major cruzam com o campo de lá, mesmo que o usuário venha do fundo do ranking.
  const worstRank = tournament.majorStage === 'LEGENDS' ? 8 : tournament.majorStage ? 16 : tournament.kind === 'RMR' ? 24
    : Math.max(tournament.maxVrsRank, user.vrsRank + 4);
  const field = regional.filter((c) => c.vrsRank <= worstRank);
  const recent = state.matchHistory.slice(0, 4).map((m) => m.opponentId);
  const cost = (c: RealClub) => Math.abs(c.vrsRank - user.vrsRank) + (recent.includes(c.id) ? 12 : 0) + rng() * 8;
  return (field.length ? field : regional.length ? regional : rivals).map((c) => ({ id: c.id, cost: cost(c) })).sort((a, b) => a.cost - b.cost)[0].id;
}

/** Define adversário, veto e demo da semana corrente. */
function prepareWeek(state: FmCareerState): FmCareerState {
  const tournament = getActiveTournamentForWeek(state);
  const edition = prepareCompetition(state, tournament, tournament ? chooseOpponent(state, tournament) : null);
  const nextOpponentId = edition.opponentId;
  const next: FmCareerState = { ...edition.state, nextOpponentId, veto: createVetoState(state.veto.format), demoReview: null };
  return nextOpponentId ? openDemoReview(next) : next;
}

export function getNextFmOpponent(state: FmCareerState): RealClub | null {
  return state.clubs.find((c) => c.id === state.nextOpponentId) ?? null;
}

/** Ban ou pick do usuário, com a resposta da IA na hora. */
export function stepFmVeto(state: FmCareerState, mapId: MapId): FmCareerState {
  const opponent = getNextFmOpponent(state);
  if (!opponent || state.veto.completed || !state.veto.available.includes(mapId)) return state;
  const veto = answerVeto(state.veto, mapId, getUserClub(state), opponent);
  if (!veto.completed) return { ...state, veto };
  const next = { ...state, veto, selectedMapId: veto.pickedMaps[0] };
  // A demo aberta era de outro mapa: refaz para o mapa que vai ser jogado.
  return state.demoReview?.mapId === next.selectedMapId ? next : openDemoReview(next);
}

/** O mapa que o assistente banaria ou escolheria agora. */
export function suggestVetoMap(state: FmCareerState): MapId | null {
  const opponent = getNextFmOpponent(state);
  return opponent && adviseVeto(state.veto, getUserClub(state), opponent);
}

export function switchFmVetoFormat(state: FmCareerState, format: VetoFormat): FmCareerState {
  return { ...state, veto: createVetoState(format) };
}

// ─── Treino e bootcamp ───────────────────────────────────────────────────────

const TRAINING: Record<FmTrainingFocus, { fatigue: number; morale: number; title: string; attributes: number[] }> = {
  MAPA: { fatigue: 9, morale: 0, title: 'Semana de mapa', attributes: [ATTR.POSICIONAMENTO] },
  UTILITARIO: { fatigue: 8, morale: 0, title: 'Granadas ensaiadas', attributes: [ATTR.UTILITARIO] },
  RETAKE: { fatigue: 9, morale: 1, title: 'Retomadas no servidor', attributes: [ATTR.POSICIONAMENTO, ATTR.CLUTCH] },
  ANTI_ECO: { fatigue: 6, morale: 1, title: 'Disciplina contra eco', attributes: [ATTR.CONSISTENCIA] },
  DESCANSO: { fatigue: -26, morale: 6, title: 'Folga para o elenco', attributes: [] },
};
const PROFICIENCY = { UTILITARIO: 'utility', RETAKE: 'retake', ANTI_ECO: 'antiEco' } as const;

/** Livre até o jogo da semana, se nenhum bloco da agenda já rodou. */
export const canTrainThisWeek = (state: FmCareerState) =>
  state.weeklyPlan.lastTrainedAbsWeek !== absWeek(state) && !trainedDays(state) && !(hasPlayedThisWeek(state) && getDiary(state).day >= MATCH_DAY);

/** Uma sessão por semana. targetMapId só vale em MAPA; sem ele, treina o mapa selecionado. */
export function setWeeklyTraining(state: FmCareerState, focus: FmTrainingFocus, targetMapId?: MapId): FmCareerState {
  if (!canTrainThisWeek(state)) return state;
  const effect = TRAINING[focus];
  const assistant = staffLevel(state, 'ASSISTENTE_TATICO');
  const mapId = focus === 'MAPA' ? targetMapId ?? state.selectedMapId : null;
  const rng = rngFor(state, 'treino');
  let next = updateUserPlayers(state, (p) => ({
    ...p,
    // Exausto não aprende.
    attributes: p.attributes.map((v, i) => (effect.attributes.includes(i) && p.fatigue < 80 && rng() < 0.35 + assistant * 0.08
      ? Math.min(99, v + 1) : v)) as PlayerAttributes,
    fatigue: clamp(p.fatigue + effect.fatigue, 0, 100),
    morale: clamp(p.morale + effect.morale, 0, 100),
  }));
  const { proficiency } = state.weeklyPlan;
  if (mapId) {
    next = updateClub(next, state.userClubId, (c) => ({
      ...c, mapWinrates: { ...c.mapWinrates, [mapId]: Math.min(85, c.mapWinrates[mapId] + 3 + Math.floor(assistant / 2)) },
    }));
  }
  const key = focus === 'MAPA' || focus === 'DESCANSO' ? null : PROFICIENCY[focus];
  next = {
    ...next,
    weeklyPlan: {
      focus, targetMapId: mapId, lastTrainedAbsWeek: absWeek(state),
      proficiency: key ? { ...proficiency, [key]: clamp(proficiency[key] + 6 + assistant, 0, 100) } : proficiency,
    },
  };
  const detail = mapId ? `${mapDisplayName(mapId)} agora em ${getUserClub(next).mapWinrates[mapId]}% de aproveitamento.`
    : key ? `Nível da equipe no fundamento: ${next.weeklyPlan.proficiency[key]}.` : 'Fadiga em queda e vestiário mais leve.';
  return pushNews(next, { category: 'Equipe', title: effect.title, body: detail });
}

export const BOOTCAMP_COST_K = 45;
const BOOTCAMP_WEEKS = 2;
const BOOTCAMP_COOLDOWN_WEEKS = 8;

/** Duas semanas de scrims contra times Tier 1 da Europa. Sem caixa, em andamento ou em espera, não muda nada. */
export function startEuropeBootcamp(state: FmCareerState): FmCareerState {
  const { activeWeeks, cooldownWeeks, costK } = state.europeBootcamp;
  if (activeWeeks > 0 || cooldownWeeks > 0 || getUserClub(state).balanceK < costK) return state;
  return pushNews(
    book({ ...state, europeBootcamp: { ...state.europeBootcamp, activeWeeks: BOOTCAMP_WEEKS } }, 'Bootcamp na Europa', -costK, 'BOOTCAMP'),
    {
      category: 'Equipe', title: 'Malas prontas: bootcamp na Europa',
      body: `${BOOTCAMP_WEEKS} semanas de scrims contra times Tier 1. Investimento de ${formatMoneyK(costK)}.`,
    },
  );
}

function advanceBootcamp(state: FmCareerState): FmCareerState {
  const camp = state.europeBootcamp;
  if (camp.activeWeeks <= 0) {
    return camp.cooldownWeeks > 0 ? { ...state, europeBootcamp: { ...camp, cooldownWeeks: camp.cooldownWeeks - 1 } } : state;
  }
  const { proficiency } = state.weeklyPlan;
  let next = updateClub(state, state.userClubId, (c) => ({
    ...c,
    mapWinrates: Object.fromEntries(MAP_IDS.map((id) => [id, Math.min(85, c.mapWinrates[id] + 2)])) as Record<MapId, number>,
    players: c.players.map((p) => ({
      ...p, fatigue: clamp(p.fatigue + 5, 0, 100),
      attributes: p.attributes.map((v, i) => (i === ATTR.UTILITARIO || i === ATTR.POSICIONAMENTO || i === ATTR.COMUNICACAO
        ? Math.min(99, v + 1) : v)) as PlayerAttributes,
    })),
  }));
  next = {
    ...shiftChemistry(next, 3),
    weeklyPlan: {
      ...next.weeklyPlan,
      proficiency: { ...proficiency, utility: clamp(proficiency.utility + 6, 0, 100), retake: clamp(proficiency.retake + 4, 0, 100) },
    },
  };
  const activeWeeks = camp.activeWeeks - 1;
  if (activeWeeks > 0) return { ...next, europeBootcamp: { ...camp, activeWeeks } };
  next = {
    ...next,
    europeBootcamp: { ...camp, activeWeeks: 0, totalCompleted: camp.totalCompleted + 1, cooldownWeeks: BOOTCAMP_COOLDOWN_WEEKS },
  };
  return completeMilestone(pushNews(next, {
    category: 'Equipe', title: 'Fim do bootcamp na Europa', body: 'Os sete mapas evoluíram e o time voltou falando a mesma língua.',
  }), 'bootcamp-europa');
}

// ─── Major ───────────────────────────────────────────────────────────────────

const STICKER_MONEY_K: Record<MajorStage, number> = { CHALLENGERS: 150, LEGENDS: 450, CHAMPIONS: 1200 };
const STAGE_NAME: Record<MajorStage, string> = { CHALLENGERS: 'Challengers', LEGENDS: 'Legends', CHAMPIONS: 'título' };

/**
 * Receita de stickers para quem chega à fase: 150, 450 ou 1.200 mil. A posição no VRS mexe só nas
 * estimativas de cápsulas vendidas e da parte dos jogadores.
 */
export function computeMajorStickerMoney(stageReached: MajorStage, vrsRank: number): MajorStickerReport {
  const amountK = STICKER_MONEY_K[stageReached];
  const popularity = clamp(1 - (vrsRank - 1) / 60, 0.3, 1);
  return {
    stage: stageReached, amountK,
    capsulesSold: Math.round((amountK * 1000 * (0.8 + popularity)) / 100) * 100,
    playerShareK: Math.round(amountK * (0.4 + popularity * 0.1)),
  };
}

/** Registra a fase e paga só a diferença para a fase anterior da mesma campanha. */
function reachMajorStage(state: FmCareerState, tournament: Tournament, stage: MajorStage): FmCareerState {
  const cycle = tournament.majorCycle!;
  const previous = state.majorRun?.cycle === cycle ? state.majorRun.stage : null;
  if (previous && STICKER_MONEY_K[previous] >= STICKER_MONEY_K[stage]) return state;
  const report = computeMajorStickerMoney(stage, getUserClub(state).vrsRank);
  const paidK = report.amountK - (previous ? STICKER_MONEY_K[previous] : 0);
  let next = book(
    { ...state, majorRun: { cycle, stage, eliminated: false } }, `Stickers ${tournament.name}: ${STAGE_NAME[stage]}`, paidK, 'STICKERS',
  );
  next = {
    ...next,
    majorStickers: {
      totalK: next.majorStickers.totalK + paidK,
      history: [{ season: state.season, majorName: tournament.name, stage, paidK }, ...next.majorStickers.history],
    },
  };
  next = shiftBoard(next, stage === 'CHAMPIONS' ? 30 : 10);
  next = completeMilestone(next, 'vaga-major');
  if (stage !== 'CHALLENGERS') next = completeMilestone(next, 'legends');
  if (stage === 'CHAMPIONS') next = completeMilestone(next, 'campeao');
  return pushNews(next, {
    category: 'Circuito',
    title: stage === 'CHAMPIONS' ? `${getUserClub(state).name} é campeão do ${tournament.name}` : `${tournament.name}: chegamos à fase ${STAGE_NAME[stage]}`,
    body: `Os stickers renderam ${formatMoneyK(paidK)}.`,
  });
}

// ─── Partida do usuário ──────────────────────────────────────────────────────

const USER_VRS_K = 110;
const WIN_PRIZE_SHARE = 0.08;
const LOSS_PRIZE_SHARE = 0.02;
const MAJOR_TITLE_PRIZE_K = 500;

interface UserResult {
  id: string;
  mapId: MapId;
  scoreUser: number;
  scoreOpponent: number;
  playedLive: boolean;
}

export const hasPlayedThisWeek = (state: FmCareerState) => state.lastMatchAbsWeek === absWeek(state);

/** Efeitos de uma partida do usuário, jogada ao vivo ou comandada pelo assistente. */
function applyUserResult(state: FmCareerState, tournament: Tournament, opponent: RealClub, result: UserResult): FmCareerState {
  const user = getUserClub(state);
  const won = result.scoreUser > result.scoreOpponent;
  const expected = vrsExpectation(user.vrsPoints - opponent.vrsPoints);
  const vrsDelta = Math.round(USER_VRS_K * tournament.vrsWeight * (Number(won) - expected));
  const prizeK = Math.max(1, Math.round(tournament.prizePoolK * (won ? WIN_PRIZE_SHARE : LOSS_PRIZE_SHARE)));
  const outcome: FormResult = won ? 'V' : 'D';
  const psychologist = staffLevel(state, 'PSICOLOGO');

  let next: FmCareerState = { ...state, liveMatch: null, lastMatchAbsWeek: absWeek(state) };
  next = book(next, `${tournament.name}: ${won ? 'vitória' : 'participação'} contra ${opponent.name}`, prizeK, 'PREMIACAO');
  next = {
    ...next,
    clubs: rankClubs(next.clubs.map((c) => {
      if (c.id === user.id) {
        return {
          ...c, vrsPoints: Math.max(50, c.vrsPoints + vrsDelta), form: pushForm(c.form, outcome),
          mapWinrates: { ...c.mapWinrates, [result.mapId]: clamp(c.mapWinrates[result.mapId] + (won ? 1 : -1), 20, 90) },
          players: c.players.map((p) => (p.isStarter ? {
            ...p, form: pushForm(p.form, outcome), fatigue: clamp(p.fatigue + (tournament.lan ? 12 : 9), 0, 100),
            morale: clamp(p.morale + (won ? 4 : -5 + Math.min(3, psychologist)), 0, 100),
          } : p)),
        };
      }
      return c.id === opponent.id
        ? { ...c, vrsPoints: Math.max(50, c.vrsPoints - Math.round(vrsDelta / 2)), form: pushForm(c.form, won ? 'D' : 'V') }
        : c;
    })),
  };
  const record: FmMatchRecord = {
    id: result.id, season: state.season, week: state.week, tournamentId: tournament.id, tournamentName: tournament.name,
    venue: tournament.venue, opponentId: opponent.id, opponentName: opponent.name, mapId: result.mapId,
    scoreUser: result.scoreUser, scoreOpponent: result.scoreOpponent, result: outcome, prizeK, vrsDelta, playedLive: result.playedLive,
    day: getDiary(state).day === CLOSING_DAY ? CLOSING_DAY : MATCH_DAY,
  };
  next = { ...next, matchHistory: [record, ...next.matchHistory].slice(0, 200) };
  // Ganhar de quem estava acima vale mais para a diretoria.
  next = shiftBoard(shiftChemistry(next, won ? 2 : -1), won ? 2 + (1 - expected) * 4 : -1 - expected * 4);
  const rank = getUserClub(next).vrsRank;
  next = pushNews(next, {
    category: 'Circuito',
    title: `${won ? 'Vitória' : 'Derrota'} por ${result.scoreUser}–${result.scoreOpponent} contra ${opponent.name}`,
    body: `${tournament.name}, ${mapDisplayName(result.mapId)}. ${vrsDelta >= 0 ? '+' : ''}${vrsDelta} pontos de VRS, agora em #${rank}.`,
  });

  if (won) next = completeMilestone(next, 'primeira-vitoria');
  if (tournament.kind === 'RMR') {
    next = completeMilestone(next, 'rmr-americas');
    if (won) {
      next = completeMilestone({ ...next, majorSpot: tournament.majorCycle! }, 'vaga-major');
      next = pushNews(shiftBoard(next, 8), { category: 'Circuito', title: 'Vaga no Major garantida', body: `${user.name} passou pelo ${tournament.name}.` });
    }
  }
  if (tournament.kind === 'MAJOR') {
    // Quem começa direto pela partida ainda não recebeu a fase Challengers.
    next = reachMajorStage(next, tournament, 'CHALLENGERS');
    if (!won) next = { ...next, majorRun: { ...next.majorRun!, eliminated: true } };
    else if (tournament.majorStage === 'CHALLENGERS') next = reachMajorStage(next, tournament, 'LEGENDS');
    else {
      next = reachMajorStage(next, tournament, 'CHAMPIONS');
      next = book(next, `Título do ${tournament.name}`, MAJOR_TITLE_PRIZE_K, 'PREMIACAO');
    }
  }
  next = checkRankMilestone(next);
  return sendPressConference(recordDepthMatch(next, record, tournament), record, tournament);
}

const checkRankMilestone = (state: FmCareerState) =>
  (getUserClub(state).vrsRank <= 30 ? completeMilestone(state, 'top-30') : state);

const selectedAntiStrat = (state: FmCareerState, opponentId: string, mapId: MapId) => {
  const review = state.demoReview;
  return review?.opponentId === opponentId && review.mapId === mapId
    ? review.options.find((o) => o.id === review.selectedAntiStratId) : undefined;
};

/** Ritmo e postura que o treinador deixou na prancheta para este mapa, por lado. */
const coachPlans = (state: FmCareerState, mapId: MapId): Record<Side, CoachPlan> => {
  const plan = (side: Side): CoachPlan => {
    const { pace, economy } = resolveFmSidePlan(state, mapId, side);
    return { style: pace, economy };
  };
  return { TR: plan('TR'), CT: plan('CT') };
};

/**
 * Abre a partida 3D da semana em liveMatch, do round 1. Sem mapId, usa o mapa do veto ou o selecionado.
 * Sem torneio, com a partida da semana já jogada ou outra em andamento, devolve o mesmo estado.
 */
export function startFmCareerMatch(state: FmCareerState, mapId?: MapId): FmCareerState {
  const tournament = getActiveTournamentForWeek(state);
  const opponent = getNextFmOpponent(state);
  if (!tournament || !opponent || state.liveMatch || hasPlayedThisWeek(state)) return state;
  const user = getUserClub(state);
  const map = mapId ?? (state.veto.completed ? state.veto.pickedMaps[0] : state.selectedMapId);
  const venue = VENUE_THEMES[tournament.venue];
  const teamBonus = computeFmTeamRating(state) - lineupStrength(user) + livingSkillBonus(state);
  const patch = state.meta.current;
  const mapEdge = (user.mapWinrates[map] - opponent.mapWinrates[map]) / 10;
  const prep = combinePrep(state, opponent.id, map, selectedAntiStrat(state, opponent.id, map));
  const id = `fm-${absWeek(state)}-${opponent.id}-${map}`;
  const focus = planFocus(state, map);
  const liveMatch = createLiveMatchFromLineups({
    id,
    ...(state.matchSalt && { seed: hashSeed(`${state.matchSalt}-${id}`) }),
    mapId: map,
    opponent: toClubInfo(opponent),
    stageLabel: `${tournament.name}${tournament.majorStage ? ` • ${tournament.majorStage}` : ''}`,
    user: startersOf(user).map((p) => ({ id: p.id, nick: p.nick, role: p.role, age: p.age, skill: p.overall + teamBonus + mapEdge + playerMetaDelta(p, patch) + userSkillDelta(state, p, tournament.lan), attributes: p.attributes, tiltFactor: tiltFactorOf(p.id) })),
    rival: startersOf(opponent).map((p) => ({ id: p.id, nick: p.nick, role: p.role, age: p.age, skill: p.overall + playerMetaDelta(p, patch) + rivalSkillDelta(p, tournament.lan), attributes: p.attributes, tiltFactor: tiltFactorOf(p.id) })),
    userMorale: clamp(mean(startersOf(user).map((p) => p.morale)) + livingMoraleShift(state), 0, 100),
    startRound: 1,
    venueContext: {
      venueId: venue.id, arenaLabel: venue.arena, city: venue.city, crowdSize: tournament.crowdSize, pressure: tournament.pressure,
      event: tournament.name, major: tournament.kind === 'MAJOR',
      // Nos playoffs do Major a partida da semana decide a taça.
      ...(tournament.majorStage === 'LEGENDS' && { stakes: 'FINAL' as const }),
    },
    ...(prep ? { antiStrat: prep } : {}),
    psychologistLevel: staffLevel(state, 'PSICOLOGO'),
    ...getMatchBonuses(state, opponent, map),
    board: { ...resolveTeamBoard(state, map), ...(focus && { focus }) },
    coach: createCoach(opponent.id, coachPlans(state, map)),
  });
  return { ...reachMatchDay(state), selectedMapId: map, liveMatch };
}

/**
 * Partida aberta antes do sábado, por quem não passa pelo relógio diário: o diário vai para o dia do jogo, e a agenda
 * que ainda não rodou fica para o fechamento.
 */
function reachMatchDay(state: FmCareerState): FmCareerState {
  if (getDiary(state).day >= MATCH_DAY) return state;
  return withDiary(state, {
    day: MATCH_DAY, enteredThrough: getDiary(state).enteredThrough + MATCH_DAY - getDiary(state).day, ...(canRunSchedule(state) ? { legacyBatchDue: true } : {}),
  });
}

/** Resultado no diário: nota do dia, moral e, se o jogo virou assunto, a coletiva. */
function settleMatchDay(state: FmCareerState): FmCareerState {
  const [match] = state.matchHistory;
  return openPostMatchStory(syncDecisions(addNote(recordCompetitionMatch(state, match), { code: match.result === 'V' ? 'MATCH_WON' : 'MATCH_LOST', refId: match.id })));
}

/** Aplica o resultado da partida ao vivo. Só com ela encerrada, e uma vez por partida. */
export function finishFmCareerMatch(state: FmCareerState, match: LiveMatchState): FmCareerState {
  const tournament = getActiveTournamentForWeek(state);
  const opponent = state.clubs.find((c) => c.id === match.opponent.id);
  const valid = match.finished && match.id === state.liveMatch?.id && !hasPlayedThisWeek(state);
  if (!valid || !tournament || !opponent) return state;
  const next = applyUserResult(state, tournament, opponent, {
    id: match.id, mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match), playedLive: true,
  });
  // Quem jogou bem sai mais confiante; quem foi mal sente.
  const lines = new Map(computeHltvPostMatchSummary(match).players.map((p) => [p.id, p]));
  const played = updateUserPlayers(next, (p) => {
    const line = lines.get(p.id);
    if (!line) return p;
    const blend = (career: number, now: number, digits: number) => Math.round((career * 0.9 + now * 0.1) * 10 ** digits) / 10 ** digits;
    return {
      ...p, morale: clamp(p.morale + clamp(Math.round((line.rating - 1) * 8), -4, 4), 0, 100),
      stats: {
        rating: blend(p.stats.rating, line.rating, 2), adr: blend(p.stats.adr, line.adr, 1),
        kast: Math.round(blend(p.stats.kast, line.kast, 1)), impact: blend(p.stats.impact, line.impact, 2),
      },
    };
  });
  return settleMatchDay(reviewMatch(state, spreadFmMatch(state, played, tournament, opponent, match), match));
}

/** Quanto o confronto de estilos vale em força: na partida jogada, o estilo certo rende perto de 5% de vitória a mais. */
const STYLE_GAP = 1.2;
const styleGap = (state: FmCareerState, opponentId: string, map: MapId): number => {
  const { TR, CT } = coachPlans(state, map);
  const rival = rivalHomeStyle(opponentId);
  return ((matchupPp(TR.style, rival) + matchupPp(CT.style, rival)) / 2 / MATCHUP_PP) * STYLE_GAP;
};

/**
 * Chance de vencer a partida da semana se o assistente comandar, 0..1. null sem adversário. O confronto de estilos só
 * entra depois que a demo mostrou como eles jogam: antes, a chance entregaria o segredo. `full` conta tudo.
 */
export function estimateFmWinProbability(state: FmCareerState, mapId?: MapId, full = false): number | null {
  const opponent = getNextFmOpponent(state);
  if (!opponent) return null;
  const user = getUserClub(state);
  const map = mapId ?? (state.veto.completed ? state.veto.pickedMaps[0] : state.selectedMapId);
  return winProbability(computeFmTeamRating(state) - lineupStrength(opponent) + (user.mapWinrates[map] - opponent.mapWinrates[map]) / 10
    + (selectedAntiStrat(state, opponent.id, map)?.bonusPct ?? 0) * 0.25 + livingStrengthGap(state, opponent, map)
    + depthStrengthGap(state, opponent, map) + planStrength(state, map)
    + (full || state.demoReview?.opponentId === opponent.id ? styleGap(state, opponent.id, map) : 0));
}

/** Resultado sem partida 3D, comandado pelo assistente. */
function simulateUserMatch(state: FmCareerState): FmCareerState {
  const tournament = getActiveTournamentForWeek(state);
  const opponent = getNextFmOpponent(state);
  if (!tournament || !opponent || hasPlayedThisWeek(state)) return state;
  state = reachMatchDay(state);
  const mapId = state.veto.completed ? state.veto.pickedMaps[0] : state.selectedMapId;
  const rng = rngFor(state, 'assistente');
  const p = estimateFmWinProbability(state, mapId, true)!;
  const won = rng() < p;
  // Quanto mais improvável o tropeço, mais apertado o placar do perdedor.
  const loser = clamp(Math.round(11 - Math.abs(p - 0.5) * (won === p > 0.5 ? 10 : 2) - rng() * 4), 2, 11);
  return settleMatchDay(reviewMatch(state, spreadFmMatch(state, applyUserResult(state, tournament, opponent, {
    id: `fm-${absWeek(state)}-${opponent.id}-${mapId}`, mapId,
    scoreUser: won ? 13 : loser, scoreOpponent: won ? loser : 13, playedLive: false,
  }), tournament, opponent)));
}

/** O assistente joga a partida de hoje. Exige o confronto que a tela mostrou, dia de jogo e nenhuma trava antes dele. */
export function delegateCurrentFixture(state: FmCareerState, fixtureKey: string): FmCareerState {
  return canPlayFixture(state, fixtureKey) ? simulateUserMatch(state) : state;
}

/** Mesma porta para jogar ao vivo e delegar. */
export function canPlayFixture(state: FmCareerState, fixtureKey: string): boolean {
  const { phase, fixture } = getDayContext(state);
  return phase === 'MATCH_DAY' && fixture?.key === fixtureKey && getAdvanceStops(state)[0]?.kind === 'FIXTURE';
}

/** Abre no 3D o confronto de hoje, pela mesma porta. */
export const playCurrentFixture = (state: FmCareerState, fixtureKey: string, mapId?: MapId): FmCareerState =>
  (canPlayFixture(state, fixtureKey) ? startFmCareerMatch(state, mapId) : state);

// ─── Virada da semana ────────────────────────────────────────────────────────

const RIVAL_VRS_K = 60;

/** Uma rodada entre os rivais, em pares próximos no ranking. */
function simulateRivalMatches(state: FmCareerState): FmCareerState {
  if (getCalendarWeek(state.week).tournaments.some((t) => t.kind === 'PAUSA')) return state;
  const rng = rngFor(state, 'rivais');
  const pairings: RivalPairing[] = [];
  const change = new Map<string, { points: number; result: FormResult }>();
  const queue = state.clubs.filter((c) => c.id !== state.userClubId);
  while (queue.length >= 2) {
    const a = queue.shift()!;
    const [b] = queue.splice(Math.floor(rng() * Math.min(5, queue.length)), 1);
    const aWon = rng() < winProbability(lineupStrength(a) - lineupStrength(b));
    const points = Math.round(RIVAL_VRS_K * (Number(aWon) - vrsExpectation(a.vrsPoints - b.vrsPoints)));
    change.set(a.id, { points, result: aWon ? 'V' : 'D' });
    change.set(b.id, { points: -points, result: aWon ? 'D' : 'V' });
    pairings.push({ aId: a.id, bId: b.id, aWon });
  }
  return spreadCircuitRound({
    ...state,
    clubs: rankClubs(state.clubs.map((c) => {
      const played = change.get(c.id);
      return played ? { ...c, vrsPoints: Math.max(50, c.vrsPoints + played.points), form: pushForm(c.form, played.result) } : c;
    })),
  }, pairings);
}

/** Chance semanal de ganhar um ponto de overall. */
function developPlayers(state: FmCareerState): FmCareerState {
  const rng = rngFor(state, 'evolucao');
  const trained = state.weeklyPlan.lastTrainedAbsWeek === absWeek(state) && state.weeklyPlan.focus !== 'DESCANSO';
  const camp = state.europeBootcamp.activeWeeks > 0;
  const psychologist = staffLevel(state, 'PSICOLOGO');
  return {
    ...state,
    clubs: state.clubs.map((c) => {
      const mine = c.id === state.userClubId;
      return {
        ...c,
        players: c.players.map((p) => {
          const rested = mine ? {
            ...p, fatigue: clamp(p.fatigue - 9, 0, 100), morale: clamp(p.morale + Math.ceil(psychologist / 2), 0, 100),
          } : p;
          if (p.overall >= p.potential) return rested;
          const base = mine ? 0.05 + (trained ? 0.05 : 0) + (camp ? 0.15 : 0) : 0.05;
          const chance = base * ageGrowthFactor(p.age) * (p.isStarter ? 1 : 0.7);
          return rng() < chance ? changeOverall(rested, 1, rng) : rested;
        }),
      };
    }),
  };
}

/** Caixa do mês e um mês a menos em cada contrato. */
function closeMonth(state: FmCareerState): FmCareerState {
  const { monthlyPayrollK, monthlySponsorK, monthlyStaffK } = state.finances;
  let next = book(state, 'Patrocínio do mês', monthlySponsorK, 'PATROCINIO');
  next = book(next, 'Loja e bilheteria', fanRevenueK(state), 'TORCIDA');
  next = book(next, 'Folha do elenco', -monthlyPayrollK, 'FOLHA');
  if (monthlyStaffK) next = book(next, 'Folha da comissão', -monthlyStaffK, 'FOLHA');
  const released: RealPlayer[] = [];
  next = {
    ...next,
    clubs: next.clubs.map((c) => {
      const mine = c.id === state.userClubId;
      const players = c.players.flatMap((p) => {
        if (p.loan) return [p];
        const contractMonths = p.contractMonths - 1;
        if (contractMonths > 0) return [{ ...p, contractMonths }];
        // Os rivais renovam sozinhos; o usuário perde quem não renovou.
        if (!mine) return [{ ...p, contractMonths: 24, salaryK: marketSalaryK(p.overall) }];
        released.push(p);
        return [];
      });
      const rivalCash = mine ? 0 : c.monthlySponsorK - c.players.reduce((s, p) => s + p.salaryK, 0);
      return ensureFiveStarters({ ...c, balanceK: c.balanceK + rivalCash, players }, `m${absWeek(state)}`);
    }),
    freeAgents: [...next.freeAgents, ...released.map(toFreeAgent)],
  };
  for (const p of released) {
    next = pushNews(next, { category: 'Mercado', title: `${p.nick} sai sem custo`, body: 'O contrato terminou e o jogador está livre no mercado.' });
  }
  next = syncFinances(next);
  if (next.finances.balanceK < 0) {
    next = pushInbox(shiftBoard(next, -8), {
      from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'Caixa no vermelho',
      body: `Fechamos o mês devendo ${formatMoneyK(-next.finances.balanceK)}. Precisamos cortar folha ou premiar mais.`, choices: [],
    });
  }
  return next;
}

/** Aniversário, queda dos veteranos e balanço da diretoria. */
function startNewSeason(state: FmCareerState): FmCareerState {
  const rng = rngFor(state, 'temporada');
  const birthday = <T extends RealPlayer>(p: T): T => ({ ...p, age: p.age + 1 });
  const club = getUserClub(state);
  const next: FmCareerState = {
    ...state, season: state.season + 1, week: 1, majorSpot: null, majorRun: null,
    clubs: state.clubs.map((c) => ({
      ...c, players: c.players.map((p) => {
        const older = birthday(p);
        return older.age >= 31 && rng() < 0.45 ? changeOverall(older, -1, rng) : older;
      }),
    })),
    freeAgents: state.freeAgents.map(birthday),
    academy: state.academy.map(birthday),
  };
  return pushNews(shiftBoard(next, club.vrsRank <= 15 ? 5 : 0), {
    category: 'Circuito', title: `Começa a temporada ${next.season}`, body: `${club.name} abre o ano em #${club.vrsRank} no VRS.`,
  });
}

/**
 * Fecha uma semana já liquidada ou livre e abre a seguinte: rivais, evolução, contas a cada quatro semanas, adversário e
 * caixa. Não joga nem treina por ninguém.
 */
function closeSettledWeek(state: FmCareerState): FmCareerState {
  const { season, week } = state;
  let next = closeCompetitions(simulateRivalMatches({ ...state, liveMatch: null }));
  next = developPlayers(next);
  next = advanceBootcamp(next);
  next = shiftChemistry(next, next.chemistry < 90 ? 1 + Math.ceil(staffLevel(next, 'ASSISTENTE_TATICO') / 2) : 0);
  next = settleLoans(next);
  next = expireWorkPlan(closeDepthWeek(advanceScouting(next)));
  next = checkRankMilestone(next);

  next = next.week >= SEASON_WEEKS ? retireVeterans(startNewSeason(next)) : { ...next, week: next.week + 1 };
  const isNewMonth = (absWeek(next) - 1) % WEEKS_PER_MONTH === 0;
  next = isNewMonth ? closeMonth(next) : syncFinances(next);
  next = prepareWeek(next);
  const tournament = getActiveTournamentForWeek(next);
  // A vaga já rende stickers: o dinheiro entra na semana em que o Major começa.
  if (tournament?.kind === 'MAJOR') next = reachMajorStage(next, tournament, 'CHALLENGERS');
  return openDepthWeek(sendWeeklyInbox(advanceFmWorld(next, { season, week }, isNewMonth), isNewMonth), isNewMonth);
}

/** Avança zero ou um dia. A parada, quando há, diz o que falta resolver. É o relógio da gestão. */
export const stepCareerDay = (state: FmCareerState): DayStep => stepDay(state, { runBatch: runWeeklySchedule, closeWeek: closeSettledWeek });

/**
 * Vira a semana de uma vez, com o assistente no lugar de quem não jogou. Só para testes e simulação em lote: a tela usa
 * stepCareerDay. Partida ao vivo em andamento trava a virada.
 */
export function advanceCareerWeek(state: FmCareerState): FmCareerState {
  if (state.liveMatch && !state.liveMatch.finished) return state;
  // A agenda da semana vem antes do jogo que ela prepara.
  const trained = runWeeklySchedule(state);
  const settled = trained.liveMatch ? finishFmCareerMatch(trained, trained.liveMatch) : simulateUserMatch(trained);
  return rebaseDiary(closeSettledWeek(settled));
}

/** Troca o tema visual da cabine. null volta ao tema do torneio da semana. */
export function setPreviewVenueTheme(state: FmCareerState, themeId: VenueThemeId | null): FmCareerState {
  return state.activeVenuePreview === themeId ? state : { ...state, activeVenuePreview: themeId };
}

/** Tema em vigor: a prévia escolhida ou o torneio da semana. */
export function getCurrentVenueTheme(state: FmCareerState) {
  return VENUE_THEMES[state.activeVenuePreview ?? getActiveTournamentForWeek(state)?.venue ?? 'bootcamp'];
}
