import type ptBR from "./locales/pt-BR";

export type Locale =
  | "pt-BR"
  | "pt-PT"
  | "en"
  | "es"
  | "fr"
  | "de"
  | "ru"
  | "zh-CN"
  | "ja"
  | "kk"
  | "pl"
  | "tr";

export interface LocaleMeta {
  code: Locale;
  /** Nome do idioma escrito nele mesmo. */
  nativeName: string;
  shortCode: string;
  englishName: string;
  dir: "ltr" | "rtl";
  bcp47: string;
  /** Moeda local de referência. Os valores do jogo são sempre em dólar. */
  currency: string;
}

/** Toda chave nasce no catálogo pt-BR; os outros têm de cobrir as mesmas. */
export type TranslationKey = keyof typeof ptBR;
export type Catalog = Record<TranslationKey, string>;
/** null, undefined e booleanos viram texto vazio, como no JSX. */
export type TranslationValue = string | number | boolean | null | undefined;
export type TranslationParams = Record<string, TranslationValue>;
export type Translate = (
  key: TranslationKey,
  params?: TranslationParams,
) => string;

const meta = (
  code: Locale,
  nativeName: string,
  shortCode: string,
  englishName: string,
  bcp47: string,
  currency: string,
): LocaleMeta => ({
  code,
  nativeName,
  shortCode,
  englishName,
  dir: "ltr",
  bcp47,
  currency,
});

export const DEFAULT_LOCALE: Locale = "pt-BR";

export const LOCALES: readonly LocaleMeta[] = [
  meta("pt-BR", "Português (BR)", "PT-BR", "Portuguese (Brazil)", "pt-BR", "BRL"),
  meta("pt-PT", "Português (PT)", "PT-PT", "Portuguese (Portugal)", "pt-PT", "EUR"),
  meta("ru", "Русский", "RU", "Russian", "ru-RU", "RUB"),
  meta("fr", "Français", "FR", "French", "fr-FR", "EUR"),
  meta("de", "Deutsch", "DE", "German", "de-DE", "EUR"),
  meta("es", "Español", "ES", "Spanish", "es-ES", "EUR"),
  meta("en", "English", "EN", "English", "en-US", "USD"),
  meta("zh-CN", "简体中文", "ZH", "Simplified Chinese", "zh-CN", "CNY"),
  meta("ja", "日本語", "JA", "Japanese", "ja-JP", "JPY"),
  meta("kk", "Қазақша", "KK", "Kazakh", "kk-KZ", "KZT"),
  meta("pl", "Polski", "PL", "Polish", "pl-PL", "PLN"),
  meta("tr", "Türkçe", "TR", "Turkish", "tr-TR", "TRY"),
];

export const isLocale = (v: unknown): v is Locale =>
  LOCALES.some((l) => l.code === v);
export const localeMeta = (code: Locale): LocaleMeta =>
  LOCALES.find((l) => l.code === code) ?? LOCALES[0];
