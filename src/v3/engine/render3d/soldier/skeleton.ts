// O esqueleto do soldado em espaço de corpo: metros, +X esquerda, +Y cima, +Z frente.
// Cada osso guarda quanto girou em relação à pose de repouso (T), então toda pose é escrita em eixos do corpo,
// sem depender de como o arquivo orientou o osso. No fim, `write` converte para os ossos do three.
import * as THREE from 'three';

/** Nome e pai de cada osso, do quadril para as pontas. */
const TREE: readonly (readonly [string, number])[] = [
  ['Hips', -1], ['Spine', 0], ['Spine1', 1], ['Spine2', 2], ['Neck', 3], ['Head', 4],
  ['LeftShoulder', 3], ['LeftArm', 6], ['LeftForeArm', 7], ['LeftHand', 8],
  ['RightShoulder', 3], ['RightArm', 10], ['RightForeArm', 11], ['RightHand', 12],
  ['LeftUpLeg', 0], ['LeftLeg', 14], ['LeftFoot', 15], ['LeftToeBase', 16],
  ['RightUpLeg', 0], ['RightLeg', 18], ['RightFoot', 19], ['RightToeBase', 20],
];

export const B = {
  hips: 0, spine: 1, spine1: 2, chest: 3, neck: 4, head: 5,
  clavL: 6, armL: 7, foreL: 8, handL: 9, clavR: 10, armR: 11, foreR: 12, handR: 13,
  thighL: 14, shinL: 15, footL: 16, toeL: 17, thighR: 18, shinR: 19, footR: 20, toeR: 21,
} as const;
export const BONE_COUNT = TREE.length;

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
export const X = new THREE.Vector3(1, 0, 0);
export const Y = new THREE.Vector3(0, 1, 0);
export const Z = new THREE.Vector3(0, 0, 1);

const pinned = V();
const T = { a: V(), b: V(), c: V(), d: V(), e: V(), f: V(), g: V(), m: new THREE.Matrix4(), q: Q(), r: Q(), s: Q(), inv: Q() };

/** Rotação que leva os eixos de repouso (x, y, z) para uma base com `y` exato e `x` o mais perto possível do pedido. */
export function basisYX(y: THREE.Vector3, x: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const { a, b, c, m } = T;
  b.copy(y).normalize();
  a.copy(x).addScaledVector(b, -x.dot(b));
  if (a.lengthSq() < 1e-8) a.set(b.y, -b.x, 0.01);
  a.normalize();
  c.crossVectors(a, b);
  return out.setFromRotationMatrix(m.makeBasis(a, b, c));
}

/** Base de um membro: `dir` exato ao longo do osso, `pole` o mais perto possível do lado para onde a junta aponta. */
export function limbBasis(dir: THREE.Vector3, pole: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const { a, b, c, m } = T;
  a.copy(dir).normalize();
  b.copy(pole).addScaledVector(a, -pole.dot(a));
  if (b.lengthSq() < 1e-8) b.set(a.y, -a.x, 0.01).addScaledVector(a, -(a.y * a.x - a.x * a.y + 0.01 * a.z));
  b.normalize();
  c.crossVectors(a, b);
  return out.setFromRotationMatrix(m.makeBasis(a, b, c));
}

/** Euler do corpo: guinada (esquerda +), arfagem (frente +) e rolagem (direita +), nesta ordem de fora para dentro. */
export function turn(out: THREE.Quaternion, yaw: number, pitch: number, roll: number): THREE.Quaternion {
  const [cy, sy, cx, sx, cz, sz] = [Math.cos(yaw / 2), Math.sin(yaw / 2), Math.cos(pitch / 2), Math.sin(pitch / 2), Math.cos(roll / 2), Math.sin(roll / 2)];
  return out.set(sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz);
}

interface Rest { offset: THREE.Vector3; at: THREE.Vector3; q: THREE.Quaternion }

/** Medidas do repouso, iguais para os dez: calculadas uma vez por modelo. */
export interface SkeletonRest {
  bones: Rest[];
  /** Do nó pai do quadril para o corpo: rotação e escala. */
  frame: THREE.Quaternion;
  scale: number;
  thigh: number; shin: number; upper: number; fore: number;
  /** Inverso da base de repouso de cada membro (direção do osso e lado da junta). */
  limb: Record<'thighL' | 'shinL' | 'thighR' | 'shinR' | 'armL' | 'foreL' | 'armR' | 'foreR', THREE.Quaternion>;
}

export function measureRest(root: THREE.Object3D): SkeletonRest {
  // `root` já está virado para +Z e fora de qualquer grupo: o mundo dele é o corpo.
  root.updateMatrixWorld(true);
  const bones = TREE.map(([name, parent]): Rest => {
    const bone = root.getObjectByName(`mixamorig${name}`);
    if (!bone) throw new Error(`Soldado sem o osso ${name}.`);
    const at = bone.getWorldPosition(V());
    const from = parent < 0 ? V() : root.getObjectByName(`mixamorig${TREE[parent][0]}`)!.getWorldPosition(V());
    return { at, offset: at.clone().sub(from), q: bone.getWorldQuaternion(Q()) };
  });
  const holder = root.getObjectByName('mixamorigHips')!.parent!;
  const back = (dir: THREE.Vector3, pole: THREE.Vector3) => limbBasis(dir, pole, Q()).invert();
  const span = (a: number, b: number) => bones[b].at.clone().sub(bones[a].at);
  const behind = new THREE.Vector3(0, 0, -1);
  return {
    bones, frame: holder.getWorldQuaternion(Q()), scale: holder.getWorldScale(V()).x,
    thigh: span(B.thighL, B.shinL).length(), shin: span(B.shinL, B.footL).length(), upper: span(B.armL, B.foreL).length(), fore: span(B.foreL, B.handL).length(),
    limb: {
      thighL: back(span(B.thighL, B.shinL), Z), shinL: back(span(B.shinL, B.footL), Z), thighR: back(span(B.thighR, B.shinR), Z), shinR: back(span(B.shinR, B.footR), Z),
      armL: back(span(B.armL, B.foreL), behind), foreL: back(span(B.foreL, B.handL), behind), armR: back(span(B.armR, B.foreR), behind), foreR: back(span(B.foreR, B.handR), behind),
    },
  };
}

