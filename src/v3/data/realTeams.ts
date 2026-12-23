// Clubes e jogadores reais de CS2. Os elencos vêm de src/data/bo3-2026.json; o que não está lá
// fica em CURATED_LINEUPS, com a origem indicada em rosterSource.
// O JSON é grande: importe este módulo de uma tela carregada com lazy().
// O atributo de tipo deixa o servidor PvP (Node puro) importar este módulo.
import agesJson from '../../data/bo3-ages.json' with { type: 'json' };
import bo3Json from '../../data/bo3-2026.json' with { type: 'json' };
import { makeRng } from '../../engine/rng.ts';
import type { Rng } from '../../engine/rng.ts';
import type { FormResult, MapId, PlayerAttributes, PlayerRole, PlayerStats } from '../types.ts';
import { MAP_IDS } from './maps.ts';

export type RegionId = 'BR/SA' | 'EU' | 'CIS' | 'NA' | 'ASIA';
export type ClubTier = 1 | 2 | 3;

export interface RealPlayer {
  id: string;
  nick: string;
  /** Nome civil, quando a fonte traz. */
  name?: string;
  /** ISO de duas letras, maiúsculo. */
  nationality: string;
  age: number;
  role: PlayerRole;
  overall: number;
  potential: number;
  attributes: PlayerAttributes;
  stats: PlayerStats;
  /** Milhares de USD por mês. */
  salaryK: number;
  /** 0 para agente livre. */
  contractMonths: number;
  buyoutK: number;
  morale: number;
  fatigue: number;
  /** Mais recente por último. */
  form: FormResult[];
  isStarter: boolean;
  /** 'free-agent' ou 'academy-pool' quando não tem clube. */
  clubId: string;
  academy?: boolean;
  /** Preenchido enquanto está emprestado. */
  loan?: { ownerClubId: string; weeksLeft: number };
}

/** BO3_2026: elenco do JSON. WEB_2026: formação publicada em 2026. HISTORICO: última formação conhecida. */
export type RosterSource = 'BO3_2026' | 'WEB_2026' | 'HISTORICO' | 'CUSTOM';

export interface RealClub {
  id: string;
  name: string;
  tag: string;
  tier: ClubTier;
  region: RegionId;
  country: string;
  logoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  vrsRank: number;
  vrsPoints: number;
  balanceK: number;
  monthlySponsorK: number;
  boardExpectation: string;
  mapWinrates: Record<MapId, number>;
  /** Mais recente por último. */
  form: FormResult[];
  coach?: string;
  rosterSource: RosterSource;
  players: RealPlayer[];
}

export interface AcademyProspect extends RealPlayer {
  region: RegionId;
}

export const FREE_AGENT_CLUB_ID = 'free-agent';
export const ACADEMY_POOL_CLUB_ID = 'academy-pool';
export const PLAYER_ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const slug = (text: string) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ─── Fábrica de jogadores ────────────────────────────────────────────────────

/** Desvio em relação ao overall: [Aim, Reflexo, Posic., Utilitário, Clutch, Comunic., Liderança, Consist., Mental]. */
const ROLE_DELTAS: Record<PlayerRole, PlayerAttributes> = {
  IGL: [-5, -4, 3, 5, 0, 7, 9, -1, 4],
  AWP: [5, 5, 2, -5, 3, -5, -13, 1, 0],
  ENTRY: [5, 7, -4, -5, -1, 0, -9, -2, -1],
  LURKER: [2, -1, 7, -3, 6, -3, -10, 1, 3],
  ANCHOR: [0, -1, 6, 5, 2, 3, -4, 4, 2],
};

function buildAttributes(rng: Rng, role: PlayerRole, overall: number): PlayerAttributes {
  return ROLE_DELTAS[role].map((d) => clamp(Math.round(overall + d + rng() * 4 - 2), 35, 99)) as PlayerAttributes;
}

function buildStats(rng: Rng, role: PlayerRole, overall: number): PlayerStats {
  const roleShift = { IGL: -0.08, AWP: 0.04, ENTRY: 0.02, LURKER: 0.02, ANCHOR: -0.03 }[role];
  const rating = 0.9 + (overall - 70) * 0.014 + roleShift + rng() * 0.06;
  return {
    rating: Math.round(rating * 100) / 100,
    adr: Math.round((66 + (rating - 0.95) * 60 + (role === 'ENTRY' ? 3 : 0)) * 10) / 10,
    kast: Math.round(clamp(68 + (rating - 0.95) * 24, 58, 82)),
    impact: Math.round((rating + (role === 'ENTRY' || role === 'AWP' ? 0.08 : -0.04) + rng() * 0.06) * 100) / 100,
  };
}

/** Salário de mercado, em milhares de USD por mês. */
export function marketSalaryK(overall: number): number {
  return Math.max(1, Math.round(2 * 1.125 ** (overall - 66)));
}

