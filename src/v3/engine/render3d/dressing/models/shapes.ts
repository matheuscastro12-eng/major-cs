// Formas que as peças usam: perfil levado por um caminho, tábuas lado a lado, chapa ondulada, pano, almofada, contorno livre.
// Tudo em metros. O que é plano olha para +Z.
import * as THREE from 'three';
import { boardU } from '../kit.ts';
import type { Finish, Kit, Paint, PartOptions, Rand, Vec3 } from '../kit.ts';

export type P2 = readonly [number, number];
export type Tint = THREE.ColorRepresentation;

export const span = (rand: Rand, a: number, b: number): number => a + (b - a) * rand();
export const off = (rand: Rand, amount: number): number => (rand() * 2 - 1) * amount;
export const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length) % list.length];
export const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Ruído de valor, 0..1. */
export function noise(x: number, y: number, z = 0): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t));
  const row = (b: number, c: number) => hash(i, j + b, k + c) * (1 - u) + hash(i + 1, j + b, k + c) * u;
  return (row(0, 0) * (1 - v) + row(1, 0) * v) * (1 - w) + (row(0, 1) * (1 - v) + row(1, 1) * v) * w;
}

/** Cor com desvio leve de tom e de brilho: peça vizinha nunca sai igual. */
export function vary(rand: Rand, color: Tint, light = 0.12, hue = 0.012): THREE.Color {
  return new THREE.Color(color).offsetHSL(off(rand, hue), off(rand, 0.04), 0).multiplyScalar(1 + off(rand, light));
}

// ─── Desgaste ────────────────────────────────────────────────────────────────

export interface Aging {
  /** Poeira clara que assenta no que olha para cima. */
  dust?: number;
  dustColor?: Tint;
  /** Sujeira que sobe do pé da peça, e até que altura. */
  foot?: number;
  footHeight?: number;
  footColor?: Tint;
  /** Mancha larga de tom. */
  blotch?: number;
  /** Ferrugem em mancha, mais forte embaixo. */
  rust?: number;
}

/** Tempo passado na rua: poeira em cima, sujeira no pé, mancha e ferrugem. */
export function aged(rand: Rand, { dust = 0.35, dustColor = '#c4a676', foot = 0.4, footHeight = 0.2, footColor = '#7d6443', blotch = 0.16, rust = 0 }: Aging = {}): Paint {
  const seed = rand() * 90;
  const [powder, mud, iron] = [new THREE.Color(dustColor), new THREE.Color(footColor), new THREE.Color('#6a3414')];
  return (at, n, c) => {
    const big = noise(at.x * 1.5 + seed, at.y * 1.2, at.z * 1.5);
    const fine = noise(at.x * 8 + seed, at.y * 6, at.z * 8);
    c.multiplyScalar(1 + ((big - 0.5) * 1.5 + (fine - 0.5) * 0.8) * blotch);
    if (rust) c.lerp(iron, smooth(0.5, 0.74, fine * 0.55 + big * 0.45 + 0.22 * Math.exp(-Math.max(0, at.y) / 0.25)) * rust);
    c.lerp(mud, Math.min(0.85, Math.exp(-Math.max(0, at.y) / footHeight) * foot * (0.5 + fine)));
    c.lerp(powder, Math.min(0.9, Math.max(0, n.y) ** 2 * dust * (0.5 + big)));
  };
}

// ─── Vãos ────────────────────────────────────────────────────────────────────

export interface Hole { w: number; h: number; arch?: number }

/** Altura do topo do vão em cada x: reto, arco de círculo ou, passando do meio círculo, elipse. */
export function topAt({ w, h, arch = 0 }: Hole, x: number): number {
  const r = w / 2;
  if (arch <= 0) return h;
  if (arch >= r * 0.98) return h - arch + arch * Math.sqrt(Math.max(0, 1 - (x / r) ** 2));
  const R = (r * r + arch * arch) / (2 * arch);
  return h - R + Math.sqrt(Math.max(0, R * R - x * x));
}

