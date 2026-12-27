// Carreira FM: criação do save, semana, treino, bootcamp, Major e partida. Ponto de entrada do módulo.
// Importe sempre por este caminho; ../career.ts é a engine antiga, com cartas.
import { createVetoState } from '../../data/initialState.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { MARKET_NOW } from '../../data/marketNow.ts';
import {
  ACADEMY_PROSPECTS_POOL, createCustomClub, FREE_AGENTS, marketSalaryK, REAL_CLUBS,
} from '../../data/realTeams.ts';
import type { RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import { RATINGS_REV } from '../../data/ratingsRebase.ts';
import {
  BRAZIL_JOURNEY_MILESTONES, getActiveTournamentForWeek, getCalendarWeek, homeRegion, isSundayCup, SEASON_WEEKS, VENUE_THEMES,
} from '../../data/tournaments.ts';
import type { MajorStage, Tournament, VenueThemeId } from '../../data/tournaments.ts';
import type { CoachPlan, FormResult, LiveMatchState, MapId, PlayerAttributes, Side, UpsetPath } from '../../types.ts';
import { createCoach } from '../coach.ts';
import { adviseVeto, answerVeto } from '../mapVeto.ts';
import { hashSeed, ATTR, clamp, formatMoneyK, mapDisplayName } from '../career.ts';
import { computeHltvPostMatchSummary, createLiveMatchFromLineups, getOpponentScore, getUserScore } from '../liveMatch.ts';
import { simulateStatLines } from '../hltv/hltvEngine.ts';
import { isUnread, keepUnread, readSave, writeSave } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import { clubPrizeK, reviewSeason } from './balance.ts';
import { advanceBase, hintBase, tellFirsts } from './base/move.ts';
import { cityOffer, moveCostK, rentK } from './base/rules.ts';
import { closeDueGoals, DEBT_MONTH, fanRevenueK, noteBoard, openBoardJob, openBoardYear } from './board.ts';
import { rivalMood } from './rivalForm.ts';
import { drawnChance, isUnderdog, mapOfWeek, matchChance, oddsOf, seriesChance } from './chance.ts';
import type { MatchChance } from './chance.ts';
import { openDemoReview, rivalLean } from './demo.ts';
import { createLegacyStaff, playerMetaDelta, retireVeterans } from './depthMechanics.ts';
import {
  advanceMarket, advanceRumors, advanceTables, closeDepthWeek, canRunSchedule, forgetGone, getTeamworkBonus, hasStudied, matchPressure, openDepthWeek, recordDepthMatch, rivalSkillDelta, runHomeDay, runWeeklySchedule, scrimmedMaps, studyRival,
  sendPressConference, settleDebts, tiltFactorOf, trackArrivals,
  userSkillDelta,
} from './depth/index.ts';
import { sendWelcomeInbox } from './inbox.ts';
import {
  advanceFmWorld, freshPhone, keepMapMoments, starOfMap, livingMoraleShift, livingSkillBonus, migrateFmCareer, spreadCircuitRound, spreadFmMatch,
} from './living.ts';
import type { CoreFmCareer, RivalPairing } from './living.ts';
import { closeCompetitions, competitionIdOf, currentFixtureNode, majorInvites, prepareCompetition, recordCompetitionMatch, waitsForFriend, weekResults } from './competition.ts';
import type { FixtureNode } from './competition.ts';
import { fileCupMap, fileCupWeek } from './cupRun.ts';
import { placeOf, winsNeeded } from './formats.ts';
import { tellNewJob, tellShelf } from './news.ts';
import { currentStint, jobOffers } from './job.ts';
import { openFirstDay } from './firstDay.ts';
import { carryStory } from './phone/phone.ts';
import { wearJersey } from '../immersion/fragmovie.ts';
import { shiftRivalry } from './depth/press.ts';
import { arriveBySpot, awardSpots, takeSpot, tellSpots } from './spots.ts';
import { closeEntry } from './entryChoice.ts';
import { endSundayCup, enterSundayCup } from './sundayCup.ts';
import { drawRounds } from './quickMatch.ts';
import { withKills } from './scoreboard.ts';
import { mapScore } from '../overtime.ts';
import { zebraSpoils } from '../planRead.ts';
import { advanceNews, openPostMatchStory } from './dailyEvents.ts';
import { creditRatings, creditStoryRounds, storyShine } from './story/effects.ts';
import { rememberPlayers } from './story/people.ts';
import { settleDuels, settleStories } from './story/story.ts';
import { endsThisWeek, heldContract, WEEKS_PER_MONTH } from './depth/desk.ts';
import { benchCalls, creditBenchCalls } from './depth/lockerRoom.ts';
import { openShelf, shelfOf } from './depth/shelf.ts';
import { getDepth, inTalks, withDepth } from './depth/state.ts';
import { priceRange } from './depth/table.ts';
import { openWorldRumors } from './depth/transfers.ts';
import { deskLock } from './depth/window.ts';
import { rebaseDiary, stepDay } from './day.ts';
import { DECLINE, fallen, fileGrowth, growPlayer, PLAYING } from './growth.ts';
import { matchPace, rivalHabits, rivalStyle } from './prepCards.ts';
import { playRows } from '../playRead.ts';
import { creditCalls, delegatedReceipts, fileReceipts, liveReceipts } from './receipts.ts';
import { expireWorkPlan, imaginedRounds, reviewMatch, tallyMap } from './review.ts';
import type { DayStep } from './day.ts';
import { getAdvanceStops, getDayContext, syncDecisions } from './decisions.ts';
import { absDay, addNote, CLOSING_DAY, createDiary, firstDayOf, getDiary, isNewerSave, MATCH_DAY, withDiary } from './diary.ts';
import { advanceScouting, prospectsFor, settleLoans, tellLeft } from './market.ts';
import { resolveTeamBoard } from './tactics.ts';
import {
  absWeek, ageGrowthFactor, book, changeOverall, clubById, completeMilestone, computeFmTeamRating, ensureFiveStarters,
  getUserClub, lineupStrength, lowerFirst, mean, pushInbox, pushNews, rankClubs, rngFor, shiftBoard, shiftChemistry, staffLevel,
  isHuman, raceChance, seriesFatigue, seriesPoints, startersOf, syncFinances, toClubInfo, toFreeAgent, updateClub, updateUserPlayers, vrsExpectation, winProbability, worldRng,
} from './shared.ts';
import { closeYear } from './yearAsk.ts';
import type {
  AcademyProspect, CreateFmCareerOptions, FmBestOf, FmCareerState, FmGrowth, FmMapResult, FmMatchRecord, FmSeries, FmUpsetRecord, HiddenMoment, MajorStickerReport,
} from './types.ts';
import { closeUpsetPlan, drawPlan, dropUpsetPath, expectedVeto, homeRoute, livePlan, markedStats, matchPrep, planCard, seriesPlan, takeUpsetPath, upsetPlanFor } from './upset.ts';
import { weekPlayed } from './weekWorth.ts';

export type * from './types.ts';
export { HALF_ROUNDS, OVERTIME_HALF, REGULATION_ROUNDS, quickRounds, quickSides } from './quickMatch.ts';
export { withKills } from './scoreboard.ts';
export { generateOpponentHeatmap, openDemoReview, readHeatmap, optionOnMap, rehearsedOption, selectAntiStrat } from './demo.ts';
export { answerInboxMessage, markInboxRead } from './inbox.ts';
export { orderedStarters, resolveFmSidePlan, resolveTeamBoard, setFmSidePlan } from './tactics.ts';
export { jobRating, mainEdge, playEdges, playSpotsNow } from './playCards.ts';
export type { PlayEdge } from '../../types.ts';
export type { PlayOn, PlayReason, PlayReasonId } from './playCards.ts';
export { bestDay, bookPlay, dayFor, isWeekClosed, isWithAssistant, openDays, playDays, playLessons, setTrainingFocus, trainingFocus, unbookPlay, withAssistant } from './playWeek.ts';
export type { PlayDay, PlayLesson } from './playWeek.ts';
export { loanEnd,
  hireOrUpgradeStaff, launchScoutingMission, loanFeeK, LOAN_WEEKS, MAX_STAFF_LEVEL, missionPlan, withNextLevel, negotiateContractRenewal,
  promoteAcademyProspect, renewalAskFor, renewalAskK, SCOUTING_COST_K, signFreeAgent, STAFF_CATALOG, staffCostK, submitTransferBid,
  completeLineup, swapValueK, toggleStarterStatus, transferAskK,
} from './market.ts';
export { absWeek, brokenPromises, computeFmTeamRating, getUserClub, MAX_ROSTER, staffLevel, toClubInfo } from './shared.ts';
export {
  ADVANCE, askAdvance, boardAdvance, buildFinanceReport, computeOrgPressure, DEBT_MONTH, EARLY_ASK, fanRevenueK, getBoardReport, getDismissalRisk, isMarketFrozen, marketSponsorK, nextReviewWeek, orgMoraleShift, PRESSURE_LIMIT, RISK_LABEL, ULTIMATUM_BELOW,
  ULTIMATUM_COST, YEAR_TRUST, yearTerms,
} from './board.ts';
export type { BoardAdvance, BoardReport, FinanceReport } from './board.ts';
export { careerTitles, currentStint, jobOffers } from './job.ts';
export type { JobOffer, JobReason } from './job.ts';
export { yearAsk, yearSides } from './yearAsk.ts';
export type { MajorAsk, YearAsk, YearSide } from './yearAsk.ts';
export { campaignOf, CLUB_PRIZE_SHARE, clubPrizeK, cutLine, entryBar, isTitle, likelyEvent, nextDoor, seasonMajors, seasonTitles, weekCampaigns, weekMoney } from './balance.ts';
export type { CutLine, EntryBar, FmCampaign } from './balance.ts';
export { bestUse, chooseEntry, entryAdvice, entryResult, entryVoice, HOME_HABIT, homeToll, nextChoice, weekEntry } from './entryChoice.ts';
export type { EntryAdvice, EntryOption, EntryResult, WeekEntry } from './entryChoice.ts';
export { forecastEvent, forecastHome, forecastSunday, nextStakes, seedAmong } from './forecast.ts';
export { DIP_WEEKS } from './dips.ts';
export { fielded, sundayCup } from './sundayCup.ts';
export type { SundayOffer, SundaySub } from './sundayCup.ts';
export type { EarlyExit, EventForecast, HomeForecast, SeriesStakes } from './forecast.ts';
export { heldSpots, lostSpot, qualifierPrize, spotFeeK, weekQualifier } from './spots.ts';
export type { HeldSpot, QualifierPrize } from './spots.ts';
export {
  analyzeDemo, answerLeakedComms, clubMetaEdge, correctOwnVice, demoSessionsLeft, dismissLegacyStaff, getActiveCounter, FIX_FATIGUE, fixGain, IGNORED_COMMS,
  getHiddenVices, getRevealedVices, hireLegacyStaff, LEGACY_CATALOG, legacyHireCostK, playerMetaDelta, prepareCounter, rankMetaRoles,
} from './depthMechanics.ts';
export {
  addFmGraffiti, answerFmInterview, answerFmPhone, equipFmSticker, fmPickemWorld, previewFmPhone, readFmPhone, setFmPickem, getFmCoverage, getFmMatchPickem, getFmStatLeaders, getFmStatTable, getFmWorldRanking, migrateFmCareer,
} from './living.ts';

export * from './depth/index.ts';
export { canCallSale, canJourney, CLOSE_TEAM, clubOffers, currentCalls, decideSquad, DIFFICULTIES, difficultyOf, eventOdds, firstDayWaits, goalRank, openFirstDay, previewCalls, SHORT_CONTRACT, skipFirstDay, squadReport } from './firstDay.ts';
export type { CallsPreview, ClubOffer, Difficulty, EventOdds, Finding, RivalOdds, SquadCalls, SquadRead, SquadReport } from './firstDay.ts';
export { chancePoints } from './chance.ts';
export type { ChancePart, MatchChance } from './chance.ts';
export { BLOCK_SHARPENS, cardShare, analystEdge, careerPrep, chooseAnswer, chosenAnswer, duoAverage, matchPace, playsAgainst, rivalAnswers, rivalAsk, rivalDrill, rivalHabits, rivalStyle, seenPrep, SHARP_FROM, sharpnessOf, styleCards, STYLE_HOLD, weekBlocks, weekDrills, workPp } from './prepCards.ts';
export type { RivalAnswer, WeekCard, WeekDrill } from './prepCards.ts';
export { FEW_CASES, listedReceipts, mergeReceipts, receiptVerdict, weekReceipts } from './receipts.ts';
export type { ReceiptVerdict } from './receipts.ts';
export { prepMoves, TIRED, trainAsked } from './moves.ts';
export type { PrepMove } from './moves.ts';
export { DECLINE, growthOdds } from './growth.ts';
export type { GrowthOdds } from './growth.ts';
export { UPSET_PATHS } from './upset.ts';
export { planWeek, upsetSum, upsetView, withoutUpset } from './upsetView.ts';
export type { PlanWeek, UpsetDay, UpsetDetail, UpsetOffer, UpsetSum, UpsetView } from './upsetView.ts';
export { weekChange, weekWorth } from './weekWorth.ts';
export type { DayWorth, WeekWorth } from './weekWorth.ts';
export type { BoardFix } from './review.ts';
export { baseOf, FANS_LEFT, MOVE_WAIT, moveBlock, movePlan, placesFor, regionOfPlace, requestMove } from './base/move.ts';
export type { BaseLife, CircuitChange, MoveBlock, MovePlan, Mover } from './base/move.ts';
export { CITIES, cityOffer, GATE_AWAY, HOMESICK, isAway, moveCostK, rentAt, rentK, SPONSOR_GAP } from './base/rules.ts';
export type { AdaptReason, BaseCity, BasePlace, ClubBase } from './base/rules.ts';
export { boardFix, drillDays, dropWorkPlan, isPlanReady, MIN_TEST, openWorkPlan, planFocus, reviewPlayerId, TALK_BOND, TOPIC_BLOCK, topicMatch, weekCauses } from './review.ts';
export { fixtureKeyOf, getAdvanceStops, getDayContext, getDecisionChoices, getDeferredDecisions, isLineupValid, leaveSaleTable, resolveDecision, syncDecisions, trainingNeed } from './decisions.ts';
export type { DecisionChoice, DecisionResult, FmDayContext, FmFixture, FmPhase, FmStop, FmStopKind } from './decisions.ts';
export { absDay, CLOSING_DAY, DAYS_PER_WEEK, findDecision, getDiary, isPending, MATCH_DAY, trainedDays } from './diary.ts';
export type { DayStep } from './day.ts';
export { answerCall, callChoices, commentSide, declineCall, findCall, HANDLES, missCost, netChoices, openComments, OPEN_DAYS, replyCall, replyNet, risingNow, setQuiet, sideOf, storyOf, waitingCalls } from './phone/phone.ts';
export { choicesAfter, lineAt } from './phone/scripts.ts';
export type { NetComment, NetThread, NetTone, PhoneCall, PhoneStory, StoryFacts, StoryFx } from './phone/types.ts';
export { competitionIdOf, currentCompetitionId, currentFixtureNode, fixturePoints, fixtureStakes, getCompetitionView, isMajorId, majorIdOf, majorInvites } from './competition.ts';
export type { FixtureNode, FmCampaignStatus, FmCompetitionView, FmStageView } from './competition.ts';
export { cupLine, cupRunOf, cupWaits, leadersOf, seeCup } from './cupRun.ts';
export type { CupLine, CupStat } from './cupRun.ts';
export { FORMATS, isSwissNode, loserOf, placeOf, prizeShare, SWISS_ROUNDS, swissTable, winsNeeded } from './formats.ts';
export type { FixtureOutcome, StageKey, StageKind, StageSpec, StageStanding } from './formats.ts';

export const FM_SAVE_KEY = 'rtm-v3-manager';

/** false quando não gravou: sem espaço, sem armazenamento ou arquivo de uma versão mais nova do jogo. */
export const saveFmCareer = (state: FmCareerState, storage?: SaveStorage): boolean => !isNewerSave(state) && writeSave(FM_SAVE_KEY, state, storage);

/** Lê o save e completa o que uma versão antiga não gravava. */
export function loadFmCareer(storage?: SaveStorage): FmCareerState | null {
  const saved = readSave<CoreFmCareer>(
    FM_SAVE_KEY, (v) => !!v.clubs && v.clubs.length >= 40 && !!v.veto && v.clubs.some((c) => c.id === v.userClubId) && Array.isArray(v.matchHistory), storage,
  );
  return saved && migrateFmCareer(saved);
}

/** Abre o save deste aparelho. O que não abre ganha uma cópia ao lado, e a escolha do clube avisa. */
export function openFmCareer(storage?: SaveStorage): FmCareerState | null {
  const state = loadFmCareer(storage);
  if (!state) keepUnread(FM_SAVE_KEY, storage);
  return state;
}
export const hasUnreadCareer = (storage?: SaveStorage): boolean => isUnread(FM_SAVE_KEY, storage);

const pushForm = (form: FormResult[], result: FormResult) => [...form, result].slice(-5);

/** Semente de uma carreira nova: o relógio e 64 bits do sorteador do navegador. */
export function newCareerSeed(now = Date.now()): string {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return `${now.toString(36)}.${a.toString(36)}${b.toString(36)}`;
}

// ─── Criação ─────────────────────────────────────────────────────────────────

/** O clube novo ocupa a vaga do pior clube de outra região. Os jogadores dele ficam livres. */
function enterCustomClub(clubs: RealClub[], custom: RealClub): { clubs: RealClub[]; released: RealPlayer[] } {
  const leaving = [...clubs].reverse().find((c) => c.region !== custom.region)!;
  return {
    clubs: rankClubs([...clubs.filter((c) => c.id !== leaving.id), custom]),
    released: leaving.players.filter((p) => !p.academy).map(toFreeAgent),
  };
}

/** A mesa de quem acabou de chegar a um clube: tudo que é do trabalho, e não do circuito. */
const emptyDesk = (club: RealClub, region: RegionId, prospects: readonly AcademyProspect[] = ACADEMY_PROSPECTS_POOL) => ({
  staff: [],
  academy: structuredClone(prospects.filter((p) => p.region === region).slice(-2)),
  scoutingMissions: [], negotiations: [],
  finances: {
    balanceK: 0, monthlyPayrollK: 0, monthlyStaffK: 0, monthlySponsorK: 0, prizeMoneyK: 0, stickerMoneyK: 0, ledger: [],
  },
  majorStickers: { totalK: 0, history: [] },
  board: { confidence: 60, mood: 'SATISFEITA' as const, expectation: club.boardExpectation },
  weeklyPlan: {
    focus: 'UTILITARIO' as const, targetMapId: null, lastTrainedAbsWeek: null, proficiency: { utility: 50, retake: 50, antiEco: 50 },
  },
  demoReview: null, activeVenuePreview: null,
  europeBootcamp: { activeWeeks: 0, totalCompleted: 0, cooldownWeeks: 0, costK: BOOTCAMP_COST_K },
  majorSpot: null, majorRun: null,
  nextOpponentId: null, lastMatchAbsWeek: null,
  veto: createVetoState('BO1'), selectedMapId: MAP_IDS.reduce((a, b) => (club.mapWinrates[b] > club.mapWinrates[a] ? b : a)), liveMatch: null,
  news: [], inbox: [], matchHistory: [],
  // Caixa e demo já perguntam pela comissão; o resto do mundo vivo precisa do adversário definido.
  legacy: createLegacyStaff(),
});

/**
 * Save novo com um clube real (id de REAL_CLUBS) ou com options.customClub; neste caso o primeiro
 * argumento é ignorado. BRASIL_MAJOR só existe para clube BR/SA: em outra região, a carreira vira GLOBAL.
 */
export function createFmCareer(clubIdOrCustom: string, options: CreateFmCareerOptions = {}): FmCareerState {
  const { customClub, careerMode: requested = 'GLOBAL', seed, matchSalt = seed, marketNow = MARKET_NOW, humanClubIds } = options;
  let clubs = structuredClone(REAL_CLUBS);
  let freeAgents = structuredClone(FREE_AGENTS);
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
  const shelved = openShelf(clubs, marketNow, userClubId);
  clubs = shelved.clubs;
  const club = clubs.find((c) => c.id === userClubId);
  if (!club) throw new Error(`Clube desconhecido: ${clubIdOrCustom}`);
  const careerMode = requested === 'BRASIL_MAJOR' && club.region === 'BR/SA' ? 'BRASIL_MAJOR' : 'GLOBAL';

  const city = customClub?.base ? cityOffer(customClub.base) : null;
  const base: CoreFmCareer = {
    ...(city && city.region !== club.region && { base: { city: city.id, region: city.region, since: 1, born: true as const } }),
    ...(matchSalt && { matchSalt }), ...(seed && { seed }), ratingsRev: RATINGS_REV,
    careerMode, season: 1, week: 1, userClubId, ...(humanClubIds && { humanClubIds }), clubs, freeAgents,
    ...emptyDesk(club, city?.region ?? club.region, prospectsFor({ humanClubIds, userClubId })),
    chemistry: customClub ? 48 : 62,
    brazilMilestones: careerMode === 'BRASIL_MAJOR' ? BRAZIL_JOURNEY_MILESTONES.map((m) => ({ ...m, completed: false })) : [],
    nextSerial: 1,
  };
  const opened = pushNews(migrateFmCareer(prepareWeek(syncFinances(base as FmCareerState))), {
    category: 'Circuito', title: `${club.name} abre a temporada em #${club.vrsRank} no VRS`,
    body: careerMode === 'BRASIL_MAJOR'
      ? 'A Jornada Brasil começa no servidor. O destino é o palco do Major.'
      : `Meta da diretoria: ${lowerFirst(club.boardExpectation)}.`,
  });
  const started = openWorldRumors(withDepth(sendWelcomeInbox(opened), { shelf: shelved.shelf }));
  const told = tellShelf(started, shelved.shelf, (p) => priceRange(started, p)?.[0] ?? 0);
  const settled = told.base ? book(told, `Instalação da sede: ${VENUE_THEMES[city!.venue].city}`, -moveCostK(told, city!.id), 'SEDE') : told;
  return { ...settled, diary: createDiary(settled) };
}

/** O clube que ficou para trás segue como os outros: quem estava emprestado volta para casa, e ninguém fica sem contrato. */
function handOver(state: FmCareerState): FmCareerState {
  const old = getUserClub(state);
  const back = old.players.filter((p) => p.loan);
  const kept = old.players.filter((p) => !p.loan).map((p) => (p.contractMonths > 0 ? p : { ...p, contractMonths: 12 }));
  return {
    ...state, clubs: state.clubs.map((c) => {
      if (c.id === old.id) return ensureFiveStarters({ ...c, balanceK: Math.max(0, c.balanceK), players: kept }, `troca-${absWeek(state)}`);
      const home = back.filter((p) => p.loan!.ownerClubId === c.id).map((p) => ({ ...p, loan: undefined, clubId: c.id, isStarter: false }));
      return home.length ? { ...c, players: [...c.players, ...home] } : c;
    }),
  };
}

/** Calor da rivalidade com quem demitiu. */
const GRUDGE = 35;

/**
 * O técnico demitido assina com um dos clubes que o procuraram. O circuito continua de onde estava: semana, elencos,
 * ranking e taças são os mesmos. A mesa é nova, e o que é da pessoa vai junto: as passagens, as camisas e os adesivos.
 */
export function takeJob(state: FmCareerState, clubId: string): FmCareerState {
  if (!state.fired || !jobOffers(state).some((x) => x.club.id === clubId)) return state;
  const world = handOver(state), old = getUserClub(world), club = clubById(world, clubId)!;
  const { graffiti, stickers, pickem, hall } = state.immersion;
  const taken = new Set([...world.clubs.flatMap((c) => c.players), ...world.freeAgents].map((p) => p.id));
  const desk = emptyDesk(club, club.region);
  const opening = new Set(getCalendarWeek(state.week).tournaments.filter((t) => !t.opensAt && t.majorStage !== 'LEGENDS').map((t) => competitionIdOf(state.season, t)));
  const base: CoreFmCareer = {
    ...(state.matchSalt && { matchSalt: state.matchSalt }), ...(state.seed && { seed: state.seed }), ...(state.saveName && { saveName: state.saveName }), ratingsRev: state.ratingsRev,
    careerMode: state.careerMode, season: state.season, week: state.week, userClubId: clubId, clubs: world.clubs, freeAgents: world.freeAgents,
    ...desk, academy: desk.academy.filter((p) => !taken.has(p.id)),
    chemistry: 62, brazilMilestones: state.brazilMilestones, nextSerial: state.nextSerial,
    majorInvites: state.majorInvites, spots: state.spots,
    // O que abriu nesta segunda abre de novo, com o clube certo dentro. Nenhum jogo dele foi visto.
    competitions: state.competitions?.filter((c) => !opening.has(c.id)),
    honours: state.honours?.map((h) => ({ ...h, place: undefined })),
    meta: state.meta, hltv: { ...state.hltv, interviews: [], fanSupport: 50, lastResults: state.hltv.lastResults.map((r) => ({ ...r, mine: undefined })) },
    job: { since: absWeek(state), fromRank: club.vrsRank },
    past: [currentStint(state), ...(state.past ?? [])],
  };
  const { shelf, moves, knowledge, bondLog } = getDepth(state);
  const former = rememberPlayers(state, getUserClub(state).players, old.name);
  let next = openBoardJob(migrateFmCareer(prepareWeek(syncFinances(base as FmCareerState))));
  next = withDepth(next, { shelf, moves, knowledge, former, ...(bondLog && { bondLog: Object.fromEntries(Object.entries(bondLog).filter(([id]) => id in former)) }) });
  // O celular do clube novo já abre sabendo quem quer vir junto.
  next = { ...next, immersion: { ...carryStory(state, freshPhone(next)).immersion, graffiti, stickers, pickem, hall: wearJersey(hall, club, state.season) } };
  next = shiftRivalry(tellNewJob(sendWelcomeInbox(next), old), old.id, GRUDGE, `${old.name} demitiu o técnico que hoje está em ${club.name}.`);
  return openFirstDay({ ...next, diary: createDiary(next) });
}

// ─── Adversário e veto ───────────────────────────────────────────────────────

/** Veto no formato do confronto e demo do adversário. Vale para o primeiro jogo da semana e para cada um que vier depois. O plano era do rival anterior. */
export function openFixture(input: FmCareerState): FmCareerState {
  const state = closeUpsetPlan(input);
  const next: FmCareerState = {
    ...state, veto: createVetoState(`BO${currentFixtureNode(state)?.bestOf ?? 1}`), shownRates: getUserClub(state).mapWinrates, demoReview: null, series: null,
  };
  return next.nextOpponentId ? openDemoReview({ ...next, selectedMapId: assistantMap(next) }) : next;
}

/** O clube como os dois lados o conhecem no veto: o que ele mostrou até o confronto abrir. O treino da semana ninguém viu. */
const shownClub = (state: FmCareerState) => ({ mapWinrates: state.shownRates ?? getUserClub(state).mapWinrates });

/** O primeiro mapa que sai se o assistente terminar o veto como ele está: é o que a semana prepara. */
function assistantMap(state: FmCareerState): MapId {
  const opponent = getNextFmOpponent(state);
  return (opponent && expectedVeto(state, opponent).pickedMaps[0]) || state.selectedMapId;
}

/** O mapa previsto acompanha o veto aberto. A demo aberta era de outro mapa: refaz para o que vai ser jogado. */
function aimAtVeto(state: FmCareerState): FmCareerState {
  if (!state.nextOpponentId || state.liveMatch || hasPlayedThisWeek(state)) return state;
  const selectedMapId = assistantMap(state);
  return selectedMapId === state.selectedMapId ? state : openDemoReview({ ...state, selectedMapId });
}

/** Inscrição, chave e primeiro confronto da semana corrente. */
const prepareWeek = (state: FmCareerState): FmCareerState => openFixture(prepareCompetition(state));

export function getNextFmOpponent(state: FmCareerState): RealClub | null {
  return state.clubs.find((c) => c.id === state.nextOpponentId) ?? null;
}

/** Ban ou pick do usuário, com a resposta da IA na hora. */
export function stepFmVeto(state: FmCareerState, mapId: MapId): FmCareerState {
  const opponent = getNextFmOpponent(state);
  if (!opponent || state.veto.completed || !state.veto.available.includes(mapId)) return state;
  return aimAtVeto({ ...state, veto: answerVeto(state.veto, mapId, shownClub(state), opponent) });
}

/** O mapa que o assistente banaria ou escolheria agora. Com o plano de levar para a nossa casa, o que leva a ela. */
export function suggestVetoMap(state: FmCareerState): MapId | null {
  const opponent = getNextFmOpponent(state);
  if (!opponent) return null;
  return upsetPlanFor(state, opponent.id)?.path === 'HOME' ? homeRoute(state, opponent).next : adviseVeto(state.veto, shownClub(state), opponent);
}

/** O assistente termina o veto que ficou aberto. */
export function completeFmVeto(state: FmCareerState): FmCareerState {
  let next = state;
  while (!next.veto.completed) {
    const mapId = suggestVetoMap(next);
    if (!mapId) return state;
    next = stepFmVeto(next, mapId);
  }
  return next;
}

// ─── O plano contra o favorito ───────────────────────────────────────────────

/**
 * Escolhe por onde ganhar do favorito desta semana, e a agenda e o veto passam a seguir o caminho. Punir um costume sem
 * ter estudado o time gasta uma sessão de estudo. Entre dois mapas da série ainda dá para trocar.
 */
export function chooseUpset(state: FmCareerState, path: UpsetPath, moment?: HiddenMoment): FmCareerState {
  const opponent = getNextFmOpponent(state);
  if (!opponent || state.liveMatch || hasPlayedThisWeek(state)) return state;
  const ready = path === 'VICE' && !hasStudied(state, opponent.id) ? studyRival(state) : state;
  return aimAtVeto(takeUpsetPath(ready, opponent, path, moment));
}
/** Desiste do plano: a agenda dos dias que faltam volta ao que era. */
export const dropUpset = (state: FmCareerState): FmCareerState => (state.upsetPlan && !state.liveMatch ? aimAtVeto(dropUpsetPath(state)) : state);

// ─── Treino e bootcamp ───────────────────────────────────────────────────────

export const BOOTCAMP_COST_K = 45;
export const BOOTCAMP_WEEKS = 2;
/** Domínio que o bootcamp alcança. Mapa que já passou disso fica como está. */
export const BOOTCAMP_CAP = 85;
/** O que cada semana de bootcamp rende e cobra. */
export const BOOTCAMP_GAIN = { maps: 2, attributes: 1, chemistry: 3, utility: 6, retake: 4, fatigue: 5 } as const;
const BOOTCAMP_COOLDOWN_WEEKS = 8;

/** Duas semanas de scrims contra times Tier 1 da Europa. Sem caixa, em andamento ou em espera, não muda nada. */
export function startEuropeBootcamp(state: FmCareerState): FmCareerState {
  const { activeWeeks, cooldownWeeks, costK } = state.europeBootcamp;
  if (homeRegion(state) === 'EU' || activeWeeks > 0 || cooldownWeeks > 0 || getUserClub(state).balanceK < costK) return state;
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
    mapWinrates: Object.fromEntries(MAP_IDS.map((id) => [id, Math.max(c.mapWinrates[id], Math.min(BOOTCAMP_CAP, c.mapWinrates[id] + BOOTCAMP_GAIN.maps))])) as Record<MapId, number>,
    players: c.players.map((p) => ({
      ...p, fatigue: clamp(p.fatigue + BOOTCAMP_GAIN.fatigue, 0, 100),
      attributes: p.attributes.map((v, i) => (i === ATTR.UTILITARIO || i === ATTR.POSICIONAMENTO || i === ATTR.COMUNICACAO
        ? Math.min(99, v + BOOTCAMP_GAIN.attributes) : v)) as PlayerAttributes,
    })),
  }));
  next = {
    ...shiftChemistry(next, BOOTCAMP_GAIN.chemistry),
    weeklyPlan: {
      ...next.weeklyPlan,
      proficiency: { ...proficiency, utility: clamp(proficiency.utility + BOOTCAMP_GAIN.utility, 0, 100), retake: clamp(proficiency.retake + BOOTCAMP_GAIN.retake, 0, 100) },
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
export const STAGE_NAME: Record<MajorStage, string> = { CHALLENGERS: 'Fase suíça', LEGENDS: 'Playoffs', CHAMPIONS: 'título' };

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
    title: stage === 'CHAMPIONS' ? `${getUserClub(state).name} é campeão do ${tournament.name}` : `${tournament.name}: ${stage === 'LEGENDS' ? 'estamos nos playoffs' : 'começa a fase suíça'}`,
    body: `Os stickers renderam ${formatMoneyK(paidK)}.`,
  });
}

