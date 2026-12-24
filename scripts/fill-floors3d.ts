/**
 * Tapa o piso que falta nos mapas. A malha de origem deixa vão onde o jogo tinha grade, vidro, água ou uma peça que
 * se perdeu na redução, e por ali aparecia o terreno do horizonte: capim dentro do bomb B da Nuke.
 *
 * O piso cresce a partir de onde se anda, no mesmo plano (e por isso com o mesmo material), só sobre o vazio, e para na
 * parede. Só enche vão fechado ou com teto: beira de mapa a céu aberto fica para o terreno, que ali veste o mesmo piso.
 * O <mapa>_shape.bin ganha no fim um uint32: o primeiro triângulo de remendo.
 * Também refaz o terreno do <mapa>_light.bin: o vazio copia o piso conhecido mais próximo. Com a média, o chão de um
 * andar subia em morro para dentro do outro.
 *
 * Rode depois de refine-maps3d.ts, open-nuke.ts e bake-maps3d.ts: node scripts/fill-floors3d.ts [de_train ...]
 * Pode rodar de novo: sem vão, não muda nada.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import { MeshRay } from '../src/v3/engine/render3d/meshRay.ts';
import { LOOSE, parseLightData, parseMapShape, sampleLight } from '../src/v3/engine/render3d/navPaths.ts';
import type { MapNavData } from '../src/v3/engine/render3d/navPaths.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
/** Tudo em metros. */
const CELL = 0.16;
/** Desnível que ainda é o mesmo piso, e degrau que se sobe andando. */
const LEVEL = 0.35;
const STEP = 0.5;
/** Até onde o piso conhecido conta como lugar de andar, a partir dos corredores. */
const NEAR_LANE = 12;
/** Vão que cresce mais que isto sem achar parede é beira de mapa. */
const REACH = 9;
/** Na beira, o que tem teto só enche até aqui: mais longe é miolo de prédio, que ninguém vê. Sala escura enche toda. */
const COVERED_REACH = 3.5;
const DARK = 0.06;
/** Tampo de caixa e degrau não puxam piso: só plano maior que isto, em m². */
const FLOOR_AREA = 10;
/** Peça solta a mais que isto abaixo do piso, onde ninguém anda, não conta como fundo: o terreno já a esconde. */
const DEEP = 1.5;
/** Céu visível abaixo disto conta como interior. */
const INDOOR = 0.3;
/** Rampa maior que isto (tangente) só se estende um pouco. */
const TILTED = 0.06;
const TILTED_REACH = 0.8;
/** Afundamento do remendo: onde ele passa por baixo do piso de verdade, o de verdade ganha. */
const SINK = 0.012;
/** Mancha menor que isto, em m², não vale os triângulos. */
const SPECK = 0.12;

interface Surface { y: number; tri: number }
interface Fill { i: number; k: number; plane: number; y: number; far: number; from: [number, number]; stop: boolean }

