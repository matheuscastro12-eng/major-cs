// Clubes e jogadores reais de CS2. A ordem do mundo é o ranking oficial da Valve (VRS_2026_12_07). Os elencos dos clubes
// principais vêm de src/data/bo3-2026.json; o que não está lá fica em CURATED_LINEUPS, com a origem em rosterSource. O resto
// do circuito está em circuitClubs.ts e circuit.json. Overall, função e números de cada titular vêm da estatística de
// verdade: playerRatings.json, gerado por scripts/v3-ratings.mts.
// O JSON é grande: importe este módulo de uma tela carregada com lazy().
// O atributo de tipo deixa o servidor PvP (Node puro) importar este módulo.
import agesJson from '../../data/bo3-ages.json' with { type: 'json' };
import bo3Json from '../../data/bo3-2026.json' with { type: 'json' };
import { makeRng } from '../../engine/rng.ts';
import type { Rng } from '../../engine/rng.ts';
import type { FormResult, MapId, PlayerAttributes, PlayerRole, PlayerStats } from '../types.ts';
import type { CrestLook } from './crest.ts';
import circuitJson from './circuit.json' with { type: 'json' };
import { CIRCUIT_CLUBS } from './circuitClubs.ts';
import type { CircuitClub } from './circuitClubs.ts';
import { MAP_IDS } from './maps.ts';
import ratingsJson from './playerRatings.json' with { type: 'json' };

export type RegionId = 'BR/SA' | 'EU' | 'CIS' | 'NA' | 'ASIA';
export type ClubTier = 1 | 2 | 3;

/** O que não está aqui joga na Europa. */
const NATIONS: Record<Exclude<RegionId, 'EU'>, string[]> = {
  'BR/SA': ['BR', 'AR', 'UY', 'CL', 'PE', 'CO', 'PY', 'BO', 'EC', 'VE', 'GT'],
  CIS: ['RU', 'UA', 'KZ', 'BY', 'UZ', 'AM', 'AZ', 'KG', 'GE'],
  NA: ['US', 'CA', 'MX'],
  ASIA: ['CN', 'MN', 'JP', 'KR', 'AU', 'NZ', 'IN', 'ID', 'MY', 'PK', 'JO', 'LB', 'SA', 'IQ', 'PS'],
};
/** Região de quem não tem clube, pela nacionalidade. */
export const regionOfNation = (nationality: string): RegionId =>
  (Object.keys(NATIONS) as (keyof typeof NATIONS)[]).find((r) => NATIONS[r].includes(nationality.toUpperCase())) ?? 'EU';

