// Os mapas como saem do forno (public/maps3d): o que se desenha tem de cobrir o chão em que se joga, e o terreno de fora
// não pode atravessá-lo. Trocou a malha ou a regra do forno, asse de novo com scripts/bake-light.mjs.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { WorldData } from '../../src/v3/engine/cs/worldFormat.ts';
import { unpackWorld } from '../../src/v3/engine/cs/worldFormat.ts';
import { FINISH_NAMES } from '../../src/v3/engine/render3d/dressing/finishes.ts';
import { unpackDress } from '../../src/v3/engine/render3d/dressing/format.ts';
import { createLightUniforms, createTerrain, createTerrainHeight, parseMapMesh, TERRAIN_SEED } from '../../src/v3/engine/render3d/environment.ts';
import { unpackGi } from '../../src/v3/engine/render3d/giFormat.ts';
import { createMapProps } from '../../src/v3/engine/render3d/mapProps.ts';
import { MAP_THEMES } from '../../src/v3/engine/render3d/mapThemes.ts';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import type { MapNavData } from '../../src/v3/engine/render3d/navPaths.ts';
import { NavPaths, parseLightData } from '../../src/v3/engine/render3d/navPaths.ts';
import { createTrainYard } from '../../src/v3/engine/render3d/trainYard.ts';
import type { MapId, MapMeta } from '../../src/v3/types.ts';
import { playedCells } from './eyes.ts';

const MAPS: MapId[] = ['de_inferno', 'de_mirage', 'de_train', 'de_dust2', 'de_ancient', 'de_nuke', 'de_anubis'];
/** m² de piso sem desenho embaixo que ainda se aceita. Na Dust2 sobram a picape entre o Mid e o CT, mais baixa que a colisão, e uma beirada fora do Long. */
const BARE: Partial<Record<MapId, number>> = { de_dust2: 1.6 };
/** m² de corredor com uma peça desenhada na frente de quem passa que ainda se aceita: ponta de porta aberta, para-choque, quina de caixote. */
const SHUT: Partial<Record<MapId, number>> = { de_mirage: 1.5, de_dust2: 5.2, de_nuke: 1.8 };
/** m² de laje do cenário solta no ar, com o céu por cima e chão jogado embaixo, que ainda se aceita: os mapas que não foram assados depois da regra dela, e o arremate do topo de uma parede do meio da Inferno. */
const LOOSE: Partial<Record<MapId, number>> = { de_inferno: 0.55, de_mirage: 0.3 };
const read = (name: string) => readFileSync(new URL(`../../public/maps3d/${name}`, import.meta.url));
const raw = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = <T,>(name: string): T => JSON.parse(read(name).toString('utf8')) as T;

