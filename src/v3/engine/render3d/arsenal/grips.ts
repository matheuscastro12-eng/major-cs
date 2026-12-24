// Onde e como cada mão pega cada arma, e quem fecha os dedos até encostar.
// Tudo no espaço da arma em centímetros: x para a direita, y para cima, f para a boca do cano.
import * as THREE from 'three';
import { chains } from './hand.ts';
import type { HandPose } from './hand.ts';

type V3 = [number, number, number];

/** `at` (na arma) encosta em `on` (na mão). `fingers` é para onde os dedos apontam e `pinky` vai do polegar ao mínimo. */
export interface Hold {
  at: V3;
  on: V3;
  fingers: V3;
  pinky: V3;
  /** De onde os dedos começam a fechar. */
  open?: Partial<HandPose>;
  /** Dedo que não fecha: fica como está em `open`. */
  still?: number[];
}

export interface Grips {
  right: Hold;
  left?: Hold;
  /** Mão esquerda no carregador e na alavanca, para a recarga. */
  mag?: Hold;
  charge?: Hold;
}

/** Matriz da mão para a arma, em centímetros. A esquerda sai espelhada. */
export function holdMatrix({ at, on, fingers, pinky }: Hold, left: boolean): THREE.Matrix4 {
  const y = new THREE.Vector3(fingers[0], fingers[1], -fingers[2]).normalize();
  const x = new THREE.Vector3(pinky[0], pinky[1], -pinky[2]);
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).multiplyScalar(left ? -1 : 1);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  const p = new THREE.Vector3(...on).applyMatrix4(m);
  return m.setPosition(at[0] - p.x, at[1] - p.y, -at[2] - p.z);
}

// ─── Fechar os dedos ─────────────────────────────────────────────────────────

/** Menor distância de um ponto a uma lista de triângulos, parando assim que fica abaixo de `enough`. */
export function touches(tris: Float32Array, spheres: Float32Array, p: THREE.Vector3, enough: number): boolean {
  const [px, py, pz] = [p.x, p.y, p.z];
  for (let i = 0, s = 0; i < tris.length; i += 9, s += 4) {
    const [cx, cy, cz] = [spheres[s] - px, spheres[s + 1] - py, spheres[s + 2] - pz];
    const reach = spheres[s + 3] + enough;
    if (cx * cx + cy * cy + cz * cz > reach * reach) continue;
    // Ponto mais perto no triângulo (Ericson).
    const [ax, ay, az] = [tris[i], tris[i + 1], tris[i + 2]];
    const [abx, aby, abz] = [tris[i + 3] - ax, tris[i + 4] - ay, tris[i + 5] - az];
    const [acx, acy, acz] = [tris[i + 6] - ax, tris[i + 7] - ay, tris[i + 8] - az];
    const [apx, apy, apz] = [px - ax, py - ay, pz - az];
    const d1 = abx * apx + aby * apy + abz * apz;
    const d2 = acx * apx + acy * apy + acz * apz;
    let [v, w] = [0, 0];
    if (!(d1 <= 0 && d2 <= 0)) {
      const [bpx, bpy, bpz] = [apx - abx, apy - aby, apz - abz];
      const d3 = abx * bpx + aby * bpy + abz * bpz;
      const d4 = acx * bpx + acy * bpy + acz * bpz;
      const [cpx, cpy, cpz] = [apx - acx, apy - acy, apz - acz];
      const d5 = abx * cpx + aby * cpy + abz * cpz;
      const d6 = acx * cpx + acy * cpy + acz * cpz;
      const vc = d1 * d4 - d3 * d2;
      const vb = d5 * d2 - d1 * d6;
      const va = d3 * d6 - d5 * d4;
      if (d3 >= 0 && d4 <= d3) v = 1;
      else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
      else if (d6 >= 0 && d5 <= d6) w = 1;
      else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
      else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6)); v = 1 - w; } else { const k = 1 / (va + vb + vc); v = vb * k; w = vc * k; }
    }
    const [dx, dy, dz] = [apx - abx * v - acx * w, apy - aby * v - acy * w, apz - abz * v - acz * w];
    if (dx * dx + dy * dy + dz * dz < enough * enough) return true;
  }
  return false;
}

