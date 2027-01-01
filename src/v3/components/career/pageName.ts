// O nome de cada endereço da carreira, para o botão que leva de volta a ele.
import type { TranslationKey } from "../../i18n";
import { t, td, tk } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { getFmDesk } from "../../engine/career/pressDesk";
import { playTitle } from "./plays/playTitle";
import { portalName, portalNameAt } from "../portal/portalName";
import { arrivalStep, BASE_SUB, CHEM_SUB, cupStepOf, fmHref, parseFmHash, RIVAL, ROLES_SUB } from "./fmRoutes";
import type { PageId } from "./fmRoutes";
import { mailSubject, tagOf } from "./fmText";

/** O mesmo nome no menu e no caminho de volta. */
export const PAGE_NAME: Record<PageId, TranslationKey> = {
  hub: tk("fm.overview.title"),
  inbox: tk("career.caixaDeEntrada"),
  calendario: tk("career.calendario"),
  elenco: tk("career.elenco"),
  tatica: tk("career.taticaETreino"),
  treinos: tk("career.treinos"),
  sala: tk("career.salaDeDemo"),
  vestiario: tk("career.vestiario"),
  staff: tk("career.comissaoEAgenda"),
  mercado: tk("career.mercado"),
  olheiros: tk("career.olheiros"),
  academy: tk("academy.title"),
  diretoria: tk("career.diretoriaFinancas"),
  hltv: tk("career.hltvTorneios"),
  clube: tk("look.title"),
  historia: tk("hist.title"),
};

export function pageName(s: F.FmCareerState, hash: string): string {
  const portal = { hltv: s.hltv, clubs: s.clubs, desk: () => getFmDesk(s), player: (id: string) => F.findPlayer(s, id) };
  // O HLTV aberto da Central conta esta mesma carreira.
  if (/^#(?:hltv|draft5)(?:\/|$)/.test(hash)) return portalNameAt(portal, hash);
  if (/^#carreira\/demissao(\/|$)/.test(hash)) return t("job.fired");
  if (arrivalStep(hash)) return t("chegada.titulo");
  if (cupStepOf(hash)) return t("balanco.titulo");
  const { page, view, sub, item } = parseFmHash(hash);
  if (view === "torneio") return td(F.getCompetitionView(s, sub)?.name ?? t("hltv.torneios"));
  if (view === "resultado") {
    const m = s.matchHistory.find((x) => x.id === sub);
    return m ? `${F.getUserClub(s).tag} ${m.scoreUser}–${m.scoreOpponent} ${m.opponentName}` : t("fm.record.title");
  }
  if (view === "pre-jogo") return t("fm.match.preview");
  if (page === "elenco" || page === "mercado") {
    const nick = F.findPlayer(s, sub)?.player.nick ?? s.academy.find((p) => p.id === sub)?.nick;
    if (nick) return nick;
  }
  if (page === "inbox") {
    const mail = s.inbox.find((m) => m.id === sub);
    if (mail) return mailSubject(s, mail);
  }
  if (page === "tatica" && F.playOf(s, item)) return playTitle(item, F.ownPlays(s));
  if (page === "vestiario" && sub === CHEM_SUB) return t("chem.title");
  if (page === "diretoria" && sub === BASE_SUB) return t("sede.title");
  if (page === "staff" && sub === ROLES_SUB) return t("funcao.tab");
  if (page === "staff" && sub) return t("tactics.treinoDaSemana");
  if (page === "sala" && sub === RIVAL) return F.getNextFmOpponent(s)?.name ?? t(PAGE_NAME.sala);
  if (page === "hltv") return portalName(portal, sub, item);
  return t(PAGE_NAME[page]);
}

/** A tela depois da partida: o mapa que falta na série, o outro jogo de hoje ou a Visão Geral. */
export function afterMatch(s: F.FmCareerState): { href: string; name: string } {
  const { fixture, phase } = F.getDayContext(s),
    series = F.openSeries(s);
  // Campeonato que acabou abre o balanço dele no lugar da Visão Geral.
  if (!fixture || phase === "PLAYED") return { href: "#carreira/hub", name: t(F.cupWaits(s) ? "balanco.titulo" : PAGE_NAME.hub) };
  return {
    href: fmHref("pre-jogo", fixture.key),
    name: series?.maps.length ? t("cup.map", { map: series.maps.length + 1, bestOf: series.bestOf }) : t("cup.playNext", { tag: tagOf(s, fixture.opponentId) }),
  };
}
