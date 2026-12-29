// Núcleo sem React: um único estado de idioma para a v3 e para as telas antigas (src/state/i18n.tsx).
import { agree } from "./agree";
import ptBR from "./locales/pt-BR";
import { DEFAULT_LOCALE, isLocale, localeMeta } from "./types";
import type {
  Catalog,
  Locale,
  TranslationKey,
  TranslationParams,
} from "./types";

/** O português vem no pacote: td() precisa dele para reconhecer os textos do motor. Cada outro idioma é um arquivo à parte. */
export const CATALOGS: Partial<Record<Locale, Catalog>> & { "pt-BR": Catalog } = { "pt-BR": ptBR };
const FILES: Record<Exclude<Locale, "pt-BR">, () => Promise<{ default: Catalog }>> = {
  "pt-PT": () => import("./locales/pt-PT"),
  en: () => import("./locales/en"),
  es: () => import("./locales/es"),
  fr: () => import("./locales/fr"),
  de: () => import("./locales/de"),
  ru: () => import("./locales/ru"),
  "zh-CN": () => import("./locales/zh-CN"),
  ja: () => import("./locales/ja"),
  kk: () => import("./locales/kk"),
  pl: () => import("./locales/pl"),
  tr: () => import("./locales/tr"),
};
/** Baixa os textos de um idioma, uma vez. Falhou: a próxima chamada tenta de novo. */
export async function loadLocale(l: Locale): Promise<void> {
  if (l === "pt-BR" || CATALOGS[l]) return;
  CATALOGS[l] = (await FILES[l]()).default;
}

/** Textos que chegam com a tela que os usa, como os dos minigames: os dez idiomas de cada um vêm no mesmo arquivo. */
export type TextPack = Record<Locale, Record<string, string>>;
const PACKED: Partial<Record<Locale, Record<string, string>>> = {};
export function addTexts(pack: TextPack): void {
  for (const l of Object.keys(pack) as Locale[]) PACKED[l] = { ...PACKED[l], ...pack[l] };
}

export const STORAGE_KEY = "rtm-locale-v3";
export const LEGACY_STORAGE_KEY = "rtm-lang-v1";

/** Primeiro idioma do navegador que o jogo fala; se ele não fala nenhum, inglês. */
export function detectLocale(languages: readonly string[]): Locale {
  const byPrefix: Record<string, Locale> = {
    pt: "pt-BR",
    ru: "ru",
    fr: "fr",
    de: "de",
    es: "es",
    en: "en",
    zh: "zh-CN",
    ja: "ja",
    kk: "kk",
    pl: "pl",
    tr: "tr",
  };
  for (const raw of languages) {
    const tag = String(raw).toLowerCase().replace("_", "-");
    if (tag === "pt-pt") return "pt-PT";
    const found = byPrefix[tag.split("-")[0]];
    if (found) return found;
  }
  // Sueco e outros idiomas que o jogo não fala: quem fala lê mais inglês que português. Sem idioma nenhum, o padrão.
  return languages.some(Boolean) ? "en" : DEFAULT_LOCALE;
}

/** A chave antiga guardava "pt", "en" ou "es". */
export const fromLegacy = (v: string | null): Locale | null =>
  v === "pt" ? "pt-BR" : isLocale(v) ? v : null;
export const toLegacy = (l: Locale): string => (l === "pt-BR" ? "pt" : l);

function readStored(): Locale | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isLocale(v) ? v : fromLegacy(localStorage.getItem(LEGACY_STORAGE_KEY));
  } catch {
    return null; // sem storage
  }
}

export function resolveInitialLocale(): Locale {
  const stored = readStored();
  if (stored) return stored;
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  return detectLocale(
    navigator.languages?.length
      ? navigator.languages
      : [navigator.language ?? ""],
  );
}

function applyToDocument(l: Locale) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = l;
  document.documentElement.dir = localeMeta(l).dir;
}

let current: Locale = resolveInitialLocale();
applyToDocument(current);
const listeners = new Set<() => void>();

