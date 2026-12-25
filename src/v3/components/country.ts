// O nome de cada país no idioma de quem joga. Quem traduz é o navegador.
import { getLocale } from "../i18n";

const books = new Map<string, Intl.DisplayNames>();
/** Palestina é o único em que o nome curto é o que todo mundo fala; nos outros, o curto vira sigla ("RU", "É.-U."). */
export function countryName(code: string): string {
  const style = code === "PS" ? "short" : "long",
    key = getLocale() + style,
    book = books.get(key) ?? new Intl.DisplayNames([getLocale()], { type: "region", style });
  books.set(key, book);
  return book.of(code) ?? code;
}
