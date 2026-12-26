// Acha as caixas do mapa: tampo reto e retangular com laterais livres que descem até o piso. Caixote, tonel, mureta e pilar
// saem daqui com a medida exata, e o compositor troca cada um por uma peça modelada do mesmo tamanho.
import type { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';

export interface Box {
  /** Centro da base, em unidades da cena. */
  at: [number, number, number];
  yaw: number;
  /** Metros: largura (ao longo de +X da caixa), altura e fundura. */
  w: number;
  h: number;
  d: number;
  /** Lados livres (de 4) e lados encostados em algo mais alto. */
  free: number;
  shut: number;
  /** Quanto do retângulo o tampo cobre. */
  fill: number;
  seen: boolean;
}

export interface BoxInput {
  pos: Float32Array;
  open: Uint8Array;
  seen: Uint8Array;
  metre: number;
  /** Primeira superfície abaixo de (x, y, z), ou null; e se há algo entre dois pontos. */
  down: (x: number, y: number, z: number, reach: number) => number | null;
}

export function findBoxes({ pos, open, seen, metre, down }: BoxInput): Box[] {
  const n = pos.length / 9;
  // Tampos: triângulos deitados ligados por vértice e na mesma altura.
  const parent = new Map<number, number>();
  const find = (i: number): number => {
    let r = i;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (parent.get(i) !== r) { const next = parent.get(i)!; parent.set(i, r); i = next; }
    return r;
  };
  const corner = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    const p = (v: number, k: number) => pos[t * 9 + v * 3 + k];
    const ny = (p(1, 2) - p(0, 2)) * (p(2, 0) - p(0, 0)) - (p(1, 0) - p(0, 0)) * (p(2, 2) - p(0, 2));
    const nx = (p(1, 1) - p(0, 1)) * (p(2, 2) - p(0, 2)) - (p(1, 2) - p(0, 2)) * (p(2, 1) - p(0, 1));
    const nz = (p(1, 0) - p(0, 0)) * (p(2, 1) - p(0, 1)) - (p(1, 1) - p(0, 1)) * (p(2, 0) - p(0, 0));
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6 || Math.abs(ny) / l < 0.985) continue;
    if (!open[t * 2 + (ny > 0 ? 0 : 1)]) continue;
    parent.set(t, t);
    for (let v = 0; v < 3; v++) {
      const key = `${Math.round(p(v, 0) * 200)},${Math.round(p(v, 1) * 60)},${Math.round(p(v, 2) * 200)}`;
      const other = corner.get(key);
      if (other === undefined) corner.set(key, t); else parent.set(find(t), find(other));
    }
  }
  const tops = new Map<number, number[]>();
  for (const t of parent.keys()) {
    const r = find(t);
    const list = tops.get(r);
    if (list) list.push(t); else tops.set(r, [t]);
  }
  const found: Box[] = [];
  for (const tris of tops.values()) {
    const points: [number, number][] = [];
    let [area, y] = [0, -Infinity];
    for (const t of tris) {
      const q = [0, 1, 2].map((v) => [pos[t * 9 + v * 3], pos[t * 9 + v * 3 + 2]] as [number, number]);
      points.push(...q);
      area += Math.abs((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2;
      for (let v = 0; v < 3; v++) y = Math.max(y, pos[t * 9 + v * 3 + 1]);
    }
    if (area < 0.08 * metre ** 2 || area > 30 * metre ** 2) continue;
    // Menor retângulo: um dos lados corre com alguma aresta do tampo.
    let best: { yaw: number; u: [number, number]; v: [number, number]; size: number } | null = null;
    const angles = new Set<number>();
    for (const t of tris) for (let v = 0; v < 3; v++) {
      const [a, b] = [v * 3, ((v + 1) % 3) * 3];
      const [dx, dz] = [pos[t * 9 + b] - pos[t * 9 + a], pos[t * 9 + b + 2] - pos[t * 9 + a + 2]];
      if (Math.hypot(dx, dz) < 0.12 * metre) continue;
      let k = Math.atan2(dx, dz) % (Math.PI / 2);
      if (k < 0) k += Math.PI / 2;
      angles.add(Math.round(k * 200) / 200);
    }
    for (const yaw of angles) {
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      // +X da peça = (cos, -sin) e +Z = (sin, cos), como em Kit.at.
      let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of points) {
        const [u, v] = [x * c - z * s, x * s + z * c];
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      const size = (u1 - u0) * (v1 - v0);
      if (!best || size < best.size * 0.995) best = { yaw, u: [u0, u1], v: [v0, v1], size };
    }
    if (!best) continue;
    const fill = area / best.size;
    const [w, d] = [(best.u[1] - best.u[0]) / metre, (best.v[1] - best.v[0]) / metre];
    if (fill < 0.8 || Math.min(w, d) < 0.25 || Math.max(w, d) > 9) continue;
    const [c, s] = [Math.cos(best.yaw), Math.sin(best.yaw)];
    const place = (u: number, v: number): [number, number] => [u * c + v * s, -u * s + v * c];
    const [cu, cv] = [(best.u[0] + best.u[1]) / 2, (best.v[0] + best.v[1]) / 2];
    // Cada lado: desce por fora em cinco pontos.
    let [free, shut] = [0, 0];
    const drops: number[] = [];
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const own: number[] = [];
      let high = 0;
      for (const f of [-0.35, -0.18, 0, 0.18, 0.35]) {
        const u = du ? (du > 0 ? best.u[1] : best.u[0]) + du * 0.1 * metre : cu + f * (best.u[1] - best.u[0]);
        const v = dv ? (dv > 0 ? best.v[1] : best.v[0]) + dv * 0.1 * metre : cv + f * (best.v[1] - best.v[0]);
        const [x, z] = place(u, v);
        const at = down(x, y + 0.9 * metre, z, 7 * metre);
        if (at === null) continue;
        if (at > y + 0.06 * metre) high++; else own.push((y - at) / metre);
      }
      if (high >= 3) shut++;
      else if (own.length >= 3) {
        own.sort((a, b) => a - b);
        const m = own[own.length >> 1];
        if (m > 0.25) {
          free++;
          drops.push(m);
        }
      }
    }
    if (free < 2 || free + shut < 3) continue;
    drops.sort((a, b) => a - b);
    const h = drops[drops.length - 1];
    const [x, z] = place(cu, cv);
    found.push({ at: [x, y - h * metre, z], yaw: best.yaw, w, h, d, free, shut, fill, seen: tris.some((t) => seen[t * 2] || seen[t * 2 + 1]) });
  }
  return found.sort((a, b) => b.w * b.d * b.h - a.w * a.d * a.h);
}

