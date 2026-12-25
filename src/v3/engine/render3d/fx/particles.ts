// Partículas soltas: pó, vapor, brasa, faísca e clarão. A placa faz a conta do movimento a partir da idade; a CPU só escreve
// cada uma uma vez, ao nascer. Quem chega no meio recebe a hora de nascimento no passado e aparece já no lugar.
// Um lote só, num anel de tamanho fixo: a mais velha cede a vaga. Desenhadas por cima do mundo pela camada (layer.ts).
import * as THREE from 'three';
import { GI_HEAD } from '../gi.ts';
import type { ParticleUniforms } from './layer.ts';
import { GLARE_HEAD, MAX_CLOUDS } from './volumeShader.ts';

/**
 * `puff` e `wisp` recebem a luz do mapa; as outras são a própria luz. `wisp` é um pedaço de rastro de fumaça e `jet` a língua de
 * fogo do cano: ficam paradas, e a velocidade delas é o vetor do começo até a ponta, em metros. Cada `wisp` se funde com o
 * vizinho que começa onde ele acaba.
 */
export type ParticleKind = 'puff' | 'streak' | 'glow' | 'flame' | 'wisp' | 'jet';
const KINDS: Record<ParticleKind, number> = { puff: 0, streak: 1, glow: 2, flame: 3, wisp: 4, jet: 5 };

export interface Spawn {
  x: number; y: number; z: number;
  /** Velocidade em m/s. */
  vx?: number; vy?: number; vz?: number;
  life: number;
  /** Tamanho ao nascer e no fim, em metros. Na faísca é a grossura. */
  size: number;
  grow?: number;
  /** Freio do ar, por segundo. */
  drag?: number;
  /** Puxão para baixo, em m/s². Negativo sobe. */
  gravity?: number;
  r: number; g: number; b: number;
  alpha?: number;
  /** Faísca: segundos de rastro. Pó e chama: quanto o vento a balança, em metros. Rastro de fumaça: miudeza do desenho, 1 para uma fita de 25 cm. */
  trail?: number;
  /** Altura do piso na cena, para não atravessar. */
  floor?: number;
}

const STRIDE = 20;
const NO_FLOOR = -1e6;

