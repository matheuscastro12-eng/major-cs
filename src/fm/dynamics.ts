/**
 * Regras compartilhadas de jogador, elenco e organização: overall, química, força,
 * finanças e ranking. As funções marcadas com "(rascunho)" alteram o objeto recebido e só
 * devem ser chamadas pelos módulos da engine, sobre um clone do estado.
 */
import { MAP_POOL } from '../types';
import { regionOf } from '../data/regions';
import type {
  CareerState, FMPlayer, FMTeam, FinanceEntry, MatchSquad, PersonalityKey, PlayerAttributes, PlayerMeter,
  PlayerRole, Region, SkillKey, TeamMeter, TeamTier,
} from './types';
import type { Rng } from './rng';

export const SKILL_KEYS: readonly SkillKey[] = [
  'aim', 'reflex', 'spray', 'utility', 'gameSense', 'clutch', 'entry', 'awp', 'igl', 'composure',
];
export const PERSONALITY_KEYS: readonly PersonalityKey[] = [
  'tiltResistance', 'ego', 'loyalty', 'professionalism', 'ambition',
];
export const PLAYER_ROLES: readonly PlayerRole[] = ['IGL', 'AWP', 'Entry', 'Lurker', 'Support', 'StarRifler'];
export const ROLE_LABELS: Record<PlayerRole, string> = {
  IGL: 'IGL', AWP: 'AWPer', Entry: 'Entry', Lurker: 'Lurker', Support: 'Suporte', StarRifler: 'Star Rifler',
};
export const REGION_NAMES: Record<Region, string> = {
  SA: 'América do Sul', EU: 'Europa', CIS: 'CIS', NA: 'América do Norte', ASIA: 'Ásia-Pacífico',
};
export const STARTERS = 5;
export const MAX_ROSTER = 7;
export const SEASON_WEEKS = 18;

export const clamp = (value: number, min = 0, max = 100): number => Math.max(min, Math.min(max, value));
export const average = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
export const round1 = (value: number): number => Math.round(value * 10) / 10;
export const money = (value: number): string =>
  `${value < 0 ? '-' : ''}US$ ${Math.abs(Math.round(value)).toLocaleString('pt-BR')}`;

// ───────────── Regiões ─────────────

/** Países do dataset 2026 que o mapa de regiões da v1 não conhece. */
const EXTRA_COUNTRIES: Record<string, Region> = { gt: 'NA', lu: 'EU', lb: 'ASIA', iq: 'ASIA', ps: 'ASIA' };

export function fmRegionOf(country: string): Region {
  const code = country.toLowerCase();
  switch (regionOf(code)) {
    case 'samerica': return 'SA';
    case 'namerica': return 'NA';
    case 'cis': return 'CIS';
    case 'asia':
    case 'oceania': return 'ASIA';
    case 'europe':
    case 'africa': return 'EU';
    default: return EXTRA_COUNTRIES[code] ?? 'EU';
  }
}

/** Como no VRS da Valve, a região do time é a da maioria do elenco, não a da sede. */
export function rosterRegion(countries: readonly string[], fallbackCountry: string): Region {
  const counts = new Map<Region, number>();
  for (const country of countries) {
    const region = fmRegionOf(country);
    counts.set(region, (counts.get(region) ?? 0) + 1);
  }
  let best = fmRegionOf(fallbackCountry);
  for (const [region, count] of counts) if (count > (counts.get(best) ?? 0)) best = region;
  return best;
}

// ───────────── Jogador ─────────────

const ROLE_WEIGHTS: Record<PlayerRole, Partial<Record<SkillKey, number>>> = {
  AWP: { awp: 0.34, reflex: 0.16, gameSense: 0.14, clutch: 0.1, composure: 0.1, aim: 0.1, utility: 0.06 },
  IGL: { igl: 0.36, gameSense: 0.2, utility: 0.14, aim: 0.12, composure: 0.1, spray: 0.04, clutch: 0.04 },
  Entry: { entry: 0.3, aim: 0.24, reflex: 0.18, spray: 0.14, gameSense: 0.08, utility: 0.06 },
  Lurker: { gameSense: 0.24, clutch: 0.22, aim: 0.22, composure: 0.12, spray: 0.12, reflex: 0.08 },
  Support: { utility: 0.32, gameSense: 0.2, aim: 0.18, spray: 0.14, clutch: 0.08, composure: 0.08 },
  StarRifler: { aim: 0.3, spray: 0.22, reflex: 0.16, gameSense: 0.14, clutch: 0.12, composure: 0.06 },
};

