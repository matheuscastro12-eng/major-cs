// Arena Assíncrona: você ataca o quinteto salvo de outro clube e o seu defende enquanto você está fora. O servidor
// simula cada ataque com a mesma engine do PvP; as contas daqui são as mesmas nos dois lados.
import { makeRng } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { computeHltvPostMatchSummary, createLiveMatchFromLineups, getOpponentScore, getUserScore, tickLiveMatch } from '../liveMatch.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { averageOverall, cardFromId, squadProblem } from './cards.ts';
import { computeCsChemistry } from './chemistry.ts';
import type { ChemistryContext } from './chemistry.ts';
import { advanceEvolutions } from './evolution.ts';
import type { EvolutionPerformance, UtEvolutions } from './evolution.ts';
import { eloDelta, utClubInfo, utLineup, utTeamwork } from './pvp.ts';
import type { SwissRun, SwissWindow } from './swiss.ts';
import type { UtCard } from './types.ts';

// ─── Nível Faceit ────────────────────────────────────────────────────────────

export const ARENA_START_ELO = 1000;
export const ARENA_MIN_ELO = 100;
/** ELO de entrada nos níveis 1 a 10, como na Faceit. */
export const FACEIT_THRESHOLDS = [100, 501, 751, 901, 1051, 1201, 1351, 1531, 1751, 2001];

/** 1..10. */
export const faceitLevel = (elo: number) => Math.max(1, FACEIT_THRESHOLDS.filter((t) => elo >= t).length);

/** Nível, faixa e quanto falta para subir. No 10, ceiling e toNext são null. */
export function faceitProgress(elo: number): { level: number; floor: number; ceiling: number | null; toNext: number | null } {
  const level = faceitLevel(elo);
  const next = FACEIT_THRESHOLDS[level] ?? null;
  return { level, floor: FACEIT_THRESHOLDS[level - 1], ceiling: next && next - 1, toNext: next && next - elo };
}

/** Quem ataca joga o ELO inteiro; quem defende dormindo, metade. */
export function arenaElo(attacker: number, defender: number, attackerWon: boolean): { attacker: number; defender: number } {
  const delta = eloDelta(attacker, defender, attackerWon);
  return { attacker: Math.max(ARENA_MIN_ELO, attacker + delta), defender: Math.max(ARENA_MIN_ELO, defender - Math.trunc(delta / 2)) };
}

export const attackCoins = (won: boolean, scoreYou: number) => (won ? 2_200 : 500 + scoreYou * 50);
/** Pontos de Rivals. Menos que no PvP ao vivo. */
export const attackPoints = (won: boolean) => (won ? 12 : -4);
/** A defesa rende sozinha, então rende pouco. */
export const defenseCoins = (held: boolean) => (held ? 700 : 100);

// ─── Contrato com o servidor ─────────────────────────────────────────────────

/** O segredo só aparece no cadastro. Quem o tem joga pela conta. */
export interface ArenaCredentials {
  playerId: string;
  secret: string;
}

export interface ArenaOpponent {
  id: string;
  clubName: string;
  clubTag: string;
  elo: number;
  level: number;
  avgOverall: number;
  csChemistry: number;
  /** Ids das cartas, para cardFromId. */
  squad: string[];
  /** Clube da casa, que completa a lista quando faltam jogadores. */
  isCommunity: boolean;
  frame: string | null;
}

export interface ArenaProfile {
  id: string;
  clubName: string;
  clubTag: string;
  elo: number;
  level: number;
  squad: string[];
  attacks: { wins: number; losses: number };
  defenses: { wins: number; losses: number };
  /** Partidas ao vivo da fila que valeram ELO. */
  rivals: { wins: number; losses: number };
  frame: string | null;
  evolutions: UtEvolutions;
  /** Número da última defesa registrada. */
  defenseSeq: number;
}

export interface ArenaSide extends ChemistryContext {
  clubName: string;
  clubTag: string;
  elo: number;
  squad: string[];
}

/** Tudo o que define a partida. O mesmo setup dá sempre o mesmo jogo, então serve de replay. */
export interface ArenaSetup {
  matchId: string;
  mapId: MapId;
  seed: number;
  /** Semana das cartas Em Chamas. */
  week: string | null;
  attacker: ArenaSide;
  defender: ArenaSide;
}

export interface ArenaPlayerLine {
  cardId: string;
  nick: string;
  kills: number;
  deaths: number;
  assists: number;
  rating: number;
  clutches: number;
  /** Ausentes em servidor antigo. */
  openingKills?: number;
  headshots?: number;
  flashAssists?: number;
  awpKills?: number;
}

