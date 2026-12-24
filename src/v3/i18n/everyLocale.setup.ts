// Só nos testes: os dez idiomas já na memória, para trocar de idioma sem esperar arquivo.
import { loadLocale } from "./core";
import { LOCALES } from "./types";

await Promise.all(LOCALES.map((l) => loadLocale(l.code)));
