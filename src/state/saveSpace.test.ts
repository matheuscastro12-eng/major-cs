import { describe, expect, it } from "vitest";
import { makeRoom, spare } from "./saveSpace";

/** Um navegador com espaço contado, em letras. */
function browser(room: number, start: Record<string, string>) {
  const map = new Map(Object.entries(start)),
    used = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem(k: string, v: string) {
      const before = map.get(k);
      map.set(k, v);
      if (used() <= room) return;
      if (before === undefined) map.delete(k);
      else map.set(k, before);
      throw new DOMException("cheio", "QuotaExceededError");
    },
  };
}
const write = (b: ReturnType<typeof browser>, key: string, value: string) => () => {
  try {
    b.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};
const old = {
  "rtm-career-v1": "c".repeat(200),
  "rtm-career-v1.bak": "b".repeat(200),
  "rtm-rtp-v1.corrupt": "x".repeat(100),
  "major-cs-dataset-v3": "d".repeat(300),
  "rtm-v3-manager-guardado": "g".repeat(100),
};

describe("falta de espaço", () => {
  it("tira só o que falta, na ordem do que faz menos falta, e nunca um save", () => {
    const b = browser(1100, old);
    expect(makeRoom(write(b, "rtm-v3-solo-career", "s".repeat(120)), b)).toBe(true);
    expect([...b.map.keys()]).toEqual(["rtm-career-v1", "rtm-career-v1.bak", "major-cs-dataset-v3", "rtm-v3-manager-guardado", "rtm-v3-solo-career"]);
    expect(makeRoom(write(b, "rtm-v3-solo-career", "s".repeat(800)), b)).toBe(false);
    // Não coube: o save anterior continua lá, e os da versão antiga também.
    expect(b.map.get("rtm-v3-solo-career")).toBe("s".repeat(120));
    expect(b.map.get("rtm-career-v1")).toBe(old["rtm-career-v1"]);
    expect(b.map.get("rtm-v3-manager-guardado")).toBe(old["rtm-v3-manager-guardado"]);
  });

  it("base de times com edição que ainda não subiu fica", () => {
    expect(spare(browser(9999, old))).toEqual(["rtm-rtp-v1.corrupt", "major-cs-dataset-v3", "rtm-career-v1.bak"]);
    expect(spare(browser(9999, { ...old, "major-cs-dataset-dirty-v1": "1" }))).toEqual(["rtm-rtp-v1.corrupt", "rtm-career-v1.bak"]);
  });
});
