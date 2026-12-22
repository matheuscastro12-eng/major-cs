/**
 * Pré-calcula, a partir da malha de colisão de cada mapa, o que a câmera em 1ª pessoa precisa e que
 * seria caro demais fazer no celular. Rode com: node scripts/bake-maps3d.ts [--nav] [de_mirage ...]
 *
 * Saída em public/maps3d:
 *   <mapa>_nav.json   caminho andável de cada corredor de MAP_LANES: [x, y do chão, z, folga até a parede]
 *                     e roofs, o miolo dos prédios: [x0, z0, x1, z1, y]. Se o arquivo já existe, só roofs muda:
 *                     nodes e lanes são de scripts/bake-nav3d.ts, que roda depois deste.
 *   <mapa>_light.bin  uint32 nx, ny, nz, terrainN · float32 min[3], cell[3] · float32 terrain[N*N] · uint8 RG[nx*ny*nz]
 *                     R = céu visível, G = luz do sol rebatida. Índice x + nx*(y + ny*z).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MAP_IDS, MAP_LANES } from '../src/v3/data/maps.ts';
import { MAP_SUN_DIRECTION } from '../src/v3/engine/render3d/mapThemes.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
const CELL = 0.2;
const CELL_Y = 0.1;
const TERRAIN_N = 72;
const LIGHT_CELL = 0.9;
/** --nav refaz só caminhos e telhados, sem a luz, que é a parte lenta. */
const NAV_ONLY = process.argv.includes('--nav');

type V3 = [number, number, number];

