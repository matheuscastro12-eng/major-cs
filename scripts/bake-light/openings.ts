// Acha os vãos do mapa: fundo de porta, janela cega, portão, e os buracos de verdade por onde se passa ou se atira.
// Olha cada parede de frente, como um mapa de profundidade, então não depende de a malha estar bem costurada.

export interface Opening {
  /** Meio da borda de baixo, no plano da parede, em unidades da cena. */
  at: [number, number, number];
  /** Giro em que +Z sai da parede. */
  yaw: number;
  /** Metros. `depth` = quanto o fundo fica atrás da parede; `arch` = altura do arco no topo, 0 = reto. */
  w: number;
  h: number;
  depth: number;
  arch: number;
  /** Fundo fechado ou buraco. */
  kind: 'blind' | 'hole';
  /** Altura da borda de baixo sobre o piso na frente; null longe de onde se joga. */
  sill: number | null;
  /** Quanto da borda de baixo encosta na parede: 1 = janela, 0 = porta. */
  lip: number;
  /** A face se vê jogando. */
  seen: boolean;
}

/** Um pedaço de parede visto de frente, em células de `FACE` metros: onde dá para pendurar coisa. */
export interface WallFace {
  /** Normal e o eixo da direita, no plano do chão. */
  n: [number, number];
  r: [number, number];
  yaw: number;
  /** Ponto (u, v) = p·r e y; a parede fica em p·n = base. Tudo em unidades da cena. */
  base: number;
  u0: number;
  v0: number;
  cols: number;
  rows: number;
  /** 1 = parede lisa e livre nesta célula. */
  free: Uint8Array;
  /** Altura do piso na frente de cada coluna; NaN longe do jogo. */
  floor: Float32Array;
  /** Trechos retos da borda de cima: começo e fim em u, altura em v, e se em cima é céu aberto. */
  tops: { u0: number; u1: number; v: number }[];
  seen: boolean;
}
export const FACE = 0.25;

export interface OpeningInput {
  /** Nove números por triângulo, só os do mapa. */
  pos: Float32Array;
  /** Plano de cada triângulo ou -1, e a normal de cada plano (quatro números por plano). */
  planeOf: (t: number) => number;
  table: Float32Array;
  /** Dois por triângulo: lado no ar e lado visto do jogo. */
  open: Uint8Array;
  seen: Uint8Array;
  metre: number;
  /** Piso mais alto até `y` em (x, z), ou null. */
  floorAt: (x: number, y: number, z: number) => number | null;
}

const CELL = 0.05;
const FRONT = 0.3;
const BACK = 3;
const FLAT = 0.022;

