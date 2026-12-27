// Arma na mão da câmera: respiração, passada, inércia da mira, coice com ferrolho andando, recarga, saque, inspeção, arremesso, faca e C4.
import * as THREE from 'three';
import type { Side } from '../../../types.ts';
import { cosmeticsKey } from '../cosmeticSkins.ts';
import type { ViewmodelCosmetics } from '../cosmeticSkins.ts';
import { Recoil } from '../recoil.ts';
import { stickerKey } from '../stickers.ts';
import type { WeaponSticker } from '../stickers.ts';
import { createPuffTexture } from '../textures.ts';
import { FlashMaterial } from './flame.ts';
import { C4_DIGIT_INDICES } from './gear.ts';
import { holdMatrix, PRESS, pressKey } from './grips.ts';
import { clonePose, mixPose } from './handRig.ts';
import type { HandRig } from './handRig.ts';
import type { HandPose } from './hand.ts';
import { drawingOf, gripOf } from './library.ts';
import type { Weapon3D, WeaponLibrary } from './library.ts';
import { CYCLE, DRAW, INSPECT, KEY_AT, PIN_PULL, PLANT, RELOAD, sample, SLASHES, THROW } from './motion.ts';
import type { Clip, Keys, Path, Spot } from './motion.ts';
import { LENS, SPECS, viewOf, weaponFeel } from './specs.ts';
import type { WeaponModelId } from './specs.ts';

export interface ViewmodelInput {
  /** 0 parado, 1 correndo. */
  speed: number;
  /** Giro da câmera em radianos por segundo. */
  yawRate: number;
  pitchRate: number;
  /** Mirando pela luneta. Só tem efeito em arma com scope. */
  aiming?: boolean;
  /** -1 a 1: passo de lado. A arma tomba para o lado do passo. */
  strafe?: number;
  /** 0 em pé, 1 agachado: a arma sobe e chega mais perto do rosto. */
  crouch?: number;
}

/** Coice da câmera em radianos por tiro: [subida, desvio lateral]. */
export function cameraPunch(id: WeaponModelId): [number, number] {
  const { kick } = SPECS[id];
  if (kick <= 0) return [0, 0];
  const k = THREE.MathUtils.clamp((kick - 0.5) / 2.1, 0, 1) ** 0.7;
  return [0.022 + 0.013 * k, 0.008 + 0.006 * k];
}

interface Puff { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; velocity: THREE.Vector3; life: number; spin: number; dense: number }

interface Shell {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

/** Cápsula vazia em metros: aro, virola, corpo, ombro e a boca aberta. */
function casing(r: number, length: number, neck: number): THREE.LatheGeometry {
  const profile = [[0, 0], [r, 0], [r, 0.0012], [r * 0.84, 0.0016], [r * 0.84, 0.0026], [r, 0.0034], [r * 0.97, length * 0.7], [neck, length * 0.8], [neck, length], [neck * 0.8, length], [neck * 0.8, length * 0.6]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y - length / 2)), 14);
}

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const smooth = (t: number) => t * t * (3 - 2 * t);
const CM = 0.01;
const DEG = Math.PI / 180;
const DRAW_SECONDS = 0.92;
/** A engine põe a granada na mão 0,55 s antes de soltar: o pino sai enquanto o braço já vai para trás. */
const PIN_SECONDS = 0.46;
const RELOAD_SECONDS = 2.4;
const INSPECT_SECONDS = 4.4;
const THROW_SECONDS = 0.75;
/** Do começo do gesto até a granada sair da mão. */
export const THROW_LEAD = THROW_SECONDS * 0.46;
const SLASH_SECONDS = 0.5;
const PLANT_SECONDS = 3.2;
/** Quanto uma bala joga a arma na vista, para coice 1: para trás em metros e cano para cima em radianos. A pistola gira no pulso. */
const KICKS = { long: [0.05, 0.068], short: [0.026, 0.135] } as const;
/** Mola da arma: a leve volta antes da bala seguinte, a pesada sobe e demora a descer. */
const RECOIL_RATES = [31, 14] as const;
/** Amortecimento abaixo do crítico: a arma passa um fio do repouso e volta, como mola. */
const RECOIL_DAMPING = 0.6;
/** Velocidade que leva essa mola a 1, para cada unidade da taxa dela. */
const RECOIL_SNAP = Math.exp((RECOIL_DAMPING / Math.sqrt(1 - RECOIL_DAMPING ** 2)) * Math.acos(RECOIL_DAMPING));
/** A câmera sobe em 25 ms e assenta em 0,25 s, sem passar do ponto. */
const PUNCH_RATE = 19;
const PUFF_SECONDS = 0.55;
const SHELL_SECONDS = 0.5;
const RECOIL_STEP = 1 / 240;
/** Quanto a câmera acompanha o cano numa rajada. O resto aparece na arma: ela sobe na tela, e a bala vai acima da mira. */
const VIEW_TRACKS = 0.5;
/** Quem atira solto (correndo) ou firme (agachado) leva mais ou menos coice. */
const LOOSE = { run: 0.45, low: 0.34 };
/** Depois de uma rajada o cano fumega por um instante: quantos fiapos por segundo. */
const FUMES = 9;
/** A arma pesa: atrasa na virada da mira, passa um pouco do ponto e volta. */
const SWAY_RATE = 13;
const SWAY_DAMPING = 0.62;