function bake(mapId: MapId): void {
  const meta = JSON.parse(readFileSync(`${DIR}${mapId}_meta.json`, 'utf8')) as MapMeta;
  const file = readFileSync(`${DIR}${mapId}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const pos = new Float32Array(buffer, 8, nv * 3);
  const idx = new Uint32Array(buffer, 8 + nv * 20, nt * 3);
  /** Unidades do jogo → unidades da cena. */
  const u = 100 / (meta.radarTransform.scale * 1024);

  const min: V3 = [meta.bounds.min[0] - 1, meta.bounds.min[1] - 1, meta.bounds.min[2] - 1];
  const nx = Math.ceil((meta.bounds.max[0] + 1 - min[0]) / CELL);
  const ny = Math.ceil((meta.bounds.max[1] + 2 - min[1]) / CELL_Y);
  const nz = Math.ceil((meta.bounds.max[2] + 1 - min[2]) / CELL);
  // Bit 1 = sólido, bit 2 = superfície em que se pisa.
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
    const l1 = Math.hypot(...e1);
    const l2 = Math.hypot(...e2);
    const steps = Math.ceil(Math.max(l1, l2, Math.hypot(e1[0] - e2[0], e1[1] - e2[1], e1[2] - e2[2])) / (CELL_Y * 0.9));
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const s = i / steps;
        const r = j / steps;
        const x = Math.floor((pos[a] + e1[0] * s + e2[0] * r - min[0]) / CELL);
        const y = Math.floor((pos[a + 1] + e1[1] * s + e2[1] * r - min[1]) / CELL_Y);
        const z = Math.floor((pos[a + 2] + e1[2] * s + e2[2] * r - min[2]) / CELL);
        vox[at(x, y, z)] |= flags;
      }
    }
  }

  // ── Superfícies andáveis ──
  const stepUp = Math.round((18 * u) / CELL_Y);
  const body = Math.round((56 * u) / CELL_Y);
  const reach = Math.max(1, Math.round((14 * u) / CELL));
  const floors: number[][] = Array.from({ length: nx * nz }, () => []);
  const free = (x: number, y: number, z: number) => {
    if (x < 0 || z < 0 || x >= nx || z >= nz) return false;
    for (let k = y + stepUp + 1; k <= Math.min(ny - 1, y + body); k++) if (vox[at(x, k, z)] & 1) return false;
    return true;
  };
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      for (let y = 0; y < ny - 1; y++) {
        const o = at(x, y, z);
        if (!(vox[o] & 2) || vox[o + 1] & 2) continue;
        let open = true;
        for (let dz = -reach; dz <= reach && open; dz++) {
          for (let dx = -reach; dx <= reach && open; dx++) {
            if (dx * dx + dz * dz <= reach * reach + 0.5) open = free(x + dx, y, z + dz);
          }
        }
        if (open) floors[x + nx * z].push(y);
      }
    }
  }
  const offset = new Int32Array(nx * nz + 1);
  for (let i = 0; i < floors.length; i++) offset[i + 1] = offset[i] + floors[i].length;
  const count = offset[nx * nz];
  const nodeCol = new Int32Array(count);
  const nodeY = new Int32Array(count);
  floors.forEach((list, col) => list.forEach((y, k) => {
    nodeCol[offset[col] + k] = col;
    nodeY[offset[col] + k] = y;
  }));

  const jump = Math.round((58 * u) / CELL_Y);
  const climb = Math.round((230 * u) / CELL_Y);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  function neighbours(node: number, visit: (next: number, cost: number) => void): void {
    const x = nodeCol[node] % nx;
    const z = Math.floor(nodeCol[node] / nx);
    for (const [dx, dz] of DIRS) {
      const X = x + dx;
      const Z = z + dz;
      if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
      const col = X + nx * Z;
      for (let o = offset[col]; o < offset[col + 1]; o++) {
        const dy = Math.abs(nodeY[o] - nodeY[node]);
        if (dy > climb) continue;
        // Pular e cair valem nos dois sentidos, mas custam: só entram quando não há escada.
        const extra = dy <= stepUp ? dy * 0.03 : dy <= jump ? 4 + dy * 0.2 : 30 + dy * 0.5;
        visit(o, (dx && dz ? 1.414 : 1) + extra);
      }
    }
  }
  // Passos até a borda da área andável, para a rota andar no meio do corredor.
  const edge = new Float32Array(count).fill(99);
  let queue: number[] = [];
  for (let n = 0; n < count; n++) {
    let near = 0;
    neighbours(n, (_, c) => { if (c < 1.6) near++; });
    if (near < 8) { edge[n] = 0; queue.push(n); }
  }
  for (let d = 1; queue.length && d < 14; d++) {
    const next: number[] = [];
    for (const n of queue) neighbours(n, (o, c) => { if (c < 1.6 && edge[o] === 99) { edge[o] = d; next.push(o); } });
    queue = next;
  }

  const point = (n: number): V3 => [
    min[0] + ((nodeCol[n] % nx) + 0.5) * CELL, min[1] + (nodeY[n] + 0.5) * CELL_Y, min[2] + (Math.floor(nodeCol[n] / nx) + 0.5) * CELL,
  ];

  // A maior região conectada tem preferência: telhado solto só serve se o landmark estiver nele.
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
      neighbours(n, (o, c) => { if (region[o] < 0 && c < 29) { region[o] = id; stack.push(o); } });
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));

  const anchors = new Map<string, number>();
  for (const [name, p] of Object.entries(meta.landmarks)) {
    let best = Infinity;
    for (let n = 0; n < count; n++) {
      if (sizes[region[n]] < 60) continue;
      const [x, y, z] = point(n);
      const horizontal = Math.hypot(x - p.x, z - p.z);
      if (horizontal > 9) continue;
      // O y do landmark é o centro do volume: o chão certo fica um pouco abaixo dele.
      const below = p.y - y;
      const vertical = below < -0.4 ? 3 * -below : below > 3.2 ? 1.5 * (below - 3.2) : 0;
      const cost = horizontal + vertical * 2.2 + Math.max(0, 3 - edge[n]) * 0.3 + (region[n] === main ? 0 : 12);
      if (cost < best) { best = cost; anchors.set(name, n); }
    }
    if (best > 3) console.log(`  ${mapId}: âncora de ${name} ficou a ${best.toFixed(1)}`);
  }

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
          const g = cost[n] + c * (1 + Math.max(0, 5 - edge[o]) * 0.35);
          if (done[o] || g >= cost[o]) return;
          cost[o] = g;
          from[o] = n;
          const [x, , z] = point(o);
          push(o, Math.max(b / 2, g + Math.hypot(x - target[0], z - target[2]) / CELL));
        });
      }
    }
    return [];
  }

  /** Douglas-Peucker em 3D. */
  function simplify(points: V3[], tolerance: number): V3[] {
    if (points.length < 3) return points;
    const a = points[0];
    const b = points[points.length - 1];
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
    let worst = 0;
    let split = 0;
    points.forEach((p, i) => {
      const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2));
      const e = Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t);
      if (e > worst) { worst = e; split = i; }
    });
    if (worst <= tolerance) return [a, b];
    return [...simplify(points.slice(0, split + 1), tolerance), ...simplify(points.slice(split), tolerance).slice(1)];
  }

  const round = (v: number) => Math.round(v * 100) / 100;
  const lanes: Record<string, number[][]> = {};
  let missing = 0;
  let longest = 0;
  for (const [a, b] of MAP_LANES[mapId]) {
    const start = anchors.get(a);
    const goal = anchors.get(b);
    const nodes = start !== undefined && goal !== undefined ? route(start, goal) : [];
    if (!nodes.length) { missing++; console.log(`  ${mapId}: sem caminho ${a} → ${b}`); continue; }
    const raw = nodes.map(point);
    // Média móvel tira o serrilhado da grade; as pontas ficam no lugar.
    const smooth = raw.map((p, i): V3 => {
      const w = Math.min(4, i, raw.length - 1 - i);
      const part = raw.slice(i - w, i + w + 1);
      return [0, 1, 2].map((k) => part.reduce((s, q) => s + q[k], 0) / part.length) as V3;
    });
    const lane = simplify(smooth, 0.07).map((p) => {
      // Folga: distância à borda no nó mais próximo da rota.
      let near = 0;
      let best = Infinity;
      raw.forEach((q, i) => {
        const e = Math.hypot(q[0] - p[0], q[2] - p[2]);
        if (e < best) { best = e; near = i; }
      });
      return [round(p[0]), round(p[1]), round(p[2]), round(Math.min(edge[nodes[near]], 12) * CELL)];
    });
    lanes[`${a}|${b}`] = lane;
    const length = lane.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - lane[i][0], p[2] - lane[i][2]), 0);
    const straight = Math.hypot(meta.landmarks[a].x - meta.landmarks[b].x, meta.landmarks[a].z - meta.landmarks[b].z);
    longest = Math.max(longest, length / Math.max(4, straight));
  }
  const nodesOut = Object.fromEntries([...anchors].map(([name, n]) => [name, [...point(n).map(round), round(Math.min(edge[n], 12) * CELL)]]));

  // ── Miolo dos prédios: a malha só tem a casca, e de cima sobra um buraco. Vira telhado ──
  const top = new Int16Array(nx * nz).fill(-1);
  for (let col = 0; col < top.length; col++) {
    const x = col % nx;
    const z = Math.floor(col / nx);
    for (let y = ny - 1; y >= 0; y--) if (vox[at(x, y, z)]) { top[col] = y; break; }
  }
  const hole = new Int32Array(nx * nz).fill(-1);
  const roofs: number[][] = [];
  const outside = new Uint8Array(nx * nz);
  const flood = (seeds: number[], mark: (col: number) => void, seen: (col: number) => boolean) => {
    const stack = seeds.filter((c) => top[c] < 0 && !seen(c));
    stack.forEach(mark);
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % nx;
      for (const o of [x > 0 ? c - 1 : -1, x < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
        if (o < 0 || o >= top.length || top[o] >= 0 || seen(o)) continue;
        mark(o);
        stack.push(o);
      }
    }
  };
  const border: number[] = [];
  for (let x = 0; x < nx; x++) border.push(x, x + nx * (nz - 1));
  for (let z = 0; z < nz; z++) border.push(nx * z, nx - 1 + nx * z);
  flood(border, (c) => { outside[c] = 1; }, (c) => outside[c] === 1);
  for (let c = 0; c < top.length; c++) {
    if (top[c] >= 0 || outside[c] || hole[c] >= 0) continue;
    const cells: number[] = [];
    flood([c], (o) => { hole[o] = c; cells.push(o); }, (o) => hole[o] >= 0);
    if (cells.length * CELL * CELL < 6) continue;
    const rim = cells.flatMap((o) => [o - 1, o + 1, o - nx, o + nx].filter((k) => top[k] >= 0).map((k) => top[k])).sort((p, q) => p - q);
    if (!rim.length) continue;
    const y = min[1] + rim[Math.floor(rim.length * 0.6)] * CELL_Y - 0.05;
    // Junta as células em retângulos, linha a linha.
    let open: number[][] = [];
    const rows = new Map<number, number[]>();
    for (const o of cells) rows.set(Math.floor(o / nx), [...(rows.get(Math.floor(o / nx)) ?? []), o % nx]);
    for (const z of [...rows.keys()].sort((p, q) => p - q)) {
      const xs = rows.get(z)!.sort((p, q) => p - q);
      const runs: number[][] = [];
      for (const x of xs) {
        const last = runs[runs.length - 1];
        if (last && last[1] === x - 1) last[1] = x;
        else runs.push([x, x]);
      }
      const next: number[][] = [];
      for (const [x0, x1] of runs) {
        const same = open.find((r) => Math.abs(r[0] - x0) <= 1 && Math.abs(r[2] - x1) <= 1 && r[3] === z - 1);
        if (same) { same[3] = z; next.push(same); } else { const r = [x0, z, x1, z]; next.push(r); r.push(y); roofs.push(r); }
      }
      open = next;
    }
  }
  const roofsOut = roofs.map(([x0, z0, x1, z1, y]) => [
    min[0] + (x0 - 0.6) * CELL, min[2] + (z0 - 0.6) * CELL, min[0] + (x1 + 1.6) * CELL, min[2] + (z1 + 1.6) * CELL, y,
  ].map(round));
  console.log(`  ${mapId}: ${roofsOut.length} blocos de telhado`);
  // Os corredores que valem são os de scripts/bake-nav3d.ts, sem colisão: aqui só entram num mapa que ainda não tem arquivo.
  const navFile = `${DIR}${mapId}_nav.json`;
  const kept = existsSync(navFile) ? JSON.parse(readFileSync(navFile, 'utf8')) as { nodes: object; lanes: object } : { nodes: nodesOut, lanes };
  writeFileSync(navFile, JSON.stringify({ map: mapId, nodes: kept.nodes, lanes: kept.lanes, roofs: roofsOut }));
  if (NAV_ONLY) return;

  // ── Terreno: o chão mais baixo de cada célula, com os vazios preenchidos por difusão ──
  const terrain = new Float32Array(TERRAIN_N * TERRAIN_N).fill(NaN);
  const sizeX = nx * CELL;
  const sizeZ = nz * CELL;
  for (let col = 0; col < floors.length; col++) {
    if (!floors[col].length) continue;
    const i = Math.floor((((col % nx) + 0.5) / nx) * TERRAIN_N);
    const j = Math.floor(((Math.floor(col / nx) + 0.5) / nz) * TERRAIN_N);
    const y = min[1] + floors[col][0] * CELL_Y;
    const k = i + TERRAIN_N * j;
    terrain[k] = Number.isNaN(terrain[k]) ? y : Math.min(terrain[k], y);
  }
  const known = Array.from(terrain, (v) => !Number.isNaN(v));
  const mean = terrain.reduce((s, v) => (Number.isNaN(v) ? s : s + v), 0) / known.filter(Boolean).length;
  for (let k = 0; k < terrain.length; k++) if (!known[k]) terrain[k] = mean;
  for (let pass = 0; pass < 400; pass++) {
    for (let j = 0; j < TERRAIN_N; j++) {
      for (let i = 0; i < TERRAIN_N; i++) {
        const k = i + TERRAIN_N * j;
        if (known[k]) continue;
        let sum = 0;
        let n = 0;
        for (const [dx, dz] of DIRS.slice(0, 4)) {
          const X = i + dx;
          const Z = j + dz;
          if (X < 0 || Z < 0 || X >= TERRAIN_N || Z >= TERRAIN_N) continue;
          sum += terrain[X + TERRAIN_N * Z];
          n++;
        }
        terrain[k] = sum / n;
      }
    }
  }

  // ── Luz: céu visível e um rebatimento do sol ──
  const lx = Math.ceil(sizeX / LIGHT_CELL);
  const ly = Math.ceil((ny * CELL_Y) / LIGHT_CELL);
  const lz = Math.ceil(sizeZ / LIGHT_CELL);
  // Ocupação em cubos maiores: basta para luz difusa e deixa o cálculo várias vezes mais rápido.
  const C = 0.3;
  const cx = Math.ceil(sizeX / C);
  const cy = Math.ceil((ny * CELL_Y) / C);
  const cz = Math.ceil(sizeZ / C);
  const coarse = new Uint8Array(cx * cy * cz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const base = Math.floor(((x + 0.5) * CELL) / C) + cx * cy * Math.floor(((z + 0.5) * CELL) / C);
      for (let y = 0; y < ny; y++) if (vox[at(x, y, z)]) coarse[base + cx * Math.floor(((y + 0.5) * CELL_Y) / C)] = 1;
    }
  }
  /** Distância até bater, ou -1 se o raio sai do mapa. */
  const march = (p: V3, d: V3, reachable: number, skip = 0.35): number => {
    const ox = (p[0] - min[0]) / C;
    const oy = (p[1] - min[1]) / C;
    const oz = (p[2] - min[2]) / C;
    for (let s = skip; s < reachable; s += C * 0.9) {
      const k = s / C;
      const i = Math.floor(ox + d[0] * k);
      const j = Math.floor(oy + d[1] * k);
      const l = Math.floor(oz + d[2] * k);
      if (i < 0 || l < 0 || i >= cx || l >= cz || j >= cy) return -1;
      if (j < 0 || coarse[i + cx * (j + cy * l)]) return s;
    }
    return -1;
  };
  const sunRaw = MAP_SUN_DIRECTION[mapId];
  const sunLen = Math.hypot(...sunRaw);
  const sun = sunRaw.map((v) => v / sunLen) as V3;
  const RAYS = 40;
  const dirs = Array.from({ length: RAYS }, (_, i): V3 => {
    // Espiral de Fibonacci na esfera, com mais raios para cima.
    const y = 1 - (1.35 * (i + 0.5)) / RAYS;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r];
  });
  const upWeight = dirs.reduce((s, d) => s + (d[1] > 0 ? 1 : 0), 0);
  const light = new Uint8Array(lx * ly * lz * 2);
  for (let z = 0; z < lz; z++) {
    for (let y = 0; y < ly; y++) {
      for (let x = 0; x < lx; x++) {
        const p: V3 = [min[0] + (x + 0.5) * LIGHT_CELL, min[1] + (y + 0.5) * LIGHT_CELL, min[2] + (z + 0.5) * LIGHT_CELL];
        let sky = 0;
        let bounce = 0;
        for (const d of dirs) {
          const hit = march(p, d, 24);
          if (hit < 0) {
            if (d[1] > 0) sky++;
            continue;
          }
          const s = Math.max(0, hit - 0.35);
          if (march([p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s], sun, 32, 0.3) < 0) bounce += 1 / (1 + hit * 0.08);
        }
        const o = (x + lx * (y + ly * z)) * 2;
        light[o] = Math.round(255 * Math.min(1, sky / upWeight));
        light[o + 1] = Math.round(255 * Math.min(1, (bounce / RAYS) * 1.6));
      }
    }
  }
  const header = Buffer.alloc(16 + 24);
  [lx, ly, lz, TERRAIN_N].forEach((v, i) => header.writeUInt32LE(v, i * 4));
  [...min, sizeX, ny * CELL_Y, sizeZ].forEach((v, i) => header.writeFloatLE(i < 3 ? v : v / [lx, ly, lz][i - 3], 16 + i * 4));
  writeFileSync(`${DIR}${mapId}_light.bin`, Buffer.concat([header, Buffer.from(terrain.buffer), Buffer.from(light.buffer)]));
  console.log(`${mapId}: ${Object.keys(lanes).length} corredores, ${missing} sem caminho, desvio máx ${longest.toFixed(1)}x, ${count} nós, luz ${lx}x${ly}x${lz}`);
}

const wanted = process.argv.slice(2).filter((a) => a !== '--nav') as MapId[];
for (const id of wanted.length ? wanted : MAP_IDS) bake(id);