export function overallFor(attributes: PlayerAttributes, role: PlayerRole): number {
  let total = 0;
  for (const key of SKILL_KEYS) total += attributes[key] * (ROLE_WEIGHTS[role][key] ?? 0);
  return clamp(Math.round(total), 1, 99);
}

/** Peso de um atributo no overall da função: mostra ao jogador o que treinar. */
export const roleWeight = (role: PlayerRole, key: SkillKey): number => ROLE_WEIGHTS[role][key] ?? 0;

/** (rascunho) Recalcula ovr e traços depois de qualquer mudança de atributo ou função. */
export function refreshPlayer(player: FMPlayer): void {
  player.ovr = overallFor(player, player.role);
  player.potential = Math.max(player.potential, player.ovr);
  player.traits = deriveTraits(player);
}

export function deriveTraits(p: FMPlayer): string[] {
  const traits: string[] = [];
  if (p.clutch >= 84) traits.push('Rei do clutch');
  if (p.composure >= 84) traits.push('Gelo nas veias');
  if (p.tiltResistance <= 38) traits.push('Pavio curto');
  if (p.ego >= 82) traits.push('Dono do servidor');
  if (p.loyalty >= 80) traits.push('Prata da casa');
  if (p.loyalty <= 32 && p.ambition >= 65) traits.push('Mercenário');
  if (p.professionalism >= 85) traits.push('Profissional exemplar');
  if (p.professionalism <= 42) traits.push('Vida noturna');
  if (p.igl >= 82) traits.push('Líder nato');
  if (p.utility >= 84) traits.push('Professor de granada');
  if (p.age >= 31) traits.push('Veterano de guerra');
  if (p.age <= 20 && p.potential >= 88) traits.push('Promessa mundial');
  return traits.slice(0, 4);
}

export const seasonRating = (player: FMPlayer): number =>
  player.seasonStats.maps === 0 ? 0 : player.seasonStats.ratingSum / player.seasonStats.maps;

/** Salário mensal de mercado: dobra a cada 7 pontos de overall. */
export function expectedSalary(player: FMPlayer): number {
  const base = 1500 * Math.exp((player.ovr - 60) * 0.1);
  const upside = 1 + clamp(player.potential - player.ovr, 0, 15) * 0.02;
  return Math.max(800, Math.round((base * upside) / 100) * 100);
}

/** Valor de mercado: talento e juventude pesam, veterano desvaloriza. */
export function marketValue(player: FMPlayer): number {
  const youth = clamp(1.6 - (player.age - 18) * 0.07, 0.35, 1.6);
  return Math.round((expectedSalary(player) * 20 * youth) / 1000) * 1000;
}

export const EMPTY_STATS = { maps: 0, kills: 0, deaths: 0, adr: 0, kast: 0, ratingSum: 0, mvps: 0 } as const;

// ───────────── Relações e química ─────────────

export const relationOf = (a: FMPlayer, b: FMPlayer): number => a.relationships[b.id] ?? 0;

/** (rascunho) Mexe na relação nos dois sentidos. */
export function adjustRelationship(players: Record<string, FMPlayer>, a: string, b: string, delta: number): void {
  if (a === b || !players[a] || !players[b]) return;
  players[a].relationships[b] = clamp((players[a].relationships[b] ?? 0) + delta, -100, 100);
  players[b].relationships[a] = clamp((players[b].relationships[a] ?? 0) + delta, -100, 100);
}

export function pairsOf<T>(items: readonly T[]): [T, T][] {
  return items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));
}

export interface Bond {
  a: string;
  b: string;
  value: number;
}

const CLIQUE_BOND = 45;

