// Nome do país no idioma da tela. Quem sabe é o navegador: nenhum idioma precisa carregar a lista.
import { getLocale } from "./core";

const names = new Map<string, Intl.DisplayNames>();

/**
 * "BR" vira "Brasil". Palestina é o único em que o nome curto é o que todo mundo fala; nos outros, o curto vira sigla ("RU", "É.-U.").
 * Código que o navegador não conhece fica como está.
 */
export function countryName(code: string): string {
  const style = code === "PS" ? "short" : "long",
    key = getLocale() + style;
  try {
    if (!names.has(key)) names.set(key, new Intl.DisplayNames([getLocale()], { type: "region", style }));
    return names.get(key)!.of(code) ?? code;
  } catch {
    return code;
  }
}
