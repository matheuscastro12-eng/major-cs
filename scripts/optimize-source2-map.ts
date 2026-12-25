/**
 * Transforma o export cru de um mapa do Source 2 (glTF/GLB do Source 2 Viewer) no visual que o GOTV desenha.
 *
 *   node scripts/optimize-source2-map.ts <entrada.glb|.gltf> <de_mapa> [--tris 260000] [--materials 56] [--tex 1024] [--out dir] [--no-meta]
 *
 * O que faz: acha sozinho a escala e os eixos comparando com a malha de colisão do mapa, joga fora o que está longe da
 * área jogável, junta tudo que usa o mesmo material em uma malha só, decima, assa a oclusão nos vértices, passa as
 * texturas para WebP e grava <mapa>_visual.glb (meshopt) em public/maps3d. Por fim liga `visual` no <mapa>_meta.json.
 * A colisão, os caminhos e a luz continuam saindo do <mapa>.bin: este arquivo é só o que se vê.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import type { Material, Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { MeshRay } from '../src/v3/engine/render3d/meshRay.ts';
import type { MapMeta } from '../src/v3/types.ts';

type V3 = [number, number, number];
type Transform = MapMeta['radarTransform'];

const MAPS = new URL('../public/maps3d/', import.meta.url).pathname;
/** O export pode vir em metros ou em unidades do jogo. */
const SCALES = [1 / 0.0254, 1];
/** glTF (x, y, z) para o Source (x, y, z). Todas têm a altura em Y, como manda o glTF. */
const AXES: Record<string, (x: number, y: number, z: number) => V3> = {
  'z,x,y': (x, y, z) => [z, x, y],
  'x,-z,y': (x, y, z) => [x, -z, y],
  '-z,-x,y': (x, y, z) => [-z, -x, y],
  '-x,z,y': (x, y, z) => [-x, z, y],
};
/** Folga em volta da área jogável, em unidades da cena. O mapa tem 100 de lado. */
const MARGIN = 14;
/** Mínimo de vértices visuais encostados na colisão para aceitar o alinhamento. */
const MIN_MATCH = 0.35;
const AO_RAYS = 16;
const AO_REACH = 3.2;

/** Source para a cena, igual a scripts/build-maps3d.py. */
export function sourceToScene([x, y, z]: V3, t: Transform): V3 {
  let px = (x - t.pos_x) / t.scale;
  let py = (t.pos_y - y) / t.scale;
  if (t.rotate) [px, py] = [1024 - py, px];
  return [(px - 512) * t.threeScale, ((z - t.z0) / t.scale) * t.threeScale, (py - 512) * t.threeScale];
}

interface Bucket { material: Material | null; pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[]; area: number }

