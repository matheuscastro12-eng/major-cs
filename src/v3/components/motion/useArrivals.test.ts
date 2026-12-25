import { describe, expect, it } from "vitest";
import { arrivals } from "./useArrivals";
import type { Place } from "./useArrivals";

const list = (...rows: [string, ...Place][]) => new Map<string, Place>(rows.map(([id, x, y]) => [id, [x, y]]));

describe("lista que muda sozinha", () => {
  it("quem desceu sabe de onde veio, e quem chegou não tem lugar velho", () => {
    const go = arrivals(list(["a", 0, 0], ["b", 0, 44]), list(["nova", 0, 0], ["a", 0, 44], ["b", 0, 88]));
    expect([...go]).toEqual([["nova", null], ["a", [0, -44]], ["b", [0, -44]]]);
  });
  it("lista igual não se mexe, nem a linha que ficou no lugar", () => {
    const rows = list(["a", 0, 0], ["b", 0, 44]);
    expect(arrivals(rows, rows).size).toBe(0);
    expect([...arrivals(rows, list(["a", 0, 0], ["c", 0, 44])).keys()]).toEqual(["c"]);
  });
});