// ─── Partida do usuário ──────────────────────────────────────────────────────

/** Aproveitamento do mapa anda mais devagar que o número de mapas da temporada. */
const MAP_RATE_CHANCE = 0.35;
/** Confiança da diretoria no título, por tier do evento. O Major tem a conta própria. */
const TITLE_BOARD: Record<1 | 2 | 3, number> = { 1: 14, 2: 9, 3: 6 };

export const hasPlayedThisWeek = (state: FmCareerState) => state.lastMatchAbsWeek === absWeek(state);

interface SeriesOutcome {
  id: string;
  bestOf: FmBestOf;
  maps: FmMapResult[];
  scoreUser: number;
  scoreOpponent: number;
  fixture: FixtureNode | null;
  /** Não há outro jogo do clube nesta semana. */
  last: boolean;
  /** Colocação final, quando a campanha acabou aqui. */
  place: [number, number] | null;
  /** Só quando o rival entrou favorito ou o time levou um plano. */
  upset?: FmUpsetRecord;
}

/** Abaixo desta chance pelo ranking, a vitória é zebra: o vestiário sente em dobro. */
const UPSET = 0.4;

/** Efeitos de uma série do usuário, jogada ao vivo ou comandada pelo assistente. */
function applyUserResult(state: FmCareerState, tournament: Tournament, opponent: RealClub, outcome: SeriesOutcome): FmCareerState {
  const { maps, bestOf, scoreUser, scoreOpponent, fixture, last, place, upset } = outcome;
  const user = getUserClub(state);
  const won = scoreUser > scoreOpponent;
  const zebra = zebraSpoils(upset, won);
  const title = place?.[1] === 1;
  const expected = vrsExpectation(user.vrsPoints - opponent.vrsPoints);
  const vrsDelta = seriesPoints(tournament, user.vrsPoints - opponent.vrsPoints, won);
  const isMajor = tournament.kind === 'MAJOR';
  const prizeK = place ? clubPrizeK(tournament, place) : 0;
  const form: FormResult = won ? 'V' : 'D';
  const psychologist = staffLevel(state, 'PSICOLOGO');
  const rng = rngFor(state, `mapas-${outcome.id}`);
  const mapShift = new Map<MapId, number>();
  for (const m of maps) if (rng() < MAP_RATE_CHANCE) mapShift.set(m.mapId, (mapShift.get(m.mapId) ?? 0) + (m.scoreUser > m.scoreOpponent ? 1 : -1));
  const fatigue = seriesFatigue(tournament, maps.length, isSundayCup(state));

  let next: FmCareerState = { ...closeUpsetPlan(state), liveMatch: null, series: null, ...(last && { lastMatchAbsWeek: absWeek(state) }) };
  if (prizeK) next = book(next, `Premiação: ${tournament.name}`, prizeK, 'PREMIACAO');
  next = {
    ...next,
    clubs: rankClubs(next.clubs.map((c) => {
      if (c.id === user.id) {
        return {
          ...c, vrsPoints: Math.max(50, c.vrsPoints + vrsDelta), form: pushForm(c.form, form),
          mapWinrates: Object.fromEntries(MAP_IDS.map((id) => [id, clamp(c.mapWinrates[id] + (mapShift.get(id) ?? 0), 20, 90)])) as Record<MapId, number>,
          players: c.players.map((p) => (p.isStarter ? {
            ...p, form: pushForm(p.form, form), fatigue: clamp(p.fatigue + fatigue, 0, 100),
            morale: clamp(p.morale + zebra.morale + (title ? 8 : won ? (expected < UPSET ? 2 : 1) : last ? -2 + Math.min(1, Math.ceil(psychologist / 2)) : -1), 0, 100),
          } : p)),
        };
      }
      return c.id === opponent.id
        ? { ...c, vrsPoints: Math.max(50, c.vrsPoints - Math.round(vrsDelta / 2)), form: pushForm(c.form, won ? 'D' : 'V') }
        : c;
    })),
  };
  const record: FmMatchRecord = {
    id: outcome.id, season: state.season, week: state.week, tournamentId: tournament.id, tournamentName: tournament.name,
    venue: tournament.venue, opponentId: opponent.id, opponentName: opponent.name, mapId: maps[maps.length - 1].mapId,
    scoreUser, scoreOpponent, result: form, prizeK, vrsDelta, playedLive: maps.some((m) => m.playedLive),
    day: getDiary(state).day === CLOSING_DAY ? CLOSING_DAY : MATCH_DAY,
    ...(bestOf > 1 && { bestOf, maps: maps.map(({ mapId, scoreUser: us, scoreOpponent: them, playedLive, rounds }) => ({ mapId, scoreUser: us, scoreOpponent: them, playedLive, rounds })) }),
    ...(fixture && { competitionId: fixture.edition.id, nodeId: fixture.node.id }), ...(place && { place }), ...(upset && { upset }),
  };
  next = { ...next, matchHistory: [record, ...next.matchHistory].slice(0, 300) };
  // Ganhar de quem estava acima vale mais para a diretoria, e a zebra vale mais ainda. O título vale à parte.
  next = shiftBoard(shiftChemistry(next, won ? 1 : -1), zebra.board + (won ? 1 + (1 - expected) * 2 : -expected * 3));
  if (title && !isMajor) next = shiftBoard(next, TITLE_BOARD[tournament.tier]);
  if (last) {
    next = pushNews(next, {
      category: 'Circuito',
      title: `${won ? 'Vitória' : 'Derrota'} por ${scoreUser}–${scoreOpponent} contra ${opponent.name}`,
      body: `${tournament.name}${bestOf > 1 ? '' : `, ${mapDisplayName(record.mapId)}`}. ${vrsDelta < 0 ? '−' : '+'}${Math.abs(vrsDelta)} pontos de VRS, agora em #${getUserClub(next).vrsRank}.`,
    });
  }
  if (title && !isMajor) {
    next = pushNews(next, { category: 'Circuito', title: `${user.name} é campeão do ${tournament.name}`, body: `A taça rendeu ${formatMoneyK(prizeK)} ao clube.` });
  }
  next = takeSpot(next, tournament, place);

  if (won) next = completeMilestone(next, 'primeira-vitoria');
  if (tournament.tier === 1) next = completeMilestone(next, 'rmr-americas');
  if (isMajor) {
    // Quem começa direto pela partida ainda não recebeu a primeira fase.
    next = reachMajorStage(next, tournament, 'CHALLENGERS');
    // Sem chave, o save é antigo: ali cada semana do Major era um jogo só.
    const through = fixture ? last && !place : won;
    if (title || (!fixture && won && tournament.majorStage === 'LEGENDS')) next = reachMajorStage(next, tournament, 'CHAMPIONS');
    else if (place || (!fixture && !won)) next = { ...next, majorRun: { ...next.majorRun!, eliminated: true } };
    else if (through && tournament.majorStage === 'CHALLENGERS') next = reachMajorStage(next, tournament, 'LEGENDS');
  }
  next = recordDepthMatch(checkRankMilestone(next), record, tournament);
  return last ? sendPressConference(next, record, tournament) : next;
}

