import { describe, expect, it } from "vitest";
import * as F from "../../engine/career/fmCareer";
import { career, pass, quiet, setPlayers } from "../../engine/career/depth/testKit";
import { atStop, fmHref, itemMissing, parseFmHash, saleTableAt, sameRoute, stopHref } from "./fmRoutes";
import { commandOf } from "./useAdvanceController";

describe("endereços do Manager", () => {
  it("lê páginas, apelidos e telas internas", () => {
    expect(parseFmHash("#carreira")).toMatchObject({ page: "hub", view: null, broken: false });
    expect(parseFmHash("#carreira/visao-geral")).toMatchObject({ page: "hub", broken: false });
    expect(parseFmHash("#carreira/partida")).toMatchObject({ page: "hub", broken: false });
    expect(parseFmHash("#carreira/inbox/m1")).toMatchObject({ page: "inbox", sub: "m1" });
    expect(parseFmHash("#carreira/torneio/t1-major-H1")).toMatchObject({ page: "calendario", view: "torneio", sub: "t1-major-H1" });
    expect(parseFmHash("#carreira/pre-jogo/k")).toMatchObject({ page: "hub", view: "pre-jogo" });
  });
  it("não quebra com endereço inválido", () => {
    for (const hash of ["#carreira/nada", "#carreira/inbox/%E0%A4%A", "#carreira/torneio", "#carreira/hltv/celular/%"])
      expect([hash, parseFmHash(hash).broken]).toEqual([hash, true]);
    expect(parseFmHash("#carreira/torneio").view).toBeNull();
  });
  it("mantém a barra codificada dentro do id", () => {
    const id = "a/b c%#é";
    expect(parseFmHash(fmHref("inbox", id)).sub).toBe(id);
    expect(sameRoute("#carreira/inbox/a%2Fb", fmHref("inbox", "a/b"))).toBe(true);
    expect(sameRoute(fmHref("inbox", "a"), fmHref("inbox", "b"))).toBe(false);
  });
  it("avisa quando o item não existe neste save", () => {
    const s = career();
    const missing = (...p: string[]) => itemMissing(s, parseFmHash(fmHref(...p)));
    expect(missing("inbox", "xx")).toBe(true);
    expect(missing("inbox", s.inbox[0].id)).toBe(false);
    expect(missing("vestiario", F.getUserClub(s).players[0].id)).toBe(false);
    expect(missing("staff", "4")).toBe(false);
    expect(missing("mercado", "mesa-99")).toBe(true);
    const talk = F.openTable(s, s.freeAgents.find((p) => !F.tableBlocker(s, "LIVRE", p.id))!.id),
      { id, playerId } = F.openTables(talk)[0];
    expect([id, playerId].map((x) => itemMissing(talk, parseFmHash(fmHref("mercado", x))))).toEqual([false, false]);
    expect(missing("staff", "9")).toBe(true);
    expect([missing("staff", "folga"), missing("sala", "rival")]).toEqual([false, false]);
    // A jogada pertence a um mapa; os painéis de sempre continuam valendo.
    expect([missing("tatica", "de_mirage", "mirage-a-split"), missing("tatica", "de_mirage", "treino"), missing("tatica", "de_mirage", "veto")]).toEqual([false, false, false]);
    expect([missing("tatica", "de_nuke", "mirage-a-split"), missing("tatica", "de_mirage", "mirage-inventada"), missing("tatica", "mirage")]).toEqual([true, true, true]);
    expect(missing("hltv", "ranking")).toBe(false);
    expect(missing("hltv", "celular", "xx")).toBe(true);
    // Partida, time e jogador que o save não tem abrem a própria página, com o próprio aviso.
    for (const page of ["noticia", "partida", "time", "jogador"]) expect(missing("hltv", page, "xx")).toBe(false);
    // A lista completa de cada número é o endereço do recorte, e não de um item.
    expect(missing("hltv", "jogadores", "adr")).toBe(false);
  });
  it("toda parada que surge no caminho tem uma tela que existe", () => {
    let s = quiet(career());
    const kinds = new Set<string>();
    for (let i = 0; i < 35; i++) {
      for (const stop of F.getAdvanceStops(s)) {
        const href = stopHref(s, stop);
        expect([stop.kind, itemMissing(s, parseFmHash(href)), atStop(s, stop, href)]).toEqual([stop.kind, false, true]);
        kinds.add(stop.kind);
      }
      s = pass(s);
    }
    expect(kinds.has("FIXTURE")).toBe(true);
  });
  it("quem já negocia a proposta está na decisão: a mesa responde à mesma parada da carta", () => {
    const s = quiet(career()),
      player = F.getUserClub(s).players.find((p) => !p.isStarter)!,
      priceK = Math.round(player.buyoutK * 0.9),
      [buyer] = F.interestedClubs(s, s.userClubId, player, priceK, 40),
      offered = F.openSaleOffer(s, { playerId: player.id, buyerId: buyer.id, priceK }),
      stop = F.getAdvanceStops(offered).find((x) => x.kind === "SALE")!,
      talk = F.openSaleTable(offered, stop.id),
      table = fmHref("mercado", F.openTables(talk)[0].id),
      letter = stopHref(talk, stop),
      kindAt = (page: string, over = "") => commandOf(talk, { page, over }, { running: false }, "SAVED").kind;
    expect([kindAt(letter), kindAt(table), kindAt(fmHref("hub"), table)]).toEqual(["FOCUS", "FOCUS", "FOCUS"]);
    expect([kindAt(fmHref("hub")), kindAt(fmHref("mercado"))]).toEqual(["RESOLVE", "RESOLVE"]);
    expect([saleTableAt(talk, stop, ["", table]), saleTableAt(talk, stop, ["", letter])]).toEqual([table, undefined]);
  });
  it("leva o quinteto incompleto ao elenco inteiro", () => {
    // O quinteto só trava o tempo no dia da partida.
    let day = quiet(career()),
      first = true;
    while (!F.getAdvanceStops(day).some((x) => x.kind === "FIXTURE")) day = pass(day);
    const s = setPlayers(day, (p) => (p.isStarter && first ? ((first = false), { isStarter: false }) : {}));
    const stop = F.getAdvanceStops(s).find((x) => x.kind === "LINEUP")!;
    expect(stop).toBeDefined();
    expect(stopHref(s, stop)).toBe("#carreira/elenco");
    // A ficha de um jogador não monta o quinteto.
    expect(atStop(s, stop, fmHref("elenco", "qualquer"))).toBe(false);
  });
});
