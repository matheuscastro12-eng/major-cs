// Frestas da malha decimada: calçada sem a face do meio-fio e parede que não chega ao chão. Por elas se via o vazio escuro
// de baixo do mapa. Aqui só se acha onde estão; o compositor assenta pedra em cima.
import * as THREE from 'three';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import type { Vec3 } from '../../src/v3/engine/render3d/dressing/kit.ts';
import { FACE } from './openings.ts';
import type { WallFace } from './openings.ts';

/** Beirada de piso com outro piso mais baixo na frente: meio-fio, degrau, borda de rampa. */
export interface Rim {
  a: Vec3;
  b: Vec3;
  /** Para onde é mais baixo, no plano do chão. */
  n: [number, number];
  /** Quanto desce em cada ponta, em metros. */
  drop: [number, number];
  /** Parte do comprimento sem face vertical na malha, 0..1. */
  bare: number;
  /** Quanto o piso de cima continua para trás, até 1,2 m. */
  back: number;
  long: number;
}

export interface GapInput {
  pos: Float32Array;
  open: Uint8Array;
  seen: Uint8Array;
  /** Triângulos que saíram da malha. */
  hidden: Uint8Array;
  metre: number;
  walk: ArrayLike<number>;
}

/** Só o que se desenha: o resto não tapa a vista. Casa de meia unidade, porque aqui quase todo raio é curto. */
export function drawnRay({ pos, open, hidden }: Pick<GapInput, 'pos' | 'open' | 'hidden'>, more: ArrayLike<number> = [], sided = false): MeshRay {
  const kept: number[] = [];
  for (let t = 0; t < hidden.length; t++) if (!hidden[t] && (open[t * 2] || open[t * 2 + 1])) kept.push(t);
  const drawn = new Float32Array(kept.length * 9 + more.length);
  kept.forEach((t, i) => drawn.set(pos.subarray(t * 9, t * 9 + 9), i * 9));
  drawn.set(more, kept.length * 9);
  // Com `sided`, o lado que não se desenha deixa o raio passar, como deixa o olho.
  const seen = sided ? new Uint8Array(drawn.length / 9).fill(3) : null;
  if (seen) kept.forEach((t, i) => { seen[i] = (open[t * 2] ? 1 : 0) | (open[t * 2 + 1] ? 2 : 0); });
  return new MeshRay(drawn, 0.5, seen);
}

/** Beirada mais alta que ganha pedra na frente, em metros: a plataforma do bomb A da Inferno tem 0,75. */
const TALL = 1.3;

const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];

/** Desnível que só ganha pedra quando se joga embaixo, em metros. Mais baixo que isso é calçada e degrau. */
const LOW = 0.75;

