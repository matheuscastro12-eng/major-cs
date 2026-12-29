import { beforeEach, describe, expect, it, vi } from "vitest";
import { fellLately, flatten, lighterUntold, noteFall, noteHeavy, noteTold, readMoments, readScreen, readXray, saveMoments, saveScreen, saveXray, sceneQuality, screenOf } from "./viewPrefs";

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

it("X-Ray: começa só com o próprio time, e a escolha fica para a próxima partida", () => {
  expect(readXray()).toBe("TEAM");
  for (const pick of ["OFF", "ALL", "TEAM"] as const) {
    saveXray(pick);
    expect(readXray()).toBe(pick);
  }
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
  it("a pessoa é avisada uma vez por queda, e não em cada partida dos três dias", () => {
    day(12);
    // Caiu já no leve: nada mudou de gráfico, não há o que contar.
    noteFall();
    expect(lighterUntold()).toBe(false);
    noteHeavy();
    expect(lighterUntold()).toBe(true);
    noteTold();
    expect([lighterUntold(), sceneQuality()]).toEqual([false, "low"]);
    day(13);
    expect(lighterUntold()).toBe(false);
    noteHeavy();
    expect(lighterUntold()).toBe(true);
    // Só voltou a jogar quando o automático já abria no alto de novo.
    day(17);
    expect(lighterUntold()).toBe(false);
  });
  it("sem armazenamento, o cuidado vale enquanto a página está aberta", () => {
    vi.stubGlobal("localStorage", undefined);
    day(30);
    expect(fellLately()).toBe(false);
    noteFall();
    expect(fellLately()).toBe(true);
  });
});

describe("perguntas no meio do round", () => {
  it("vêm ligadas, e quem desliga continua sem elas na próxima partida", () => {
    expect(readMoments()).toBe(true);
    saveMoments(false);
    expect(readMoments()).toBe(false);
  });
});
