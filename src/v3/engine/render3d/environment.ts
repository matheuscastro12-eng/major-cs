// Cenário: materiais do mapa, luz, céu, terreno estendido, horizonte e luzes da arena.
// Nada aqui precisa de WebGL para ser criado, então os testes rodam em node.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapId, MapMeta } from '../../types.ts';
import { DEFAULT_SKY, MAP_SUN_DIRECTION, MAP_THEMES } from './mapThemes.ts';
import type { MapTheme, PbrKind } from './mapThemes.ts';
import { prepareMapVisual } from './mapVisual.ts';
import type { MapBake, MapLightData, MapNavData } from './navPaths.ts';
import { createPatternTexture, createSurfaceTextures, loadPbrTextures, loadSkyPhoto, PBR_INFO, seeded, tileNoise, tryCanvas } from './textures.ts';
import type { PbrTextures, Rand, SurfaceTextures } from './textures.ts';

/** AABBs sólidas do mapa, tiradas da mesma malha que esta cena desenha. */
export { getMapSolidBoxes } from './solids.ts';

export type Quality = 'low' | 'high';

// ─── Luz pré-calculada ───────────────────────────────────────────────────────

export interface LightUniforms {
  uLightTex: { value: THREE.Data3DTexture };
  uLightMin: { value: THREE.Vector3 };
  uLightSize: { value: THREE.Vector3 };
  /** Luz de dentro, onde o céu não alcança. */
  uLamp: { value: THREE.Color };
  uBounce: { value: THREE.Color };
}

export function createLightUniforms(light: MapLightData | null, theme: MapTheme): LightUniforms {
  const [x, y, z] = light?.size ?? [1, 1, 1];
  const texture = new THREE.Data3DTexture(light?.voxels ?? new Uint8Array([215, 70]), x, y, z);
  texture.format = THREE.RGFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return {
    uLightTex: { value: texture },
    uLightMin: { value: new THREE.Vector3(...(light?.min ?? [-500, -500, -500])) },
    uLightSize: {
      value: light
        ? new THREE.Vector3(light.size[0] * light.cell[0], light.size[1] * light.cell[1], light.size[2] * light.cell[2])
        : new THREE.Vector3(1000, 1000, 1000),
    },
    uLamp: { value: new THREE.Color(theme.lamp.color).multiplyScalar(theme.lamp.intensity) },
    uBounce: { value: new THREE.Color(theme.sun.color).multiply(new THREE.Color(theme.wall.color)).multiplyScalar(theme.ambient.bounce * 3.2) },
  };
}

