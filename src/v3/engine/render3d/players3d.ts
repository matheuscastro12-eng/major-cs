// Os dez jogadores, em metros. O corpo é o operators.glb (Microsoft Rocketbox, MIT, montado por scripts/build-operators.mjs);
// até ele chegar, ou sem rede, vale o boneco desenhado aqui mesmo: colete, capacete e pernas que andam.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Side } from '../../types.ts';
import { patchMaterial } from './environment.ts';
import type { LightUniforms } from './environment.ts';
import { loadOpenModel } from './openModels.ts';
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
/** Tecido preto some em parede escura: o CT ganha luz e um tom de marinho. O TR fica neutro: a roupa dele já sai escura de `trOutfit`. */
const CLOTH: Record<Side, { tint: number; lift: number }> = { CT: { tint: 0xc9d8f2, lift: 1.75 }, TR: { tint: 0xd9d4c6, lift: 0.95 } };
/** Silhueta por trás da parede, como no GOTV. */
const XRAY: Record<Side, number> = { CT: 0x5b9cf5, TR: 0xf0a030 };
/** m/s em que o pé não escorrega em cada clipe, medidos no tornozelo e no dedão durante o apoio (Walk dura 1,03 s; Run, 0,7 s). */
export const CLIP_SPEED = { Walk: 1.55, Run: 4.0 } as const;
const GAITS = ['Idle', 'Walk', 'Run'] as const;
type Gait = (typeof GAITS)[number];

/** Peso de cada clipe para uma velocidade em m/s. Soma sempre 1. */
export function gaitWeights(speed: number): Record<Gait, number> {
  const walk = THREE.MathUtils.smoothstep(speed, 0.15, 1.2);
  // O trote entra antes da corrida cheia: de lado (3,6 m/s) já é corrida, senão a passada de andar não cobre o chão.
  const run = THREE.MathUtils.smoothstep(speed, 2.6, 3.6);
  return { Idle: 1 - walk, Walk: walk * (1 - run), Run: walk * run };
}

/** Quanto acelerar um clipe sozinho para o pé acompanhar o chão. */
export const clipRate = (gait: 'Walk' | 'Run', speed: number): number => THREE.MathUtils.clamp(speed / CLIP_SPEED[gait], 0.5, 2.2);

/**
 * Ciclos de passada por segundo com Walk e Run tocando juntos, na mesma fase: a passada é a média das duas pelo peso,
 * e o pé de apoio anda para trás na velocidade do corpo. Os dois clipes pisam com o pé esquerdo em ~30% do ciclo.
 */
export function strideRate(speed: number, walkSeconds: number, runSeconds: number): number {
  const w = gaitWeights(speed);
  const moving = w.Walk + w.Run;
  if (moving < 1e-3) return 1 / walkSeconds;
  const stride = (w.Walk * CLIP_SPEED.Walk * walkSeconds + w.Run * CLIP_SPEED.Run * runSeconds) / moving;
  return Math.max(0.45, speed / stride);
}

interface SoldierAssets { gltf: GLTF; materials: Record<Side, THREE.MeshStandardMaterial>; xray: XrayMaterials; kit?: Kit }

// ─── Equipamento ─────────────────────────────────────────────────────────────

/** Colete, porta-carregadores e coldre: uma malha por lado, dividida pelos dez, pele no mesmo esqueleto do corpo. */
export interface Kit { geometry: Record<Side, THREE.BufferGeometry>; material: THREE.MeshStandardMaterial }

/** Triângulos no máximo por soldado. */
export const KIT_TRIANGLES = 600;

type KitPart = 'carrier' | 'pouch' | 'mag' | 'strap' | 'radio' | 'holster' | 'grip';
const KIT_COLORS: Record<Side, Record<KitPart, number>> = {
  // CT: placa e bolsas cinza-azuladas, como o colete do SAS/GSG-9 do CS2; o TR leva chest rig cáqui com carregadores de AK.
  CT: { carrier: 0x343c48, pouch: 0x2a313b, mag: 0x121314, strap: 0x23282f, radio: 0x18191b, holster: 0x161718, grip: 0x0d0d0e },
  TR: { carrier: 0x3e3b2b, pouch: 0x37352a, mag: 0x2b1f17, strap: 0x2c2a21, radio: 0x1d1d1a, holster: 0x232220, grip: 0x101010 },
};

type P3 = readonly [number, number, number];

/**
 * Bloco de seis faces a partir dos oito cantos, em centímetros do esqueleto em repouso (X direita, Y frente, Z cima).
 * Ordem: base (z baixo) esquerda-trás, direita-trás, direita-frente, esquerda-frente; depois o topo, na mesma ordem.
 */
