// Cenário modelado na tela: carrega <mapa>_dress.bin e monta um bloco por malha, com a luz que já veio assada.
import * as THREE from 'three';
import { assetUrl } from '../../../assets.ts';
import type { MapId } from '../../../types.ts';
import { sceneSignal } from '../../matchLoad.ts';
import { offThread } from '../../offThread.ts';
import { NOISE_HEAD } from '../noise.ts';
import { PBR_INFO } from '../textures.ts';
import type { PbrKind } from '../mapThemes.ts';
import { DRESS_VERSION, SPRAY_ID, SWAY_SPAN, UV_SPAN } from './format.ts';
import type { DressData } from './format.ts';
import { FINISH_NAMES, FINISHES } from './finishes.ts';
import type { FinishInfo } from './finishes.ts';
import { SPRAY_TONE } from './foliage.ts';

/** null sem o arquivo ou com versão velha: o mapa aparece sem as peças. */
export async function loadDress(mapId: MapId): Promise<DressData | null> {
  const signal = sceneSignal();
  try {
    const res = await fetch(assetUrl(`maps3d/${mapId}_dress.bin`), { signal });
    // Servidor de SPA responde index.html com 200 para arquivo que não existe.
    if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return null;
    return await offThread('dress', await res.blob());
  } catch (error) {
    if (!signal.aborted) console.warn(`Sem o cenário modelado de ${mapId} (versão ${DRESS_VERSION}):`, error);
    return null;
  }
}

export interface FittedUniforms {
  /** Luz que o byte 255 vale. */
  uFitScale: { value: number };
  /** Camada da foto, lado do ladrilho em metros, parte da cor da foto que fica, contraste. */
  uFinish: { value: THREE.Vector4[] };
  /** Cor média da foto e rugosidade média. */
  uFinishMean: { value: THREE.Vector4[] };
  /** Rugosidade, metal, força do relevo, brilho próprio. */
  uFinishLook: { value: THREE.Vector4[] };
  /** Poeira que assenta em cima das coisas: cor e quanto. */
  uSettle: { value: THREE.Vector4 };
  /** Relógio do vento, em segundos. */
  uBreeze: { value: number };
  /** De onde vem o sol: folha contra a luz acende. */
  uSunWay: { value: THREE.Vector3 };
}

export function createFittedUniforms(data: DressData, layerOf: (kind: PbrKind) => number, dust: THREE.Color, amount: number, sun: THREE.Vector3): FittedUniforms {
  const list = FINISH_NAMES.map((name) => FINISHES[name] as FinishInfo);
  return {
    uFitScale: { value: data.scale },
    uFinish: { value: list.map((f) => new THREE.Vector4(layerOf(f.photo), PBR_INFO[f.photo].metres * (f.scale ?? 1), f.own ?? 0.4, f.contrast ?? 1)) },
    uFinishMean: { value: list.map((f) => new THREE.Vector4(...PBR_INFO[f.photo].mean, PBR_INFO[f.photo].rough)) },
    uFinishLook: { value: list.map((f, i) => new THREE.Vector4(f.rough, f.metal ?? 0, Math.min(1, 0.25 + (f.contrast ?? 1) * 0.75), FINISH_NAMES[i] === 'glow' ? 1 : 0)) },
    uSettle: { value: new THREE.Vector4(dust.r, dust.g, dust.b, amount) },
    uBreeze: { value: 0 },
    uSunWay: { value: sun },
  };
}