const VERTEX = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
#define varying out
${GI_HEAD}${GLARE_HEAD}
#undef varying
in vec3 position;
in vec4 aBorn;
in vec4 aMove;
in vec4 aLook;
in vec4 aTint;
in vec4 aMore;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uNow;
uniform float uMetre;
uniform vec2 uPixel;
uniform vec4 uVeil[${MAX_CLOUDS}];
uniform int uVeils;
uniform vec3 uEye;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform mat4 uShadowMatrix;
uniform vec3 uHaze;
uniform vec3 uFog;
uniform vec2 uFogRange;
out vec2 vUv;
out vec4 vTint;
out vec3 vSun;
out vec4 vSide;
out vec3 vPlace;
flat out vec4 vLook;
/** Onde o meio dela cai no mapa de sombra do sol. Quem lê é o ponto: no Windows, ler sombra no vértice derruba a placa. */
flat out vec3 vShade;
float ramp01(float v) { v = clamp(v, 0.0, 1.0); return v * v * (3.0 - 2.0 * v); }
/** Onde a partícula está com \`t\` segundos de vida, na cena. */
vec3 fly(float t) {
  float k = max(aLook.w, 0.02);
  float e = (1.0 - exp(-k * t)) / k;
  vec3 p = aMove.xyz * e;
  p.y -= aMore.y * (t - e) / k;
  if (aMore.x != 1.0) {
    // Vento: cada uma balança num ritmo próprio.
    float s = aLook.z * 6.283;
    p += aMore.w * vec3(sin(t * 2.3 + s) - sin(s), 0.35 * (sin(t * 3.1 + s * 2.0) - sin(s * 2.0)), cos(t * 1.9 + s * 3.0) - cos(s * 3.0)) * min(1.0, t);
  } else {
    float s = aLook.z * 6.283;
    p += 0.09 * step(aMore.y, 0.0) * vec3(sin(t * 7.0 + s) - sin(s), 0.0, cos(t * 6.1 + s * 3.0) - cos(s * 3.0));
  }
  p = aBorn.xyz + p * uMetre;
  // No chão a faísca quica baixo, cada vez menos.
  float under = aMore.z - p.y;
  if (under > 0.0) p.y = aMore.z + 0.3 * under * exp(-under * 2.0 / uMetre);
  return p;
}
void main() {
  float t = uNow - aBorn.w, life = aMove.w;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (t < 0.0 || t >= life || life <= 0.0) return;
  float k = t / life;
  int kind = int(aMore.x + 0.5);
  vec3 at = kind >= 4 ? aBorn.xyz : fly(t);
  vPlace = vec3(0.0);
  vec4 v = viewMatrix * vec4(at, 1.0);
  float size = mix(aLook.x, aLook.y, 1.0 - exp(-3.2 * k)) * uMetre;
  // \`turn\`: para onde aponta o lado x do quadrado, na tela.
  vec2 corner = position.xy * 2.0, turn = vec2(1.0, 0.0);
  float alpha = aTint.a;
  if (kind == 1) {
    // Risco: da posição de agora até a de um instante atrás.
    vec4 b = viewMatrix * vec4(fly(max(0.0, t - aMore.w)), 1.0);
    if (v.z > -0.05 || b.z > -0.05) return;
    vec2 along = v.xy / -v.z - b.xy / -b.z;
    float len = length(along);
    along = len > 1e-6 ? along / len : vec2(1.0, 0.0);
    // Nunca mais fina que um ponto da tela: em vez de sumir, perde força.
    float thin = uPixel.y * 1.5 * -v.z;
    float wide = max(size, thin);
    alpha *= size / wide;
    vec4 c = position.x > 0.0 ? v : b;
    c.xy += (along * corner.x + vec2(-along.y, along.x) * corner.y) * wide * 0.5;
    v = c;
    alpha *= (1.0 - k) * (1.0 - k);
  } else if (kind == 4) {
    // Sobra meio pedaço de cada lado, onde o vizinho entra e este sai. O vento depende só do lugar: as pontas seguem juntas.
    at += aMove.xyz * (corner.x * 0.5 + 0.5 + corner.x * 0.5) * uMetre;
    vec3 w = at / uMetre;
    at += (vec3(sin(t * 0.9 + w.x * 0.8 + w.y), 0.0, cos(t * 0.8 + w.z * 0.8 + w.y)) * 0.16 * t + vec3(0.0, -aMore.y * t, 0.0)) * uMetre;
    v = viewMatrix * vec4(at, 1.0);
    if (v.z > -0.05) return;
    vec2 along = (viewMatrix * vec4(aMove.xyz, 0.0)).xy;
    float len = length(along);
    along = len > 1e-5 ? along / len : vec2(1.0, 0.0);
    v.xy += vec2(-along.y, along.x) * corner.y * size * 0.5;
    // O desenho acompanha a grossura: fita larga com ruído miúdo parece bolor.
    vPlace = (at + (vec4(-along.y, along.x, 0.0, 0.0) * viewMatrix).xyz * corner.y * size * 0.5) / uMetre * aMore.w;
    vSide.zw = corner;
    alpha *= ramp01(k / 0.05) * (1.0 - ramp01((k - 0.15) / 0.85));
    alpha *= clamp((-v.z / uMetre - 0.3) / 1.2, 0.0, 1.0);
  } else if (kind == 5) {
    vec4 tip = viewMatrix * vec4(at + aMove.xyz * uMetre, 1.0);
    if (v.z > -0.05 || tip.z > -0.05) return;
    vec2 along = tip.xy - v.xy;
    float len = length(along), far = position.x + 0.5;
    along = len > 1e-5 ? along / len : vec2(1.0, 0.0);
    // Apontada para a lente ela encurta: vira um leque curto em vez de sumir.
    v.xy += along * far * max(len, size * 0.55) + vec2(-along.y, along.x) * corner.y * size * 0.5;
    v.z = mix(v.z, tip.z, far);
    alpha *= 1.0 - k * k;
  } else {
    float spin = aLook.z * 6.283 + (aLook.z - 0.5) * t * 1.4;
    float c = cos(spin), s = sin(spin);
    if (kind == 2) { c = 1.0; s = 0.0; }
    vec2 push = (viewMatrix * vec4(aMove.xyz, 0.0)).xy * exp(-aLook.w * t);
    float fast = kind == 0 ? length(push) : 0.0;
    // Pó soprado com força nasce comprido, no rumo em que vai, e arredonda quando para.
    float longer = 1.0 + 0.3 * clamp(fast - 1.4, 0.0, 6.0);
    if (fast > 1e-3) turn = push / fast;
    v.xy += (turn * corner.x * longer + vec2(-turn.y, turn.x) * corner.y) * size * 0.5;
    vSide.zw = mat2(c, s, -s, c) * corner;
    // Quanto menor, mais de repente aparece.
    alpha *= kind == 2 ? (1.0 - k) * (1.0 - k) : ramp01(max(k / 0.06, t / (0.008 + 0.16 * aLook.x))) * (1.0 - ramp01((k - 0.3) / 0.7));
    // Colada na lente ela some antes de virar um borrão.
    alpha *= clamp((-v.z / uMetre - 0.15) / 0.8, 0.0, 1.0);
  }
  vUv = corner;
  gl_Position = projectionMatrix * v;
  // Fumaça entre a lente e a partícula.
  vec3 ray = at - uEye;
  float far = length(ray), deep = 0.0;
  ray /= far;
  for (int i = 0; i < uVeils; i++) {
    vec3 o = (uEye - uVeil[i].xyz) / uMetre;
    float r = uVeil[i].w, b = dot(o, ray), h = b * b - dot(o, o) + r * r;
    if (h > 0.0) { h = sqrt(h); deep += max(0.0, min(far / uMetre, h - b) - max(0.0, -b - h)); }
  }
  alpha *= exp(-1.6 * deep);
  float fog = smoothstep(uFogRange.x, uFogRange.y, far);
  vec3 tint = aTint.rgb;
  vSun = vShade = vec3(0.0);
  if (kind == 0 || kind == 4) {
    vec3 around = uHaze * 0.35;
    if (uGi > 0.5) {
      // Pó tapa como uma bola: recebe a luz do lado que se vê, igual à parede atrás dele. A grade é lida um pouco para fora,
      // porque colada na parede ela mistura o escuro de dentro.
      vec3 front = at - ray * 0.45;
      vec2 rim = kind == 0 ? (turn * corner.x + vec2(-turn.y, turn.x) * corner.y) * 0.6 : vec2(0.0);
      around = giLight(front).rgb * giFacing(mat3(viewMatrix) * giWay(front).xyz, vec3(rim, 0.667));
    }
    vec4 m = uShadowMatrix * vec4(at, 1.0);
    vShade = m.xyz / m.w;
    vSun = tint * uSun * 0.31831 * (1.0 - fog);
    tint = mix(tint * around, uFog, fog);
  } else tint *= (1.0 - fog) * glare();
  vTint = vec4(tint, alpha);
  vLook = vec4(float(kind), aLook.z, k, size);
  // O sol nos eixos do quadrado, que nasce girado no rumo do pó.
  vec2 sun = (mat3(viewMatrix) * uSunDir).xy;
  vSide.xy = vec2(dot(sun, turn), dot(sun, vec2(-turn.y, turn.x)));
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DShadow;
uniform sampler2D uDepth;
uniform vec2 uRange;
uniform highp sampler3D uCloud;
uniform sampler2DShadow uShadow;
in vec2 vUv;
in vec4 vTint;
in vec3 vSun;
in vec4 vSide;
in vec3 vPlace;
flat in vec4 vLook;
flat in vec3 vShade;
layout(location = 0) out vec4 outColor;
/** Sol que chega no meio da partícula. */
vec3 sunlight() {
  bool out_ = any(lessThan(vShade, vec3(0.0))) || any(greaterThan(vShade, vec3(1.0)));
  return vSun * (out_ ? 1.0 : textureLod(uShadow, vec3(vShade.xy, vShade.z - 0.0006), 0.0));
}
void main() {
  float wall = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float near = uRange.x, far = uRange.y;
  float back = near * far / (far - wall * (far - near)), here = 1.0 / gl_FragCoord.w;
  if (here > back) discard;
  int kind = int(vLook.x + 0.5);
  if (kind == 1) {
    // Fio com o meio quente e as pontas gastas.
    float a = exp(-vUv.y * vUv.y * 3.2) * (1.0 - smoothstep(0.55, 1.0, abs(vUv.x)));
    outColor = vec4(vTint.rgb * a * vTint.a, 0.0);
    return;
  }
  if (kind == 5) {
    // Jato que abre logo depois da boca e se rasga na ponta: o desenho da chama de 1ª pessoa (arsenal/flame.ts).
    float p = vUv.x * 0.5 + 0.5, turn = vLook.y * 7.0;
    float churn = texture(uCloud, vec3(vUv.y * 0.3 + turn, p * 0.8 - vLook.z * 0.3, turn * 0.6)).b * 0.6 + texture(uCloud, vec3(vUv.y * 0.75 - turn, p * 1.9 - vLook.z * 0.6, turn)).a * 0.4;
    float wide = 0.78 * smoothstep(-0.06, 0.24, p) * pow(max(0.0, 1.0 - p), 0.85) + 0.03;
    float heat = (1.0 - abs(vUv.y + (churn - 0.5) * 0.7 * p) / wide - p * 0.4 + (churn - 0.5) * (0.35 + 0.8 * p)) * smoothstep(0.0, 0.05, p);
    float a = smoothstep(0.0, 0.75, heat) * (1.0 - smoothstep(0.7, 1.0, p)) * vTint.a;
    if (a < 0.003) discard;
    vec3 c = mix(vec3(0.95, 0.1, 0.006), vec3(1.0, 0.3, 0.035), smoothstep(0.05, 0.4, heat));
    c = mix(c, vec3(1.0, 0.68, 0.3), smoothstep(0.35, 0.85, heat));
    outColor = vec4(vTint.rgb * c * (1.0 + 4.0 * smoothstep(0.3, 0.9, heat)) * a, a * 0.55);
    return;
  }
  if (kind == 4) {
    vec4 n = texture(uCloud, vPlace * 0.42 + vec3(0.0, -vLook.z * 0.2, 0.0));
    float fine = texture(uCloud, vPlace.zxy * 1.3).g, edge = 1.0 - abs(vUv.y);
    float body = smoothstep(0.0, 0.75, edge * 1.75 - n.r * 0.8 - fine * 0.32 + 0.12 - vLook.z * 0.4) * (1.0 - abs(vUv.x));
    float a = body * vTint.a * clamp((back - here) / (vLook.w * 0.35), 0.0, 1.0);
    if (a < 0.003) discard;
    outColor = vec4((vTint.rgb * (1.12 - 0.45 * n.r) + sunlight() * (1.0 - 0.55 * n.r)) * a, a);
    return;
  }
  float r = dot(vUv, vUv);
  if (r >= 1.0) discard;
  // Encostando na parede ela some aos poucos, sem corte reto.
  float soft = clamp((back - here) / (vLook.w * 0.35), 0.0, 1.0);
  if (kind == 2) {
    // Clarão: um ponto muito forte que cai depressa, e não um disco. A parede em volta quem acende é a luz da cena.
    float a = (1.0 - r) * (1.0 - r) / (1.0 + 26.0 * r);
    outColor = vec4(vTint.rgb * a * vTint.a * clamp((back - here) / (vLook.w * 0.6) + 0.12, 0.0, 1.0), 0.0);
    return;
  }
  vec4 n = texture(uCloud, vec3(vSide.zw * 0.17, vLook.y * 7.0 + vLook.z * 0.1));
  n.g = texture(uCloud, vec3(vSide.wz * 0.3 + n.ba * 0.22, vLook.y * 3.0 - vLook.z * 0.14)).g;
  float edge = 1.0 - sqrt(r);
  // Gomos grandes dão a silhueta e os miúdos mordem a beirada; no fim da vida a bola se rasga.
  float body = smoothstep(0.0, 0.5, edge * 1.75 - n.r * 0.72 - n.g * 0.55 + 0.26 - vLook.z * 0.38) * smoothstep(0.0, 0.32, edge);
  float a = body * soft * vTint.a;
  if (a < 0.003) discard;
  if (kind == 3) {
    // Chama solta: amarela no meio e ao nascer, vermelha na beirada e no fim.
    float heat = clamp(edge * 1.3 - n.r * 0.5 + 0.45 - vLook.z * 0.9, 0.0, 1.0);
    vec3 c = mix(vec3(0.95, 0.075, 0.0), vec3(1.0, 0.175, 0.003), smoothstep(0.03, 0.45, heat));
    c = mix(c, vec3(1.0, 0.41, 0.03), smoothstep(0.4, 1.0, heat));
    outColor = vec4(vTint.rgb * c * (0.5 + 3.4 * heat * heat) * a, a * 0.7);
    return;
  }
  // Bola de pó: o lado do sol clareia, o vinco do ruído escurece.
  float turned = dot(vUv, vSide.xy) + (1.0 - r) * 0.35;
  vec3 c = vTint.rgb * (1.12 - 0.45 * n.r) + sunlight() * clamp(0.5 + 0.62 * turned, 0.08, 1.15) * (1.15 - 0.55 * n.r);
  outColor = vec4(c * a, a);
}`;

export class Particles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private readonly capacity: number;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly data: Float32Array;
  private head = 0;
  private filled = 0;
  /** Hora em que a última delas morre. */
  private until = -Infinity;
  private seed = 0.37;

  constructor(capacity: number, uniforms: ParticleUniforms & Record<string, THREE.IUniform>) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    ['aBorn', 'aMove', 'aLook', 'aTint', 'aMore'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      // Alfa pré-multiplicado: o mesmo lote mistura pó, que cobre, e fogo, que soma.
      transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Nascida há `age` segundos, com o relógio em `now`. */
  add(kind: ParticleKind, now: number, p: Spawn, age = 0): void {
    if (age >= p.life) return;
    const i = this.head;
    this.head = (this.head + 1) % this.capacity;
    this.filled = Math.max(this.filled, i + 1);
    this.seed = (this.seed + 0.6180339887) % 1;
    this.data.set([
      p.x, p.y, p.z, now - age,
      p.vx ?? 0, p.vy ?? 0, p.vz ?? 0, p.life,
      p.size, p.grow ?? p.size, this.seed, p.drag ?? 0,
      p.r, p.g, p.b, p.alpha ?? 1,
      KINDS[kind], p.gravity ?? 0, p.floor ?? NO_FLOOR, p.trail ?? 0,
    ], i * STRIDE);
    this.buffer.addUpdateRange(i * STRIDE, STRIDE);
    this.buffer.needsUpdate = true;
    this.until = Math.max(this.until, now - age + p.life);
  }

  /** Vale para o quadro com o relógio em `now`. */
  update(now: number): void {
    this.mesh.visible = this.until > now;
    this.mesh.geometry.instanceCount = this.mesh.visible ? this.filled : 0;
    if (!this.mesh.visible) this.head = this.filled = 0;
  }

  get live(): boolean { return this.mesh.visible; }

  reset(): void {
    this.until = -Infinity;
    this.head = this.filled = 0;
    this.mesh.visible = false;
    this.mesh.geometry.instanceCount = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