/** Mão aberta, a caminho de outro lugar. */
const OPEN_HAND: HandPose = { fingers: [[0.25, 0.4, 0.25, 0.05], [0.28, 0.45, 0.28, 0], [0.32, 0.5, 0.3, -0.05], [0.36, 0.5, 0.3, -0.12]], thumb: [0.05, 0.15, 0.1, 0.15, 0.15] };
/** Cotovelos na vista, em metros, por jeito de segurar: [direito, esquerdo]. */
const ELBOWS = {
  long: [new THREE.Vector3(0.27, -0.36, 0.12), new THREE.Vector3(-0.1, -0.44, -0.02)],
  short: [new THREE.Vector3(0.3, -0.42, 0.02), new THREE.Vector3(-0.2, -0.42, -0.02)],
  bomb: [new THREE.Vector3(0.34, -0.4, 0.05), new THREE.Vector3(-0.34, -0.4, 0.05)],
};
/** Teclas da C4, no desenho de gear.ts: [x, frente] de cada algarismo do código 7355608. */
const KEYS: [number, number][] = [7, 3, 5, 5, 6, 0, 8].map((n) => { const i = n === 0 ? 10 : n - 1; return [-2.55 + (i % 3) * 1.75, 1.3 - Math.floor(i / 3) * 1.75]; });

/** Lugar de uma mão no espaço da arma. */
interface Place { at: THREE.Vector3; turn: THREE.Quaternion; pose: HandPose }
const place = (pose: HandPose = OPEN_HAND): Place => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), pose: clonePose(pose) });
const placeOf = (grip: { matrix: THREE.Matrix4; pose: HandPose } | null): Place | null => {
  if (!grip) return null;
  const out = place(grip.pose);
  out.at.setFromMatrixPosition(grip.matrix);
  out.turn.setFromRotationMatrix(grip.matrix);
  return out;
};
const copyPlace = (out: Place, from: Place): Place => {
  out.at.copy(from.at);
  out.turn.copy(from.turn);
  mixPose(out.pose, from.pose, from.pose, 0);
  return out;
};

/** Uma mão e os lugares por onde ela passa na arma equipada. */
class Hand {
  readonly rig: HandRig;
  private readonly spots: Partial<Record<Spot, Place>>;
  readonly now = place();
  private readonly last = place();
  private readonly from = place();
  private readonly to = place();
  /** 1 logo depois de um corte no gesto: a mão sai de onde estava e alcança o novo caminho. */
  private catching = 0;

  constructor(rig: HandRig, spots: Partial<Record<Spot, Place>>) {
    this.rig = rig;
    this.spots = spots;
  }

  has(spot: Spot): boolean {
    return Boolean(this.spots[spot]);
  }

  interrupt(): void {
    copyPlace(this.last, this.now);
    this.catching = 1;
  }

  settle(): void {
    this.catching = 0;
  }

  private spot(out: Place, name: Spot, slots: Partial<Record<Spot, THREE.Group>>): void {
    const base = this.spots[name] ?? this.spots.hold ?? out;
    copyPlace(out, base);
    // Quem segura uma peça móvel anda com ela.
    const slot = this.spots[name] && slots[name];
    if (slot) {
      out.at.applyQuaternion(slot.quaternion).add(slot.position);
      out.turn.premultiply(slot.quaternion);
    }
  }

  /** Lugar no caminho em `t`. `arc` afasta a mão da arma no meio da troca, em metros. */
  follow(path: Path | undefined, t: number, slots: Partial<Record<Spot, THREE.Group>>, arc: THREE.Vector3, dt: number): void {
    let i = 0;
    if (path) while (i < path.length - 1 && t >= path[i + 1][0]) i++;
    const here: Spot = path ? path[i][1] : 'hold';
    const next = path?.[i + 1];
    this.spot(this.from, here, slots);
    if (next && next[1] !== here) {
      this.spot(this.to, next[1], slots);
      const u = smooth((t - path![i][0]) / (next[0] - path![i][0]));
      const swing = Math.sin(u * Math.PI);
      // Vindo de fora direto para o ferrolho, dá a volta por fora do punho.
      const detour = here !== 'away' && next[1] !== 'away' ? 1 : next[1] === 'charge' ? 1.7 : 0.4;
      this.now.at.lerpVectors(this.from.at, this.to.at, u).addScaledVector(arc, swing * detour);
      this.now.turn.slerpQuaternions(this.from.turn, this.to.turn, u);
      mixPose(this.now.pose, this.from.pose, this.to.pose, u);
      mixPose(this.now.pose, this.now.pose, OPEN_HAND, swing * 0.75);
    } else copyPlace(this.now, this.from);
    if (this.catching > 0.002) {
      this.catching *= Math.exp(-15 * dt);
      this.now.at.lerp(this.last.at, this.catching);
      this.now.turn.slerp(this.last.turn, this.catching);
      mixPose(this.now.pose, this.now.pose, this.last.pose, this.catching);
    }
  }

  apply(elbow: THREE.Vector3): void {
    this.rig.group.position.copy(this.now.at);
    this.rig.group.quaternion.copy(this.now.turn);
    this.rig.pose(this.now.pose);
    this.rig.aim(elbow);
  }
}