function shipped(id: MapId) {
  const meta = json<MapMeta>(`${id}_meta.json`);
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
  const pos = parseMapMesh(raw(read(`${id}.bin`))).getAttribute('position').array as Float32Array;
  const { of } = unpackGi(raw(gunzipSync(read(`${id}_gi.bin`))));
  const dress = unpackDress(raw(gunzipSync(read(`${id}_dress.bin`))));
  // Da malha só aparece o lado que tem luz; das peças, os dois.
  const tris: number[] = [];
  const sides: number[] = [];
  for (let t = 0; t < pos.length / 9; t++) {
    const lit = (of[t * 2] ? 1 : 0) | (of[t * 2 + 1] ? 2 : 0);
    if (!lit) continue;
    for (let k = 0; k < 9; k++) tris.push(pos[t * 9 + k]);
    sides.push(lit);
  }
  // Folha não barra ninguém; o resto do que se veste, sim.
  const firm: number[] = [];
  const slabs: { x: number; y: number; z: number; area: number }[] = [];
  for (const c of dress.chunks) for (let i = c.index; i < c.index + c.indices; i++) {
    const v = c.vertex + dress.index[i];
    const at = [0, 1, 2].map((k) => c.min[k] + (dress.position[v * 4 + k] / 65535) * c.span);
    tris.push(...at);
    if (!/leaf|spray/.test(FINISH_NAMES[dress.color[v * 4 + 3]])) firm.push(...at);
    if ((i - c.index) % 3 < 2) continue;
    // A face que olha reto para baixo é o forro de alguma coisa.
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.slice(-9);
    const down = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const size = Math.hypot((by - ay) * (cz - az) - (bz - az) * (cy - ay), down, (bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    const area = size / 2 / metre ** 2;
    if (area > 0.05 && down < -0.99 * size) slabs.push({ x: (ax + bx + cx) / 3, y: (ay + by + cy) / 3, z: (az + bz + cz) / 3, area });
  }
  while (sides.length < tris.length / 9) sides.push(3);
  const world: WorldData = unpackWorld(gunzipSync(read(`${id}_engine.bin`)));
  const { terrain } = MAP_THEMES[id];
  const heightAt = createTerrainHeight(meta, parseLightData(raw(read(`${id}_light.bin`))), terrain.relief, TERRAIN_SEED, dress.ground);
  const plain = new THREE.MeshBasicMaterial();
  // O terreno só tem o lado de cima; de baixo dele não se vê nada.
  const soils = (['high', 'low'] as const).map((quality) => {
    const p = (createTerrain(meta, heightAt, pos, terrain.apron * metre, plain, plain, quality, dress.ground).children as THREE.Mesh[]).flatMap((mesh) => [...mesh.geometry.getAttribute('position').array]);
    return new MeshRay(p, 1.5, new Uint8Array(p.length / 9).fill(1));
  });
  const ray = new MeshRay(pos);
  const yard = id === 'de_train' ? createTrainYard(metre, (x, z, from) => {
    const t = ray.hit({ x, y: from, z }, { x, y: from - 4, z });
    return t === null ? null : from - 4 * t;
  }) : null;
  return { id, metre, meta, pos, of, world, solid: new MeshRay(tris, 1.5, Uint8Array.from(sides)), firm: new MeshRay(firm), slabs, mesh: ray, soils, yard };
}

describe.each(MAPS)('%s', (id) => {
  const map = shipped(id);
  const { metre: m, world, solid, firm, slabs, mesh, soils, yard } = map;
  const played = playedCells(world);
  const { col, gx, height, origin, cell } = world;
  const at = new Map<number, number[]>();
  col.forEach((v, c) => { const list = at.get(v); if (list) list.push(c); else at.set(v, [c]); });
  const y = (c: number) => origin[1] + height[c] * 0.005 * m;
  const spots = Array.from(played.keys()).filter((c) => played[c]).map((c) => {
    // Na beirada do degrau vale o piso de baixo.
    let low = y(c);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of at.get(col[c] + a + b * gx) ?? []) if (y(o) < low && y(o) > y(c) - 1.6 * m) low = y(o);
    return { c, x: origin[0] + (col[c] % gx) * cell, y: y(c), z: origin[2] + Math.floor(col[c] / gx) * cell, low };
    // Em cima do vagão da Train o piso é o borrão da malha, que o modelo cobre com outra altura.
  }).filter(({ x, y, z }) => !yard?.hides(x, y - 0.05 * m, z));
  const area = (cell / m) ** 2;

  it('há chão desenhado embaixo de quem anda', () => {
    const bare = spots.filter(({ x, y, z, low }) => ![solid, soils[0]].some((ray) => ray.hit({ x, y: y + 0.3 * m, z }, { x, y: low - 0.15 * m, z }) !== null));
    expect(bare.length * area).toBeLessThan(BARE[id] ?? 0.5);
  }, 60_000);

  it('a malha não tem furo miúdo entre uma casa e outra', () => {
    // Quatro amostras na diagonal da casa dão a mesma conta que as dezesseis da grade.
    const line = [-0.375, -0.125, 0.125, 0.375].map((q) => q * cell);
    let bare = 0;
    for (const { c, x, y: h, z } of spots) {
      // Só onde as oito vizinhas também são piso: na beirada o vazio é de verdade.
      const near = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => (at.get(col[c] + a + b * gx) ?? []).map(y).filter((o) => Math.abs(o - h) < 0.35 * m)));
      if (near.some((list) => !list.length)) continue;
      const low = Math.min(...near.flat()) - 0.25 * m;
      bare += line.filter((q) => mesh.hit({ x: x + q, y: h + 0.3 * m, z: z + q }, { x: x + q, y: low, z: z + q }) === null).length;
    }
    // Antes de cerzer: Dust2 1,9 m², Anubis 1,8 e Inferno 1,2. Agora a pior é a Ancient, com 0,9.
    expect((bare / line.length) * area).toBeLessThan(1);
  }, 60_000);

  it('nenhuma peça desenhada barra uma passagem', () => {
    // De cada casa até a de 60 cm adiante a colisão deixa andar reto: na altura do peito não pode haver madeira nem pedra.
    const flags = world.flags;
    let shut = 0;
    for (const [c, on] of played.entries()) {
      if (!on) continue;
      const cut = [1, gx].some((way) => {
        let o: number | undefined = c;
        for (let k = 0; k < 3 && o !== undefined; k++) { const from: number = o; o = at.get(col[from] + way)?.find((q) => played[q] && Math.abs(y(q) - y(from)) < 0.47 * m); }
        if (o === undefined) return false;
        const up = (flags[c] || flags[o] ? 0.75 : 1.05) * m;
        const [a, b] = [c, o].map((q) => ({ x: origin[0] + (col[q] % gx) * cell, y: y(q) + up, z: origin[2] + Math.floor(col[q] / gx) * cell }));
        return firm.hit(a, b) !== null;
      });
      if (cut) shut++;
    }
    expect(shut * area).toBeLessThan(SHUT[id] ?? 0.5);
  }, 60_000);

  it('nenhuma laje do cenário fica solta no ar em cima de quem joga', () => {
    const loose = slabs.filter(({ x, y: h, z }) => {
      const floor = Math.max(...(at.get(Math.round((z - origin[2]) / cell) * gx + Math.round((x - origin[0]) / cell)) ?? []).filter((c) => played[c]).map(y).filter((f) => f < h));
      if (h - floor < 0.5 * m || h - floor > 5 * m) return false;
      const [low, high] = [{ x, y: h + 0.02 * m, z }, { x, y: h + 40 * m, z }];
      return mesh.hit(low, high) === null && solid.hit(low, high) === null;
    });
    expect(loose.reduce((sum, s) => sum + s.area, 0)).toBeLessThan(LOOSE[id] ?? 0.1);
  }, 60_000);

  it('o terreno de fora não atravessa o corredor, nas duas qualidades', () => {
    for (const soil of soils) {
      const buried = spots.filter(({ x, y, z }) => {
        const roof = solid.hit({ x, y: y + 0.3 * m, z }, { x, y: y + 2 * m, z }) ?? 1;
        return soil.hit({ x, y: y + (0.3 + 1.7 * roof) * m, z }, { x, y: y + 0.02 * m, z }) !== null;
      });
      expect(buried.length * area).toBeLessThan(0.3);
    }
  }, 60_000);
});

