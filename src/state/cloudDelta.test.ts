import { describe, expect, it } from "vitest";
import { applyDelta, insideOf, makeDelta } from "./cloudDelta";
import { wrap } from "./cloudWire";

const rngOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** A receita viaja em JSON. */
const trip = (from: string, to: string) => applyDelta(from, JSON.parse(JSON.stringify(makeDelta(from, to))), to.length);

describe("mandar só o que mudou", () => {
  it("mil edições sorteadas, com acento, emoji e emoji partido ao meio: o texto volta letra por letra", () => {
    const words = ["Faísca", "🏆", "\ud83c", "\udfc6", '"ovr":71', ",", "ção", "aaaaaaaaaaaaaaaaaaaaaaaa", "\\", "\n", "\ufeff", "0"];
    for (let seed = 1; seed <= 1000; seed++) {
      const r = rngOf(seed),
        n = (to: number) => Math.floor(r() * to),
        bit = () => Array.from({ length: n(12) }, () => words[n(words.length)]).join("");
      const from = Array.from({ length: n(60) }, bit).join("");
      let to = from;
      for (let k = n(6); k > 0; k--) {
        const at = n(to.length + 1);
        to = r() < 0.2 ? to.slice(at) + to.slice(0, at) : to.slice(0, at) + bit() + to.slice(at + n(40));
      }
      expect(trip(from, to), `semente ${seed}`).toBe(to);
    }
  });

  it("um campo trocado num save grande vira uma receita curta", () => {
    const save = (week: number) => JSON.stringify({ week, players: Array.from({ length: 4000 }, (_, id) => ({ id, nick: `jogador${id}`, ovr: id === 2000 ? 70 + week : 65 })) });
    expect(trip(save(1), save(2))).toBe(save(2));
    expect(JSON.stringify(makeDelta(save(1), save(2))).length).toBeLessThan(200);
  });

  it("vazio dos dois lados, e nada em comum", () => {
    for (const [from, to] of [["", ""], ["", "x"], ["x", ""], ["a".repeat(100), "b".repeat(100)]]) expect(trip(from, to)).toBe(to);
  });

  it("receita estragada é recusada, e uma que multiplica o texto para no limite", () => {
    for (const ops of [null, {}, [0], [0, 0], [-1, 2], [0, 11], [5, 6], [0.5, 1], [0, "x"], [null, 1], [0, NaN], [true, 1]]) expect(() => applyDelta("0123456789", ops, 1000), JSON.stringify(ops)).toThrow();
    expect(() => applyDelta("x".repeat(1000), Array.from({ length: 5000 }, (_, i) => [i ? -1000 : 0, 1000]).flat(), 10_000)).toThrow("grande");
  });

  it("acha o save dentro do envelope, mesmo com aspas no nome do aparelho", () => {
    expect(insideOf(wrap({ device: 'X","save":"', when: 1 }, '{"a":1}'))).toBe('{"a":1}');
    for (const other of ["", '{"a":1}', '{"rtm":2,"save":{}}']) expect(insideOf(other)).toBeNull();
  });
});
