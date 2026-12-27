// Kit de modelagem das armas: perfis com bisel, tornos, volumes esculpidos e arames, tudo em centímetros.
// Eixos: `f` (forward) positivo para o cano, y para cima, x para a direita. Na malha pronta o cano aponta para -Z e a unidade é o metro.
// Cada peça sai com normal ponderada por face (chapa plana lê plana, só o bisel arredonda) e com o desgaste da quina por vértice.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { finishIndex } from './finishes.ts';
import type { FinishName } from './finishes.ts';

export type P2 = [forward: number, y: number, radius?: number];
export type Section = [x: number, y: number][];
/** Estação de um volume esculpido: centro no perfil, meia largura, meia altura e quão quadrada é a seção (2 = elipse). */
export type Station = [forward: number, y: number, halfWidth: number, halfHeight: number, square?: number];
/** Partes que se mexem sozinhas. */
export type Slot = 'body' | 'mag' | 'slide' | 'charge' | 'trigger' | 'pin' | 'lever';
export const SLOTS: readonly Slot[] = ['body', 'mag', 'slide', 'charge', 'trigger', 'pin', 'lever'];
/** Material de verdade da peça: a paleta das armas, o vidro da luneta, ou as partes da faca que o jogador pinta. */
export type PartMaterial = 'gun' | 'scopeGlass' | 'bottle' | 'blade' | 'handle' | 'screen';

export interface ArsenalPart { slot: Slot; material: PartMaterial; geometry: THREE.BufferGeometry }

const CM = 0.01;

/** Arredonda as quinas de um perfil. O terceiro número de um ponto troca o raio só dele. Raio pequeno pede menos pontos. */
export function round(points: P2[], r: number, most = 4): P2[] {
  return points.flatMap((p, i): P2[] => {
    const a = points[(i + points.length - 1) % points.length];
    const b = points[(i + 1) % points.length];
    const radius = p[2] ?? r;
    if (radius <= 0.001) return [[p[0], p[1]]];
    const steps = Math.min(most, radius < 0.14 ? 1 : radius < 0.3 ? 2 : radius < 0.7 ? 3 : 5);
    const cut = (q: P2): [number, number] => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const k = Math.min(radius, l / 2.1) / l;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const [from, to] = [cut(a), cut(b)];
    return Array.from({ length: steps + 1 }, (_, k): P2 => {
      const t = k / steps;
      const [x, y, z] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      return [from[0] * x + p[0] * y + to[0] * z, from[1] * x + p[1] * y + to[1] * z];
    });
  });
}

/** Contorno fechado com menos pontos, para a arma vista de longe: some tudo que desvia menos que `slack`. */
function coarse<T extends P2>(points: T[], slack: number): T[] {
  if (points.length < 7) return points;
  const far = points.reduce((best, p, i) => (Math.hypot(p[0] - points[0][0], p[1] - points[0][1]) > Math.hypot(points[best][0] - points[0][0], points[best][1] - points[0][1]) ? i : best), 0);
  const thin = (a: number, b: number): T[] => {
    const [p, q] = [points[a], points[b % points.length]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let [worst, at] = [slack, -1];
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i][0] - p[0]) * (q[1] - p[1]) - (points[i][1] - p[1]) * (q[0] - p[0])) / l;
      if (d > worst) [worst, at] = [d, i];
    }
    return at < 0 ? [p] : [...thin(a, at), ...thin(at, b)];
  };
  return [...thin(0, far), ...thin(far, points.length)];
}

/** Seção em arco: base reta e topo redondo, como a tampa da AK. */
export function arch(half: number, y0: number, shoulder: number, top: number, steps = 12): Section {
  const curve = Array.from({ length: steps + 1 }, (_, i): [number, number] => {
    const a = (i / steps) * Math.PI;
    return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75 * half, shoulder + Math.sin(a) ** 0.85 * (top - shoulder)];
  });
  return [[-half, y0], [half, y0], ...curve];
}

/** Arco grosso, para carregador curvo: centro à frente, desce girando. */
export function arcProfile(cf: number, cy: number, r0: number, r1: number, a0: number, a1: number, steps = 18): P2[] {
  const at = (r: number, a: number): P2 => [cf - Math.cos(a) * r, cy - Math.sin(a) * r];
  const angles = Array.from({ length: steps + 1 }, (_, i) => a0 + ((a1 - a0) * i) / steps);
  return [...angles.map((a) => at(r1, a)), ...angles.reverse().map((a) => at(r0, a))];
}

// ─── Acabamento da malha ─────────────────────────────────────────────────────

interface Soup { position: number[]; normal: number[]; edge: number[] }

