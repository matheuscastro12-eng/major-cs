// Boneco estilizado dos dez jogadores, em metros: colete, capacete, braços na arma e pernas que andam.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Side } from '../../types.ts';
import { patchMaterial } from './environment.ts';
import type { LightUniforms } from './environment.ts';
import type { WeaponLibrary, WeaponModelId } from './weapons3d.ts';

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

export class PlayerModels {
  readonly material: THREE.MeshStandardMaterial;
  private readonly library: WeaponLibrary;
  private readonly sides: Record<Side, SideGeometry> = { TR: buildSide('TR'), CT: buildSide('CT') };

  constructor(light: LightUniforms, library: WeaponLibrary) {
    this.library = library;
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }), light);
  }

  create(): PlayerRig {
    return new PlayerRig(this.sides, this.material, this.library);
  }

  dispose(): void {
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
  }

  setWeapon(id: WeaponModelId): void {
    if (id === this.weapon) return;
    this.weapon = id;
    this.hand.clear();
    this.hand.add(this.library.create(id).group);
  }

  shoot(): void {
    this.kick = 1;
  }

  /** `speed` 0..1. */
  update(dt: number, speed: number, pitch: number, alive: boolean): void {
    this.stride += dt * speed * 10.5;
    this.kick = Math.max(0, this.kick - dt * 9);
    this.fallen = alive ? 0 : Math.min(1, this.fallen + dt / 0.55);
    const fall = this.fallen ** 2 * (3 - 2 * this.fallen);
    const swing = Math.sin(this.stride) * 0.62 * speed * (1 - fall);
    this.legs[0].rotation.x = swing + fall * 0.25;
    this.legs[1].rotation.x = -swing - fall * 0.1;
    this.upper.position.y = Math.abs(Math.cos(this.stride)) * 0.03 * speed;
    this.upper.rotation.x = 0.06 + speed * 0.1 - pitch * 0.35 - this.kick * 0.05;
    this.hand.position.z = 0.27 - this.kick * 0.035;
    this.group.rotation.x = -fall * (Math.PI / 2 - 0.08);
    this.group.position.y = fall * 0.14;
    this.hand.visible = fall < 0.6;
  }

  get down(): boolean {
    return this.fallen > 0;
  }
}
