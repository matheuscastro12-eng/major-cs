// Os dez jogadores, em metros. O corpo é o Soldier.glb (three.js, MIT), animado e com os braços fechados na arma;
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

/** Uniforme de cada lado: CT azul-marinho com viseira, TR areia e terracota sem ela. */
const UNIFORM: Record<Side, { cloth: number; pants: number; vest: number; helmet: number }> = {
  CT: { cloth: 0x4f6f9c, pants: 0x364660, vest: 0x26354d, helmet: 0x2f4260 },
  TR: { cloth: 0xbd9460, pants: 0x8f8058, vest: 0x8a4a2c, helmet: 0xb08a55 },
};
/** m/s em que o pé não escorrega em cada clipe, medido no dedão durante o apoio. */
export const CLIP_SPEED = { Walk: 1.6, Run: 4.4 } as const;
const GAITS = ['Idle', 'Walk', 'Run'] as const;
type Gait = (typeof GAITS)[number];

/** Peso de cada clipe para uma velocidade em m/s. Soma sempre 1. */
export function gaitWeights(speed: number): Record<Gait, number> {
  const walk = THREE.MathUtils.smoothstep(speed, 0.15, 1.2);
  const run = THREE.MathUtils.smoothstep(speed, 2.9, 4.4);
  return { Idle: 1 - walk, Walk: walk * (1 - run), Run: walk * run };
}

/** Quanto acelerar um clipe para o pé acompanhar o chão. */
export const clipRate = (gait: 'Walk' | 'Run', speed: number): number => THREE.MathUtils.clamp(speed / CLIP_SPEED[gait], 0.5, 1.7);

interface SoldierAssets { gltf: GLTF; materials: Record<Side, THREE.MeshStandardMaterial>; visor: THREE.MeshStandardMaterial }

