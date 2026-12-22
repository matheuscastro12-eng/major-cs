// Ultimate Team: clube, quinteto, Squad Battles e resultado das partidas online. Ponto de entrada do módulo.
import { makeRng, pick, randomSeed, shuffle } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, MapMeta, PlayerRole } from '../../types.ts';
import type { ProfileMatch } from '../profile.ts';
import { clamp, hashSeed } from '../career.ts';
import { createLiveMatchFromLineups, getOpponentScore, getUserScore } from '../liveMatch.ts';
import { readSave, writeSave } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import { faceitLevel, nearestCommunity, performancesOf, playerLines, runTrainingAttack } from './arena.ts';
import type { ArenaAttackResult, ArenaCredentials, ArenaDefense, ArenaProfile, SwissPlayResult } from './arena.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { averageOverall, computeUtChemistry, squadProblem, UT_CARD_CATALOG } from './cards.ts';
import { addPairGames, computeCsChemistry, UT_COACHES } from './chemistry.ts';
import type { ChemistryContext, CsChemistry } from './chemistry.ts';
import { mergeEvolutions, syncEvolutions } from './evolution.ts';
import type { EvolutionPerformance, UtEvolutions } from './evolution.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { createMarket } from './market.ts';
import type { OnlineClub, OnlineMatchResult } from './protocol.ts';
import { utClubInfo, utLineup } from './pvp.ts';
import { addCards } from './store.ts';
import { createSwissRun, recordSwissRound, SWISS_FRAME, SWISS_PRIZE_COINS, swissTargetElo, swissTrophyLabel } from './swiss.ts';
import type { SwissRun } from './swiss.ts';
import { fireBoostOf, totwBattle, weekOf } from './totw.ts';
import type {
  UtCard, UtDifficulty, UtDivision, UtMatchRecord, UtResult, UtSquad, UtSquadBattle, UtState,
} from './types.ts';

export type * from './types.ts';
export {
  averageOverall, computeUtChemistry, MAX_CHEMISTRY, UT_CARD_CATALOG, UT_RARITIES, utMarketValue,
} from './cards.ts';
export {
  AUCTION_TAX, auctionPriceRange, buyNowAuction, listCardOnAuction, MAX_USER_LISTINGS, minNextBid, placeAuctionBid, tickAuctionMarket,
} from './market.ts';
export { completeSbc, evaluateSbc, getUtPack, openUtPack, packChanceOf, UT_PACK_CATALOG, UT_SBC_CATALOG } from './store.ts';
export { UT_DIVISIONS } from './divisions.ts';
export {
  ARENA_START_ELO, communityOpponents, createArenaMatch, FACEIT_THRESHOLDS, faceitLevel, faceitProgress, nearestCommunity, runArenaMatch,
} from './arena.ts';
export type * from './arena.ts';
export {
  capsuleTierOf, getUtCapsule, HISTORIC_ICONS, openCapsule, REEL_LENGTH, spinCapsule, TRADE_UP_SIZES, tradeUp, tradeUpTarget, UT_CAPSULE_CATALOG,
} from './capsules.ts';
export type * from './capsules.ts';
export { computeCsChemistry, DOUBLE_AWP_PENALTY, languagesOf, MAX_CS_CHEMISTRY, NO_IGL_PENALTY, pairKey, UT_COACHES } from './chemistry.ts';
export type * from './chemistry.ts';
export { EVOLUTION_STAGES, evolutionChallenges, evolutionLevel, MAX_EVOLUTION_LEVEL, startEvolution, syncEvolutions } from './evolution.ts';
export { evolvedTemplateId, isEvolvable } from './cards.ts';
export type * from './evolution.ts';
export { SWISS_FRAME, SWISS_PRIZE_COINS, SWISS_TARGET, swissRecord, swissWindow } from './swiss.ts';
export type * from './swiss.ts';
export { FIRE_BOOST, signTotwPlayer, teamOfTheWeek, totwBattle, totwPrice, weekOf, withFire } from './totw.ts';
export type * from './totw.ts';

export const UT_SAVE_KEY = 'rtm-v3-ut';
export const STARTING_COINS = 85_000;
const START_ELO = 1000;
const HISTORY_LIMIT = 60;

