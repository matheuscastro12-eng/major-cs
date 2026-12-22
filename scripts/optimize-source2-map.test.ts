import { readFileSync } from 'node:fs';
import { Document } from '@gltf-transform/core';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { MapMeta } from '../src/v3/types.ts';
import { optimizeMap, sourceToScene } from './optimize-source2-map.ts';

const MAP = 'de_mirage';
const read = (name: string) => readFileSync(new URL(`../public/maps3d/${name}`, import.meta.url));

/** Um pedaço da colisão do mapa, escrito como o Source 2 Viewer escreve: metros, Z do jogo em Y, uma malha por objeto. */
async function fakeExport(objects: number, looks: number): Promise<Document> {
  const t = (JSON.parse(read(`${MAP}_meta.json`).toString()) as MapMeta).radarTransform;
  const file = read(`${MAP}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const [pos, idx] = [new Float32Array(buffer, 8, nv * 3), new Uint32Array(buffer, 8 + nv * 20, nt * 3)];
  const doc = new Document();
  const out = doc.createBuffer();
  const scene = doc.createScene();
  const images = await Promise.all(Array.from({ length: looks }, (_, i) => sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 40 + i * 20, g: 90, b: 60 } } }).png().toBuffer()));
  const per = Math.floor(nt / objects);
  for (let o = 0; o < objects; o++) {
    const points = Array.from(idx.subarray(o * per * 3, (o + 1) * per * 3)).flatMap((v) => {
      const x = (pos[v * 3] / t.threeScale + 512) * t.scale + t.pos_x;
      const y = t.pos_y - (pos[v * 3 + 2] / t.threeScale + 512) * t.scale;
      const z = (pos[v * 3 + 1] / t.threeScale) * t.scale + t.z0;
      return [y * 0.0254, z * 0.0254, x * 0.0254];
    });
    // Material repetido a cada objeto, como no export: mesma imagem, objeto novo.
    const look = o % looks;
    const material = doc.createMaterial(`m${o}`).setBaseColorTexture(doc.createTexture(`t${look}`).setImage(images[look]).setMimeType('image/png'));
    const primitive = doc.createPrimitive().setMaterial(material).setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(points)).setBuffer(out));
    scene.addChild(doc.createNode(`o${o}`).setMesh(doc.createMesh().addPrimitive(primitive)));
  }
  return doc;
}

describe('otimizador dos mapas do Source 2', () => {
  it('acha os eixos, junta por material e respeita os tetos', async () => {
    const { report, glb } = await optimizeMap(await fakeExport(240, 8), MAP, { tris: 60_000, materials: 5, tex: 32 });
    expect(report.before.draws).toBe(240);
    expect(report.align).toBe('z,x,y x39.37');
    expect(report.match).toBeGreaterThan(0.9);
    // Oito aparências em teto de cinco: quatro inteiras e o resto numa malha só.
    expect(report.after.draws).toBe(5);
    expect(report.after.tris).toBeLessThanOrEqual(60_000);
    expect(report.area).toBeGreaterThan(0.97);
    expect(new TextDecoder().decode(glb.subarray(0, 4))).toBe('glTF');
  }, 60_000);

  it('recusa um export que não é deste mapa', async () => {
    const doc = await fakeExport(20, 2);
    for (const node of doc.getRoot().listNodes()) node.setTranslation([9, 7, 5]);
    await expect(optimizeMap(doc, MAP, { tris: 60_000, materials: 5, tex: 32 })).rejects.toThrow('não encaixa');
  }, 60_000);

  it('usa a mesma conta de build-maps3d.py', () => {
    const t = { pos_x: -3230, pos_y: 1713, scale: 5, rotate: false, z0: -300, threeScale: 100 / 1024 };
    expect(sourceToScene([-3230 + 512 * 5, 1713 - 512 * 5, -300], t)).toEqual([0, 0, 0]);
    expect(sourceToScene([-3230, 1713, -200], t).map((n) => +n.toFixed(3))).toEqual([-50, 1.953, -50]);
  });
});
