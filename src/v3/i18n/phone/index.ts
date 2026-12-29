// O texto do celular da Carreira: um arquivo por idioma, que só baixa com o Manager aberto.
import { useEffect, useState } from "react";
import { agree } from "../agree";
import { interpolate } from "../core";
import { useI18n } from "../index";
import type { Locale, TranslationParams } from "../types";
import type pt from "./pt-BR";

type Wide<T> = T extends string ? string : { readonly [K in keyof T]: Wide<T[K]> };
/** Mesmas chaves e mesmas quantidades do português. */
export type PhoneText = Wide<typeof pt>;

export const PHONE_FILES: Record<Locale, () => Promise<{ default: PhoneText }>> = {
  "pt-BR": () => import("./pt-BR"), "pt-PT": () => import("./pt-PT"), en: () => import("./en"), es: () => import("./es"), fr: () => import("./fr"),
  de: () => import("./de"), ru: () => import("./ru"), "zh-CN": () => import("./zh-CN"), ja: () => import("./ja"), kk: () => import("./kk"), pl: () => import("./pl"), tr: () => import("./tr"),
};
const loaded: Partial<Record<Locale, PhoneText>> = {};

/** null enquanto baixa. Sem rede, vale o último idioma que chegou. */
export function usePhoneText(): PhoneText | null {
  const { locale } = useI18n();
  const [, arrived] = useState(0);
  useEffect(() => {
    if (loaded[locale]) return;
    let gone = false;
    PHONE_FILES[locale]().then((file) => { loaded[locale] = file.default; if (!gone) arrived((n) => n + 1); }, () => {});
    return () => void (gone = true);
  }, [locale]);
  return loaded[locale] ?? Object.values(loaded)[0] ?? null;
}

/** Frase do celular com os fatos no lugar. Em português a preposição acompanha o nome do campeonato. */
export const fillPhone = (locale: Locale, text: string, params?: TranslationParams): string => {
  const said = interpolate(text, params);
  return locale.startsWith("pt") ? agree(said) : said;
};
/** "a.PAZ_H" e a posição levam à frase. */
export function phoneLine(text: PhoneText, group: string, at: number): string {
  const [a, b] = group.split("."),
    list = b ? (text[a as "c"] as Record<string, readonly string[]>)[b] : (text[a as "pile"] as readonly string[]);
  return list[at] ?? "";
}
