import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAP_IDS } from "../data/maps";
import { createVetoState } from "../data/initialState";
import { answerVeto } from "../engine/mapVeto";
import type { MapId } from "../types";
import { dropVeto, keepVeto, readVeto } from "./houseVetoStore";

const rates = (base: number) => ({ mapWinrates: Object.fromEntries(MAP_IDS.map((id, i) => [id, base + i])) as Record<MapId, number> });

describe("veto contra a casa", () => {
  const data = new Map<string, string>();
  beforeEach(() => {
    data.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("volta de onde parou e com o mapa já decidido", () => {
    let veto = createVetoState("BO1");
    expect(readVeto("jogo")).toBeUndefined();
    while (!veto.completed) {
      veto = answerVeto(veto, veto.available[0], rates(40), rates(50));
      keepVeto("jogo", veto);
      expect(readVeto("jogo")).toEqual(veto);
    }
    expect(readVeto("jogo")!.pickedMaps).toHaveLength(1);
    expect(readVeto("outro")).toBeUndefined();
  });

  it("some quando a partida abre, e só guarda as últimas", () => {
    const veto = answerVeto(createVetoState("BO1"), MAP_IDS[0], rates(40), rates(50));
    for (let i = 0; i < 12; i++) keepVeto(`j${i}`, veto);
    expect([readVeto("j3"), readVeto("j4") === undefined]).toEqual([undefined, false]);
    dropVeto("j11");
    expect(readVeto("j11")).toBeUndefined();
    expect(readVeto("j10")).toEqual(veto);
  });

  it("guardado quebrado ou de outra lista de mapas vira veto novo", () => {
    data.set("rtm-v3-house-veto", "{quebrado");
    expect(readVeto("jogo")).toBeUndefined();
    data.set("rtm-v3-house-veto", JSON.stringify([["jogo", { steps: [], available: ["de_cache"], pickedMaps: [] }], ["velho", null]]));
    expect([readVeto("jogo"), readVeto("velho")]).toEqual([undefined, undefined]);
  });
});