interface SurfaceUniforms {
  uWallDetail: { value: THREE.Texture };
  uWallNormal: { value: THREE.Texture };
  uGroundDetail: { value: THREE.Texture };
  uGroundNormal: { value: THREE.Texture };
  uWallColor: { value: THREE.Color };
  uWallAccent: { value: THREE.Color };
  uGroundColor: { value: THREE.Color };
  uTile: { value: THREE.Vector2 };
  uRadar: { value: THREE.Texture | null };
  uRadarMix: { value: number };
  /** 0..1: quanto da parede é reboco por cima da alvenaria. 0 = só alvenaria. */
  uPlaster: { value: number };
  uPlasterColor: { value: THREE.Color };
  /** 0 = textura procedural; 1 = fotos PBR. Muda por uniforme, sem recompilar. */
  uPbr: { value: number };
  /** Quanto da pintura procedural (segunda cor) continua sobre a foto. */
  uPaint: { value: number };
  /** 0 = foto da alvenaria como é; 1 = só o relevo dela, na cor do tema. */
  uWallCalm: { value: number };
  uWallDiff: { value: THREE.Texture };
  uWallRough: { value: THREE.Texture };
  uWallAo: { value: THREE.Texture };
  /** 1 quando a foto da alvenaria traz ao.webp; 0 usa os vãos escuros da própria foto. */
  uWallAoMix: { value: number };
  uPlasterDiff: { value: THREE.Texture };
  uPlasterNormal: { value: THREE.Texture };
  uGroundDiff: { value: THREE.Texture };
  uGroundRough: { value: THREE.Texture };
  /** Cor média da foto em rgb e rugosidade média em a: dividir por ela deixa a cor com o tema do mapa. */
  uWallMean: { value: THREE.Vector4 };
  uPlasterMean: { value: THREE.Vector4 };
  uGroundMean: { value: THREE.Vector4 };
  /** Lado do ladrilho das fotos, em unidades da cena: parede, massa, piso. */
  uPbrTile: { value: THREE.Vector3 };
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNorm;
`;
const VERTEX_BODY = /* glsl */ `
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal);
`;
const LIGHT_HEAD = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNorm;
uniform highp sampler3D uLightTex;
uniform vec3 uLightMin;
uniform vec3 uLightSize;
uniform vec3 uBounce;
uniform vec3 uLamp;
`;
const LIGHT_BODY = /* glsl */ `
{
  vec3 lightN = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 cell = (vWPos + lightN * 0.7 - uLightMin) / uLightSize;
  vec2 baked = any(lessThan(cell, vec3(0.0))) || any(greaterThan(cell, vec3(1.0))) ? vec2(1.0, 0.25) : texture(uLightTex, cell).rg;
  float skyLight = mix(0.09, 1.0, smoothstep(0.0, 0.95, baked.r));
  // Onde o céu não chega, a luz do lugar: vem de cima, desenha o relevo e deixa ler o jogador no fundo do corredor.
  vec3 lampN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float lamp = (1.0 - smoothstep(0.05, 0.75, baked.r)) * (0.62 + 0.3 * lampN.y + 0.14 * lampN.x - 0.08 * lampN.z);
  reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * skyLight + (uBounce * baked.g + uLamp * lamp) * diffuseColor.rgb * RECIPROCAL_PI;
  reflectedLight.indirectSpecular *= skyLight;
}
`;
const SURFACE_HEAD = /* glsl */ `
uniform sampler2D uWallDetail;
uniform sampler2D uWallNormal;
uniform sampler2D uGroundDetail;
uniform sampler2D uGroundNormal;
uniform vec3 uWallColor;
uniform vec3 uWallAccent;
uniform vec3 uGroundColor;
uniform vec2 uTile;
uniform sampler2D uRadar;
uniform float uRadarMix;
uniform float uPlaster;
uniform vec3 uPlasterColor;
uniform float uPbr;
uniform float uPaint;
uniform float uWallCalm;
uniform sampler2D uWallDiff;
uniform sampler2D uWallRough;
uniform sampler2D uWallAo;
uniform float uWallAoMix;
uniform sampler2D uPlasterDiff;
uniform sampler2D uPlasterNormal;
uniform sampler2D uGroundDiff;
uniform sampler2D uGroundRough;
uniform vec4 uWallMean;
uniform vec4 uPlasterMean;
uniform vec4 uGroundMean;
uniform vec3 uPbrTile;
vec3 surfaceNormal;
float surfaceRough;
float surfaceAo;
float hash31(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
// Foto dividida pela própria média: fica o desenho e parte da cor dela, e o tema do mapa manda no tom.
// Gradiente explícito: a leitura acontece dentro de um desvio, onde a derivada automática não vale.
vec3 photo(sampler2D map, vec2 uv, vec2 dx, vec2 dy, vec3 mean) {
  // Segunda leitura em outra escala e girada: quebra a repetição em parede grande e piso aberto.
  const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  vec3 near = textureGrad(map, uv, dx, dy).rgb / mean;
  vec3 far = textureGrad(map, turn * uv * 0.31, turn * dx * 0.31, turn * dy * 0.31).rgb / mean;
  vec3 c = min(near * mix(vec3(1.0), far, 0.35), vec3(2.2));
  return mix(vec3(dot(c, vec3(0.333))), c, 0.4);
}
// Ruído no espaço do mundo: contínuo de uma face para a outra, então o reboco não quebra nas quinas dos triângulos.
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;
// Parede e piso usam a própria posição no mundo como UV: a malha de colisão não traz UV de textura.
const SURFACE_BODY = /* glsl */ `
{
  vec3 n = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  float isFloor = step(0.68, n.y);
  vec3 t = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-5, 0.0, 0.0));
  float isCeiling = step(n.y, -0.68);
  vec2 wallUv = mix(vec2(dot(vWPos, t), vWPos.y), vWPos.xz, isCeiling) / uTile.x;
  vec2 floorUv = vWPos.xz / uTile.y;
  vec2 wallPhotoUv = wallUv * uTile.x / uPbrTile.x;
  vec2 plasterPhotoUv = wallUv * uTile.x / uPbrTile.y;
  vec2 groundPhotoUv = vWPos.xz / uPbrTile.z;
  vec4 wall = texture2D(uWallDetail, wallUv);
  vec4 ground = texture2D(uGroundDetail, floorUv);
  float macro = texture2D(uGroundDetail, vWPos.xz * 0.017 + vWPos.y * 0.01).r;
  float fine = mix(texture2D(uWallDetail, wallUv * 5.3).r, texture2D(uGroundDetail, floorUv * 4.7).r, isFloor);
  // Cada fachada ganha um tom próprio, sem costura dentro do mesmo plano.
  float facade = hash31(floor(n * 4.0 + 0.5) + floor(dot(vWPos, n) * 0.4));
  float accent = mix(wall.g, wall.g * uPaint, uPbr);
  vec3 wallColor = mix(uWallColor, uWallAccent, clamp(accent + (facade - 0.6) * 0.45, 0.0, 1.0)) * (0.84 + facade * 0.3);
  vec3 wallPhoto = vec3(1.0);
  vec3 plasterPhoto = vec3(1.0);
  vec3 groundPhoto = vec3(1.0);
  vec2 wallDx = dFdx(wallPhotoUv), wallDy = dFdy(wallPhotoUv);
  vec2 plasterDx = dFdx(plasterPhotoUv), plasterDy = dFdy(plasterPhotoUv);
  vec2 groundDx = dFdx(groundPhotoUv), groundDy = dFdy(groundPhotoUv);
  // Cada pixel lê só as fotos da camada que ele mostra: piso não lê parede, reboco inteiro não lê alvenaria.
  bool onWall = isFloor < 0.5;
  if (uPbr > 0.0) {
    if (onWall) {
      wallPhoto = photo(uWallDiff, wallPhotoUv, wallDx, wallDy, uWallMean.rgb);
      wallPhoto = mix(wallPhoto, vec3(mix(1.0, dot(wallPhoto, vec3(0.333)), 0.45)), uWallCalm);
    } else groundPhoto = photo(uGroundDiff, groundPhotoUv, groundDx, groundDy, uGroundMean.rgb);
  }
  float wallLight = mix(wall.r, 0.46, uPbr);
  float wallHeight = mix(wall.a, 0.25 + wallPhoto.g * 0.3, uPbr);
  // Reboco descascado: onde o ruído do mundo passa do limite, a alvenaria some sob a massa.
  float plaster = 0.0;
  if (uPlaster > 0.0 && onWall) {
    float n3 = vnoise(vWPos * 0.3) * 0.56 + vnoise(vWPos * 0.95 + 7.0) * 0.3 + vnoise(vWPos * 3.1 + 3.0) * 0.14;
    float edge = n3 + (wallHeight - 0.5) * 0.16;
    plaster = smoothstep(1.0 - uPlaster - 0.03, 1.0 - uPlaster + 0.03, edge) * (1.0 - isFloor);
    // Borda escura onde a massa quebra.
    wallLight *= 1.0 - 0.18 * (smoothstep(1.0 - uPlaster - 0.05, 1.0 - uPlaster - 0.02, edge) - plaster) * (1.0 - isFloor);
  }
  if (uPbr > 0.0 && plaster > 0.0) plasterPhoto = photo(uPlasterDiff, plasterPhotoUv, plasterDx, plasterDy, uPlasterMean.rgb);
  wallColor = mix(wallColor, uPlasterColor * (0.86 + facade * 0.24), plaster);
  wallLight = mix(wallLight, 0.47 + (texture2D(uWallDetail, wallUv * 2.7 + 0.31).a - 0.5) * 0.08, plaster);
  vec3 groundColor = mix(uGroundColor, uGroundColor * vec3(0.72, 0.78, 0.7), ground.g);
  vec4 detail = mix(vec4(wallLight, wall.g, mix(wall.b, 0.95, plaster), wall.a), ground, isFloor);
  detail.r = mix(detail.r, mix(detail.r, 0.47, isFloor), uPbr);
  vec3 base = mix(wallColor * mix(wallPhoto, plasterPhoto, plaster), groundColor * groundPhoto, isFloor) * detail.r * 2.0;
  base *= mix(0.82, 1.18, macro) * mix(0.86, 1.14, fine);
  if (uRadarMix > 0.0) {
    vec4 radar = texture2D(uRadar, vec2(vWPos.x * 0.01 + 0.5, 0.5 - vWPos.z * 0.01));
    base = mix(base, base * 0.55 + radar.rgb * 0.5, uRadarMix * isFloor * radar.a);
  }
  diffuseColor.rgb *= base;
  surfaceRough = detail.b;
  vec3 wn = vec3(0.0, 0.0, 1.0);
  vec3 gn = wn;
  vec2 pbrRough = vec2(uWallMean.a, uGroundMean.a);
  vec2 detailDx = mix(dFdx(wallUv), wallDx, uPbr), detailDy = mix(dFdy(wallUv), wallDy, uPbr);
  vec2 floorDx = mix(dFdx(floorUv), groundDx, uPbr), floorDy = mix(dFdy(floorUv), groundDy, uPbr);
  if (onWall) {
    wn = textureGrad(uWallNormal, mix(wallUv, wallPhotoUv, uPbr), detailDx, detailDy).xyz * 2.0 - 1.0;
    if (plaster > 0.0) {
      vec3 pn = mix(vec3(wn.xy * 0.15, 1.0), textureGrad(uPlasterNormal, plasterPhotoUv, plasterDx, plasterDy).xyz * 2.0 - 1.0, uPbr);
      wn = mix(wn, pn, plaster);
    }
    if (uPbr > 0.0 && plaster < 1.0) pbrRough.x = textureGrad(uWallRough, wallPhotoUv, wallDx, wallDy).g;
  } else {
    gn = textureGrad(uGroundNormal, mix(floorUv, groundPhotoUv, uPbr), floorDx, floorDy).xyz * 2.0 - 1.0;
    if (uPbr > 0.0) pbrRough.y = textureGrad(uGroundRough, groundPhotoUv, groundDx, groundDy).g;
  }
  if (uPbr > 0.0) {
    // Pedra e reboco ficam entre 0,72 e 0,94: a foto só dá a variação em volta disso.
    float wr = 0.86 + (pbrRough.x - uWallMean.a) * 0.6;
    float gr = 0.88 + (pbrRough.y - uGroundMean.a) * 0.6;
    surfaceRough = mix(surfaceRough, clamp(mix(mix(wr, 0.9, plaster), gr, isFloor), 0.72, 0.95), uPbr);
  }
  // Vão entre as pedras: da foto de oclusão, quando existe, ou do que é escuro na foto de cor.
  vec3 cavityPhoto = mix(mix(wallPhoto, plasterPhoto, plaster), groundPhoto, isFloor);
  float cavity = mix(0.74, 1.0, smoothstep(0.25, 0.7, dot(cavityPhoto, vec3(0.333))));
  float aoMix = uWallAoMix * (1.0 - plaster) * (1.0 - isFloor);
  float wallAo = aoMix > 0.0 ? mix(cavity, textureGrad(uWallAo, wallPhotoUv, wallDx, wallDy).r, aoMix) : cavity;
  surfaceAo = mix(1.0, wallAo, uPbr * 0.85);
  vec3 up = mix(vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, 1.0), isCeiling);
  vec3 side = mix(t, vec3(1.0, 0.0, 0.0), isCeiling);
  surfaceNormal = mix(side * wn.x + up * wn.y + n * wn.z, vec3(gn.x, 0.0, gn.y) + n * gn.z, isFloor);
}
`;

/**
 * Canto e pé de parede: a grade de luz perto da superfície enxerga menos céu que um passo adiante dela.
 * Essa diferença é a sombra de contato, e é onde a sujeira se junta.
 */
const CONTACT_BODY = /* glsl */ `
{
  vec3 lightN = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  float closeSky = texture(uLightTex, (vWPos + lightN * 0.35 - uLightMin) / uLightSize).r;
  float openSky = texture(uLightTex, (vWPos + lightN * 2.0 - uLightMin) / uLightSize).r;
  float corner = smoothstep(0.03, 0.42, openSky - closeSky);
  float grime = corner * (0.7 + 0.3 * vnoise(vWPos * 1.7));
  reflectedLight.indirectDiffuse *= surfaceAo * (1.0 - 0.42 * grime);
  reflectedLight.directDiffuse *= mix(1.0, surfaceAo, 0.45) * (1.0 - 0.2 * grime);
  reflectedLight.indirectSpecular *= surfaceAo * (1.0 - 0.5 * grime);
}
`;

/** Liga um MeshStandardMaterial à luz pré-calculada e, se houver `surface`, às texturas procedurais. */
export function patchMaterial<T extends THREE.MeshStandardMaterial>(material: T, light: LightUniforms, surface?: SurfaceUniforms): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, surface ?? {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_BODY}`);
    let fragment = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LIGHT_HEAD}${surface ? SURFACE_HEAD : ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${LIGHT_BODY}${surface ? CONTACT_BODY : ''}`);
    if (surface) {
      fragment = fragment
        .replace('#include <map_fragment>', SURFACE_BODY)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surfaceRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(surfaceNormal, 0.0)).xyz);');
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => (surface ? 'rtm-surface' : 'rtm-light');
  return material;
}

// ─── Mapa ────────────────────────────────────────────────────────────────────

/** Triângulos soltos com normal própria: a malha vem com vértices fundidos, e a normal média borraria as quinas. */
export function flatGeometry(position: Float32Array, index: Uint32Array): THREE.BufferGeometry {
  const out = new Float32Array(index.length * 3);
  const normal = new Int8Array(index.length * 4);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const [ax, ay, az] = [position[a], position[a + 1], position[a + 2]];
    const [ux, uy, uz] = [position[b] - ax, position[b + 1] - ay, position[b + 2] - az];
    const [vx, vy, vz] = [position[c] - ax, position[c + 1] - ay, position[c + 2] - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(nx, ny, nz) || 1;
    [a, b, c].forEach((v, k) => {
      const o = (i + k) * 3;
      out[o] = position[v];
      out[o + 1] = position[v + 1];
      out[o + 2] = position[v + 2];
      const q = (i + k) * 4;
      normal[q] = (nx / l) * 127;
      normal[q + 1] = (ny / l) * 127;
      normal[q + 2] = (nz / l) * 127;
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  return geometry;
}

export function parseMapMesh(buffer: ArrayBuffer): THREE.BufferGeometry {
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  return flatGeometry(new Float32Array(buffer, 8, nv * 3), new Uint32Array(buffer, 8 + nv * 20, nt * 3));
}

// ─── Construção de volumes simples ───────────────────────────────────────────

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).toNonIndexed();

class Builder {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly tint = new THREE.Color();

  /** Consome a geometria: aplica posição, giro e cor por vértice. */
  add(source: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number, yaw = 0, shade = 1): void {
    let geometry = source;
    if (source.index) {
      geometry = source.toNonIndexed();
      source.dispose();
    }
    geometry.deleteAttribute('uv');
    geometry.applyMatrix4(this.matrix.compose(new THREE.Vector3(x, y, z), this.turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
    geometry.computeVertexNormals();
    this.tint.set(color).multiplyScalar(shade);
    const n = geometry.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([this.tint.r, this.tint.g, this.tint.b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(geometry);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts.length = 0;
    return merged;
  }
}

function gable(w: number, h: number, d: number): THREE.BufferGeometry {
  const [x, z] = [w / 2, d / 2];
  const v = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [0, h, -z], [0, h, z]];
  const f = [[0, 4, 1], [3, 2, 5], [0, 3, 5], [0, 5, 4], [1, 4, 5], [1, 5, 2]];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(f.flat().flatMap((i) => v[i])), 3));
  return geometry;
}

function palm(b: Builder, x: number, y: number, z: number, size: number, leaf: number, rand: Rand): void {
  const h = size * (0.9 + rand() * 0.5);
  b.add(new THREE.CylinderGeometry(size * 0.035, size * 0.06, h, 5), 0x7d6242, x, y + h / 2, z, rand() * 6);
  for (let i = 0; i < 8; i++) {
    const geometry = new THREE.BufferGeometry();
    const l = size * (0.42 + rand() * 0.14);
    const w = size * 0.07;
    // Folha em dois trechos que caem na ponta.
    const p = [[0, 0, -w * 0.3], [0, 0, w * 0.3], [l * 0.55, l * 0.16, -w], [l * 0.55, l * 0.16, w], [l, -l * 0.3, 0]];
    const f = [[0, 1, 2], [1, 3, 2], [2, 3, 4]];
    geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(f.flat().flatMap((k) => p[k])), 3));
    b.add(geometry, leaf, x, y + h, z, (i / 8) * Math.PI * 2 + rand() * 0.4, 0.75 + rand() * 0.4);
  }
}

function tree(b: Builder, x: number, y: number, z: number, size: number, leaf: number, rand: Rand): void {
  b.add(new THREE.CylinderGeometry(size * 0.05, size * 0.09, size * 0.8, 5), 0x4f4232, x, y + size * 0.4, z);
  for (let i = 0; i < 3; i++) {
    const r = size * (0.3 + rand() * 0.2);
    const blob = new THREE.IcosahedronGeometry(r, 1);
    const p = blob.getAttribute('position');
    // O ruído depende da direção do vértice, para os triângulos vizinhos continuarem colados.
    for (let k = 0; k < p.count; k++) {
      const s = 0.84 + 0.3 * (Math.abs(Math.sin(p.getX(k) * 9.1 + p.getY(k) * 7.3 + p.getZ(k) * 5.7 + i)));
      p.setXYZ(k, p.getX(k) * s, p.getY(k) * s * 0.8, p.getZ(k) * s);
    }
    b.add(blob, leaf, x + (rand() - 0.5) * size * 0.5, y + size * (0.75 + rand() * 0.35), z + (rand() - 0.5) * size * 0.5, rand() * 6, 0.62 + rand() * 0.6);
  }
}

function conifer(b: Builder, x: number, y: number, z: number, size: number, leaf: number, rand: Rand, thin = 1): void {
  b.add(new THREE.ConeGeometry(size * 0.2 * thin, size, 7), leaf, x, y + size * 0.55, z, rand() * 6, 0.65 + rand() * 0.45);
  if (thin === 1) b.add(new THREE.ConeGeometry(size * 0.28, size * 0.55, 7), leaf, x, y + size * 0.36, z, rand() * 6, 0.6 + rand() * 0.4);
}

function house(b: Builder, x: number, y: number, z: number, yaw: number, w: number, h: number, d: number, color: number, rand: Rand): void {
  const shade = 0.8 + rand() * 0.35;
  b.add(box(w, h + 4, d), color, x, y + h / 2 - 2, z, yaw, shade);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const place = (lx: number, ly: number, lz: number, g: THREE.BufferGeometry, c: number, s = 1) => b.add(g, c, x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos, yaw, s);
  const floors = Math.max(1, Math.floor(h / 2.6));
  const cols = Math.max(1, Math.floor(w / 2.2));
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < cols; c++) {
      if (rand() < 0.25) continue;
      const lx = ((c + 0.5) / cols - 0.5) * w * 0.9;
      const ly = 1.5 + f * 2.5;
      for (const s of [-1, 1]) place(lx, ly, s * (d / 2 + 0.02), box(0.7, 1.1, 0.06), 0x2a2723, 0.8 + rand() * 0.5);
    }
  }
}

/** Altura do terreno no ponto. Dentro do mapa fica sob o piso; fora, sobe em relevo. */
export type HeightAt = (x: number, z: number) => number;

export function createTerrainHeight(meta: MapMeta, light: MapLightData | null, relief: number, seed: number): HeightAt {
  const noise = tileNoise(seed);
  const [minX, minY, minZ] = meta.bounds.min;
  const [maxX, , maxZ] = meta.bounds.max;
  const n = light?.terrainN ?? 0;
  // O mínimo da vizinhança garante que o terreno nunca fure um piso do mapa.
  const low = new Float32Array(n * n);
  if (light) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        let m = Infinity;
        for (let b = -2; b <= 2; b++) {
          for (let a = -2; a <= 2; a++) {
            m = Math.min(m, light.terrain[Math.min(n - 1, Math.max(0, i + a)) + n * Math.min(n - 1, Math.max(0, j + b))]);
          }
        }
        low[i + n * j] = m;
      }
    }
  }
  const inside: HeightAt = (x, z) => {
    if (!light) return minY - 0.4;
    const u = THREE.MathUtils.clamp(((x - light.min[0]) / (light.size[0] * light.cell[0])) * n - 0.5, 0, n - 1.001);
    const v = THREE.MathUtils.clamp(((z - light.min[2]) / (light.size[2] * light.cell[2])) * n - 0.5, 0, n - 1.001);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const row = (k: number) => THREE.MathUtils.lerp(low[i + n * k], low[i + 1 + n * k], u - i);
    return THREE.MathUtils.lerp(row(j), row(j + 1), v - j) - 0.4;
  };
  return (x, z) => {
    const cx = THREE.MathUtils.clamp(x, minX, maxX);
    const cz = THREE.MathUtils.clamp(z, minZ, maxZ);
    const away = Math.hypot(x - cx, z - cz);
    const base = inside(cx, cz);
    if (away === 0) return base;
    const hills = noise(x * 0.012 + 40, z * 0.012 + 40, 97) * 0.75 + noise(x * 0.04 + 9, z * 0.04 + 9, 61) * 0.25;
    return base + THREE.MathUtils.smoothstep(away, 8, 190) * relief * (hills * 2.6 - 0.5) + THREE.MathUtils.smoothstep(away, 0, 14) * 0.3;
  };
}

function createTerrain(meta: MapMeta, heightAt: HeightAt, material: THREE.Material, quality: Quality): THREE.Mesh {
  const n = quality === 'high' ? 150 : 96;
  const reach = 430;
  const cx = (meta.bounds.min[0] + meta.bounds.max[0]) / 2;
  const cz = (meta.bounds.min[2] + meta.bounds.max[2]) / 2;
  // Células pequenas perto do mapa e grandes no horizonte.
  const axis = Array.from({ length: n + 1 }, (_, i) => {
    const s = (i / n) * 2 - 1;
    return Math.sign(s) * (Math.abs(s) * 75 + Math.abs(s) ** 4 * (reach - 75));
  });
  const position = new Float32Array((n + 1) ** 2 * 3);
  const index: number[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const [x, z] = [cx + axis[i], cz + axis[j]];
      position.set([x, heightAt(x, z), z], (i + j * (n + 1)) * 3);
      if (i < n && j < n) {
        const a = i + j * (n + 1);
        index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  return mesh;
}

function createHorizonGeometry(mapId: MapId, meta: MapMeta, heightAt: HeightAt, quality: Quality): THREE.BufferGeometry | null {
  const { horizon } = MAP_THEMES[mapId];
  const rand = seeded(mapId.length * 7919 + mapId.charCodeAt(4) * 31);
  const b = new Builder();
  const amount = quality === 'high' ? 1 : 0.5;
  const cx = (meta.bounds.min[0] + meta.bounds.max[0]) / 2;
  const cz = (meta.bounds.min[2] + meta.bounds.max[2]) / 2;
  const hx = (meta.bounds.max[0] - meta.bounds.min[0]) / 2;
  const hz = (meta.bounds.max[2] - meta.bounds.min[2]) / 2;
  /** Ponto fora do mapa, a uma distância da borda. */
  const spot = (near: number, far: number): [number, number, number] => {
    const angle = rand() * Math.PI * 2;
    const away = near + rand() ** 1.6 * (far - near);
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    const edge = Math.min(hx / Math.max(1e-3, Math.abs(dx)), hz / Math.max(1e-3, Math.abs(dz)));
    const [x, z] = [cx + dx * (edge + away), cz + dz * (edge + away)];
    return [x, heightAt(x, z), z];
  };
  const repeat = (count: number, place: (x: number, y: number, z: number) => void, near: number, far: number) => {
    for (let i = 0; i < Math.round(count * amount); i++) place(...spot(near, far));
  };
  /** Casas próximas acompanham o eixo do mapa, como um bairro. */
  const street = () => (rand() < 0.7 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.12;
  const roofs = (tile: number | null, count: number, min: number, max: number) => repeat(count, (x, y, z) => {
    const [w, h, d] = [6 + rand() * 7, min + rand() * (max - min), 6 + rand() * 7];
    const yaw = street();
    house(b, x, y, z, yaw, w, h, d, horizon.color, rand);
    if (tile !== null) b.add(gable(w * 1.12, 1.6 + rand() * 1.2, d * 1.12), tile, x, y + h, z, yaw, 0.8 + rand() * 0.4);
    else if (rand() < 0.6) b.add(box(w * 0.4, 1.8, d * 0.4), horizon.color, x + w * 0.15, y + h + 0.9, z, yaw, 0.8 + rand() * 0.3);
  }, 9, 120);

  switch (horizon.kind) {
    case 'desert-town':
      roofs(null, 110, 7, 13);
      for (let i = 0; i < 3; i++) {
        const [x, y, z] = spot(35, 80);
        b.add(box(4, 26, 4), horizon.color, x, y + 11, z, 0.2, 1.05);
        b.add(box(5, 1, 5), horizon.accent, x, y + 24, z, 0.2);
        b.add(box(2.6, 5, 2.6), horizon.color, x, y + 27, z, 0.2);
        b.add(new THREE.SphereGeometry(1.7, 10, 7), horizon.accent, x, y + 30, z);
      }
      repeat(70, (x, y, z) => palm(b, x, y, z, 7 + rand() * 4, 0x6f8240, rand), 5, 100);
      break;
    case 'hill-town':
      roofs(0xa9583a, 95, 7, 12);
      for (let i = 0; i < 2; i++) {
        const [x, y, z] = spot(30, 60);
        b.add(box(5, 28, 5), horizon.color, x, y + 12, z, 0.3);
        b.add(new THREE.ConeGeometry(4, 6, 4), 0x9c4f35, x, y + 29, z, 0.3 + Math.PI / 4);
      }
      repeat(150, (x, y, z) => conifer(b, x, y, z, 7 + rand() * 6, horizon.accent, rand, 0.55), 5, 170);
      repeat(60, (x, y, z) => tree(b, x, y, z, 4 + rand() * 3, 0x6f7f3c, rand), 6, 150);
      break;
    case 'jungle':
      for (let i = 0; i < 2; i++) {
        const [x, y, z] = spot(45, 80);
        for (let k = 0; k < 6; k++) b.add(box(30 - k * 4.6, 4, 30 - k * 4.6), 0x8b917c, x, y + k * 4, z, 0.4, 1 - k * 0.03);
        b.add(box(5, 5, 5), 0x7b8069, x, y + 25, z, 0.4);
      }
      repeat(330, (x, y, z) => tree(b, x, y - 0.5, z, 9 + rand() * 9, rand() < 0.5 ? horizon.color : horizon.accent, rand), 4, 170);
      repeat(90, (x, y, z) => palm(b, x, y, z, 10 + rand() * 6, 0x5e7f38, rand), 3, 70);
      break;
    case 'river-ruins':
      roofs(null, 60, 6, 10);
      repeat(14, (x, y, z) => {
        const h = 12 + rand() * 9;
        b.add(new THREE.CylinderGeometry(0.7, 1.3, h, 4), horizon.color, x, y + h / 2, z, Math.PI / 4, 1.05);
        b.add(new THREE.ConeGeometry(1, 1.6, 4), 0xe0b25a, x, y + h + 0.8, z, Math.PI / 4);
      }, 12, 60);
      repeat(26, (x, y, z) => {
        const h = 6 + rand() * 5;
        b.add(new THREE.CylinderGeometry(0.9, 1.05, h, 10), horizon.color, x, y + h / 2, z);
        b.add(box(2.8, 0.8, 2.8), horizon.color, x, y + h + 0.4, z, 0, 1.1);
      }, 6, 50);
      for (let i = 0; i < 3; i++) {
        const [x, y, z] = spot(130, 200);
        b.add(new THREE.ConeGeometry(48 + rand() * 20, 44 + rand() * 16, 4), horizon.color, x, y + 18, z, rand());
      }
      repeat(120, (x, y, z) => palm(b, x, y, z, 7 + rand() * 5, horizon.accent, rand), 4, 110);
      break;
    case 'industrial':
      for (let i = 0; i < 3; i++) {
        const [x, y, z] = spot(70, 105);
        const profile = [[17, 0], [13.5, 12], [11, 24], [10.6, 32], [11.8, 40], [11, 40], [10, 32]].map(([r, h]) => new THREE.Vector2(r, h));
        b.add(new THREE.LatheGeometry(profile, 22), 0xc3c8c6, x, y - 1, z);
        b.add(new THREE.CylinderGeometry(11.6, 11.6, 1.4, 22), 0xb5523f, x, y + 34, z);
      }
      repeat(9, (x, y, z) => {
        const h = 24 + rand() * 14;
        b.add(new THREE.CylinderGeometry(0.9, 1.3, h, 9), 0xc9cdcb, x, y + h / 2, z);
        b.add(new THREE.CylinderGeometry(1, 1, 2, 9), 0xb5523f, x, y + h - 2.5, z);
      }, 20, 70);
      repeat(34, (x, y, z) => {
        const h = 7 + rand() * 7;
        b.add(box(14 + rand() * 16, h + 4, 10 + rand() * 8), rand() < 0.3 ? 0x5f8294 : horizon.color, x, y + h / 2 - 2, z, street(), 0.8 + rand() * 0.3);
      }, 13, 90);
      repeat(230, (x, y, z) => conifer(b, x, y, z, 8 + rand() * 7, horizon.accent, rand), 6, 180);
      break;
    case 'rail-yard':
      repeat(44, (x, y, z) => {
        const [w, h, d] = [16 + rand() * 16, 7 + rand() * 5, 10 + rand() * 6];
        const yaw = street();
        b.add(box(w, h + 4, d), rand() < 0.45 ? horizon.accent : horizon.color, x, y + h / 2 - 2, z, yaw, 0.8 + rand() * 0.35);
        b.add(gable(w * 1.04, 2.4, d * 1.04), 0x5b5f60, x, y + h, z, yaw);
      }, 13, 100);
      for (let i = 0; i < 4; i++) {
        const [x, y, z] = spot(18, 60);
        b.add(box(1.3, 30, 1.3), 0xc7922f, x, y + 13, z);
        b.add(box(30, 1.2, 1.2), 0xc7922f, x + 7, y + 28, z);
        b.add(box(3, 2.4, 3), 0x5b5f60, x - 6, y + 27, z);
      }
      repeat(5, (x, y, z) => {
        b.add(new THREE.CylinderGeometry(3.4, 3.4, 5, 14), 0x8e9a9c, x, y + 17, z);
        b.add(new THREE.ConeGeometry(3.8, 2, 14), 0x6d7678, x, y + 20.4, z);
        for (const [a, c] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) b.add(box(0.35, 16, 0.35), 0x5b5f60, x + a, y + 7, z + c);
      }, 15, 50);
      repeat(150, (x, y, z) => conifer(b, x, y, z, 7 + rand() * 6, 0x4d5f45, rand), 10, 170);
      break;
  }
  return b.build();
}

function createRoofGeometry(nav: MapNavData | null): THREE.BufferGeometry | null {
  const b = new Builder();
  for (const [x0, z0, x1, z1, y] of nav?.roofs ?? []) b.add(box(x1 - x0, 4, z1 - z0), 0xffffff, (x0 + x1) / 2, y - 2, (z0 + z1) / 2);
  return b.build();
}

// ─── Céu ─────────────────────────────────────────────────────────────────────

export function createSkyDome(mapId: MapId, radius = 600): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const { sky } = MAP_THEMES[mapId];
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      photo: { value: null }, photoOn: { value: 0 }, photoTurn: { value: 0 },
      zenith: { value: new THREE.Color(sky.zenith) },
      middle: { value: new THREE.Color(sky.middle) },
      horizon: { value: new THREE.Color(sky.horizon) },
      glow: { value: new THREE.Color(sky.glow) },
      cloudColor: { value: new THREE.Color(sky.cloudColor) },
      clouds: { value: sky.clouds },
      sun: { value: new THREE.Vector3(...MAP_SUN_DIRECTION[mapId]).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 zenith, middle, horizon, glow, cloudColor, sun;
      uniform float clouds, photoOn, photoTurn;
      uniform sampler2D photo;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        if (photoOn > 0.5) {
          vec2 uv = vec2((atan(d.z, d.x) - photoTurn) * 0.15915494 + 0.5, clamp(asin(h) * 0.63661977, 0.001, 0.999));
          // Poeira no horizonte: a foto acaba em mar de nuvem, e a Dust2 em areia.
          vec3 air = texture2D(photo, uv).rgb;
          // Céu de deserto é mais claro e lavado que o da foto; a nuvem, que já é clara, quase não muda.
          float light = dot(air, vec3(0.2126, 0.7152, 0.0722));
          air = mix(air, middle, 0.45 * (1.0 - smoothstep(0.25, 0.7, light)));
          vec3 dust = mix(horizon, air, smoothstep(0.0, 0.32, h));
          gl_FragColor = linearToOutputTexel(vec4(dust, 1.0));
          return;
        }
        vec3 color = mix(horizon, middle, smoothstep(0.0, 0.22, h));
        color = mix(color, zenith, smoothstep(0.15, 0.85, h));
        float s = max(dot(d, sun), 0.0);
        color += glow * (pow(s, 5.0) * 0.28 + pow(s, 60.0) * 0.55);
        vec2 p = d.xz / (h + 0.16) * 1.3;
        float cover = fbm(p + fbm(p * 0.6) * 0.8);
        float mask = smoothstep(1.0 - clouds * 0.72, 1.12 - clouds * 0.45, cover + 0.22) * smoothstep(0.015, 0.16, h);
        float lit = fbm(p + sun.xz * 0.22);
        vec3 cloud = mix(cloudColor * 0.66, cloudColor * 1.12, smoothstep(0.1, 0.55, cover - lit + 0.32)) + glow * pow(s, 8.0) * 0.3;
        color = mix(color, cloud, mask * 0.92);
        color += glow * smoothstep(0.9994, 0.9998, s) * 9.0 * (1.0 - mask * 0.9);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Teto de brilho: o disco do sol já é a luz direcional, e sem isto ele viraria pontos brancos no reflexo. */
const HDR_PEAK = 14;

/** Reflexo filtrado (PMREM) do céu HDR, girado para o sol da foto bater com o do mapa. */
export function createSkyReflection(pmrem: THREE.PMREMGenerator, hdr: THREE.Texture, sun: readonly [number, number, number], sunYaw = DEFAULT_SKY.sunYaw, ground: THREE.ColorRepresentation | null = null): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { map: { value: hdr }, turn: { value: Math.atan2(sun[2], sun[0]) - sunYaw }, peak: { value: HDR_PEAK }, ground: { value: new THREE.Color(ground ?? 0) }, groundOn: { value: ground === null ? 0 : 1 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform sampler2D map; uniform float turn; uniform float peak; uniform vec3 ground; uniform float groundOn;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(fract((atan(d.z, d.x) - turn) * 0.15915494 + 0.5), asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 c = min(textureLod(map, uv, 0.0).rgb, vec3(peak));
        // Embaixo do horizonte a foto é um espelho azul do céu; num mapa de areia quem reflete é o chão.
        gl_FragColor = vec4(mix(c, ground, groundOn * smoothstep(0.02, -0.06, d.y)), 1.0);
      }`,
  }));
  scene.add(dome);
  const target = pmrem.fromScene(scene, 0, 1, 200);
  dome.geometry.dispose();
  dome.material.dispose();
  return target;
}

