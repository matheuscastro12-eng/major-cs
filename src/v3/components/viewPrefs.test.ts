import { beforeEach, describe, expect, it, vi } from "vitest";
import { fellLately, flatten, noteFall, noteHeavy, readScreen, saveScreen, sceneQuality, screenOf } from "./viewPrefs";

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

describe("depois de uma queda de vídeo", () => {
  const DAY = 86_400_000, day = (n: number) => vi.setSystemTime(Date.UTC(2030, 0, 1) + n * DAY);
  beforeEach(() => {
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });
  it("a próxima cena abre leve e com cuidado, por três dias", () => {
    day(0);
    expect(fellLately()).toBe(false);
    noteFall();
    expect([fellLately(), sceneQuality()]).toEqual([true, "low"]);
    day(2);
    expect(fellLately()).toBe(true);
    day(4);
    expect(fellLately()).toBe(false);
  });
  it("a placa pesou mas não caiu: a próxima abre leve, e a montagem continua rápida", () => {
    day(8);
    noteHeavy();
    expect([fellLately(), sceneQuality()]).toEqual([false, "low"]);
  });
  it("sem armazenamento, o cuidado vale enquanto a página está aberta", () => {
    vi.stubGlobal("localStorage", undefined);
    day(10);
    expect(fellLately()).toBe(false);
    noteFall();
    expect(fellLately()).toBe(true);
  });
});