export const getLocale = (): Locale => current;
let asked: Locale = current;
/** Idioma salvo que não chegou a tempo da abertura. */
let late: Locale | null = null;
/** Troca na hora se o idioma já está na memória. Se não, a tela segue no atual até ele chegar; sem rede, a promessa falha e nada muda. */
export async function setLocale(l: Locale): Promise<void> {
  if (!isLocale(l)) return;
  late = null;
  asked = l;
  if (!CATALOGS[l]) await loadLocale(l);
  // Escolheu outro no meio do caminho: vale o último.
  if (asked !== l) return;
  current = l;
  try {
    localStorage.setItem(STORAGE_KEY, l);
    localStorage.setItem(LEGACY_STORAGE_KEY, toLegacy(l));
  } catch {
    /* sem storage: vale só nesta sessão */
  }
  applyToDocument(l);
  listeners.forEach((f) => f());
}
/**
 * Abre no idioma salvo. Sem o arquivo dele em `limitMs`, o jogo abre em português: a escolha continua guardada, e a tela
 * troca sozinha se ele chegar antes de a pessoa escolher outro.
 */
export async function openLocale(limitMs = 4000): Promise<void> {
  const saved = current,
    file = loadLocale(saved);
  await Promise.race([file, new Promise((done) => setTimeout(done, limitMs))]).catch(() => {});
  if (CATALOGS[saved]) return;
  late = saved;
  current = asked = DEFAULT_LOCALE;
  applyToDocument(current);
  file.then(() => (late === saved ? setLocale(saved) : undefined), () => {});
}
export function subscribeLocale(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** Valor que já termina em ponto ("$ 64 тыс.", "$ 2 Mio.") no fim da frase: um ponto só. */
export function interpolate(text: string, params?: TranslationParams): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}(\.(?!\.))?/g, (whole, name: string, end = "") => {
    if (!(name in params)) return whole;
    const v = params[name];
    const said = v === null || v === undefined || typeof v === "boolean" ? "" : String(v);
    return said.endsWith(".") ? said : said + end;
  });
}

const isPortuguese = (l: Locale) => l === "pt-BR" || l === "pt-PT";
/** Idioma pedido → pt-BR → a própria chave, para nunca deixar buraco na tela. */
export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const text = interpolate(CATALOGS[locale]?.[key] || ptBR[key] || PACKED[locale]?.[key] || PACKED["pt-BR"]?.[key] || key, params);
  return params && isPortuguese(locale) ? agree(text) : text;
}
export const t = (key: TranslationKey, params?: TranslationParams): string =>
  translate(current, key, params);

/** Marca uma chave guardada em tabela de módulo; o texto sai depois, com td(). */
export const tk = (key: TranslationKey): TranslationKey => key;

// ---- Textos que chegam prontos do motor ----
// O motor e os saves guardam português. td() acha a chave pelo texto pt-BR, inclusive
// quando ele tem números no meio, e devolve o original se não houver tradução.
/** Códigos do motor cujo nome em português leva acento, espaço ou outra caixa: o texto do catálogo não é o código. */
const CODED: Partial<Record<string, TranslationKey>> = {
  UNIDO: "data.enum.unido", ESTAVEL: "data.enum.estavel", DIVIDIDO: "data.enum.dividido", EM_CRISE: "data.enum.emCrise", ATENCAO: "data.enum.atencao",
  LIDER: "data.enum.lider", ICONE: "data.enum.icone", TROFEU: "data.enum.trofeu", ROTACAO: "data.enum.rotacao", MEDIO: "data.enum.medio",
};
let exact: Map<string, TranslationKey> | null = null;
let patterns: { re: RegExp; names: string[]; key: TranslationKey }[] = [];
const memo = new Map<string, string>();
let memoLocale: Locale | null = null;

function buildIndex() {
  exact = new Map();
  patterns = [];
  for (const key of Object.keys(ptBR) as TranslationKey[]) {
    const text: string = ptBR[key];
    if (!text.includes("{")) {
      if (!exact.has(text)) exact.set(text, key);
      continue;
    }
    // Só os modelos do motor viram padrão: os da interface já chegam por t().
    if (!key.startsWith("data.")) continue;
    const names: string[] = [];
    const source = text
      .split(/(\{\w+\})/)
      .map((part) => {
        if (!/^\{\w+\}$/.test(part))
          return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.push(part.slice(1, -1));
        // "St. Julian’s" é um nome só: o ponto dele não fecha frase.
        return "((?:St\\. |.)*?)";
      })
      .join("");
    patterns.push({ re: new RegExp(`^${source}$`, "s"), names, key });
  }
  // O modelo com mais texto fixo ganha do mais genérico.
  const fixed = (k: TranslationKey) => ptBR[k].replace(/\{\w+\}/g, "").length;
  patterns.sort((a, b) => fixed(b.key) - fixed(a.key));
}