/** Pinta o uniforme por região do corpo na pose de repouso: a foto dá costura e dobra, o lado dá a cor. */
function uniformMaterial(source: THREE.MeshStandardMaterial, side: Side, light: LightUniforms): THREE.MeshStandardMaterial {
  const material = patchMaterial(new THREE.MeshStandardMaterial({ map: source.map, normalMap: source.normalMap, roughness: 0.82, metalness: 0.04 }), light);
  const tones = Object.fromEntries(Object.entries(UNIFORM[side]).map(([key, hex]) => [key, { value: new THREE.Color(hex) }]));
  const lit = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    lit.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uCloth: tones.cloth, uPants: tones.pants, uVest: tones.vest, uHelmet: tones.helmet });
    // O repouso do modelo está em centímetros, de braços abertos, com Z para cima.
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nuniform vec3 uCloth;\nuniform vec3 uPants;\nuniform vec3 uVest;\nuniform vec3 uHelmet;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  float shade = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  float torso = smoothstep(104.0, 107.0, vBind.z) * (1.0 - smoothstep(147.0, 150.0, vBind.z)) * (1.0 - smoothstep(18.0, 20.0, abs(vBind.x)));
  float head = smoothstep(162.0, 164.0, vBind.z);
  vec3 tone = mix(uPants, uCloth, smoothstep(98.0, 101.0, vBind.z));
  tone = mix(mix(tone, uVest, torso), uHelmet, head);
  // Bota e luva seguem escuras.
  tone = mix(tone, vec3(0.05), max(1.0 - smoothstep(16.0, 20.0, vBind.z), smoothstep(72.0, 75.0, abs(vBind.x))) * 0.8);
  diffuseColor.rgb = tone * clamp(shade * 3.4, 0.28, 1.2);`);
  };
  material.customProgramCacheKey = () => 'rtm-soldier';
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

/** Um clone do soldado: esqueleto e mixer próprios, geometria e fotos divididas entre os dez. */
export class SoldierBody {
  readonly root: THREE.Object3D;
  readonly right: Arm;
  readonly left: Arm;
  private readonly chest: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<Gait, THREE.AnimationAction>;
  private readonly body: THREE.SkinnedMesh[] = [];
  private readonly visor: THREE.SkinnedMesh[] = [];
  private readonly assets: SoldierAssets;
  private speed = 0;
  private readonly rest = new THREE.Quaternion();

  constructor(assets: SoldierAssets) {
    this.assets = assets;
    this.root = cloneSkinned(assets.gltf.scene);
    // O modelo olha para -Z; o jogador, para +Z.
    this.root.rotation.y = Math.PI;
    this.root.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh)) return;
      object.frustumCulled = false;
      if (/visor/i.test((object.material as THREE.Material).name)) {
        object.material = assets.visor;
        this.visor.push(object);
      } else this.body.push(object);
    });
    const bone = (name: string) => {
      const found = this.root.getObjectByName(`mixamorig${name}`);
      if (!found) throw new Error(`Soldado sem o osso ${name}.`);
      return found;
    };
    const arm = (side: 'Right' | 'Left'): Arm => ({ upper: bone(`${side}Arm`), lower: bone(`${side}ForeArm`), hand: bone(`${side}Hand`) });
    this.right = arm('Right');
    this.left = arm('Left');
    this.chest = bone('Spine1');
    this.mixer = new THREE.AnimationMixer(this.root);
    const action = (name: Gait) => {
      const clip = assets.gltf.animations.find((c) => c.name === name);
      if (!clip) throw new Error(`Soldado sem a animação ${name}.`);
      const a = this.mixer.clipAction(clip).play();
      a.setEffectiveWeight(name === 'Idle' ? 1 : 0);
      return a;
    };
    this.actions = { Idle: action('Idle'), Walk: action('Walk'), Run: action('Run') };
    this.rest.copy(this.chest.quaternion);
    this.setSide('TR');
  }

  setSide(side: Side): void {
    for (const mesh of this.body) mesh.material = this.assets.materials[side];
    for (const mesh of this.visor) mesh.visible = side === 'CT';
  }

  /** Começa cada um em um ponto do ciclo, senão os dez pisam juntos. */
  desync(seconds: number): void {
    this.mixer.setTime(seconds);
  }

  /** `speed` em m/s. */
  update(dt: number, speed: number, pitch: number, alive: boolean): void {
    this.speed += (speed - this.speed) * (1 - Math.exp(-dt * 12));
    const weights = gaitWeights(alive ? this.speed : 0);
    for (const gait of GAITS) this.actions[gait].setEffectiveWeight(weights[gait]);
    this.actions.Walk.setEffectiveTimeScale(clipRate('Walk', this.speed));
    this.actions.Run.setEffectiveTimeScale(clipRate('Run', this.speed));
    // O mixer só escreve no osso quando o valor muda: sem devolver o repouso, a inclinação se somaria a cada quadro.
    this.chest.quaternion.copy(this.rest);
    this.mixer.update(alive ? dt : 0);
    this.rest.copy(this.chest.quaternion);
    // Inclina o tronco com a mira.
    if (alive) this.chest.rotateX(-pitch * 0.4);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    for (const mesh of [...this.body, ...this.visor]) mesh.skeleton.dispose();
    this.root.removeFromParent();
  }
}

export class PlayerModels {
  readonly material: THREE.MeshStandardMaterial;
  private readonly library: WeaponLibrary;
  private readonly sides: Record<Side, SideGeometry> = { TR: buildSide('TR'), CT: buildSide('CT') };

  private readonly rigs: PlayerRig[] = [];
  private soldier: SoldierAssets | null = null;
  private disposed = false;

  constructor(light: LightUniforms, library: WeaponLibrary) {
    this.library = library;
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }), light);
    void loadOpenModel('soldier').then((gltf) => {
      if (gltf && !this.disposed) this.useSoldier(gltf, light);
    });
  }

  create(): PlayerRig {
    const rig = new PlayerRig(this.sides, this.material, this.library);
    this.rigs.push(rig);
    if (this.soldier) rig.adopt(new SoldierBody(this.soldier));
    return rig;
  }

  /** Troca o boneco desenhado pelo soldado nos dez. Modelo inesperado: fica o desenho. */
  useSoldier(gltf: GLTF, light: LightUniforms): void {
    let source: THREE.MeshStandardMaterial | null = null;
    gltf.scene.traverse((object) => {
      if (object instanceof THREE.SkinnedMesh && !/visor/i.test((object.material as THREE.Material).name)) source = object.material as THREE.MeshStandardMaterial;
    });
    if (!source) return;
    const assets: SoldierAssets = {
      gltf, materials: { TR: uniformMaterial(source, 'TR', light), CT: uniformMaterial(source, 'CT', light) },
      visor: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x16283f, roughness: 0.18, metalness: 0.6 }), light),
    };
    // Antes de tocar nos bonecos: se um falhar, nenhum troca.
    let bodies: SoldierBody[];
    try {
      bodies = this.rigs.map(() => new SoldierBody(assets));
    } catch {
      return;
    }
    this.soldier = assets;
    this.rigs.forEach((rig, i) => {
      bodies[i].desync(i * 0.37);
      rig.adopt(bodies[i]);
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const rig of this.rigs) rig.dispose();
    if (this.soldier) [...Object.values(this.soldier.materials), this.soldier.visor].forEach((m) => m.dispose());
    for (const s of Object.values(this.sides)) Object.values(s).forEach((g: THREE.BufferGeometry) => g.dispose());
    this.material.dispose();
  }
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
  private soldier: SoldierBody | null = null;
  private stride = 0;
  private kick = 0;
  /** 0 em pé, 1 caído. */
  private fallen = 0;

  constructor(sides: Record<Side, SideGeometry>, material: THREE.Material, library: WeaponLibrary) {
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
    this.group.add(this.upper, ...this.legs);
  }

  setSide(side: Side): void {
    if (side === this.side) return;
    this.side = side;
    const g = this.sides[side];
    this.torso.geometry = g.torso;
    this.head.geometry = g.head;
    for (const leg of this.legs) leg.geometry = g.leg;
    this.soldier?.setSide(side);
  }

  /** Veste o soldado animado. A arma sai do boneco desenhado e passa a ser seguida pelas mãos dele. */
  adopt(soldier: SoldierBody): void {
    this.soldier = soldier;
    if (this.side) soldier.setSide(this.side);
    this.torso.visible = this.head.visible = false;
    for (const leg of this.legs) leg.visible = false;
    this.group.add(soldier.root, this.hand);
  }

  get animated(): boolean {
    return this.soldier !== null;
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
    this.hand.add(this.held.group);
  }

  shoot(): void {
    this.kick = 1;
  }

  /** Arma no ombro (ou à frente, na pistola) e mãos nos pontos de pega. A faca fica na mão direita, no balanço da corrida. */
  private pose(soldier: SoldierBody, speed: number, pitch: number): void {
    const { hand, grip, group } = this;
    group.updateWorldMatrix(true, true);
    if (this.weapon === 'KNIFE') {
      group.worldToLocal(soldier.right.hand.getWorldPosition(hand.position));
      hand.position.y -= 0.05;
      hand.position.z += 0.05;
      hand.rotation.set(-0.5, Math.PI, 0, 'YXZ');
      return;
    }
    // Correndo, o cano baixa um pouco; parado, a coronha encaixa no ombro.
    const low = speed * 0.09;
    if (grip.stock) hand.position.set(-0.1, 1.38 - low, 0.27 - this.kick * 0.035);
    else hand.position.set(-0.05, 1.43 - low, 0.47 - this.kick * 0.03);
    hand.rotation.set(pitch - low * 1.6 + this.kick * 0.04, Math.PI, 0, 'YXZ');
    hand.updateMatrixWorld(true);
    const target = new THREE.Vector3();
    const pole = (x: number) => new THREE.Vector3(x, -1, -0.15).transformDirection(group.matrixWorld);
    // O osso é o pulso: a palma fica alguns centímetros adiante dele.
    target.set(grip.right[0], grip.right[1] - 0.02, grip.right[2] + 0.07);
    reachWith(soldier.right, hand.localToWorld(target), pole(-0.55));
    if (!grip.left) return;
    const [x, y, z] = grip.left;
    const shoulder = soldier.left.upper.getWorldPosition(new THREE.Vector3());
    const scale = group.getWorldScale(new THREE.Vector3()).x;
    // Guarda-mão longo demais para o braço: a mão recua ao longo da arma até alcançar.
    for (let back = 0.05; back < 0.4; back += 0.04) {
      hand.localToWorld(target.set(x - 0.02, y - 0.05, Math.min(z + back, grip.right[2] - 0.06)));
      if (target.distanceTo(shoulder) < 0.45 * scale) break;
    }
    reachWith(soldier.left, target, pole(0.5));
  }

  /** `speed` 0..1 da corrida; `metres` é a velocidade em m/s, para o passo casar com o chão. */
  update(dt: number, speed: number, pitch: number, alive: boolean, metres = speed * 5.72): void {
    this.stride += dt * speed * 10.5;
    this.kick = Math.max(0, this.kick - dt * 9);
    this.fallen = alive ? 0 : Math.min(1, this.fallen + dt / 0.55);
    const fall = this.fallen ** 2 * (3 - 2 * this.fallen);
    const swing = Math.sin(this.stride) * 0.62 * speed * (1 - fall);
    this.legs[0].rotation.x = swing + fall * 0.25;
    this.legs[1].rotation.x = -swing - fall * 0.1;
    this.upper.position.y = Math.abs(Math.cos(this.stride)) * 0.03 * speed;
    this.upper.rotation.x = 0.06 + speed * 0.1 - pitch * 0.35 - this.kick * 0.05;
    if (!this.soldier) this.hand.position.z = 0.27 - this.kick * 0.035;
    this.group.rotation.x = -fall * (Math.PI / 2 - 0.08);
    this.group.position.y = fall * 0.14;
    this.hand.visible = fall < 0.6;
    if (!this.soldier) return;
    this.soldier.update(dt, metres, pitch, alive);
    if (alive) this.pose(this.soldier, speed, pitch);
  }

  get down(): boolean {
    return this.fallen > 0;
  }
}