export function marketBuyoutK(overall: number, potential: number, contractMonths: number, salaryK: number): number {
  if (contractMonths <= 0) return 0;
  const upside = 1 + Math.max(0, potential - overall) * 0.06;
  return Math.max(10, Math.round((salaryK * (12 + contractMonths * 0.7) * upside) / 5) * 5);
}

function potentialFor(overall: number, age: number): number {
  const room = age <= 18 ? 10 : age <= 20 ? 7 : age <= 22 ? 5 : age <= 24 ? 3 : age <= 26 ? 1 : 0;
  return clamp(overall + room, 72, 97);
}

const FORMS = ['VVDVV', 'VDVVD', 'DVVDV', 'VDDVV', 'DVDVD', 'DDVDV', 'VVVDV'];
const formOf = (text: string) => text.split('') as FormResult[];

export interface PlayerSeed {
  id: string;
  nick: string;
  name?: string;
  nationality: string;
  age: number;
  role: PlayerRole;
  overall: number;
  potential?: number;
  clubId: string;
  isStarter: boolean;
  /** 0 = sem contrato. */
  contractMonths?: number;
  academy?: boolean;
}

/** Monta um jogador completo a partir do mínimo. O mesmo id sempre gera o mesmo jogador. */
export function buildPlayer(seed: PlayerSeed): RealPlayer {
  const rng = makeRng(seedOf(seed.id));
  const overall = clamp(Math.round(seed.overall), 60, 96);
  const potential = Math.max(overall, seed.potential ?? potentialFor(overall, seed.age));
  const contractMonths = seed.contractMonths ?? 6 + Math.floor(rng() * 31);
  const salaryK = marketSalaryK(overall);
  return {
    id: seed.id,
    nick: seed.nick,
    ...(seed.name ? { name: seed.name } : {}),
    nationality: seed.nationality.toUpperCase(),
    age: seed.age,
    role: seed.role,
    overall,
    potential,
    attributes: buildAttributes(rng, seed.role, overall),
    stats: buildStats(rng, seed.role, overall),
    salaryK,
    contractMonths,
    buyoutK: marketBuyoutK(overall, potential, contractMonths, salaryK),
    morale: 68 + Math.floor(rng() * 23),
    fatigue: 8 + Math.floor(rng() * 20),
    form: formOf(FORMS[Math.floor(rng() * FORMS.length)]),
    isStarter: seed.isStarter,
    clubId: seed.clubId,
    ...(seed.academy ? { academy: true } : {}),
  };
}

// ─── Fontes ──────────────────────────────────────────────────────────────────

interface Bo3Player { nick: string; name?: string; country: string; role: string; aim: number; awp: number }
interface Bo3Team { team: string; teamwork: number; coach?: { nick: string }; players: Bo3Player[] }

const BO3 = new Map((bo3Json as unknown as Bo3Team[]).map((t) => [t.team, t]));
const BO3_AGES = agesJson as Record<string, { age: number }>;

/** Idades que faltam ou estão erradas no arquivo do bo3 (aproximadas pelo ano de nascimento). */
const AGE_FIXES: Record<string, number> = {
  frozen: 24, mezii: 28, xelex: 18, '910': 24, phzy: 23, ryu: 20, hypex: 20, saffee: 31, chelo: 28, VINI: 27,
  noway: 21, decenty: 23, jks: 31, INS: 28, story: 24, ultimate: 24, sdy: 29, JT: 27, try: 21, drop: 22,
  kauez: 23, chayJESUS: 28, Westmelon: 26, s1zzi: 19, buda: 22, zevy: 22, kye: 23, exit: 30, righi: 24,
  nettik: 24, Vexite: 24, Swisher: 26, steel: 32, RCF: 32, yepz: 28, souz4h: 26, muSh: 25,
  AntoN: 23,
};

function ageOf(nick: string): number {
  return AGE_FIXES[nick] ?? BO3_AGES[nick]?.age ?? 20 + (seedOf(nick) % 7);
}

type CuratedPlayer = [nick: string, country: string, role: PlayerRole, level: number];