export function findRims({ pos, open, seen, hidden, metre, walk, played: onFoot }: GapInput & { played?: ArrayLike<number> }, ray: MeshRay): Rim[] {
  const m = metre;
  const down = (x: number, y: number, z: number, reach: number): number | null => {
    const t = ray.hit({ x, y, z }, { x, y: y - reach, z });
    return t === null ? null : y - reach * t;
  };
  // Só perto de onde se anda: casas de 1 m.
  const near = new Set<number>();
  const cell = (v: number) => Math.round(v / m);
  for (let c = 0; c < walk.length; c += 3) near.add((cell(walk[c]) + 512) * 1024 + cell(walk[c + 2]) + 512);
  const played = (x: number, z: number) => near.has((cell(x) + 512) * 1024 + cell(z) + 512);
  // Alturas em que se joga, na mesma casa de 1 m: a beirada da rua para o vão de baixo da plataforma não se vê.
  const trod = new Map<number, Set<number>>();
  for (let c = 0; c < walk.length; c += 3) {
    if (onFoot && !onFoot[c / 3]) continue;
    const at = (cell(walk[c]) + 512) * 1024 + cell(walk[c + 2]) + 512;
    const list = trod.get(at) ?? new Set<number>();
    trod.set(at, list.add(Math.round((walk[c + 1] / m) * 10)));
  }
  const walked = (x: number, y: number, z: number) => [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => {
    const list = trod.get((cell(x) + a + 512) * 1024 + cell(z) + b + 512);
    return !!list && [-1, 0, 1].some((o) => list.has(Math.round((y / m) * 10) + o));
  }));

  interface Piece { a: Vec3; b: Vec3; n: [number, number]; drop: [number, number] }
  const pieces: Piece[] = [];
  for (let t = 0; t < hidden.length; t++) {
    if (hidden[t]) continue;
    const p = (v: number): Vec3 => [pos[t * 9 + v * 3], pos[t * 9 + v * 3 + 1], pos[t * 9 + v * 3 + 2]];
    const [p0, p1, p2] = [p(0), p(1), p(2)];
    const ny = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
    const nx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
    const nz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    const size = Math.hypot(nx, ny, nz);
    if (size < 1e-7 || Math.abs(ny) / size < 0.82) continue;
    const side = t * 2 + (ny > 0 ? 0 : 1);
    if (!open[side] || !seen[side]) continue;
    for (const [a, b, c] of [[p0, p1, p2], [p1, p2, p0], [p2, p0, p1]]) {
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
      const l = Math.hypot(dx, dz);
      if (l < 0.1 * m || !played((a[0] + b[0]) / 2, (a[2] + b[2]) / 2)) continue;
      let n: [number, number] = [dz / l, -dx / l];
      if ((c[0] - a[0]) * n[0] + (c[2] - a[2]) * n[1] > 0) n = [-n[0], -n[1]];
      const drops: number[] = [];
      for (const k of [0.15, 0.5, 0.85]) {
        const q: Vec3 = [a[0] + dx * k, a[1] + (b[1] - a[1]) * k, a[2] + dz * k];
        // Parede logo ali: não é beirada.
        if (ray.hit({ x: q[0] - n[0] * 0.04 * m, y: q[1] + 0.09 * m, z: q[2] - n[1] * 0.04 * m }, { x: q[0] + n[0] * 0.14 * m, y: q[1] + 0.09 * m, z: q[2] + n[1] * 0.14 * m }) !== null) continue;
        // Piso mais alto logo na frente: a beirada que conta é a dele, com o meio-fio virado para cá.
        if ([0.05, 0.12].some((o) => (down(q[0] + n[0] * o * m, q[1] + 0.7 * m, q[2] + n[1] * o * m, 0.68 * m) ?? -1e9) > q[1] + 0.03 * m)) continue;
        // A folga pega a fresta estreita entre os dois pisos.
        const levels = [0.03, 0.1].map((o) => down(q[0] + n[0] * o * m, q[1] + 0.08 * m, q[2] + n[1] * o * m, (TALL + 0.1) * m));
        const low = levels[1] ?? levels[0];
        if (levels[0] !== null && q[1] - levels[0] < 0.05 * m) continue;
        if (low === null) continue;
        const d = (q[1] - low) / m;
        if (d > 0.055 && d < TALL && (d < LOW - 0.05 || walked(q[0] + n[0] * 0.3 * m, low, q[2] + n[1] * 0.3 * m))) drops.push(d);
      }
      if (drops.length < 2) continue;
      const d = median(drops);
      // Sentido fixo: a normal fica à direita de quem vai de a para b.
      const way = dz * n[0] - dx * n[1] > 0;
      pieces.push({ a: way ? a : b, b: way ? b : a, n, drop: [d, d] });
    }
  }

  // ── Junta os pedaços da mesma linha ──
  const along = (r: Piece, q: Vec3) => (q[0] - r.a[0]) * -r.n[1] + (q[2] - r.a[2]) * r.n[0];
  const span = (r: Piece) => Math.abs(along(r, r.b));
  pieces.sort((x, y) => span(y) - span(x));
  const lines: Piece[] = [];
  for (const q of pieces) {
    let grown = false;
    for (const r of lines) {
      if (r.n[0] * q.n[0] + r.n[1] * q.n[1] < 0.998) continue;
      if (Math.abs((q.a[0] - r.a[0]) * r.n[0] + (q.a[2] - r.a[2]) * r.n[1]) > 0.05 * m || Math.abs((q.b[0] - r.a[0]) * r.n[0] + (q.b[2] - r.a[2]) * r.n[1]) > 0.05 * m) continue;
      const end = along(r, r.b);
      const [s, e] = [along(r, q.a), along(r, q.b)].sort((x, y) => x - y);
      const [lo, hi] = [Math.min(0, end), Math.max(0, end)];
      if (s > hi + 0.3 * m || e < lo - 0.3 * m) continue;
      const slope = end ? (r.b[1] - r.a[1]) / end : 0;
      const off = [q.a, q.b].map((v) => Math.abs(v[1] - (r.a[1] + slope * along(r, v))));
      if (Math.max(...off) > 0.06 * m) continue;
      const points = [r.a, r.b, q.a, q.b].sort((x, y) => along(r, x) - along(r, y));
      const flip = end < 0;
      const drop = (r.drop[0] + q.drop[0]) / 2;
      Object.assign(r, { a: flip ? points[3] : points[0], b: flip ? points[0] : points[3], drop: [drop, drop] });
      grown = true;
      break;
    }
    if (!grown) lines.push({ ...q });
  }

  // ── Mede cada linha ──
  const rims: Rim[] = [];
  for (const r of lines) {
    const long = Math.hypot(r.b[0] - r.a[0], r.b[2] - r.a[2]) / m;
    if (long < 0.3) continue;
    const spots = Math.max(3, Math.round(long / 0.3));
    let [bare, count] = [0, 0];
    const drops: [number, number][] = [];
    const backs: number[] = [];
    for (let i = 0; i < spots; i++) {
      const k = (i + 0.5) / spots;
      const q: Vec3 = [r.a[0] + (r.b[0] - r.a[0]) * k, r.a[1] + (r.b[1] - r.a[1]) * k, r.a[2] + (r.b[2] - r.a[2]) * k];
      const low = down(q[0] + r.n[0] * 0.12 * m, q[1] + 0.05 * m, q[2] + r.n[1] * 0.12 * m, (TALL + 0.1) * m);
      if (low === null || q[1] - low < 0.04 * m) continue;
      const d = (q[1] - low) / m;
      if (d > TALL + 0.05) continue;
      drops.push([k, d]);
      count++;
      // Há face entre os dois pisos? Olha de frente em três alturas.
      const miss = [0.2, 0.5, 0.8].some((h) => {
        const y = low + (q[1] - low) * h;
        const t = ray.hit({ x: q[0] + r.n[0] * 0.2 * m, y, z: q[2] + r.n[1] * 0.2 * m }, { x: q[0] - r.n[0] * 0.12 * m, y, z: q[2] - r.n[1] * 0.12 * m });
        return t === null;
      });
      if (miss) bare++;
      let back = 0.1;
      while (back < 1.2) {
        const y = down(q[0] - r.n[0] * back * m, q[1] + 0.35 * m, q[2] - r.n[1] * back * m, 0.8 * m);
        if (y === null || Math.abs(y - q[1]) > (0.05 + back * 0.12) * m) break;
        back += 0.1;
      }
      backs.push(back);
    }
    if (!count) continue;
    const third = (from: number, to: number) => { const list = drops.filter(([k]) => k >= from && k <= to).map(([, d]) => d); return list.length ? median(list) : null; };
    const mid = median(drops.map(([, d]) => d));
    const deep = Math.max(...drops.map(([, d]) => d));
    // Frente de plataforma: a pedra desce até o ponto mais fundo, e o que sobra fica embaixo do piso.
    rims.push({ a: r.a, b: r.b, n: r.n, drop: deep > 0.45 ? [deep, deep] : [third(0, 0.35) ?? mid, third(0.65, 1) ?? mid], bare: bare / count, back: median(backs), long });
  }
  return rims;
}

