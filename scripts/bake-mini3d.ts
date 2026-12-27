/**
 * Maquete de cada mapa para o veto: a mesma malha da partida, só com o que se vê de cima, mais um mapa de alturas.
 * O shader da maquete tira sombra e contraste dessas alturas.
 *
 *   <mapa>_mini.bin   malha de miniFormat.ts em gzip
 *   <mapa>_mini.webp  vermelho = altura, verde = oclusão, azul = altura a partir da qual o sol alcança
 *   mini.json         altura total e os dois bombs de cada mapa, na escala da maquete
 *
 * Rode com: node scripts/bake-mini3d.ts [mapa]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import type { MiniFrame } from '../src/v3/engine/render3d/miniFormat.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';
import { MAP_UNIT_POSITIONS } from '../src/v3/data/maps.ts';
import { MAP_DRESS, dressMesh, skinNames } from '../src/v3/engine/render3d/mapSkins.ts';
import { LOOSE, parseLightData } from '../src/v3/engine/render3d/navPaths.ts';
import { MINI, miniSun, packMini } from '../src/v3/engine/render3d/miniFormat.ts';
import { readShape } from './shapeFile.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
const ids = (process.argv[2] ? [process.argv[2]] : Object.keys(MAP_DRESS)) as MapId[];
const bytes = (name: string): ArrayBuffer => {
  const b = readFileSync(DIR + name);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const hash = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

const frames: Partial<Record<MapId, MiniFrame>> = {};
for (const id of ids) {
  const meta = JSON.parse(readFileSync(`${DIR}${id}_meta.json`, 'utf8')) as MapMeta;
  const raw = bytes(`${id}.bin`);
  const shape = readShape(`${DIR}${id}_shape.bin`);
  const [nv, nt] = new Uint32Array(raw, 0, 2);
  const verts = new Float32Array(raw, 8, nv * 3);
  const index = new Uint32Array(raw, 8 + nv * 20, nt * 3);
  const pos = new Float32Array(nt * 9);
  for (let i = 0; i < index.length; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = verts[index[i] * 3 + k];
  const metre = 0.549;
  const skin = dressMesh(id, pos, shape.of, LOOSE, parseLightData(bytes(`${id}_light.bin`)), JSON.parse(readFileSync(`${DIR}${id}_nav.json`, 'utf8')), metre, shape.filled);
  const N = MINI.texture;
  const step = 8;
  const G = N / step;
  /** Alturas: rasteriza os triângulos de cima para baixo. */
  const raster = ({ cx, cz, half }: MiniFrame): Float32Array => {
    const top = new Float32Array(N * N).fill(-1e9);
    const px = (x: number) => ((x - cx) / half * 0.5 + 0.5) * N;
    const pz = (z: number) => ((z - cz) / half * 0.5 + 0.5) * N;
    for (let t = 0; t < nt; t++) {
      const [ax, ay, az, bx, by, bz, dx, dy, dz] = pos.subarray(t * 9, t * 9 + 9);
      const [x0, y0, x1, y1, x2, y2] = [px(ax), pz(az), px(bx), pz(bz), px(dx), pz(dz)];
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-6) continue;
      for (let j = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)); j <= Math.min(N - 1, Math.floor(Math.max(y0, y1, y2) - 0.5)); j++) {
        for (let i = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)); i <= Math.min(N - 1, Math.floor(Math.max(x0, x1, x2) - 0.5)); i++) {
          const [qx, qy] = [i + 0.5, j + 0.5];
          const u = ((qx - x0) * (y2 - y0) - (x2 - x0) * (qy - y0)) / area;
          const v = ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0)) / area;
          if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
          const h = ay + u * (by - ay) + v * (dy - ay);
          if (h > top[i + j * N]) top[i + j * N] = h;
        }
      }
    }
    return top;
  };
  /** Células com mapa, só da ilha principal: peça solta longe do mapa fica de fora. */
  const island = (top: Float32Array): Uint8Array => {
    const mark = new Uint8Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      let n = 0;
      for (let b = 0; b < step; b += 2) for (let a = 0; a < step; a += 2) if (top[i * step + a + (j * step + b) * N] > -1e8) n++;
      mark[i + j * G] = n >= 4 ? 1 : 0;
    }
    let best: number[] = [];
    for (let c = 0; c < G * G; c++) {
      if (mark[c] !== 1) continue;
      const group = [c];
      mark[c] = 2;
      for (let k = 0; k < group.length; k++) {
        const [i, j] = [group[k] % G, Math.floor(group[k] / G)];
        for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
          if (a < 0 || b < 0 || a >= G || b >= G || mark[a + b * G] !== 1) continue;
          mark[a + b * G] = 2;
          group.push(a + b * G);
        }
      }
      if (group.length > best.length) best = group;
    }
    mark.fill(0);
    for (const c of best) mark[c] = 1;
    return mark;
  };
  // Primeira passada acha a ilha; o quadro final é o menor círculo em volta dela.
  const { min, max } = meta.bounds;
  const wide: MiniFrame = { cx: (min[0] + max[0]) / 2, cz: (min[2] + max[2]) / 2, half: Math.max(max[0] - min[0], max[2] - min[2]) / 2 * 1.02, floor: min[1], tall: max[1] - min[1] };
  const first = island(raster(wide));
  const cells: [number, number][] = [];
  first.forEach((on, c) => { if (on) cells.push([((c % G + 0.5) / G * 2 - 1) * wide.half + wide.cx, ((Math.floor(c / G) + 0.5) / G * 2 - 1) * wide.half + wide.cz]); });
  let [cx, cz] = [wide.cx, wide.cz];
  for (let k = 1; k < 4000; k++) {
    const [fx, fz] = cells.reduce((a, b) => (Math.hypot(a[0] - cx, a[1] - cz) > Math.hypot(b[0] - cx, b[1] - cz) ? a : b));
    cx += (fx - cx) / (k + 1);
    cz += (fz - cz) / (k + 1);
  }
  const half = Math.max(...cells.map(([x, z]) => Math.hypot(x - cx, z - cz))) * 1.03;
  const { floor, tall } = wide;
  frames[id] = { cx, cz, half, floor, tall };
  const top = raster(frames[id]);
  const land = island(top);
  const px = (x: number) => ((x - cx) / half * 0.5 + 0.5) * N;
  const pz = (z: number) => ((z - cz) / half * 0.5 + 0.5) * N;
  const landAt = (x: number, z: number) => {
    const [i, j] = [Math.floor(px(x) / step), Math.floor(pz(z) / step)];
    return i >= 0 && j >= 0 && i < G && j < G && land[i + j * G] === 1;
  };
  for (let o = 0; o < N * N; o++) if (!land[Math.floor((o % N) / step) + Math.floor(Math.floor(o / N) / step) * G]) top[o] = -1e9;
  const solid = top.map((h) => (h < -1e8 ? 0 : 1));
  const heightAt = (x: number, z: number) => {
    const [i, j] = [Math.floor(px(x)), Math.floor(pz(z))];
    return i < 0 || j < 0 || i >= N || j >= N ? -1e9 : top[i + j * N];
  };

  // Fica só o triângulo que alguma direção de cima alcança: interior e forro não aparecem na maquete.
  const rays: [number, number, number][] = [[0, 1, 0]];
  for (const up of [0.4, 0.75, 1.4]) for (let a = 0; a < 12; a++) rays.push([Math.cos(a * Math.PI / 6 + up), up, Math.sin(a * Math.PI / 6 + up)]);
  const sees = (x: number, y: number, z: number) => rays.some(([dx, dy, dz]) => {
    for (let s = 0.35; s < 26; s *= 1.28) if (heightAt(x + dx * s, z + dz * s) > y + dy * s + 0.12) return false;
    return true;
  });
  const dress = MAP_DRESS[id];
  const colors = skinNames(dress).map((n) => dress.skins[n].color);
  const keep: number[] = [];
  const color: number[] = [];
  const chunk: number[] = [];
  const seen: { t: number; area: number }[] = [];
  for (let t = 0; t < nt; t++) {
    const p = pos.subarray(t * 9, t * 9 + 9);
    const [ux, uy, uz, vx, vy, vz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2], p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    if (area < 0.012) continue;
    const m = [(p[0] + p[3] + p[6]) / 3, (p[1] + p[4] + p[7]) / 3, (p[2] + p[5] + p[8]) / 3];
    const spots = [m, [p[0], p[1], p[2]], [p[3], p[4], p[5]], [p[6], p[7], p[8]]].map((q) => q.map((v, k) => v + (m[k] - v) * 0.08));
    if (landAt(m[0], m[2]) && spots.some(([x, y, z]) => sees(x, y, z))) seen.push({ t, area });
  }
  // Peça miúda some na distância da maquete: fica o que tem mais área, até o teto.
  for (const { t } of seen.sort((a, b) => b.area - a.area).slice(0, MINI.triangles).sort((a, b) => a.t - b.t)) {
    const p = pos.subarray(t * 9, t * 9 + 9);
    const m = [(p[0] + p[3] + p[6]) / 3, (p[1] + p[4] + p[7]) / 3, (p[2] + p[5] + p[8]) / 3];
    const c = colors[skin[t * 6]] ?? 0x999999;
    const plane = shape.of[t] === LOOSE ? t : shape.of[t];
    const tone = 0.93 + hash(plane, 3, 7) * 0.14;
    // O pedaço que cai junto: um bloco do espaço com a borda quebrada.
    const lump = Math.floor(hash(Math.floor(m[0] / 3.4), Math.floor(m[1] / 3.4), Math.floor(m[2] / 3.4)) * 255);
    for (let v = 0; v < 3; v++) {
      keep.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
      color.push(Math.min(255, (c >> 16) * tone), Math.min(255, ((c >> 8) & 255) * tone), Math.min(255, (c & 255) * tone), 0);
      chunk.push(lump);
    }
  }

  // Base da maquete: a borda do mapa desce até uma altura só, como uma fatia de terreno.
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < G && j < G && land[i + j * G] === 1;
  const wx = (i: number) => (i / G * 2 - 1) * half + cx;
  const wz = (j: number) => (j / G * 2 - 1) * half + cz;
  const low = (i: number, j: number) => {
    let h = 1e9;
    for (let b = -step; b < step; b++) for (let a = -step; a < step; a++) {
      const [x, y] = [i * step + a, j * step + b];
      if (x >= 0 && y >= 0 && x < N && y < N && solid[x + y * N]) h = Math.min(h, top[x + y * N]);
    }
    return h > 1e8 ? floor : h;
  };
  const base = floor - MINI.base;
  const quad = (x0: number, z0: number, x1: number, z1: number, ya: number, yb: number) => {
    const q = [[x0, ya, z0], [x1, yb, z1], [x1, base, z1], [x0, ya, z0], [x1, base, z1], [x0, base, z0]];
    const lump = Math.floor(hash(Math.floor(x0 / 3.4), 0, Math.floor(z0 / 3.4)) * 255);
    for (const [x, y, z] of q) { keep.push(x, y, z); color.push(58, 60, 66, 255); chunk.push(lump); }
  };
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    if (!inside(i, j)) continue;
    if (!inside(i - 1, j)) quad(wx(i), wz(j), wx(i), wz(j + 1), low(i, j), low(i, j + 1));
    if (!inside(i + 1, j)) quad(wx(i + 1), wz(j), wx(i + 1), wz(j + 1), low(i + 1, j), low(i + 1, j + 1));
    if (!inside(i, j - 1)) quad(wx(i), wz(j), wx(i + 1), wz(j), low(i, j), low(i + 1, j));
    if (!inside(i, j + 1)) quad(wx(i), wz(j + 1), wx(i + 1), wz(j + 1), low(i, j + 1), low(i + 1, j + 1));
  }

  // Canto repetido vira um vértice só; a cor e o pedaço entram na conta para a quina não borrar.
  const known = new Map<string, number>();
  const at: number[] = [];
  const tone: number[] = [];
  const lumps: number[] = [];
  const order: number[] = [];
  for (let i = 0; i < keep.length / 3; i++) {
    const q = [(keep[i * 3] - cx) / half, (keep[i * 3 + 1] - floor) / half, (keep[i * 3 + 2] - cz) / half].map((v) => Math.round(v * MINI.grid));
    const c = color.slice(i * 4, i * 4 + 4).map(Math.floor);
    const key = [...q, ...c, chunk[i]].join();
    let to = known.get(key);
    if (to === undefined) {
      to = lumps.length;
      known.set(key, to);
      at.push(...q);
      tone.push(...c);
      lumps.push(chunk[i]);
    }
    order.push(to);
  }
  const tris: number[] = [];
  for (let i = 0; i < order.length; i += 3) {
    const [a, b, c] = order.slice(i, i + 3);
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  const out = gzipSync(packMini({ at: Int16Array.from(at), tone: Uint8Array.from(tone), lump: Uint8Array.from(lumps), index: Uint32Array.from(tris) }), { level: 9 });
  writeFileSync(`${DIR}${id}_mini.bin`, out);

  // Oclusão: quanto do céu cada ponto do topo vê, andando nas alturas em 16 direções.
  const rgb = Buffer.alloc(N * N * 3);
  const unit = half * 2 / N;
  const [sx, sy, sz] = miniSun(id);
  const flat = Math.hypot(sx, sz);
  const byte = (h: number) => Math.max(0, Math.min(255, Math.round((h - floor) / tall * 255)));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = i + j * N;
    const h = solid[o] ? top[o] : floor;
    let open = 0;
    for (let a = 0; a < 16; a++) {
      const [dx, dy] = [Math.cos(a * Math.PI / 8 + (i * 7 + j * 13) % 5 * 0.07), Math.sin(a * Math.PI / 8 + (i * 7 + j * 13) % 5 * 0.07)];
      let slope = 0;
      for (let s = 1.5; s < 46; s *= 1.45) {
        const [x, y] = [Math.round(i + dx * s), Math.round(j + dy * s)];
        if (x < 0 || y < 0 || x >= N || y >= N || !solid[x + y * N]) continue;
        slope = Math.max(slope, (top[x + y * N] - h) / (s * unit));
      }
      open += 1 - slope / Math.hypot(1, slope);
    }
    // Altura da sombra: o ponto mais alto que ainda fica atrás de alguma coisa, olhando para o sol.
    let dark = floor;
    for (let s = 1.6; s * unit * sy / flat < tall; s += 0.7) {
      const [x, y] = [Math.floor(i + 0.5 + sx / flat * s), Math.floor(j + 0.5 + sz / flat * s)];
      if (x < 0 || y < 0 || x >= N || y >= N) break;
      if (solid[x + y * N]) dark = Math.max(dark, top[x + y * N] - s * unit * sy / flat);
    }
    rgb[o * 3] = byte(h);
    rgb[o * 3 + 1] = Math.round(open / 16 * 255);
    rgb[o * 3 + 2] = byte(dark);
  }
  await sharp(rgb, { raw: { width: N, height: N, channels: 3 } }).webp({ nearLossless: true, quality: 40, effort: 6 }).toFile(`${DIR}${id}_mini.webp`);
  console.log(id, 'triângulos', nt, '→', tris.length / 3, 'vértices', lumps.length, 'bin', Math.round(out.length / 1024), 'KB');
}

const file = `${DIR}mini.json`;
const index = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> : {};
for (const [id, frame] of Object.entries(frames) as [MapId, MiniFrame][]) {
  const { cx, cz, half, floor, tall } = frame;
  const meta = JSON.parse(readFileSync(`${DIR}${id}_meta.json`, 'utf8')) as MapMeta;
  const at = (name: string) => {
    const { x, y, z } = meta.landmarks[name];
    return [(x - cx) / half, (y - floor) / half, (z - cz) / half].map((v) => +v.toFixed(4));
  };
  index[id] = { tall: +(tall / half).toFixed(4), a: at(MAP_UNIT_POSITIONS[id].siteA), b: at(MAP_UNIT_POSITIONS[id].siteB) };
}
writeFileSync(file, `${JSON.stringify(index)}\n`);