/** Arma na mão da câmera. O grupo acompanha a rotação da câmera; quem chama cuida disso. */
export class ViewmodelRig {
  readonly group = new THREE.Group();
  /** Coice da câmera em radianos, já amortecido. */
  readonly punch = { pitch: 0, yaw: 0 };
  /** Na rajada a engine baixa a mira para segurar o coice; a câmera sobe esta parte de volta, em radianos, e não afunda no chão. */
  get lift(): number { return this.recoil.lift * VIEW_TRACKS; }
  /** 0 a 1: quanto a luneta cobre a tela. */
  scope = 0;
  weapon: Weapon3D | null = null;

  private readonly library: WeaponLibrary;
  /** Fecha a lente para o viewmodel_fov do CS2 (`LENS`). */
  private readonly lens = new THREE.Group();
  private readonly holder = new THREE.Group();
  private readonly flash: THREE.Group;
  private readonly flashUniforms = { seed: { value: 0 }, life: { value: 0 } };
  private readonly flashMaterials = [new FlashMaterial(this.flashUniforms), new FlashMaterial(this.flashUniforms, true)];
  private readonly flashPlane = new THREE.PlaneGeometry(1, 1);
  private readonly flashLight = new THREE.PointLight(0xffb45e, 0, 4, 1.4);
  /** Cápsulas: a de fuzil afunila no pescoço, a de pistola é reta. */
  private readonly casings = { long: casing(0.0056, 0.039, 0.0042), short: casing(0.0049, 0.02, 0.0047) };
  private readonly puffTexture = createPuffTexture();
  private readonly puffs: Puff[];
  private nextPuff = 0;
  private readonly shells: Shell[];
  private key = '';
  private readonly base = new THREE.Vector3();
  private readonly baseTurn = new THREE.Vector3();
  private right: Hand | null = null;
  private left: Hand | null = null;
  private time = 0;
  private stride = 0;
  private kick = 0;
  private kickVelocity = 0;
  /** A rajada: quanto o cano já subiu e para que lado puxa. */
  private readonly recoil = new Recoil();
  /** Quanto a arma está solta na mão agora. */
  private loose = 1;
  /** Para trás e para cima numa bala desta arma, e a mola que a traz de volta. */
  private shove: readonly [number, number] = [0, 0];
  private rate: number = RECOIL_RATES[0];
  /** Calor do cano: sobe a cada bala, e o que sobra vira fumaça. */
  private heat = 0;
  private fume = 0;
  private slideBack = 0;
  private readonly punchSpeed = { pitch: 0, yaw: 0 };
  private lean = 0;
  private hunch = 0;
  private pace = 0;
  private roll = 0;
  private readonly sway = new THREE.Vector2();
  private readonly swaySpeed = new THREE.Vector2();
  private flashLife = 0;
  private drawn = 1;
  private reloading = 0;
  private reloadSeconds = RELOAD_SECONDS;
  private inspecting = 0;
  private throwing = 0;
  private thrown = false;
  private planting = 0;
  private plantSeconds = PLANT_SECONDS;
  private slashing = 0;
  private bolt = 0;
  private squeeze = 0;
  private shots = 0;
  private readonly offset = [0, 0, 0, 0, 0, 0];
  private readonly scratch: number[] = [];

  constructor(library: WeaponLibrary) {
    this.library = library;
    this.flash = new THREE.Group();
    // Bola de frente e duas lâminas cruzadas ao longo do cano: lê como volume de qualquer ângulo.
    const front = new THREE.Mesh(this.flashPlane, this.flashMaterials[0]);
    const long = [0, Math.PI / 2].map((angle) => {
      const mesh = new THREE.Mesh(this.flashPlane, this.flashMaterials[1]);
      mesh.rotation.set(-Math.PI / 2, 0, angle, 'ZXY');
      mesh.scale.set(0.55, 1.5, 1);
      mesh.position.z = -0.7;
      return mesh;
    });
    this.flash.add(front, ...long);
    this.flash.visible = false;
    this.puffs = Array.from({ length: 5 }, () => {
      const mesh = new THREE.Mesh(this.flashPlane, new THREE.MeshBasicMaterial({ map: this.puffTexture, color: 0xb9b4aa, transparent: true, opacity: 0, depthWrite: false }));
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      return { mesh, velocity: new THREE.Vector3(), life: 0, spin: 0, dense: 0 };
    });
    this.shells = Array.from({ length: 8 }, () => {
      const mesh = new THREE.Mesh(this.casings.long, library.materials.brass);
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
    });
    this.lens.scale.set(LENS, LENS, 1);
    // O clarão já nasce na cena para o shader compilar na carga, e não no primeiro tiro.
    this.lens.add(this.holder, this.flashLight, this.flash);
    this.group.add(this.lens);
  }

