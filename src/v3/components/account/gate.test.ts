import { describe, expect, it } from "vitest";
import { CHOSEN, stopsAt } from "./gate";
import { PLANS } from "./plan";
import type { GateAt, Whereabouts } from "./gate";

const cups = (n: number, seen = true, side = 0) => ({ season: 1, cupRuns: Array.from({ length: n + side }, (_, i) => ({ id: `c${i}`, season: 1, rows: {}, best: {}, done: true as const, ...(seen && { seen: true as const }), ...(i >= n && { side: true as const }) })) });
const at = (patch: Partial<Whereabouts>): Whereabouts => ({ mode: "hub", tab: "hub", manager: { season: 5 }, solo: { season: 4, week: 20 }, ...patch }),
  GATES: GateAt[] = ["campeonatos", "solo-semana-4", "online"];

describe("a trava de pagamento", () => {
  it("sem lugar escolhido, não para ninguém", () => {
    for (const mode of ["hub", "carreira", "solo", "ut", "perfil", "entrar"]) expect(stopsAt(null, at({ mode, tab: "online" }))).toBe(false);
  });
  it.each<[GateAt, Partial<Whereabouts>, boolean]>([
    ["campeonatos", { mode: "carreira", manager: { season: 1 } }, false],
    ["campeonatos", { mode: "carreira", manager: { season: 2 } }, true],
    ["campeonatos", { mode: "carreira", manager: null }, false],
    // Trocar de carreira e começar outra continuam abertos; o resto da carreira que passou do limite, não.
    ...["saves", "novo", "brasil"].map((tab): [GateAt, Partial<Whereabouts>, boolean] => ["campeonatos", { mode: "carreira", tab, manager: { season: 2 } }, false]),
    ...["", "elenco", "mercado", "torneio", "chegada"].map((tab): [GateAt, Partial<Whereabouts>, boolean] => ["campeonatos", { mode: "carreira", tab, manager: { season: 2 } }, true]),
    ["campeonatos", { mode: "solo" }, false],
    ["solo-semana-4", { mode: "solo", solo: { season: 1, week: 3 } }, false],
    ["solo-semana-4", { mode: "solo", solo: { season: 1, week: 4 } }, true],
    ["solo-semana-4", { mode: "solo", solo: { season: 2, week: 1 } }, true],
    ["solo-semana-4", { mode: "carreira" }, false],
    ["online", { mode: "ut", tab: "online" }, true],
    ["online", { mode: "ut", tab: "elenco" }, false],
  ])("%s com %j: %s", (gate, where, stops) => expect(stopsAt(gate, at(where))).toBe(stops));
  it("quem não tem a conta joga cinco campeonatos do Manager, e para depois do quinto", () => {
    const stops = (manager: Whereabouts["manager"], tab = "hub") => stopsAt(CHOSEN, at({ mode: "carreira", tab, manager }));
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => stops(cups(n)))).toEqual([false, false, false, false, false, true, true]);
    // A copa de domingo não gasta nenhum.
    expect(stops(cups(4, true, 5))).toBe(false);
    // O balanço do quinto abre antes da trava; o resto da carreira, não.
    expect(["hub", "balanco", "elenco", "mercado"].map((tab) => stops(cups(5, false), tab))).toEqual([false, false, true, true]);
    expect([PLANS.free.cups, PLANS.paid.cups]).toEqual([5, Infinity]);
  });
  it("nunca no meio de uma partida, nem fora do modo dela", () => {
    for (const gate of GATES) {
      for (const mode of ["carreira", "solo", "ut"]) expect(stopsAt(gate, at({ mode, tab: "partida" }))).toBe(false);
      for (const mode of ["hub", "hltv", "perfil", "entrar", ""]) expect(stopsAt(gate, at({ mode, tab: "online" }))).toBe(false);
    }
  });
});