/** Pé de parede com vão embaixo: trecho em u, piso nas pontas e altura do vão em metros. */
export interface Foot { face: WallFace; u0: number; u1: number; floor: number[]; high: number }

export function findFeet(faces: WallFace[], ray: MeshRay, metre: number): Foot[] {
  const m = metre;
  const out: Foot[] = [];
  const s = FACE * m;
  for (const f of faces) {
    if (!f.seen) continue;
    let run: { from: number; floor: number[]; high: number } | null = null;
    const close = (i: number) => {
      if (run) out.push({ face: f, u0: f.u0 + run.from * s, u1: f.u0 + i * s, floor: run.floor, high: run.high });
      run = null;
    };
    for (let i = 0; i < f.cols; i++) {
      const u = f.u0 + (i + 0.5) * s;
      // O piso medido a 5 cm da parede: o guardado na face é o de meio metro à frente, e a rampa muda no caminho.
      const guess = f.floor[i];
      let high = 0;
      let floor = NaN;
      if (!Number.isNaN(guess) && Math.abs(guess - f.v0) < 1.4 * m) {
        const out3 = [0.06, 0.16].map((o) => {
          const [x, z] = [u * f.r[0] + (f.base + o * m) * f.n[0], u * f.r[1] + (f.base + o * m) * f.n[1]];
          const t = ray.hit({ x, y: guess + 0.45 * m, z }, { x, y: guess - 0.7 * m, z });
          return t === null ? null : guess + 0.45 * m - t * 1.15 * m;
        });
        floor = out3[0] !== null && Math.abs(out3[0] - guess) < 0.45 * m ? out3[0] : out3[1] !== null && Math.abs(out3[1] - guess) < 0.45 * m ? out3[1] : guess;
        for (let h = 0.02; h < 0.6; h += 0.05) {
          const y = floor + h * m;
          const [x, z] = [u * f.r[0] + (f.base + 0.25 * m) * f.n[0], u * f.r[1] + (f.base + 0.25 * m) * f.n[1]];
          const t = ray.hit({ x, y, z }, { x: x - f.n[0] * 0.37 * m, y, z: z - f.n[1] * 0.37 * m });
          if (t === null) high = h + 0.05; else if (h > 0.1) break;
        }
        // Acima do vão tem de haver parede: senão é porta ou passagem.
        if (high > 0.5) high = 0;
      }
      if (!high) { close(i); continue; }
      if (run && Math.abs(run.floor[run.floor.length - 1] - floor) > 0.2 * m) close(i);
      run ??= { from: i, floor: [], high: 0 };
      run.floor.push(floor);
      run.high = Math.max(run.high, high);
    }
    close(f.cols);
  }
  return out;
}

/** Rasgo no piso: casa sem chão entre dois pisos, ou entre o piso e uma parede. */
export interface Hole { x: number; z: number; y: number }

/** Neste nível já há o tampo de um caixote ou de uma mureta (`pieces`)? O remendo por cima dele passava da borda. */
export const onLid = ({ x, y, z }: Hole, pieces: MeshRay, metre: number): boolean => pieces.hit({ x, y: y + 0.12 * metre, z }, { x, y: y - 0.12 * metre, z }) !== null;

/** Junta casas vizinhas da mesma altura em placas de até `piece` casas de lado: x0, z0, x1, z1 e a altura. */
export function quilt(cells: Hole[], cell: number, piece: number): [x0: number, z0: number, x1: number, z1: number, y: number][] {
  if (!cells.length) return [];
  const [x0, z0] = [cells[0].x, cells[0].z];
  const left = new Map(cells.map((c) => [`${Math.round((c.x - x0) / cell)},${Math.round((c.z - z0) / cell)},${Math.round(c.y * 100)}`, c]));
  const out: ReturnType<typeof quilt> = [];
  for (const c of cells) {
    const [i, k, level] = [Math.round((c.x - x0) / cell), Math.round((c.z - z0) / cell), Math.round(c.y * 100)];
    if (!left.has(`${i},${k},${level}`)) continue;
    let [w, h] = [1, 1];
    while (h < piece && left.has(`${i},${k + h},${level}`)) h++;
    while (w < piece && Array.from({ length: h }, (_, q) => left.has(`${i + w},${k + q},${level}`)).every(Boolean)) w++;
    for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) left.delete(`${i + a},${k + b},${level}`);
    out.push([c.x - cell / 2, c.z - cell / 2, c.x + (w - 0.5) * cell, c.z + (h - 0.5) * cell, c.y]);
  }
  return out;
}