  /** Troca de arma com animação de saque. Repetir a mesma arma não faz nada, salvo a granada que já saiu da mão. */
  equip(id: WeaponModelId, side: Side, sticker?: WeaponSticker | null, cosmetics?: ViewmodelCosmetics | null): void {
    const key = `${id}|${side}|${sticker ? stickerKey(sticker) : ''}|${cosmeticsKey(cosmetics)}`;
    if (key === this.key && !this.thrown) return;
    const sameWeapon = this.weapon?.id === id && !this.thrown;
    this.key = key;
    this.holder.clear();
    for (const hand of [this.right, this.left]) hand?.rig.dispose();
    this.weapon = this.library.create(id, { hands: side, sticker, cosmetics });
    this.weapon.muzzle.add(this.flash);
    this.holder.add(this.weapon.group);
    const spec = SPECS[id];
    this.recoil.load(id);
    const { kick } = spec;
    const [back, up] = KICKS[spec.reload === 'pistol' ? 'short' : 'long'];
    this.shove = [back * kick ** 0.7, up * kick ** 0.8];
    this.rate = THREE.MathUtils.lerp(...RECOIL_RATES, THREE.MathUtils.clamp((kick - 1) / 1.6, 0, 1));
    this.base.copy(viewOf(spec));
    this.baseTurn.set(...(spec.turn ?? [0, 0, 0]));
    this.wield(drawingOf(id, cosmetics), this.weapon);
    if (sameWeapon) return;
    this.drawn = 0;
    this.thrown = false;
    this.rest();
    if (id === 'C4') this.plant();
  }

  private rest(): void {
    this.reloading = this.inspecting = this.throwing = this.bolt = this.slashing = this.planting = 0;
  }

  /** Monta as duas mãos com os lugares que esta arma usa. */
  private wield(drawing: ReturnType<typeof drawingOf>, { hands, id }: Weapon3D): void {
    if (!hands) return;
    const bolt = SPECS[id].bolt;
    const away = (hold: Place | null, sign: number): Place => {
      const out = place();
      if (hold) copyPlace(out, hold);
      mixPose(out.pose, OPEN_HAND, OPEN_HAND, 0);
      out.at.set(sign * 0.2, -0.42, -0.06);
      return out;
    };
    const spotsOf = (left: boolean): Partial<Record<Spot, Place>> => {
      const hold = placeOf(gripOf(drawing, left ? 'left' : 'right', left));
      const mag = left ? placeOf(gripOf(drawing, 'mag', true)) : null;
      const charge = left === !bolt ? placeOf(gripOf(drawing, 'charge', left)) : null;
      const gone = away(hold ?? charge, left ? -1 : 1);
      return { ...(hold && { hold }), ...(mag && { mag }), ...(charge && { charge }), away: gone };
    };
    this.right = new Hand(hands.right, spotsOf(false));
    this.left = new Hand(hands.left, spotsOf(true));
    hands.right.group.visible = this.right.has('hold');
    hands.left.group.visible = this.left.has('hold');
  }

  /** Corte de câmera: a arma do novo jogador já está na mão, sem saque nem recarga herdados. */
  settle(): void {
    this.drawn = 1;
    // Quem está plantando continua plantando: o corte só tira o que era do outro jogador.
    const planting = this.weapon?.id === 'C4' ? this.planting : 0;
    this.rest();
    this.planting = planting;
    this.thrown = false;
    this.recoil.reset();
    this.heat = this.fume = 0;
    this.kick = this.kickVelocity = this.roll = this.slideBack = this.flashLife = this.scope = this.squeeze = 0;
    this.sway.set(0, 0);
    this.swaySpeed.set(0, 0);
    this.punch.pitch = this.punch.yaw = this.punchSpeed.pitch = this.punchSpeed.yaw = 0;
    this.right?.settle();
    this.left?.settle();
    for (const item of [...this.puffs, ...this.shells]) {
      item.life = 0;
      item.mesh.visible = false;
    }
  }

  private interrupt(): void {
    this.right?.interrupt();
    this.left?.interrupt();
  }

  fire(): void {
    if (!this.weapon) return;
    const { kick, flash, bolt } = weaponFeel(this.weapon.id);
    this.shots++;
    if (this.weapon.id === 'KNIFE') {
      this.slashing = 1;
      this.inspecting = 0;
      this.drawn = 1;
      return;
    }
    // A primeira bala da rajada bate mais, e nenhuma bate igual à anterior.
    const force = this.recoil.fire() * this.loose;
    const side = this.recoil.jab;
    if (kick > 0) this.kickVelocity += force * this.rate * RECOIL_SNAP;
    this.slideBack = kick > 0 ? 1 : 0;
    this.squeeze = 1;
    this.roll -= side * 0.05 * Math.min(1.6, kick) * force;
    this.heat = Math.min(1, this.heat + (kick > 0 && !bolt ? 0.16 : 0));
    const [pitch, yaw] = cameraPunch(this.weapon.id);
    // Impulso que leva a mola criticamente amortecida até `pitch` no pico: v = pico · ω · e.
    this.punchSpeed.pitch += pitch * force * PUNCH_RATE * Math.E;
    this.punchSpeed.yaw += side * yaw * force * PUNCH_RATE * Math.E;
    // O tiro corta recarga, inspeção e saque: a arma já está apontada.
    if (this.reloading > 0 || this.inspecting > 0 || this.drawn < 1) this.interrupt();
    this.reloading = this.inspecting = 0;
    this.drawn = 1;
    this.flashLife = flash > 0 ? 1 : 0;
    this.flash.rotation.z = this.shots * 1.9;
    this.flashUniforms.seed.value = (this.shots * 0.618) % 1;
    this.flash.scale.setScalar((0.16 + flash * 0.18) / LENS);
    if (flash > 0) this.smoke(0.035 + 0.03 * flash, 0.35, 0.3);
    if (bolt) this.bolt = 1;
    else if (kick > 0) this.ejectShell();
  }

