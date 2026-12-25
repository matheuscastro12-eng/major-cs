// Luva e manga: tecido, couro, borracha e costura num material só, desenhados a partir das distâncias guardadas em cada vértice.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { DETAIL_LAYERS } from './finishes.ts';
import type { DetailLayer } from './finishes.ts';
import { AMBIENT, detailUniform, FRAGMENT_PARS, OCCLUSION, SKYLIGHT } from './surface.ts';

const VERTEX_PARS = /* glsl */ `
attribute vec4 surf;
attribute vec4 zone;
varying vec4 vSurf;
varying vec4 vZone;
varying vec3 vObj;
varying vec3 vObjN;
varying mat3 vPose;
`;
/** O relevo é calculado na pele em repouso e gira com o osso: a trama não escorrega quando o dedo dobra. */
const VERTEX_MAIN = /* glsl */ `
vSurf = surf;
vZone = zone;
vObj = position * 100.0;
vObjN = normal;
#ifdef USE_SKINNING
  vPose = mat3(bindMatrixInverse) * mat3(skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW) * mat3(bindMatrix);
#else
  vPose = mat3(1.0);
#endif
`;

const PARS = /* glsl */ `
varying vec4 vZone;
varying mat3 vPose;
uniform vec3 uPad;
uniform vec3 uTrim;
uniform vec3 uPalm;
uniform vec4 uCloth;
float line(float d, float w) { return exp(-d * d / (w * w)); }
/** Pesponto: tracinhos de linha a um fio de distância da emenda. */
float stitch(float d, float along, float gap) {
  float dash = smoothstep(0.5, 0.38, abs(fract(along / 0.3) - 0.5) * 1.25);
  return smoothstep(0.045, 0.018, abs(d - gap)) * dash;
}
vec3 bumped(vec3 position, vec3 n, float h) {
  vec3 sx = dFdx(position), sy = dFdy(position);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

const COLOR = /* glsl */ `
#include <color_fragment>
vec3 objN = normalize(vObjN);
vec3 sides = facing(objN);
float arsenalOcclusion = vSurf.x;
vec4 cloth = triplanar(vObj * uCloth.z, sides, uCloth.x);
vec4 hide = triplanar(vObj / 3.4, sides, ${DETAIL_LAYERS.indexOf('leather')}.0);
vec4 rubber = triplanar(vObj / 2.2, sides, ${DETAIL_LAYERS.indexOf('stipple')}.0);
vec4 grunge = triplanar(vObj / 11.0 + 0.21, sides, 0.0);
// Rugas: ondas ao longo do dedo, tortas de leve, só onde a peça dobra.
float wave = sin(vSurf.y * 10.0 + sin(vObj.x * 1.9 + vObj.z * 1.3) * 1.5 + sin(vObj.y * 1.1 - vObj.x * 0.9) * 1.2 + grunge.w * 1.4);
float ruck = vSurf.z * (0.5 + 0.5 * wave);
float blur = fwidth(vZone.x) + 0.012;
float onPad = smoothstep(blur, -blur, vZone.x);
float onPalm = smoothstep(-blur, blur, vZone.y) * (1.0 - onPad);
float tight = fwidth(vZone.w) + 0.012;
float onStrap = smoothstep(tight, -tight, vZone.w);
float seams = max(max(line(vZone.y, 0.05), line(vZone.z, 0.05) * (1.0 - onPad)) * (1.0 - onStrap), line(vSurf.w, 0.05));
float thread = max(max(stitch(vZone.y, vSurf.y, 0.14), stitch(-vZone.y, vSurf.y, 0.14)), max(stitch(vZone.z, vSurf.y, 0.12) * (1.0 - onPad), stitch(vSurf.w, vSurf.y, 0.14)));
// Onde a contagem ao longo do dedo pula de um dedo para outro, a linha some em vez de chuviscar.
float footing = length(dFdx(vObj)) + length(dFdy(vObj)) + 1e-5;
float torn = smoothstep(1.7, 2.6, fwidth(vSurf.y) / footing);
// O mesmo vale onde a borda da palma dá um salto, na raiz do polegar.
float jump = smoothstep(1.05, 1.5, fwidth(vZone.y) / footing);
thread *= 1.0 - max(torn, jump);
seams *= 1.0 - jump;
thread = max(thread * (1.0 - onStrap), stitch(-vZone.w, vObj.x + vObj.z, 0.14));
// A borracha tem frisos; a tira de velcro é trama grossa.
float ribs = onPad * smoothstep(-0.12, -0.2, vZone.x) * (0.5 + 0.5 * sin(vSurf.y * 14.0));
vec3 fabric = diffuseColor.rgb * (0.72 + 0.5 * cloth.w);
vec3 tone = mix(fabric, uPalm * (0.72 + 0.5 * hide.w), onPalm);
tone = mix(tone, uPad * (0.8 + 0.35 * rubber.w), max(onPad, onStrap));
tone = mix(tone, uTrim, thread * 0.45);
tone *= 1.0 - 0.45 * seams - 0.22 * ruck * (1.0 - onPad);
tone *= (0.9 + 0.2 * grunge.w) * (1.0 - 0.45 * smoothstep(0.2, 0.9, arsenalOcclusion));
// Poeira clara no topo das dobras e nas bordas gastas.
tone += 0.0025 * smoothstep(0.55, 0.95, grunge.w) * (1.0 - arsenalOcclusion);
diffuseColor.rgb = tone;
`;
const ROUGHNESS = /* glsl */ `
float roughnessFactor = roughness;
roughnessFactor = mix(roughnessFactor, 0.74 - 0.14 * hide.w, onPalm);
roughnessFactor = mix(roughnessFactor, 0.6 + 0.12 * (1.0 - rubber.w), onPad);
roughnessFactor = clamp(roughnessFactor + (0.5 - cloth.w) * 0.1 * (1.0 - onPad), 0.2, 1.0);
`;
const NORMAL = /* glsl */ `
vec3 tilt = cloth.xyz * uCloth.y * (1.0 - onPalm) * (1.0 - onPad) + hide.xyz * 0.34 * onPalm + rubber.xyz * 0.3 * onPad + cloth.xyz * onStrap;
normal = normalize(normalMatrix * vPose * normalize(objN + tilt + grunge.xyz * 0.1));
// Alturas em centímetros: reforço saltado, emenda afundada, linha por cima, rugas.
float relief = 0.055 * smoothstep(0.07, -0.07, vZone.x) + 0.05 * smoothstep(0.05, -0.05, vZone.w) - 0.05 * seams + 0.022 * thread + 0.06 * ruck * (1.0 - onPad) + 0.02 * ribs;
normal = bumped(-vViewPosition, normal, relief * 0.01);
`;

export interface GloveLook { pad: number; trim: number; palm: number; layer: DetailLayer; relief: number; tile: number }

/** `color` é o tecido de fora; reforço, linha e palma são cores à parte. */
export class GloveMaterial extends THREE.MeshStandardMaterial {
  readonly pad = new THREE.Color();
  readonly trim = new THREE.Color();
  readonly palm = new THREE.Color();
  private readonly cloth = new THREE.Vector4();

  constructor(parameters: THREE.MeshStandardMaterialParameters = {}, look: GloveLook | null = null) {
    super(parameters);
    if (!look) return;
    this.pad.set(look.pad);
    this.trim.set(look.trim);
    this.palm.set(look.palm);
    this.cloth.set(DETAIL_LAYERS.indexOf(look.layer), look.relief, 1 / look.tile, 0);
  }

  override copy(source: this): this {
    super.copy(source);
    this.pad.copy(source.pad);
    this.trim.copy(source.trim);
    this.palm.copy(source.palm);
    this.cloth.copy(source.cloth);
    return this;
  }

  override customProgramCacheKey(): string {
    return 'arsenal-glove';
  }

  override onBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms): void {
    Object.assign(shader.uniforms, { uDetail: detailUniform(), uPad: { value: this.pad }, uTrim: { value: this.trim }, uPalm: { value: this.palm }, uCloth: { value: this.cloth } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_PARS}`).replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\n${PARS}`)
      .replace('#include <envmap_physical_pars_fragment>', SKYLIGHT)
      .replace('#include <lights_fragment_maps>', AMBIENT)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <aomap_fragment>', OCCLUSION);
  }
}

// ─── Manga ───────────────────────────────────────────────────────────────────

let sleeve: THREE.BufferGeometry | null = null;

/**
 * Manga direita, em metros, no espaço do antebraço: punho na origem, cotovelo em -Y, dorso em +Z.
 * As dobras são cristas tortas que se juntam perto do punho e na altura do cotovelo, como tecido empurrado para cima.
 */
export function sleeveMesh(): THREE.BufferGeometry {
  if (sleeve) return sleeve;
  const [around, rows] = [36, 46];
  const length = 44;
  /** Faixa do clube, logo depois da bainha: é o pedaço de manga que a tela sempre mostra. */
  const [bandFrom, bandTo] = [2.3, 4.1];
  const wrap = (a: number) => a * Math.PI * 2;
  const fold = (a: number, s: number): number => {
    const t = wrap(a);
    const warp = Math.sin(t * 2 + s * 0.21) * 1.5 + Math.sin(t + 1.3 - s * 0.13) * 2.1 + Math.sin(t * 3 - s * 0.4) * 0.5;
    const ridge = (freq: number, phase: number) => (1 - Math.abs(Math.sin((s + warp) * freq + phase))) ** 2;
    const bunch = 0.55 + 0.9 * Math.exp(-(((s - 6) / 5) ** 2)) + 0.8 * Math.exp(-(((s - 25) / 8) ** 2));
    return (ridge(0.52, Math.sin(t) * 1.2) * 0.42 + ridge(0.93, Math.cos(t * 2) * 0.8 + 1) * 0.18 + Math.sin(t * 2 + s * 0.3) * 0.16) * bunch;
  };
  // Perfil: bainha dobrada para dentro, boca justa e corpo que engrossa até o cotovelo.
  const at = (a: number, s: number): THREE.Vector3 => {
    const t = wrap(a);
    const inner = s < 0;
    const d = Math.max(0, s);
    const hem = 0.2 * THREE.MathUtils.smoothstep(d, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(d, 1.7, 2.1));
    const soft = THREE.MathUtils.smoothstep(d, 1.4, 4.5);
    const swell = 1 + 0.42 * THREE.MathUtils.smoothstep(d, 2, 26);
    const r = inner ? -0.28 : hem + fold(a, d) * soft;
    return new THREE.Vector3(Math.cos(t) * (3.55 * swell + r), -2.9 - d + (inner ? -1.2 * -s : 0), Math.sin(t) * (2.68 * swell + r) - 0.13);
  };
  const position: number[] = [];
  const normal: number[] = [];
  const zone: number[] = [];
  const surf: number[] = [];
  const index: number[] = [];
  const steps = Array.from({ length: rows + 1 }, (_, j) => (j === 0 ? -1 : j < 7 ? [0, 0.35, 0.8, 1.35, 1.85, 2.3][j - 1] : 2.8 + ((j - 7) / (rows - 7)) ** 1.25 * (length - 2.8)));
  for (const s of steps) {
    for (let i = 0; i <= around; i++) {
      const a = i / around;
      const p = at(a, s);
      const [du, dv] = [at(a + 0.004, s).sub(at(a - 0.004, s)), at(a, s + 0.06).sub(at(a, s - (s <= 0 ? 0 : 0.06)))];
      const n = du.cross(dv).normalize();
      if (n.x * Math.cos(wrap(a)) + n.z * Math.sin(wrap(a)) < 0) n.negate();
      const depth = s < 2 ? 0 : fold(a, s);
      position.push(p.x / 100, p.y / 100, p.z / 100);
      normal.push(n.x, n.y, n.z);
      // Costura da bainha e a que corre por baixo do braço.
      const under = (a - 0.75) * Math.PI * 2 * 3.4;
      zone.push(9, -9, THREE.MathUtils.clamp(s - 1.85, -9, 9), Math.max(bandFrom - s, s - bandTo));
      surf.push(THREE.MathUtils.clamp((s <= 0 ? 0.55 : 0.34) - depth * 0.75, 0, 0.8), Math.abs(under) < 0.7 && s > 2.2 ? s : a * 21.4, s > 2 ? 0.18 : 0.05, s < 1.8 ? 9 : under);
    }
  }
  const w = around + 1;
  for (let j = 0; j < steps.length - 1; j++) for (let i = 0; i < around; i++) {
    const [a, b] = [j * w + i, j * w + i + 1];
    index.push(a, b, a + w, b, b + w, a + w);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('zone', new THREE.Float32BufferAttribute(zone, 4));
  geometry.setAttribute('surf', new THREE.Float32BufferAttribute(surf, 4));
  geometry.setIndex(index);
  sleeve = mergeVertices(geometry, 1e-5);
  geometry.dispose();
  return sleeve;
}
