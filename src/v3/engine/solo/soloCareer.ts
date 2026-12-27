// Carreira solo "Rumo ao Estrelato": do mix da madrugada ao Top 20 da HLTV. Ponto de entrada do módulo.
// Tudo puro: recebe o save, devolve outro. Sem cartas, packs ou moedas do Ultimate Team.
import { makeRng, pick, randomSeed, shuffle, weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { createVetoState } from '../../data/initialState.ts';
import { MAP_IDS } from '../../data/maps.ts';
import {
  ACADEMY_PROSPECTS_POOL, buildPlayer, getClubById, marketSalaryK, PLAYER_ROLES, REAL_CLUBS, regionOfNation,
} from '../../data/realTeams.ts';
import type { ClubTier, RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import { getActiveTournamentForWeek, getCalendarWeek, MAJOR_FIELD, opensTwoWeeks, SEASON_WEEKS, VENUE_THEMES } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import type { ClubInfo, FormResult, LiveMatchState, MapId, NewsItem, PlayerAttributes, PlayerRole, PrepCard, VetoState } from '../../types.ts';
import { clamp, decimalText, hashSeed, mapDisplayName, roleScore } from '../career.ts';
import { createCoach } from '../coach.ts';
import { ageGrowthFactor, lineupStrength, rungOf, tierForRank, toClubInfo, vrsExpectation, winProbability } from '../career/shared.ts';
import { pressureWeight } from '../immersion/backstagePhone.ts';
import type { PhoneFact } from '../immersion/backstagePhone.ts';
import { computeHltvPostMatchSummary, createLiveMatchFromLineups, getOpponentScore, getUserScore } from '../liveMatch.ts';
import type { LineupUnit } from '../liveMatch.ts';
import { finishVeto, mapSkillEdge } from '../mapVeto.ts';
import type { VetoSides } from '../mapVeto.ts';
import { STRENGTH_PER_PP } from '../rivalCards.ts';
import { readSave, writeSave } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import {
  DEFAULT_APPEARANCE, GEAR_FORM, HOME_MORALE, ROLE_CORE, SCOUTED_MAPS, SOLO_ACTIONS, SOLO_ARCHETYPES, SOLO_BUYS, SOLO_LADDER, SOLO_LIFE_EVENTS, SOLO_PERKS, SOLO_SPONSORS,
  START_MORALE,
} from './content.ts';
import { getSoloAttributes } from './keyMoments.ts';
import {
  advanceSoloWorld, answerInterviewWith, answerPhoneWith, isBoldAnswer, migrateSoloCareer, soloAliveIn, spreadSoloCircuit, spreadSoloMatch,
} from './living.ts';
import type { CoreSoloCareer, SoloPairing } from './living.ts';
import { advanceRivals, computeHltvRace, createRace, emptyTally, isSoloEvp, repairRace, tallyWeek, trophyPointsFor } from './race.ts';
import { getSoloMajorMove, rowsBetween, soloSkillLevels, withReceipt } from './receipts.ts';
import { tellAcademy, tellEvp, tellFree, tellMajorSpot, tellMvp, tellNoDeal, tellOffer, tellPromotion, tellRival, tellSigning, tellSponsor, tellTop20 } from './papers.ts';
import { academyFive } from './youths.ts';
import { closeSeasonPage, gloryAfterMatch, isSoloDebut } from './glory/glory.ts';
import { changeRole, lifeAfterMatch, lifeAfterMove, pactAfter, playScene, talk, turnSoloLife } from './life/life.ts';
import { bondWith, getSoloRoom, lifeOf, roomForm } from './life/room.ts';
import type { SoloTone } from './life/room.ts';
import type { SoloKit } from './life/scenes.ts';
import type { SoloPact } from './life/types.ts';
import { AIM_FORM, readRival, RIVAL_WEEK, SOLO_REPEAT_YIELD, soloCards, studyAverage, tacticAverage, weekWork } from './week.ts';
import type {
  CreateSoloInput, ScoutRadarEntry, ScoutRequirement, SoloAction, SoloAward, SoloBuyId, SoloCareerState, SoloChance, SoloChanceKey, SoloClubStanding, SoloContract,
  SoloEffects, SoloFixture, SoloMatchRecord, SoloNemesis, SoloOffer, SoloPerkId, SoloPhase, SoloPlayer, SoloReceipt, SoloReceiptCause, SoloReceiptNote, SoloReceiptRow,
  SoloRolePromise, SoloSeasonStats, SoloSession, SoloWorkResult,
} from './types.ts';

export type * from './types.ts';
export type * from './life/types.ts';
export { canChangeSoloRole, FORCED_BONUS, getSoloScene, LONGER, pactMean, ROLE_REST, soloRoleWait, soloSceneOptions, STAY_RAISE } from './life/life.ts';
export type { SoloSceneOption } from './life/life.ts';
export { canTalk, getSoloRoom, landsAs, lifeOf, roomForm, SOLO_TONES, wantsOf } from './life/room.ts';
export type { SoloPersonKind, SoloRoomPerson, SoloTone } from './life/room.ts';
export { SOLO_SCENES, soloBuyout } from './life/scenes.ts';
export type { SoloBuyout } from './life/scenes.ts';
export * from './content.ts';
export {
  createMomentMinigame, generateSoloKeyMoment, GESTURE_SWING_PCT, gestureChance, getSoloAttributes, MAX_MOMENTS_PER_MATCH, minigameForChoice, momentOdds, momentOutcomes,
  resolveSoloKeyMoment, tickSoloMatch,
} from './keyMoments.ts';
export type { MomentOutcome, ResolvedMoment } from './keyMoments.ts';
export { homeEvents, isHomeVenue, STAGE_PRESSURE, STAGE_PUSH, stagePoints } from './home.ts';
export type { HomeEvent } from './home.ts';
export { computeHltvRace, computeMajorMvpRace } from './race.ts';
export { getSoloFeats, getSoloRivalries, getSoloSeasons, getSoloSpells } from './glory/glory.ts';
export { getSoloMajorMove, mergeRows, soloSkillLevels } from './receipts.ts';
export type { SoloMajorMove } from './receipts.ts';
export { AIM_FORM, RIVAL_WEEK, SOLO_REPEAT_YIELD, STUDY_PP, TACTIC_PP } from './week.ts';
export {
  addSoloGraffiti, equipSoloSticker, getSoloClubs, getSoloCoverage, getSoloMatchPickem, isBoldAnswer, getSoloStatLeaders, getSoloStatTable, getSoloWorldRanking, previewSoloPhone, readSoloPhone,
  setSoloPickem, soloPickemWorld,
} from './living.ts';

export const SOLO_SAVE_KEY = 'rtm-v3-solo-career';
export const SOLO_PLAYER_ID = 'solo-player';
export const ACTIONS_PER_WEEK = 2;
const WEEKS_PER_MONTH = 4;
const START_ELO = 1300;
const MAX_OPEN_OFFERS = 3;
/** Semanas que uma proposta espera pela resposta. */
export const OFFER_WEEKS = 3;
const HISTORY_LIMIT = 80;
/** Depois de assinar, outros clubes esperam: ninguém troca de camisa toda semana. */
const TRANSFER_COOLDOWN_WEEKS = 14;
/** Pontos de ranking numa partida, iguais para todos: o clube do jogador sobe jogando, no passo dos outros. */
const VRS_K = 60;

const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);
const pct = (v: number) => clamp(Math.round(v), 0, 100);
/** Rotina de Campeão: o treino rende mais e cansa menos. */
export const ROUTINE_GROWTH = 1.25;
export const ROUTINE_FATIGUE = 0.7;
export const soloAbsWeek = (s: Pick<SoloCareerState, 'season' | 'week'>) => (s.season - 1) * SEASON_WEEKS + s.week;
const rngFor = (s: Pick<SoloCareerState, 'seed' | 'season' | 'week'>, topic: string): Rng =>
  makeRng(hashSeed(`${s.seed}-${soloAbsWeek(s)}-${topic}`));

// ─── Save ────────────────────────────────────────────────────────────────────

export const saveSoloCareer = (state: SoloCareerState, storage?: SaveStorage): boolean => writeSave(SOLO_SAVE_KEY, state, storage);

/** Lê o save e completa o que uma versão antiga não gravava. */
export function loadSoloCareer(storage?: SaveStorage): SoloCareerState | null {
  const saved = readSave<CoreSoloCareer>(SOLO_SAVE_KEY, (s) => s.version === 1 && s.player?.id === SOLO_PLAYER_ID && Array.isArray(s.clubs), storage);
  return saved && migrateSoloCareer({ ...saved, race: repairRace(saved.race) }, radarFacts);
}

// ─── Criação ─────────────────────────────────────────────────────────────────

const emptySeason = (): SoloSeasonStats => ({ ...emptyTally(), maps: 0, wins: 0, kills: 0, deaths: 0, plainRatingSum: 0 });

/** Letras que cabem no nick. O formulário para aqui, e o motor corta o que passar. */
export const SOLO_NICK_MAX = 16;

export const SOLO_AGES = [16, 17, 18, 19] as const;
/** De onde o jogador parte, com a parte de cada habilidade que o arquétipo põe. A criação mostra esta conta, e é ela que nasce. */
export function soloStart({ role, archetype, age, seed }: Pick<CreateSoloInput, 'role' | 'archetype' | 'age'> & { seed: number }) {
  const years = clamp(Math.round(age), SOLO_AGES[0], SOLO_AGES[SOLO_AGES.length - 1]);
  const { attributes: base } = buildPlayer({ id: `solo-${seed}`, nick: '', nationality: '', age: years, role, overall: 60, clubId: 'solo', isStarter: true });
  const { bonus } = SOLO_ARCHETYPES[archetype];
  // Mais novo começa mais cru e vai mais longe.
  const at = (extra: number[]) => base.map((v, i) => clamp(v + extra[i] + (years - 18), 35, 85)) as PlayerAttributes;
  const attributes = at(bonus), plain = at(bonus.map(() => 0));
  return {
    age: years, attributes, added: attributes.map((v, i) => v - plain[i]) as PlayerAttributes,
    overall: roleScore(role, attributes), potential: clamp(90 + (19 - years) * 2 + (seed % 3), 88, 97),
  };
}

/** O primeiro contrato de quem entra pela academia. */
export const ACADEMY_DEAL = { salaryK: 0.3, monthsLeft: 12 };
/** Quem tem academia é a base do circuito. */
const isAcademy = (c: Pick<RealClub, 'tier' | 'region'>, region: RegionId): boolean => c.tier === 3 && c.region === region;
/** Em quantos clubes desta região um novato pode começar. */
export const soloAcademies = (region: RegionId): number => REAL_CLUBS.filter((c) => isAcademy(c, region)).length;

/** O titular da função neste clube: é a vaga dele que o jogador disputa. */
export const soloHolder = (club: RealClub, role: PlayerRole): RealPlayer => club.players.find((p) => p.isStarter && p.role === role)!;

export interface SoloSuitor { clubId: string; clubName: string; holder: { nick: string; overall: number } }
/** Quem procura esta função na região: três academias sorteadas entre a metade com o titular mais fraco nela. O primeiro contrato é de uma das três. */
export function soloSuitors({ role, nationality, seed }: Pick<CreateSoloInput, 'role'> & { nationality: string; seed: number }): SoloSuitor[] {
  const region = regionOfNation(nationality);
  const weakest = REAL_CLUBS.filter((c) => isAcademy(c, region)).map((club) => ({ club, holder: soloHolder(club, role) }))
    .sort((a, b) => a.holder.overall - b.holder.overall || a.club.vrsRank - b.club.vrsRank);
  return shuffle(makeRng(seed), weakest.slice(0, Math.ceil(weakest.length / 2))).slice(0, 3)
    .map(({ club, holder: { nick, overall } }) => ({ clubId: club.id, clubName: club.name, holder: { nick, overall } }))
    .sort((a, b) => a.holder.overall - b.holder.overall);
}

/** Jogador novo, sem um dólar e com 16 a 19 anos. Nick vazio lança erro. */
export function createSoloCareer(input: CreateSoloInput): SoloCareerState {
  const nick = input.nick.trim().slice(0, SOLO_NICK_MAX);
  if (!nick) throw new Error('O jogador precisa de um nick');
  const seed = input.seed ?? randomSeed();
  const nationality = (input.nationality ?? 'BR').trim().toUpperCase() || 'BR';
  const region = regionOfNation(nationality);
  const { age, attributes, overall, potential } = soloStart({ ...input, seed });
  const player: SoloPlayer = {
    id: SOLO_PLAYER_ID, nick, age, nationality, ...(input.city && { city: input.city }), region, role: input.role,
    archetype: input.archetype, appearance: { ...DEFAULT_APPEARANCE, ...input.appearance },
    attributes, progress: attributes.map(() => 0), overall, potential,
    perks: [], morale: START_MORALE, fatigue: 10,
  };
  const clubs: SoloClubStanding[] = REAL_CLUBS.map(({ id, vrsPoints, vrsRank, tier, region: home, form }) =>
    ({ id, vrsPoints, vrsRank, tier, region: home, form: [...form] }));
  let core: CoreSoloCareer = {
    version: 1, seed, season: 1, week: 1, player, contract: null, signedAbsWeek: null, elo: START_ELO,
    coachTrust: 40, chemistry: 40, mediaHype: 5, wealth: 0, followers: 120, sponsors: [], xp: 0, xpSpent: 0,
    weekActions: [], offers: [], pendingEvent: null, clubs, majorSpot: null, majorRun: null,
    seasonStats: emptySeason(),
    careerStats: { maps: 0, wins: 0, kills: 0, deaths: 0, ratingSum: 0, bestRating: 0, momentsWon: 0, momentsPlayed: 0 },
    race: createRace(), majorName: null, nemesis: createNemesis(player, seed), awards: [], milestones: [],
    lastMatchAbsWeek: null, liveMatch: null, history: [], news: [], nextSerial: 1,
  };
  if (input.startPath === 'ACADEMIA') {
    const { clubId } = pick(makeRng(seed), soloSuitors({ role: input.role, nationality, seed }));
    core = { ...core, coachTrust: START_TRUST.ACADEMIA, contract: { clubId, rolePromise: 'ACADEMIA', ...ACADEMY_DEAL } };
  }
  const state = migrateSoloCareer(core, radarFacts);
  const home = getSoloClub(state);
  return pushNews(home ? tellAcademy(state, home) : state, {
    category: 'Equipe', title: home ? `${nick} entra na base da ${home.name}` : `${nick} abre a fila da ladder`,
    body: `${age} anos. ${home ? 'Uma cadeira na academia e um ano para provar.' : 'Um PC parcelado, um sonho e a fila das duas da manhã.'}`,
  });
}

function createNemesis(player: SoloPlayer, seed: number): SoloNemesis {
  const peers = ACADEMY_PROSPECTS_POOL.filter((p) => p.region === player.region).sort((a, b) => b.potential - a.potential);
  const { id, nick, nationality } = peers[seed % Math.min(4, peers.length)];
  return { playerId: id, nick, nationality, overall: player.overall + 2, clubId: null };
}

// ─── Peças ───────────────────────────────────────────────────────────────────

function pushNews(state: SoloCareerState, item: Omit<NewsItem, 'id' | 'time'>): SoloCareerState {
  const news: NewsItem = {
    id: `sn-${state.nextSerial}`, time: `T${state.season} • SEMANA ${String(state.week).padStart(2, '0')}`, ...item,
  };
  return { ...state, nextSerial: state.nextSerial + 1, news: [news, ...state.news].slice(0, 60) };
}

function applyEffects(state: SoloCareerState, e: SoloEffects): SoloCareerState {
  const { player } = state;
  // Com a família bem, dia ruim não vira fase ruim.
  const calm = state.buys?.CASA === undefined ? 0 : Math.min(player.morale, HOME_MORALE);
  return {
    ...state,
    coachTrust: pct(state.coachTrust + (state.contract ? e.coachTrust ?? 0 : 0)),
    chemistry: pct(state.chemistry + (e.chemistry ?? 0)),
    mediaHype: pct(state.mediaHype + (e.hype ?? 0)),
    // Ninguém fica devendo por causa de um dilema.
    wealth: Math.max(0, Math.round(state.wealth + (e.wealth ?? 0))),
    followers: Math.max(0, Math.round(state.followers + (e.followers ?? 0))),
    xp: state.xp + (e.xp ?? 0),
    player: { ...player, morale: Math.max(calm, pct(player.morale + (e.morale ?? 0))), fatigue: pct(player.fatigue + (e.fatigue ?? 0)) },
  };
}

const GROWTH_PER_ACTION = 0.34;
/** Com esta fadiga antes de treinar, a sessão rende só SOLO_TIRED_YIELD: exausto, dois treinos por semana ainda sobem um ponto em três semanas. */
export const SOLO_TIRED_AT = 80;
export const SOLO_TIRED_YIELD = 0.4;
/** `fatigue` é a de antes da sessão ou do jogo: a que o jogador vê na tela quando decide. */
function grow(player: SoloPlayer, growth: [attribute: number, weight: number][], fatigue: number, factor = 1): SoloPlayer {
  // Exausto aprende pouco, e o teto freia de perto.
  const rate = GROWTH_PER_ACTION * factor * ageGrowthFactor(player.age) * clamp((player.potential - player.overall) / 14, 0.06, 1)
    * (fatigue >= SOLO_TIRED_AT ? SOLO_TIRED_YIELD : 1) * (player.perks.includes('ROTINA_CAMPEAO') ? ROUTINE_GROWTH : 1);
  const attributes = [...player.attributes] as PlayerAttributes;
  const progress = [...player.progress];
  for (const [at, weight] of growth) {
    const total = progress[at] + rate * weight;
    const gained = Math.floor(total);
    attributes[at] = Math.min(99, attributes[at] + gained);
    progress[at] = total - gained;
  }
  return { ...player, attributes, progress, overall: Math.min(player.potential, roleScore(player.role, attributes)) };
}

/** Premia cada degrau novo da escada. Chame depois de qualquer mudança que possa completar um. */
function checkMilestones(state: SoloCareerState): SoloCareerState {
  let next = state;
  for (const step of SOLO_LADDER) {
    if (next.milestones.includes(step.id) || !step.done(next)) continue;
    next = pushNews(
      { ...next, milestones: [...next.milestones, step.id], xp: next.xp + step.xp },
      { category: 'Circuito', title: `Rumo ao estrelato: ${step.label.toLowerCase()}`, body: `Mais ${step.xp} de XP de carreira.` },
    );
  }
  return next;
}

/** Próximo degrau da escada, ou null para quem já fez tudo. */
export const getSoloNextGoal = (state: SoloCareerState) => SOLO_LADDER.find((s) => !state.milestones.includes(s.id)) ?? null;

export const getSoloAvailableXp = (state: SoloCareerState) => state.xp - state.xpSpent;

/** Overall em jogo, com os perks. */
export const getSoloOverall = (player: SoloPlayer) => roleScore(player.role, getSoloAttributes(player));

/** Clube atual com o ranking do save, ou null. */
export function getSoloClub(state: SoloCareerState): RealClub | null {
  return state.contract ? clubInSave(state, state.contract.clubId) : null;
}

function clubInSave(state: SoloCareerState, id: string): RealClub | null {
  const club = getClubById(id);
  const standing = state.clubs.find((c) => c.id === id);
  return club && standing ? { ...club, ...standing } : null;
}

export type SoloSquadStatus = 'SEM_CLUBE' | 'ACADEMIA' | 'RESERVA' | 'TITULAR' | 'ESTRELA';

/** Confiança mínima para jogar, conforme o que o contrato prometeu. */
const TRUST_TO_START: Record<Exclude<SoloRolePromise, 'ACADEMIA'>, number> = { RESERVA: 58, ROTACAO: 45, TITULAR: 28, ESTRELA: 15 };
const START_TRUST: Record<SoloRolePromise, number> = { ACADEMIA: 38, RESERVA: 42, ROTACAO: 52, TITULAR: 62, ESTRELA: 74 };

export function getSoloSquadStatus(state: Pick<SoloCareerState, 'contract' | 'coachTrust'>): SoloSquadStatus {
  if (!state.contract) return 'SEM_CLUBE';
  const { rolePromise } = state.contract;
  if (rolePromise === 'ACADEMIA') return 'ACADEMIA';
  if (state.coachTrust < TRUST_TO_START[rolePromise]) return 'RESERVA';
  return rolePromise === 'ESTRELA' ? 'ESTRELA' : 'TITULAR';
}

/** Confiança que tira o jogador da base. */
const ACADEMY_TRUST = 62;

export interface SoloTrustGoal {
  kind: 'ELENCO' | 'TITULAR' | 'BANCO';
  pct: number;
  /** Só na base, enquanto faltam partidas para o coach decidir. */
  maps?: { played: number; need: number };
}

/** O que a confiança do coach decide agora: subir da base, sair do banco ou perder a vaga. null sem clube. */
export function getSoloTrustGoal(state: Pick<SoloCareerState, 'contract' | 'coachTrust' | 'careerStats'>): SoloTrustGoal | null {
  if (!state.contract) return null;
  const { rolePromise } = state.contract;
  if (rolePromise === 'ACADEMIA') {
    const played = state.careerStats.maps, need = SCOUTED_MAPS[3];
    return { kind: 'ELENCO', pct: ACADEMY_TRUST, ...(played < need && { maps: { played, need } }) };
  }
  const need = TRUST_TO_START[rolePromise];
  return { kind: state.coachTrust < need ? 'TITULAR' : 'BANCO', pct: need };
}

// ─── Rotina, perks e dilemas ─────────────────────────────────────────────────

/** Quanto a próxima sessão desta ação rende agora. Stream não treina nada: rende sempre o mesmo. */
export function getSoloSession(state: SoloCareerState, action: SoloAction): SoloSession {
  const trains = SOLO_ACTIONS[action].growth.length > 0;
  const tired = trains && state.player.fatigue >= SOLO_TIRED_AT;
  const repeated = trains && state.weekActions.includes(action);
  return { tired, repeated, yield: (tired ? SOLO_TIRED_YIELD : 1) * (repeated ? SOLO_REPEAT_YIELD : 1) };
}

/** O que a ação mexeria se fosse escolhida agora. É a própria ação, comparada com o estado atual. */
export const previewSoloAction = (state: SoloCareerState, action: SoloAction): SoloReceiptRow[] => rowsBetween(state, chooseSoloAction(state, action));

/** Uma live paga perto de uma sessão de fisioterapia: é o treino que se troca por dinheiro. */
const STREAM_PAY = 40;
const STREAM_PER_FAN = 0.024;

/** Uma das duas ações da semana. Com as duas usadas, ou partida em andamento, devolve o mesmo estado. */
export function chooseSoloAction(state: SoloCareerState, action: SoloAction): SoloCareerState {
  if (state.weekActions.length >= ACTIONS_PER_WEEK || state.liveMatch) return state;
  const info = SOLO_ACTIONS[action];
  const session = getSoloSession(state, action);
  const light = state.player.perks.includes('ROTINA_CAMPEAO');
  const fatigue = info.effects.fatigue ?? 0;
  let next = applyEffects(
    { ...state, weekActions: [...state.weekActions, action], weekWork: { ...state.weekWork, [action]: weekWork(state, action) + session.yield } },
    { ...info.effects, fatigue: light && fatigue > 0 ? Math.round(fatigue * ROUTINE_FATIGUE) : fatigue },
  );
  next = { ...next, player: grow(next.player, info.growth, state.player.fatigue, session.repeated ? SOLO_REPEAT_YIELD : 1) };
  if (action === 'STREAM') {
    const rng = rngFor(state, `stream-${state.weekActions.length}`);
    const gained = Math.round(audienceGain(state, 90, 0.05) * (0.7 + state.mediaHype / 45 + rng() * 0.6));
    next = applyEffects(next, { followers: gained, wealth: Math.round(STREAM_PAY + state.followers * STREAM_PER_FAN) });
    next = signSponsors(next);
  }
  return withPoints(state, next, { kind: 'ROTINA', action, session, ...(action === 'ESTUDO_DEMO' && { notes: rivalNotes(state) }) });
}

/** As duas ações de uma vez. */
export const runSoloWeek = (state: SoloCareerState, actions: SoloAction[]): SoloCareerState => actions.reduce(chooseSoloAction, state);

/** Daqui para cima, uma semana de descanso rende mais que qualquer treino. */
const REST_AT = 45;
const TRAININGS: SoloAction[] = ['DM_AIM', 'ESTUDO_DEMO', 'TREINO_TATICO'];

/**
 * O que o coach pede para as ações que sobram na semana: descanso para quem está cansado, treino com o time para quem ainda
 * busca a vaga e, no resto, o que mais põe na chance do jogo. Sem jogo, o que a função mais usa.
 */
export function suggestSoloRoutine(state: SoloCareerState): SoloAction[] {
  if (state.liveMatch) return [];
  const core = ROLE_CORE[state.player.role];
  const teaches = (action: SoloAction) => SOLO_ACTIONS[action].growth.reduce((sum, [at, weight]) => sum + (core.includes(at) ? weight : 0), 0);
  const best = TRAININGS.map((action) => ({ action, points: soloActionPoints(state, action) })).sort((a, b) => b.points - a.points || teaches(b.action) - teaches(a.action));
  const wanted: SoloAction[] = [
    ...(state.player.fatigue > REST_AT ? ['DESCANSO_MENTAL' as const] : []),
    ...(['ACADEMIA', 'RESERVA'].includes(getSoloSquadStatus(state)) ? ['TREINO_TATICO' as const] : []),
    ...best.map((b) => b.action),
  ];
  return [...new Set(wanted)].filter((action) => !state.weekActions.includes(action)).slice(0, ACTIONS_PER_WEEK - state.weekActions.length);
}

/** Público novo: proporcional a quem já segue, mas satura. Ninguém passa do tamanho do CS. */
const audienceGain = (state: SoloCareerState, base: number, rate: number) => base + (state.followers * rate) / (1 + state.followers / 400_000);

function signSponsors(state: SoloCareerState): SoloCareerState {
  let next = state;
  for (const s of SOLO_SPONSORS) {
    if (next.followers < s.minFollowers || next.sponsors.includes(s.id)) continue;
    next = pushNews(tellSponsor({ ...next, sponsors: [...next.sponsors, s.id] }, s.name), {
      category: 'Mercado', title: `${s.name} fecha patrocínio com ${next.player.nick}`,
      body: `US$ ${s.weeklyIncome.toLocaleString('pt-BR')} por semana.`,
    });
  }
  return next;
}

export function canUnlockSoloPerk(state: SoloCareerState, perkId: SoloPerkId): boolean {
  const perk = SOLO_PERKS.find((p) => p.id === perkId);
  const owned = state.player.perks;
  return !!perk && !owned.includes(perkId) && (!perk.requires || owned.includes(perk.requires)) && getSoloAvailableXp(state) >= perk.cost;
}

/** Gasta XP de carreira. Sem saldo ou sem o perk anterior, não muda nada. */
export function unlockSoloPerk(state: SoloCareerState, perkId: SoloPerkId): SoloCareerState {
  const perk = SOLO_PERKS.find((p) => p.id === perkId);
  if (!perk || !canUnlockSoloPerk(state, perkId)) return state;
  return withPoints(state, pushNews(
    { ...state, xpSpent: state.xpSpent + perk.cost, player: { ...state.player, perks: [...state.player.perks, perkId] } },
    { category: 'Equipe', title: `${state.player.nick} desbloqueia ${perk.name}`, body: perk.description },
  ), { kind: 'PERK', name: perk.name });
}

/** Quanto o OVR deste jogador sobe com o perk. */
export const soloPerkOverall = ({ player }: SoloCareerState, perkId: SoloPerkId): number =>
  getSoloOverall({ ...player, perks: [...player.perks, perkId] }) - getSoloOverall(player);

// ─── Compras ─────────────────────────────────────────────────────────────────

const sponsorIncome = (state: SoloCareerState) => SOLO_SPONSORS.reduce((s, sponsor) => s + (state.sponsors.includes(sponsor.id) ? sponsor.weeklyIncome : 0), 0);
/** O salário de uma semana, em USD. */
export const soloWeekSalary = (state: SoloCareerState): number => (state.contract?.salaryK ?? 0) * (1000 / WEEKS_PER_MONTH);
const weeklyIncome = (state: SoloCareerState) => soloWeekSalary(state) + sponsorIncome(state);

/** O preço sobe com o que o atleta ganha: quem recebe por mês o que o time inteiro recebia não paga a consulta da esquina. */
export function soloBuyPrice(state: SoloCareerState, id: SoloBuyId): number {
  const { floor, weeks } = SOLO_BUYS[id];
  const price = Math.max(floor, weeklyIncome(state) * weeks);
  const step = price < 1000 ? 10 : 100;
  return Math.round(price / step) * step;
}

/** Semanas até poder comprar de novo: 0 = já pode, null = comprou para a vida toda. */
export function soloBuyWait(state: SoloCareerState, id: SoloBuyId): number | null {
  const last = state.buys?.[id];
  const { every } = SOLO_BUYS[id];
  return last === undefined ? 0 : every === undefined ? null : Math.max(0, last + every - soloAbsWeek(state));
}

export const canBuySolo = (state: SoloCareerState, id: SoloBuyId): boolean =>
  !state.liveMatch && soloBuyWait(state, id) === 0 && state.wealth >= soloBuyPrice(state, id);

/** O que a compra faz, sem olhar preço nem prazo. */
function applyBuy(state: SoloCareerState, id: SoloBuyId): SoloCareerState {
  const next = applyEffects({ ...state, buys: { ...state.buys, [id]: soloAbsWeek(state) } }, SOLO_BUYS[id].effects);
  if (id !== 'AULA') return next;
  const { player } = next;
  // Perto do teto, um ex-pro já não tem um ponto inteiro para ensinar.
  const lesson = clamp((player.potential - player.overall) / 6, 0.25, 1);
  const attributes = [...player.attributes] as PlayerAttributes;
  const progress = [...player.progress];
  for (const at of ROLE_CORE[player.role]) {
    const total = progress[at] + lesson;
    attributes[at] = Math.min(99, attributes[at] + Math.floor(total));
    progress[at] = total % 1;
  }
  return { ...next, player: { ...player, attributes, progress, overall: Math.min(player.potential, roleScore(player.role, attributes)) } };
}

/** Gasta o dinheiro do atleta. Sem saldo, fora do prazo ou no meio de uma partida, não muda nada. */
export function buySolo(state: SoloCareerState, id: SoloBuyId): SoloCareerState {
  if (!canBuySolo(state, id)) return state;
  const next = applyBuy({ ...state, wealth: state.wealth - soloBuyPrice(state, id) }, id);
  return withPoints(state, checkMilestones(next), { kind: 'COMPRA', buy: id, name: SOLO_BUYS[id].label });
}

/** O que a compra mexe, para mostrar antes de pagar e também a quem ainda não tem o dinheiro. O preço fica fora: a tela já escreve. */
export const previewSoloBuy = (state: SoloCareerState, id: SoloBuyId): { rows: SoloReceiptRow[]; points: number } => {
  const next = applyBuy(state, id);
  return { rows: rowsBetween(state, next), points: soloPoints(state, next) };
};

/** O equipamento novo ainda vale? */
const gearForm = (state: SoloCareerState): number => (state.buys?.EQUIPAMENTO !== undefined && soloBuyWait(state, 'EQUIPAMENTO')! > 0 ? GEAR_FORM : 0);

// ─── Dilemas e conversas ─────────────────────────────────────────────────────

export function answerSoloEvent(state: SoloCareerState, choiceId: string): SoloCareerState {
  const event = state.pendingEvent;
  const choice = event?.choices.find((c) => c.id === choiceId);
  if (!event || !choice) return state;
  const next = pushNews(signSponsors(applyEffects({ ...state, pendingEvent: null }, choice.effects)), { category: 'Equipe', title: event.title, body: choice.outcome });
  return withPoints(state, next, { kind: 'DILEMA', name: event.title, note: choice.outcome });
}

/** O que cada saída do dilema mexe: a própria resposta, comparada com o estado atual. */
export const previewSoloEvent = (state: SoloCareerState, choiceId: string): SoloReceiptRow[] => rowsBetween(state, answerSoloEvent(state, choiceId));

/** Resposta na HLTV: moral, seguidores e confiança do coach. */
export function answerSoloInterview(state: SoloCareerState, interviewId: string, optionId: string): SoloCareerState {
  const next = answerInterviewWith(state, interviewId, optionId, applyEffects);
  const interview = state.hltv.interviews.find((i) => i.id === interviewId);
  return next === state ? state : withPoints(state, next, {
    kind: 'ENTREVISTA', name: interview?.outlet, note: interview?.options.find((o) => o.id === optionId)?.headline, ...wordNote(next, optionId),
  });
}

/** O que a resposta mexe se for dada agora. */
export const previewSoloInterview = (state: SoloCareerState, interviewId: string, optionId: string): SoloReceiptRow[] =>
  rowsBetween(state, answerInterviewWith(state, interviewId, optionId, applyEffects));

/** Resposta no celular: moral, pressão e hype. */
export function answerSoloPhone(state: SoloCareerState, messageId: string, replyId: string): SoloCareerState {
  const next = answerPhoneWith(state, messageId, replyId, applyEffects);
  return next === state ? state : withPoints(state, next, {
    kind: 'CELULAR', name: state.immersion.phone.messages.find((m) => m.id === messageId)?.senderName, ...wordNote(next, replyId),
  });
}

// ─── A vida fora do servidor ─────────────────────────────────────────────────

/** O que o motor empresta à vida. */
const KIT: SoloKit = {
  apply: (state, effects) => signSponsors(applyEffects(state, effects)),
  offer: (state, clubId) => {
    const club = state.clubs.find((c) => c.id === clubId);
    if (!club || state.offers.some((o) => o.clubId === clubId) || state.contract?.clubId === clubId) return state;
    // Sai depois do jogo e entra na mesa inteira na semana que vem.
    return addOffer(state, { ...buildOffer(state, clubId, clubFit(state, club), 'PROPOSTA'), expiresAbsWeek: soloAbsWeek(state) + 1 + OFFER_WEEKS });
  },
  fixture: (state) => getSoloFixture(state),
  radar: (state) => getScoutRadar(state),
};

/** Responde a cena da semana. Sem ela, sem dinheiro para a resposta ou com partida aberta, nada muda. */
export function answerSoloScene(state: SoloCareerState, choiceId: string): SoloCareerState {
  const { scene } = lifeOf(state);
  const next = playScene(state, choiceId, KIT);
  if (next === state || !scene) return state;
  const pact = lifeOf(next).pacts.find((p) => p.id === scene.id);
  const by = scene.facts.playerId ? bondWith(next, scene.facts.playerId) - bondWith(state, scene.facts.playerId) : 0;
  const mate = scene.who === 'IGL' || scene.who === 'COLEGA';
  return withPoints(state, next, {
    kind: 'CENA', name: scene.script, note: choiceId,
    notes: [...(mate && by ? [{ code: 'RELACAO' as const, name: scene.facts.nick, value: by }] : []), ...(pact ? [{ code: 'COMBINADO' as const, value: pact.maps, rating: pact.rating }] : [])],
  });
}

/** O que cumprir e o que quebrar um combinado mexem se ele fechasse agora. */
export const previewSoloPact = (state: SoloCareerState, pact: Pick<SoloPact, 'script' | 'choice' | 'facts'>): { kept: SoloReceiptRow[]; broken: SoloReceiptRow[] } => ({
  kept: rowsBetween(state, pactAfter(state, pact, true, KIT)), broken: rowsBetween(state, pactAfter(state, pact, false, KIT)),
});

/** Puxa conversa com alguém do vestiário. Uma por semana. */
export function talkInRoom(state: SoloCareerState, personId: string, tone: SoloTone): SoloCareerState {
  const next = talk(state, personId, tone, KIT);
  if (next === state) return state;
  const person = getSoloRoom(state).find((p) => p.id === personId)!;
  const by = bondWith(next, personId) - person.bond;
  return withPoints(state, next, { kind: 'CONVERSA', name: person.nick, note: tone, ...(person.kind !== 'COACH' && by && { notes: [{ code: 'RELACAO', name: person.nick, value: by }] }) });
}
/** O que a conversa mexe se for puxada agora: medidores, relação e pontos na chance do próximo jogo. */
export function getSoloTalkPreview(state: SoloCareerState, personId: string, tone: SoloTone): { rows: SoloReceiptRow[]; bond: number; points: number } {
  const after = talkInRoom(state, personId, tone);
  return { rows: rowsBetween(state, after), bond: bondWith(after, personId) - bondWith(state, personId), points: soloPoints(state, after) };
}

/** Pontos que o vestiário põe na chance de um jogo parelho. */
export const soloRoomPoints = (state: SoloCareerState): number => roomForm(state) * 0.8 * EVEN_POINTS;

/** Passa a jogar em outra função. O OVR é recontado, a vaga disputada é outra e o coach sente o pedido. */
export function changeSoloRole(state: SoloCareerState, role: PlayerRole): SoloCareerState {
  const next = changeRole(state, role, KIT);
  return next === state ? state : withPoints(state, next, { kind: 'FUNCAO', name: role });
}
export const previewSoloRole = (state: SoloCareerState, role: PlayerRole): SoloReceiptRow[] => rowsBetween(state, changeSoloRole(state, role));

// ─── O que vale além do placar ───────────────────────────────────────────────

/** A frase que ficou no ar, para o recibo da resposta. */
const wordNote = (next: SoloCareerState, answerId: string): Partial<SoloReceipt> =>
  (isBoldAnswer(answerId) && next.word ? { notes: [{ code: 'PALAVRA', name: next.word }] } : {});

/** PALAVRA: o que o atleta disse em público. DUELO: o frente a frente com o rival de geração. */
export type SoloStake = 'PALAVRA' | 'DUELO';
const STAKES: Record<SoloStake, (state: SoloCareerState) => { win: SoloEffects; lose: SoloEffects }> = {
  PALAVRA: (s) => ({ win: { hype: 8, xp: 40, followers: audienceGain(s, 120, 0.02) }, lose: { hype: -8, morale: -6, coachTrust: -3 } }),
  // A internet inteira compara os dois.
  DUELO: (s) => ({ win: { hype: 6, morale: 5, followers: audienceGain(s, 150, 0.02), xp: 80 }, lose: { hype: -3, morale: -5 } }),
};

/** O que cumprir e o que falhar mexem, para mostrar antes do jogo e antes de falar. */
export function previewSoloStake(state: SoloCareerState, stake: SoloStake): { win: SoloReceiptRow[]; lose: SoloReceiptRow[] } {
  const { win, lose } = STAKES[stake](state);
  return { win: rowsBetween(state, applyEffects(state, win)), lose: rowsBetween(state, applyEffects(state, lose)) };
}

// ─── Mercado ─────────────────────────────────────────────────────────────────

const recentRating = (state: SoloCareerState) => {
  const last = state.history.slice(0, 8);
  return last.length ? mean(last.map((h) => h.rating)) : 1;
};

const isOfficial = ({ fixture }: SoloMatchRecord) => fixture.kind === 'OFICIAL';
/** O rating de poucos mapas é meio sorte: o olheiro soma estes à conta, com rating 1. */
const DOUBTED_MAPS = 6;
/** O rating recente em que o olheiro acredita. Mapa da base ou da ladder vale metade de um oficial. */
function provenRating({ history }: SoloCareerState): number {
  const seen = history.slice(0, 8).map((h) => ({ over: h.rating - 1, weight: isOfficial(h) ? 1 : 0.5 }));
  return 1 + seen.reduce((sum, m) => sum + m.over * m.weight, 0) / (seen.reduce((sum, m) => sum + m.weight, 0) + DOUBTED_MAPS);
}

/**
 * O que os olheiros enxergam, na escala de overall, e de onde sai: o overall, o rating recente, o hype e o nível do clube.
 * Sem clube, o lugar dele é do ELO. As parcelas somam o total.
 */
export function getSoloReputationParts(state: SoloCareerState): Record<'total' | 'overall' | 'rating' | 'hype' | 'stage', number> {
  const tenth = (n: number) => Math.round(n * 10) / 10 + 0;
  const tier = getSoloClub(state)?.tier;
  const place = tier ? { 1: 2, 2: 1, 3: 0 }[tier] : clamp((state.elo - 1500) / 120, -3, 4);
  const overall = getSoloOverall(state.player);
  const total = tenth(overall + clamp((provenRating(state) - 1) * 15, -5, 5) + state.mediaHype / 33 + place);
  const [hype, stage] = [tenth(state.mediaHype / 33), tenth(place)];
  return { total, overall, hype, stage, rating: tenth(total - overall - hype - stage) };
}
export const getSoloReputation = (state: SoloCareerState): number => getSoloReputationParts(state).total;

/** Folga que cada nível aceita entre a reputação do jogador e a do titular da função. */
const SCOUT_MARGIN: Record<ClubTier, number> = { 1: 2, 2: 4, 3: 4 };
/** O mínimo do nível: titular fraco numa função não abre a porta do clube grande. */
const SCOUT_FLOOR: Record<ClubTier, number> = { 1: 84, 2: 76, 3: 68 };
const ROLE_SALARY: Record<SoloRolePromise, number> = { ACADEMIA: 0.3, RESERVA: 0.6, ROTACAO: 0.8, TITULAR: 1, ESTRELA: 1.2 };
const TIER_SALARY: Record<ClubTier, number> = { 1: 1.25, 2: 1.05, 3: 0.9 };

/** Do 42º para baixo a diferença entre um clube e outro é pequena, mas existe. */
const prestigeOf = (rank: number) => clamp(Math.round(101 - Math.min(rank, 42) * 2.2 - Math.max(0, rank - 42) * 0.05), 1, 99);

const incumbentOf = (state: SoloCareerState, clubId: string) =>
  getClubById(clubId)!.players.find((p) => p.isStarter && p.role === state.player.role)!;

/** Quanto o jogador passa do titular da função, com a folga do nível: decide a vaga que o clube promete. */
const clubFit = (state: SoloCareerState, club: SoloClubStanding) =>
  getSoloReputation(state) - (incumbentOf(state, club.id).overall - SCOUT_MARGIN[club.tier]);

/** O que falta para o clube propor: reputação e mapas vistos. Os dois em zero, a proposta pode sair. */
function clubAsks(state: SoloCareerState, club: SoloClubStanding): { gap: number; mapsLeft: number } {
  const seen = club.tier === 3 ? state.careerStats.maps : state.history.filter(isOfficial).length;
  return {
    gap: Math.max(0, -clubFit(state, club), SCOUT_FLOOR[club.tier] - getSoloReputation(state)),
    mapsLeft: Math.max(0, SCOUTED_MAPS[club.tier] - seen),
  };
}

/** Texto da proposta pela função de agora: depois de negociar, o banco pode ter virado rotação. */
export function soloOfferPitch({ kind, clubName, rolePromise, international }: Pick<SoloOffer, 'kind' | 'clubName' | 'rolePromise' | 'international'>): string {
  const promise = {
    ACADEMIA: 'uma vaga na academia', RESERVA: 'o banco e a chance de brigar', ROTACAO: 'minutos em rotação',
    TITULAR: 'a vaga de titular', ESTRELA: 'um time montado em volta de você',
  }[rolePromise];
  return kind === 'RENOVACAO' ? `A ${clubName} quer você por mais tempo e promete ${promise}.`
    : international ? `A ${clubName} oferece ${promise}, outro idioma e o circuito que você assistia de madrugada.`
      : `A ${clubName} oferece ${promise}, perto de casa e com a torcida que você conhece.`;
}

function buildOffer(state: SoloCareerState, clubId: string, fit: number, kind: SoloOffer['kind']): SoloOffer {
  const club = clubInSave(state, clubId)!;
  const rolePromise: SoloRolePromise = fit < 3 ? 'RESERVA' : fit < 7 ? 'ROTACAO' : fit < 12 ? 'TITULAR' : 'ESTRELA';
  const international = club.region !== state.player.region;
  const salaryK = Math.max(0.6, Math.round(
    marketSalaryK(getSoloOverall(state.player)) * ROLE_SALARY[rolePromise] * TIER_SALARY[club.tier] * (international ? 1.15 : 1) * 10,
  ) / 10);
  return {
    id: `so-${state.nextSerial}`, kind, clubId, clubName: club.name, clubTag: club.tag, tier: club.tier, region: club.region,
    country: club.country, prestige: prestigeOf(club.vrsRank), international, rolePromise, salaryK,
    monthsLeft: rolePromise === 'RESERVA' ? 12 : rolePromise === 'ESTRELA' ? 30 : 18,
    signingBonus: Math.round((salaryK * 1000 * (club.tier === 1 ? 1.5 : 0.8)) / 50) * 50,
    pitch: soloOfferPitch({ kind, clubName: club.name, rolePromise, international }),
    expiresAbsWeek: soloAbsWeek(state) + OFFER_WEEKS, negotiated: false,
  };
}

function addOffer(state: SoloCareerState, offer: SoloOffer): SoloCareerState {
  return pushNews(
    tellOffer({ ...state, nextSerial: state.nextSerial + 1, offers: [offer, ...state.offers] }, { id: offer.clubId, name: offer.clubName }, offer.kind === 'RENOVACAO'),
    {
      category: 'Mercado', title: offer.kind === 'RENOVACAO' ? `${offer.clubName} propõe renovação` : `Proposta da ${offer.clubName}`,
      body: offer.pitch, actionTag: 'VER PROPOSTA',
    },
  );
}

/** Clubes que podem chamar este jogador. Ninguém cruza o oceano para jogar a base do circuito, nem desce muito de ranking. */
function scoutingClubs(state: SoloCareerState): SoloClubStanding[] {
  const current = state.clubs.find((c) => c.id === state.contract?.clubId);
  return state.clubs.filter((c) => c.id !== current?.id && (c.tier < 3 || c.region === state.player.region)
    && (!current || isAmateur(state) || rungOf(c.vrsRank) < rungOf(current.vrsRank) + 4));
}

const isAmateur = (state: SoloCareerState) => !state.contract || state.contract.rolePromise === 'ACADEMIA';

/** Semanas até o mercado voltar a olhar para quem acabou de assinar. */
const transferWaitWeeks = (state: SoloCareerState) => (isAmateur(state) || state.signedAbsWeek === null
  ? 0 : Math.max(0, TRANSFER_COOLDOWN_WEEKS - (soloAbsWeek(state) - state.signedAbsWeek)));

const RADAR_SIZE = 8;

/**
 * Radar de Olheiros: quem acompanha o jogador, quanto falta e o quê. Usa a conta que decide as propostas, então 100% e
 * nenhum requisito pendente significa que a proposta pode chegar em qualquer virada de semana. Nunca vem vazio.
 */
export function getScoutRadar(state: SoloCareerState): ScoutRadarEntry[] {
  const wait = transferWaitWeeks(state);
  // Proposta na mesa fica no radar mesmo que o ranking tenha mudado depois dela.
  const eligible = scoutingClubs(state);
  const bidding = state.clubs.filter((c) => c.id !== state.contract?.clubId && !eligible.includes(c) && state.offers.some((o) => o.clubId === c.id));
  const entries = [...bidding, ...eligible].map((standing): ScoutRadarEntry => {
    const club = getClubById(standing.id)!;
    const { gap, mapsLeft } = clubAsks(state, standing);
    const requirements: ScoutRequirement[] = [
      {
        id: 'MAPAS', done: !mapsLeft,
        label: !mapsLeft ? 'Partidas suficientes para avaliar' : standing.tier < 3 ? `Partidas oficiais que faltam: ${mapsLeft}` : `Jogar mais ${mapsLeft} ${mapsLeft === 1 ? 'partida' : 'partidas'}`,
      },
      {
        id: 'REPUTACAO', done: !gap,
        label: gap ? `Subir ${gap.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} de reputação: overall, rating recente ${state.contract ? 'e hype' : 'e ELO'}` : 'Reputação no nível do clube',
      },
      ...(wait ? [{ id: 'ESPERA' as const, done: false, label: `Contrato recente: esperar ${wait} ${wait === 1 ? 'semana' : 'semanas'}` }] : []),
    ];
    const offered = state.offers.some((o) => o.clubId === club.id);
    // Quem ainda foi pouco visto não passa de metade do interesse, e cada mapa aproxima.
    const interestPct = Math.round(clamp(100 - gap * 4.5, 4, 100) * (mapsLeft ? 0.9 - 0.4 * (mapsLeft / SCOUTED_MAPS[standing.tier]) : 1));
    const missing = offered ? null : requirements.find((r) => !r.done)?.label ?? null;
    return {
      clubId: club.id, clubName: club.name, clubTag: club.tag, tier: standing.tier, region: standing.region, vrsRank: standing.vrsRank, interestPct,
      status: offered ? 'PROPOSTA' : !missing ? 'PRONTO' : interestPct >= 60 ? 'INTERESSADO' : 'OBSERVANDO', requirements, missing,
      gap: Math.ceil(gap * 10) / 10, mapsLeft, wait,
    };
  }).sort((a, b) => Number(b.status === 'PROPOSTA') - Number(a.status === 'PROPOSTA') || b.interestPct - a.interestPct || a.vrsRank - b.vrsRank);
  // O próximo degrau também precisa aparecer: o Tier 2 para quem está na base, o nível de cima para quem já joga.
  const above = isAmateur(state) ? 2 : (getSoloClub(state)?.tier ?? 3) - 1;
  const next = entries.filter((e) => e.tier === above).sort((a, b) => Number(b.region === state.player.region) - Number(a.region === state.player.region) || b.interestPct - a.interestPct).slice(0, 3);
  const rest = entries.filter((e) => !next.includes(e)).slice(0, RADAR_SIZE - next.length);
  return entries.filter((e) => next.includes(e) || rest.includes(e));
}

/** O agente comenta o clube mais próximo de fazer proposta. */
const radarFacts = (state: SoloCareerState): PhoneFact[] => getScoutRadar(state).slice(0, 2)
  .map((e) => ({ kind: 'INTERESSE', clubName: e.clubName, pct: e.interestPct }));

/** Olheiros da semana. Sem clube, a primeira proposta chega assim que houver interesse. */
function scoutOffers(state: SoloCareerState): SoloCareerState {
  if (state.offers.length >= MAX_OPEN_OFFERS) return state;
  const rng = rngFor(state, 'olheiros');
  if (rng() > (isAmateur(state) ? 0.7 : 0.16 + state.mediaHype / 400)) return state;
  if (transferWaitWeeks(state)) return state;
  const options = scoutingClubs(state).filter((c) => {
    const { gap, mapsLeft } = clubAsks(state, c);
    return !gap && !mapsLeft && !state.offers.some((o) => o.clubId === c.id);
  });
  if (!options.length) return state;
  const club = options[weightedIndex(rng, options.map((c) => 1 + prestigeOf(c.vrsRank) / 12))];
  return addOffer(state, buildOffer(state, club.id, clubFit(state, club), 'PROPOSTA'));
}

function signContract(state: SoloCareerState, offer: SoloOffer): SoloCareerState {
  const { clubId, rolePromise, salaryK, monthsLeft } = offer;
  const contract: SoloContract = { clubId, rolePromise, salaryK, monthsLeft };
  const renewal = offer.kind === 'RENOVACAO' && clubId === state.contract?.clubId;
  const major = getSoloMajorMove(state, clubId);
  const cycle = state.majorInvites?.cycle ?? state.majorSpot;
  const next = applyEffects(
    {
      ...state, contract, offers: [], signedAbsWeek: soloAbsWeek(state),
      coachTrust: renewal ? Math.max(state.coachTrust, START_TRUST[rolePromise]) : START_TRUST[rolePromise],
      chemistry: renewal ? state.chemistry : offer.international ? 28 : 45,
      // Campanha e vaga são do clube: vai ao Major quem assina com outro convidado antes da estreia.
      ...(renewal ? {} : { majorSpot: major?.move === 'VAI_JUNTO' || major?.move === 'GANHA_VAGA' ? cycle : null, majorRun: null }),
    },
    { wealth: offer.signingBonus, hype: offer.tier === 1 ? 12 : offer.tier === 2 ? 6 : 3, morale: offer.international ? -4 : 6 },
  );
  const goal = getSoloTrustGoal(next)!;
  return withReceipt(state, checkMilestones(pushNews(tellSigning(state, renewal ? next : lifeAfterMove(state, next), { id: clubId, name: offer.clubName }, renewal), {
    category: 'Mercado', title: renewal ? `${state.player.nick} renova com a ${offer.clubName}` : `OFICIAL: ${state.player.nick} é da ${offer.clubName}`,
    body: `Contrato de ${monthsLeft} meses, US$ ${(salaryK * 1000).toLocaleString('pt-BR')} por mês.`,
  })), { kind: renewal ? 'RENOVOU' : 'ASSINOU', name: offer.clubName,
    notes: [{ code: 'FUNCAO', name: rolePromise }, goal.kind === 'BANCO' ? { code: 'JOGA' } : { code: 'BANCO', value: goal.pct }] });
}

/** O que assinar mexe hoje: luvas, salário, moral, coach e química. */
export const previewSoloSigning = (state: SoloCareerState, offerId: string): SoloReceiptRow[] => rowsBetween(state, respondSoloOffer(state, offerId, 'ACEITAR'));

/** Do que sobra da chance de melhorar, a parte em que o clube só mantém a proposta. No resto ele desiste. */
const KEEPS_OFFER = 0.65;

/** As chances que respondSoloOffer usa para NEGOCIAR, de 0 a 1, o que pesou nelas e como fica a proposta se melhorar. */
export function getSoloNegotiation(state: SoloCareerState, offer: SoloOffer) {
  const rating = recentRating(state);
  const better = clamp(0.35 + state.mediaHype / 250 + (state.offers.length - 1) * 0.12 + (rating - 1) * 0.5, 0.15, 0.85);
  const same = (1 - better) * KEEPS_OFFER;
  return {
    better, same, lose: 1 - better - same,
    because: { hype: state.mediaHype, rating, rivals: state.offers.length - 1 },
    salaryK: Math.round(offer.salaryK * 12) / 10, signingBonus: Math.round(offer.signingBonus * 1.3),
    rolePromise: offer.rolePromise === 'RESERVA' ? 'ROTACAO' as const : offer.rolePromise,
  };
}

/**
 * ACEITAR assina e descarta as outras. NEGOCIAR pede mais uma única vez: pode render salário e função melhores,
 * não mudar nada ou fazer o clube desistir. Durante a partida, nada muda.
 */
export function respondSoloOffer(state: SoloCareerState, offerId: string, answer: 'ACEITAR' | 'RECUSAR' | 'NEGOCIAR'): SoloCareerState {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || state.liveMatch) return state;
  if (answer === 'ACEITAR') return signContract(state, offer);
  const without = tellNoDeal({ ...state, offers: state.offers.filter((o) => o.id !== offerId) }, { id: offer.clubId, name: offer.clubName }, getSoloClub(state));
  const name = offer.clubName;
  if (answer === 'RECUSAR') {
    return withReceipt(state, pushNews(without, { category: 'Mercado', title: `${state.player.nick} diz não à ${name}`, body: 'A conversa acabou por aqui.' }), { kind: 'RECUSOU', name });
  }
  if (offer.negotiated) return state;
  const roll = rngFor(state, `negocia-${offerId}`)();
  const chance = getSoloNegotiation(state, offer);
  if (roll > chance.better + chance.same) {
    return withReceipt(state, pushNews(without, { category: 'Mercado', title: `${name} encerra a conversa`, body: 'O pedido passou do que o clube queria pagar.' }), {
      kind: 'NEGOCIOU_PERDEU', name, odds: chance.lose,
    });
  }
  const better = roll < chance.better;
  const terms = { ...offer, ...(better ? { salaryK: chance.salaryK, signingBonus: chance.signingBonus, rolePromise: chance.rolePromise } : {}) };
  const upgraded: SoloOffer = { ...terms, negotiated: true, pitch: soloOfferPitch(terms) };
  const next = pushNews({ ...state, offers: state.offers.map((o) => (o.id === offerId ? upgraded : o)) }, {
    category: 'Mercado', title: better ? `${name} melhora a proposta` : `${name} mantém a proposta`,
    body: better ? `Agora são US$ ${(upgraded.salaryK * 1000).toLocaleString('pt-BR')} por mês.` : 'É pegar ou largar.',
  });
  return withReceipt(state, next, !better ? { kind: 'NEGOCIOU_IGUAL', name, odds: chance.same } : {
    kind: 'NEGOCIOU_MELHOR', name, odds: chance.better,
    rows: [
      { gauge: 'OFERTA_SALARIO', from: Math.round(offer.salaryK * 1000), to: Math.round(upgraded.salaryK * 1000) },
      ...(upgraded.signingBonus === offer.signingBonus ? [] : [{ gauge: 'OFERTA_LUVAS' as const, from: offer.signingBonus, to: upgraded.signingBonus }]),
    ],
    ...(upgraded.rolePromise === offer.rolePromise ? {} : { notes: [{ code: 'FUNCAO' as const, name: upgraded.rolePromise }] }),
  });
}