/** Clubes fora do bo3-2026.json. O nível usa a mesma escala do campo aim de lá. */
const CURATED_LINEUPS: Record<string, { source: RosterSource; teamwork: number; players: CuratedPlayer[] }> = {
  ence: {
    source: 'WEB_2026', teamwork: 77,
    players: [['teme', 'FI', 'IGL', 76], ['Schwarz', 'FI', 'AWP', 79], ['HENU', 'FI', 'ENTRY', 78], ['joeski', 'GB', 'LURKER', 79], ['millert', 'FI', 'ANCHOR', 77]],
  },
  fluxo: {
    source: 'WEB_2026', teamwork: 79,
    players: [['exit', 'BR', 'IGL', 79], ['zevy', 'BR', 'AWP', 82], ['kye', 'BR', 'ENTRY', 80], ['dav1deuS', 'CL', 'LURKER', 82], ['Ltz', 'BR', 'ANCHOR', 78]],
  },
  oddik: {
    source: 'WEB_2026', teamwork: 78,
    players: [['righi', 'AR', 'IGL', 78], ['nardes', 'BR', 'AWP', 80], ['NEKIZ', 'BR', 'ENTRY', 76], ['Ceruttera', 'BR', 'LURKER', 78], ['diozera', 'BR', 'ANCHOR', 77]],
  },
  solid: {
    source: 'HISTORICO', teamwork: 76,
    players: [['muSh', 'BR', 'IGL', 75], ['AntoN', 'BR', 'AWP', 77], ['Flasky', 'BR', 'ENTRY', 76], ['davesoN', 'BR', 'LURKER', 77], ['misfit', 'BR', 'ANCHOR', 75]],
  },
  case: {
    source: 'HISTORICO', teamwork: 76,
    players: [['steel', 'BR', 'IGL', 74], ['RCF', 'BR', 'AWP', 77], ['yepz', 'BR', 'ENTRY', 76], ['souz4h', 'BR', 'LURKER', 76], ['ckzao', 'BR', 'ANCHOR', 74]],
  },
  w7m: {
    source: 'HISTORICO', teamwork: 77,
    players: [['stormzyn', 'BR', 'IGL', 76], ['t9rnay', 'BR', 'AWP', 78], ['fokiu', 'BR', 'ENTRY', 77], ['zede', 'BR', 'LURKER', 77], ['realziN', 'BR', 'ANCHOR', 75]],
  },
};

const BO3_ROLES: Record<string, PlayerRole> = {
  IGL: 'IGL', AWP: 'AWP', Entry: 'ENTRY', Lurker: 'LURKER', Support: 'ANCHOR',
};

/** Uma função para cada titular. Quem é Rifler, ou repete função, cobre a vaga que sobrou. */
function assignRoles(players: Bo3Player[]): PlayerRole[] {
  const taken = new Set<PlayerRole>();
  const roles = players.map((p) => {
    const role = BO3_ROLES[p.role];
    if (!role || taken.has(role)) return null;
    taken.add(role);
    return role;
  });
  const open = PLAYER_ROLES.filter((r) => !taken.has(r));
  return roles.map((role) => role ?? open.shift()!);
}

// ─── Clubes ──────────────────────────────────────────────────────────────────

type ClubRow = [
  id: string, bo3Team: string | null, name: string, tag: string, tier: ClubTier, region: RegionId, country: string,
  logo: string | null, colors: [primary: string, secondary: string, accent: string],
  youth: [nick: string, country: string, role: PlayerRole],
];