/** Solda por posição: devolve o número do ponto de cada canto. */
function weld(p: ArrayLike<number>): { ids: Uint32Array; count: number } {
  const n = p.length / 3;
  const ids = new Uint32Array(n);
  const table = new Map<number, number[]>();
  const first: number[] = [];
  const q = (v: number) => Math.round(v * 2000);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [q(p[i * 3]), q(p[i * 3 + 1]), q(p[i * 3 + 2])];
    const key = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
    const bucket = table.get(key);
    let id = -1;
    for (const c of bucket ?? []) {
      const o = first[c];
      if (q(p[o * 3]) === x && q(p[o * 3 + 1]) === y && q(p[o * 3 + 2]) === z) { id = c; break; }
    }
    if (id < 0) {
      id = first.length;
      first.push(i);
      if (bucket) bucket.push(id); else table.set(key, [id]);
    }
    ids[i] = id;
  }
  return { ids, count: first.length };
}

/**
 * Normais e desgaste. A normal de cada canto soma as faces vizinhas que formam curva com ela, com peso pela área: a face grande manda,
 * e o bisel inteiro vira um arredondado limpo. O desgaste é a curvatura convexa: quina fina gasta, tubo grosso não.
 */
function finish(source: THREE.BufferGeometry, crease: number, fine: boolean): Soup {
  const flat = source.index ? source.toNonIndexed() : source;
  const p = flat.getAttribute('position').array;
  const { ids, count } = weld(p);
  const faces = p.length / 9;
  const fn = new Float32Array(faces * 3);
  const area = new Float32Array(faces);
  const keep: number[] = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const around: number[][] = Array.from({ length: count }, () => []);
  for (let f = 0; f < faces; f++) {
    a.fromArray(p, f * 9);
    b.fromArray(p, f * 9 + 3).sub(a);
    c.fromArray(p, f * 9 + 6).sub(a);
    b.cross(c);
    const l = b.length();
    if (l < 1e-9 || ids[f * 3] === ids[f * 3 + 1] || ids[f * 3 + 1] === ids[f * 3 + 2] || ids[f * 3] === ids[f * 3 + 2]) continue;
    area[f] = l / 2;
    fn.set([b.x / l, b.y / l, b.z / l], f * 3);
    keep.push(f);
    for (let k = 0; k < 3; k++) around[ids[f * 3 + k]].push(f);
  }
  const dot = (f: number, g: number) => fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2];
  // Curvatura convexa por ponto, tirada das arestas.
  const sharp = new Float32Array(count);
  const edges = new Map<number, number>();
  for (const f of keep) {
    for (let k = 0; k < 3; k++) {
      const [i, j] = [f * 3 + k, f * 3 + ((k + 1) % 3)];
      const [lo, hi] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]];
      const key = lo * count + hi;
      const g = edges.get(key);
      if (g === undefined) { edges.set(key, f); continue; }
      const angle = Math.acos(Math.min(1, Math.max(-1, dot(f, g))));
      if (angle < 0.05) continue;
      // Convexa quando o terceiro vértice da vizinha fica atrás do plano desta.
      const third = [0, 1, 2].map((m) => g * 3 + m).find((v) => ids[v] !== lo && ids[v] !== hi)!;
      a.fromArray(p, i * 3);
      b.fromArray(p, third * 3).sub(a);
      if (b.x * fn[f * 3] + b.y * fn[f * 3 + 1] + b.z * fn[f * 3 + 2] > -1e-5) continue;
      const length = a.distanceTo(c.fromArray(p, j * 3)) || 1e-4;
      const span = (area[f] + area[g]) / length;
      const bend = angle / Math.max(span, 0.02);
      sharp[lo] = Math.max(sharp[lo], bend);
      sharp[hi] = Math.max(sharp[hi], bend);
    }
  }
  const limit = Math.cos(crease);
  const out: Soup = { position: [], normal: [], edge: [] };
  const n = new THREE.Vector3();
  for (const f of keep) {
    let longest = 0;
    for (let k = 0; k < 3; k++) longest = Math.max(longest, a.fromArray(p, f * 9 + k * 3).distanceTo(b.fromArray(p, f * 9 + ((k + 1) % 3) * 3)));
    const height = (area[f] * 2) / longest;
    const strip = !fine && height < 0.3 && longest > height * 3;
    for (let k = 0; k < 3; k++) {
      const v = f * 3 + k;
      n.set(0, 0, 0);
      for (const g of around[ids[v]]) if (dot(f, g) >= limit) n.addScaledVector(b.fromArray(fn, g * 3), area[g]);
      if (n.lengthSq() < 1e-12) n.fromArray(fn, f * 3);
      n.normalize();
      out.position.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
      out.normal.push(n.x, n.y, n.z);
      out.edge.push(strip ? 0.5 : THREE.MathUtils.smoothstep(sharp[ids[v]], 1.1, 4.2));
    }
  }
  if (flat !== source) flat.dispose();
  source.dispose();
  return out;
}

