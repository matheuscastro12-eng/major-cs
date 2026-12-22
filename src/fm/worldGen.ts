/**
 * Geração do mundo: hidrata os 80 times reais de 2026 (ou as lendas, no cenário histórico),
 * define os cenários e monta a carreira completa pronta para jogar.
 */
import bo3Json from '../data/bo3-2026.json';
import legendsJson from '../data/teams.json';
import { logoForTeam } from '../data/media';
import { MAP_POOL } from '../types';
import type { Player, TeamSeason } from '../types';
import {
  SKILL_KEYS, adjustRelationship, average, bookMoney, chemistryTarget, clamp, expectedSalary, fmRegionOf, pairsOf, refreshFinances, refreshPlayer,
  refreshRanking, rosterRegion, startersOf, tierForRank, userRoster, userTeam,
} from './dynamics';
import { pushPost } from './feed';
import { createScoutPool, fillVacancies, recruitProspects, usedNicks } from './market';
import { DEFAULT_PLAN } from './matchEngine';
import { seedInbox } from './narrative';
import { fakeSponsor } from './names';
import { assignRoles, fictionalPlayer, playerFromRaw } from './playerFactory';
import { createRng, hashSeed, weeklyChallengeSeed } from './rng';
import type { Rng } from './rng';
import { startSeason } from './season';
import type {
  CareerState, CreateCareerOptions, FMPlayer, FMTeam, MapId, PlayerRole, ScenarioDef, ScenarioId, WeeklyTwist,
} from './types';

const REAL_TEAMS = bo3Json as unknown as TeamSeason[];
/** Elencos históricos ainda não aprovados no CRM ficam de fora. */
const LEGENDS = (legendsJson as unknown as TeamSeason[]).filter((team) => !team.pending);
const CURRENT_SEASON = 2026;

