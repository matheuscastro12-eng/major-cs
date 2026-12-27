// A malha endireitada, as peles de cada mapa e as peças modeladas da Train, conferidas nos arquivos que o jogo carrega.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { assetBytes } from '../../assets.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { MapId, MapMeta } from '../../types.ts';
import { parseMapMesh } from './environment.ts';
import { dressMesh, MAP_DRESS, MAX_SKINS, skinNames } from './mapSkins.ts';
import { MeshRay } from './meshRay.ts';
import type { MapNavData } from './navPaths.ts';
import { LOOSE, parseLightData, parseMapShape } from './navPaths.ts';
import { PBR_INFO } from './textures.ts';
import { createTrainYard } from './trainYard.ts';

const PUBLIC = new URL('../../../../public/', import.meta.url).pathname;
const alone = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const bytes = (file: string): ArrayBuffer => alone(readFileSync(`${PUBLIC}maps3d/${file}`));
const json = <T>(file: string) => JSON.parse(readFileSync(`${PUBLIC}maps3d/${file}`, 'utf8')) as T;
const metreOf = (id: MapId) => 100 / (json<MapMeta>(`${id}_meta.json`).radarTransform.scale * 1024) / 0.0254;

describe.each(MAP_IDS)('%s: malha e peles', (id) => {
  const plain = alone(gunzipSync(readFileSync(`${PUBLIC}maps3d/${id}_shape.bin`)));
  const shape = parseMapShape(plain);
  const position = parseMapMesh(bytes(`${id}.bin`), shape).getAttribute('position').array;

  it('a forma vai comprimida e abre igual, também a crua que ficou guardada no navegador', async () => {
    const packed = bytes(`${id}_shape.bin`);
    expect(packed.byteLength).toBeLessThan(plain.byteLength / 2);
    for (const file of [packed, plain]) expect(Buffer.from(await assetBytes(new Response(file))).equals(Buffer.from(plain))).toBe(true);
  });

  it('a tabela de planos cobre a malha, e quase toda a área é plana de verdade', () => {
    const count = position.length / 9;
    expect(shape.of.length).toBe(count);
    let [flat, all, off] = [0, 0, 0];
    for (let t = 0; t < count; t++) {
      const p = (v: number, k: number) => position[t * 9 + v * 3 + k];
      const [ux, uy, uz, vx, vy, vz] = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2), p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const area = Math.hypot(...n) / 2;
      all += area;
      if (shape.of[t] === LOOSE) continue;
      expect(shape.of[t]).toBeLessThan(shape.table.length / 4);
      flat += area;
      const at = shape.of[t] * 4;
      if (n[0] * shape.table[at] + n[1] * shape.table[at + 1] + n[2] * shape.table[at + 2] < 0.98 * area * 2) off += area;
    }
    expect(flat / all).toBeGreaterThan(0.95);
    expect(off / all).toBeLessThan(0.02);
  });

  it('toda pele citada existe, cabe no limite do shader e tem foto no disco', () => {
    const dress = MAP_DRESS[id];
    const names = new Set(skinNames(dress));
    expect(names.size).toBeLessThanOrEqual(MAX_SKINS);
    const lists = [dress.outside, dress.inside, dress.upper ?? []].flat().map(([name]) => name);
    const zones = (dress.zones ?? []).flatMap((z) => [z.walls, z.ground, z.floor, z.ceiling]);
    const under = Object.values(dress.skins).map((s) => s.under);
    for (const name of [...lists, ...zones, ...under, dress.low, dress.trim, dress.ceiling, dress.ground, dress.floor, dress.roof]) {
      if (name !== undefined) expect(names, name).toContain(name);
    }
    for (const { photo } of Object.values(dress.skins)) {
      expect(PBR_INFO[photo], photo).toBeDefined();
      for (const file of ['diff', 'nra']) expect(existsSync(`${PUBLIC}textures/pbr/${photo}/${file}.webp`), `${photo}/${file}`).toBe(true);
    }
  });

  it('o chão remendado fica marcado e deitado, no plano de um piso que já existia', () => {
    expect(shape.filled).toBeGreaterThan(0);
    expect(shape.filled).toBeLessThan(shape.of.length);
    const planes = new Set(shape.of.subarray(0, shape.filled));
    for (const plane of new Set(shape.of.subarray(shape.filled))) {
      expect(planes.has(plane)).toBe(true);
      expect(Math.abs(shape.table[plane * 4 + 1])).toBeGreaterThan(0.6);
    }
  });

  it('cada parede tem uma pele só: nada de costura no meio do plano', () => {
    const skin = dressMesh(id, position, shape.of, LOOSE, parseLightData(bytes(`${id}_light.bin`)), json<MapNavData>(`${id}_nav.json`), metreOf(id), shape.filled);
    const total = skinNames(MAP_DRESS[id]).length;
    const first = new Map<number, number>();
    let bad = 0;
    for (let v = 0; v < skin.length / 2; v++) {
      const plane = shape.of[Math.floor(v / 3)];
      const s = skin[v * 2];
      if (!Number.isInteger(s) || s < 0 || s >= total || !Number.isFinite(skin[v * 2 + 1])) bad++;
      if (plane === LOOSE) continue;
      if (!first.has(plane)) first.set(plane, s);
      else if (first.get(plane) !== s) bad++;
    }
    expect(bad).toBe(0);
    // Mapa de um material só foi justamente o que se corrigiu.
    expect(new Set(first.values()).size).toBeGreaterThanOrEqual(5);
  });
});

describe('Train: vagões, trilhos e tapume', () => {
  const position = parseMapMesh(bytes('de_train.bin')).getAttribute('position').array;
  const ray = new MeshRay(position);
  const yard = createTrainYard(metreOf('de_train'), (x, z, from) => {
    const t = ray.hit({ x, y: from, z }, { x, y: from - 4, z });
    return t === null ? null : from - 4 * t;
  });

  it('as peças têm geometria válida e pesam pouco', () => {
    let triangles = 0;
    for (const { geometry } of yard.parts) {
      const p = geometry.getAttribute('position').array;
      expect(p.every(Number.isFinite)).toBe(true);
      triangles += (geometry.index?.count ?? p.length / 3) / 3;
    }
    expect(triangles).toBeGreaterThan(1000);
    expect(triangles).toBeLessThan(40_000);
  });

  it('só some da malha o que a peça modelada substitui, nunca o chão nem o corredor', () => {
    let hidden = 0;
    for (let i = 0; i < position.length; i += 9) {
      const c = [0, 1, 2].map((k) => (position[i + k] + position[i + 3 + k] + position[i + 6 + k]) / 3);
      if (yard.hides(c[0], c[1], c[2])) hidden++;
    }
    expect(hidden).toBeGreaterThan(100);
    expect(hidden / (position.length / 9)).toBeLessThan(0.2);
    const nav = json<MapNavData>('de_train_nav.json');
    expect(Object.values(nav.lanes).flat().filter(([x, y, z]) => yard.hides(x, y, z))).toEqual([]);
  });
});
