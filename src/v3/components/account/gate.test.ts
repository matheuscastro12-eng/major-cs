import { describe, expect, it } from "vitest";
import { CHOSEN, stopsAt } from "./gate";
import { PLANS } from "./plan";
import type { GateAt, Whereabouts } from "./gate";

const at = (patch: Partial<Whereabouts>): Whereabouts => ({ mode: "hub", tab: "hub", manager: { season: 5 }, solo: { season: 4, week: 20 }, ...patch }),
  GATES: GateAt[] = ["temporada-2", "solo-semana-4", "online"];

describe("a trava de pagamento", () => {
  it("sem lugar escolhido, não para ninguém", () => {
    for (const mode of ["hub", "carreira", "solo", "ut", "perfil", "entrar"]) expect(stopsAt(null, at({ mode, tab: "online" }))).toBe(false);
  });
  it.each<[GateAt, Partial<Whereabouts>, boolean]>([
    ["temporada-2", { mode: "carreira", manager: { season: 1 } }, false],
    ["temporada-2", { mode: "carreira", manager: { season: 2 } }, true],
    ["temporada-2", { mode: "carreira", manager: null }, false],
    // Trocar de carreira e começar outra continuam abertos; o resto da carreira que passou do limite, não.
    ...["saves", "novo", "brasil"].map((tab): [GateAt, Partial<Whereabouts>, boolean] => ["temporada-2", { mode: "carreira", tab, manager: { season: 2 } }, false]),
    ...["", "elenco", "mercado", "torneio", "chegada"].map((tab): [GateAt, Partial<Whereabouts>, boolean] => ["temporada-2", { mode: "carreira", tab, manager: { season: 2 } }, true]),
    ["temporada-2", { mode: "solo" }, false],
    ["solo-semana-4", { mode: "solo", solo: { season: 1, week: 3 } }, false],
    ["solo-semana-4", { mode: "solo", solo: { season: 1, week: 4 } }, true],
    ["solo-semana-4", { mode: "solo", solo: { season: 2, week: 1 } }, true],
    ["solo-semana-4", { mode: "carreira" }, false],
    ["online", { mode: "ut", tab: "online" }, true],
    ["online", { mode: "ut", tab: "elenco" }, false],
  ])("%s com %j: %s", (gate, where, stops) => expect(stopsAt(gate, at(where))).toBe(stops));
  it("quem não tem a conta joga uma temporada inteira do Manager, e para na segunda", () => {
    expect([1, 2, 3].map((season) => stopsAt(CHOSEN, at({ mode: "carreira", manager: { season } })))).toEqual([false, true, true]);
    expect([PLANS.free.seasons, PLANS.paid.seasons]).toEqual([1, Infinity]);
    // Os outros modos não entram nessa conta.
    for (const mode of ["solo", "ut"]) expect(stopsAt(CHOSEN, at({ mode, tab: "online" }))).toBe(false);
  });
  it("nunca no meio de uma partida, nem fora do modo dela", () => {
    for (const gate of GATES) {
      for (const mode of ["carreira", "solo", "ut"]) expect(stopsAt(gate, at({ mode, tab: "partida" }))).toBe(false);
      for (const mode of ["hub", "hltv", "perfil", "entrar", ""]) expect(stopsAt(gate, at({ mode, tab: "online" }))).toBe(false);
    }
  });
});