export const FITTED_VERTEX_HEAD = /* glsl */ `
#ifdef FITTED
attribute vec4 aLit;
attribute vec4 aTint;
attribute vec2 aFit;
// O mesmo vetor da posição, com a quarta casa: quanto este ponto balança.
attribute vec4 aWhere;
uniform float uBreeze;
uniform float uMetre;
varying vec4 vLit;
varying vec3 vTint;
varying vec2 vFit;
flat varying int vFinish;
#endif
`;
/** Vento: uma onda lenta que corre pelo mapa e o tremor da folha por cima. O bloco só tem escala, sem giro. */
export const FITTED_VERTEX_WIND = /* glsl */ `
#ifdef FITTED
if (aWhere.w > 0.0) {
  vec3 w = (modelMatrix * vec4(position, 1.0)).xyz / uMetre;
  float gust = 0.55 + 0.45 * sin(uBreeze * 0.55 - w.x * 0.09 - w.z * 0.06) * sin(uBreeze * 0.23 + w.z * 0.05);
  vec3 push = vec3(sin(uBreeze * 1.7 + w.x * 0.8 + w.y * 0.5) + 0.35 * sin(uBreeze * 5.3 + w.z * 3.1), 0.3 * sin(uBreeze * 3.1 + w.x * 2.3 + w.z * 1.7), 0.7 * cos(uBreeze * 1.4 + w.z * 0.9 + w.y * 0.6));
  transformed += push * gust * aWhere.w * ${SWAY_SPAN.toFixed(3)} * uMetre / modelMatrix[0][0];
}
#endif
`;
export const FITTED_VERTEX_BODY = /* glsl */ `
#ifdef FITTED
vLit = aLit;
vTint = aTint.rgb;
vFinish = int(aTint.a * 255.0 + 0.5);
vFit = aFit * ${UV_SPAN.toFixed(1)};
#endif
`;
export const FITTED_HEAD = /* glsl */ `
varying vec3 vTint;
varying vec2 vFit;
flat varying int vFinish;
uniform float uMetre;
uniform float uPbr;
uniform highp sampler2DArray uPhotos;
uniform highp sampler2DArray uReliefs;
uniform vec4 uFinish[${FINISH_NAMES.length}];
uniform vec4 uFinishMean[${FINISH_NAMES.length}];
uniform vec4 uFinishLook[${FINISH_NAMES.length}];
uniform vec4 uSettle;
uniform vec3 uSunWay;
vec3 surfaceNormal;
float surfaceRough;
float surfaceMetal;
float surfaceAo;
vec3 surfaceGlow;
${NOISE_HEAD}`;
/** Cor, relevo e brilho da peça neste ponto. A foto entra com o desenho; quem dá a cor é o vértice. */
export const FITTED_BODY = /* glsl */ `
#ifdef SPRAY
vec4 sprayTexel = texture2D(alphaMap, vAlphaMapUv);
#endif
{
  vec4 info = uFinish[vFinish];
  vec4 mean = uFinishMean[vFinish];
  vec4 look = uFinishLook[vFinish];
  #ifdef SPRAY
  // A normal é a da copa inteira, não a da carta: os dois lados dela pegam a mesma luz.
  vec3 n = normalize(vWNorm);
  #else
  vec3 n = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  #endif
  vec3 tint = pow(max(vTint, 0.0), vec3(2.2));
  vec3 base = tint;
  vec2 tilt = vec2(0.0);
  float tone = 1.0;
  surfaceRough = look.x;
  surfaceMetal = look.y;
  if (uPbr > 0.0) {
    vec3 uv = vec3(vFit / info.y, info.x);
    vec3 c = mix(vec3(1.0), texture(uPhotos, uv).rgb / mean.rgb, info.w);
    tone = min(dot(c, vec3(0.333)), 2.2);
    base *= mix(vec3(tone), min(c, vec3(2.4)), info.z);
    if (!lean) {
      vec3 r = texture(uReliefs, uv).rgb;
      tilt = (r.rg * 2.0 - 1.0) * look.z;
      surfaceRough = clamp(look.x + (r.b - mean.a) * 0.6 * look.z, 0.05, 1.0);
    }
  }
  #ifdef SPRAY
  tone = sprayTexel.r / ${SPRAY_TONE.toFixed(3)};
  // Folha escura puxa para o verde fundo e a clara para o amarelo.
  base = tint * tone * mix(vec3(0.82, 1.0, 0.86), vec3(1.1, 1.02, 0.8), smoothstep(0.55, 1.45, tone));
  tilt = vec2(0.0);
  #else
  // Poeira assentada no que é virado para cima, em manchas.
  float settle = smoothstep(0.35, 0.9, n.y) * uSettle.a * (lean ? 0.675 : 0.35 + 0.65 * vnoise(vWPos * 2.3 / uMetre));
  base = mix(base, uSettle.rgb * mix(1.0, tone, 0.4), settle);
  surfaceRough = mix(surfaceRough, 0.95, settle);
  surfaceMetal *= 1.0 - settle;
  #endif
  // Sem o reflexo do céu, metal puro fica preto: na versão leve ele mostra a cor dele.
  if (lean) surfaceMetal = 0.0;
  surfaceGlow = tint * look.w * 5.0;
  diffuseColor.rgb = base * (1.0 - look.w);
  surfaceAo = mix(1.0, mix(0.72, 1.0, smoothstep(0.25, 0.75, tone)), look.z);
  // Base tangente tirada das derivadas: a malha não guarda tangente.
  vec3 px = dFdx(vWPos), py = dFdy(vWPos);
  vec2 ux = dFdx(vFit), uy = dFdy(vFit);
  vec3 a = cross(py, n), b = cross(n, px);
  vec3 T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y;
  float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  surfaceNormal = lean ? n : normalize(n + (T * tilt.x + B * tilt.y) * k);
  #ifdef SPRAY
  surfaceNormal = normalize(n + uSunWay * 0.5);
  #endif
}
`;

