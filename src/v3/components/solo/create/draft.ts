// O rascunho da criação: o que a pessoa está montando, com os mesmos campos de quem nasce dele.
import { makeRng, randomSeed } from "../../../../engine/rng";
import { drawAppearance, SOLO_ARCHETYPES, SOLO_COUNTRIES } from "../../../engine/solo/content";
import { SOLO_NICK_MAX } from "../../../engine/solo/soloCareer";
import type { CreateSoloInput, SoloAppearance, SoloArchetype } from "../../../engine/solo/types";
import type { Locale } from "../../../i18n";
import type { PlayerRole } from "../../../types";

export interface Draft extends Required<Omit<CreateSoloInput, "city">> {
  appearance: SoloAppearance;
  /** A pessoa escolheu o estilo: trocar de função não mexe mais nele. */
  styled: boolean;
}

export const STYLES = Object.keys(SOLO_ARCHETYPES) as SoloArchetype[];
/** O estilo que nasceu para cada função. */
const STYLE_OF = Object.fromEntries(STYLES.map((id) => [SOLO_ARCHETYPES[id].bestRole, id])) as Record<PlayerRole, SoloArchetype>;
/** As duas habilidades que o estilo mais puxa. */
export const topBoosts = (id: SoloArchetype): { at: number; by: number }[] =>
  SOLO_ARCHETYPES[id].bonus.map((by, at) => ({ at, by })).sort((a, b) => b.by - a.by).slice(0, 2);

const COUNTRY_OF: Partial<Record<Locale, string>> = { "pt-PT": "PT", en: "US", es: "ES", fr: "FR", de: "DE", ru: "RU", "zh-CN": "CN", ja: "JP", kk: "KZ", pl: "PL", tr: "TR" };
/** De onde a pessoa deve ser: a região do navegador no idioma do jogo ("es-AR") ou o país do idioma. */
export function countryOf(locale: Locale, languages: readonly string[]): string {
  const [speech] = locale.split("-");
  for (const tag of languages) {
    const [language, ...rest] = tag.split("-"),
      region = rest.find((part) => SOLO_COUNTRIES.includes(part));
    if (language === speech && region) return region;
  }
  return COUNTRY_OF[locale] ?? "BR";
}

export const newDraft = (nick: string, nationality: string, seed = randomSeed()): Draft => ({
  nick: nick.trimStart().slice(0, SOLO_NICK_MAX), age: 17, nationality, role: "ENTRY", archetype: STYLE_OF.ENTRY, styled: false,
  appearance: drawAppearance(makeRng(seed)), startPath: "ACADEMIA", seed,
});
export const withRole = (d: Draft, role: PlayerRole): Draft => ({ ...d, role, archetype: d.styled ? d.archetype : STYLE_OF[role] });
export const withStyle = (d: Draft, archetype: SoloArchetype): Draft => ({ ...d, archetype, styled: true });

/** O que ficou montado quando a pessoa saiu da tela sem assinar. */
let left: Draft | null = null;
export const leftDraft = (): Draft | null => left;
export const leaveDraft = (d: Draft | null): void => void (left = d);
