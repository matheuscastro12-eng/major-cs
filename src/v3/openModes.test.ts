import { describe, expect, it } from "vitest";
import { movedTo } from "../oldAddress";
import { shownModes } from "./components/account/names";
import { ACHIEVEMENTS } from "./engine/profile";
import { OPEN_MODES, openHash, reachable } from "./openModes";

describe("lançamento só com a Carreira", () => {
  it("o endereço de um modo fechado leva à Central, e os outros ficam como estão", () => {
    expect(OPEN_MODES).toEqual(["carreira"]);
    for (const hash of ["#solo", "#solo/partida", "#ut", "#ut/loja/moedas", "#ut/online"]) expect(openHash(hash)).toBe("#hub");
    for (const hash of ["", "#hub", "#carreira", "#carreira/partida", "#hltv/hall", "#perfil", "#convite", "#entrar/criar"]) expect(openHash(hash)).toBe(hash);
  });

  it("os links do site antigo para o Road to Pro e o Ultimate também caem na Central", () => {
    for (const pathname of ["/road-to-pro", "/ultimate", "/online"]) {
      const to = movedTo({ pathname, search: "", hash: "" })!;
      expect(openHash(to.slice(1))).toBe("#hub");
    }
  });

  it("a conta só lista a Carreira, e o perfil só promete conquista que dá para ganhar", () => {
    const none = Object.fromEntries(["manager", "manager-2", "manager-3", "manager-4", "manager-5", "solo", "ut"].map((k) => [k, null])) as Parameters<typeof shownModes>[0];
    expect(shownModes(none)).toEqual(["manager"]);
    expect(ACHIEVEMENTS.filter(reachable).map((a) => a.mode)).not.toContain("UT");
    expect(ACHIEVEMENTS.filter(reachable).map((a) => a.mode)).not.toContain("SOLO");
    expect(ACHIEVEMENTS.filter(reachable).map((a) => a.id)).not.toContain("TRES_MUNDOS");
    expect(ACHIEVEMENTS.filter(reachable)).toHaveLength(10);
  });
});