// O jovem de cada clube é fictício: não atribuímos notas a menores de idade reais.
const CLUB_ROWS: ClubRow[] = [
  ['vitality', 'Vitality', 'Vitality', 'VIT', 1, 'EU', 'FR', 'vitality.png', ['#F7D417', '#14120A', '#FFFFFF'], ['lioraz', 'FR', 'ENTRY']],
  ['spirit', 'Spirit', 'Team Spirit', 'TS', 1, 'CIS', 'RU', 'spirit.png', ['#8FA3B8', '#0E141B', '#F2F5F8'], ['vetrox', 'RU', 'LURKER']],
  ['navi', 'Natus Vincere', 'NAVI', 'NAVI', 1, 'CIS', 'UA', 'navi.png', ['#FFEE00', '#12120C', '#FFFFFF'], ['zorian', 'UA', 'ENTRY']],
  ['mouz', 'MOUZ', 'MOUZ', 'MOUZ', 1, 'EU', 'DE', 'mouz.png', ['#E5002B', '#170609', '#FFFFFF'], ['keltos', 'DE', 'ANCHOR']],
  ['faze', 'FaZe', 'FaZe Clan', 'FAZE', 1, 'EU', 'US', 'faze.png', ['#E43D30', '#140807', '#FFFFFF'], ['nordvik', 'NO', 'ENTRY']],
  ['g2', 'G2', 'G2 Esports', 'G2', 1, 'EU', 'DE', 'g2.png', ['#D8DADF', '#101114', '#E4002B'], ['balkan7', 'RS', 'LURKER']],
  ['falcons', 'Falcons', 'Team Falcons', 'FLC', 1, 'EU', 'SA', 'falcons.png', ['#00B26A', '#06170F', '#FFFFFF'], ['saqr1', 'SA', 'ENTRY']],
  ['furia', 'FURIA', 'FURIA', 'FURIA', 1, 'BR/SA', 'BR', 'furia.png', ['#F2F2F2', '#0B0B0C', '#8C8F96'], ['trovz', 'BR', 'ENTRY']],
  ['mongolz', 'The MongolZ', 'The MongolZ', 'MGLZ', 1, 'ASIA', 'MN', 'mongolz.png', ['#C9A24B', '#17110A', '#D9342B'], ['altan9', 'MN', 'ANCHOR']],
  ['astralis', 'Astralis', 'Astralis', 'AST', 1, 'EU', 'DK', 'astralis.png', ['#F4002D', '#17060A', '#FFFFFF'], ['fjordm', 'DK', 'LURKER']],
  ['liquid', 'Liquid', 'Team Liquid', 'TL', 1, 'NA', 'US', 'liquid.png', ['#1F5FBF', '#0A1526', '#FFFFFF'], ['redwd', 'US', 'ENTRY']],
  ['aurora', 'Aurora', 'Aurora', 'AUR', 1, 'EU', 'TR', 'aurora.webp', ['#2BD4C4', '#071917', '#F2F0EA'], ['bozkr', 'TR', 'ENTRY']],
  ['heroic', 'HEROIC', 'HEROIC', 'HERO', 1, 'EU', 'DK', 'heroic.png', ['#D9B26A', '#15110A', '#FFFFFF'], ['skarnn', 'DK', 'ANCHOR']],
  ['virtuspro', 'Virtus.pro', 'Virtus.pro', 'VP', 1, 'CIS', 'RU', 'virtuspro.png', ['#FF6A13', '#190C05', '#FFFFFF'], ['medvd', 'RU', 'ANCHOR']],
  ['parivision', 'PARIVISION', 'PARIVISION', 'PRV', 1, 'CIS', 'RU', 'parivision.webp', ['#5B6CFF', '#0B0D1C', '#FFFFFF'], ['taigax', 'RU', 'ENTRY']],

  ['pain', 'paiN', 'paiN Gaming', 'PAIN', 2, 'BR/SA', 'BR', 'pain.png', ['#E10600', '#120404', '#FFFFFF'], ['caiqx', 'BR', 'AWP']],
  ['mibr', 'MIBR', 'MIBR', 'MIBR', 2, 'BR/SA', 'BR', 'mibr.png', ['#1B1B1B', '#D8D8D8', '#C9A24B'], ['ventu', 'BR', 'LURKER']],
  ['imperial', 'Imperial', 'Imperial', 'IMP', 2, 'BR/SA', 'BR', 'imperial.png', ['#1E8E5A', '#07150E', '#E8C15A'], ['dudzz', 'BR', 'ENTRY']],
  ['3dmax', '3DMAX', '3DMAX', '3DM', 2, 'EU', 'FR', '3dmax.webp', ['#2F6BFF', '#0A1020', '#FFFFFF'], ['mistrl', 'FR', 'LURKER']],
  ['gamerlegion', 'GamerLegion', 'GamerLegion', 'GL', 2, 'EU', 'DE', 'gamerlegion.webp', ['#C8A15A', '#14100A', '#FFFFFF'], ['wislaq', 'PL', 'ENTRY']],
  ['big', 'BIG', 'BIG', 'BIG', 2, 'EU', 'DE', 'big.jpg', ['#E6E6E6', '#101010', '#D7263D'], ['rheinx', 'DE', 'LURKER']],
  ['ence', null, 'ENCE', 'ENCE', 2, 'EU', 'FI', 'ence.png', ['#F2F2F2', '#111315', '#3E8EDE'], ['saimaa', 'FI', 'AWP']],
  ['b8', 'B8', 'B8', 'B8', 2, 'CIS', 'UA', 'b8.webp', ['#F5C518', '#14110A', '#FFFFFF'], ['dnipr0', 'UA', 'LURKER']],
  ['m80', 'M80', 'M80', 'M80', 2, 'NA', 'US', 'm80.webp', ['#7BE04A', '#0D150A', '#FFFFFF'], ['tahoex', 'US', 'LURKER']],
  ['flyquest', 'FlyQuest', 'FlyQuest', 'FLY', 2, 'ASIA', 'AU', 'flyquest.webp', ['#1E9E5A', '#07150D', '#E8D36A'], ['uluru', 'AU', 'ENTRY']],
  ['wildcard', 'Wildcard', 'Wildcard', 'WC', 2, 'NA', 'US', 'wildcard.webp', ['#D64545', '#160A0A', '#FFFFFF'], ['joker5', 'CA', 'AWP']],
  ['9z', '9z', '9z Team', '9Z', 2, 'BR/SA', 'AR', '9z.png', ['#7A3FF2', '#100A1C', '#FFFFFF'], ['plata', 'AR', 'ENTRY']],

  ['legacy', 'Legacy', 'Legacy', 'LGC', 3, 'BR/SA', 'BR', 'legacy.png', ['#D9A441', '#15100A', '#FFFFFF'], ['nogz', 'BR', 'LURKER']],
  ['redcanids', 'RED Canids', 'RED Canids', 'RED', 3, 'BR/SA', 'BR', 'redcanids.png', ['#D50F25', '#15050A', '#FFFFFF'], ['lobin', 'BR', 'ENTRY']],
  ['fluxo', null, 'Fluxo', 'FLX', 3, 'BR/SA', 'BR', 'fluxo.webp', ['#8A2BE2', '#12081C', '#F2F0EA'], ['ruanzk', 'BR', 'ANCHOR']],
  ['oddik', null, 'ODDIK', 'ODK', 3, 'BR/SA', 'BR', 'oddik.png', ['#F26B21', '#170C06', '#FFFFFF'], ['pepeu', 'BR', 'AWP']],
  ['sharks', 'Sharks', 'Sharks', 'SHK', 3, 'BR/SA', 'BR', 'sharks.png', ['#1FA2D6', '#07141B', '#FFFFFF'], ['marezia', 'BR', 'ENTRY']],
  ['bestia', 'BESTIA', 'BESTIA', 'BST', 3, 'BR/SA', 'AR', 'bestia.webp', ['#C72C41', '#16080B', '#FFFFFF'], ['tucux', 'AR', 'LURKER']],
  ['solid', null, 'Solid', 'SLD', 3, 'BR/SA', 'BR', null, ['#3E6BB5', '#0A111D', '#FFFFFF'], ['brunnx', 'BR', 'ENTRY']],
  ['case', null, 'Case', 'CASE', 3, 'BR/SA', 'BR', 'case.png', ['#F0C330', '#15120A', '#FFFFFF'], ['tiaguin', 'BR', 'ANCHOR']],
  ['w7m', null, 'W7M', 'W7M', 3, 'BR/SA', 'BR', 'w7m.png', ['#2BB673', '#08150F', '#FFFFFF'], ['zequin', 'BR', 'LURKER']],
  ['passionua', 'Passion UA', 'Passion UA', 'PUA', 3, 'CIS', 'UA', 'passionua.webp', ['#2D7FF9', '#0A1220', '#F5D327'], ['odesaq', 'UA', 'AWP']],
  ['nemiga', 'Nemiga', 'Nemiga', 'NEM', 3, 'CIS', 'BY', 'nemiga.webp', ['#8E1F2F', '#15080B', '#FFFFFF'], ['minskk', 'BY', 'ANCHOR']],
  ['lynnvision', 'Lynn Vision', 'Lynn Vision', 'LVG', 3, 'ASIA', 'CN', 'lynnvision.webp', ['#4A90D9', '#0A121B', '#FFFFFF'], ['lingyu', 'CN', 'LURKER']],
  ['tyloo', 'TYLOO', 'TYLOO', 'TYL', 3, 'ASIA', 'CN', 'tyloo.png', ['#D7263D', '#17080B', '#FFFFFF'], ['haoran', 'CN', 'ENTRY']],
];