  /** Fiapo de fumaça na boca do cano, soprado para a frente a `speed` metros por segundo. */
  private smoke(size: number, speed: number, dense: number): void {
    const n = this.nextPuff++;
    const puff = this.puffs[n % this.puffs.length];
    this.group.updateWorldMatrix(true, true);
    this.group.worldToLocal(this.weapon!.muzzle.getWorldPosition(puff.mesh.position));
    puff.life = 1;
    puff.dense = dense;
    puff.spin = n * 1.3;
    puff.velocity.set((speed > 0 ? 0.05 : -0.03) + (n % 3) * 0.03, 0.12 + (n % 4) * 0.02, -speed);
    puff.mesh.scale.setScalar(size);
    puff.mesh.visible = true;
  }

  private ejectShell(): void {
    const shell = this.shells[this.shots % this.shells.length];
    this.group.updateWorldMatrix(true, true);
    this.group.worldToLocal(this.weapon!.eject.getWorldPosition(shell.mesh.position));
    shell.mesh.geometry = SPECS[this.weapon!.id].hands.stock ? this.casings.long : this.casings.short;
    shell.mesh.visible = true;
    shell.life = SHELL_SECONDS;
    // Sai chispando para a direita e para cima: cruza o canto da tela em poucos quadros.
    shell.velocity.set(1.75 + (this.shots % 3) * 0.32, 1.5 + (this.shots % 4) * 0.2, -0.5 - (this.shots % 2) * 0.35);
    shell.spin.set(31, 9 + (this.shots % 5), 44);
  }

  /** Recarga no tempo real da arma, ou no pedido. */
  reload(seconds?: number): void {
    if (!this.weapon || this.reloading > 0 || this.throwing > 0) return;
    const spec = SPECS[this.weapon.id];
    this.reloadSeconds = seconds ?? spec.seconds ?? RELOAD_SECONDS;
    if (this.inspecting > 0 || this.drawn < 1) this.interrupt();
    this.inspecting = this.bolt = 0;
    this.drawn = 1;
    this.reloading = 1;
  }

  /** Gira a arma para mostrar o sticker. */
  inspect(): void {
    if (this.reloading <= 0) this.inspecting = 1;
  }

  /** Arremesso da granada equipada. O saque que ainda corre termina junto, com a esquerda levando o pino. */
  throwGrenade(): void {
    this.thrown = false;
    this.throwing = 1;
  }

  /** Digita o código e apoia a bomba. Equipar a C4 já começa. */
  plant(seconds = PLANT_SECONDS): void {
    this.plantSeconds = seconds;
    this.planting = 1;
  }

  /** Pega o alicate: enquanto ele está na mão, o gesto de desarmar se repete. */
  defuse(side: Side, cosmetics?: ViewmodelCosmetics | null): void {
    this.equip('DEFUSER', side, null, cosmetics);
  }

  get busy(): boolean {
    return this.reloading > 0 || this.throwing > 0 || this.drawn < 1;
  }

  get inspectingNow(): boolean {
    return this.inspecting > 0;
  }

  /** Soma um gesto ao deslocamento da arma: centímetros e graus. */
  private play(clip: Clip, t: number, weight = 1): void {
    const v = sample(clip.gun, t, this.scratch);
    for (let i = 0; i < 6; i++) this.offset[i] += v[i] * weight;
  }

  /** Tranco quando o tempo passa por uma batida do gesto. */
  private jolt(clip: Clip, before: number, now: number): void {
    for (const [at, power] of clip.jolts ?? []) if (before < at && now >= at) this.kickVelocity += power * 7;
  }

  private track(keys: Keys | undefined, t: number): number {
    return keys ? sample(keys, t, this.scratch)[0] : 0;
  }

