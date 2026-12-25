// Mesas da Arena: aposta em moedas do jogo contra um clube da casa sorteado, com veto de mapas. Não envolve servidor nem
// ELO. Quem escolhe o adversário é a mesa, calibrado pelo quinteto, e a casa retém uma parte do pote.
import { makeRng, shuffle } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { ARENA_START_ELO, communityOpponents, faceitLevel, playerLines } from './arena.ts';
import type { ArenaPlayerLine, ArenaRankingRow } from './arena.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { averageOverall, squadProblem } from './cards.ts';
import { computeLineupChemistry } from './chemistry.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { computeHltvPostMatchSummary } from '../liveMatch.ts';
import { buildUtMatch, refuseMatch, runUtMatch, settleUtMatch } from './matchFlow.ts';
import type { UtMatchResult, UtRival } from './matchFlow.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { seasonOf } from './seasonPass.ts';
import type { UtCard, UtMatchRecord, UtResult, UtState } from './types.ts';

export type ArenaTableId = 'MESA' | 'HIGH_STAKES';

export interface ArenaTable {
  id: ArenaTableId;
  name: string;
  description: string;
  stake: number;
  /** O que a vitória devolve, já com a aposta. Menos que o dobro: a diferença fica com a casa. */
  payout: number;
  /** Overall do adversário em relação ao seu. */
  gap: number;
}

export const ARENA_TABLES: ArenaTable[] = [
  { id: 'MESA', name: 'Mesa 2.500', description: 'Adversário do seu nível.', stake: 2_500, payout: 4_500, gap: 1 },
  { id: 'HIGH_STAKES', name: 'High Stakes 10.000', description: 'Adversário acima do seu nível e pote maior.', stake: 10_000, payout: 18_500, gap: 3 },
];

export interface ArenaTablesState {
  seasonId: string;
  wins: number;
  losses: number;
  streak: number;
  bestStreak: number;
  /** Ganhos menos apostas perdidas. */
  net: number;
  claimed: number[];
}

/** Vitórias em mesa na temporada. */
export const ARENA_TABLE_REWARDS: { wins: number; reward: UtReward }[] = [
  { wins: 5, reward: { packs: { BRONZE: 1 }, evoTickets: 1 } }, { wins: 15, reward: { packs: { OURO_RMR: 1 }, evoTickets: 1 } }, { wins: 30, reward: { packs: { MAJOR_FOIL: 1 }, draw: 'TOTW' } },
];

export function getArenaTables(state: UtState, now = Date.now()): ArenaTablesState {
  const seasonId = seasonOf(now);
  return state.arenaTables?.seasonId === seasonId ? state.arenaTables : { seasonId, wins: 0, losses: 0, streak: 0, bestStreak: 0, net: 0, claimed: [] };
}

// ─── Veto ────────────────────────────────────────────────────────────────────

export interface ArenaVeto {
  bans: { mapId: MapId; by: 'VOCE' | 'CASA' }[];
  available: MapId[];
  /** Definido quando sobra um. */
  mapId: MapId | null;
}

/** BO1: vocês alternam banimentos, você primeiro, e joga-se o que sobrar. A casa tira sempre o seu mapa mais treinado. */
export function arenaVeto(state: UtState, userBans: MapId[]): ArenaVeto {
  const strength = new Map(computeLineupChemistry(getActiveSquad(state), chemistryContext(state)).sharedMaps.map((m) => [m.mapId, m.players]));
  const bans: ArenaVeto['bans'] = [];
  let available: MapId[] = [...MAP_IDS];
  const ban = (mapId: MapId, by: 'VOCE' | 'CASA') => {
    bans.push({ mapId, by });
    available = available.filter((m) => m !== mapId);
  };
  for (const mapId of userBans) {
    if (available.length === 1 || !available.includes(mapId)) continue;
    ban(mapId, 'VOCE');
    if (available.length > 1) ban(available.reduce((a, b) => ((strength.get(b) ?? 0) > (strength.get(a) ?? 0) ? b : a)), 'CASA');
  }
  return { bans, available, mapId: available.length === 1 ? available[0] : null };
}

