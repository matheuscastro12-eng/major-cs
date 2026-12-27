// Química de CS: idioma, função e entrosamento. É ela que entra na força do quinteto dentro da partida.
// computeUtChemistry (cards.ts) continua valendo para os requisitos dos DMEs.
import { MAP_IDS } from '../../data/maps.ts';
import { ALL_CLUBS, PLAYER_ROLES } from '../../data/realTeams.ts';
import type { MapId, PlayerRole, PrepWhen, TeamStyle, TeamworkBonus } from '../../types.ts';
import { hashSeed } from '../career.ts';
import { isIcon, ROLE_LABEL } from './cards.ts';
import { ICON_ROWS } from './icons.ts';
import type { UtCard } from './types.ts';

export type ChemistryCode = 'SEM_IGL' | 'DOIS_AWPERS' | 'IDIOMAS_MISTOS' | 'IGL_BILINGUE' | 'COACH_BILINGUE';

export interface ChemistryNote {
  code: ChemistryCode;
  /** Negativo na penalidade, positivo no bônus. */
  points: number;
  /** Pronto para exibir. */
  message: string;
}

export interface CsChemistry {
  /** 0..33: as três notas, mais bônus, menos penalidades. */
  total: number;
  /** 0..12 */
  languageScore: number;
  /** 0..11 */
  roleScore: number;
  /** 0..10 */
  synergyScore: number;
  /** Idioma das calls, ou null quando não há dois jogadores que se entendam. */
  teamLanguage: string | null;
  penalties: ChemistryNote[];
  bonuses: ChemistryNote[];
  /** Pontos de overall somados a cada carta dentro da partida, 0..5. */
  boost: number;
}

export interface UtCoach {
  id: string;
  nick: string;
  languages: string[];
  /** Como o time dele começa a partida contra a casa. */
  style: TeamStyle;
  /** O momento que ele treina, e o nome da ficha em campo. */
  work: { when: PrepWhen; label: string };
  /** O que o treino dele rende a mais que o de um técnico livre, em pontos por round na média do mapa. */
  extraPp?: number;
}

export interface ChemistryContext {
  /** Id de UT_COACHES. */
  coachId?: string | null;
  /** Partidas que cada dupla já jogou junta, por pairKey. */
  pairGames?: Record<string, number>;
}

export const MAX_CS_CHEMISTRY = 33;
export const NO_IGL_PENALTY = 6;
export const DOUBLE_AWP_PENALTY = 5;
/** Por jogador que não fala o idioma do time. */
const OUTSIDER_PENALTY = 3;
/** Quanto um intérprete devolve por jogador traduzido. */
const INTERPRETER_BONUS = 2;
const MAX_OUTSIDERS = 3;
const MAX_BOOST = 5;

/** Cada estilo tem dois técnicos de idiomas diferentes: quem ganha do rival nem sempre é quem o elenco entende. */
export const UT_COACHES: UtCoach[] = [
  { id: 'zews', nick: 'zews', languages: ['PT-BR', 'EN'], style: 'LENTO', work: { when: 'RETAKE', label: 'Retomada do zews' } },
  { id: 'sidde', nick: 'sidde', languages: ['PT-BR', 'EN'], style: 'AGRESSIVO', work: { when: 'OPENING', label: 'Primeiro duelo do sidde' } },
  { id: 'zonic', nick: 'zonic', languages: ['DA', 'EN'], style: 'ANTI_STRAT', work: { when: 'PISTOL', label: 'Pistol do zonic' } },
  { id: 'xtqzzz', nick: 'XTQZZZ', languages: ['FR', 'EN'], style: 'LENTO', work: { when: 'POSTPLANT', label: 'Pós-plant do XTQZZZ' } },
  { id: 'hally', nick: 'hally', languages: ['RU', 'EN'], style: 'AGRESSIVO', work: { when: 'TRADES', label: 'Troca do hally' } },
  { id: 'b1ad3', nick: 'B1ad3', languages: ['UK', 'RU', 'EN'], style: 'ANTI_STRAT', work: { when: 'DEFEND', label: 'Defesa do bomb do B1ad3' } },
];
/**
 * Só entram com prêmio de DME, e valem as cinco cartas: idioma e estilo de um dos livres, com treino melhor. Assim quem
 * assina ganha do melhor livre em quase três de cada quatro clubes, contra qualquer rival, e nunca por mais de um ponto de
 * chance. Idioma ou estilo que nenhum livre tem junto valeria até quatro pontos para poucos e nada para o resto.
 */