  update(dt: number, input: ViewmodelInput): void {
    const { weapon } = this;
    if (!weapon) return;
    const spec = SPECS[weapon.id];
    const kind = spec.reload ?? (weapon.id === 'KNIFE' ? 'knife' : weapon.id === 'C4' || weapon.id === 'DEFUSER' || weapon.id === 'GRENADE_MOLOTOV' ? 'c4' : 'grenade');
    this.time += dt;
    // Correndo a arma balança com o passo; andando em silêncio ela desliza.
    this.pace = damp(this.pace, THREE.MathUtils.smoothstep(input.speed, 0.4, 0.85), 8, dt);
    this.lean = damp(this.lean, THREE.MathUtils.clamp(input.strafe ?? 0, -1, 1), 9, dt);
    this.hunch = damp(this.hunch, input.crouch ?? 0, 10, dt);
    this.stride += dt * (2 + input.speed * 9.5);
    const was = { drawn: this.drawn, reload: 1 - this.reloading, bolt: 1 - this.bolt };
    this.drawn = Math.min(1, this.drawn + dt / (kind === 'grenade' ? PIN_SECONDS : DRAW_SECONDS));
    this.reloading = Math.max(0, this.reloading - dt / this.reloadSeconds);
    this.inspecting = Math.max(0, this.inspecting - dt / INSPECT_SECONDS);
    if (this.throwing > 0 && this.throwing - dt / THROW_SECONDS <= 0) this.thrown = true;
    this.throwing = Math.max(0, this.throwing - dt / THROW_SECONDS);
    this.slashing = Math.max(0, this.slashing - dt / SLASH_SECONDS);
    this.planting = Math.max(0, this.planting - dt / this.plantSeconds);
    this.bolt = Math.max(0, this.bolt - dt / (spec.cycle ?? 1.2));

    // Molas em passo fixo, iguais em qualquer taxa de quadros: a da arma, elástica, a da câmera, sem sobra, e a da inércia da mira.
    const aim = [THREE.MathUtils.clamp(input.yawRate * 0.034, -0.085, 0.085), THREE.MathUtils.clamp(input.pitchRate * 0.03, -0.05, 0.05)];
    for (let left = Math.min(dt, 0.25); left > 0; left -= RECOIL_STEP) {
      const step = Math.min(left, RECOIL_STEP);
      this.kickVelocity += (-this.kick * this.rate ** 2 - this.kickVelocity * 2 * RECOIL_DAMPING * this.rate) * step;
      this.kick += this.kickVelocity * step;
      for (const axis of ['pitch', 'yaw'] as const) {
        this.punchSpeed[axis] += (-this.punch[axis] * PUNCH_RATE ** 2 - this.punchSpeed[axis] * 2 * PUNCH_RATE) * step;
        this.punch[axis] += this.punchSpeed[axis] * step;
      }
      this.swaySpeed.x += ((aim[0] - this.sway.x) * SWAY_RATE ** 2 - this.swaySpeed.x * 2 * SWAY_DAMPING * SWAY_RATE) * step;
      this.swaySpeed.y += ((aim[1] - this.sway.y) * SWAY_RATE ** 2 - this.swaySpeed.y * 2 * SWAY_DAMPING * SWAY_RATE) * step;
      this.sway.addScaledVector(this.swaySpeed, step);
    }
    this.recoil.step(dt);
    this.loose = (1 + LOOSE.run * this.pace) * (1 - LOOSE.low * this.hunch);
    this.slideBack = Math.max(0, this.slideBack - dt / 0.075);
    this.squeeze = Math.max(0, this.squeeze - dt / 0.11);
    this.roll = damp(this.roll, 0, 11, dt);
    const wantsScope = Boolean(input.aiming && spec.scope && this.bolt < 0.15 && this.reloading <= 0);
    this.scope = damp(this.scope, wantsScope ? 1 : 0, wantsScope ? 14 : 18, dt);

    // ── Gestos ──
    this.offset.fill(0);
    const clips: { clip: Clip; t: number }[] = [];
    if (this.drawn < 1) {
      clips.push({ clip: DRAW[kind], t: this.drawn });
      this.jolt(DRAW[kind], was.drawn, this.drawn);
    }
    if (this.reloading > 0 && spec.reload) {
      clips.push({ clip: RELOAD[spec.reload], t: 1 - this.reloading });
      this.jolt(RELOAD[spec.reload], was.reload, 1 - this.reloading);
    }
    if (this.bolt > 0) {
      clips.push({ clip: CYCLE, t: 1 - this.bolt });
      this.jolt(CYCLE, was.bolt, 1 - this.bolt);
    }
    if (this.inspecting > 0) clips.push({ clip: INSPECT, t: 1 - this.inspecting });
    if (this.throwing > 0 || this.thrown) clips.push({ clip: THROW, t: this.thrown && this.throwing <= 0 ? 1 : 1 - this.throwing });
    if (this.slashing > 0) clips.push({ clip: SLASHES[this.shots % SLASHES.length], t: 1 - this.slashing });
    const typing = weapon.id === 'C4' ? 1 - this.planting : 0;
    if (weapon.id === 'C4') clips.push({ clip: PLANT, t: typing });
    if (weapon.id === 'DEFUSER') this.tinker();
    for (const { clip, t } of clips) this.play(clip, t);
    const [ox, oy, oz, rx, ry, rz] = this.offset;

    const breath = Math.sin(this.time * 1.7);
    const drift = Math.sin(this.time * 0.83 + 1.1);
    const bob = 0.16 * input.speed + 0.84 * this.pace;
    const { base, baseTurn, recoil } = this;
    const [back, up] = this.shove;
    this.holder.position.set(
      base.x + ox * CM + Math.sin(this.stride) * 0.009 * bob + drift * 0.0009 - this.sway.x * 0.34 - this.scope * base.x + this.lean * 0.008,
      base.y + oy * CM + breath * 0.0016 - Math.abs(Math.cos(this.stride)) * 0.0105 * bob + this.sway.y * 0.28 + this.scope * 0.045 + recoil.rise * 0.05 + this.hunch * 0.006,
      base.z + oz * CM + this.kick * back + recoil.brace * 0.014 + Math.cos(this.stride * 2) * 0.0035 * bob + this.hunch * 0.012,
    );
    this.holder.rotation.set(
      baseTurn.x + rx * DEG + this.kick * up + recoil.rise * 0.8 + recoil.lift * (1 - VIEW_TRACKS) * 0.7 + breath * 0.0036 + this.sway.y * 0.75,
      baseTurn.y + ry * DEG + recoil.drift * 0.8 + this.sway.x * 1.05 + Math.sin(this.stride) * 0.013 * bob + drift * 0.0022,
      baseTurn.z + rz * DEG + this.roll + Math.sin(this.stride + 0.6) * 0.016 * bob - this.sway.x * 0.8 - this.lean * 0.05,
    );

    // ── Partes móveis ──
    const { slots } = weapon;
    const active = clips.find(({ clip }) => clip.mag || clip.slide || clip.left || clip.right);
    const mag = active?.clip.mag ? sample(active.clip.mag, active.t, this.scratch) : null;
    slots.mag.position.set(0, 0, 0);
    slots.mag.rotation.x = 0;
    if (mag) {
      // Gira em torno da boca do poço, onde a trava da frente segura.
      const [y, f] = kind === 'rock' ? [0.8, 21.4] : [0, 15];
      const a = mag[3] * DEG;
      slots.mag.rotation.x = a;
      slots.mag.position.set(mag[0] * CM, (mag[1] + y - (y * Math.cos(a) + f * Math.sin(a))) * CM, (mag[2] - f - (y * Math.sin(a) - f * Math.cos(a))) * CM);
    }
    const auto = spec.bolt ? 0 : Math.sin(this.slideBack ** 0.6 * Math.PI * 0.5) * (spec.reload === 'pistol' ? 0.039 : 0.062);
    const lift = this.track(active?.clip.lift, active?.t ?? 0) * DEG;
    const bore = spec.muzzle[0] * CM;
    slots.slide.position.set(Math.sin(lift) * bore, bore - Math.cos(lift) * bore, Math.max(auto, this.track(active?.clip.slide, active?.t ?? 0) * CM));
    slots.slide.rotation.z = lift;
    slots.charge.position.z = this.track(active?.clip.charge, active?.t ?? 0) * CM;
    slots.trigger.position.z = this.squeeze * 0.0045;

    // Granada: o pino vai com a mão esquerda; no arremesso a alça salta e o corpo some da mão.
    const released = this.thrown || (this.throwing > 0 && 1 - this.throwing >= 0.46);
    if (kind === 'grenade') {
      const pull = sample(PIN_PULL, this.drawn < 1 ? this.drawn : 1, this.scratch);
      slots.pin.position.set(pull[0] * CM, pull[1] * CM, pull[2] * CM);
      slots.pin.visible = this.drawn < 1;
    }
    for (const slot of [slots.body, slots.lever]) slot.visible = !released;
    if (weapon.flame) weapon.flame.visible = !released;

    this.holdOn(weapon, active, typing, dt);
    // Atrás da luneta a arma sai de cena.
    this.holder.visible = this.scope < 0.82;

    this.effects(dt, weapon, spec.flash);
  }

