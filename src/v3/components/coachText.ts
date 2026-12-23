import { tk } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { BuyType, CoachEconomy, TeamStyle } from "../types";

/** Mesmos nomes da prancheta da carreira. */
export const STYLE_LABEL: Record<TeamStyle, TranslationKey> = {
  PADRAO: tk("tactics.padrao"), AGRESSIVO: tk("tactics.agressivo"), LENTO: tk("tactics.lento"), ANTI_STRAT: tk("tactics.antiStrat"),
};
export const STYLE_NOTE: Record<TeamStyle, TranslationKey> = {
  PADRAO: tk("coach.note.PADRAO"), AGRESSIVO: tk("coach.note.AGRESSIVO"), LENTO: tk("coach.note.LENTO"), ANTI_STRAT: tk("coach.note.ANTI_STRAT"),
};
export const ECONOMY_LABEL: Record<CoachEconomy, TranslationKey> = {
  CONSERVADORA: tk("tactics.conservadora"), EQUILIBRADA: tk("board.equilibrada"), AGRESSIVA: tk("tactics.agressiva"),
};
export const BUYS: [BuyType | null, TranslationKey][] = [
  [null, tk("coach.buyAuto")],
  ["FULL", tk("coach.buyFull")],
  ["FORCE", tk("coach.buyForce")],
  ["ECO", tk("coach.buyEco")],
];
