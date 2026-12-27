// Material PBR das armas e das luvas: MeshStandardMaterial com relevo triplanar em centímetros (não precisa de UV), quina gasta e oclusão por vértice.
// O atributo `surf` leva, por vértice: oclusão, desgaste da quina, número do acabamento e tom da peça. Malha sem ele sai neutra.
import * as THREE from 'three';
import { assetUrl } from '../../../assets.ts';
import { DETAIL_LAYERS, FINISH_NAMES, finishIndex, FINISHES } from './finishes.ts';
import type { DetailLayer, Finish } from './finishes.ts';
import { canLoadImages } from '../textures.ts';

const LAYER_SIZE = 512;

function arrayTexture(data: Uint8Array<ArrayBuffer>, size: number): THREE.DataArrayTexture {
  const texture = new THREE.DataArrayTexture(data, size, size, DETAIL_LAYERS.length);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Relevo plano e máscara no meio: o que vale em node e enquanto a imagem não chega. */
const flatDetail = () => arrayTexture(new Uint8Array(DETAIL_LAYERS.length * 4).fill(128), 1);

/** Um só para todas as armas: quando a imagem chega, troca aqui e vale em todo lugar. */
const DETAIL = { value: flatDetail() };
let loading: Promise<void> | null = null;

/** Baixa e abre as camadas uma vez por sessão. Nunca rejeita. */
export function loadArsenalTextures(): Promise<void> {
  if (!canLoadImages()) return Promise.resolve();
  loading ??= (async () => {
    const response = await fetch(assetUrl('textures/arsenal/detail.webp'));
    if (!response.ok) throw new Error(`detail.webp: ${response.status}`);
    const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = LAYER_SIZE;
    canvas.height = LAYER_SIZE * DETAIL_LAYERS.length;
    const brush = canvas.getContext('2d', { willReadFrequently: true });
    if (!brush || image.width !== canvas.width || image.height !== canvas.height) throw new Error('detail.webp fora do tamanho.');
    brush.drawImage(image, 0, 0);
    image.close();
    const old = DETAIL.value;
    DETAIL.value = arrayTexture(new Uint8Array(brush.getImageData(0, 0, canvas.width, canvas.height).data), LAYER_SIZE);
    old.dispose();
  })().catch(() => { loading = null; });
  return loading;
}

/** Solta a cópia da placa de vídeo. Quem ainda estiver em cena sobe de novo sozinho. */
export const releaseArsenalTextures = (): void => DETAIL.value.dispose();

const ROWS = 4;

/** Linhas da tabela: cor clara e metal; cor escura e rugosidade; camada, relevo, ladrilhos por cm e desgaste; cor gasta e rugosidade gasta. */
function finishRows(finish: Finish): number[] {
  const { light, dark, metal, rough, layer, relief, tile, worn = light, wear = 0, wornMetal = metal, wornRough = rough } = finish;
  const rgb = (hex: number) => new THREE.Color(hex).toArray();
  // O metal da quina viaja no sinal da rugosidade: gasto é metal ou não é.
  return [...rgb(light), metal, ...rgb(dark), rough, DETAIL_LAYERS.indexOf(layer), relief, 1 / tile, wear, ...rgb(worn), wornMetal > 0.5 ? wornRough : -wornRough];
}

function finishTable(): THREE.DataTexture {
  const n = FINISH_NAMES.length;
  const data = new Float32Array(n * ROWS * 4);
  FINISH_NAMES.forEach((name, i) => finishRows(FINISHES[name]).forEach((v, k) => { data[(i + Math.floor(k / 4) * n) * 4 + (k % 4)] = v; }));
  const texture = new THREE.DataTexture(data, n, ROWS, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

const TABLE = { value: finishTable() };

export const VERTEX_PARS = /* glsl */ `
attribute vec4 surf;
varying vec4 vSurf;
varying vec3 vObj;
varying vec3 vObjN;
`;
export const VERTEX_MAIN = /* glsl */ `
vSurf = surf;
vObj = position * 100.0;
vObjN = normal;
`;

export const FRAGMENT_PARS = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uDetail;
uniform mat3 normalMatrix;
varying vec4 vSurf;
varying vec3 vObj;
varying vec3 vObjN;
/** Relevo (xyz, no espaço da peça) e máscara (w) de uma camada, projetados pelos três lados. */
vec4 triplanar(vec3 p, vec3 w, float layer) {
  vec3 x = texture(uDetail, vec3(p.zy, layer)).xyz;
  vec3 y = texture(uDetail, vec3(p.zx, layer)).xyz;
  vec3 z = texture(uDetail, vec3(p.xy, layer)).xyz;
  vec3 tilt = w.x * vec3(0.0, x.y - 0.5, x.x - 0.5) + w.y * vec3(y.y - 0.5, 0.0, y.x - 0.5) + w.z * vec3(z.xy - 0.5, 0.0);
  return vec4(tilt * 2.0, dot(w, vec3(x.z, y.z, z.z)));
}
/** Curvatura da malha neste ponto, em 1/cm: alta no bisel, baixa no tubo, zero na chapa. */
float bend() {
  vec3 px = dFdx(vObj), py = dFdy(vObj), nx = dFdx(vObjN), ny = dFdy(vObjN);
  float a = dot(px, px), b = dot(px, py), c = dot(py, py);
  return (c * dot(px, nx) - b * (dot(px, ny) + dot(py, nx)) + a * dot(py, ny)) / max(a * c - b * b, 1e-14);
}
vec3 facing(vec3 n) { vec3 w = pow(abs(n), vec3(5.0)); return w / (w.x + w.y + w.z); }
`;

/** Oclusão: fecha o céu por inteiro e um pouco do sol, porque a sombra de contato também tapa luz direta. */
export const OCCLUSION = /* glsl */ `
float ambientOcclusion = 1.0 - arsenalOcclusion;
reflectedLight.indirectDiffuse *= ambientOcclusion;
reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.45);
reflectedLight.directSpecular *= mix(1.0, ambientOcclusion, 0.7);
#if defined( USE_ENVMAP ) && defined( STANDARD )
  reflectedLight.indirectSpecular *= computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), ambientOcclusion, material.roughness);
