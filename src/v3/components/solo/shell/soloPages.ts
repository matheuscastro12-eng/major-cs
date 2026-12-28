// As páginas do Road to Pro, na ordem do menu.
import { t, tk } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";

export const SOLO_PAGES = ["hub", "celular", "atleta", "evolucao", "dinheiro", "vestiario", "radar", "jornada", "trofeus", "hltv"] as const;
export type SoloPage = (typeof SOLO_PAGES)[number];
/** Endereço que não existe cai na semana. */
// O portal atende por draft5 e, em link antigo, por hltv.
export const pageOf = (tab: string): SoloPage => SOLO_PAGES.find((p) => p === (tab === "draft5" ? "hltv" : tab)) ?? "hub";
const NAME: Record<Exclude<SoloPage, "hltv">, TranslationKey> = {
  hub: tk("solo.semana"), celular: tk("rp.shell.d.CELULAR"), atleta: tk("roster.jogador"), evolucao: tk("solo.habilidades"), dinheiro: tk("solo.g.money"),
  vestiario: tk("career.vestiario"), radar: tk("rp.shell.radar"), jornada: tk("solo.jornada"), trofeus: tk("rp.shell.trophies"),
};
export const soloPageName = (page: SoloPage): string => (page === "hltv" ? "DRAFT5" : t(NAME[page]));