/** Contorno do vão: sobe pela esquerda, passa pelo topo e desce pela direita. `from` = altura em que começa. */
export function outline(hole: Hole, steps = 10, from = 0): P2[] {
  const { w, h, arch = 0 } = hole;
  const r = w / 2;
  if (arch <= 0) return [[-r, from], [-r, h], [r, h], [r, from]];
  const curve: P2[] = [];
  const R = (r * r + arch * arch) / (2 * arch);
  const wide = arch >= r * 0.98 ? Math.PI / 2 : Math.asin(Math.min(1, r / R));
  for (let i = 0; i <= steps; i++) {
    const a = -wide + (2 * wide * i) / steps;
    const x = arch >= r * 0.98 ? r * Math.sin(a) : R * Math.sin(a);
    curve.push([x, topAt(hole, Math.max(-r, Math.min(r, x)))]);
  }
  return [[-r, from], ...curve, [r, from]];
}

/** Vão menor, com a mesma forma, `by` metros para dentro em cima e dos lados. */
export const shrink = ({ w, h, arch = 0 }: Hole, by: number): Hole => ({ w: w - by * 2, h: h - by, arch: arch > 0 ? Math.max(0.02, arch - (arch >= w * 0.49 ? by : (by * arch) / w)) : 0 });

// ─── Malhas ──────────────────────────────────────────────────────────────────

/** Junta quadriláteros soltos; quem monta não precisa pensar na ordem dos pontos: a normal pedida decide o lado. */
export class Quads {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  face(points: readonly Vec3[], normals: readonly Vec3[] | Vec3, uv: readonly P2[], shades: readonly number[] | number = 1): this {
    const at = this.position.length / 3;
    const n = points.map((_, i) => (typeof normals[0] === 'number' ? (normals as Vec3) : (normals as readonly Vec3[])[i]));
    points.forEach((p, i) => {
      this.position.push(...p);
      this.normal.push(...n[i]);
      this.uv.push(...uv[i]);
      const s = typeof shades === 'number' ? shades : shades[i];
      this.color.push(s, s, s);
    });
    const [a, b, c] = points.map((p) => new THREE.Vector3(...p));
    const cross = b.sub(a).cross(c.sub(a));
    if (points.length === 4 && cross.lengthSq() < 1e-14) cross.crossVectors(new THREE.Vector3(...points[2]).sub(a), new THREE.Vector3(...points[3]).sub(a));
    const out = cross.dot(new THREE.Vector3(...n[0]).add(new THREE.Vector3(...n[1])).add(new THREE.Vector3(...n[2]))) >= 0;
    for (const [i, j, k] of points.length === 3 ? [[0, 1, 2]] : [[0, 1, 2], [0, 2, 3]]) this.index.push(at + i, at + (out ? j : k), at + (out ? k : j));
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    return g;
  }
}

export interface SweepOptions {
  closed?: boolean;
  /** Fecha as pontas do perfil. */
  caps?: boolean;
  /** Multiplica a cor de cada ponto do perfil. */
  shades?: readonly number[];
  /** Madeira: sorteia a tábua da foto onde o perfil cabe. */
  board?: number;
  /** Corta trechos compridos do caminho neste passo. */
  step?: number;
}

/**
 * Perfil levado por um caminho no plano xy. Cada ponto do perfil é [a, z]: `a` cresce para a esquerda de quem anda
 * (para fora do vão, no sentido de `outline`) e `z` sai da parede. Liste o perfil do lado de dentro para o de fora.
 * Trecho de perfil com menos de 16 mm vira quina arredondada.
 */
