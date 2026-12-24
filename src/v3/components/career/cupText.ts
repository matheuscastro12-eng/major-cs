// Textos curtos da chave: cabem em cima de uma coluna estreita ou numa linha só.
import { t, td } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { FmRound } from "../../engine/career/types";
import { roundName } from "./bracket";

const SHORT: Partial<Record<FmRound, TranslationKey>> = { UB1: "cup.short.ub1", UB2: "cup.short.ub2", LB1: "cup.short.lb1", LB2: "cup.short.lb2" };
export const roundShort = (round: FmRound): string => {
  const key = SHORT[round];
  return key ? t(key) : roundName(round);
};

/** Os três primeiros nomes, e quantos ficaram de fora. */
export const firstNames = (names: string[]) => names.slice(0, 3).map((n) => td(n)).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");