export interface ArenaAttackResult {
  matchId: string;
  won: boolean;
  mapId: MapId;
  scoreYou: number;
  scoreOpponent: number;
  opponent: ArenaOpponent;
  /** Já com os limites aplicados: elo é o ELO novo. */
  eloDelta: number;
  elo: number;
  level: number;
  coins: number;
  points: number;
  /** Seus cinco jogadores. */
  players: ArenaPlayerLine[];
  /** false no treino offline: não mexe em ELO nem em evolução. */
  ranked: boolean;
  /** Do servidor, já com esta partida. */
  evolutions: UtEvolutions | null;
  replay: ArenaSetup;
}

/** Alguém atacou o seu quinteto. */
export interface ArenaDefense {
  /** Cresce a cada defesa da conta. */
  seq: number;
  matchId: string;
  at: number;
  attackerId: string;
  attackerName: string;
  attackerTag: string;
  attackerElo: number;
  mapId: MapId;
  /** Sua defesa segurou. */
  held: boolean;
  scoreYou: number;
  scoreOpponent: number;
  eloDelta: number;
  coins: number;
}

export interface ArenaRankingRow {
  position: number;
  id: string;
  clubName: string;
  clubTag: string;
  elo: number;
  level: number;
  wins: number;
  losses: number;
  frame: string | null;
}

export interface ArenaRanking {
  /** Os primeiros colocados. */
  rows: ArenaRankingRow[];
  /** Sua linha, mesmo fora do topo. null para quem ainda não jogou valendo ELO. */
  you: ArenaRankingRow | null;
}

export interface SwissState {
  window: SwissWindow;
  /** null para quem ainda não jogou neste fim de semana. */
  run: SwissRun | null;
}

export interface SwissPlayResult extends ArenaAttackResult {
  run: SwissRun;
}

export type ArenaErrorCode =
  | 'BAD_MESSAGE' | 'BAD_SQUAD' | 'BAD_ACCOUNT' | 'NOT_FOUND' | 'NOT_ALLOWED' | 'COOLDOWN' | 'RATE_LIMIT' | 'BUSY' | 'SERVER_FULL' | 'SWISS_CLOSED'
  | 'SWISS_OVER' | 'SERVER_ERROR';

// ─── Partida ─────────────────────────────────────────────────────────────────

/** Passo fixo: com outro passo o sorteio anda diferente e o replay não bate. */
export const ARENA_STEP_SEC = 2;

const cardsOf = (side: ArenaSide): UtCard[] => side.squad.map((id) => {
  const card = cardFromId(id);
  if (!card) throw new Error(`carta desconhecida: ${id}`);
  return card;
});

export function createArenaMatch(setup: ArenaSetup): LiveMatchState {
  const { attacker, defender, week } = setup;
  const [mine, theirs] = [cardsOf(attacker), cardsOf(defender)];
  return createLiveMatchFromLineups({
    id: setup.matchId, mapId: setup.mapId, seed: setup.seed, stageLabel: 'ARENA ASSÍNCRONA', userMorale: 70, startRound: 1,
    opponent: utClubInfo('ut-b', defender.clubName, defender.clubTag, defender.elo),
    user: utLineup(mine, 'a', { ...attacker, week }), rival: utLineup(theirs, 'b', { ...defender, week }),
    ...utTeamwork(setup.mapId, mine, theirs, attacker, defender),
  });
}

export const stepArenaMatch = (match: LiveMatchState, meta: MapMeta) => tickLiveMatch(match, ARENA_STEP_SEC, meta);

export function runArenaMatch(setup: ArenaSetup, meta: MapMeta): LiveMatchState {
  let match = createArenaMatch(setup);
  while (!match.finished) match = stepArenaMatch(match, meta);
  return match;
}

/** Linhas de quem está no lado USER, com o id da carta sem o prefixo da partida. */
export function playerLines(summary: Pick<ReturnType<typeof computeHltvPostMatchSummary>, 'players'>): ArenaPlayerLine[] {
  return summary.players.filter((p) => p.team === 'USER').map((p) => ({
    cardId: p.id.slice(2), nick: p.nick, kills: p.kills, deaths: p.deaths, assists: p.assists, rating: p.rating, clutches: p.clutchesWon,
    openingKills: p.openingKills, headshots: p.headshots, flashAssists: p.flashAssists, awpKills: p.awpKills,
  }));
}

export const matchLines = (match: LiveMatchState) => playerLines(computeHltvPostMatchSummary(match));

