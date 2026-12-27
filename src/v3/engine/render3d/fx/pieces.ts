// Peças modeladas do cenário (dressing/scene.ts) para a bala: caixote, porta, ar-condicionado, janela. Elas ficam por cima da
// malha do mapa, e é nelas que a marca tem de grudar. Sem índice próprio: cada bala testa só os blocos por onde passa, nos
// mesmos vetores de 16 bits que a placa já usa.
import * as THREE from 'three';
import { FINISH_NAMES } from '../dressing/finishes.ts';
import type { Finish } from '../dressing/finishes.ts';
import type { Point3 } from '../solids.ts';

/** Passo da posição guardada em 16 bits, em relação ao lado do bloco. */
const STEPS = 65535;

interface Block {
  min: THREE.Vector3;
  /** Unidades da cena por passo. */
  step: number;
  /** Caixa justa dos vértices, em passos. */
  lo: number[];
  hi: number[];
  /** Quatro números por vértice, como o três primeiros da posição e os da cor. */
  position: ArrayLike<number>;
  tint: ArrayLike<number>;
  index: ArrayLike<number>;
}

export interface PieceHit {
  /** Fração 0..1 do segmento. */
  t: number;
  finish: Finish;
  /** Cor em luz linear. */
  color: THREE.Color;
  /** Virada para o começo do segmento. */
  normal: THREE.Vector3;
}

const NONE: ReadonlySet<Finish> = new Set();

export class Pieces {
  private readonly blocks: Block[] = [];

  /** `group` é o dos blocos do cenário; sem ele, não há peça nenhuma. */
  constructor(group: THREE.Object3D | null | undefined) {
    for (const child of group?.children ?? []) {
      const { geometry, position: min, scale } = child as THREE.Mesh;
      const [position, tint, index] = [geometry?.getAttribute('position')?.array, geometry?.getAttribute('aTint')?.array, geometry?.index?.array];
      if (!position || !tint || !index) continue;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < position.length; i += 4) for (let k = 0; k < 3; k++) {
        const v = position[i + k];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
      this.blocks.push({ min, step: scale.x / STEPS, lo, hi, position, tint, index });
    }
  }

  /** Primeira peça entre dois pontos da cena. A bala atravessa os acabamentos de `through`. */
  hit(from: Point3, to: Point3, through: ReadonlySet<Finish> = NONE): PieceHit | null {
    let best = 1;
    let found: Block | null = null;
    let struck = 0;
    for (const b of this.blocks) {
      const k = 1 / b.step;
      const [ox, oy, oz] = [(from.x - b.min.x) * k, (from.y - b.min.y) * k, (from.z - b.min.z) * k];
      const [dx, dy, dz] = [(to.x - from.x) * k, (to.y - from.y) * k, (to.z - from.z) * k];
      if (!crosses(b, ox, oy, oz, dx, dy, dz, best)) continue;
      const { position: p, index, tint } = b;
      for (let i = 0; i < index.length; i += 3) {
        const [a, c, e] = [index[i] * 4, index[i + 1] * 4, index[i + 2] * 4];
        const ax = p[a], ay = p[a + 1], az = p[a + 2];
        const ux = p[c] - ax, uy = p[c + 1] - ay, uz = p[c + 2] - az;
        const vx = p[e] - ax, vy = p[e + 1] - ay, vz = p[e + 2] - az;
        const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
        const det = ux * hx + uy * hy + uz * hz;
        if (det === 0) continue;
        const sx = ox - ax, sy = oy - ay, sz = oz - az;
        const u = (sx * hx + sy * hy + sz * hz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const t = (vx * qx + vy * qy + vz * qz) / det;
        if (t < 0 || t >= best || through.has(FINISH_NAMES[tint[a + 3]])) continue;
        [best, found, struck] = [t, b, i];
      }
    }
    if (!found) return null;
    const { position: p, index, tint } = found;
    const [a, c, e] = [index[struck] * 4, index[struck + 1] * 4, index[struck + 2] * 4];
    const normal = U.set(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]).cross(V.set(p[e] - p[a], p[e + 1] - p[a + 1], p[e + 2] - p[a + 2])).normalize().clone();
    if (normal.x * (to.x - from.x) + normal.y * (to.y - from.y) + normal.z * (to.z - from.z) > 0) normal.negate();
    // A cor é guardada na raiz de 2,2.
    const color = new THREE.Color(...([0, 1, 2].map((k) => ((tint[a + k] + tint[c + k] + tint[e + k]) / 765) ** 2.2) as [number, number, number]));
    return { t: best, finish: FINISH_NAMES[tint[a + 3]], color, normal };
  }

  /** Triângulos que tocam o cubo de meio lado `r` em volta de `at`: nove números da cena de cada vez, no mesmo vetor. */
  near(at: Point3, r: number, visit: (tri: Float64Array) => void): void {
    for (const b of this.blocks) {
      const k = 1 / b.step;
      const lo = [(at.x - r - b.min.x) * k, (at.y - r - b.min.y) * k, (at.z - r - b.min.z) * k];
      const hi = [(at.x + r - b.min.x) * k, (at.y + r - b.min.y) * k, (at.z + r - b.min.z) * k];
      if (lo.some((v, i) => v > b.hi[i]) || hi.some((v, i) => v < b.lo[i])) continue;
      const { position: p, index } = b;
      const min = [b.min.x, b.min.y, b.min.z];
      for (let i = 0; i < index.length; i += 3) {
        const [a, c, e] = [index[i] * 4, index[i + 1] * 4, index[i + 2] * 4];
        let away = false;
        for (let n = 0; n < 3 && !away; n++) {
          const [x, y, z] = [p[a + n], p[c + n], p[e + n]];
          away = (x > hi[n] && y > hi[n] && z > hi[n]) || (x < lo[n] && y < lo[n] && z < lo[n]);
        }
        if (away) continue;
        for (let n = 0; n < 3; n++) [TRI[n], TRI[3 + n], TRI[6 + n]] = [min[n] + p[a + n] * b.step, min[n] + p[c + n] * b.step, min[n] + p[e + n] * b.step];
        visit(TRI);
      }
    }
  }
}

/** O segmento passa pela caixa do bloco antes de `best`? */
function crosses(b: Block, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, best: number): boolean {
  let enter = 0;
  let leave = best;
  for (let k = 0; k < 3; k++) {
    const [o, d] = k === 0 ? [ox, dx] : k === 1 ? [oy, dy] : [oz, dz];
    if (Math.abs(d) < 1e-9) {
      if (o < b.lo[k] || o > b.hi[k]) return false;
      continue;
    }
    const [s, e] = [(b.lo[k] - o) / d, (b.hi[k] - o) / d];
    enter = Math.max(enter, Math.min(s, e));
    leave = Math.min(leave, Math.max(s, e));
  }
  return enter <= leave;
}

const U = new THREE.Vector3();
const V = new THREE.Vector3();
const TRI = new Float64Array(9);
