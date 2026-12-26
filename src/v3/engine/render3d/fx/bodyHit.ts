// O que a bala faz em quem a leva: névoa e gotas no sentido dela, faísca no capacete, fibra no colete,
// e o sangue que chega na parede de trás e no chão. Cada partícula é escrita uma vez, no tiro: o shader sabe
// onde ela está em cada instante, e a CPU não anda com nada. Dois desenhos ao todo, sem nada novo no meio do round.
import * as THREE from 'three';
import { GI_HEAD } from '../gi.ts';
import type { LightUniforms, Quality } from '../environment.ts';
import { NOISE_HEAD } from '../noise.ts';
import { seeded, tryCanvas } from '../textures.ts';

/** Um acerto, nas unidades da cena. */
export interface Strike {
  /** Por onde a bala entrou, e o sentido dela. */
  at: THREE.Vector3;
  way: THREE.Vector3;
  /** 0 cabeça, 1 peito, 2 barriga, 3 pernas. */
  part: number;
  damage: number;
  /** O colete ou o capacete estava na frente. */
  plate: boolean;
  fatal: boolean;
  /** É quem está na câmera: o que volta na direção do tiro nasceria dentro da lente, em barras do tamanho da tela. */
  own?: boolean;
}

/** Primeira superfície do mapa entre dois pontos, com a normal virada para o primeiro. */
export type Surface = (from: THREE.Vector3, to: THREE.Vector3) => { at: THREE.Vector3; normal: THREE.Vector3 } | null;

export interface BodyHitsOptions {
  light: LightUniforms;
  sun: { color: THREE.Color; intensity: number };
  sky: THREE.Color;
  metre: number;
  quality: Quality;
  surface: Surface;
}

const MIST = 0, DROP = 1, SPARK = 2, FLASH = 3, DUST = 4, FLECK = 5;
/** Colunas e linhas de `createSplatTexture`: borrifos na primeira linha, respingo de frente e pingos na segunda. */
const COLUMNS = 4;
const ROWS = 2;
/** O borrifo de sangue ainda marca uma parede até aqui atrás do corpo, em metros. */
const SPLAT_REACH = 3.6;
/** Velocidade com que ele chega lá. */
const SPLAT_SPEED = 17;

const LIT = /* glsl */ `
uniform highp sampler3D uLightTex;
uniform vec3 uLightMin;
uniform vec3 uLightSize;
uniform vec3 uLamp;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
${GI_HEAD}
/** Luz média em volta do ponto: a mesma grade que ilumina os bonecos. */
vec3 around(vec3 p) {
  if (uGi > 0.5) return giLight(p).rgb + uSunLight * giWay(p).w * 0.5;
  vec3 cell = (p - uLightMin) / uLightSize;
  float open = any(lessThan(cell, vec3(0.0))) || any(greaterThan(cell, vec3(1.0))) ? 1.0 : texture(uLightTex, cell).r;
  return uSkyLight * mix(0.09, 1.0, open) + uLamp * 0.318 * (1.0 - smoothstep(0.05, 0.75, open)) + uSunLight * 0.5 * smoothstep(0.55, 0.9, open);
}`;

