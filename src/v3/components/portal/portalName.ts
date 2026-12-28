// O nome de cada endereço do portal, para o botão que leva de volta a ele: o que está aberto ou a seção.
import { findMatch } from "../../engine/hltv/desk";
import type { TranslationKey } from "../../i18n";
import { t, tk } from "../../i18n";
import { headlineOf } from "./tale";
import type { PortalWorld } from "./worlds";

const SECTION: Record<string, TranslationKey> = {
  noticias: tk("hltv.noticias"), noticia: tk("hltv.noticias"), arquivo: tk("hltv.archive"),
  partidas: tk("hltv.partidas"), partida: tk("hltv.partidas"),
  ranking: tk("hltv.ranking"), time: tk("hltv.ranking"),
  jogadores: tk("hltv.jogadores"), jogador: tk("hltv.jogadores"),
  eventos: tk("hltv.eventos"), transferencias: tk("hltv.transfers"),
  pickem: tk("hltv.pickEm"), hall: tk("app.hallDaFama"), entrevistas: tk("hltv.entrevistas"),
};

/** Fora da carreira o item chega como está no endereço. Texto que não decodifica fica como veio. */
export const decoded = (raw: string) => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

type Named = Pick<PortalWorld, "hltv" | "desk" | "player" | "clubs">;
export function portalName({ hltv, desk, player, clubs }: Named, section: string, id = ""): string {
  if (section === "celular") return t("backstage.celularDeBastidor");
  const match = section === "partida" && findMatch(desk(), id),
    story = section === "noticia" && hltv.articles.find((a) => a.id === id),
    name = match
      ? `${match.sides[0].name} ${match.score ? match.score.join("–") : `BO${match.bestOf}`} ${match.sides[1].name}`
      : story ? headlineOf(story) : section === "jogador" ? player(id)?.player.nick : section === "time" && clubs.find((c) => c.id === id)?.name;
  return name || `${t("hltv.hltv")} · ${t(SECTION[section] ?? SECTION.noticias)}`;
}
/** O mesmo, a partir do endereço inteiro, para os modos em que ele não passa por `parseFmHash`. */
export function portalNameAt(world: Named, href: string): string {
  const [section, id = ""] = (href.split(/(?:hltv|draft5)\//)[1] ?? "").split("/");
  return portalName(world, section, decoded(id));
}
