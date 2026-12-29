// Raio contra a malha do mapa por uma árvore de caixas. A engine atira milhares por round, e a grade do meshRay.ts,
// feita para a cena, custa dez vezes mais por raio. Sem three e sem DOM.
import * as exact from '../exact.ts';

/** Triângulos por folha. */
const LEAF = 4;
const BINS = 12;

/** A árvore pronta, só vetores: pode ser montada num worker (offThread.ts) e atravessar para a tela sem cópia. */
export interface RayParts {
  /** Seis por nó: mínimo e máximo. O filho da esquerda é sempre o nó seguinte. */
  box: Float32Array;
  /** Dois por nó: na folha, primeiro triângulo e quantos; no galho, filho da direita e -(eixo + 1). */
  link: Int32Array;
  /** Nove por triângulo, na ordem das folhas: um canto e as duas arestas. */
  tri: Float32Array;
}

/** `tris` são triângulos soltos, nove números cada, multiplicados por `scale`. */
export function growRays(tris: ArrayLike<number>, scale = 1): RayParts {
  const total = Math.floor(tris.length / 9);
  const lo = new Float32Array(total * 3);
  const hi = new Float32Array(total * 3);
  const mid = new Float32Array(total * 3);
  const order = new Uint32Array(total);
  let n = 0;
  for (let t = 0; t < total; t++) {
    const i = t * 9;
    const [ux, uy, uz] = [tris[i + 3] - tris[i], tris[i + 4] - tris[i + 1], tris[i + 5] - tris[i + 2]];
    const [vx, vy, vz] = [tris[i + 6] - tris[i], tris[i + 7] - tris[i + 1], tris[i + 8] - tris[i + 2]];
    // Triângulo sem área não para raio nenhum.
    if (exact.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-9) continue;
    order[n++] = t;
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [tris[i + k] * scale, tris[i + 3 + k] * scale, tris[i + 6 + k] * scale];
      lo[t * 3 + k] = Math.min(a, b, c);
      hi[t * 3 + k] = Math.max(a, b, c);
      mid[t * 3 + k] = (lo[t * 3 + k] + hi[t * 3 + k]) / 2;
    }
  }

  const box = new Float32Array(Math.max(1, n * 2) * 6);
  const link = new Int32Array(Math.max(1, n * 2) * 2);
  let nodes = 0;
  const counts = new Uint32Array(BINS);
  const binLo = new Float32Array(BINS * 3);
  const binHi = new Float32Array(BINS * 3);
  const right = new Float32Array(BINS);
  const half = (b: Float32Array, c: Float32Array, i: number) => {
    const [x, y, z] = [c[i] - b[i], c[i + 1] - b[i + 1], c[i + 2] - b[i + 2]];
    return x < 0 ? 0 : x * y + y * z + z * x;
  };
  const build = (from: number, to: number): number => {
    const id = nodes++;
    const b = id * 6;
    const c0 = [Infinity, Infinity, Infinity];
    const c1 = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 3; k++) { box[b + k] = Infinity; box[b + 3 + k] = -Infinity; }
    for (let i = from; i < to; i++) {
      const t = order[i] * 3;
      for (let k = 0; k < 3; k++) {
        if (lo[t + k] < box[b + k]) box[b + k] = lo[t + k];
        if (hi[t + k] > box[b + 3 + k]) box[b + 3 + k] = hi[t + k];
        if (mid[t + k] < c0[k]) c0[k] = mid[t + k];
        if (mid[t + k] > c1[k]) c1[k] = mid[t + k];
      }
    }
    const size = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]];
    const axis = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2;
    if (to - from <= LEAF || !(size[axis] > 1e-6)) {
      link[id * 2] = from;
      link[id * 2 + 1] = to - from;
      return id;
    }
    // Corte pela área das caixas, em doze faixas do eixo mais comprido.
    counts.fill(0);
    binLo.fill(Infinity);
    binHi.fill(-Infinity);
    const binOf = (t: number) => Math.min(BINS - 1, Math.floor(((mid[t * 3 + axis] - c0[axis]) / size[axis]) * BINS));
    for (let i = from; i < to; i++) {
      const t = order[i];
      const f = binOf(t);
      counts[f]++;
      for (let k = 0; k < 3; k++) {
        if (lo[t * 3 + k] < binLo[f * 3 + k]) binLo[f * 3 + k] = lo[t * 3 + k];
        if (hi[t * 3 + k] > binHi[f * 3 + k]) binHi[f * 3 + k] = hi[t * 3 + k];
      }
    }
    const a0 = new Float32Array(3).fill(Infinity);
    const a1 = new Float32Array(3).fill(-Infinity);
    const grow = (f: number) => { for (let k = 0; k < 3; k++) { a0[k] = Math.min(a0[k], binLo[f * 3 + k]); a1[k] = Math.max(a1[k], binHi[f * 3 + k]); } };
    let sum = 0;
    for (let f = BINS - 1; f > 0; f--) { grow(f); sum += counts[f]; right[f] = sum * half(a0, a1, 0); }
    a0.fill(Infinity);
    a1.fill(-Infinity);
    sum = 0;
    let cut = 1;
    let least = Infinity;
    for (let f = 1; f < BINS; f++) {
      grow(f - 1);
      sum += counts[f - 1];
      const cost = sum * half(a0, a1, 0) + right[f];
      if (sum > 0 && sum < to - from && cost < least) [least, cut] = [cost, f];
    }
    let i = from;
    let j = to - 1;
    while (i <= j) {
      if (binOf(order[i]) < cut) i++;
      else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
    }
    if (i === from || i === to) i = (from + to) >> 1;
    build(from, i);
    link[id * 2] = build(i, to);
    link[id * 2 + 1] = -(axis + 1);
    return id;
  };
  if (n) build(0, n);
  else { box.fill(Infinity, 0, 3); box.fill(-Infinity, 3, 6); link[0] = 0; link[1] = 0; }

  const tri = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    const s = order[i] * 9;
    for (let k = 0; k < 3; k++) {
      tri[i * 9 + k] = tris[s + k] * scale;
      tri[i * 9 + 3 + k] = (tris[s + 3 + k] - tris[s + k]) * scale;
      tri[i * 9 + 6 + k] = (tris[s + 6 + k] - tris[s + k]) * scale;
    }
  }
  return { box: box.slice(0, Math.max(1, nodes) * 6), link: link.slice(0, Math.max(1, nodes) * 2), tri };
}

