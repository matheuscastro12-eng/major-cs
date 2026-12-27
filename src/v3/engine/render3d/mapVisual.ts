// Visual texturizado do mapa (scripts/optimize-source2-map.ts). Opcional: sem ele a cena desenha a malha de colisão.
import * as THREE from 'three';
import { assetUrl } from '../../assets.ts';
import type { MapId, MapMeta } from '../../types.ts';
import { patchMaterial } from './environment.ts';
import type { LightUniforms } from './environment.ts';

/** null quando o mapa não tem visual próprio ou ele não baixou. Uma falha aqui nunca segura a partida. */
export async function loadMapVisual(mapId: MapId, meta: MapMeta): Promise<THREE.Object3D | null> {
  if (!meta.visual) return null;
  try {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
    ]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(assetUrl(`maps3d/${mapId}_visual.glb`));
    return gltf.scene;
  } catch (error) {
    console.warn('Visual do mapa indisponível, segue a malha simples:', error);
    return null;
  }
}

/** Liga o visual à luz assada do mapa e à sombra. A cor de vértice já traz a oclusão. */
export function prepareMapVisual(visual: THREE.Object3D, light: LightUniforms, anisotropy = 8): THREE.Object3D {
  const done = new Set<THREE.Material>();
  visual.name = 'map-visual';
  visual.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = object.receiveShadow = true;
    const material = object.material as THREE.MeshStandardMaterial;
    if (!done.has(material)) {
      done.add(material);
      patchMaterial(material, light);
      for (const map of [material.map, material.normalMap, material.roughnessMap]) if (map) map.anisotropy = anisotropy;
    }
    // Não se move: poupa a matriz por quadro.
    object.updateMatrix();
    object.matrixAutoUpdate = false;
  });
  return visual;
}
