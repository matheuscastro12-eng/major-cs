import { td } from "../i18n";

/**
 * A fase, sem repetir o campeonato: o rótulo do motor às vezes é o próprio nome dele em maiúsculas ("CIRCUITO DE ACADEMIAS")
 * e às vezes começa por ele ("IEM KATOWICE • SEMIFINAL"). Vazio quando não há fase para dizer.
 */
export function stageName(event: string | undefined, label: string): string {
  const own = label.split(" • ")[0].toLowerCase() === event?.toLowerCase();
  return td(label).split(" • ").slice(own ? 1 : 0).join(" • ");
}