function readCollision(mapId: string): { meta: MapMeta; tris: Float32Array } {
  const meta = JSON.parse(readFileSync(`${MAPS}${mapId}_meta.json`, 'utf8')) as MapMeta;
  const file = readFileSync(`${MAPS}${mapId}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const pos = new Float32Array(buffer, 8, nv * 3);
  const idx = new Uint32Array(buffer, 8 + nv * 20, nt * 3);
  const tris = new Float32Array(nt * 9);
  idx.forEach((v, i) => tris.set(pos.subarray(v * 3, v * 3 + 3), i * 3));
  return { meta, tris };
}

/** Células de 1 unidade tocadas pela colisão, para medir o encaixe. */
function occupancy(tris: Float32Array): Set<string> {
  const cells = new Set<string>();
  for (let i = 0; i < tris.length; i += 9) {
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [0.5, 0.5], [0.33, 0.33]]) {
      const c = 1 - a - b;
      cells.add([0, 1, 2].map((k) => Math.round(tris[i + k] * a + tris[i + 3 + k] * b + tris[i + 6 + k] * c)).join());
    }
  }
  return cells;
}

/** Escala e eixos que mais encostam o visual na colisão. Falha alto se nada encaixa: mapa errado ou de cabeça para baixo. */
function align(sample: V3[], cells: Set<string>, meta: MapMeta): { name: string; match: number; to: (p: V3) => V3 } {
  let best = { name: '', match: -1, to: (p: V3) => p };
  const { min, max } = meta.bounds;
  for (const scale of SCALES) {
    for (const [name, axes] of Object.entries(AXES)) {
      const to = (p: V3) => sourceToScene(axes(p[0] * scale, p[1] * scale, p[2] * scale), meta.radarTransform);
      let [inside, hits] = [0, 0];
      for (const p of sample) {
        const q = to(p);
        if (q.some((v, k) => v < min[k] - 1 || v > max[k] + 1)) continue;
        inside++;
        if (cells.has(q.map(Math.round).join())) hits++;
      }
      // Quase nada dentro do mapa também é desencaixe, por mais que o pouco que sobrou encoste.
      const match = inside < sample.length * 0.05 ? 0 : hits / inside;
      if (match > best.match) best = { name: `${name} x${scale.toFixed(2)}`, match, to };
    }
  }
  if (best.match < MIN_MATCH) throw new Error(`O export não encaixa na colisão deste mapa (melhor tentativa: ${(best.match * 100).toFixed(0)}% em ${best.name}).`);
  return best;
}

/** Mesma aparência, mesmo material: o export repete o material a cada objeto. */
function lookOf(m: Material | null): string {
  if (!m) return 'none';
  const image = (t: Texture | null) => (t ? `${t.getURI() || t.getName()}#${t.getImage()?.byteLength ?? 0}` : '-');
  return [image(m.getBaseColorTexture()), image(m.getNormalTexture()), image(m.getMetallicRoughnessTexture()), m.getBaseColorFactor().map((c) => c.toFixed(2)), m.getAlphaMode(), m.getMetallicFactor().toFixed(2), m.getRoughnessFactor().toFixed(2)].join('|');
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

async function meanColor(material: Material | null): Promise<V3> {
  const factor = (material?.getBaseColorFactor() ?? [0.6, 0.55, 0.45, 1]) as number[];
  const image = material?.getBaseColorTexture()?.getImage();
  if (!image) return [factor[0], factor[1], factor[2]];
  const { data } = await sharp(image).resize(1, 1, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  return [0, 1, 2].map((k) => toLinear((data[k] ?? data[0]) / 255) * factor[k]) as V3;
}

/** Para cada vértice, o primeiro igual a ele em posição, normal e UV. Tabela de inteiros: texto como chave levava minutos. */
function weld(pos: Float32Array, nor: Float32Array, uv: Float32Array): Uint32Array {
  const n = pos.length / 3;
  const keys = new Int32Array(n * 8);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      keys[i * 8 + k] = Math.round(pos[i * 3 + k] * 500);
      keys[i * 8 + 3 + k] = Math.round(nor[i * 3 + k] * 12);
    }
    keys[i * 8 + 6] = Math.round(uv[i * 2] * 1024);
    keys[i * 8 + 7] = Math.round(uv[i * 2 + 1] * 1024);
  }
  const size = 2 ** Math.ceil(Math.log2(n * 2 + 1));
  const table = new Int32Array(size).fill(-1);
  const map = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let hash = 0;
    for (let k = 0; k < 8; k++) hash = Math.imul(hash ^ keys[i * 8 + k], 0x5bd1e995) ^ (hash >>> 13);
    for (let at = (hash ^ (hash >>> 15)) & (size - 1); ; at = (at + 1) & (size - 1)) {
      const j = table[at];
      if (j < 0) {
        table[at] = map[i] = i;
        break;
      }
      let k = 0;
      while (k < 8 && keys[i * 8 + k] === keys[j * 8 + k]) k++;
      if (k === 8) {
        map[i] = j;
        break;
      }
    }
  }
  return map;
}

