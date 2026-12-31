// As portas do Ultimate, na ordem do menu, e as páginas de cada uma. A primeira página é a que o menu abre.
import { hasUtWsServer } from "../../engine/ut/onlineClient";
import { t, tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";

export interface Door {
  label: TranslationKey;
  icon: string;
  pages: readonly (readonly [id: string, label: TranslationKey])[];
  /** A primeira página já leva às outras: em cima dela não há abas. */
  front?: true;
}
/** Mudou a ordem? Mude também em `motion/order.ts`. */
export const doors: readonly Door[] = [
  {
    label: tk("ut.door.home"),
    icon: "Início",
    front: true,
    pages: [["hub", tk("ut.door.home")], ["objetivos", tk("ut.objectives.tab")], ["totw", tk("ut.selecaoDaSemana")], ["passe", tk("ut.door.pass")]],
  },
  { label: tk("career.elenco"), icon: "Equipe", pages: [["elenco", tk("ut.elencoEQuimica")], ["evolucoes", tk("ut.evolucoes")]] },
  {
    label: tk("landing.jogar"),
    icon: "MAJOR",
    front: true,
    pages: [
      ["jogar", tk("ut.door.modes")],
      ["online", tk("ut.divisionRivals")],
      ["battles", tk("ut.squadBattles")],
      ["major", tk("ut.majorDeFimDeSemana")],
      ["draft", tk("ut.utDraft")],
      ...(hasUtWsServer() ? ([["arena", tk("ut.arenaPvp")]] as const) : []),
      ["historico", tk("ut.hist.tab")],
    ],
  },
  { label: tk("ut.legend.collection"), icon: "Folha", pages: [["album", tk("ut.album.tab")], ["lendas", tk("ut.legend.tab")], ["dmes", tk("ut.sbcs")]] },
  { label: tk("ut.src.shop"), icon: "Cartas", pages: [["packs", tk("ut.packs")], ["capsulas", tk("ut.capsulas")], ["cosmeticos", tk("ut.cosmeticos3d")]] },
  { label: tk("career.mercado"), icon: "Mercado", pages: [["mercado", tk("career.mercado")]] },
];
const has = (door: Door, page: string) => door.pages.some(([id]) => id === page);
export const doorOf = (page: string): Door => doors.find((d) => has(d, page)) ?? doors[0];

/** Endereços que já existiram: link antigo abre a tela de hoje. */
const OLD: Record<string, string> = {
  competitivo: "jogar", "competitivo/major": "major", "competitivo/draft": "draft", suico: "major/suico",
  "online/battles": "battles/nivel", "passe/battles": "battles", evolucao: "evolucoes", dme: "dmes", leilao: "mercado",
};
/** A página e a vista de dentro dela que um endereço abre: `#ut/<tab>/<sub>`. */
export function utRoute(tab: string, sub = ""): [page: string, view: string] {
  const [page, view = ""] = (OLD[`${tab}/${sub}`] ?? OLD[tab] ?? `${tab}/${sub}`).split("/");
  return doors.some((d) => has(d, page)) ? [page, view] : ["hub", ""];
}
/** O nome de um endereço do Ultimate: no caminho de volta e no botão do fim da partida. */
export function utPageName(hash: string): string {
  const [, tab, sub] = hash.split("/"),
    [page] = utRoute(tab, sub);
  return t(doorOf(page).pages.find(([id]) => id === page)![1]);
}