function hexa(c: readonly P3[]): THREE.BufferGeometry {
  const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const position: number[] = [];
  for (const [a, b, d, e] of faces) for (const i of [a, b, d, a, d, e]) position.push(...c[i]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Caixa alinhada: centro, meia largura (x), meia profundidade (y) e meia altura (z), com a frente `lean` cm mais para trás no topo. */
function box([x, y, z]: P3, [w, d, h]: P3, lean = 0): THREE.BufferGeometry {
  const at = (sx: number, sy: number, sz: number): P3 => [x + sx * w, y + sy * d - (sz > 0 ? lean : 0), z + sz * h];
  return hexa([at(-1, -1, -1), at(1, -1, -1), at(1, 1, -1), at(-1, 1, -1), at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)]);
}

/**
 * Monta o equipamento de um lado. `bones` dá o índice de cada osso no esqueleto; cada vértice segue o osso da altura dele,
 * misturando Spine1 e Spine2 no peito para o colete dobrar com o tronco.
 */
export function buildKit(side: Side, bones: (name: string) => number): THREE.BufferGeometry {
  const color = KIT_COLORS[side];
  const parts: [THREE.BufferGeometry, KitPart, 'torso' | 'thigh'][] = [];
  const add = (g: THREE.BufferGeometry, part: KitPart, on: 'torso' | 'thigh' = 'torso') => parts.push([g, part, on]);
  const ct = side === 'CT';
  // Placa da frente, um palmo acima do umbigo até o peito, inclinada como o tronco.
  add(box([0, 4.6, 123], [ct ? 13.5 : 12.5, 1.6, 13.5], 6.5), 'carrier');
  // Só o CT leva placa nas costas; o chest rig do TR fica preso por alças.
  if (ct) add(box([0, -34, 125], [11.5, 1.2, 10.5], -1), 'carrier');
  // Alças por cima dos ombros, da placa da frente à de trás.
  for (const x of [-10.5, 10.5]) {
    add(hexa([[x - 2.6, -3, 135], [x + 2.6, -3, 135], [x + 2.6, 0, 136], [x - 2.6, 0, 136], [x - 2.6, -10, 148.5], [x + 2.6, -10, 148.5], [x + 2.6, -6, 147.5], [x - 2.6, -6, 147.5]]), 'strap');
    add(hexa([[x - 2.6, -30, 140], [x + 2.6, -30, 140], [x + 2.6, -10, 148.5], [x - 2.6, -10, 148.5], [x - 2.6, -33, 142.5], [x + 2.6, -33, 142.5], [x + 2.6, -11, 151], [x - 2.6, -11, 151]]), 'strap');
  }
  // Três porta-carregadores na frente, com o carregador saindo por cima (no TR, de AK: mais alto e inclinado).
  for (const x of [-9.4, 0, 9.4]) {
    add(box([x * 0.92, 7.6, 116], [3.6, 1.7, 6], 0.8), 'pouch');
    add(box([x * 0.92, ct ? 7.2 : 7.8, ct ? 123.4 : 124.4], [ct ? 2.7 : 2.9, 1, ct ? 1.6 : 2.6], ct ? 0.4 : -1.2), 'mag');
  }
  // Rádio na faixa esquerda, com antena subindo atrás do ombro.
  add(box([-23.5, -12, 120], [2.4, 4, 6.5]), 'radio');
  add(box([-22, -15, 136], [0.45, 0.45, 13]), 'grip');
  // Coldre na coxa direita, com a coronha da pistola e a correia até o cinto.
  add(box([18.6, -10.5, 69], [2.1, 5.2, 8.5]), 'holster', 'thigh');
  add(box([18.4, -11.5, 80.5], [1.6, 3.4, 3.2], -1), 'grip', 'thigh');
  add(box([17.2, -10.5, 86], [1.4, 1.8, 5.5]), 'strap', 'thigh');
  add(hexa([[14, -19, 66], [19.2, -17, 66], [19.2, -3, 66], [14, -1, 66], [14, -19, 68.5], [19.2, -17, 68.5], [19.2, -3, 68.5], [14, -1, 68.5]]), 'strap', 'thigh');
  const [spine1, spine2, thigh] = [bones('Spine1'), bones('Spine2'), bones('RightUpLeg')];
  const geometry = mergeGeometries(parts.map(([g, part, on]) => {
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(color[part]);
    const tint = new THREE.Color();
    const colors = new Float32Array(n * 3);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // Sombra de contato barata: a base de cada peça um pouco mais escura que o topo.
      tint.copy(c).multiplyScalar(0.72 + 0.28 * (g.getAttribute('position').getZ(i) - min.z) / Math.max(1e-3, max.z - min.z));
      colors.set([tint.r, tint.g, tint.b], i * 3);
      if (on === 'torso') {
        const k = THREE.MathUtils.clamp((g.getAttribute('position').getZ(i) - 116) / 15, 0, 1);
        index.set([spine1, spine2, 0, 0], i * 4);
        weight.set([1 - k, k, 0, 0], i * 4);
      } else {
        index.set([thigh, 0, 0, 0], i * 4);
        weight.set([1, 0, 0, 0], i * 4);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    return g;
  }), false);
  parts.forEach(([g]) => g.dispose());
  return geometry;
}

/** O equipamento dos dois lados, no esqueleto do soldado. Sem o corpo do TR no modelo, sem equipamento. */
function createKit(gltf: GLTF, light: LightUniforms): Kit | undefined {
  const body = gltf.scene.getObjectByName('TR');
  if (!(body instanceof THREE.SkinnedMesh)) return undefined;
  const bones = (name: string) => {
    const i = body.skeleton.bones.findIndex((b) => b.name === `mixamorig${name}`);
    if (i < 0) throw new Error(`Soldado sem o osso ${name}.`);
    return i;
  };
  const material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, side: THREE.DoubleSide }), light);
  material.customProgramCacheKey = () => 'rtm-kit-1';
  markVisible(material);
  return { geometry: { TR: buildKit('TR', bones), CT: buildKit('CT', bones) }, material };
}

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

/**
 * Uniforme do TR sobre a foto do Rocketbox (UV com v de cima para baixo, como no glTF): colete caramelo vira oliva quase preto,
 * calça marrom vira cáqui escuro e a bota clara escurece. Manga verde, balaclava, equipamento e pele (mãos e olhos) ficam.
 * Recebe e devolve sRGB de 0 a 1.
 */
export function trOutfit(r: number, g: number, b: number, u: number, v: number): [number, number, number] {
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // A mão direita encosta no calcanhar da bota no atlas (u 0,376 a 0,395): ali só é pele o que for claro ou rosado.
  const hands = v > 0.83 && (u < 0.106 || (u > 0.376 && u < 0.5 && (u > 0.395 || lum > 0.55 || r - g > 0.16)));
  // Só a metade esquerda do atlas é roupa; o tecido quente é o que muda (a camiseta e a manga são verdes).
  if (hands || u >= 0.5 || r - b < 0.06 || g >= r) return [r, g, b];
  const tone = (base: readonly [number, number, number], ref: number, gain: number): [number, number, number] => {
    const k = Math.min(1.25, (lum / ref) ** gain);
    return [base[0] * k, base[1] * k, base[2] * k];
  };
  if (v > 0.68) return tone([0.1, 0.085, 0.07], 0.45, 0.9); // bota
  if (u > 0.14 && u < 0.36) return tone([0.15, 0.16, 0.11], 0.62, 1.2); // colete
  return tone([0.3, 0.27, 0.19], 0.2, 0.8); // calça
}

/** Aplica `trOutfit` na foto uma vez, num canvas. Sem DOM (node) ou sem imagem, devolve a foto como veio. */
function recolorTr(map: THREE.Texture | null): THREE.Texture | null {
  const image = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!map || !image?.width || typeof document === 'undefined') return map;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return map;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const { width, height } = canvas;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b] = trOutfit(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, (x + 0.5) / width, v);
      data[i] = r * 255;
      data[i + 1] = g * 255;
      data[i + 2] = b * 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const out = map.clone();
  out.image = canvas;
  out.needsUpdate = true;
  out.userData.recolored = true;
  return out;
}

