// O texto dos grupos de treino: um arquivo por idioma, que só baixa quando a tela abre.
import { useEffect, useState } from "react";
import { interpolate } from "../core";
import { useI18n } from "../index";
import type { Locale, TranslationParams } from "../types";
import type pt from "./pt-BR";

type Wide<T> = T extends string ? string : { readonly [K in keyof T]: Wide<T[K]> };
/** Mesmas chaves e mesmas quantidades do português. */
export type ScrimText = Wide<typeof pt>;

export const SCRIM_FILES: Record<Locale, () => Promise<{ default: ScrimText }>> = {
  "pt-BR": () => import("./pt-BR"), "pt-PT": () => import("./pt-PT"), en: () => import("./en"), es: () => import("./es"), fr: () => import("./fr"),
  de: () => import("./de"), ru: () => import("./ru"), "zh-CN": () => import("./zh-CN"), ja: () => import("./ja"), kk: () => import("./kk"), pl: () => import("./pl"), tr: () => import("./tr"),
};
const loaded: Partial<Record<Locale, ScrimText>> = {};
/** Baixa um idioma antes de desenhar: é o que o teste usa. */
export const loadScrimText = async (locale: Locale): Promise<ScrimText> => (loaded[locale] = (await SCRIM_FILES[locale]()).default);

/** null enquanto baixa. Sem rede, vale o último idioma que chegou. */
export function useScrimText(): ScrimText | null {
  const { locale } = useI18n();
  const [, arrived] = useState(0);
  useEffect(() => {
    if (loaded[locale]) return;
    let gone = false;
    loadScrimText(locale).then(() => { if (!gone) arrived((n) => n + 1); }, () => {});
    return () => void (gone = true);
  }, [locale]);
  return loaded[locale] ?? Object.values(loaded)[0] ?? null;
}

/** Frase com os fatos no lugar. O dia que abre uma frase ganha a maiúscula. */
export function fillScrim(text: string, params?: TranslationParams): string {
  const day = String(params?.day ?? "");
  return interpolate(text.replace(/(^|[.!?] )\{day\}/g, (_, before: string) => before + day.charAt(0).toLocaleUpperCase() + day.slice(1)), params);
}