/** Letras de traço reto numa grade de 2 por 4: cada traço é x0 y0 x1 y1. */
const GLYPHS: Record<string, string> = {
  0: '0004 0424 2420 2000', 1: '1014 0314', 2: '0424 2422 2202 0200 0020', 3: '0424 2420 2000 0222', 4: '0402 0222 2420', 5: '2404 0402 0222 2220 2000', 6: '2404 0400 0020 2022 2202',
  7: '0424 2410', 8: '0004 0424 2420 2000 0222', 9: '2202 0204 0424 2420 2000', A: '0004 0424 2420 0222', B: '0004 0414 1423 2312 0222 2220 2000', C: '2404 0400 0020', D: '0004 0414 1423 2321 2110 1000',
  E: '2404 0400 0020 0212', F: '2404 0400 0212', G: '2404 0400 0020 2022 2212', H: '0004 2024 0222', I: '1014', J: '2420 2000 0001', K: '0004 0224 0220', L: '0400 0020', M: '0004 0412 1224 2420', N: '0004 0420 2024', O: '0004 0424 2420 2000',
  P: '0004 0424 2422 2202', R: '0004 0424 2422 2202 1220', S: '2404 0402 0222 2220 2000', T: '0424 1410', U: '0400 0020 2024', V: '0410 1024', W: '0400 0012 1220 2024', X: '0024 0420', Y: '0412 2412 1210', Z: '0424 2400 0020', '-': '0222', '.': '0001', '/': '0024',
};

/** Algarismos de sete traços, na mesma grade. */
const DIGITS: Record<string, string> = {
  0: '0424 2422 2220 0020 0002 0204', 3: '0424 2422 0222 2220 0020', 5: '0424 0204 0222 2220 0020', 6: '0424 0204 0222 2220 0020 0002', 7: '0424 2422 2220', 8: '0424 2422 2220 0020 0002 0204 0222',
};

// ─── Peças ───────────────────────────────────────────────────────────────────

export interface PieceOptions {
  x?: number;
  bevel?: number;
  hole?: P2[] | P2[][];
  /** Ângulo, em radianos, até onde duas faces ainda são a mesma curva. */
  crease?: number;
  /** Quanto esta peça gasta em relação ao normal do acabamento. */
  wear?: number;
}

/** Fatias do bisel: a normal ponderada já arredonda, então só o bisel largo precisa de mais de uma. */
const bevelCuts = (b: number, fine: boolean): number => (!fine || b < 0.15 ? 1 : b < 0.34 ? 2 : 3);

const loops = (hole?: P2[] | P2[][]): P2[][] => (!hole?.length ? [] : Array.isArray(hole[0][0]) ? (hole as P2[][]) : [hole as P2[]]);

/** Junta peças por parte móvel e material. */
export class Kit {
  slot: Slot = 'body';
  /** Detalhe de 1ª pessoa. Falso na arma dos outros jogadores: menos bisel, sem parafuso nem gravação. */
  readonly fine: boolean;
  private readonly bins = new Map<string, { position: number[]; normal: number[]; surf: number[] }>();
  private seed = 7;

  constructor(fine = true) {
    this.fine = fine;
  }

  /** Só na versão de perto. */
  detail(draw: (k: this) => void): this {
    if (this.fine) draw(this);
    return this;
  }

  private outline<T extends P2>(points: T[]): T[] {
    return this.fine ? points : coarse(points, 0.16);
  }

  /** Perfil de torno: de longe, chanfro e filete somem. */
  private lines(profile: P2[]): P2[] {
    if (this.fine) return profile;
    return profile.filter(([a, r], i) => i === 0 || i === profile.length - 1 || !(Math.hypot(a - profile[i - 1][0], r - profile[i - 1][1]) < 0.16));
  }

  private seg(n: number): number {
    return this.fine ? n : Math.max(6, Math.round(n * 0.32));
  }

