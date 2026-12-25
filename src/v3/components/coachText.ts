import { tk } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { BuyType, CoachChoice, CoachEconomy, TeamStyle } from "../types";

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
/** As saídas de cada decisão entre dois rounds. */
export const CHOICE: Record<CoachChoice, TranslationKey> = {
  ESFRIAR: tk("coach.choice.ESFRIAR"), VIRAR_CHAVE: tk("coach.choice.VIRAR_CHAVE"), COBRAR: tk("coach.choice.COBRAR"),
  FORCAR: tk("coach.choice.FORCAR"), GUARDAR: tk("coach.choice.GUARDAR"), DEIXAR_IGL: tk("coach.choice.DEIXAR_IGL"),
  DETALHE: tk("coach.choice.DETALHE"), CONTROLE: tk("coach.choice.CONTROLE"), GRUPO: tk("coach.choice.GRUPO"),
  SIMPLES: tk("coach.choice.SIMPLES"), TUDO_OU_NADA: tk("coach.choice.TUDO_OU_NADA"), SURPRESA: tk("coach.choice.SURPRESA"),
  FECHAR: tk("coach.choice.FECHAR"), PRESSAO: tk("coach.choice.PRESSAO"), ACALMAR: tk("coach.choice.ACALMAR"),
  CONVERSAR: tk("coach.choice.CONVERSAR"), PROTEGER: tk("coach.choice.PROTEGER"), CONFIAR: tk("coach.choice.CONFIAR"),
  LARGAR: tk("coach.choice.LARGAR"), INSISTIR: tk("coach.choice.INSISTIR"),
};
/** As falas do timeout. */
export const SPEECHES = [
  ["ACALMAR", tk("speech.calm")],
  ["COBRAR", tk("speech.demand")],
  ["MOTIVAR", tk("speech.lift")],
  ["AJUSTE_FRIO", tk("speech.cold")],
] as const;
