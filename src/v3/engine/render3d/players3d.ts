// Os dez jogadores, em metros. O corpo é o operators.glb (Microsoft Rocketbox, MIT, montado por scripts/build-operators.mjs);
// até ele chegar, ou sem rede, vale o boneco desenhado aqui mesmo: colete, capacete e pernas que andam.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Side } from '../../types.ts';
import { SPECS } from './arsenal/specs.ts';
import { ClubWear } from './clubKit.ts';
import type { ClubUniforms } from './clubKit.ts';
import { patchMaterial } from './environment.ts';
import type { LightUniforms } from './environment.ts';
import { bakedGeometry, loadOpenModel } from './openModels.ts';
import { ease } from './soldier/gait.ts';
import { LAID, SoldierPose } from './soldier/pose.ts';
import type { Hold, HoldKind, PoseInput } from './soldier/pose.ts';
import { Ragdoll } from './soldier/ragdoll.ts';
import type { Terrain } from './soldier/ragdoll.ts';
import { B, measureRest, Skeleton, turn } from './soldier/skeleton.ts';
import type { SkeletonRest } from './soldier/skeleton.ts';
import { weaponGrip } from './weapons3d.ts';
import type { Weapon3D, WeaponLibrary, WeaponModelId } from './weapons3d.ts';

export const PLAYER_HEIGHT_M = 1.83;
export const EYE_HEIGHT_M = 1.63;

const PALETTE: Record<Side, Record<'cloth' | 'pants' | 'vest' | 'skin' | 'helmet' | 'boot' | 'glass' | 'patch', number>> = {
  TR: { cloth: 0x9c7d4c, pants: 0x5d5a45, vest: 0x4a3c28, skin: 0xb98a64, helmet: 0x2c2620, boot: 0x2a221a, glass: 0x15130f, patch: 0xe3b23c },
  CT: { cloth: 0x3f5673, pants: 0x2f3b4b, vest: 0x1f2937, skin: 0xc49a78, helmet: 0x2b3644, boot: 0x14171b, glass: 0x0d1a2c, patch: 0x4c8dff },
};

type Part = keyof (typeof PALETTE)['TR'];

function paint(source: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  let geometry = source;
  if (source.index) {
    geometry = source.toNonIndexed();
    source.dispose();
  }
  geometry.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = geometry.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return geometry;
}

interface SideGeometry {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
}

function buildSide(side: Side): SideGeometry {
  const color = PALETTE[side];
  const ball = (part: Part, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    paint(new THREE.SphereGeometry(1, 14, 10).scale(sx, sy, sz).translate(x, y, z), color[part]);
  const slab = (part: Part, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) =>
    paint(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), color[part]);
  const limb = (part: Part, a: [number, number, number], b: [number, number, number], r: number) => {
    const from = new THREE.Vector3(...a);
    const d = new THREE.Vector3(...b).sub(from);
    const l = d.length();
    const geometry = new THREE.CapsuleGeometry(r, l, 4, 10);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    return paint(geometry.translate(from.x + d.x / 2, from.y + d.y / 2, from.z + d.z / 2), color[part]);
  };
  // Frente do boneco em +Z, como o grupo do jogador.
  const torso = merge([
    ball('cloth', 0, 1.24, 0, 0.2, 0.29, 0.135), ball('pants', 0, 0.97, 0, 0.175, 0.13, 0.13),
    ball('vest', 0, 1.24, 0.015, 0.205, 0.235, 0.16), slab('vest', 0, 1.16, 0.155, 0.27, 0.1, 0.06),
    slab('helmet', -0.09, 1.16, 0.19, 0.075, 0.13, 0.04), slab('helmet', 0, 1.16, 0.195, 0.075, 0.13, 0.04), slab('helmet', 0.09, 1.16, 0.19, 0.075, 0.13, 0.04),
    // Placa traseira e cinto arredondados, sem caixote nas costas.
    ball('vest', 0, 1.27, -0.13, 0.17, 0.2, 0.06), slab('helmet', 0, 1.0, 0, 0.33, 0.045, 0.25),
    // Rádio e porta-carregadores laterais.
    slab('helmet', 0.15, 1.32, -0.1, 0.05, 0.12, 0.04), slab('vest', -0.19, 1.12, 0.06, 0.05, 0.09, 0.1), slab('vest', 0.19, 1.12, 0.06, 0.05, 0.09, 0.1),
    slab('patch', 0.215, 1.38, 0.0, 0.035, 0.08, 0.09), slab('patch', -0.215, 1.38, 0.0, 0.035, 0.08, 0.09),
    // Braços: mão direita no punho, esquerda no guarda-mão.
    limb('cloth', [-0.23, 1.42, 0], [-0.27, 1.19, 0.08], 0.058), limb('cloth', [-0.27, 1.19, 0.08], [-0.1, 1.24, 0.29], 0.048), slab('boot', -0.09, 1.235, 0.315, 0.07, 0.085, 0.1, 0.3),
    limb('cloth', [0.23, 1.42, 0], [0.22, 1.18, 0.2], 0.058), limb('cloth', [0.22, 1.18, 0.2], [-0.02, 1.26, 0.52], 0.046), slab('boot', -0.04, 1.255, 0.56, 0.07, 0.08, 0.1, -0.2),
    // Ombreiras do colete.
    ball('vest', -0.2, 1.44, 0, 0.07, 0.045, 0.09), ball('vest', 0.2, 1.44, 0, 0.07, 0.045, 0.09),
    limb('skin', [0, 1.46, 0], [0, 1.56, 0.015], 0.055),
  ]);
  const head = merge([
    ball('skin', 0, 1.655, 0.02, 0.088, 0.115, 0.102),
    ...(side === 'CT'
      ? [ball('helmet', 0, 1.705, 0, 0.122, 0.105, 0.135), slab('helmet', 0, 1.69, 0.12, 0.17, 0.02, 0.06, 0.2), slab('glass', 0, 1.665, 0.112, 0.15, 0.05, 0.03), slab('helmet', -0.115, 1.645, 0, 0.03, 0.08, 0.07), slab('helmet', 0.115, 1.645, 0, 0.03, 0.08, 0.07)]
      // Balaclava com o recorte dos olhos, óculos táticos e touca: nada de chapéu quadrado.
      : [ball('helmet', 0, 1.66, 0.008, 0.096, 0.12, 0.108), slab('skin', 0, 1.672, 0.098, 0.1, 0.03, 0.025), slab('glass', 0, 1.676, 0.108, 0.115, 0.034, 0.02),
        limb('helmet', [-0.095, 1.68, 0.03], [0.095, 1.68, 0.03], 0.012), ball('cloth', 0, 1.727, -0.004, 0.1, 0.062, 0.11)]),
  ]);
  // Perna com origem no quadril, para girar no passo.
  const leg = merge([
    limb('pants', [0, -0.04, 0], [0, -0.44, 0.02], 0.082), limb('pants', [0, -0.46, 0.02], [0, -0.82, -0.01], 0.06),
    ball('vest', 0, -0.45, 0.07, 0.058, 0.07, 0.035), slab('boot', 0, -0.89, 0.04, 0.1, 0.1, 0.26),
  ]);
  return { torso, head, leg };
}

// ─── Soldado animado ─────────────────────────────────────────────────────────

/** Contorno frio ou quente na borda do corpo: separa o jogador da parede sem parecer aceso. */
const RIM: Record<Side, number> = { CT: 0x8fb4e8, TR: 0xe8c48f };
/** Silhueta por trás da parede, como no GOTV. */
const XRAY: Record<Side, number> = { CT: 0x5b9cf5, TR: 0xf0a030 };

