import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { assetVersions, packAssets } from "../../scripts/heavy-assets";
import { assetBytes, assetUrl } from "./assets";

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
