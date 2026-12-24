/**
 * Mundo da engine: por onde se anda, a que altura, a quantos centímetros da parede e de onde se enxerga o quê.
 * Rode com: node scripts/bake-engine.ts de_dust2 [...]
 * Só os pontos de guarda, sem refazer grade e visão: node scripts/bake-engine.ts --spots de_dust2 [...]
 * Os dois apagam o que veio das demos: rode scripts/bake-pro.ts em seguida.
 *
 * Lê <mapa>.bin (malha de colisão), <mapa>_meta.json e <mapa>_nav.json. Escreve <mapa>_engine.bin (engine/cs/worldFormat.ts), em gzip.
 * A malha é voxelizada a 10 cm; a grade final tem 20 cm e guarda altura exata do piso e folga até a parede.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Ground } from '../src/v3/engine/cs/ground.ts';
import { RayTree } from '../src/v3/engine/cs/rays.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { packWorld, trianglesOf, unpackWorld, VIS_CELLS } from '../src/v3/engine/cs/worldFormat.ts';
import type { WorldData } from '../src/v3/engine/cs/worldFormat.ts';
import { FloorSurface } from '../src/v3/engine/render3d/solids.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
const FINE_M = 0.1;
/** Cada célula da grade tem dois voxels de lado. */
const STEP = 2;
/** Meia largura do casco passando de lado; o casco cheio é conferido em jogo pela folga. */
const SLIM_M = 0.3;
const STEP_UP_M = 0.47;
const FOOT_M = 0.55;
const CROUCH_M = 1.4;
const STAND_M = 1.83;
/** Pulo agachado do CS: 1,6 m. */
const JUMP_M = 1.6;
const DROP_M = 5.6;
const EYE_M = 1.62;
const CLEAR_MAX_M = 2.5;
/** Callouts em que o nó do nav antigo cai em outro andar ou fora do volume: vale o centro do volume. */
const BY_VOLUME = /^de_dust2\/|^de_nuke\/HutRoof$/;

type V3 = [number, number, number];