export type Size = Pick<Box, 'at' | 'yaw' | 'w' | 'h' | 'd'>;

/** Onde se mede cada lado do caixote, em partes da altura e de meia largura. */
const UPS = [0.12, 0.31, 0.5, 0.69, 0.88];
const ACROSS = [-0.8, -0.4, 0, 0.4, 0.8];
/** Até onde a face pode estar para dentro do tampo, quanto ela pode entortar, e quanto a moldura do caixote passa dela, em metros. */
const LID = 0.32;
const WARP = 0.06;
const FRAME = 0.02;

/**
 * Puxa cada lado do caixote até a face que para a bala. O tampo que o achou costuma ser a tampa, mais larga que o corpo, e pelo que
 * se desenhava a mais o tiro passava por dentro da madeira. Vale a face de fora que metade dos raios encontra no mesmo lugar: a da
 * caixa vizinha, encostada torta, cada raio acha num. O lado que a malha não tem fica como está.
 */
export function tighten<T extends Size>(b: T, ray: MeshRay, metre: number): T {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const out = [0, 1, 2, 3].map((q) => {
    const k = q % 2 ? -1 : 1;
    const [way, along] = q < 2 ? [[c, -s], [s, c]] : [[s, c], [c, -s]];
    const [half, wide] = q < 2 ? [b.w / 2, b.d / 2] : [b.d / 2, b.w / 2];
    const at = (far: number, a: number, up: number) => ({
      x: b.at[0] + (way[0] * far * k + along[0] * a * wide) * metre, y: b.at[1] + up * b.h * metre, z: b.at[2] + (way[1] * far * k + along[1] * a * wide) * metre,
    });
    const to = Math.max(0.1, half - LID);
    // Tudo o que cada raio cruza, de fora para dentro.
    const rays = UPS.flatMap((up) => ACROSS.map((a) => {
      const met: number[] = [];
      for (let from = half + 0.04; from > to;) {
        const t = ray.hit(at(from, a, up), at(to, a, up));
        if (t === null) break;
        met.push(from + (to - from) * t);
        from = met[met.length - 1] - 0.004;
      }
      return met;
    }));
    const middle = (list: number[]) => list.sort((x, y) => x - y)[list.length >> 1];
    for (const edge of rays.flat().sort((x, y) => y - x)) {
      const face = rays.flatMap((met) => met.find((v) => v <= edge && v > edge - WARP) ?? []);
      if (face.length * 2 > rays.length) return Math.min(half, middle(face) + FRAME);
    }
    const first = rays.flatMap((met) => met[0] ?? []);
    return first.length < 5 ? half : Math.min(half, middle(first) + FRAME);
  });
  const [mx, mz] = [(out[0] - out[1]) / 2, (out[2] - out[3]) / 2];
  return { ...b, w: out[0] + out[1], d: out[2] + out[3], at: [b.at[0] + (mx * c + mz * s) * metre, b.at[1], b.at[2] + (mz * c - mx * s) * metre] };
}

/** Que parte da caixa `a` fica dentro da `b`, 0..1. */
export function shared(a: Size, b: Size, metre: number): number {
  const [c, s, e, f] = [Math.cos(a.yaw), Math.sin(a.yaw), Math.cos(b.yaw), Math.sin(b.yaw)];
  let inside = 0;
  for (const up of UPS) for (const i of ACROSS) for (const k of ACROSS) {
    const [u, v] = [(i * a.w) / 2, (k * a.d) / 2];
    const [x, y, z] = [(a.at[0] - b.at[0]) / metre + u * c + v * s, (a.at[1] - b.at[1]) / metre + up * a.h, (a.at[2] - b.at[2]) / metre - u * s + v * c];
    if (Math.abs(x * e - z * f) < b.w / 2 && Math.abs(x * f + z * e) < b.d / 2 && y > 0 && y < b.h) inside++;
  }
  return inside / (UPS.length * ACROSS.length ** 2);
}