  /** Entrega uma geometria em centímetros, com o cano em -Z. */
  put(source: THREE.BufferGeometry, finishName: FinishName, { material = 'gun', crease = 0.7, wear = 1 }: { material?: PartMaterial; crease?: number; wear?: number } = {}): this {
    const soup = finish(source, crease, this.fine);
    const key = `${this.slot}|${material}`;
    let bin = this.bins.get(key);
    if (!bin) this.bins.set(key, (bin = { position: [], normal: [], surf: [] }));
    const id = finishIndex(finishName) / 255;
    // Cada peça sai um fio mais clara ou mais escura que a vizinha, como num conjunto de verdade.
    this.seed = (Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed) + 0x6d2b79f5) >>> 0;
    const tone = 0.5 + ((this.seed % 1000) / 1000 - 0.5) * 0.5;
    for (let i = 0; i < soup.position.length; i++) bin.position.push(soup.position[i]);
    for (let i = 0; i < soup.normal.length; i++) bin.normal.push(soup.normal[i]);
    for (const e of soup.edge) bin.surf.push(0, Math.min(1, e * wear), id, tone);
    return this;
  }

  /** Perfil lateral extrudado na largura. O bisel fica dentro da medida pedida. */
  side(points: P2[], width: number, finishName: FinishName, { x = 0, bevel = 0.16, hole, crease, wear }: PieceOptions = {}, material?: PartMaterial): this {
    const shape = new THREE.Shape(this.outline(points).map(([f, y]) => new THREE.Vector2(f, y)));
    for (const loop of loops(hole)) shape.holes.push(new THREE.Path(this.outline(loop).map(([f, y]) => new THREE.Vector2(f, y))));
    const b = Math.min(this.fine || bevel > 0.24 ? bevel : 0, width / 2.05);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(1e-3, width - b * 2), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: bevelCuts(b, this.fine), curveSegments: 6,
    });
    return this.put(geometry.translate(0, 0, b - width / 2).rotateY(Math.PI / 2).translate(x, 0, 0), finishName, { material, crease, wear });
  }

  block(f0: number, f1: number, y0: number, y1: number, width: number, finishName: FinishName, options: PieceOptions = {}): this {
    return this.side([[f0, y0], [f1, y0], [f1, y1], [f0, y1]], width, finishName, { bevel: 0.1, ...options });
  }

  /** Seção transversal (x, y) extrudada ao longo do cano. */
  bar(f0: number, f1: number, section: Section, finishName: FinishName, { bevel = 0.12, hole, crease, wear }: PieceOptions = {}, material?: PartMaterial): this {
    const shape = new THREE.Shape(this.outline(section).map(([x, y]) => new THREE.Vector2(x, y)));
    for (const loop of loops(hole)) shape.holes.push(new THREE.Path(this.outline(loop).map(([x, y]) => new THREE.Vector2(x, y))));
    if (!this.fine && bevel < 0.24) bevel = 0;
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(1e-3, f1 - f0 - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: bevelCuts(bevel, this.fine),
      // A oclusão mora no vértice: sem anéis no meio, o escuro das pontas toma a peça inteira.
      steps: this.fine ? Math.max(1, Math.min(8, Math.round((f1 - f0) / 3))) : 1,
    });
    return this.put(geometry.translate(0, 0, -f1 + bevel), finishName, { material, crease, wear });
  }

  /** Volume esculpido por estações ao longo de uma curva: coronha, guarda-mão e punho sem face plana. */
  loft(stations: Station[], finishName: FinishName, { x = 0, seg = 26, steps = 4, cap = 0.35, wear, shape }: { x?: number; seg?: number; steps?: number; cap?: number; wear?: number; shape?: (at: { u: number; angle: number; f: number }) => number } = {}, material?: PartMaterial): this {
    const around = this.seg(seg);
    const path = new THREE.CatmullRomCurve3(stations.map(([f, y]) => new THREE.Vector3(f, y, 0)), false, 'centripetal');
    const size = new THREE.CatmullRomCurve3(stations.map(([, , w, h, n = 3]) => new THREE.Vector3(w, h, n)), false, 'centripetal');
    const count = (stations.length - 1) * (this.fine ? steps : 1);
    const rings: { c: THREE.Vector3; t: THREE.Vector3; w: number; h: number; n: number; u: number }[] = [];
    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const s = size.getPoint(u);
      rings.push({ c: path.getPoint(u), t: path.getTangent(u), w: s.x, h: s.y, n: Math.max(1.6, s.z), u });
    }
    // Pontas abauladas.
    const close = (r: (typeof rings)[number], way: number) => (this.fine ? [[0.45, 0.94], [0.85, 0.78], [1, 0.5], [1.04, 0]] : [[0.8, 0]]).map(([d, k]) => (
      { ...r, c: r.c.clone().addScaledVector(r.t, way * d * cap * Math.min(r.w, r.h)), w: r.w * k, h: r.h * k }
    ));
    rings.unshift(...close(rings[0], -1).reverse());
    rings.push(...close(rings[rings.length - 1], 1));
    const position: number[] = [];
    for (const r of rings) {
      for (let s = 0; s < around; s++) {
        const a = (s / around) * Math.PI * 2;
        const at = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / r.n);
        const swell = shape ? 1 + shape({ u: r.u, angle: a, f: r.c.x }) : 1;
        const [sx, sy] = [at(Math.cos(a)) * r.w * swell, at(Math.sin(a)) * r.h * swell];
        // A normal do perfil é a tangente girada 90° no plano da arma.
        position.push(x + sx, r.c.y + r.t.x * sy, -(r.c.x - r.t.y * sy));
      }
    }
    const index: number[] = [];
    for (let j = 0; j < rings.length - 1; j++) {
      for (let s = 0; s < around; s++) {
        const [a, b] = [j * around + s, j * around + ((s + 1) % around)];
        index.push(a, a + around, b, b, a + around, b + around);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    return this.put(geometry, finishName, { crease: 0.95, wear, material });
  }

  /** Torno ao longo do cano: pares [forward, raio]. */
  lathe(profile: P2[], y: number, finishName: FinishName, { x = 0, seg = 28, crease, wear }: { x?: number; seg?: number; crease?: number; wear?: number } = {}, material?: PartMaterial): this {
    const geometry = new THREE.LatheGeometry(this.lines(profile).map(([f, r]) => new THREE.Vector2(r, f)), this.seg(seg));
    return this.put(geometry.rotateX(-Math.PI / 2).translate(x, y, 0), finishName, { material, crease, wear });
  }

  /** Tubo com as bocas chanfradas. */
  tube(f0: number, f1: number, y: number, r: number, finishName: FinishName, { x = 0, end = r, seg = 24, chamfer = 0.08 }: { x?: number; end?: number; seg?: number; chamfer?: number } = {}): this {
    const c = Math.min(chamfer, r * 0.4, end * 0.4, (f1 - f0) / 3);
    const profile: P2[] = [[f0, 0], [f0, r - c], ...(this.fine ? [[f0 + c * 0.3, r - c * 0.3] as P2] : []), [f0 + c, r], [f1 - c, end], ...(this.fine ? [[f1 - c * 0.3, end - c * 0.3] as P2] : []), [f1, end - c], [f1, 0]];
    // Vareta fina é quina por todo lado: sem freio, gastaria inteira.
    return this.lathe(profile, y, finishName, { x, seg, wear: Math.min(1, r / 0.7) ** 2 });
  }

  /** Tubo oco, com parede: boca de cano e de silenciador. */
  pipe(f0: number, f1: number, y: number, r: number, bore: number, finishName: FinishName, { x = 0, seg = 28, chamfer = 0.08, depth = 2 }: { x?: number; seg?: number; chamfer?: number; depth?: number } = {}): this {
    const c = chamfer;
    this.lathe([[f0, 0], [f0, r - c], [f0 + c * 0.3, r - c * 0.3], [f0 + c, r], [f1 - c, r], [f1 - c * 0.3, r - c * 0.3], [f1, r - c], [f1, bore + c * 0.6], [f1 - c * 0.6, bore], [f1 - depth, bore]], y, finishName, { x, seg });
    return this.lathe([[f1 - depth, bore + 0.02], [f1 - depth, 0]], y, 'void', { x, seg: 12 });
  }

  /** Torno em pé, para granadas: pares [altura, raio]. */
  spin(profile: P2[], finishName: FinishName, { seg = 32, crease, x = 0, f = 0, wear }: { seg?: number; crease?: number; x?: number; f?: number; wear?: number } = {}, material?: PartMaterial): this {
    return this.put(new THREE.LatheGeometry(this.lines(profile).map(([y, r]) => new THREE.Vector2(r, y)), this.seg(seg)).translate(x, 0, -f), finishName, { material, crease, wear });
  }

  /** Torno de lado, para pinos, parafusos e torres: pares [x, raio]. */
  turn(profile: P2[], f: number, y: number, finishName: FinishName, { seg = 16, crease, wear }: { seg?: number; crease?: number; wear?: number } = {}, material?: PartMaterial): this {
    const geometry = new THREE.LatheGeometry(this.lines(profile).map(([x, r]) => new THREE.Vector2(r, x)), this.seg(seg));
    return this.put(geometry.rotateZ(-Math.PI / 2).translate(0, y, -f), finishName, { material, crease, wear });
  }

  /** Pino que atravessa a peça, com as duas pontas chanfradas. */
  pin(x0: number, x1: number, f: number, y: number, r: number, finishName: FinishName, seg = 14): this {
    const [a, b] = x0 < x1 ? [x0, x1] : [x1, x0];
    const c = Math.min(r * 0.35, (b - a) / 3);
    return this.turn([[a, 0], [a, r - c], [a + c, r], [b - c, r], [b, r - c], [b, 0]], f, y, finishName, { seg });
  }

  /** Rebite de cabeça redonda dos dois lados. De longe não se vê. */
  rivet(half: number, f: number, y: number, r: number, finishName: FinishName): this {
    const h = r * 0.5;
    const dome: P2[] = [[half - 0.06, r], [half + h * 0.35, r * 0.93], [half + h * 0.75, r * 0.62], [half + h, 0]];
    return this.detail(() => {
      this.turn(dome, f, y, finishName, { seg: 12 });
      this.turn(dome.map(([x, q]): P2 => [-x, q]).reverse(), f, y, finishName, { seg: 12 });
    });
  }

  /** Parafuso com a cabeça para fora do lado `s`: fenda, allen ou torx leem como furo escuro. */
  screw(s: 1 | -1, half: number, f: number, y: number, r: number, finishName: FinishName, head: 'slot' | 'hex' = 'hex', spin = 0.5): this {
    const top = half + r * 0.28;
    const rim: P2[] = [[half - 0.1, r], [top - r * 0.14, r], [top - r * 0.03, r * 0.95], [top, r * 0.84], [top, 0]];
    this.turn(s > 0 ? rim : rim.map(([x, q]): P2 => [-x, q]).reverse(), f, y, finishName, { seg: 18 });
    return this.detail(() => {
      const geometry = head === 'slot'
        ? new THREE.BoxGeometry(0.02, r * 0.3, r * 1.7).rotateX(spin)
        : new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.02, 6).rotateZ(Math.PI / 2).rotateX(spin);
      this.put(geometry.translate(s * (top + 0.008), y, -f), 'void');
    });
  }

  /** Trilho Picatinny: dentes de seção sextavada sobre a base, no passo real de 1 cm. `turn` gira em torno do cano. */
  rail(f0: number, f1: number, y: number, finishName: FinishName, { x = 0, turn = 0, width = 2.12, base = 0.35 }: { x?: number; turn?: number; width?: number; base?: number } = {}): this {
    const w = width / 2;
    const place = (g: THREE.BufferGeometry) => g.rotateZ(turn).translate(x, y, 0);
    const extrude = (a: number, b: number, section: Section, bevel: number) => {
      const shape = new THREE.Shape(section.map(([sx, sy]) => new THREE.Vector2(sx, sy)));
      const on = this.fine && bevel > 0;
      return new THREE.ExtrudeGeometry(shape, { depth: b - a - (on ? bevel * 2 : 0), bevelEnabled: on, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 }).translate(0, 0, -b + (on ? bevel : 0));
    };
    this.put(place(extrude(f0, f1, [[-w * 0.74, 0], [w * 0.74, 0], [w * 0.74, base], [-w * 0.74, base]], 0)), finishName);
    if (!this.fine) return this.put(place(extrude(f0, f1, [[-w, base + 0.1], [w, base + 0.1], [w * 0.8, base + 0.42], [-w * 0.8, base + 0.42]], 0)), finishName);
    const tooth: Section = [[-w * 0.74, base - 0.05], [w * 0.74, base - 0.05], [w, base + 0.18], [w, base + 0.26], [w * 0.78, base + 0.44], [-w * 0.78, base + 0.44], [-w, base + 0.26], [-w, base + 0.18]];
    for (let f = f0 + 0.05; f + 0.5 <= f1 + 0.01; f += 1) this.put(place(extrude(f, f + 0.52, tooth, 0.05)), finishName);
    return this;
  }

  /** Fita de seção retangular que segue um caminho no perfil: guarda-mato, alavanca, mola chata. */
  strip(path: P2[], thick: number, width: number, finishName: FinishName, { x = 0, steps = 0, closed = false, bevel = 0.05 }: { x?: number; steps?: number; closed?: boolean; bevel?: number } = {}): this {
    const curve = new THREE.CatmullRomCurve3(path.map(([f, y]) => new THREE.Vector3(x, y, -f)), closed, 'centripetal');
    const w = width / 2;
    const t = thick / 2;
    const b = Math.min(bevel, w * 0.45, t * 0.45);
    const ring: Section = this.fine ? [[-w + b, -t], [w - b, -t], [w - b * 0.3, -t + b * 0.3], [w, -t + b], [w, t - b], [w - b * 0.3, t - b * 0.3], [w - b, t], [-w + b, t], [-w + b * 0.3, t - b * 0.3], [-w, t - b], [-w, -t + b], [-w + b * 0.3, -t + b * 0.3]] : [[-w, -t], [w, -t], [w, t], [-w, t]];
    return this.sweep(curve, this.fine ? steps || path.length * 5 : Math.min(6, path.length + 1), ring, new THREE.Vector3(1, 0, 0), finishName, closed);
  }

  /** Arame ou cabo por pontos no espaço [x, y, f]. */
  wire(points: [x: number, y: number, f: number][], r: number, finishName: FinishName, { steps = points.length * 6, seg = 8, closed = false }: { steps?: number; seg?: number; closed?: boolean } = {}): this {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, f]) => new THREE.Vector3(x, y, -f)), closed, 'centripetal');
    const n = this.fine ? seg : 4;
    const ring = Array.from({ length: n }, (_, i): [number, number] => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);
    return this.sweep(curve, this.fine ? steps : Math.ceil(steps / 3), ring, null, finishName, closed);
  }

  /** Correia: seção chata que segue pontos no espaço, com a face virada para `face`. */
  strap(points: [x: number, y: number, f: number][], width: number, thick: number, face: [number, number, number], finishName: FinishName, steps = points.length * 5): this {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, f]) => new THREE.Vector3(x, y, -f)), false, 'centripetal');
    const [w, t] = [width / 2, thick / 2];
    return this.sweep(curve, steps, [[-w, -t], [w, -t], [w, t], [-w, t]], null, finishName, false, new THREE.Vector3(...face));
  }

  private sweep(curve: THREE.CatmullRomCurve3, steps: number, ring: Section, side: THREE.Vector3 | null, finishName: FinishName, closed: boolean, face?: THREE.Vector3): this {
    const position: number[] = [];
    const n = ring.length;
    const frames = side || face ? null : curve.computeFrenetFrames(steps, closed);
    const [u, v, t, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i <= steps; i++) {
      curve.getPointAt(i / steps, c);
      curve.getTangentAt(i / steps, t);
      if (frames) {
        u.copy(frames.normals[i]);
        v.copy(frames.binormals[i]);
      } else if (face) {
        v.copy(face).addScaledVector(t, -face.dot(t)).normalize();
        u.crossVectors(v, t).normalize();
      } else {
        u.copy(side!);
        v.crossVectors(t, u).normalize();
      }
      for (const [a, b] of ring) position.push(c.x + u.x * a + v.x * b, c.y + u.y * a + v.y * b, c.z + u.z * a + v.z * b);
    }
    const index: number[] = [];
    for (let j = 0; j < steps; j++) {
      for (let s = 0; s < n; s++) {
        const [a, b] = [j * n + s, j * n + ((s + 1) % n)];
        index.push(a, b, a + n, b, b + n, a + n);
      }
    }
    if (!closed) for (let s = 1; s < n - 1; s++) index.push(0, s + 1, s, steps * n, steps * n + s, steps * n + s + 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    // O sentido da moldura muda com a curva: vira a malha se ela saiu do avesso.
    if (volumeOf(geometry) < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    geometry.setIndex(index);
    return this.put(geometry, finishName, { crease: 0.75 });
  }

  /** Mola helicoidal ao longo do cano. */
  spring(f0: number, f1: number, y: number, r: number, turns: number, wire: number, finishName: FinishName, x = 0): this {
    if (!this.fine) return this.tube(f0, f1, y, r, finishName, { x, seg: 10 });
    const points = Array.from({ length: turns * 8 + 1 }, (_, i): [number, number, number] => {
      const a = (i / 8) * Math.PI * 2;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r, f0 + ((f1 - f0) * i) / (turns * 8)];
    });
    return this.wire(points, wire, finishName, { steps: turns * 14, seg: 5 });
  }

  /** Argola no plano pedido por dois giros. */
  ring(x: number, y: number, f: number, r: number, wire: number, finishName: FinishName, turn: [number, number] = [0, 0]): this {
    return this.put(new THREE.TorusGeometry(r, wire, this.seg(10), this.seg(30)).rotateX(turn[0]).rotateY(turn[1]).translate(x, y, -f), finishName, { crease: 1 });
  }

  ball(x: number, y: number, f: number, r: number, finishName: FinishName, squash: [number, number, number] = [1, 1, 1]): this {
    return this.put(new THREE.SphereGeometry(r, this.seg(20), this.seg(14)).scale(...squash).translate(x, y, -f), finishName, { crease: 1 });
  }

  /** Lâmina com desbaste: cada estação liga o dorso (f, y) ao fio (f, y) com uma espessura. `grind` é onde o desbaste começa, do dorso (0) ao fio (1). */
  blade(stations: [number, number, number, number, number][], finishName: FinishName, { material, x = 0, grind = 0.45 }: { material?: PartMaterial; x?: number; grind?: number } = {}): this {
    const position: number[] = [];
    const n = 8;
    for (const [fs, ys, fe, ye, thick] of stations) {
      const t = thick / 2;
      const e = Math.min(0.012, t);
      const chamfer = Math.min(0.12, (t * 0.5) / (Math.hypot(fe - fs, ye - ys) || 1));
      for (const [px, k] of [[-t * 0.55, 0], [t * 0.55, 0], [t, chamfer], [t, grind], [e, 1], [-e, 1], [-t, grind], [-t, chamfer]]) position.push(x + px, ys + (ye - ys) * k, -(fs + (fe - fs) * k));
    }
    // Os três lados do desbaste saem à parte, polidos.
    const index: [number[], number[]] = [[], []];
    for (let j = 0; j < stations.length - 1; j++) {
      for (let s = 0; s < n; s++) {
        const [a, b] = [j * n + s, j * n + ((s + 1) % n)];
        index[s >= 3 && s <= 5 ? 1 : 0].push(a, b, a + n, b, b + n, a + n);
      }
    }
    const last = (stations.length - 1) * n;
    for (let s = 1; s < n - 1; s++) index[0].push(0, s + 1, s, last, last + s, last + s + 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index.flat());
    const inside = volumeOf(geometry) < 0;
    index.forEach((list, i) => {
      if (inside) for (let k = 0; k < list.length; k += 3) [list[k + 1], list[k + 2]] = [list[k + 2], list[k + 1]];
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', geometry.getAttribute('position'));
      part.setIndex(list);
      this.put(part, i ? 'chrome' : finishName, { crease: 0.16, material, wear: 0.4 });
    });
    return this;
  }

  /**
   * Letras de traço reto. `place` leva o ponto da caneta (centímetros para a direita e para cima, vistos de frente) até a peça,
   * em x, y e z do kit. `segments` usa os sete traços de um visor.
   */
  letters(text: string, height: number, place: (right: number, up: number) => [number, number, number], finishName: FinishName = 'etch', { segments = false, weight = 0.36, material }: { segments?: boolean; weight?: number; material?: PartMaterial } = {}): this {
    const position: number[] = [];
    const u = height / 4;
    const w = weight / 2;
    let pen = 0;
    for (const letter of text) {
      for (const stroke of (segments ? DIGITS : GLYPHS)[letter]?.split(' ') ?? []) {
        const [x0, y0, x1, y1] = [...stroke].map(Number);
        const l = Math.hypot(x1 - x0, y1 - y0);
        const [dx, dy] = [((x1 - x0) / l) * w, ((y1 - y0) / l) * w];
        const at = (px: number, py: number) => place((pen + px) * u, py * u);
        // No visor os traços não se tocam; na gravação, a ponta passa meia largura.
        const e = segments ? -0.9 : 1;
        const [a, b, c, d] = [at(x0 - dx * e - dy, y0 - dy * e + dx), at(x0 - dx * e + dy, y0 - dy * e - dx), at(x1 + dx * e + dy, y1 + dy * e - dx), at(x1 + dx * e - dy, y1 + dy * e + dx)];
        position.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
      pen += letter === ' ' ? 2 : letter === '.' ? 1.4 : 3.1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    return this.put(geometry, finishName, { wear: 0, material });
  }

  /** Gravação a laser na lateral `s` da arma, a partir de `f`. Quem olha a esquerda lê da boca para a coronha. */
  etch(text: string, s: 1 | -1, f: number, y: number, x: number, height: number, finishName: FinishName = 'etch'): this {
    return this.fine ? this.letters(text, height, (right, up) => [s * x, y + up, -(f + s * right)], finishName) : this;
  }

  /** Uma malha por parte móvel e material, em metros, com vértices repetidos soldados. */
  build(): ArsenalPart[] {
    return [...this.bins].map(([key, bin]) => {
      const [slot, material] = key.split('|') as [Slot, PartMaterial];
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(bin.position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bin.normal, 3));
      geometry.setAttribute('surf', new THREE.Float32BufferAttribute(bin.surf, 4));
      const merged = mergeVertices(geometry, 1e-3);
      geometry.dispose();
      return { slot, material, geometry: merged.scale(CM, CM, CM) };
    });
  }
}

/** Volume com sinal: negativo quando a malha está do avesso. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  const p = geometry.getAttribute('position');
  const index = geometry.index!;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sum = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    sum += a.dot(b.cross(c));
  }
  return sum;
}
