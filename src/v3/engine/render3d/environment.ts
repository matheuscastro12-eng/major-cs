// Cenário: materiais do mapa, luz, céu, terreno estendido, horizonte e luzes da arena.
// Nada aqui precisa de WebGL para ser criado, então os testes rodam em node.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapId, MapMeta } from '../../types.ts';
import { DEFAULT_SKY, MAP_SUN_DIRECTION, MAP_THEMES } from './mapThemes.ts';
import type { MapTheme, PbrKind } from './mapThemes.ts';
import { prepareMapVisual } from './mapVisual.ts';
import { createGiUniforms, GI_HEAD, giGeometry } from './gi.ts';
import type { Gi, GiUniforms } from './gi.ts';
import type { GiData } from './giFormat.ts';
import { openGeometry, packGeometry } from './packed.ts';
import type { PackedGeometry } from './packed.ts';
import { MeshRay } from './meshRay.ts';
import { dressMesh, MAP_DRESS, MAX_SKINS } from './mapSkins.ts';
import type { Skin } from './mapSkins.ts';
import { createFittedUniforms, Dressing, FITTED_BODY, FITTED_HEAD, FITTED_VERTEX_BODY, FITTED_VERTEX_HEAD, FITTED_VERTEX_WIND } from './dressing/scene.ts';
import { createSprayTexture, SPRAY_CUT } from './dressing/foliage.ts';
import type { FittedUniforms } from './dressing/scene.ts';
import type { GroundGrid } from './dressing/format.ts';
import { LOOSE } from './navPaths.ts';
import type { MapBake, MapLightData, MapNavData, MapShape } from './navPaths.ts';
import { createPatternTexture, createSurfaceTextures, loadPhotoAtlas, loadSkyPhoto, PBR_INFO, seeded, tileNoise, tryCanvas } from './textures.ts';
import type { PhotoAtlas, Rand, SurfacePixels } from './textures.ts';
import { finishNow } from './warmup.ts';
import { NOISE_HEAD, noiseVolume } from './noise.ts';
import { skipDarkLights } from './darkLights.ts';
import { installToneCurve } from './tone.ts';
import { createTrainYard } from './trainYard.ts';
import type { PieceKind, SetPieces } from './trainYard.ts';

/** AABBs sólidas do mapa, tiradas da mesma malha que esta cena desenha. */
export { getMapSolidBoxes } from './solids.ts';

export type Quality = 'low' | 'high';

// ─── Luz pré-calculada ───────────────────────────────────────────────────────

export interface LightUniforms extends GiUniforms {
  uLightTex: { value: THREE.Data3DTexture };
  uLightMin: { value: THREE.Vector3 };
  uLightSize: { value: THREE.Vector3 };
  /** Luz de dentro, onde o céu não alcança. */
  uLamp: { value: THREE.Color };
  uBounce: { value: THREE.Color };
  /** Sombra dos jogadores (playerShadow.ts): profundidade vista do sol, matriz do mundo para ela, ligada ou não. */
  uActorShadow: { value: THREE.Texture };
  uActorShadowMatrix: { value: THREE.Matrix4 };
  uActorShadowOn: { value: number };
  /** 1 quando a cena vai para o alvo em luz linear (post.ts): o alfa passa a dizer quanto da cor é luz direta. */
  uHdr: { value: number };
  uNoise: { value: THREE.Data3DTexture };
}

/** Profundidade 1 (nada na frente do sol) enquanto o passo da sombra não roda. */
const NO_ACTOR_SHADOW = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
NO_ACTOR_SHADOW.needsUpdate = true;

export function createLightUniforms(light: MapLightData | null, theme: MapTheme, gi: Gi | null = null): LightUniforms {
  const [x, y, z] = light?.size ?? [1, 1, 1];
  const texture = new THREE.Data3DTexture(light?.voxels ?? new Uint8Array([215, 70]), x, y, z);
  texture.format = THREE.RGFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return {
    ...createGiUniforms(gi),
    uLightTex: { value: texture },
    uLightMin: { value: new THREE.Vector3(...(light?.min ?? [-500, -500, -500])) },
    uLightSize: {
      value: light
        ? new THREE.Vector3(light.size[0] * light.cell[0], light.size[1] * light.cell[1], light.size[2] * light.cell[2])
        : new THREE.Vector3(1000, 1000, 1000),
    },
    uLamp: { value: new THREE.Color(theme.lamp.color).multiplyScalar(theme.lamp.intensity) },
    uBounce: { value: new THREE.Color(theme.sun.color).multiply(new THREE.Color(theme.wall.color)).multiplyScalar(theme.ambient.bounce * 3.2) },
    uActorShadow: { value: NO_ACTOR_SHADOW },
    uActorShadowMatrix: { value: new THREE.Matrix4() },
    uActorShadowOn: { value: 0 },
    uHdr: { value: 0 },
    uNoise: { value: noiseVolume() },
  };
}

