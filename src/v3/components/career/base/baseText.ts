// Os nomes e as frases da sede: onde o clube mora, por que a mudança não sai hoje e que lugar visitar primeiro.
import type { RegionId } from "../../../data/realTeams";
import type { Tournament } from "../../../data/tournaments";
import * as F from "../../../engine/career/fmCareer";
import { t, td } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import { BASE_SUB, fmHref } from "../fmRoutes";
import { dayWhen } from "../fmText";
import { weekOf } from "../fmWeek";
import { REGION } from "../pick/pickText";
import { cash } from "../spotText";
import { VENUE_THEMES } from "../../../data/tournaments";

/** A cidade, ou o país de origem. */
export function placeName(s: F.FmCareerState, place: F.BasePlace): string {
  const city = F.cityOffer(place);
  return city ? td(VENUE_THEMES[city.venue].city) : countryName(F.getUserClub(s).country);
}
export const countryOf = (s: F.FmCareerState, place: F.BasePlace): string => countryName(F.cityOffer(place)?.country ?? F.getUserClub(s).country);
export const baseHref = (place: F.BasePlace): string => fmHref("diretoria", BASE_SUB, place);

/** Negativo leva o menos na frente do cifrão. */
export const money = (k: number): string => (k < 0 ? "−" : "") + cash(Math.abs(k));

/** Por que ela não pode ser assinada hoje. */
export function blockLine(s: F.FmCareerState, block: F.MoveBlock): string {
  switch (block.why) {
    case "VIAGEM": return t("sede.block.VIAGEM", { week: weekOf(block.arrives) });
    case "ESPERA": return t("sede.block.ESPERA", { week: weekOf(block.from) });
    case "MESA": return t("sede.block.MESA", { event: td(block.lock.name), last: dayWhen(s, block.lock.until) });
    case "CAIXA": return t("sede.block.CAIXA", { k: cash(block.missingK) });
    default: return t(`sede.block.${block.why}`);
  }
}

/** Evento fechado pela região: de onde ele aceita clube, e a cidade mais barata de lá. */
export function regionGate(s: F.FmCareerState, event: Tournament): { text: string; href?: string } | null {
  if (F.entryBar(s, event)?.why !== "REGION") return null;
  const names = event.regions.map((r: RegionId) => t(REGION[r])).join(", "),
    [near] = F.placesFor(s).filter((p) => event.regions.includes(F.regionOfPlace(s, p))).sort((a, b) => F.moveCostK(s, a) - F.moveCostK(s, b));
  return { text: t("sede.hintGo", { regions: names }), ...(near && { href: baseHref(near) }) };
}

export const WHY = {
  budapest: "sede.why.budapest", malta: "sede.why.malta", cologne: "sede.why.cologne", austin: "sede.why.austin", rio: "sede.why.rio", shanghai: "sede.why.shanghai", HOME: "sede.why.HOME",
} as const satisfies Record<F.BasePlace, TranslationKey>;