/** "15.000", "1,5" e "US$ 45 mil" chegam no formato pt-BR e saem no do idioma atual. */
function localizePart(part: string): string {
  const whole = /^([+-]?)(\d{1,3}(?:\.\d{3})+)$/.exec(part);
  if (whole) return whole[1] + formatNumber(Number(whole[2].replaceAll(".", "")));
  if (/^\d+,\d+$/.test(part))
    return formatDecimal(Number(part.replace(",", ".")), part.length - part.indexOf(",") - 1);
  const money = /^US\$ (-?[\d.]+(?:,\d+)?) (mil?)$/.exec(part);
  if (money) return formatMoneyK(Number(money[1].replaceAll(".", "").replace(",", ".")) * (money[2] === "mi" ? 1000 : 1));
  const found = td(part);
  if (found !== part || !/^\p{Ll}/u.test(part)) return found;
  // Rótulo que o motor pôs no meio da frase, com a inicial minúscula. Em alemão o substantivo fica com a maiúscula, em
  // chinês e japonês letra latina maiúscula já é nome, e sigla ou "Major" não muda em idioma nenhum.
  const name = part[0].toUpperCase() + part.slice(1),
    known = td(name);
  return known === name ? part : ["de", "ja", "zh-CN"].includes(current) || /^(?:\p{Lu}{2}|Major\b)/u.test(known) ? known : known[0].toLocaleLowerCase(tag()) + known.slice(1);
}

/** `whole`: só vale a tradução do texto inteiro. Sem isso, um trecho meio conhecido volta com a outra metade em português. */
function lookup(text: string, split = true, whole = false): string | null {
  if (Object.hasOwn(ptBR, text)) return t(text as TranslationKey);
  const coded = Object.hasOwn(CODED, text) && CODED[text];
  if (coded) return t(coded);
  if (current === DEFAULT_LOCALE) return null;
  if (!exact) buildIndex();
  const key = exact!.get(text);
  if (key) return t(key);
  // "De novo: " e "Semana 8: " abrem outra manchete inteira, que tem a tradução dela.
  const again = /^(?:De novo|Semana (\d+)): (.+)$/s.exec(text);
  if (again) return again[1] ? t("data.hltv.semanaManchete", { a: again[1], b: localizePart(again[2]) }) : t("data.hltv.deNovo", { a: localizePart(again[2]) });
  // "7.000 moedas, 2× Pack Ouro RMR": a lista vem antes, ou "{a}× {b}" engole a vírgula.
  const list = lookupList(text);
  if (list) return list;
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    // Trecho variável com ponto no meio e sem tradução própria engoliu a frase vizinha: "{a} foi o melhor em campo"
    // não pode levar junto o "A vitória rende 39 pontos. " que veio antes. Aí vale frase por frase.
    if (m.slice(1).some((part) => SENTENCE_END.test(part) && lookup(part, true, true) === null)) {
      const apart = split ? lookupSentences(text) : null;
      if (apart !== null || !split || whole) return apart;
    }
    const params: TranslationParams = {};
    // Um nome ou motivo dentro da frase pode ter tradução própria.
    p.names.forEach((n, i) => (params[n] = localizePart(m[i + 1])));
    return t(p.key, params);
  }
  return split ? lookupSentences(text) : null;
}

/** Fim de frase no meio do texto. "St. Julian’s" é um nome só: o ponto dele não fecha frase. */
const SENTENCE_END = /(?<=[.!?])(?<!\bSt\.) /;

/** Frases seguidas: cada modelo pode cobrir uma ou várias. Só troca se conhecer o texto todo. */
function lookupSentences(text: string): string | null {
  const parts = text.split(SENTENCE_END);
  for (let k = 1; k < parts.length; k++) {
    const head = parts.slice(0, k).join(" "),
      // "Nuke. Reforço cedo no bomb A": nome próprio sozinho numa frase não se traduz.
      first = lookup(head, false) ?? (/^[\p{Lu}\d][\p{L}\d]*\.$/u.test(head) ? head : null),
      rest = first === null ? null : lookup(parts.slice(k).join(" "));
    if (rest !== null) return `${first} ${rest}`;
  }
  return null;
}