/**
 * As notas do bo3 são relativas ao circuito que cada time joga: um 83 do Tier 3 não é um 83 do Tier 1.
 * O desconto coloca todos na mesma escala.
 */
const TIER_OFFSET: Record<ClubTier, number> = { 1: 0, 2: -3, 3: -6 };

const TIER_FINANCES: Record<ClubTier, { balance: number; spread: number; margin: number }> = {
  1: { balance: 2600, spread: 1900, margin: 55 },
  2: { balance: 700, spread: 500, margin: 24 },
  3: { balance: 170, spread: 210, margin: 11 },
};

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
const pointsForRank = (rank: number) => Math.round(2040 - (rank - 1) * 36);

export function boardExpectationFor(rank: number, isBrazilJourney = false): string {
  if (isBrazilJourney) return 'Sair da cena brasileira e jogar um Major em duas temporadas';
  if (rank <= 5) return 'Título do Major e top 3 no VRS';
  if (rank <= 15) return 'Playoffs do Major e top 12 no VRS';
  if (rank <= 27) return 'Vaga no próximo Major';
  return 'Subir para o Tier 2 e brigar pelo Major';
}

function buildWinrates(seed: string, level: number): Record<MapId, number> {
  const rng = makeRng(seedOf(`${seed}-maps`));
  const rates = MAP_IDS.map(() => clamp(Math.round(50 + (level - 80) * 0.9 + rng() * 26 - 13), 32, 76));
  return Object.fromEntries(MAP_IDS.map((id, i) => [id, rates[i]])) as Record<MapId, number>;
}

