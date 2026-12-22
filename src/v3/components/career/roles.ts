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