// ─── Save e criação ──────────────────────────────────────────────────────────

export const saveUtState = (state: UtState, storage?: SaveStorage): boolean => writeSave(UT_SAVE_KEY, state, storage);

export function loadUtState(storage?: SaveStorage): UtState | null {
  const saved = readSave<UtState>(UT_SAVE_KEY, (s) => s.version === 1 && Array.isArray(s.clubCards) && !!s.activeSquad && !!s.market, storage);
  return saved && migrateUtState(saved);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Traz um save de qualquer época para o formato atual, sem mexer em moeda, carta ou campanha. Campo que falta ganha o
 * padrão; mecânica nova com registro quebrado some, em vez de derrubar o clube inteiro. Save em dia volta igual.
 */
export function migrateUtState(saved: UtState): UtState {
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
  return s.squadBattles.length ? s : refreshSquadBattles(s);
}

export interface CreateUtInput {
  clubName: string;
  clubTag: string;
  seed?: number;
}

const emptySquad = (): UtSquad => ({ IGL: null, AWP: null, ENTRY: null, LURKER: null, ANCHOR: null });

/** Clube novo: 85 mil moedas, ELO 1000 e dez cartas BASE modestas, duas por função. */
export function createUtState({ clubName, clubTag, seed = randomSeed() }: CreateUtInput): UtState {
  const rng = makeRng(seed);
  const starters = PLAYER_ROLES.flatMap((role) => {
    const modest = UT_CARD_CATALOG.filter((t) => t.rarity === 'BASE' && t.role === role && t.overall >= 70 && t.overall <= 75);
    const home = shuffle(rng, modest.filter((t) => t.nationality === 'BR'));
    return [home[0], shuffle(rng, modest.filter((t) => t !== home[0]))[0]];
  });
  const base: UtState = {
    version: 1, seed, clubName: clubName.trim().slice(0, 24) || 'Meu Clube', clubTag: clubTag.trim().toUpperCase().slice(0, 5) || 'UT',
    utCoins: STARTING_COINS, rivalsPoints: 0, division: 'DIV_10', elo: START_ELO, record: { wins: 0, losses: 0 },
    activeSquad: emptySquad(), clubCards: [], unopenedPacks: { BRONZE: 1 }, completedSbcs: {}, market: createMarket(seed ^ 0x5f3759df),
    squadBattles: [], battleRotation: 0, liveMatch: null, history: [], nextSerial: 1000,
  };
  const { state } = addCards(base, starters, rng, true);
  return refreshSquadBattles(autoBuildSquad(state).state);
}

// ─── Elenco ──────────────────────────────────────────────────────────────────

/** Os titulares, na ordem IGL, AWP, ENTRY, LURKER, ANCHOR. Vaga vazia fica de fora. */
export const getActiveSquad = (state: UtState): UtCard[] =>
  PLAYER_ROLES.flatMap((role) => state.clubCards.filter((c) => c.id === state.activeSquad[role]));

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
  return { state: { ...state, activeSquad: squad }, ok: true, message: `${card.nick} é titular.` };
}

/** O que muda a química do quinteto além das cartas: coach e partidas juntos. */
const chemistryContext = (state: UtState): ChemistryContext => ({ coachId: state.coachId, pairGames: state.pairGames });

/** Química de CS do quinteto atual, com notas, avisos e bônus prontos para a tela. */
export const getSquadChemistry = (state: UtState): CsChemistry => computeCsChemistry(getActiveSquad(state), chemistryContext(state));

export function setCoach(state: UtState, coachId: string | null): UtResult {
  const coach = UT_COACHES.find((c) => c.id === coachId);
  if (coachId !== null && !coach) return fail(state, 'Coach desconhecido.');
  return { state: { ...state, coachId: coach?.id }, ok: true, message: coach ? `${coach.nick} assume a prancheta.` : 'Sem coach.' };
}

/** Força do quinteto em jogo: overall, química de CS e, com a semana informada, as cartas Em Chamas. */
export function squadPower(squad: UtCard[], context: ChemistryContext & { week?: string } = {}): number {
  const { boost } = computeCsChemistry(squad, context);
  return Math.round((squad.reduce((s, c) => s + c.overall + boost + fireBoostOf(c, context.week), 0) / Math.max(1, squad.length)) * 10) / 10;
}

