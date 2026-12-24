// Endereços e textos curtos do portal: quando foi, que fase, quanto custou, qual número.
import type { CSSProperties } from "react";
import { playerPhoto } from "../../data/playerPhotos";
import { formatDecimal, formatNumber, t } from "../../i18n";
import { seasonWeekOf } from "../../engine/hltv/desk";
import type { PortalDeal, PortalMatch } from "../../engine/hltv/desk";
import type { HltvMetric } from "../../engine/hltv/hltvEngine";
import { roundName, stageName } from "../career/bracket";
import { dayShort } from "../career/fmText";
import { moneyK } from "../career/fmWeek";
import type { PortalWorld } from "./worlds";

/** Páginas que têm endereço. As que não têm viram texto: nada no portal leva a lugar nenhum. */
const PAGES = ["noticia"];
export const pageHref = (base: string, page: "noticia" | "partida" | "time" | "jogador", id: string | null | undefined): string | undefined =>
  id && PAGES.includes(page) ? `${base}${page}/${encodeURIComponent(id)}` : undefined;

/** O dia, quando é desta semana; senão a semana, com a temporada se for outra. */
export function whenText(abs: number, now: number, day?: number): string {
  if (abs === now && day !== undefined) return dayShort(day);
  const at = seasonWeekOf(abs);
  return at.season === seasonWeekOf(now).season ? t("hltv.week", { week: at.week }) : t("hltv.weekOf", { season: at.season, week: at.week });
}

export const stageText = (m: Pick<PortalMatch, "stage">): string =>
  m.stage ? `${stageName(m.stage)} · ${roundName(m.stage.round)}` : "";

export const points = (n: number) => formatNumber(n);

export const METRIC_LABEL: Record<HltvMetric, () => string> = {
  RATING: () => t("hltv.rating21"), ADR: () => "ADR", KAST: () => "KAST", IMPACT: () => t("hltv.impact"), CLUTCHES: () => t("hltv.clutches"),
};
export const metricText = (m: HltvMetric, v: number) =>
  m === "RATING" || m === "IMPACT" ? formatDecimal(v, 2) : m === "KAST" ? `${formatDecimal(v, 1)}%` : m === "ADR" ? formatDecimal(v, 1) : String(Math.round(v));

export const priceText = (d: PortalDeal) =>
  d.kind === "LIVRE" ? t("hltv.free") : d.kind === "EMPRESTIMO" ? t("hltv.loan") : d.priceK > 0 ? moneyK(d.priceK) : t("hltv.swap");

/** A cor do clube no campo da foto. */
export const fieldColor = (world: PortalWorld, clubId: string | null) =>
  ({ "--club": world.clubs.find((c) => c.id === clubId)?.primaryColor ?? "#2f4a6b" }) as CSSProperties;

export const hasPhoto = (nick: string) => !!playerPhoto(nick, false);