/**
 * Parte de cada beirada do chão andável e avança para as casas vazias vizinhas. Só fica o que tem piso ou parede dos dois
 * lados: borda de sacada e de telhado também caem no vazio, e ali não falta nada. `bare` são as casas em que se pisa (`played`)
 * sem nada desenhado embaixo do pé, mesmo que falte só um canto.
 */
export function findHoles({ metre, walk, played }: Pick<GapInput, 'metre' | 'walk'> & { played?: ArrayLike<number> }, ray: MeshRay, cell: number): { holes: Hole[]; bare: Hole[] } {
  const m = metre;
  const DEEP = 9;
  const key = (i: number, k: number) => (i + 4096) * 8192 + k + 4096;
  const [x0, z0] = [walk[0], walk[2]];
  const floor = new Map<number, number[]>();
  for (let c = 0; c < walk.length; c += 3) {
    const at = key(Math.round((walk[c] - x0) / cell), Math.round((walk[c + 2] - z0) / cell));
    const list = floor.get(at);
    if (list) list.push(walk[c + 1]); else floor.set(at, [walk[c + 1]]);
  }
  const NEAR = Array.from({ length: 49 }, (_, i) => [(i % 7) - 3, Math.floor(i / 7) - 3]);
  const WELL = Array.from({ length: 25 }, (_, i) => [(i % 5) - 2, Math.floor(i / 5) - 2]);
  // Onde se joga: bolsão embaixo do piso também tem chão andável, e ele não faz do rasgo um vão de escada.
  const used = new Map<number, number[]>();
  for (let c = 0; c < walk.length; c += 3) {
    if (played && !played[c / 3]) continue;
    const at = key(Math.round((walk[c] - x0) / cell), Math.round((walk[c + 2] - z0) / cell));
    const list = used.get(at);
    if (list) list.push(walk[c + 1]); else used.set(at, [walk[c + 1]]);
  }
  const level = (i: number, k: number, y: number, gap: number) => floor.get(key(i, k))?.some((h) => Math.abs(h - y) < gap * m) ?? false;
  const holes = new Map<string, { i: number; k: number; y: number; step: number }>();
  const id = (i: number, k: number, y: number) => `${i},${k},${Math.round(y / m)}`;
  let front: { i: number; k: number; y: number; step: number }[] = [];
  const spread = (i: number, k: number, y: number, step: number, next: typeof front) => {
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [p, q] = [i + a, k + b];
      if (level(p, q, y, 0.45) || holes.has(id(p, q, y))) continue;
      // Mais embaixo se anda: é vão de escada ou beirada de sacada.
      if (WELL.some(([c, d]) => used.get(key(p + c, q + d))?.some((h) => h < y - 0.45 * m && h > y - 4 * m))) continue;
      const [x, z] = [x0 + p * cell, z0 + q * cell];
      const up = y + 0.25 * m;
      if (ray.hit({ x: x0 + i * cell, y: up, z: z0 + k * cell }, { x, y: up, z }) !== null) continue;
      const under = ray.hit({ x, y: up, z }, { x, y: y - 0.45 * m, z });
      if (under !== null) {
        // Um passo abaixo também é chão, se há onde pisar nessa altura ali perto: escada.
        const at = up - under * 0.7 * m;
        if (at > y - 0.12 * m || NEAR.some(([c, d]) => level(p + c, q + d, at, 0.12))) continue;
      }
      const h = { i: p, k: q, y, step };
      holes.set(id(p, q, y), h);
      next.push(h);
    }
  };
  for (const [at, heights] of floor) for (const y of heights) spread(Math.floor(at / 8192) - 4096, (at % 8192) - 4096, y, 1, front);
  const bare = new Map<string, Hole>();
  for (let c = 0; c < walk.length / 3; c++) {
    if (played && !played[c]) continue;
    const [x, y, z] = [walk[c * 3], walk[c * 3 + 1], walk[c * 3 + 2]];
    const [i, k] = [Math.round((x - x0) / cell), Math.round((z - z0) / cell)];
    for (let n = 0; n < 9; n++) {
      const [a, b] = [(n % 3) - 1, Math.floor(n / 3) - 1];
      const [p, q] = [x + (a * cell) / 3, z + (b * cell) / 3];
      // Um degrau abaixo ainda é piso: a quina dele cai no meio da casa.
      if (ray.hit({ x: p, y: y + 0.3 * m, z: q }, { x: p, y: y - 0.55 * m, z: q }) !== null) continue;
      // Beirada de plataforma: ali embaixo se joga, e quem tapa a fresta do pé é a pedra da frente (findRims).
      if ((a || b) && WELL.some(([c, d]) => used.get(key(i + c, k + d))?.some((h) => h < y - 0.45 * m && h > y - (TALL + 0.1) * m))) continue;
      // O remendo passa um pouco do rasgo, mas não da beirada: do lado só entra casa no mesmo nível.
      for (const [e, f] of [[0, 0], [a, 0], [0, b], [a, b]]) {
        const level = floor.get(key(i + e, k + f))?.find((h) => Math.abs(h - y) < 0.2 * m);
        if (level !== undefined) bare.set(id(i + e, k + f, level), { x: x + e * cell, z: z + f * cell, y: level });
      }
    }
  }
  while (front.length) {
    const next: typeof front = [];
    for (const h of front) if (h.step < DEEP) spread(h.i, h.k, h.y, h.step + 1, next);
    front = next;
  }
  // Piso que existe mas ninguém pisa também serve de margem. Uma conta por casa.
  const known = new Map<string, boolean>();
  const ground = (p: number, q: number, y: number): boolean => {
    if (level(p, q, y, 0.45)) return true;
    const name = id(p, q, y);
    let is = known.get(name);
    if (is === undefined) {
      const [x, z] = [x0 + p * cell, z0 + q * cell];
      known.set(name, is = ray.hit({ x, y: y + 0.25 * m, z }, { x, y: y - 0.4 * m, z }) !== null);
    }
    return is;
  };
  const solid = (h: { i: number; k: number; y: number }, a: number, b: number): 'chão' | 'parede' | null => {
    const l = Math.hypot(a, b);
    const [x, z, y] = [x0 + h.i * cell, z0 + h.k * cell, h.y + 0.25 * m];
    const reach = (DEEP + 1) * cell;
    const wall = ray.hit({ x, y, z }, { x: x + (a / l) * reach, y, z: z + (b / l) * reach });
    const end = wall === null ? DEEP + 1 : Math.floor(wall * (DEEP + 1));
    for (let d = 1; d <= end; d++) {
      const [p, q] = [h.i + Math.round((a / l) * d), h.k + Math.round((b / l) * d)];
      if (ground(p, q, h.y)) return 'chão';
      // Plataforma: a frente dela ganha pedra (findRims).
      if (used.get(key(p, q))?.some((v) => v > h.y && v < h.y + TALL * m)) return 'parede';
    }
    return wall === null ? null : 'parede';
  };
  const out: Hole[] = [];
  for (const h of holes.values()) {
    const held = [[1, 0], [0, 1], [1, 1], [1, -1]].map(([a, b]) => [solid(h, a, b), solid(h, -a, -b)]).filter(([s, t]) => s && t);
    if (held.length < 2 || !held.some((pair) => pair.includes('chão'))) continue;
    // Entre a calçada e a rua vale o nível da rua: a face do degrau fica por conta do meio-fio.
    let y = h.y;
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (const v of floor.get(key(h.i + a, h.k + b)) ?? []) if (v < y && h.y - v < 0.4 * m) y = v;
    out.push({ x: x0 + h.i * cell, z: z0 + h.k * cell, y });
  }
  // Entre a plataforma e a rua o mesmo rasgo aparece nos dois níveis: fica o de baixo, e a plataforma ganha pedra na frente.
  const column = (h: Hole) => `${h.x},${h.z}`;
  const under = new Map<string, number[]>();
  for (const h of out) {
    const list = under.get(column(h));
    if (list) list.push(h.y); else under.set(column(h), [h.y]);
  }
  const lowest = out.filter((h) => !under.get(column(h))!.some((y) => y < h.y - 0.2 * m && y > h.y - TALL * m));
  return { holes: lowest, bare: [...bare.values()] };
}