const PARTICLE_VERTEX = /* glsl */ `
attribute vec4 aBorn; attribute vec4 aMove; attribute vec4 aForm; attribute vec4 aFall;
uniform float uTime; uniform float uMetre; uniform float uPixel;
varying vec2 vUv; varying vec3 vLit; varying float vK; varying float vSeed; varying float vStrength; varying float vCone; flat varying int vKind;
#include <fog_pars_vertex>
${LIT}
void main() {
  float t = uTime - aBorn.w;
  float k = t / aMove.w;
  vUv = position.xy; vK = k; vSeed = aForm.w; vStrength = aFall.z; vLit = vec3(0.0); vCone = 0.0;
  vKind = int(aForm.z + 0.5);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #ifdef USE_FOG
  vFogDepth = 0.0;
  #endif
  if (t < 0.0 || k >= 1.0) return;
  // Queda com arrasto, em forma fechada.
  float slow = exp(-aFall.y * t);
  vec3 sink = vec3(0.0, -aFall.x / aFall.y, 0.0);
  vec3 at = aBorn.xyz + (aMove.xyz - sink) * (1.0 - slow) / aFall.y + sink * t;
  vec3 v = (aMove.xyz - sink) * slow + sink;
  bool puff = vKind == ${MIST} || vKind == ${DUST} || vKind == ${FLASH};
  // A gota que chegou no chão fica nele.
  if (!puff && at.y < aFall.w) { at.y = aFall.w; v = vec3(0.0); }
  vec4 mv = viewMatrix * vec4(at, 1.0);
  float far = max(0.05, -mv.z);
  if (puff) {
    float grown = vKind == ${FLASH} ? 1.0 : 1.0 - pow(1.0 - k, 3.0);
    float size = mix(aForm.x, aForm.y, grown);
    // De lado, a névoa é um cone que abre no sentido da bala; de frente ou de trás, uma nuvem redonda virada ao acaso.
    vec2 axis = (viewMatrix * vec4(aMove.xyz, 0.0)).xy;
    float aside = length(axis) / max(1e-5, length(aMove.xyz));
    vCone = vKind == ${MIST} ? smoothstep(0.25, 0.8, aside) : 0.0;
    float turned = aForm.w * 6.28;
    axis = normalize(mix(vec2(cos(turned), sin(turned)), axis / max(1e-5, length(axis)), vCone) + 1e-5);
    vec2 p = size * (axis * position.x * (1.0 + 0.5 * vCone) + vec2(-axis.y, axis.x) * position.y * (1.0 - 0.12 * vCone));
    // Um palmo para a frente, senão metade da nuvem fica dentro do corpo.
    mv.xyz *= 1.0 - min(0.5, 0.16 * uMetre / far);
    mv.xy += p;
    vStrength *= smoothstep(0.25 * uMetre, 1.3 * uMetre, far);
  } else {
    float width = max(aForm.x, far * uPixel * (vKind == ${SPARK} ? 1.1 : 0.9));
    // Mais fina que um ponto da tela, ela fica com a largura do ponto e perde força.
    vStrength *= clamp(aForm.x / width, 0.45, 1.0);
    vec2 axis = (viewMatrix * vec4(v, 0.0)).xy * aForm.y;
    float len = length(axis);
    vec2 dir = len > 1e-5 ? axis / len : vec2(0.0, 1.0);
    // O lado vem do sentido girado para a direita: do outro jeito o quadrado nasce de costas e não é desenhado.
    mv.xy += vec2(dir.y, -dir.x) * position.x * width + dir * position.y * max(width, len);
  }
  vLit = around(at);
  gl_Position = projectionMatrix * mv;
  vec4 mvPosition = mv;
  #include <fog_vertex>
}`;