export class RayTree {
  private readonly box: Float32Array;
  private readonly link: Int32Array;
  private readonly tri: Float32Array;
  private readonly stack = new Int32Array(96);
  private struck = -1;

  /** Triângulos soltos ou a árvore que `growRays` já montou. */
  constructor(tris: ArrayLike<number> | RayParts, scale = 1) {
    const { box, link, tri } = 'box' in tris ? tris : growRays(tris, scale);
    this.box = box;
    this.link = link;
    this.tri = tri;
  }

  /** Fração 0..1 do segmento até a parede mais perto, ou null com o caminho livre. */
  hit(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number | null {
    const t = this.cast(ax, ay, az, bx - ax, by - ay, bz - az, false);
    return t > 1 ? null : t;
  }

  /** O caminho está livre? Para na primeira parede, sem procurar a mais perto. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return this.cast(ax, ay, az, bx - ax, by - ay, bz - az, true) > 1;
  }

  /** Normal da última parede achada por `hit`, virada para o ponto. */
  normalTo(x: number, y: number, z: number): { x: number; y: number; z: number } {
    const p = this.tri;
    const i = this.struck * 9;
    const nx = p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7];
    const ny = p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8];
    const nz = p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6];
    const side = nx * (x - p[i]) + ny * (y - p[i + 1]) + nz * (z - p[i + 2]) < 0 ? -1 : 1;
    const size = side / (exact.hypot(nx, ny, nz) || 1);
    return { x: nx * size, y: ny * size, z: nz * size };
  }

  private cast(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, any: boolean): number {
    const { box, link, tri, stack } = this;
    const ix = 1 / (dx || 1e-12);
    const iy = 1 / (dy || 1e-12);
    const iz = 1 / (dz || 1e-12);
    let best = 1;
    let found = 2;
    let top = 0;
    let node = 0;
    for (;;) {
      const b = node * 6;
      const x0 = (box[b] - ax) * ix;
      const x1 = (box[b + 3] - ax) * ix;
      const y0 = (box[b + 1] - ay) * iy;
      const y1 = (box[b + 4] - ay) * iy;
      const z0 = (box[b + 2] - az) * iz;
      const z1 = (box[b + 5] - az) * iz;
      const near = Math.max(x0 < x1 ? x0 : x1, y0 < y1 ? y0 : y1, z0 < z1 ? z0 : z1);
      const far = Math.min(x0 < x1 ? x1 : x0, y0 < y1 ? y1 : y0, z0 < z1 ? z1 : z0);
      if (near <= far + 1e-7 && far >= 0 && near <= best) {
        const count = link[node * 2 + 1];
        const first = link[node * 2];
        if (count < 0) {
          const along = count === -1 ? dx : count === -2 ? dy : dz;
          // O filho do lado de onde o raio vem primeiro: a parede mais perto corta o resto.
          if (along >= 0) { stack[top++] = first; node++; } else { stack[top++] = node + 1; node = first; }
          continue;
        }
        for (let t = first; t < first + count; t++) {
          const i = t * 9;
          const ux = tri[i + 3], uy = tri[i + 4], uz = tri[i + 5];
          const vx = tri[i + 6], vy = tri[i + 7], vz = tri[i + 8];
          const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
          const det = ux * hx + uy * hy + uz * hz;
          if (det < 1e-12 && det > -1e-12) continue;
          const sx = ax - tri[i], sy = ay - tri[i + 1], sz = az - tri[i + 2];
          const u = (sx * hx + sy * hy + sz * hz) / det;
          if (u < -1e-6 || u > 1.000001) continue;
          const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
          const v = (dx * qx + dy * qy + dz * qz) / det;
          if (v < -1e-6 || u + v > 1.000001) continue;
          const d = (vx * qx + vy * qy + vz * qz) / det;
          if (d < 0 || d > best) continue;
          best = d;
          found = d;
          this.struck = t;
          if (any) return d;
        }
      }
      if (!top) return found;
      node = stack[--top];
    }
  }
}