export function scanWalls({ pos, planeOf, table, open, seen, metre, floorAt }: OpeningInput): { openings: Opening[]; faces: WallFace[] } {
  const faces: WallFace[] = [];
  const n = pos.length / 9;
  // Paredes por plano e lado, e os retalhos delas que estão perto uns dos outros.
  const walls = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    const plane = planeOf(t);
    if (plane < 0 || Math.abs(table[plane * 4 + 1]) > 0.12) continue;
    for (let s = 0; s < 2; s++) {
      if (!open[t * 2 + s]) continue;
      // O lado vale pelo plano, não pelo triângulo, que pode vir com a ordem trocada.
      const p = (v: number, k: number) => pos[t * 9 + v * 3 + k];
      const c = [
        (p(1, 1) - p(0, 1)) * (p(2, 2) - p(0, 2)) - (p(1, 2) - p(0, 2)) * (p(2, 1) - p(0, 1)),
        (p(1, 0) - p(0, 0)) * (p(2, 1) - p(0, 1)) - (p(1, 1) - p(0, 1)) * (p(2, 0) - p(0, 0)),
      ];
      const facing = (c[0] * table[plane * 4] + c[1] * table[plane * 4 + 2] >= 0 ? 1 : -1) * (s ? -1 : 1);
      const key = plane * 2 + (facing > 0 ? 0 : 1);
      const list = walls.get(key);
      if (list) list.push(t * 2 + s); else walls.set(key, [t * 2 + s]);
    }
  }
  const lo = new Float32Array(n * 3);
  const hi = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const [a, b, c] = [pos[t * 9 + k], pos[t * 9 + 3 + k], pos[t * 9 + 6 + k]];
    lo[t * 3 + k] = Math.min(a, b, c);
    hi[t * 3 + k] = Math.max(a, b, c);
  }
  // Quais triângulos passam por cada quadrado de 2 m do chão: cada parede só olha os da sua vizinhança.
  const tile = 2 * metre;
  const tiles = new Map<number, number[]>();
  const tileKey = (i: number, k: number) => (i + 2048) * 4096 + k + 2048;
  for (let t = 0; t < n; t++) for (let i = Math.floor(lo[t * 3] / tile); i <= Math.floor(hi[t * 3] / tile); i++) for (let k = Math.floor(lo[t * 3 + 2] / tile); k <= Math.floor(hi[t * 3 + 2] / tile); k++) {
    const list = tiles.get(tileKey(i, k));
    if (list) list.push(t); else tiles.set(tileKey(i, k), [t]);
  }
  const looked = new Uint32Array(n);
  let turn = 0;
  const found: Opening[] = [];
  for (const [key, sides] of walls) {
    const plane = key >> 1;
    const flip = key & 1 ? -1 : 1;
    const l = Math.hypot(table[plane * 4], table[plane * 4 + 2]) || 1;
    const N = [(table[plane * 4] / l) * flip, (table[plane * 4 + 2] / l) * flip];
    const R = [N[1], -N[0]];
    let [area, base] = [0, 0];
    for (const i of sides) {
      const t = i >> 1;
      const p = (v: number, k: number) => pos[t * 9 + v * 3 + k];
      const [ux, uy, vx, vy] = [(p(1, 0) - p(0, 0)) * R[0] + (p(1, 2) - p(0, 2)) * R[1], p(1, 1) - p(0, 1), (p(2, 0) - p(0, 0)) * R[0] + (p(2, 2) - p(0, 2)) * R[1], p(2, 1) - p(0, 1)];
      const a = Math.abs(ux * vy - uy * vx) / 2;
      area += a;
      base += a * ((p(0, 0) + p(1, 0) + p(2, 0)) / 3 * N[0] + (p(0, 2) + p(1, 2) + p(2, 2)) / 3 * N[1]);
    }
    if (area < 1.2 * metre * metre) continue;
    base /= area;
    // Grupos de triângulos a menos de 1,5 m uns dos outros.
    const rects = sides.map((i) => {
      const t = i >> 1;
      const us = [0, 1, 2].map((v) => pos[t * 9 + v * 3] * R[0] + pos[t * 9 + v * 3 + 2] * R[1]);
      return { i, u0: Math.min(...us), u1: Math.max(...us), v0: lo[t * 3 + 1], v1: hi[t * 3 + 1] };
    }).sort((a, b) => a.u0 - b.u0);
    const gap = 1.5 * metre;
    const groups: { u0: number; u1: number; v0: number; v1: number; seen: boolean }[] = [];
    for (const r of rects) {
      const g = groups.find((q) => r.u0 < q.u1 + gap && r.u1 > q.u0 - gap && r.v0 < q.v1 + gap && r.v1 > q.v0 - gap);
      const s = seen[r.i] > 0;
      if (g) {
        g.u0 = Math.min(g.u0, r.u0);
        g.u1 = Math.max(g.u1, r.u1);
        g.v0 = Math.min(g.v0, r.v0);
        g.v1 = Math.max(g.v1, r.v1);
        g.seen ||= s;
      } else groups.push({ u0: r.u0, u1: r.u1, v0: r.v0, v1: r.v1, seen: s });
    }
    for (const g of groups) if ((g.u1 - g.u0) * (g.v1 - g.v0) > 1.2 * metre * metre) scan(g, N, R, base);
  }
  // O mesmo vão visto de dois planos quase iguais: fica o maior.
  found.sort((a, b) => b.w * b.h - a.w * a.h);
  const openings = found.filter((o, i) => !found.slice(0, i).some((q) => Math.cos(q.yaw - o.yaw) > 0.98 && Math.hypot(q.at[0] - o.at[0], q.at[1] - o.at[1], q.at[2] - o.at[2]) < 0.3 * metre));
  return { openings, faces };

  function face(g: { seen: boolean }, N: number[], R: number[], base: number, depth: Float32Array, W: number, H: number, u0: number, v0: number): void {
    const step = CELL * metre;
    const each = Math.round(FACE / CELL);
    const [cols, rows] = [Math.floor(W / each), Math.floor(H / each)];
    const free = new Uint8Array(cols * rows);
    let any = 0;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      let on = 0;
      for (let b = 0; b < each; b++) for (let a = 0; a < each; a++) if (Math.abs(depth[x * each + a + (y * each + b) * W]) <= FLAT) on++;
      if (on === each * each) any += free[x + y * cols] = 1;
    }
    if (!any) return;
    const floor = new Float32Array(cols).fill(NaN);
    const tops: WallFace['tops'] = [];
    for (let x = 0; x < cols; x++) {
      const u = u0 + (x + 0.5) * each * step;
      let low = 0;
      while (low < rows && !free[x + low * cols]) low++;
      if (low === rows) continue;
      const [px, pz] = [u * R[0] + (base + 0.5 * metre) * N[0], u * R[1] + (base + 0.5 * metre) * N[1]];
      const f = floorAt(px, v0 + (low * each + 8) * step, pz);
      if (f !== null) floor[x] = f;
    }
    // Borda de cima: a última célula da parede em cada coluna, juntando as que estão na mesma altura.
    let run: { from: number; v: number } | null = null;
    const close = (x: number) => {
      if (run && (x - run.from) * CELL >= 0.8) tops.push({ u0: u0 + run.from * step, u1: u0 + x * step, v: v0 + run.v * step });
      run = null;
    };
    for (let x = 0; x < W; x++) {
      let y = H - 1;
      while (y >= 0 && !(Math.abs(depth[x + y * W]) <= FLAT)) y--;
      // Só vale borda com ar em cima: parede que continua mais funda ou beiral na frente não é topo.
      const bare = y >= 0 && y < H - 1 && [1, 2, 3].every((k) => y + k >= H || depth[x + (y + k) * W] > 0.3);
      if (!bare) { close(x); continue; }
      if (run && Math.abs(run.v - (y + 1)) > 1) close(x);
      if (!run) run = { from: x, v: y + 1 };
    }
    close(W);
    faces.push({ n: [N[0], N[1]], r: [R[0], R[1]], yaw: Math.atan2(N[0], N[1]), base, u0, v0, cols, rows, free, floor, tops, seen: g.seen });
  }

  function scan(g: { u0: number; u1: number; v0: number; v1: number; seen: boolean }, N: number[], R: number[], base: number): void {
    const step = CELL * metre;
    const [u0, v0] = [g.u0 - step * 3, g.v0 - step * 3];
    const [W, H] = [Math.ceil((g.u1 - u0) / step) + 3, Math.ceil((g.v1 - v0) / step) + 3];
    if (W * H > 4e6) return;
    const depth = new Float32Array(W * H).fill(Infinity);
    // Caixa do bloco no mundo, para descartar triângulo longe sem conta.
    const ends = [g.u0, g.u1].flatMap((u) => [-FRONT, BACK].map((d) => [u * R[0] + (base - d * metre) * N[0], u * R[1] + (base - d * metre) * N[1]]));
    const [x0, x1] = [Math.min(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[0]))];
    const [z0, z1] = [Math.min(...ends.map((e) => e[1])), Math.max(...ends.map((e) => e[1]))];
    turn++;
    for (let i = Math.floor(x0 / tile); i <= Math.floor(x1 / tile); i++) for (let k = Math.floor(z0 / tile); k <= Math.floor(z1 / tile); k++) for (const t of tiles.get(tileKey(i, k)) ?? []) {
      if (looked[t] === turn) continue;
      looked[t] = turn;
      if (hi[t * 3] < x0 || lo[t * 3] > x1 || hi[t * 3 + 2] < z0 || lo[t * 3 + 2] > z1 || hi[t * 3 + 1] < g.v0 || lo[t * 3 + 1] > g.v1) continue;
      const q = [0, 1, 2].map((v) => {
        const [x, y, z] = [pos[t * 9 + v * 3], pos[t * 9 + v * 3 + 1], pos[t * 9 + v * 3 + 2]];
        return [(x * R[0] + z * R[1] - u0) / step, (y - v0) / step, (base - x * N[0] - z * N[1]) / metre];
      });
      if (q.every((a) => a[2] < -FRONT) || q.every((a) => a[2] > BACK)) continue;
      const det = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
      if (Math.abs(det) < 1e-3) continue;
      const us = q.map((a) => a[0]);
      const vs = q.map((a) => a[1]);
      for (let y = Math.max(0, Math.floor(Math.min(...vs) - 0.5)); y <= Math.min(H - 1, Math.ceil(Math.max(...vs))); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(...us) - 0.5)); x <= Math.min(W - 1, Math.ceil(Math.max(...us))); x++) {
          const [px, py] = [x + 0.5, y + 0.5];
          const a = ((px - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (py - q[0][1])) / det;
          const b = ((q[1][0] - q[0][0]) * (py - q[0][1]) - (px - q[0][0]) * (q[1][1] - q[0][1])) / det;
          if (a < -0.002 || b < -0.002 || a + b > 1.002) continue;
          const d = q[0][2] + (q[1][2] - q[0][2]) * a + (q[2][2] - q[0][2]) * b;
          if (d >= -FRONT && d < depth[x + y * W]) depth[x + y * W] = d;
        }
      }
    }
    face(g, N, R, base, depth, W, H, u0, v0);
    const kind = (i: number) => (depth[i] <= FLAT ? 0 : depth[i] <= 1.25 ? 2 : 3);
    const done = new Uint8Array(W * H);
    const stack: number[] = [];
    for (let start = 0; start < W * H; start++) {
      const k = kind(start);
      if (done[start] || k === 0) continue;
      const cells: number[] = [];
      let [a0, a1, b0, b1, sum, edge] = [W, -1, H, -1, 0, false];
      done[start] = 1;
      stack.push(start);
      while (stack.length) {
        const i = stack.pop()!;
        const [x, y] = [i % W, Math.floor(i / W)];
        cells.push(i);
        a0 = Math.min(a0, x);
        a1 = Math.max(a1, x);
        b0 = Math.min(b0, y);
        b1 = Math.max(b1, y);
        if (k === 2) sum += depth[i];
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = nx + ny * W;
          if (done[j] || kind(j) !== k || (k === 2 && Math.abs(depth[j] - depth[i]) > 0.02)) continue;
          done[j] = 1;
          stack.push(j);
        }
      }
      const [w, h] = [(a1 - a0 + 1) * CELL, (b1 - b0 + 1) * CELL];
      if (w < 0.3 || h < 0.3 || w > 6.5 || h > 6 || (edge && k === 2)) continue;
      if (cells.length / ((a1 - a0 + 1) * (b1 - b0 + 1)) < 0.7) continue;
      // Cercado pela parede dos dois lados e em cima.
      const inside = new Set(cells);
      const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && depth[x + y * W] <= FLAT;
      let [left, right, rows] = [0, 0, 0];
      for (let y = b0; y <= b0 + Math.floor((b1 - b0) * 0.6); y++) {
        let [p, q] = [a0, a1];
        while (p <= a1 && !inside.has(p + y * W)) p++;
        while (q >= a0 && !inside.has(q + y * W)) q--;
        if (p > q) continue;
        rows++;
        if (wall(p - 1, y) || wall(p - 2, y)) left++;
        if (wall(q + 1, y) || wall(q + 2, y)) right++;
      }
      const tops: number[] = [];
      let [above, below] = [0, 0];
      for (let x = a0; x <= a1; x++) {
        let [p, q] = [b1, b0];
        while (p >= b0 && !inside.has(x + p * W)) p--;
        while (q <= b1 && !inside.has(x + q * W)) q++;
        tops.push(p);
        if (wall(x, p + 1) || wall(x, p + 2)) above++;
        if (wall(x, q - 1) || wall(x, q - 2)) below++;
      }
      if (left < rows * 0.7 || right < rows * 0.7 || above < tops.length * 0.7) continue;
      const at = (f: number) => tops[Math.min(tops.length - 1, Math.floor(f * tops.length))];
      const rise = (at(0.5) - (at(0.04) + at(0.96)) / 2) * CELL;
      const even = Math.abs(at(0.12) - at(0.88)) * CELL < 0.12;
      const mid = u0 + ((a0 + a1 + 1) / 2) * step;
      const bottom = v0 + b0 * step;
      const p: [number, number, number] = [mid * R[0] + base * N[0], bottom, mid * R[1] + base * N[1]];
      const floor = floorAt(p[0] + N[0] * 0.5 * metre, bottom + 0.35 * metre, p[2] + N[1] * 0.5 * metre);
      found.push({
        at: p, yaw: Math.atan2(N[0], N[1]), w, h, depth: k === 2 ? sum / cells.length : BACK, arch: even && rise > 0.08 ? rise : 0,
        kind: k === 2 ? 'blind' : 'hole', sill: floor === null ? null : (bottom - floor) / metre, lip: below / tops.length, seen: g.seen,
      });
    }
  }
}