/** Melhor quinteto com uma carta por função: parte dos maiores overalls e troca enquanto a força total subir. */
export function autoBuildSquad(state: UtState): UtResult {
  if (state.liveMatch) return fail(state, 'Termine a partida antes de mexer no quinteto.');
  const options = PLAYER_ROLES.map((role) => state.clubCards.filter((c) => c.role === role).sort((a, b) => b.overall - a.overall).slice(0, 25));
  if (options.some((o) => !o.length)) return fail(state, 'Falta carta para alguma função.');
  const power = (cards: UtCard[]) => squadPower(cards, chemistryContext(state));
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
  return {
    state: { ...state, activeSquad: Object.fromEntries(PLAYER_ROLES.map((r, i) => [r, squad[i].id])) as UtSquad }, ok: true,
    message: `Quinteto de força ${power(squad)}.`,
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

// ─── Divisões ────────────────────────────────────────────────────────────────

/** Pontos de Rivals para entrar em cada divisão, da 10 à Elite. */
export const DIVISION_THRESHOLDS = [0, 80, 180, 300, 440, 600, 780, 980, 1200, 1440, 1700];

export function divisionForPoints(points: number): UtDivision {
  const index = DIVISION_THRESHOLDS.filter((t) => points >= t).length - 1;
  return UT_DIVISIONS[clamp(index, 0, UT_DIVISIONS.length - 1)];
}

/** Derrota nunca derruba de divisão: o piso é a entrada da divisão atual. */
function addRivalsPoints(state: UtState, points: number): UtState {
  const floor = DIVISION_THRESHOLDS[UT_DIVISIONS.indexOf(state.division)];
  const rivalsPoints = Math.max(floor, state.rivalsPoints + points);
  return { ...state, rivalsPoints, division: divisionForPoints(rivalsPoints) };
}

/** Soma moedas, pontos, ELO, campanha e histórico. A mesma partida só conta uma vez. */
function recordMatch(state: UtState, record: UtMatchRecord): UtState {
  const won = record.result === 'V';
  return {
    ...addRivalsPoints(state, record.points), utCoins: state.utCoins + record.coins, elo: Math.max(0, state.elo + record.eloDelta),
    record: { wins: state.record.wins + Number(won), losses: state.record.losses + Number(!won) },
    history: [record, ...state.history].slice(0, HISTORY_LIMIT),
  };
}

// ─── Squad Battles ───────────────────────────────────────────────────────────

const BATTLES: { difficulty: UtDifficulty; gap: number; coins: number; points: number }[] = [
  { difficulty: 'AMADOR', gap: -4, coins: 1_600, points: 5 },
  { difficulty: 'PRO', gap: 0, coins: 2_800, points: 9 },
  { difficulty: 'LENDARIO', gap: 4, coins: 4_600, points: 15 },
  { difficulty: 'ULTIMATE', gap: 8, coins: 7_500, points: 22 },
];

/** Quatro adversários novos, calibrados pelo quinteto atual. */
export function refreshSquadBattles(state: UtState): UtState {
  const rotation = state.battleRotation + 1;
  const rng = makeRng(hashSeed(`${state.seed}-battles-${rotation}`));
  const level = clamp(averageOverall(getActiveSquad(state)) || 73, 70, 94);
  const clubs = shuffle(rng, BOT_CLUBS);
  return {
    ...state, battleRotation: rotation,
    squadBattles: BATTLES.map(({ difficulty, gap, coins, points }, i): UtSquadBattle => {
      const squad = buildBotSquad(clamp(level + gap, 68, 97), rng, `b${rotation}x${i}x`);
      const [clubName, clubTag, primaryColor] = clubs[i];
      return {
        id: `sb-${rotation}-${i}`, difficulty, clubName, clubTag, primaryColor, squad, avgOverall: averageOverall(squad),
        chemistry: computeUtChemistry(squad).total, rewardCoins: coins, rewardPoints: points, result: null,
      };
    }),
  };
}

const battleMatchId = (state: UtState, battleId: string) => `ut-${state.seed}-${battleId}`;

/** Batalha da lista ou o desafio da Seleção da Semana, que não ocupa vaga na lista. */
function findBattle(state: UtState, battleId: string): UtSquadBattle | undefined {
  if (!battleId.startsWith('totw-')) return state.squadBattles.find((b) => b.id === battleId);
  const week = battleId.slice(5);
  return state.totwPaid?.includes(week) ? undefined : totwBattle(week);
}

/** Partida 3D contra um dos quatro elencos. null com o quinteto incompleto ou a batalha já jogada. */
export function createSquadBattleMatch(state: UtState, battleId: string, mapId?: MapId, now = Date.now()): LiveMatchState | null {
  const battle = findBattle(state, battleId);
  const squad = getActiveSquad(state);
  if (!battle || battle.result || squadProblem(squad)) return null;
  const id = battleMatchId(state, battleId);
  const week = weekOf(now);
  return createLiveMatchFromLineups({
    id, mapId: mapId ?? pick(makeRng(hashSeed(id)), MAP_IDS),
    opponent: utClubInfo(battle.id, battle.clubName, battle.clubTag, state.elo, battle.primaryColor),
    stageLabel: `SQUAD BATTLES • ${battle.difficulty}`, user: utLineup(squad, 'u', { ...chemistryContext(state), week }),
    rival: utLineup(battle.squad, 'r', { week }), userMorale: 70, startRound: 1,
  });
}

/** Paga a batalha uma vez. Derrota rende uma parte. Com as quatro jogadas, entram adversários novos. */
export function finishSquadBattle(state: UtState, match: LiveMatchState): UtResult<{ record: UtMatchRecord | null }> {
  const battle = findBattle(state, match.id.slice(battleMatchId(state, '').length));
  if (!battle || battle.result || !match.finished) return { ...fail(state, 'Esta partida não vale recompensa.'), record: null };
  const won = match.winner === 'USER';
  const record: UtMatchRecord = {
    id: match.id, mode: 'SQUAD_BATTLE', opponentName: battle.clubName, mapId: match.mapId, scoreUser: getUserScore(match),
    scoreOpponent: getOpponentScore(match), result: won ? 'V' : 'D',
    coins: won ? battle.rewardCoins : Math.round((battle.rewardCoins * (0.15 + getUserScore(match) * 0.02)) / 10) * 10,
    points: won ? battle.rewardPoints : 1, eloDelta: 0, forfeit: false,
  };
  const played = recordMatch(
    {
      ...state, liveMatch: null, ...(battle.id.startsWith('totw-') ? { totwPaid: [battle.id.slice(5), ...(state.totwPaid ?? [])].slice(0, 12) } : {}),
      squadBattles: state.squadBattles.map((b) => (b.id === battle.id ? { ...b, result: record.result } : b)),
    }, record,
  );
  return {
    state: played.squadBattles.every((b) => b.result) ? refreshSquadBattles(played) : played, ok: true, record,
    message: `${won ? 'Vitória' : 'Derrota'}: ${record.coins.toLocaleString('pt-BR')} moedas e ${record.points} pontos.`,
  };
}

// ─── Online ──────────────────────────────────────────────────────────────────

/** O que o servidor precisa saber do clube, ou null com o quinteto incompleto. */
export function toOnlineClub(state: UtState): OnlineClub | null {
  const squad = getActiveSquad(state);
  return squadProblem(squad) ? null
    : { clubName: state.clubName, clubTag: state.clubTag, elo: state.elo, division: state.division, squad: squad.map((c) => c.id),
      ...(state.coachId ? { coachId: state.coachId } : {}) };
}

/** Entrosamento e Cria da Base depois de uma partida online. Só o servidor soma progresso: sem conta, a carta não evolui. */
function growSquad(state: UtState, performances: EvolutionPerformance[], evolutions: UtEvolutions | null | undefined): UtState {
  const played: UtState = { ...state, pairGames: addPairGames(state.pairGames, performances) };
  return evolutions ? withServerEvolutions(played, evolutions) : played;
}

const withServerEvolutions = (state: UtState, evolutions: UtEvolutions): UtState =>
  syncEvolutions(state, { ...mergeEvolutions(state.evolutions, evolutions), cardIds: state.evolutions?.cardIds ?? {} }).state;

const withArenaElo = (state: UtState, elo: number): UtState => (state.arena ? { ...state, arena: { ...state.arena, elo } } : state);

/** Aplica o resultado que o servidor mandou. A mesma partida só conta uma vez, mesmo que a mensagem se repita. */
export function applyOnlineResult(state: UtState, result: OnlineMatchResult): UtResult {
  if (state.history.some((h) => h.id === result.matchId)) return fail(state, 'Resultado já aplicado.');
  let next = recordMatch(state, {
    id: result.matchId, mode: 'PVP', opponentName: result.opponent.clubName, mapId: result.mapId ?? 'de_mirage',
    scoreUser: result.scoreYou, scoreOpponent: result.scoreOpponent, result: result.won ? 'V' : 'D', coins: result.coins, points: result.points,
    eloDelta: result.eloDelta, forfeit: result.forfeit,
  });
  // Abandono não tem resumo e não faz ninguém evoluir.
  if (result.summary) next = growSquad(next, performancesOf(playerLines(result.summary), result.won), result.account?.evolutions);
  if (result.account) next = withArenaElo(next, result.account.elo);
  return {
    state: next, ok: true,
    message: `${result.won ? 'Vitória' : 'Derrota'} no Rivals: ELO ${next.elo} (${result.eloDelta > 0 ? '+' : ''}${result.eloDelta}).`,
  };
}

// ─── Arena ───────────────────────────────────────────────────────────────────

/** Liga o save à conta e traz a Cria da Base dela. Conta nova começa a contar as defesas do zero. */
export function linkArena(state: UtState, credentials: ArenaCredentials, profile: ArenaProfile): UtState {
  const same = state.arena?.credentials.playerId === credentials.playerId;
  return withServerEvolutions({ ...state, arena: { credentials, elo: profile.elo, defenseSeq: same ? state.arena!.defenseSeq : 0 } }, profile.evolutions);
}

/** Treino contra um clube da casa, sem servidor. meta é o do mapa que será jogado. Aplique com applyArenaAttack. */
export function trainOffline(state: UtState, opponentId: string, meta: MapMeta, seed = randomSeed(), now = Date.now()): ArenaAttackResult | null {
  const club = toOnlineClub(state);
  return club && runTrainingAttack({ ...club, ...chemistryContext(state) }, opponentId, meta, seed, weekOf(now));
}

function applyAttack(state: UtState, result: ArenaAttackResult, mode: 'ARENA' | 'SUICO'): UtState {
  const next = recordMatch(state, {
    id: result.matchId, mode, opponentName: result.opponent.clubName, mapId: result.mapId, scoreUser: result.scoreYou,
    scoreOpponent: result.scoreOpponent, result: result.won ? 'V' : 'D', coins: result.coins, points: result.points,
    // O ELO da Arena é da conta. O do Rivals não muda aqui.
    eloDelta: 0, forfeit: false,
  });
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
  const next: UtState = { ...state, swiss: run };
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
  const old = state.practiceSwiss;
  const run = old?.status === 'ATIVO' ? old : createSwissRun('treino');
  const [opponent] = nearestCommunity(swissTargetElo(state.arena?.elo ?? state.elo, run), 1, (id) => run.rounds.some((r) => r.opponentId === id));
  const result = opponent ? trainOffline(state, opponent.id, meta, seed, now) : null;
  if (!result) return { ...fail(state, 'Complete o quinteto, com um jogador por função.'), result: null };
  const next = recordSwissRound(run, {
    matchId: result.matchId, opponentId: opponent.id, opponentName: opponent.clubName, won: result.won, scoreYou: result.scoreYou, scoreOpponent: result.scoreOpponent,
  });
  const line = `${result.won ? 'Vitória' : 'Derrota'} por ${result.scoreYou} a ${result.scoreOpponent} contra ${opponent.clubName}. Campanha ${next.wins}-${next.losses}.`;
  return { state: { ...applyAttack(state, result, 'SUICO'), practiceSwiss: next }, ok: true, message: line, result };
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