const checkRankMilestone = (state: FmCareerState) =>
  (getUserClub(state).vrsRank <= 30 ? completeMilestone(state, 'top-30') : state);

/**
 * Ritmo que o treinador deixou na prancheta para este mapa, por lado. A economia é ordem de jogo: começa equilibrada e
 * muda no banco, e no jogo sem controle já sai forçando.
 */
const coachPlans = (state: FmCareerState, opponentId: string, mapId: MapId): Record<Side, CoachPlan> => {
  const economy = upsetPlanFor(state, opponentId)?.path === 'CHAOS' ? 'AGRESSIVA' : 'EQUILIBRADA';
  const plan = (side: Side): CoachPlan => ({ style: matchPace(state, opponentId, mapId, side), economy });
  return { TR: plan('TR'), CT: plan('CT') };
};

/** Identidade do confronto: entra na semente dos mapas, no registro e no relatório. */
const seriesIdOf = (state: FmCareerState, opponentId: string, fixture: FixtureNode | null) =>
  `fm-${absWeek(state)}-${opponentId}${fixture ? `-${fixture.node.id.slice(fixture.edition.id.length + 1)}` : ''}`;
const seriesOf = (state: FmCareerState, key: string, bestOf: FmBestOf): FmSeries => (state.series?.fixtureKey === key ? state.series : { fixtureKey: key, bestOf, maps: [] });

