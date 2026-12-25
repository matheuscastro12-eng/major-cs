/**
 * Caminhos andáveis e AABBs sólidas de cada mapa, a partir da malha de colisão.
 * Rode com: node --max-old-space-size=3000 scripts/bake-nav3d.ts [de_mirage ...]
 *
 * Lê <mapa>.bin e <mapa>_meta.json, e aproveita `roofs` do <mapa>_nav.json (scripts/bake-maps3d.ts).
 * Escreve <mapa>_nav.json (nodes, lanes, roofs) e <mapa>_solids.bin (render3d/solids.ts).
 * Sai com erro se algum corredor de MAP_LANES ou STAGE_LANES não tiver caminho livre para o corpo do jogador.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MAP_IDS, MAP_LANES, STAGE_LANES } from '../src/v3/data/maps.ts';
import { bodyOf, TIGHT_RADIUS_M, CROUCH_HEIGHT_M, parseSolidBoxes, pathClear, PLAYER_RADIUS_M, solidAt, SolidIndex, SOLIDS_MAGIC, STEP_HEIGHT_M } from '../src/v3/engine/render3d/solids.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
/** Lado da célula, em metros. */
const CELL_M = 0.1;
/** Folga além do raio: cobre o arredondamento e o meio do passo diagonal. */
const MARGIN_M = 0.04;
const STAND_M = 1.85;
const WALK_STEP_M = 0.5;
const JUMP_M = 1.65;
/** Escada de mão e queda alta. */
const CLIMB_M = 5.8;

type V3 = [number, number, number];