/** A cada giro escrito num osso o three recalcula os ângulos de Euler dele, que ninguém lê: era um quinto do custo do corpo. O aviso mudo é o dos quaternions soltos. */
interface Told { _onChange(then: () => void): void; _onChangeCallback(): void }
const { _onChangeCallback: mute } = THREE.Quaternion.prototype as unknown as Told;

const LIMB_KEYS = {
  [B.thighL]: ['thighL', 'shinL'], [B.thighR]: ['thighR', 'shinR'], [B.armL]: ['armL', 'foreL'], [B.armR]: ['armR', 'foreR'],
} as const;
export type LimbRoot = keyof typeof LIMB_KEYS;

export class Skeleton {
  readonly rest: SkeletonRest;
  /** Giro de cada osso em relação ao repouso, no corpo. */
  readonly turn: THREE.Quaternion[] = TREE.map(Q);
  /** Posição de cada junta, no corpo. */
  readonly at: THREE.Vector3[];
  private readonly bones: THREE.Object3D[];
  private readonly world: THREE.Quaternion[] = TREE.map(Q);

  constructor(root: THREE.Object3D, rest: SkeletonRest) {
    this.rest = rest;
    this.at = rest.bones.map((b) => b.at.clone());
    this.bones = TREE.map(([name]) => {
      const bone = root.getObjectByName(`mixamorig${name}`);
      if (!bone) throw new Error(`Soldado sem o osso ${name}.`);
      (bone.quaternion as unknown as Told)._onChange(mute);
      return bone;
    });
  }

  bone(i: number): THREE.Object3D { return this.bones[i]; }

  /** Posição da junta a partir do pai. */
  place(i: number): THREE.Vector3 {
    const parent = TREE[i][1];
    return this.at[i].copy(this.rest.bones[i].offset).applyQuaternion(this.turn[parent]).add(this.at[parent]);
  }

  /** O osso segue o pai, com um giro a mais nos eixos do próprio corpo do pai. */
  follow(i: number, extra?: THREE.Quaternion): void {
    this.turn[i].copy(this.turn[TREE[i][1]]);
    if (extra) this.turn[i].multiply(extra);
  }

  /**
   * Dois ossos até `target`, com a junta do meio para o lado de `pole`. A ponta (mão ou pé) fica por conta de quem chama.
   * Devolve quanto faltou de alcance.
   */
  reach(root: LimbRoot, target: THREE.Vector3, pole: THREE.Vector3): number {
    const { d, e, f, g, q } = T;
    const [mid, tip] = [root + 1, root + 2];
    const [upper, lower] = LIMB_KEYS[root];
    const leg = root === B.thighL || root === B.thighR;
    const l1 = leg ? this.rest.thigh : this.rest.upper;
    const l2 = leg ? this.rest.shin : this.rest.fore;
    const from = this.place(root);
    d.copy(target).sub(from);
    const wanted = d.length();
    const far = Math.min(Math.max(wanted, Math.abs(l1 - l2) + 0.02), (l1 + l2) * 0.9985);
    d.multiplyScalar(1 / Math.max(wanted, 1e-6));
    e.copy(pole).addScaledVector(d, -pole.dot(d));
    if (e.lengthSq() < 1e-8) e.set(0, 0, 1).addScaledVector(d, -d.z);
    e.normalize();
    const along = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far);
    const out = Math.sqrt(Math.max(0, 1 - along * along));
    // Direção do primeiro osso, a junta do meio e a direção do segundo.
    f.copy(d).multiplyScalar(along).addScaledVector(e, out);
    this.at[mid].copy(from).addScaledVector(f, l1);
    g.copy(from).addScaledVector(d, far);
    this.at[tip].copy(g);
    g.sub(this.at[mid]);
    // O lado da junta é o mesmo para os dois ossos: joelho e cotovelo são dobradiças.
    pinned.copy(e);
    this.turn[root].copy(limbBasis(f, pinned, q)).multiply(this.rest.limb[upper]);
    this.turn[mid].copy(limbBasis(g, pinned, q)).multiply(this.rest.limb[lower]);
    return wanted - far;
  }

  /** Gira um osso em volta do próprio comprimento (antebraço acompanhando a palma). */
  twist(i: number, angle: number): void {
    const axis = T.d.copy(this.at[i + 1]).sub(this.at[i]).normalize();
    this.turn[i].premultiply(T.q.setFromAxisAngle(axis, angle));
  }

  /** Passa a pose para os ossos do three. */
  write(): void {
    const { inv, a } = T;
    const { world } = this;
    const { frame, scale, bones: rest } = this.rest;
    inv.copy(frame).invert();
    const hips = this.bones[0];
    hips.position.copy(a.copy(this.at[0]).applyQuaternion(inv).multiplyScalar(1 / scale));
    for (let i = 0; i < TREE.length; i++) {
      world[i].multiplyQuaternions(this.turn[i], rest[i].q);
      if (i > 0) inv.copy(world[TREE[i][1]]).invert();
      this.bones[i].quaternion.multiplyQuaternions(inv, world[i]);
    }
  }
}