export const UT_SPECIAL_COACHES: UtCoach[] = [
  { id: 'guerri', nick: 'guerri', languages: ['PT-BR', 'EN'], style: 'AGRESSIVO', work: { when: 'TR', label: 'Lado TR do guerri' }, extraPp: 0.4 },
];
export const findCoach = (id: string | null | undefined): UtCoach | undefined => [...UT_COACHES, ...UT_SPECIAL_COACHES].find((c) => c.id === id);

// ─── Idiomas ─────────────────────────────────────────────────────────────────

const NATIVE: Record<string, string> = {
  BR: 'PT-BR', PT: 'PT-BR', RU: 'RU', BY: 'RU', KZ: 'RU', KG: 'RU', UZ: 'RU', UA: 'UK', FR: 'FR', BE: 'FR', LU: 'FR', DK: 'DA', SE: 'SV', FI: 'FI', NO: 'NO', PL: 'PL', DE: 'DE',
  US: 'EN', CA: 'EN', GB: 'EN', IE: 'EN', AU: 'EN', NZ: 'EN', ZA: 'EN', PK: 'EN', ES: 'ES', AR: 'ES', CL: 'ES', UY: 'ES', GT: 'ES', MX: 'ES', PE: 'ES', CO: 'ES', CN: 'ZH', MY: 'ZH', MN: 'MN', TR: 'TR',
  IL: 'HE', BA: 'SR', RS: 'SR', HR: 'SR', ME: 'SR', MK: 'SR', XK: 'SQ', SK: 'CS', CZ: 'CS', HU: 'HU', EE: 'ET', LV: 'LV', LT: 'LT', RO: 'RO',
};
/** Onde o profissional de CS costuma jogar em inglês sem depender de tradução. Aproximação de jogo, não censo. */
const ENGLISH_READY = new Set(['PT', 'DK', 'SE', 'FI', 'NO', 'PL', 'DE', 'IL', 'BA', 'RS', 'XK', 'SK', 'CZ', 'HU', 'EE', 'LV', 'LT', 'RO', 'BG', 'HR', 'ME', 'MK', 'NL', 'BE', 'LU', 'MY', 'ES', 'GT']);
/** Quem aprendeu outro idioma jogando fora ou em elenco misto. */
const EXTRA_LANGUAGES: Record<string, string[]> = {
  fallen: ['EN'], coldzera: ['EN'], fer: ['EN'], taco: ['EN'], kscerato: ['EN'], yuurih: ['EN'], boltz: ['EN'], felps: ['EN'],
  apex: ['EN'], zywoo: ['EN'], kennys: ['EN'], s1mple: ['EN'], electronic: ['EN'], b1t: ['EN'], w0nderful: ['EN'], m0nesy: ['EN'],
  kyousuke: ['EN'], molodoy: ['EN'], yekindar: ['RU'], maj3r: ['EN'], woxic: ['EN'], blitz: ['EN'], techno4k: ['EN'],
};

/** O primeiro é o nativo. */
export function languagesOf(card: Pick<UtCard, 'nick' | 'nationality'>): string[] {
  const { nationality } = card;
  return [...new Set([
    NATIVE[nationality] ?? nationality, ...(nationality === 'UA' ? ['RU'] : []), ...(ENGLISH_READY.has(nationality) ? ['EN'] : []),
    ...(EXTRA_LANGUAGES[card.nick.toLowerCase()] ?? []),
  ])];
}

