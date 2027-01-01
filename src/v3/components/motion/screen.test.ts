import { describe, expect, it } from "vitest";
import { ORDER } from "./order";
import { moveOf, trail } from "./screen";
import type { Move, Order } from "./screen";
import { msOf } from "./tokens";

const order: Order = {
  carreira: ["hub", "inbox", "calendario", "elenco", "tatica", "mercado", "hltv"],
  "carreira/hltv": ["noticias", "ranking", "hall"],
  "carreira/inbox": [],
  solo: ["hub", "radar", "jornada"],
  ut: ["elenco", "evolucoes", "packs"],
  hltv: ["noticias", "partidas"],
};
const move = (a: string, b: string) => moveOf(order, a, b);

describe("troca de tela", () => {
  it("a sede entra e sai como tela de dentro de Diretoria, e a cidade marcada não mexe a tela", () => {
    const at = (a: string, b: string) => moveOf(ORDER, a, b);
    expect(at("#carreira/diretoria", "#carreira/diretoria/sede")).toBe("in");
    expect(at("#carreira/diretoria/sede/budapest", "#carreira/diretoria")).toBe("out");
    expect(at("#carreira/diretoria/sede", "#carreira/diretoria/sede/budapest")).toBe("cut");
    expect(at("#carreira/diretoria/sede", "#carreira/hub")).toBe("prev");
  });

  it("anda para o lado entre abas vizinhas, no sentido do menu", () => {
    expect(move("#carreira/hub", "#carreira/elenco")).toBe("next");
    expect(move("#carreira/mercado", "#carreira/inbox")).toBe("prev");
    expect(move("#carreira/hltv/noticias", "#carreira/hltv/hall")).toBe("next");
    // Saiu de um item de uma aba para outra aba: vale o menu.
    expect(move("#carreira/elenco/p1", "#carreira/tatica")).toBe("next");
  });

  it("o portal, com draft5 no endereço, anda como com o nome antigo", () => {
    expect(move("#carreira/elenco", "#carreira/draft5/noticias")).toBe("next");
    expect(move("#carreira/draft5/noticias", "#carreira/hub")).toBe("prev");
    expect(move("#carreira/draft5/noticias", "#carreira/draft5/hall")).toBe("next");
    expect(move("#draft5/partidas", "#draft5/partida/m1")).toBe("in");
  });

  it("entra no detalhe e sai dele", () => {
    expect(move("#carreira/elenco", "#carreira/elenco/p1")).toBe("in");
    expect(move("#carreira/elenco/p1", "#carreira/elenco")).toBe("out");
    expect(move("#carreira/hub", "#carreira/pre-jogo/x")).toBe("in");
    expect(move("#carreira/torneio/blast", "#carreira/calendario")).toBe("out");
  });

  it("não se move quando o endereço só aponta outro item da mesma tela", () => {
    expect(move("#carreira/inbox", "#carreira/inbox/m1")).toBe("cut");
    expect(move("#carreira/inbox/m1", "#carreira/inbox/m2")).toBe("cut");
    expect(move("#carreira/inbox/m1", "#carreira/elenco")).toBe("next");
    expect(move("#carreira/hltv/ranking", "#carreira/hltv/noticias")).toBe("prev");
  });

  it("trata a primeira aba, com nome ou sem, como a mesma tela", () => {
    expect(move("#ut", "#ut/elenco")).toBe("cut");
    expect(move("#ut/hub", "#ut/packs")).toBe("next");
    expect(move("#carreira", "#carreira/hub")).toBe("cut");
  });

  it("vai do cartaz à central e dela ao modo, e volta", () => {
    expect(move("", "#hub")).toBe("in");
    expect(move("#hub", "#carreira/hub")).toBe("in");
    expect(move("#solo/hub", "#hub")).toBe("out");
    expect(move("#hub", "#")).toBe("out");
  });

  it("trata a partida como cena, na entrada e na saída, de qualquer modo", () => {
    expect(move("#carreira/pre-jogo/x", "#carreira/partida")).toBe("scene");
    expect(move("#hub", "#solo/partida")).toBe("scene");
    expect(move("#carreira/partida", "#carreira/hub")).toBe("scene");
    // No HLTV solto, a página de um jogo é uma página.
    expect(move("#hltv/partidas", "#hltv/partida/m1")).toBe("in");
    expect(move("#hltv/partida/m1", "#hltv/partidas")).toBe("out");
  });

  it("volta faz o movimento ao contrário, para qualquer par de abas", () => {
    const back: Record<Move, Move> = { next: "prev", prev: "next", in: "out", out: "in", scene: "scene", cut: "cut" };
    const all = ["", "#hub", ...Object.entries(order).flatMap(([base, tabs]) => tabs.map((tab) => `#${base}/${tab}`))];
    for (const a of all)
      for (const b of all) {
        // Dois modos lado a lado não têm um dentro do outro: aí quem decide é o caminho feito.
        if (move(a, b) === "in" && move(b, a) === "in") continue;
        expect(move(b, a), `${a} → ${b}`).toBe(back[move(a, b)]);
      }
  });

  it("devolve a rolagem de quando se saiu e desfaz o caminho de detalhe em detalhe", () => {
    const go = trail(order, "#carreira/hub");
    expect(go("#carreira/torneio/blast", [0, 340])).toEqual({ from: "#carreira/hub", move: "in", top: null });
    expect(go("#carreira/pre-jogo/x", [0, 80]).move).toBe("in");
    expect(go("#carreira/torneio/blast", [0, 5])).toEqual({ from: "#carreira/pre-jogo/x", move: "out", top: [0, 80] });
    expect(go("#carreira/hub", [0, 0])).toEqual({ from: "#carreira/torneio/blast", move: "out", top: [0, 340] });
    expect(go("#carreira/hub", [0, 0]).move).toBe("cut");
  });

  it("a parada seguinte entra no lugar da atual, e a volta vai direto à origem", () => {
    const go = trail(order, "#carreira/hub");
    expect(go("#carreira/tatica", [0, 340]).move).toBe("next");
    expect(go("#carreira/mercado", [0, 90], { instead: true }).move).toBe("next");
    expect(go("#carreira/hub", [0, 0])).toEqual({ from: "#carreira/mercado", move: "prev", top: [0, 340] });
    // Sem nada antes, ela não tem lugar para tomar.
    const first = trail(order, "#carreira/hub");
    first("#carreira/tatica", [0, 12], { instead: true });
    expect(first("#carreira/hub", [0, 0]).top).toEqual([0, 12]);
  });

  it("quem entra por um link do miolo desce, mesmo entre irmãs do menu, e a volta sobe", () => {
    const go = trail(order, "#carreira/hub");
    expect(go("#carreira/inbox/m1", [0, 340], { deeper: true }).move).toBe("in");
    // Outra carta da mesma tela não é outra página.
    expect(go("#carreira/inbox/m2", [0, 0], { deeper: true }).move).toBe("cut");
    expect(go("#carreira/hub", [0, 0], { history: true })).toEqual({ from: "#carreira/inbox/m2", move: "out", top: [0, 340] });
  });

  it("o navegador volta vários passos de uma vez; um link só volta à tela anterior", () => {
    const walk = () => {
      const go = trail(order, "#carreira/hub");
      go("#carreira/elenco", [0, 340]);
      go("#carreira/tatica", [0, 90]);
      return go;
    };
    expect(walk()("#carreira/hub", [0, 0], { history: true })).toEqual({ from: "#carreira/tatica", move: "prev", top: [0, 340] });
    expect(walk()("#carreira/hub", [0, 0]).top).toBe(null);
  });

  it("da partida, a tela volta aberta no alto: é lá que está o resultado", () => {
    const go = trail(order, "#carreira/hub");
    expect(go("#carreira/partida", [0, 340]).move).toBe("scene");
    expect(go("#carreira/hub", [0, 0])).toEqual({ from: "#carreira/partida", move: "scene", top: null });
  });

  it("lê a duração como está no arquivo e como o empacotador a deixa", () => {
    expect([msOf("240ms"), msOf(".24s"), msOf("1s"), msOf("")]).toEqual([240, 240, 1000, 0]);
  });
});
