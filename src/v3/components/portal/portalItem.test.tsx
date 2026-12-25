// O que o portal conta abre por cima do jogo, com o nome certo no caminho de volta. Dentro do portal, é página dele.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { advance, career, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { setLocale } from "../../i18n";
import CareerView from "../career/CareerView";
import FmHltvLeaders from "../career/FmHltvLeaders";
import { fmHref, itemMissing, parseFmHash } from "../career/fmRoutes";
import { pageName } from "../career/pageName";
import { OVER } from "../motion/order";
import { ask, flat, paged } from "../motion/over";
import { headlineOf } from "./tale";
import { fmWorld } from "./worlds";

vi.stubGlobal("innerWidth", 1440);
setLocale("pt-BR");
const s = advance(quiet(career("mibr")), 3),
  world = fmWorld(s, () => {}),
  hub = flat("#carreira/hub"),
  read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replace(/\s+/g, " "),
  open = (href: string) => renderToStaticMarkup(<CareerView href={href} s={s} set={() => {}} world={world} stops={[]} halted={false} />);

describe("matéria, partida, time e jogador por cima do jogo", () => {
  const star = world.leaders("RATING").leaders[0],
    club = world.ranking[0],
    match = world.desk().results.find((m) => !m.mine && !m.loose)!,
    story = s.hltv.articles[0],
    items = [
      { href: fmHref("hltv", "jogador", star.playerId), name: star.nick, says: [star.nick] },
      { href: fmHref("hltv", "time", club.clubId), name: club.name, says: [club.name] },
      { href: fmHref("hltv", "partida", match.id), name: `${match.sides[0].name} ${match.score!.join("–")} ${match.sides[1].name}`, says: match.sides.map((x) => x.name) },
      { href: fmHref("hltv", "noticia", story.id), name: headlineOf(story), says: [read(headlineOf(story))] },
    ];

  it("de qualquer página do jogo, a pessoa não sai de onde está; no portal, troca de página", () => {
    for (const { href } of items) {
      expect(ask(OVER, hub, href)).toMatchObject({ page: "#carreira/hub", over: href, depth: 1 });
      expect(ask(OVER, flat("#carreira/hltv/ranking"), href)).toMatchObject({ page: href, over: "" });
      expect(paged(OVER, href)).toBe(true);
    }
    for (const list of ["noticias", "partidas/3", "ranking", "jogadores", "eventos", "transferencias", "arquivo", "pickem", "noticia"])
      expect(ask(OVER, hub, `#carreira/hltv/${list}`).over).toBe("");
  });

  it("abre só o assunto, sem o menu do portal, e o caminho de volta diz o nome dele", () => {
    for (const { href, name, says } of items) {
      const html = open(href);
      expect(html).not.toContain("hl-head");
      expect(html).toContain("data-fm-focus");
      for (const text of says) expect(read(html)).toContain(text);
      expect(pageName(s, href)).toBe(name);
    }
    expect(pageName(s, "#carreira/hltv/ranking")).toBe(pageName(s, "#carreira/hltv/partida/nada"));
  });

  it("na Visão Geral, os cinco clubes e os cinco jogadores levam a páginas que existem", () => {
    const hrefs = [...renderToStaticMarkup(<FmHltvLeaders world={world} />).matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.filter((h) => /\/(time|jogador)\//.test(h))).toHaveLength(10);
    for (const h of hrefs) {
      const r = parseFmHash(h);
      expect([h, itemMissing(s, r)]).toEqual([h, false]);
      if (r.sub === "jogador") expect(F.findPlayer(s, r.item)).not.toBeNull();
      if (r.sub === "time") expect(s.clubs.some((c) => c.id === r.item)).toBe(true);
    }
  });
});