// ─── Partida da semana ───────────────────────────────────────────────────────

const PHASE_LABEL: Record<SoloPhase, string> = { GRUPOS: 'FASE DE GRUPOS', QUARTAS: 'QUARTAS DE FINAL', SEMIFINAL: 'SEMIFINAL', FINAL: 'GRANDE FINAL' };

function phaseOf(state: SoloCareerState, t: Tournament, club: RealClub): SoloPhase {
  if (t.kind === 'MAJOR') return t.majorStage === 'LEGENDS' ? 'FINAL' : 'GRUPOS';
  if (t.kind === 'QUALIFICATORIO' || opensTwoWeeks(t)) return 'GRUPOS';
  const roll = rngFor(state, 'chave')();
  // Favorito do campo chega mais longe.
  const favourite = club.vrsRank <= t.minVrsRank + 5 ? 0.06 : 0;
  const final = (t.kind === 'LIGA' ? 0.08 : 0.14) + favourite;
  // Na segunda semana do evento, só tem mata-mata.
  return roll < final ? 'FINAL' : roll < final + 0.22 ? 'SEMIFINAL' : t.opensAt || roll < final + 0.46 ? 'QUARTAS' : 'GRUPOS';
}

function chooseRival(state: SoloCareerState, t: Tournament | null, club: RealClub, phase: SoloPhase): RealClub {
  const rng = rngFor(state, 'adversario');
  const regions = !t || t.tier === 3 ? [club.region] : t.regions;
  const worst = t?.majorStage === 'LEGENDS' ? 8 : t?.majorStage ? 16 : Math.max(t?.maxVrsRank ?? 40, club.vrsRank + 4);
  const others = state.clubs.filter((c) => c.id !== club.id);
  const regional = others.filter((c) => !regions.length || regions.includes(c.region));
  const field = regional.filter((c) => c.vrsRank <= worst);
  // Final é contra gente de cima.
  const target = rungOf(club.vrsRank) - (phase === 'FINAL' ? 4 : phase === 'SEMIFINAL' ? 2 : 0);
  const recent = state.history.slice(0, 3).map((h) => h.fixture.opponentId);
  const [best] = (field.length ? field : regional.length ? regional : others)
    // Onde o rival de geração joga, a tabela dá um jeito de juntar os dois.
    .map((c) => ({ id: c.id, cost: Math.abs(rungOf(c.vrsRank) - target) + (recent.includes(c.id) ? 10 : 0) - (t && c.id === state.nemesis.clubId ? DUEL_PULL : 0) + rng() * 8 }))
    .sort((a, b) => a.cost - b.cost);
  return clubInSave(state, best.id)!;
}