function buildClub(row: ClubRow): RealClub {
  const [id, bo3Team, name, tag, tier, region, country, logo, colors, youth] = row;
  const source = bo3Team ? BO3.get(bo3Team) : undefined;
  const curated = CURATED_LINEUPS[id];
  if (!source && !curated) throw new Error(`Clube sem elenco: ${id}`);
  const offset = TIER_OFFSET[tier];
  const roles = source ? assignRoles(source.players) : [];
  const starters = source
    ? source.players.map((p, i) => buildPlayer({
      id: `${id}-${slug(p.nick)}`, nick: p.nick, name: p.name, nationality: p.country, age: ageOf(p.nick),
      role: roles[i], overall: Math.max(66, p.aim + offset), clubId: id, isStarter: true,
    }))
    : curated.players.map(([nick, nationality, role, level]) => buildPlayer({
      id: `${id}-${slug(nick)}`, nick, nationality, age: ageOf(nick), role,
      overall: Math.max(66, level + offset), clubId: id, isStarter: true,
    }));
  const [youthNick, youthCountry, youthRole] = youth;
  const youthSeed = seedOf(`${id}-youth`);
  const prospect = buildPlayer({
    id: `${id}-${slug(youthNick)}`, nick: youthNick, nationality: youthCountry, age: 17 + (youthSeed % 3), role: youthRole,
    overall: { 1: 72, 2: 69, 3: 67 }[tier] + (youthSeed % 3), potential: 82 + (youthSeed % 8),
    clubId: id, isStarter: false, academy: true,
  });
  const players = [...starters.sort((a, b) => PLAYER_ROLES.indexOf(a.role) - PLAYER_ROLES.indexOf(b.role)), prospect];
  const payroll = players.reduce((s, p) => s + p.salaryK, 0);
  const finances = TIER_FINANCES[tier];
  const rng = makeRng(seedOf(`${id}-finances`));
  return {
    id, name, tag, tier, region, country,
    ...(logo ? { logoUrl: `/logos/${logo}` } : {}),
    primaryColor: colors[0], secondaryColor: colors[1], accentColor: colors[2],
    vrsRank: 0, vrsPoints: 0,
    balanceK: Math.round((finances.balance + rng() * finances.spread) / 10) * 10,
    monthlySponsorK: payroll + finances.margin + Math.floor(rng() * finances.margin * 0.5),
    boardExpectation: '',
    mapWinrates: buildWinrates(id, mean(starters.map((p) => p.overall)) + 2),
    form: formOf(FORMS[Math.floor(rng() * FORMS.length)]),
    ...(source?.coach ? { coach: source.coach.nick } : {}),
    rosterSource: source ? 'BO3_2026' : curated.source,
    players,
  };
}

/** Força bruta dos titulares, usada para ordenar o ranking inicial. */
const lineupLevel = (club: RealClub) => mean(club.players.filter((p) => p.isStarter).map((p) => p.overall));

/** 40 clubes em ordem de ranking VRS. Trate como somente leitura: clone antes de simular. */
export const REAL_CLUBS: RealClub[] = CLUB_ROWS.map(buildClub)
  .sort((a, b) => a.tier - b.tier || lineupLevel(b) - lineupLevel(a) || a.name.localeCompare(b.name))
  .map((club, i) => ({
    ...club, vrsRank: i + 1, vrsPoints: pointsForRank(i + 1), boardExpectation: boardExpectationFor(i + 1),
  }));

// ─── Agentes livres do Brasil ────────────────────────────────────────────────

type FreeAgentRow = [nick: string, name: string, age: number, role: PlayerRole, overall: number, potential?: number];

// Jogadores reais. Nome civil só quando está nos dados do repo. Idades aproximadas; a situação de
// agente livre é uma escolha do jogo, não uma informação conferida.
// Quem aparece como titular de um clube (nqz no MIBR, ksloks na Legacy) sai daqui.
const FREE_AGENT_ROWS: FreeAgentRow[] = [
  ['skullz', '', 24, 'LURKER', 79, 84],
  ['lux', 'Lucas Meneghini', 24, 'ANCHOR', 77, 81],
  ['Lucaozy', 'Lucas Neves', 23, 'ENTRY', 76, 81],
  ['coldzera', 'Marcelo David', 32, 'LURKER', 77],
  ['felps', 'João Vasconcellos', 30, 'ENTRY', 74],
  ['boltz', 'Ricardo Prass', 29, 'ANCHOR', 74],
  ['TACO', 'Epitácio de Melo', 31, 'ANCHOR', 71],
  ['WOOD7', 'Adriano Cerato', 30, 'IGL', 75],
  ['Tuurtle', 'Arthur Vieira', 26, 'LURKER', 74],
  ['naitte', 'João Maia', 23, 'AWP', 75, 80],
  ['matios', 'João Guedes', 23, 'ENTRY', 74, 79],
  ['pancc', '', 23, 'ANCHOR', 73, 78],
  ['ponter', 'Gabriel Amaral', 24, 'ANCHOR', 72, 75],
  ['hardzao', 'Wesley Lopes', 28, 'AWP', 74],
  ['PKL', 'Vinicius Coelho', 31, 'IGL', 71],
  ['LUCAS1', 'Lucas Teles', 30, 'ANCHOR', 71],
  ['kNgV-', 'Vito Giuseppe', 34, 'AWP', 72],
  ['KHTEX', '', 29, 'LURKER', 73],
  ['danoco', '', 29, 'IGL', 72],
  ['land1n', '', 28, 'LURKER', 72],
  ['b4rtiN', 'Bruno Câmara', 25, 'ENTRY', 73, 76],
  ['delboNi', '', 27, 'ANCHOR', 71],
  ['mlhzin', '', 21, 'LURKER', 73, 82],
  ['nicks', '', 21, 'ENTRY', 72, 81],
  ['Juve', '', 21, 'ANCHOR', 72, 80],
  ['xand', 'Alexandre Zizi', 30, 'ENTRY', 70],
];

