// Em português a preposição acompanha o nome: "na IEM Rio", "da Liga", "no Moody Center". As telas e o motor escrevem uma
// forma só ("no {campeonato}", "na {arena}", "em {cidade}"), e a frase pronta ganha aqui a do nome que entrou. A carta que
// já estava no save também passa por aqui.
import { FEMININE_EVENTS } from "../data/tournaments";

const EVENTS = FEMININE_EVENTS.join("|"),
  ARENAS = "Estúdio|Moody Center|Oriental Sports Center|MVM Dome",
  /** A única cidade do calendário que pede artigo. */
  CITY = "Rio de Janeiro";
/** Quase nenhum texto leva um desses nomes: a conta cara é só para os que levam. */
const NAMED = new RegExp(`${EVENTS}|${ARENAS}|${CITY}`);
const FEMININE = new RegExp(`(?<!\\p{L})([Aa]o|[Oo]|[NnDd]o|[Pp]elo) (?=(?:${EVENTS})(?!\\p{L}))`, "gu");
const MASCULINE = new RegExp(`(?<!\\p{L})(?:([NnDd])a (?=(?:${ARENAS})(?!\\p{L}))|([Ee])m (?=${CITY}))`, "gu");

const toFeminine = (word: string) => (word === "ao" ? "à" : word === "Ao" ? "À" : word.slice(0, -1) + (word === "O" ? "A" : "a"));

export const agree = (text: string): string => (NAMED.test(text) ? text
  .replace(FEMININE, (_, word: string) => `${toFeminine(word)} `)
  .replace(MASCULINE, (_, article?: string, inside?: string) => `${article ?? (inside === "E" ? "N" : "n")}o `) : text);