function surfaceArea(pos: ArrayLike<number>, idx: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    const [ux, uy, uz, vx, vy, vz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2], pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
}

/** Quanto do entorno está aberto em cada vértice, 0..1, com raios em cosseno contra a própria malha visual. */
function bakeAo(b: { pos: Float32Array; nor: Float32Array }, ray: MeshRay): Float32Array {
  const n = b.pos.length / 3;
  const out = new Float32Array(n);
  // Costura de UV repete o vértice no mesmo lugar: a oclusão é a mesma.
  const same = weld(b.pos, b.nor, new Float32Array(n * 2));
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    if (same[i] !== i) {
      out[i] = out[same[i]];
      continue;
    }
    const [nx, ny, nz] = b.nor.subarray(i * 3, i * 3 + 3);
    const [ux, uy, uz] = Math.abs(ny) < 0.9 ? [nz, 0, -nx] : [0, -nz, ny];
    const l = Math.hypot(ux, uy, uz) || 1;
    const [tx, ty, tz] = [ux / l, uy / l, uz / l];
    const [bx, by, bz] = [ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx];
    const from = { x: b.pos[i * 3] + nx * 0.03, y: b.pos[i * 3 + 1] + ny * 0.03, z: b.pos[i * 3 + 2] + nz * 0.03 };
    let open = 0;
    for (let k = 0; k < AO_RAYS; k++) {
      const r = Math.sqrt((k + 0.5) / AO_RAYS);
      const a = k * golden + i * 2.4;
      const [u, v, w] = [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)];
      const t = ray.hit(from, {
        x: from.x + (tx * u + bx * v + nx * w) * AO_REACH, y: from.y + (ty * u + by * v + ny * w) * AO_REACH, z: from.z + (tz * u + bz * v + nz * w) * AO_REACH,
      });
      // Parede longe escurece menos que parede encostada.
      open += t === null ? 1 : t * t;
    }
    out[i] = 0.35 + 0.65 * (open / AO_RAYS);
  }
  return out;
}

export interface OptimizeOptions { tris: number; materials: number; tex: number }
export interface OptimizeReport { align: string; match: number; before: { draws: number; tris: number }; after: { draws: number; tris: number }; /** Área que sobrou depois de decimar, 1 = tudo. Bem abaixo disso há buraco. */ area: number; bytes: number }

