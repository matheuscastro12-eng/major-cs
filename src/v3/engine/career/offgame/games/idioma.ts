// Aula de calls: ligar a palavra ao que ela quer dizer e depois responder à call no tempo da partida.
// As línguas são as dos convidados: a do time e a de quem não entende o time.
import { makeRng, shuffle } from '../../../../../engine/rng.ts';
import type { Rng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { nativeLanguageOf } from '../../depth/lockerRoom.ts';
import { grade } from './grade.ts';
import type { GameGuest, GameResult, GameSetup } from './types.ts';

export const WORDS = ['behind', 'left', 'right', 'wait', 'go', 'help', 'bomb', 'smoke', 'window', 'door', 'careful', 'together'] as const;
export type WordId = (typeof WORDS)[number];
/** Segundos para ligar tudo. */
export const LINK_LIMIT = 22;

/** Na ordem de WORDS. */
const DICTIONARY = {
  pt: 'atrás|esquerda|direita|espera|vamos|ajuda|bomba|fumaça|janela|porta|cuidado|juntos',
  es: 'detrás|izquierda|derecha|espera|vamos|ayuda|bomba|humo|ventana|puerta|cuidado|juntos',
  en: 'behind|left|right|wait|go|help|bomb|smoke|window|door|careful|together',
  ru: 'сзади|слева|справа|жди|вперёд|помоги|бомба|дым|окно|дверь|осторожно|вместе',
  fr: 'derrière|gauche|droite|attends|allez|aide|bombe|fumée|fenêtre|porte|attention|ensemble',
  de: 'hinten|links|rechts|warte|los|Hilfe|Bombe|Rauch|Fenster|Tür|Vorsicht|zusammen',
  da: 'bagved|venstre|højre|vent|kom så|hjælp|bombe|røg|vindue|dør|pas på|sammen',
  sv: 'bakom|vänster|höger|vänta|kör|hjälp|bomb|rök|fönster|dörr|akta|tillsammans',
  fi: 'takana|vasen|oikea|odota|mene|apua|pommi|savu|ikkuna|ovi|varo|yhdessä',
  pl: 'z tyłu|lewo|prawo|czekaj|dawaj|pomoc|bomba|dym|okno|drzwi|uważaj|razem',
  cs: 'vzadu|vlevo|vpravo|čekej|jdeme|pomoc|bomba|kouř|okno|dveře|pozor|spolu',
  hu: 'hátul|bal|jobb|várj|gyerünk|segíts|bomba|füst|ablak|ajtó|vigyázz|együtt',
  ro: 'în spate|stânga|dreapta|așteaptă|hai|ajutor|bombă|fum|fereastră|ușă|atenție|împreună',
  bg: 'отзад|ляво|дясно|чакай|давай|помощ|бомба|дим|прозорец|врата|внимавай|заедно',
  sr: 'iza|levo|desno|čekaj|idemo|pomoć|bomba|dim|prozor|vrata|pazi|zajedno',
  sq: 'prapa|majtas|djathtas|prit|shko|ndihmë|bombë|tym|dritare|derë|kujdes|bashkë',
  tr: 'arkada|sol|sağ|bekle|hadi|yardım|bomba|duman|pencere|kapı|dikkat|birlikte',
  zh: '后面|左边|右边|等等|冲|帮忙|炸弹|烟雾|窗户|门|小心|一起',
  mn: 'ард|зүүн|баруун|хүлээ|яв|туслаач|бөмбөг|утаа|цонх|хаалга|болгоомжтой|хамт',
  ar: 'خلف|يسار|يمين|انتظر|هيا|ساعدني|قنبلة|دخان|نافذة|باب|انتبه|معًا',
  // Países que o vestiário junta em "outro idioma" e que têm jogador no circuito.
  lv: 'aizmugurē|pa kreisi|pa labi|gaidi|aiziet|palīgā|bumba|dūmi|logs|durvis|uzmanīgi|kopā',
  lt: 'už nugaros|kairėje|dešinėje|lauk|pirmyn|padėk|bomba|dūmai|langas|durys|atsargiai|kartu',
  et: 'taga|vasakul|paremal|oota|lähme|appi|pomm|suits|aken|uks|ettevaatust|koos',
  he: 'מאחור|שמאל|ימין|רגע|קדימה|עזרה|פצצה|עשן|חלון|דלת|זהירות|ביחד',
  nl: 'achter|links|rechts|wacht|kom op|help|bom|rook|raam|deur|pas op|samen',
  vi: 'phía sau|trái|phải|chờ|đi|giúp|bom|khói|cửa sổ|cửa|cẩn thận|cùng nhau',
  id: 'belakang|kiri|kanan|tunggu|ayo|tolong|bom|asap|jendela|pintu|awas|bersama',
} as const;
export type Tongue = keyof typeof DICTIONARY;
export const TONGUES = Object.keys(DICTIONARY) as Tongue[];
const TABLE = Object.fromEntries(TONGUES.map((t) => [t, Object.fromEntries(DICTIONARY[t].split('|').map((w, i) => [WORDS[i], w]))])) as Record<Tongue, Record<WordId, string>>;
export const wordIn = (tongue: Tongue, id: WordId) => TABLE[tongue][id];

const APART: Record<string, Tongue> = { LV: 'lv', LT: 'lt', EE: 'et', IL: 'he', NL: 'nl', VN: 'vi', ID: 'id' };
/** null: língua que a aula não conhece. */
export function tongueOf(nation: string): Tongue | null {
  const own = nativeLanguageOf(nation);
  return APART[nation] ?? (own !== 'outra' && own in DICTIONARY ? (own as Tongue) : null);
}
/** A mesma conta do vestiário: três ou mais mandam; sem maioria, inglês. */
function teamTongue(guests: readonly GameGuest[]): Tongue {
  const count = new Map<Tongue, number>();
  for (const g of guests) { const t = tongueOf(g.nation); if (t) count.set(t, (count.get(t) ?? 0) + 1); }
  const top = [...count].sort((a, b) => b[1] - a[1])[0];
  return top && (top[1] >= 3 || top[1] === guests.length) ? top[0] : 'en';
}

export type Mode = 'one' | 'all';
export interface Call {
  by: string;
  words: WordId[];
  options: WordId[][];
  answer: number;
  /** Segundos para responder. */
  window: number;
  /** O que o rádio deixou passar da palavra, quando ele falha. */
  heard: string | null;
}
export interface Lesson {
  setup: GameSetup;
  /** Quem não entende o time, ou quem puxa a aula se todos se entendem. */
  focus: string;
  foreign: boolean;
  team: Tongue;
  other: Tongue;
  /** A língua da palavra solta, a que se aprende. */
  bare: Tongue;
  /** A língua do lado que explica, com o desenho. */
  mean: Tongue;
  words: WordId[];
  /** Ordem das palavras em cada coluna. */
  left: WordId[];
  right: WordId[];
  calls: Record<Mode, Call[]>;
}
export interface LessonRun {
  mode: Mode;
  /** Ligadas de primeira. */
  linked: number;
  /** Uma por call: acertou, e quanto da janela sobrou (0 a 1). */
  answers: { ok: boolean; spare: number }[];
}

/** A palavra com buracos no meio. Curta demais, passa inteira. */
export function garble(word: string, rng: Rng): string | null {
  const letters = [...word.normalize('NFC')], spots = letters.map((_, i) => i).filter((i) => i > 0 && i < letters.length - 1 && letters[i] !== ' ');
  if (letters.length < 5) return null;
  const gone = new Set(shuffle(rng, spots).slice(0, Math.ceil(spots.length * 0.45)));
  return letters.map((c, i) => (gone.has(i) ? '·' : c)).join('');
}

function makeCalls(rng: Rng, mode: Mode, hard: number, words: WordId[], bare: Tongue, voices: string[]): Call[] {
  const all = mode === 'all', count = all ? 7 : 6, doubles = all ? 3 : 1, slow = (all ? 4.2 : 5.4) - 1.6 * hard, quick = (all ? 3.1 : 4.4) - 1.25 * hard;
  const line = [...shuffle(rng, words), ...shuffle(rng, words)], noisy = 1 + Math.floor(rng() * (count - doubles - 1));
  return Array.from({ length: count }, (_, i): Call => {
    const said = line[i % line.length], rest = shuffle(rng, words.filter((w) => w !== said)), window = slow + ((quick - slow) * i) / (count - 1), by = voices[i % Math.max(1, voices.length)] ?? '';
    if (i < count - doubles) {
      const options = shuffle(rng, [said, ...rest.slice(0, 3)]).map((w) => [w]);
      return { by, words: [said], options, answer: options.findIndex(([w]) => w === said), window, heard: i === noisy ? garble(wordIn(bare, said), rng) : null };
    }
    // Call dupla: cada opção errada tem metade certa, então é preciso ouvir as duas.
    const [then, x, y] = rest, options = shuffle(rng, [[said, then], [said, x], [x, then], [y, then]]);
    return { by, words: [said, then], options, answer: options.findIndex(([a, b]) => a === said && b === then), window: window + 0.9, heard: null };
  });
}

/** `ui` é a língua do jogo: se for uma das duas da aula, ela fica do lado que explica. */
export function create(setup: GameSetup, ui = 'pt'): Lesson {
  const rng = makeRng(hashSeed(`idioma-${setup.seed}`)), hard = Math.min(1, Math.max(0, setup.difficulty)), { guests } = setup, team = teamTongue(guests);
  const apart = guests.filter((g) => (tongueOf(g.nation) ?? team) !== team), paired = apart.filter((g) => setup.pair?.includes(g.id)), pool = paired.length ? paired : apart.length ? apart : guests;
  const focus = pool[Math.floor(rng() * pool.length)], foreign = apart.length > 0;
  const other = foreign ? tongueOf(focus.nation)! : team !== 'en' ? 'en' : (['pt', 'ru', 'fr', 'da'] as const)[Math.floor(rng() * 4)];
  const bare = other === ui ? team : other, mean = bare === team ? other : team, count = hard < 0.34 ? 4 : hard < 0.67 ? 5 : 6;
  // Palavra igual nas duas línguas não ensina nada.
  const words = shuffle(rng, WORDS.filter((w) => wordIn(bare, w).toLowerCase() !== wordIn(mean, w).toLowerCase())).slice(0, count);
  const left = shuffle(rng, words);
  let right = shuffle(rng, words);
  if (right.every((w, i) => w === left[i])) right = [...right.slice(1), right[0]];
  const speakers = guests.filter((g) => tongueOf(g.nation) === bare).map((g) => g.id), everyone = shuffle(rng, guests.map((g) => g.id)), voices = [...speakers, ...everyone.filter((id) => !speakers.includes(id))];
  return {
    setup, focus: focus?.id ?? '', foreign, team, other, bare, mean, words, left, right,
    calls: { one: makeCalls(rng, 'one', hard, words, bare, speakers.length ? speakers : voices.slice(0, 1)), all: makeCalls(rng, 'all', hard, words, bare, voices) },
  };
}

/** Entender na hora vale mais que decorar. Com o time todo a aula rende mais; a dois, tem teto. */
export function score(lesson: Lesson, run: LessonRun): GameResult {
  const { guests } = lesson.setup, focus = guests.find((g) => g.id === lesson.focus), right = run.answers.filter((a) => a.ok), total = lesson.calls[run.mode].length;
  // Responder com um terço da janela de sobra já é resposta de partida.
  const quick = right.length ? right.reduce((sum, a) => sum + Math.min(1, a.spare / 0.35), 0) / total : 0;
  const raw = 0.35 * (run.linked / lesson.words.length) + 0.5 * (right.length / total) + 0.15 * quick, quality = raw * (run.mode === 'one' ? 0.88 : 1);
  const also = guests.filter((g) => g.id !== lesson.focus && tongueOf(g.nation) !== lesson.team).map((g) => g.id), helper = lesson.calls.all.find((c) => c.by && c.by !== lesson.focus)?.by;
  const stars = raw < 0.45 ? [] : run.mode === 'one' ? [lesson.focus] : [...new Set([lesson.focus, ...also, ...(helper ? [helper] : [])])];
  const hit = run.answers.findLastIndex((a) => a.ok), word = hit >= 0 ? lesson.calls[run.mode][hit].words[0] : lesson.words[0], params = { nick: focus?.nick ?? '' };
  const story: GameResult['story'] = raw < 0.45 ? { key: 'offgame.idioma.story.lost', params }
    : run.answers.length === total && right.length === total && run.linked === lesson.words.length ? { key: 'offgame.idioma.story.perfect', params }
    : run.mode === 'one' ? { key: 'offgame.idioma.story.one', params: { ...params, word: wordIn(lesson.foreign ? lesson.team : lesson.other, word) } }
    : { key: 'offgame.idioma.story.all', params: { ...params, word: wordIn(lesson.other, word) } };
  return { score: grade(quality, 2), stars: stars.filter(Boolean), cold: raw < 0.3 && lesson.focus ? [lesson.focus] : [], story };
}
