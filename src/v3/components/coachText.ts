import { formatNumber, formatPercent, t, tk } from "../i18n";
import type { TranslationKey } from "../i18n";
import { HABIT_OF } from "../engine/coach";
import type { BuyType, CoachChoice, CoachEconomy, StyleHabit, StyleNumbers, TeamStyle } from "../types";

/** Número com sinal: "+4", "−1,5". */
export const signed = (n: number) => (n < 0 ? "−" : "+") + formatNumber(Math.abs(n));
/** Quanto algo soma à chance do round: "+4 pts". Mesma conta e mesma unidade do vestiário, e nunca "%", que é da chance inteira. */
export const roundPts = (n: number) => `${signed(n)}\u00a0${t("solo.pts.unit")}`;

/** Mesmos nomes da prancheta da carreira. */
export const STYLE_LABEL: Record<TeamStyle, TranslationKey> = {
  PADRAO: tk("tactics.padrao"), AGRESSIVO: tk("tactics.agressivo"), LENTO: tk("tactics.lento"), ANTI_STRAT: tk("tactics.antiStrat"),
};
export const STYLE_NOTE: Record<TeamStyle, TranslationKey> = {
  PADRAO: tk("coach.note.PADRAO"), AGRESSIVO: tk("coach.note.AGRESSIVO"), LENTO: tk("coach.note.LENTO"), ANTI_STRAT: tk("coach.note.ANTI_STRAT"),
};
const WHY: Record<StyleHabit, [stats: TranslationKey, sheet: TranslationKey]> = {
  OPENING: [tk("coach.why.OPENING"), tk("coach.sheet.OPENING")], TRADE: [tk("coach.why.TRADE"), tk("coach.sheet.TRADE")], NADE: [tk("coach.why.NADE"), tk("coach.sheet.NADE")],
};
/** O número de um hábito como a tela escreve: parte dos rounds, trocas a cada cem, dano por round. */
export const habitText = (habit: StyleHabit, n: number): string =>
  habit === "OPENING" ? formatPercent(n) : formatNumber(habit === "TRADE" ? n * 100 : n, { maximumFractionDigits: 0 });
/** Por que eles jogam assim. Sem estatística que baste, o que os atributos mostram, em palavras. */
export function styleWhy({ style, numbers }: { style: TeamStyle; numbers: StyleNumbers | null }): string {
  const habit = HABIT_OF[style];
  if (!habit) return t(numbers ? "coach.why.EVEN" : "coach.sheet.EVEN");
  const [stats, sheet] = WHY[habit];
  return numbers ? t(stats, { n: habitText(habit, numbers[habit].value), usual: habitText(habit, numbers[habit].usual) }) : t(sheet);
}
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
/**
 * Na carreira solo quem chama é o próprio atleta, o IGL: as mesmas saídas, na boca dele. Largar ou insistir na aposta contra o
 * favorito é só do técnico.
 */
export const MY_CALL: Partial<Record<CoachChoice, TranslationKey>> = {
  ESFRIAR: tk("solo.call.ESFRIAR"), VIRAR_CHAVE: tk("solo.call.VIRAR_CHAVE"), COBRAR: tk("solo.call.COBRAR"),
  FORCAR: tk("solo.call.FORCAR"), GUARDAR: tk("solo.call.GUARDAR"), DEIXAR_IGL: tk("solo.call.DEIXAR_IGL"),
  DETALHE: tk("solo.call.DETALHE"), CONTROLE: tk("solo.call.CONTROLE"), GRUPO: tk("solo.call.GRUPO"),
  SIMPLES: tk("solo.call.SIMPLES"), TUDO_OU_NADA: tk("solo.call.TUDO_OU_NADA"), SURPRESA: tk("solo.call.SURPRESA"),
  FECHAR: tk("solo.call.FECHAR"), PRESSAO: tk("solo.call.PRESSAO"), ACALMAR: tk("solo.call.ACALMAR"),
  CONVERSAR: tk("solo.call.CONVERSAR"), PROTEGER: tk("solo.call.PROTEGER"), CONFIAR: tk("solo.call.CONFIAR"),
};
/** Quem perdeu a cabeça foi ele mesmo: a conversa é com o espelho. */
export const MY_HEAD: Partial<Record<CoachChoice, TranslationKey>> = {
  CONVERSAR: tk("solo.call.me.CONVERSAR"), PROTEGER: tk("solo.call.me.PROTEGER"), CONFIAR: tk("solo.call.me.CONFIAR"),
};
/** As falas do timeout. */
export const SPEECHES = [
  ["ACALMAR", tk("speech.calm")],
  ["COBRAR", tk("speech.demand")],
  ["MOTIVAR", tk("speech.lift")],
  ["AJUSTE_FRIO", tk("speech.cold")],
] as const;
