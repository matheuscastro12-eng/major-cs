// As páginas do Ultimate, na ordem do menu, e o nome de cada uma.
import { t, tk } from "../../i18n";

/** Mudou a ordem? Mude também em `motion/order.ts`. */
export const groups = [
  [
    tk("ut.clube"),
    [
      ["elenco", tk("ut.elencoEQuimica"), "Equipe"],
      ["evolucoes", tk("ut.evoELendas"), "Tática"],
      ["totw", tk("ut.selecaoDaSemana"), "Calendário"],
    ],
  ],
  [
    tk("ut.competicao"),
    [
      ["online", tk("ut.rivalsAoVivo"), "Rede"],
      ["competitivo", tk("ut.competitivo"), "MAJOR"],
      ["suico", tk("ut.suico"), "RMR"],
      ["arena", tk("ut.arenaPvp"), "AWP"],
      ["passe", tk("ut.passeEBattles"), "VRS"],
    ],
  ],
  [
    tk("ut.mercadoEItens"),
    [
      ["packs", tk("ut.packs"), "Cartas"],
      ["capsulas", tk("ut.capsulas"), "Caixa"],
      ["dmes", "DME", "Folha"],
      ["mercado", tk("career.mercado"), "Mercado"],
    ],
  ],
] as const;
const pages = groups.flatMap(([, items]) => [...items]);
export const pageOf = (tab: string) => pages.find(([id]) => id === tab) ?? pages[0];
/** O nome de um endereço do Ultimate: no título, no caminho de volta e no botão do fim da partida. */
export function utPageName(hash: string): string {
  const [, label] = pageOf(hash.split("/")[1]);
  return label === "DME" ? label : t(label);
}