/** A roupa de um jogador: corpo e peças do operators.glb, e a cor de cada tecido. */
interface Look {
  body: 'CT' | 'CT2' | 'TR' | 'TR2';
  wear: readonly ('knees' | 'visor' | 'nvg' | 'mask' | 'guards' | 'collar' | 'radio' | 'beanie' | 'pack' | 'hood' | 'cap' | 'headset' | 'satchel' | 'scarf' | 'shemagh')[];
  top: number; pants: number; gear: number; helmet: number; hood: number;
}
/**
 * Cinco de cada lado, cada um com uma marca que se lê pelo contorno. No CT, sempre de capacete e azul: viseira levantada, visão
 * noturna, máscara de gás, ombreira com gola e rádio de antena. No TR, sem capacete e nos tons de areia, oliva e ferrugem: gorro,
 * capuz com mochila, boné com fone, balaclava com bolsa a tiracolo e lenço na cabeça.
 * Em cada um, a camisa é a peça clara, o colete a escura, e a calça fica em outro tom: a 15 m ainda dá para ver onde uma acaba.
 */
export const LOOKS: Record<Side, readonly Look[]> = {
  CT: [
    { body: 'CT', wear: ['knees', 'visor'], top: 0x64758a, pants: 0x3b4759, gear: 0x2b323e, helmet: 0x6a7a90, hood: 0x525d6d },
    { body: 'CT2', wear: ['nvg'], top: 0x728195, pants: 0x546175, gear: 0x313a49, helmet: 0x728297, hood: 0x5a6575 },
    { body: 'CT', wear: ['mask'], top: 0x4f637b, pants: 0x3b4452, gear: 0x252b36, helmet: 0x5a687b, hood: 0x434c59 },
    { body: 'CT2', wear: ['guards', 'collar'], top: 0x64788f, pants: 0x343f51, gear: 0x3d485a, helmet: 0x62718a, hood: 0x4c5767 },
    { body: 'CT', wear: ['radio'], top: 0x6e7c8e, pants: 0x485770, gear: 0x2b313d, helmet: 0x64799a, hood: 0x525e6f },
  ],
  TR: [
    { body: 'TR', wear: ['beanie', 'knees'], top: 0x938a75, pants: 0x5d5545, gear: 0x5a4b38, helmet: 0, hood: 0x2c2822 },
    { body: 'TR2', wear: ['pack', 'hood'], top: 0x5a583f, pants: 0x857b65, gear: 0x5d4c38, helmet: 0, hood: 0x3b3428 },
    { body: 'TR', wear: ['cap', 'headset'], top: 0x9a917d, pants: 0x685d4a, gear: 0x4f4c36, helmet: 0, hood: 0x857860 },
    { body: 'TR2', wear: ['satchel', 'scarf'], top: 0x6b5147, pants: 0x3f3a33, gear: 0x57503a, helmet: 0, hood: 0x24211d },
    { body: 'TR', wear: ['shemagh', 'knees'], top: 0x7f7963, pants: 0x62553f, gear: 0x433829, helmet: 0, hood: 0x4a4530 },
  ],
};
/** Os panos em que a faixa do clube encosta: a manga e o colete de cada um. */
export const BANDED = Object.values(LOOKS).flat().flatMap((l) => [l.top, l.gear]);
/** Triângulos no máximo por soldado de perto, com tudo o que ele veste. */
export const SOLDIER_TRIANGLES = 14000;

/** O que os dez dividem do modelo: um corpo sem roupa para clonar, as medidas dele e a malha de cada roupa, de perto e de longe. */
interface Wardrobe { bare: THREE.Object3D; rest: SkeletonRest; near: Record<Side, THREE.BufferGeometry[]>; far: Record<Side, THREE.BufferGeometry[]> }
const WARDROBES = new WeakMap<GLTF, Wardrobe>();

/** Lança erro se faltar corpo ou peça no modelo. */
export function wardrobeOf(gltf: GLTF): Wardrobe {
  const known = WARDROBES.get(gltf);
  if (known) return known;
  const meshes = new Map<string, THREE.SkinnedMesh>();
  gltf.scene.traverse((o) => { if (o instanceof THREE.SkinnedMesh) meshes.set(o.name, o); });
  // As peças usam os mesmos vértices do corpo: vestir é juntar os índices, e o jogador inteiro sai num desenho só.
  const sew = (look: Look, suffix: string) => {
    const parts = [look.body, ...look.wear.map((piece) => `${look.body}-${piece}`)].map((name) => {
      const mesh = meshes.get(name + suffix);
      if (!mesh?.geometry.index) throw new Error(`operators.glb sem ${name + suffix}.`);
      return mesh.geometry;
    });
    const index = new Uint32Array(parts.reduce((n, g) => n + g.index!.count, 0));
    let at = 0;
    for (const g of parts) {
      index.set(g.index!.array, at);
      at += g.index!.count;
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(parts[0].attributes)) geometry.setAttribute(name, attribute);
    return geometry.setIndex(new THREE.BufferAttribute(index, 1));
  };
  const each = (suffix: string) => ({ TR: LOOKS.TR.map((look) => sew(look, suffix)), CT: LOOKS.CT.map((look) => sew(look, suffix)) });
  const [near, far] = [each(''), each('_low')];
  const bare = cloneSkinned(gltf.scene);
  // O modelo olha para -Z; o jogador, para +Z.
  bare.rotation.y = Math.PI;
  const spare: THREE.Object3D[] = [];
  bare.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    if (o.name === 'TR') o.name = 'corpo';
    else spare.push(o);
  });
  for (const o of spare) o.removeFromParent();
  const wardrobe = { bare, rest: measureRest(bare), near, far };
  WARDROBES.set(gltf, wardrobe);
  return wardrobe;
}

/** `materials`: um por roupa, ou um só para o lado inteiro. */
interface SoldierAssets { gltf: GLTF; materials: Record<Side, THREE.Material | readonly THREE.Material[]>; xray: XrayMaterials }

/** Marca no estêncil: aqui já há corpo à vista, ou a silhueta dele já foi desenhada. */
const VISIBLE = 1;
/** Corpo e arma depois do mapa: só assim a marca no estêncil é do que ficou mesmo à vista. */
const BODY_ORDER = 1;

/** Marca o que está à vista, para a silhueta nunca cair em cima de um corpo ou de uma arma. */
export function markVisible(material: THREE.Material): void {
  material.stencilWrite = true;
  material.stencilRef = VISIBLE;
  material.stencilZPass = THREE.ReplaceStencilOp;
}

/**
 * Silhueta do GOTV: só passa onde há parede na frente. `fill` é o miolo translúcido; `line`, o contorno:
 * o mesmo corpo inflado dois pixels, desenhado só para fora do miolo.
 */