/**
 * Aparas no meio do caminho: triângulo pequeno que passa do piso com o próprio piso inteiro logo embaixo. A decimação deixou
 * assim o que era pedra e areia no chão; tirar não abre buraco nenhum.
 */
export function findFlaps({ pos, open, hidden, metre, walk }: Omit<GapInput, 'seen'>, cell: number): number[] {
  const m = metre;
  const key = (x: number, z: number, i = 0, k = 0) => (Math.round(x / cell) + i + 4096) * 8192 + Math.round(z / cell) + k + 4096;
  const floor = new Map<number, number[]>();
  for (let c = 0; c < walk.length; c += 3) {
    const at = key(walk[c], walk[c + 2]);
    const list = floor.get(at);
    if (list) list.push(walk[c + 1]); else floor.set(at, [walk[c + 1]]);
  }
  /** Quanto o ponto passa do piso mais alto em volta, ou null fora de onde se anda. */
  const above = (x: number, y: number, z: number): number | null => {
    let best: number | null = null;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const h of floor.get(key(x, z, i, k)) ?? []) if (h < y + 0.3 * m && h > y - 0.8 * m && (best === null || h > best)) best = h;
    return best === null ? null : (y - best) / m;
  };
  const list: number[] = [];
  for (let t = 0; t < hidden.length; t++) {
    if (hidden[t] || !(open[t * 2] || open[t * 2 + 1])) continue;
    const p = [0, 1, 2].map((v) => [pos[t * 9 + v * 3], pos[t * 9 + v * 3 + 1], pos[t * 9 + v * 3 + 2]]);
    const [u, v] = [p[1], p[2]].map((q) => q.map((c, k) => c - p[0][k]));
    if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2 > 0.7 * m * m) continue;
    const mid = above((p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3, (p[0][2] + p[1][2] + p[2][2]) / 3);
    if (mid === null || mid < 0.008) continue;
    const high = p.map((q) => above(q[0], q[1], q[2]));
    if (high.some((h) => h === null) || Math.max(...(high as number[])) < 0.03) continue;
    // Em pé: só o que tem piso dos dois lados. Pé de parede tem de um lado só, e tirar dali abre um buraco.
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const flat = Math.hypot(n[0], n[2]);
    if (flat > 0.7 * Math.hypot(...n)) {
      const c = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3);
      if ([1, -1].some((s) => [0.35, 0.7].some((far) => { const h = above(c[0] + (n[0] / flat) * far * m * s, c[1], c[2] + (n[2] / flat) * far * m * s); return h === null || h < -0.25; }))) continue;
    }
    list.push(t);
  }
  // Presa por uma beirada alta a algo que fica, é o tampo de um murinho ou de um banco: tirar deixaria a peça aberta.
  const cut = new Set(list);
  const name = (t: number, v: number) => [0, 1, 2].map((k) => Math.round(pos[t * 9 + v * 3 + k] * 400)).join();
  const beside = new Map<string, number[]>();
  for (let t = 0; t < hidden.length; t++) if (!hidden[t] && (open[t * 2] || open[t * 2 + 1])) for (let v = 0; v < 3; v++) {
    const key = [name(t, v), name(t, (v + 1) % 3)].sort().join('|');
    const known = beside.get(key);
    if (known) known.push(t); else beside.set(key, [t]);
  }
  const held = (t: number) => [0, 1, 2].some((v) => {
    const w = (v + 1) % 3;
    if (![v, w].every((q) => (above(pos[t * 9 + q * 3], pos[t * 9 + q * 3 + 1], pos[t * 9 + q * 3 + 2]) ?? 0) > 0.03)) return false;
    return beside.get([name(t, v), name(t, w)].sort().join('|'))!.some((o) => o !== t && !cut.has(o));
  });
  for (let turn = 0, more = true; more && turn < 20; turn++) {
    more = false;
    for (const t of [...cut]) if (held(t)) { cut.delete(t); more = true; }
  }
  const without = hidden.slice();
  for (const t of cut) without[t] = 1;
  const ray = drawnRay({ pos, open, hidden: without }, [], true);
  return [...cut].filter((t) => [[0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [1 / 3, 1 / 3, 1 / 3]].every((w) => {
    const [x, y, z] = [0, 1, 2].map((k) => w[0] * pos[t * 9 + k] + w[1] * pos[t * 9 + 3 + k] + w[2] * pos[t * 9 + 6 + k]);
    // O que fica embaixo tem de ser o piso: o teto do andar de baixo também está perto, e por ele a Library ficou sem chão.
    const reach = Math.max(0, above(x, y, z) ?? 0) + 0.06;
    return ray.hit({ x, y: y + 0.004 * m, z }, { x, y: y - reach * m, z }) !== null;
  }));
}

