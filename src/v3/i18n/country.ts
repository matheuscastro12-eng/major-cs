// Nome do país no idioma da tela. Quem sabe é o navegador: nenhum idioma precisa carregar a lista.
import { getLocale } from "./core";

const names = new Map<string, Intl.DisplayNames>();

/** "BR" vira "Brasil". Código que o navegador não conhece fica como está. */
export function countryName(code: string): string {
  const lang = getLocale();
  try {
    if (!names.has(lang)) names.set(lang, new Intl.DisplayNames([lang], { type: "region" }));
    return names.get(lang)!.of(code) ?? code;
  } catch {
    return code;
  }
}