// ───────────────────────── Cenários ─────────────────────────

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'open_qualifier', title: 'Do Open Qualifier ao Major', tagline: 'Cinco desconhecidos, um sonho e a internet da firma.',
    description: 'Funde sua organização, comande cinco garotos fora do ranking e suba degrau por degrau até o palco do Major.',
    difficulty: 4, requiresPro: false, customOrg: true, defaultOrgName: 'Sem Teto Esports', defaultOrgTag: 'STE',
    goal: 'regional_league', startingBudget: 140_000, startingBoardConfidence: 65, startingFanHype: 18, startSeason: CURRENT_SEASON,
    objectives: ['Chegue à Série A da Liga Regional', 'Revele um garoto da academy', 'Não deixe o caixa zerar'],
  },
  {
    id: 'fallen_giant', title: 'O Gigante Caído', tagline: 'A camisa pesa. A posição no ranking dói mais.',
    description: 'A fnatic despencou para o fundo do ranking. A torcida lembra dos títulos, a diretoria lembra do prazo.',
    difficulty: 3, requiresPro: false, customOrg: false, defaultOrgName: 'fnatic', defaultOrgTag: 'FNC',
    goal: 'rmr', startingBudget: 750_000, startingBoardConfidence: 45, startingFanHype: 72, startSeason: CURRENT_SEASON,
    objectives: ['Classifique para o RMR', 'Volte ao top 40 do ranking', 'Reconquiste a confiança da diretoria'],
  },
  {
    id: 'br_last_dance', title: 'BR Last Dance', tagline: 'Os cinco nomes que você decorou. Uma última temporada.',
    description: 'Uma reunião imaginária da line-up brasileira de 2016. A mira já não é a mesma, a leitura é maior e o país inteiro está assistindo.',
    difficulty: 4, requiresPro: false, customOrg: true, defaultOrgName: 'Last Dance', defaultOrgTag: 'LAST',
    goal: 'major', startingBudget: 420_000, startingBoardConfidence: 70, startingFanHype: 95, startSeason: CURRENT_SEASON,
    objectives: ['Leve a última dança até o Major', 'Controle a fadiga dos veteranos', 'Prepare um herdeiro na academy'],
  },
  {
    id: 'club_title_race', title: 'Obrigação de título', tagline: 'Caixa cheio, elenco pronto e nenhuma desculpa.',
    description: 'Assuma qualquer um dos 80 clubes de 2026 com orçamento de Tier 1. A diretoria só aceita playoffs do Major.',
    difficulty: 3, requiresPro: false, customOrg: false, pickClub: true, defaultOrgName: 'Clube à escolha', defaultOrgTag: 'T1',
    goal: 'major_playoffs', startingBudget: 1_400_000, startingBoardConfidence: 60, startingFanHype: 70, startSeason: CURRENT_SEASON,
    objectives: ['Chegue aos playoffs do Major', 'Suba no ranking VRS', 'Segure as estrelas no elenco'],
  },
  {
    id: 'club_rebuild', title: 'Reconstrução', tagline: 'Pouco dinheiro, base para revelar e um plano de longo prazo.',
    description: 'Escolha qualquer um dos 80 clubes de 2026 e reconstrua com caixa curto. A meta do ano é o RMR.',
    difficulty: 4, requiresPro: false, customOrg: false, pickClub: true, defaultOrgName: 'Clube à escolha', defaultOrgTag: 'RBD',
    goal: 'rmr', startingBudget: 260_000, startingBoardConfidence: 62, startingFanHype: 40, startSeason: CURRENT_SEASON,
    objectives: ['Classifique para o RMR', 'Promova um garoto da academy', 'Feche o ano com caixa positivo'],
  },
  {
    id: 'weekly_challenge', title: 'Desafio Semanal', tagline: 'Mesmo time, mesma seed, mesma regra maluca. Quem vai mais longe?',
    description: 'Toda segunda, um time real e uma regra especial, iguais para todo mundo. Compare sua pontuação com a dos amigos.',
    difficulty: 3, requiresPro: false, customOrg: false, defaultOrgName: 'Time da semana', defaultOrgTag: 'WEEK',
    goal: 'rmr', startingBudget: 400_000, startingBoardConfidence: 60, startingFanHype: 45, startSeason: CURRENT_SEASON,
    objectives: ['Faça a maior pontuação da semana', 'Sobreviva à regra especial', 'Compartilhe o card com a seed'],
  },
  {
    id: 'pro_bankrupt_giant', title: 'O Gigante Falido', tagline: 'Elenco de Tier 1, conta de lan house.',
    description: 'O fictício Colosso Esports tem salários de elite e poucas semanas de caixa. Venda bem, renegocie melhor ainda e ganhe jogos no meio disso.',
    difficulty: 5, requiresPro: true, customOrg: true, defaultOrgName: 'Colosso Esports', defaultOrgTag: 'COL',
    goal: 'major', startingBudget: 45_000, startingBoardConfidence: 40, startingFanHype: 78, startSeason: CURRENT_SEASON,
    objectives: ['Saia do vermelho', 'Classifique para o Major', 'Mantenha pelo menos uma estrela'],
  },
  {
    id: 'pro_historic_2016', title: 'Era de Ouro 2016', tagline: 'O Brasil no topo do mundo. Agora, fique lá.',
    description: 'Assuma a SK Gaming de 2016 num circuito de lendas de várias eras. Todos querem a cabeça do campeão.',
    difficulty: 3, requiresPro: true, customOrg: false, defaultOrgName: 'SK Gaming', defaultOrgTag: 'SK',
    goal: 'major_title', startingBudget: 1_500_000, startingBoardConfidence: 80, startingFanHype: 92, startSeason: 2016,
    objectives: ['Ganhe o Major', 'Termine a temporada em 1º do mundo', 'Mantenha os cinco juntos'],
  },
];

export function scenarioById(id: ScenarioId): ScenarioDef {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`Cenário desconhecido: ${id}`);
  return found;
}

