// Nomes curtos da chave: cabem em cima de uma coluna estreita.
import { t } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { FmRound } from "../../engine/career/types";
import { roundName } from "./bracket";

const SHORT: Partial<Record<FmRound, TranslationKey>> = { UB1: "cup.short.ub1", UB2: "cup.short.ub2", LB1: "cup.short.lb1", LB2: "cup.short.lb2" };
export const roundShort = (round: FmRound): string => {
  const key = SHORT[round];
  return key ? t(key) : roundName(round);
};