export const FREE_AGENTS_BR: RealPlayer[] = FREE_AGENT_ROWS.map(([nick, name, age, role, overall, potential]) => buildPlayer({
  id: `fa-${slug(nick)}`, nick, name, nationality: 'BR', age, role, overall, potential,
  clubId: FREE_AGENT_CLUB_ID, isStarter: false, contractMonths: 0,
}));

// ─── Academia U-19 ───────────────────────────────────────────────────────────

type ProspectRow = [nick: string, country: string, age: number, role: PlayerRole, overall: number, potential: number];

// Nicks fictícios de propósito: são personagens de 16 a 19 anos com notas inventadas.
const PROSPECT_ROWS: Record<RegionId, ProspectRow[]> = {
  'BR/SA': [
    ['kaduzin', 'BR', 17, 'AWP', 70, 94], ['faiskz', 'BR', 16, 'ENTRY', 67, 93], ['ribas7', 'BR', 18, 'IGL', 69, 89],
    ['mococa', 'BR', 17, 'LURKER', 68, 91], ['nandoz', 'BR', 19, 'ANCHOR', 72, 88], ['pequi', 'BR', 16, 'ENTRY', 66, 90],
    ['zanetti', 'BR', 18, 'AWP', 70, 89], ['guiv4', 'BR', 17, 'ANCHOR', 67, 87], ['jamal', 'BR', 19, 'LURKER', 71, 87],
    ['cerrado', 'BR', 18, 'IGL', 68, 86], ['vitao9', 'BR', 17, 'ENTRY', 69, 92], ['tucupi', 'BR', 16, 'LURKER', 65, 88],
    ['bahiano', 'BR', 19, 'ENTRY', 71, 86], ['dende', 'BR', 18, 'ANCHOR', 68, 85],
    ['gaucho11', 'AR', 18, 'AWP', 69, 88], ['andinox', 'CL', 17, 'ENTRY', 67, 87], ['charrua', 'UY', 18, 'LURKER', 68, 86],
  ],
  EU: [
    ['valkyn', 'SE', 17, 'AWP', 70, 92], ['nyborg', 'DK', 18, 'IGL', 70, 88], ['krakow', 'PL', 17, 'ENTRY', 69, 90],
    ['lyonn', 'FR', 16, 'LURKER', 67, 91], ['tejo', 'PT', 18, 'ANCHOR', 68, 86],
  ],
  CIS: [
    ['burya', 'RU', 16, 'ENTRY', 70, 94], ['steppe', 'KZ', 17, 'AWP', 69, 90], ['kyivsky', 'UA', 18, 'LURKER', 70, 88],
    ['zubr', 'BY', 18, 'ANCHOR', 68, 85],
  ],
  NA: [['mesa', 'US', 17, 'ENTRY', 67, 88], ['yukon', 'CA', 18, 'AWP', 68, 87], ['bayou', 'US', 19, 'IGL', 69, 85]],
  ASIA: [
    ['tengri', 'MN', 17, 'ENTRY', 69, 91], ['longxi', 'CN', 18, 'AWP', 69, 88], ['gobi', 'MN', 16, 'LURKER', 66, 89],
    ['tasman', 'AU', 18, 'ANCHOR', 68, 85],
  ],
};

export const ACADEMY_PROSPECTS_POOL: AcademyProspect[] = (Object.entries(PROSPECT_ROWS) as [RegionId, ProspectRow[]][])
  .flatMap(([region, rows]) => rows.map(([nick, nationality, age, role, overall, potential]) => ({
    ...buildPlayer({
      id: `u19-${slug(nick)}`, nick, nationality, age, role, overall, potential,
      clubId: ACADEMY_POOL_CLUB_ID, isStarter: false, contractMonths: 0, academy: true,
    }),
    region,
  })));

