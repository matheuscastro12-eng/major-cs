// Enquadramento da 1ª pessoa: a boca do cano no canto inferior direito, como no CS2 (16:9, viewmodel a 68°).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ViewmodelRig, WeaponLibrary, type WeaponModelId } from './weapons3d.ts';

const library = new WeaponLibrary();

/** Onde a boca do cano cai na tela, de 0 a 1 a partir do canto superior esquerdo. */
function muzzleOnScreen(id: WeaponModelId): [number, number] {
  const rig = new ViewmodelRig(library);
  rig.equip(id, 'CT');
  rig.settle();
  rig.update(1 / 60, { speed: 0, yawRate: 0, pitchRate: 0 });
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.01, 10);
  camera.add(rig.group);
  camera.updateMatrixWorld(true);
  const p = rig.weapon!.muzzle.getWorldPosition(new THREE.Vector3()).project(camera);
  return [(p.x + 1) / 2, (1 - p.y) / 2];
}

describe('enquadramento da arma em 1ª pessoa', () => {
  it.each(['AWP', 'M4A1-S', 'AK-47', 'Desert Eagle', 'USP-S', 'Glock-18'] as WeaponModelId[])('%s: cano entre 58-62% da largura e 60-66% da altura', (id) => {
    const [x, y] = muzzleOnScreen(id);
    console.log(id, x.toFixed(3), y.toFixed(3));
    expect(x).toBeGreaterThanOrEqual(0.58);
    expect(x).toBeLessThanOrEqual(0.62);
    expect(y).toBeGreaterThanOrEqual(0.6);
    expect(y).toBeLessThanOrEqual(0.66);
  });
});