// ─── Entrosamento ────────────────────────────────────────────────────────────

const MAX_PAIRS = 200;

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const pairsOf = <T>(list: T[]): [T, T][] => list.flatMap((a, i) => list.slice(i + 1).map((b): [T, T] => [a, b]));

/** Mais uma partida para cada dupla do quinteto. As duplas menos usadas saem quando a lista enche. */
export function addPairGames(games: Record<string, number> = {}, squad: Pick<UtCard, 'playerId'>[]): Record<string, number> {
  const next = { ...games };
  const played = new Set(pairsOf(squad).map(([a, b]) => pairKey(a.playerId, b.playerId)));
  for (const key of played) next[key] = (next[key] ?? 0) + 1;
  const keys = Object.keys(next);
  if (keys.length <= MAX_PAIRS) return next;
  const kept = keys.sort((a, b) => Number(played.has(b)) - Number(played.has(a)) || next[b] - next[a]).slice(0, MAX_PAIRS);
  return Object.fromEntries(kept.map((k) => [k, next[k]]));
}

/** Só as duplas do quinteto: é o que a partida usa e o que vai no replay. */
export const pairGamesOf = (squad: Pick<UtCard, 'playerId'>[], games: Record<string, number> = {}): Record<string, number> =>
  Object.fromEntries(pairsOf(squad).map(([a, b]) => pairKey(a.playerId, b.playerId)).filter((k) => games[k]).map((k) => [k, games[k]]));

/** Partidas juntos para meio ponto e para o ponto inteiro. */
const GAMES_FOR_HALF = 3;
const GAMES_FOR_ALL = 10;

const clubmates = (a: UtCard, b: UtCard) => a.realClubId === b.realClubId && a.realClubId !== 'free-agent';

/** Colega de clube já chega entrosado. Os outros se entrosam jogando. */
function pairSynergy(a: UtCard, b: UtCard, games: Record<string, number>): number {
  if (clubmates(a, b)) return 1;
  const played = games[pairKey(a.playerId, b.playerId)] ?? 0;
  return played >= GAMES_FOR_ALL ? 1 : played >= GAMES_FOR_HALF ? 0.5 : 0;
}

// ─── Cálculo ─────────────────────────────────────────────────────────────────

