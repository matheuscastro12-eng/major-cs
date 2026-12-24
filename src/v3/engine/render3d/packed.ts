// Geometria do three em vetores soltos: é assim que ela atravessa de um worker para a tela, sem cópia.
import * as THREE from 'three';

export interface PackedGeometry {
  attributes: [name: string, array: THREE.TypedArray, size: number, normalized: boolean][];
  index: THREE.TypedArray | null;
  /** Centro e raio: a tela não precisa varrer os vértices para saber se a peça está no quadro. */
  sphere: [x: number, y: number, z: number, radius: number];
}

export function packGeometry(geometry: THREE.BufferGeometry): PackedGeometry {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const { center, radius } = geometry.boundingSphere!;
  return {
    attributes: Object.entries(geometry.attributes).map(([name, a]) => [name, a.array, a.itemSize, a.normalized]),
    index: geometry.getIndex()?.array ?? null, sphere: [...center.toArray(), radius],
  };
}

export function openGeometry({ attributes, index, sphere: [x, y, z, radius] }: PackedGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, array, size, normalized] of attributes) geometry.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
  if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
  return geometry;
}