export const performancesOf = (lines: ArenaPlayerLine[], won: boolean): EvolutionPerformance[] => lines.flatMap((l) => {
  const card = cardFromId(l.cardId);
  return card ? [{ playerId: card.playerId, won, kills: l.kills, clutches: l.clutches, rating: l.rating }] : [];
});

/** ELO dos dois no momento em que a partida acaba, e a Cria da Base de quem atacou. */
export interface RankedContext {
  elo: number;
  defenderElo: number;
  evolutions: UtEvolutions;
}

/** Fecha as contas de um ataque. Sem ranked é treino: não paga moeda, ponto nem ELO, senão viraria máquina de moedas. */
export function buildAttackResult(setup: ArenaSetup, match: LiveMatchState, opponent: ArenaOpponent, ranked: RankedContext | null): ArenaAttackResult {
  const won = match.winner === 'USER';
  const players = matchLines(match);
  const scoreYou = getUserScore(match);
  const before = ranked?.elo ?? setup.attacker.elo;
  const elo = ranked ? arenaElo(before, ranked.defenderElo, won).attacker : before;
  return {
    matchId: setup.matchId, won, mapId: setup.mapId, scoreYou, scoreOpponent: getOpponentScore(match), opponent,
    eloDelta: elo - before, elo, level: faceitLevel(elo), coins: ranked ? attackCoins(won, scoreYou) : 0, points: ranked ? attackPoints(won) : 0,
    players, ranked: !!ranked, evolutions: ranked && advanceEvolutions(ranked.evolutions, performancesOf(players, won)), replay: setup,
  };
}

/** Treino offline contra um clube da casa. null quando o elenco não vale ou o adversário não existe. */
export function runTrainingAttack(attacker: ArenaSide, opponentId: string, meta: MapMeta, seed: number, week: string | null): ArenaAttackResult | null {
  const opponent = communityOpponents().find((c) => c.id === opponentId);
  const cards = attacker.squad.map(cardFromId);
  if (!opponent || cards.some((c) => !c) || squadProblem(cards as UtCard[])) return null;
  const { clubName, clubTag, elo, squad } = opponent;
  const setup: ArenaSetup = { matchId: `treino-${seed}`, mapId: meta.map as MapId, seed, week, attacker, defender: { clubName, clubTag, elo, squad } };
  return buildAttackResult(setup, runArenaMatch(setup, meta), opponent, null);
}

// ─── Comunidade ──────────────────────────────────────────────────────────────

const COMMUNITY_ELOS = [450, 650, 800, 900, 950, 1000, 1050, 1120, 1200, 1300, 1400, 1550, 1700, 1850, 2000, 2200];

export function toArenaOpponent(id: string, side: ArenaSide, frame: string | null = null, isCommunity = false): ArenaOpponent {
  const cards = cardsOf(side);
  return {
    id, clubName: side.clubName, clubTag: side.clubTag, elo: side.elo, level: faceitLevel(side.elo), avgOverall: averageOverall(cards),
    csChemistry: computeCsChemistry(cards, side).total, squad: side.squad, isCommunity, frame,
  };
}

let community: ArenaOpponent[] | null = null;

/** Clubes da casa, de ELO fixo. São sempre os mesmos, no servidor e offline. */
export function communityOpponents(): ArenaOpponent[] {
  community ??= COMMUNITY_ELOS.map((elo, i) => {
    const [name, clubTag] = BOT_CLUBS[i % BOT_CLUBS.length];
    const squad = buildBotSquad(clamp(69 + (elo - 450) / 75, 69, 92), makeRng(hashSeed(`comunidade-${i}`)), `c${i}x`);
    return toArenaOpponent(`casa-${i}`, { clubName: i < BOT_CLUBS.length ? name : `${name} II`, clubTag, elo, squad: squad.map((c) => c.id) }, null, true);
  });
  return community;
}

export const nearestCommunity = (elo: number, count: number, except: (id: string) => boolean = () => false): ArenaOpponent[] =>
  communityOpponents().filter((c) => !except(c.id)).sort((a, b) => Math.abs(a.elo - elo) - Math.abs(b.elo - elo)).slice(0, count);

/** Entre os mais próximos em ELO, alguns sorteados, para a lista não ser sempre a mesma. */
export function sampleNear<T extends { elo: number }>(list: T[], elo: number, count: number, rng: Rng): T[] {
  const near = [...list].sort((a, b) => Math.abs(a.elo - elo) - Math.abs(b.elo - elo)).slice(0, count * 3);
  while (near.length > count) near.splice(Math.floor(rng() * near.length), 1);
  return near;
}