/** Os pedaços soltos da malha, ligados por canto, com menos de `area` metros quadrados. */
function piecesOf(pos: Float32Array, metre: number, area: number): number[][] {
  const n = pos.length / 9;
  const parent = Uint32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const corner = new Map<string, number>();
  for (let t = 0; t < n; t++) for (let v = 0; v < 3; v++) {
    const key = `${Math.round(pos[t * 9 + v * 3] * 400)},${Math.round(pos[t * 9 + v * 3 + 1] * 400)},${Math.round(pos[t * 9 + v * 3 + 2] * 400)}`;
    const other = corner.get(key);
    if (other === undefined) corner.set(key, t); else parent[find(t)] = find(other);
  }
  const size = new Float32Array(n);
  for (let t = 0; t < n; t++) size[find(t)] += Math.hypot(...crossOf(pos, t)) / 2 / metre / metre;
  const pieces = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    const root = find(t);
    if (size[root] >= area) continue;
    const piece = pieces.get(root);
    if (piece) piece.push(t); else pieces.set(root, [t]);
  }
  return [...pieces.values()];
}

/** A normal de um triângulo, do tamanho de duas vezes a área dele. */
const crossOf = (pos: ArrayLike<number>, t: number): Vec3 => {
  const [u, v] = [3, 6].map((o) => [0, 1, 2].map((k) => pos[t * 9 + o + k] - pos[t * 9 + k]));
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

/** Lascas: pedaços soltos da malha com menos de `area` metros quadrados, que a decimação torceu. */
export const findScraps = (pos: Float32Array, metre: number, area: number): number[] => piecesOf(pos, metre, area).flat().sort((a, b) => a - b);

/** Chapa solta: entre estes tamanhos, a esta altura do chão e com este tanto de ar em volta, em metros. Menor que isto é luminária ou placa. */
const PANE = { least: 1, most: 4, high: 2.5, air: 0.12 };

/**
 * Chapas em pé, de um lado só, que não encostam em nada e pairam no alto: a frente de uma peça de que a malha perdeu o resto. No bomb A
 * da Ancient uma delas virava um remendo de outra pedra a um metro do paredão. Faixa e placa penduradas têm os dois lados, e ficam.
 * Saem do desenho; para a bala continuam lá.
 */
export function lonePanes({ pos, metre: m, walk }: Pick<GapInput, 'pos' | 'metre' | 'walk'>, ray: MeshRay): number[] {
  return piecesOf(pos, m, PANE.most).filter((piece) => {
    const own = new Set(piece);
    const sides = piece.map((t) => crossOf(pos, t));
    const [a, b, c] = [0, 1, 2].map((k) => sides.reduce((s, n) => s + n[k], 0));
    const long = Math.hypot(a, b, c);
    if (long / 2 < PANE.least * m * m || Math.abs(b) / long > 0.2) return false;
    const [nx, ny, nz] = [a / long, b / long, c / long];
    if (sides.some(([x, y, z]) => x * nx + y * ny + z * nz < 0)) return false;
    const corners = piece.flatMap((t) => [0, 1, 2].map((v): Vec3 => [pos[t * 9 + v * 3], pos[t * 9 + v * 3 + 1], pos[t * 9 + v * 3 + 2]]));
    const base = corners[0][0] * nx + corners[0][1] * ny + corners[0][2] * nz;
    if (corners.some(([x, y, z]) => Math.abs(x * nx + y * ny + z * nz - base) > 0.02 * m)) return false;
    const low = Math.min(...corners.map(([, y]) => y));
    const [cx, cz] = [0, 2].map((k) => corners.reduce((s, p) => s + p[k], 0) / corners.length);
    const floors: number[] = [];
    for (let i = 0; i < walk.length; i += 3) if (walk[i + 1] < low + 0.3 * m && Math.hypot(walk[i] - cx, walk[i + 2] - cz) < 4 * m) floors.push(walk[i + 1]);
    if (!floors.length || floors.some((y) => low - y < PANE.high * m)) return false;
    // De cada canto, seis raios curtos: o que ela acha tem de ser ela mesma.
    return corners.every(([x, y, z]) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].every(([dx, dy, dz]) => {
      const at = (k: number) => ({ x: x + dx * k * m, y: y + dy * k * m, z: z + dz * k * m });
      return ray.hit(at(0.004), at(PANE.air)) === null || own.has(ray.last);
    }));
  }).flat();
}