/** Só os brasileiros da base U-19. */
export const ACADEMY_PROSPECTS_BR: AcademyProspect[] = ACADEMY_PROSPECTS_POOL.filter((p) => p.nationality === 'BR');

// ─── Consultas ───────────────────────────────────────────────────────────────

/** Passe os clubes da carreira para consultar o save em vez do banco original. */
export function getClubById(id: string, clubs: RealClub[] = REAL_CLUBS): RealClub | undefined {
  return clubs.find((c) => c.id === id);
}

/** Elencos dos clubes e agentes livres do Brasil. */
export function getAllRealPlayers(): RealPlayer[] {
  return [...REAL_CLUBS.flatMap((c) => c.players), ...FREE_AGENTS_BR];
}

// ─── Clube próprio ───────────────────────────────────────────────────────────

const REGION_YOUTH: Record<RegionId, { country: string; nicks: string[] }> = {
  'BR/SA': { country: 'BR', nicks: ['juca', 'tonhao', 'bentin', 'zeca', 'sabia', 'caju', 'mandaka', 'piata'] },
  EU: { country: 'DE', nicks: ['falk', 'jonte', 'mirek', 'dario', 'lasse', 'emil0', 'taavi', 'orsol'] },
  CIS: { country: 'KZ', nicks: ['arman', 'sokol', 'radik', 'tolik', 'zhenya', 'mirza', 'danko', 'oskol'] },
  NA: { country: 'US', nicks: ['tucker', 'reno', 'blaze', 'dakota', 'huck', 'mason', 'ridge', 'colt'] },
  ASIA: { country: 'MN', nicks: ['bataar', 'temuul', 'jinho', 'weilan', 'sora', 'naran', 'kaito', 'minh'] },
};

/** Jovem fictício para completar elenco. serial diferencia os vários de um mesmo clube. */
export function createYouthPlayer(
  clubId: string, region: RegionId, role: PlayerRole, serial: string | number, isStarter = false,
): RealPlayer {
  const id = `youth-${clubId}-${serial}`;
  const seed = seedOf(id);
  const { country, nicks } = REGION_YOUTH[region];
  return buildPlayer({
    id, nick: `${nicks[seed % nicks.length]}${10 + (seed % 89)}`, nationality: country, age: 17 + (seed % 3), role,
    overall: 66 + (seed % 4), potential: 78 + (seed % 8), clubId, isStarter, contractMonths: 24, academy: true,
  });
}

export interface ClubColors {
  primary: string;
  secondary: string;
  accent?: string;
}

/** Melhor agente livre de cada função até este nível entra no clube novo da região BR/SA. */
const CUSTOM_ROSTER_MAX_OVERALL = 74;

/**
 * Clube criado pelo jogador, no fim do ranking. Em BR/SA o elenco vem dos agentes livres (o save
 * precisa tirá-los do mercado); nas outras regiões, de jovens fictícios.
 */
export function createCustomClub(
  name: string, tag: string, region: RegionId, colors: ClubColors, isBrazilJourney = false,
): RealClub {
  const home: RegionId = isBrazilJourney ? 'BR/SA' : region;
  const id = `custom-${slug(tag) || slug(name) || 'clube'}`;
  const starters = PLAYER_ROLES.map((role, i) => {
    if (home !== 'BR/SA') return createYouthPlayer(id, home, role, i, true);
    const [signing] = FREE_AGENTS_BR
      .filter((p) => p.role === role && p.overall <= CUSTOM_ROSTER_MAX_OVERALL)
      .sort((a, b) => b.overall - a.overall);
    const base = structuredClone(signing);
    return {
      ...base, clubId: id, isStarter: true, contractMonths: 18,
      buyoutK: marketBuyoutK(base.overall, base.potential, 18, base.salaryK),
    };
  });
  const players = [...starters, createYouthPlayer(id, home, 'ENTRY', 'base')];
  const payroll = players.reduce((s, p) => s + p.salaryK, 0);
  const rank = REAL_CLUBS.length;
  return {
    id, name: name.trim() || 'Novo Clube', tag: (tag.trim() || 'NEW').toUpperCase().slice(0, 5), tier: 3,
    region: home, country: REGION_YOUTH[home].country,
    primaryColor: colors.primary, secondaryColor: colors.secondary, accentColor: colors.accent ?? '#F2F0EA',
    vrsRank: rank, vrsPoints: pointsForRank(rank),
    balanceK: isBrazilJourney ? 180 : 240,
    monthlySponsorK: payroll + (isBrazilJourney ? 10 : 14),
    boardExpectation: boardExpectationFor(rank, isBrazilJourney),
    mapWinrates: buildWinrates(id, 72),
    form: [],
    rosterSource: 'CUSTOM',
    players,
  };
}
