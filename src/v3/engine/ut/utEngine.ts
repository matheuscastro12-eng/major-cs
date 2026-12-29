// Ultimate Team: clube, quinteto, Squad Battles e resultado das partidas online. Ponto de entrada do módulo.
import { makeRng, pick, randomSeed, shuffle } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { RATINGS_REV, rebaseRated } from '../../data/ratingsRebase.ts';
import { PLAYER_ROLES, STAND_INS } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, MapMeta, PlayerRole } from '../../types.ts';
import type { ProfileMatch } from '../profile.ts';
import { clamp, decimalText, hashSeed } from '../career.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import type { VetoSides } from '../mapVeto.ts';
import { readSave, writeSave } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import { buildAttackResult, communityOpponents, faceitLevel, performancesOf, playerLines } from './arena.ts';
import type { ArenaAttackResult, ArenaCredentials, ArenaDefense, ArenaProfile, ArenaSetup, SwissPlayResult } from './arena.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { averageOverall, cardFromId, computeUtChemistry, createUtCard, getUtTemplate, squadProblem } from './cards.ts';
import { dropBrokenFields } from './hydrate.ts';
import { addPairGames, bondProgress, computeCsChemistry, computeLineupChemistry, findCoach, nextSynergy, UT_COACHES } from './chemistry.ts';
import type { CsChemistry, LineupChemistry } from './chemistry.ts';
import { chemistryContext, divisionForPoints, getActiveSquad, HISTORY_LIMIT, recordMatch } from './club.ts';
import { mergeEvolutions, syncEvolutions } from './evolution.ts';
import type { EvolutionPerformance, UtEvolutions } from './evolution.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { createMarket } from './market.ts';
export type * from './market.ts';
export {
  DAILY_DEAL_DISCOUNT, dailyPackDeal, openDailyDeal, openStorePack, openTotwPack, packHighlights, packOverallBands, packRarities, packUpgrade, promisedCards, TOTW_PACK, totwPackEndsAt, totwPackOdds, totwTemplates,
} from './packs.ts';
export type * from './packs.ts';
export {
  ARENA_TABLE_REWARDS, ARENA_TABLES, arenaRecord, arenaTableRival, arenaVeto, claimArenaTableReward, getArenaTables, houseArenaRanking, openArenaTable, playArenaTable,
} from './arenaTables.ts';
export type * from './arenaTables.ts';
export { buildMajorBracket, buildSwissField, MAJOR_PRIZES, PLAYOFF_ROUNDS, placementOf, recordOf } from './majorField.ts';
export type * from './majorField.ts';
import type { OnlineClub, OnlineMatchResult, UtQueueMode } from './protocol.ts';
import { finishDraftMatch } from './draft.ts';
import { addSquadBattlePoints, battleKey, featuredPoints, finishFeaturedMatch } from './featuredBattles.ts';
import { buildMajorBracket, buildSwissField, MAJOR_PRIZES, placementOf, PLAYOFF_ROUNDS, runDiff, upsertMajorHistory } from './majorField.ts';
import type { BracketSide, MajorBracket, MajorKind, MajorPlayoff, SwissField } from './majorField.ts';
import { describeReward, grantReward } from './rewards.ts';
import { finishArenaTable } from './arenaTables.ts';
import { benchOf, buildUtMatch, refuseMatch, runUtMatch, settleTraining, settleUtMatch, utVetoSides } from './matchFlow.ts';
import type { UtFixture, UtMatchResult, UtRival } from './matchFlow.ts';
import { toMatchLine } from './performance.ts';
import { evenPoints, squadPower } from './coaching.ts';
import { powerContext } from './power.ts';
import { finishRivalsMatch } from './rivalsMatch.ts';
import { starterCards, starterCores } from './starters.ts';
import type { StarterCore } from './starters.ts';
import { addCards } from './store.ts';
import { createSwissRun, recordSwissRound, SWISS_FRAME, SWISS_PRIZE_COINS, swissRecord, swissTrophyLabel, swissWindow } from './swiss.ts';
import type { SwissRound, SwissRun } from './swiss.ts';
import { totwBattle, weekOf } from './totw.ts';
import { finishWeekendMajorMatch, WEEKEND_MAJOR_MATCHES } from './weekendMajor.ts';
import { DRAFT_ROUNDS, getDraftSquad } from './draft.ts';
import type {
  UtCard, UtDifficulty, UtMatchRecord, UtResult, UtSquad, UtSquadBattle, UtState,
} from './types.ts';