/** Triângulos da arma perto da mão, no espaço da mão. */
export function nearby(tris: Float32Array, hand: THREE.Matrix4): { tris: Float32Array; spheres: Float32Array } {
  const inverse = hand.clone().invert();
  const out: number[] = [];
  const spheres: number[] = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const center = new THREE.Vector3(0, 8, -3);
  const c = new THREE.Vector3();
  for (let i = 0; i < tris.length; i += 9) {
    v.forEach((p, k) => p.fromArray(tris, i + k * 3).applyMatrix4(inverse));
    c.copy(v[0]).add(v[1]).add(v[2]).divideScalar(3);
    const r = Math.max(...v.map((p) => p.distanceTo(c)));
    if (c.distanceTo(center) > 15 + r) continue;
    v.forEach((p) => out.push(p.x, p.y, p.z));
    spheres.push(c.x, c.y, c.z, r);
  }
  return { tris: new Float32Array(out), spheres: new Float32Array(spheres) };
}

const OPEN: HandPose = {
  fingers: [[0, 0.12, 0.08, 0.1], [0, 0.12, 0.08, 0.02], [0, 0.12, 0.08, -0.06], [0, 0.12, 0.08, -0.16]],
  thumb: [-0.1, 0, 0, 0.05, 0.05],
};
const LIMIT = [1.55, 1.85, 1.2];
const PACE = [1, 1.15, 0.75];
const STEP = 0.035;

/**
 * Fecha cada dedo como um tendão: todas as juntas dobram juntas, e a que encosta trava as de trás.
 * `soft` é quanto a luva cede antes de contar como toque.
 */
export function closeHand(weapon: Float32Array, hold: Hold, left: boolean, soft = 0.9): HandPose {
  const { tris, spheres } = nearby(weapon, holdMatrix(hold, left));
  const pose: HandPose = { fingers: OPEN.fingers.map((f, i) => [...(hold.open?.fingers?.[i] ?? f)]), thumb: [...(hold.open?.thumb ?? OPEN.thumb)] };
  const p = new THREE.Vector3();
  const hits = (finger: number): number => {
    const links = chains(pose).slice(finger * 3, finger * 3 + 3);
    // Do osso da ponta para a raiz: o último que encosta manda.
    for (let j = 2; j >= 0; j--) {
      const { a, b, ra, rb } = links[j];
      for (const t of j === 0 ? [0.55, 0.8, 1] : [0.2, 0.45, 0.7, 0.95]) if (touches(tris, spheres, p.copy(a).lerp(b, t), (ra + (rb - ra) * t) * soft)) return j;
    }
    return -1;
  };
  for (let i = 0; i < 4; i++) {
    if (hold.still?.includes(i)) continue;
    const joints = pose.fingers[i];
    const start = [...joints];
    // Quem já nasce encostado (no guarda-mato, por exemplo) fecha até se soltar, e só então o toque trava.
    let free = hits(i) < 0;
    let locked = -1;
    for (let n = 0; n < 80 && locked < 2; n++) {
      let moved = false;
      for (let j = locked + 1; j < 3; j++) if (joints[j] < LIMIT[j]) { joints[j] += STEP * PACE[j]; moved = true; }
      if (!moved) break;
      const now = hits(i);
      if (free) locked = Math.max(locked, now);
      else free = now < 0;
    }
    if (!free) [0.95, 1.15, 0.6].forEach((v, j) => { joints[j] = Math.max(start[j], v); });
  }
  if (!hold.still?.includes(4)) {
    // Polegar: fecha o metacarpo, depois as duas falanges.
    const start = [...pose.thumb];
    let free = hits(4) < 0;
    let locked = -1;
    for (let n = 0; n < 60 && locked < 2; n++) {
      let moved = false;
      if (locked < 0 && pose.thumb[0] < 0.75) { pose.thumb[0] += STEP * 0.7; moved = true; }
      if (locked < 1 && pose.thumb[3] < 0.9) { pose.thumb[3] += STEP * 0.7; moved = true; }
      if (pose.thumb[4] < 1) { pose.thumb[4] += STEP * 0.8; moved = true; }
      if (!moved) break;
      const now = hits(4);
      if (free) locked = Math.max(locked, now);
      else free = now < 0;
    }
    if (!free) [start[0] + 0.12, start[1], start[2], 0.35, 0.4].forEach((v, j) => { pose.thumb[j] = v; });
  }
  return pose;
}

