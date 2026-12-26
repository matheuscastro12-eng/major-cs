import { tk } from "../../i18n";
import type { RealPlayer } from "../../data/realTeams";

/** Nome da função na tela. ANCHOR aparece como Support em todo o Manager. */
export const ROLE: Record<RealPlayer["role"], string> = {
  IGL: "IGL",
  AWP: "AWP",
  ENTRY: tk("roster.entry"),
  LURKER: tk("roster.lurker"),
  ANCHOR: tk("roster.support"),
};

/** Os nove atributos, na ordem do vetor. */
export const ATTRS = [
  tk("roster.mira"), tk("roster.reflexo"), tk("roster.posicionamento"), tk("roster.utilitaria"), tk("roster.clutch"),
  tk("roster.comunicacao"), tk("roster.lideranca"), tk("roster.consistencia"), tk("roster.mental"),
];