/** Torneio oficial do clube na semana, pelas mesmas regras de convite da carreira de técnico. */
const clubTournament = (state: SoloCareerState): Tournament | null => (state.contract
  ? getActiveTournamentForWeek({
    week: state.week, userClubId: state.contract.clubId, careerMode: 'GLOBAL', clubs: state.clubs, majorSpot: state.majorSpot, majorRun: state.majorRun,
    majorInvites: state.majorInvites, aliveIn: soloAliveIn(state),
  }) : null);

// ─── O rival de geração ──────────────────────────────────────────────────────

/** Fora dos oficiais, os dois se cruzam na mesma fila uma vez por mês. */
export const DUEL_EVERY = 4;
/** Quantas posições de ranking o clube dele pula na escolha do adversário. */
const DUEL_PULL = 6;

/** Semana de encontro na ladder e na base, daqui a `ahead` semanas. */
const duelTurn = (state: SoloCareerState, ahead = 0) => (soloAbsWeek(state) + ahead + state.seed) % DUEL_EVERY === DUEL_EVERY - 1;

/** Semanas até o próximo encontro na ladder ou na base. null para quem joga oficial: aí quem marca é a tabela. */
export function soloDuelIn(state: SoloCareerState): number | null {
  const status = getSoloSquadStatus(state);
  if (status === 'TITULAR' || status === 'ESTRELA') return null;
  for (let ahead = hasPlayedSoloWeek(state) ? 1 : 0; ahead < DUEL_EVERY * 3; ahead++) {
    const paused = !!state.contract && getCalendarWeek(state.week + ahead).tournaments.some((t) => t.kind === 'PAUSA');
    if (duelTurn(state, ahead) && !paused) return ahead;
  }
  return null;
}