// ─── As pegadas ──────────────────────────────────────────────────────────────

/** Punho de pistola: `front` é a frente do punho na altura do dedo médio, e `rake` quanto o pé dele recua por centímetro. */
const grip = (y: number, front: number, half: number, rake: number, up = 0.1, index: [number, number, number, number] = [-0.06, 0.95, 0.5, 0.06]): Hold => ({
  at: [half, y, front - 0.4],
  on: [-0.95, 9, -1.15],
  fingers: [0.08, up, 1],
  pinky: [0.06, -1, -rake],
  open: { fingers: [index, [0.2, 0.3, 0.2, 0], [0.2, 0.3, 0.2, -0.06], [0.2, 0.3, 0.2, -0.16]], thumb: [0.1, 0.5, 0.35, 0.1, 0.1] },
  still: [0],
});
/** Indicador mais esticado: gatilho longe do punho. */
const REACHING: [number, number, number, number] = [-0.06, 0.6, 0.4, 0.06];
/**
 * Mão alta no punho: a pele entre o polegar e o indicador abraça a parte de trás dele, e os dedos descem com a inclinação.
 * `f` é onde nasce o dedo médio. Indicador e polegar vêm prontos, porque um vai ao gatilho e o outro descansa do lado esquerdo.
 */
const high = (y: number, f: number, half: number, rake: number, index: [number, number, number, number], thumb: HandPose['thumb']): Hold => ({
  at: [half, y, f],
  on: [-0.95, 9, -1.15],
  fingers: [0.3, -0.2, 0.94],
  pinky: [0.06, -1, -rake],
  open: { fingers: [index, [0.35, 0.8, 0.45, -0.06], [0.3, 0.6, 0.35, -0.06], [0.2, 0.3, 0.2, -0.16]], thumb },
  still: [0, 4],
});
/** Mão de apoio por baixo do guarda-mão, em diagonal, com o polegar pela esquerda. */
const under = (y: number, f: number, x = -0.3): Hold => ({
  at: [x, y, f],
  on: [-0.2, 7.6, -1.5],
  fingers: [0.8, 0.28, 0.5],
  pinky: [0.5, 0, -0.85],
  open: { thumb: [-0.25, -0.1, 0, 0.1, 0.1] },
});
/** Mão esquerda por cima da direita na pistola. */
const support = (y: number, front: number, half: number): Hold => ({
  at: [-half - 1, y, front + 0.2],
  on: [-0.6, 8.6, -1.3],
  fingers: [0.72, 0.2, 0.68],
  pinky: [0.12, -1, -0.1],
  open: { fingers: [[0.5, 0.4, 0.2, 0.05], [0.5, 0.4, 0.2, 0], [0.5, 0.4, 0.2, -0.05], [0.5, 0.4, 0.2, -0.12]], thumb: [-0.1, 0.25, 0.2, 0.05, 0.05] },
});

