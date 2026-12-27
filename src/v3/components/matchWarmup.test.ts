import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapId } from "../types";

const { leave, startScene, choice } = vi.hoisted(() => ({ leave: vi.fn(), startScene: vi.fn(), choice: { screen: "3D" } }));
vi.mock("./LiveMatchScreen", () => ({ default: () => null }));
vi.mock("../engine/render3d/sceneAhead", () => ({ startScene, MODEL_FILES: ["models/weapons/awp.glb"], photoFiles: (map: string) => [`textures/${map}.webp`] }));
vi.mock("./viewPrefs", () => ({ readScreen: () => choice.screen, sceneQuality: () => "high" }));

const TRAIN = "de_train" as MapId,
  RADAR_FILES = ["de_train.bin", "de_train_meta.json", "de_train_engine.bin", "de_train_nav.json"];
interface Link {
  rel: string;
  crossOrigin?: string;
  href: string;
  onload: () => void;
  cut: boolean;
}
let links: Link[] = [],
  /** true = nada termina de baixar sozinho. */
  stuck = false;
const asked = () => links.map((x) => x.href.split("/").pop()!);
const settle = () => new Promise((done) => setTimeout(done, 20));
const fresh = async () => {
  vi.resetModules();
  return import("./matchWarmup");
};

const sparing = (saveData: boolean) => vi.stubGlobal("navigator", { connection: { saveData } });

vi.stubGlobal("document", {
  createElement: () => ({
    cut: false,
    remove() {
      this.cut = true;
    },
  }),
  head: {
    append(link: Link) {
      links.push(link);
      if (!stuck) queueMicrotask(() => link.onload());
    },
  },
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  links = [];
  stuck = false;
  startScene.mockReset().mockReturnValue(leave);
  leave.mockReset();
  choice.screen = "3D";
  sparing(false);
});

describe("o que a partida pede antes de abrir", () => {
  it("em 3D baixa o mapa, as fotos dele e as armas, sem montar nada", async () => {
    const { warmMatch } = await fresh();
    warmMatch(TRAIN);
    await settle();
    expect(asked()).toEqual(expect.arrayContaining([...RADAR_FILES, "de_train_gi.webp", "de_train.webp", "awp.glb"]));
    expect(new Set(links.map((x) => x.rel))).toEqual(new Set(["prefetch"]));
    // Mesmo modo do fetch e do TextureLoader que vêm depois: o R2 é outro site.
    expect(new Set(links.map((x) => x.crossOrigin))).toEqual(new Set(["anonymous"]));
    expect(startScene).not.toHaveBeenCalled();
  });

  it("antes de o mapa sair, só o que serve a qualquer um", async () => {
    const { warmMatch, warmModels } = await fresh();
    warmModels();
    warmModels();
    warmMatch(null);
    await settle();
    expect(asked()).toEqual(["awp.glb"]);
  });

  it("começa a cena do mapa decidido e sabe largar", async () => {
    const { buildAhead } = await fresh(), stop = buildAhead(TRAIN);
    stop();
    await settle();
    expect(startScene.mock.calls).toEqual([[TRAIN, "high"]]);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("quem escolheu o minimapa não baixa nem monta nada além dele", async () => {
    choice.screen = "RADAR";
    const { warmMatch, warmModels, buildAhead } = await fresh();
    warmModels();
    warmMatch(TRAIN);
    buildAhead(TRAIN)();
    await settle();
    expect(asked()).toEqual(RADAR_FILES);
    expect(startScene).not.toHaveBeenCalled();
  });

  it("com economia de dados ligada não pede nada", async () => {
    sparing(true);
    const { warmMatch, warmModels, buildAhead } = await fresh();
    warmModels();
    warmMatch(TRAIN);
    buildAhead(TRAIN)();
    await settle();
    expect([asked().length, startScene.mock.calls.length]).toEqual([0, 0]);
  });
});

describe("a ordem em que tudo desce", () => {
  const SCENE_FILES = ["de_train_dress.bin", "de_train_gi.bin", "de_train_wear.webp", "de_train_light.bin"];
  const finish = (from: number, to?: number) => links.slice(from, to).forEach((x) => x.onload());
  beforeEach(() => {
    stuck = true;
  });

  it("o que já abre o minimapa vem primeiro e sozinho; do resto, quatro por vez", async () => {
    const { warmMatch } = await fresh();
    warmMatch(TRAIN);
    await settle();
    finish(0, 3);
    expect(asked()).toEqual(RADAR_FILES);
    finish(3);
    expect(asked().slice(4)).toEqual(SCENE_FILES);
    finish(4, 5);
    expect(asked()).toHaveLength(9);
  });

  it("o mapa decidido não espera as armas que já estavam descendo", async () => {
    const { warmMatch, warmModels } = await fresh();
    warmModels();
    await settle();
    warmMatch(TRAIN);
    expect(asked()).toEqual(["awp.glb", ...RADAR_FILES]);
  });

  it("espera a tela de agora receber as imagens dela", async () => {
    const { warmMatch, holdWarmup } = await fresh(),
      free = holdWarmup();
    warmMatch(TRAIN);
    await settle();
    expect(asked()).toEqual([]);
    free();
    expect(asked()).toEqual(RADAR_FILES);
  });

  it("trocou o 3D pelo minimapa: corta o que é só da cena, e pede de novo se ela voltar", async () => {
    const { warmMatch, dropWarmup } = await fresh();
    warmMatch(TRAIN);
    await settle();
    finish(0);
    dropWarmup();
    expect(links.slice(4).map((x) => x.cut)).toEqual([true, true, true, true]);
    finish(4);
    expect(asked()).toHaveLength(8);
    warmMatch(TRAIN);
    expect(asked().slice(8)).toEqual(SCENE_FILES);
  });

  it("trocou antes de o código da cena chegar: as fotos e as armas nem são pedidas", async () => {
    stuck = false;
    const { warmMatch, buildAhead, dropWarmup } = await fresh(),
      { beginLoad, goFlat } = await import("../engine/matchLoad");
    beginLoad("m1");
    warmMatch(TRAIN);
    buildAhead(TRAIN);
    dropWarmup();
    goFlat();
    await settle();
    expect(asked()).toEqual(RADAR_FILES);
    expect(startScene).not.toHaveBeenCalled();
  });
});