export function computeCsChemistry(squad: UtCard[], context: ChemistryContext = {}): CsChemistry {
  const speakers = squad.map((card) => ({ card, languages: languagesOf(card) }));
  // Ícone se entende com qualquer elenco.
  const speaks = (s: (typeof speakers)[number], language: string) => s.languages.includes(language) || isIcon(s.card);
  // O idioma do time é o que rende mais: nativo vale inteiro, segunda língua vale três quartos.
  let teamLanguage: string | null = null;
  let best = 0;
  for (const language of [...new Set(speakers.flatMap((s) => s.languages))].sort()) {
    const known = speakers.filter((s) => speaks(s, language));
    const weight = known.reduce((sum, s) => sum + (s.languages[0] === language ? 1 : 0.75), 0);
    if (known.length >= 2 && weight > best) [teamLanguage, best] = [language, weight];
  }
  const languageScore = Math.round((best / 5) * 12);
  const roles = new Set(squad.map((c) => c.role)).size;
  const roleScore = roles * 2 + Number(roles === 5);
  const synergyScore = Math.min(10, Math.floor(pairsOf(squad).reduce((sum, [a, b]) => sum + pairSynergy(a, b, context.pairGames ?? {}), 0)));

  const penalties: ChemistryNote[] = [];
  const bonuses: ChemistryNote[] = [];
  // Vaga aberta ainda não é erro de montagem.
  if (squad.length === 5 && !squad.some((c) => c.role === 'IGL')) {
    penalties.push({ code: 'SEM_IGL', points: -NO_IGL_PENALTY, message: `Sem IGL: ninguém chama as jogadas (−${NO_IGL_PENALTY} de química).` });
  }
  const awpers = squad.filter((c) => c.role === 'AWP').length;
  if (awpers >= 2) {
    penalties.push({ code: 'DOIS_AWPERS', points: -DOUBLE_AWP_PENALTY, message: `${awpers} AWPers disputam a mesma arma (−${DOUBLE_AWP_PENALTY} de química).` });
  }
  const outsiders = squad.length < 2 ? [] : speakers.filter((s) => !teamLanguage || !speaks(s, teamLanguage)).slice(0, MAX_OUTSIDERS);
  if (outsiders.length) {
    const points = outsiders.length * OUTSIDER_PENALTY;
    penalties.push({
      code: 'IDIOMAS_MISTOS', points: -points,
      message: teamLanguage
        ? `${outsiders.map((s) => s.card.nick).join(', ')} não fala ${teamLanguage}, o idioma das calls (−${points} de química).`
        : `Ninguém no quinteto se entende (−${points} de química).`,
    });
  }
  // Intérprete: fala o idioma do time e mais um que o companheiro de fora entende.
  const igl = speakers.find((s) => s.card.role === 'IGL');
  const coach = findCoach(context.coachId);
  let waiting = outsiders;
  for (const [code, nick, languages] of [
    ['IGL_BILINGUE', igl?.card.nick, igl?.languages], ['COACH_BILINGUE', coach?.nick, coach?.languages],
  ] as const) {
    if (!nick || !languages || !teamLanguage || !languages.includes(teamLanguage)) continue;
    const helped = waiting.filter((s) => s.languages.some((l) => languages.includes(l)));
    if (!helped.length) continue;
    waiting = waiting.filter((s) => !helped.includes(s));
    const points = helped.length * INTERPRETER_BONUS;
    bonuses.push({ code, points, message: `${nick} traduz as calls para ${helped.map((s) => s.card.nick).join(', ')} (+${points} de química).` });
  }

  const notes = [...penalties, ...bonuses].reduce((sum, n) => sum + n.points, 0);
  const total = Math.min(MAX_CS_CHEMISTRY, Math.max(0, languageScore + roleScore + synergyScore + notes));
  return {
    total, languageScore, roleScore, synergyScore, teamLanguage, penalties, bonuses,
    boost: Math.round((total / MAX_CS_CHEMISTRY) * MAX_BOOST * 10) / 10,
  };
}

/** Caminho até o entrosamento máximo, 0..1: anda a cada partida juntos, mesmo antes de a nota subir. */
export function bondProgress(squad: UtCard[], games: Record<string, number> = {}): number {
  const pairs = pairsOf(squad);
  const done = pairs.reduce((sum, [a, b]) => sum + (clubmates(a, b) ? 1 : Math.min(1, (games[pairKey(a.playerId, b.playerId)] ?? 0) / GAMES_FOR_ALL)), 0);
  return done / Math.max(1, pairs.length);
}

/** Em quantas partidas com este quinteto o entrosamento sobe, e para quanto. null quando ele já deu tudo. */
export function nextSynergy(squad: UtCard[], context: ChemistryContext = {}): { games: number; score: number } | null {
  const now = computeCsChemistry(squad, context).synergyScore;
  let { pairGames } = context;
  for (let games = 1; games <= GAMES_FOR_ALL; games++) {
    pairGames = addPairGames(pairGames, squad);
    const score = computeCsChemistry(squad, { ...context, pairGames }).synergyScore;
    if (score > now) return { games, score };
  }
  return null;
}

// ─── Lineup: região, funções e mapas ─────────────────────────────────────────
// Nota 0..100 para a tela e os três bônus de duelo. Não mexe na força das cartas: quem faz isso é computeCsChemistry.

export type LineupRegion = 'BR' | 'CIS' | 'EU' | 'NA' | 'ASIA';