/** Mão esquerda no carregador: palma na esquerda, dedos pela frente. `lean` é quanto ele avança por centímetro que desce. */
const onMag = (y: number, front: number, half: number, lean = 0): Hold => ({
  at: [-half, y, front - 1.6],
  on: [-0.2, 7.8, -1.35],
  fingers: [0.12, 0.1, 1],
  pinky: [0, -1, lean],
  open: { thumb: [-0.1, 0.3, 0.3, 0.1, 0.1] },
});
/** Palma por baixo da base do carregador da pistola. */
const underMag = (y: number, f: number): Hold => ({ at: [0, y, f], on: [-0.6, 7.2, -1.5], fingers: [0.55, 0.15, 0.8], pinky: [0.8, 0, -0.55], open: { thumb: [0.1, 0.2, 0.2, 0.1, 0.1] } });
/** Por cima do ferrolho, dedos para a direita: puxa para trás. */
const over = (y: number, f: number, x = 0.4): Hold => ({ at: [x, y, f], on: [-0.9, 8.6, -1.3], fingers: [1, -0.25, 0.1], pinky: [0.05, 0, 1], open: { thumb: [0.1, 0.4, 0.3, 0.2, 0.2] } });
/** Punho fechado num cilindro em pé de raio `r`, pela direita e por trás. */
const around = (y: number, r: number): Hold => ({
  at: [r * 0.72, y, -r * 0.7],
  on: [0, 7.9, -1.45],
  fingers: [0.5, 0.06, 0.86],
  pinky: [0, -1, 0],
  open: { thumb: [0, 0.45, 0.3, 0.1, 0.1] },
});
/** Dedo e polegar em pinça, para o anel do pino. */
const pinch = (x: number, y: number, f: number): Hold => ({
  at: [x, y, f],
  on: [-3.6, 12.2, -3.6],
  fingers: [0.72, 0.5, 0.45],
  pinky: [0.3, -0.75, -0.5],
  open: { fingers: [[0.75, 0.85, 0.5, 0.06], [0.95, 1.1, 0.6, 0], [1.1, 1.2, 0.7, -0.05], [1.15, 1.2, 0.7, -0.12]], thumb: [0.35, 0.25, 0.1, 0.35, 0.3] },
  still: [0, 1, 2, 3, 4],
});
/** Dedo indicador esticado sobre a tecla em (x, f) da C4. */
export const pressKey = (x: number, f: number, up: number): Hold => ({
  at: [x, 4.4 + up, f],
  on: [-4.05, 17.6, -3.2],
  fingers: [-0.34, -0.42, 0.84],
  pinky: [0.86, -0.38, 0.1],
});
export const PRESS: HandPose = { fingers: [[0.22, 0.3, 0.16, 0], [1.05, 1.35, 0.8, 0], [1.2, 1.45, 0.85, -0.05], [1.25, 1.4, 0.85, -0.14]], thumb: [0.35, 0.4, 0.2, 0.5, 0.4] };

const knife: Hold = { at: [1.15, 0.1, -2.6], on: [0.3, 8.3, -1.35], fingers: [-0.05, -0.8, 0.6], pinky: [0, -0.6, -0.8], open: { thumb: [0.15, 0.5, 0.2, 0.15, 0.1] } };

