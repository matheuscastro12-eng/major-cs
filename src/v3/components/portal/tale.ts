// O texto de uma notícia, no idioma de quem lê. A que guarda o fato é escrita aqui: cada código é uma frase inteira do catálogo, em uma ou mais versões.
import { formatDate, formatDecimal, formatMoneyK, formatNumber, getLocale, t, td } from "../../i18n/core";
import type { Locale, TranslationKey } from "../../i18n/types";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";
import type { HltvShort } from "../../engine/hltv/shorts";
import { versionsOf } from "../../engine/hltv/tale";
import type { HltvTale, TaleWords } from "../../engine/hltv/tale";

export interface StoryText { headline: string; lead: string; paragraphs: string[] }
/** O que basta para escrever: a notícia inteira ou a cópia dela no Hall da Fama. */
export type Told = Pick<HltvArticle, "tale" | "headline"> & Partial<Pick<HltvArticle, "lead" | "paragraphs">>;

/** Idiomas em que as frases andam coladas. */
const TIGHT = new Set<Locale>(["ja", "zh-CN"]);

const write = (base: string, v: number, words: Record<string, string>): string => {
  const n = versionsOf(base);
  return n ? t(`${base}.${(v % n) + 1}` as TranslationKey, words) : "";
};

/** "2ª", "2nd", "2e": a vez, do jeito que o idioma escreve. Nos que não estão aqui, a frase já traz o que falta. */
const NTH: Partial<Record<Locale, (n: number) => string>> = {
  "pt-BR": (n) => `${n}ª`, "pt-PT": (n) => `${n}.ª`, es: (n) => `${n}.ª`, fr: (n) => `${n}e`, de: (n) => `${n}.`, ru: (n) => `${n}-й`, pl: (n) => `${n}.`, tr: (n) => `${n}.`,
  en: (n) => n + ((n % 100 > 10 && n % 100 < 14 ? "" : ["", "st", "nd", "rd"][n % 10]) || "th"),
};
const MONEY = /K$/,
  RATING = /ating\d?$/;
/** Dinheiro, rating, data, a vez e nome de campeonato, cidade ou patrocinador como cada idioma escreve. O resto vai como está. */
function say(key: string, v: string | number): string {
  if (typeof v === "number") {
    if (key === "nth") return NTH[getLocale()]?.(v) ?? String(v);
    return MONEY.test(key) ? formatMoneyK(v) : RATING.test(key) ? formatDecimal(v, 2) : key === "adr" ? formatDecimal(v, 1) : formatNumber(v);
  }
  return key === "event" || key === "city" || key === "sponsor" ? td(v) : key === "since" ? formatDate(v, { day: "numeric", month: "long", timeZone: "UTC" }) : v;
}
function spoken({ quote, ...w }: TaleWords): Record<string, string> {
  const words = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, say(k, v)]));
  // A frase da história chama de clube o outro lado.
  return quote ? { ...words, quote: t(quote as TranslationKey, { ...words, club: words.rival }) } : words;
}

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

/** Título, linha de apoio e parágrafos. O que o save já traz escrito em português, matéria antiga ou corpo de partida, só é traduzido. */
export function storyText(a: Told): StoryText {
  const told = a.tale && tellTale(a.tale);
  return told?.lead ? told : { headline: told?.headline ?? td(a.headline ?? ""), lead: td(a.lead ?? ""), paragraphs: (a.paragraphs ?? []).map((p) => td(p)) };
}

type Digest = Pick<HltvArticle, "shorts" | "tale">;
/** Marca o nome dentro da frase: apelido curto pode ser pedaço de outra palavra. */
const MARK = "\u0000";
/** Uma nota das curtas, em uma ou duas frases: o que vem antes do nome de quem ela fala, o nome e o que vem depois. Na mesma edição, duas do mesmo tipo saem com frases diferentes. */
export function shortParts({ shorts = [], tale }: Digest, note: HltvShort): string[] {
  const words = spoken(note.w),
    who = note.playerId ? "nick" : "club",
    v = (tale?.v ?? 0) + shorts.filter((n) => n.code === note.code).indexOf(note),
    said = [write(`news.c.${note.code}`, v, { ...words, [who]: MARK + words[who] + MARK }), note.plus && write(`news.s.${note.plus}`, 0, words)];
  return whole(said.filter(Boolean).join(TIGHT.has(getLocale()) ? "" : " ")).split(MARK);
}
export const shortText = (a: Digest, note: HltvShort): string => shortParts(a, note).join("");

const MONEY_GAPS = /\$ (?=\d)|(?<=\d) (?=(?:mil|mi|M|[kM]\$|Mio\.|Tsd\.|млн|тыс\.|мың)(?!\p{L}))|(?<=[kM]\$|Mio\.|Tsd\.|млн|мың) (?=US|\$)/gu;
const SCORE_DASH = /(?<=\d)–(?=\d)/g;
/** Valor e placar inteiros na mesma linha: "US$ 314 mil" não quebra depois do cifrão, nem "3–1" depois do traço. */
export const whole = (text: string): string => text.replace(MONEY_GAPS, (gap) => gap.replace(" ", "\u00a0")).replace(SCORE_DASH, "\u2060–\u2060");
export const headlineOf = (a: Told): string => whole(storyText(a).headline);
