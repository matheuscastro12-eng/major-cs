// Ruído 3D do mundo numa textura: uma leitura no lugar de oito senos por oitava, com o mesmo desenho.
import * as THREE from 'three';
import { seeded } from './textures.ts';

const SIDE = 64;
let volume: THREE.Data3DTexture | null = null;

/** Um valor sorteado por ponto da grade, igual em toda partida. Repete a cada 64 casas. */
export function noiseVolume(): THREE.Data3DTexture {
  if (volume) return volume;
  const rand = seeded(9176);
  volume = new THREE.Data3DTexture(Uint8Array.from({ length: SIDE ** 3 }, () => Math.floor(rand() * 256)), SIDE, SIDE, SIDE);
  volume.format = THREE.RedFormat;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
  volume.unpackAlignment = 1;
  volume.needsUpdate = true;
  return volume;
}

/** `vnoise(p)`: 0..1, uma casa por unidade de `p`. */
export const NOISE_HEAD = /* glsl */ `
uniform highp sampler3D uNoise;
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${SIDE.toFixed(1)}, 0.0).r;
}
`;
