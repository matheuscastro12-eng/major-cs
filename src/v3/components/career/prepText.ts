// Frases das fichas do preparo: em que momento cada uma vale, quantos rounds isso dá e quando foi decidida.
import { formatDecimal, formatNumber, t, td } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { SEASON_WEEKS } from "../../data/tournaments";
import * as F from "../../engine/career/fmCareer";
import { isOwnPlay } from "../../data/plays";
import { playName } from "../../engine/plays";
import type { PrepCard, PrepWhen } from "../../types";
import { dayFull } from "./fmText";

const WHEN: Record<PrepWhen, TranslationKey> = {
  ALWAYS: "prep.when.ALWAYS", PLAY: "prep.when.PLAY", TR: "prep.when.TR", CT: "prep.when.CT", PISTOL: "prep.when.PISTOL", FORCE: "prep.when.FORCE", AWP: "prep.when.AWP",
  PAUSE: "prep.when.PAUSE", FAKE: "prep.when.FAKE", SPLIT: "prep.when.SPLIT", DEFEND: "prep.when.DEFEND", HIT_A: "prep.when.HIT_A", HIT_B: "prep.when.HIT_B",
  RETAKE: "prep.when.RETAKE", POSTPLANT: "prep.when.POSTPLANT", EXECUTE: "prep.when.EXECUTE", SITE_A: "prep.when.SITE_A", SITE_B: "prep.when.SITE_B",
  OPENING: "prep.when.OPENING", TRADES: "prep.when.TRADES", TRADED: "prep.when.TRADED", ANTI_ECO: "prep.when.ANTI_ECO",
  STAR: "prep.when.STAR", LAST: "prep.when.LAST", POINT: "prep.when.POINT", MOVE: "prep.when.MOVE",
};
/** O mesmo momento, de um lado só. */
const SIDED: Partial<Record<string, TranslationKey>> = {
  "PISTOL-TR": "prep.when.PISTOL_TR", "PISTOL-CT": "prep.when.PISTOL_CT", "OPENING-CT": "prep.when.OPENING_CT", "TRADES-TR": "prep.when.TRADES_TR",
};

/** "nas retomadas", "no pistol de CT". */
export const whenText = ({ when, side }: Pick<PrepCard, "when" | "side">): string => t(SIDED[`${when}-${side}`] ?? WHEN[when]);

/** Rounds de um mapa, em média. */
const MAP_ROUNDS = 20;
/** "uns 4 rounds por mapa". Vazio quando vale em todos. */
export function oftenText(card: Pick<PrepCard, "when" | "side" | "share">): string {
  const n = Math.round(F.cardShare(card) * MAP_ROUNDS);
  return n >= MAP_ROUNDS ? "" : n <= 1 ? t("prep.roundOne") : t("prep.rounds", { n });
}

/** Semana do calendário de um dia ou de uma semana absoluta da carreira. */
export const weekOf = (weekAbs: number): number => ((weekAbs - 1) % SEASON_WEEKS) + 1;

/** O dia da decisão: "quinta" nesta semana, "semana 3" nas de antes. */
export function decidedText(s: F.FmCareerState, day: number | undefined): string {
  if (day === undefined) return "";
  const today = F.absDay(s),
    week = Math.floor(day / F.DAYS_PER_WEEK);
  if (week === Math.floor(today / F.DAYS_PER_WEEK)) return dayFull(day);
  return t("prep.week", { n: weekOf(week + 1) });
}

/** Ponto por round, com sinal e no formato do idioma. */
export const pp = (n: number): string => (n < 0 ? "−" : "+") + formatNumber(Math.abs(n), { maximumFractionDigits: 1 });
/** O mesmo com a casa sempre à mostra: numa coluna, "+4,0" e "+1,5" se comparam de relance, e meio ponto já separa uma semana da outra. */
export const tenths = (n: number): string => (Math.round(n * 10) === 0 ? "0" : (n < 0 ? "−" : "+") + formatDecimal(Math.abs(n), 1));
/** Pontos de chance: inteiros. */
export const points = (n: number): string => (n < 0 ? "−" : "+") + formatNumber(Math.abs(Math.round(n)));

export const cardName = ({ label, source, play }: Pick<PrepCard, "label"> & Partial<Pick<PrepCard, "source" | "play">>): string =>
  play ? (isOwnPlay(play) ? label : t(playName(play))) : source === "STYLE" ? t("prep.pace", { style: td(label) }) : td(label);
