import { describe, expect, it } from "vitest";
import { stopsAt } from "./gate";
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
    ["temporada-2", { mode: "solo" }, false],
    ["solo-semana-4", { mode: "solo", solo: { season: 1, week: 3 } }, false],
    ["solo-semana-4", { mode: "solo", solo: { season: 1, week: 4 } }, true],
    ["solo-semana-4", { mode: "solo", solo: { season: 2, week: 1 } }, true],
    ["solo-semana-4", { mode: "carreira" }, false],
    ["online", { mode: "ut", tab: "online" }, true],
    ["online", { mode: "ut", tab: "elenco" }, false],
  ])("%s com %j: %s", (gate, where, stops) => expect(stopsAt(gate, at(where))).toBe(stops));
  it("nunca no meio de uma partida, nem fora do modo dela", () => {
    for (const gate of GATES) {
      for (const mode of ["carreira", "solo", "ut"]) expect(stopsAt(gate, at({ mode, tab: "partida" }))).toBe(false);
      for (const mode of ["hub", "hltv", "perfil", "entrar", ""]) expect(stopsAt(gate, at({ mode, tab: "online" }))).toBe(false);
    }
  });
});
