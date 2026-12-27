/* eslint-disable react-refresh/only-export-components -- ponto único de entrada do i18n */
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import * as core from "./core";
import { LOCALES } from "./types";
import type { Locale, LocaleMeta, Translate } from "./types";

export {
  CATALOGS,
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  detectLocale,
  formatCurrency,
  formatDate,
  formatDecimal,
  formatMoneyK,
  formatMoneyRangeK,
  formatNumber,
  formatPercent,
  getLocale,
  loadLocale,
  setLocale,
  t,
  td,
  tk,
} from "./core";
export { DEFAULT_LOCALE, LOCALES, isLocale, localeMeta } from "./types";
export type {
  Catalog,
  Locale,
  LocaleMeta,
  TranslationKey,
  TranslationParams,
} from "./types";

interface I18n {
  locale: Locale;
  locales: readonly LocaleMeta[];
  setLocale: (l: Locale) => Promise<void>;
  t: Translate;
  td: typeof core.td;
  formatNumber: typeof core.formatNumber;
  formatCurrency: typeof core.formatCurrency;
  formatDate: typeof core.formatDate;
  formatPercent: typeof core.formatPercent;
}

// Identidade nova a cada idioma: quem depende de `t` ou `td` em useMemo recalcula.
const build = (locale: Locale): I18n => ({
  locale,
  locales: LOCALES,
  setLocale: core.setLocale,
  t: (key, params) => core.translate(locale, key, params),
  td: ((text: string) => core.td(text)) as typeof core.td,
  formatNumber: (n, o) => core.formatNumber(n, o),
  formatCurrency: (n, c, o) => core.formatCurrency(n, c, o),
  formatDate: (d, o) => core.formatDate(d, o),
  formatPercent: (n, o) => core.formatPercent(n, o),
});

const Context = createContext<I18n | null>(null);

function useStore(): I18n {
  const locale = useSyncExternalStore(
    core.subscribeLocale,
    core.getLocale,
    core.getLocale,
  );
  return useMemo(() => build(locale), [locale]);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={useStore()}>{children}</Context.Provider>;
}

/** Fora do provedor usa o mesmo estado, então uma tela isolada também traduz. */
export function useI18n(): I18n {
  const own = useStore();
  return useContext(Context) ?? own;
}