const PARTICLE_FRAGMENT = /* glsl */ `
varying vec2 vUv; varying vec3 vLit; varying float vK; varying float vSeed; varying float vStrength; varying float vCone; flat varying int vKind;
#include <common>
#include <fog_pars_fragment>
${NOISE_HEAD}
void main() {
  float r = length(vUv);
  float a, glow = 0.0;
  vec3 c;
  if (vKind == ${FLASH}) {
    float ray = pow(abs(sin(atan(vUv.y, vUv.x) * 2.5 + vSeed * 6.28)), 6.0);
    a = pow(max(0.0, 1.0 - r), 2.2) + 0.55 * ray * pow(max(0.0, 1.0 - r), 1.3);
    a *= 1.0 - vK; glow = 1.0;
    c = vec3(13.0, 8.2, 4.0);
  } else if (vKind == ${MIST} || vKind == ${DUST}) {
    // O cone é estreito onde nasce; o ruído, esticado no sentido da bala, vira fio.
    vec2 q = vec2(vUv.x, vUv.y / mix(1.0, mix(0.3, 1.0, smoothstep(-1.0, 0.6, vUv.x)), vCone));
    r = length(q);
    vec3 p = vec3(vUv * mix(vec2(1.9), vec2(1.1, 3.4), vCone) + vSeed * 37.0, vK * 1.6 + vSeed * 11.0);
    float n = vnoise(p) * 0.55 + vnoise(p * 2.6 + 5.0) * 0.29 + vnoise(p * 6.1) * 0.16;
    float body = (1.0 - r) * 1.45 + (n - 0.5) * 2.5 - 0.12 - vK * 1.05;
    a = smoothstep(0.0, 0.7, body) * smoothstep(1.0, 0.75, r) * smoothstep(0.0, 0.03, vK) * (1.0 - vK * vK);
    // No miolo a névoa é densa e escura; na borda, a luz atravessa.
    c = vKind == ${MIST} ? mix(vec3(0.46, 0.018, 0.012), vec3(0.12, 0.004, 0.004), smoothstep(0.25, 1.3, body)) : vec3(0.4, 0.36, 0.3);
    c *= vLit * (0.75 + 0.5 * n);
  } else {
    float x2 = vUv.x * vUv.x;
    a = (1.0 - x2 * x2) * (1.0 - smoothstep(0.55, 1.0, abs(vUv.y)));
    if (vKind == ${SPARK}) {
      glow = 1.0;
      a *= 1.0 - vK * vK;
      c = mix(vec3(16.0, 11.0, 5.0), vec3(7.0, 2.1, 0.5), vK);
    } else {
      a *= 1.0 - smoothstep(0.7, 1.0, vK);
      c = (vKind == ${DROP} ? vec3(0.17, 0.006, 0.005) : vec3(0.13, 0.12, 0.1) + 0.12 * vSeed) * vLit;
    }
  }
  a *= vStrength;
  if (a < 0.003) discard;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - glow));
}`;

const SPLAT_VERTEX = /* glsl */ `
attribute vec4 aSpot; attribute vec4 aSide; attribute vec4 aUp;
uniform float uTime;
varying vec2 vUv; varying float vStrength;
#include <fog_pars_vertex>
void main() {
  // Chega depois do tiro, e abre em um piscar.
  float t = clamp((uTime - aSpot.w) / 0.07, 0.0, 1.0);
  float open = 0.45 + 0.55 * (1.0 - (1.0 - t) * (1.0 - t));
  float cell = floor(aSide.w + 0.5);
  vUv = (vec2(mod(cell, ${COLUMNS.toFixed(1)}), floor(cell / ${COLUMNS.toFixed(1)})) + 0.5 + position.xy * 0.49) / vec2(${COLUMNS.toFixed(1)}, ${ROWS.toFixed(1)});
  vStrength = aUp.w * step(0.001, t);
  vec4 mvPosition = viewMatrix * vec4(aSpot.xyz + (aSide.xyz * position.x + aUp.xyz * position.y) * open, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const SPLAT_FRAGMENT = /* glsl */ `