/** Roupa da foto, com a luz do mapa e um contorno discreto que solta o corpo do fundo. */
function uniformMaterial(source: THREE.MeshStandardMaterial, side: Side, light: LightUniforms): THREE.MeshStandardMaterial {
  const { tint, lift } = CLOTH[side];
  const material = patchMaterial(new THREE.MeshStandardMaterial({
    map: side === 'TR' ? recolorTr(source.map) : source.map, normalMap: source.normalMap, roughness: 0.84, metalness: 0, color: new THREE.Color(tint).multiplyScalar(lift),
  }), light);
  const lit = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    lit.call(material, shader, renderer);
    shader.uniforms.uRim = { value: new THREE.Color(RIM[side]) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0) * 0.07;`);
  };
  material.customProgramCacheKey = () => 'rtm-operator-1';
  return material;
}

interface Arm { upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D }

const IK = {
  a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), axis: new THREE.Vector3(), pole: new THREE.Vector3(), elbow: new THREE.Vector3(),
  q: new THREE.Quaternion(), parent: new THREE.Quaternion(), world: new THREE.Quaternion(),
};

/** Gira um osso, no mundo, da direção `from` para `to`. */
function swing(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  IK.q.setFromUnitVectors(from.normalize(), to.normalize());
  bone.parent!.getWorldQuaternion(IK.parent);
  bone.getWorldQuaternion(IK.world);
  bone.quaternion.copy(IK.parent.invert().multiply(IK.q.multiply(IK.world)));
  bone.updateMatrixWorld(true);
}

/** Cinemática inversa de dois ossos: o pulso chega em `target` (mundo) e o cotovelo dobra para `pole`. */
export function reachWith(arm: Arm, target: THREE.Vector3, pole: THREE.Vector3): void {
  const { a, b, c, axis, elbow } = IK;
  a.setFromMatrixPosition(arm.upper.matrixWorld);
  b.setFromMatrixPosition(arm.lower.matrixWorld);
  c.setFromMatrixPosition(arm.hand.matrixWorld);
  const [l1, l2] = [a.distanceTo(b), b.distanceTo(c)];
  axis.copy(target).sub(a);
  const d = THREE.MathUtils.clamp(axis.length(), Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.998);
  axis.normalize();
  const bend = IK.pole.copy(pole).addScaledVector(axis, -pole.dot(axis)).normalize();
  const cos = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  elbow.copy(a).addScaledVector(axis, l1 * cos).addScaledVector(bend, l1 * Math.sqrt(1 - cos * cos));
  const goal = a.clone().addScaledVector(axis, d);
  swing(arm.upper, b.sub(a), elbow.sub(a));
  b.setFromMatrixPosition(arm.lower.matrixWorld);
  c.setFromMatrixPosition(arm.hand.matrixWorld);
  swing(arm.lower, c.sub(b), goal.sub(b));
}

/** O que o corpo faz além de andar. */
export interface BodyPose {
  /** 0 em pé, 1 agachado. */
  crouch: number;
  /** -1 a 1: passo de lado em relação ao olhar. */
  strafe: number;
  /** Para onde o corpo anda em relação ao olhar, em radianos: 0 frente, positivo para a esquerda, ±π de costas. */
  move?: number;
  /** Direção do olhar no mundo: parado, o pé fica plantado enquanto o tronco gira. */
  yaw?: number;
  /** Plantando ou desarmando: arma guardada e as duas mãos na bomba, no chão à frente. */
  hands?: boolean;
}
const UPRIGHT: BodyPose = { crouch: 0, strafe: 0 };
/** Quanto o quadril desce agachado, em centímetros do esqueleto. */
const CROUCH_HIPS_CM = 33;
/** O quadril do modelo em pé fica a 90 cm; caído, a 14. */
const FALLEN_HIPS_CM = 76;
/** Além deste ângulo ninguém cruza as pernas: anda de costas. As duas voltas evitam ficar trocando na divisa. */
const BACKPEDAL = { on: 1.95, off: 1.45 };
/** Quanto o tronco gira sobre o pé plantado antes de ele dar um passo, em radianos. */
const TORSO_TWIST = 0.72;
/** A vertical no espaço do pai do quadril (o nó do personagem, em Z para cima). */
const UP_IN_RIG = new THREE.Vector3(0, 0, 1);
const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
/** Na cabeça o corpo apaga na hora. */
const COLLAPSE_SECONDS = { body: 0.78, head: 0.6 };
/** Cede no mesmo quadro da bala e freia no fim. */
const give = (t: number) => { const x = Math.min(1, Math.max(0, t)); return 1 - (1 - x) ** 2; };
const smooth = (v: number) => THREE.MathUtils.smoothstep(v, 0, 1);

interface Leg extends Arm { foot: THREE.Vector3; turn: THREE.Quaternion }

/** Põe um osso numa orientação do mundo. */
function orient(bone: THREE.Object3D, world: THREE.Quaternion): void {
  bone.parent!.getWorldQuaternion(IK.parent);
  bone.quaternion.copy(IK.parent.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

/** Um clone do soldado: esqueleto e mixer próprios, geometria e fotos divididas entre os dez. */
export class SoldierBody {
  readonly root: THREE.Object3D;
  readonly right: Arm;
  readonly left: Arm;
  private readonly hips: THREE.Object3D;
  private readonly spine: THREE.Object3D;
  private readonly chest: THREE.Object3D;
  private readonly neck: THREE.Object3D;
  private readonly head: THREE.Object3D;
  private readonly legs: { left: Leg; right: Leg };
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<Gait, THREE.AnimationAction>;
  private readonly body: THREE.SkinnedMesh[] = [];
  private readonly ghosts: THREE.SkinnedMesh[] = [];
  /** Colete e coldre, só de perto. */
  private readonly kit: THREE.SkinnedMesh | null = null;
  private readonly assets: SoldierAssets;
  private side: Side = 'TR';
  private dressed: THREE.Material | null = null;
  private far = false;
  private xrayOn = false;
  private speed = 0;
  /** Fase da passada, de 0 a 1, dividida por Walk e Run. */
  private phase = 0;
  /** Giro das pernas em relação ao olhar. */
  private legYaw = 0;
  private backwards = false;
  /** Direção do pé plantado no mundo, e se ele está dando o passo para se alinhar. */
  private planted: number | null = null;
  private stepping = false;
  /** O que o mixer escreveu por último em cada osso que a pose mexe. */
  private armLength = 0;
  private readonly rest: { bone: THREE.Object3D; q: THREE.Quaternion; p: THREE.Vector3 }[];

  constructor(assets: SoldierAssets) {
    this.assets = assets;
    this.root = cloneSkinned(assets.gltf.scene);
    // O modelo olha para -Z; o jogador, para +Z.
    this.root.rotation.y = Math.PI;
    this.root.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh)) return;
      object.frustumCulled = false;
      object.renderOrder = BODY_ORDER;
      this.body.push(object);
    });
    // A silhueta usa a versão leve no mesmo esqueleto: segue a animação sem custo de pose.
    for (const mesh of this.body.filter((m) => m.name.endsWith('_low'))) {
      for (const pass of [0, 1] as const) {
        const ghost = new THREE.SkinnedMesh(mesh.geometry, assets.xray[mesh.name.slice(0, 2) as Side][pass]);
        ghost.name = 'xray';
        ghost.userData.side = mesh.name.slice(0, 2);
        ghost.position.copy(mesh.position);
        ghost.quaternion.copy(mesh.quaternion);
        ghost.scale.copy(mesh.scale);
        ghost.bind(mesh.skeleton, mesh.bindMatrix);
        ghost.frustumCulled = false;
        ghost.renderOrder = 12 + pass;
        ghost.visible = false;
        mesh.parent!.add(ghost);
        this.ghosts.push(ghost);
      }
    }
    const full = this.body.find((m) => m.name === 'TR');
    if (assets.kit && full) {
      const kit = new THREE.SkinnedMesh(assets.kit.geometry.TR, assets.kit.material);
      kit.name = 'kit';
      kit.position.copy(full.position);
      kit.quaternion.copy(full.quaternion);
      kit.scale.copy(full.scale);
      kit.bind(full.skeleton, full.bindMatrix);
      kit.frustumCulled = false;
      kit.renderOrder = BODY_ORDER;
      full.parent!.add(kit);
      this.kit = kit;
    }
    const bone = (name: string) => {
      const found = this.root.getObjectByName(`mixamorig${name}`);
      if (!found) throw new Error(`Soldado sem o osso ${name}.`);
      return found;
    };
    const arm = (side: 'Right' | 'Left'): Arm => ({ upper: bone(`${side}Arm`), lower: bone(`${side}ForeArm`), hand: bone(`${side}Hand`) });
    const leg = (side: 'Right' | 'Left'): Leg => ({ upper: bone(`${side}UpLeg`), lower: bone(`${side}Leg`), hand: bone(`${side}Foot`), foot: new THREE.Vector3(), turn: new THREE.Quaternion() });
    this.right = arm('Right');
    this.left = arm('Left');
    this.legs = { left: leg('Left'), right: leg('Right') };
    this.hips = bone('Hips');
    this.spine = bone('Spine');
    this.chest = bone('Spine1');
    this.neck = bone('Neck');
    this.head = bone('Head');
    this.mixer = new THREE.AnimationMixer(this.root);
    const action = (name: Gait) => {
      const clip = assets.gltf.animations.find((c) => c.name === name);
      if (!clip) throw new Error(`Soldado sem a animação ${name}.`);
      const a = this.mixer.clipAction(clip).play();
      a.setEffectiveWeight(name === 'Idle' ? 1 : 0);
      return a;
    };
    this.actions = { Idle: action('Idle'), Walk: action('Walk'), Run: action('Run') };
    const limbs = [this.right, this.left, this.legs.left, this.legs.right].flatMap((l) => [l.upper, l.lower, l.hand]);
    this.rest = [this.hips, this.spine, this.chest, this.neck, this.head, ...limbs].map((b) => ({ bone: b, q: b.quaternion.clone(), p: b.position.clone() }));
    this.setSide('TR');
  }

  setSide(side: Side): void {
    this.side = side;
    for (const mesh of this.body) mesh.material = this.dressed ?? this.assets.materials[mesh.name.slice(0, 2) as Side];
    this.show();
  }

  /** Malhas que estão desenhando o corpo agora: a de perto com o colete, ou a leve. */
  get shown(): THREE.SkinnedMesh[] {
    return [...this.body, ...(this.kit ? [this.kit] : [])].filter((m) => m.visible);
  }

  /** Troca o material do corpo inteiro. Serve para quem desenha o corpo em outro lugar e aqui só precisa do contorno. */
  wear(material: THREE.Material): void {
    this.dressed = material;
    if (this.kit) this.kit.material = material;
    this.setSide(this.side);
  }

  /** Todas as malhas que o corpo pode vestir, para quem precisa preparar cada uma antes da partida. */
  shapes(): { name: string; mesh: THREE.SkinnedMesh }[] {
    const { kit } = this;
    const vests = kit && this.assets.kit ? (['TR', 'CT'] as const).map((side) => {
      const mesh = new THREE.SkinnedMesh(this.assets.kit!.geometry[side], kit.material);
      mesh.bind(kit.skeleton, kit.bindMatrix);
      return { name: `kit_${side}`.toLowerCase(), mesh };
    }) : [];
    return [...this.body.map((mesh) => ({ name: mesh.name.toLowerCase(), mesh })), ...vests];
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
    const name = this.side + (this.far ? '_low' : '');
    for (const mesh of this.body) mesh.visible = mesh.name === name;
    for (const mesh of this.ghosts) mesh.visible = this.xrayOn && mesh.userData.side === this.side;
    if (this.kit && this.assets.kit) {
      // Longe, o colete vira um borrão de poucos pixels: fica de fora junto com a malha cheia.
      this.kit.visible = !this.far;
      this.kit.geometry = this.assets.kit.geometry[this.side];
    }
  }

  /** Começa cada um em um ponto do ciclo, senão os dez pisam juntos. */
  desync(seconds: number): void {
    this.mixer.setTime(seconds);
    this.phase = (seconds / this.actions.Walk.getClip().duration) % 1;
    this.syncGait();
    // O que o mixer acabou de escrever vira o repouso: com a partida pausada ele não reescreve, e o soldado ficaria em T.
    this.keepRest();
  }

  private keepRest(): void {
    for (const { bone, q, p } of this.rest) {
      q.copy(bone.quaternion);
      p.copy(bone.position);
    }
  }

  /** Clipe do quadro, sem pose por cima. */
  private animate(dt: number, alive: boolean): void {
    const speed = alive ? this.speed : 0;
    const weights = gaitWeights(speed);
    for (const gait of GAITS) this.actions[gait].setEffectiveWeight(weights[gait]);
    // Walk e Run na mesma fase: tocados cada um no seu ritmo, os pés dos dois clipes se desencontram e a mistura patina.
    const { Walk, Run } = this.actions;
    const cycles = strideRate(speed, Walk.getClip().duration, Run.getClip().duration);
    if (alive) this.phase = (((this.phase + (this.backwards ? -1 : 1) * cycles * dt) % 1) + 1) % 1;
    this.syncGait();
    // O mixer só escreve no osso quando o valor muda: sem devolver o repouso, a pose se somaria a cada quadro.
    for (const { bone, q, p } of this.rest) {
      bone.quaternion.copy(q);
      bone.position.copy(p);
    }
    this.mixer.update(alive ? dt : 0);
    this.keepRest();
  }

  private syncGait(): void {
    for (const gait of ['Walk', 'Run'] as const) {
      const action = this.actions[gait];
      action.setEffectiveTimeScale(0);
      action.time = this.phase * action.getClip().duration;
    }
  }

  /** Alcance do braço, do ombro ao pulso, em metros do mundo. Os ossos não mudam de tamanho: mede uma vez, na escala do corpo. */
  get reach(): number {
    const scale = this.root.getWorldScale(IK.axis).x;
    if (this.armLength === 0) {
      this.root.updateWorldMatrix(true, true);
      const at = (o: THREE.Object3D, out: THREE.Vector3) => o.getWorldPosition(out);
      const [a, b, c] = [at(this.left.upper, IK.a), at(this.left.lower, IK.b), at(this.left.hand, IK.c)];
      this.armLength = (a.distanceTo(b) + b.distanceTo(c)) / scale;
    }
    return this.armLength * scale;
  }

  /** Vira o tronco para a direita sobre a coluna, sem tirar a cabeça do alvo. Depois de `update`, antes das mãos. */
  blade(twist: number): void {
    // +Y do osso gira para a esquerda.
    this.chest.rotateY(-twist);
    this.neck.rotateY(twist * 0.55);
    this.head.rotateY(twist * 0.4);
  }

  /** Guarda onde os pés estão antes de o quadril descer. */
  private holdFeet(): void {
    this.root.updateWorldMatrix(true, true);
    for (const leg of [this.legs.left, this.legs.right]) {
      leg.hand.getWorldPosition(leg.foot);
      leg.hand.getWorldQuaternion(leg.turn);
    }
  }

  /** Direção do corpo no mundo: esquerda, cima, frente. */
  private toWorld(x: number, y: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x, y, z).transformDirection(this.root.parent!.matrixWorld);
  }

  /** Para onde as pernas apontam: andando, a direção do passo; parado, onde o pé foi plantado. */
  private turnLegs(dt: number, moving: boolean, move: number, yaw: number | undefined): void {
    let goal = 0;
    if (moving) {
      this.planted = null;
      this.stepping = false;
      if (Math.abs(move) > BACKPEDAL.on) this.backwards = true;
      else if (Math.abs(move) < BACKPEDAL.off) this.backwards = false;
      goal = this.backwards ? wrap(move + Math.PI) : move;
    } else if (yaw !== undefined) {
      this.backwards = false;
      this.planted ??= yaw + this.legYaw;
      const off = wrap(this.planted - yaw);
      if (Math.abs(off) > TORSO_TWIST) this.stepping = true;
      if (this.stepping) {
        this.planted = yaw + off * Math.exp(-9 * dt);
        if (Math.abs(off) < 0.06) this.stepping = false;
      }
      this.legYaw = THREE.MathUtils.clamp(wrap(this.planted - yaw), -1.3, 1.3);
      return;
    }
    this.legYaw += wrap(goal - this.legYaw) * (1 - Math.exp(-13 * dt));
  }

  /** `speed` em m/s. `kick` 0..1 é o coice do tiro. */
  update(dt: number, speed: number, pitch: number, alive: boolean, { crouch, strafe, move = 0, yaw, hands = false }: BodyPose = UPRIGHT, kick = 0): void {
    if (alive) this.turnLegs(dt, speed > 0.35, move, yaw);
    // Girando no lugar, o pé dá um passo curto em vez de rodar no chão.
    const pace = this.stepping ? Math.max(speed, 1.1) : speed;
    this.speed += (pace - this.speed) * (1 - Math.exp(-dt * 14));
    this.animate(dt, alive);
    if (!alive) return;
    const run = Math.min(1, this.speed / 5.7);
    // Ossos da coluna: +X dobra para a frente, +Y gira para a esquerda, +Z tomba para a direita.
    // O quadril segue a perna e o tronco desfaz em dois lances: a mira não sai do lugar.
    // O quadril gira em volta da vertical, não do próprio eixo: o clipe inclina a bacia para a frente, e girar nesse eixo
    // levantaria uma perna e tiraria o pé do chão quando ele corre de lado.
    this.hips.quaternion.premultiply(IK.q.setFromAxisAngle(UP_IN_RIG, this.legYaw));
    this.spine.rotateY(-this.legYaw * 0.55);
    this.chest.rotateY(-this.legYaw * 0.45);
    this.spine.rotateZ(strafe * 0.1);
    this.spine.rotateX(crouch * 0.34 + run * 0.07 - pitch * 0.14 - kick * 0.05);
    this.chest.rotateX(-pitch * 0.34 - kick * 0.12);
    this.chest.rotateY(-kick * 0.07);
    this.chest.rotateZ(strafe * 0.07);
    this.neck.rotateX(-pitch * 0.16 - crouch * 0.14 + kick * 0.05);
    this.head.rotateX(-pitch * 0.24 - crouch * 0.16 + kick * 0.04);
    this.head.rotateZ(-strafe * 0.1);
    // Na bomba ele senta mais fundo nos calcanhares.
    if (crouch >= 0.01) this.crouchLegs(hands ? crouch * 1.3 : crouch, run);
    if (hands) this.handsOnBomb(crouch);
  }

  /** As duas mãos no chão à frente dos joelhos, cotovelos para fora, a cabeça baixa olhando a bomba. */
  private handsOnBomb(crouch: number): void {
    // O tronco deita sobre os joelhos: sem isso o ombro fica alto demais e a mão não chega ao chão.
    this.spine.rotateX(0.5);
    this.chest.rotateX(0.45);
    this.neck.rotateX(0.1);
    this.head.rotateX(0.15);
    this.root.updateWorldMatrix(true, true);
    const metre = this.root.getWorldScale(IK.axis).x;
    const base = this.root.getWorldPosition(new THREE.Vector3());
    for (const [arm, out] of [[this.left, 1], [this.right, -1]] as const) {
      const goal = base.clone().addScaledVector(this.toWorld(0, 0, 1), (0.34 + 0.12 * (1 - crouch)) * metre)
        .addScaledVector(this.toWorld(out, 0, 0), 0.09 * metre).addScaledVector(this.toWorld(0, 1, 0), 0.07 * metre);
      reachWith(arm, goal, this.toWorld(out, -0.6, -0.2));
    }
  }

  private crouchLegs(crouch: number, run: number): void {
    // Agachar de verdade: o quadril desce, os pés ficam e os joelhos dobram para a frente, um pé adiante do outro.
    this.holdFeet();
    this.hips.position.z -= CROUCH_HIPS_CM * crouch;
    this.root.updateWorldMatrix(false, true);
    const metre = this.root.getWorldScale(new THREE.Vector3()).x;
    const front = this.toWorld(0, 0, 1);
    const still = crouch * (1 - run);
    for (const [leg, step, out] of [[this.legs.left, 0.17, 0.22], [this.legs.right, -0.2, -0.3]] as const) {
      reachWith(leg, leg.foot.addScaledVector(front, step * still * metre), this.toWorld(out, 0.25, 1));
      orient(leg.hand, leg.turn);
    }
  }

  /**
   * Queda articulada, `t` de 0 a 1: os joelhos cedem, o quadril bate no chão, o tronco torce e tomba para trás
   * e os braços se abrem. `side` é o lado para onde ele rola.
   */
  collapse(t: number, side: 1 | -1): void {
    this.speed = 0;
    this.animate(0, false);
    this.holdFeet();
    const buckle = give(t / 0.4);
    const fall = smooth((t - 0.1) / 0.9);
    // Um quique curto quando as costas encontram o chão.
    const settle = Math.sin(Math.min(1, Math.max(0, (t - 0.78) / 0.22)) * Math.PI) * 0.05;
    const hands = [this.left, this.right].map((arm) => arm.hand.getWorldPosition(new THREE.Vector3()));
    this.hips.position.z -= FALLEN_HIPS_CM * (0.5 * buckle + 0.5 * fall);
    this.hips.position.y -= 22 * fall;
    this.hips.rotateX(0.22 * buckle * (1 - fall) - 1.46 * fall);
    this.hips.rotateY(side * 0.42 * fall);
    this.spine.rotateX(0.42 * buckle * (1 - fall) + settle);
    this.spine.rotateY(side * 0.38 * fall);
    this.chest.rotateX(0.24 * buckle * (1 - fall) - 0.1 * fall);
    this.chest.rotateZ(side * 0.24 * fall);
    this.neck.rotateX(0.35 * buckle * (1 - fall) - 0.12 * fall);
    this.head.rotateY(side * 0.7 * fall);
    this.head.rotateZ(side * 0.2 * fall);
    const { parent } = this.root;
    this.root.updateWorldMatrix(true, true);
    const metre = this.root.getWorldScale(new THREE.Vector3()).x;
    // Uma perna estica, a outra fica dobrada para o lado.
    const natural = new THREE.Quaternion();
    for (const [leg, straight] of [[this.legs.left, side < 0], [this.legs.right, side > 0]] as const) {
      const out = leg === this.legs.left ? 1 : -1;
      leg.foot.addScaledVector(this.toWorld(0, 0, 1), (straight ? 0.52 : 0.16) * fall * metre)
        .addScaledVector(this.toWorld(out, 0, 0), (straight ? 0.08 : 0.24) * fall * metre);
      reachWith(leg, leg.foot, this.toWorld(out * (0.25 + 0.9 * fall), straight ? 0.6 : 0.35, 1 - 0.4 * fall));
      leg.hand.getWorldQuaternion(natural);
      orient(leg.hand, leg.turn.slerp(natural, fall * 0.8));
    }
    const goal = new THREE.Vector3();
    for (const [i, arm] of [this.left, this.right].entries()) {
      const out = i === 0 ? 1 : -1;
      parent!.localToWorld(goal.set(out * (out === side ? 0.74 : 0.58), 0.07, out === side ? -0.72 : -0.2));
      reachWith(arm, hands[i].lerp(goal, fall), this.toWorld(out, 0.5 + 0.5 * fall, -0.3));
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    for (const mesh of this.body) mesh.skeleton.dispose();
    this.root.removeFromParent();
  }
}

export class PlayerModels {
  readonly material: THREE.MeshStandardMaterial;
  private readonly library: WeaponLibrary;
  private readonly sides: Record<Side, SideGeometry> = { TR: buildSide('TR'), CT: buildSide('CT') };

  private readonly xray = createXrayMaterials();
  private readonly rigs: PlayerRig[] = [];
  private soldier: SoldierAssets | null = null;
  private disposed = false;

  /**
   * `swapWhen` escolhe a hora da troca pelo soldado baixado: recebe os materiais novos e a troca.
   * Sem ele, troca assim que chega.
   */
  constructor(light: LightUniforms, library: WeaponLibrary, swapWhen?: (materials: THREE.Material[], swap: () => void) => void) {
    this.library = library;
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }), light);
    for (const m of [this.material, ...library.surfaces()]) markVisible(m);
    void loadOpenModel('soldier').then((gltf) => {
      if (gltf && !this.disposed) this.useSoldier(gltf, light, swapWhen);
    });
  }

  create(): PlayerRig {
    const rig = new PlayerRig(this.sides, this.material, this.library, this.xray, this.rigs.length % 2 ? 1 : -1);
    this.rigs.push(rig);
    if (this.soldier) rig.adopt(new SoldierBody(this.soldier));
    return rig;
  }

  /** Troca o boneco desenhado pelo soldado nos dez. Modelo inesperado: fica o desenho. */
  useSoldier(gltf: GLTF, light: LightUniforms, swapWhen?: (materials: THREE.Material[], swap: () => void) => void): void {
    const source: Partial<Record<Side, THREE.MeshStandardMaterial>> = {};
    gltf.scene.traverse((object) => {
      if (object instanceof THREE.SkinnedMesh && (object.name === 'TR' || object.name === 'CT')) source[object.name] = object.material as THREE.MeshStandardMaterial;
    });
    if (!source.TR || !source.CT) return;
    const assets: SoldierAssets = {
      gltf, materials: { TR: uniformMaterial(source.TR, 'TR', light), CT: uniformMaterial(source.CT, 'CT', light) },
      xray: this.xray, kit: createKit(gltf, light),
    };
    for (const m of [assets.materials.TR, assets.materials.CT]) markVisible(m);
    // Antes de tocar nos bonecos: se um falhar, nenhum troca.
    let bodies: SoldierBody[];
    try {
      bodies = this.rigs.map(() => new SoldierBody(assets));
    } catch {
      return;
    }
    const swap = () => {
      if (this.disposed) return;
      this.soldier = assets;
      this.rigs.forEach((rig, i) => {
        const body = bodies[i] ?? new SoldierBody(assets);
        body.desync(i * 0.37);
        rig.adopt(body);
      });
    };
    if (swapWhen) swapWhen([assets.materials.TR, assets.materials.CT], swap);
    else swap();
  }

  dispose(): void {
    this.disposed = true;
    for (const rig of this.rigs) rig.dispose();
    if (this.soldier) Object.values(this.soldier.materials).forEach((m) => {
      if (m.map?.userData.recolored) m.map.dispose();
      m.dispose();
    });
    if (this.soldier?.kit) {
      Object.values(this.soldier.kit.geometry).forEach((g) => g.dispose());
      this.soldier.kit.material.dispose();
    }
    for (const s of Object.values(this.sides)) Object.values(s).forEach((g: THREE.BufferGeometry) => g.dispose());
    for (const m of Object.values(this.xray).flat()) m.dispose();
    this.material.dispose();
  }
}

/** Como o soldado segura o rifle, em metros no espaço do corpo (+X esquerda, +Z frente). */
export const HOLD = {
  /** Coronha em relação à articulação do ombro direito: um pouco para dentro, abaixo e à frente, no encaixe do peitoral. */
  pocket: [0.035, -0.012, 0.07] as const,
  /** Pulso esquerdo em relação ao ponto de apoio, no espaço da arma: abaixo do guarda-mão e um tico atrás da palma. */
  wrist: [-0.015, -0.035, 0.045] as const,
  /** Fração do alcance do braço a partir da qual a mão recua no guarda-mão. */
  reach: 0.96,
  /** Quanto o tronco vira para a direita com o rifle, em radianos. */
  blade: 0.42,
  /** Cotovelo direito baixo e colado; o de apoio para baixo e para fora. */
  rightPole: [-0.45, -1, -0.2] as const,
  leftPole: [0.85, -1, -0.05] as const,
  pistolPole: [0.5, -1, -0.15] as const,
};

const HOLD_TMP = { target: new THREE.Vector3(), pocket: new THREE.Vector3(), shoulder: new THREE.Vector3(), butt: new THREE.Vector3(), pole: new THREE.Vector3() };

/** Fim da coronha: o ponto mais de trás da arma, na altura do punho. Sem malha (ainda carregando), uma coronha de rifle padrão. */
export function buttOf(weapon: THREE.Object3D, right: readonly [number, number, number]): [number, number, number] {
  const box = new THREE.Box3().setFromObject(weapon);
  const z = box.isEmpty() || box.max.z < right[2] + 0.1 ? right[2] + 0.27 : box.max.z;
  return [0, right[1] * 0.6, z];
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
  private grip = weaponGrip('AK-47');
  /** Fim da coronha no espaço da arma: [x, y, z]. */
  private butt: [number, number, number] = [0, -0.03, 0.27];
  private soldier: SoldierBody | null = null;
  private stride = 0;
  private kick = 0;
  private jolt = 0;
  /** 0 em pé, 1 caído. */
  private fallen = 0;
  private xrayOn = false;
  private readonly xray: XrayMaterials;
  private readonly ghosts: THREE.Mesh[];
  /** Lado para onde ele rola ao cair. */
  private readonly roll: 1 | -1;
  /** Quanto o corpo gira ao cair, para achar chão livre atrás dele. */
  private fallYaw = 0;
  private collapseSeconds = COLLAPSE_SECONDS.body;
  private readonly dropSpeed = new THREE.Vector3();

  constructor(sides: Record<Side, SideGeometry>, material: THREE.Material, library: WeaponLibrary, xray: XrayMaterials, roll: 1 | -1 = 1) {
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

  /** Direção livre para o corpo cair de costas, em radianos a partir da frente dele. */
  fallTowards(yaw: number, headshot = false): void {
    this.fallYaw = yaw;
    this.collapseSeconds = headshot ? COLLAPSE_SECONDS.head : COLLAPSE_SECONDS.body;
  }

  /** Tomou tiro e ficou de pé: o tronco dá um tranco para trás. */
  flinch(): void {
    this.jolt = 1;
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
    if (this.side) soldier.setSide(this.side);
    this.torso.visible = this.head.visible = false;
    for (const leg of this.legs) leg.visible = false;
    this.group.add(soldier.root, this.hand);
    this.showXray();
  }

  setFar(far: boolean): void {
    this.soldier?.setFar(far);
  }

  get animated(): boolean {
    return this.soldier !== null;
  }

  get body(): SoldierBody | null {
    return this.soldier;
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
    this.hand.clear();
    this.held = this.library.create(id);
    this.grip = weaponGrip(id);
    this.butt = buttOf(this.held.group, this.grip.right);
    this.held.group.traverse((part) => { part.renderOrder = part instanceof THREE.Mesh ? BODY_ORDER : 0; });
    this.hand.add(this.held.group);
  }

  shoot(): void {
    this.kick = 1;
  }

  /** Arma no ombro (ou à frente, na pistola) e mãos nos pontos de pega. A faca fica na mão direita, no balanço da corrida. */
  private pose(soldier: SoldierBody, speed: number, pitch: number, { crouch, strafe }: BodyPose): void {
    const { hand, grip, group } = this;
    const { target, pocket, shoulder, butt } = HOLD_TMP;
    // Rifle: o tronco vira de lado, ombro esquerdo à frente, como quem encaixa a coronha.
    if (grip.stock && this.weapon !== 'KNIFE') soldier.blade(HOLD.blade);
    group.updateWorldMatrix(true, true);
    if (this.weapon === 'KNIFE') {
      group.worldToLocal(soldier.right.hand.getWorldPosition(hand.position));
      hand.position.y -= 0.05;
      hand.position.z += 0.05;
      hand.rotation.set(-0.5, Math.PI, 0, 'YXZ');
      return;
    }
    // Correndo, o cano baixa um pouco. O coice empurra a arma e o ombro para trás.
    const low = speed * 0.09;
    const back = this.kick ** 0.7;
    if (grip.stock) {
      // A coronha encaixa no ombro direito e a arma gira em volta dela: mirar para cima ou para baixo não tira a coronha do lugar.
      hand.rotation.set(pitch - low * 1.6 + back * 0.075, Math.PI, strafe * 0.09, 'YXZ');
      group.worldToLocal(soldier.right.upper.getWorldPosition(pocket));
      pocket.x += HOLD.pocket[0];
      pocket.y += HOLD.pocket[1] - low * 0.25;
      pocket.z += HOLD.pocket[2] - back * 0.035;
      butt.set(0, this.butt[1], this.butt[2]).applyEuler(hand.rotation);
      hand.position.copy(pocket).sub(butt);
    } else {
      const drop = crouch * 0.37;
      hand.position.set(-0.05 - strafe * 0.05, 1.43 - low - drop + back * 0.02, 0.47 + crouch * 0.08 - back * 0.07);
      hand.rotation.set(pitch - low * 1.6 + back * 0.16, Math.PI, strafe * 0.09, 'YXZ');
    }
    hand.updateMatrixWorld(true);
    // O osso é o pulso: a palma fica alguns centímetros adiante dele.
    target.set(grip.right[0], grip.right[1] - 0.02, grip.right[2] + 0.07);
    reachWith(soldier.right, hand.localToWorld(target), HOLD_TMP.pole.set(...HOLD.rightPole).transformDirection(group.matrixWorld));
    if (!grip.left) return;
    const [x, y, z] = grip.left;
    soldier.left.upper.getWorldPosition(shoulder);
    // A mão só recua ao longo da arma quando o guarda-mão passa do alcance do braço.
    const reach = soldier.reach * HOLD.reach;
    for (let slide = HOLD.wrist[2]; slide < 0.4; slide += 0.02) {
      hand.localToWorld(target.set(x + HOLD.wrist[0], y + HOLD.wrist[1], Math.min(z + slide, grip.right[2] - 0.06)));
      if (target.distanceTo(shoulder) < reach) break;
    }
    const [px, py, pz] = grip.stock ? HOLD.leftPole : HOLD.pistolPole;
    reachWith(soldier.left, target, HOLD_TMP.pole.set(px, py, pz).transformDirection(group.matrixWorld));
  }

  /** A arma escapa da mão, bate no chão e deita de lado. */
  private dropWeapon(dt: number, first: boolean): void {
    const { hand, dropSpeed: v } = this;
    if (first) {
      this.group.attach(hand);
      hand.rotation.order = 'YXZ';
      v.set(-this.roll * 0.7, 1, 0.9);
    }
    const floor = 0.05;
    for (let left = Math.min(dt, 0.25); left > 0; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      v.y -= 9.8 * h;
      hand.position.addScaledVector(v, h);
      if (hand.position.y > floor) continue;
      hand.position.y = floor;
      v.set(v.x * 0.45, v.y < -1 ? -v.y * 0.28 : 0, v.z * 0.45);
    }
    const lie = 1 - Math.exp(-dt * 7);
    hand.rotation.x += (0 - hand.rotation.x) * lie;
    hand.rotation.z += ((this.roll * Math.PI) / 2 - hand.rotation.z) * lie;
    hand.rotation.y += v.x * dt * 1.6;
  }

  /** Boneco desenhado: joelhos dobram, o tronco desce e tomba girando no quadril. */
  private collapseDrawn(t: number): void {
    const buckle = give(t / 0.4);
    const fall = smooth((t - 0.1) / 0.9);
    const tilt = -1.45 * fall + 0.25 * buckle * (1 - fall);
    const hips = 0.95 - 0.4 * buckle - 0.39 * fall;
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
    this.jolt = Math.max(0, this.jolt - dt * 5);
    const before = this.fallen;
    this.fallen = alive ? 0 : Math.min(1, before + dt / this.collapseSeconds);
    if ((before === 0) !== (this.fallen === 0)) this.showXray();
    if (this.fallen > 0) {
      this.hand.visible = true;
      this.group.rotation.y = this.fallYaw * smooth(this.fallen);
      if (this.soldier && !(before === 1)) this.soldier.collapse(this.fallen, this.roll);
      else if (!this.soldier) this.collapseDrawn(this.fallen);
      this.dropWeapon(dt, before === 0);
      return;
    }
    if (before > 0) this.stand();
    const { crouch, strafe } = pose;
    const swing = Math.sin(this.stride) * 0.62 * speed;
    this.legs.forEach((leg, i) => {
      leg.position.y = 0.95 - crouch * 0.1;
      leg.rotation.set((i ? -swing : swing) - crouch * (i ? -0.55 : 0.75), 0, strafe * 0.12);
    });
    this.upper.position.set(0, Math.abs(Math.cos(this.stride)) * 0.03 * speed - crouch * 0.24, 0);
    this.upper.rotation.set(0.06 + speed * 0.1 + crouch * 0.12 - pitch * 0.35 - this.kick * 0.09, 0, strafe * 0.08);
    if (!this.soldier) {
      this.hand.position.z = 0.27 - this.kick * 0.06;
      return;
    }
    this.soldier.update(dt, metres, pitch, alive, pose, this.kick + this.jolt * 1.8);
    // Na bomba a arma vai para as costas: as mãos estão no chão.
    this.hand.visible = !pose.hands;
    if (!pose.hands) this.pose(this.soldier, speed, pitch, pose);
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