/** O rival de geração na cadeira da função dele, com o nível de hoje. */
function nemesisUnit({ nemesis, season }: SoloCareerState): LineupUnit | null {
  const prospect = ACADEMY_PROSPECTS_POOL.find((p) => p.id === nemesis.playerId);
  if (!prospect) return null;
  const lift = nemesis.overall - prospect.overall;
  return {
    id: prospect.id, nick: nemesis.nick, role: prospect.role, age: prospect.age + season - 1, skill: nemesis.overall,
    attributes: prospect.attributes.map((v) => clamp(Math.round(v + lift), 20, 99)) as PlayerAttributes,
  };
}

/**
 * Partida da semana, ou null na pausa e quando o clube não foi convidado para nada. Titular joga o oficial;
 * reserva e base jogam pela academia; sem clube, o jogo é na ladder.
 */
export function getSoloFixture(state: SoloCareerState): SoloFixture | null {
  const { tournaments } = getCalendarWeek(state.week);
  const amateurDuel = duelTurn(state) ? { duel: true } : {};
  const club = getSoloClub(state);
  if (!club) {
    const hour = 1 + Math.floor(rngFor(state, 'mix')() * 4);
    return {
      kind: 'MIX', tournamentId: `mix-${soloAbsWeek(state)}`, tournamentName: 'Ladder da madrugada', tournamentKind: 'LIGA', tier: 3, phase: 'GRUPOS',
      stageLabel: `MIX • ELO ${state.elo}`, venue: 'bootcamp', lan: false, crowdSize: 0, pressure: 'BAIXA', vrsWeight: 0, prizePoolK: 0,
      opponentId: `mix-${soloAbsWeek(state)}`, opponentName: `Mix das ${hour}h`, ...amateurDuel,
    };
  }
  if (tournaments.some((t) => t.kind === 'PAUSA')) return null;
  const status = getSoloSquadStatus(state);
  if (status === 'ACADEMIA' || status === 'RESERVA') {
    const rival = chooseRival(state, null, club, 'GRUPOS');
    return {
      kind: 'ACADEMIA', tournamentId: `academia-${soloAbsWeek(state)}`, tournamentName: 'Circuito de Academias', tournamentKind: 'LIGA', tier: 3,
      phase: 'GRUPOS', stageLabel: 'CIRCUITO DE ACADEMIAS', venue: 'bootcamp', lan: false, crowdSize: 0, pressure: 'BAIXA', vrsWeight: 0,
      prizePoolK: 0, opponentId: rival.id, opponentName: `${rival.name} Academy`, ...amateurDuel,
    };
  }
  const t = clubTournament(state);
  if (!t) return null;
  const phase = phaseOf(state, t, club);
  const rival = chooseRival(state, t, club, phase);
  const label = t.kind === 'QUALIFICATORIO' ? 'SELETIVA' : opensTwoWeeks(t) ? 'FASE DE GRUPOS' : PHASE_LABEL[phase];
  return {
    kind: 'OFICIAL', tournamentId: t.id, tournamentName: t.name, tournamentKind: t.kind, tier: t.tier, phase,
    stageLabel: `${t.name.toUpperCase()} • ${label}`, venue: t.venue, lan: t.lan, crowdSize: t.crowdSize, pressure: t.pressure,
    vrsWeight: t.vrsWeight, prizePoolK: t.prizePoolK, opponentId: rival.id, opponentName: rival.name,
    ...(t.majorCycle ? { majorCycle: t.majorCycle } : {}), ...(t.majorStage ? { majorStage: t.majorStage } : {}),
    ...(rival.id === state.nemesis.clubId ? { duel: true } : {}),
  };
}