interface SurfaceUniforms {
  uWallDetail: { value: THREE.Texture };
  uWallNormal: { value: THREE.Texture };
  uGroundDetail: { value: THREE.Texture };
  uGroundNormal: { value: THREE.Texture };
  uTile: { value: THREE.Vector2 };
  uMetre: { value: number };
  uRadar: { value: THREE.Texture | null };
  uRadarMix: { value: number };
  /** 0 = textura procedural; 1 = fotos. Muda por uniforme, sem recompilar. */
  uPbr: { value: number };
  /** Piso molhado, 0..1. */
  uWet: { value: number };
  /** Uma camada por foto: cor em um, normal e rugosidade no outro. */
  uPhotos: { value: THREE.DataArrayTexture | null };
  uReliefs: { value: THREE.DataArrayTexture | null };
  /** Por pele (mapSkins.ts): cor final. */
  uSkinColor: { value: THREE.Color[] };
  /** Cor média da foto em rgb e rugosidade média em a: dividir por ela deixa a cor com o tema do mapa. */
  uSkinMean: { value: THREE.Vector4[] };
  /** Camada da foto, lado do ladrilho em unidades da cena, parte da cor da foto que fica, rugosidade final. */
  uSkinInfo: { value: THREE.Vector4[] };
  /** Pele de baixo, quanto descascou, altura da barra pintada, contraste. */
  uSkinPeel: { value: THREE.Vector4[] };
  uSkinBand: { value: THREE.Color[] };
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNorm;
#ifdef DRESSED
attribute vec2 aSkin;
flat varying vec2 vSkin;
#endif
#ifdef LIGHTMAP
attribute vec2 aLm;
varying vec2 vLm;
#endif
${FITTED_VERTEX_HEAD}`;
const VERTEX_BODY = /* glsl */ `
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal);
#ifdef DRESSED
vSkin = aSkin;
#endif
#ifdef LIGHTMAP
vLm = aLm;
#endif
${FITTED_VERTEX_BODY}`;
/**
 * `lean`: o cenário no gráfico leve. Fica o desenho da foto, a cor, a luz assada e a sombra; saem o relevo miúdo, o reflexo do céu e
 * quase todo o ruído. É constante, e não uniforme, para o detalhe nem ser compilado: há placa que paga os dois lados do desvio.
 */
const LIGHT_HEAD = /* glsl */ `
#ifdef LEAN
const bool lean = true;
#else
const bool lean = false;
#endif
#ifdef BAKED
const bool gi = true;
#else
const bool gi = false;
#endif
varying vec3 vWPos;
varying vec3 vWNorm;
uniform highp sampler3D uLightTex;
uniform vec3 uLightMin;
uniform vec3 uLightSize;
uniform vec3 uBounce;
uniform vec3 uLamp;
uniform highp sampler2D uActorShadow;
uniform mat4 uActorShadowMatrix;
uniform float uActorShadowOn;
uniform float uHdr;
float directShare = 1.0;
#ifdef FITTED
varying vec4 vLit;
uniform float uFitScale;
#endif
${GI_HEAD}`;
const LIGHT_BODY = /* glsl */ `
{
  #ifdef SPRAY
  vec3 lightN = normalize(vWNorm);
  #else
  vec3 lightN = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  #endif
  vec3 cell = (vWPos + lightN * 0.7 - uLightMin) / uLightSize;
  bool inside = !any(lessThan(cell, vec3(0.0))) && !any(greaterThan(cell, vec3(1.0)));
  // Com luz assada quem precisa da grade antiga é só a sombra dos jogadores, lá embaixo.
  vec2 baked = gi || !inside ? vec2(1.0, 0.25) : texture(uLightTex, cell).rg;
  vec3 fine = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  #if defined(LIGHTMAP) || defined(FITTED)
  if (gi && lean) {
    #ifdef LIGHTMAP
    vec3 incoming = pow(texture2D(uGiAtlas, vLm).rgb, vec3(2.2)) * uGiAtlasScale;
    #else
    vec3 incoming = pow(max(vLit.rgb, 0.0), vec3(2.2)) * uFitScale;
    #endif
    reflectedLight.indirectDiffuse = incoming * diffuseColor.rgb;
    reflectedLight.indirectSpecular = vec3(0.0);
  } else
  #endif
  if (gi) {
    // Luz assada: o atlas (ou a grade, para quem se move) dá a cor e a força; a direção dela desenha o relevo na sombra.
    vec3 way = giWay(vWPos + lightN * 0.5).xyz;
    #ifdef LIGHTMAP
    vec3 incoming = pow(texture2D(uGiAtlas, vLm).rgb, vec3(2.2)) * uGiAtlasScale;
    #elif defined(FITTED)
    vec3 incoming = pow(max(vLit.rgb, 0.0), vec3(2.2)) * uFitScale;
    #else
    vec3 incoming = giLight(vWPos + lightN * 0.45).rgb * giFacing(way, lightN);
    #endif
    reflectedLight.indirectDiffuse = incoming * clamp(giFacing(way, fine) / giFacing(way, lightN), 0.4, 1.8) * diffuseColor.rgb;
    reflectedLight.indirectSpecular *= clamp(dot(incoming, vec3(0.2126, 0.7152, 0.0722)) * 3.0, 0.0, 1.0);
  } else {
  float skyLight = mix(0.09, 1.0, smoothstep(0.0, 0.95, baked.r));
  // Onde o céu não chega, a luz do lugar: vem de cima, desenha o relevo e deixa ler o jogador no fundo do corredor.
  float lamp = (1.0 - smoothstep(0.05, 0.75, baked.r)) * (0.62 + 0.3 * fine.y + 0.14 * fine.x - 0.08 * fine.z);
  reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * skyLight + (uBounce * baked.g + uLamp * lamp) * diffuseColor.rgb * RECIPROCAL_PI;
  reflectedLight.indirectSpecular *= skyLight;
  }
  // Sombra dos jogadores: só tira luz direta, então onde o mapa já está na sombra ela não dobra.
  if (uActorShadowOn > 0.5) {
    vec3 s = (uActorShadowMatrix * vec4(vWPos, 1.0)).xyz;
    vec2 edge = min(s.xy, 1.0 - s.xy);
    float reach = smoothstep(0.0, 0.08, min(edge.x, edge.y));
    if (reach > 0.0 && s.z < 1.0) {
      vec2 texel = 1.0 / vec2(textureSize(uActorShadow, 0));
      float z = s.z - 0.0015;
      float lit = step(z, texture2D(uActorShadow, s.xy + vec2(-0.6, -0.6) * texel).r)
        + step(z, texture2D(uActorShadow, s.xy + vec2(0.6, -0.6) * texel).r)
        + step(z, texture2D(uActorShadow, s.xy + vec2(-0.6, 0.6) * texel).r)
        + step(z, texture2D(uActorShadow, s.xy + vec2(0.6, 0.6) * texel).r);
      float shade = (1.0 - lit * 0.25) * reach;
      reflectedLight.directDiffuse *= 1.0 - shade * 0.9;
      reflectedLight.directSpecular *= 1.0 - shade * 0.9;
      // O sol direto é só parte da luz do chão (o resto é o céu pré-calculado): sem tirar um pouco do
      // indireto, a sombra quase não aparece. Onde o mapa já está na sombra, o céu pré-calculado já é baixo.
      if (gi && inside && shade > 0.0) baked.r = texture(uLightTex, cell).r;
      reflectedLight.indirectDiffuse *= 1.0 - shade * 0.35 * smoothstep(0.3, 0.9, baked.r);
    }
  }
}
`;
const SURFACE_HEAD = /* glsl */ `
#ifdef DRESSED
flat varying vec2 vSkin;
#endif
uniform sampler2D uWallDetail;
uniform sampler2D uWallNormal;
uniform sampler2D uGroundDetail;
uniform sampler2D uGroundNormal;
uniform vec2 uTile;
uniform float uMetre;
uniform sampler2D uRadar;
uniform float uRadarMix;
uniform float uPbr;
uniform float uWet;
uniform highp sampler2DArray uPhotos;
uniform highp sampler2DArray uReliefs;
uniform vec3 uSkinColor[${MAX_SKINS}];
uniform vec4 uSkinMean[${MAX_SKINS}];
uniform vec4 uSkinInfo[${MAX_SKINS}];
uniform vec4 uSkinPeel[${MAX_SKINS}];
uniform vec3 uSkinBand[${MAX_SKINS}];
vec3 surfaceNormal;
float surfaceRough;
float surfaceAo;
float hash31(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
// O ruído (vnoise) é do mundo, contínuo de uma face para a outra: o reboco não quebra nas quinas dos triângulos.
${NOISE_HEAD}
// Uma pele pronta neste ponto: cor em rgb e altura do relevo em a; normal e rugosidade em relief.
// O far é uma segunda leitura em outra escala e girada: quebra a repetição em parede grande e piso aberto.
const mat2 SKIN_TURN = mat2(0.8, 0.6, -0.6, 0.8);
vec4 blendSkin(int id, vec3 photo, vec3 far, vec3 r, out vec3 relief) {
  vec4 info = uSkinInfo[id];
  vec4 mean = uSkinMean[id];
  vec3 c = mix(vec3(1.0), photo / mean.rgb, uSkinPeel[id].w);
  float tone = min(dot(c, vec3(0.333)), 2.4);
  c = mix(vec3(tone), min(c, vec3(2.6)), info.z) * mix(1.0, clamp(dot(far / mean.rgb, vec3(0.333)), 0.5, 1.6), 0.3);
  relief = vec3(r.rg * 2.0 - 1.0, clamp(info.w + (r.b - mean.a) * 0.7, 0.2, 0.97));
  return vec4(uSkinColor[id] * c, tone);
}
vec4 readSkin(int id, vec2 at, out vec3 relief) {
  vec3 uv = vec3(at / uSkinInfo[id].y, uSkinInfo[id].x);
  vec3 photo = texture(uPhotos, uv).rgb;
  if (lean) return blendSkin(id, photo, uSkinMean[id].rgb, vec3(0.5, 0.5, uSkinMean[id].a), relief);
  return blendSkin(id, photo, texture(uPhotos, vec3(SKIN_TURN * uv.xy * 0.23, uv.z)).rgb, texture(uReliefs, uv).rgb, relief);
}
// Dentro de um desvio que muda de um pixel para o outro, a derivada automática não vale: vai o gradiente explícito.
vec4 readSkin(int id, vec2 at, vec2 dx, vec2 dy, out vec3 relief) {
  vec3 uv = vec3(at / uSkinInfo[id].y, uSkinInfo[id].x);
  dx /= uSkinInfo[id].y;
  dy /= uSkinInfo[id].y;
  if (lean) return blendSkin(id, textureGrad(uPhotos, uv, dx, dy).rgb, uSkinMean[id].rgb, vec3(0.5, 0.5, uSkinMean[id].a), relief);
  vec3 far = textureGrad(uPhotos, vec3(SKIN_TURN * uv.xy * 0.23, uv.z), SKIN_TURN * dx * 0.23, SKIN_TURN * dy * 0.23).rgb;
  return blendSkin(id, textureGrad(uPhotos, uv, dx, dy).rgb, far, textureGrad(uReliefs, uv, dx, dy).rgb, relief);
}
`;
// Parede e piso usam a própria posição no mundo como UV: a malha de colisão não traz UV de textura.
const SURFACE_BODY = /* glsl */ `
{
  vec3 n = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  float isFloor = step(0.6, n.y);
  float isCeiling = step(n.y, -0.6);
  vec3 t = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-5, 0.0, 0.0));
  bool flatFace = isFloor + isCeiling > 0.5;
  // Em rampa, chanfro e parede inclinada a foto acompanha a superfície, sem esticar; só o quase deitado (30 graus) usa a planta.
  bool level = abs(n.y) > 0.87;
  vec3 upSlope = level ? vec3(0.0, 0.0, 1.0) : cross(n, t);
  vec3 side = level ? vec3(1.0, 0.0, 0.0) : t;
  if (upSlope.y < 0.0) upSlope = -upSlope;
  vec2 at = vec2(dot(vWPos, side), dot(vWPos, upSlope));
  vec2 dx = dFdx(at), dy = dFdy(at);
  #ifdef DRESSED
  int skin = int(vSkin.x + 0.5);
  float above = max(0.0, vWPos.y - vSkin.y) / uMetre;
  #else
  int skin = isFloor > 0.5 ? 1 : 0;
  float above = 4.0;
  #endif
  // Cada fachada ganha um tom próprio, sem costura dentro do mesmo plano.
  float facade = hash31(floor(n * 4.0 + 0.5) + floor(dot(vWPos, n) * 0.4));
  float macro = texture2D(uGroundDetail, vWPos.xz * 0.017 + vWPos.y * 0.01).r;
  float blotch = vnoise(vWPos * 0.42 / uMetre);
  vec3 base = uSkinColor[skin];
  vec3 relief = vec3(0.0, 0.0, 0.9);
  float tone = 1.0;
  // Curvatura assada: canto fechado junta sujeira e areia, quina viva gasta.
  float corner = 0.0, edge = 0.0;
  #ifdef LIGHTMAP
  float bend = texture2D(uGiWear, vLm).r * 2.0 - 1.0;
  corner = max(0.0, -bend - 0.03);
  edge = max(0.0, bend - 0.03);
  #endif
  if (uPbr > 0.0) {
    vec4 peel = uSkinPeel[skin];
    vec4 top = readSkin(skin, at, relief);
    // Barra pintada: a tinta cobre a cor da foto e deixa o relevo.
    float band = peel.z > 0.0 && !flatFace ? 1.0 - smoothstep(peel.z - 0.012, peel.z + 0.012, above + (blotch - 0.5) * 0.02) : 0.0;
    if (band > 0.0) {
      float worn = lean ? 0.0 : smoothstep(0.7, 0.78, vnoise(vWPos * 1.3 / uMetre) * 0.6 + vnoise(vWPos * 5.0 / uMetre) * 0.3 + (top.a - 1.0) * 0.25 + 0.06);
      top.rgb = mix(top.rgb, uSkinBand[skin] * mix(1.0, top.a, 0.7), band * (1.0 - 0.75 * worn));
      relief.z = mix(relief.z, 0.55, band * (1.0 - worn));
    }
    // Reboco descascado: onde o ruído do mundo passa do limite, aparece a alvenaria de baixo.
    if (peel.y > 0.0 && !flatFace) {
      float n3 = vnoise(vWPos * 0.34 / uMetre) * 0.56 + (lean ? 0.22 : vnoise(vWPos * 1.1 / uMetre + 7.0) * 0.3 + vnoise(vWPos * 4.0 / uMetre + 3.0) * 0.14);
      // Perto do chão e na quina a massa cai mais.
      float bare = n3 + 0.1 * (1.0 - smoothstep(0.2, 1.6, above)) + edge * 0.12;
      float limit = mix(0.8, 0.5, peel.y);
      float gone = smoothstep(limit - 0.012, limit + 0.012, bare);
      if (gone > 0.0) {
        vec3 deep;
        vec4 under = readSkin(int(peel.x + 0.5), at, dx, dy, deep);
        top = mix(top, under, gone);
        relief = mix(relief, deep, gone);
      }
      // Borda da massa quebrada: sombra fina do degrau.
      top.rgb *= 1.0 - 0.4 * smoothstep(limit - 0.012, limit - 0.004, bare) * (1.0 - smoothstep(limit, limit + 0.016, bare));
    }
    // Areia sobre o calçamento: some onde se pisa, junta no canto e na junta das pedras.
    if (peel.y > 0.0 && isFloor > 0.5) {
      vec3 deep;
      vec4 under = readSkin(int(peel.x + 0.5), at, deep);
      float drift = vnoise(vWPos * 0.21 / uMetre + 5.0) * 0.55 + (lean ? 0.225 : vnoise(vWPos * 0.83 / uMetre) * 0.3 + vnoise(vWPos * 3.3 / uMetre) * 0.15);
      float sand = drift + corner * 0.4 + (1.0 - min(under.a, 1.3)) * 0.3;
      float limit = mix(0.24, 0.76, peel.y);
      float gone = 1.0 - smoothstep(limit - 0.05, limit + 0.05, sand);
      top = mix(top, under, gone);
      relief = mix(relief, deep, gone);
    }
    base = top.rgb;
    tone = top.a;
  } else {
    vec4 detail = mix(texture2D(uWallDetail, at / uTile.x), texture2D(uGroundDetail, at / uTile.y), isFloor);
    base *= detail.r * 2.0;
    relief = vec3(mix(texture2D(uWallNormal, at / uTile.x).xy, texture2D(uGroundNormal, at / uTile.y).xy, isFloor) * 2.0 - 1.0, detail.b);
  }
  base *= mix(0.86, 1.14, macro) * mix(0.9, 1.1, blotch) * (flatFace ? 1.0 : 0.92 + facade * 0.16);
  if (corner + edge > 0.0 && !lean) {
    float grit = vnoise(vWPos * 7.0 / uMetre) * 0.6 + vnoise(vWPos * 19.0 / uMetre) * 0.4;
    base *= mix(vec3(1.0), vec3(0.62, 0.56, 0.49), pow(corner, 1.4) * (flatFace ? 0.35 : 0.75) * (0.6 + 0.6 * grit));
    // Quina lascada: pedra clara por baixo, com borda irregular.
    float chip = smoothstep(0.66, 0.74, edge * 0.62 + (grit - 0.5) * 0.9 + (tone - 1.0) * 0.12 + 0.16);
    base = mix(base * (1.0 + 0.1 * edge), mix(vec3(dot(base, vec3(0.333))), base, 0.6) * 1.32, chip * 0.75);
    relief.z = mix(relief.z, 0.95, chip);
  }
  if (!flatFace) {
    // Pé de parede sujo e escorrido que desce da borda de cima.
    float dirt = exp(-above * 3.2) * (0.55 + 0.45 * blotch);
    float drip = lean ? 0.0 : smoothstep(0.62, 0.9, vnoise(vec3(at.x * 3.1 / uMetre, at.y * 0.22 / uMetre, dot(vWPos, n))));
    base *= (1.0 - 0.42 * dirt) * (1.0 - 0.16 * drip);
  }
  float puddle = 0.0;
  if (uWet > 0.0 && isFloor > 0.5) {
    float pool = vnoise(vWPos * 0.23 / uMetre + 11.0) * 0.7 + vnoise(vWPos * 0.9 / uMetre) * 0.3;
    float open = smoothstep(0.35, 0.75, texture(uLightTex, (vWPos + vec3(0.0, 0.7, 0.0) - uLightMin) / uLightSize).r);
    puddle = smoothstep(0.6, 0.68, pool - (tone - 1.0) * 0.06) * uWet * open;
    // Molhado escurece tudo; a poça ainda alisa.
    base *= mix(1.0, 0.72, max(puddle, 0.45 * uWet * open));
    relief = mix(relief, vec3(0.0, 0.0, 0.08), puddle);
    relief.z = mix(relief.z, relief.z * 0.72, uWet * open);
  }
  if (uRadarMix > 0.0) {
    vec4 radar = texture2D(uRadar, vec2(vWPos.x * 0.01 + 0.5, 0.5 - vWPos.z * 0.01));
    base = mix(base, base * 0.55 + radar.rgb * 0.5, uRadarMix * isFloor * radar.a);
  }
  diffuseColor.rgb *= base;
  surfaceRough = relief.z;
  // Vão entre as pedras: o que é escuro na foto de cor.
  surfaceAo = mix(1.0, mix(0.72, 1.0, smoothstep(0.25, 0.75, tone)), uPbr * (1.0 - puddle));
  if (lean) relief.xy = vec2(0.0);
  float lift = sqrt(max(0.05, 1.0 - dot(relief.xy, relief.xy)));
  surfaceNormal = side * relief.x + upSlope * relief.y + n * lift;
}
`;

/**
 * Canto e pé de parede: a grade de luz perto da superfície enxerga menos céu que um passo adiante dela.
 * Essa diferença é a sombra de contato, e é onde a sujeira se junta.
 */
const CONTACT_BODY = /* glsl */ `
if (lean) reflectedLight.indirectDiffuse *= surfaceAo;
else {
  vec3 lightN = normalize(vWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
  float closeSky = texture(uLightTex, (vWPos + lightN * 0.35 - uLightMin) / uLightSize).r;
  float openSky = texture(uLightTex, (vWPos + lightN * 2.0 - uLightMin) / uLightSize).r;
  float corner = smoothstep(0.03, 0.42, openSky - closeSky) * (1.0 - 0.75 * uGi);
  float grime = corner * (0.7 + 0.3 * vnoise(vWPos * 1.7));
  reflectedLight.indirectDiffuse *= surfaceAo * (1.0 - 0.42 * grime);
  reflectedLight.directDiffuse *= mix(1.0, surfaceAo, 0.45) * (1.0 - 0.2 * grime);
  reflectedLight.indirectSpecular *= surfaceAo * (1.0 - 0.5 * grime);
}
`;

/** Quanto da cor deste ponto é luz direta: a oclusão de contato (post.ts) só escurece o resto. */
const SHARE_BODY = /* glsl */ `
{
  const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
  float own = dot(reflectedLight.directDiffuse + reflectedLight.directSpecular + totalEmissiveRadiance, weights);
  directShare = own / max(1e-4, own + dot(reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, weights));
}
`;

/** Luz direta só difusa: o brilho de cada lâmpada é a conta mais cara do ponto, e parede e chão são foscos. */
const LEAN_DIRECT = /* glsl */ `
void directOnStage(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  if (lean) reflectedLight.directDiffuse += saturate(dot(geometryNormal, directLight.direction)) * directLight.color * BRDF_Lambert(material.diffuseContribution) * 0.96;
  else RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
}
#undef RE_Direct
#define RE_Direct directOnStage
`;
/**
 * O reflexo do céu são várias leituras por ponto, para um brilho que parede e chão quase não têm. Com luz assada, a parte difusa que o
 * three calcula aqui é trocada inteira logo depois: só o reflexo conta, e no leve nem ele.
 */
const LEAN_MAPS = /* glsl */ `
if (gi) {
  #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
  if (!lean) radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
  #endif
} else {
#include <lights_fragment_maps>
}
`;

/** Peças modeladas (dressing/scene.ts): usam as mesmas fotos das superfícies. */
type PieceUniforms = FittedUniforms & Pick<SurfaceUniforms, 'uMetre' | 'uPbr' | 'uPhotos' | 'uReliefs'>;

/** Liga um MeshStandardMaterial à luz pré-calculada e, se houver `surface`, às texturas procedurais; com `pieces`, ao acabamento das peças. */
export function patchMaterial<T extends THREE.MeshStandardMaterial>(material: T, light: LightUniforms, surface?: SurfaceUniforms, pieces?: PieceUniforms): T {
  if (light.uGi.value) material.defines = { ...material.defines, BAKED: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, surface ?? {}, pieces ?? {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${pieces ? FITTED_VERTEX_WIND : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_BODY}`);
    let fragment = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LIGHT_HEAD}${surface ? SURFACE_HEAD : pieces ? FITTED_HEAD : ''}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>${surface || pieces ? LEAN_DIRECT : ''}`)
      .replace('#include <lights_fragment_maps>', LEAN_MAPS)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${LIGHT_BODY}${surface ? CONTACT_BODY : pieces ? 'reflectedLight.indirectDiffuse *= surfaceAo;\nreflectedLight.indirectSpecular *= surfaceAo;' : ''}${SHARE_BODY}`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = mix(1.0, directShare, uHdr);\n#endif');
    if (surface) {
      fragment = fragment
        .replace('#include <map_fragment>', SURFACE_BODY)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surfaceRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(surfaceNormal, 0.0)).xyz);');
    } else if (pieces) {
      fragment = fragment
        .replace('#include <map_fragment>', FITTED_BODY)
        .replace('#include <alphamap_fragment>', material.alphaMap ? SPRAY_CUT : '')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surfaceRough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = surfaceMetal;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += surfaceGlow;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(surfaceNormal, 0.0)).xyz);');
    }
    shader.fragmentShader = fragment;
  };
  const flags = Object.keys(material.defines ?? {}).filter((d) => d === 'DRESSED' || d === 'LIGHTMAP' || d === 'SPRAY' || d === 'LEAN' || d === 'BAKED').join('-');
  material.customProgramCacheKey = () => `${surface ? 'rtm-surface' : pieces ? 'rtm-pieces' : 'rtm-light'}${flags}`;
  return material;
}