uniform sampler2D uSplat;
varying vec2 vUv; varying float vStrength;
#include <common>
#include <fog_pars_fragment>
void main() {
  float m = texture2D(uSplat, vUv).r;
  float soft = max(0.05, fwidth(m) * 0.9);
  float a = smoothstep(0.5 - soft, 0.5 + soft, m) * vStrength;
  if (a < 0.01) discard;
  // Multiplica o que já está na parede: a luz e a sombra dela continuam valendo.
  vec3 wet = mix(vec3(0.44, 0.035, 0.026), vec3(0.15, 0.009, 0.008), smoothstep(0.55, 0.95, m));
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
  gl_FragColor = vec4(mix(vec3(1.0), wet, a), 1.0);
}`;

/** Desenha cada mancha como soma de bolhas macias: o corte no meio do valor dá borda nítida em qualquer tamanho. */
function createSplatTexture(): THREE.Texture {
  const side = 256;
  const surface = tryCanvas(side * COLUMNS, side * ROWS);
  if (!surface) {
    const plain = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    plain.needsUpdate = true;
    return plain;
  }
  const { canvas, ctx: c } = surface;
  const rand = seeded(2317);
  c.fillStyle = '#000';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.globalCompositeOperation = 'lighter';
  const half = side / 2;
  /** Uma bolha em (x, y) de -1 a 1; `stretch` a alonga no ângulo `turn`. */
  const blob = (cell: number, x: number, y: number, r: number, stretch = 1, turn = 0, power = 1) => {
    const [px, py] = [(cell % COLUMNS) * side + half, (ROWS - 1 - Math.floor(cell / COLUMNS)) * side + half];
    c.save();
    c.beginPath();
    c.rect(px - half + 3, py - half + 3, side - 6, side - 6);
    c.clip();
    // O canvas cresce para baixo e a textura para cima.
    c.translate(px + x * half, py - y * half);
    c.rotate(-turn);
    c.scale(stretch, 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r * half * 1.6);
    g.addColorStop(0, `rgba(255,255,255,${power})`);
    g.addColorStop(0.62, `rgba(255,255,255,${power * 0.5})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(-half * 2, -half * 2, side * 2, side * 2);
    c.restore();
  };
  const normal = () => (rand() + rand() + rand() - 1.5) / 1.5;
  for (let cell = 0; cell < COLUMNS; cell++) {
    // Borrifo: a mancha de onde a bala saiu e as gotas que seguiram em frente, cada vez menores e mais compridas.
    for (let i = 0; i < 34; i++) {
      const [out, a] = [rand() ** 1.5, normal() * 1.5];
      blob(cell, -0.52 + Math.cos(a) * out * 0.5, Math.sin(a) * out * 0.34, (0.022 + rand() * 0.05) * (1.25 - 0.6 * out), 1 + rand() * 1.6, a, 0.62);
    }
    for (let i = 0; i < 86; i++) {
      const far = rand() ** 0.8;
      const a = normal() * (0.5 + 0.25 * rand());
      const r = (0.012 + 0.045 * rand() ** 2.4) * (1.15 - 0.75 * far);
      blob(cell, -0.42 + Math.cos(a) * far * 1.3, Math.sin(a) * far * 1.25, r, 1.2 + far * 2.6 * rand(), a);
    }
  }
  for (let cell = COLUMNS; cell < COLUMNS + 2; cell++) {
    // De frente: estoura para todo lado.
    for (let i = 0; i < 34; i++) {
      const [out, a] = [rand() ** 1.3 * 0.42, rand() * 6.283];
      blob(cell, Math.cos(a) * out, Math.sin(a) * out, (0.025 + rand() * 0.055) * (1.25 - out), 1 + rand() * 1.4, a, 0.62);
    }
    for (let i = 0; i < 80; i++) {
      const far = 0.2 + 0.75 * rand();
      const a = rand() * 6.283;
      blob(cell, Math.cos(a) * far, Math.sin(a) * far, (0.012 + 0.04 * rand() ** 2.2) * (1.2 - far), 1 + far * 2 * rand(), a);
    }
  }
  for (let cell = COLUMNS + 2; cell < COLUMNS * 2; cell++) {
    // Pingos no chão: poucas gotas redondas, com respingo em volta das maiores.
    for (let i = 0; i < 13; i++) {
      const [x, y, r] = [normal() * 0.62, normal() * 0.62, 0.02 + 0.075 * rand() ** 2];
      blob(cell, x, y, r);
      if (r > 0.045) for (let k = 0; k < 7; k++) { const a = rand() * 6.283; blob(cell, x + Math.cos(a) * r * 1.9, y + Math.sin(a) * r * 1.9, r * 0.17, 1.8, a); }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

type Four = readonly [number, number, number, number];

/** Instâncias numa fila circular: a mais velha dá lugar à nova, e só o pedaço escrito sobe para a placa. */
class Ring {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly capacity: number;
  private readonly slots: THREE.InstancedBufferAttribute[];
  private next = 0;
  written = 0;

  constructor(capacity: number, names: readonly string[], material: THREE.ShaderMaterial, name: string, order: number) {
    this.capacity = capacity;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.slots = names.map((n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(n, a);
      return a;
    });
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  push(...values: Four[]): void {
    const i = this.next;
    this.next = (i + 1) % this.capacity;
    this.written = Math.min(this.capacity, this.written + 1);
    values.forEach((v, n) => {
      const slot = this.slots[n];
      slot.setXYZW(i, ...v);
      slot.addUpdateRange(i * 4, 4);
      slot.needsUpdate = true;
    });
    this.mesh.geometry.instanceCount = this.written;
  }

  clear(): void {
    this.next = this.written = this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const V = () => new THREE.Vector3();

export class BodyHits {
  readonly group = new THREE.Group();
  private readonly metre: number;
  private readonly surface: Surface;
  private readonly amount: number;
  private readonly bits: Ring;
  private readonly splats: Ring;
  private readonly splat: THREE.Texture;
  private readonly time = { value: 0 };
  private readonly pixel = { value: 0.001 };
  /** Fim da vida da última partícula: depois dele não há o que desenhar. */
  private busyUntil = 0;
  private readonly rand = seeded(733);

  constructor({ light, sun, sky, metre, quality, surface }: BodyHitsOptions) {
    this.metre = metre;
    this.surface = surface;
    this.amount = quality === 'high' ? 1 : 0.55;
    const shared = {
      uTime: this.time, uMetre: { value: metre }, uPixel: this.pixel,
      uSunLight: { value: sun.color.clone().multiplyScalar(sun.intensity / Math.PI) }, uSkyLight: { value: sky.clone() },
    };
    const material = new THREE.ShaderMaterial({
      name: 'body-hit', transparent: true, depthWrite: false, fog: true, premultipliedAlpha: true,
      // O alfa do alvo guarda quanto da cor é luz direta (environment.ts): a partícula não mexe nele.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...light, ...shared },
      vertexShader: PARTICLE_VERTEX, fragmentShader: PARTICLE_FRAGMENT,
    });
    this.bits = new Ring(quality === 'high' ? 520 : 260, ['aBorn', 'aMove', 'aForm', 'aFall'], material, 'body-hits', 22);
    // O tamanho de um ponto da tela muda com a luneta.
    this.bits.mesh.onBeforeRender = (renderer, _scene, camera) => {
      const target = renderer.getRenderTarget();
      const height = target ? target.height : renderer.domElement.height;
      this.pixel.value = 1 / Math.max(1, camera.projectionMatrix.elements[5] * height * 0.5);
    };
    this.splat = createSplatTexture();
    this.splats = new Ring(quality === 'high' ? 96 : 40, ['aSpot', 'aSide', 'aUp'], new THREE.ShaderMaterial({
      name: 'blood-splat', transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: this.time, uSplat: { value: this.splat } },
      vertexShader: SPLAT_VERTEX, fragmentShader: SPLAT_FRAGMENT,
    }), 'blood', 2);
    this.group.add(this.splats.mesh, this.bits.mesh);
  }

  /** Manchas na parede e no chão. */
  get stains(): number { return this.splats.written; }
  /** Ainda há partícula no ar. */
  get live(): boolean { return this.time.value < this.busyUntil; }

  strike(s: Strike): void {
    const { metre: m, rand, amount } = this;
    const way = V().copy(s.way).normalize();
    const heavy = Math.min(1.5, 0.55 + s.damage / 70) * (s.fatal ? 1.25 : 1);
    const helmet = s.part === 0 && s.plate;
    const vest = s.part !== 0 && s.plate;
    const thick = [0.2, 0.3, 0.28, 0.15][s.part] ?? 0.25;
    const back = V().copy(s.at).addScaledVector(way, thick * m);
    const floor = this.surface(s.at, V().copy(s.at).setY(s.at.y - 3 * m));
    const low = floor ? floor.at.y + 0.012 * m : s.at.y - 3 * m;
    /** Sentido sorteado em volta de um eixo; `open` 0 é reto, 1 é quase meia esfera. */
    const around = (axis: THREE.Vector3, open: number) => {
      const v = V().set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
      return v.multiplyScalar(open * (0.4 + rand() * 0.6)).add(axis).normalize();
    };
    let inLens = s.own ?? false;
    const put = (kind: number, at: THREE.Vector3, move: THREE.Vector3, speed: number, life: number, from: number, to: number, fall: number, drag: number, strength: number) => {
      if (inLens) return;
      this.bits.push(
        [at.x, at.y, at.z, this.time.value],
        [move.x * speed * m, move.y * speed * m, move.z * speed * m, life],
        [from * m, kind === DROP || kind === SPARK || kind === FLECK ? to : to * m, kind, rand()],
        [fall * m, drag, strength, low],
      );
      this.busyUntil = Math.max(this.busyUntil, this.time.value + life);
    };
    const many = (n: number) => Math.max(1, Math.round(n * amount * heavy));
    const away = V().copy(way).negate();
    const lift = (v: THREE.Vector3, up: number) => { v.y += up; return v; };

    // ── Entrada: o clarão do choque e o que volta na direção de quem atirou ──
    const glint = helmet ? 0.3 : vest ? 0.17 : 0.1;
    put(FLASH, s.at, away, 0, helmet ? 0.06 : 0.04, glint, glint, 0, 1, helmet ? 0.9 : 0.6);
    if (helmet) for (let i = many(17); i > 0; i--) put(SPARK, s.at, lift(around(away, 1.15), 0.35), 5 + rand() * 7, 0.16 + rand() * 0.24, 0.011, 0.02, 12, 1.6, 1);
    else if (vest) for (let i = many(5); i > 0; i--) put(SPARK, s.at, around(away, 1), 3 + rand() * 4, 0.08 + rand() * 0.1, 0.008, 0.014, 12, 2, 0.8);
    if (vest) {
      put(DUST, s.at, lift(away.clone(), 0.2), 1.6, 0.4, 0.1, 0.34 * heavy, -0.3, 5, 0.42);
      for (let i = many(7); i > 0; i--) put(FLECK, s.at, lift(around(away, 1), 0.3), 1.2 + rand() * 2.6, 0.5 + rand() * 0.4, 0.007 + rand() * 0.007, 0.012, 7, 2.6, 0.95);
    }
    // Pelo capacete quase não passa sangue; no colete passa menos.
    const blood = helmet ? (s.fatal ? 0.75 : 0.3) : vest ? 0.7 : 1;
    if (!helmet || s.fatal) put(MIST, s.at, lift(away.clone(), 0.25), 1.7, 0.3, 0.1, (helmet ? 0.24 : 0.36) * heavy, 0.5, 5, 0.8 * blood);
    for (let i = many(7 * blood); i > 0; i--) put(DROP, s.at, lift(around(away, 0.9), 0.35), 1.4 + rand() * 3.2, 0.7, 0.007 + rand() * 0.009, 0.017, 9.8, 0.9, 1);

    // ── Saída: o jato que segue a bala ──
    inLens = false;
    for (let i = 0; i < (blood > 0.6 ? 3 : 1); i++) {
      const jet = around(way, 0.32);
      put(MIST, back, jet, 2.6 + i * 2.3, 0.34 + i * 0.1, 0.13, (0.42 + i * 0.13) * heavy * Math.min(1, 0.45 + blood * 0.7), 1.4, 4.6, (0.95 - i * 0.12) * Math.sqrt(blood));
    }
    for (let i = many(15 * blood); i > 0; i--) put(DROP, back, lift(around(way, 0.55), 0.14), 3 + rand() * 6.5, 0.9, 0.007 + rand() * 0.011, 0.018, 9.8, 0.8, 1);

    this.stain(back, way, s, blood * heavy, floor);
  }

  /** O sangue que chega na parede atrás do corpo e os pingos embaixo dele. */
  private stain(back: THREE.Vector3, way: THREE.Vector3, s: Strike, amount: number, floor: ReturnType<Surface>): void {
    const { metre: m, rand } = this;
    const reach = SPLAT_REACH * m;
    const jet = V().set(way.x, way.y - 0.06, way.z).normalize();
    const wall = this.surface(back, V().copy(back).addScaledVector(jet, reach));
    if (wall) {
      const far = wall.at.distanceTo(back) / m;
      const half = (0.26 + 0.1 * far) * Math.min(1.45, 0.6 + 0.5 * amount) * m;
      this.press(wall, jet, half, 0.95 - 0.12 * far, far / SPLAT_SPEED, false);
    }
    if (!floor) return;
    const drips = s.fatal ? 2 : amount > 0.75 || rand() < 0.6 ? 1 : 0;
    for (let i = 0; i < drips; i++) {
      // Alguns pingos caem embaixo, o resto acompanha a bala.
      const out = (0.1 + rand() * (s.fatal ? 0.9 : 0.6)) * m;
      const at = V().set(back.x + way.x * out + (rand() - 0.5) * 0.35 * m, floor.at.y + 0.6 * m, back.z + way.z * out + (rand() - 0.5) * 0.35 * m);
      const spot = this.surface(at, V().copy(at).setY(floor.at.y - 0.6 * m));
      if (spot) this.press(spot, jet, (0.2 + rand() * 0.13) * (s.fatal ? 1.7 : 1) * m, 0.9, 0.3 + rand() * 0.15, true);
    }
  }

  /** Encosta uma mancha na superfície. Encolhe até caber: nada fica no ar passando da quina. */
  private press({ at, normal: n }: { at: THREE.Vector3; normal: THREE.Vector3 }, way: THREE.Vector3, half: number, strength: number, wait: number, drip: boolean): void {
    const { metre: m, rand } = this;
    const along = way.dot(n);
    const side = V().copy(way).addScaledVector(n, -along);
    // De raspão o borrifo estica; quase de frente, ele estoura em volta.
    const slant = side.length();
    const spray = !drip && slant > 0.3;
    if (!spray) side.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).addScaledVector(n, -side.dot(n));
    if (side.lengthSq() < 1e-6) return;
    side.normalize();
    const up = V().crossVectors(n, side);
    const long = spray ? Math.min(1.9, 1 / Math.max(0.5, -along)) : 1;
    const middle = V().copy(at);
    // O começo do borrifo fica onde a bala pegou, e o resto vai para a frente.
    if (spray) middle.addScaledVector(side, half * long * 0.4);
    const [a, b] = [V(), V()];
    const lies = (x: number, y: number, size: number) => {
      a.copy(middle).addScaledVector(side, x * size * long).addScaledVector(up, y * size);
      b.copy(a).addScaledVector(n, -0.05 * m);
      a.addScaledVector(n, 0.05 * m);
      return this.surface(a, b) !== null;
    };
    for (const shrink of [1, 0.68, 0.45]) {
      const size = half * shrink;
      if (![[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8], [0, 0]].every(([x, y]) => lies(x, y, size))) continue;
      const cell = drip ? COLUMNS + 2 + Math.floor(rand() * 2) : spray ? Math.floor(rand() * COLUMNS) : COLUMNS + Math.floor(rand() * 2);
      const flip = rand() < 0.5 ? -1 : 1;
      middle.addScaledVector(n, 0.008 * m);
      this.splats.push(
        [middle.x, middle.y, middle.z, this.time.value + wait],
        [side.x * size * long, side.y * size * long, side.z * size * long, cell],
        [up.x * size * flip, up.y * size * flip, up.z * size * flip, strength],
      );
      return;
    }
  }

  update(dt: number): void {
    this.time.value += dt;
    this.bits.mesh.visible = this.live;
    this.splats.mesh.visible = this.splats.written > 0;
  }

  /** Round novo: chão limpo. */
  reset(): void {
    this.bits.clear();
    this.splats.clear();
    this.time.value = this.busyUntil = 0;
  }

  dispose(): void {
    this.bits.dispose();
    this.splats.dispose();
    this.splat.dispose();
  }
}