export const hasPlayedSoloWeek = (state: SoloCareerState) => state.lastMatchAbsWeek === soloAbsWeek(state);

export interface SoloForm {
  /** Força em jogo, na escala de overall. */
  total: number;
  parts: { key: 'OVR' | 'MORAL' | 'FADIGA' | 'CELULAR' | 'MIRA' | 'EQUIPAMENTO'; value: number }[];
}

/** Fadiga até aqui não pesa: é o cansaço de quem está jogando. */
const FRESH = 30;

/** Com que força o jogador entra hoje: atributos com perks, humor, cansaço, celular, a mira da semana e o equipamento. */
export function getSoloForm(state: SoloCareerState): SoloForm {
  const { player } = state;
  const parts: SoloForm['parts'] = [
    { key: 'OVR', value: getSoloOverall(player) },
    { key: 'MORAL', value: (player.morale - 70) * 0.1 },
    { key: 'FADIGA', value: -Math.max(0, player.fatigue - FRESH) * 0.1 },
    { key: 'CELULAR', value: pressureWeight(state.immersion.phone) },
    { key: 'MIRA', value: weekWork(state, 'DM_AIM') * AIM_FORM },
    { key: 'EQUIPAMENTO', value: gearForm(state) },
  ];
  return { total: parts.reduce((s, p) => s + p.value, 0), parts };
}

const matchSkill = (state: SoloCareerState): number => getSoloForm(state).total;

interface Lineups {
  user: LineupUnit[];
  rival: LineupUnit[];
  opponent: ClubInfo;
}

/** O que a química e a relação com cada um somam nos colegas. */
const teamBonusOf = (state: SoloCareerState) => (state.chemistry - 50) * 0.04 + roomForm(state);