export type * from './types.ts';
export {
  averageOverall, computeUtChemistry, getUtTemplate, isIcon, MAX_CHEMISTRY, UT_CARD_CATALOG, UT_ICON_CATALOG, UT_MAJOR_MVP_CATALOG, UT_RARITIES, utMarketValue,
} from './cards.ts';
export {
  AUCTION_TAX, auctionPriceRange, buyNowAuction, buyNowListing, getMarketListings, HOUSE_PAYS, inAuction, listCardForAuction, listCardOnAuction, MAX_USER_LISTINGS, minNextBid,
  filterMarketListings, MAX_WATCHLIST, placeAuctionBid, placeMarketBid, priceHistory, priceTrend, priceVerdict, SEAL_VALUE, toggleWatchlist, watchlistRows, resolveExpiredAuctions, tickAuctionMarket,
} from './market.ts';
export { evaluateSbc, getUtPack, isEvolving, openUtPack, packChanceOf, UT_PACK_CATALOG, UT_SBC_CATALOG } from './store.ts';
export { divisionLabel, UT_DIVISIONS } from './divisions.ts';
export {
  ARENA_START_ELO, communityOpponents, createArenaMatch, FACEIT_THRESHOLDS, faceitLevel, faceitProgress, nearestCommunity, runArenaMatch,
} from './arena.ts';
export type * from './arena.ts';
export {
  capsuleHighlights, capsuleTierOf, getUtCapsule, HISTORIC_ICONS, openCapsule, REEL_LENGTH, spinCapsule, TRADE_UP_SIZES, tradeUp, tradeUpTarget, UT_CAPSULE_CATALOG,
} from './capsules.ts';
export type * from './capsules.ts';
export {
  computeCsChemistry, computeLineupChemistry, DOUBLE_AWP_PENALTY, findCoach, HOME_MAP_BONUS, languagesOf, lineupRegionOf, lineupTeamwork,
  MAX_CS_CHEMISTRY, MAX_TEAMWORK, nextSynergy, NO_IGL_PENALTY, pairKey, strongMapsOf, UT_COACHES, UT_SPECIAL_COACHES,
} from './chemistry.ts';
export type * from './chemistry.ts';
export { EVOLUTION_STAGES, evolutionChallenges, evolutionLevel, MAX_EVOLUTION_LEVEL, startEvolution, syncEvolutions } from './evolution.ts';
export { cardFromId, evolvedTemplateId, isEvolvable } from './cards.ts';
export type * from './evolution.ts';
export { SWISS_FRAME, SWISS_PRIZE_COINS, SWISS_TARGET, swissRecord, swissWindow } from './swiss.ts';
export type * from './swiss.ts';
export { FIRE_BOOST, nextDayReset, nextWeekReset, signTotwPlayer, totwShowcase, teamOfTheWeek, totwBattle, totwPrice, weekOf, weekOverall, withFire } from './totw.ts';
export type * from './totw.ts';
export { DIVISION_THRESHOLDS, divisionForPoints, getActiveSquad } from './club.ts';
export { PLAY_STYLE_IDS, PLAY_STYLES } from '../playStyles.ts';
export type { PlayStyleInfo } from '../playStyles.ts';
export {
  eligibleEvoTracks, EVO_MAX_OVERALL, EVO_TRACKS, evoEntry, evoObjectives, evoProblem, getEvoTrack, MAX_ACTIVE_EVOS, previewCardEvolution, recordEvoMatchProgress, startCardEvolution,
} from './cardEvo.ts';
export type * from './cardEvo.ts';
export { logNews, matesOf, SEAL_BOOST, sealsOf, UT_SEALS } from './cardLog.ts';
export type * from './cardLog.ts';
export type * from './performance.ts';
export { coachOptions, runUtMatch, styleEdge, utChance, utVetoSides } from './matchFlow.ts';
export type * from './matchFlow.ts';
export { chemistryContext } from './club.ts';
export { coachesOf, coachValue, evenPoints, readSquad, squadPower } from './coaching.ts';
export { ALBUM_SLOTS, albumPageOf, albumPages, albumWorth, fieldAlbumPage } from './album.ts';
export type * from './album.ts';
export { cardPoints, clubPower, powerContext, sealPoints } from './power.ts';
export type { CoachValue } from './coaching.ts';
export { starterCores } from './starters.ts';
export type { StarterCore } from './starters.ts';
export { describeReward, rewardPool, rewardStoreValue } from './rewards.ts';
export type * from './rewards.ts';
export {
  claimRivalsCheckpoint, claimRivalsWeeklyReward, getRivalsWeek, RIVALS_CHECKPOINTS, RIVALS_STREAK_FROM, RIVALS_STREAK_MULTIPLIER, RIVALS_WEEKLY_MILESTONES,
  rivalsLadder, rivalsStreak, rivalsWeeklyReward,
} from './rivals.ts';
export type * from './rivals.ts';
export { createRivalsMatch, playRivalsMatch, RIVALS_HOUSE_COINS, RIVALS_HOUSE_POINTS, rivalsFixture } from './rivalsMatch.ts';
export type * from './rivalsMatch.ts';
export {
  claimWeekendMajorReward, createWeekendMajorMatch, enterWeekend, playWeekendMajorMatch, startWeekendMajor, WEEKEND_MAJOR_MATCHES, WEEKEND_MAJOR_TIERS,
  WEEKEND_MAJOR_WIN, WEEKEND_QUALIFY_POINTS, isWeekendQualified, weekendMajorFixture, weekendMajorTier,
} from './weekendMajor.ts';
export type * from './weekendMajor.ts';
export {
  claimDraftReward, createDraftMatch, DRAFT_CHOICES, DRAFT_ENTRY_COINS, DRAFT_PICKS, DRAFT_REWARDS, DRAFT_ROUNDS, draftFixture, draftForecast, draftPicksMade,
  draftRivals, getDraftSquad, pickDraftSlot, playDraftMatch, startUtDraft, startUtDraftFromServerOffers,
} from './draft.ts';
export type * from './draft.ts';
export {
  claimSquadBattlesReward, createFeaturedMatch, FEATURED_DIFFICULTIES, FEATURED_SQUADS, featuredCards, featuredPay, featuredPoints, featuredRival, getFeaturedSquads,
  getSquadBattlesWeek, playSquadBattleMatch, refreshFeaturedSquads, SQUAD_BATTLES_REWARDS, squadBattlesRanking, squadBattlesStanding,
} from './featuredBattles.ts';
export type * from './featuredBattles.ts';
export { completeSbc, evaluateSbcSubmission, getSbcChallenge, listSbcs, SBC_CHALLENGES, suggestSbcCards, weeklySbc } from './sbcChallenges.ts';
export type * from './sbcChallenges.ts';
export { completeEndgameSbc, ENDGAME_SBC, getEndgameSbc, suggestEndgameCards } from './endgameSbc.ts';
export type * from './endgameSbc.ts';
export {
  addSeasonPassXp, claimablePassRewards, claimAllSeasonPass, claimSeasonPassPremiumTier, claimSeasonPassTier, getMissions, getSeasonMilestones, getSeasonPass,
  PREMIUM_PASS_PRICE, PREMIUM_XP_BONUS, premiumPassStoreValue, SEASON_MILESTONES, seasonEndsAt, unlockPremiumPass, SEASON_PASS_LEVELS, SEASON_PASS_TIERS, seasonOf, seasonPassLevel, UT_MISSIONS, XP_PER_LEVEL,
} from './seasonPass.ts';
export type * from './seasonPass.ts';
import { recordObjectiveSquad } from './objectives.ts';
export {
  claimAllObjectives, claimableObjectivesCount, claimDebutStep, claimObjective, DEBUT_STEPS,
  getDebutTrail, getObjectives, getObjectivesState, setDebutTrailDismissed, UT_OBJECTIVES,
} from './objectives.ts';
export type * from './objectives.ts';
export {
  cosmeticSticker, equipUtCosmetic, getEquippedCosmetics, getProfileBanner, getUtCosmetic, ownsCosmetic, unlockUtCosmetic, UT_COSMETICS, UT_PREMIUM_COSMETICS, viewmodelCosmetics,
} from './cosmetics.ts';
export type * from './cosmetics.ts';

import { paceDay } from './pacing.ts';
export { cardsOnTheWay, HELD_MESSAGE, nextPackDay, packLimitMessage, prizesOnTheWay, packNow, packsOnTheWay, packsToday, pacePhase, fullOddsAt, releasePacks } from './pacing.ts';
export type * from './pacing.ts';

export const UT_SAVE_KEY = 'rtm-v3-ut';
export const STARTING_COINS = 25_000;
/** O servidor corta nos mesmos tamanhos. */
export const CLUB_NAME_MAX = 24;
export const CLUB_TAG_MAX = 5;
const START_ELO = 1000;

// ─── Save e criação ──────────────────────────────────────────────────────────

export const saveUtState = (state: UtState, storage?: SaveStorage): boolean => writeSave(UT_SAVE_KEY, state, storage);

