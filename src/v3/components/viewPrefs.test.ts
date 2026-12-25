import { beforeEach, describe, expect, it, vi } from "vitest";
import { flatten, readScreen, saveScreen, screenOf } from "./viewPrefs";

const shelf = () => {
  const disk = new Map<string, string>();
  return { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) };
};
beforeEach(() => {
  vi.stubGlobal("localStorage", shelf());
  vi.stubGlobal("sessionStorage", shelf());
  return () => vi.unstubAllGlobals();
});

describe("minimapa só nesta partida", () => {
  it("vale ao sair e voltar para ela, e não muda a preferência nem a próxima", () => {
    flatten("m1");
    expect([screenOf("m1"), screenOf("m2"), readScreen()]).toEqual(["RADAR", "3D", "3D"]);
  });
  it("trocar de tela durante a partida é escolha nova, e ela manda", () => {
    flatten("m1");
    saveScreen("3D");
    expect(screenOf("m1")).toBe("3D");
  });
  it("sem armazenamento, a partida abre em 3D como sempre", () => {
    vi.stubGlobal("sessionStorage", undefined);
    flatten("m1");
    expect(screenOf("m1")).toBe("3D");
  });
});
