// Cena de teste do que se espalha pelo chão: um patamar, dois degraus e uma parede.
import * as THREE from 'three';
import { MeshRay } from '../meshRay.ts';
import { FloorPatch } from './floorPatch.ts';

/** Dois triângulos de um retângulo, pelos quatro cantos em volta. */
export const quad = (...c: number[][]): number[] => [c[0], c[1], c[2], c[0], c[2], c[3]].flat();

/** Patamar em y = 0 até z = 0, dois degraus de 20 cm descendo para +z, e uma parede em x = 1,5. O fogo cai no patamar. */
export function steps() {
  const level = (z: number) => (z < 0 ? 0 : z < 0.4 ? -0.2 : -0.4);
  const ray = new MeshRay([
    ...quad([-4, 0, -4], [4, 0, -4], [4, 0, 0], [-4, 0, 0]), ...quad([-4, 0, 0], [4, 0, 0], [4, -0.2, 0], [-4, -0.2, 0]),
    ...quad([-4, -0.2, 0], [4, -0.2, 0], [4, -0.2, 0.4], [-4, -0.2, 0.4]), ...quad([-4, -0.2, 0.4], [4, -0.2, 0.4], [4, -0.4, 0.4], [-4, -0.4, 0.4]),
    ...quad([-4, -0.4, 0.4], [4, -0.4, 0.4], [4, -0.4, 4], [-4, -0.4, 4]), ...quad([1.5, -0.4, -4], [1.5, -0.4, 4], [1.5, 3, 4], [1.5, 3, -4]),
  ]);
  const wall = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => ray.hit({ x: ax, y: ay, z: az }, { x: bx, y: by, z: bz });
  const floor = (_x: number, z: number, lo: number, hi: number) => (level(z) >= lo && level(z) <= hi ? level(z) : null);
  const at = new THREE.Vector3(0, 0, -1);
  const patch = new FloorPatch(floor, wall, at, 3.4);
  patch.run();
  return { ray, wall, floor, at, patch };
}
