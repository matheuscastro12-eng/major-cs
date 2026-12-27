// Pé no chão: durante o apoio a bota não patina, em nenhum jeito de andar. Mede no esqueleto de verdade do operators.glb.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseOpenModel } from './openModels.ts';
import { PlayerRig, SoldierBody } from './players3d.ts';
import { drawWeapon } from './weapons3d.ts';
import type { WeaponModelId } from './weapons3d.ts';

const PUBLIC = new URL('../../../../public/', import.meta.url);
const file = readFileSync(new URL('models/characters/operators.glb', PUBLIC));
const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const length = new DataView(glb).getUint32(12, true);
const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length)));
for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material;
new Uint8Array(glb, 20, length).set(new TextEncoder().encode(JSON.stringify(doc).padEnd(length)));
const gltf = parseOpenModel(glb);

const library = {
  create(id: WeaponModelId) {
    const group = new THREE.Group();
    for (const part of drawWeapon(id)) group.add(new THREE.Mesh(part.geometry));
    const muzzle = new THREE.Object3D();
    group.add(muzzle);
    return { group, muzzle };
  },
};

/** Velocidade horizontal média de cada pé (tornozelo e dedão) nos quadros em que ele está a menos de 2 cm do ponto mais baixo. */
async function stanceSlip(speed: number, move: number, crouch: number): Promise<number> {
  const material = new THREE.MeshStandardMaterial();
  const pair = [material, material];
  const body = new SoldierBody({ gltf: await gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as never);
  const geometry = new THREE.BufferGeometry();
  const side = { torso: geometry, head: geometry, leg: geometry };
  const rig = new PlayerRig({ TR: side, CT: side } as never, material, library as never, { TR: pair, CT: pair } as never);
  rig.setSide('TR');
  rig.adopt(body);
  rig.setWeapon('AK-47');
  const scene = new THREE.Group().add(rig.group);
  const yaw = 0.8;
  rig.group.rotation.y = yaw;
  const dir = new THREE.Vector3(Math.sin(move), 0, Math.cos(move)).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const joints = ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase'].map((n) => rig.group.getObjectByName(`mixamorig${n}`)!);
  const dt = 1 / 120;
  const track: THREE.Vector3[][] = joints.map(() => []);
  for (let i = 0; i < 600; i++) {
    rig.group.position.addScaledVector(dir, speed * dt);
    rig.update(dt, Math.min(1, speed / 5.72), 0, true, speed, { crouch, strafe: Math.sin(move), move, yaw });
    scene.updateMatrixWorld(true);
    if (i >= 240) joints.forEach((j, k) => track[k].push(j.getWorldPosition(new THREE.Vector3())));
  }
  // Apoio: o meio da sola (entre tornozelo e dedão) a menos de 1,5 cm do ponto mais baixo dele, o pé deitado no chão.
  let sum = 0;
  let n = 0;
  for (const [ankle, toe] of [[track[0], track[1]], [track[2], track[3]]]) {
    const sole = ankle.map((p, i) => p.clone().add(toe[i]).multiplyScalar(0.5));
    const floor = Math.min(...sole.map((p) => p.y));
    for (let i = 1; i < sole.length; i++) {
      if (sole[i].y > floor + 0.015 || sole[i - 1].y > floor + 0.015) continue;
      sum += Math.hypot(sole[i].x - sole[i - 1].x, sole[i].z - sole[i - 1].z) / dt;
      n++;
    }
  }
  expect(n, 'o pé nunca deitou no chão').toBeGreaterThan(20);
  return sum / n;
}

const GAITS = {
  andar: { speed: 2.97, move: 0, crouch: 0 },
  correr: { speed: 5.72, move: 0, crouch: 0 },
  lado: { speed: 3.6, move: Math.PI / 2, crouch: 0 },
  'lado andando': { speed: 2.2, move: -Math.PI / 2, crouch: 0 },
  diagonal: { speed: 4.5, move: Math.PI / 4, crouch: 0 },
  'costas em diagonal': { speed: 2.5, move: -2.4, crouch: 0 },
  'agachado de lado': { speed: 1.9, move: Math.PI / 2, crouch: 1 },
  costas: { speed: 2.97, move: Math.PI, crouch: 0 },
  agachado: { speed: 1.9, move: 0, crouch: 1 },
} as const;

describe('pé no chão', () => {
  for (const [name, g] of Object.entries(GAITS)) {
    it(`${name}: o pé de apoio não patina`, async () => {
      const slip = await stanceSlip(g.speed, g.move, g.crouch);
      console.log(`apoio ${name}: ${slip.toFixed(3)} m/s`);
      expect(slip).toBeLessThan(0.35);
    });
  }
});