export function createXrayMaterial(side: Side, kind: 'fill' | 'line'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false,
    stencilWrite: true, stencilRef: 0, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp,
    uniforms: { tint: { value: new THREE.Color(XRAY[side]) }, grow: { value: kind === 'line' ? 0.006 : 0 }, alpha: { value: kind === 'line' ? 1 : 0.5 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      uniform float grow;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vec2 out2 = (normalMatrix * objectNormal).xy;
        gl_Position.xy += out2 / max(1e-4, length(out2)) * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * grow * gl_Position.w;
        // Um palmo de folga: chão sob a bota e a própria arma não contam como parede.
        vec4 near = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.5, 0.28 / max(0.3, -mvPosition.z))), 1.0);
        gl_Position.z = near.z / near.w * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float alpha;
      void main() {
        gl_FragColor = vec4(tint, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

export type XrayMaterials = Record<Side, readonly [fill: THREE.ShaderMaterial, line: THREE.ShaderMaterial]>;
const createXrayMaterials = (): XrayMaterials => ({
  TR: [createXrayMaterial('TR', 'fill'), createXrayMaterial('TR', 'line')], CT: [createXrayMaterial('CT', 'fill'), createXrayMaterial('CT', 'line')],
});

/** Cinza médio do tecido na foto (CLOTH_GREY do build-operators.mjs): a cor da roupa sai dividida por ele. */
const CLOTH_GREY = 0.32;

/** Roupa da foto tingida para um jogador, com a cor e o escudo do clube, a luz do mapa e um contorno discreto que solta o corpo do fundo. */
export function uniformMaterial(source: THREE.MeshStandardMaterial, look: Look, side: Side, light: LightUniforms, club: ClubUniforms): THREE.MeshStandardMaterial {
  const material = patchMaterial(new THREE.MeshStandardMaterial({
    map: source.map, normalMap: source.normalMap, roughnessMap: source.roughnessMap, roughness: 1, metalness: 0,
  }), light);
  const dye = [look.top, look.pants, look.gear, look.hood, look.helmet].map((color) => new THREE.Color(color).multiplyScalar(1 / CLOTH_GREY));
  const lit = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    lit.call(material, shader, renderer);
    shader.uniforms.uRim = { value: new THREE.Color(RIM[side]) };
    shader.uniforms.uDye = { value: dye };
    Object.assign(shader.uniforms, club);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform vec3 uDye[5];\nuniform vec3 uClub;\nuniform sampler2D uCrest;\nconst vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);\n#define LEAST_LIGHT 0.27')
      // Vermelho é camisa, azul é calça, os dois juntos são o colete. No quadrado da cabeça, o colete é a balaclava; no do capacete, o casco.
      // O alfa da foto marca a faixa do clube, e o escudo tem o quadrado dele no atlas (SWATCH.crest do build-operators.mjs).
      // A trama é desenhada aqui, e não na foto: algodão miúdo na camisa, quadriculado na calça, náilon grosso no colete.
      // Ela some antes de ficar menor que o pixel, senão chuvisca.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#define CLOTH_GREY ${CLOTH_GREY}
#if defined( USE_MAP ) && defined( USE_ROUGHNESSMAP )
  vec2 cloth = smoothstep(0.15, 0.85, texelRoughness.rb);
  float both = cloth.x * cloth.y;
  vec3 gear = vMapUv.x > 0.75 && vMapUv.y < 0.5 ? uDye[4] : vMapUv.x > 0.5 && vMapUv.x < 0.75 && vMapUv.y < 0.268 ? uDye[3] : uDye[2];
  diffuseColor.rgb *= uDye[0] * (cloth.x - both) + uDye[1] * (cloth.y - both) + gear * both + (1.0 - cloth.x - cloth.y + both);
  vec2 thread = vMapUv * vec2(2048.0, 1024.0);
  diffuseColor.rgb *= mix(vec3(1.0), uClub / CLOTH_GREY, saturate((1.0 - diffuseColor.a) * 2.0));
  vec2 sewn = (thread - vec2(1180.0, 398.0)) / vec2(68.0, 110.0);
  vec2 within = step(vec2(0.0), sewn) * step(sewn, vec2(1.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uCrest, sewn).rgb * diffuseColor.g / CLOTH_GREY, within.x * within.y);
  float coarse = max(length(dFdx(thread)), length(dFdy(thread)));
  vec2 square = smoothstep(0.34, 0.5, abs(fract(thread / 7.0) - 0.5));
  diffuseColor.rgb *= 1.0
    + sin(thread.x * 2.1) * sin(thread.y * 2.1) * (0.1 * (cloth.x - both) + 0.17 * both) * (1.0 - smoothstep(0.5, 1.1, coarse))
    + (max(square.x, square.y) - 0.3) * 0.2 * (cloth.y - both) * (1.0 - smoothstep(1.2, 2.6, coarse));
#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  // O contorno segue a cor do pano e a forma do corpo: pelo relevo do pano, cada costura vira um fio claro no escuro.
  float lit = dot(diffuseColor.rgb, LUMA);
  totalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(nonPerturbedNormal, normalize(vViewPosition))), 4.0) * (0.01 + 0.067 * smoothstep(0.02, 0.13, lit));`)
      // Debaixo de telhado o boneco ficava preto na frente da parede acesa. A luz dele tem um piso, neutro para o azul do CT não
      // apagar na lâmpada amarela, e maior na cabeça. No sol a diferença não se vê.
      .replace('vec3 totalDiffuse = ', `float got = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, LUMA) / max(dot(diffuseColor.rgb, LUMA), 0.002);
  float least = LEAST_LIGHT * (0.8 + 0.2 * dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  #ifdef USE_MAP
  least *= vMapUv.x > 0.5 && vMapUv.y < (vMapUv.x > 0.75 ? 0.5 : 0.268) ? 1.5 : 1.0;
  #endif
  reflectedLight.indirectDiffuse += diffuseColor.rgb * (sqrt(got * got + least * least) - got);
  vec3 totalDiffuse = `);
  };
  material.customProgramCacheKey = () => 'rtm-operator-5';
  return material;
}

interface Arm { upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D }

/** O que o corpo faz além de andar. */
export interface BodyPose {
  /** 0 em pé, 1 agachado. */
  crouch: number;
  /** -1 a 1: passo de lado em relação ao olhar. Só o boneco desenhado usa. */
  strafe: number;
  /** Para onde o corpo anda em relação ao olhar, em radianos: 0 frente, positivo para a esquerda, ±π de costas. */
  move?: number;
  /** Direção do olhar no mundo. */
  yaw?: number;
  /** Plantando ou desarmando: arma guardada e as duas mãos na bomba, no chão à frente. */
  hands?: boolean;
  /** Velocidade no mundo, em m/s. Sem ela, vale `move` com a velocidade do `update`. */
  vx?: number;
  vz?: number;
  air?: boolean;
  scoped?: boolean;
  /** Cego pela flash. */
  blind?: boolean;
  /** A C4 no chão, nas unidades da cena: as mãos vão nela. */
  bomb?: { x: number; z: number } | null;
  /** Leva a C4: ela vai nas costas, e no chão à frente enquanto ele planta. */
  c4?: boolean;
}
const UPRIGHT: BodyPose = { crouch: 0, strafe: 0 };

/** O chão e as paredes em volta do corpo, nas unidades da cena. */
export interface Surroundings {
  /** Altura do piso sob o ponto, ou null sem piso por perto. */
  floor(x: number, y: number, z: number): number | null;
  /** Quanto há livre de parede a partir do ponto, nesta direção, até `far`. */
  room(x: number, y: number, z: number, dx: number, dz: number, far: number): number;
}

/** A C4 dos bonecos, a mesma para os dez. Chega depois deles. */
interface Charge { geometry: THREE.BufferGeometry | null; readonly material: THREE.Material }

/** A C4 num desenho só, com a cor de cada material no vértice. O teclado fica de fora: a esta distância ninguém o vê. */
export function bakeCharge(scene: THREE.Object3D): THREE.BufferGeometry {
  const paints: THREE.MeshStandardMaterial[] = [];
  scene.traverse((o) => { if (o instanceof THREE.Mesh) paints.push(o.material as THREE.MeshStandardMaterial); });
  return merge(bakedGeometry(scene).flatMap((g, i) => (paints[i].name === 'c4_key' ? [] : [paint(g, paints[i].color.getHex())])));
}

/** Presa no cinto, no meio das costas e embaixo da mochila: ponto do corpo em repouso, em metros, com a base encostada no pano. */
const CHARGE_WORN = { at: new THREE.Vector3(0, 0.985, -0.28), turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), size: 0.72 };
/** No chão ela fica do tamanho em que a partida a deixa. */
const CHARGE_LAID_SIZE = 1.3;

/** Osso e distância dele até o meio da parte, em metros do repouso. */
const SKULL = [B.head, 0, 0.1, 0.03] as const, RIBS = [B.chest, 0, 0.06, 0.02] as const, BELLY = [B.spine, 0, 0.04, 0.02] as const;
const THIGH_L = [B.thighL, 0, -0.24, 0.02] as const, THIGH_R = [B.thighR, 0, -0.24, 0.02] as const;

/** Um clone do soldado: esqueleto próprio, geometria e fotos divididas entre os dez. */
export class SoldierBody {
  readonly root: THREE.Object3D;
  readonly right: Arm;
  readonly left: Arm;
  readonly pose: SoldierPose;
  surroundings: Surroundings | null = null;
  private readonly bones: Skeleton;
  private readonly fall: Ragdoll;
  private readonly body: THREE.SkinnedMesh;
  private readonly ghosts: THREE.SkinnedMesh[] = [];
  private readonly assets: SoldierAssets;
  private readonly wardrobe: Wardrobe;
  private readonly vary: number;
  private readonly look: number;
  private side: Side = 'TR';
  private far = false;
  private xrayOn = false;
  /** Tamanho do metro na cena. Mudou (vista de cima), os pés recomeçam. */
  private scale = 0;
  private fresh = true;
  private readonly input: PoseInput = {
    dt: 0, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, crouch: 0, air: false, kneel: false, blade: 0, pitch: 0, scoped: false, bomb: false, bombX: 0, bombZ: 0, ground: (x, z, y) => this.floorAt(x, z, y),
  };
  /** Onde a C4 fica presa, a partir da junta da bacia. */
  private readonly belt: THREE.Vector3;
  private readonly land: Terrain = { ground: this.input.ground, room: (x, y, z, dx, dz, far) => this.roomTo(x, y, z, dx, dz, far) };

  /** `vary` (0 a 1) dá a cada um a sua respiração e o seu jeito de cair; `look` é a roupa, de 0 a 4. */
  constructor(assets: SoldierAssets, vary = 0.5, look = 0) {
    this.assets = assets;
    this.vary = vary;
    this.look = look;
    this.wardrobe = wardrobeOf(assets.gltf);
    this.root = cloneSkinned(this.wardrobe.bare);
    this.bones = new Skeleton(this.root, this.wardrobe.rest);
    this.belt = CHARGE_WORN.at.clone().sub(this.wardrobe.rest.bones[B.hips].at);
    this.pose = new SoldierPose(this.bones, vary);
    this.fall = new Ragdoll(this.bones);
    const body = (this.body = this.root.getObjectByName('corpo') as THREE.SkinnedMesh);
    body.frustumCulled = false;
    body.renderOrder = BODY_ORDER;
    // A silhueta usa a versão leve no mesmo esqueleto: segue a animação sem custo de pose.
    for (const pass of [0, 1] as const) {
      const ghost = new THREE.SkinnedMesh(this.wardrobe.far.TR[look], assets.xray.TR[pass]);
      ghost.name = 'xray';
      ghost.position.copy(body.position);
      ghost.quaternion.copy(body.quaternion);
      ghost.scale.copy(body.scale);
      ghost.bind(body.skeleton, body.bindMatrix);
      ghost.frustumCulled = false;
      ghost.renderOrder = 12 + pass;
      ghost.visible = false;
      body.parent!.add(ghost);
      this.ghosts.push(ghost);
    }
    const arm = (upper: number): Arm => ({ upper: this.bones.bone(upper), lower: this.bones.bone(upper + 1), hand: this.bones.bone(upper + 2) });
    this.right = arm(B.armR);
    this.left = arm(B.armL);
    this.setSide('TR');
  }

  setSide(side: Side): void {
    this.side = side;
    this.show();
  }

  /** Longe da câmera, a malha com um terço dos triângulos. */
  setFar(far: boolean): void {
    if (far === this.far) return;
    this.far = far;
    this.show();
  }

  setXray(on: boolean): void {
    this.xrayOn = on;
    this.show();
  }

  private show(): void {
    const { side, look, wardrobe, assets } = this;
    this.fall.bulk = LOOKS[side][look].wear.some((piece) => piece === 'pack' || piece === 'radio') ? 0.12 : 0;
    const material = assets.materials[side];
    this.body.geometry = (this.far ? wardrobe.far : wardrobe.near)[side][look];
    this.body.material = Array.isArray(material) ? material[look] : material as THREE.Material;
    this.ghosts.forEach((ghost, pass) => {
      ghost.geometry = wardrobe.far[side][look];
      ghost.material = assets.xray[side][pass];
      ghost.visible = this.xrayOn;
    });
  }

  /** Começa cada um em um ponto do ciclo, senão os dez respiram juntos. */
  desync(seconds: number): void {
    this.pose.desync(seconds);
    this.update(0, 0, 0, true);
  }

  /** Alcance do braço, do ombro ao pulso, nas unidades da cena. */
  get reach(): number {
    const { upper, fore } = this.bones.rest;
    return (upper + fore) * (this.scale || 1);
  }

  private floorAt(x: number, z: number, y: number): number {
    const { scale: s } = this;
    const found = this.surroundings?.floor(x * s, y * s, z * s) ?? null;
    return found === null ? this.input.y : found / s;
  }

  private roomTo(x: number, y: number, z: number, dx: number, dz: number, far: number): number {
    const { scale: s } = this;
    return this.surroundings ? this.surroundings.room(x * s, y * s, z * s, dx, dz, far * s) / s : far;
  }

  /** Onde o corpo está no mundo, em metros dele. */
  private locate(): void {
    const { input } = this;
    const { parent } = this.root;
    let scale = 1;
    input.x = input.y = input.z = input.yaw = 0;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      const e = parent.matrixWorld.elements;
      scale = Math.hypot(e[8], e[9], e[10]) || 1;
      input.x = e[12] / scale;
      input.y = e[13] / scale;
      input.z = e[14] / scale;
      input.yaw = Math.atan2(e[8], e[10]);
    }
    if (Math.abs(scale - this.scale) > scale * 1e-4) {
      this.scale = scale;
      this.fresh = true;
    }
  }

  /** `speed` em m/s. `laying`: a C4 dele está descendo para o chão, e as mãos vão com ela. */
  update(dt: number, speed: number, pitch: number, alive: boolean, pose: BodyPose = UPRIGHT, laying = false): void {
    const { input } = this;
    this.locate();
    if (!alive) {
      // Assentado, o corpo fica como está: nada a calcular até o round novo.
      if (this.fall.asleep) return;
      this.fall.step(dt, this.land, input);
      this.fall.apply(this.bones, input.yaw);
      return;
    }
    const heading = input.yaw + (pose.move ?? 0);
    input.dt = dt;
    input.vx = pose.vx ?? Math.sin(heading) * speed;
    input.vz = pose.vz ?? Math.cos(heading) * speed;
    input.crouch = pose.crouch;
    input.pitch = pitch;
    input.air = pose.air ?? false;
    input.scoped = pose.scoped ?? false;
    input.blind = pose.blind ?? false;
    input.kneel = pose.hands ?? false;
    input.bomb = laying || !!pose.bomb;
    input.belt = laying ? this.belt : null;
    if (laying) {
      input.bombX = 0;
      input.bombZ = LAID;
    } else if (pose.bomb) {
      const [dx, dz] = [pose.bomb.x / this.scale - input.x, pose.bomb.z / this.scale - input.z];
      const [s, c] = [Math.sin(input.yaw), Math.cos(input.yaw)];
      input.bombX = dx * c - dz * s;
      input.bombZ = dx * s + dz * c;
    }
    if (this.fresh) {
      this.fresh = false;
      this.pose.reset(input);
    }
    this.pose.update(input);
  }

  /** Bala no corpo, com o sentido dela no mundo. Sem sentido, ela veio de frente. */
  flinch(dx: number, dz: number, part: number, force: number): void {
    const [s, c] = [Math.sin(this.input.yaw), Math.cos(this.input.yaw)];
    if (dx || dz) this.pose.hit(dx * s + dz * c, dx * c - dz * s, part, force);
    else this.pose.hit(-1, 0, part, force);
  }

  /** O corpo solta, com o embalo de agora e o empurrão da bala no sentido (dx, dz) do mundo. */
  die(dx: number, dz: number, headshot: boolean, force: number): void {
    const { input } = this;
    this.locate();
    if (this.fresh) {
      // Nunca chegou a ficar de pé nesta cena: a queda parte da guarda, e não dos braços em T do modelo.
      input.dt = input.vx = input.vz = 0;
      this.pose.reset(input);
      this.pose.update(input);
    }
    this.fall.begin(this.bones, input, { vx: input.vx, vz: input.vz, dx, dz, headshot, force }, this.land, this.vary);
    // De pé outra vez no round novo, os pés começam do zero.
    this.fresh = true;
  }

  /** Quem entra em cena já morto aparece deitado, com a queda feita de uma vez. */
  settle(): void {
    for (let t = 0; t < 4 && !this.fall.asleep; t += 0.2) this.update(0.2, 0, 0, false);
  }

  /** Pulso direito no espaço do corpo. */
  palm(at: THREE.Vector3): void { at.copy(this.bones.at[B.handR]); }

  /** Meio da parte do corpo (0 cabeça, 1 peito, 2 barriga, 3 coxa), no espaço do corpo e na pose de agora. `left` escolhe a perna. */
  middle(part: number, left: boolean, out: THREE.Vector3): THREE.Vector3 {
    const { at, turn: turns } = this.bones;
    const [bone, x, y, z] = part === 0 ? SKULL : part === 1 ? RIBS : part === 2 ? BELLY : left ? THIGH_L : THIGH_R;
    return out.set(x, y, z).applyQuaternion(turns[bone]).add(at[bone]);
  }

  /** Prende a C4 no cinto, com o balanço do quadril. */
  wear(charge: THREE.Object3D): void {
    const { at, turn: turns } = this.bones;
    charge.position.copy(this.belt).applyQuaternion(turns[B.hips]).add(at[B.hips]);
    charge.quaternion.copy(turns[B.hips]).multiply(CHARGE_WORN.turn);
    charge.scale.setScalar(CHARGE_WORN.size);
  }

  /** A mão a leva do cinto ao chão, e ela pousa já no lugar e no giro em que a partida vai deixá-la. */
  lay(charge: THREE.Object3D): void {
    const { fetched, chargeAt } = this.pose;
    const u = ease(fetched);
    charge.position.copy(chargeAt);
    charge.quaternion.copy(this.bones.turn[B.hips]).multiply(CHARGE_WORN.turn).slerp(DROP.q.setFromAxisAngle(DROP.ahead.set(0, 1, 0), -this.input.yaw), u);
    charge.scale.setScalar(THREE.MathUtils.lerp(CHARGE_WORN.size, CHARGE_LAID_SIZE, u));
  }

  dispose(): void {
    this.body.skeleton.dispose();
    this.root.removeFromParent();
  }
}

export class PlayerModels {
  readonly material: THREE.MeshStandardMaterial;
  /** A cor do clube em cada lado e o remendo de cada jogador. */
  readonly clubs = new ClubWear(BANDED);
  private readonly library: WeaponLibrary;
  private readonly sides: Record<Side, SideGeometry> = { TR: buildSide('TR'), CT: buildSide('CT') };

  private readonly xray = createXrayMaterials();
  private readonly rigs: PlayerRig[] = [];
  private soldier: SoldierAssets | null = null;
  private readonly charge: Charge;
  private cloth: THREE.Material[] = [];
  private disposed = false;

  /**
   * `swapWhen` escolhe a hora da troca pelo soldado baixado: recebe os materiais novos e a troca.
   * Sem ele, troca assim que chega.
   */
  constructor(light: LightUniforms, library: WeaponLibrary, swapWhen?: (materials: THREE.Material[], swap: () => void) => void) {
    this.library = library;
    library.darken();
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }), light);
    for (const m of [this.material, ...library.surfaces()]) markVisible(m);
    this.charge = { geometry: null, material: this.material };
    void loadOpenModel('c4').then((gltf) => {
      if (gltf && !this.disposed) this.charge.geometry = bakeCharge(gltf.scene);
    });
    void loadOpenModel('soldier').then((gltf) => {
      if (gltf && !this.disposed) this.useSoldier(gltf, light, swapWhen);
    });
  }

  create(): PlayerRig {
    const rig = new PlayerRig(this.sides, this.material, this.library, this.xray, this.rigs.length % 2 ? 1 : -1, this.charge);
    this.rigs.push(rig);
    if (this.soldier) rig.adopt(this.dress(this.soldier, this.rigs.length - 1));
    return rig;
  }

  /** A manga do jogador `i`, para a câmera na cabeça dele: a camisa do boneco e a faixa do clube. */
  sleeveOf(side: Side, i: number): [shirt: number, club: THREE.Color] {
    return [LOOKS[side][i % LOOKS[side].length].top, this.clubs.sides[side][0].uClub.value];
  }

  /** O corpo do jogador `i`: cada um se veste, respira, anda e cai do seu jeito. */
  private dress(assets: SoldierAssets, i: number): SoldierBody {
    return new SoldierBody(assets, (0.13 + i * 0.618) % 1, i % LOOKS.TR.length);
  }

  /** Troca o boneco desenhado pelo soldado nos dez. Modelo inesperado: fica o desenho. */
  useSoldier(gltf: GLTF, light: LightUniforms, swapWhen?: (materials: THREE.Material[], swap: () => void) => void): void {
    const cloth = new Map<string, THREE.MeshStandardMaterial>();
    gltf.scene.traverse((o) => { if (o instanceof THREE.SkinnedMesh) cloth.set(o.name, o.material as THREE.MeshStandardMaterial); });
    // Antes de tocar nos bonecos: se um falhar, nenhum troca.
    let bodies: SoldierBody[];
    let materials: Record<Side, THREE.MeshStandardMaterial[]>;
    let assets: SoldierAssets;
    try {
      wardrobeOf(gltf);
      const tailor = (side: Side) => LOOKS[side].map((look, i) => uniformMaterial(cloth.get(look.body)!, look, side, light, this.clubs.sides[side][i]));
      materials = { TR: tailor('TR'), CT: tailor('CT') };
      assets = { gltf, materials, xray: this.xray };
      bodies = this.rigs.map((_, i) => this.dress(assets, i));
    } catch {
      return;
    }
    const all = [...materials.TR, ...materials.CT];
    for (const m of all) markVisible(m);
    this.cloth = all;
    const swap = () => {
      if (this.disposed) return;
      this.soldier = assets;
      this.rigs.forEach((rig, i) => {
        const body = bodies[i] ?? this.dress(assets, i);
        body.desync(i * 0.37);
        rig.adopt(body);
      });
    };
    if (swapWhen) swapWhen(all, swap);
    else swap();
  }

  dispose(): void {
    this.disposed = true;
    for (const rig of this.rigs) rig.dispose();
    for (const m of this.cloth) m.dispose();
    this.clubs.dispose();
    this.charge.geometry?.dispose();
    for (const s of Object.values(this.sides)) Object.values(s).forEach((g: THREE.BufferGeometry) => g.dispose());
    for (const m of Object.values(this.xray).flat()) m.dispose();
    this.material.dispose();
  }
}

/** Fim da coronha: o ponto mais de trás da arma, na altura do punho. Sem malha (ainda carregando), uma coronha de rifle padrão. */
export function buttOf(weapon: THREE.Object3D, right: readonly [number, number, number]): [number, number, number] {
  const box = new THREE.Box3().setFromObject(weapon);
  const z = box.isEmpty() || box.max.z < right[2] + 0.1 ? right[2] + 0.27 : box.max.z;
  return [0, right[1] * 0.6, z];
}

const PISTOLS: readonly WeaponModelId[] = ['Glock-18', 'USP-S', 'Desert Eagle'];
/**
 * Quanto a pistola cresce na mão do boneco, em grossura e em comprimento. No tamanho de verdade ela some dentro da luva a dez
 * metros, e quem assiste não sabe que o time está de eco.
 */
const HELD_SCALE: Partial<Record<WeaponModelId, readonly [thick: number, long: number]>> = { 'Glock-18': [1.1, 1.24], 'USP-S': [1.1, 1.2], 'Desert Eagle': [1.06, 1.14] };
/** Jeito de segurar cada arma. */
export function holdKind(id: WeaponModelId): HoldKind {
  if (id === 'KNIFE') return 'knife';
  if (id.startsWith('GRENADE_')) return 'grenade';
  if (id === 'AWP' || id === 'SSG 08') return 'sniper';
  if (PISTOLS.includes(id)) return 'pistol';
  return weaponGrip(id).stock ? 'rifle' : 'smg';
}

/** Meio do carregador no espaço da arma, para a mão que recarrega. */
function magOf(held: Partial<Weapon3D>, right: readonly [number, number, number]): [number, number, number] {
  const box = held.mag ? new THREE.Box3().setFromObject(held.mag) : null;
  if (!box || box.isEmpty()) return [0, right[1] - 0.06, right[2] - 0.12];
  return [(box.min.x + box.max.x) / 2, box.min.y + 0.05, (box.min.z + box.max.z) / 2];
}

/** Queda do boneco desenhado, em segundos. Na cabeça o corpo apaga na hora. */
const COLLAPSE_SECONDS = { body: 0.78, head: 0.6 };
/** Cede no mesmo quadro da bala e freia no fim. */
const give = (t: number) => { const x = Math.min(1, Math.max(0, t)); return 1 - (1 - x) ** 2; };
const smooth = (v: number) => THREE.MathUtils.smoothstep(v, 0, 1);
/** Meia espessura da arma deitada, em metros. */
const GUN_THICK = 0.035;
const DROP = { q: new THREE.Quaternion(), at: new THREE.Vector3(), ahead: new THREE.Vector3() };

/** O que derrubou o jogador. */
export interface DeathBlow {
  headshot: boolean;
  /** Sentido da bala no mundo, em radianos. Sem ele, o corpo cai para `yaw` de `fallTowards`. */
  push?: number;
  /** 1 no rifle, mais na AWP, menos na pistola. */
  force?: number;
}

export class PlayerRig {
  readonly group = new THREE.Group();
  private readonly library: WeaponLibrary;
  private readonly sides: Record<Side, SideGeometry>;
  private readonly upper = new THREE.Group();
  private readonly torso: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly legs: THREE.Mesh[];
  private readonly hand = new THREE.Group();
  private side: Side | null = null;
  private weapon: WeaponModelId | null = null;
  private held: Weapon3D | null = null;
  /** A arma que acabou de sair, ainda na mão que desce. */
  private leaving: THREE.Object3D | null = null;
  /** Fim da coronha no espaço da arma: [x, y, z]. */
  private butt: [number, number, number] = [0, -0.03, 0.27];
  private hold: Hold | null = null;
  /** Repouso das partes que andam. */
  private readonly magRest = new THREE.Vector3();
  private readonly magAway = new THREE.Vector3();
  private readonly slideRest = new THREE.Vector3();
  private soldier: SoldierBody | null = null;
  private around: Surroundings | null = null;
  private stride = 0;
  private kick = 0;
  /** 0 em pé, 1 caído. */
  private fallen = 0;
  private xrayOn = false;
  private readonly xray: XrayMaterials;
  private readonly ghosts: THREE.Mesh[];
  /** Lado para onde ele rola ao cair. */
  private readonly roll: 1 | -1;
  /** Quanto o boneco desenhado gira ao cair, para achar chão livre atrás dele. */
  private fallYaw = 0;
  private blow: DeathBlow = { headshot: false };
  private readonly dropSpeed = new THREE.Vector3();
  private dropYaw = 0;
  private dropSpin = 0;
  /** A mão ainda segura a arma por este tempo depois do tiro. */
  private grasp = 0;
  /** Arma em relação à mão direita, enquanto ela segura. */
  private readonly graspAt = new THREE.Vector3();
  private readonly charge: Charge | null;
  /** A C4 deste boneco, feita na primeira vez que ele a leva. */
  private worn: THREE.Mesh | null = null;

  constructor(sides: Record<Side, SideGeometry>, material: THREE.Material, library: WeaponLibrary, xray: XrayMaterials, roll: 1 | -1 = 1, charge: Charge | null = null) {
    this.charge = charge;
    this.xray = xray;
    this.roll = roll;
    this.sides = sides;
    this.library = library;
    this.torso = new THREE.Mesh(sides.TR.torso, material);
    this.head = new THREE.Mesh(sides.TR.head, material);
    this.legs = [-0.095, 0.095].map((x) => {
      const leg = new THREE.Mesh(sides.TR.leg, material);
      leg.position.set(x, 0.95, 0);
      return leg;
    });
    // A arma aponta para -Z no próprio espaço; o boneco olha para +Z.
    this.hand.position.set(-0.06, 1.3, 0.27);
    this.hand.rotation.y = Math.PI;
    this.upper.add(this.torso, this.head, this.hand);
    this.ghosts = [this.torso, this.head, ...this.legs].flatMap((mesh) => {
      mesh.renderOrder = BODY_ORDER;
      return ([0, 1] as const).map((pass) => {
        const ghost = new THREE.Mesh(mesh.geometry, xray.TR[pass]);
        ghost.name = 'xray';
        ghost.renderOrder = 12 + pass;
        ghost.visible = false;
        mesh.add(ghost);
        return ghost;
      });
    });
    this.group.add(this.upper, ...this.legs);
  }

  /** Piso e paredes de verdade: o pé acompanha a rampa e o corpo assenta nela. */
  setSurroundings(around: Surroundings): void {
    this.around = around;
    if (this.soldier) this.soldier.surroundings = around;
  }

  /** Silhueta visível através da parede. Morto nunca aparece. */
  setXray(on: boolean): void {
    this.xrayOn = on;
    this.showXray();
  }

  private showXray(): void {
    const on = this.xrayOn && this.fallen === 0;
    for (const ghost of this.ghosts) ghost.visible = on;
    this.soldier?.setXray(on);
  }

  /** Como ele vai cair. `yaw` é a direção livre para o corpo tombar de costas, em radianos a partir da frente dele. */
  fallTowards(yaw: number, headshot = false, blow: Omit<DeathBlow, 'headshot'> = {}): void {
    this.fallYaw = yaw;
    this.blow = { ...blow, headshot };
  }

  /** Tomou tiro e ficou de pé: o corpo reage no sentido da bala (dx, dz no mundo), na parte que ela pegou. */
  flinch(dx = 0, dz = 0, part = 1, damage = 30): void {
    this.kick = 1;
    // Fogo queima várias vezes por segundo: cada uma é só um arrepio.
    const force = part < 0 && !dx && !dz ? 0.25 : THREE.MathUtils.clamp(0.55 + damage / 60, 0.6, 1.45);
    if (this.soldier && this.fallen === 0) this.soldier.flinch(dx, dz, part, force);
  }

  setSide(side: Side): void {
    if (side === this.side) return;
    this.side = side;
    const g = this.sides[side];
    this.torso.geometry = g.torso;
    this.head.geometry = g.head;
    for (const leg of this.legs) leg.geometry = g.leg;
    this.ghosts.forEach((ghost, i) => {
      ghost.geometry = [g.torso, g.head, g.leg, g.leg][i >> 1];
      ghost.material = this.xray[side][i % 2];
    });
    this.soldier?.setSide(side);
  }

  /** Veste o soldado animado. A arma sai do boneco desenhado e passa a ser seguida pelas mãos dele. */
  adopt(soldier: SoldierBody): void {
    this.soldier = soldier;
    soldier.surroundings = this.around;
    if (this.side) soldier.setSide(this.side);
    if (this.hold) soldier.pose.setHold(this.hold);
    this.torso.visible = this.head.visible = false;
    for (const leg of this.legs) leg.visible = false;
    this.group.add(soldier.root);
    // Quem já morreu largou a arma: só o corpo entra, deitado.
    if (this.fallen > 0) {
      const towards = this.bulletYaw();
      soldier.die(Math.sin(towards), Math.cos(towards), this.blow.headshot, this.blow.force ?? 1);
      soldier.settle();
    } else this.group.add(this.hand);
    this.showXray();
  }

  /** Sentido da bala no mundo; sem ele, o corpo tomba para o lado livre. */
  private bulletYaw(): number {
    const e = this.group.matrixWorld.elements;
    return this.blow.push ?? Math.atan2(e[8], e[10]) + this.fallYaw + Math.PI;
  }

  setFar(far: boolean): void {
    this.soldier?.setFar(far);
  }

  get animated(): boolean {
    return this.soldier !== null;
  }

  /** Meio da parte do corpo que a bala pegou, no mundo e na pose desenhada. */
  spot(part: number, left: boolean, out: THREE.Vector3): THREE.Vector3 {
    if (this.soldier) this.soldier.middle(part, left, out);
    else out.set(0, part === 0 ? 1.66 : part === 1 ? 1.32 : part === 2 ? 1.02 : 0.6, 0);
    return this.group.localToWorld(out);
  }

  /** Ponta do cano no mundo. */
  muzzle(out: THREE.Vector3): THREE.Vector3 | null {
    return this.held && this.hand.visible ? this.held.muzzle.getWorldPosition(out) : null;
  }

  dispose(): void {
    this.soldier?.dispose();
    this.soldier = null;
  }

  setWeapon(id: WeaponModelId): void {
    if (id === this.weapon) return;
    this.weapon = id;
    const old = this.held;
    this.hand.clear();
    const held = this.library.create(id);
    this.held = held;
    const { right, left } = weaponGrip(id);
    // Cresce a partir de onde o punho encosta entre o polegar e o indicador: a mão fica logo abaixo do ferrolho, como na arma de verdade.
    const [thick, long] = HELD_SCALE[id] ?? [1, 1];
    held.group.scale.set(thick, thick, long);
    held.group.position.y = 0.01 * (1 - thick);
    held.group.updateMatrixWorld(true);
    this.butt = buttOf(held.group, right);
    this.hold = { kind: holdKind(id), right, left, butt: this.butt, mag: magOf(held, right), swap: SPECS[id].reload, id };
    if (held.mag) this.magRest.copy(held.mag.position);
    if (held.slide) this.slideRest.copy(held.slide.position);
    held.group.traverse((part) => { part.renderOrder = part instanceof THREE.Mesh ? BODY_ORDER : 0; });
    this.hand.add(held.group);
    this.soldier?.pose.setHold(this.hold);
    // A que sai ainda vai na mão até o quadril.
    this.leaving?.removeFromParent();
    this.leaving = old && this.soldier?.pose.stowing ? old.group : null;
    if (this.leaving) this.group.add(this.leaving);
  }

  /** `strength` 1 é o coice normal da arma. */
  shoot(strength = 1): void {
    this.kick = 1;
    this.soldier?.pose.shoot(strength);
  }

  /** Troca o carregador, no tempo da arma. */
  reload(seconds: number): void {
    this.soldier?.pose.reload(seconds);
  }

  /** A granada sai da mão daqui a `seconds`: o braço vai para trás antes. */
  throwIn(seconds: number): void {
    this.soldier?.pose.throwIn(seconds);
  }

  /** A C4 nas costas de quem a leva; de joelhos para plantar, no chão à frente. */
  private bear(soldier: SoldierBody, on: boolean, kneeling = false): void {
    if (on && !this.worn && this.charge?.geometry) {
      this.worn = new THREE.Mesh(this.charge.geometry, this.charge.material);
      this.worn.renderOrder = BODY_ORDER;
      this.group.add(this.worn);
    }
    if (!this.worn) return;
    this.worn.visible = on;
    // Desistiu de plantar: ela volta para o cinto quando ele já está quase de pé.
    if (on) soldier[soldier.pose.fetched > 0 && (kneeling || soldier.pose.kneel > 0.5) ? 'lay' : 'wear'](this.worn);
  }

  /** Arma, carregador e ferrolho onde a pose pôs. */
  private carry({ pose }: SoldierBody): void {
    const { hand, held, leaving } = this;
    // Trocando de arma, a que sai desce na mão; indo para a bomba, é a mesma que desce.
    const { stowing } = pose;
    if (leaving && !stowing) {
      leaving.removeFromParent();
      this.leaving = null;
    }
    const own = stowing && !leaving;
    hand.visible = pose.armed || own;
    hand.position.copy(own ? pose.oldAt : pose.weaponAt);
    hand.quaternion.copy(own ? pose.oldTurn : pose.weaponTurn);
    if (stowing && leaving) {
      leaving.position.copy(pose.oldAt);
      leaving.quaternion.copy(pose.oldTurn);
    }
    if (!held) return;
    if (held.mag) {
      held.mag.position.copy(this.magRest).applyQuaternion(pose.magTurn).add(this.magAway.copy(pose.magOffset).divide(held.group.scale));
      held.mag.quaternion.copy(pose.magTurn);
      held.mag.visible = !pose.magGone;
    }
    if (held.slide) {
      held.slide.position.copy(this.slideRest);
      held.slide.position.z += pose.boltPull;
      held.slide.rotation.z = pose.boltLift * 0.6;
    }
  }

  /** A arma escapa da mão com o embalo do corpo, bate no piso e deita de lado, na inclinação dele. */
  private dropWeapon(dt: number, first: boolean): void {
    const { hand, dropSpeed: v, group } = this;
    if (first) {
      group.attach(hand);
      this.letGo(v.set(-this.roll * 0.7, 0.9, 0.9));
    }
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      v.y -= 12.5 * h;
      hand.position.addScaledVector(v, h);
      this.dropYaw += this.dropSpin * h;
      const floor = this.floorUnder(hand.position.x, hand.position.y, hand.position.z) + GUN_THICK;
      if (hand.position.y > floor) continue;
      hand.position.y = floor;
      v.set(v.x * 0.4, v.y < -1.2 ? -v.y * 0.22 : 0, v.z * 0.4);
      this.dropSpin *= 0.4;
    }
    // Deitada, ela acompanha a rampa: mede o piso na ponta e na coronha.
    const [s, c] = [Math.sin(this.dropYaw), Math.cos(this.dropYaw)];
    const near = hand.position.y < this.floorUnder(hand.position.x, hand.position.y, hand.position.z) + 0.3;
    const slope = near ? Math.atan2(this.floorUnder(hand.position.x - s * 0.3, hand.position.y, hand.position.z - c * 0.3) - this.floorUnder(hand.position.x + s * 0.3, hand.position.y, hand.position.z + c * 0.3), 0.6) : 0;
    turn(DROP.q, this.dropYaw, THREE.MathUtils.clamp(slope, -0.7, 0.7), (this.roll * Math.PI) / 2);
    hand.quaternion.slerp(DROP.q, 1 - Math.exp(-dt * 10));
  }

  /** Nos primeiros instantes a arma ainda vai na mão que cai, com o cano pesando para baixo. */
  private clutch(soldier: SoldierBody, dt: number): void {
    const { hand, dropSpeed: v } = this;
    v.copy(hand.position);
    soldier.palm(DROP.at);
    hand.quaternion.premultiply(DROP.q.setFromAxisAngle(DROP.ahead.set(1, 0, 0).applyQuaternion(hand.quaternion), -2.6 * dt));
    hand.position.copy(this.graspAt).applyQuaternion(hand.quaternion).add(DROP.at);
    this.grasp -= dt;
    if (this.grasp > 0) return;
    v.sub(hand.position).multiplyScalar(-1 / Math.max(dt, 1e-3)).clampLength(0, 2.6);
    // Quatro quilos: o braço que voa não joga o rifle para o alto.
    v.y = Math.min(v.y, 0);
    this.letGo(v);
  }

  private letGo(speed: THREE.Vector3): void {
    this.dropSpeed.copy(speed);
    const barrel = DROP.at.set(0, 0, -1).applyQuaternion(this.hand.quaternion);
    this.dropYaw = Math.atan2(-barrel.x, -barrel.z);
    this.dropSpin = this.roll * 2.4;
  }

  /** Altura do piso sob um ponto do grupo, no espaço do grupo. */
  private floorUnder(x: number, y: number, z: number): number {
    if (!this.around) return 0;
    const at = this.group.localToWorld(DROP.ahead.set(x, y, z));
    const found = this.around.floor(at.x, at.y, at.z);
    return found === null ? 0 : (found - this.group.matrixWorld.elements[13]) / this.group.matrixWorld.elements[5];
  }

  /** Boneco desenhado: joelhos dobram, o tronco desce e tomba girando no quadril. */
  private collapseDrawn(t: number): void {
    const buckle = give(t / 0.4);
    const fall = smooth((t - 0.1) / 0.9);
    const tilt = -1.45 * fall + 0.25 * buckle * (1 - fall);
    const hips = 0.95 - 0.4 * buckle - 0.39 * fall;
    this.group.rotation.y = this.fallYaw * smooth(t);
    this.upper.rotation.set(tilt, this.roll * 0.35 * fall, this.roll * 0.16 * fall);
    this.upper.position.set(0, hips - 0.95 * Math.cos(tilt), -0.95 * Math.sin(tilt));
    this.legs.forEach((leg, i) => {
      leg.position.y = hips;
      leg.rotation.x = -(i ? 1.1 : 0.8) * buckle * (1 - fall) - (i ? 1.35 : 1.5) * fall;
      leg.rotation.z = (i ? 0.3 : -0.14) * fall;
    });
  }

  /** `speed` 0..1 da corrida; `metres` é a velocidade em m/s, para o passo casar com o chão. */
  update(dt: number, speed: number, pitch: number, alive: boolean, metres = speed * 5.72, pose: BodyPose = UPRIGHT): void {
    this.stride += dt * speed * 10.5;
    this.kick = Math.max(0, this.kick - dt * 7);
    const before = this.fallen;
    this.fallen = alive ? 0 : Math.min(1, before + dt / COLLAPSE_SECONDS[this.blow.headshot ? 'head' : 'body']);
    if ((before === 0) !== (this.fallen === 0)) this.showXray();
    if (this.fallen > 0) {
      if (this.soldier) {
        if (before === 0) this.release(this.soldier);
        this.bear(this.soldier, false);
        this.soldier.update(dt, 0, pitch, false);
      } else this.collapseDrawn(this.fallen);
      if (this.soldier && this.grasp > 0) this.clutch(this.soldier, dt);
      else this.dropWeapon(dt, before === 0);
      return;
    }
    if (before > 0) this.stand();
    if (this.soldier) {
      const c4 = !!pose.c4 && !!this.charge?.geometry;
      this.soldier.update(dt, metres, pitch, true, pose, c4 && !!pose.hands);
      this.bear(this.soldier, c4, !!pose.hands);
      this.carry(this.soldier);
      return;
    }
    const { crouch, strafe } = pose;
    const swing = Math.sin(this.stride) * 0.62 * speed;
    this.legs.forEach((leg, i) => {
      leg.position.y = 0.95 - crouch * 0.1;
      leg.rotation.set((i ? -swing : swing) - crouch * (i ? -0.55 : 0.75), 0, strafe * 0.12);
    });
    this.upper.position.set(0, Math.abs(Math.cos(this.stride)) * 0.03 * speed - crouch * 0.24, 0);
    this.upper.rotation.set(0.06 + speed * 0.1 + crouch * 0.12 - pitch * 0.35 - this.kick * 0.09, 0, strafe * 0.08);
    this.hand.position.z = 0.27 - this.kick * 0.06;
  }

  /** O corpo solta no sentido da bala. */
  private release(soldier: SoldierBody): void {
    const { force = 1, headshot } = this.blow;
    const towards = this.bulletYaw();
    // Morreu no meio da troca: quem cai é a arma que ia entrar.
    this.leaving?.removeFromParent();
    this.leaving = null;
    this.hand.visible = !soldier.pose.thrown;
    this.grasp = headshot ? 0.1 : 0.24;
    soldier.palm(DROP.at);
    this.graspAt.copy(this.hand.position).sub(DROP.at).applyQuaternion(DROP.q.copy(this.hand.quaternion).invert());
    soldier.die(Math.sin(towards), Math.cos(towards), headshot, force);
  }

  /** Round novo: corpo de pé e arma de volta à mão. */
  private stand(): void {
    this.group.rotation.y = this.fallYaw = 0;
    (this.soldier ? this.group : this.upper).add(this.hand);
    this.hand.position.set(-0.06, 1.3, 0.27);
    this.hand.rotation.set(0, Math.PI, 0);
    this.hand.scale.setScalar(1);
  }

  get down(): boolean {
    return this.fallen > 0;
  }
}