function bake(mapId: MapId): number {
  const meta = JSON.parse(readFileSync(`${DIR}${mapId}_meta.json`, 'utf8')) as MapMeta;
  const file = readFileSync(`${DIR}${mapId}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const pos = new Float32Array(buffer, 8, nv * 3);
  const idx = new Uint32Array(buffer, 8 + nv * 20, nt * 3);
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
  // float32 desde já: o arquivo guarda assim, e as contas daqui e do jogo têm de bater.
  const cell = Math.fround(CELL_M * metre);
  const min = meta.bounds.min.map((v) => Math.fround(v - 1)) as V3;
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((meta.bounds.max[k] + (k === 1 ? 3 : 1) - min[k]) / cell));
  const cells = (m: number) => Math.round(m / CELL_M);

  // Bit 1 sólido · 2 chão · 4 perto demais de sólido · 8 corpo passa aqui · 16 precisa virar caixa · 32 nem de lado passa.
  const vox = new Uint8Array(nx * ny * nz);
  const at = (x: number, y: number, z: number) => y + ny * (x + nx * z);
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => idx[t * 3 + k] * 3);
    const e1: V3 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
    const e2: V3 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const area = Math.hypot(...n);
    if (area < 1e-7) continue;
    const flags = Math.abs(n[1]) / area > 0.68 ? 3 : 1;
    const steps = Math.ceil(Math.max(Math.hypot(...e1), Math.hypot(...e2), Math.hypot(e1[0] - e2[0], e1[1] - e2[1], e1[2] - e2[2])) / (cell * 0.45)) || 1;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const [s, r] = [i / steps, j / steps];
        const x = Math.floor((pos[a] + e1[0] * s + e2[0] * r - min[0]) / cell);
        const y = Math.floor((pos[a + 1] + e1[1] * s + e2[1] * r - min[1]) / cell);
        const z = Math.floor((pos[a + 2] + e1[2] * s + e2[2] * r - min[2]) / cell);
        vox[at(x, y, z)] |= flags;
      }
    }
  }
  const navFile = `${DIR}${mapId}_nav.json`;
  const roofs = (existsSync(navFile) ? JSON.parse(readFileSync(navFile, 'utf8')).roofs : []) as [number, number, number, number, number][];

  // ── Onde o corpo cabe ──
  const disc = (radius: number) => {
    const list: [number, number][] = [];
    const reach = Math.ceil(radius / CELL_M) + 1;
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (Math.hypot(Math.max(0, Math.abs(dx) - 0.5), Math.max(0, Math.abs(dz) - 0.5)) * CELL_M < radius) list.push([dx, dz]);
      }
    }
    return list;
  };
  const slim = new Set(disc(TIGHT_RADIUS_M + MARGIN_M).map(String));
  const fat = disc(PLAYER_RADIUS_M + MARGIN_M).map(([dx, dz]) => [dx, dz, slim.has(`${dx},${dz}`) ? 36 : 4]);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const base = at(x, 0, z);
      for (let y = 0; y < ny; y++) {
        if (!(vox[base + y] & 1)) continue;
        for (const [dx, dz, bits] of fat) {
          const [X, Z] = [x + dx, z + dz];
          if (X >= 0 && Z >= 0 && X < nx && Z < nz) vox[at(X, y, Z)] |= bits;
        }
      }
    }
  }
  const lift = Math.floor(STEP_HEIGHT_M / CELL_M);
  const crouch = cells(CROUCH_HEIGHT_M) + 1;
  const stand = cells(STAND_M) + 1;
  /** Células livres acima do chão `y`, a partir do degrau, até `limit`. */
  const room = (x: number, y: number, z: number, limit: number, bit = 32) => {
    const base = at(x, 0, z);
    for (let k = y + lift; k <= y + limit; k++) if (k < ny && vox[base + k] & bit) return k - y;
    return limit + 1;
  };
  const offset = new Int32Array(nx * nz + 1);
  const cols: number[] = [];
  const ys: number[] = [];
  const low: number[] = [];
  /** 1 = só passa de lado, com o raio menor. */
  const tight: number[] = [];
  for (let col = 0; col < nx * nz; col++) {
    const [x, z] = [col % nx, Math.floor(col / nx)];
    if (x > 4 && z > 4 && x < nx - 5 && z < nz - 5) {
      for (let y = 0; y < ny - 1; y++) {
        const o = at(x, y, z);
        if (!(vox[o] & 2) || vox[o + 1] & 2) continue;
        const free = room(x, y, z, stand);
        if (free <= crouch) continue;
        cols.push(col);
        ys.push(y);
        low.push(free <= stand ? 1 : 0);
        tight.push(room(x, y, z, crouch, 4) <= crouch ? 1 : 0);
      }
    }
    offset[col + 1] = cols.length;
  }
  const count = cols.length;
  const walk = cells(WALK_STEP_M);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const steps = (n: number, visit: (o: number, cost: number) => void) => {
    const x = cols[n] % nx;
    const z = Math.floor(cols[n] / nx);
    for (const [dx, dz] of DIRS) {
      const col = x + dx + nx * (z + dz);
      for (let o = offset[col]; o < offset[col + 1]; o++) {
        const dy = Math.abs(ys[o] - ys[n]);
        if (dy <= walk) visit(o, (dx && dz ? 1.414 : 1) + dy * 0.05);
      }
    }
  };
  // Quedas e subidas: anda reto na altura de cima até a coluna do chão de baixo estar toda livre. Nunca atravessa laje.
  const links = new Map<number, [number, number][]>();
  const link = (a: number, b: number, cost: number) => {
    links.set(a, [...(links.get(a) ?? []), [b, cost]]);
    links.set(b, [...(links.get(b) ?? []), [a, cost]]);
  };
  for (let n = 0; n < count; n++) {
    const x = cols[n] % nx;
    const z = Math.floor(cols[n] / nx);
    const y = ys[n];
    for (const [dx, dz] of DIRS.slice(0, 4)) {
      const beside = x + dx + nx * (z + dz);
      let edge = true;
      for (let o = offset[beside]; o < offset[beside + 1]; o++) if (Math.abs(ys[o] - y) <= walk) edge = false;
      if (!edge) continue;
      for (let k = 1; k <= 14; k++) {
        const [X, Z] = [x + dx * k, z + dz * k];
        if (X < 5 || Z < 5 || X >= nx - 5 || Z >= nz - 5 || room(X, y, Z, crouch) <= crouch) break;
        const col = X + nx * Z;
        let best = -1;
        for (let o = offset[col]; o < offset[col + 1]; o++) if (y - ys[o] > walk && y - ys[o] <= cells(CLIMB_M)) best = o;
        if (best < 0) continue;
        const base = at(X, 0, Z);
        let open = true;
        for (let j = ys[best] + lift; j < y + lift && open; j++) open = !(vox[base + j] & 32);
        if (!open) continue;
        const drop = (y - ys[best]) * CELL_M;
        link(n, best, k + (drop <= JUMP_M ? 12 + drop * 6 : 60 + drop * 12));
        break;
      }
    }
  }
  const neighbours = (n: number, visit: (o: number, cost: number) => void) => {
    steps(n, visit);
    for (const [o, cost] of links.get(n) ?? []) visit(o, cost);
  };

  // Passos até a borda da área andável, para a rota ir pelo meio do corredor.
  const EDGE = 12;
  const edge = new Uint8Array(count).fill(EDGE);
  let queue: number[] = [];
  for (let n = 0; n < count; n++) {
    let near = 0;
    steps(n, () => { near++; });
    if (near < 8) { edge[n] = 0; queue.push(n); }
  }
  for (let d = 1; queue.length && d < EDGE; d++) {
    const next: number[] = [];
    for (const n of queue) steps(n, (o) => { if (edge[o] === EDGE) { edge[o] = d; next.push(o); } });
    queue = next;
  }
  // O topo da célula é o chão visto de cima; meia célula fica entre os dois erros.
  const point = (n: number): V3 => [
    min[0] + ((cols[n] % nx) + 0.5) * cell, min[1] + (ys[n] + 0.5) * cell, min[2] + (Math.floor(cols[n] / nx) + 0.5) * cell,
  ];

  // ── Regiões e âncoras ──
  /** A maior região ligada por `follow`. */
  const largest = (follow: (n: number, visit: (o: number) => void) => void): Uint8Array => {
    const region = new Int32Array(count).fill(-1);
    const sizes: number[] = [];
    for (let s = 0; s < count; s++) {
      if (region[s] >= 0) continue;
      const id = sizes.length;
      const stack = [s];
      region[s] = id;
      let size = 0;
      while (stack.length) {
        const n = stack.pop()!;
        size++;
        follow(n, (o) => { if (region[o] < 0) { region[o] = id; stack.push(o); } });
      }
      sizes.push(size);
    }
    const main = sizes.reduce((best, s, i) => (s > sizes[best] ? i : best), 0);
    return Uint8Array.from(region, (v) => Number(v === main));
  };
  // Chão contínuo vale mais que topo de caixa, e topo de caixa mais que telhado.
  const onFoot = largest(steps);
  const byJump = largest((n, visit) => {
    steps(n, visit);
    for (const [o, cost] of links.get(n) ?? []) if (cost < 60) visit(o);
  });
  const reachable = largest(neighbours);
  const anchors = new Map<string, number>();
  for (const [name, p] of Object.entries(meta.landmarks)) {
    let best = Infinity;
    for (let n = 0; n < count; n++) {
      if (!reachable[n]) continue;
      const [x, y, z] = point(n);
      const horizontal = Math.hypot(x - p.x, z - p.z);
      if (horizontal > 9) continue;
      const below = p.y - y;
      const vertical = below < -0.4 ? 3 * -below : below > 3.2 ? 1.5 * (below - 3.2) : 0;
      const score = horizontal + vertical * 2.2 + Math.max(0, 6 - edge[n]) * 0.15 + low[n] + tight[n] * 2 + (onFoot[n] ? 0 : byJump[n] ? 2.5 : 7);
      if (score < best) { best = score; anchors.set(name, n); }
    }
    if (best > 3) console.log(`  ${mapId}: âncora de ${name} a ${best.toFixed(1)}`);
  }

  // ── Caixas: cobrem todo sólido perto de onde se anda, sem tocar no espaço por onde o corpo passa ──
  const around = disc(1.3);
  const bodyDisc = disc(PLAYER_RADIUS_M);
  const slimDisc = disc(TIGHT_RADIUS_M);
  for (let n = 0; n < count; n++) {
    if (!reachable[n]) continue;
    const x = cols[n] % nx;
    const z = Math.floor(cols[n] / nx);
    const top = ys[n] + (low[n] ? crouch : stand);
    for (const [dx, dz] of tight[n] ? slimDisc : bodyDisc) {
      const base = at(x + dx, 0, z + dz);
      for (let k = ys[n] + lift; k <= Math.min(ny - 1, top); k++) if (!(vox[base + k] & 1)) vox[base + k] |= 8;
    }
    // Teto sobre a cabeça, por alto que seja: é o que separa dois andares.
    for (let k = ys[n] + stand + 1, o = at(x, k, z); k <= Math.min(ny - 1, ys[n] + cells(CLIMB_M + 1)); k++, o++) {
      if (!(vox[o] & 1)) continue;
      for (; k < ny && vox[o] & 1; k++, o++) vox[o] |= 16;
      break;
    }
    if (edge[n] > 11) continue;
    for (const [dx, dz] of around) {
      const [X, Z] = [x + dx, z + dz];
      if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
      const base = at(X, 0, Z);
      for (let k = ys[n] + lift; k <= Math.min(ny - 1, ys[n] + stand); k++) if (vox[base + k] & 1) vox[base + k] |= 16;
    }
  }
  // Colunas varridas pelas quedas.
  for (const [a, list] of links) {
    if (!reachable[a]) continue;
    for (const [b] of list) {
      if (ys[b] >= ys[a]) continue;
      const [ax, az, bx, bz] = [cols[a] % nx, Math.floor(cols[a] / nx), cols[b] % nx, Math.floor(cols[b] / nx)];
      const len = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
      for (let k = 0; k <= len; k++) {
        for (const [dx, dz] of slimDisc) {
          const base = at(ax + Math.sign(bx - ax) * k + dx, 0, az + Math.sign(bz - az) * k + dz);
          for (let j = (k === len ? ys[b] : ys[a]) + lift; j <= Math.min(ny - 1, ys[a] + crouch); j++) if (!(vox[base + j] & 1)) vox[base + j] |= 8;
        }
      }
    }
  }
  const quads: number[] = [];
  const LIMIT = cells(12);
  const clearOf = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (let y = y0, o = at(x, y0, z); y <= y1; y++, o++) if (vox[o] & 8) return false;
    return true;
  };
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      for (let y = 0; y < ny; y++) {
        if (!(vox[at(x, y, z)] & 16)) continue;
        let [x1, y1, z1] = [x, y, z];
        while (y1 + 1 < ny && y1 - y < LIMIT && vox[at(x, y1 + 1, z)] & 1) y1++;
        while (x1 + 1 < nx && x1 - x < LIMIT && clearOf(x1 + 1, y, z, x1 + 1, y1, z)) x1++;
        while (z1 + 1 < nz && z1 - z < LIMIT && clearOf(x, y, z1 + 1, x1, y1, z1 + 1)) z1++;
        // Volta as faces que só cobriam ar: a caixa termina no último sólido.
        const solid = (a0: number, b0: number, c0: number, a1: number, b1: number, c1: number) => {
          for (let c = c0; c <= c1; c++) for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) if (vox[at(a, b, c)] & 1) return true;
          return false;
        };
        while (x1 > x && !solid(x1, y, z, x1, y1, z1)) x1--;
        while (z1 > z && !solid(x, y, z1, x1, y1, z1)) z1--;
        for (let c = z; c <= z1; c++) for (let a = x; a <= x1; a++) for (let b = y; b <= y1; b++) vox[at(a, b, c)] &= ~16;
        quads.push(x, y, z, x1 + 1, y1 + 1, z1 + 1);
      }
    }
  }
  // Miolo oco dos prédios: a malha só tem a casca. As bordas do telhado sobram 0,6 célula de 0,2, então recua.
  for (const [x0, z0, x1, z1, y] of roofs) {
    const q = [Math.ceil((x0 + 0.14 - min[0]) / cell), 0, Math.ceil((z0 + 0.14 - min[2]) / cell), Math.floor((x1 - 0.14 - min[0]) / cell), Math.floor((y - min[1]) / cell), Math.floor((z1 - 0.14 - min[2]) / cell)];
    if (q[3] > q[0] && q[5] > q[2] && q[4] > 0 && clearOf(q[0], 0, q[2], q[3] - 1, Math.min(ny - 1, q[4] - 1), q[5] - 1)) quads.push(...q);
  }
  const total = quads.length / 6;
  const out = new ArrayBuffer(28 + quads.length * 2);
  new Uint32Array(out, 0, 2).set([SOLIDS_MAGIC, total]);
  new Float32Array(out, 8, 5).set([...min, cell, cell]);
  new Uint16Array(out, 28).set(quads);
  const solids = new SolidIndex(parseSolidBoxes(out));
  const [body, thin] = [bodyOf(metre), bodyOf(metre, TIGHT_RADIUS_M)];
  const as = (p: V3) => ({ x: p[0], y: p[1], z: p[2] });
  const clear = (a: V3, b: V3, slender = false) => pathClear(as(a), as(b), solids, slender ? thin : body);

  // ── Rotas ──
  const cost = new Float32Array(count);
  const from = new Int32Array(count);
  function route(start: number, goal: number): number[] {
    cost.fill(Infinity);
    from.fill(-1);
    const target = point(goal);
    const buckets: number[][] = [];
    const push = (n: number, f: number) => { (buckets[Math.floor(f * 2)] ??= []).push(n); };
    cost[start] = 0;
    push(start, 0);
    const done = new Uint8Array(count);
    for (let b = 0; b < buckets.length; b++) {
      const list = buckets[b];
      while (list?.length) {
        const n = list.pop()!;
        if (done[n]) continue;
        done[n] = 1;
        if (n === goal) {
          const path = [goal];
          for (let k = goal; k !== start; k = from[k]) path.push(from[k]);
          return path.reverse();
        }
        neighbours(n, (o, c) => {
          const g = cost[n] + c * (1 + Math.max(0, 7 - edge[o]) * 0.22 + low[o] * 1.5 + tight[o] * 7);
          if (done[o] || g >= cost[o]) return;
          cost[o] = g;
          from[o] = n;
          const [x, , z] = point(o);
          push(o, Math.max(b / 2, g + Math.hypot(x - target[0], z - target[2]) / cell));
        });
      }
    }
    return [];
  }
  /** Douglas-Peucker que só corta caminho onde o corpo passa. */
  function simplify(points: V3[], tolerance: number, slender: boolean): V3[] {
    if (points.length < 3) return points;
    const a = points[0];
    const b = points[points.length - 1];
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
    let worst = -1;
    let split = points.length >> 1;
    points.forEach((p, i) => {
      if (!i || i === points.length - 1) return;
      const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2));
      const e = Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t);
      if (e > worst) { worst = e; split = i; }
    });
    if (worst <= tolerance && clear(round3(a), round3(b), slender)) return [a, b];
    return [...simplify(points.slice(0, split + 1), tolerance, slender), ...simplify(points.slice(split), tolerance, slender).slice(1)];
  }
  const round = (v: number) => Math.round(v * 100) / 100;
  const round3 = (p: V3) => p.map(round) as V3;

  const lanes: Record<string, number[][]> = {};
  const pairs = [...MAP_LANES[mapId], ...Object.keys(STAGE_LANES[mapId] ?? {}).map((lane) => lane.split('|'))];
  let bad = 0;
  const narrow: string[] = [];
  for (const [a, b] of pairs) {
    const [start, goal] = [anchors.get(a), anchors.get(b)];
    const nodes = start !== undefined && goal !== undefined ? route(start, goal) : [];
    if (!nodes.length) { bad++; console.log(`  ${mapId}: SEM CAMINHO ${a} → ${b}`); continue; }
    // Trechos por tipo: a pé, apertado (raio menor) e queda, que não pode ser suavizada.
    const runs: { kind: 'walk' | 'tight' | 'drop'; points: V3[] }[] = [];
    let highest = 0;
    if (nodes.length === 1) runs.push({ kind: 'drop', points: [point(nodes[0])] });
    for (let i = 1; i < nodes.length; i++) {
      const [m, n] = [nodes[i - 1], nodes[i]];
      const [q, p] = [point(m), point(n)];
      if (Math.abs(cols[n] % nx - cols[m] % nx) > 1 || Math.abs(Math.floor(cols[n] / nx) - Math.floor(cols[m] / nx)) > 1 || Math.abs(ys[n] - ys[m]) > walk) {
        highest = Math.max(highest, Math.abs(p[1] - q[1]) / metre);
        runs.push({ kind: 'drop', points: p[1] < q[1] ? [q, [p[0], q[1], p[2]], p] : [q, [q[0], p[1], q[2]], p] });
        continue;
      }
      const kind = tight[m] || tight[n] ? 'tight' : 'walk';
      const last = runs[runs.length - 1];
      if (last?.kind === kind) last.points.push(p);
      else runs.push({ kind, points: [q, p] });
    }
    const lane: V3[] = [];
    for (const { kind, points: raw } of runs) {
      let part = raw;
      const slender = kind === 'tight';
      if (kind !== 'drop') {
        const smooth = raw.map((_, i): V3 => {
          const w = Math.min(7, i, raw.length - 1 - i);
          const s = raw.slice(i - w, i + w + 1);
          return [0, 1, 2].map((k) => s.reduce((sum, q) => sum + q[k], 0) / s.length) as V3;
        });
        // Onde a média encostou na parede, volta a grade.
        for (let again = true, pass = 0; again && pass < 60; pass++) {
          again = false;
          for (let i = 1; i < smooth.length; i++) {
            if (clear(round3(smooth[i - 1]), round3(smooth[i]), slender)) continue;
            for (let k = Math.max(0, i - 2); k <= Math.min(raw.length - 1, i + 1); k++) if (smooth[k] !== raw[k]) { smooth[k] = raw[k]; again = true; }
          }
        }
        part = simplify(smooth, 0.09 * metre, slender);
      }
      for (const p of part) if (!lane.length || Math.hypot(...p.map((v, k) => v - lane[lane.length - 1][k])) > 1e-6) lane.push(p);
    }
    const final = lane.map((p) => {
      let near = nodes[0];
      let best = Infinity;
      for (const n of nodes) {
        const q = point(n);
        const e = Math.hypot(q[0] - p[0], (q[1] - p[1]) * 0.5, q[2] - p[2]);
        if (e < best) [best, near] = [e, n];
      }
      return [...round3(p), round(edge[near] * cell)];
    });
    const against = (slender: boolean) => final.slice(1).filter((p, i) => !clear(final[i].slice(0, 3) as V3, p.slice(0, 3) as V3, slender));
    const hits = against(true);
    if (against(false).length) narrow.push(`${a}|${b}`);
    if (hits.length) { bad++; console.log(`  ${mapId}: ${hits.length} trecho(s) batem em ${a} → ${b}`, JSON.stringify(hits[0])); }
    lanes[`${a}|${b}`] = final;
    const length = final.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - final[i][0], p[2] - final[i][2]), 0) / metre;
    const straight = Math.hypot(meta.landmarks[a].x - meta.landmarks[b].x, meta.landmarks[a].z - meta.landmarks[b].z) / metre;
    if (highest > JUMP_M || length > Math.max(12, straight * 1.9)) console.log(`  ${mapId}: ${a} → ${b}: ${length.toFixed(0)} m para ${straight.toFixed(0)} m em linha reta, maior desnível ${highest.toFixed(1)} m`);
  }
  for (const [name, n] of anchors) if (solidAt(as(round3(point(n))), solids, body)) { bad++; console.log(`  ${mapId}: ${name} dentro de parede`); }
  const nodesOut = Object.fromEntries([...anchors].map(([name, n]) => [name, [...round3(point(n)), round(edge[n] * cell)]]));
  writeFileSync(navFile, JSON.stringify({ map: mapId, nodes: nodesOut, lanes, roofs }));
  writeFileSync(`${DIR}${mapId}_solids.bin`, Buffer.from(out));
  console.log(`${mapId}: ${count} nós, ${anchors.size}/${Object.keys(meta.landmarks).length} âncoras, ${Object.keys(lanes).length}/${pairs.length} corredores, ${total} caixas (${(out.byteLength / 1024).toFixed(0)} KB), ${bad} problemas, ${narrow.length} corredores com trecho apertado: ${narrow.join(' ')}`);
  return bad;
}

const wanted = process.argv.slice(2) as MapId[];
let problems = 0;
for (const id of wanted.length ? wanted : MAP_IDS) problems += bake(id);
if (problems) process.exitCode = 1;
