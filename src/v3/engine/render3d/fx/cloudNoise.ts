// Ruído de nuvem numa textura 3D que repete, desenhado pela placa uma vez, no ensaio da partida (64 fatias de 64x64).
// r: gomos largos com vinco fundo entre eles; g: gomos finos; b e a: dois campos lisos, para torcer os outros.
import * as THREE from 'three';
import type { Rehearsal } from '../rehearsal.ts';

const SIDE = 64;

const SLICE = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 outColor;
uniform float uSlice;
uvec3 mixed(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
/** Três números 0..1 por casa, repetindo a cada \`period\` casas. */
vec3 cell(ivec3 c, int period, int seed) {
  c = ((c % period) + period) % period;
  return vec3(mixed(uvec3(c + seed * 37 + 11)) & 0xffffu) / 65535.0;
}
/** Distância ao quadrado até o ponto mais perto: 0 no topo do gomo, cresce até o vinco. */
float domes(vec3 p, int period, int seed) {
  vec3 at = p * float(period);
  ivec3 i = ivec3(floor(at));
  vec3 f = at - floor(at);
  float best = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 o = ivec3(x, y, z);
    vec3 d = vec3(o) + cell(i + o, period, seed) - f;
    best = min(best, dot(d, d));
  }
  return min(1.0, best);
}
/** Ruído de gradiente, 0..1. */
float flow(vec3 p, int period, int seed) {
  vec3 at = p * float(period);
  ivec3 i = ivec3(floor(at));
  vec3 f = at - floor(at);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float sum = 0.0;
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2);
    vec3 g = cell(i + o, period, seed) * 2.0 - 1.0;
    vec3 w = mix(1.0 - u, u, vec3(o));
    sum += dot(g, f - vec3(o)) * w.x * w.y * w.z;
  }
  return clamp(sum * 0.85 + 0.5, 0.0, 1.0);
}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SIDE.toFixed(1)};
  float wide = domes(p, 5, 1) * 0.62 + domes(p, 10, 2) * 0.27 + domes(p, 19, 3) * 0.11;
  float fine = domes(p, 9, 4) * 0.66 + domes(p, 18, 5) * 0.34;
  float a = flow(p, 4, 6) * 0.68 + flow(p, 9, 7) * 0.32;
  float b = flow(p, 5, 8) * 0.68 + flow(p, 11, 9) * 0.32;
  // A média do quadrado da distância fica perto de 0,28: estica para usar a faixa toda.
  outColor = vec4(clamp(wide * 1.55, 0.0, 1.0), clamp(fine * 1.55, 0.0, 1.0), clamp((a - 0.5) * 1.7 + 0.5, 0.0, 1.0), clamp((b - 0.5) * 1.7 + 0.5, 0.0, 1.0));
}`;

/** A textura, ainda vazia: quem a desenha é `bakeCloudNoise`. */
export function cloudNoise(): THREE.WebGL3DRenderTarget {
  const target = new THREE.WebGL3DRenderTarget(SIDE, SIDE, SIDE, { depthBuffer: false });
  const { texture } = target;
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return target;
}

/** Pede já o programa, e devolve como desenhar as fatias. Uma vez só: isto prende a placa por um décimo de segundo. */
export function bakeCloudNoise(renderer: THREE.WebGLRenderer, rehearsal: Rehearsal, target: THREE.WebGL3DRenderTarget): () => Promise<void> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { uSlice: { value: 0 } }, fragmentShader: SLICE, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  });
  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const asked = rehearsal.request(target, () => renderer.compile(scene, lens));
  return async () => {
    // Aqui vale a imagem de verdade, e não a miniatura do ensaio.
    await rehearsal.pass(asked, () => {
      for (let z = 0; z < SIDE; z++) {
        // Os mipmaps saem só na última fatia.
        target.texture.generateMipmaps = z === SIDE - 1;
        material.uniforms.uSlice.value = z;
        renderer.setRenderTarget(target, z);
        renderer.render(scene, lens);
      }
    }, target);
    geometry.dispose();
    material.dispose();
  };
}