export interface RealPlayer {
  id: string;
  nick: string;
  /** Nome civil, quando a fonte traz. */
  name?: string;
  /** ISO de duas letras, maiúsculo. */
  nationality: string;
  age: number;
  /** A ficha pública não traz a idade: esta é uma estimativa, e a tela diz isso com um "~". */
  ageGuess?: boolean;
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
  /** O escudo que a pessoa desenhou para o clube dela. Com ele, o arquivo não entra. */
  crest?: CrestLook;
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
  /** Sem os cinco: o técnico ainda monta a linha, e ninguém tapa as vagas por ele. */
  building?: true;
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

/** Quem tem estatística usa o próprio perfil. Quem não tem, uma variação pequena e fixa. */
function buildAttributes(rng: Rng, role: PlayerRole, overall: number, shape?: number[]): PlayerAttributes {
  return ROLE_DELTAS[role].map((d, i) => {
    const vary = rng() * 4 - 2;
    return clamp(Math.round(overall + d + (shape?.[i] ?? vary)), 35, 99);
  }) as PlayerAttributes;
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

/** O sorteio roda sempre, para contrato, moral e forma do mesmo jogador não mudarem. */
const withRealStats = (drawn: PlayerStats, real?: PlayerStats) => real ?? drawn;

/** Salário de mercado, em milhares de USD por mês. */
export function marketSalaryK(overall: number): number {
  return Math.max(1, Math.round(2 * 1.125 ** (overall - 66)));
}

export function marketBuyoutK(overall: number, potential: number, contractMonths: number, salaryK: number): number {
  if (contractMonths <= 0) return 0;
  const upside = 1 + Math.max(0, potential - overall) * 0.06;
  return Math.max(10, Math.round((salaryK * (12 + contractMonths * 0.7) * upside) / 5) * 5);
}

/** Craque é raro: até 84 vale a conta do contrato, e daí para cima cada ponto custa mais que o anterior. */
export const starShare = (overall: number): number => {
  const over = Math.max(0, overall - 84);
  return 1 + 0.12 * over + 0.028 * over ** 2;
};
/** Quanto o circuito paga por ele: a multa do contrato e, no craque, o que ele vale a mais. */
export const worthK = (player: Pick<RealPlayer, 'buyoutK' | 'overall'>): number => Math.round(player.buyoutK * starShare(player.overall));

function potentialFor(overall: number, age: number): number {
  const room = age <= 18 ? 10 : age <= 20 ? 7 : age <= 22 ? 5 : age <= 24 ? 3 : age <= 26 ? 1 : 0;
  // Quem já decide contra a elite antes dos 23 vai mais longe. Quem joga na base do circuito ainda cresce um pouco, sem virar titular de elite.
  return clamp(overall + room + (age <= 22 && overall >= 84 ? 1 : 0), Math.min(72, overall + 6), 97);
}

const FORMS = ['VVDVV', 'VDVVD', 'DVVDV', 'VDDVV', 'DVDVD', 'DDVDV', 'VVVDV'];
const formOf = (text: string) => text.split('') as FormResult[];

export interface PlayerSeed {
  id: string;
  nick: string;
  name?: string;
  nationality: string;
  age: number;
  ageGuess?: boolean;
  role: PlayerRole;
  overall: number;
  potential?: number;
  clubId: string;
  isStarter: boolean;
  /** 0 = sem contrato. */
  contractMonths?: number;
  academy?: boolean;
  /** Números de verdade, quando a fonte tem. */
  stats?: PlayerStats;
  /** Perfil de verdade: quanto cada atributo foge do normal da função. */
  shape?: number[];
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
    ...(seed.ageGuess ? { ageGuess: true } : {}),
    role: seed.role,
    overall,
    potential,
    attributes: buildAttributes(rng, seed.role, overall, seed.shape),
    stats: withRealStats(buildStats(rng, seed.role, overall), seed.stats),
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

interface Bo3Player { nick: string; name?: string; country: string }
interface Bo3Team { team: string; honors?: string; coach?: { nick: string }; players: Bo3Player[] }

const BO3 = new Map((bo3Json as unknown as Bo3Team[]).map((t) => [t.team, t]));
const BO3_AGES = new Map(Object.entries(agesJson as Record<string, { age: number }>).map(([nick, { age }]) => [nick.toLowerCase(), age]));

/** Idades que faltam ou estão erradas no arquivo do bo3 (aproximadas pelo ano de nascimento). Lucky e koala têm xará lá. */
const AGE_FIXES: Record<string, number> = {
  frozen: 24, mezii: 28, xelex: 18, '910': 24, phzy: 23, ryu: 20, hypex: 20, saffee: 31, chelo: 28, VINI: 27,
  noway: 21, decenty: 23, jks: 31, INS: 28, story: 24, ultimate: 24, sdy: 29, JT: 27, try: 21, drop: 22,
  kauez: 23, chayJESUS: 28, Westmelon: 26, s1zzi: 19, buda: 22, zevy: 22, kye: 23, exit: 30, righi: 24,
  nettik: 24, Vexite: 24, Swisher: 26, steel: 32, RCF: 32, yepz: 28, souz4h: 26, muSh: 25,
  AntoN: 23, Lucky: 28, koala: 21, cairne: 23, xKacpersky: 20, Jorko: 18, b1st: 18, AquaRS: 19, tO0RO: 19, maxxkor: 24,
  sFade8: 22, tenzy: 21, AW: 20, kashl1d: 18, taioba: 18, sagui7: 18, lesavik: 18, taiga11: 18, halvorn: 18, bozdag: 18, reNTU: 20,
  adamS: 25, bnox: 26, Joey: 19, puuha: 19, KAISER: 25, pepe: 21, urban0: 22, zock: 24, lux: 24, ponter: 25,
};

function ageOf(nick: string): Pick<PlayerSeed, 'age' | 'ageGuess'> {
  const age = AGE_FIXES[nick] ?? BO3_AGES.get(nick.toLowerCase());
  return age ? { age } : { age: 20 + (seedOf(nick) % 7), ageGuess: true };
}
export const ageText = (p: Pick<RealPlayer, 'age' | 'ageGuess'>): string => `${p.ageGuess ? '~' : ''}${p.age}`;

/**
 * Titular real que ainda não tem 18 anos dá lugar a um jovem fictício: não atribuímos nota a menor de idade.
 * A Sangal também tem um, direto em CURATED_LINEUPS.
 */
const UNDER_18: Record<string, Bo3Player> = {
  mazay: { nick: 'halvorn', country: 'GB' }, gtw: { nick: 'taioba', country: 'BR' }, Rkzinho: { nick: 'sagui7', country: 'BR' },
  xeedo: { nick: 'lesavik', country: 'BY' }, qw1nk1: { nick: 'taiga11', country: 'RU' },
};
/** Quem já esteve no jogo antes dessa troca: a chave antiga, que carta e save guardam, passa a ser do jovem fictício. */
export const STAND_INS: Record<string, string> = {
  'pain-gtw': 'pain-taioba', 'pain-rkzinho': 'pain-sagui7', 'k27-xeedo': 'k27-lesavik', 'k27-qw1nk1': 'k27-taiga11',
};

/** Clubes fora do bo3-2026.json, na ordem capitão, AWP, entry, lurker e âncora. */
const CURATED_LINEUPS: Record<string, { source: RosterSource; players: [nick: string, country: string][] }> = {
  luminosity: { source: 'WEB_2026', players: [['lux', 'BR'], ['afro', 'FR'], ['AZUWU', 'GB'], ['Rainwaker', 'BG'], ['yxngstxr', 'SE']] },
  sangal: { source: 'WEB_2026', players: [['puuha', 'FI'], ['bozdag', 'TR'], ['bnox', 'PL'], ['adamS', 'RO'], ['Joey', 'ES']] },
  bountyhunters: { source: 'WEB_2026', players: [['ponter', 'BR'], ['KAISER', 'AR'], ['urban0', 'BR'], ['pepe', 'BR'], ['zock', 'UY']] },
  ence: { source: 'WEB_2026', players: [['teme', 'FI'], ['Schwarz', 'FI'], ['HENU', 'FI'], ['joeski', 'GB'], ['millert', 'FI']] },
  fluxo: { source: 'WEB_2026', players: [['exit', 'BR'], ['zevy', 'BR'], ['kye', 'BR'], ['dav1deuS', 'CL'], ['Ltz', 'BR']] },
  oddik: { source: 'WEB_2026', players: [['righi', 'AR'], ['nardes', 'BR'], ['NEKIZ', 'BR'], ['Ceruttera', 'BR'], ['diozera', 'BR']] },
  solid: { source: 'HISTORICO', players: [['muSh', 'BR'], ['AntoN', 'BR'], ['Flasky', 'BR'], ['davesoN', 'BR'], ['misfit', 'BR']] },
  case: { source: 'HISTORICO', players: [['steel', 'BR'], ['RCF', 'BR'], ['yepz', 'BR'], ['souz4h', 'BR'], ['ckzao', 'BR']] },
  w7m: { source: 'HISTORICO', players: [['stormzyn', 'BR'], ['t9rnay', 'BR'], ['fokiu', 'BR'], ['zede', 'BR'], ['realziN', 'BR']] },
};

/**
 * Nota, função, números e perfil de cada jogador real, pela chave do jogador. w é a nota e a função que ele tinha
 * antes de 24/12/2026: só serve para corrigir save antigo (ratingsRebase.ts).
 */
export interface PlayerRating {
  o: number;
  r: PlayerRole;
  s?: [rating: number, adr: number, kast: number, impact: number];
  /** A cada mil rounds: primeiras kills, kills de troca e dano de granada. Só quem tem 300 rounds ou mais no ano. */
  h?: [opening: number, trade: number, nade: number];
  d?: number[];
  w: [overall: number, role: PlayerRole];
}
export const PLAYER_RATINGS = ratingsJson as unknown as Record<string, PlayerRating>;

/** O que o buildPlayer precisa saber de um jogador real. */
export function realSeed(id: string): Pick<PlayerSeed, 'role' | 'overall' | 'stats' | 'shape'> | null {
  const row = PLAYER_RATINGS[id];
  if (!row) return null;
  const [rating, adr, kast, impact] = row.s ?? [];
  return { role: row.r, overall: row.o, ...(row.s ? { stats: { rating: rating!, adr: adr!, kast: kast!, impact: impact! } } : {}), ...(row.d ? { shape: row.d } : {}) };
}

// ─── Clubes ──────────────────────────────────────────────────────────────────

type ClubRow = [
  id: string, bo3Team: string | null, name: string, tag: string, tier: ClubTier, region: RegionId, country: string,
  logo: string | null, colors: [primary: string, secondary: string, accent: string],
  youth: [nick: string, country: string, role: PlayerRole],
];

// O jovem de cada clube é fictício: não atribuímos notas a menores de idade reais.
const CLUB_ROWS: ClubRow[] = [
  ['mouz', 'MOUZ', 'MOUZ', 'MOUZ', 1, 'EU', 'DE', 'mouz.png', ['#E5002B', '#170609', '#FFFFFF'], ['keltos', 'DE', 'ANCHOR']],
  ['furia', 'FURIA', 'FURIA', 'FURIA', 1, 'BR/SA', 'BR', 'furia.png', ['#F2F2F2', '#0B0B0C', '#8C8F96'], ['trovz', 'BR', 'ENTRY']],
  ['vitality', 'Vitality', 'Vitality', 'VIT', 1, 'EU', 'FR', 'vitality.png', ['#F7D417', '#14120A', '#FFFFFF'], ['lioraz', 'FR', 'ENTRY']],
  ['betboom', 'BetBoom', 'BetBoom Team', 'BB', 1, 'CIS', 'RU', 'betboom.webp', ['#FF4655', '#170709', '#FFFFFF'], ['kolvan', 'RU', 'LURKER']],
  ['spirit', 'Spirit', 'Team Spirit', 'TS', 1, 'CIS', 'RU', 'spirit.png', ['#8FA3B8', '#0E141B', '#F2F5F8'], ['vetrox', 'RU', 'LURKER']],
  ['aurora', 'Aurora', 'Aurora', 'AUR', 1, 'EU', 'TR', 'aurora.webp', ['#2BD4C4', '#071917', '#F2F0EA'], ['bozkr', 'TR', 'ENTRY']],
  ['navi', 'Natus Vincere', 'NAVI', 'NAVI', 1, 'CIS', 'UA', 'navi.png', ['#FFEE00', '#12120C', '#FFFFFF'], ['zorian', 'UA', 'ENTRY']],
  ['falcons', 'Falcons', 'Team Falcons', 'FLC', 1, 'EU', 'SA', 'falcons.png', ['#00B26A', '#06170F', '#FFFFFF'], ['saqr1', 'SA', 'ENTRY']],
  ['mongolz', 'The MongolZ', 'The MongolZ', 'MGLZ', 1, 'ASIA', 'MN', 'mongolz.png', ['#C9A24B', '#17110A', '#D9342B'], ['altan9', 'MN', 'ANCHOR']],
  ['fut', 'FUT', 'FUT Esports', 'FUT', 1, 'EU', 'TR', 'fut.webp', ['#F2F2F2', '#0D1016', '#E3173E'], ['efekan', 'TR', 'ENTRY']],
  ['g2', 'G2', 'G2 Esports', 'G2', 1, 'EU', 'DE', 'g2.png', ['#D8DADF', '#101114', '#E4002B'], ['balkan7', 'RS', 'LURKER']],
  ['nemiga', 'Nemiga', 'Nemiga', 'NEM', 1, 'CIS', 'BY', 'nemiga.webp', ['#8E1F2F', '#15080B', '#FFFFFF'], ['minskk', 'BY', 'ANCHOR']],
  ['1win', '1win', '1win', '1W', 1, 'CIS', 'RU', '1win.webp', ['#2E7BFF', '#0A1120', '#FFFFFF'], ['sturmq', 'RU', 'ANCHOR']],
  ['nip', 'Ninjas in Pyjamas', 'Ninjas in Pyjamas', 'NIP', 1, 'EU', 'SE', 'nip.webp', ['#B89A6A', '#14100C', '#FFFFFF'], ['haldor', 'SE', 'AWP']],
  ['parivision', 'PARIVISION', 'PARIVISION', 'PRV', 1, 'CIS', 'RU', 'parivision.webp', ['#5B6CFF', '#0B0D1C', '#FFFFFF'], ['taigax', 'RU', 'ENTRY']],
  ['legacy', 'Legacy', 'Legacy', 'LGC', 1, 'BR/SA', 'BR', 'legacy.png', ['#D9A441', '#15100A', '#FFFFFF'], ['nogz', 'BR', 'LURKER']],

  ['astralis', 'Astralis', 'Astralis', 'AST', 2, 'EU', 'DK', 'astralis.png', ['#F4002D', '#17060A', '#FFFFFF'], ['fjordm', 'DK', 'LURKER']],
  ['100thieves', '100 Thieves', '100 Thieves', '100T', 2, 'EU', 'US', '100thieves.webp', ['#EE2737', '#14080A', '#FFFFFF'], ['bjarkn', 'DK', 'ENTRY']],
  ['liquid', 'Liquid', 'Team Liquid', 'TL', 2, 'NA', 'US', 'liquid.png', ['#1F5FBF', '#0A1526', '#FFFFFF'], ['redwd', 'US', 'ENTRY']],
  ['big', 'BIG', 'BIG', 'BIG', 2, 'EU', 'DE', 'big.jpg', ['#E6E6E6', '#101010', '#D7263D'], ['rheinx', 'DE', 'LURKER']],
  ['mibr', 'MIBR', 'MIBR', 'MIBR', 2, 'BR/SA', 'BR', 'mibr.png', ['#1B1B1B', '#D8D8D8', '#C9A24B'], ['ventu', 'BR', 'LURKER']],
  ['fnatic', 'fnatic', 'fnatic', 'FNC', 2, 'EU', 'GB', 'fnatic.png', ['#FF5900', '#170C05', '#FFFFFF'], ['wexlo', 'GB', 'LURKER']],
  ['b8', 'B8', 'B8', 'B8', 2, 'CIS', 'UA', 'b8.webp', ['#F5C518', '#14110A', '#FFFFFF'], ['dnipr0', 'UA', 'LURKER']],
  ['heroic', 'HEROIC', 'HEROIC', 'HERO', 2, 'EU', 'DK', 'heroic.png', ['#D9B26A', '#15110A', '#FFFFFF'], ['skarnn', 'DK', 'ANCHOR']],
  ['flyquest', 'FlyQuest', 'FlyQuest', 'FLY', 2, 'ASIA', 'AU', 'flyquest.webp', ['#1E9E5A', '#07150D', '#E8D36A'], ['uluru', 'AU', 'ENTRY']],
  ['eternalfire', 'Eternal Fire', 'Eternal Fire', 'EF', 2, 'EU', 'TR', 'eternalfire.webp', ['#E04A2F', '#160A08', '#FFFFFF'], ['atesh7', 'TR', 'ENTRY']],
  ['hotu', 'HOTU', 'HOTU', 'HOTU', 2, 'CIS', 'RU', 'hotu.webp', ['#BFC5CE', '#0F1115', '#6C7480'], ['severny', 'RU', 'AWP']],
  ['m80', 'M80', 'M80', 'M80', 2, 'NA', 'US', 'm80.webp', ['#7BE04A', '#0D150A', '#FFFFFF'], ['tahoex', 'US', 'LURKER']],
  ['sinners', 'SINNERS', 'SINNERS', 'SIN', 2, 'EU', 'CZ', 'sinners.webp', ['#E4474F', '#130E10', '#D9DBDF'], ['praguez', 'CZ', 'ENTRY']],
  ['luminosity', null, 'Luminosity', 'LG', 2, 'EU', 'CA', 'luminosity.webp', ['#37B8E6', '#07141B', '#FFFFFF'], ['marenx', 'SE', 'ANCHOR']],
  ['faze', 'FaZe', 'FaZe Clan', 'FAZE', 2, 'EU', 'US', 'faze.png', ['#E43D30', '#140807', '#FFFFFF'], ['nordvik', 'NO', 'ENTRY']],
  ['magic', 'magic', 'magic', 'MGC', 2, 'CIS', 'RU', 'magic.webp', ['#9A4FD0', '#120A19', '#FFE14D'], ['volsheb', 'RU', 'LURKER']],
  ['virtuspro', 'Virtus.pro', 'Virtus.pro', 'VP', 2, 'CIS', 'RU', 'virtuspro.png', ['#FF6A13', '#190C05', '#FFFFFF'], ['medvd', 'RU', 'ANCHOR']],
  // Os cinco da Sharks jogam pela DENDELE desde julho de 2026. A chave antiga fica: é ela que está nos saves e nas cartas.
  ['sharks', 'Sharks', 'DENDELE', 'DEN', 2, 'BR/SA', 'BR', 'dendele.webp', ['#F2B632', '#141B2D', '#FFFFFF'], ['marezia', 'BR', 'ENTRY']],
  ['sangal', null, 'Sangal', 'SNG', 2, 'EU', 'TR', 'sangal.webp', ['#C23B2E', '#150908', '#E9B44C'], ['anadol', 'TR', 'ENTRY']],
  ['imperial', 'Imperial', 'Imperial', 'IMP', 2, 'BR/SA', 'BR', 'imperial.png', ['#1E8E5A', '#07150E', '#E8C15A'], ['dudzz', 'BR', 'ENTRY']],

  // O elenco inteiro da 3DMAX foi para a Envy em setembro de 2026. A chave antiga fica, como na DENDELE.
  ['3dmax', '3DMAX', 'Envy', 'NV', 3, 'EU', 'FR', 'envy.webp', ['#3D6BFF', '#0A0F20', '#FFFFFF'], ['mistrl', 'FR', 'LURKER']],
  ['jijiehao', 'JiJieHao', 'JiJieHao', 'JJH', 3, 'EU', 'CN', 'jijiehao.webp', ['#F0B62C', '#14110A', '#3FB6C8'], ['qilinz', 'CN', 'ENTRY']],
  ['k27', 'K27', 'K27', 'K27', 3, 'CIS', 'RU', 'k27.webp', ['#E0142D', '#15070A', '#FFFFFF'], ['taezhny', 'RU', 'ANCHOR']],
  ['gamerlegion', 'GamerLegion', 'GamerLegion', 'GL', 3, 'EU', 'DE', 'gamerlegion.webp', ['#C8A15A', '#14100A', '#FFFFFF'], ['wislaq', 'PL', 'ENTRY']],
  ['wildcard', 'Wildcard', 'Wildcard', 'WC', 3, 'NA', 'US', 'wildcard.webp', ['#D64545', '#160A0A', '#FFFFFF'], ['joker5', 'CA', 'AWP']],
  ['9z', '9z', '9z Team', '9Z', 3, 'BR/SA', 'AR', '9z.png', ['#7A3FF2', '#100A1C', '#FFFFFF'], ['plata', 'AR', 'ENTRY']],
  ['lynnvision', 'Lynn Vision', 'Lynn Vision', 'LVG', 3, 'ASIA', 'CN', 'lynnvision.webp', ['#4A90D9', '#0A121B', '#FFFFFF'], ['lingyu', 'CN', 'LURKER']],
  ['bestia', 'BESTIA', 'BESTIA', 'BST', 3, 'BR/SA', 'AR', 'bestia.webp', ['#C72C41', '#16080B', '#FFFFFF'], ['tucux', 'AR', 'LURKER']],
  ['nrg', 'NRG', 'NRG', 'NRG', 3, 'NA', 'US', 'nrg.webp', ['#FF4E1F', '#170B06', '#FFFFFF'], ['sandiez', 'US', 'ENTRY']],
  ['pain', 'paiN', 'paiN Gaming', 'PAIN', 3, 'BR/SA', 'BR', 'pain.png', ['#E10600', '#120404', '#FFFFFF'], ['caiqx', 'BR', 'AWP']],
  ['tyloo', 'TYLOO', 'TYLOO', 'TYL', 3, 'ASIA', 'CN', 'tyloo.png', ['#D7263D', '#17080B', '#FFFFFF'], ['haoran', 'CN', 'ENTRY']],
  ['galorys', 'Galorys', 'Galorys', 'GLR', 3, 'BR/SA', 'BR', 'galorys.webp', ['#E23B2E', '#150908', '#FFFFFF'], ['galinho9', 'BR', 'ENTRY']],
  ['shinden', 'ShindeN', 'ShindeN', 'SHN', 3, 'BR/SA', 'AR', 'shinden.webp', ['#E8E8EA', '#0E0F12', '#8E939C'], ['pampaz', 'AR', 'LURKER']],
  ['bountyhunters', null, 'Bounty Hunters', 'BHE', 3, 'BR/SA', 'BR', 'bountyhunters.webp', ['#F5D300', '#14120A', '#FFFFFF'], ['matrero', 'AR', 'ENTRY']],
];

/** O time acabou ou parou antes de 07/12/2026. Só vive em carta do Ultimate e em save antigos. */
const FORMER_ROWS: ClubRow[] = [
  // Pausou o CS em 10/11/2026 e dispensou zevy, kye e Ltz.
  ['fluxo', null, 'Fluxo', 'FLX', 3, 'BR/SA', 'BR', 'fluxo.webp', ['#8A2BE2', '#12081C', '#F2F0EA'], ['ruanzk', 'BR', 'ANCHOR']],
  ['passionua', 'Passion UA', 'Passion UA', 'PUA', 3, 'CIS', 'UA', 'passionua.webp', ['#2D7FF9', '#0A1220', '#F5D327'], ['odesaq', 'UA', 'AWP']],
  ['redcanids', 'RED Canids', 'RED Canids', 'RED', 3, 'BR/SA', 'BR', 'redcanids.png', ['#D50F25', '#15050A', '#FFFFFF'], ['lobin', 'BR', 'ENTRY']],
  ['ence', null, 'ENCE', 'ENCE', 3, 'EU', 'FI', 'ence.png', ['#F2F2F2', '#111315', '#3E8EDE'], ['saimaa', 'FI', 'AWP']],
  ['oddik', null, 'ODDIK', 'ODK', 3, 'BR/SA', 'BR', 'oddik.png', ['#F26B21', '#170C06', '#FFFFFF'], ['pepeu', 'BR', 'AWP']],
  ['solid', null, 'Solid', 'SLD', 3, 'BR/SA', 'BR', null, ['#3E6BB5', '#0A111D', '#FFFFFF'], ['brunnx', 'BR', 'ENTRY']],
  ['case', null, 'Case', 'CASE', 3, 'BR/SA', 'BR', 'case.png', ['#F0C330', '#15120A', '#FFFFFF'], ['tiaguin', 'BR', 'ANCHOR']],
  ['w7m', null, 'W7M', 'W7M', 3, 'BR/SA', 'BR', 'w7m.png', ['#2BB673', '#08150F', '#FFFFFF'], ['zequin', 'BR', 'LURKER']],
];

/**
 * Posição e pontos de cada clube no ranking oficial da Valve de 07/12/2026, o último antes do fim do Major de Singapura:
 * github.com/ValveSoftware/counter-strike_regional_standings, live/2026/standings_global_2026_12_07.md.
 */
const MAIN_VRS: Record<string, [rank: number, points: number]> = {
  mouz: [1, 1959], furia: [2, 1938], vitality: [3, 1863], betboom: [4, 1846], spirit: [5, 1845], aurora: [6, 1790], navi: [7, 1762],
  falcons: [8, 1740], mongolz: [9, 1716], fut: [10, 1678], g2: [11, 1643], nemiga: [12, 1626], '1win': [13, 1600], nip: [14, 1574],
  parivision: [15, 1567], legacy: [16, 1557], astralis: [17, 1554], '100thieves': [18, 1541], liquid: [19, 1528], big: [20, 1503],
  mibr: [21, 1488], fnatic: [22, 1478], b8: [23, 1453], heroic: [24, 1453], flyquest: [25, 1452], eternalfire: [26, 1450], hotu: [27, 1438],
  m80: [28, 1404], sinners: [29, 1401], luminosity: [30, 1400], faze: [31, 1393], magic: [32, 1383], virtuspro: [33, 1377], sharks: [34, 1363],
  sangal: [35, 1357], imperial: [36, 1357], '3dmax': [37, 1338], jijiehao: [38, 1337], k27: [39, 1328], gamerlegion: [40, 1325],
  wildcard: [41, 1314], '9z': [43, 1308], lynnvision: [44, 1308], bestia: [48, 1250], nrg: [56, 1219], pain: [58, 1212], tyloo: [60, 1204],
  galorys: [78, 1074], shinden: [98, 998], bountyhunters: [106, 969],
};

/** Um clube do circuito no arquivo gerado: posição e pontos na Valve, e os cinco titulares. A chave é a da estatística. */
interface CircuitRow {
  vrs: [rank: number, points: number];
  coach?: string;
  players: [nick: string, country: string, age: number | null, name?: string | null, key?: string | null][];
}
export const CIRCUIT = circuitJson as unknown as Record<string, CircuitRow>;
export const VRS_2026_12_07: Record<string, [rank: number, points: number]> = {
  ...MAIN_VRS, ...Object.fromEntries(Object.entries(CIRCUIT).map(([id, { vrs }]) => [id, vrs])),
};

interface Finances { balance: number; spread: number; margin: number }
const TIER_FINANCES: Record<ClubTier, Finances> = {
  1: { balance: 2600, spread: 1900, margin: 55 },
  2: { balance: 700, spread: 500, margin: 24 },
  3: { balance: 170, spread: 210, margin: 11 },
};
/** Do meio da lista para baixo o dinheiro acaba junto com a exposição. */
const financesAt = (rank: number): Finances =>
  (rank <= 60 ? TIER_FINANCES[3] : rank <= 130 ? { balance: 110, spread: 130, margin: 8 } : { balance: 60, spread: 80, margin: 5 });

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
/**
 * Pontos com que o clube começa. A lista da Valve é mais apertada no topo do que o ritmo de pontos do jogo: a distância
 * até o 41º é esticada, para uma semana boa continuar valendo mais ou menos uma posição em qualquer altura da tabela.
 */
const startPoints = (official: number) => Math.max(50, Math.round(official >= 1314 ? 1959 - (1959 - official) * 1.6 : official - 387));

/** A posição que a diretoria pede para daqui a uma temporada, a partir de onde o clube está. */
export const yearGoal = (rank: number): number =>
  (rank <= 5 ? 3 : rank <= 16 ? 12 : rank <= 27 ? 18 : rank <= 36 ? 27 : rank <= 50 ? 36 : rank <= 75 ? 50 : rank <= 100 ? 70 : rank <= 130 ? 90 : 110);

export function boardExpectationFor(rank: number, isBrazilJourney = false): string {
  if (isBrazilJourney) return 'Sair da cena brasileira e jogar um Major em duas temporadas';
  if (rank <= 5) return 'Título do Major e top 3 no VRS';
  if (rank <= 16) return 'Playoffs do Major e top 12 no VRS';
  if (rank <= 36) return 'Vaga no próximo Major';
  return rank <= 50 ? 'Subir para o Tier 2 e brigar pelo Major' : `Atingir o top ${yearGoal(rank)} do VRS`;
}

export function buildWinrates(seed: string, level: number): Record<MapId, number> {
  const rng = makeRng(seedOf(`${seed}-maps`));
  const rates = MAP_IDS.map(() => clamp(Math.round(50 + (level - 80) * 0.9 + rng() * 26 - 13), 32, 76));
  return Object.fromEntries(MAP_IDS.map((id, i) => [id, rates[i]])) as Record<MapId, number>;
}

// ─── Jovens da base ──────────────────────────────────────────────────────────

const REGION_YOUTH: Record<RegionId, { country: string; nicks: string[] }> = {
  'BR/SA': { country: 'BR', nicks: ['juca', 'tonhao', 'bentin', 'zeca', 'sabia', 'caju', 'mandaka', 'piata', 'tatu', 'curio', 'jatoba', 'dudinha', 'pirata', 'nego', 'xaxim', 'biel', 'garoa', 'sereno', 'tuca', 'murici', 'canela', 'leleco', 'pipa'] },
  EU: { country: 'DE', nicks: ['falk', 'jonte', 'mirek', 'dario', 'lasse', 'emil0', 'taavi', 'orsol', 'kasper', 'nilo', 'tibor', 'joris', 'pavle', 'anselm', 'viggo', 'marek', 'enzo', 'iker', 'rasmus', 'silas', 'petja', 'luka', 'otto'] },
  CIS: { country: 'KZ', nicks: ['arman', 'sokol', 'radik', 'tolik', 'zhenya', 'mirza', 'danko', 'oskol', 'grisha', 'timur', 'vesna', 'yarik', 'bogdan', 'sever', 'altay', 'mitya', 'ruslan', 'kolya', 'iskra', 'zarya', 'lyosha', 'baikal', 'taras'] },
  NA: { country: 'US', nicks: ['tucker', 'reno', 'blaze', 'dakota', 'huck', 'mason', 'ridge', 'colt', 'boone', 'juno', 'wyatt', 'aspen', 'casey', 'denver', 'finch', 'hollis', 'jonah', 'knox', 'maple', 'piper', 'sutter', 'teton', 'wade'] },
  ASIA: { country: 'MN', nicks: ['bataar', 'temuul', 'jinho', 'weilan', 'sora', 'naran', 'kaito', 'minh', 'anand', 'haoran', 'ganaa', 'yusei', 'ravi', 'tuan', 'khulan', 'xinyu', 'dorj', 'arjun', 'seojun', 'lihua', 'putra', 'nomad', 'ryota'] },
};

/** Jovem fictício para completar elenco. serial diferencia os vários de um mesmo clube. */
export function createYouthPlayer(
  clubId: string, region: RegionId, role: PlayerRole, serial: string | number, isStarter = false, ceiling = 69,
): RealPlayer {
  const id = `youth-${clubId}-${serial}`;
  const seed = seedOf(id);
  const { country, nicks } = REGION_YOUTH[region];
  return buildPlayer({
    id, nick: `${nicks[seed % nicks.length]}${10 + (seed % 89)}`, nationality: country, age: 17 + (seed % 3), role,
    overall: Math.min(66 + (seed % 4), ceiling), potential: 78 + (seed % 8), clubId, isStarter, contractMonths: 24, academy: true,
  });
}

// ─── Montagem dos clubes ─────────────────────────────────────────────────────

type Identity = Pick<RealClub, 'id' | 'name' | 'tag' | 'tier' | 'region' | 'country' | 'logoUrl' | 'primaryColor' | 'secondaryColor' | 'accentColor' | 'coach' | 'rosterSource'>;

function assemble(who: Identity, starters: RealPlayer[], prospect: RealPlayer, finances: Finances): RealClub {
  const players = [...starters.sort((a, b) => PLAYER_ROLES.indexOf(a.role) - PLAYER_ROLES.indexOf(b.role)), prospect];
  const payroll = players.reduce((s, p) => s + p.salaryK, 0);
  const rng = makeRng(seedOf(`${who.id}-finances`));
  return {
    ...who, vrsRank: 0, vrsPoints: 0,
    balanceK: Math.round((finances.balance + rng() * finances.spread) / 10) * 10,
    monthlySponsorK: payroll + finances.margin + Math.floor(rng() * finances.margin * 0.5),
    boardExpectation: '',
    mapWinrates: buildWinrates(who.id, mean(starters.map((p) => p.overall)) + 2),
    form: formOf(FORMS[Math.floor(rng() * FORMS.length)]),
    players,
  };
}

function buildClub(row: ClubRow): RealClub {
  const [id, bo3Team, name, tag, tier, region, country, logo, [primaryColor, secondaryColor, accentColor], youth] = row;
  const source = bo3Team ? BO3.get(bo3Team) : undefined;
  const curated = CURATED_LINEUPS[id];
  if (!source && !curated) throw new Error(`Clube sem elenco: ${id}`);
  const lineup: Bo3Player[] = source ? source.players.map((p) => UNDER_18[p.nick] ?? p) : curated.players.map(([nick, country]) => ({ nick, country }));
  const starters = lineup.map((p, i) => {
    const pid = `${id}-${slug(p.nick)}`;
    // Titular novo sem nota ainda: valor provisório até o script rodar. O teste não deixa passar.
    const real = realSeed(pid) ?? { role: PLAYER_ROLES[i], overall: 72 };
    return buildPlayer({ id: pid, nick: p.nick, name: p.name, nationality: p.country, ...ageOf(p.nick), ...real, clubId: id, isStarter: true });
  });
  const [youthNick, youthCountry, youthRole] = youth;
  const youthSeed = seedOf(`${id}-youth`);
  const prospect = buildPlayer({
    id: `${id}-${slug(youthNick)}`, nick: youthNick, nationality: youthCountry, age: 17 + (youthSeed % 3), role: youthRole,
    overall: { 1: 72, 2: 69, 3: 67 }[tier] + (youthSeed % 3), potential: 82 + (youthSeed % 8),
    clubId: id, isStarter: false, academy: true,
  });
  return assemble({
    id, name, tag, tier, region, country, ...(logo ? { logoUrl: `/logos/${logo}` } : {}), primaryColor, secondaryColor, accentColor,
    ...(source?.coach ? { coach: source.coach.nick } : {}), rosterSource: source ? 'BO3_2026' : curated.source,
  }, starters, prospect, TIER_FINANCES[tier]);
}

/** O segundo tom do escudo desenhado: a cor do clube quase preta, como nos clubes principais. */
const dim = (hex: string) => `#${[1, 3, 5].map((i) => Math.round(8 + parseInt(hex.slice(i, i + 2), 16) * 0.06).toString(16).padStart(2, '0')).join('')}`;

function buildCircuitClub({ id, name, tag, region, country, color, accent, logo }: CircuitClub): RealClub {
  const { vrs: [rank], coach, players } = CIRCUIT[id];
  const starters = players.map(([nick, nationality, age, civil], i) => {
    const pid = `${id}-${slug(nick)}`;
    const real = realSeed(pid) ?? { role: PLAYER_ROLES[i], overall: 66 };
    return buildPlayer({ id: pid, nick, name: civil ?? undefined, nationality, age: age ?? 20 + (seedOf(pid) % 7), ageGuess: age === null, ...real, clubId: id, isStarter: true });
  });
  // O jovem da base é fictício, do país do clube, e não passa na frente de nenhum titular.
  const youth = createYouthPlayer(id, region, PLAYER_ROLES[seedOf(`${id}-youth`) % 5], 'base', false, Math.min(...starters.map((p) => p.overall)) - 1);
  const prospect = { ...youth, nationality: country };
  return assemble({
    id, name, tag, tier: 3, region, country, ...(logo ? { logoUrl: `/logos/${logo}` } : {}),
    primaryColor: color, secondaryColor: dim(color), accentColor: accent, ...(coach ? { coach } : {}), rosterSource: 'WEB_2026',
  }, starters, prospect, financesAt(rank));
}

/** Clubes em ordem de ranking VRS, que começa igual ao oficial. Trate como somente leitura: clone antes de simular. */
export const REAL_CLUBS: RealClub[] = [...CLUB_ROWS.map(buildClub), ...CIRCUIT_CLUBS.filter((c) => CIRCUIT[c.id]).map(buildCircuitClub)]
  .sort((a, b) => VRS_2026_12_07[a.id][0] - VRS_2026_12_07[b.id][0])
  .map((club, i) => ({
    ...club, vrsRank: i + 1, vrsPoints: startPoints(VRS_2026_12_07[club.id][1]), boardExpectation: boardExpectationFor(i + 1),
  }));

/** Clubes que saíram do jogo. Ninguém os enfrenta nem compra deles: existem para a carta e o save antigos saberem quem eram. */
export const FORMER_CLUBS: RealClub[] = FORMER_ROWS.map(buildClub).map((club) => ({ ...club, vrsRank: REAL_CLUBS.length }));
export const ALL_CLUBS: RealClub[] = [...REAL_CLUBS, ...FORMER_CLUBS];

// ─── Agentes livres ──────────────────────────────────────────────────────────

type FreeAgentRow = [nick: string, name: string, age: number, role: PlayerRole, overall: number, potential?: number, country?: string];

// Jogadores reais. Nome civil só quando está nos dados do repo. Os onze primeiros ficaram mesmo sem clube entre novembro e
// 24/12/2026 (rostermania da HLTV, notícia 46270). Nos outros, idade aproximada e a situação é uma escolha do jogo.
// Quem aparece como titular de um clube (nqz no MIBR, lux na Luminosity, PKL na Galorys, WOOD7 na Turma do Pagode) sai daqui.
const FREE_AGENT_ROWS: FreeAgentRow[] = [
  ['n1ssim', 'Vinicius Pereira', 25, 'LURKER', 80, 82],
  ['Snax', 'Janusz Pogorzelski', 33, 'IGL', 79, undefined, 'PL'],
  ['Moseyuh', 'QianHao Chen', 22, 'ENTRY', 78, 84, 'CN'],
  ['HooXi', 'Rasmus Nielsen', 31, 'IGL', 77, undefined, 'DK'],
  ['ksloks', 'Italo Meinberg', 21, 'LURKER', 76, 83],
  ['history', 'Allan Lawrenz Santi Botton', 22, 'AWP', 72, 79],
  ['Keoz', 'Nicolas Dgus', 25, 'IGL', 72, undefined, 'BE'],
  ['nut nut', 'Martin Holm Vestergaard', 20, 'ANCHOR', 72, 80, 'DK'],
  ['spooke', 'Olle Grundström', 25, 'ANCHOR', 70, undefined, 'SE'],
  ['bodyy', 'Alexandre Pianaro', 29, 'ENTRY', 67, undefined, 'FR'],
  ['SIXER', 'Christophe Xia', 35, 'LURKER', 67, undefined, 'FR'],
  ['skullz', '', 24, 'LURKER', 79, 84],
  ['Lucaozy', 'Lucas Neves', 23, 'ENTRY', 76, 81],
  ['coldzera', 'Marcelo David', 32, 'LURKER', 77],
  ['exit', 'Raphael Lacerda', 30, 'IGL', 76],
  ['felps', 'João Vasconcellos', 30, 'ENTRY', 74],
  ['boltz', 'Ricardo Prass', 29, 'ANCHOR', 74],
  ['TACO', 'Epitácio de Melo', 31, 'ANCHOR', 71],
  ['HEN1', 'Henrique Teles', 31, 'AWP', 74],
  ['desh', '', 27, 'AWP', 73, 74],
  ['hardzao', 'Wesley Lopes', 28, 'ENTRY', 74],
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
  ['Ltz', '', 24, 'LURKER', 71, 75],
  ['kye', '', 23, 'ANCHOR', 70, 75],
  ['zevy', '', 22, 'AWP', 70, 76],
];

// Quem jogou a Gamers Club Liga Série A em 2026. Idade e elenco em fonte pública (scripts/gc-facts.json); nota, teto e quase todas
// as funções são estimativas do jogo. Estão no mercado como livres, o que também é uma escolha do jogo.
const GC_ROWS: FreeAgentRow[] = [
  ['nyezin', 'Marcelo Ramos', 23, 'ENTRY', 72, 77],
  ['Leomonster', 'Leonardo Enrique', 23, 'LURKER', 71, 76],
  ['CutzMeretz', 'Lucas Freitas', 29, 'IGL', 70],
  ['n1cks', 'Nicolas Paixão', 21, 'AWP', 69, 78],
  ['olga', 'Olga Rodrigues Locatelli', 32, 'ENTRY', 71],
  ['Bruninho', 'Bruno Rodrigues', 23, 'LURKER', 70, 75],
  ['FasteR', 'Pedro Carriel Asato', 20, 'ENTRY', 70, 81],
  ['sanc', 'Bruno Musa', 19, 'ANCHOR', 67, 80],
  ['beg0d', 'Rawan Tavares', 21, 'LURKER', 69, 77],
  ['timid', 'Lucas Primentel', 19, 'ENTRY', 67, 79],
  ['mello', 'Leonardo Melo da Silva', 24, 'LURKER', 70, 74],
  ['poppins', 'Nadjila Rodrigues', 20, 'LURKER', 69, 80],
  ['Dani', 'Daniele Amabille Angelo Cavallari', 19, 'ENTRY', 69, 80],
];

const freeAgent = ([nick, name, age, role, overall, potential, nationality = 'BR']: FreeAgentRow): RealPlayer => buildPlayer({
  id: `fa-${slug(nick)}`, nick, name, nationality, age, role, overall, potential,
  clubId: FREE_AGENT_CLUB_ID, isStarter: false, contractMonths: 0,
});
/** Os da Gamers Club. Ficam fora do Ultimate: carta nova mudaria a chance de todas as outras. */
export const GC_PLAYERS: RealPlayer[] = GC_ROWS.map(freeAgent);
export const FREE_AGENTS: RealPlayer[] = [...FREE_AGENT_ROWS.map(freeAgent), ...GC_PLAYERS];

/**
 * Quem já teve carta com uma chave que não existe mais: os titulares dos clubes que saíram, o BIT, que virou técnico, e os
 * agentes livres que assinaram com um clube. Só o Ultimate lê, para a carta de quem já abriu não sumir.
 */
export const FORMER_PLAYERS: RealPlayer[] = [
  ...FORMER_CLUBS.flatMap((c) => c.players.filter((p) => p.isStarter)),
  ...([
    ['9z-bit', 'BIT', 36, 'IGL', 81, '9z'], ['fa-lux', 'lux', 24, 'IGL', 77], ['fa-ponter', 'ponter', 24, 'ANCHOR', 72],
    ['fa-pkl', 'PKL', 31, 'IGL', 71], ['fa-wood7', 'WOOD7', 30, 'IGL', 75], ['fa-tuurtle', 'Tuurtle', 26, 'LURKER', 74],
    ['fa-naitte', 'naitte', 23, 'ENTRY', 75], ['fa-matios', 'matios', 23, 'ENTRY', 74], ['fa-pancc', 'pancc', 23, 'ANCHOR', 73],
    // O mesmo guty, com o nick da ficha antiga do bo3.gg.
    ['shinden-guty2k', 'guty', 21, 'LURKER', 70, 'shinden', 'AR'],
    // Trocaram de clube, ou ficaram sem um, entre 07/12 e 24/12/2026.
    ['9z-huasopeek', 'HUASOPEEK', 23, 'ANCHOR', 82, '9z', 'CL'], ['9z-history', 'history', 22, 'AWP', 70, '9z'],
    ['legacy-ksloks', 'ksloks', 21, 'LURKER', 75, 'legacy'], ['shinden-ivz', 'ivz', 23, 'AWP', 70, 'shinden', 'AR'],
    ['genone-keoz', 'Keoz', 25, 'IGL', 72, 'genone', 'BE'], ['genone-sixer', 'SIXER', 35, 'LURKER', 67, 'genone', 'FR'],
  ] as [id: string, nick: string, age: number, role: PlayerRole, overall: number, clubId?: string, country?: string][])
    .map(([id, nick, age, role, overall, clubId = FREE_AGENT_CLUB_ID, nationality = 'BR']) =>
      buildPlayer({ id, nick, nationality, age, role, overall, clubId, isStarter: false })),
];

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
    ['derwent', 'AU', 18, 'ANCHOR', 68, 85],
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

/** Passe os clubes da carreira para consultar o save em vez do banco original, que conhece também os clubes que saíram. */
export function getClubById(id: string, clubs: RealClub[] = ALL_CLUBS): RealClub | undefined {
  return clubs.find((c) => c.id === id);
}

/** Elencos dos clubes e agentes livres. */
export function getAllRealPlayers(): RealPlayer[] {
  return [...REAL_CLUBS.flatMap((c) => c.players), ...FREE_AGENTS];
}

/** No lugar de titular menor de idade: os de UNDER_18 e o da Sangal. */
const INVENTED = new Set(['bozdag', ...Object.values(UNDER_18).map((p) => p.nick)]);
const PEOPLE = new Set([...getAllRealPlayers(), ...FORMER_PLAYERS].filter((p) => !p.academy && !INVENTED.has(p.nick)).map((p) => p.nick.toLowerCase()));
/** O nick é de alguém que existe. Jovem da base e quem entra no lugar de menor de idade são criação do jogo. */
export const isRealPlayer = (nick: string): boolean => PEOPLE.has(nick.trim().toLowerCase());

// ─── Clube próprio ───────────────────────────────────────────────────────────

export interface ClubColors {
  primary: string;
  secondary: string;
  accent?: string;
}

/** Melhor agente livre de cada função até este nível entra no clube novo da região BR/SA. */
const CUSTOM_ROSTER_MAX_OVERALL = 74;

/** Caixa com que a organização criada começa, em cada tipo de carreira. */
export const CUSTOM_CASH_K = { world: 240, brazil: 180 } as const;

/** Pontos de quem estreia. É a altura da tabela em que os agentes livres jogam: o caminho até o corte do Major tem o mesmo tamanho desde o começo. */
export const CUSTOM_START_POINTS = 560;

/**
 * Clube criado pelo jogador, na base do ranking. Em BR/SA o elenco vem dos agentes livres (o save
 * precisa tirá-los do mercado); nas outras regiões, de jovens fictícios.
 */
export function createCustomClub(
  name: string, tag: string, region: RegionId, colors: ClubColors, isBrazilJourney = false,
): RealClub {
  const home: RegionId = isBrazilJourney ? 'BR/SA' : region;
  const id = `custom-${slug(tag) || slug(name) || 'clube'}`;
  const starters = PLAYER_ROLES.map((role, i) => {
    if (home !== 'BR/SA') return createYouthPlayer(id, home, role, i, true);
    const [signing] = FREE_AGENTS
      .filter((p) => p.nationality === 'BR' && p.role === role && p.overall <= CUSTOM_ROSTER_MAX_OVERALL)
      .sort((a, b) => b.overall - a.overall);
    const base = structuredClone(signing);
    return {
      ...base, clubId: id, isStarter: true, contractMonths: 18,
      buyoutK: marketBuyoutK(base.overall, base.potential, 18, base.salaryK),
    };
  });
  const players = [...starters, createYouthPlayer(id, home, 'ENTRY', 'base')];
  const payroll = players.reduce((s, p) => s + p.salaryK, 0);
  const rank = REAL_CLUBS.filter((c) => c.vrsPoints >= CUSTOM_START_POINTS).length + 1;
  return {
    id, name: name.trim() || 'Novo Clube', tag: (tag.trim() || 'NEW').toUpperCase().slice(0, 5), tier: 3,
    region: home, country: REGION_YOUTH[home].country,
    primaryColor: colors.primary, secondaryColor: colors.secondary, accentColor: colors.accent ?? '#F2F0EA',
    vrsRank: rank, vrsPoints: CUSTOM_START_POINTS,
    balanceK: CUSTOM_CASH_K[isBrazilJourney ? 'brazil' : 'world'],
    monthlySponsorK: payroll + (isBrazilJourney ? 10 : 14),
    boardExpectation: boardExpectationFor(rank, isBrazilJourney),
    mapWinrates: buildWinrates(id, 72),
    form: [],
    rosterSource: 'CUSTOM',
    players,
  };
}