function buildLineups(state: SoloCareerState, fixture: SoloFixture): Lineups {
  const rng = rngFor(state, 'escalacao');
  const { player } = state;
  const club = getSoloClub(state);
  const me: LineupUnit = { id: player.id, nick: player.nick, role: player.role, age: player.age, skill: matchSkill(state), attributes: getSoloAttributes(player) };
  const teamBonus = teamBonusOf(state);
  const rivalClub = clubInSave(state, fixture.opponentId);
  const nemesis = fixture.duel ? nemesisUnit(state) : null;
  /** Os cinco deles: o rival de geração senta na vaga da função dele, e todos passaram a semana treinando. */
  const theirs = (five: LineupUnit[]) => five.map((u) => (nemesis?.role === u.role ? nemesis : u)).map((u) => ({ ...u, skill: u.skill + RIVAL_WEEK }));
  if (fixture.kind === 'OFICIAL' && club && rivalClub) {
    const lineup = (c: RealClub, bonus: number) => c.players.filter((p) => p.isStarter)
      .map((p): LineupUnit => ({ id: p.id, nick: p.nick, role: p.role, age: p.age, skill: p.overall + bonus, attributes: p.attributes }));
    return {
      user: lineup(club, teamBonus).map((u) => (u.role === player.role ? me : u)), rival: theirs(lineup(rivalClub, 0)), opponent: toClubInfo(rivalClub),
    };
  }
  // Mix e academia usam jovens fictícios, nunca menores de idade reais. O rival de geração nunca cai no seu time.
  const level = club ? { 1: 69, 2: 66, 3: 63 }[club.tier] : clamp(56 + (state.elo - 1000) / 90, 54, 72);
  const unit = (p: RealPlayer, role: PlayerRole, tag: string, skill: number): LineupUnit =>
    ({ id: `${tag}-${p.id}`, nick: p.nick, role, age: p.age, skill, attributes: p.attributes.map((v) => clamp(Math.round(v + skill - p.overall), 20, 99)) as PlayerAttributes });
  // A base de cada clube é a mesma a temporada inteira: o que muda na semana é a fase de cada um. No mix, cada fila junta quem apareceu.
  const base = (c: RealClub, tag: string) => academyFive(c, state.season, state.seed).map((p) => unit(p, p.role, tag, level + rng() * 6 - 3));
  const crowd = club ? [] : shuffle(rng, ACADEMY_PROSPECTS_POOL.filter((p) => (p.region === player.region || p.region === 'BR/SA') && p.id !== state.nemesis.playerId));
  const queue = (from: number, tag: string) => PLAYER_ROLES.map((role, i) => unit(crowd[(from + i) % crowd.length], role, tag, level + rng() * 6 - 3));
  const ours = club ? base(club, 'par') : queue(0, 'par');
  const others = club && rivalClub ? base(rivalClub, 'rival') : queue(5, 'rival');
  const opponent: ClubInfo = rivalClub
    ? { ...toClubInfo(rivalClub), name: fixture.opponentName }
    : {
      id: fixture.opponentId, name: fixture.opponentName, tag: 'MIX', region: player.region, vrsRank: 99, vrsPoints: 0, form: [],
      primaryColor: '#8A93A0', secondaryColor: '#15181D', accentColor: '#F2F0EA',
      mapWinrates: Object.fromEntries(MAP_IDS.map((id) => [id, 50])) as Record<MapId, number>,
    };
  return { user: ours.map((u) => (u.role === player.role ? me : { ...u, skill: u.skill + teamBonus })), rival: theirs(others), opponent };
}

/** No mix ninguém tem histórico: cada lado domina uns mapas e foge de outros. */
const mixRates = (state: SoloCareerState, side: string): Record<MapId, number> => {
  const rng = rngFor(state, `mapas-${side}`);
  return Object.fromEntries(MAP_IDS.map((id) => [id, Math.round(38 + rng() * 24)])) as Record<MapId, number>;
};

/** Quem está na mesa do veto da partida da semana. null na pausa ou com a semana já jogada. */
export function getSoloVetoSides(state: SoloCareerState): VetoSides | null {
  const fixture = getSoloFixture(state);
  if (!fixture || hasPlayedSoloWeek(state)) return null;
  const club = getSoloClub(state);
  const rival = clubInSave(state, fixture.opponentId);
  return {
    us: club ? { id: club.id, tag: club.tag, mapWinrates: club.mapWinrates } : { id: 'mix', tag: state.player.nick, mapWinrates: mixRates(state, 'nossos') },
    them: rival ? { id: rival.id, tag: rival.tag, mapWinrates: rival.mapWinrates } : { id: fixture.opponentId, tag: 'MIX', mapWinrates: mixRates(state, 'deles') },
  };
}

/** Os dois lados no mapa da partida: o domínio dele entra na força do nosso, na jogada e na simulada. */
function lineupsOn(state: SoloCareerState, fixture: SoloFixture, mapId: MapId): Lineups & { mapEdge: number } {
  const { user, ...others } = buildLineups(state, fixture);
  const { us, them } = getSoloVetoSides(state)!;
  const mapEdge = mapSkillEdge(us, them, mapId);
  return { ...others, mapEdge, user: user.map((u) => ({ ...u, skill: u.skill + mapEdge })) };
}

// ─── A chance ────────────────────────────────────────────────────────────────

/** Diferença de força no mapa, com o que o time preparou. É a conta da simulada e a da tela. */
const strengthGap = (state: SoloCareerState, { user, rival }: Lineups): number =>
  mean(user.map((u) => u.skill)) - mean(rival.map((u) => u.skill)) + (studyAverage(state) + tacticAverage(state)) * STRENGTH_PER_PP;

/** Pontos de chance de um ponto de força num jogo igual. */
const EVEN_POINTS = 100 / 24;

/** Chance de vencer o jogo da semana e de onde ela vem, em pontos. null sem jogo ou com ele já jogado. */
export function getSoloChance(state: SoloCareerState, mapId: MapId | null = getSoloSimMap(state)): SoloChance | null {
  const fixture = getSoloFixture(state);
  if (!fixture || !mapId || hasPlayedSoloWeek(state)) return null;
  const sides = lineupsOn(state, fixture, mapId);
  const total = strengthGap(state, sides);
  const chance = winProbability(total);
  // Quanto cada ponto de força pesou nesta chance. Perto de zero a razão tende ao declive da curva em 50%.
  const each = Math.abs(total) < 1e-6 ? EVEN_POINTS : ((chance - 0.5) * 100) / total;
  const gaps: Partial<Record<SoloChanceKey, number>> = {
    MAPA: sides.mapEdge, QUIMICA: teamBonusOf(state) * 0.8, ESTUDO: studyAverage(state) * STRENGTH_PER_PP, TATICO: tacticAverage(state) * STRENGTH_PER_PP, DELES: -RIVAL_WEEK,
  };
  // O jogador é um dos cinco: a forma dele pesa um quinto.
  for (const { key, value } of getSoloForm(state).parts) if (key !== 'OVR') gaps[key] = value / 5;
  gaps.TIMES = total - Object.values(gaps).reduce((sum, v) => sum + v, 0);
  return { mapId, chance, parts: (Object.entries(gaps) as [SoloChanceKey, number][]).map(([key, gap]) => ({ key, points: gap * each })) };
}

/** Quanto a pressão do celular tira ou põe na chance. Com o jogo da semana já jogado, a conta é a de um jogo igual. */
export const soloPressurePoints = (state: SoloCareerState): number =>
  getSoloChance(state)?.parts.find((p) => p.key === 'CELULAR')!.points ?? (getSoloForm(state).parts.find((p) => p.key === 'CELULAR')!.value / 5) * EVEN_POINTS;

/** A confiança do coach passou da linha, e a vaga mudou no meio da semana: o jogo já é outro. null quando é o mesmo. */
export function soloGameSwap(before: SoloCareerState, after: SoloCareerState): SoloReceiptNote | null {
  if (hasPlayedSoloWeek(before)) return null;
  const [from, to] = [getSoloFixture(before), getSoloFixture(after)];
  if (from?.kind === to?.kind && from?.opponentId === to?.opponentId) return null;
  return to ? { code: to.kind === 'OFICIAL' ? 'JOGO_OFICIAL' : 'JOGO_BASE', name: to.opponentName } : { code: 'JOGO_NENHUM' };
}

/** Pontos que passar de um estado ao outro põe na chance do jogo da semana, com uma casa. 0 sem jogo à frente, e 0 quando o jogo passa a ser outro: a diferença seria dos adversários. */
export function soloPoints(before: SoloCareerState, after: SoloCareerState): number {
  if (soloGameSwap(before, after)) return 0;
  const mapId = getSoloSimMap(before);
  const from = getSoloChance(before, mapId);
  const to = getSoloChance(after, mapId);
  return from && to ? Math.round((to.chance - from.chance) * 1000) / 10 + 0 : 0;
}

/** O que a ação põe na chance do jogo desta semana se for escolhida agora. */
export const soloActionPoints = (state: SoloCareerState, action: SoloAction): number => soloPoints(state, chooseSoloAction(state, action));

/** O recibo da decisão, com o que ela mexeu na chance do próximo jogo. */
function withPoints(before: SoloCareerState, after: SoloCareerState, receipt: Pick<SoloReceipt, 'kind'> & Partial<SoloReceipt>): SoloCareerState {
  const points = soloPoints(before, after);
  const swap = soloGameSwap(before, after);
  return withReceipt(before, after, { ...receipt, ...(points && { points }), ...(swap && { notes: [swap, ...(receipt.notes ?? [])] }) });
}

/** Como o adversário da semana joga e quem puxa, pela escalação. null sem jogo. */
export function getSoloRivalRead(state: SoloCareerState): ReturnType<typeof readRival> | null {
  const fixture = getSoloFixture(state);
  return fixture && !hasPlayedSoloWeek(state) ? readRival(buildLineups(state, fixture).rival) : null;
}

/** O que o estudo descobriu, para o recibo. */
function rivalNotes(state: SoloCareerState): SoloReceiptNote[] {
  const read = getSoloRivalRead(state);
  if (!read) return [];
  const { style, lead, numbers } = read;
  return [{ code: `LEU_${style}`, ...(lead && { name: lead.nick }) }, { code: 'POR_QUE', read: { style, numbers } }];
}

/** As fichas da semana em campo. */
function matchCards(state: SoloCareerState, rival: LineupUnit[]): PrepCard[] {
  const part = (key: SoloForm['parts'][number]['key']) => getSoloForm(state).parts.find((p) => p.key === key)!.value;
  return soloCards(state, rival, { aim: part('MIRA'), tired: part('FADIGA') });
}

/**
 * Partida 3D da semana, do round 1, com o jogador no lugar do titular da função. Guarde em state.liveMatch e avance
 * com tickSoloMatch. null na pausa, sem convite ou com a semana já jogada.
 */
export function createSoloMatch(state: SoloCareerState, mapId?: MapId): LiveMatchState | null {
  const fixture = getSoloFixture(state);
  if (!fixture || hasPlayedSoloWeek(state)) return null;
  const map = mapId ?? pick(rngFor(state, 'mapa'), MAP_IDS);
  const venue = VENUE_THEMES[fixture.venue];
  const { user, rival, opponent } = lineupsOn(state, fixture, map);
  const prep = matchCards(state, rival);
  const id = `solo-${state.seed}-${soloAbsWeek(state)}-${fixture.opponentId}-${map}`;
  return {
    ...createLiveMatchFromLineups({
      id, mapId: map, opponent, stageLabel: fixture.stageLabel, user, rival, startRound: 1,
      userMorale: clamp(58 + state.chemistry * 0.2 + (state.player.morale - 70) * 0.1, 40, 90),
      venueContext: { venueId: venue.id, arenaLabel: venue.arena, city: venue.city, crowdSize: fixture.crowdSize, pressure: fixture.pressure,
        event: fixture.tournamentName, major: fixture.tournamentKind === 'MAJOR',
        ...(fixture.phase !== 'GRUPOS' && { stakes: fixture.phase === 'FINAL' ? 'FINAL' as const : 'PLAYOFF' as const }) },
      // Quem é IGL chama o jogo: estilo, compra e as decisões entre os rounds. Nas outras funções, manda o técnico do clube.
      ...(state.player.role === 'IGL' && { coach: createCoach(fixture.opponentId, {}, readRival(rival)) }),
      ...(prep.length > 0 && { prep }),
    }),
    solo: { playerId: SOLO_PLAYER_ID, absWeek: soloAbsWeek(state), fixture, pending: null, resolved: [],
      ...(fixture.duel && { rivalId: state.nemesis.playerId }), ...(fixture.kind === 'OFICIAL' && isSoloDebut(state) && { debut: true }) },
  };
}

// ─── Resultado ───────────────────────────────────────────────────────────────

type SoloLine = Pick<SoloMatchRecord,
  'id' | 'mapId' | 'scoreUser' | 'scoreOpponent' | 'kills' | 'deaths' | 'adr' | 'kast' | 'impact' | 'rating' | 'mvp' | 'moments' | 'playedLive' | 'duel'>;

/** As fichas de cada parcela, para contar em quantos rounds o treino apareceu. Mira e cansaço valem o jogo inteiro. */
const CARDS_OF: Partial<Record<SoloChanceKey, string[]>> = { ESTUDO: ['answer'], TATICO: ['tactic-execute', 'tactic-retake'] };

/** A chance antes do jogo e o que cada escolha da semana pôs nela, com os rounds em que o treino valeu. */
function matchWork(chance: SoloChance | null, match?: LiveMatchState): Pick<SoloReceipt, 'odds' | 'work'> {
  if (!chance) return {};
  const work = chance.parts.map(({ key, points }): SoloWorkResult => {
    const cards = match?.prep?.filter((c) => CARDS_OF[key]?.includes(c.id)) ?? [];
    const total = cards.reduce((n, c) => n + (c.rounds?.length ?? 0), 0);
    return { key, points: Math.round(points * 10) / 10 + 0, ...(total && { total, won: cards.reduce((n, c) => n + (c.won ?? 0), 0) }) };
  }).filter((w) => Math.abs(w.points) >= 0.1).sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return { odds: chance.chance, work };
}