export function sweep(profile: readonly P2[], path: readonly P2[], { closed = false, caps = false, shades, board, step }: SweepOptions = {}): THREE.BufferGeometry {
  let way = [...path];
  if (step) {
    const cut: P2[] = [];
    for (let i = 0; i < way.length - (closed ? 0 : 1); i++) {
      const [a, b] = [way[i], way[(i + 1) % way.length]];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = 0; k < n; k++) cut.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    if (!closed) cut.push(way[way.length - 1]);
    way = cut;
  }
  const n = way.length;
  const segs = closed ? n : n - 1;
  const left = Array.from({ length: segs }, (_, i) => {
    const [a, b] = [way[i], way[(i + 1) % n]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] as P2;
  });
  /** Esquadria no ponto i, e se a virada é suave. */
  const joint = (i: number): { m: P2; soft: boolean } => {
    const [a, b] = closed ? [left[(i - 1 + segs) % segs], left[i % segs]] : [left[Math.max(0, i - 1)], left[Math.min(segs - 1, i)]];
    const dot = a[0] * b[0] + a[1] * b[1];
    return { m: [(a[0] + b[0]) / (1 + dot), (a[1] + b[1]) / (1 + dot)], soft: dot > 0.78 };
  };
  const m = profile.length;
  const lengths = profile.slice(1).map((p, i) => Math.hypot(p[0] - profile[i][0], p[1] - profile[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const own = lengths.map((l, i) => [-(profile[i + 1][1] - profile[i][1]) / (l || 1), (profile[i + 1][0] - profile[i][0]) / (l || 1)] as P2);
  const around = [0];
  lengths.forEach((l) => around.push(around[around.length - 1] + l));
  const u = around.map((a) => (board === undefined ? a : boardU(board, a - total / 2, total)));
  const q = new Quads();
  const spot = (i: number, p: number): Vec3 => {
    const j = joint(i).m;
    const at = way[i % n];
    return [at[0] + j[0] * profile[p][0], at[1] + j[1] * profile[p][0], profile[p][1]];
  };
  let v = 0;
  for (let s = 0; s < segs; s++) {
    const [a, b] = [way[s], way[(s + 1) % n]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const lean = (i: number): P2 => {
      const { m: d, soft } = joint(i);
      if (!soft) return left[s];
      const l = Math.hypot(...d) || 1;
      return [d[0] / l, d[1] / l];
    };
    const [d0, d1] = [lean(s), lean(s + 1)];
    for (let p = 0; p < m - 1; p++) {
      const short = lengths[p] < 0.016;
      const n0 = short && p > 0 ? own[p - 1] : own[p];
      const n1 = short && p < m - 2 ? own[p + 1] : own[p];
      const tilt = (d: P2, k: P2): Vec3 => [d[0] * k[0], d[1] * k[0], k[1]];
      q.face([spot(s, p), spot(s + 1, p), spot(s + 1, p + 1), spot(s, p + 1)], [tilt(d0, n0), tilt(d1, n0), tilt(d1, n1), tilt(d0, n1)],
        [[u[p], v], [u[p], v + long], [u[p + 1], v + long], [u[p + 1], v]], shades ? [shades[p], shades[p], shades[p + 1], shades[p + 1]] : 1);
    }
    v += long;
  }
  if (caps && !closed) {
    const tris = THREE.ShapeUtils.triangulateShape(profile.map(([a, z]) => new THREE.Vector2(a, z)), []);
    for (const end of [0, n - 1]) {
      const l = left[end ? segs - 1 : 0];
      const face: Vec3 = end ? [l[1], -l[0], 0] : [-l[1], l[0], 0];
      for (const t of tris) q.face(t.map((p) => spot(end, p)), face, t.map((p) => [u[0] + profile[p][0], profile[p][1]] as P2), shades ? t.map((p) => shades[p]) : 1);
    }
  }
  return q.geometry();
}

export interface SlabOptions {
  /** Fecha as costas. */
  back?: boolean;
  /** Multiplica a cor da quina. */
  edge?: number;
  /** Chapa fina: o chanfro vai da frente até a base, sem lateral. */
  thin?: boolean;
}

/** Chapa de contorno livre (sentido anti-horário), com as costas em z=0, a frente em z=`thick` e a quina da frente chanfrada. */
export function slab(points: readonly P2[], thick: number, bevel = 0.006, { back = false, edge = 1, thin = false }: SlabOptions = {}): THREE.BufferGeometry {
  const n = points.length;
  const b = thin ? thick : Math.min(bevel, thick * 0.6);
  const sides = points.map((p, i) => {
    const to = points[(i + 1) % n];
    const l = Math.hypot(to[0] - p[0], to[1] - p[1]) || 1;
    return [(to[1] - p[1]) / l, -(to[0] - p[0]) / l] as P2;
  });
  const corner = (i: number) => {
    const [a, c] = [sides[(i - 1 + n) % n], sides[i]];
    const dot = a[0] * c[0] + a[1] * c[1];
    const k = 1 + Math.max(dot, -0.7);
    return { m: [(a[0] + c[0]) / k, (a[1] + c[1]) / k] as P2, soft: dot > 0.78 };
  };
  const inset = thin ? Math.min(bevel, thick) : b;
  const inner = points.map((p, i) => { const { m } = corner(i); return [p[0] - m[0] * inset, p[1] - m[1] * inset] as P2; });
  const q = new Quads();
  const tris = THREE.ShapeUtils.triangulateShape(inner.map(([x, y]) => new THREE.Vector2(x, y)), []);
  for (const t of tris) {
    q.face(t.map((i) => [inner[i][0], inner[i][1], thick]), [0, 0, 1], t.map((i) => inner[i]));
    if (back) q.face(t.map((i) => [points[i][0], points[i][1], 0]), [0, 0, -1], t.map((i) => points[i]));
  }
  let v = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const long = Math.hypot(points[j][0] - points[i][0], points[j][1] - points[i][1]);
    const side = (k: number): Vec3 => {
      const { m, soft } = corner(k);
      const l = Math.hypot(...m) || 1;
      return soft ? [m[0] / l, m[1] / l, 0] : [sides[i][0], sides[i][1], 0];
    };
    const [ni, nj] = [side(i), side(j)];
    const at = (p: P2, z: number): Vec3 => [p[0], p[1], z];
    if (b > 1e-4) q.face([at(points[i], thick - b), at(points[j], thick - b), at(inner[j], thick), at(inner[i], thick)], [ni, nj, [0, 0, 1], [0, 0, 1]], [[thick, v], [thick, v + long], [thick + b, v + long], [thick + b, v]], edge);
    if (!thin) q.face([at(points[i], 0), at(points[j], 0), at(points[j], thick - b), at(points[i], thick - b)], [ni, nj, nj, ni], [[0, v], [0, v + long], [thick, v + long], [thick, v]], [1, 1, edge, edge]);
    v += long;
  }
  return q.geometry();
}

/** Lasca, mancha ou papel colado: contorno irregular em leque, uma face só, olhando para +Z. */
export function fleck(rand: Rand, w: number, h: number, { sides = 9, rough = 0.3 }: { sides?: number; rough?: number } = {}): THREE.BufferGeometry {
  const [a0, b0] = [rand() * 6, rand() * 6];
  const rim = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    const r = 0.5 * (1 - rough * (0.5 + 0.32 * Math.sin(a * 2 + a0) + 0.26 * Math.sin(a * 3 + b0)) + off(rand, rough * 0.24));
    return [Math.cos(a) * r * w, Math.sin(a) * r * h] as P2;
  });
  const q = new Quads();
  rim.forEach((p, i) => { const to = rim[(i + 1) % sides]; q.face([[0, 0, 0], [p[0], p[1], 0], [to[0], to[1], 0]], [0, 0, 1], [[0, 0], p, to]); });
  return q.geometry();
}

/** Cabeça de cravo, rebite ou parafuso: cúpula rasa com a base em z=0. */
export function stud(r: number, h: number, sides = 6): THREE.BufferGeometry {
  const q = new Quads();
  const ring = (i: number, k: number, z: number): Vec3 => [Math.cos((i / sides) * Math.PI * 2) * r * k, Math.sin((i / sides) * Math.PI * 2) * r * k, z];
  const lean = (i: number, up: number): Vec3 => new THREE.Vector3(...ring(i, 1 / r, up)).normalize().toArray();
  for (let i = 0; i < sides; i++) q.face([ring(i, 1, 0), ring(i + 1, 1, 0), [0, 0, h]], [lean(i, 0.25), lean(i + 1, 0.25), [0, 0, 1]], [[0, 0], [r, 0], [r / 2, r]]);
  return q.geometry();
}

export interface SurfaceOptions {
  /** Acrescenta o verso, `both` metros atrás. */
  both?: number;
  /** Vira o lado de fora. */
  flip?: boolean;
  shade?: (u: number, v: number) => number;
  /** Madeira ou desenho: troca u e v da foto. */
  turnUv?: boolean;
  /** Quina viva entre colunas: nenhuma normal é dividida. */
  facet?: boolean;
}

/** Superfície de forma livre: `at(u, v)` com u e v de 0 a 1. O lado de fora é du x dv. */
export function surface(nu: number, nv: number, at: (u: number, v: number) => Vec3, { both, flip = false, shade, turnUv = false, facet = false }: SurfaceOptions = {}): THREE.BufferGeometry {
  const e = 1e-3;
  const vec = (u: number, v: number) => new THREE.Vector3(...at(u, v));
  const normalAt = (u: number, v: number): THREE.Vector3 => {
    const du = vec(Math.min(1, u + e), v).sub(vec(Math.max(0, u - e), v));
    const dv = vec(u, Math.min(1, v + e)).sub(vec(u, Math.max(0, v - e)));
    const n = du.cross(dv);
    // No polo a volta inteira cai num ponto só: vale a normal de um passo ao lado.
    if (n.lengthSq() < 1e-16) {
      const w = v < 0.5 ? v + 0.02 : v - 0.02;
      n.copy(vec(Math.min(1, u + e), w).sub(vec(Math.max(0, u - e), w))).cross(vec(u, Math.min(1, w + e)).sub(vec(u, Math.max(0, w - e))));
    }
    return n.normalize().multiplyScalar(flip ? -1 : 1);
  };
  let [lu, lv] = [0, 0];
  for (let i = 0; i < 12; i++) {
    lu += vec(i / 12, 0.5).distanceTo(vec((i + 1) / 12, 0.5));
    lv += vec(0.5, i / 12).distanceTo(vec(0.5, (i + 1) / 12));
  }
  const q = new Quads();
  for (const side of both === undefined ? [1] : [1, -1]) {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const cells: P2[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const uvs = cells.map(([a, b]) => [a / nu, b / nv] as P2);
      const normals = facet ? Array.from({ length: 4 }, () => normalAt((i + 0.5) / nu, (j + 0.5) / nv)) : uvs.map(([u, v]) => normalAt(u, v));
      q.face(
        uvs.map(([u, v], k) => vec(u, v).addScaledVector(normals[k], side > 0 ? 0 : -both!).toArray()),
        normals.map((n) => n.clone().multiplyScalar(side).toArray()),
        uvs.map(([u, v]) => (turnUv ? [v * lv, u * lu] : [u * lu, v * lv])),
        shade ? uvs.map(([u, v]) => shade(u, v)) : 1,
      );
    }
  }
  return q.geometry();
}

export interface GridOptions {
  /** Colunas e linhas de quina viva: a normal não passa por elas. */
  hardCols?: readonly number[];
  hardRows?: readonly number[];
  skip?: (i: number, j: number) => boolean;
  shade?: (i: number, j: number) => number;
  flip?: boolean;
  /** Fecha a volta: depois da última coluna vem a primeira. */
  loop?: boolean;
}

/** Malha de pontos [coluna][linha], com normal média e quina viva onde pedir: lataria, pedra, tronco. O lado de fora é (coluna seguinte) x (linha seguinte). */
export function grid(points: readonly (readonly Vec3[])[], { hardCols = [], hardRows = [], skip, shade, flip = false, loop = false }: GridOptions = {}): THREE.BufferGeometry {
  const [n, m] = [points.length, points[0].length];
  const cols = loop ? n : n - 1;
  const at = (i: number, j: number) => new THREE.Vector3(...points[(i + n) % n][j]);
  const faces = Array.from({ length: cols }, (_, i) => Array.from({ length: m - 1 }, (__, j) => at(i + 1, j + 1).sub(at(i, j)).cross(at(i, j + 1).sub(at(i + 1, j))).multiplyScalar(flip ? -1 : 1)));
  const face = (i: number, j: number) => (loop ? faces[(i + cols) % cols] : faces[i])?.[j];
  const [run, rise] = [[0], [0]];
  for (let i = 1; i <= cols; i++) run.push(run[i - 1] + at(i, m >> 1).distanceTo(at(i - 1, m >> 1)));
  for (let j = 1; j < m; j++) rise.push(rise[j - 1] + at(cols >> 1, j).distanceTo(at(cols >> 1, j - 1)));
  const q = new Quads();
  for (let i = 0; i < cols; i++) for (let j = 0; j < m - 1; j++) {
    if (skip?.(i, j)) continue;
    const cells = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
    const normals = cells.map(([a, b]) => {
      const sum = new THREE.Vector3();
      const across = hardCols.includes((i + a) % n) ? [i] : [i, a ? i + 1 : i - 1];
      const along = hardRows.includes(j + b) ? [j] : [j, b ? j + 1 : j - 1];
      for (const x of across) for (const y of along) { const f = face(x, y); if (f) sum.add(f); }
      return (sum.lengthSq() > 1e-18 ? sum : faces[i][j].clone().lengthSq() > 0 ? faces[i][j].clone() : new THREE.Vector3(0, 1, 0)).normalize().toArray() as Vec3;
    });
    q.face(cells.map(([a, b]) => points[(i + a) % n][j + b]), normals, cells.map(([a, b]) => [run[i + a], rise[j + b]] as P2), shade ? cells.map(([a, b]) => shade(i + a, j + b)) : 1);
  }
  return q.geometry();
}

/** Pedra ou caco: bola irregular de base cortada. `edges` = quinas vivas, como concreto quebrado. */
export function boulder(rand: Rand, w: number, h: number, d: number, { cols = 8, rows = 5, rough = 0.3, edges = false, cut = 0.18 }: { cols?: number; rows?: number; rough?: number; edges?: boolean; cut?: number } = {}): THREE.BufferGeometry {
  const seed = rand() * 90;
  const lift = Array.from({ length: 6 }, () => new THREE.Vector3(off(rand, 1), rand() * 0.9, off(rand, 1)).normalize());
  return grid(Array.from({ length: cols }, (_, i) => Array.from({ length: rows + 1 }, (__, j) => {
    const a = -((i + (j % 2) * 0.4) / cols) * Math.PI * 2;
    const t = -Math.PI / 2 + (Math.PI * j) / rows;
    const p = new THREE.Vector3(Math.cos(t) * Math.cos(a), Math.sin(t), Math.cos(t) * Math.sin(a));
    const bump = 1 + (noise(p.x * 1.6 + seed, p.y * 1.6, p.z * 1.6) - 0.5) * rough * 2;
    // Planos de quebra: a pedra não passa de cada um.
    const face = lift.reduce((far, n) => { const k = p.dot(n); return k > 0.1 ? Math.min(far, 0.76 / k) : far; }, 2);
    p.multiplyScalar(Math.min(bump, face));
    return [(p.x * w) / 2, Math.max(-cut, p.y) * (h / (1 + cut)) + (cut * h) / (1 + cut), (p.z * d) / 2] as Vec3;
  })), { loop: true, hardCols: edges ? Array.from({ length: cols }, (_, i) => i) : [], hardRows: edges ? Array.from({ length: rows + 1 }, (_, j) => j) : [], shade: (_, j) => (j === 0 ? 0.5 : j === 1 ? 0.75 : 1) });
}

/** Fita que segue uma linha sobre uma superfície: `outs` é a normal em cada ponto. Com `thick`, vira friso com lateral. */
export function ribbon(points: readonly Vec3[], outs: readonly Vec3[] | Vec3, wide: number, { lift = 0.0012, thick = 0 }: { lift?: number; thick?: number } = {}): THREE.BufferGeometry {
  const v = points.map((p) => new THREE.Vector3(...p));
  const out = v.map((_, i) => new THREE.Vector3(...(typeof outs[0] === 'number' ? (outs as Vec3) : (outs as readonly Vec3[])[i])).normalize());
  const side = v.map((p, i) => (v[i + 1] ?? p).clone().sub(v[i - 1] ?? p).cross(out[i]).normalize());
  const spot = (i: number, s: number, up: number) => v[i].clone().addScaledVector(side[i], (s * wide) / 2).addScaledVector(out[i], up).toArray() as Vec3;
  const q = new Quads();
  let run = 0;
  for (let i = 0; i < v.length - 1; i++) {
    const next = run + v[i].distanceTo(v[i + 1]);
    const strip = (a: P2, b: P2, normal: (k: number) => Vec3, shade: number) => q.face([spot(i, ...a), spot(i, ...b), spot(i + 1, ...b), spot(i + 1, ...a)], [normal(i), normal(i), normal(i + 1), normal(i + 1)], [[0, run], [wide, run], [wide, next], [0, next]], shade);
    strip([-1, lift + thick], [1, lift + thick], (k) => out[k].toArray(), 1);
    if (thick > 0) for (const s of [-1, 1]) strip([s, 0], [s, lift + thick], (k) => side[k].clone().multiplyScalar(s).toArray(), 0.75);
    run = next;
  }
  if (thick > 0) for (const [i, k] of [[0, 1], [v.length - 1, v.length - 2]]) q.face([spot(i, -1, 0), spot(i, 1, 0), spot(i, 1, lift + thick), spot(i, -1, lift + thick)], v[i].clone().sub(v[k]).normalize().toArray(), [[0, 0], [wide, 0], [wide, thick], [0, thick]], 0.8);
  return q.geometry();
}

/** Perfil [raio, altura] girado em volta de y, com amassado: `push` soma ao raio em cada ângulo e altura. */
export function turned(profile: readonly P2[], sides: number, push?: (angle: number, y: number) => number, options: SurfaceOptions = {}): THREE.BufferGeometry {
  const n = profile.length - 1;
  return surface(sides, n, (u, v) => {
    const f = Math.min(n - 1e-6, Math.max(0, v * n));
    const [a, b] = [profile[Math.floor(f)], profile[Math.floor(f) + 1]];
    const k = f - Math.floor(f);
    const [r, y] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    const turn = -u * Math.PI * 2;
    const out = r + (push ? push(turn, y) * Math.min(1, r * 8) : 0);
    return [Math.cos(turn) * out, y, Math.sin(turn) * out];
  }, options);
}

/** Chapa ondulada em pé, centrada em x, de y=0 a `h`. */
export function corrugated(w: number, h: number, { pitch = 0.076, amp = 0.009, rows = 2, both = false, bend }: { pitch?: number; amp?: number; rows?: number; both?: boolean; bend?: (x: number, y: number) => number } = {}): THREE.BufferGeometry {
  const cols = Math.max(4, Math.round(w / pitch) * 4);
  const phase = (u: number) => ((u * cols) / 4) * Math.PI * 2;
  return surface(cols, rows, (u, v) => {
    const [x, y] = [(u - 0.5) * w, v * h];
    return [x, y, Math.sin(phase(u)) * amp + (bend ? bend(x, y) : 0)];
  }, { both: both ? 0.0015 : undefined, shade: (u) => 0.86 + 0.14 * Math.sin(phase(u)) });
}

/** Saco cheio: gordo no meio, costura achatada nas pontas. Comprido em x, centro na origem. */
export function pillow(w: number, h: number, d: number, { around = 8, along = 6, end = 0.16, square = 2.6 }: { around?: number; along?: number; end?: number; square?: number } = {}): THREE.BufferGeometry {
  const curve = (c: number) => Math.sign(c) * Math.abs(c) ** (2 / square);
  return surface(around, along, (u, v) => {
    const a = -u * Math.PI * 2;
    // Mais cortes perto das pontas, onde a curva fecha.
    const t = Math.sin((v - 0.5) * Math.PI);
    const fat = (1 - Math.abs(t) ** 3.2) ** 0.5;
    return [(t * w) / 2, (curve(Math.sin(a)) * h * (end + (1 - end) * fat)) / 2, (curve(Math.cos(a)) * d * (0.78 + 0.22 * fat)) / 2];
  });
}

/** Uma face plana qualquer, com cortes para a luz variar. Pontos na ordem: base esquerda, base direita, topo direito, topo esquerdo. */
export function sheet(points: readonly [Vec3, Vec3, Vec3, Vec3], nu = 1, nv = 1, shade?: (u: number, v: number) => number): THREE.BufferGeometry {
  const [a, b, c, d] = points.map((p) => new THREE.Vector3(...p));
  return surface(nu, nv, (u, v) => a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v).toArray(), { shade });
}