// ─── Arena: feixes de luz e bandeiras, tingidos pelo azarão ─────────────────

export class ArenaLights {
  readonly group = new THREE.Group();
  private readonly beamMaterial: THREE.ShaderMaterial;
  private readonly bannerMaterial: THREE.MeshStandardMaterial;
  private readonly poleMaterial = new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.6, metalness: 0.5 });
  private readonly beams: THREE.Mesh[] = [];
  private readonly current: THREE.Color;
  private readonly target = new THREE.Color();
  private readonly base: THREE.Color;
  private strength = 0;

  constructor(meta: MapMeta, heightAt: HeightAt, baseColor: THREE.ColorRepresentation = 0xf2b441) {
    this.group.name = 'arena';
    this.base = new THREE.Color(baseColor);
    this.current = this.base.clone();
    this.beamMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { color: { value: this.current }, power: { value: 0.05 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        uniform vec3 color; uniform float power;
        void main() {
          float rim = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
          gl_FragColor = vec4(color * rim * pow(1.0 - vUv.y, 1.7) * power, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.bannerMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, emissive: this.current, emissiveIntensity: 0.12 });
    const [minX, , minZ] = meta.bounds.min;
    const [maxX, , maxZ] = meta.bounds.max;
    const [cx, cz] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
    const beamGeometry = new THREE.CylinderGeometry(9, 0.7, 95, 20, 1, true).translate(0, 47.5, 0);
    const spots: [number, number][] = [[minX - 7, minZ - 7], [maxX + 7, minZ - 7], [maxX + 7, maxZ + 7], [minX - 7, maxZ + 7], [cx, minZ - 11], [cx, maxZ + 11]];
    spots.forEach(([x, z], i) => {
      const beam = new THREE.Mesh(beamGeometry, this.beamMaterial);
      beam.position.set(x, heightAt(x, z), z);
      beam.rotation.set(((z - cz) / 60) * -0.3, 0, ((x - cx) / 60) * 0.3);
      beam.userData.phase = i * 1.7;
      this.beams.push(beam);
      this.group.add(beam);
    });
    const pole = new THREE.CylinderGeometry(0.14, 0.18, 17, 8).translate(0, 8.5, 0);
    const cloth = new THREE.PlaneGeometry(3.4, 8.4, 6, 10).translate(1.85, 12, 0);
    const p = cloth.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 1.7 + p.getY(i) * 0.5) * 0.22);
    cloth.computeVertexNormals();
    for (const [x, z] of [[minX - 3, cz - 8], [maxX + 3, cz + 8], [cx - 14, minZ - 3], [cx + 14, maxZ + 3]]) {
      const flag = new THREE.Group();
      flag.add(new THREE.Mesh(pole, this.poleMaterial), new THREE.Mesh(cloth, this.bannerMaterial));
      flag.position.set(x, heightAt(x, z), z);
      flag.rotation.y = Math.atan2(cx - x, cz - z);
      this.group.add(flag);
    }
  }

  setBanner(text: string): void {
    this.bannerMaterial.map?.dispose();
    this.bannerMaterial.map = createBannerTexture(text, this.base);
    this.bannerMaterial.needsUpdate = true;
  }

  /** null volta à cor da sede; uma cor acende o efeito azarão. */
  setAccent(color: THREE.ColorRepresentation | null | undefined): void {
    this.strength = color ? 1 : 0;
    this.target.set(color ?? this.base);
  }

  get accentStrength(): number {
    return this.strength;
  }

  /** Os feixes são da transmissão aérea: em 1ª pessoa viravam riscos no céu. */
  showBeams(on: boolean): void {
    for (const beam of this.beams) beam.visible = on;
  }

  update(dt: number, time: number): void {
    const k = 1 - Math.exp(-dt * 1.6);
    this.current.lerp(this.target.getHex() || this.strength ? this.target : this.base, k);
    const { power } = this.beamMaterial.uniforms;
    power.value += ((this.strength ? 0.16 + Math.sin(time * 2.4) * 0.05 : 0.05) - power.value) * k;
    this.bannerMaterial.emissiveIntensity += ((this.strength ? 0.75 + Math.sin(time * 2.4) * 0.25 : 0.12) - this.bannerMaterial.emissiveIntensity) * k;
    for (const beam of this.beams) {
      const { phase } = beam.userData as { phase: number };
      beam.rotation.y = Math.sin(time * 0.3 + phase) * 0.6;
      beam.rotation.x += Math.cos(time * (0.25 + this.strength * 0.5) + phase) * dt * 0.035 * (1 + this.strength);
    }
  }

  dispose(): void {
    disposeTree(this.group);
  }
}