export const GRIPS = {
  'AK-47': { right: high(-4.5, 4.3, 1.45, 0.24, [0.15, 0.86, 0.77, 0.32], [0.24, -0.12, -0.59, 0.11, 0.39]), left: under(-0.55, 34), mag: onMag(-10.5, 23.6, 1.3, 0.45), charge: over(6.2, 18.6, 2) },
  Galil: { right: high(-4.5, 4.25, 1.45, 0.24, [0.17, 0.8, 0.8, 0.32], [0.25, -0.11, -0.59, 0.07, 0.37]), left: under(-0.95, 35), mag: onMag(-10.5, 22.6, 1.35, 0.3), charge: over(6.6, 18.4, 1.4) },
  M4A4: { right: high(-4.8, 3.2, 1.4, 0.28, [0.1, 1.05, 0.85, 0.32], [0.18, -0.14, -0.6, 0.3, 0.35]), left: under(0.75, 32, -0.7), mag: onMag(-11, 18.9, 1.2, 0.14), charge: { at: [-1.75, 1.6, 11], on: [0, 7.6, -1.5], fingers: [0.12, 0.75, 0.6], pinky: [0, -0.6, 0.75] } },
  'M4A1-S': { right: high(-4.8, 3.2, 1.4, 0.28, [0.1, 1.05, 0.85, 0.32], [0.18, -0.14, -0.6, 0.3, 0.35]), left: under(1.3, 31), mag: onMag(-8.4, 18.4, 1.2, 0.05), charge: { at: [-1.75, 1.6, 11], on: [0, 7.6, -1.5], fingers: [0.12, 0.75, 0.6], pinky: [0, -0.6, 0.75] } },
  FAMAS: { right: high(-6, -0.7, 1.45, 0.22, [0.24, 0.64, 0.48, 0.34], [0.22, -0.14, -0.6, 0.31, 0.1]), left: under(-0.9, 15), mag: onMag(-10, -13.6, 1.3, 0.05) },
  AWP: { right: grip(-7.4, -3.2, 2.3, 0.1, 0.02, REACHING), left: under(-2.7, 32), mag: underMag(-8, 14.6), charge: { at: [5.7, 1.9, -4.2], on: [-1.2, 9.6, -2.5], fingers: [-0.1, 0.3, 1], pinky: [0.6, -0.78, 0.1] } },
  'SSG 08': { right: grip(-5.6, -1.1, 1.75, 0.1, 0.05, REACHING), left: under(-1.6, 30), mag: underMag(-5.7, 14), charge: { at: [5.7, 1.9, -4.2], on: [-1.2, 9.6, -2.5], fingers: [-0.1, 0.3, 1], pinky: [0.6, -0.78, 0.1] } },
  MP9: { right: high(-4.3, 2.2, 1.5, 0.14, [0.22, 0.82, 0.54, 0.32], [0.24, -0.12, -0.59, 0.11, 0.3]), left: { ...grip(-3, 16, 1.3, 0.1), at: [-1.3, -3, 15.6], fingers: [-0.08, 0.1, 1], pinky: [-0.06, -1, -0.1], still: [] }, mag: onMag(-13, 3.6, 1.1, -0.06), charge: over(5.8, -6.4) },
  'Glock-18': { right: high(-4.15, 0.2, 1.45, 0.2, [0.17, 0.86, 0.77, 0.25], [0.27, -0.18, -0.59, 0.05, 0.06]), left: support(-5.2, 2.4, 1.45), mag: underMag(-10.8, -0.6), charge: over(5.6, 0.2) },
  'USP-S': { right: high(-4.25, 0.2, 1.5, 0.2, [0.23, 0.68, 0.8, 0.25], [0.2, -0.26, -0.6, 0.14, 0.35]), left: support(-5.3, 2.4, 1.5), mag: underMag(-11, -0.6), charge: over(5.7, 0.2) },
  'Desert Eagle': { right: high(-4.45, 0, 1.75, 0.26, [0.42, 0.2, 0.74, 0.26], [0.25, -0.31, -0.6, 0.16, 0.2]), left: support(-5.3, 2.1, 1.75), mag: underMag(-11.5, -1.4), charge: over(6.3, -0.4) },
  KNIFE: { right: knife },
  KARAMBIT: { right: { ...knife, at: [0.95, 0.1, -2.2] } },
  GRENADE_HE: { right: around(-0.8, 3.35), charge: pinch(-2.2, 4.4, 1) },
  GRENADE_FLASH: { right: around(-0.8, 2.5), charge: pinch(-2.2, 5.8, 1) },
  GRENADE_SMOKE: { right: around(-1, 3.1), charge: pinch(-2.2, 5.7, 1) },
  GRENADE_MOLOTOV: { right: around(-3, 3.45) },
  C4: {
    right: { at: [5.2, -2.45, -3], on: [0, 7.4, -1.5], fingers: [-0.42, 0.12, 0.9], pinky: [-0.9, 0, -0.42], open: { thumb: [-0.2, -0.2, 0, 0.1, 0.1] } },
    left: { at: [-5.2, -2.45, -3], on: [0, 7.4, -1.5], fingers: [0.42, 0.12, 0.9], pinky: [0.9, 0, -0.42], open: { thumb: [-0.2, -0.2, 0, 0.1, 0.1] } },
  },
  DEFUSER: {
    right: { ...knife, at: [1, 0, -6] },
    // A outra mão segura o fio que o alicate vai cortar.
    left: pinch(-3.6, -0.8, 6.2),
  },
} satisfies Record<string, Grips>;

export type GripId = keyof typeof GRIPS;