/** BR leva a América do Sul junto; Oceania e Oriente Médio entram em ASIA, como nas vagas de Major. O resto é EU. */
const REGION_NATIONS: Record<Exclude<LineupRegion, 'EU'>, string[]> = {
  BR: ['BR', 'AR', 'CL', 'UY', 'PE', 'CO'], CIS: ['RU', 'UA', 'BY', 'KZ'], NA: ['US', 'CA', 'GT', 'MX'],
  ASIA: ['CN', 'MN', 'AU', 'NZ', 'JP', 'KR', 'IN', 'SA', 'JO'],
};
const regionByNation = new Map(Object.entries(REGION_NATIONS).flatMap(([region, nations]) => nations.map((n) => [n, region as LineupRegion] as const)));
export const lineupRegionOf = (card: Pick<UtCard, 'nationality'>): LineupRegion => regionByNation.get(card.nationality) ?? 'EU';

const iconMaps = new Map(ICON_ROWS.map((r) => [r.id, r.maps]));
const clubMaps = new Map(ALL_CLUBS.map((c) => [c.id, [...MAP_IDS].sort((a, b) => c.mapWinrates[b] - c.mapWinrates[a]).slice(0, 2)]));
const ranked = (seed: string) => [...MAP_IDS].sort((a, b) => hashSeed(`${seed}-${a}`) - hashSeed(`${seed}-${b}`));

/** Os três mapas fortes: os dois melhores do clube e um só do jogador. Agente livre tem três próprios. */
export function strongMapsOf(card: Pick<UtCard, 'templateId' | 'playerId' | 'realClubId'>): MapId[] {
  const own = iconMaps.get(card.templateId);
  if (own) return own;
  const shared = clubMaps.get(card.realClubId) ?? (card.realClubId === 'free-agent' ? [] : ranked(card.realClubId).slice(0, 2));
  return [...new Set([...shared, ...ranked(card.playerId)])].slice(0, 3);
}

export type LineupLinkKind = 'ICONE' | 'IDIOMA' | 'REGIAO';
export interface LineupLink {
  /** Ids das cartas. */
  a: string;
  b: string;
  kind: LineupLinkKind;
  /** 0..1. */
  strength: number;
}

export interface RoleWarning {
  code: 'SEM_FUNCAO' | 'FUNCAO_REPETIDA';
  role: PlayerRole;
  /** Desconto em roleBalanceScore. */
  points: number;
  message: string;
}

export interface SharedMap {
  mapId: MapId;
  /** Quantos dos cinco têm o mapa entre os fortes. */
  players: number;
}

export interface LineupChemistry extends Required<TeamworkBonus> {
  /** 0..100, a soma das três notas. */
  total: number;
  /** 0..40 */
  languageScore: number;
  /** 0..35 */
  roleBalanceScore: number;
  /** 0..25 */
  mapPoolScore: number;
  links: LineupLink[];
  roleWarnings: RoleWarning[];
  /** Mapas fortes de três jogadores ou mais, do mais comum ao menos. */
  sharedMaps: SharedMap[];
}

const MISSING_ROLE: Record<PlayerRole, [points: number, message: string]> = {
  IGL: [12, 'Sem IGL: ninguém chama as jogadas.'], AWP: [9, 'Sem AWP: o rival escolhe os duelos longos.'], ENTRY: [6, 'Sem Entry: ninguém abre o bomb.'],
  LURKER: [4, 'Sem Lurker: ninguém segura a rotação.'], ANCHOR: [4, 'Sem Support: o bomb fica sem dono.'],
};
const DUPLICATE_ROLE_POINTS = 4;
/** Teto de cada bônus, em pontos percentuais. */
export const MAX_TEAMWORK: Required<TeamworkBonus> = { tradeKillBonus: 8, flashAssistBonus: 7, clutchBonus: 6 };
/** A mais em cada bônus quando a partida é num mapa forte do quinteto. */
export const HOME_MAP_BONUS = 1;