export interface BoardsOptions {
  /** De onde a onde, em x. */
  x: P2;
  /** Pé das tábuas e topo delas em cada x. */
  y?: number;
  top: number | ((x: number) => number);
  color: Tint;
  finish?: Finish;
  /** Largura de cada tábua, altura dela sobre a junta e tamanho do chanfro da junta. */
  board?: number;
  thick?: number;
  groove?: number;
  /** Cortes na altura: quantos, ou a lista de alturas de 0 a 1 (mais perto do pé, onde a sujeira muda depressa). */
  rows?: number | readonly number[];
  /** Diferença de tom entre tábuas. */
  tones?: number;
  /** Pé comido: até quantos metros falta em cada tábua. */
  ragged?: number;
  /** Fundo escuro atrás, para fresta e tábua que falta. */
  back?: Tint;
  skip?: (i: number, count: number) => boolean;
  /** Tampo solto: fecha as duas pontas serradas. */
  capped?: boolean;
  paint?: Paint;
  /** Pintura sorteada tábua a tábua, no lugar de `paint`. */
  paintOf?: (i: number) => Paint;
  z?: number;
}

/** Tábuas em pé lado a lado, com junta em V: superfície fechada, junta escura, cada tábua com seu tom, seu veio e sua altura. */
export function boards(kit: Kit, rand: Rand, { x: [x0, x1], y = 0, top, color, finish = 'wood', board = 0.16, thick = 0.02, groove = 0.007, rows = 3, tones = 0.14, ragged = 0, back, skip, capped = false, paint, paintOf, z = 0 }: BoardsOptions): void {
  const roof = typeof top === 'number' ? () => top : top;
  const marks = typeof rows === 'number' ? Array.from({ length: rows + 1 }, (_, i) => i / rows) : rows;
  const count = Math.max(1, Math.round((x1 - x0) / board));
  const widths = Array.from({ length: count }, () => 1 + off(rand, 0.16));
  const sum = widths.reduce((a, b) => a + b, 0);
  let at = x0;
  widths.forEach((k, i) => {
    const wide = ((x1 - x0) * k) / sum;
    const [l, r] = [at, at + wide];
    at = r;
    const seed = Math.floor(rand() * 9);
    const [up, foot, shift, tone] = [thick * (1 + off(rand, 0.18)), y + rand() * ragged, rand() * 1.3, 1 + off(rand, tones)];
    const warp = off(rand, 0.0025);
    const tilt = off(rand, 0.4);
    if (skip?.(i, count)) return;
    const g = Math.min(groove, wide * 0.3);
    const cols: [number, number, number, number][] = [[l, 0, -0.75, 0.42], [l + g, up, -0.22, 1.05], [r - g, up, 0.22, 1], [r, 0, 0.75, 0.42]];
    const q = new Quads();
    for (let c = 0; c < 3; c++) for (let row = 0; row < marks.length - 1; row++) {
      const cells = [[c, row], [c + 1, row], [c + 1, row + 1], [c, row + 1]] as const;
      q.face(
        cells.map(([a, b]) => { const [px, pz] = cols[a]; const t = marks[b]; return [px, foot + (roof(px) - foot) * t, pz ? pz + warp * Math.sin(t * Math.PI) + tilt * 0.004 * (t - 0.5) : 0] as Vec3; }),
        cells.map(([a]) => [cols[a][2], 0, Math.sqrt(1 - cols[a][2] ** 2)] as Vec3),
        cells.map(([a, b]) => [boardU(seed, cols[a][0] - (l + r) / 2, wide), foot + (roof(cols[a][0]) - foot) * marks[b] + shift] as P2),
        cells.map(([a]) => cols[a][3]),
      );
    }
    // Pé da tábua: a espessura aparece quando ela não encosta no chão.
    if (capped || ragged > 0 || y > 0.001) q.face([[l, foot, 0], [r, foot, 0], [r - g, foot, up], [l + g, foot, up]], [0, -1, 0], [[0, foot + shift], [wide, foot + shift], [wide, foot + shift], [0, foot + shift]], capped ? 0.85 : 0.4);
    if (capped) q.face([[l + g, roof(l), up], [r - g, roof(r), up], [r, roof(r), 0], [l, roof(l), 0]], [0, 1, 0], [[0, shift], [wide, shift], [wide, shift], [0, shift]], 0.85);
    kit.add(finish, q.geometry(), color, [0, 0, z], { keepUv: true, shade: tone, shift: 0, paint: paintOf?.(i) ?? paint });
  });
  if (back !== undefined) kit.add('cloth', sheet([[x0, y, 0], [x1, y, 0], [x1, roof(x1 - 1e-3), 0], [x0, roof(x0 + 1e-3), 0]]), back, [0, 0, z - 0.004], { clean: true });
}

/** Retângulo de w por h com o centro na origem, para `slab`. */
export const rect = (w: number, h: number): P2[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
/** Polígono regular, para `slab`: disco, porca, espelho de maçaneta. */
export const disc = (r: number, sides = 10, squash = 1): P2[] => Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * Math.PI * 2) * r, Math.sin((i / sides) * Math.PI * 2) * r * squash]);

/** Barra chata de A a B no plano da parede, com a frente chanfrada. */
export function bar(kit: Kit, finish: Finish, a: P2, b: P2, wide: number, thick: number, color: Tint, z = 0, options: PartOptions = {}): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const turn = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2;
  kit.box(finish, [wide, long, thick], color, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z + thick / 2], { grain: 1, hide: '-z', ...options, turn: [0, 0, turn] });
}