/** Lista de prêmios: só troca se conhecer todas as partes. */
function lookupList(text: string): string | null {
  const parts = text.split(", ");
  if (parts.length < 2) return null;
  const done: string[] = [];
  for (const part of parts) {
    const found = lookup(part);
    if (found === null) return null;
    done.push(found);
  }
  return done.join(", ");
}

export function td(text: string): string;
export function td(text: string | null | undefined): string | undefined;
export function td(text: string | null | undefined): string | undefined {
  if (!text) return text ?? undefined;
  // O portal do jogo passou a ser a DRAFT5 em 27/12/2026. Carreira de antes guarda o nome antigo no texto.
  if (text.includes("HLTV")) text = text.replaceAll("HLTV", "DRAFT5");
  if (memoLocale !== current || memo.size > 2000) {
    memo.clear();
    memoLocale = current;
  }
  const hit = memo.get(text);
  if (hit !== undefined) return hit;
  const said = lookup(text) ?? text,
    out = isPortuguese(current) ? agree(said) : said;
  memo.set(text, out);
  return out;
}

// ---- Formatadores ----
function safe(run: () => string, fallback: () => string): string {
  try {
    return run();
  } catch {
    return fallback(); // navegador sem os dados do idioma ou opção inválida
  }
}
const tag = () => localeMeta(current).bcp47;
/** Montar um Intl.NumberFormat custa caro (o placar formata a cada quadro): um por idioma + opções. */
const numberFormats = new Map<string, Intl.NumberFormat>();
function numberFormat(options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const locale = tag();
  const key = options ? `${locale}|${JSON.stringify(options)}` : locale;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    if (numberFormats.size > 200) numberFormats.clear();
    numberFormats.set(key, format);
  }
  return format;
}

/** O menos é o tipográfico, igual ao dos sinais que as telas escrevem. */
export const formatNumber = (
  n: number,
  options?: Intl.NumberFormatOptions,
): string =>
  safe(
    () => numberFormat(options).format(n).replace("-", "−"),
    () => String(n),
  );
/** Número com casas fixas no formato do idioma: 1.18 → "1,18". */
export const formatDecimal = (n: number, digits: number): string =>
  formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Valores do save vêm em mil dólares: "US$ 4,35 mi" ou "US$ 45 mil". Salário anda de meio em meio mil: "US$ 9,5 mil". */
export const formatMoneyK = (k: number): string =>
  Math.abs(k) < 0.05
    ? t("career.usZero")
    : Math.abs(k) >= 1000
    ? t("career.usMi", { value: formatNumber(k / 1000, { maximumFractionDigits: 2 }) })
    : t("career.usMil2", { value: thousands(k) });
const thousands = (k: number) => formatNumber(Math.abs(k) < 20 ? Math.round(k * 10) / 10 : Math.round(k));
/** Faixa com a unidade escrita uma vez: "US$ 169–244 mil". De mil para milhão, cada ponta leva a sua. */
export const formatMoneyRangeK = (low: number, high: number): string => {
  const ends = [low, high].map(formatMoneyK);
  if (ends[0] === ends[1]) return ends[0];
  return low >= 0.05 && Math.round(high) < 1000
    ? t("career.usMil2", { value: `${thousands(low)}–${thousands(high)}` })
    : t("mesa.fromTo", { low: ends[0], high: ends[1] });
};
/** O dinheiro do jogo é em dólar: trocar o idioma não converte valores. */
export const formatCurrency = (
  n: number,
  currency = "USD",
  options?: Intl.NumberFormatOptions,
): string =>
  safe(
    () =>
      numberFormat({
        maximumFractionDigits: 0,
        ...options,
        style: "currency",
        currency,
      }).format(n),
    () => `${currency} ${n}`,
  );
export const formatDate = (
  date: Date | number | string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
): string =>
  safe(
    () => new Intl.DateTimeFormat(tag(), options).format(new Date(date)),
    () => String(date),
  );
/** Recebe fração: 0.42 → 42%. */
export const formatPercent = (
  n: number,
  options?: Intl.NumberFormatOptions,
): string =>
  safe(
    () =>
      new Intl.NumberFormat(tag(), {
        maximumFractionDigits: 0,
        ...options,
        style: "percent",
      }).format(n),
    () => `${Math.round(n * 100)}%`,
  );