// ─── Partida ─────────────────────────────────────────────────────────────────

const gameNumber = (t: ArenaTablesState) => t.wins + t.losses + 1;

/** O adversário já está sentado: não muda até a partida acontecer. */
export function arenaTableRival(state: UtState, tableId: ArenaTableId, now = Date.now()): UtRival & { avgOverall: number } {
  const table = ARENA_TABLES.find((t) => t.id === tableId)!;
  const season = getArenaTables(state, now);
  const rng = makeRng(hashSeed(`${state.seed}-mesa-${tableId}-${season.seasonId}-${gameNumber(season)}`));
  const [name, tag, color] = shuffle(rng, BOT_CLUBS)[0];
  const level = clamp((averageOverall(getActiveSquad(state)) || 73) + table.gap, 68, 97);
  const squad = buildBotSquad(level, rng, `mesa${tableId}`);
  return { id: `mesa-${tableId}`, name, tag, color, squad, level, avgOverall: averageOverall(squad) };
}

export type ArenaTableResult = UtResult<{ record: UtMatchRecord | null; players: ArenaPlayerLine[] }>;

const matchPrefix = (state: UtState, tableId: ArenaTableId) => `mesa-${state.seed}-${tableId}-`;

/** A partida da mesa, no mapa que sobrou no veto, ou o motivo de não dar para apostar. */
function seatedMatch(state: UtState, tableId: ArenaTableId, userBans: MapId[], now: number): { table: ArenaTable; match: LiveMatchState } | string {
  const table = ARENA_TABLES.find((t) => t.id === tableId);
  if (!table) return 'Mesa desconhecida.';
  if (state.liveMatch) return 'Termine a partida em andamento antes.';
  const squad = getActiveSquad(state);
  if (squadProblem(squad)) return 'Complete o quinteto, com um jogador por função.';
  if (state.utCoins < table.stake) return `Faltam ${(table.stake - state.utCoins).toLocaleString('pt-BR')} moedas para a aposta.`;
  const { mapId } = arenaVeto(state, userBans);
  if (!mapId) return 'Termine o veto antes de apostar.';
  const season = getArenaTables(state, now);
  return {
    table, match: buildUtMatch({
      id: `${matchPrefix(state, tableId)}${season.seasonId}-${gameNumber(season)}`, mapId, stageLabel: `ARENA • ${table.name.toUpperCase()}`, squad,
      context: chemistryContext(state), rival: arenaTableRival(state, tableId, now), elo: state.elo, now,
    })!,
  };
}

function settleTable(state: UtState, table: ArenaTable, played: LiveMatchState, now: number): UtMatchResult & { record: UtMatchRecord } {
  const season = getArenaTables(state, now);
  const won = played.winner === 'USER';
  const coins = won ? table.payout - table.stake : -table.stake;
  // A mesa vale moeda, não divisão: zero ponto de Rivals.
  const settled = settleUtMatch(state, played, 'ARENA', { coins, points: 0 }, now);
  const streak = won ? season.streak + 1 : 0;
  return {
    ...settled,
    message: `${won ? 'Vitória' : 'Derrota'} na ${table.name}, ${settled.record.scoreUser} a ${settled.record.scoreOpponent}: ${coins > 0 ? '+' : ''}${coins.toLocaleString('pt-BR')} moedas.`,
    state: {
      ...settled.state, arenaTables: {
        ...season, wins: season.wins + Number(won), losses: season.losses + Number(!won), streak, bestStreak: Math.max(season.bestStreak, streak), net: season.net + coins,
      },
    },
  };
}

/** Joga até o fim e acerta a aposta. meta é o do mapa que sobrou no veto. */
export function playArenaTable(state: UtState, tableId: ArenaTableId, userBans: MapId[], meta: MapMeta, now = Date.now()): ArenaTableResult {
  const refuse = (message: string): ArenaTableResult => ({ state, ok: false, message, record: null, players: [] });
  const seat = seatedMatch(state, tableId, userBans, now);
  if (typeof seat === 'string') return refuse(seat);
  if (meta.map !== seat.match.mapId) return refuse(`Esta mesa é em ${seat.match.mapId}.`);
  const played = runUtMatch(seat.match, meta);
  return { ...settleTable(state, seat.table, played, now), players: playerLines(computeHltvPostMatchSummary(played)) };
}

