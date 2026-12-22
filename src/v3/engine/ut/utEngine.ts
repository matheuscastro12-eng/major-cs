// Ultimate Team: clube, quinteto, Squad Battles e resultado das partidas online. Ponto de entrada do módulo.
import { makeRng, pick, randomSeed, shuffle } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, PlayerRole } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { createLiveMatchFromLineups, getOpponentScore, getUserScore } from '../liveMatch.ts';
import { readSave, writeSave } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import { averageOverall, computeUtChemistry, createUtCard, squadProblem, UT_CARD_CATALOG } from './cards.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { createMarket } from './market.ts';
import type { OnlineClub, OnlineMatchResult } from './protocol.ts';
import { utClubInfo, utLineup } from './pvp.ts';
import { addCards } from './store.ts';
import type {
  UtCard, UtCardTemplate, UtDifficulty, UtDivision, UtMatchRecord, UtResult, UtSquad, UtSquadBattle, UtState,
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

export const UT_SAVE_KEY = 'rtm-v3-ut';
export const STARTING_COINS = 85_000;
const START_ELO = 1000;
const HISTORY_LIMIT = 60;

// ─── Save e criação ──────────────────────────────────────────────────────────

export const saveUtState = (state: UtState, storage?: SaveStorage): boolean => writeSave(UT_SAVE_KEY, state, storage);

export const loadUtState = (storage?: SaveStorage): UtState | null =>
  readSave<UtState>(UT_SAVE_KEY, (s) => s.version === 1 && Array.isArray(s.clubCards) && !!s.activeSquad && !!s.market, storage);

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

/** Força do quinteto em jogo: overall mais o bônus de química. */
export function squadPower(squad: UtCard[]): number {
  const { attributeBoost } = computeUtChemistry(squad);
  return Math.round((squad.reduce((s, c) => s + c.overall + attributeBoost[c.id], 0) / Math.max(1, squad.length)) * 10) / 10;
}

/** Melhor quinteto com uma carta por função: parte dos maiores overalls e troca enquanto a força total subir. */
export function autoBuildSquad(state: UtState): UtResult {
  if (state.liveMatch) return fail(state, 'Termine a partida antes de mexer no quinteto.');
  const options = PLAYER_ROLES.map((role) => state.clubCards.filter((c) => c.role === role).sort((a, b) => b.overall - a.overall).slice(0, 25));
  if (options.some((o) => !o.length)) return fail(state, 'Falta carta para alguma função.');
  let squad = options.map((o) => o[0]);
  for (let improved = true; improved;) {
    improved = false;
    for (const [slot, candidates] of options.entries()) {
      for (const card of candidates) {
        const trial = squad.map((c, i) => (i === slot ? card : c));
        if (!squadProblem(trial) && (squadProblem(squad) || squadPower(trial) > squadPower(squad))) {
          squad = trial;
          improved = true;
        }
      }
    }
  }
  if (squadProblem(squad)) return fail(state, squadProblem(squad)!);
  return {
    state: { ...state, activeSquad: Object.fromEntries(PLAYER_ROLES.map((r, i) => [r, squad[i].id])) as UtSquad }, ok: true,
    message: `Quinteto de força ${squadPower(squad)}.`,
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
const BOT_CLUBS: [name: string, tag: string, color: string][] = [
  ['Lan do Tião', 'TIAO', '#E0A030'], ['Fumaça & Fé', 'FUMO', '#7FA6C9'], ['Rush B Futebol Clube', 'RUSH', '#D7263D'], ['Os Ecônomos', 'ECO', '#2BB673'],
  ['Kebab Five', 'KBB', '#C9713A'], ['Clube do Bolinha', 'BOLA', '#7A3FF2'], ['Meia-Noite CT', 'MNCT', '#3D7FD9'], ['Sem Kit', 'NOKIT', '#F5C518'],
  ['Vodka Juniors', 'VDK', '#8FA3B8'], ['Pixel Perfeito', 'PXL', '#2BD4C4'], ['Smoke Criminal', 'SMK', '#8D949C'], ['Banana Republic', 'BNN', '#E8C15A'],
];

/** Quinteto perto do nível pedido, puxando para compatriotas e colegas de clube para ter química de gente. */
function buildBotSquad(target: number, rng: Rng, copy: string): UtCard[] {
  const theme = pick(rng, UT_CARD_CATALOG.filter((t) => Math.abs(t.overall - target) <= 3 || t.overall >= 93));
  const squad: UtCardTemplate[] = [];
  for (const role of PLAYER_ROLES) {
    const cost = (t: UtCardTemplate) => Math.abs(t.overall - target) * 1.5 + rng() * 3
      - (t.nationality === theme.nationality ? 4 : 0) - (squad.some((s) => s.realClubId === t.realClubId) ? 3 : 0);
    const [best] = UT_CARD_CATALOG
      .filter((t) => t.role === role && !squad.some((s) => s.playerId === t.playerId))
      .map((t) => ({ t, cost: cost(t) })).sort((a, b) => a.cost - b.cost);
    squad.push(best.t);
  }
  return squad.map((t, i) => createUtCard(t, 1 + Math.floor(rng() * 200), `${copy}${i}`));
}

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

/** Partida 3D contra um dos quatro elencos. null com o quinteto incompleto ou a batalha já jogada. */
export function createSquadBattleMatch(state: UtState, battleId: string, mapId?: MapId): LiveMatchState | null {
  const battle = state.squadBattles.find((b) => b.id === battleId);
  const squad = getActiveSquad(state);
  if (!battle || battle.result || squadProblem(squad)) return null;
  const id = battleMatchId(state, battleId);
  return createLiveMatchFromLineups({
    id, mapId: mapId ?? pick(makeRng(hashSeed(id)), MAP_IDS),
    opponent: utClubInfo(battle.id, battle.clubName, battle.clubTag, state.elo, battle.primaryColor),
    stageLabel: `SQUAD BATTLES • ${battle.difficulty}`, user: utLineup(squad, 'u'), rival: utLineup(battle.squad, 'r'), userMorale: 70, startRound: 1,
  });
}

/** Paga a batalha uma vez. Derrota rende uma parte. Com as quatro jogadas, entram adversários novos. */
export function finishSquadBattle(state: UtState, match: LiveMatchState): UtResult<{ record: UtMatchRecord | null }> {
  const battle = state.squadBattles.find((b) => battleMatchId(state, b.id) === match.id);
  if (!battle || battle.result || !match.finished) return { ...fail(state, 'Esta partida não vale recompensa.'), record: null };
  const won = match.winner === 'USER';
  const record: UtMatchRecord = {
    id: match.id, mode: 'SQUAD_BATTLE', opponentName: battle.clubName, mapId: match.mapId, scoreUser: getUserScore(match),
    scoreOpponent: getOpponentScore(match), result: won ? 'V' : 'D',
    coins: won ? battle.rewardCoins : Math.round((battle.rewardCoins * (0.15 + getUserScore(match) * 0.02)) / 10) * 10,
    points: won ? battle.rewardPoints : 1, eloDelta: 0, forfeit: false,
  };
  const played = recordMatch(
    { ...state, liveMatch: null, squadBattles: state.squadBattles.map((b) => (b.id === battle.id ? { ...b, result: record.result } : b)) }, record,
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
    : { clubName: state.clubName, clubTag: state.clubTag, elo: state.elo, division: state.division, squad: squad.map((c) => c.id) };
}

/** Aplica o resultado que o servidor mandou. A mesma partida só conta uma vez, mesmo que a mensagem se repita. */
export function applyOnlineResult(state: UtState, result: OnlineMatchResult): UtResult {
  if (state.history.some((h) => h.id === result.matchId)) return fail(state, 'Resultado já aplicado.');
  const next = recordMatch(state, {
    id: result.matchId, mode: 'PVP', opponentName: result.opponent.clubName, mapId: result.mapId ?? 'de_mirage',
    scoreUser: result.scoreYou, scoreOpponent: result.scoreOpponent, result: result.won ? 'V' : 'D', coins: result.coins, points: result.points,
    eloDelta: result.eloDelta, forfeit: result.forfeit,
  });
  return {
    state: next, ok: true,
    message: `${result.won ? 'Vitória' : 'Derrota'} no Rivals: ELO ${next.elo} (${result.eloDelta > 0 ? '+' : ''}${result.eloDelta}).`,
  };
}
