// Os .glb das armas são o desenho de arsenal/ com a sombra entre as peças já assada. Mudou o desenho, tem de gerar de novo.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARSENAL } from './arsenal/draws.ts';
import type { ArsenalId } from './arsenal/draws.ts';
import { Kit } from './arsenal/kit.ts';
import { modelName, parseModelGlb, WEAPON_GLB } from './weaponModels.ts';
import { drawWeapon } from './weapons3d.ts';

const FOLDER = new URL('../../../../public/models/weapons/', import.meta.url);

describe('modelos das armas', () => {
  for (const file of new Set(Object.values(WEAPON_GLB))) {
    it(`${file}.glb ainda é o desenho do código, com o mesmo acabamento em cada peça`, async () => {
      const data = readFileSync(new URL(`${file}.glb`, FOLDER));
      const models = await parseModelGlb(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
      const ids = (Object.keys(WEAPON_GLB) as ArsenalId[]).filter((id) => WEAPON_GLB[id] === file);
      for (const id of ids) for (const fine of [true, false]) {
        const name = modelName(id, fine);
        const kit = new Kit(fine);
        ARSENAL[id](kit);
        const drawn = kit.build();
        const read = models.get(name)!;
        expect(read.map((p) => `${p.slot} ${p.material} ${p.geometry.index!.count}`), name).toEqual(drawn.map((p) => `${p.slot} ${p.material} ${p.geometry.index!.count}`));
        let [away, repainted] = [0, 0];
        drawn.forEach(({ geometry }, i) => {
          const [a, b] = [geometry, read[i].geometry].map((g) => ({ at: g.getAttribute('position'), surf: g.getAttribute('surf') }));
          for (let v = 0; v < a.at.count; v++) {
            away = Math.max(away, Math.abs(a.at.getX(v) - b.at.getX(v)), Math.abs(a.at.getY(v) - b.at.getY(v)), Math.abs(a.at.getZ(v) - b.at.getZ(v)));
            // O terceiro número é a linha da tabela de acabamentos: se a tabela mudar de ordem, a arma muda de material calada.
            if (Math.round(a.surf.getZ(v) * 255) !== Math.round(b.surf.getZ(v) * 255)) repainted++;
          }
        });
        expect(away, name).toBeLessThan(5e-5);
        expect(repainted, name).toBe(0);
      }
    }, 20_000);
  }

  it('o ferrolho da pistola recua e mostra o cano, em vez de um vão no meio da arma', () => {
    const back = 0.039;
    for (const id of ['Glock-18', 'USP-S', 'Desert Eagle'] as const) {
      const parts = drawWeapon(id);
      const box = new THREE.Box3();
      for (const { slot, geometry } of parts) if (slot === 'slide') box.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute));
      const frame = new THREE.Group();
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      for (const { slot, geometry } of parts) if (slot === 'body') frame.add(new THREE.Mesh(geometry, material));
      // De lado, na altura do cano, por todo o pedaço que o ferrolho descobre.
      const ray = new THREE.Raycaster();
      for (let z = box.min.z + 0.001; z < box.min.z + back; z += 0.004) {
        ray.set(new THREE.Vector3(-0.1, 0.04, z), new THREE.Vector3(1, 0, 0));
        expect(ray.intersectObject(frame).length, `${id} a ${(z - box.min.z) * 100} cm da ponta do ferrolho`).toBeGreaterThan(0);
      }
    }
  });
});