const buffer = (file: string) => {
  const b = readFileSync(`${DIR}${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const bytes = (view: ArrayBufferView) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);

function fill(mapId: MapId): void {
  const text = readFileSync(`${DIR}${mapId}_meta.json`, 'utf8');
  const meta = JSON.parse(text) as MapMeta;
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
  const nav = JSON.parse(readFileSync(`${DIR}${mapId}_nav.json`, 'utf8')) as MapNavData;
  const raw = buffer(`${mapId}.bin`);
  const [nv, nt] = new Uint32Array(raw, 0, 2);
  const pos = new Float32Array(raw, 8, nv * 3);
  const uv = new Float32Array(raw, 8 + nv * 12, nv * 2);
  const idx = new Uint32Array(raw, 8 + nv * 20, nt * 3);
  const shape = parseMapShape(buffer(`${mapId}_shape.bin`));
  // Remendar o remendo empilharia piso sobre piso: volte ao arquivo original antes (git checkout).
  if (shape.filled < shape.of.length) return console.log(`${mapId}: já tem os pisos remendados, nada a fazer`);
  const lightRaw = buffer(`${mapId}_light.bin`);
  const light = parseLightData(lightRaw);
  const loose = new Float32Array(nt * 9);
  for (let i = 0; i < nt * 3; i++) for (let a = 0; a < 3; a++) loose[i * 3 + a] = pos[idx[i] * 3 + a];
  const ray = new MeshRay(loose);

  // ── Colunas: tudo o que não é parede, por célula do chão ──
  const cell = CELL * metre;
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < loose.length; i += 3) {
    x0 = Math.min(x0, loose[i]); x1 = Math.max(x1, loose[i]);
    z0 = Math.min(z0, loose[i + 2]); z1 = Math.max(z1, loose[i + 2]);
  }
  const nx = Math.ceil((x1 - x0) / cell) + 1;
  const nz = Math.ceil((z1 - z0) / cell) + 1;
  const columns: (Surface[] | undefined)[] = new Array(nx * nz);
  /** Plano de cada triângulo deitado: y = a + b x + c z. */
  const flat = new Map<number, [number, number, number]>();
  for (let t = 0; t < nt; t++) {
    const p = loose.subarray(t * 9, t * 9 + 9);
    const [ux, uy, uz, vx, vy, vz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2], p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const size = Math.hypot(...n);
    if (!size || Math.abs(n[1]) / size < 0.25) continue;
    const [b, c] = [-n[0] / n[1], -n[2] / n[1]];
    const a = p[1] - b * p[0] - c * p[2];
    if (Math.abs(n[1]) / size > 0.7) flat.set(t, [a, b, c]);
    const at = (v: number, o: number) => Math.round((v - o) / cell);
    for (let k = at(Math.min(p[2], p[5], p[8]), z0); k <= at(Math.max(p[2], p[5], p[8]), z0); k++) {
      for (let i = at(Math.min(p[0], p[3], p[6]), x0); i <= at(Math.max(p[0], p[3], p[6]), x0); i++) {
        const [x, z] = [x0 + i * cell, z0 + k * cell];
        const s = [0, 3, 6].map((v) => {
          const w = (v + 3) % 9;
          return (p[w] - p[v]) * (z - p[v + 2]) - (p[w + 2] - p[v + 2]) * (x - p[v]);
        });
        if (!(s.every((v) => v >= -1e-7) || s.every((v) => v <= 1e-7))) continue;
        (columns[i + nx * k] ??= []).push({ y: a + b * x + c * z, tri: t });
      }
    }
  }
  const inside = (i: number, k: number) => i >= 0 && k >= 0 && i < nx && k < nz;
  /** O piso desta coluna na altura pedida: só face deitada. */
  const floorAt = (i: number, k: number, y: number, slack: number): Surface | null => {
    let best: Surface | null = null;
    for (const s of columns[i + nx * k] ?? []) if (flat.has(s.tri) && Math.abs(s.y - y) < slack && (!best || Math.abs(s.y - y) < Math.abs(best.y - y))) best = s;
    return best;
  };
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // ── Onde se anda: do corredor para fora, degrau a degrau ──
  const walked = new Map<string, { i: number; k: number; s: Surface; far: number }>();
  let queue: { i: number; k: number; s: Surface; far: number }[] = [];
  const visit = (i: number, k: number, y: number, far: number) => {
    if (!inside(i, k)) return;
    const s = floorAt(i, k, y, STEP * metre);
    if (!s) return;
    const key = `${i},${k},${Math.round(s.y / (LEVEL * metre))}`;
    if (walked.has(key)) return;
    const node = { i, k, s, far };
    walked.set(key, node);
    queue.push(node);
  };
  /** Altura dos corredores por coluna, com a folga do corpo: remendo nenhum fica na altura de quem passa. */
  const passing = new Map<number, number[]>();
  const body = Math.ceil(0.45 / CELL);
  for (const lane of Object.values(nav.lanes)) {
    for (let n = 1; n < lane.length; n++) {
      const [a, b] = [lane[n - 1], lane[n]];
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / cell);
      for (let q = 0; q <= steps; q++) {
        const [x, y, z] = [0, 1, 2].map((v) => a[v] + ((b[v] - a[v]) * q) / (steps || 1));
        const [i, k] = [Math.round((x - x0) / cell), Math.round((z - z0) / cell)];
        visit(i, k, y, 0);
        for (let dk = -body; dk <= body; dk++) for (let di = -body; di <= body; di++) {
          const at = i + di + nx * (k + dk);
          if (!passing.has(at)) passing.set(at, []);
          passing.get(at)!.push(y);
        }
      }
    }
  }
  while (queue.length) {
    const now = queue;
    queue = [];
    for (const { i, k, s, far } of now) if (far < NEAR_LANE) for (const [di, dk] of SIDES) visit(i + di, k + dk, s.y, far + CELL);
  }

  // ── O vazio ao lado do piso ──
  const LAYER = 1 * metre;
  const keyOf = (i: number, k: number, y: number) => `${i},${k},${Math.round(y / LAYER)}`;
  const fills = new Map<string, Fill>();
  const trodden = new Map<number, number>();
  for (const { i, k, s } of walked.values()) trodden.set(i + nx * k, Math.min(trodden.get(i + nx * k) ?? Infinity, s.y));
  const empty = (i: number, k: number, y: number) => !(passing.get(i + nx * k) ?? []).some((p) => p < y - 0.12 * metre && p > y - 2 * metre) && !((trodden.get(i + nx * k) ?? Infinity) < y)
    && !(columns[i + nx * k] ?? []).some((s) => s.y < y + LEVEL * metre && s.y > y - DEEP * metre);
  const wall = (ax: number, az: number, bx: number, bz: number, y: number) => {
    const hit = (h: number) => ray.hit({ x: ax, y: y + h * metre, z: az }, { x: bx, y: y + h * metre, z: bz }) !== null;
    return hit(0.12) || hit(0.5);
  };
  let edge: Fill[] = [];
  const spread = (from: { i: number; k: number; y: number; origin: [number, number]; plane: number; level: [number, number, number] }) => {
    const reach = Math.hypot(from.level[1], from.level[2]) > TILTED ? TILTED_REACH : REACH;
    for (const [di, dk] of SIDES) {
      const [i, k] = [from.i + di, from.k + dk];
      if (!inside(i, k)) continue;
      const [x, z] = [x0 + i * cell, z0 + k * cell];
      const y = from.level[0] + from.level[1] * x + from.level[2] * z;
      const far = Math.hypot(i - from.origin[0], k - from.origin[1]) * CELL;
      const key = keyOf(i, k, y);
      if (far > reach || fills.has(key) || !empty(i, k, y)) continue;
      // A célula encostada na parede entra, para não sobrar fresta, mas dali não se passa.
      const next: Fill = { i, k, plane: from.plane, y, far, from: from.origin, stop: wall(x - di * cell, z - dk * cell, x, z, y) };
      fills.set(key, next);
      edge.push(next);
    }
  };
  // O nível de cada plano sai da folha inteira. Do primeiro triângulo não serve: um torto levava o remendo para o céu.
  const sums = new Map<number, [number, number]>();
  for (let t = 0; t < nt; t++) {
    const plane = shape.of[t];
    if (plane === LOOSE || Math.abs(shape.table[plane * 4 + 1]) < 0.7) continue;
    const p = loose.subarray(t * 9, t * 9 + 9);
    const [ux, uy, uz, vx, vy, vz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2], p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const size = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const [nxp, nyp, nzp] = shape.table.subarray(plane * 4, plane * 4 + 3);
    const sum = sums.get(plane) ?? [0, 0];
    sum[0] += (size * (p[1] + p[4] + p[7] + ((p[0] + p[3] + p[6]) * nxp + (p[2] + p[5] + p[8]) * nzp) / nyp)) / 3;
    sum[1] += size;
    sums.set(plane, sum);
  }
  const levels = new Map([...sums].map(([plane, [sum, size]]): [number, [number, number, number]] =>
    [plane, [sum / size, -shape.table[plane * 4] / shape.table[plane * 4 + 1], -shape.table[plane * 4 + 2] / shape.table[plane * 4 + 1]]]));
  for (const { i, k, s } of walked.values()) {
    const plane = shape.of[s.tri];
    const level = levels.get(plane);
    if (!level || shape.table[plane * 4 + 3] < FLOOR_AREA * metre ** 2) continue;
    const y = level[0] + level[1] * (x0 + i * cell) + level[2] * (z0 + k * cell);
    if (Math.abs(y - s.y) < 0.12 * metre) spread({ i, k, y, origin: [i, k], plane, level });
  }
  while (edge.length) {
    const now = edge.sort((a, b) => a.far - b.far);
    edge = [];
    for (const f of now) if (!f.stop) spread({ i: f.i, k: f.k, y: f.y, origin: f.from, plane: f.plane, level: levels.get(f.plane)! });
  }

  // ── Vão fechado enche; na beira de mapa, só o que tem teto ──
  const kept = new Set<string>();
  const seen = new Set<string>();
  let [closed, covered] = [0, 0];
  const skyAt = (i: number, k: number, y: number) => sampleLight(light, x0 + i * cell, y + 0.9 * metre, z0 + k * cell)[0];
  const roofed = (f: Fill) => {
    const [x, z, sky] = [x0 + f.i * cell, z0 + f.k * cell, skyAt(f.i, f.k, f.y)];
    if (sky >= INDOOR || (f.far > COVERED_REACH && sky >= DARK)) return false;
    return ray.hit({ x, y: f.y + 0.3 * metre, z }, { x, y: f.y + 9 * metre, z }) !== null;
  };
  const around = (f: Fill, allow: (key: string) => boolean) => SIDES.map(([di, dk]) => keyOf(f.i + di, f.k + dk, f.y)).filter((key) => fills.has(key) && allow(key));
  const flood = (start: string, allow: (key: string) => boolean, done: Set<string>) => {
    const group = [start];
    done.add(start);
    for (let n = 0; n < group.length; n++) for (const key of around(fills.get(group[n])!, (q) => !done.has(q) && allow(q))) {
      done.add(key);
      group.push(key);
    }
    return group;
  };
  for (const key of fills.keys()) {
    if (seen.has(key)) continue;
    const group = flood(key, () => true, seen);
    const open = group.some((q) => fills.get(q)!.far > REACH - 2 * CELL || [0, nx - 1].includes(fills.get(q)!.i) || [0, nz - 1].includes(fills.get(q)!.k));
    for (const q of group) if (!open || roofed(fills.get(q)!)) { kept.add(q); if (open) covered++; else closed++; }
  }
  const tidy = new Set<string>();
  for (const key of [...kept]) {
    if (tidy.has(key)) continue;
    const group = flood(key, (q) => kept.has(q), tidy);
    if (group.length * CELL ** 2 < SPECK) {
      group.forEach((q) => kept.delete(q));
      continue;
    }
    // Um vão, um piso: dois remendos em alturas quase iguais deixavam um degrau aberto entre eles.
    const votes = new Map<number, number>();
    for (const q of group) {
      const { plane } = fills.get(q)!;
      const [, b, c] = levels.get(plane)!;
      votes.set(plane, (votes.get(plane) ?? 0) + (Math.hypot(b, c) > TILTED ? 0.05 : 1));
    }
    const plane = [...votes].sort((p, q) => q[1] - p[1])[0][0];
    const [a, b, c] = levels.get(plane)!;
    for (const q of group) {
      const f = fills.get(q)!;
      const y = a + b * (x0 + f.i * cell) + c * (z0 + f.k * cell);
      if (Math.abs(y - f.y) < STEP * metre) Object.assign(f, { plane, y });
    }
  }

  // ── Malha: retângulos por plano, com uma célula de sobra por baixo do piso vizinho ──
  const grids = new Map<string, Set<number>>();
  for (const key of kept) {
    const f = fills.get(key)!;
    const id = `${f.plane}`;
    let set = grids.get(id);
    if (!set) grids.set(id, set = new Set());
    set.add(f.i + nx * f.k);
    for (const [di, dk] of SIDES) if (inside(f.i + di, f.k + dk) && floorAt(f.i + di, f.k + dk, f.y, LEVEL * metre)) set.add(f.i + di + nx * (f.k + dk));
  }
  const quads: { plane: number; points: [number, number, number][] }[] = [];
  for (const [id, set] of grids) {
    const plane = Number(id);
    const [a, b, c] = levels.get(plane)!;
    const left = new Set(set);
    for (const start of [...set].sort((p, q) => p - q)) {
      if (!left.has(start)) continue;
      const [i, k] = [start % nx, Math.floor(start / nx)];
      let w = 1;
      while (i + w < nx && left.has(start + w)) w++;
      let h = 1;
      const full = (row: number) => { for (let q = 0; q < w; q++) if (!left.has(start + q + nx * row)) return false; return true; };
      while (k + h < nz && full(h)) h++;
      for (let q = 0; q < h; q++) for (let r = 0; r < w; r++) left.delete(start + r + nx * q);
      const [xa, xb, za, zb] = [x0 + (i - 0.5) * cell, x0 + (i + w - 0.5) * cell, z0 + (k - 0.5) * cell, z0 + (k + h - 0.5) * cell];
      const point = (x: number, z: number): [number, number, number] => [x, a + b * x + c * z - SINK * metre, z];
      const up = [point(xa, za), point(xa, zb), point(xb, zb), point(xb, za)];
      quads.push({ plane, points: shape.table[plane * 4 + 1] >= 0 ? up : up.reverse() });
    }
  }
  const area = kept.size * CELL ** 2;
  console.log(`${mapId}: ${area.toFixed(0)} m² (${(closed * CELL ** 2).toFixed(0)} em vão fechado, ${(covered * CELL ** 2).toFixed(0)} sob teto), ${quads.length * 2} triângulos (+${((quads.length * 200) / nt).toFixed(1)}%)`);

  if (quads.length) {
    const corners = quads.flatMap((q) => q.points);
    writeFileSync(`${DIR}${mapId}.bin`, Buffer.concat([
      bytes(Uint32Array.of(nv + corners.length, nt + quads.length * 2)), bytes(pos), bytes(Float32Array.from(corners.flat())),
      bytes(uv), bytes(Float32Array.from(corners.flatMap(([x, , z]) => [0.5 + x / 100, 0.5 - z / 100]))),
      bytes(idx), bytes(Uint32Array.from(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => nv + i * 4 + k)))),
    ]));
    const faces = Uint16Array.from([...shape.of, ...quads.flatMap((q) => [q.plane, q.plane])]);
    writeFileSync(`${DIR}${mapId}_shape.bin`, Buffer.concat([
      bytes(Uint32Array.of(shape.table.length / 4, faces.length)), bytes(shape.table), bytes(faces),
      Buffer.alloc(faces.length % 2 ? 2 : 0), bytes(Uint32Array.of(shape.filled)),
    ]));
    writeFileSync(`${DIR}${mapId}_meta.json`, text.replace(/"vertices": \d+/, `"vertices": ${nv + corners.length}`).replace(/"triangles": \d+/, `"triangles": ${nt + quads.length * 2}`));
  }

  // ── Terreno: o piso mais baixo de cada quadra; onde não há nenhum, o do vizinho mais próximo. Embaixo de um pátio a céu
  // aberto conta o pátio: seguindo o túnel lá de baixo, o terreno abria uma vala na beira dele ──
  const n = light.terrainN;
  const [sx, sz] = [(light.size[0] * light.cell[0]) / n, (light.size[2] * light.cell[2]) / n];
  const terrain = new Float32Array(n * n).fill(Infinity);
  const yard = new Float32Array(n * n).fill(Infinity);
  const lower = (i: number, k: number, y: number) => {
    const [a, b] = [Math.floor((x0 + i * cell - light.min[0]) / sx), Math.floor((z0 + k * cell - light.min[2]) / sz)];
    if (a < 0 || b < 0 || a >= n || b >= n) return;
    const at = a + n * b;
    terrain[at] = Math.min(terrain[at], y);
    if (skyAt(i, k, y) > INDOOR) yard[at] = Math.min(yard[at], y);
  };
  for (const { i, k, s } of walked.values()) lower(i, k, s.y);
  for (const key of kept) { const f = fills.get(key)!; lower(f.i, f.k, f.y); }
  for (let q = 0; q < n * n; q++) if (yard[q] < Infinity) terrain[q] = yard[q];
  let ring = [...terrain.keys()].filter((q) => terrain[q] < Infinity);
  const known = new Set(ring);
  while (ring.length) {
    const found = new Map<number, number>();
    for (const q of ring) for (const [di, dk] of SIDES) {
      const [a, b] = [(q % n) + di, Math.floor(q / n) + dk];
      const at = a + n * b;
      if (a >= 0 && b >= 0 && a < n && b < n && terrain[at] === Infinity) found.set(at, Math.min(found.get(at) ?? Infinity, terrain[q]));
    }
    for (const [at, y] of found) terrain[at] = y;
    ring = [...found.keys()];
  }
  // Degrau entre dois vizinhos copiados vira rampa, sem mexer no que é piso de verdade.
  for (let pass = 0; pass < 6; pass++) {
    const before = terrain.slice();
    for (let q = 0; q < n * n; q++) {
      if (known.has(q)) continue;
      const near = SIDES.map(([di, dk]) => [(q % n) + di, Math.floor(q / n) + dk]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => before[a + n * b]);
      terrain[q] = near.reduce((s, y) => s + y, 0) / near.length;
    }
  }
  new Float32Array(lightRaw, 40, n * n).set(terrain);
  writeFileSync(`${DIR}${mapId}_light.bin`, Buffer.from(lightRaw));
}

const wanted = process.argv.slice(2) as MapId[];
for (const id of wanted.length ? wanted : MAP_IDS) fill(id);