const pushForm = (form: FormResult[], result: FormResult) => [...form, result].slice(-5);

function rankStandings(clubs: SoloClubStanding[]): SoloClubStanding[] {
  return [...clubs].sort((a, b) => b.vrsPoints - a.vrsPoints || a.vrsRank - b.vrsRank)
    .map((c, i) => ({ ...c, vrsRank: i + 1, tier: tierForRank(i + 1) }));
}

const addAward = (state: SoloCareerState, award: Omit<SoloAward, 'season' | 'week'>): SoloCareerState =>
  ({ ...state, awards: [{ season: state.season, week: state.week, ...award }, ...state.awards] });

/** Pontos de VRS do clube e campanha no Major. */
function applyClubResult(state: SoloCareerState, fixture: SoloFixture, won: boolean): SoloCareerState {
  const clubId = state.contract!.clubId;
  const points = (id: string) => state.clubs.find((c) => c.id === id)!.vrsPoints;
  const delta = Math.round(VRS_K * fixture.vrsWeight * (Number(won) - vrsExpectation(points(clubId) - points(fixture.opponentId))));
  const next: SoloCareerState = {
    ...state,
    clubs: rankStandings(state.clubs.map((c) => (c.id === clubId
      ? { ...c, vrsPoints: Math.max(50, c.vrsPoints + delta), form: pushForm(c.form, won ? 'V' : 'D') }
      : c.id === fixture.opponentId
        ? { ...c, vrsPoints: Math.max(50, c.vrsPoints - Math.round(delta / 2)), form: pushForm(c.form, won ? 'D' : 'V') } : c))),
  };
  const cycle = fixture.majorCycle;
  if (!cycle) return next;
  const stage = !won ? fixture.majorStage! : fixture.majorStage === 'CHALLENGERS' ? 'LEGENDS' : 'CHAMPIONS';
  return { ...next, majorRun: { cycle, stage, eliminated: !won } };
}

function applySoloResult(state: SoloCareerState, fixture: SoloFixture, line: SoloLine, match?: LiveMatchState): SoloCareerState {
  const won = line.scoreUser > line.scoreOpponent;
  const official = fixture.kind === 'OFICIAL';
  const trophy = official && won && fixture.phase === 'FINAL';
  const record: SoloMatchRecord = {
    ...line, season: state.season, week: state.week, fixture, clubId: state.contract?.clubId ?? null, result: won ? 'V' : 'D', trophy,
  };
  const { careerStats: career, seasonStats: season } = state;
  const performance = clamp((line.rating - 1) * 16, -7, 8);
  const { duel } = line;
  const work = matchWork(getSoloChance(state, line.mapId), match);
  let next: SoloCareerState = {
    ...state, liveMatch: null, lastMatchAbsWeek: soloAbsWeek(state), history: [record, ...state.history].slice(0, HISTORY_LIMIT), word: null,
    ...(duel && { duels: { won: (state.duels?.won ?? 0) + Number(duel.won), lost: (state.duels?.lost ?? 0) + Number(!duel.won) } }),
    careerStats: {
      ...career, maps: career.maps + 1, wins: career.wins + Number(won), kills: career.kills + line.kills, deaths: career.deaths + line.deaths,
      ratingSum: career.ratingSum + line.rating, bestRating: Math.max(career.bestRating, line.rating),
    },
    seasonStats: {
      ...season, maps: season.maps + 1, wins: season.wins + Number(won), kills: season.kills + line.kills, deaths: season.deaths + line.deaths,
      plainRatingSum: season.plainRatingSum + line.rating,
    },
  };
  // Só campeonato oficial conta para a HLTV.
  if (official) {
    next = { ...next, seasonStats: tallyWeek(next.seasonStats, { tier: fixture.tier, kind: fixture.tournamentKind }, line.rating, line.impact) };
    next = applyClubResult(next, fixture, won);
  }
  if (fixture.kind === 'MIX') next = { ...next, elo: Math.max(800, Math.round(state.elo + (won ? 60 : -45) + clamp((line.rating - 1) * 90, -30, 55))) };

  const stageHype = official ? { 1: 2, 2: 1, 3: 0 }[fixture.tier] : 0;
  // Uma parcela por causa, para o recibo dizer o que veio do placar, do rating e do campeonato.
  type Part = [cause: Omit<SoloReceiptCause, 'rows'>, effects: SoloEffects];
  const parts: Part[] = [
    [{ key: 'JOGO' }, { fatigue: fixture.lan ? 13 : 9, xp: 60 + (official ? 40 * (4 - fixture.tier) : 0) }],
    [{ key: won ? 'VITORIA' : 'DERROTA' }, { coachTrust: won ? 2 : -1, chemistry: won ? 3 : -1, morale: won ? 4 : -5, hype: won ? stageHype : 0, xp: won ? 50 : 0 }],
    [{ key: 'RATING', value: line.rating }, {
      coachTrust: performance * 0.8, morale: performance * 0.4, hype: line.rating >= 1.25 ? 2 + stageHype : line.rating < 0.8 ? -2 : 0,
      followers: audienceGain(state, official ? 120 * (4 - fixture.tier) ** 2 : 12, 0.025 * (1 + stageHype)) * Math.max(0.2, line.rating),
      xp: Math.round(line.rating * 80),
    }],
    ...(duel ? [[{ key: duel.won ? 'DUELO_GANHO' : 'DUELO_PERDIDO', value: duel.rating, name: duel.nick }, STAKES.DUELO(state)[duel.won ? 'win' : 'lose']] as Part] : []),
    ...(state.word ? [[{ key: won ? 'PALAVRA_CUMPRIDA' : 'PALAVRA_COBRADA', name: state.word }, STAKES.PALAVRA(state)[won ? 'win' : 'lose']] as Part] : []),
    // A parte do jogador na premiação.
    [{ key: 'PREMIACAO' }, { wealth: official ? fixture.prizePoolK * 1000 * (trophy ? 0.05 : won ? 0.012 : 0.003) : won ? 25 : 0 }],
    ...(trophy ? [[{ key: 'TITULO' }, { hype: 6 + stageHype * 3, xp: 150 }] as Part] : []),
  ];
  const causes: SoloReceiptCause[] = [];
  const before = beforeMoments(state, line.moments);
  // ELO do mix e ranking do clube já andaram junto com o placar.
  const board = rowsBetween(state, next).filter((r) => r.gauge === 'ELO' || r.gauge === 'RANKING');
  if (line.moments.length) causes.push({ key: 'MOMENTOS', value: line.moments.filter((m) => m.success).length, of: line.moments.length, rows: rowsBetween(before, state) });
  for (const [cause, effects] of parts) {
    const after = applyEffects(next, effects);
    const rows = [...rowsBetween(next, after), ...(cause.key === 'VITORIA' || cause.key === 'DERROTA' ? board : [])];
    if (rows.length) causes.push({ ...cause, rows });
    next = after;
  }
  // Jogar ensina um pouco de tudo.
  const learned = grow(next.player, next.player.attributes.map((_, i): [number, number] => [i, 0.2]), state.player.fatigue);
  causes.push({ key: 'APRENDIZADO', value: Math.max(0, soloSkillLevels(learned)[0] - soloSkillLevels(next.player)[0]), rows: rowsBetween(next, { ...next, player: learned }, true) });
  next = { ...next, player: learned };
  if (trophy) {
    const points = trophyPointsFor({ tier: fixture.tier, kind: fixture.tournamentKind, lan: fixture.lan });
    next = addAward(
      { ...next, seasonStats: { ...next.seasonStats, trophyPoints: next.seasonStats.trophyPoints + points } },
      { kind: 'TROFEU', label: fixture.tournamentName },
    );
  }
  next = pushNews(next, {
    category: 'Circuito',
    title: trophy ? `CAMPEÃO! ${state.player.nick} levanta o troféu: ${fixture.tournamentName}`
      : `${won ? 'Vitória' : 'Derrota'} por ${line.scoreUser}–${line.scoreOpponent} contra ${fixture.opponentName}`,
    body: `${fixture.stageLabel}, ${mapDisplayName(line.mapId)}. ${line.kills}–${line.deaths}, rating ${decimalText(line.rating)}${line.mvp ? ', o melhor em campo' : ''}.`,
  });
  next = checkMilestones(signSponsors(next));
  const told = gloryAfterMatch(state, spreadSoloMatch(state, next, match), record);
  // A rede reage ao placar: a pressão do celular entra na causa dele.
  causes.find((c) => c.key === 'VITORIA' || c.key === 'DERROTA')?.rows.push(...rowsBetween(next, told));
  // O que ele combinou fora do servidor se cobra depois da partida, num recibo próprio.
  return lifeAfterMatch(state, withReceipt(state, told, { kind: 'PARTIDA', name: fixture.opponentName, matchId: record.id, ...work, causes, rows: rowsBetween(before, told, true) }), record, KIT);
}

/** O save como estava antes dos momentos-chave, que já mexeram em coach, hype e XP durante o jogo. */
function beforeMoments(state: SoloCareerState, moments: SoloMatchRecord['moments']): SoloCareerState {
  const sum = (of: (m: SoloMatchRecord['moments'][number]) => number) => moments.reduce((s, m) => s + of(m), 0);
  return {
    ...state, coachTrust: pct(state.coachTrust - sum((m) => m.coachTrustDelta)), mediaHype: pct(state.mediaHype - sum((m) => m.hypeDelta)),
    xp: state.xp - sum((m) => m.xp),
  };
}

/** Leva o duelo quem fecha com o rating maior. No empate, quem venceu o mapa. */
const duelOf = ({ nemesis }: SoloCareerState, mine: number, theirs: number, won: boolean): NonNullable<SoloMatchRecord['duel']> =>
  ({ nick: nemesis.nick, rating: theirs, won: mine === theirs ? won : mine > theirs });

/** O frente a frente com o rival de geração na partida 3D. undefined quando ele não estava do outro lado. */
export function getSoloDuel(state: SoloCareerState, match: LiveMatchState, { players } = computeHltvPostMatchSummary(match)): SoloMatchRecord['duel'] {
  const ratingOf = (id: string) => players.find((p) => p.id === id)?.rating;
  const [mine, theirs] = [ratingOf(SOLO_PLAYER_ID), match.solo?.fixture.duel ? ratingOf(state.nemesis.playerId) : undefined];
  return mine === undefined || theirs === undefined ? undefined : duelOf(state, mine, theirs, getUserScore(match) > getOpponentScore(match));
}

/**
 * Fecha a partida 3D: estatísticas, corrida da HLTV, XP, clube, prêmio e notícias. Só com ela encerrada, da semana
 * atual e uma vez.
 */
export function finishSoloMatch(state: SoloCareerState, match: LiveMatchState): SoloCareerState {
  const track = match.solo;
  if (!match.finished || !track || track.absWeek !== soloAbsWeek(state) || hasPlayedSoloWeek(state)) return state;
  const summary = computeHltvPostMatchSummary(match);
  const line = summary.players.find((p) => p.id === track.playerId);
  if (!line) return state;
  const duel = getSoloDuel(state, match, summary);
  return applySoloResult(state, track.fixture, {
    id: match.id, mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match),
    kills: line.kills, deaths: line.deaths, adr: line.adr, kast: line.kast, impact: line.impact, rating: line.rating,
    mvp: summary.mvp.id === track.playerId, moments: track.resolved, playedLive: true,
    ...(duel && { duel }),
  }, match);
}

/** O mapa da partida simulada: o que o veto já decidiu, ou o que o assistente tira dele a partir daqui. null sem partida. */
export function getSoloSimMap(state: SoloCareerState, veto: VetoState = createVetoState('BO1')): MapId | null {
  const sides = getSoloVetoSides(state);
  return sides && finishVeto(veto, sides.us, sides.them).pickedMaps[0];
}

/**
 * Semana virada sem abrir o 3D: a partida é decidida pela força dos dois lados no mapa do veto, a mesma conta da jogada.
 * Sem momentos-chave, sem o extra deles.
 */
export function simulateSoloMatch(state: SoloCareerState, veto?: VetoState): SoloCareerState {
  const fixture = getSoloFixture(state);
  const mapId = getSoloSimMap(state, veto);
  if (!fixture || !mapId) return state;
  const rng = rngFor(state, 'simulada');
  const sides = lineupsOn(state, fixture, mapId);
  const { user, rival } = sides;
  const rivalLevel = mean(rival.map((u) => u.skill));
  const p = winProbability(strengthGap(state, sides));
  const won = rng() < p;
  const loser = clamp(Math.round(11 - Math.abs(p - 0.5) * (won === p > 0.5 ? 10 : 2) - rng() * 5), 2, 11);
  const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  const mine = user.find((u) => u.id === SOLO_PLAYER_ID)!.skill;
  const ratingOf = (skill: number, against: number, winner: boolean) =>
    round(clamp(1 + (skill - against) * 0.012 + (winner ? 0.07 : -0.07) + (rng() + rng() - 1) * 0.3, 0.45, 1.9), 2);
  const rating = ratingOf(mine, rivalLevel, won);
  const rounds = 13 + loser;
  const nemesis = fixture.duel && rival.find((u) => u.id === state.nemesis.playerId);
  return applySoloResult(state, fixture, {
    id: `solo-${state.seed}-${soloAbsWeek(state)}-sim`, mapId, scoreUser: won ? 13 : loser, scoreOpponent: won ? loser : 13,
    kills: Math.round(rounds * 0.68 * rating), deaths: Math.round(rounds * clamp(1.32 - rating * 0.62, 0.35, 0.95)),
    adr: round(76 * rating, 1), kast: round(clamp(50 + rating * 21, 40, 90), 1), impact: round(rating * 1.05 - 0.03 + rng() * 0.1, 2), rating,
    mvp: rating >= 1.35 && won, moments: [], playedLive: false,
    ...(nemesis && { duel: duelOf(state, rating, ratingOf(nemesis.skill, mean(user.map((u) => u.skill)), !won), won) }),
  });
}