function loadMesh(mapId: MapId) {
  const meta = JSON.parse(readFileSync(`${DIR}${mapId}_meta.json`, 'utf8')) as MapMeta;
  const file = readFileSync(`${DIR}${mapId}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return { meta, tris: trianglesOf(buffer), metre: 100 / (meta.radarTransform!.scale * 1024) / 0.0254 };
}

/** Escolhe os pontos de guarda e grava o arquivo. */
function save(mapId: MapId, data: WorldData, tris: Float32Array): number {
  const file = gzipSync(packWorld({ ...data, spots: new Ground(new EngineWorld({ ...data, spots: undefined }, tris), mapId).bakeSpots() }), { level: 9 });
  writeFileSync(`${DIR}${mapId}_engine.bin`, file);
  return file.length / 1024;
}

// ─── Visão entre células, em paralelo ───────────────────────────────────────

/** Olhos de cada célula de visão: até quatro pontos espalhados. */
interface SightJob { mapId: MapId; eyes: Float32Array; first: Uint32Array; from: number; stride: number; bits: SharedArrayBuffer }

function sightWorker({ mapId, eyes, first, from, stride, bits }: SightJob): void {
  const { tris, metre } = loadMesh(mapId);
  const ray = new RayTree(tris);
  const out = new Uint8Array(bits);
  const n = first.length - 1;
  const far = 75 * metre;
  for (let b = from; b < n; b += stride) {
    for (let a = 0; a <= b; a++) {
      let sees = a === b;
      const [a0, a1, b0, b1] = [first[a], first[a + 1], first[b], first[b + 1]];
      if (!sees && Math.hypot(eyes[a0 * 3] - eyes[b0 * 3], eyes[a0 * 3 + 2] - eyes[b0 * 3 + 2]) > far) continue;
      for (let i = a0; i < a1 && !sees; i++) for (let j = b0; j < b1 && !sees; j++) {
        sees = ray.clear(eyes[i * 3], eyes[i * 3 + 1], eyes[i * 3 + 2], eyes[j * 3], eyes[j * 3 + 1], eyes[j * 3 + 2]);
      }
      if (!sees) continue;
      const bit = (b * (b + 1)) / 2 + a;
      Atomics.or(out, bit >> 3, 1 << (bit & 7));
    }
  }
  parentPort!.postMessage('done');
}

async function bake(mapId: MapId): Promise<void> {
  const t0 = performance.now();
  const { meta, tris, metre } = loadMesh(mapId);
  const cell = FINE_M * metre;
  const marks = Object.entries(meta.landmarks);
  const min = meta.bounds.min.map((v) => v - 1) as V3;
  const top = Math.max(...marks.map(([, p]) => p.y)) + 7 * metre;
  const [nx, nz] = [0, 2].map((k) => Math.ceil((meta.bounds.max[k] + 1 - min[k]) / cell / STEP) * STEP);
  const ny = Math.ceil((top - min[1]) / cell);
  const cells = (m: number) => Math.round(m / FINE_M);

  // Bit 1 sólido, bit 2 piso.
  const vox = new Uint8Array(nx * ny * nz);
  const at = (x: number, y: number, z: number) => y + ny * (x + nx * z);
  for (let t = 0; t < tris.length; t += 9) {
    const e1 = [tris[t + 3] - tris[t], tris[t + 4] - tris[t + 1], tris[t + 5] - tris[t + 2]];
    const e2 = [tris[t + 6] - tris[t], tris[t + 7] - tris[t + 1], tris[t + 8] - tris[t + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const area = Math.hypot(n[0], n[1], n[2]);
    if (area < 1e-7) continue;
    const flags = Math.abs(n[1]) / area > 0.68 ? 3 : 1;
    const longest = Math.max(Math.hypot(e1[0], e1[1], e1[2]), Math.hypot(e2[0], e2[1], e2[2]), Math.hypot(e1[0] - e2[0], e1[1] - e2[1], e1[2] - e2[2]));
    const steps = Math.ceil(longest / (cell * 0.45)) || 1;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const [s, r] = [i / steps, j / steps];
        const x = Math.floor((tris[t] + e1[0] * s + e2[0] * r - min[0]) / cell);
        const y = Math.floor((tris[t + 1] + e1[1] * s + e2[1] * r - min[1]) / cell);
        const z = Math.floor((tris[t + 2] + e1[2] * s + e2[2] * r - min[2]) / cell);
        if (y >= 0 && y < ny && x >= 0 && z >= 0 && x < nx && z < nz) vox[at(x, y, z)] |= flags;
      }
    }
  }
  console.log(`${mapId}: ${nx}x${ny}x${nz} voxels em ${((performance.now() - t0) / 1000).toFixed(1)} s`);

  // ── Folga: distância do centro da célula até o sólido mais perto na altura do corpo ──
  const reach = cells(CLEAR_MAX_M);
  const ring: [number, number, number][] = [];
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) {
      // O ponto fica no canto comum dos quatro voxels centrais.
      const d = Math.hypot(Math.max(0, Math.abs(dx + 0.5) - 0.5), Math.max(0, Math.abs(dz + 0.5) - 0.5)) * FINE_M;
      if (d <= CLEAR_MAX_M) ring.push([dx, dz, d]);
    }
  }
  ring.sort((a, b) => a[2] - b[2]);
  const foot = cells(FOOT_M);
  const crouch = cells(CROUCH_M);
  const stand = cells(STAND_M);
  /** Algum sólido entre y+lo e y+hi nesta coluna. */
  const blocked = (x: number, z: number, y: number, lo: number, hi: number) => {
    if (x < 0 || z < 0 || x >= nx || z >= nz) return true;
    const base = at(x, 0, z);
    for (let k = y + lo; k <= y + hi && k < ny; k++) if (vox[base + k] & 1) return true;
    return false;
  };
  const clearance = (x: number, z: number, y: number, limit: number) => {
    for (const [dx, dz, d] of ring) {
      if (d > limit) break;
      if (blocked(x + dx, z + dz, y, foot, crouch)) return d;
    }
    return limit;
  };

  // ── Células candidatas, no canto comum de quatro voxels ──
  const surface = new FloorSurface(tris);
  const [gx, gz] = [nx / STEP, nz / STEP];
  const cx: number[] = [];
  const cz: number[] = [];
  const cy: number[] = [];
  const vy: number[] = [];
  const low: number[] = [];
  const start = new Uint32Array(gx * gz + 1);
  const world = (g: number, k: 0 | 2) => min[k] + (g * STEP + 1) * cell;
  for (let col = 0; col < gx * gz; col++) {
    const [x, z] = [col % gx, Math.floor(col / gx)];
    const [X, Z] = [x * STEP + 1, z * STEP + 1];
    let last = -99;
    for (let y = 0; y < ny - 1; y++) {
      let floor = false;
      for (const [dx, dz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) floor ||= (vox[at(X + dx, y, Z + dz)] & 2) !== 0 && (vox[at(X + dx, y + 1, Z + dz)] & 2) === 0;
      if (!floor || y - last < 3) continue;
      const h = surface.heightAt(world(x, 0), world(z, 2), min[1] + (y - 2) * cell, min[1] + (y + 3) * cell);
      if (h === null) continue;
      const v = Math.floor((h - min[1]) / cell);
      if (clearance(X, Z, v, SLIM_M) < SLIM_M) continue;
      // Um piso logo abaixo na mesma coluna está debaixo deste: ninguém fica em pé ali.
      if (y - last < crouch) for (const list of [cx, cz, cy, vy, low]) list.pop();
      last = y;
      cx.push(x);
      cz.push(z);
      cy.push(h);
      vy.push(v);
      let head = 0;
      for (const [dx, dz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) head = Math.max(head, Number(blocked(X + dx, Z + dz, v, crouch, stand)));
      low.push(head);
    }
    start[col + 1] = cx.length;
  }
  const total = cx.length;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const stepUp = STEP_UP_M * metre;
  const beside = (n: number, dx: number, dz: number, visit: (o: number) => void) => {
    const [x, z] = [cx[n] + dx, cz[n] + dz];
    if (x < 0 || z < 0 || x >= gx || z >= gz) return;
    for (let o = start[x + gx * z]; o < start[x + gx * z + 1]; o++) if (Math.abs(cy[o] - cy[n]) <= stepUp) visit(o);
  };

  // ── Quedas e pulos: da borda, anda reto até haver chão mais baixo com a coluna livre ──
  const links: [number, number, number][] = [];
  for (let n = 0; n < total; n++) {
    for (const [dx, dz] of DIRS) {
      let edge = true;
      beside(n, dx, dz, () => { edge = false; });
      if (!edge) continue;
      for (let k = 1; k <= 6; k++) {
        const [x, z] = [cx[n] + dx * k, cz[n] + dz * k];
        if (x < 1 || z < 1 || x >= gx - 1 || z >= gz - 1) break;
        const [X, Z] = [x * STEP + 1, z * STEP + 1];
        if (clearance(X, Z, vy[n], SLIM_M) < SLIM_M) break;
        let best = -1;
        for (let o = start[x + gx * z]; o < start[x + gx * z + 1]; o++) if (cy[n] - cy[o] > stepUp && cy[n] - cy[o] <= DROP_M * metre) best = o;
        if (best < 0) continue;
        let free = true;
        for (const [ax, az] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) free &&= !blocked(X + ax, Z + az, vy[best], foot, vy[n] - vy[best] + foot);
        if (!free) continue;
        links.push([n, best, (cy[n] - cy[best]) / metre]);
        break;
      }
    }
  }

  // ── Só fica chão que vai ao spawn e volta: embaixo do piso e atrás das paredes a malha tem bolsões ──
  const reached = new Uint8Array(total);
  const nodes = (JSON.parse(readFileSync(`${DIR}${mapId}_nav.json`, 'utf8')) as { nodes: Record<string, V3> }).nodes;
  /** Célula de um callout: a do nav antigo quando há chão ali, senão a mais perto do centro do volume. */
  const place = (name: string, ok: (n: number) => boolean) => {
    const p = meta.landmarks[name];
    const node = BY_VOLUME.test(`${mapId}/${name}`) ? undefined : nodes[name];
    let best = -1;
    let score = 1;
    if (node) for (let n = 0; n < total; n++) {
      const d = ok(n) ? Math.hypot(world(cx[n], 0) - node[0], cy[n] - node[1], world(cz[n], 2) - node[2]) / metre : Infinity;
      if (d < score) [score, best] = [d, n];
    }
    if (best >= 0) return best;
    score = Infinity;
    for (let n = 0; n < total; n++) {
      if (!ok(n)) continue;
      const flat = Math.hypot(world(cx[n], 0) - p.x, world(cz[n], 2) - p.z) / metre;
      if (flat > 6) continue;
      const below = (p.y - cy[n]) / metre;
      // O centro fica acima do chão do callout: numa escada, bem acima. De dois pisos empilhados, vale o de cima.
      const s = flat + (below < -0.4 ? 3 * -below : below * 0.02 + Math.max(0, below - 3.4) * 0.35);
      if (s < score) [score, best] = [s, n];
    }
    return best;
  };
  const down = new Map<number, number[]>();
  const up = new Map<number, number[]>();
  const link = (map: Map<number, number[]>, a: number, b: number) => { map.set(a, [...(map.get(a) ?? []), b]); };
  for (const [a, b, drop] of links) {
    link(down, a, b);
    link(up, b, a);
    if (drop <= JUMP_M) { link(down, b, a); link(up, a, b); }
  }
  /** Tudo que se alcança a partir de `from`, no sentido dado. */
  const flood = (from: number, ways: Map<number, number[]>) => {
    const seen = new Uint8Array(total);
    const stack = [from];
    seen[from] = 1;
    while (stack.length) {
      const n = stack.pop()!;
      const go = (o: number) => { if (!seen[o]) { seen[o] = 1; stack.push(o); } };
      for (const [dx, dz] of DIRS) beside(n, dx, dz, go);
      ways.get(n)?.forEach(go);
    }
    return seen;
  };
  const home = place('CTSpawn', () => true);
  if (home < 0) throw new Error(`${mapId}: spawn sem chão.`);
  const [out, back] = [flood(home, down), flood(home, up)];
  for (let n = 0; n < total; n++) reached[n] = out[n] & back[n];
  const id = new Int32Array(total).fill(-1);
  const keep: number[] = [];
  for (let n = 0; n < total; n++) if (reached[n]) { id[n] = keep.length; keep.push(n); }
  const count = keep.length;

  // ── Grade final ──
  const col = Uint32Array.from(keep, (n) => cx[n] + gx * cz[n]);
  const height = Uint16Array.from(keep, (n) => Math.round(((cy[n] - min[1]) / metre) * 200));
  const room = Uint8Array.from(keep, (n) => Math.round(clearance(cx[n] * STEP + 1, cz[n] * STEP + 1, vy[n], CLEAR_MAX_M) * 100));
  const flags = Uint8Array.from(keep, (n) => low[n]);
  const ledge = Uint8Array.from(keep, (n) => DIRS.reduce((bits, [dx, dz], d) => {
    let floor = false;
    beside(n, dx, dz, () => { floor = true; });
    return floor || clearance((cx[n] + dx) * STEP + 1, (cz[n] + dz) * STEP + 1, vy[n], SLIM_M) < SLIM_M ? bits : bits | (1 << d);
  }, 0));
  const jumps = links.filter(([a, b]) => reached[a] && reached[b]).flatMap(([a, b, d]) => [id[a], id[b], Math.round(d * 100)]);

  // Callout de cada célula: o landmark mais perto andando.
  const names = marks.map(([name]) => name);
  const zone = new Uint8Array(count).fill(255);
  const dist = new Float32Array(count).fill(Infinity);
  let front: number[] = [];
  marks.forEach(([name], i) => {
    const n = place(name, (k) => reached[k] === 1);
    if (n < 0) throw new Error(`${mapId}: ${name} sem chão por perto.`);
    dist[id[n]] = 0;
    zone[id[n]] = i;
    front.push(n);
  });
  const anchors = Uint32Array.from(front, (n) => id[n]);
  const hop = new Map<number, number[]>();
  for (const [a, b] of links) if (reached[a] && reached[b]) { hop.set(a, [...(hop.get(a) ?? []), b]); hop.set(b, [...(hop.get(b) ?? []), a]); }
  while (front.length) {
    const next: number[] = [];
    for (const n of front) {
      const go = (cost: number) => (o: number) => {
        // Compara já arredondado como a lista guarda: senão a frente se duplica sem fim.
        const far = Math.fround(dist[id[n]] + cost);
        if (!reached[o] || far >= dist[id[o]]) return;
        dist[id[o]] = far;
        zone[id[o]] = zone[id[n]];
        next.push(o);
      };
      for (const [dx, dz] of DIRS) beside(n, dx, dz, go(dx && dz ? 1.414 : 1));
      hop.get(n)?.forEach(go(12));
    }
    front = next;
  }

  // ── Células de visão ──
  const visOf = new Uint16Array(count);
  const groups = new Map<string, number[]>();
  for (let n = 0; n < count; n++) {
    const [x, z] = [col[n] % gx, Math.floor(col[n] / gx)];
    const key = `${Math.floor(x / VIS_CELLS)},${Math.floor(z / VIS_CELLS)},${Math.round(height[n] / 200 / 1.6)}`;
    const list = groups.get(key);
    if (list) list.push(n);
    else groups.set(key, [n]);
  }
  const first: number[] = [0];
  const eyes: number[] = [];
  [...groups.values()].forEach((list, v) => {
    for (const n of list) visOf[n] = v;
    // Os quatro extremos da célula: de canto a canto é de onde primeiro se vê alguém.
    const pick = new Set([[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => list.reduce((best, n) => {
      const s = (k: number) => a * (col[k] % gx) + b * Math.floor(col[k] / gx);
      return s(n) > s(best) ? n : best;
    }, list[0])));
    for (const n of pick) eyes.push(world(col[n] % gx, 0), min[1] + (height[n] / 200 + EYE_M) * metre, world(Math.floor(col[n] / gx), 2));
    first.push(eyes.length / 3);
  });
  const vis = groups.size;
  const bits = new SharedArrayBuffer(Math.ceil((vis * (vis + 1)) / 16));
  const threads = Math.max(2, Math.min(4, cpus().length - 4));
  await Promise.all(Array.from({ length: threads }, (_, from) => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { mapId, eyes: Float32Array.from(eyes), first: Uint32Array.from(first), from, stride: threads, bits } satisfies SightJob });
    worker.on('message', () => resolve());
    worker.on('error', reject);
  })));
  const sight = new Uint8Array(bits).slice();
  let seen = 0;
  for (const b of sight) for (let k = b; k; k &= k - 1) seen++;

  const kb = save(mapId, { gx, gz, vis, cell: cell * STEP, metre, origin: [min[0] + cell, min[1], min[2] + cell], names, anchors, col, height, room, flags, ledge, zone, visOf, links: Uint32Array.from(jumps), sight }, tris);
  console.log(`${mapId}: ${count} células (${total} candidatas), ${jumps.length / 3} quedas, ${vis} células de visão, ${((200 * seen) / (vis * vis)).toFixed(1)}% se veem, ${kb.toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

/** Refaz só os pontos de guarda de um mapa já assado. */
function respot(mapId: MapId): void {
  const kb = save(mapId, unpackWorld(gunzipSync(readFileSync(`${DIR}${mapId}_engine.bin`))), loadMesh(mapId).tris);
  console.log(`${mapId}: pontos refeitos, ${kb.toFixed(0)} KB`);
}

if (!isMainThread) sightWorker(workerData as SightJob);
else for (const mapId of process.argv.slice(2).filter((a) => a !== '--spots') as MapId[]) {
  if (process.argv.includes('--spots')) respot(mapId);
  else await bake(mapId);
}