  /** Desarmar: as duas mãos trabalham perto da bomba, com cortes curtos do alicate. */
  private tinker(): void {
    const t = this.time;
    const snip = Math.max(0, Math.sin(t * 2.1)) ** 6;
    this.offset[0] += Math.sin(t * 1.3) * 0.7;
    this.offset[1] += Math.sin(t * 1.9 + 0.6) * 0.5 - snip * 0.9;
    this.offset[2] += -snip * 1.4;
    this.offset[3] += Math.sin(t * 1.7) * 3 - snip * 5;
    this.offset[4] += Math.sin(t * 0.9) * 3.5;
    this.offset[5] += Math.sin(t * 1.1 + 2) * 6 + snip * 9;
  }

  /** Leva as mãos ao lugar do gesto e aponta os antebraços. */
  private holdOn(weapon: Weapon3D, active: { clip: Clip; t: number } | undefined, typing: number, dt: number): void {
    const { left, right } = this;
    if (!left || !right) return;
    const spec = SPECS[weapon.id];
    const charging = weapon.id.startsWith('GRENADE') ? weapon.slots.pin : spec.reload === 'smg' || spec.reload === 'bullpup' ? weapon.slots.charge : weapon.slots.slide;
    const moving = { mag: weapon.slots.mag, charge: spec.reload === 'drop' ? undefined : charging };
    const t = active?.t ?? 0;
    right.follow(active?.clip.right, t, moving, ARC_RIGHT, dt);
    left.follow(active?.clip.left, t, moving, ARC_LEFT, dt);
    // O indicador aperta junto com o gatilho.
    right.now.pose.fingers[0][1] += this.squeeze * 0.16;
    if (weapon.id === 'C4') this.type(right, typing);
    if (weapon.id === 'DEFUSER') {
      const snip = Math.max(0, Math.sin(this.time * 2.1)) ** 6;
      for (const f of [1, 2, 3]) right.now.pose.fingers[f][0] += snip * 0.12;
    }
    // Sem a pegada fixa, a mão só aparece enquanto o gesto precisa dela.
    left.rig.group.visible = left.has('hold') || Boolean(active?.clip.left && this.drawn < 1);

    const [elbowRight, elbowLeft] = weapon.id === 'C4' || weapon.id === 'DEFUSER' ? ELBOWS.bomb : spec.hands.stock ? ELBOWS.long : ELBOWS.short;
    this.holder.updateMatrix();
    toGun.copy(this.holder.matrix).invert();
    right.apply(elbow.copy(elbowRight).applyMatrix4(toGun));
    left.apply(elbow.copy(elbowLeft).applyMatrix4(toGun));
  }