// ─── Virada da semana ────────────────────────────────────────────────────────

function simulateCircuit(state: SoloCareerState): SoloCareerState {
  if (getCalendarWeek(state.week).tournaments.some((t) => t.kind === 'PAUSA')) return state;
  const rng = rngFor(state, 'circuito');
  const pairings: SoloPairing[] = [];
  const change = new Map<string, { points: number; result: FormResult }>();
  const queue = state.clubs.filter((c) => c.id !== state.contract?.clubId);
  while (queue.length >= 2) {
    const a = queue.shift()!;
    const [b] = queue.splice(Math.floor(rng() * Math.min(5, queue.length)), 1);
    const aWon = rng() < winProbability(lineupStrength(getClubById(a.id)!) - lineupStrength(getClubById(b.id)!));
    const points = Math.round(VRS_K * (Number(aWon) - vrsExpectation(a.vrsPoints - b.vrsPoints)));
    change.set(a.id, { points, result: aWon ? 'V' : 'D' });
    change.set(b.id, { points: -points, result: aWon ? 'D' : 'V' });
    pairings.push({ aId: a.id, bId: b.id, aWon });
  }
  return spreadSoloCircuit({
    ...state,
    clubs: rankStandings(state.clubs.map((c) => {
      const played = change.get(c.id);
      return played ? { ...c, vrsPoints: Math.max(50, c.vrsPoints + played.points), form: pushForm(c.form, played.result) } : c;
    })),
  }, pairings);
}

/** Rivais da HLTV, campeão da semana e MVP. */
function advanceRace(state: SoloCareerState): SoloCareerState {
  const { tournaments } = getCalendarWeek(state.week);
  const mine = hasPlayedSoloWeek(state) ? state.history[0] : undefined;
  const elite = mine?.clubId && mine.fixture.kind === 'OFICIAL' && mine.fixture.tier === 1 ? mine : null;
  const { majorWeeks, majorRatingSum } = state.seasonStats;
  const week = advanceRivals(state.race, tournaments, state.clubs, elite && {
    playerId: state.player.id, clubId: elite.clubId!, champion: elite.trophy,
    rating: elite.fixture.tournamentKind === 'MAJOR' && majorWeeks ? majorRatingSum / majorWeeks : elite.rating,
  }, rngFor(state, 'hltv'));
  const seen = { ...state, race: week.race };
  const next = mine && isSoloEvp(state, mine, week.mvpId) ? tellEvp(addAward(seen, { kind: 'EVP_EVENTO', label: mine.fixture.tournamentName }), mine) : seen;
  if (!week.event || !week.championId) return next;
  const isMajor = week.event.kind === 'MAJOR';
  if (week.mvpId === state.player.id) {
    return checkMilestones(pushNews(
      tellMvp(applyEffects(
        addAward({ ...next, seasonStats: { ...next.seasonStats, mvps: next.seasonStats.mvps + 1 } }, { kind: isMajor ? 'MVP_MAJOR' : 'MVP_EVENTO', label: week.event.name }),
        { hype: isMajor ? 25 : 12, xp: isMajor ? 600 : 250, followers: audienceGain(state, isMajor ? 40_000 : 8_000, isMajor ? 0.4 : 0.15) },
      ), week.event.name),
      { category: 'Circuito', title: `${state.player.nick} é o MVP: ${week.event.name}`, body: 'O troféu individual vai para a estante. O mundo aprendeu o nome.' },
    ));
  }
  const champion = getClubById(week.championId);
  const mvp = champion?.players.find((p) => p.id === week.mvpId);
  return elite?.trophy ? next : pushNews(next, {
    category: 'Circuito', title: `${champion?.name} vence: ${week.event.name}`, body: mvp ? `${mvp.nick} leva o MVP.` : 'Título coletivo, sem um nome só.',
  });
}

/** Contas do mês: contrato, promoção da base e renovação. */
function closeMonth(state: SoloCareerState): SoloCareerState {
  const { contract } = state;
  if (!contract) return state;
  const club = getSoloClub(state)!;
  const monthsLeft = contract.monthsLeft - 1;
  if (monthsLeft <= 0) {
    return pushNews(
      tellFree({ ...state, contract: null, elo: Math.max(state.elo, 1600), majorSpot: null, majorRun: null, offers: state.offers.filter((o) => o.kind !== 'RENOVACAO') }, club),
      { category: 'Mercado', title: `Fim de contrato com a ${club.name}`, body: 'Livre no mercado. A ladder continua aberta até o telefone tocar.' },
    );
  }
  const next = { ...state, contract: { ...contract, monthsLeft } };
  const renewing = state.offers.some((o) => o.kind === 'RENOVACAO');
  if (monthsLeft > 3 || renewing || state.coachTrust < 35) return next;
  return addOffer(next, buildOffer(next, club.id, Math.max(clubFit(next, club), (state.coachTrust - 35) / 5), 'RENOVACAO'));
}

/** Academia que viu o bastante e confia sobe o jogador para o elenco principal. */
function promoteFromAcademy(state: SoloCareerState): SoloCareerState {
  const { contract } = state;
  const goal = getSoloTrustGoal(state);
  if (!contract || goal?.kind !== 'ELENCO' || goal.maps || state.coachTrust < goal.pct) return state;
  const club = getSoloClub(state)!;
  return checkMilestones(pushNews(
    tellPromotion({
      ...state, coachTrust: START_TRUST.RESERVA + 6,
      contract: { ...contract, rolePromise: 'RESERVA', monthsLeft: Math.max(12, contract.monthsLeft), salaryK: Math.max(0.8, marketSalaryK(getSoloOverall(state.player)) * 0.6) },
    }, club),
    { category: 'Equipe', title: `${state.player.nick} sobe para o elenco principal da ${club.name}`, body: 'Primeiro contrato profissional. O banco é só o começo.' },
  ));
}

const NEMESIS_STEPS: [overall: number, tier: ClubTier][] = [[70, 3], [77, 2], [84, 1]];

/** O rival de geração evolui na média de quem trabalha bem, e assina antes ou depois de você. Perder o duelo trava a semana dele; ganhar embala. */
function advanceNemesis(state: SoloCareerState): SoloCareerState {
  const rng = rngFor(state, 'rival');
  const { nemesis } = state;
  const duel = hasPlayedSoloWeek(state) ? state.history[0]?.duel : undefined;
  const pace = rng() * 0.5 * clamp((95 - nemesis.overall) / 25, 0.15, 1) * (duel?.won ? 0 : 1) + (duel && !duel.won ? 0.5 : 0);
  const overall = Math.min(93, Math.round((nemesis.overall + pace) * 10) / 10);
  const step = NEMESIS_STEPS.find(([level]) => nemesis.overall < level && overall >= level);
  const next = { ...state, nemesis: { ...nemesis, overall } };
  if (!step) return next;
  const options = state.clubs.filter((c) => c.tier === step[1] && c.id !== state.contract?.clubId && (step[1] < 3 || c.region === state.player.region));
  if (!options.length) return next;
  const club = getClubById(pick(rng, options).id)!;
  return pushNews(tellRival({ ...next, nemesis: { ...next.nemesis, clubId: club.id } }, club), {
    category: 'Mercado', title: `${nemesis.nick} assina com a ${club.name}`, body: 'Vocês dividiam a mesma fila da ladder. A comparação vai ser inevitável.',
  });
}

function rollLifeEvent(state: SoloCareerState): SoloCareerState {
  if (state.pendingEvent) return state;
  const rng = rngFor(state, 'dilema');
  if (rng() > 0.38) return state;
  const seen = state.news.map((n) => n.title);
  const options = SOLO_LIFE_EVENTS.filter((e) => (!e.needsClub || state.contract) && state.followers >= (e.minFollowers ?? 0) && !seen.includes(e.title));
  return options.length ? { ...state, pendingEvent: pick(rng, options) } : state;
}

/** Top 20 do ano, aniversário e placar zerado. */
function closeSeason(state: SoloCareerState): SoloCareerState {
  const { user, eligible } = computeHltvRace(state);
  let next = state;
  if (eligible && user.rank <= 20) {
    next = addAward(next, { kind: 'HLTV_TOP20', label: `DRAFT5 Top 20 • #${user.rank}`, rank: user.rank });
    next = applyEffects(next, { hype: 30 - user.rank, xp: 400 + (21 - user.rank) * 40, followers: (21 - user.rank) * 4000 });
    next = pushNews(tellTop20(next, user.rank, user.rating), {
      category: 'Circuito', title: `DRAFT5 Top 20: ${state.player.nick} é o #${user.rank} do mundo`,
      body: `Rating ${decimalText(user.rating)} na temporada ${state.season}.`,
    });
  }
  next = closeSeasonPage(next);
  const player = { ...next.player, age: next.player.age + 1 };
  return checkMilestones({ ...next, player, season: state.season + 1, week: 1, seasonStats: emptySeason(), race: createRace(), majorName: null, majorSpot: null, majorRun: null });
}

/** Corte do ranking: os 32 primeiros recebem o convite do Major, e a lista fica fechada. */
function sendInvite(state: SoloCareerState): SoloCareerState {
  const cycle = getCalendarWeek(state.week).cutFor;
  if (!cycle) return state;
  const clubIds = state.clubs.filter((c) => c.vrsRank <= MAJOR_FIELD).map((c) => c.id);
  const next = { ...state, majorInvites: { cycle, clubIds } };
  const club = getSoloClub(state);
  if (!club || !clubIds.includes(club.id)) return next;
  const going = { ...next, majorSpot: cycle };
  // Quem está na base não viaja: a vaga é do elenco.
  return pushNews(isAmateur(state) ? going : tellMajorSpot(going, club), { category: 'Circuito', title: 'Vaga no Major garantida', body: `O corte do ranking fechou com ${club.name} em #${club.vrsRank}.` });
}

/**
 * Vira a semana: joga por simulação se a partida ficou pendente, roda o circuito e a corrida da HLTV, paga salário e
 * patrocínio, traz propostas e dilemas. Partida ao vivo em andamento trava a virada. `veto` é o que já saiu da mesa.
 */
export function advanceSoloWeek(state: SoloCareerState, veto?: VetoState): SoloCareerState {
  if (state.liveMatch && !state.liveMatch.finished) return state;
  // A partida simulada aqui é notícia da edição seguinte: nesta semana ninguém mais lê o portal.
  let next: SoloCareerState = { ...state, hltv: { ...state.hltv, closedWeek: soloAbsWeek(state) } };
  if (next.liveMatch) next = finishSoloMatch(next, next.liveMatch);
  next = simulateSoloMatch({ ...next, liveMatch: null }, veto);
  // A partida já tem o próprio recibo: o da semana conta o que veio depois dela.
  const played = next;
  next = advanceRace(next);
  next = simulateCircuit(next);
  next = sendInvite(advanceNemesis(next));
  const salary = soloWeekSalary(next);
  const sponsored = sponsorIncome(next);
  next = applyEffects(next, { wealth: salary + sponsored, fatigue: -9, hype: next.mediaHype > 60 ? -3 : next.mediaHype > 20 ? -1 : 0 });
  next = promoteFromAcademy(next);
  next = next.week >= SEASON_WEEKS ? closeSeason(next) : { ...next, week: next.week + 1 };
  next = { ...next, weekActions: [], weekWork: {}, offers: next.offers.filter((o) => o.expiresAbsWeek >= soloAbsWeek(next)) };
  if ((soloAbsWeek(next) - 1) % WEEKS_PER_MONTH === 0) next = closeMonth(next);

  const major = getCalendarWeek(next.week).tournaments.find((t) => t.majorStage === 'CHALLENGERS');
  if (major) {
    // Cada Major tem a sua corrida de MVP.
    const reset = { majorWeeks: 0, majorRatingSum: 0 };
    next = { ...next, majorName: major.name, seasonStats: { ...next.seasonStats, ...reset }, race: next.race.map((r) => ({ ...r, ...reset })) };
  }
  next = rollLifeEvent(scoutOffers(next));
  next = turnSoloLife(next.contract?.clubId === played.contract?.clubId && next.contract?.rolePromise === played.contract?.rolePromise ? next : lifeAfterMove(played, next), KIT);
  next = checkMilestones(advanceSoloWorld(next, state.season, radarFacts(next), getSoloFixture(next)?.opponentId ?? null));
  const notes: SoloReceiptNote[] = [
    ...(salary ? [{ code: 'SALARIO' as const, value: Math.round(salary) }] : []),
    ...(sponsored ? [{ code: 'PATROCINIOS' as const, value: sponsored }] : []),
    ...played.offers.filter((o) => !next.offers.some((n) => n.id === o.id)).map((o) => ({ code: 'VENCEU' as const, name: o.clubName })),
    ...(gearForm(played) && !gearForm(next) ? [{ code: 'EQUIPAMENTO_VENCEU' as const, name: SOLO_BUYS.EQUIPAMENTO.label }] : []),
  ];
  return withReceipt(played, next, { kind: 'SEMANA', notes });
}