describe('Ancient', () => {
  const { metre: m, world, mesh } = shipped('de_ancient');

  it('no bomb A, quem está de frente para uma parede não vê por baixo dela', () => {
    const { col, gx, height, origin, cell, names, zone } = world;
    let [walls, gaps] = [0, 0];
    for (const [c, on] of playedCells(world).entries()) {
      if (!on || c % 7 || names[zone[c]] !== 'BombsiteA') continue;
      const [x, y, z] = [origin[0] + (col[c] % gx) * cell, origin[1] + height[c] * 0.005 * m, origin[2] + Math.floor(col[c] / gx) * cell];
      for (let q = 0; q < 16; q++) {
        const [dx, dz] = [Math.cos((q * Math.PI) / 8) * m, Math.sin((q * Math.PI) / 8) * m];
        const look = (up: number, far: number) => mesh.hit({ x, y: y + up * m, z }, { x: x + dx * far, y: y + up * m, z: z + dz * far });
        const wall = look(1.6, 8);
        if (wall === null || wall * 8 < 0.5) continue;
        walls++;
        if (look(0.3, wall * 8 + 1) === null) gaps++;
      }
    }
    // Com as paredes no ar passavam 6,7% dos olhares.
    expect(gaps / walls).toBeLessThan(0.02);
  }, 60_000);
});

describe('Train', () => {
  const { metre, meta, pos, of, yard, world } = shipped('de_train');

  it('a laje do pátio e do túnel está inteira: ninguém pisa numa vala com ela dos dois lados', () => {
    const { col, gx, height, cell, names, zone } = world;
    const at = new Map<number, number[]>();
    col.forEach((v, c) => { const list = at.get(v); if (list) list.push(c); else at.set(v, [c]); });
    const slab = new Set(['TMain', 'BombsiteA', 'ElectricalBox', 'Connector', 'Tunnels']);
    // Um degrau de 12 a 26 cm, a até 1 m, na mesma linha dos dois lados.
    const step = (c: number, way: number) => Array.from({ length: Math.round(metre / cell) }, (_, k) => at.get(col[c] + way * (k + 1)) ?? [])
      .some((list) => list.some((o) => { const up = (height[o] - height[c]) * 0.005; return up > 0.12 && up < 0.26; }));
    const ditch = Array.from(col.keys()).filter((c) => slab.has(names[zone[c]]) && [1, gx].some((way) => step(c, way) && step(c, -way)));
    // Antes, 10,8 m²: furos em estrela que a redução da malha abriu.
    expect(ditch.length * (cell / metre) ** 2).toBeLessThan(2);
  });

  it('o borrão da malha não aparece por cima do vagão modelado', () => {
    // A mesma conta do jogo: sai o triângulo com os três cantos dentro do vagão.
    const hidden = Array.from({ length: pos.length / 9 }, (_, t) => t).filter((t) => [0, 3, 6].every((k) => yard!.hides(pos[t * 9 + k], pos[t * 9 + k + 1], pos[t * 9 + k + 2])));
    expect(hidden.length).toBeGreaterThan(1000);
    expect(hidden.filter((t) => of[t * 2] || of[t * 2 + 1])).toEqual([]);
  });

  it('só ela não tem letra pintada no bomb', () => {
    const complaint = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const id of ['de_train', 'de_inferno'] as const) {
      const nav = json<MapNavData>(`${id}_nav.json`);
      const of = id === 'de_train' ? { meta, metre, pos } : (() => { const s = shipped(id); return { meta: s.meta, metre: s.metre, pos: s.pos }; })();
      const paths = new NavPaths(of.meta, nav);
      const light = createLightUniforms(null, MAP_THEMES[id]);
      const props = createMapProps({ mapId: id, mapPositions: of.pos, nav, light, metre: of.metre, sites: { A: paths.node('BombsiteA'), B: paths.node('BombsiteB') }, spots: [] });
      const letters: string[] = [];
      props.group.traverse((o) => { if (o.name.startsWith('site-')) letters.push(o.name); });
      expect(letters.length > 0, id).toBe(id === 'de_inferno');
      props.dispose();
      light.uLightTex.value.dispose();
    }
    // Sem letra não sobra lista vazia para a cena reclamar.
    expect(complaint).not.toHaveBeenCalled();
    complaint.mockRestore();
  });
});