  /** Mão direita digitando na C4: desce em cada tecla e sobe no caminho da próxima. */
  private type(hand: Hand, t: number): void {
    const last = KEY_AT.length - 1;
    const reach = THREE.MathUtils.smoothstep(t, 0.06, KEY_AT[0] - 0.02) * (1 - THREE.MathUtils.smoothstep(t, KEY_AT[last] + 0.03, 0.8));
    let i = 0;
    while (i < last && t >= (KEY_AT[i] + KEY_AT[i + 1]) / 2) i++;
    const typed = KEY_AT.filter((at) => t >= at).length;
    const screen = this.weapon!.slots.body.children.find((o) => o instanceof THREE.Mesh && o.material === this.library.materials.screen);
    if (screen instanceof THREE.Mesh) (screen.geometry as THREE.BufferGeometry).setDrawRange(0, C4_DIGIT_INDICES[typed]);
    if (reach <= 0) return;
    // Entre duas teclas o dedo viaja; em cima dela, aperta.
    const [a, b] = t < KEY_AT[i] ? [Math.max(0, i - 1), i] : [i, Math.min(last, i + 1)];
    const span = KEY_AT[b] - KEY_AT[a];
    const u = span > 0 ? smooth(THREE.MathUtils.clamp((t - KEY_AT[a]) / span, 0, 1)) : 0;
    const press = Math.max(0, 1 - Math.abs(t - KEY_AT[i]) / 0.022);
    const matrix = holdMatrix(pressKey(KEYS[a][0] + (KEYS[b][0] - KEYS[a][0]) * u, KEYS[a][1] + (KEYS[b][1] - KEYS[a][1]) * u, 0.95 - press * 0.85), false);
    typeAt.setFromMatrixPosition(matrix).multiplyScalar(CM);
    hand.now.at.lerp(typeAt, reach);
    hand.now.turn.slerp(typeTurn.setFromRotationMatrix(matrix), reach);
    mixPose(hand.now.pose, hand.now.pose, PRESS, reach);
  }

  private effects(dt: number, weapon: Weapon3D, flash: number): void {
    this.flashLife = Math.max(0, this.flashLife - dt / 0.07);
    this.flash.visible = this.flashLife > 0;
    this.flashUniforms.life.value = this.flashLife;
    this.flashLight.intensity = this.flashLife * 3.4 * flash;
    // O fogo do molotov ilumina a garrafa e a luva.
    const fire = weapon.flame?.visible ? weapon.flame : null;
    if (fire) this.flashLight.intensity = 0.16 + Math.sin(this.time * 23) * 0.03 + Math.sin(this.time * 37) * 0.025;
    if (this.flashLife > 0 || fire) {
      this.group.updateWorldMatrix(true, true);
      this.lens.worldToLocal((fire ?? weapon.muzzle).getWorldPosition(this.flashLight.position));
      if (fire) this.flashLight.position.y += 0.045;
    }
    // Rajada comprida deixa o cano fumegando; tiro solto, não.
    this.heat = Math.max(0, this.heat - dt * 0.75);
    if (this.heat > 0.3 && !this.recoil.firing && (this.fume += dt * FUMES) >= 1) {
      this.fume = 0;
      this.smoke(0.014, 0, 0.34 * this.heat);
    }
    for (const puff of this.puffs) {
      if (puff.life <= 0) continue;
      puff.life -= dt / PUFF_SECONDS;
      puff.mesh.position.addScaledVector(puff.velocity, dt);
      puff.velocity.multiplyScalar(Math.exp(-3 * dt));
      puff.mesh.scale.addScalar(dt * 0.24);
      puff.mesh.rotation.z = puff.spin + (1 - puff.life) * 0.9;
      puff.mesh.material.opacity = Math.max(0, puff.life) ** 1.5 * puff.dense;
      puff.mesh.visible = puff.life > 0 && this.scope < 0.5;
    }
    for (const shell of this.shells) {
      if (shell.life <= 0) continue;
      shell.life -= dt;
      shell.velocity.y -= 9.8 * dt;
      shell.mesh.position.addScaledVector(shell.velocity, dt);
      shell.mesh.rotation.x += shell.spin.x * dt;
      shell.mesh.rotation.z += shell.spin.z * dt;
      shell.mesh.visible = shell.life > 0;
    }
  }

  /** Solta o que é da rig. Armas e materiais são da WeaponLibrary. */
  dispose(): void {
    this.holder.clear();
    for (const hand of [this.right, this.left]) hand?.rig.dispose();
    this.flash.removeFromParent();
    this.flashPlane.dispose();
    for (const puff of this.puffs) puff.mesh.material.dispose();
    this.puffTexture.dispose();
    for (const material of this.flashMaterials) material.dispose();
    this.casings.long.dispose();
    this.casings.short.dispose();
    this.flashLight.dispose();
    this.group.clear();
    this.weapon = null;
  }
}

/** Curva da mão no meio da troca de lugar, para não atravessar a arma. */
const ARC_LEFT = new THREE.Vector3(-0.055, 0.012, 0.02);
const ARC_RIGHT = new THREE.Vector3(0.05, 0.015, 0.02);
const toGun = new THREE.Matrix4();
const elbow = new THREE.Vector3();
const typeAt = new THREE.Vector3();
const typeTurn = new THREE.Quaternion();