/**
 * Das lascas, as que saem de cena. Ficam os remendos da malha (de `filled` em diante) e o pedaço de chão sem outro logo embaixo:
 * sem eles a rua abre buraco.
 */
export function looseScraps({ pos, open, metre: m, walk }: Omit<GapInput, 'seen' | 'hidden'>, scraps: number[], cell: number, filled: number): number[] {
  const floor = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.round(x / cell)},${Math.round(z / cell)}`;
  for (let c = 0; c < walk.length; c += 3) {
    const at = key(walk[c], walk[c + 2]);
    const list = floor.get(at);
    if (list) list.push(walk[c + 1]); else floor.set(at, [walk[c + 1]]);
  }
  const without = new Uint8Array(pos.length / 9);
  for (const t of scraps) without[t] = 1;
  const ray = drawnRay({ pos, open, hidden: without });
  return scraps.filter((t) => t < filled && ![[0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [1 / 3, 1 / 3, 1 / 3]].some((w) => {
    const [x, y, z] = [0, 1, 2].map((k) => w[0] * pos[t * 9 + k] + w[1] * pos[t * 9 + 3 + k] + w[2] * pos[t * 9 + 6 + k]);
    const walked = [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => floor.get(key(x + a * cell, z + b * cell))?.some((h) => Math.abs(h - y) < 0.06 * m)));
    return walked && ray.hit({ x, y: y + 0.03 * m, z }, { x, y: y - 0.08 * m, z }) === null;
  }));
}

/** Fresta em pé: o triângulo da parede de onde ela parte, o lado de quem olha e, de baixo para cima, as pontas da tira que a fecha. */
export interface Crack { t: number; n: Vec3; strip: [near: Vec3, far: Vec3][] }

/** Vão mais largo que isto é porta, janela ou passagem, e dos dois lados dele tem de haver este tanto de vazio, em metros. */
const [CRACK, BEYOND] = [0.42, 0.9];
/** Altura menor que esta, somando as tiras que se emendam, é lasca de quina e fica como está, em metros. */
const SHORT = 0.5;
/** Para onde se procura a parede do outro lado: seno e cosseno a partir do plano da primeira, de 15 em 15 graus. */
const FAN = [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75].map((d) => [Math.sin((d * Math.PI) / 180), Math.cos((d * Math.PI) / 180)]);

/**
 * Fresta entre dois pedaços de parede, por onde se via o céu e a rua do outro lado. Parte de cada quina em pé e procura o
 * que está logo adiante: outro pedaço da mesma parede, a que cruza a frente ou a que corre um pouco mais ao fundo.
 */
export function findCracks({ pos, open, seen, hidden, metre: m }: Omit<GapInput, 'walk'>, ray: MeshRay): Crack[] {
  /** Distância até o que se desenha no caminho, entre `from` e `to` metros de `p`. */
  const hits = (p: THREE.Vector3, d: THREE.Vector3, from: number, to: number): number | null => {
    const [a, b] = [from, to].map((s) => ({ x: p.x + d.x * s * m, y: p.y + d.y * s * m, z: p.z + d.z * s * m }));
    const k = ray.hit(a, b);
    return k === null ? null : from + (to - from) * k;
  };
  const out: Crack[] = [];
  // Onde já há tira, de 10 em 10 cm: a outra beirada da mesma fresta acharia a mesma.
  const taken = new Set<number>();
  const place = (p: THREE.Vector3, a = 0, c = 0) => (Math.round(p.x / m / 0.15) + a + 4096) * 2 ** 26 + (Math.round(p.y / m / 0.1) + 1024) * 2 ** 13 + Math.round(p.z / m / 0.15) + c + 4096;
  const mark = (a: Vec3, b: Vec3) => {
    const cuts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / m / 0.08));
    for (let i = 0; i <= cuts; i++) taken.add(place(q.fromArray(a).lerp(p.fromArray(b), i / cuts)));
  };
  const near = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((c) => [a, c]));
  interface Spot { k: number; near: THREE.Vector3; far: THREE.Vector3 }
  const [A, B, C, n, up, side, p, q] = Array.from({ length: 8 }, () => new THREE.Vector3());
  /** O ponto mais perto de `p` do outro lado da fresta, se por ela se vê o que há atrás. */
  const across = (): THREE.Vector3 | null => {
    let best = CRACK;
    const far = new THREE.Vector3();
    let found = false;
    for (const [sin, cos] of FAN) {
      const d = hits(p, q.copy(side).multiplyScalar(cos).addScaledVector(n, sin), 0.004, best);
      if (d === null) continue;
      best = d;
      far.copy(p).addScaledVector(q, d * m);
      found = true;
    }
    // Outro pedaço no mesmo plano, um dedo mais fundo ou mais raso: ali o raio de lado passa rente.
    for (let s = 0.03; s < best; s += 0.03) {
      const d = hits(q.copy(p).addScaledVector(side, s * m), n, 0.16, -0.16);
      if (d === null) continue;
      far.copy(p).addScaledVector(side, s * m).addScaledVector(n, d * m);
      found = true;
      break;
    }
    if (!found) return null;
    const chord = far.clone().sub(p);
    const out = chord.clone().cross(up).normalize();
    // Sulco com fundo logo atrás é relevo da parede.
    if (hits(q.copy(p).addScaledVector(chord, 0.5), out, 0.02, BEYOND) !== null || hits(q, out, -0.02, -BEYOND) !== null) return null;
    return far.addScaledVector(chord.normalize(), 0.03 * m);
  };
  for (let t = 0; t < hidden.length; t++) {
    const face = seen[t * 2] && open[t * 2] ? 1 : seen[t * 2 + 1] && open[t * 2 + 1] ? -1 : 0;
    if (hidden[t] || !face) continue;
    A.fromArray(pos, t * 9);
    n.fromArray(pos, t * 9 + 3).sub(A).cross(p.fromArray(pos, t * 9 + 6).sub(A)).normalize().multiplyScalar(face);
    if (Math.abs(n.y) > 0.3) continue;
    for (let v = 0; v < 3; v++) {
      A.fromArray(pos, t * 9 + v * 3);
      B.fromArray(pos, t * 9 + ((v + 1) % 3) * 3);
      C.fromArray(pos, t * 9 + ((v + 2) % 3) * 3);
      if (A.y > B.y) A.copy(B).sub(B.fromArray(pos, t * 9 + v * 3)).add(B);
      const long = A.distanceTo(B) / m;
      up.copy(B).sub(A).normalize();
      if (long < 0.25 || up.y < 0.7) continue;
      side.copy(n).cross(up).normalize();
      if (side.dot(C.sub(A)) > 0) side.negate();
      const steps = Math.max(2, Math.round(long / 0.2));
      let run: Spot[] = [];
      const close = () => {
        if (run.length < 2) { run = []; return; }
        const strip: [Vec3, Vec3][] = [];
        const put = (spot: Spot, lift: number) => {
          const by = up.clone().multiplyScalar(lift * long * m);
          strip.push([spot.near.clone().add(by).toArray(), spot.far.clone().add(by).toArray()]);
        };
        put(run[0], -0.5 / steps);
        // Entre as pontas só fica o ponto em que a fresta muda de rumo.
        let from = run[0];
        for (let i = 1; i < run.length - 1; i++) {
          const next = run[i + 1];
          if (run[i].far.distanceTo(q.copy(from.far).lerp(next.far, (run[i].k - from.k) / (next.k - from.k))) > 0.015 * m) { put(run[i], 0); from = run[i]; }
        }
        put(run[run.length - 1], 0.5 / steps);
        for (let i = 0; i + 1 < strip.length; i++) for (const end of [0, 1] as const) mark(strip[i][end], strip[i + 1][end]);
        out.push({ t, n: n.toArray(), strip });
        run = [];
      };
      for (let i = 0; i < steps; i++) {
        const k = (i + 0.5) / steps;
        p.copy(A).lerp(B, k);
        const air = hits(q.copy(p).addScaledVector(side, 0.012 * m), n, 0.1, -0.1) === null;
        // Poste de grade não é parede: a fresta entre um e outro fica.
        const wall = air && [0.15, 0.32].every((s) => hits(q.copy(p).addScaledVector(side, -s * m), n, 0.06, -0.06) !== null);
        const far = wall && !near.some(([a, c]) => taken.has(place(p, a, c))) ? across() : null;
        if (!far) { close(); continue; }
        // A ponta de cá entra um dedo atrás da parede, e a de lá atravessa a outra.
        run.push({ k, near: p.clone().addScaledVector(side, -0.03 * m).addScaledVector(n, -0.01 * m), far });
      }
      close();
    }
  }
  // Tiras que se emendam contam juntas.
  const ends = out.map(({ strip }) => [strip[0], strip[strip.length - 1]].map(([a, b]) => a.map((v, k) => (v + b[k]) / 2 / m)));
  const joined = (i: number, j: number) => {
    const [a, b] = [ends[i], ends[j]];
    return Math.hypot(a[0][0] - b[0][0], a[0][2] - b[0][2]) < 0.35 && a[0][1] < b[1][1] + 0.15 && b[0][1] < a[1][1] + 0.15;
  };
  const height = ends.map(([low, high]) => high[1] - low[1]);
  return out.filter((_, i) => height.reduce((s, h, j) => s + (j === i || joined(i, j) ? h : 0), 0) >= SHORT);
}