// ─── Mapa ────────────────────────────────────────────────────────────────────

/** Triângulos soltos com normal própria: a malha vem com vértices fundidos, e a normal média borraria as quinas. */
export function flatGeometry(position: Float32Array, index: Uint32Array, shape?: MapShape | null): THREE.BufferGeometry {
  const out = new Float32Array(index.length * 3);
  const normal = new Int8Array(index.length * 4);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const [ax, ay, az] = [position[a], position[a + 1], position[a + 2]];
    const [ux, uy, uz] = [position[b] - ax, position[b + 1] - ay, position[b + 2] - az];
    const [vx, vy, vz] = [position[c] - ax, position[c + 1] - ay, position[c + 2] - az];
    let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    // Todo o plano usa a mesma normal: parede inteira pega a mesma luz, sem o mosaico dos triângulos.
    const plane = shape ? shape.of[i / 3] : LOOSE;
    if (shape && plane !== LOOSE) [nx, ny, nz] = [shape.table[plane * 4], shape.table[plane * 4 + 1], shape.table[plane * 4 + 2]];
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

export function parseMapMesh(buffer: ArrayBuffer, shape?: MapShape | null): THREE.BufferGeometry {
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  return flatGeometry(new Float32Array(buffer, 8, nv * 3), new Uint32Array(buffer, 8 + nv * 20, nt * 3), shape);
}

/** Tira da tela os triângulos com os três cantos em `inside`. Raio e colisão leem as posições, que ficam inteiras. */
function hideTriangles(geometry: THREE.BufferGeometry, inside: (x: number, y: number, z: number) => boolean): void {
  const p = geometry.getAttribute('position').array;
  const index: number[] = [];
  for (let v = 0; v < p.length / 3; v += 3) {
    if (![0, 1, 2].every((k) => inside(p[(v + k) * 3], p[(v + k) * 3 + 1], p[(v + k) * 3 + 2]))) index.push(v, v + 1, v + 2);
  }
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
}

/** Peças modeladas: branco aqui, porque quem pinta é a cor por vértice. */
export const PIECE_SKINS: Record<PieceKind, Skin> = {
  paint: { photo: 'dirty_concrete', color: 0xffffff, own: 0.2, contrast: 0.3, rough: 0.62 },
  sheet: { photo: 'corrugated_iron', color: 0xffffff, own: 0.3, rough: 0.6 },
  steel: { photo: 'dirty_concrete', color: 0xffffff, own: 0.2, contrast: 0.4, rough: 0.45 },
  wood: { photo: 'wood_planks', color: 0xffffff, own: 0.2 },
  gravel: { photo: 'gravel_floor_02', color: 0xffffff, own: 0.3 },
};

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
type Bounded = Pick<MapMeta, 'bounds'>;

export function createTerrainHeight(meta: Bounded, light: MapLightData | null, relief: number, seed: number, ground?: GroundGrid | null): HeightAt {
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
    return THREE.MathUtils.lerp(row(j), row(j + 1), v - j) - 0.15;
  };
  const hill = (x: number, z: number, away: number) => {
    const hills = noise(x * 0.012 + 40, z * 0.012 + 40, 97) * 0.75 + noise(x * 0.04 + 9, z * 0.04 + 9, 61) * 0.25;
    return THREE.MathUtils.smoothstep(away, 8, 190) * relief * (hills * 2.6 - 0.5);
  };
  if (ground) {
    const [nx, nz] = ground.size;
    return (x, z) => {
      const u = THREE.MathUtils.clamp((x - ground.min[0]) / ground.cell, 0, nx - 1.001);
      const v = THREE.MathUtils.clamp((z - ground.min[1]) / ground.cell, 0, nz - 1.001);
      const [i, k] = [Math.floor(u), Math.floor(v)];
      const row = (r: number) => THREE.MathUtils.lerp(ground.y[i + nx * r], ground.y[i + 1 + nx * r], u - i);
      const away = Math.hypot(x - THREE.MathUtils.clamp(x, minX, maxX), z - THREE.MathUtils.clamp(z, minZ, maxZ));
      return THREE.MathUtils.lerp(row(k), row(k + 1), v - k) + hill(x, z, away);
    };
  }
  return (x, z) => {
    const cx = THREE.MathUtils.clamp(x, minX, maxX);
    const cz = THREE.MathUtils.clamp(z, minZ, maxZ);
    const away = Math.hypot(x - cx, z - cz);
    const base = inside(cx, cz);
    if (away === 0) return base;
    return base + hill(x, z, away) + THREE.MathUtils.smoothstep(away, 0, 14) * 0.3;
  };
}

