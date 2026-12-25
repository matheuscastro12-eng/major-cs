// Endereços e textos curtos do portal: quando foi, que fase, quanto custou, qual número.
import type { CSSProperties } from "react";
import { playerPhoto } from "../../data/playerPhotos";
import { VENUE_THEMES } from "../../data/tournaments";
import { formatDecimal, formatNumber, t, td } from "../../i18n";
import { seasonWeekOf } from "../../engine/hltv/desk";
import type { PortalDeal, PortalEvent, PortalMatch } from "../../engine/hltv/desk";
import type { HltvMetric } from "../../engine/hltv/hltvEngine";
import { roundName, stageName } from "../career/bracket";
import { dayShort } from "../career/fmText";
import { moneyK } from "../career/fmWeek";
import type { PortalWorld } from "./worlds";

/** Sem id não há página: o que apontaria para ela vira texto. */
export const pageHref = (base: string, page: "noticia" | "partida" | "time" | "jogador", id: string | null | undefined): string | undefined =>
  id ? `${base}${page}/${encodeURIComponent(id)}` : undefined;

const MONEY_GAPS = /\$ (?=\d)|(?<=\d) (?=(?:mil|mi|M|[kM]\$|Mio\.|Tsd\.|млн|тыс\.|мың)(?!\p{L}))|(?<=[kM]\$|Mio\.|Tsd\.|млн|мың) (?=US|\$)/gu;
/** A manchete no idioma da pessoa, com o valor inteiro na mesma linha: "US$ 314 mil" não quebra depois do cifrão. */
export const headlineOf = (a: { headline: string }) => td(a.headline).replace(MONEY_GAPS, (gap) => gap.replace(" ", "\u00a0"));

/** O dia, quando é desta semana; senão a semana, com a temporada se for outra. */
export function whenText(abs: number, now: number, day?: number): string {
  if (abs === now && day !== undefined) return dayShort(day);
  const at = seasonWeekOf(abs);
  return at.season === seasonWeekOf(now).season ? t("hltv.week", { week: at.week }) : t("hltv.weekOf", { season: at.season, week: at.week });
}

export const stageText = (m: Pick<PortalMatch, "stage">): string =>
  m.stage ? `${stageName(m.stage)} · ${roundName(m.stage.round)}` : "";

export const weeksText = ({ weeks: [from, to] }: PortalEvent) => (from === to ? t("hltv.week", { week: from }) : t("hltv.weeks", { from, to }));
export const cityOf = (e: PortalEvent) => (e.lan ? td(VENUE_THEMES[e.venue].city) : "Online");
/** "Semanas 25 e 26 · Budapeste · US$ 1,25 mi". */
export const eventLine = (e: PortalEvent) => [weeksText(e), cityOf(e), moneyK(e.prizePoolK)].join(" · ");

export const points = (n: number) => formatNumber(n);
/** Quanto falta para passar quem está logo acima no ranking. */
export const gapText = (gap: number, name: string) => (gap === 1 ? t("hltv.gapOne", { name }) : t("hltv.gap", { points: points(gap), name }));

export const METRIC_LABEL: Record<HltvMetric, () => string> = {
  RATING: () => t("hltv.rating21"), ADR: () => "ADR", KAST: () => "KAST", IMPACT: () => t("hltv.impact"), CLUTCHES: () => t("hltv.clutches"),
};
export const METRIC_HINT: Record<HltvMetric, () => string> = {
  RATING: () => t("hltv.notaGeralPorMapa"), ADR: () => t("hltv.danoMedioPorRound"), KAST: () => t("hltv.roundsEmQueFezDiferenca"), IMPACT: () => t("hltv.multikillsEAberturas"), CLUTCHES: () => t("hltv.1vxVencidos"),
};
export const metricText = (m: HltvMetric, v: number) =>
  m === "RATING" || m === "IMPACT" ? formatDecimal(v, 2) : m === "KAST" ? `${formatDecimal(v, 1)}%` : m === "ADR" ? formatDecimal(v, 1) : String(Math.round(v));

/** Quem ainda não jogou não tem nota. */
export const ratingText = ({ rating }: { rating: number }) => (rating ? formatDecimal(rating, 2) : "–");

export const priceText = (d: PortalDeal) =>
  d.kind === "LIVRE" ? t("hltv.free") : d.kind === "EMPRESTIMO" ? t("hltv.loan") : d.priceK > 0 ? moneyK(d.priceK) : t("hltv.swap");

export const clubColor = (world: PortalWorld, clubId: string | null) => world.clubs.find((c) => c.id === clubId)?.primaryColor ?? "#2f4a6b";
/** A cor do clube no campo da foto. */
export const fieldColor = (world: PortalWorld, clubId: string | null) => ({ "--club": clubColor(world, clubId) }) as CSSProperties;

export const hasPhoto = (nick: string) => !!playerPhoto(nick, false);