#endif
`;

/**
 * Reflexo do céu com chão embaixo do horizonte: na maioria dos mapas a foto ali é um espelho azul do céu, e o metal preto e a luva viravam azul por igual.
 * O azul de cima também cede um pouco, como no balanço de branco de uma câmera.
 */
export const SKYLIGHT = /* glsl */ `
vec3 grounded(vec3 c, float y, float spread) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 earth = mix(l * vec3(1.12, 0.98, 0.78), c, 0.25) * 0.62;
  vec3 wall = mix(l * vec3(1.07, 0.99, 0.87), c, 0.22);
  vec3 above = mix(wall, mix(vec3(l), c, 0.16), smoothstep(0.1 - 0.3 * spread, 0.65 + 0.35 * spread, y));
  return mix(earth, above, smoothstep(-0.08 - 0.5 * spread, 0.08 + 0.5 * spread, y));
}
${THREE.ShaderChunk.envmap_physical_pars_fragment
    .replace('return PI * envMapColor.rgb', 'return PI * grounded(envMapColor.rgb, worldNormal.y, 1.0)')
    .replace('return envMapColor.rgb', 'return grounded(envMapColor.rgb, reflectVec.y, roughness)')}`;
/** O mesmo para a luz do céu que chega sem reflexo. */
export const AMBIENT = /* glsl */ `
#if defined( RE_IndirectDiffuse )
  irradiance = mix(dot(irradiance, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.05, 0.99, 0.9), irradiance, 0.25);