export function loadUtState(storage?: SaveStorage): UtState | null {
  const saved = readSave<UtState>(UT_SAVE_KEY, (s) => s.version === 1 && Array.isArray(s.clubCards) && !!s.activeSquad && !!s.market, storage);
  return saved && migrateUtState(saved);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Carta de antes da nota por estatística de verdade: nota, função e números vêm do catálogo novo uma vez só. A trilha EVO guarda o que ganhou. */
function freshCard(card: UtCard): UtCard {
  const now = getUtTemplate(card.templateId);
  if (!now) return card;
  const { role, overall, attributes, stats } = card.evo ? rebaseRated(card, card.playerId) : now;
  return { ...card, role, overall, attributes, stats, quickSellCoins: createUtCard({ ...now, overall }, 1, 0, card.untradeable).quickSellCoins };
}

function freshCards(saved: UtState): UtState {
  if ((saved.ratingsRev ?? 0) >= RATINGS_REV) return saved;
  const clubCards = saved.clubCards.map(freshCard);
  // Quinteto que segue com as cinco funções continua certo: quem mudou de função muda de vaga.
  const five = PLAYER_ROLES.flatMap((r) => clubCards.find((c) => c.id === saved.activeSquad[r]) ?? []);
  const activeSquad = new Set(five.map((c) => c.role)).size === PLAYER_ROLES.length ? (Object.fromEntries(five.map((c) => [c.role, c.id])) as UtSquad) : saved.activeSquad;
  const listings = saved.market.listings?.map((l) => ({ ...l, card: freshCard(l.card) }));
  return { ...saved, ratingsRev: RATINGS_REV, clubCards, activeSquad, market: listings ? { ...saved.market, listings } : saved.market };
}

/** Carta de quem era menor de idade: nome, país e idade passam a ser os do jovem fictício. A cópia, a nota e a trilha dela ficam. */
function standInCard(card: UtCard): UtCard {
  const now = STAND_INS[card.playerId] ? getUtTemplate(card.templateId) : undefined;
  return now ? { ...card, playerId: now.playerId, nick: now.nick, nationality: now.nationality, age: now.age } : card;
}

function withStandIns(saved: UtState): UtState {
  const { listings } = saved.market;
  if (![...saved.clubCards, ...(listings ?? []).map((l) => l.card)].some((c) => STAND_INS[c.playerId])) return saved;
  return {
    ...saved, clubCards: saved.clubCards.map(standInCard),
    ...(listings && { market: { ...saved.market, listings: listings.map((l) => ({ ...l, card: standInCard(l.card) })) } }),
  };
}

/**
 * Traz um save de qualquer época para o formato atual, sem mexer em moeda, carta ou campanha. Campo que falta ganha o
 * padrão; mecânica nova com registro quebrado some, em vez de derrubar o clube inteiro. Save em dia volta igual.
 */
export function migrateUtState(old: UtState): UtState {
  const saved = withStandIns(freshCards(old));
  const s: UtState = {
    ...saved, unopenedPacks: saved.unopenedPacks ?? {}, completedSbcs: saved.completedSbcs ?? {}, squadBattles: saved.squadBattles ?? [],
    battleRotation: saved.battleRotation ?? 0, liveMatch: saved.liveMatch ?? null, history: saved.history ?? [], record: saved.record ?? { wins: 0, losses: 0 },
    elo: Number.isFinite(saved.elo) ? saved.elo : START_ELO, rivalsPoints: Number.isFinite(saved.rivalsPoints) ? saved.rivalsPoints : 0,
  };
  s.division = UT_DIVISIONS.includes(s.division) ? s.division : divisionForPoints(s.rivalsPoints);
  // O próximo número nunca pode repetir uma cópia que já existe.
  if (!Number.isFinite(s.nextSerial)) s.nextSerial = 1000 + s.clubCards.reduce((max, c) => Math.max(max, Number(c.id.split('~')[1]) || 0), 0);
  // Titular que não está mais no clube deixa a vaga aberta.
  const owned = new Set(s.clubCards.map((c) => c.id));
  s.activeSquad = Object.fromEntries(PLAYER_ROLES.map((r) => [r, owned.has(s.activeSquad[r]!) ? s.activeSquad[r] : null])) as UtSquad;

  if (!isRecord(s.unopenedCapsules)) delete s.unopenedCapsules;
  if (!isRecord(s.pairGames)) delete s.pairGames;
  if (!isRecord(s.evolutions) || !isRecord(s.evolutions.tracks)) delete s.evolutions;
  else if (!isRecord(s.evolutions.cardIds)) s.evolutions = { ...s.evolutions, cardIds: {} };
  if (!isRecord(s.arena) || !isRecord(s.arena.credentials) || !Number.isFinite(s.arena.elo) || !Number.isFinite(s.arena.defenseSeq)) delete s.arena;
  if (!isRecord(s.swiss) || !Array.isArray(s.swiss.rounds)) delete s.swiss;
  if (!Array.isArray(s.trophies)) delete s.trophies;
  dropBrokenFields(s);
  return s.squadBattles.length ? s : refreshSquadBattles(s);
}

export interface CreateUtInput {
  clubName: string;
  clubTag: string;
  seed?: number;
  /** Com quem o clube começa. Sem escolha, o primeiro trio da semente. */
  core?: StarterCore;
  /** Hora da criação: a idade do clube conta daqui. */
  now?: number;
}

const emptySquad = (): UtSquad => ({ IGL: null, AWP: null, ENTRY: null, LURKER: null, ANCHOR: null });

/** Clube novo: 25 mil moedas, ELO 1000, o pack de boas-vindas e dez cartas BASE modestas, duas por função. O trio escolhido já entra em campo, com o técnico dele. */
export function createUtState({ clubName, clubTag, seed = randomSeed(), core = starterCores(seed)[0], now = Date.now() }: CreateUtInput): UtState {
  const rng = makeRng(seed);
  const base: UtState = {
    version: 1, ratingsRev: RATINGS_REV, seed, clubName: clubName.trim().slice(0, CLUB_NAME_MAX) || 'Meu Clube', clubTag: clubTag.trim().toUpperCase().slice(0, CLUB_TAG_MAX) || 'UT',
    utCoins: STARTING_COINS, rivalsPoints: 0, division: 'DIV_10', elo: START_ELO, record: { wins: 0, losses: 0 },
    activeSquad: emptySquad(), clubCards: [], unopenedPacks: { BRONZE: 1 }, firstPack: true, packPace: { founded: paceDay(now) }, completedSbcs: {}, market: createMarket(seed ^ 0x5f3759df),
    squadBattles: [], battleRotation: 0, liveMatch: null, history: [], nextSerial: 1000, coachId: core.coach.id,
  };
  const { state } = addCards(base, starterCards(core, rng), rng, true);
  // O trio que a pessoa escolheu entra em campo mesmo na semana em que uma reserva está Em Chamas.
  return refreshSquadBattles(autoBuildSquad(state, 'FORCA', null).state);
}

// ─── Elenco ──────────────────────────────────────────────────────────────────

const fail = (state: UtState, message: string): UtResult => ({ state, ok: false, message });

/** Escala uma carta. Se ela já é titular, as duas trocam de vaga. cardId null esvazia a vaga. */
export function setSquadCard(state: UtState, slot: PlayerRole, cardId: string | null): UtResult {
  if (state.liveMatch) return fail(state, 'Termine a partida antes de mexer no quinteto.');
  const squad = { ...state.activeSquad };
  if (cardId === null) return { state: { ...state, activeSquad: { ...squad, [slot]: null } }, ok: true, message: 'Vaga aberta.' };
  const card = state.clubCards.find((c) => c.id === cardId);
  if (!card) return fail(state, 'Esta carta não é do seu clube.');
  const from = PLAYER_ROLES.find((r) => squad[r] === cardId);
  if (from) squad[from] = squad[slot];
  squad[slot] = cardId;
  const twin = PLAYER_ROLES.some((r) => r !== slot && squad[r] && state.clubCards.find((c) => c.id === squad[r])?.playerId === card.playerId);
  if (twin) return fail(state, `${card.nick} já está no quinteto em outra versão.`);
  return { state: recordObjectiveSquad({ ...state, activeSquad: squad }), ok: true, message: `${card.nick} é titular.` };
}

/** Química de CS do quinteto atual, com notas, avisos e bônus prontos para a tela. */
export const getSquadChemistry = (state: UtState): CsChemistry => computeCsChemistry(getActiveSquad(state), chemistryContext(state));

/** Quanto falta para o quinteto de hoje se entrosar mais, e o caminho andado até o máximo. */
export const getNextSynergy = (state: UtState) => nextSynergy(getActiveSquad(state), chemistryContext(state));
export const getBondProgress = (state: UtState): number => bondProgress(getActiveSquad(state), state.pairGames);

/** Região, funções e mapas do quinteto atual, 0..100, com os bônus de troca, flash e clutch que entram na partida. */
export const getLineupChemistry = (state: UtState, mapId?: MapId): LineupChemistry =>
  computeLineupChemistry(getActiveSquad(state), chemistryContext(state), mapId);

export function setCoach(state: UtState, coachId: string | null): UtResult {
  const coach = findCoach(coachId);
  if (coachId !== null && !coach) return fail(state, 'Coach desconhecido.');
  if (coach && !UT_COACHES.includes(coach) && !state.unlockedCoaches?.includes(coach.id)) return fail(state, `${coach.nick} só assina por DME.`);
  return { state: recordObjectiveSquad({ ...state, coachId: coach?.id }), ok: true, message: coach ? `${coach.nick} assume a prancheta.` : 'Sem coach.' };
}

/** O quinteto de hoje contra este adversário, para ler a chance antes de abrir a partida. Sem mapa, o veto ainda decide. */
export const clubFixture = (state: UtState, rival: UtRival, mapId?: MapId, now = Date.now()): UtFixture =>
  ({ squad: getActiveSquad(state), context: chemistryContext(state), rival, now, mapId });

/**
 * Melhor quinteto com uma carta por função: parte dos maiores overalls e troca enquanto a nota subir. FORCA olha a força
 * em jogo; QUIMICA olha a química de lineup e usa a força só para desempatar. Sem data (`now` null), as Em Chamas da semana
 * ficam fora da conta.
 */
export function autoBuildSquad(state: UtState, goal: 'FORCA' | 'QUIMICA' = 'FORCA', now: number | null = Date.now()): UtResult {
  if (state.liveMatch) return fail(state, 'Termine a partida antes de mexer no quinteto.');
  const options = PLAYER_ROLES.map((role) => state.clubCards.filter((c) => c.role === role).sort((a, b) => b.overall - a.overall).slice(0, 25));
  if (options.some((o) => !o.length)) return fail(state, 'Falta carta para alguma função.');
  const context = now === null ? chemistryContext(state) : powerContext(state, now);
  const lineup = (cards: UtCard[]) => computeLineupChemistry(cards, context).total;
  const power = (cards: UtCard[]) => squadPower(cards, context) + (goal === 'QUIMICA' ? lineup(cards) * 1000 : 0);
  let squad = options.map((o) => o[0]);
  for (let improved = true; improved;) {
    improved = false;
    for (const [slot, candidates] of options.entries()) {
      for (const card of candidates) {
        const trial = squad.map((c, i) => (i === slot ? card : c));
        if (!squadProblem(trial) && (squadProblem(squad) || power(trial) > power(squad))) {
          squad = trial;
          improved = true;
        }
      }
    }
  }
  if (squadProblem(squad)) return fail(state, squadProblem(squad)!);
  const today = getActiveSquad(state);
  const gain = squadProblem(today) ? null : evenPoints(squadPower(squad, context) - squadPower(today, context));
  return {
    state: (() => {
      const built = { ...state, activeSquad: Object.fromEntries(PLAYER_ROLES.map((r, i) => [r, squad[i].id])) as UtSquad };
      return now === null ? built : recordObjectiveSquad(built, now);
    })(), ok: true,
    message: goal === 'QUIMICA' ? `Quinteto com química ${lineup(squad)}/100.`
      : gain === null ? 'Quinteto completo.'
        : gain > 0 ? `Quinteto novo: +${decimalText(gain, 1)} pts de chance num jogo parelho.` : 'Este já é o quinteto mais forte do clube.',
  };
}

/** Venda rápida: moedas na hora, bem abaixo do leilão. */
export function quickSellCards(state: UtState, cardIds: string[]): UtResult<{ coins: number }> {
  const ids = new Set(cardIds);
  const cards = state.clubCards.filter((c) => ids.has(c.id));
  const refuse = (message: string) => ({ ...fail(state, message), coins: 0 });
  if (!cards.length || cards.length !== ids.size) return refuse('Uma das cartas não é do seu clube.');
  if (cards.some((c) => c.untradeable)) return refuse('Carta intransferível não vira moeda.');
  if (Object.values(state.activeSquad).some((id) => id && ids.has(id))) return refuse('Tire a carta do quinteto titular antes de vender.');
  const coins = cards.reduce((s, c) => s + c.quickSellCoins, 0);
  return {
    state: { ...state, utCoins: state.utCoins + coins, clubCards: state.clubCards.filter((c) => !ids.has(c.id)) }, ok: true, coins,
    message: `${coins.toLocaleString('pt-BR')} moedas no caixa.`,
  };
}

// ─── Squad Battles ───────────────────────────────────────────────────────────

export interface SquadBattleLevel {
  difficulty: UtDifficulty;
  label: string;
  /** Overall do adversário em relação ao seu quinteto. */
  gap: number;
  coins: number;
  /** Pontos de divisão. */
  points: number;
  /** Multiplica a pontuação da liga semanal. */
  multiplier: number;
}

export const SQUAD_BATTLE_LEVELS: SquadBattleLevel[] = [
  { difficulty: 'AMADOR', label: 'Amador', gap: -4, coins: 750, points: 5, multiplier: 1 },
  { difficulty: 'PRO', label: 'Pro', gap: 0, coins: 1_100, points: 9, multiplier: 1.6 },
  { difficulty: 'LENDARIO', label: 'Lendário', gap: 4, coins: 1_550, points: 15, multiplier: 2.4 },
  { difficulty: 'ULTIMATE', label: 'Ultimate', gap: 8, coins: 2_050, points: 22, multiplier: 3.2 },
];

const battleLevel = (state: UtState) => clamp(averageOverall(getActiveSquad(state)) || 73, 70, 94);

/** Quatro adversários novos, calibrados pelo quinteto atual. */
export function refreshSquadBattles(state: UtState): UtState {
  const rotation = state.battleRotation + 1;
  const rng = makeRng(hashSeed(`${state.seed}-battles-${rotation}`));
  const level = battleLevel(state);
  const clubs = shuffle(rng, BOT_CLUBS);
  return {
    ...state, battleRotation: rotation,
    squadBattles: SQUAD_BATTLE_LEVELS.map(({ difficulty, gap, coins, points }, i): UtSquadBattle => {
      const squad = buildBotSquad(clamp(level + gap, 68, 97), rng, `b${rotation}x${i}x`);
      const [clubName, clubTag, primaryColor] = clubs[i];
      return {
        id: `sb-${rotation}-${i}`, difficulty, clubName, clubTag, primaryColor, squad, avgOverall: averageOverall(squad),
        chemistry: computeUtChemistry(squad).total, rewardCoins: coins, rewardPoints: points, result: null,
      };
    }),
  };
}

/**
 * Troca a dificuldade de um adversário ainda não jogado, ou de todos com battleId null. O clube é o mesmo; o elenco, o
 * overall e o prêmio são os da dificuldade nova.
 */
export function setSquadBattleDifficulty(state: UtState, battleId: string | null, difficulty: UtDifficulty): UtResult {
  if (state.liveMatch) return fail(state, 'Termine a partida antes de mudar a dificuldade.');
  const info = SQUAD_BATTLE_LEVELS.find((l) => l.difficulty === difficulty);
  if (!info) return fail(state, 'Dificuldade desconhecida.');
  const open = state.squadBattles.filter((b) => !b.result && (battleId === null || b.id === battleId));
  if (!open.length) return fail(state, 'Este adversário já foi enfrentado.');
  const level = clamp(battleLevel(state) + info.gap, 68, 97);
  return {
    ok: true, message: `Dificuldade ${info.label}.`,
    state: {
      ...state, squadBattles: state.squadBattles.map((b) => {
        if (!open.includes(b) || b.difficulty === difficulty) return b;
        const squad = buildBotSquad(level, makeRng(hashSeed(`${state.seed}-${b.id}-${difficulty}`)), `${b.id}${difficulty}x`);
        return { ...b, difficulty, squad, avgOverall: averageOverall(squad), chemistry: computeUtChemistry(squad).total, rewardCoins: info.coins, rewardPoints: info.points };
      }),
    },
  };
}

const levelOf = (difficulty: UtDifficulty) => SQUAD_BATTLE_LEVELS.find((l) => l.difficulty === difficulty)!;
/** Pontos na liga semanal por uma vitória de 13 a 7. O placar de verdade muda a conta. */
export const squadBattleLeaguePoints = (difficulty: UtDifficulty): number => featuredPoints(true, 13, 7, levelOf(difficulty).multiplier);

/** Moedas da batalha. Derrota rende uma parte, maior com o placar apertado. O servidor paga pela mesma conta. */
export const squadBattleCoins = (rewardCoins: number, won: boolean, scoreUser: number): number =>
  (won ? rewardCoins : Math.round((rewardCoins * (0.15 + scoreUser * 0.02)) / 10) * 10);

const battleMatchId = (state: UtState, battleId: string) => `ut-${state.seed}-${battleId}`;

/** O elenco da batalha como adversário de uma partida na tela. */
export const battleRival = (battle: UtSquadBattle): UtRival =>
  ({ id: battle.id, name: battle.clubName, tag: battle.clubTag, color: battle.primaryColor, squad: battle.squad });

/** Batalha da lista ou o desafio da Seleção da Semana, que não ocupa vaga na lista. */
function findBattle(state: UtState, battleId: string): UtSquadBattle | undefined {
  if (!battleId.startsWith('totw-')) return state.squadBattles.find((b) => b.id === battleId);
  const week = battleId.slice(5);
  return state.totwPaid?.includes(week) ? undefined : totwBattle(week);
}

/** Quem está na mesa do veto da batalha. null com o quinteto incompleto ou a batalha já jogada. */
export function getBattleVetoSides(state: UtState, battleId: string): VetoSides | null {
  const battle = findBattle(state, battleId);
  const squad = getActiveSquad(state);
  if (!battle || battle.result || squadProblem(squad)) return null;
  return utVetoSides(state.clubTag, squad, battleRival(battle));
}

/** Partida 3D contra um dos quatro elencos. null com o quinteto incompleto ou a batalha já jogada. */
export function createSquadBattleMatch(state: UtState, battleId: string, mapId?: MapId, now = Date.now(), id = battleMatchId(state, battleId)): LiveMatchState | null {
  const battle = findBattle(state, battleId);
  if (!battle || battle.result) return null;
  return buildUtMatch({
    id, mapId: mapId ?? pick(makeRng(hashSeed(id)), MAP_IDS), stageLabel: `SQUAD BATTLES • ${levelOf(battle.difficulty).label.toUpperCase()}`,
    squad: getActiveSquad(state), context: chemistryContext(state), rival: battleRival(battle), elo: state.elo, now,
  });
}

/** Paga a batalha uma vez. Derrota rende uma parte. Com as quatro jogadas, entram adversários novos. */
export function finishSquadBattle(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  const battle = findBattle(state, battleKey(match.id));
  if (!battle || battle.result || !match.finished) return refuseMatch(state, 'Esta partida não vale recompensa.');
  const won = match.winner === 'USER';
  const settled = settleUtMatch(state, match, 'SQUAD_BATTLE', {
    coins: squadBattleCoins(battle.rewardCoins, won, getUserScore(match)), points: won ? battle.rewardPoints : 1,
  }, now);
  const isTotw = battle.id.startsWith('totw-');
  // O desafio da Seleção tem prêmio próprio e fica fora da liga.
  const league = isTotw ? 0 : featuredPoints(won, getUserScore(match), getOpponentScore(match), levelOf(battle.difficulty).multiplier);
  const ranked = isTotw ? settled.state : addSquadBattlePoints(settled.state, league, won, now);
  const played: UtState = {
    ...ranked, ...(isTotw ? { totwPaid: [battle.id.slice(5), ...(state.totwPaid ?? [])].slice(0, 12) } : {}),
    squadBattles: state.squadBattles.map((b) => (b.id === battle.id ? { ...b, result: settled.record.result } : b)),
  };
  return {
    ...settled, state: played.squadBattles.every((b) => b.result) ? refreshSquadBattles(played) : played,
    message: isTotw ? settled.message : `${settled.message} ${league.toLocaleString('pt-BR')} pontos na liga semanal.`,
  };
}

/**
 * Fecha qualquer partida contra a casa: descobre o modo pelo id. Partida que não vale mais (a semana virou, por exemplo)
 * sai do save do mesmo jeito, para não travar o clube.
 */
export function finishUtMatch(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  const [mode] = match.id.split('-');
  const finish = {
    wm: finishWeekendMajorMatch, draft: finishDraftMatch, fsb: finishFeaturedMatch, rv: finishRivalsMatch, mesa: finishArenaTable,
    tre: finishTrainingMatch, tsw: finishPracticeSwissMatch, mpo: finishMajorPlayoffMatch,
  }[mode] ?? finishSquadBattle;
  const result = finish(state, match, now);
  return !result.ok && match.finished && state.liveMatch?.id === match.id ? { ...result, state: { ...state, liveMatch: null } } : result;
}

// ─── Online ──────────────────────────────────────────────────────────────────

/** O que o servidor precisa saber do clube, ou null com o quinteto incompleto. */
export function toOnlineClub(state: UtState): OnlineClub | null {
  const squad = getActiveSquad(state);
  return squadProblem(squad) ? null
    : { clubName: state.clubName, clubTag: state.clubTag, elo: state.elo, division: state.division, squad: squad.map((c) => c.id),
      ...(state.coachId ? { coachId: state.coachId } : {}) };
}

/** Cartão de visita do elenco sorteado no UT Draft para entrar na fila Online PvP do Draft. */
export function toDraftOnlineClub(state: UtState): OnlineClub | null {
  const d = state.draft;
  if (!d || d.status !== 'JOGANDO') return null;
  const squad = getDraftSquad(d);
  return squadProblem(squad) ? null
    : { clubName: state.clubName, clubTag: state.clubTag, elo: state.elo, division: state.division, squad: squad.map((c) => c.templateId),
      ...(d.coachId ? { coachId: d.coachId } : {}) };
}

/** Entrosamento e Cria da Base depois de uma partida online. Só o servidor soma progresso: sem conta, a carta não evolui. */
function growSquad(state: UtState, performances: EvolutionPerformance[], evolutions: UtEvolutions | null | undefined): UtState {
  const played: UtState = { ...state, pairGames: addPairGames(state.pairGames, performances) };
  return evolutions ? withServerEvolutions(played, evolutions) : played;
}

const withServerEvolutions = (state: UtState, evolutions: UtEvolutions): UtState =>
  syncEvolutions(state, { ...mergeEvolutions(state.evolutions, evolutions), cardIds: state.evolutions?.cardIds ?? {} }).state;

const withArenaElo = (state: UtState, elo: number): UtState => (state.arena ? { ...state, arena: { ...state.arena, elo } } : state);

const historyModeOf = (mode: UtQueueMode) => (mode === 'weekend' ? 'WEEKEND_MAJOR' : mode === 'draft' ? 'DRAFT' : 'PVP');

/** Vitória por desistência que não valeu: a partida aparece no histórico com as moedas dela, e nada mais anda. */
function applyVoided(state: UtState, result: OnlineMatchResult): UtResult {
  const record: UtMatchRecord = {
    id: result.matchId, mode: historyModeOf(result.queueMode ?? 'rivals'), opponentName: result.opponent.clubName, mapId: result.mapId ?? 'de_mirage',
    scoreUser: result.scoreYou, scoreOpponent: result.scoreOpponent, result: 'V', coins: result.coins, points: 0, eloDelta: 0, forfeit: true, voided: true,
  };
  return {
    state: { ...state, utCoins: result.serverClub?.coins ?? state.utCoins + result.coins, history: [record, ...state.history].slice(0, HISTORY_LIMIT) },
    ok: true, message: 'Vitória por desistência sem pontos.',
  };
}

/** Aplica o resultado que o servidor mandou. A mesma partida só conta uma vez, mesmo que a mensagem se repita. */
export function applyOnlineResult(state: UtState, result: OnlineMatchResult, now = Date.now()): UtResult {
  // Treino e amistoso por código não entram no clube: nada de ELO, divisão, pontos, sequência, histórico ou metas da semana.
  if (result.practice || result.friendly || result.ranked === false) return { state, ok: true, message: 'Partida sem pontos ranked.' };
  if (state.history.some((h) => h.id === result.matchId)) return fail(state, 'Resultado já aplicado.');
  const lines = result.summary ? playerLines(result.summary) : [];
  const queueMode = result.queueMode ?? 'rivals';
  if (result.voided) return applyVoided(state, result);
  const historyMode = historyModeOf(queueMode);
  let { state: next } = recordMatch(state, {
    id: result.matchId, mode: historyMode, opponentName: result.opponent.clubName, mapId: result.mapId ?? 'de_mirage',
    scoreUser: result.scoreYou, scoreOpponent: result.scoreOpponent, result: result.won ? 'V' : 'D', coins: result.coins, points: result.points,
    eloDelta: result.eloDelta, forfeit: result.forfeit,
  }, { lines: lines.map((l) => toMatchLine(l.cardId, l.clutches, l)), now });

  if (queueMode === 'weekend') {
    const slot = swissWindow(now);
    const prev = next.weekendMajor?.week === slot.week
      ? next.weekendMajor
      : { week: slot.week, closesAt: slot.closesAt, wins: 0, losses: 0, results: [], claimed: false };
    if (prev.results.length < WEEKEND_MAJOR_MATCHES) {
      next = {
        ...next,
        weekendMajor: {
          ...prev,
          wins: prev.wins + (result.won ? 1 : 0),
          losses: prev.losses + (result.won ? 0 : 1),
          results: [...prev.results, {
            matchId: result.matchId,
            won: result.won,
            opponentName: result.opponent.clubName,
            scoreUser: result.scoreYou,
            scoreOpponent: result.scoreOpponent,
            mapId: result.mapId ?? 'de_mirage',
          }],
        },
      };
    }
  } else if (queueMode === 'draft' && next.draft?.status === 'JOGANDO') {
    const d = next.draft;
    const wins = d.wins + (result.won ? 1 : 0);
    const results = [...d.results, {
      matchId: result.matchId,
      round: DRAFT_ROUNDS[d.results.length] ?? DRAFT_ROUNDS[DRAFT_ROUNDS.length - 1],
      won: result.won,
      opponentName: result.opponent.clubName,
      scoreUser: result.scoreYou,
      scoreOpponent: result.scoreOpponent,
    }];
    const done = !result.won || wins >= DRAFT_ROUNDS.length;
    next = {
      ...next,
      draft: {
        ...d,
        wins,
        results,
        status: done ? 'ENCERRADO' : 'JOGANDO',
      },
    };
  }

  // Abandono não tem resumo e não faz ninguém evoluir.
  if (result.summary) next = growSquad(next, performancesOf(lines, result.won), result.account?.evolutions);
  if (result.account) next = withArenaElo(next, result.account.elo);
  // Se o servidor devolveu estado autoritativo do Postgres, ele prevalece sobre o cálculo local.
  if (result.serverClub) {
    next = {
      ...next,
      elo: result.serverClub.elo,
      division: result.serverClub.division,
      rivalsPoints: result.serverClub.rivalsPoints,
      utCoins: result.serverClub.coins,
    };
  }
  const modeLabel = queueMode === 'weekend' ? 'Weekend Major' : queueMode === 'draft' ? 'UT Draft' : 'Rivals';
  const suffix = queueMode === 'rivals' ? `: ELO ${next.elo} (${result.eloDelta > 0 ? '+' : ''}${result.eloDelta})` : ` (${result.scoreYou} × ${result.scoreOpponent})`;
  return {
    state: next, ok: true,
    message: `${result.won ? 'Vitória' : 'Derrota'} no ${modeLabel}${suffix}.`,
  };
}

// ─── Arena ───────────────────────────────────────────────────────────────────

/** Liga o save à conta e traz a Cria da Base dela. Conta nova começa a contar as defesas do zero. */
export function linkArena(state: UtState, credentials: ArenaCredentials, profile: ArenaProfile): UtState {
  const same = state.arena?.credentials.playerId === credentials.playerId;
  return withServerEvolutions({ ...state, arena: { credentials, elo: profile.elo, defenseSeq: same ? state.arena!.defenseSeq : 0 } }, profile.evolutions);
}

/**
 * Treino contra um clube da casa, sem servidor e sem assistir: a mesma partida da tela, com o técnico no banco. meta é o do
 * mapa que será jogado. Aplique com applyArenaAttack.
 */
export function trainOffline(state: UtState, opponentId: string, meta: MapMeta, seed = randomSeed(), now = Date.now()): ArenaAttackResult | null {
  const attacker = toOnlineClub(state);
  const opponent = communityOpponents().find((c) => c.id === opponentId);
  const mapId = meta.map as MapId;
  const match = createTrainingMatch(state, opponentId, mapId, seed, now);
  if (!attacker || !opponent || !match) return null;
  const { clubName, clubTag, elo, squad } = opponent;
  const played = runUtMatch(match, meta);
  const setup: ArenaSetup = { matchId: `treino-${seed}`, mapId, seed, week: weekOf(now), attacker, defender: { clubName, clubTag, elo, squad } };
  return { ...buildAttackResult(setup, played, opponent, null), ...benchOf(played) };
}

/** O clube da casa como adversário de uma partida na tela. */
export function houseRival(id: string): UtRival | null {
  const club = communityOpponents().find((c) => c.id === id);
  const color = BOT_CLUBS.find(([, tag]) => tag === club?.clubTag)?.[2];
  return club && color ? { id: club.id, name: club.clubName, tag: club.clubTag, color, squad: club.squad.flatMap((c) => cardFromId(c) ?? []) } : null;
}

const houseMatch = (state: UtState, id: string, stageLabel: string, rivalId: string, mapId: MapId, now: number): LiveMatchState | null => {
  const rival = houseRival(rivalId);
  return rival && buildUtMatch({ id, mapId, stageLabel, squad: getActiveSquad(state), context: chemistryContext(state), rival, elo: state.elo, now });
};

/** O mesmo treino, jogado na tela. Guarde em state.liveMatch e feche com finishUtMatch. */
export const createTrainingMatch = (state: UtState, opponentId: string, mapId: MapId, seed = randomSeed(), now = Date.now()): LiveMatchState | null =>
  houseMatch(state, `tre-${opponentId}-${seed}`, 'ARENA • TREINO', opponentId, mapId, now);

function finishTrainingMatch(state: UtState, match: LiveMatchState): UtMatchResult {
  return match.finished ? settleTraining(state, match, 'ARENA') : refuseMatch(state, 'A partida ainda não acabou.');
}

function applyAttack(state: UtState, result: ArenaAttackResult, mode: 'ARENA' | 'SUICO', now = Date.now()): UtState {
  const { state: next } = recordMatch(state, {
    id: result.matchId, mode, opponentName: result.opponent.clubName, mapId: result.mapId, scoreUser: result.scoreYou,
    scoreOpponent: result.scoreOpponent, result: result.won ? 'V' : 'D', coins: result.coins, points: result.points,
    // O ELO da Arena é da conta. O do Rivals não muda aqui.
    eloDelta: 0, forfeit: false, ...(result.bench && { bench: result.bench }),
  }, result.ranked ? { lines: result.players.map((l) => toMatchLine(l.cardId, l.clutches, l)), now } : null);
  return result.ranked ? withArenaElo(growSquad(next, performancesOf(result.players, result.won), result.evolutions), result.elo) : next;
}

/** Aplica um ataque da Arena, do servidor ou do treino offline. */
export function applyArenaAttack(state: UtState, result: ArenaAttackResult): UtResult {
  if (state.history.some((h) => h.id === result.matchId)) return fail(state, 'Resultado já aplicado.');
  const delta = `${result.eloDelta > 0 ? '+' : ''}${result.eloDelta}`;
  return {
    state: applyAttack(state, result, 'ARENA'), ok: true,
    message: `${result.won ? 'Vitória' : 'Derrota'} na Arena, ${result.scoreYou} a ${result.scoreOpponent}: ${
      result.ranked ? `ELO ${result.elo} (${delta}), nível ${faceitLevel(result.elo)}` : 'treino offline, sem ELO'}.`,
  };
}

/** Paga as defesas offline ainda não vistas. A lista pode vir repetida: cada uma só conta uma vez. */
export function applyArenaDefenses(state: UtState, defenses: ArenaDefense[], elo?: number): UtResult<{ fresh: ArenaDefense[] }> {
  if (!state.arena) return { ...fail(state, 'Entre na Arena primeiro.'), fresh: [] };
  const seen = state.arena.defenseSeq;
  const fresh = defenses.filter((d) => d.seq > seen);
  if (!fresh.length) return { state, ok: false, message: 'Ninguém atacou enquanto você estava fora.', fresh };
  const coins = fresh.reduce((sum, d) => sum + d.coins, 0);
  const held = fresh.filter((d) => d.held).length;
  return {
    fresh, ok: true, message: `${held} de ${fresh.length} defesas seguras: ${coins.toLocaleString('pt-BR')} moedas.`,
    state: {
      ...state, utCoins: state.utCoins + coins,
      arena: { ...state.arena, elo: elo ?? state.arena.elo, defenseSeq: Math.max(...fresh.map((d) => d.seq)) },
    },
  };
}

// ─── Major de Fim de Semana ──────────────────────────────────────────────────

/**
 * Aplica uma rodada do suíço. trophy é o nome para mandar ao perfil junto da partida (ProfileMatch.trophy), e só vem na
 * terceira vitória.
 */
export function applySwissPlay(state: UtState, result: SwissPlayResult): UtResult<{ trophy: string | null }> {
  if (state.history.some((h) => h.id === result.matchId)) return { ...fail(state, 'Resultado já aplicado.'), trophy: null };
  return syncSwissRun(applyAttack(state, result, 'SUICO'), result.run);
}

/**
 * Guarda a campanha que o servidor tem. Na terceira vitória entrega troféu, moldura, cápsula e moedas, uma vez por fim
 * de semana. Chame também ao abrir a tela: se a resposta da última rodada se perdeu na rede, o prêmio não se perde.
 */
export function syncSwissRun(state: UtState, run: SwissRun): UtResult<{ trophy: string | null }> {
  const next: UtState = withMajorHistory({ ...state, swiss: run }, 'ONLINE', run, null);
  const id = `suico-${run.week}`;
  const trophies = next.trophies ?? [];
  if (run.status !== 'CLASSIFICADO' || trophies.some((t) => t.id === id)) {
    return { state: next, ok: true, trophy: null, message: run.status === 'ELIMINADO' ? `Eliminado com ${run.wins}-${run.losses}.` : `Campanha ${run.wins}-${run.losses}.` };
  }
  const label = swissTrophyLabel(run.week);
  return {
    ok: true, trophy: label, message: `${label}. Uma cápsula exclusiva espera por você.`,
    state: {
      ...next, utCoins: next.utCoins + SWISS_PRIZE_COINS, trophies: [{ id, label, week: run.week }, ...trophies], rankingFrame: SWISS_FRAME,
      unopenedCapsules: { ...next.unopenedCapsules, SUICO: (next.unopenedCapsules?.SUICO ?? 0) + 1 },
    },
  };
}

/**
 * Rodada do suíço de treino, contra os clubes da casa: mesma regra de 3 vitórias ou 3 derrotas, sem moeda, ponto nem
 * troféu. Serve para quando o servidor está fora ou o fim de semana não chegou. Campanha encerrada começa outra.
 */
export function playPracticeSwiss(state: UtState, meta: MapMeta, seed = randomSeed(), now = Date.now()): UtResult<{ result: ArenaAttackResult | null }> {
  if (state.liveMatch) return { ...fail(state, 'Termine a partida em andamento antes.'), result: null };
  const run = currentPracticeSwiss(state);
  // Quem está na mesma campanha dentro do grupo de dezesseis.
  const rival = buildSwissField(fieldSetup(state, 'TREINO', run)).nextOpponent;
  const opponent = rival && { id: rival.id, clubName: rival.name };
  const result = opponent ? trainOffline(state, opponent.id, meta, seed, now) : null;
  if (!opponent || !result) return { ...fail(state, 'Complete o quinteto, com um jogador por função.'), result: null };
  return { ...closePracticeRound(applyAttack(state, result, 'SUICO'), run, { ...result, opponentId: opponent.id, opponentName: opponent.clubName }, now), ok: true, result };
}

type PlayedRound = Omit<SwissRound, 'record'>;

/** Soma a rodada à campanha de treino e ao histórico de Majors. */
function closePracticeRound(state: UtState, run: SwissRun, { matchId, opponentId, opponentName, won, scoreYou, scoreOpponent }: PlayedRound, now: number) {
  const next = recordSwissRound(run, { matchId, opponentId, opponentName, won, scoreYou, scoreOpponent });
  return {
    state: withMajorHistory({ ...state, practiceSwiss: next }, 'TREINO', next, null, now),
    message: `${won ? 'Vitória' : 'Derrota'} por ${scoreYou} a ${scoreOpponent} contra ${opponentName}. Campanha ${next.wins}-${next.losses}.`,
  };
}

const practiceMatchId = (state: UtState, run: SwissRun) => `tsw-${state.seed}-${run.campaign ?? 0}-${run.rounds.length}`;

/** Quem espera na próxima rodada de treino. Campanha encerrada mostra a estreia da próxima. */
export const practiceRival = (state: UtState): UtRival | null => {
  const next = buildSwissField(fieldSetup(state, 'TREINO', currentPracticeSwiss(state))).nextOpponent;
  return next && houseRival(next.id);
};

/** A rodada de treino jogada na tela, no mapa do veto. */
export function createPracticeSwissMatch(state: UtState, mapId: MapId, now = Date.now()): LiveMatchState | null {
  const run = currentPracticeSwiss(state);
  const rival = practiceRival(state);
  return rival && houseMatch(state, practiceMatchId(state, run), `MAJOR DE TREINO • ${swissRecord(run)}`, rival.id, mapId, now);
}

/** O que a partida da tela conta para a campanha. */
const roundOf = (match: LiveMatchState): PlayedRound => ({
  matchId: match.id, opponentId: match.opponent.id, opponentName: match.opponent.name, won: match.winner === 'USER',
  scoreYou: getUserScore(match), scoreOpponent: getOpponentScore(match),
});

function finishPracticeSwissMatch(state: UtState, match: LiveMatchState, now: number): UtMatchResult {
  const run = currentPracticeSwiss(state);
  if (!match.finished || match.id !== practiceMatchId(state, run)) return refuseMatch(state, 'Esta partida não é da sua campanha de treino.');
  const settled = settleTraining(state, match, 'SUICO');
  return { ...settled, ...closePracticeRound(settled.state, run, roundOf(match), now) };
}

/** A campanha de treino aberta, ou a próxima quando a última acabou. */
function currentPracticeSwiss(state: UtState): SwissRun {
  const old = state.practiceSwiss;
  return old?.status === 'ATIVO' ? old : { ...createSwissRun('treino'), campaign: (old?.campaign ?? 0) + 1 };
}

const majorRunId = (kind: MajorKind, run: SwissRun) => (kind === 'ONLINE' ? run.week : `treino-${run.campaign ?? 0}`);
const fieldSeed = (state: UtState, kind: MajorKind, run: SwissRun) => hashSeed(`${state.seed}-major-${majorRunId(kind, run)}`);
const fieldSetup = (state: UtState, kind: MajorKind, run: SwissRun) => ({
  seed: fieldSeed(state, kind, run), run, user: { name: state.clubName, tag: state.clubTag, elo: state.arena?.elo ?? state.elo },
});

/** Campanha encerrada entra no histórico; os playoffs atualizam a mesma linha. */
function withMajorHistory(state: UtState, kind: MajorKind, run: SwissRun, playoff: MajorPlayoff | null, now = Date.now()): UtState {
  if (run.status === 'ATIVO') return state;
  const known = playoff ?? (state.majorPlayoffs?.[kind]?.runId === majorRunId(kind, run) ? state.majorPlayoffs[kind] : null);
  return {
    ...state, majorHistory: upsertMajorHistory(state.majorHistory, {
      id: `${kind}-${majorRunId(kind, run)}`, kind, date: kind === 'ONLINE' ? run.week : new Date(now).toISOString().slice(0, 10), record: `${run.wins}-${run.losses}`,
      diff: runDiff([...run.rounds, ...(known?.rounds ?? [])]), placement: placementOf(run, known),
    }),
  };
}

export interface MajorView {
  run: SwissRun;
  field: SwissField;
  playoff: MajorPlayoff | null;
  bracket: MajorBracket | null;
  /** Mapa da próxima partida dos playoffs. */
  playoffMap: MapId;
}

/** O Major inteiro para a tela: grupo, chave e próximo adversário. Sem campanha, o grupo ainda está em 0-0. */
export function getMajorView(state: UtState, kind: MajorKind, week = 'treino'): MajorView {
  const run = kind === 'TREINO' ? state.practiceSwiss ?? currentPracticeSwiss(state) : state.swiss?.week === week ? state.swiss : createSwissRun(week);
  const seed = fieldSeed(state, kind, run);
  const saved = state.majorPlayoffs?.[kind];
  const playoff = saved?.runId === majorRunId(kind, run) ? saved : null;
  const field = buildSwissField(fieldSetup(state, kind, run));
  return {
    run, field, playoff, bracket: buildMajorBracket(field, seed, playoff),
    playoffMap: pick(makeRng(hashSeed(`${seed}-mapa-${playoff?.rounds.length ?? 0}`)), MAP_IDS),
  };
}

interface PlayoffStep {
  run: SwissRun;
  runId: string;
  playoff: MajorPlayoff | null;
  opponent: BracketSide;
  mapId: MapId;
  round: number;
}

/** O próximo jogo da chave, ou o motivo de não haver. */
function playoffStep(state: UtState, kind: MajorKind): PlayoffStep | string {
  const run = kind === 'ONLINE' ? state.swiss : state.practiceSwiss;
  if (run?.status !== 'CLASSIFICADO') return 'Os playoffs são para quem fecha três vitórias no suíço.';
  const { bracket, playoff, playoffMap } = getMajorView(state, kind, run.week);
  if (!bracket?.opponent) return 'Os playoffs desta campanha já acabaram.';
  return { run, runId: majorRunId(kind, run), playoff, opponent: bracket.opponent, mapId: playoffMap, round: playoff?.rounds.length ?? 0 };
}

/** Avança na chave ou cai dela, com prêmio, troféu e histórico. */
function closePlayoffGame(state: UtState, kind: MajorKind, { run, runId, playoff, round }: PlayoffStep, game: PlayedRound, now: number) {
  const name = PLAYOFF_ROUNDS[round];
  const { matchId, opponentId, opponentName, won, scoreYou, scoreOpponent } = game;
  const status = !won ? 'ELIMINADO' : round === 2 ? 'CAMPEAO' : 'ATIVO';
  const next: MajorPlayoff = {
    runId, status, rounds: [...(playoff?.rounds ?? []), { matchId, record: name, opponentId, opponentName, won, scoreYou, scoreOpponent }],
  };
  let after = withMajorHistory({ ...state, majorPlayoffs: { ...state.majorPlayoffs, [kind]: next } }, kind, run, next, now);
  const prize = status === 'ATIVO' || kind === 'TREINO' ? null : MAJOR_PRIZES.find((p) => p.placement === placementOf(run, next))!.reward;
  if (prize) after = grantReward(after, prize, `major-${runId}`, now).state;
  const label = `Campeão dos Playoffs • Major de Fim de Semana ${run.week}`;
  if (kind === 'ONLINE' && status === 'CAMPEAO') after = { ...after, trophies: [{ id: `major-${runId}`, label, week: run.week }, ...(after.trophies ?? [])] };
  return {
    state: after,
    message: `${name}: ${won ? 'vitória' : 'derrota'} por ${scoreYou} a ${scoreOpponent} contra ${opponentName}.${
      status === 'CAMPEAO' ? ' Você é campeão.' : ''}${prize ? ` Prêmio: ${describeReward(prize)}.` : ''}`,
  };
}

/** Quartas, semifinal e final, uma derrota elimina. A seed é da campanha: recarregar a página não muda o resultado. */
export function playMajorPlayoff(state: UtState, kind: MajorKind, meta: MapMeta, now = Date.now()): UtResult<{ result: ArenaAttackResult | null }> {
  const refuse = (message: string) => ({ ...fail(state, message), result: null });
  if (state.liveMatch) return refuse('Termine a partida em andamento antes.');
  const step = playoffStep(state, kind);
  if (typeof step === 'string') return refuse(step);
  if (meta.map !== step.mapId) return refuse(`Esta partida é em ${step.mapId}.`);
  const result = trainOffline(state, step.opponent.id, meta, hashSeed(`${state.seed}-playoff-${step.runId}-${step.round}`), now);
  if (!result) return refuse('Complete o quinteto, com um jogador por função.');
  const game = { ...result, opponentId: step.opponent.id, opponentName: step.opponent.name };
  return { ...closePlayoffGame(applyAttack(state, result, 'SUICO', now), kind, step, game, now), ok: true, result };
}

const playoffMatchId = (state: UtState, kind: MajorKind, step: PlayoffStep) => `mpo-${state.seed}-${kind}-${step.runId}-${step.round}`;

/** O jogo da chave na tela. O mapa é o do sorteio, como no simulado. */
export function createMajorPlayoffMatch(state: UtState, kind: MajorKind, now = Date.now()): LiveMatchState | null {
  const step = playoffStep(state, kind);
  if (typeof step === 'string') return null;
  return houseMatch(state, playoffMatchId(state, kind, step), `PLAYOFFS • ${PLAYOFF_ROUNDS[step.round].toUpperCase()}`, step.opponent.id, step.mapId, now);
}

function finishMajorPlayoffMatch(state: UtState, match: LiveMatchState, now: number): UtMatchResult {
  for (const kind of ['ONLINE', 'TREINO'] as const) {
    const step = playoffStep(state, kind);
    if (typeof step === 'string' || !match.finished || match.id !== playoffMatchId(state, kind, step)) continue;
    const settled = settleTraining(state, match, 'SUICO');
    return { ...settled, ...closePlayoffGame(settled.state, kind, step, roundOf(match), now), practice: kind === 'TREINO' };
  }
  return refuseMatch(state, 'Esta partida não é dos seus playoffs.');
}

/**
 * Uma partida do histórico, pronta para recordMatchToProfile. Arena e suíço contam como Squad Battle: do outro
 * lado estava um quinteto salvo, e a conquista de PvP é só para quem venceu alguém ao vivo.
 */
export function toProfileMatch(state: UtState, matchId: string, trophy?: string | null): ProfileMatch | null {
  const record = state.history.find((h) => h.id === matchId);
  return record ? {
    id: record.id, mode: record.mode === 'PVP' ? 'UT_PVP' : 'UT_SQUAD_BATTLE', won: record.result === 'V', utDivision: state.division,
    ...(trophy ? { trophy } : {}),
  } : null;
}