/** De longe (unidades da cena) só entram as partes grandes de cada bloco. */
const FAR = 26;

export class Dressing {
  readonly group = new THREE.Group();
  private readonly blocks: { mesh: THREE.Mesh; near: number; far: number; centre: THREE.Vector3; radius: number }[] = [];

  constructor(data: DressData, material: THREE.Material, leaves: THREE.Material) {
    this.group.name = 'dressing';
    for (const c of data.chunks) {
      const geometry = new THREE.BufferGeometry();
      const cut = <T extends { subarray: (a: number, b: number) => T }>(a: T, size: number): T => a.subarray(c.vertex * size, (c.vertex + c.vertices) * size);
      const where = new THREE.BufferAttribute(cut(data.position, 4), 4, true);
      geometry.setAttribute('position', where);
      geometry.setAttribute('aWhere', where);
      geometry.setAttribute('normal', new THREE.BufferAttribute(cut(data.normal, 4), 4, true));
      const fit = new THREE.BufferAttribute(cut(data.uv, 2), 2, true);
      geometry.setAttribute('aFit', fit);
      const leafy = data.color[(c.vertex + data.index[c.index]) * 4 + 3] === SPRAY_ID;
      // O recorte lê a UV do three, também na sombra.
      if (leafy) geometry.setAttribute('uv', fit);
      geometry.setAttribute('aTint', new THREE.BufferAttribute(cut(data.color, 4), 4, true));
      geometry.setAttribute('aLit', new THREE.BufferAttribute(cut(data.light, 4), 4, true));
      const index = data.index.subarray(c.index, c.index + c.indices);
      geometry.setIndex(new THREE.BufferAttribute(c.vertices < 65536 ? Uint16Array.from(index) : index, 1));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, leafy ? leaves : material);
      mesh.name = 'dressing';
      mesh.position.set(...c.min);
      mesh.scale.setScalar(c.span);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.updateMatrixWorld();
      mesh.matrixAutoUpdate = false;
      const { center, radius } = geometry.boundingSphere!;
      this.blocks.push({ mesh, near: c.indices, far: c.far, centre: center.clone().applyMatrix4(mesh.matrixWorld), radius: radius * c.span });
      this.group.add(mesh);
    }
  }

  /** Escolhe quanto de cada bloco desenhar deste ponto. */
  update(eye: THREE.Vector3): void {
    for (const b of this.blocks) {
      const away = b.centre.distanceTo(eye) - b.radius;
      b.mesh.geometry.setDrawRange(0, away > FAR ? b.far : b.near);
      b.mesh.visible = b.mesh.geometry.drawRange.count > 0;
    }
  }
}
