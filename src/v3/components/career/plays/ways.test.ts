// A linha da prancheta é o caminho que o jogador faz em campo.
import { describe, expect, it } from "vitest";
import { MAP_IDS } from "../../../data/maps";
import { PLAY_ROLES, playsOf } from "../../../data/plays";
import { sideSpots } from "../../../engine/career/fmCareer";
import { quietPath } from "../../../engine/liveMatch";
import { pointOf, wayOf } from "./ways";

describe("o desenho da jogada", () => {
  it.each(MAP_IDS)("%s: de onde quer que o TR espere, a linha passa por todo lugar que a ordem em campo passa", (map) => {
    const missed: string[] = [];
    let lines = 0;
    for (const play of playsOf(map, "TR")) for (const slot of PLAY_ROLES) for (const spot of sideSpots(map, "TR")) {
      const rest = play.men[slot].slice(1);
      if (!rest.length || spot === rest[0]) continue;
      lines++;
      const line = wayOf(map, [spot, ...rest], true).flat(),
        order = [...quietPath(map, spot, rest[0]), ...rest.slice(1)].map((id) => ({ id, ...pointOf(map, id) }));
      const lost = order.find((p) => !line.some((q) => q.x === p.x && q.y === p.y));
      if (lost) missed.push(`${play.id} ${slot}, de ${spot}: não passa em ${lost.id}`);
    }
    expect(lines).toBeGreaterThan(100);
    // Pelo caminho mais curto eram até 128 das 283 na Mirage: o risco cortava por dentro do bomb A para chegar aos Apartments.
    expect(missed).toEqual([]);
  });
});