function linkOf(a: UtCard, b: UtCard): LineupLink | null {
  const link = (kind: LineupLinkKind, strength: number): LineupLink => ({ a: a.id, b: b.id, kind, strength });
  if (isIcon(a) || isIcon(b)) return link('ICONE', 1);
  const [mine, theirs] = [languagesOf(a), languagesOf(b)];
  if (mine[0] === theirs[0]) return link('IDIOMA', 1);
  if (mine.some((l) => theirs.includes(l))) return link('IDIOMA', 0.7);
  return lineupRegionOf(a) === lineupRegionOf(b) ? link('REGIAO', 0.4) : null;
}

/** Com mapId, o mapa da partida conta: treinado por três ou mais, soma HOME_MAP_BONUS. */
export function computeLineupChemistry(squad: UtCard[], context: ChemistryContext = {}, mapId?: MapId): LineupChemistry {
  const links = pairsOf(squad).flatMap(([a, b]) => linkOf(a, b) ?? []);
  // São dez duplas no quinteto; o coach bilíngue vale mais uma.
  const interpreter = findCoach(context.coachId)?.languages.some((l) => squad.filter((c) => languagesOf(c)[0] === l).length >= 2) ? 1 : 0;
  const languageScore = Math.min(40, Math.round((links.reduce((sum, l) => sum + l.strength, 0) + interpreter) * 4));

  const roleWarnings: RoleWarning[] = [];
  // Vaga aberta ainda não é erro de montagem.
  if (squad.length === 5) {
    for (const role of PLAYER_ROLES) {
      const count = squad.filter((c) => c.role === role).length;
      if (!count) roleWarnings.push({ code: 'SEM_FUNCAO', role, points: MISSING_ROLE[role][0], message: MISSING_ROLE[role][1] });
      if (count > 1) {
        const points = (count - 1) * DUPLICATE_ROLE_POINTS;
        roleWarnings.push({ code: 'FUNCAO_REPETIDA', role, points, message: `${count} jogadores de ${ROLE_LABEL[role]} disputam o mesmo espaço.` });
      }
    }
  }
  const roleBalanceScore = Math.max(0, squad.length * 7 - roleWarnings.reduce((sum, w) => sum + w.points, 0));

  const pools = squad.map(strongMapsOf);
  const known = MAP_IDS.map((id): SharedMap => ({ mapId: id, players: pools.filter((p) => p.includes(id)).length })).sort((a, b) => b.players - a.players);
  const mapPoolScore = Math.min(25, Math.round(known.reduce((sum, k) => sum + Math.max(0, k.players - 1), 0) * 2.5));
  const sharedMaps = known.filter((k) => k.players >= 3);

  const [language, roles, maps] = [languageScore / 40, roleBalanceScore / 35, mapPoolScore / 25];
  const home = mapId && sharedMaps.some((s) => s.mapId === mapId) ? HOME_MAP_BONUS : 0;
  const bonus = (key: keyof TeamworkBonus, share: number) => Math.round((share * (MAX_TEAMWORK[key]! - HOME_MAP_BONUS) + home) * 10) / 10;
  return {
    total: languageScore + roleBalanceScore + mapPoolScore, languageScore, roleBalanceScore, mapPoolScore, links, roleWarnings, sharedMaps,
    // Troca pede função certa; flash pede call e mapa treinado; clutch pede comunicação limpa.
    tradeKillBonus: bonus('tradeKillBonus', roles * 0.6 + language * 0.4), flashAssistBonus: bonus('flashAssistBonus', maps * 0.6 + language * 0.4),
    clutchBonus: bonus('clutchBonus', language * 0.6 + roles * 0.4),
  };
}

/** Só os três bônus, do jeito que a partida recebe. */
export function lineupTeamwork(squad: UtCard[], context: ChemistryContext = {}, mapId?: MapId): Required<TeamworkBonus> {
  const { tradeKillBonus, flashAssistBonus, clutchBonus } = computeLineupChemistry(squad, context, mapId);
  return { tradeKillBonus, flashAssistBonus, clutchBonus };
}
