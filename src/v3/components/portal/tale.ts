// O texto de uma notícia, no idioma de quem lê. A que guarda o fato é escrita aqui: cada código é uma frase inteira do catálogo, em uma ou mais versões.
import { CATALOGS, formatDate, formatDecimal, formatMoneyK, getLocale, t, td } from "../../i18n/core";
import type { Locale, TranslationKey } from "../../i18n/types";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";
import type { HltvTale, TaleWords } from "../../engine/hltv/tale";

export interface StoryText { headline: string; lead: string; paragraphs: string[] }
/** O que basta para escrever: a notícia inteira ou a cópia dela no Hall da Fama. */
export type Told = Pick<HltvArticle, "tale" | "headline"> & Partial<Pick<HltvArticle, "lead" | "paragraphs">>;

/** Idiomas em que as frases andam coladas. */
const TIGHT = new Set<Locale>(["ja", "zh-CN"]);

const counts = new Map<string, number>();
/** Quantas versões uma frase tem: "news.TROCA.1", "news.TROCA.2"... */
export function versionsOf(base: string): number {
  const known = counts.get(base);
  if (known !== undefined) return known;
  let n = 0;
  while (Object.hasOwn(CATALOGS["pt-BR"], `${base}.${n + 1}`)) n++;
  counts.set(base, n);
  return n;
}
const write = (base: string, v: number, words: Record<string, string>): string => {
  const n = versionsOf(base);
  return n ? t(`${base}.${(v % n) + 1}` as TranslationKey, words) : "";
};

const MONEY = /K$/,
  RATING = /ating\d?$/;
/** Dinheiro, rating, data e nome de campeonato como cada idioma escreve. O resto vai como está. */
function say(key: string, v: string | number): string {
  if (typeof v === "number") return MONEY.test(key) ? formatMoneyK(v) : RATING.test(key) ? formatDecimal(v, 2) : String(v);
  return key === "event" ? td(v) : key === "since" ? formatDate(v, { day: "numeric", month: "long", timeZone: "UTC" }) : v;
}
const spoken = (w: TaleWords) => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, say(k, v)]));

/** Frases que só dizem o preço: com ele no título, sobram. */
const PRICE_ONLY = new Set(["custou", "multa"]);
function tellTale({ code, v, say: lines, w }: HltvTale): StoryText {
  const words = spoken(w),
    headline = write(`news.${code}`, v, words),
    priced = !!words.priceK && headline.includes(words.priceK),
    gap = TIGHT.has(getLocale()) ? "" : " ",
    [lead = "", ...paragraphs] = lines
      .map((line) => line.split(" ").filter((s) => !priced || !PRICE_ONLY.has(s)).map((s) => write(`news.s.${s}`, v, words)).join(gap))
      .filter(Boolean);
  return { headline, lead, paragraphs };
}

/** Título, linha de apoio e parágrafos. Matéria de save antigo já vem escrita em português: aí só traduz. */
export const storyText = (a: Told): StoryText =>
  a.tale ? tellTale(a.tale) : { headline: td(a.headline ?? ""), lead: td(a.lead ?? ""), paragraphs: (a.paragraphs ?? []).map((p) => td(p)) };

const MONEY_GAPS = /\$ (?=\d)|(?<=\d) (?=(?:mil|mi|M|[kM]\$|Mio\.|Tsd\.|млн|тыс\.|мың)(?!\p{L}))|(?<=[kM]\$|Mio\.|Tsd\.|млн|мың) (?=US|\$)/gu;
/** O título com o valor inteiro na mesma linha: "US$ 314 mil" não quebra depois do cifrão. */
export const headlineOf = (a: Told): string => storyText(a).headline.replace(MONEY_GAPS, (gap) => gap.replace(" ", "\u00a0"));