/** Senta à mesa para jogar no 3D. A aposta sai do caixa agora: com a partida aberta, ela não pode ser gasta em outra coisa. */
export function openArenaTable(state: UtState, tableId: ArenaTableId, userBans: MapId[], now = Date.now()): UtResult {
  const seat = seatedMatch(state, tableId, userBans, now);
  if (typeof seat === 'string') return { state, ok: false, message: seat };
  return { state: { ...state, utCoins: state.utCoins - seat.table.stake, liveMatch: seat.match }, ok: true, message: '' };
}

export function finishArenaTable(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  const table = ARENA_TABLES.find((t) => match.id.startsWith(matchPrefix(state, t.id)));
  if (!table || !match.finished) return refuseMatch(state, 'Esta partida não é de uma mesa.');
  return settleTable({ ...state, utCoins: state.utCoins + table.stake }, table, match, now);
}

export function claimArenaTableReward(state: UtState, wins: number, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const refuse = (message: string) => ({ state, ok: false, message, cards: [] });
  const season = getArenaTables(state, now);
  const tier = ARENA_TABLE_REWARDS.find((r) => r.wins === wins);
  if (!tier) return refuse('Marco desconhecido.');
  if (season.claimed.includes(wins)) return refuse('Marco já resgatado.');
  const short = wins - season.wins;
  if (short > 0) return refuse(short === 1 ? 'Falta 1 vitória em mesa.' : `Faltam ${short} vitórias em mesa.`);
  const granted = grantReward({ ...state, arenaTables: { ...season, claimed: [...season.claimed, wins] } }, tier.reward, `mesa-${season.seasonId}-${wins}`, now);
  return { ...granted, ok: true, message: `${wins} vitórias em mesa: ${describeReward(tier.reward)}.` };
}

// ─── Números da Arena ────────────────────────────────────────────────────────

export interface ArenaRecord {
  games: number;
  wins: number;
  losses: number;
  /** 0..100. */
  winRate: number;
  streak: number;
  bestStreak: number;
  net: number;
}

/** Ataques, treinos e mesas que ainda estão no histórico do clube. */
export function arenaRecord(state: Pick<UtState, 'history'>): ArenaRecord {
  const games = state.history.filter((h) => h.mode === 'ARENA');
  const wins = games.filter((h) => h.result === 'V').length;
  const firstLoss = games.findIndex((h) => h.result === 'D');
  let [run, bestStreak] = [0, 0];
  for (const h of games) {
    run = h.result === 'V' ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }
  return {
    games: games.length, wins, losses: games.length - wins, winRate: games.length ? Math.round((wins / games.length) * 100) : 0,
    streak: firstLoss < 0 ? games.length : firstLoss, bestStreak, net: games.reduce((sum, h) => sum + h.coins, 0),
  };
}

/** Sem servidor, o seu ELO contra os clubes fixos da casa. A campanha deles não existe: só o ELO é mostrado. */
export function houseArenaRanking(state: UtState): (Pick<ArenaRankingRow, 'position' | 'id' | 'clubName' | 'clubTag' | 'elo' | 'level'> & { isUser: boolean })[] {
  const elo = state.arena?.elo ?? ARENA_START_ELO;
  return [
    ...communityOpponents().map(({ id, clubName, clubTag, elo: e, level }) => ({ id, clubName, clubTag, elo: e, level, isUser: false })),
    { id: 'voce', clubName: state.clubName, clubTag: state.clubTag, elo, level: faceitLevel(elo), isUser: true },
  ].sort((a, b) => b.elo - a.elo || Number(b.isUser) - Number(a.isUser)).map((r, i) => ({ ...r, position: i + 1 }));
}