export const TWIST_LABELS: Record<WeeklyTwist, { title: string; description: string }> = {
  no_transfers: { title: 'Mercado fechado', description: 'Ninguém entra. Vença com o elenco e a base que você tem.' },
  half_budget: { title: 'Corte de gastos', description: 'A diretoria levou metade do caixa.' },
  hot_heads: { title: 'Pavio curto', description: 'Todo mundo tem mais ego e menos paciência.' },
  glass_cannon: { title: 'Canhão de vidro', description: 'Mira afiada, leitura de jogo no chão.' },
  jetlag_hell: { title: 'Fuso maldito', description: 'O elenco começa a temporada sem dormir.' },
  fan_pressure: { title: 'Pressão máxima', description: 'Torcida gigante, diretoria impaciente.' },
};

// ───────────────────────── Hidratação ─────────────────────────

/** Posição no ranking a partir do texto do dataset ("#54 no ranking mundial"). Há buracos na numeração. */
const datasetRank = (team: TeamSeason): number => Number(/#(\d+)/.exec(team.honors)?.[1] ?? 999);

/** Os stats do BO3 são relativos ao nível de cada circuito: quem joga ligas fracas aparece inflado. */
export const levelPenaltyForRank = (rank: number): number => 11 * ((rank - 1) / 79) ** 0.8;

/** Curva inicial de pontos VRS: topo isolado, meio de tabela apertado. */
const initialVrs = (rank: number, total: number): number => Math.round(2050 - 1650 * ((rank - 1) / Math.max(1, total - 1)) ** 0.7);

type World = Pick<CareerState, 'teams' | 'players' | 'rankingIds'>;

/** (rascunho) Relações iniciais: afinidade, idioma, idade e ego. Todo elenco nasce com uma dupla. */
function bondRoster(players: FMPlayer[], byId: Record<string, FMPlayer>, warmth: number, rng: Rng): void {
  const pairs = pairsOf(players);
  for (const [a, b] of pairs) {
    const clash = a.ego >= 76 && b.ego >= 76 ? 22 : 0;
    const value = rng.gauss(warmth, 24) + (a.country === b.country ? 10 : 0) + (Math.abs(a.age - b.age) <= 2 ? 5 : 0) - clash;
    adjustRelationship(byId, a.id, b.id, Math.round(value));
  }
  const [a, b] = rng.pick(pairs);
  adjustRelationship(byId, a.id, b.id, 30);
}

function rollMapMastery(tierBonus: number, prefs: Record<string, number>, rng: Rng): Record<MapId, number> {
  const [home, second, weak] = rng.shuffle(MAP_POOL);
  const mastery = {} as Record<MapId, number>;
  for (const map of MAP_POOL) {
    const identity = map === home ? 18 : map === second ? 10 : map === weak ? -22 : 0;
    mastery[map] = Math.round(clamp(rng.gauss(50 + tierBonus + identity + (prefs[map] ?? 0) * 7, 5), 10, 95));
  }
  return mastery;
}

const TIER_BUDGET = { 1: 1_400_000, 2: 380_000, 3: 90_000 } as const;

function teamFromRaw(raw: TeamSeason, rank: number, total: number, penalty: number, season: number, world: World, rng: Rng): FMTeam {
  const roles = assignRoles(raw.players);
  const roster = raw.players.map((player, i) => playerFromRaw({ raw: player, role: roles[i], levelPenalty: penalty, season, rng }));
  for (const player of roster) world.players[player.id] = player;
  bondRoster(roster, world.players, 14, rng);
  const tier = tierForRank(rank);
  const team: FMTeam = {
    id: raw.id, name: raw.team, tag: raw.tag, country: raw.country, region: rosterRegion(raw.players.map((p) => p.country), raw.country),
    logoUrl: raw.logoUrl ?? logoForTeam(raw), colors: raw.colors, tier, vrsPoints: initialVrs(rank, total), worldRank: rank,
    budget: Math.round((TIER_BUDGET[tier] * rng.float(0.7, 1.4)) / 1000) * 1000, monthlyIncome: 0, monthlyBurn: 0,
    boardConfidence: rng.int(50, 75), fanHype: Math.round(clamp(78 - rank * 0.7 + rng.float(-8, 8), 8, 98)), chemistry: 50,
    coachName: raw.coach.nick, rosterIds: roster.map((p) => p.id), academyIds: [],
    mapMastery: rollMapMastery(tier === 1 ? 10 : tier === 2 ? 5 : 0, raw.mapPrefs, rng), sponsors: [], trophies: [],
  };
  team.chemistry = Math.round((chemistryTarget(roster) + raw.teamwork) / 2 - 8);
  world.teams[team.id] = team;
  return team;
}

/** Os 80 times reais, com ranking denso de 1 a 80. */
export function hydrateRealWorld(rng: Rng): World {
  const world: World = { teams: {}, players: {}, rankingIds: [] };
  const ordered = [...REAL_TEAMS].sort((a, b) => datasetRank(a) - datasetRank(b));
  ordered.forEach((raw, index) =>
    teamFromRaw(raw, index + 1, ordered.length, levelPenaltyForRank(index + 1), CURRENT_SEASON, world, rng));
  return world;
}

const eraYear = (team: TeamSeason): number => Number(team.era.slice(0, 4));
const strengthOf = (team: TeamSeason): number => average(team.players.map((p) => p.aim + p.consistency)) + team.teamwork * 0.5;

/** Lendas próximas de 2016, sem que a mesma pessoa apareça em dois elencos. */
function hydrateLegends(anchorId: string, season: number, rng: Rng): World {
  const anchor = LEGENDS.find((t) => t.id === anchorId);
  if (!anchor) throw new Error(`Elenco histórico ausente: ${anchorId}`);
  const taken = new Set<string>();
  const chosen: TeamSeason[] = [];
  const queue = [anchor, ...LEGENDS.filter((t) => t !== anchor).sort((a, b) => Math.abs(eraYear(a) - season) - Math.abs(eraYear(b) - season) || a.id.localeCompare(b.id))];
  for (const team of queue) {
    if (team.players.some((p) => taken.has(p.nick.toLowerCase()))) continue;
    chosen.push(team);
    team.players.forEach((p) => taken.add(p.nick.toLowerCase()));
  }
  const world: World = { teams: {}, players: {}, rankingIds: [] };
  chosen.sort((a, b) => strengthOf(b) - strengthOf(a));
  chosen.forEach((raw, index) => teamFromRaw(raw, index + 1, chosen.length, index * 0.12, season, world, rng));
  return world;
}

const plainNick = (nick: string): string => nick.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

/** Veteranos recentes do banco histórico que não estão em nenhum dos 80 times viram free agents. */
function freeAgentPool(state: CareerState, rng: Rng): void {
  const active = Object.values(state.players).map((p) => plainNick(p.nick));
  const latest = new Map<string, { player: Player; year: number }>();
  for (const team of LEGENDS.filter((t) => eraYear(t) >= 2021)) {
    for (const player of team.players) {
      const key = plainNick(player.nick);
      // Mesmo jogador com grafia diferente ("saffe"/"saffee", "Techno"/"Techno4K") não pode duplicar.
      if (active.some((nick) => nick === key || (key.length >= 4 && nick.startsWith(key)))) continue;
      if ((latest.get(key)?.year ?? 0) < eraYear(team)) latest.set(key, { player, year: eraYear(team) });
    }
  }
  for (const { player, year } of latest.values()) {
    const role: PlayerRole = player.role === 'Rifler' ? rng.pick(['StarRifler', 'Lurker', 'Support'] as const) : player.role;
    const agent = playerFromRaw({ raw: player, role, levelPenalty: 6 + (CURRENT_SEASON - year) * 1.6, season: CURRENT_SEASON - 1, rng });
    agent.contract.buyout = 0;
    state.players[agent.id] = agent;
    state.freeAgentIds.push(agent.id);
  }
}

// ───────────────────────── Time do usuário por cenário ─────────────────────────

const ORG_PALETTE: [string, string] = ['#f2b824', '#14181f'];

interface OrgIdentity {
  name: string;
  tag: string;
}

function blankOrg(id: string, identity: OrgIdentity, country: string, coachName: string, vrsPoints: number, rng: Rng): FMTeam {
  return {
    id, name: identity.name, tag: identity.tag, country, region: fmRegionOf(country), logoUrl: '/favicon.png', colors: ORG_PALETTE,
    tier: 3, vrsPoints, worldRank: 99, budget: 0, monthlyIncome: 0, monthlyBurn: 0, boardConfidence: 60, fanHype: 20, chemistry: 50,
    coachName, rosterIds: [], academyIds: [], mapMastery: rollMapMastery(-2, {}, rng), sponsors: [], trophies: [],
  };
}

function foundUnderdogs(state: CareerState, identity: OrgIdentity, managerName: string, rng: Rng): FMTeam {
  const team = blankOrg('user_org', identity, 'br', managerName, 240, rng);
  state.teams[team.id] = team;
  const lineup: { role: PlayerRole; targetOvr: number; age: number; upside?: number }[] = [
    { role: 'IGL', targetOvr: 73, age: 26 }, { role: 'AWP', targetOvr: 72, age: 19, upside: 14 },
    { role: 'Entry', targetOvr: 71, age: 18, upside: 16 }, { role: 'StarRifler', targetOvr: 74, age: 20, upside: 13 },
    { role: 'Support', targetOvr: 71, age: 22 },
  ];
  for (const [i, spec] of lineup.entries()) {
    const player = fictionalPlayer({ ...spec, id: `user_org_p${i + 1}`, region: 'SA', season: state.season, usedNicks: usedNicks(state), rng });
    state.players[player.id] = player;
    team.rosterIds.push(player.id);
  }
  bondRoster(userRosterOf(state, team), state.players, 34, rng);
  return team;
}

const userRosterOf = (state: CareerState, team: FMTeam): FMPlayer[] => team.rosterIds.map((id) => state.players[id]);

/** Penalidade = quanto o tempo tirou da mira desde 2016. Idades públicas em 2026. */
const LAST_DANCE: { id: string; role: PlayerRole; age: number; penalty: number }[] = [
  { id: 'sk2016__fallen', role: 'IGL', age: 35, penalty: 19 },
  { id: 'sk2016__fer', role: 'Entry', age: 34, penalty: 19 },
  { id: 'sk2016__coldzera', role: 'StarRifler', age: 32, penalty: 18 },
  { id: 'sk2016__taco', role: 'Support', age: 31, penalty: 12 },
  { id: 'sk2016__fnx', role: 'Lurker', age: 36, penalty: 17 },
];

function reuniteLastDance(state: CareerState, identity: OrgIdentity, rng: Rng): FMTeam {
  const sk = LEGENDS.find((t) => t.id === 'sk2016');
  if (!sk) throw new Error('Elenco histórico ausente: sk2016');
  const team = blankOrg('user_org', identity, 'br', sk.coach.nick, 820, rng);
  state.teams[team.id] = team;
  for (const spec of LAST_DANCE) {
    const raw = sk.players.find((p) => p.id === spec.id);
    if (!raw) throw new Error(`Jogador ausente: ${spec.id}`);
    // A versão atual da mesma pessoa sai do clube de 2026: ninguém joga em dois times.
    const today = Object.values(state.players).find((p) => p.nick.toLowerCase() === raw.nick.toLowerCase());
    if (today) {
      for (const club of Object.values(state.teams)) {
        if (!club.rosterIds.includes(today.id)) continue;
        club.rosterIds = club.rosterIds.filter((id) => id !== today.id);
        delete state.players[today.id];
        for (const mate of userRosterOf(state, club)) delete mate.relationships[today.id];
        fillVacancies(state, club.id, rng);
      }
    }
    const veteran = playerFromRaw({ raw, role: spec.role, levelPenalty: spec.penalty, age: spec.age, season: state.season, rng });
    veteran.composure = clamp(veteran.composure + 8, 1, 99);
    veteran.fatigue = 26;
    veteran.contract.endSeason = state.season;
    state.players[veteran.id] = veteran;
    team.rosterIds.push(veteran.id);
  }
  for (const id of team.rosterIds) refreshPlayer(state.players[id]);
  bondRoster(userRosterOf(state, team), state.players, 48, rng);
  return team;
}

function applyTwist(state: CareerState, twist: WeeklyTwist): void {
  const team = userTeam(state);
  state.twist = twist;
  switch (twist) {
    case 'half_budget': team.budget = Math.round(team.budget / 2); break;
    case 'jetlag_hell': state.jetlag = 80; break;
    case 'fan_pressure': team.fanHype = 92; team.boardConfidence = 32; break;
    case 'hot_heads':
      for (const p of userRoster(state)) { p.tiltResistance = clamp(p.tiltResistance - 18, 1, 99); p.ego = clamp(p.ego + 12, 1, 99); refreshPlayer(p); }
      break;
    case 'glass_cannon':
      for (const p of userRoster(state)) {
        p.aim = clamp(p.aim + 6, 1, 99); p.reflex = clamp(p.reflex + 5, 1, 99);
        p.gameSense = clamp(p.gameSense - 9, 1, 99); p.utility = clamp(p.utility - 9, 1, 99);
        refreshPlayer(p);
      }
      break;
    case 'no_transfers': break;
  }
}

function chooseUserTeam(state: CareerState, scenario: ScenarioDef, identity: OrgIdentity, managerName: string, rng: Rng, teamId?: string): FMTeam {
  switch (scenario.id) {
    case 'open_qualifier': return foundUnderdogs(state, identity, managerName, rng);
    case 'br_last_dance': return reuniteLastDance(state, identity, rng);
    case 'fallen_giant': {
      // Time melhor do que a tabela diz: a queda foi de confiança, não de talento.
      const team = state.teams.bo3_team_786;
      for (const p of userRosterOf(state, team)) {
        for (const key of SKILL_KEYS) p[key] = clamp(p[key] + 3, 1, 99);
        p.morale = clamp(p.morale - 12);
        refreshPlayer(p);
      }
      return team;
    }
    case 'club_title_race':
    case 'club_rebuild': {
      if (teamId !== undefined) {
        const chosen = state.teams[teamId];
        if (!chosen) throw new Error(`Clube desconhecido: ${teamId}`);
        return chosen;
      }
      const [from, to] = scenario.id === 'club_title_race' ? [1, 16] : [28, 80];
      return state.teams[rng.pick(Object.values(state.teams).filter((t) => t.worldRank >= from && t.worldRank <= to)).id];
    }
    case 'pro_historic_2016': return state.teams.sk2016;
    case 'weekly_challenge': return state.teams[rng.pick(Object.values(state.teams).filter((t) => t.worldRank >= 28 && t.worldRank <= 62)).id];
    case 'pro_bankrupt_giant': {
      // Elenco de elite sob uma marca fictícia: nenhuma organização real é retratada como falida.
      const team = state.teams[rng.pick(Object.values(state.teams).filter((t) => t.worldRank >= 12 && t.worldRank <= 24)).id];
      Object.assign(team, { name: identity.name, tag: identity.tag, logoUrl: '/favicon.png', colors: ORG_PALETTE });
      for (const p of userRosterOf(state, team)) p.contract.salary = Math.round((expectedSalary(p) * 1.5) / 100) * 100;
      return team;
    }
  }
}

const cleanText = (value: string | undefined, fallback: string, max: number): string => value?.trim().slice(0, max) || fallback;

/**
 * Cria a carreira. Sem `seed`, o Desafio Semanal usa a seed da semana e os outros cenários
 * sorteiam uma. A mesma seed com as mesmas opções sempre gera exatamente o mesmo mundo.
 */
export function createNewCareer(options: CreateCareerOptions): CareerState {
  const scenario = scenarioById(options.scenarioId);
  const seed = (options.seed ?? (scenario.id === 'weekly_challenge'
    ? weeklyChallengeSeed(new Date())
    : hashSeed('career', Date.now(), Math.random()))) >>> 0;
  const rng = createRng(hashSeed(seed, scenario.id));
  const managerName = cleanText(options.managerName, 'Técnico', 24);
  const identity: OrgIdentity = {
    name: cleanText(options.customOrgName, scenario.defaultOrgName, 28), tag: cleanText(options.customOrgTag, scenario.defaultOrgTag, 6).toUpperCase(),
  };

  const world = scenario.id === 'pro_historic_2016' ? hydrateLegends('sk2016', scenario.startSeason, rng) : hydrateRealWorld(rng);
  const state: CareerState = {
    version: 2, seed, rngState: 0, nextId: 1, scenarioId: scenario.id, twist: null, managerName, status: 'active',
    season: scenario.startSeason, week: 1, userTeamId: '', ...world, freeAgentIds: [], calendar: [], tournament: null, worldMajor: null,
    stageOutcomes: {}, pendingFixture: null, plan: { ...DEFAULT_PLAN }, training: { intensity: 'normal', mapFocus: null }, jetlag: 0,
    lastBootcampWeek: null, inbox: [], followUps: [], feed: [], scouts: [], reports: {}, negotiations: [], academy: [], history: [],
    finances: [], seasons: [], majorChampionId: null,
  };

  const team = chooseUserTeam(state, scenario, identity, managerName, rng, options.teamId);
  team.isUser = true;
  state.userTeamId = team.id;
  team.budget = scenario.startingBudget;
  team.boardConfidence = scenario.startingBoardConfidence;
  team.fanHype = scenario.startingFanHype;
  if (scenario.id !== 'pro_historic_2016') freeAgentPool(state, rng);
  if (scenario.id === 'weekly_challenge') applyTwist(state, rng.pick(Object.keys(TWIST_LABELS) as WeeklyTwist[]));

  refreshRanking(state);
  team.chemistry = Math.round((chemistryTarget(startersOf(team, state.players)) + team.chemistry) / 2);
  const sponsorBase = { 1: 34_000, 2: 11_000, 3: 4_800 }[team.tier] * (0.7 + team.fanHype / 120);
  for (let i = 0; i < 2; i++) {
    const taken = team.sponsors.map((s) => s.name);
    team.sponsors.push(fakeSponsor(`spo_${i + 1}`, sponsorBase * (i === 0 ? 1.2 : 0.8), state.season + i, taken, rng));
  }
  state.scouts = createScoutPool(team.region, rng);
  recruitProspects(state, team.region, 2, rng);
  for (const club of Object.values(state.teams)) refreshFinances(club, state.players);

  startSeason(state, rng);
  bookMoney(state, 'Verba extra de início de temporada', scenario.startingBudget * 0.02);
  pushPost(state, { outlet: 'InsideCS', sentiment: 'neutral', weight: 2, text: `Começa a temporada ${state.season}: ${Object.keys(state.teams).length} times, um Major e nenhuma garantia.` });
  pushPost(state, { outlet: 'X', sentiment: 'positive', weight: 2, text: `${managerName} no comando do ${team.name}. Já vi loucura pior dar certo.` });
  pushPost(state, { outlet: 'HLTV', sentiment: 'neutral', weight: 3, text: `${managerName} assume ${team.name}, atual #${team.worldRank} do mundo.` });
  seedInbox(state, rng);
  state.rngState = rng.state();
  return state;
}
