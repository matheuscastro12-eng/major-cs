import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { resolveConfig } from "vite";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { assetVersions, dropRemote, packAssets, R2_URL, remoteHost, remoteSizes } from "../../scripts/heavy-assets";
import { assetBytes, assetUrl, remoteSize } from "./assets";

const root = mkdtempSync(join(tmpdir(), "rtm-assets-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const put = (path: string, data: string | Uint8Array) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), data);
};
const mesh = Buffer.from("malha ".repeat(4_000)),
  zipped = gzipSync(mesh);
put("maps3d/de_mirage.bin", mesh);
put("maps3d/de_mirage_meta.json", "{}");
put("maps3d/de_train_dress.bin", zipped);
put("models/weapons/awp.glb", mesh);
put("players/a.webp", "fora");

describe("arquivos pesados da partida", () => {
  it("mexer num mapa muda o endereço dele inteiro, e só o dele", () => {
    const before = assetVersions(root);
    expect(Object.keys(before).sort()).toEqual(["maps3d/de_mirage", "maps3d/de_train", "models"]);
    put("maps3d/de_mirage_meta.json", '{"a":1}');
    const after = assetVersions(root);
    expect(after["maps3d/de_mirage"]).not.toBe(before["maps3d/de_mirage"]);
    expect([after["maps3d/de_train"], after.models]).toEqual([before["maps3d/de_train"], before.models]);
    expect(assetUrl("maps3d/de_mirage_nav.json", after)).toBe(`/maps3d/de_mirage_nav.json?v=${after["maps3d/de_mirage"]}`);
    expect(assetUrl("maps3d/de_mirage.bin", after)).toMatch(/\?v=/);
  });

  it("sem versão (desenvolvimento e launcher), o endereço é o de sempre", () => {
    expect(assetUrl("models/weapons/awp.glb")).toBe("/models/weapons/awp.glb");
  });

  it("o build comprime o que encolhe, não mexe no que já vinha comprimido, e o jogo abre os dois", async () => {
    const { files, before, after } = packAssets(root);
    expect([files, before]).toEqual([2, mesh.length * 2]);
    expect(after).toBeLessThan(before / 10);
    expect(readFileSync(join(root, "maps3d/de_train_dress.bin")).equals(zipped)).toBe(true);
    for (const data of [new Uint8Array(readFileSync(join(root, "models/weapons/awp.glb"))), new Uint8Array(mesh), new Uint8Array(1), new Uint8Array(0)]) {
      const opened = Buffer.from(await assetBytes(new Response(data)));
      expect(opened.equals(data.length > 1 ? mesh : Buffer.from(data))).toBe(true);
    }
    expect(packAssets(root).files).toBe(0);
  });
});

describe("mapas, modelos, texturas e sons no R2", () => {
  afterEach(() => vi.unstubAllEnvs());
  const versions = { "maps3d/de_mirage": "abc", models: "def", textures: "ghi", audio: "jkl" };

  it("no site, mapas, modelos, texturas e sons saem do R2 com a versão; o resto continua na origem", () => {
    const url = (path: string) => assetUrl(path, versions, R2_URL);
    expect(url("maps3d/de_mirage.bin")).toBe(`${R2_URL}/maps3d/de_mirage.bin?v=abc`);
    expect(url("models/weapons/awp.glb")).toBe(`${R2_URL}/models/weapons/awp.glb?v=def`);
    expect(url("textures/sky.webp")).toBe(`${R2_URL}/textures/sky.webp?v=ghi`);
    expect(url("textures/sky/dust2_1k.hdr")).toBe(`${R2_URL}/textures/sky/dust2_1k.hdr?v=ghi`);
    expect(url("audio/sfx/a.mp3")).toBe(`${R2_URL}/audio/sfx/a.mp3?v=jkl`);
    expect(url("players/a.webp")).toBe("/players/a.webp");
    expect(url("audio/sfx/a.ogg")).toBe(`${R2_URL}/audio/sfx/a.ogg?v=jkl`);
    // O worker pede pelo endereço completo (publicUrl): a base da página não pode entrar nele.
    expect(new URL(url("maps3d/de_mirage.bin"), "https://roadtomajor.com.br/jogar").href).toBe(url("maps3d/de_mirage.bin"));
  });

  it("VITE_R2_ASSETS_URL troca o bucket, e vazia volta para a origem", () => {
    expect(remoteHost(undefined)).toBe(R2_URL);
    expect(remoteHost("https://cdn.example/")).toBe("https://cdn.example");
    expect(assetUrl("maps3d/de_mirage.bin", versions, remoteHost(""))).toBe("/maps3d/de_mirage.bin?v=abc");
    expect(assetUrl("audio/sfx/a.ogg", versions, "")).toBe("/audio/sfx/a.ogg?v=jkl");
  });

  it("só o build do site aponta para o R2: desenvolvimento e launcher continuam locais", async () => {
    const remote = async (command: "build" | "serve", env: Record<string, string | undefined> = {}) => {
      vi.stubEnv("VITE_R2_ASSETS_URL", undefined);
      vi.stubEnv("VITE_DESKTOP_LAUNCHER", undefined);
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      const { define } = await resolveConfig({ logLevel: "silent" }, command);
      return define?.__RTM_REMOTE__ && (JSON.parse(define.__RTM_REMOTE__) as { host: string; sizes: Record<string, number> });
    };
    const site = await remote("build");
    expect(site.host).toBe(R2_URL);
    expect(site.sizes["maps3d/de_mirage.bin"]).toBeGreaterThan(1e6);
    expect(site.sizes["audio/sfx/ui_tick.ogg"]).toBeGreaterThan(0);
    expect(site.sizes["audio/sfx/ui_tick.mp3"]).toBeGreaterThan(0);
    expect(site.sizes["textures/sky/dust2_1k.hdr"]).toBeGreaterThan(1e6);
    expect(await remote("build", { VITE_R2_ASSETS_URL: "" })).toEqual({ host: "", sizes: {} });
    expect(await remote("build", { VITE_DESKTOP_LAUNCHER: "1" })).toBeUndefined();
    expect(await remote("serve")).toBeUndefined();
  });

  it("a barra de carga sabe o tamanho do que veio do R2, e só dele", () => {
    const sizes = { "maps3d/de_mirage.bin": 42 };
    expect(remoteSize(`${R2_URL}/maps3d/de_mirage.bin?v=abc`, { host: R2_URL, sizes })).toBe(42);
    expect(remoteSize(`${R2_URL}/maps3d/outro.bin`, { host: R2_URL, sizes })).toBe(0);
    expect(remoteSize("https://roadtomajor.com.br/maps3d/de_mirage.bin", { host: R2_URL, sizes })).toBe(0);
    expect(remoteSize("https://roadtomajor.com.br/maps3d/de_mirage.bin", { host: "", sizes })).toBe(0);
  });

  it("o deploy perde mapas, modelos, texturas e sons, e mais nada", () => {
    const out = mkdtempSync(join(root, "dist-"));
    for (const file of ["maps3d/a.bin", "models/b.glb", "textures/c.webp", "textures/sky/e.hdr", "audio/d.ogg", "audio/d.mp3", "players/f.webp", "art/g.webp"]) {
      mkdirSync(join(out, file, ".."), { recursive: true });
      writeFileSync(join(out, file), "x");
    }
    expect(remoteSizes(out)).toEqual({ "maps3d/a.bin": 1, "models/b.glb": 1, "textures/c.webp": 1, "textures/sky/e.hdr": 1, "audio/d.ogg": 1, "audio/d.mp3": 1 });
    dropRemote(out);
    expect(["maps3d", "models", "textures", "audio", "players/f.webp", "art/g.webp"].map((file) => existsSync(join(out, file)))).toEqual([false, false, false, false, true, true]);
  });
});