/** Fase do jogo para o rótulo da transmissão. */
const phaseOf = ({ node: { round } }: FixtureNode): { stakes?: 'PLAYOFF' | 'FINAL' } =>
  (round === 'F' ? { stakes: 'FINAL' } : round === 'SF' || round === 'QF' || round === 'R16' ? { stakes: 'PLAYOFF' } : {});

/** Mapa que o confronto joga agora. Série longa sem veto fechado: o assistente fecha. */
function nextMap(state: FmCareerState): { state: FmCareerState; mapId: MapId; series: FmSeries; fixture: FixtureNode | null; id: string } {
  const fixture = currentFixtureNode(state);
  const bestOf = fixture?.bestOf ?? 1;
  const ready = bestOf > 1 ? completeFmVeto(state) : state;
  const id = seriesIdOf(state, state.nextOpponentId!, fixture);
  const open = seriesOf(ready, id, bestOf);
  const mapId = (ready.veto.completed && ready.veto.pickedMaps[open.maps.length]) || ready.selectedMapId;
  const maps = bestOf > 1 ? ready.veto.pickedMaps : [mapId];
  const opponent = getNextFmOpponent(state)!;
  const series = open.maps.length ? open : { ...open, odds: oddsOf(ready, (s) => raceChance(maps.map((map) => matchChance(s, opponent, map).chance), winsNeeded(bestOf))) };
  return { state: ready, mapId, series, fixture, id };
}