function createBannerTexture(text: string, color: THREE.Color): THREE.Texture {
  const surface = tryCanvas(256, 640);
  if (!surface) return createPatternTexture(color, 16, 40);
  const { canvas, ctx } = surface;
  ctx.fillStyle = '#12151c';
  ctx.fillRect(0, 0, 256, 640);
  ctx.fillStyle = `#${color.getHexString()}`;
  ctx.fillRect(0, 0, 256, 26);
  ctx.beginPath();
  ctx.moveTo(0, 640);
  ctx.lineTo(256, 520);
  ctx.lineTo(256, 640);
  ctx.fill();
  ctx.save();
  ctx.translate(128, 300);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#f4f1ea';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 120;
  do ctx.font = `${size}px "Bebas Neue", Impact, sans-serif`; while (ctx.measureText(text).width > 440 && (size -= 6) > 30);
  ctx.fillText(text, 0, 0);
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// ─── Cena completa ───────────────────────────────────────────────────────────

/** O que o ambiente ajusta no renderer. Uma interface pequena, para o teste usar um objeto comum. */
export interface RendererSettings {
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  shadowMap: { enabled: boolean; type: THREE.ShadowMapType; autoUpdate: boolean; needsUpdate: boolean };
}

export function applyRendererSettings(renderer: RendererSettings, mapId: MapId): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = MAP_THEMES[mapId].exposure;
  renderer.shadowMap.enabled = true;
  // PCF suave. O three r188 removeu PCFSoftShadowMap: avisa no console e troca por PCFShadowMap, que já é o filtro suave.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Só a arquitetura projeta sombra, e ela não se move: um quadro basta.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}

export interface EnvironmentOptions {
  mapId: MapId;
  meta: MapMeta;
  /** Malha do mapa já pronta (parseMapMesh). */
  geometry: THREE.BufferGeometry;
  bake?: MapBake;
  /** Mapa texturizado: toma o lugar da malha de colisão na tela. */
  visual?: THREE.Object3D | null;
  radar?: THREE.Texture | null;
  quality?: Quality;
  venueColor?: THREE.ColorRepresentation;
  bannerText?: string;
  /** Unidades de cena por metro: dá o tamanho real do tijolo e da laje. */
  metre?: number;
  /** Lado das texturas procedurais. Os testes usam um valor pequeno. */
  textureSize?: number;
}

export interface MapEnvironment {
  group: THREE.Group;
  fog: THREE.Fog;
  sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  mapMesh: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemisphere: THREE.HemisphereLight;
  arena: ArenaLights;
  heightAt: HeightAt;
  lightUniforms: LightUniforms;
  /** Visão aérea: neblina recua e o radar aparece no piso. */
  setAerial: (aerial: boolean) => void;
  update: (dt: number, time: number) => void;
  dispose: () => void;
}

export function createMapEnvironment(options: EnvironmentOptions): MapEnvironment {
  const { mapId, meta, geometry, radar = null, quality = 'high', metre = 0.77 } = options;
  const bake = options.bake ?? { nav: null, light: null };
  const theme = MAP_THEMES[mapId];
  const group = new THREE.Group();
  group.name = `environment-${mapId}`;
  const size = options.textureSize ?? (quality === 'high' ? 512 : 256);
  let disposed = false;
  const wall: SurfaceTextures = createSurfaceTextures(theme.wall.kind, size, 7);
  const ground: SurfaceTextures = createSurfaceTextures(theme.ground.kind, size, 23);
  const lightUniforms = createLightUniforms(bake.light, theme);
  const color = (hex: number) => ({ value: new THREE.Color(hex) });
  type Layers = Record<'wall' | 'plaster' | 'ground', PbrKind>;
  const surfaces: { uniforms: SurfaceUniforms; layers: Layers }[] = [];
  const mean = (kind: PbrKind) => ({ value: new THREE.Vector4(...PBR_INFO[kind].mean, PBR_INFO[kind].rough) });
  const surface = (groundColor: number, wallColor: number, accent: number, tile = 1, plaster = 0, over: Partial<Layers> = {}): SurfaceUniforms => {
    const layers: Layers = { wall: theme.pbr.wall, plaster: theme.pbr.plaster, ground: theme.pbr.ground, ...over };
    const uniforms: SurfaceUniforms = {
    uWallDetail: { value: wall.detail }, uWallNormal: { value: wall.normal },
    uGroundDetail: { value: ground.detail }, uGroundNormal: { value: ground.normal },
    uWallColor: color(wallColor), uWallAccent: color(accent), uGroundColor: color(groundColor),
    uTile: { value: new THREE.Vector2(3.2 * tile, 4.2 * tile) },
    uRadar: { value: radar ?? ground.detail }, uRadarMix: { value: 0 },
    uPlaster: { value: plaster }, uPlasterColor: color(theme.wall.plasterColor),
    uPbr: { value: 0 }, uPaint: { value: theme.pbr.paint ?? 0 }, uWallCalm: { value: theme.pbr.calm ?? 0 },
    // Até as fotos chegarem, os amostradores apontam para a textura procedural, com peso zero.
    uWallDiff: { value: wall.detail }, uWallRough: { value: wall.detail }, uWallAo: { value: wall.detail }, uWallAoMix: { value: 0 },
    uPlasterDiff: { value: wall.detail }, uPlasterNormal: { value: wall.normal },
    uGroundDiff: { value: ground.detail }, uGroundRough: { value: ground.detail },
    uWallMean: mean(layers.wall), uPlasterMean: mean(layers.plaster), uGroundMean: mean(layers.ground),
    uPbrTile: { value: new THREE.Vector3(PBR_INFO[layers.wall].metres, PBR_INFO[layers.plaster].metres, PBR_INFO[layers.ground].metres).multiplyScalar(metre * (tile > 2 ? 2 : 1)) },
    };
    surfaces.push({ uniforms, layers });
    return uniforms;
  };

  const mapSurface = surface(theme.ground.color, theme.wall.color, theme.wall.accent, 1, theme.wall.plaster);
  const mapMesh = new THREE.Mesh(
    geometry,
    patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }), lightUniforms, mapSurface),
  );
  mapMesh.name = 'map';
  mapMesh.castShadow = mapMesh.receiveShadow = true;
  group.add(mapMesh);
  if (options.visual) {
    // A malha de colisão segue valendo para raio e piso, só não é desenhada.
    mapMesh.visible = false;
    group.add(prepareMapVisual(options.visual, lightUniforms));
  }

  const heightAt = createTerrainHeight(meta, bake.light, theme.terrain.relief, 31);
  const terrainMaterial = patchMaterial(
    new THREE.MeshStandardMaterial(), lightUniforms, surface(theme.terrain.color, theme.terrain.color, theme.ground.color, 2.4),
  );
  group.add(createTerrain(meta, heightAt, terrainMaterial, quality));

  // Cor por vértice manda; a textura de parede entra por cima.
  const cityMaterial = patchMaterial(
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), lightUniforms, surface(0xffffff, 0xffffff, 0xe4d8cc, 1.6, 0, { wall: theme.pbr.roof, ground: theme.pbr.roof }),
  );
  const city = createHorizonGeometry(mapId, meta, heightAt, quality);
  if (city) {
    const mesh = new THREE.Mesh(city, cityMaterial);
    mesh.name = 'horizon';
    group.add(mesh);
  }
  const roofs = options.visual ? null : createRoofGeometry(bake.nav);
  if (roofs) {
    const mesh = new THREE.Mesh(roofs, patchMaterial(
      new THREE.MeshStandardMaterial({ vertexColors: true }), lightUniforms, surface(theme.wall.accent, theme.wall.color, theme.wall.accent, 1.3, 0, { ground: theme.pbr.roof }),
    ));
    mesh.name = 'roofs';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const sky = createSkyDome(mapId);
  group.add(sky);
  let skyPhoto: THREE.Texture | null = null;
  const skyView = theme.skyPhoto?.view;
  if (skyView) void loadSkyPhoto(skyView).then((texture) => {
    if (!texture || disposed) return texture?.dispose();
    skyPhoto = texture;
    const [x, , z] = MAP_SUN_DIRECTION[mapId];
    sky.material.uniforms.photo.value = texture;
    sky.material.uniforms.photoTurn.value = Math.atan2(z, x) - theme.skyPhoto!.sunYaw;
    sky.material.uniforms.photoOn.value = 1;
  });

  // ── Luzes ──
  const [minX, , minZ] = meta.bounds.min;
  const [maxX, , maxZ] = meta.bounds.max;
  const center = new THREE.Vector3((minX + maxX) / 2, 4, (minZ + maxZ) / 2);
  const radius = Math.hypot(maxX - minX, maxZ - minZ) / 2;
  const direction = new THREE.Vector3(...MAP_SUN_DIRECTION[mapId]).normalize();
  const hemisphere = new THREE.HemisphereLight(theme.ambient.sky, theme.ambient.ground, theme.ambient.intensity);
  const sun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  sun.position.copy(center).addScaledVector(direction, radius + 40);
  sun.target.position.copy(center);
  sun.castShadow = true;
  const shadowSize = quality === 'high' ? 4096 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: radius * 2 + 80 });
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2.2;
  // Contraluz frio, só para recortar silhuetas do lado da sombra.
  const rim = new THREE.DirectionalLight(theme.sky.middle, 0.35);
  rim.position.copy(center).add(new THREE.Vector3(-direction.x * 60, 26, -direction.z * 60));
  rim.target = sun.target;
  group.add(hemisphere, sun, sun.target, rim);

  const arena = new ArenaLights(meta, heightAt, options.venueColor);
  if (options.bannerText) arena.setBanner(options.bannerText);
  group.add(arena.group);

  // ── Fotos PBR: chegam depois do primeiro quadro e trocam todas de uma vez, para o mapa não mudar por partes ──
  const photos: PbrTextures[] = [];
  const kinds = [...new Set(surfaces.flatMap(({ layers }) => Object.values(layers)))];
  const release = (sets: (PbrTextures | null)[]) => sets.forEach((set) => set && Object.values(set).forEach((t: THREE.Texture) => t.dispose()));
  void Promise.all(kinds.map((kind) => loadPbrTextures(kind))).then((sets) => {
    if (disposed || sets.some((set) => !set)) return release(sets);
    const of = (kind: PbrKind) => sets[kinds.indexOf(kind)]!;
    photos.push(...kinds.map(of));
    for (const { uniforms: u, layers } of surfaces) {
      const [w, p, g] = [of(layers.wall), of(layers.plaster), of(layers.ground)];
      u.uWallDiff.value = w.diff;
      u.uWallNormal.value = w.nor;
      u.uWallRough.value = w.rough;
      u.uWallAo.value = w.ao ?? w.rough;
      u.uWallAoMix.value = w.ao ? 1 : 0;
      u.uPlasterDiff.value = p.diff;
      u.uPlasterNormal.value = p.nor;
      u.uGroundDiff.value = g.diff;
      u.uGroundNormal.value = g.nor;
      u.uGroundRough.value = g.rough;
      u.uPbr.value = 1;
    }
  });

  const fog = new THREE.Fog(theme.fog.color, theme.fog.near, theme.fog.far);
  return {
    group, fog, sky, mapMesh, sun, hemisphere, arena, heightAt, lightUniforms,
    setAerial(aerial) {
      fog.near = aerial ? theme.fog.near + 130 : theme.fog.near;
      fog.far = aerial ? theme.fog.far + 270 : theme.fog.far;
      arena.showBeams(aerial);
      mapSurface.uRadarMix.value = aerial && radar ? 0.5 : 0;
    },
    update(dt, time) {
      arena.update(dt, time);
    },
    dispose() {
      disposed = true;
      disposeTree(group);
      release(photos);
      skyPhoto?.dispose();
      for (const set of [wall, ground]) {
        set.detail.dispose();
        set.normal.dispose();
      }
      lightUniforms.uLightTex.value.dispose();
      sun.shadow.dispose();
    },
  };
}

/** Libera geometria, material e textura de toda a árvore, cada recurso uma vez, e esvazia o grupo. */
export function disposeTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    const { geometry, material } = object as Partial<THREE.Mesh>;
    if (geometry) geometries.add(geometry);
    for (const m of [material ?? []].flat()) {
      materials.add(m);
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value);
    }
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
  root.clear();
}
