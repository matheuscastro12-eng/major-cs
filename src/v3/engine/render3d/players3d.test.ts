// Pegada do rifle no soldado de verdade: o esqueleto do operators.glb, a arma desenhada pelo mesmo código da cena.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseOpenModel } from './openModels.ts';
import { PlayerRig, SoldierBody, trOutfit } from './players3d.ts';
import { drawWeapon, weaponGrip } from './weapons3d.ts';
import type { WeaponModelId } from './weapons3d.ts';

const PUBLIC = new URL('../../../../public/', import.meta.url);
const bytes = (name: string): ArrayBuffer => {
  const file = readFileSync(new URL(name, PUBLIC));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};

/** GLB sem materiais: em node não há quem decodifique a foto embutida, e aqui só importa o esqueleto. */
function withoutMaterials(glb: ArrayBuffer): ArrayBuffer {
  const length = new DataView(glb).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length)));
  for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  const out = glb.slice(0);
  new Uint8Array(out, 20, length).set(new TextEncoder().encode(JSON.stringify(doc).padEnd(length)));
  return out;
}

const gltf = parseOpenModel(withoutMaterials(bytes('models/characters/operators.glb')));

/** Biblioteca de mentira: a malha da arma é a de verdade, sem fotos nem materiais. */
const library = {
  create(id: WeaponModelId) {
    const group = new THREE.Group();
    for (const part of drawWeapon(id)) group.add(new THREE.Mesh(part.geometry));
    const muzzle = new THREE.Object3D();
    group.add(muzzle);
    return { group, muzzle };
  },
};

async function soldierWith(id: WeaponModelId) {
  const material = new THREE.MeshStandardMaterial();
  const pair = [material, material];
  const body = new SoldierBody({ gltf: await gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as never);
  const geometry = new THREE.BufferGeometry();
  const side = { torso: geometry, head: geometry, leg: geometry };
  const rig = new PlayerRig({ TR: side, CT: side } as never, material, library as never, { TR: pair, CT: pair } as never);
  rig.setSide('TR');
  rig.adopt(body);
  rig.setWeapon(id);
  body.desync(0.37);
  const scene = new THREE.Group().add(rig.group);
  rig.group.position.set(3, 0, -2);
  rig.group.rotation.y = 0.8;
  return { body, rig, scene };
}

const RIFLES: WeaponModelId[] = ['AK-47', 'M4A1-S', 'AWP'];
const POSES = [0, 1].flatMap((crouch) => [-0.4, 0, 0.4].map((pitch) => ({ crouch, pitch })));
const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe('rifle no ombro', () => {
  for (const id of RIFLES) {
    it(`${id}: coronha no ombro, mão esquerda no guarda-mão e braços abertos`, async () => {
      const { body, rig, scene } = await soldierWith(id);
      const hand = (rig as unknown as { hand: THREE.Group }).hand;
      const butt = (rig as unknown as { butt: [number, number, number] }).butt;
      const grip = weaponGrip(id);
      for (const { crouch, pitch } of POSES) {
        for (let i = 0; i < 20; i++) rig.update(1 / 60, 0, pitch, true, 0, { crouch, strafe: 0 });
        scene.updateMatrixWorld(true);
        const label = `${id} agachado=${crouch} pitch=${pitch}`;
        const [left, right] = [at(body.left.hand), at(body.right.hand)];
        // Antes deste lote as mãos ficavam coladas no peito: 14 cm entre os pulsos na AK em pé.
        expect(left.distanceTo(right), label).toBeGreaterThanOrEqual(0.22);
        expect(left.distanceTo(hand.localToWorld(new THREE.Vector3(...grip.left!))), label).toBeLessThanOrEqual(0.1);
        expect(hand.localToWorld(new THREE.Vector3(...butt)).distanceTo(at(body.right.upper)), label).toBeLessThanOrEqual(0.12);
        for (const arm of [body.left, body.right]) {
          const [a, b, c] = [at(arm.upper), at(arm.lower), at(arm.hand)];
          expect(a.distanceTo(c), label).toBeLessThanOrEqual(body.reach + 1e-3);
          // O osso não estica: antebraço e braço mantêm o comprimento.
          expect(a.distanceTo(b) + b.distanceTo(c), label).toBeCloseTo(body.reach, 3);
        }
        // O cano aponta para onde ele olha, e sai à frente do peito.
        const barrel = new THREE.Vector3(0, 0, -1).transformDirection(hand.matrixWorld);
        const look = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).transformDirection(rig.group.matrixWorld);
        expect(barrel.angleTo(look), label).toBeLessThan(0.05);
        const front = rig.group.worldToLocal(hand.localToWorld(new THREE.Vector3(0, 0, grip.left![2])));
        expect(front.z, label).toBeGreaterThan(0.35);
      }
    });
  }
});

describe('uniforme do TR', () => {
  const lum = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  it('o colete caramelo sai escuro e a calça perde o marrom de civil', () => {
    // Amostras da foto do Rocketbox: frente do colete, costas do colete, calça, bota.
    expect(lum(trOutfit(0.86, 0.74, 0.56, 0.25, 0.5))).toBeLessThan(0.25);
    expect(lum(trOutfit(0.8, 0.68, 0.5, 0.2, 0.15))).toBeLessThan(0.25);
    const [r, , b] = trOutfit(0.34, 0.24, 0.17, 0.07, 0.2);
    expect(r - b).toBeLessThan(0.34 - 0.17);
    expect(lum(trOutfit(0.62, 0.48, 0.32, 0.2, 0.8))).toBeLessThan(0.12);
  });
  it('pele das mãos e dos olhos, manga verde e balaclava não mudam', () => {
    for (const [r, g, b, u, v] of [[0.93, 0.7, 0.58, 0.05, 0.92], [0.9, 0.68, 0.56, 0.44, 0.9], [0.85, 0.62, 0.5, 0.62, 0.06], [0.24, 0.3, 0.15, 0.07, 0.6], [0.12, 0.12, 0.12, 0.6, 0.15]]) {
      expect(trOutfit(r, g, b, u, v)).toEqual([r, g, b]);
    }
  });
});
