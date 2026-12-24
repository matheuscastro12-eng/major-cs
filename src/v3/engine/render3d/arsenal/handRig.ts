// Mão pronta para a cena: malha com esqueleto, manga presa no antebraço e o pulso que mira o cotovelo.
import * as THREE from 'three';
import { sleeveMesh } from './glove.ts';
import { BONES, FOREARM, handMesh, PARENTS, poseBones } from './hand.ts';
import type { HandPose } from './hand.ts';

const DOWN = new THREE.Vector3(0, -1, 0);
/** O pulso dobra até aqui; o resto do ângulo o braço resolve fora da tela. */
const WRIST = 0.95;
const elbow = new THREE.Vector3();
const bend = new THREE.Quaternion();
const straight = new THREE.Quaternion();

export const clonePose = (p: HandPose): HandPose => ({ fingers: p.fingers.map((f) => [...f]), thumb: [...p.thumb] });

/** `out` vira a mistura de `a` com `b`. */
export function mixPose(out: HandPose, a: HandPose, b: HandPose, t: number): HandPose {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out.fingers[i][j] = a.fingers[i][j] + (b.fingers[i][j] - a.fingers[i][j]) * t;
  for (let j = 0; j < 5; j++) out.thumb[j] = a.thumb[j] + (b.thumb[j] - a.thumb[j]) * t;
  return out;
}

/** O grupo fica no espaço da arma, em metros. A mão esquerda é a direita espelhada por dentro. */
export class HandRig {
  readonly group = new THREE.Group();
  readonly left: boolean;
  private readonly mirror = new THREE.Group();
  private readonly bones = Array.from({ length: BONES }, () => new THREE.Bone());
  private readonly skeleton: THREE.Skeleton;
  private readonly at = Array.from({ length: BONES }, () => new THREE.Vector3());
  private readonly turn = Array.from({ length: BONES }, () => new THREE.Quaternion());

  constructor(glove: THREE.Material, sleeve: THREE.Material, left: boolean) {
    this.left = left;
    const { geometry, inverse } = handMesh();
    PARENTS.forEach((p, i) => { if (p >= 0) this.bones[p].add(this.bones[i]); });
    const skin = new THREE.SkinnedMesh(geometry, glove);
    this.skeleton = new THREE.Skeleton(this.bones, inverse);
    skin.add(this.bones[0]);
    skin.bind(this.skeleton, new THREE.Matrix4());
    // A caixa da malha em repouso não acompanha os dedos, e a mão está sempre na tela.
    skin.frustumCulled = false;
    // Sem uma esfera pronta o three passa todos os vértices pelo esqueleto no primeiro quadro, só para ordenar o desenho: 15 a 40 ms.
    skin.boundingSphere = geometry.boundingSphere;
    const arm = new THREE.Mesh(sleeveMesh(), sleeve);
    arm.frustumCulled = false;
    this.bones[FOREARM].add(arm);
    if (left) this.mirror.scale.x = -1;
    this.mirror.add(skin);
    this.group.add(this.mirror);
    this.group.name = left ? 'left-hand' : 'right-hand';
  }

  pose(pose: HandPose): void {
    poseBones(pose, this.at, this.turn);
    for (let i = 1; i < FOREARM; i++) {
      this.bones[i].position.copy(this.at[i]).multiplyScalar(0.01);
      this.bones[i].quaternion.copy(this.turn[i]);
    }
  }

  /** Aponta o antebraço para o cotovelo, dado no espaço da arma. */
  aim(target: THREE.Vector3): void {
    elbow.copy(target).sub(this.group.position).applyQuaternion(straight.copy(this.group.quaternion).invert());
    if (this.left) elbow.x = -elbow.x;
    bend.setFromUnitVectors(DOWN, elbow.normalize());
    const angle = 2 * Math.acos(Math.min(1, Math.abs(bend.w)));
    this.bones[FOREARM].quaternion.identity().slerp(bend, angle > WRIST ? WRIST / angle : 1);
  }

  dispose(): void {
    this.skeleton.dispose();
  }
}
