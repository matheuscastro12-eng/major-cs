// Fogo desenhado no shader: a língua no pano do molotov e o clarão na boca do cano.
import * as THREE from 'three';

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}`;
/** Cor já multiplicada pela força: soma luz e ainda aparece na frente de parede clara. */
const BLEND = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

/** Sempre de frente para a câmera e apontando para cima. */
const UPRIGHT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 at = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  at.xy += position.xy * vec2(length(modelViewMatrix[0].xyz), length(modelViewMatrix[1].xyz));
  gl_Position = projectionMatrix * at;
}`;

const TONGUE = `
varying vec2 vUv;
uniform float time;
${NOISE}
void main() {
  vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
  float wind = noise(vec2(p.x * 1.5, p.y * 2.2 - time * 3.1)) * 0.62 + noise(vec2(p.x * 4.0 + 5.0, p.y * 5.2 - time * 5.7)) * 0.38;
  p.x += (wind - 0.5) * 1.3 * p.y;
  // Larga perto do pano, afina até a ponta.
  float width = 0.52 * sqrt(clamp(p.y / 0.14, 0.0, 1.0)) * pow(max(0.0, 1.0 - p.y), 0.7);
  float heat = clamp(1.0 - abs(p.x) / max(width, 0.001), 0.0, 1.0) * (1.15 - p.y * 0.5);
  heat += (wind - 0.62) * 1.1 * p.y * step(0.001, heat);
  float a = smoothstep(0.02, 0.42, heat);
  vec3 c = mix(vec3(0.9, 0.12, 0.015), vec3(1.0, 0.42, 0.06), smoothstep(0.08, 0.5, heat));
  c = mix(c, vec3(1.0, 0.8, 0.42), smoothstep(0.45, 0.95, heat));
  c = mix(vec3(0.1, 0.16, 0.55), c, smoothstep(0.02, 0.2, p.y));
  gl_FragColor = vec4(c * a * 1.8, a * 0.72);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Plano com a base da chama na origem, em metros. */
export const flamePlane = (): THREE.PlaneGeometry => new THREE.PlaneGeometry(0.082, 0.09).translate(0, 0.036, 0);

export class FlameMaterial extends THREE.ShaderMaterial {
  constructor() {
    super({ uniforms: { time: { value: 0 } }, vertexShader: UPRIGHT, fragmentShader: TONGUE, ...BLEND });
  }
}

const BURST = `
varying vec2 vUv;
varying float facing;
uniform float seed;
uniform float life;
${NOISE}
void main() {
  float age = 1.0 - life;
#ifdef ALONG
  // De lado: jato que abre logo depois da boca e se rasga na ponta.
  vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
  float churn = noise(vec2(p.x * 3.0 + seed * 7.0, p.y * 5.0 - age * 3.0)) * 0.6 + noise(vec2(p.x * 7.0, p.y * 12.0 - age * 6.0 + seed * 3.0)) * 0.4;
  float width = 0.62 * smoothstep(0.0, 0.22, p.y) * pow(max(0.0, 1.0 - p.y), 1.1) + 0.05;
  float heat = 1.0 - abs(p.x + (churn - 0.5) * 0.7 * p.y) / width - p.y * 0.55 + (churn - 0.5) * 0.7;
  heat *= smoothstep(0.0, 0.05, p.y);
#else
  // De frente: línguas de alcance diferente, sorteadas a cada tiro.
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  vec2 d = p / max(r, 0.001);
  float reach = 0.3 + 0.85 * pow(noise(d * 1.9 + seed * 9.1), 2.4) + 0.4 * pow(noise(d * 4.7 - seed * 5.3), 3.0);
  // Riscos esticados para fora, com um pouco de redemoinho.
  float churn = noise(d * 6.5 + r * 1.4 - age * 1.5 + seed * 17.0) * 0.6 + noise(p * 5.5 - d * age * 3.0 + seed * 3.0) * 0.4;
  float heat = 1.0 - r / min(reach, 0.94) + (churn - 0.5) * 0.95 * smoothstep(0.06, 0.45, r);
#endif
  float a = smoothstep(0.0, 0.75, heat) * smoothstep(0.0, 0.55, life);
#ifdef ALONG
  // Lâmina vista de quina vira um risco: some antes.
  a *= smoothstep(0.32, 0.65, facing);
#else
  a *= 1.0 - smoothstep(0.7, 0.97, r);
#endif
  vec3 c = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.5, 0.12), smoothstep(0.05, 0.4, heat));
  c = mix(c, vec3(1.0, 0.86, 0.56), smoothstep(0.35, 0.8, heat));
  gl_FragColor = vec4(c * a * (1.2 + 2.2 * smoothstep(0.3, 0.9, heat)), a * 0.55);
#ifndef ALONG
  gl_FragColor.rgb += vec3(1.0, 0.45, 0.12) * exp(-r * r * 9.0) * (1.0 - smoothstep(0.7, 1.0, r)) * 0.5 * life;
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Clarão do tiro num plano de lado 1. `seed` muda o desenho a cada bala e `life` vai de 1 a 0. */
export class FlashMaterial extends THREE.ShaderMaterial {
  constructor(uniforms: { seed: THREE.IUniform<number>; life: THREE.IUniform<number> }, along = false) {
    super({
      uniforms, defines: along ? { ALONG: '' } : {}, side: THREE.DoubleSide, fragmentShader: BURST, ...BLEND,
      vertexShader: `
varying vec2 vUv;
varying float facing;
void main() {
  vUv = uv;
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  facing = abs(dot(normalize(normalMatrix * normal), normalize(at.xyz)));
  gl_Position = projectionMatrix * at;
}`,
    });
  }
}