/** Mapas já jogados do confronto aberto. */
export function openSeries(state: FmCareerState): { bestOf: FmBestOf; maps: FmMapResult[]; user: number; opponent: number } | null {
  if (!state.nextOpponentId || hasPlayedThisWeek(state)) return null;
  const fixture = currentFixtureNode(state);
  const { bestOf, maps } = seriesOf(state, seriesIdOf(state, state.nextOpponentId, fixture), fixture?.bestOf ?? 1);
  const user = maps.filter((m) => m.scoreUser > m.scoreOpponent).length;
  return { bestOf, maps, user, opponent: maps.length - user };
}

/** Na partida a moral pesa em cada duelo. Sai da força o que ela contaria duas vezes, em pontos por ponto de moral. */
const LIVE_MORALE = 0.09;

/**
 * Abre o próximo mapa da semana no 3D, em liveMatch, do round 1. `mapId` troca o mapa só em jogo de um mapa.
 * Sem torneio, com a semana já encerrada ou outra partida em andamento, devolve o mesmo estado.
 */
export function startFmCareerMatch(input: FmCareerState, mapId?: MapId): FmCareerState {
  const tournament = getActiveTournamentForWeek(input);
  const opponent = getNextFmOpponent(input);
  if (!tournament || !opponent || input.liveMatch || hasPlayedThisWeek(input)) return input;
  const { state, series, fixture, id: seriesId, mapId: drawn } = nextMap(input);
  const user = getUserClub(state);
  const map = series.bestOf === 1 && mapId ? mapId : drawn;
  const venue = VENUE_THEMES[tournament.venue];
  const userMorale = clamp(mean(startersOf(user).map((p) => p.morale)) + livingMoraleShift(state), 0, 100);
  const teamBonus = computeFmTeamRating(state) - lineupStrength(user) + livingSkillBonus(state) - (userMorale - 70) * LIVE_MORALE;
  const patch = state.meta.current;
  const mapEdge = (user.mapWinrates[map] - opponent.mapWinrates[map]) / 10;
  const id = `${seriesId}-${map}`;
  const hit = drawPlan(state, opponent, id);
  const odds = oddsOf(state, (s) => matchChance(s, opponent, map).chance);
  const won = series.maps.filter((m) => m.scoreUser > m.scoreOpponent).length;
  const shine = storyShine(state);
  const theirMood = rivalMood(state, opponent);
  const liveMatch = createLiveMatchFromLineups({
    id,
    ...(state.matchSalt && { seed: hashSeed(`${state.matchSalt}-${id}`) }),
    mapId: map,
    opponent: toClubInfo(opponent),
    stageLabel: tournament.name,
    user: startersOf(user).map((p) => ({ id: p.id, nick: p.nick, role: p.role, age: p.age, skill: p.overall + teamBonus + mapEdge + playerMetaDelta(p, patch) + userSkillDelta(state, p, tournament.lan) + shine[p.id], attributes: p.attributes, tiltFactor: tiltFactorOf(p.id) })),
    rival: startersOf(opponent).map((p) => ({ id: p.id, nick: p.nick, role: p.role, age: p.age, skill: p.overall + theirMood + playerMetaDelta(p, patch) + rivalSkillDelta(p, tournament.lan), attributes: p.attributes, tiltFactor: tiltFactorOf(p.id) })),
    userMorale,
    startRound: 1,
    venueContext: {
      venueId: venue.id, arenaLabel: venue.arena, city: venue.city, crowdSize: tournament.crowdSize, pressure: matchPressure(state, opponent.id, tournament.pressure),
      event: tournament.name, major: tournament.kind === 'MAJOR',
      ...(fixture ? phaseOf(fixture) : tournament.majorStage === 'LEGENDS' && { stakes: 'FINAL' as const }),
      ...(series.bestOf > 1 && { series: { bestOf: series.bestOf, map: series.maps.length + 1, user: won, opponent: series.maps.length - won } }),
    },
    psychologistLevel: staffLevel(state, 'PSICOLOGO'),
    teamwork: getTeamworkBonus(state),
    prep: matchPrep(state, opponent, map, hit),
    plan: livePlan(state, opponent, map, hit),
    odds,
    underdog: isUnderdog(odds),
    rivalHabits: rivalHabits(state, opponent, map),
    rivalLean: rivalLean(state, opponent, map),
    board: resolveTeamBoard(state, map, opponent),
    coach: createCoach(opponent.id, coachPlans(state, opponent.id, map), rivalStyle(opponent)),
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

/** Depois de um mapa: a série continua, ou o resultado vai para a chave, o caixa, o ranking e o resto do mundo. */
function recordMap(input: FmCareerState, tournament: Tournament, opponent: RealClub, fixture: FixtureNode | null, series: FmSeries, map: FmMapResult, match?: LiveMatchState, moraleBefore = starterMorale(input)): FmCareerState {
  const credited = creditRatings(creditStoryRounds(input, map.scoreUser, map.scoreOpponent), map.lines ?? []);
  const state = fixture ? fileCupMap(credited, fixture.edition.id, opponent.id, map) : credited;
  const maps = [...series.maps, map];
  const { bestOf } = series;
  const user = maps.filter((m) => m.scoreUser > m.scoreOpponent).length;
  const need = winsNeeded(bestOf);
  if (user < need && maps.length - user < need) {
    const next: FmCareerState = { ...state, liveMatch: null, series: { ...series, maps, moraleFrom: series.moraleFrom ?? moraleBefore } };
    const mapId = next.veto.pickedMaps[maps.length];
    return openDemoReview({ ...next, selectedMapId: mapId });
  }
  const [scoreUser, scoreOpponent] = bestOf === 1 ? [map.scoreUser, map.scoreOpponent] : [user, maps.length - user];
  // Um mapa só: o registro tem o id da partida que o 3D abriu.
  const id = bestOf === 1 ? `${series.fixtureKey}-${map.mapId}` : series.fixtureKey;
  const charted = fixture ? recordCompetitionMatch(state, fixture, { matchId: id, won: user >= need, scoreUser, scoreOpponent }) : state;
  const following = fixture && currentFixtureNode(charted);
  // Na sala, a chave pode estar parada no jogo do amigo: a semana deste clube ainda não acabou.
  const waiting = !!fixture && !following && waitsForFriend(charted, fixture);
  const edition = fixture && charted.competitions!.find((c) => c.id === fixture.edition.id)!;
  const plan = seriesPlan(state, opponent, maps);
  let next = applyUserResult(charted, tournament, opponent, {
    id, bestOf, maps, scoreUser, scoreOpponent, fixture, last: !following && !waiting, place: edition && !waiting ? placeOf(edition, state.userClubId) : null,
    ...(series.odds && (plan || isUnderdog(series.odds)) && { upset: { ...series.odds, ...(plan && { plan }) } }),
  });
  next = tellFirsts(next, next.matchHistory[0]);
  next = trackArrivals(creditCalls(fileReceipts(reviewMatch(state, spreadFmMatch(state, next, tournament, opponent, maps, { ...(bestOf === 1 && match && { match }), last: !following && !waiting }), maps), maps), maps));
  // O total do jogo, com o que ele puxou junto: a meta que fechou, o clássico, o ultimato vencido.
  const board = next.board.confidence - state.board.confidence;
  const fans = next.hltv.fanSupport - state.hltv.fanSupport;
  const morale = Math.round((starterMorale(next) - (series.moraleFrom ?? moraleBefore)) * 10) / 10;
  next = { ...next, matchHistory: next.matchHistory.map((m) => (m.id === id ? { ...m, ...(board && { board }), ...(fans && { fans }), ...(morale && { morale }) } : m)) };
  // A final do clube encerra o evento: os números dos outros jogos entram já, e o balanço abre com a taça.
  if (edition && edition.phase === 'CLOSED') next = fileCupWeek(next, edition.id);
  next = settleDuels(syncDecisions(addNote(next, { code: next.matchHistory[0].result === 'V' ? 'MATCH_WON' : 'MATCH_LOST', refId: id })));
  if (waiting) return { ...next, nextOpponentId: null };
  return following ? openFixture({ ...next, nextOpponentId: following.opponentId }) : endSundayCup(openPostMatchStory(next));
}

/** Aplica o resultado do mapa ao vivo. Só com ele encerrado, e uma vez por mapa. */
export function finishFmCareerMatch(state: FmCareerState, match: LiveMatchState): FmCareerState {
  const tournament = getActiveTournamentForWeek(state);
  const opponent = state.clubs.find((c) => c.id === match.opponent.id);
  const valid = match.finished && match.id === state.liveMatch?.id && !hasPlayedThisWeek(state);
  if (!valid || !tournament || !opponent) return state;
  const { series, fixture } = nextMap(state);
  const summary = computeHltvPostMatchSummary(match).players;
  // Quem jogou bem sai mais confiante; quem foi mal sente.
  const lines = new Map(summary.map((p) => [p.id, p]));
  const played = updateUserPlayers(state, (p) => {
    const line = lines.get(p.id);
    if (!line) return p;
    const blend = (career: number, now: number, digits: number) => Math.round((career * 0.94 + now * 0.06) * 10 ** digits) / 10 ** digits;
    return {
      ...p, morale: clamp(p.morale + clamp(Math.round((line.rating - 1) * 5), -2, 2), 0, 100),
      stats: {
        rating: blend(p.stats.rating, line.rating, 2), adr: blend(p.stats.adr, line.adr, 1),
        kast: Math.round(blend(p.stats.kast, line.kast, 1)), impact: blend(p.stats.impact, line.impact, 2),
      },
    };
  });
  const rounds = match.roundLog.map((r) => (r.winner === 'USER' ? 'U' : 'O')).join('');
  const reasons = match.roundLog.map((r) => r.reason);
  // O que o banco chamou neste mapa entra na conta de quem ouviu que o servidor era dele.
  const calls = benchCalls(match);
  const charged = settleStories(creditBenchCalls(keepMapMoments(played, tournament, fixture, match), calls), { calls, map: mapDisplayName(match.mapId) });
  return recordMap(charged, tournament, opponent, fixture, series, {
    mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match), playedLive: true, rounds, reasons,
    tallies: tallyMap(state, match.mapId, { rounds, reasons }, match.id, match.roundLog),
    plays: playRows(match.roundLog), prep: liveReceipts(state, opponent, match, rounds), ...(match.plan?.hit !== undefined && { hit: match.plan.hit }), ...starOfMap(state, match),
    lines: summary.map((p) => ({
      playerId: p.id, rating: p.rating, adr: p.adr, kast: p.kast, impact: p.impact, clutches: p.clutchesWon,
      kills: p.kills, assists: p.assists, deaths: p.deaths, hs: p.hsPercent,
    })),
  }, match, starterMorale(state));
}

/** A chance da partida da semana aberta em parcelas. null sem adversário. */
export function explainFmChance(state: FmCareerState, mapId: MapId = mapOfWeek(state)): MatchChance | null {
  const opponent = getNextFmOpponent(state);
  return opponent && matchChance(state, opponent, mapId);
}

/**
 * Chance de vencer a partida da semana se o assistente comandar, 0..1. null sem adversário. O confronto de estilos só
 * entra depois que a demo mostrou como eles jogam: antes, a chance entregaria o segredo. `full` conta tudo.
 */
export function estimateFmWinProbability(state: FmCareerState, mapId?: MapId, full = false): number | null {
  const opponent = getNextFmOpponent(state);
  return opponent && matchChance(state, opponent, mapId ?? mapOfWeek(state), full).chance;
}

/** Chance de levar a série, com os mapas do veto. Com ele aberto, os que saem se o assistente terminar. */
export function estimateFmSeriesProbability(state: FmCareerState, full = false): number | null {
  const opponent = getNextFmOpponent(state);
  return opponent && seriesChance(state, opponent, openSeries(state) ?? { bestOf: 1, user: 0, opponent: 0 }, full);
}

/** A mesma chance no sábado, com o treino que está marcado. null quando não falta dia nenhum: a de hoje já é a do jogo. */
export function saturdayChance(state: FmCareerState): number | null {
  const then = weekPlayed(state);
  return then === state ? null : estimateFmSeriesProbability(then);
}

/** Série que a sala já decidiu, contada por este clube: os mapas do veto e o que saiu em cada um. */
export interface SettledSeries {
  picks: MapId[];
  maps: Pick<FmMapResult, 'mapId' | 'scoreUser' | 'scoreOpponent' | 'rounds' | 'lines'>[];
}

/** Um mapa sem 3D, comandado pelo assistente. `settled`: jogo entre dois técnicos, que já tem resultado e aqui só entra na carreira. */
function simulateMap(input: FmCareerState, tournament: Tournament, opponent: RealClub, settled?: SettledSeries): FmCareerState {
  const { state, mapId, series, fixture, id: seriesId } = nextMap(input);
  const id = `${seriesId}-${mapId}`;
  const done = settled?.maps[series.maps.length];
  if (done) {
    const { rounds } = done;
    return recordMap(state, tournament, opponent, fixture, series, {
      ...done, playedLive: false, tallies: tallyMap(state, mapId, { rounds }, id),
      plays: playRows(imaginedRounds(state, mapId, { rounds }, id)), prep: delegatedReceipts(state, opponent, mapId, rounds, id, undefined),
    });
  }
  const rng = rngFor(state, `assistente-${id}`);
  const hit = drawPlan(state, opponent, id);
  const p = hit === undefined ? matchChance(state, opponent, mapId, true).chance : drawnChance(state, opponent, mapId, hit);
  const won = rng() < p;
  // Quanto mais improvável o tropeço, mais apertado o placar do perdedor.
  const loser = clamp(Math.round(11 - Math.abs(p - 0.5) * (won === p > 0.5 ? 10 : 2) - rng() * 4), 2, 11);
  const [high, low] = mapScore(rng, loser);
  const [scoreUser, scoreOpponent] = won ? [high, low] : [low, high];
  const card = planCard(state, opponent, mapId, hit);
  const rounds = drawRounds(rngFor(state, `rounds-${id}`), scoreUser, scoreOpponent, card);
  const numbers = rngFor(state, `numeros-${id}`);
  const shine = storyShine(state);
  const five = startersOf(getUserClub(state));
  const star = card && livePlan(state, opponent, mapId)?.starId;
  const foes = startersOf(opponent).map((p) => (p.id === star ? { ...p, stats: markedStats(p.stats, card!.pp) } : p));
  return recordMap(state, tournament, opponent, fixture, series, {
    mapId, scoreUser, scoreOpponent, playedLive: false, rounds, tallies: tallyMap(state, mapId, { rounds, hit }, id),
    plays: playRows(imaginedRounds(state, mapId, { rounds, hit }, id)), prep: delegatedReceipts(state, opponent, mapId, rounds, id, hit), ...(hit !== undefined && { hit }),
    lines: withKills([...simulateStatLines(five.map((p) => ({ ...p, overall: p.overall + shine[p.id] })), won, numbers), ...simulateStatLines(foes, !won, numbers)],
      (l) => five.some((p) => p.id === l.playerId), rounds.length, numbers),
  });
}

/** O que falta do confronto aberto, sem 3D. */
export function simulateSeries(input: FmCareerState, settled?: SettledSeries): FmCareerState {
  const state = settled ? { ...input, selectedMapId: settled.picks[0], veto: { ...input.veto, completed: true, pickedMaps: settled.picks } } : input;
  const tournament = getActiveTournamentForWeek(state);
  const opponent = getNextFmOpponent(state);
  if (!tournament || !opponent || hasPlayedThisWeek(state)) return state;
  const played = state.matchHistory[0]?.id;
  let next = reachMatchDay(state);
  do next = simulateMap(next, tournament, opponent, settled); while (next.matchHistory[0]?.id === played);
  return next;
}

/** Todos os jogos que restam ao clube na semana. */
function simulateWeek(state: FmCareerState): FmCareerState {
  let next = state;
  for (;;) {
    const after = simulateSeries(next);
    if (after === next) return next;
    next = after;
  }
}

/** O assistente joga a partida de hoje. Exige o confronto que a tela mostrou, dia de jogo e nenhuma trava antes dele. */
export function delegateCurrentFixture(state: FmCareerState, fixtureKey: string): FmCareerState {
  return canPlayFixture(state, fixtureKey) ? simulateSeries(state) : state;
}

/** O assistente comanda o que resta do evento nesta semana, um jogo atrás do outro. Para se uma decisão entrar no caminho. */
export function delegateRestOfWeek(state: FmCareerState): FmCareerState {
  let next = state;
  for (;;) {
    const { fixture } = getDayContext(next);
    const after = fixture ? delegateCurrentFixture(next, fixture.key) : next;
    if (after === next) return next;
    next = after;
  }
}

/** Mesma porta para jogar ao vivo e delegar. */
export function canPlayFixture(state: FmCareerState, fixtureKey: string): boolean {
  const { phase, fixture } = getDayContext(state);
  return phase === 'MATCH_DAY' && fixture?.key === fixtureKey && getAdvanceStops(state)[0]?.kind === 'FIXTURE';
}

/** Abre no 3D o confronto de hoje, pela mesma porta. */
export const playCurrentFixture = (state: FmCareerState, fixtureKey: string, mapId?: MapId): FmCareerState =>
  (canPlayFixture(state, fixtureKey) ? startFmCareerMatch(state, mapId) : state);

/** Caiu no sábado e ainda quer jogar: entra na copa online de hoje, com o time de sempre ou com o banco em campo. */
export function playSundayCup(state: FmCareerState, bench = false): FmCareerState {
  const next = enterSundayCup(state, bench);
  return next === state ? state : syncDecisions(openFixture(next));
}

// ─── Virada da semana ────────────────────────────────────────────────────────

const RIVAL_VRS_K = 60;
/** Por jogo dentro de um evento: quem vai longe joga vários na semana. */
const EVENT_VRS_K = 18;

/** O que os eventos da semana mudam no ranking, e uma rodada entre quem ficou de fora deles, em pares próximos. */
function simulateRivalMatches(state: FmCareerState): FmCareerState {
  if (getCalendarWeek(state.week).tournaments.some((t) => t.kind === 'PAUSA')) return state;
  const rng = worldRng(state, 'rivais');
  const club = new Map(state.clubs.map((c) => [c.id, c]));
  const change = new Map<string, { points: number; results: FormResult[] }>();
  const count = (id: string, points: number, result: FormResult) => {
    const now = change.get(id) ?? { points: 0, results: [] };
    change.set(id, { points: now.points + points, results: [...now.results, result] });
  };
  const events = weekResults(state);
  const busy = new Set(events.flatMap(({ node }) => node.slots));
  for (const { node, tournament } of events) {
    const [a, b] = node.slots.map((id) => club.get(id!)!);
    // O jogo do usuário já mexeu no ranking dos dois.
    if (node.origin === 'CAREER') continue;
    const aWon = node.winnerId === a.id;
    const points = Math.round(EVENT_VRS_K * tournament.vrsWeight * (Number(aWon) - vrsExpectation(a.vrsPoints - b.vrsPoints)));
    count(a.id, points, aWon ? 'V' : 'D');
    count(b.id, -points, aWon ? 'D' : 'V');
  }
  const pairings: RivalPairing[] = [];
  const queue = state.clubs.filter((c) => !isHuman(state, c.id) && !busy.has(c.id));
  while (queue.length >= 2) {
    const a = queue.shift()!;
    const [b] = queue.splice(Math.floor(rng() * Math.min(5, queue.length)), 1);
    const aWon = rng() < winProbability(lineupStrength(a) - lineupStrength(b));
    const points = Math.round(RIVAL_VRS_K * (Number(aWon) - vrsExpectation(a.vrsPoints - b.vrsPoints)));
    count(a.id, points, aWon ? 'V' : 'D');
    count(b.id, -points, aWon ? 'D' : 'V');
    pairings.push({ aId: a.id, bId: b.id, aWon });
  }
  return spreadCircuitRound({
    ...state,
    clubs: rankClubs(state.clubs.map((c) => {
      const played = change.get(c.id);
      return played ? { ...c, vrsPoints: Math.max(50, c.vrsPoints + played.points), form: [...c.form, ...played.results].slice(-5) } : c;
    })),
  }, pairings);
}

/** Corte do ranking: os convites do Major saem com a tabela desta semana. */
function sendMajorInvites(state: FmCareerState): FmCareerState {
  const { cutFor: cycle } = getCalendarWeek(state.week);
  if (!cycle) return state;
  const clubIds = majorInvites(state);
  const user = getUserClub(state);
  const next: FmCareerState = { ...state, majorInvites: { cycle, clubIds } };
  if (!clubIds.includes(user.id)) {
    const { startRank } = state.boardroom;
    return pushNews(user.vrsRank <= startRank ? next : noteBoard(next, -4, { kind: 'CORTE', against: startRank }), {
      category: 'Circuito', title: 'Fora do Major', body: `O corte do ranking fechou com ${user.name} em #${user.vrsRank}. Os convites vão até o #32.`,
    });
  }
  return pushNews(completeMilestone(noteBoard({ ...next, majorSpot: cycle }, 5, { kind: 'VAGA' }), 'vaga-major'), {
    category: 'Circuito', title: 'Vaga no Major garantida', body: `O corte do ranking fechou com ${user.name} em #${user.vrsRank}.`,
  });
}

// O que a semana desfaz sozinha. Tudo puxa para o meio: sem isso, quem ganha gruda no teto e quem perde não levanta mais.
const REST = { base: 2, share: 0.2 };
export const CALM_MORALE = 70;
const MORALE_PULL = 0.15;
/** Fundamento que passa do básico enferruja sem treino: a agenda decide qual fica afiado. */
const RUST = 0.07;
const BASIC_SKILL = 50;

const settleMorale = (state: FmCareerState, morale: number) =>
  clamp(morale + Math.round((CALM_MORALE - morale) * MORALE_PULL) + Math.ceil(staffLevel(state, 'PSICOLOGO') / 2), 0, 100);
const starterMorale = (state: FmCareerState, of = (morale: number) => morale) => mean(startersOf(getUserClub(state)).map((p) => of(p.morale)));

/** A moral média dos titulares: a de hoje, o que os jogos da semana deram e o que a virada da semana vai mexer. */
export function moraleWeek(state: FmCareerState): { now: number; games: number | null; routine: number } {
  const played = state.matchHistory.filter((m) => m.season === state.season && m.week === state.week);
  const now = Math.round(starterMorale(state));
  return {
    now, games: played.length ? Math.round(played.reduce((n, m) => n + (m.morale ?? 0), 0)) : null,
    routine: Math.round(starterMorale(state, (m) => settleMorale(state, m))) - now,
  };
}
const rust = (level: number) => level - Math.max(0, level - BASIC_SKILL) * RUST;

/** Sozinho, o grupo chega ao normal do circuito. Dali em diante é trabalho: o assistente, as conversas e as vitórias. */
const USUAL_CHEMISTRY = 70, WORKED_CHEMISTRY = 90;
const chemistryDrift = (state: FmCareerState): number =>
  Number(state.chemistry < USUAL_CHEMISTRY) + (state.chemistry < WORKED_CHEMISTRY ? Math.ceil(staffLevel(state, 'ASSISTENTE_TATICO') / 2) : 0);

/** Chance semanal, por ponto de distância, de um mapa andar um ponto de volta ao nível do quinteto. */
const MAP_PULL = 0.035;

/** O circuito estuda quem ganha: mapa que ninguém treina volta ao nível do elenco. O da scrim da semana não cai. */
function settleMaps(state: FmCareerState): FmCareerState {
  const rng = rngFor(state, 'nivel-dos-mapas');
  const level = 52 + (lineupStrength(getUserClub(state)) - 80) * 0.9;
  const trained = state.weeklyPlan.lastTrainedAbsWeek === absWeek(state) ? scrimmedMaps(state) : [];
  return updateClub(state, state.userClubId, (c) => ({
    ...c, mapWinrates: Object.fromEntries(MAP_IDS.map((id) => {
      const gap = level - c.mapWinrates[id];
      const moves = rng() < Math.abs(gap) * MAP_PULL && !(gap < 0 && trained.includes(id));
      return [id, c.mapWinrates[id] + (moves ? Math.sign(gap) : 0)];
    })) as Record<MapId, number>,
  }));
}

/** O corpo e a cabeça voltam ao normal, o fundamento enferruja, e cada um pode ganhar um ponto de overall. */
function developPlayers(state: FmCareerState): FmCareerState {
  const rng = rngFor(state, 'evolucao');
  // Na sala, o treino de um técnico não pode mudar o sorteio dos outros clubes.
  const circuit = state.humanClubIds ? worldRng(state, 'evolucao') : rng;
  const { proficiency } = state.weeklyPlan;
  const grown: FmGrowth[] = [];
  const settle = (p: RealPlayer): RealPlayer => ({
    ...p, fatigue: clamp(Math.round(p.fatigue * (1 - REST.share)) - REST.base, 0, 100), morale: settleMorale(state, p.morale),
  });
  const mine = (p: RealPlayer): RealPlayer => {
    const { player, growth } = growPlayer(state, p, rng);
    if (growth) grown.push(growth);
    return settle(player);
  };
  const theirs = (p: RealPlayer): RealPlayer =>
    (p.overall < p.potential && circuit() < PLAYING * ageGrowthFactor(p.age) * (p.isStarter ? 1 : 0.7) ? changeOverall(p, 1, circuit) : p);
  const next: FmCareerState = {
    ...state,
    weeklyPlan: { ...state.weeklyPlan, proficiency: { utility: rust(proficiency.utility), retake: rust(proficiency.retake), antiEco: rust(proficiency.antiEco) } },
    clubs: state.clubs.map((c) => (c.id !== state.userClubId && isHuman(state, c.id) ? c : { ...c, players: c.players.map(c.id === state.userClubId ? mine : theirs) })),
  };
  return grown.reduce((s, g) => addNote(s, { code: 'GREW', refId: g.playerId }), fileGrowth(next, grown));
}

const CONTRACT_OVER = 'O contrato terminou e o jogador está livre no mercado.';
/** Fim de contrato: o jogador vai para o mercado livre. */
function letGo(state: FmCareerState, gone: RealPlayer[]): FmCareerState {
  if (!gone.length) return state;
  const next = updateClub(state, state.userClubId, (c) => ensureFiveStarters({ ...c, players: c.players.filter((p) => !gone.some((g) => g.id === p.id)) }, `m${absWeek(state)}`));
  const told = gone.reduce((s, p) => pushNews(s, { category: 'Mercado', title: `${p.nick} sai sem custo`, body: CONTRACT_OVER }),
    { ...next, freeAgents: [...next.freeAgents, ...gone.map(toFreeAgent)] });
  return tellLeft(state, told, gone, (nick) => `${nick} foi embora`, CONTRACT_OVER);
}

/** Contrato que venceu no meio de um campeonato: a semana que ele ganhou para renovar passou, e o jogador sai. */
function endHeldContracts(state: FmCareerState): FmCareerState {
  const { heldContracts } = getDepth(state);
  const ids = Object.keys(heldContracts);
  if (!ids.length) return state;
  const closed = !!deskLock(state, undefined, CLOSING_DAY);
  const gone = closed ? [] : getUserClub(state).players.filter((p) => heldContract(state, p.id) && endsThisWeek(state, p));
  const left = ids.filter((id) => heldContract(state, id) && !gone.some((p) => p.id === id));
  return letGo(withDepth(state, { heldContracts: Object.fromEntries(left.map((id) => [id, heldContracts[id]])) }), gone);
}

/** Caixa do mês e um mês a menos em cada contrato. */
function closeMonth(state: FmCareerState): FmCareerState {
  const { monthlyPayrollK, monthlySponsorK, monthlyStaffK } = state.finances;
  let next = book(state, 'Patrocínio do mês', monthlySponsorK, 'PATROCINIO');
  next = book(next, 'Loja e bilheteria', fanRevenueK(state), 'TORCIDA');
  next = book(next, 'Folha do elenco', -monthlyPayrollK, 'FOLHA');
  if (monthlyStaffK) next = book(next, 'Folha da comissão', -monthlyStaffK, 'FOLHA');
  if (rentK(state)) next = book(next, 'Conta da sede', -rentK(state), 'SEDE');
  next = settleDebts(next);
  // Com a mesa fechada não dava para renovar: o contrato espera o fim do campeonato e ganha a semana seguinte.
  const shut = !!deskLock(state, undefined, 0);
  const { heldContracts } = getDepth(state);
  const ending = getUserClub(state).players.filter((p) => !p.loan && p.contractMonths <= 1);
  // A copa de domingo tomou o último dia de renovar: a mesa já abre na segunda, e o contrato vai até o fim desta semana.
  const waits = (p: RealPlayer) => shut || !!state.entry?.saturday || p.id in heldContracts;
  // Quem o clube rival já tinha deixado de lado sai livre. No meio de uma conversa nossa, espera ela acabar.
  const talking = inTalks(state);
  const friend = (c: RealClub) => c.id !== state.userClubId && isHuman(state, c.id);
  const freed = state.clubs.flatMap((c) => (friend(c) ? [] : c.players).filter((p) => p.contractMonths <= 1 && !p.loan && !talking.has(p.id) && shelfOf(state, p)).map((player) => ({ player, club: c })));
  const leaving = new Set(freed.map(({ player }) => player.id));
  next = {
    ...next, freeAgents: [...next.freeAgents, ...freed.map(({ player }) => toFreeAgent(player))],
    clubs: next.clubs.map((c) => {
      // O mês do amigo fecha na mesa dele.
      if (friend(c)) return c;
      const mine = c.id === state.userClubId;
      const players = c.players.filter((p) => !leaving.has(p.id)).map((p) => {
        if (p.loan) return p;
        const contractMonths = p.contractMonths - 1;
        if (contractMonths > 0) return { ...p, contractMonths };
        // Os rivais renovam sozinhos com quem ainda conta; o usuário perde quem não renovou.
        return mine || shelfOf(state, p) ? p : { ...p, contractMonths: 24, salaryK: marketSalaryK(p.overall) };
      });
      const rivalCash = mine ? 0 : c.monthlySponsorK - c.players.reduce((s, p) => s + p.salaryK, 0);
      return ensureFiveStarters({ ...c, balanceK: c.balanceK + rivalCash, players }, `m${absWeek(state)}`);
    }),
  };
  next = freed.reduce((s, { player, club }) => pushNews(s, {
    category: 'Mercado', title: `${player.nick} sai sem custo`, body: `O contrato com ${club.name} terminou e o jogador está livre no mercado.`,
  }), next);
  next = letGo(withDepth(next, { heldContracts: { ...Object.fromEntries(ending.filter(waits).map((p) => [p.id, absWeek(state) + Number(shut)])), ...heldContracts } }), ending.filter((p) => !waits(p)));
  next = syncFinances(next);
  if (next.finances.balanceK < 0) {
    next = pushInbox(noteBoard(next, -DEBT_MONTH, { kind: 'VERMELHO' }), {
      from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'Caixa no vermelho', link: 'ELENCO', choices: [],
      body: `Fechamos o mês devendo ${formatMoneyK(-next.finances.balanceK)}. ${shut ? 'Quando o mercado abrir, precisamos cortar folha.' : 'Precisamos cortar folha ou premiar mais.'} No Elenco, abra um jogador para vender ou rescindir.`,
    });
  }
  return next;
}

/** Aniversário, queda dos veteranos e o pedido do ano, conferido e refeito. */
function startNewSeason(state: FmCareerState): FmCareerState {
  const rng = worldRng(state, 'temporada');
  const birthday = <T extends RealPlayer>(p: T): T => ({ ...p, age: p.age + 1 });
  const club = getUserClub(state);
  const clubs = state.clubs.map((c) => ({
    ...c, players: c.players.map((p) => {
      const older = birthday(p);
      return older.age >= DECLINE.age && rng() < DECLINE.chance ? changeOverall(older, -1, rng) : older;
    }),
  }));
  // A linha sai com a data do ano que fecha.
  const { diary } = fallen(club.players, clubs.find((c) => c.id === club.id)!.players).reduce((s, p) => addNote(s, { code: 'FELL', refId: p.playerId, delta: p.to }), state);
  const next: FmCareerState = {
    ...state, diary, season: state.season + 1, week: 1, majorSpot: null, majorRun: null, majorInvites: null,
    clubs, freeAgents: state.freeAgents.map(birthday), academy: state.academy.map(birthday),
  };
  const opened = openBoardYear(next, closeYear(state));
  return pushNews({ ...opened, seasonReview: reviewSeason(state, opened) }, {
    category: 'Circuito', title: `Começa a temporada ${next.season}`, body: `${club.name} abre o ano em #${club.vrsRank} no VRS.`,
  });
}

/** Um passo da virada. `opened` é esta mesma carreira antes de a semana fechar. */
export type WeekStep = (state: FmCareerState, opened: FmCareerState) => FmCareerState;
/** Quem dá os passos: a carreira de uma pessoa ou a sala, que tem um mundo e várias mesas. */
export interface WeekRun {
  /** Passo da mesa, uma vez por técnico. O que ele muda no circuito, o técnico seguinte já encontra. */
  desk: (step: WeekStep) => void;
  /** Passo do mundo, uma vez por semana. Todas as mesas partem do mesmo mundo e contam a mesma história. */
  world: (step: WeekStep) => void;
  /** O passo do mundo que inscreve os clubes: ele precisa saber o evento de cada técnico. */
  enter: (step: WeekStep) => void;
}

/** Prazo do Major, treino, corpo e contas do elenco no fim da semana. */
function closeDesk(state: FmCareerState): FmCareerState {
  let next = advanceBootcamp(settleMaps(state));
  next = shiftChemistry(next, chemistryDrift(next));
  next = settleLoans(next);
  next = expireWorkPlan(closeDepthWeek(advanceScouting(next)));
  return endHeldContracts(checkRankMilestone(next));
}

/** A segunda-feira da mesa, com o adversário já definido. */
const openDesk = ({ season, week }: Pick<FmCareerState, 'season' | 'week'>, isNewMonth: boolean): WeekStep => (state, opened) => {
  let next = closeEntry(arriveBySpot(tellSpots(state, { season, week })));
  const tournament = getActiveTournamentForWeek(next);
  // A vaga já rende stickers: o dinheiro entra na semana em que o Major começa.
  if (tournament?.kind === 'MAJOR') next = reachMajorStage(next, tournament, 'CHALLENGERS');
  next = openDepthWeek(advanceFmWorld(next, { season, week }, isNewMonth), isNewMonth);
  // O que saiu enquanto a semana fechava, como a conversa que venceu calada, só se lê na segunda: é da edição que abre.
  const read = new Set(opened.hltv.articles.map((a) => a.id));
  const articles = next.hltv.articles.map((a) => (!a.late && !read.has(a.id) && a.season === season && a.week === week ? { ...a, late: true as const } : a));
  return { ...next, hltv: { ...next.hltv, articles } };
};

/**
 * Fecha uma semana já liquidada ou livre e abre a seguinte: rivais, evolução, contas a cada quatro semanas, adversário e
 * caixa. Não joga nem treina por ninguém. A ordem dos passos é a mesma sozinho e na sala.
 */
export function closeWeek(run: WeekRun, { season, week }: Pick<FmCareerState, 'season' | 'week'>): void {
  run.desk((s) => ({ ...s, liveMatch: null, series: null }));
  run.world(closeCompetitions);
  run.desk(awardSpots);
  run.world(simulateRivalMatches);
  run.desk(sendMajorInvites);
  run.world(developPlayers);
  run.desk(closeDesk);
  if (week >= SEASON_WEEKS) {
    run.desk((s) => closeDueGoals(s, absWeek(s) + 1));
    run.world((s) => retireVeterans(startNewSeason(s)));
  } else run.world((s) => ({ ...s, week: s.week + 1 }));
  run.desk(advanceBase);
  const isNewMonth = absWeek({ season, week }) % WEEKS_PER_MONTH === 0;
  // O patrocínio de quem se mudou depende da semana: ele é relido antes de o mês fechar.
  run.world((s) => (isNewMonth ? hintBase(closeMonth(s.base ? syncFinances(s) : s)) : syncFinances(s)));
  run.desk(forgetGone);
  run.world(advanceMarket);
  run.enter(prepareWeek);
  run.desk(openDesk({ season, week }, isNewMonth));
}

/** A virada de uma carreira só: um mundo, uma mesa, um passo depois do outro. */
function closeSettledWeek(opened: FmCareerState): FmCareerState {
  let state = opened;
  const step = (next: WeekStep) => { state = next(state, opened); };
  closeWeek({ desk: step, world: step, enter: step }, opened);
  return state;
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
  const settled = trained.liveMatch ? finishFmCareerMatch(trained, trained.liveMatch) : trained;
  // As notícias dos outros saem no dia delas, como no relógio diário: até sábado, antes do jogo; domingo, antes de a semana fechar.
  const monday = firstDayOf(absWeek(state));
  const played = advanceRumors(runHomeDay(simulateWeek(advanceNews(settled, absDay(settled) + 1, monday + MATCH_DAY))), monday + CLOSING_DAY);
  return advanceRumors(advanceTables(rebaseDiary(closeSettledWeek(played))));
}

/** Troca o tema visual da cabine. null volta ao tema do torneio da semana. */
export function setPreviewVenueTheme(state: FmCareerState, themeId: VenueThemeId | null): FmCareerState {
  return state.activeVenuePreview === themeId ? state : { ...state, activeVenuePreview: themeId };
}

/** Tema em vigor: a prévia escolhida ou o torneio da semana. */
export function getCurrentVenueTheme(state: FmCareerState) {
  return VENUE_THEMES[state.activeVenuePreview ?? getActiveTournamentForWeek(state)?.venue ?? 'bootcamp'];
}