#endif
#include <lights_fragment_maps>
`;

const GUN_COLOR = /* glsl */ `
#include <color_fragment>
vec3 objN = normalize(vObjN);
vec3 sides = facing(objN);
int finishId = int(vSurf.z * 255.0 + 0.5);
vec4 lightRow = texelFetch(uFinish, ivec2(finishId, 0), 0);
vec4 darkRow = texelFetch(uFinish, ivec2(finishId, 1), 0);
vec4 detailRow = texelFetch(uFinish, ivec2(finishId, 2), 0);
vec4 wornRow = texelFetch(uFinish, ivec2(finishId, 3), 0);
vec4 fine = triplanar(vObj * detailRow.z, sides, detailRow.x);
vec4 grunge = triplanar(vObj / 13.0 + 0.37, sides, 0.0);
float arsenalOcclusion = vSurf.x;
// A quina começa a gastar onde a máscara deixa: nunca vira um contorno por igual.
float scratch = smoothstep(0.3, 0.75, length(grunge.xyz)) * step(0.02, detailRow.w);
float edge = vSurf.y * smoothstep(1.2, 5.0, bend());
float wear = smoothstep(0.28, 0.6, edge * detailRow.w + (grunge.w - 0.5) * 0.8 * step(0.02, edge));
wear = max(wear * (1.0 - arsenalOcclusion * 0.7), scratch * smoothstep(0.52, 0.8, grunge.w) * 0.1 * detailRow.w);
float smudge = grunge.w - 0.5;
vec3 paint = mix(darkRow.rgb, lightRow.rgb, fine.w) * (0.84 + 0.32 * vSurf.w) * (1.0 + smudge * 0.12);
// Pó e óleo juntam no canto.
float grime = smoothstep(0.25, 0.95, arsenalOcclusion);
paint *= 1.0 - 0.4 * grime;
diffuseColor.rgb *= mix(paint, wornRow.rgb * (0.8 + 0.4 * fine.w), wear) * mix(1.0, uMetal, lightRow.w);
`;

const GUN_ROUGHNESS = /* glsl */ `
float roughnessFactor = roughness * mix(darkRow.w + (0.5 - fine.w) * 0.14 - smudge * 0.1 + grime * 0.12, abs(wornRow.w) + (0.5 - fine.w) * 0.1, wear);
roughnessFactor = clamp(roughnessFactor, 0.045, 1.0);
`;
const GUN_METALNESS = /* glsl */ `
float metalnessFactor = metalness * mix(lightRow.w, step(0.0, wornRow.w), wear);
`;
const GUN_NORMAL = /* glsl */ `
normal = normalize(normalMatrix * normalize(objN + fine.xyz * detailRow.y * (1.0 - wear * 0.5) + grunge.xyz * 0.05 * step(0.02, detailRow.w)));
`;

/** Peça única de cor própria (lâmina e cabo da faca, vidro): a mesma conta, com a cor, o metal e a rugosidade do material. */
const SOLO_COLOR = /* glsl */ `
#include <color_fragment>
vec3 objN = normalize(vObjN);
vec3 sides = facing(objN);
vec4 fine = triplanar(vObj * uSolo.z, sides, uSolo.x);
vec4 grunge = triplanar(vObj / 13.0 + 0.37, sides, 0.0);
float arsenalOcclusion = vSurf.x;
float smudge = grunge.w - 0.5;
float edge = vSurf.y * smoothstep(1.6, 6.5, bend());
float wear = smoothstep(0.42, 0.7, edge * uSolo.w + smudge * 0.7 * step(0.02, edge)) * (1.0 - arsenalOcclusion);
// O desbaste da lâmina é aço polido por baixo da pintura do corpo.
float ground = 1.0 - step(0.5, abs(vSurf.z * 255.0 - ${finishIndex('chrome')}.0));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.435, 0.45), ground * 0.72);
diffuseColor.rgb *= (0.78 + 0.36 * fine.w) * (1.0 + smudge * 0.12) * (1.0 - 0.35 * smoothstep(0.25, 0.95, arsenalOcclusion));
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.06, wear);
`;
const SOLO_ROUGHNESS = /* glsl */ `
float roughnessFactor = clamp(roughness + (0.5 - fine.w) * 0.12 - smudge * 0.12 - wear * 0.1 - ground * 0.12, 0.04, 1.0);
`;
const SOLO_NORMAL = /* glsl */ `
normal = normalize(normalMatrix * normalize(objN + fine.xyz * uSolo.y + grunge.xyz * 0.05));
`;

interface Solo { layer: DetailLayer; relief: number; tile: number; wear: number }

/** Paleta inteira quando `solo` é null; senão, uma peça de cor própria. */
export class ArsenalMaterial extends THREE.MeshStandardMaterial {
  solo: Solo | null = null;
  /** Quanto do brilho do metal fica na paleta. */
  readonly metal = { value: 1 };
  private readonly soloRow = { value: new THREE.Vector4() };

  constructor(parameters: THREE.MeshStandardMaterialParameters = {}, solo: Solo | null = null) {
    super(parameters);
    this.setSolo(solo);
  }

  private setSolo(solo: Solo | null): void {
    this.solo = solo;
    if (solo) this.soloRow.value.set(DETAIL_LAYERS.indexOf(solo.layer), solo.relief, 1 / solo.tile, solo.wear);
  }

  override copy(source: this): this {
    super.copy(source);
    this.setSolo(source.solo);
    return this;
  }

  override customProgramCacheKey(): string {
    return this.solo ? 'arsenal-solo' : 'arsenal-gun';
  }

  override onBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms): void {
    const { solo } = this;
    shader.uniforms.uDetail = DETAIL;
    if (solo) shader.uniforms.uSolo = this.soloRow;
    else Object.assign(shader.uniforms, { uFinish: TABLE, uMetal: this.metal });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\n${solo ? 'uniform vec4 uSolo;' : 'uniform highp sampler2D uFinish;\nuniform float uMetal;'}`)
      .replace('#include <envmap_physical_pars_fragment>', SKYLIGHT)
      .replace('#include <lights_fragment_maps>', AMBIENT)
      .replace('#include <color_fragment>', solo ? SOLO_COLOR : GUN_COLOR)
      .replace('#include <roughnessmap_fragment>', solo ? SOLO_ROUGHNESS : GUN_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', solo ? SOLO_NORMAL : GUN_NORMAL)
      .replace('#include <aomap_fragment>', OCCLUSION);
    if (!solo) shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', GUN_METALNESS);
  }
}

export const detailUniform = (): { value: THREE.DataArrayTexture } => DETAIL;
