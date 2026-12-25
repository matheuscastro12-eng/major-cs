import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapId } from "../types";

const { leave, startScene, choice } = vi.hoisted(() => ({ leave: vi.fn(), startScene: vi.fn(), choice: { screen: "3D" } }));
vi.mock("./LiveMatchScreen", () => ({ default: () => null }));
vi.mock("../engine/render3d/sceneAhead", () => ({ startScene }));
vi.mock("./viewPrefs", () => ({ readScreen: () => choice.screen, sceneQuality: () => "high" }));

const TRAIN = "de_train" as MapId,
  RADAR_FILES = ["de_train.bin", "de_train_meta.json", "de_train_engine.bin", "de_train_nav.json"];
interface Link {
  rel: string;
  href: string;
  onload: () => void;
}
let links: Link[] = [];
const asked = () => links.map((x) => x.href.split("/").pop()!);
const settle = () => new Promise((done) => setTimeout(done, 20));
const fresh = async () => {
  vi.resetModules();
  return import("./matchWarmup");
};

const sparing = (saveData: boolean) => vi.stubGlobal("navigator", { connection: { saveData } });

vi.stubGlobal("document", {
  createElement: () => ({ remove() {} }),
  head: { append: (link: Link) => void links.push(link) },
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  links = [];
  startScene.mockReset().mockReturnValue(leave);
  leave.mockReset();
  choice.screen = "3D";
  sparing(false);
});

describe("o que a partida pede antes de abrir", () => {
  it("começa a cena do mapa decidido e sabe largar", async () => {
    const { buildAhead } = await fresh(), stop = buildAhead(TRAIN);
    stop();
    await settle();
    expect(startScene.mock.calls).toEqual([[TRAIN, "high"]]);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("quem escolheu o minimapa não baixa nem monta nada além dele", async () => {
    choice.screen = "RADAR";
    const { warmMatch, buildAhead } = await fresh();
    warmMatch(TRAIN);
    buildAhead(TRAIN)();
    await settle();
    expect(asked()).toEqual(RADAR_FILES);
    expect(startScene).not.toHaveBeenCalled();
  });

  it("com economia de dados ligada não pede nada", async () => {
    sparing(true);
    const { warmMatch, buildAhead } = await fresh();
    warmMatch(TRAIN);
    buildAhead(TRAIN)();
    await settle();
    expect([asked().length, startScene.mock.calls.length]).toEqual([0, 0]);
  });
});