/** Panelinhas: grupos de 3 ou mais em que todos se dão bem entre si, sem listar subgrupos. */
function findCliques(players: readonly FMPlayer[]): string[][] {
  const found: string[][] = [];
  const grow = (group: FMPlayer[], rest: readonly FMPlayer[]): void => {
    rest.forEach((p, i) => {
      if (group.every((member) => relationOf(member, p) >= CLIQUE_BOND)) grow([...group, p], rest.slice(i + 1));
    });
    const ids = group.map((p) => p.id);
    if (ids.length >= 3 && !found.some((bigger) => ids.every((id) => bigger.includes(id)))) found.push(ids);
  };
  grow([], players);
  // A busca pode achar um trio antes do quarteto que o contém.
  return found.filter((g) => !found.some((other) => other.length > g.length && g.every((id) => other.includes(id))));
}

export interface DressingRoom {
  duos: Bond[];
  feuds: Bond[];
  cliques: string[][];
  isolatedIds: string[];
}

/** Leitura do vestiário para a UI: duplas, panelinhas, conflitos e quem está isolado. */
export function dressingRoom(players: readonly FMPlayer[]): DressingRoom {
  const bonds = pairsOf(players).map(([a, b]) => ({ a: a.id, b: b.id, value: relationOf(a, b) }));
  return {
    duos: bonds.filter((bond) => bond.value >= 55).sort((x, y) => y.value - x.value),
    feuds: bonds.filter((bond) => bond.value <= -20).sort((x, y) => x.value - y.value),
    cliques: findCliques(players),
    isolatedIds: players
      .filter((p) => players.length > 1 && average(players.filter((o) => o !== p).map((o) => relationOf(p, o))) < -5)
      .map((p) => p.id),
  };
}

/** Química para onde o elenco tende: relações, idioma, encaixe de funções e choque de egos. */
export function chemistryTarget(starters: readonly FMPlayer[]): number {
  if (starters.length < 2) return 30;
  const pairs = pairsOf(starters);
  const bonds = average(pairs.map(([a, b]) => relationOf(a, b)));
  const sharedCountry = average(pairs.map(([a, b]) => (a.country === b.country ? 1 : 0)));
  const roles = new Set(starters.map((p) => p.role));
  const missingRoles = (roles.has('IGL') ? 0 : 12) + (roles.has('AWP') ? 0 : 7) + (roles.has('Entry') ? 0 : 3);
  const extraCallers = Math.max(0, starters.filter((p) => p.role === 'IGL').length - 1) * 8;
  const bigEgos = Math.max(0, starters.filter((p) => p.ego >= 80).length - 1) * 5;
  const professionalism = (average(starters.map((p) => p.professionalism)) - 60) * 0.2;
  return clamp(Math.round(50 + bonds * 0.45 + sharedCountry * 12 + professionalism - missingRoles - extraCallers - bigEgos));
}

// ───────────── Time ─────────────

export function startersOf(team: FMTeam, players: Record<string, FMPlayer>): FMPlayer[] {
  return team.rosterIds.slice(0, STARTERS).map((id) => players[id]);
}

export function rosterOf(team: FMTeam, players: Record<string, FMPlayer>): FMPlayer[] {
  return team.rosterIds.map((id) => players[id]);
}

export function buildSquad(state: Pick<CareerState, 'teams' | 'players'>, teamId: string): MatchSquad {
  const team = state.teams[teamId];
  if (!team) throw new Error(`Time desconhecido: ${teamId}`);
  return { team, players: startersOf(team, state.players) };
}

/** Força resumida do time, na mesma escala do overall. */
export function teamStrength(team: FMTeam, players: Record<string, FMPlayer>): number {
  const squad = startersOf(team, players);
  if (squad.length === 0) return 40;
  const condition = average(squad.map((p) => (p.morale - 60) * 0.03 + (p.form - 50) * 0.04 - p.fatigue * 0.025));
  const mastery = average(MAP_POOL.map((map) => team.mapMastery[map]));
  return average(squad.map((p) => p.ovr)) + condition + (team.chemistry - 50) * 0.05 + (mastery - 55) * 0.04;
}

/** Chance de vencer um mapa, na mesma curva da simulação completa (calibrada em `matchEngine`). */
export const mapWinProbability = (strengthA: number, strengthB: number): number =>
  1 / (1 + Math.exp(-(strengthA - strengthB) / 4.2));

export interface QuickSeries {
  winner: 0 | 1;
  mapScore: [number, number];
}