/** Distância de cada ponto ao piso mais próximo do mapa, até `reach`. Grade grossa: só decide onde o campo começa. */
function awayFromFloor(meta: Bounded, position: ArrayLike<number>, reach: number): HeightAt {
  const cell = 1;
  const pad = Math.ceil(reach / cell) + 1;
  const [x0, z0] = [meta.bounds.min[0] - pad * cell, meta.bounds.min[2] - pad * cell];
  const nx = Math.ceil((meta.bounds.max[0] - x0) / cell) + pad;
  const nz = Math.ceil((meta.bounds.max[2] - z0) / cell) + pad;
  const away = new Float32Array(nx * nz).fill(reach);
  for (let t = 0; t < position.length; t += 9) {
    const xs = [position[t], position[t + 3], position[t + 6]];
    const zs = [position[t + 2], position[t + 5], position[t + 8]];
    // Parede em pé não ocupa chão.
    if (Math.abs((xs[1] - xs[0]) * (zs[2] - zs[0]) - (zs[1] - zs[0]) * (xs[2] - xs[0])) < 0.2) continue;
    for (let k = Math.round((Math.min(...zs) - z0) / cell); k <= Math.round((Math.max(...zs) - z0) / cell); k++) {
      for (let i = Math.round((Math.min(...xs) - x0) / cell); i <= Math.round((Math.max(...xs) - x0) / cell); i++) {
        const [x, z] = [x0 + i * cell, z0 + k * cell];
        const side = (a: number, b: number) => (xs[b] - xs[a]) * (z - zs[a]) - (zs[b] - zs[a]) * (x - xs[a]);
        const s = [side(0, 1), side(1, 2), side(2, 0)];
        if (i >= 0 && k >= 0 && i < nx && k < nz && (s.every((v) => v >= 0) || s.every((v) => v <= 0))) away[i + nx * k] = 0;
      }
    }
  }
  // Duas varridas: para a frente e para trás.
  const relax = (i: number, k: number, steps: readonly (readonly [number, number])[]) => {
    for (const [a, b] of steps) {
      if (i + a < 0 || k + b < 0 || i + a >= nx || k + b >= nz) continue;
      away[i + nx * k] = Math.min(away[i + nx * k], away[i + a + nx * (k + b)] + Math.hypot(a, b) * cell);
    }
  };
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) relax(i, k, [[-1, 0], [0, -1], [-1, -1], [1, -1]]);
  for (let k = nz - 1; k >= 0; k--) for (let i = nx - 1; i >= 0; i--) relax(i, k, [[1, 0], [0, 1], [1, 1], [-1, 1]]);
  return (x, z) => {
    const [u, v] = [(x - x0) / cell, (z - z0) / cell];
    if (u < 0 || v < 0 || u >= nx - 1 || v >= nz - 1) return reach;
    const [i, k] = [Math.floor(u), Math.floor(v)];
    const row = (b: number) => THREE.MathUtils.lerp(away[i + nx * b], away[i + 1 + nx * b], u - i);
    return THREE.MathUtils.lerp(row(k), row(k + 1), v - k);
  };
}