export async function optimizeMap(source: Document, mapId: string, options: OptimizeOptions): Promise<{ glb: Uint8Array; report: OptimizeReport }> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const { meta, tris: collision } = readCollision(mapId);
  const nodes = source.getRoot().listNodes().filter((n) => n.getMesh() && !/(^|[_.])lod[1-9]/i.test(n.getName()));
  const before = { draws: 0, tris: 0 };
  const clock = performance.now();

  const sample: V3[] = [];
  const parts = nodes.flatMap((node) => {
    const world = node.getWorldMatrix();
    return node.getMesh()!.listPrimitives().filter((p) => p.getMode() === 4 && p.getAttribute('POSITION')).map((p) => ({ world, p }));
  });
  const apply = (m: ArrayLike<number>, x: number, y: number, z: number, w: number): V3 => [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w, m[2] * x + m[6] * y + m[10] * z + m[14] * w,
  ];
  const total = parts.reduce((s, { p }) => s + p.getAttribute('POSITION')!.getCount(), 0);
  const stride = Math.max(1, Math.floor(total / 40000));
  let seen = 0;
  const v = [0, 0, 0];
  for (const { world, p } of parts) {
    const position = p.getAttribute('POSITION')!;
    for (let i = 0; i < position.getCount(); i++, seen++) {
      if (seen % stride) continue;
      position.getElement(i, v);
      sample.push(apply(world, v[0], v[1], v[2], 1));
    }
  }
  const fit = align(sample, occupancy(collision), meta);
  const origin = fit.to([0, 0, 0]);
  const turn = (d: V3): V3 => {
    const e = fit.to(d);
    const r: V3 = [e[0] - origin[0], e[1] - origin[1], e[2] - origin[2]];
    const l = Math.hypot(...r) || 1;
    return [r[0] / l, r[1] / l, r[2] / l];
  };

  const lap = (what: string) => { if (process.env.DEBUG_TIME) console.log(`  ${what}: ${((performance.now() - clock) / 1000).toFixed(1)}s`); };
  // ── Juntar por material, já na escala da cena ──
  const buckets = new Map<string, Bucket>();
  const { min, max } = meta.bounds;
  for (const { world, p } of parts) {
    const [position, normal, uv, index] = [p.getAttribute('POSITION')!, p.getAttribute('NORMAL'), p.getAttribute('TEXCOORD_0'), p.getIndices()];
    const count = index ? index.getCount() : position.getCount();
    before.draws++;
    before.tris += count / 3;
    const key = lookOf(p.getMaterial());
    let b = buckets.get(key);
    if (!b) buckets.set(key, b = { material: p.getMaterial(), pos: [], nor: [], uv: [], col: [], idx: [], area: 0 });
    const slot = new Map<number, number>();
    const cached = Array.from({ length: position.getCount() }, (_, i) => {
      position.getElement(i, v);
      return fit.to(apply(world, v[0], v[1], v[2], 1));
    });
    // Nó espelhado inverte a face.
    const flip = world[0] * (world[5] * world[10] - world[6] * world[9]) - world[4] * (world[1] * world[10] - world[2] * world[9]) + world[8] * (world[1] * world[6] - world[2] * world[5]) < 0;
    for (let t = 0; t + 2 < count; t += 3) {
      const corner = [t, flip ? t + 2 : t + 1, flip ? t + 1 : t + 2].map((i) => (index ? index.getScalar(i) : i));
      const [q, r, s] = corner.map((i) => cached[i]);
      if (![0, 2].every((k) => Math.max(q[k], r[k], s[k]) > min[k] - MARGIN && Math.min(q[k], r[k], s[k]) < max[k] + MARGIN)) continue;
      const e1 = [r[0] - q[0], r[1] - q[1], r[2] - q[2]];
      const e2 = [s[0] - q[0], s[1] - q[1], s[2] - q[2]];
      const face: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const area = Math.hypot(...face);
      if (area < 1e-9) continue;
      b.area += area / 2;
      for (const i of corner) {
        let at = slot.get(i);
        if (at === undefined) {
          slot.set(i, at = b.pos.length / 3);
          b.pos.push(...cached[i]);
          if (normal) {
            normal.getElement(i, v);
            b.nor.push(...turn(apply(world, v[0], v[1], v[2], 0)));
          } else b.nor.push(face[0] / area, face[1] / area, face[2] / area);
          if (uv) uv.getElement(i, v);
          b.uv.push(uv ? v[0] : 0, uv ? v[1] : 0);
          b.col.push(1, 1, 1);
        }
        b.idx.push(at);
      }
    }
  }

  // Os materiais que quase não aparecem viram um só, pintado por vértice com a cor média de cada foto.
  const ranked = [...buckets.values()].filter((b) => b.idx.length).sort((a, b) => b.area - a.area);
  const kept = ranked.length > options.materials ? ranked.slice(0, options.materials - 1) : ranked;
  const rest = ranked.slice(kept.length);
  if (rest.length) {
    const merged: Bucket = { material: null, pos: [], nor: [], uv: [], col: [], idx: [], area: 0 };
    for (const b of rest) {
      const base = merged.pos.length / 3;
      const mean = await meanColor(b.material);
      for (const n of b.pos) merged.pos.push(n);
      for (const n of b.nor) merged.nor.push(n);
      for (const n of b.uv) merged.uv.push(n);
      for (let i = 0; i < b.pos.length / 3; i++) merged.col.push(...mean);
      for (const i of b.idx) merged.idx.push(base + i);
    }
    kept.push(merged);
  }

  lap('junto');
  // ── Decimar ──
  const inputTris = kept.reduce((s, b) => s + b.idx.length / 3, 0);
  const ratio = Math.min(1, options.tris / inputTris);
  const meshes = kept.map((b) => {
    const [pos, nor, uv, col] = [b.pos, b.nor, b.uv, b.col].map((a) => Float32Array.from(a));
    // Vértices iguais em tudo viram um: sem isso cada peça tem borda, e borda não decima.
    const map = weld(pos, nor, uv);
    let idx: Uint32Array = Uint32Array.from(b.idx, (i) => map[i]);
    if (ratio < 1) {
      const attributes = new Float32Array(map.length * 5);
      for (let i = 0; i < map.length; i++) attributes.set([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * 5);
      const goal = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
      // Em unidades da cena, e o menor desvio que chega na meta: relativo à malha, 1% já seria mais de um metro.
      // Primeiro sem mexer nas costuras de normal e UV; cruzá-las só se ainda faltar.
      for (const [error, seams] of [[0.01, false], [0.03, false], [0.02, true], [0.08, true], [0.15, true]] as const) {
        const [next] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attributes, 5, [0.1, 0.1, 0.1, 0.05, 0.05], null, goal, error, seams ? ['ErrorAbsolute', 'Permissive'] : ['ErrorAbsolute']);
        idx = next;
        if (idx.length <= goal * 1.05) break;
      }
    }
    const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, true);
    const pick = (a: Float32Array, size: number) => {
      const out = new Float32Array(unique * size);
      remap.forEach((to, from) => { if (to !== 0xffffffff) out.set(a.subarray(from * size, from * size + size), to * size); });
      return out;
    };
    return { material: b.material, idx, pos: pick(pos, 3), nor: pick(nor, 3), uv: pick(uv, 2), col: pick(col, 3) };
  }).filter((m) => m.idx.length);
  const area = meshes.reduce((s, m) => s + surfaceArea(m.pos, m.idx), 0) / (kept.reduce((s, b) => s + b.area, 0) || 1);
  const afterTris = meshes.reduce((s, m) => s + m.idx.length / 3, 0);

  lap(`decimado para ${afterTris}`);
  // ── Oclusão assada ──
  const soup = new Float32Array(afterTris * 9);
  let o = 0;
  for (const m of meshes) for (const i of m.idx) {
    soup.set(m.pos.subarray(i * 3, i * 3 + 3), o);
    o += 3;
  }
  const ray = new MeshRay(soup, 0.5);

  // ── Gravar ──
  const out = new Document();
  const buffer = out.createBuffer();
  const scene = out.createScene(mapId);
  const textures = new Map<string, Texture>();
  const copy = (t: Texture | null) => {
    const image = t?.getImage();
    if (!t || !image) return null;
    const key = `${t.getURI() || t.getName()}#${image.byteLength}`;
    let made = textures.get(key);
    if (!made) textures.set(key, made = out.createTexture(t.getName()).setImage(image).setMimeType(t.getMimeType()));
    return made;
  };
  meshes.forEach((m, i) => {
    const ao = bakeAo(m, ray);
    const color = new Uint8Array(ao.length * 4);
    // Cor de vértice linear em 8 bits: a oclusão multiplica a cor média, quando há uma.
    for (let k = 0; k < ao.length; k++) for (let c = 0; c < 4; c++) color[k * 4 + c] = c === 3 ? 255 : Math.round(Math.min(1, m.col[k * 3 + c] * ao[k]) * 255);
    const s = m.material;
    const material = out.createMaterial(s?.getName() || `mat-${i}`).setMetallicFactor(s?.getMetallicRoughnessTexture() ? s.getMetallicFactor() : 0).setRoughnessFactor(s?.getRoughnessFactor() ?? 0.9);
    if (s) {
      material.setBaseColorFactor(s.getBaseColorFactor()).setBaseColorTexture(copy(s.getBaseColorTexture())).setNormalTexture(copy(s.getNormalTexture()))
        .setMetallicRoughnessTexture(copy(s.getMetallicRoughnessTexture())).setDoubleSided(s.getDoubleSided());
      // Folha e grade recortam; vidro translúcido fica opaco, que é mais barato e não precisa ordenar.
      if (s.getAlphaMode() === 'MASK') material.setAlphaMode('MASK').setAlphaCutoff(s.getAlphaCutoff());
    }
    const accessor = (type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', array: Float32Array | Uint8Array | Uint32Array, normalized = false) => out.createAccessor().setType(type).setArray(array as never).setNormalized(normalized).setBuffer(buffer);
    const primitive = out.createPrimitive().setMaterial(material).setIndices(accessor('SCALAR', m.idx))
      .setAttribute('POSITION', accessor('VEC3', m.pos)).setAttribute('NORMAL', accessor('VEC3', m.nor)).setAttribute('COLOR_0', accessor('VEC4', color, true));
    if (material.getBaseColorTexture() || material.getNormalTexture()) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', m.uv));
    scene.addChild(out.createNode(material.getName()).setMesh(out.createMesh().addPrimitive(primitive)));
  });
  lap('oclusão');
  out.setLogger(new Logger(Logger.Verbosity.ERROR));
  await out.transform(
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /baseColor/, resize: [options.tex, options.tex], quality: 82 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /normal/, resize: [options.tex, options.tex], quality: 88 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /metallicRoughness/, resize: [options.tex / 2, options.tex / 2], quality: 78 }),
    // 14 bits na posição em 130 unidades: passo de 8 milésimos, menos de 1 cm no mapa.
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const glb = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder }).writeBinary(out);
  return { glb, report: { align: fit.name, match: fit.match, before, after: { draws: meshes.length, tris: afterTris }, area, bytes: glb.byteLength } };
}