/** Série entre times da IA, sem round a round: mantém o mundo vivo sem custo. */
export function quickSeries(strengthA: number, strengthB: number, bestOf: 1 | 3 | 5, rng: Rng): QuickSeries {
  const needed = Math.ceil(bestOf / 2);
  const mapScore: [number, number] = [0, 0];
  const probability = mapWinProbability(strengthA, strengthB);
  while (mapScore[0] < needed && mapScore[1] < needed) mapScore[rng.chance(probability) ? 0 : 1]++;
  return { winner: mapScore[0] === needed ? 0 : 1, mapScore };
}

export const tierForRank = (rank: number): TeamTier => (rank <= 16 ? 1 : rank <= 45 ? 2 : 3);

const STAFF_COST: Record<TeamTier, number> = { 1: 48_000, 2: 16_000, 3: 4_500 };
const BASE_INCOME: Record<TeamTier, number> = { 1: 60_000, 2: 20_000, 3: 3_500 };

/** (rascunho) Receita e despesa mensais a partir de patrocínio, torcida, folha e staff. */
export function refreshFinances(team: FMTeam, players: Record<string, FMPlayer>): void {
  const wages = rosterOf(team, players).reduce((sum, p) => sum + p.contract.salary, 0);
  const academy = team.academyIds.length * 400;
  const sponsors = team.sponsors.reduce((sum, s) => sum + s.monthly, 0);
  team.monthlyBurn = Math.round(wages + academy + STAFF_COST[team.tier]);
  // Só o usuário tem patrocínio detalhado; os rivais recebem uma receita coerente com o tamanho deles.
  team.monthlyIncome = team.isUser
    ? Math.round(sponsors + BASE_INCOME[team.tier] * (0.5 + team.fanHype / 100))
    : Math.round(team.monthlyBurn * (0.85 + team.fanHype / 300));
}

/** (rascunho) Reordena o ranking mundial e atualiza posição e tier de cada time. */
export function refreshRanking(state: Pick<CareerState, 'teams' | 'rankingIds'>): void {
  state.rankingIds = Object.keys(state.teams).sort(
    (a, b) => state.teams[b].vrsPoints - state.teams[a].vrsPoints || a.localeCompare(b),
  );
  state.rankingIds.forEach((id, index) => {
    state.teams[id].worldRank = index + 1;
    state.teams[id].tier = tierForRank(index + 1);
  });
}

/** Pontos VRS trocados numa vitória: vencer um favorito vale muito, bater em lanterna vale pouco. */
export function vrsSwing(winnerPoints: number, loserPoints: number, stakes: number): number {
  const expected = 1 / (1 + 10 ** ((loserPoints - winnerPoints) / 600));
  return Math.max(2, Math.round(60 * stakes * (1 - expected)));
}

// ───────────── Rascunhos de estado ─────────────

/** (rascunho) Id determinístico, único dentro da carreira. */
export function newId(state: Pick<CareerState, 'nextId'>, prefix: string): string {
  return `${prefix}_${state.nextId++}`;
}

export const userTeam = (state: CareerState): FMTeam => state.teams[state.userTeamId];
export const userRoster = (state: CareerState): FMPlayer[] => rosterOf(userTeam(state), state.players);
export const userStarters = (state: CareerState): FMPlayer[] => startersOf(userTeam(state), state.players);

/** (rascunho) */
export function bumpPlayer(player: FMPlayer, meter: PlayerMeter, delta: number): void {
  player[meter] = clamp(round1(player[meter] + delta));
}

/** (rascunho) */
export function bumpTeam(team: FMTeam, meter: TeamMeter, delta: number): void {
  team[meter] = clamp(round1(team[meter] + delta));
}

/** (rascunho) Movimenta o caixa do usuário e registra no extrato (últimas 80 linhas). */
export function bookMoney(state: CareerState, label: string, amount: number): void {
  const value = Math.round(amount);
  if (value === 0) return;
  userTeam(state).budget += value;
  const entry: FinanceEntry = { season: state.season, week: state.week, label, amount: value };
  state.finances = [entry, ...state.finances].slice(0, 80);
}

/** Data no calendário do jogo. A temporada começa na segunda semana de janeiro. */
export function gameDate(season: number, week: number, hour = 12): string {
  return new Date(Date.UTC(season, 0, 12 + (week - 1) * 7, hour)).toISOString();
}
