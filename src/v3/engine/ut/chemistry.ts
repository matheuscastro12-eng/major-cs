// Química de CS: idioma, função e entrosamento. É ela que entra na força do quinteto dentro da partida.
// computeUtChemistry (cards.ts) continua valendo para os requisitos dos DMEs.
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

export const UT_COACHES: UtCoach[] = [
  { id: 'zews', nick: 'zews', languages: ['PT-BR', 'EN'] }, { id: 'sidde', nick: 'sidde', languages: ['PT-BR', 'EN'] },
  { id: 'zonic', nick: 'zonic', languages: ['DA', 'EN'] }, { id: 'xtqzzz', nick: 'XTQZZZ', languages: ['FR', 'EN'] },
  { id: 'hally', nick: 'hally', languages: ['RU', 'EN'] }, { id: 'b1ad3', nick: 'B1ad3', languages: ['UK', 'RU', 'EN'] },
];

// ─── Idiomas ─────────────────────────────────────────────────────────────────

const NATIVE: Record<string, string> = {
  BR: 'PT-BR', PT: 'PT-BR', RU: 'RU', BY: 'RU', KZ: 'RU', UA: 'UK', FR: 'FR', DK: 'DA', SE: 'SV', FI: 'FI', NO: 'NO', PL: 'PL', DE: 'DE',
  US: 'EN', CA: 'EN', GB: 'EN', AU: 'EN', NZ: 'EN', ZA: 'EN', ES: 'ES', AR: 'ES', CL: 'ES', UY: 'ES', GT: 'ES', CN: 'ZH', MN: 'MN', TR: 'TR',
  IL: 'HE', BA: 'SR', RS: 'SR', XK: 'SQ', SK: 'CS', CZ: 'CS', HU: 'HU', EE: 'ET', LV: 'LV', LT: 'LT', RO: 'RO',
};
/** Onde o profissional de CS costuma jogar em inglês sem depender de tradução. Aproximação de jogo, não censo. */
const ENGLISH_READY = new Set(['PT', 'DK', 'SE', 'FI', 'NO', 'PL', 'DE', 'IL', 'BA', 'RS', 'XK', 'SK', 'CZ', 'HU', 'EE', 'LV', 'LT', 'RO', 'ES', 'GT']);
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

/** Colega de clube já chega entrosado. Os outros precisam de 3 partidas para meio ponto e de 10 para o ponto inteiro. */
function pairSynergy(a: UtCard, b: UtCard, games: Record<string, number>): number {
  if (a.realClubId === b.realClubId && a.realClubId !== 'free-agent') return 1;
  const played = games[pairKey(a.playerId, b.playerId)] ?? 0;
  return played >= 10 ? 1 : played >= 3 ? 0.5 : 0;
}

// ─── Cálculo ─────────────────────────────────────────────────────────────────

export function computeCsChemistry(squad: UtCard[], context: ChemistryContext = {}): CsChemistry {
  const speakers = squad.map((card) => ({ card, languages: languagesOf(card) }));
  // O idioma do time é o que rende mais: nativo vale inteiro, segunda língua vale três quartos.
  let teamLanguage: string | null = null;
  let best = 0;
  for (const language of [...new Set(speakers.flatMap((s) => s.languages))].sort()) {
    const known = speakers.filter((s) => s.languages.includes(language));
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
  const outsiders = squad.length < 2 ? [] : speakers.filter((s) => !teamLanguage || !s.languages.includes(teamLanguage)).slice(0, MAX_OUTSIDERS);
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
  const coach = UT_COACHES.find((c) => c.id === context.coachId);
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