async function main(): Promise<void> {
  const { values, positionals: [input, mapId] } = parseArgs({
    allowPositionals: true,
    options: { tris: { type: 'string', default: '260000' }, materials: { type: 'string', default: '56' }, tex: { type: 'string', default: '1024' }, out: { type: 'string', default: MAPS }, 'no-meta': { type: 'boolean', default: false } },
  });
  if (!input || !mapId) throw new Error('Uso: node scripts/optimize-source2-map.ts <entrada.glb> <de_mapa> [--tris N] [--materials N] [--tex N]');
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const { glb, report } = await optimizeMap(await io.read(input), mapId, { tris: Number(values.tris), materials: Number(values.materials), tex: Number(values.tex) });
  const dir = values.out.replace(/\/?$/, '/');
  writeFileSync(`${dir}${mapId}_visual.glb`, glb);
  if (!values['no-meta']) {
    const file = `${MAPS}${mapId}_meta.json`;
    writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), visual: true }, null, 2)}\n`);
  }
  console.log(`${mapId}: ${report.before.draws} draws, ${Math.round(report.before.tris)} tris, ${(statSync(input).size / 1e6).toFixed(1)} MB`);
  console.log(`  -> ${report.after.draws} draws, ${report.after.tris} tris, ${(report.bytes / 1e6).toFixed(1)} MB. Eixos ${report.align}, ${(report.match * 100).toFixed(0)}% encostado na colisão, ${(report.area * 100).toFixed(1)}% da área preservada.`);
  if (report.area < 0.97) console.warn('  Aviso: sumiu superfície na decimação. Rode de novo com --tris maior.');
  if (report.after.tris > Number(values.tris) * 1.15) console.warn('  Aviso: a decimação parou antes da meta para não deformar o mapa. Confira a imagem antes de baixar mais.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