/** Divide a malha pela linha onde `side` troca de sinal: [negativo, positivo]. A linha corta os triângulos, sem serrilhado. */
function splitGeometry(source: THREE.BufferGeometry, side: Float32Array): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const index = source.getIndex()!.array;
  const p = source.getAttribute('position').array;
  const n = source.getAttribute('normal').array;
  const out: { position: number[]; normal: number[] }[] = [{ position: [], normal: [] }, { position: [], normal: [] }];
  type Corner = { p: number[]; n: number[]; s: number };
  const read = (v: number): Corner => ({ p: [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]], n: [n[v * 3], n[v * 3 + 1], n[v * 3 + 2]], s: side[v] });
  const cut = (a: Corner, b: Corner): Corner => {
    const t = a.s / (a.s - b.s);
    return { p: a.p.map((v, k) => v + (b.p[k] - v) * t), n: a.n.map((v, k) => v + (b.n[k] - v) * t), s: 0 };
  };
  for (let t = 0; t < index.length; t += 3) {
    const corners = [read(index[t]), read(index[t + 1]), read(index[t + 2])];
    for (const [k, sign] of [[0, -1], [1, 1]]) {
      const ring: Corner[] = [];
      corners.forEach((a, i) => {
        const b = corners[(i + 1) % 3];
        if (a.s * sign >= 0) ring.push(a);
        if (a.s * b.s < 0) ring.push(cut(a, b));
      });
      for (let i = 2; i < ring.length; i++) for (const c of [ring[0], ring[i - 1], ring[i]]) {
        out[k].position.push(...c.p);
        out[k].normal.push(...c.n);
      }
    }
  }
  source.dispose();
  return out.map(({ position, normal }) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    return geometry;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

/** Embaixo de teto (o quadrado todo e em volta dele) ou dentro de um salão enterrado: ali o chão é do mapa. */
function roofed({ min, cell, size, covered }: GroundGrid, x0: number, z0: number, x1: number, z1: number): boolean {
  const [i0, i1, k0, k1] = [Math.round((x0 - min[0]) / cell), Math.round((x1 - min[0]) / cell), Math.round((z0 - min[1]) / cell), Math.round((z1 - min[1]) / cell)];
  let all = true;
  for (let k = k0 - 1; k <= k1 + 1; k++) for (let i = i0 - 1; i <= i1 + 1; i++) {
    const kind = i < 0 || k < 0 || i >= size[0] || k >= size[1] ? '0' : covered[i + size[0] * k];
    if (kind === '2' && i >= i0 && i <= i1 && k >= k0 && k <= k1) return true;
    if (kind === '0') all = false;
  }
  return all;
}

export const TERRAIN_SEED = 31;

/** O chão em volta do mapa: [perto dele, campo]. */
function terrainGeometry(meta: Bounded, heightAt: HeightAt, floor: ArrayLike<number>, apron: number, quality: Quality, ground?: GroundGrid | null): [THREE.BufferGeometry, THREE.BufferGeometry] {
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
        // Embaixo de teto o piso é o do mapa: ali o terreno só serviria para furar o chão de uma sala mais baixa.
        if (ground && roofed(ground, cx + axis[i], cz + axis[j], cx + axis[i + 1], cz + axis[j + 1])) continue;
        index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const away = awayFromFloor(meta, floor, apron * 2);
  const noise = tileNoise(57);
  const side = new Float32Array((n + 1) ** 2);
  for (let v = 0; v < side.length; v++) {
    const [x, z] = [position[v * 3], position[v * 3 + 2]];
    side[v] = away(x, z) - apron * (0.65 + 0.7 * noise(x * 0.09, z * 0.09, 53)) || 1e-4;
  }
  return splitGeometry(geometry, side);
}

/** Perto do mapa o piso é o do próprio mapa (`near`); o campo (`far`) só começa a alguns metros. */
export function createTerrain(meta: Bounded, heightAt: HeightAt, floor: ArrayLike<number>, apron: number, near: THREE.Material, far: THREE.Material, quality: Quality, ground?: GroundGrid | null): THREE.Group {
  return terrainGroup(terrainGeometry(meta, heightAt, floor, apron, quality, ground), near, far);
}

function terrainGroup(parts: THREE.BufferGeometry[], near: THREE.Material, far: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'terrain';
  parts.forEach((part, i) => {
    const mesh = new THREE.Mesh(part, i ? far : near);
    mesh.name = i ? 'terrain-field' : 'terrain-apron';
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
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
      photo: { value: null }, photoOn: { value: 0 }, photoTurn: { value: 0 }, photoGain: { value: 1.15 },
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
      uniform float clouds, photoOn, photoTurn, photoGain;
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
          vec3 dust = mix(horizon, air, smoothstep(0.0, 0.32, h)) * photoGain;
          // A foto tem o sol achatado em branco: aqui ele volta a ter brilho de sol.
          float s = max(dot(d, sun), 0.0);
          dust += glow * (pow(s, 8.0) * 0.12 + pow(s, 90.0) * 0.5 + pow(s, 900.0) * 2.0 + smoothstep(0.99955, 0.9998, s) * 26.0);
          gl_FragColor = vec4(dust, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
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
  private readonly flags: THREE.Group[] = [];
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
      this.flags.push(flag);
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

  /** Os feixes são da transmissão aérea: em 1ª pessoa viravam riscos no céu. As bandeiras também, no mapa com entorno modelado. */
  showBeams(on: boolean, flags = true): void {
    for (const beam of this.beams) beam.visible = on;
    for (const flag of this.flags) flag.visible = flags;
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
  installToneCurve();
  skipDarkLights();
  renderer.toneMapping = THREE.CustomToneMapping;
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
  /** Sobe as fotos para a placa aos poucos: só depois disso elas entram em uso. */
  upload?: (photos: THREE.DataArrayTexture[]) => Promise<void>;
  /** Contas já feitas fora da tela, com `geometry` vinda de `made.mesh`. Sem elas, saem aqui. */
  made?: MapParts & { drawn: SurfacePixels[] };
}

/** O que `buildMapParts` precisa saber. Só dados: atravessa para o worker. */
export interface MapAsk {
  mapId: MapId;
  /** <mapa>.bin como veio da rede. */
  mesh: ArrayBuffer;
  bounds: MapMeta['bounds'];
  shape: MapShape | null;
  light: MapLightData | null;
  nav: MapNavData | null;
  gi: Pick<GiData, 'of' | 'frame' | 'atlas'> | null;
  /** Nível do terreno que acompanha o cenário modelado. */
  floor: GroundGrid | null;
  metre: number;
  quality: Quality;
}

/** O que pesa para montar o mapa (meio segundo a um segundo de conta), em vetores soltos. */
export interface MapParts {
  mesh: PackedGeometry;
  /** Pele de cada vértice da malha crua. */
  skin: Float32Array;
  lit: PackedGeometry | null;
  terrain: PackedGeometry[];
}

/** As duas texturas desenhadas por conta, parede e chão: o que pedir a `surfacePixels`. */
export const drawnSurfaces = (mapId: MapId, quality: Quality, size = quality === 'high' ? 512 : 256) =>
  [[MAP_THEMES[mapId].wall.kind, size, 7], [MAP_THEMES[mapId].ground.kind, size, 23]] as const;

/** A mesma conta que createMapEnvironment faz quando não recebe `made`. Roda num worker (offThread.jobs.ts). */
export function buildMapParts({ mapId, mesh, bounds, shape, light, nav, gi, floor, metre, quality }: MapAsk): MapParts {
  const theme = MAP_THEMES[mapId];
  const geometry = parseMapMesh(mesh, shape);
  const position = geometry.getAttribute('position').array;
  const skin = dressMesh(mapId, position, shape?.of ?? null, LOOSE, light, nav, metre, shape?.filled);
  const heightAt = createTerrainHeight({ bounds }, light, theme.terrain.relief, TERRAIN_SEED, floor);
  return {
    mesh: packGeometry(geometry), skin, lit: gi && packGeometry(giGeometry(position, skin, shape, gi)),
    terrain: terrainGeometry({ bounds }, heightAt, position, theme.terrain.apron * metre, quality, floor).map(packGeometry),
  };
}

export interface MapEnvironment {
  group: THREE.Group;
  fog: THREE.Fog;
  sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  mapMesh: THREE.Mesh;
  /** Raio contra a malha do mapa. */
  mapRay: MeshRay;
  sun: THREE.DirectionalLight;
  hemisphere: THREE.HemisphereLight;
  arena: ArenaLights;
  heightAt: HeightAt;
  lightUniforms: LightUniforms;
  /** Resolve com as fotos das superfícies já em uso, ou sem elas se não vierem. */
  photos: Promise<void>;
  /** Visão aérea: neblina recua e o radar aparece no piso. */
  setAerial: (aerial: boolean) => void;
  /** `eye`: de onde a câmera olha, para poupar o detalhe miúdo do que está longe. */
  update: (dt: number, time: number, eye?: THREE.Vector3) => void;
  dispose: () => void;
}

export const createMapEnvironment = (options: EnvironmentOptions): MapEnvironment => finishNow(mapEnvironmentSteps(options));

/** O mapa em etapas: cada `yield` é um ponto em que a tela pode respirar. */
export function* mapEnvironmentSteps(options: EnvironmentOptions): Generator<void, MapEnvironment> {
  const { mapId, meta, geometry, made, radar = null, quality = 'high', metre = 0.77 } = options;
  const bake = options.bake ?? { nav: null, light: null };
  const theme = MAP_THEMES[mapId];
  const group = new THREE.Group();
  group.name = `environment-${mapId}`;
  let disposed = false;
  const [wall, ground] = drawnSurfaces(mapId, quality, options.textureSize).map(([kind, side, seed], i) => createSurfaceTextures(kind, side, seed, made?.drawn[i]));
  const gi = options.visual ? null : bake.gi ?? null;
  const lightUniforms = createLightUniforms(bake.light, theme, gi);
  /** Material do cenário. No gráfico leve o detalhe miúdo nem é compilado. */
  const dressed = <T extends THREE.MeshStandardMaterial>(material: T, surface?: SurfaceUniforms, pieces?: PieceUniforms): T => {
    if (quality === 'low') material.defines = { ...material.defines, LEAN: '' };
    return patchMaterial(material, lightUniforms, surface, pieces);
  };
  yield;
  // As fotos de todas as superfícies do mapa moram nas mesmas duas texturas em camadas.
  const dress = MAP_DRESS[mapId];
  const kinds: PbrKind[] = [];
  const layerOf = (kind: PbrKind) => {
    if (!kinds.includes(kind)) kinds.push(kind);
    return kinds.indexOf(kind);
  };
  const surfaces: SurfaceUniforms[] = [];
  const surface = (skins: Record<string, Skin>, tile = 1): SurfaceUniforms => {
    const names = Object.keys(skins);
    const of = <T>(read: (skin: Skin) => T): T[] => Array.from({ length: MAX_SKINS }, (_, i) => read(skins[names[Math.min(i, names.length - 1)]]));
    const uniforms: SurfaceUniforms = {
      uWallDetail: { value: wall.detail }, uWallNormal: { value: wall.normal },
      uGroundDetail: { value: ground.detail }, uGroundNormal: { value: ground.normal },
      uTile: { value: new THREE.Vector2(3.2 * tile, 4.2 * tile) }, uMetre: { value: metre },
      uRadar: { value: radar ?? ground.detail }, uRadarMix: { value: 0 },
      uPbr: { value: 0 }, uWet: { value: 0 }, uPhotos: { value: null }, uReliefs: { value: null },
      uSkinColor: { value: of((k) => new THREE.Color(k.color)) },
      uSkinMean: { value: of((k) => new THREE.Vector4(...PBR_INFO[k.photo].mean, PBR_INFO[k.photo].rough)) },
      uSkinInfo: { value: of((k) => new THREE.Vector4(layerOf(k.photo), PBR_INFO[k.photo].metres * (k.scale ?? 1) * tile * metre, k.own ?? 0.4, k.rough ?? Math.max(0.72, PBR_INFO[k.photo].rough))) },
      uSkinPeel: { value: of((k) => new THREE.Vector4(k.under ? names.indexOf(k.under) : 0, k.under ? k.peel ?? 0 : 0, k.band?.height ?? 0, k.contrast ?? 1)) },
      uSkinBand: { value: of((k) => new THREE.Color(k.band?.color ?? k.color)) },
    };
    surfaces.push(uniforms);
    return uniforms;
  };
  /** Superfície sem malha vestida: uma pele para o que é de pé, outra para o que é deitado. */
  const pair = (upright: Skin, lying: Skin, tile = 1) => surface({ upright, lying }, tile);

  const mapSurface = surface(dress.skins);
  mapSurface.uWet.value = theme.wet ?? 0;
  geometry.setAttribute('aSkin', new THREE.BufferAttribute(
    made?.skin ?? dressMesh(mapId, geometry.getAttribute('position').array, bake.shape?.of ?? null, LOOSE, bake.light, bake.nav, metre, bake.shape?.filled), 2,
  ));
  const mapMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  mapMaterial.defines = { ...mapMaterial.defines, DRESSED: '' };
  const mapMesh = new THREE.Mesh(geometry, dressed(mapMaterial, mapSurface));
  mapMesh.name = 'map';
  const mapRay = new MeshRay(geometry.getAttribute('position').array);
  yield;
  const pieces: SetPieces | null = mapId === 'de_train' && !options.visual ? createTrainYard(metre, (x, z, from) => {
    const t = mapRay.hit({ x, y: from, z }, { x, y: from - 4, z });
    return t === null ? null : from - 4 * t;
  }) : null;
  if (pieces) {
    hideTriangles(geometry, pieces.hides);
    for (const { kind, geometry: part } of pieces.parts) {
      const mesh = new THREE.Mesh(part, dressed(new THREE.MeshStandardMaterial({ vertexColors: true }), pair(PIECE_SKINS[kind], PIECE_SKINS[kind])));
      mesh.name = `piece-${kind}`;
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  mapMesh.castShadow = mapMesh.receiveShadow = true;
  group.add(mapMesh);
  if (gi) {
    // Só os lados que aparecem, com o atlas de luz. A malha crua continua valendo para raio, piso e colisão.
    const litMaterial = new THREE.MeshStandardMaterial({ shadowSide: THREE.DoubleSide });
    litMaterial.defines = { ...litMaterial.defines, DRESSED: '', LIGHTMAP: '' };
    const position = geometry.getAttribute('position').array;
    const lit = new THREE.Mesh(
      made?.lit ? openGeometry(made.lit) : giGeometry(position, geometry.getAttribute('aSkin').array, bake.shape ?? null, gi.data), dressed(litMaterial, mapSurface),
    );
    lit.name = 'map-lit';
    lit.castShadow = lit.receiveShadow = true;
    mapMesh.visible = false;
    group.add(lit);
  }
  yield;
  let dressing: Dressing | null = null;
  let fitted: FittedUniforms | null = null;
  if (gi && bake.dress) {
    fitted = createFittedUniforms(bake.dress, layerOf, new THREE.Color(dress.skins[dress.ground].color), dress.dusty ?? 0.35, new THREE.Vector3(...MAP_SUN_DIRECTION[mapId]).normalize());
    const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
    material.defines = { ...material.defines, FITTED: '' };
    const leaves = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, alphaMap: createSprayTexture(), alphaTest: 0.42 });
    leaves.defines = { ...leaves.defines, FITTED: '', SPRAY: '' };
    const pieces = { ...mapSurface, ...fitted };
    dressing = new Dressing(bake.dress, dressed(material, undefined, pieces), dressed(leaves, undefined, pieces));
    group.add(dressing.group);
  }
  if (options.visual) {
    // A malha de colisão segue valendo para raio e piso, só não é desenhada.
    mapMesh.visible = false;
    group.add(prepareMapVisual(options.visual, lightUniforms));
  }

  yield;
  const levelled = dressing ? bake.dress?.ground : null;
  const heightAt = createTerrainHeight(meta, bake.light, theme.terrain.relief, TERRAIN_SEED, levelled);
  const soil: Skin = { ...dress.skins[dress.ground], photo: theme.terrain.photo, own: 0.5 };
  const terrainMaterial = dressed(
    new THREE.MeshStandardMaterial(), pair({ ...soil, color: theme.terrain.color }, { ...soil, color: theme.terrain.color }, 2),
  );
  // Onde falta piso no mapa é isto que aparece: tem que ser do mesmo material, não capim.
  const apronMaterial = dressed(
    new THREE.MeshStandardMaterial(), pair(dress.skins[dress.ground], dress.skins[dress.ground]),
  );
  group.add(terrainGroup(
    made?.terrain.map(openGeometry) ?? terrainGeometry(meta, heightAt, geometry.getAttribute('position').array, theme.terrain.apron * metre, quality, levelled), apronMaterial, terrainMaterial,
  ));
  yield;

  // Cor por vértice manda; a textura de parede entra por cima.
  const cityMaterial = dressed(
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), pair({ photo: theme.horizon.photo, color: 0xffffff, own: 0.15 }, { photo: theme.horizon.photo, color: 0xffffff, own: 0.15 }, 1.6),
  );
  const city = gi && bake.dress?.vista ? null : createHorizonGeometry(mapId, meta, heightAt, quality);
  if (city) {
    const mesh = new THREE.Mesh(city, cityMaterial);
    mesh.name = 'horizon';
    group.add(mesh);
  }
  const roofs = options.visual ? null : createRoofGeometry(bake.nav);
  if (roofs) {
    const mesh = new THREE.Mesh(roofs, dressed(
      new THREE.MeshStandardMaterial({ vertexColors: true }), pair(dress.skins[dress.outside[0][0]], dress.skins[dress.roof]),
    ));
    mesh.name = 'roofs';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  yield;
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
  if (gi) rim.intensity = 0;
  group.add(hemisphere, sun, sun.target, rim);
  yield;

  const arena = new ArenaLights(meta, heightAt, options.venueColor);
  if (options.bannerText) arena.setBanner(options.bannerText);
  group.add(arena.group);

  // ── Fotos: chegam depois do primeiro quadro e trocam todas de uma vez, para o mapa não mudar por partes ──
  let atlas: PhotoAtlas | null = null;
  const photos = loadPhotoAtlas(kinds, quality === 'high' ? 1024 : 512).then(async (loaded) => {
    if (!loaded) return;
    await options.upload?.([loaded.photos, loaded.reliefs]);
    if (disposed) return [loaded.photos, loaded.reliefs].forEach((t) => t.dispose());
    atlas = loaded;
    for (const u of surfaces) {
      u.uPhotos.value = loaded.photos;
      u.uReliefs.value = loaded.reliefs;
      u.uPbr.value = 1;
    }
  }).catch((error: unknown) => console.warn('Sem as fotos das superfícies:', error));

  const fog = new THREE.Fog(theme.fog.color, theme.fog.near, theme.fog.far);
  return {
    group, fog, sky, mapMesh, mapRay, sun, hemisphere, arena, heightAt, lightUniforms, photos,
    setAerial(aerial) {
      fog.near = aerial ? theme.fog.near + 130 : theme.fog.near;
      fog.far = aerial ? theme.fog.far + 270 : theme.fog.far;
      arena.showBeams(aerial, aerial || !dressing);
      mapSurface.uRadarMix.value = aerial && radar ? 0.5 : 0;
    },
    update(dt, time, eye) {
      arena.update(dt, time);
      if (fitted) fitted.uBreeze.value = time;
      if (eye) dressing?.update(eye);
    },
    dispose() {
      disposed = true;
      disposeTree(group);
      atlas?.photos.dispose();
      atlas?.reliefs.dispose();
      skyPhoto?.dispose();
      for (const set of [wall, ground]) {
        set.detail.dispose();
        set.normal.dispose();
      }
      lightUniforms.uLightTex.value.dispose();
      // O assado pode seguir para quem remontar este mapa: sai só o que ele subiu nesta placa.
      gi?.atlas.dispose();
      gi?.wear?.dispose();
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
