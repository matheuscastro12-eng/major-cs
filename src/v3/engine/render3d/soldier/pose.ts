// A pose de um soldado vivo: a bacia e as pernas seguem a passada, o tronco e a cabeça seguem a mira, e as mãos fecham na arma.
// Por cima entram coice, recarga, ferrolho, arremesso, saque, bomba e o tranco de quem leva tiro. Nada é criado por quadro.
import * as THREE from 'three';
import type { Spot } from '../arsenal/motion.ts';
import { SPECS } from '../arsenal/specs.ts';
import type { ReloadKind, WeaponModelId } from '../arsenal/specs.ts';
import { Recoil } from '../recoil.ts';
import { Drill } from './drill.ts';
import type { Way } from './drill.ts';
import { chase, clamp, ease, FOOT, Gait, lerp, ramp, Spring, wrap } from './gait.ts';
import type { Foot, GaitInput } from './gait.ts';
import { B, Skeleton, turn, X, Y, Z } from './skeleton.ts';
import type { LimbRoot } from './skeleton.ts';

export type HoldKind = 'rifle' | 'sniper' | 'smg' | 'pistol' | 'knife' | 'grenade';

/** O que a pose precisa saber da arma, no espaço dela (-Z é o cano). */
export interface Hold {
  kind: HoldKind;
  right: readonly [number, number, number];
  left: readonly [number, number, number] | null;
  /** Fim da coronha. */
  butt: readonly [number, number, number];
  /** Centro do carregador, para a mão que recarrega. */
  mag: readonly [number, number, number];
  /** Jeito de recarregar; sem ele, o mais comum da classe. */
  swap?: ReloadKind;
  /** Que arma é: dela saem o coice, a cadência e o desenho da rajada. */
  id?: WeaponModelId;
}

export interface PoseInput extends GaitInput {
  pitch: number;
  /** Luneta aberta: arma colada no rosto mesmo andando. */
  scoped: boolean;
  /** Há uma C4 no chão, e onde ela está em relação ao corpo: X para a esquerda, Z para a frente. */
  bomb: boolean; bombX: number; bombZ: number;
  /** Cego pela flash: o braço esquerdo tapa os olhos. */
  blind?: boolean;
  /** Plantando: onde a C4 dele está presa no cinto, a partir da junta da bacia. É lá que a mão vai buscá-la. */
  belt?: THREE.Vector3 | null;
}

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const T = { a: V(), b: V(), c: V(), n: V(), f: V(), t: V(), wrist: V(), pole: V(), eye: V(), aim: V(), up: V(), q: Q(), r: Q(), w: Q(), m: new THREE.Matrix4() };
/** De onde a mão vem, enquanto vai de um lugar da arma para outro. */
const FROM = { wrist: V(), pole: V(), turn: Q() };
const DEG = Math.PI / 180;

/** Olho em relação à junta da cabeça, no repouso. */
const EYE = [0, 0.092, 0.098] as const;
/** Altura do olho de pé e agachado: a mesma de onde a engine atira. */
export const EYE_STAND = 1.61;
export const EYE_LOW = 1.17;
/** Do pulso ao meio da palma, e da linha do osso à pele. */
const PALM = 0.082;
const SKIN = 0.02;
/** Do meio do carregador à palma que o segura por baixo. */
const MAG_RADIUS = 0.03;

/**
 * O que uma bala faz com quem segura, para uma arma de coice 1 (a AK): cano para cima, arma para trás em metros, ombro da coronha
 * levado, tronco que deita para trás e joelho que cede. `snap` é a mola do cano: fuzil automático volta antes da bala seguinte.
 * `brace` é quanto ele se joga para cima da arma no meio da rajada.
 */
interface Kick { up: number; back: number; twist: number; rock: number; give: number; snap: number; brace: number }
const NO_KICK: Kick = { up: 0, back: 0, twist: 0, rock: 0, give: 0, snap: 30, brace: 0 };
const KICK: Record<HoldKind, Kick> = {
  rifle: { up: 0.08, back: 0.048, twist: 0.066, rock: 0.012, give: 0.006, snap: 34, brace: 0.12 },
  smg: { up: 0.084, back: 0.046, twist: 0.052, rock: 0.01, give: 0.005, snap: 40, brace: 0.09 },
  sniper: { up: 0.088, back: 0.032, twist: 0.052, rock: 0.034, give: 0.008, snap: 15, brace: 0 },
  pistol: { up: 0.155, back: 0.024, twist: 0.012, rock: 0.012, give: 0.002, snap: 25, brace: 0.03 },
  knife: NO_KICK, grenade: NO_KICK,
};
/** Coice de quem ainda não disse que arma tem. */
const PLAIN_KICK: Record<HoldKind, number> = { rifle: 1, smg: 0.5, sniper: 2.6, pistol: 0.7, knife: 0, grenade: 0 };
/** Quanto o ferrolho anda para trás a cada bala, em metros, e em quanto tempo ele vai e volta. */
const SLIDE = { long: 0.062, short: 0.039, seconds: 0.07 };
/** Quanto o tronco fica de lado, inclinação parado e onde a cabeça encosta. */
const STANCE: Record<HoldKind, { blade: number; lean: number; cheek: number; chin: number }> = {
  rifle: { blade: 0.5, lean: 0.43, cheek: 0.26, chin: 0.09 }, sniper: { blade: 0.56, lean: 0.43, cheek: 0.29, chin: 0.1 },
  smg: { blade: 0.3, lean: 0.42, cheek: 0.05, chin: 0.05 }, pistol: { blade: 0.12, lean: 0.38, cheek: 0.02, chin: 0.05 },
  knife: { blade: 0.22, lean: 0.42, cheek: 0, chin: -0.02 }, grenade: { blade: 0.3, lean: 0.32, cheek: 0, chin: 0 },
};

const COLUMN = [B.spine, B.spine1, B.chest, B.neck, B.head] as const;
const LEFT_ARM = [B.armL, B.foreL, B.handL] as const;
/** Teto do giro de um braço que troca de tarefa, em radianos por segundo. */
const ARM_SPEED = 19;
/** Um braço que sai de onde estava, em relação ao peito, e chega aos poucos ao que a pose pede. `wait` é o tempo em que ele ainda não saiu. */
class Passage {
  left = 0;
  private wait = 0;
  private seconds = 1;
  private readonly from: THREE.Quaternion[];
  private readonly joints: readonly number[];
  private readonly bones: Skeleton;
  constructor(bones: Skeleton, joints: readonly number[]) {
    this.bones = bones;
    this.joints = joints;
    this.from = joints.map(Q);
  }

  start(seconds: number, wait = 0): void {
    const { turn: turns } = this.bones;
    T.q.copy(turns[B.chest]).invert();
    for (let n = 0; n < this.joints.length; n++) this.from[n].copy(T.q).multiply(turns[this.joints[n]]);
    this.left = 1;
    this.seconds = seconds;
    this.wait = wait;
  }

  step(dt: number): void {
    if (this.left <= 0) return;
    const { bones, joints, from } = this;
    const { turn: turns } = bones;
    let k = 1;
    if (this.wait > 0) this.wait -= dt;
    else {
      const before = ease(this.left);
      this.left -= dt / this.seconds;
      k = ease(Math.max(0, this.left)) / before;
    }
    // Cada quadro anda a partir do anterior, porque o alvo também se mexe. E nunca mais do que um braço gira: chegando, ele ainda pode estar longe.
    let late = false;
    for (let n = 0; n < joints.length; n++) {
      const to = turns[joints[n]];
      const was = T.q.copy(turns[B.chest]).multiply(from[n]);
      to.slerp(was, k);
      const far = to.angleTo(was);
      if (far <= ARM_SPEED * dt) continue;
      to.slerp(was, 1 - (ARM_SPEED * dt) / far);
      late = true;
    }
    if (late) this.left = Math.max(this.left, 1e-3);
    for (const b of joints) bones.place(b);
    T.q.copy(turns[B.chest]).invert();
    for (let n = 0; n < joints.length; n++) from[n].copy(T.q).multiply(turns[joints[n]]);
  }
}
/** A C4 no chão: a metros do pé de quem planta. */
export const LAID = 0.45;
/** Largar a arma e pôr as mãos na bomba, ou o contrário. */
const ARMS_SECONDS = 0.3;
/** Ajoelhar na bomba e levantar dela. */
const KNEEL_SECONDS = 0.34;
/** Da mão que larga a arma até a C4 pousar no chão, e a parte disso que ela leva para chegar às costas. */
const FETCH_SECONDS = 0.58;
const FETCH_REACH = 0.3;
/** Quanto antes de a granada sair o braço começa a ir para trás. */
export const THROW_WINDUP = 0.42;
const THROW_AFTER = 0.5;
/** Braço atrás da orelha, à espera da hora de soltar. */
const COCKED = -0.16;
/** Do instante em que a granada sai até a mão descer: só então ela pega a arma nova. */
const THROW_DOWN = 0.22;
const DRAW_SECONDS = 0.34;
/** Joelho nunca trava reto: daqui para cima (parte da perna toda) o calcanhar sobe ou a perna amacia. */
const SOFT_KNEE = 0.972;
/** Calcanhar todo no alto, no fim do apoio. */
const TIPTOE = 1.1;
/** O pé do modelo aponta 13 graus para fora no repouso: o giro que desconta isso. */
const TOE_OUT = { left: turn(Q(), -0.229, 0, 0), right: turn(Q(), 0.229, 0, 0) };
/** A arma nova sobe do quadril à guarda. */
const RISE_SECONDS = 0.26;
/** A arma que sai desce até o quadril antes de a outra subir de lá: o tempo é o do caminho. */
const STOW_SECONDS = 0.12;
const STOW_PACE = 0.26;
/** Do saque até a granada sair a engine leva 0,55 s: a mão a traz ao peito, a outra arranca o pino, e só então o braço arma. */
const PULL = 0.52;
/** Ciclo do fuzil de ferrolho e a puxada da alavanca no saque. */
const BOLT_SECONDS = 1.3;
const RACK_SECONDS = 0.62;
const SWAP: Record<HoldKind, ReloadKind> = { rifle: 'drop', sniper: 'bolt', smg: 'smg', pistol: 'pistol', knife: 'drop', grenade: 'drop' };

/** Rotação que inclina o corpo: `front` para a frente da mira, `left` para a esquerda. */
function tilt(out: THREE.Quaternion, front: number, left: number): THREE.Quaternion {
  const angle = Math.hypot(front, left);
  if (angle < 1e-5) return out.identity();
  return out.setFromAxisAngle(T.a.set(front / angle, 0, -left / angle), angle);
}
const bell = (t: number): number => Math.sin(clamp(t, 0, 1) * Math.PI);

/** Giro da mão com a palma para `palm` e o polegar para `thumb`. No repouso: dedos para fora, palma para baixo, polegar para a frente. Deixa os dedos em `T.f`. */
function handTurn(right: boolean, palm: THREE.Vector3, thumb: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const { f, m, up, aim } = T;
  if (right) f.crossVectors(palm, thumb);
  else f.crossVectors(thumb, palm);
  return out.setFromRotationMatrix(m.makeBasis(up.copy(f).multiplyScalar(right ? -1 : 1), aim.copy(palm).negate(), thumb));
}

/** O mesmo, com a palma acertada para ficar em esquadro com o polegar. */
const leftTurn = (palm: THREE.Vector3, thumb: THREE.Vector3): THREE.Quaternion => handTurn(false, palm.addScaledVector(thumb.normalize(), -palm.dot(thumb)).normalize(), thumb, Q());

/** Palma para cima embaixo do carregador, no espaço da arma. `back` desfaz esse giro. */
const UNDER = { t: new THREE.Vector3(-0.8, 0, -0.5), n: new THREE.Vector3(0.25, 0.9, -0.35), back: Q() };
UNDER.back.copy(leftTurn(UNDER.n.clone(), UNDER.t.clone())).invert();
/** Bolsa do colete, no peito: onde o pulso para e o giro da mão, de dedos para baixo e palma no pano. */
const POUCH = { at: new THREE.Vector3(0.16, -0.21, 0.2), turn: leftTurn(new THREE.Vector3(-0.2, -0.06, -1), new THREE.Vector3(-0.96, 0.22, 0.18)) };

export class SoldierPose {
  readonly gait: Gait;
  readonly bones: Skeleton;
  /** Onde a arma ficou, no corpo. */
  readonly weaponAt = V();
  readonly weaponTurn = Q();
  /** A arma que está saindo, ainda presa à mão que desce até o quadril. */
  readonly oldAt = V();
  readonly oldTurn = Q();
  /** Carregador fora do lugar, no espaço da arma; `magGone` some com ele entre o velho e o novo. */
  readonly magOffset = V();
  readonly magTurn = Q();
  magGone = false;
  /** Ferrolho: metros para trás; e alavanca, de 0 a 1. */
  boltPull = 0;
  boltLift = 0;
  /** A mão está vazia: a granada já saiu. */
  thrown = false;
  /** Plantando: quanto a C4 já andou do cinto ao chão, de 0 a 1, e onde ela está, no corpo. */
  fetched = 0;
  readonly chargeAt = V();

  /** Arma que espera o braço terminar o arremesso. */
  private next: Hold | null = null;
  private hold: Hold = { kind: 'knife', right: [0, 0, 0], left: null, butt: [0, 0, 0.27], mag: [0, -0.1, -0.1] };
  private kind: HoldKind = 'knife';
  private blade = 0.22;
  private lean = 0.2;
  private cheek = 0;
  private chin = 0;
  private chestYaw = 0;
  /** 1 arma na mira, 0 arma baixa da corrida. */
  private ready = 1;
  /** 1 com o olho na luneta. Fora dela, quem tem fuzil de precisão olha por cima, com a arma um pouco mais baixa. */
  private aim = 0;
  private sinceShot = 9;
  private drawn = 1;
  /** Recarga, ferrolho e alavanca do saque. */
  private readonly drill = new Drill();
  private swap: ReloadKind = 'drop';
  /** Quanto falta para a mão chegar ao quadril na troca de arma, e se ela ainda leva a arma velha. */
  private stow = 0;
  private carrying = false;
  /** No saque, a alavanca vai ser puxada. */
  private rack = false;
  /** Arma presa à mão direita, no espaço da mão: a de agora e a que sai. */
  private readonly pinAt = V();
  private readonly pinTurn = Q();
  private readonly oldPinAt = V();
  private readonly oldPinTurn = Q();
  /** Onde e como o carregador vazio se soltou, no corpo. */
  private loose = false;
  private readonly looseAt = V();
  private readonly looseTurn = Q();
  /** Tempo até soltar a granada (negativo antes). */
  private toss = 9;
  /** Quanto falta para a granada sair, quando já se sabe. */
  private due = 0;
  /** Tronco torcido para trás no preparo. */
  private wound = 0;
  /** Quanto a bacia desceu para o pé alcançar o chão. */
  private readonly sink = new Spring(30, 1);
  private fresh = true;
  private work = 0;
  /** Coice: a rajada inteira, e o que cada bala faz com a arma, com o ombro e com o tronco. */
  private readonly recoil = new Recoil();
  private readonly back = new Spring(30, 0.58);
  private readonly rise = new Spring(24, 0.55);
  private readonly side = new Spring(26, 0.55);
  private readonly twist = new Spring(21, 0.62);
  private readonly rock = new Spring(12, 0.62);
  /** Quanto a arma pula nele agora: agachado segura, andando solta. */
  private slack = 1;
  private readonly hitFront = new Spring(13, 0.6);
  private readonly hitLeft = new Spring(13, 0.6);
  private readonly hitTurn = new Spring(12, 0.6);
  private readonly headFront = new Spring(17, 0.5);
  private readonly headLeft = new Spring(17, 0.5);
  private readonly headTurn = new Spring(17, 0.5);
  private readonly buckle = new Spring(12, 0.7);
  /** Bacia empurrada no sentido da bala, em metros. Os pés ficam, e dão o passo se ela for longe demais. */
  private readonly shoveFront = new Spring(11, 0.7);
  private readonly shoveLeft = new Spring(11, 0.7);
  /** A arma foge da mira com o tranco: cano para cima, para o lado e deitado. */
  private readonly jarUp = new Spring(12, 0.6);
  private readonly jarSide = new Spring(12, 0.6);
  private readonly jarRoll = new Spring(11, 0.55);
  private readonly springs = [
    this.back, this.rise, this.side, this.twist, this.rock, this.hitFront, this.hitLeft, this.hitTurn, this.headFront, this.headLeft, this.headTurn, this.buckle,
    this.shoveFront, this.shoveLeft, this.jarUp, this.jarSide, this.jarRoll,
  ];
  private kneeling = false;
  private bombX = 0;
  private bombY = 0.135;
  private bombZ = 0.4;
  /** Os dois braços na troca de tarefa. */
  private readonly passL: Passage;
  private readonly passR: Passage;
  /** 0 a 1: o quanto a flash ainda o faz se proteger. */
  private dazed = 0;
  private readonly leftFrom = LEFT_ARM.map(Q);
  /** O braço que protege, no quadro anterior, em relação ao peito. */
  private readonly leftLast = LEFT_ARM.map(Q);
  private shielding = false;
  private readonly handR = V();
  private readonly handL = V();
  /** Torção de cada antebraço, e quanto ela pode mudar neste quadro: passando de meia volta, ele desenrola em vez de saltar. */
  private twistL = NaN;
  private twistR = NaN;
  private untwist = 0;
  /** Cada um respira, balança e se planta um pouco diferente. */
  private readonly vary: number;
  private clock: number;
  /** O jeito de cada um segurar a arma: mais de lado, mais debruçado, rosto mais colado e cotovelo mais aberto. De -1 a 1; agachado, tronco e lado são iguais para todos. */
  private readonly habit: { blade: number; lean: number; cheek: number; elbow: number };
  /** Mira do quadro anterior, e o quanto o olhar vai à frente do tronco no giro. */
  private lastYaw = NaN;
  private readonly lead = new Spring(13, 0.85);
  /** Segundos parado e sem nada acontecendo; e a olhada para o lado: quanto dela, e para onde. */
  private still = 0;
  private glance = 0;
  private aside = 0;
  /** Fôlego: sobe na corrida, e quem para ainda respira fundo por uns segundos. */
  private effort = 0;
  private lungs = 0;

  constructor(bones: Skeleton, vary = 0.5) {
    this.bones = bones;
    this.passL = new Passage(bones, [B.clavL, ...LEFT_ARM]);
    this.passR = new Passage(bones, [B.clavR, B.armR, B.foreR, B.handR]);
    this.gait = new Gait(vary);
    this.vary = vary;
    this.clock = vary * 40;
    this.habit = { blade: Math.sin(vary * 53), lean: Math.sin(vary * 37 + 1), cheek: Math.sin(vary * 71 + 2), elbow: Math.sin(vary * 23 + 4) };
  }

  /** A engine troca a mão no mesmo instante em que a granada sai: aqui o braço termina o gesto antes de pegar a arma nova. */
  setHold(hold: Hold): void {
    if (this.kind === 'grenade' && this.toss > -0.1 && this.toss < THROW_DOWN) this.next = hold;
    else this.take(hold);
  }

  private take(hold: Hold): void {
    this.next = null;
    this.putAway(this.armed || this.stowing, hold.kind === 'grenade');
    this.hold = hold;
    this.kind = hold.kind;
    this.swap = hold.swap ?? SWAP[hold.kind];
    this.recoil.load(hold.id ?? null);
    this.rack = true;
    this.drill.stop();
    // Pegou a granada, o gesto inteiro já começa: a engine solta meio segundo depois e só avisa em cima da hora.
    // Guardou sem soltar, o preparo acaba aqui. Depois do arremesso, o tronco ainda termina o gesto.
    if (hold.kind === 'grenade' ? this.toss >= 0 : this.toss < 0) {
      this.toss = hold.kind === 'grenade' ? -PULL : 9;
      this.due = 0;
    }
  }

  /** A mão direita desce ao quadril, com a arma que tinha ou vazia, e a outra só aparece lá embaixo. A esquerda espera a arma nova subir, a não ser que já tenha o que fazer (`busy`). */
  private putAway(carrying: boolean, busy: boolean): void {
    const { at, turn: turns } = this.bones;
    // Trocou de novo no meio do caminho: a que está na mão é a mesma de antes.
    if (!this.stowing) {
      T.q.copy(turns[B.handR]).invert();
      this.oldPinTurn.copy(T.q).multiply(this.weaponTurn);
      this.oldPinAt.copy(this.weaponAt).sub(at[B.handR]).applyQuaternion(T.q);
    }
    this.carrying = carrying;
    this.stow = busy ? STOW_SECONDS : clamp(this.toHip(T.wrist).distanceTo(at[B.handR]) * STOW_PACE, 0.1, 0.2);
    this.drawn = 0;
    this.passR.start(this.stow);
    if (busy) this.passL.start(0.2);
    else this.passL.start(this.stow + RISE_SECONDS - 0.08, 0.08);
  }

  /** Onde a mão direita guarda e pega as armas. */
  private toHip(out: THREE.Vector3): THREE.Vector3 {
    const { at, turn: turns } = this.bones;
    return out.set(-0.27, 0.05, -0.03).applyQuaternion(turns[B.hips]).add(at[B.hips]);
  }

  get stance(): number { return this.blade; }

  /** 0 de pé, 1 de joelhos na bomba. */
  get kneel(): number { return ease(this.work); }

  /** A arma de agora está na mão. Na bomba ela fica guardada, e volta quando ele já está quase de pé. A que espera o arremesso acabar ainda não apareceu. */
  get armed(): boolean { return !this.thrown && !this.next && this.stow <= 0 && !this.kneeling && this.kneel < 0.6; }

  /** A arma que está saindo ainda vai na mão, até o quadril. */
  get stowing(): boolean { return this.stow > 0 && this.carrying; }

  shoot(strength = 1): void {
    if (this.next) this.take(this.next);
    this.thrown = false;
    if (this.stow > 0 || this.drill.on) {
      // Atirou no meio do gesto: as mãos voltam depressa para a pegada, sem salto.
      this.stow = 0;
      this.drill.stop();
      this.passR.start(0.1);
      this.passL.start(0.12);
    }
    const kick = KICK[this.kind];
    const { id } = this.hold;
    const pistol = this.kind === 'pistol';
    const power = this.recoil.fire() * strength * (id ? SPECS[id].kick : PLAIN_KICK[this.kind]) ** (pistol ? 0.8 : 1);
    const { slack } = this;
    // Arma pesada demora mais para voltar: a Deagle e a AWP ficam no alto um instante.
    this.rise.tune(pistol ? kick.snap / Math.max(0.8, power ** 0.5) : kick.snap, 0.55);
    this.back.tune(this.kind === 'sniper' ? 15 : 30, 0.58);
    this.rise.push(kick.up * power * slack);
    this.back.push(kick.back * power * lerp(1, slack, 0.4));
    this.side.push(kick.up * 0.55 * power * slack * this.recoil.jab);
    this.twist.push(-kick.twist * power * slack);
    this.rock.push(kick.rock * power * slack);
    this.buckle.push(-kick.give * power);
    this.sinceShot = 0;
    if (this.kind === 'sniper') this.drill.cycle((id && SPECS[id].cycle) ?? BOLT_SECONDS);
  }

  reload(seconds: number): void {
    if (this.next) this.take(this.next);
    this.drill.reload(this.swap, seconds);
  }

  /** A granada sai da mão daqui a `seconds`. */
  throwIn(seconds: number): void {
    if (this.due > 0 || this.next || (this.toss >= 0 && this.toss < 5)) return;
    this.due = Math.max(0.02, Math.min(THROW_WINDUP, seconds));
    if (this.toss > 5) this.toss = -this.due;
    this.thrown = false;
  }

  /** Bala no corpo: `front` e `left` são o sentido dela nos eixos da mira, `part` 0 cabeça, 1 peito, 2 barriga, 3 pernas. */
  hit(front: number, left: number, part: number, force: number): void {
    const side = Math.sin(this.clock * 57.3) > 0 ? 1 : -1;
    /** Cada bala soma, com teto: a rajada sacode sem dobrar o corpo ao meio. */
    const jolt = (s: Spring, by: number, most = 1.5) => { s.v = clamp(s.v + by * force, -Math.abs(by) * most - Math.abs(s.v) * 0.3, Math.abs(by) * most + Math.abs(s.v) * 0.3); };
    if (part === 0) {
      // A cabeça estala no sentido da bala, o corpo vai atrás dela e os braços afrouxam.
      jolt(this.headFront, front * 19);
      jolt(this.headLeft, left * 19);
      jolt(this.headTurn, side * 13);
      jolt(this.hitFront, front * 8);
      jolt(this.hitLeft, left * 8);
      jolt(this.hitTurn, side * 5);
      jolt(this.shoveFront, front * 1.1);
      jolt(this.shoveLeft, left * 1.1);
      jolt(this.buckle, -1.6);
      jolt(this.jarUp, -5.5);
      jolt(this.jarSide, side * 5);
      jolt(this.jarRoll, side * 6);
    } else if (part === 3) {
      // O joelho cede: o corpo desce e tomba para o lado da perna atingida.
      jolt(this.buckle, -4.6);
      jolt(this.hitLeft, left * 4 - side * 6);
      jolt(this.hitFront, 7.5);
      jolt(this.hitTurn, side * 6);
      jolt(this.shoveFront, front * 1.4);
      jolt(this.shoveLeft, left * 1.4 - side * 0.9);
      jolt(this.headFront, -4);
      jolt(this.jarUp, -5);
      jolt(this.jarSide, -side * 5);
      jolt(this.jarRoll, side * 4);
    } else {
      const chest = part === 1 ? 1 : 0.6;
      // Barriga dobra o corpo para a frente; peito empurra no sentido da bala e torce o ombro que ela pegou.
      jolt(this.hitFront, part === 2 ? 9.5 : front * 12.5);
      jolt(this.hitLeft, left * 12.5 * chest);
      jolt(this.hitTurn, side * 11 * Math.abs(front) + left * 6);
      // O queixo fica para trás do tronco.
      jolt(this.headFront, front * -9);
      jolt(this.headLeft, left * -9);
      jolt(this.headTurn, side * -5);
      jolt(this.shoveFront, front * 2.1);
      jolt(this.shoveLeft, left * 2.1);
      jolt(this.buckle, part === 2 ? -3 : -2.1);
      jolt(this.jarUp, part === 2 ? -6 : 7);
      jolt(this.jarSide, side * 7.5);
      jolt(this.jarRoll, side * -5);
    }
  }

  /** Cada um num ponto do ciclo da respiração. */
  desync(seconds: number): void { this.clock += seconds * 3; }

  reset(i: PoseInput): void {
    if (this.next) this.take(this.next);
    this.passL.left = this.passR.left = this.due = this.wound = this.stow = this.effort = 0;
    this.fresh = true;
    this.kneeling = i.kneel;
    this.drill.stop();
    i.blade = STANCE[this.kind].blade + this.habit.blade * 0.1 * (1 - i.crouch);
    this.gait.reset(i);
    for (const s of this.springs) s.reset();
    this.recoil.reset();
    this.ready = this.drawn = 1;
    this.aim = i.scoped ? 1 : 0;
    this.sinceShot = this.toss = 9;
    this.dazed = 0;
    this.shielding = false;
    this.work = this.fetched = i.kneel ? 1 : 0;
    this.twistL = this.twistR = this.lastYaw = NaN;
    this.lead.reset();
    this.still = this.glance = 0;
    this.thrown = false;
    this.blade = STANCE[this.kind].blade + this.habit.blade * 0.1 * (1 - i.crouch);
    this.lean = STANCE[this.kind].lean + this.habit.lean * 0.035 * (1 - i.crouch);
    this.chestYaw = -this.blade;
  }

  update(i: PoseInput): void {
    const { dt } = i;
    const { gait, bones, kind } = this;
    const { at } = bones;
    this.clock += dt;
    this.sinceShot += dt;
    this.untwist = 16 * dt;
    for (const s of this.springs) s.step(dt);
    const { recoil } = this;
    recoil.step(dt);
    // A engine baixa a mira para segurar a rajada, e a bala sai acima dela: olho, tronco e cano ficam na linha da bala.
    const look = i.pitch + recoil.lift;
    const soft = chase(9, dt);
    const form = STANCE[kind];
    const { habit } = this;
    this.blade += (form.blade + habit.blade * 0.1 * (1 - i.crouch) - this.blade) * soft;
    this.lean += (form.lean + habit.lean * 0.035 * (1 - i.crouch) - this.lean) * soft;
    this.cheek += (form.cheek * (1 + habit.cheek * 0.3) - this.cheek) * soft;
    this.chin += (form.chin - this.chin) * soft;
    this.work = clamp(this.work + (i.kneel ? dt : -dt) / KNEEL_SECONDS, 0, 1);
    if (this.stow <= 0) this.drawn = Math.min(1, this.drawn + dt / DRAW_SECONDS);
    const { dazed } = this;
    const blind = i.blind && !i.kneel;
    if (blind && !this.shielding) this.dazzle();
    this.dazed += ((blind ? 1 : 0) - dazed) * chase(blind ? 15 : 7, dt);
    // Carregador que encaixa, palma no ferrolho: a arma e quem a segura sentem.
    const jolt = this.drill.step(dt);
    if (jolt) {
      this.rise.v += jolt * 1.5;
      this.back.v += jolt * 0.5;
      this.hitFront.v += jolt * 0.45;
      this.buckle.v -= jolt * 0.3;
    }
    if (this.toss < 5) {
      const before = this.toss;
      if (before >= 0) this.toss += dt;
      else if (this.due > 0) {
        this.due -= dt;
        // Avisado cedo, ele espera armado; em cima da hora, corre para soltar junto com a engine.
        if (this.due <= 0) this.toss = this.due = 0;
        else if (before + dt < -this.due) this.toss *= this.due / (this.due + dt);
        else this.toss = Math.min(before + dt, Math.max(before, -this.due));
      } else this.toss = Math.min(before + dt, Math.max(before, COCKED));
      if (before < 0 && this.toss >= 0) this.thrown = this.kind === 'grenade';
      if (this.next && this.toss >= THROW_DOWN) this.take(this.next);
      else if (this.toss > THROW_AFTER) this.toss = 9;
    }

    // De joelhos na bomba as pernas são as do agachado.
    const work = ease(this.work);
    const crouch = i.crouch = Math.max(i.crouch, work);
    i.blade = this.blade * (1 - 0.6 * work);
    gait.update(i);

    const speed = Math.hypot(i.vx, i.vz);
    const { run } = gait;
    const mv = gait.moving;
    const move = wrap(Math.atan2(i.vx, i.vz) - i.yaw);
    this.slack = lerp(lerp(1, 0.62, crouch), 1.4, mv);
    // Correndo sem atirar há um instante a arma baixa um pouco; parou, atirou ou abriu a luneta, volta para a cara.
    const wantReady = i.scoped || this.sinceShot < 0.55 ? 1 : lerp(1, 0.25, ramp(speed, 3.4, 4.8)) * (1 - 0.4 * dazed) * (1 - 0.3 * this.glance);
    this.ready += (wantReady - this.ready) * chase(wantReady > this.ready ? 20 : 6, dt);
    this.aim += ((i.scoped ? 1 : 0) - this.aim) * chase(i.scoped ? 17 : 9, dt);
    this.watch(i, speed);
    // Quanto o rosto sai da coronha.
    const over = kind === 'sniper' ? 1 - this.aim : 0;
    const reload = this.drill.busy;
    this.wound = this.toss < 5 ? this.windup() : this.wound * (1 - chase(12, dt));
    const wind = this.wound;
    const follow = this.toss < 5 ? ramp(this.toss, -0.1, 0.06) * (1 - ramp(this.toss, 0.16, THROW_AFTER)) : 0;

    // ── Tronco ──
    this.effort += (mv * run - this.effort) * chase(mv * run > this.effort ? 0.4 : 0.22, dt);
    this.lungs += dt * lerp(1.6, 3.4, this.effort);
    // Agachado o peito tem menos folga, e a coronha não sai do ombro.
    const breath = Math.sin(this.lungs + this.vary * 6) * lerp(1, 1.9, this.effort) * (1 - 0.7 * mv) * (1 - 0.4 * crouch);
    // Parado ninguém é estátua: o peso fica uns segundos numa perna e passa para a outra. O tronco compensa, e a cabeça quase não sai da mira.
    const calm = (1 - mv) * (1 - work) * lerp(1, 0.45, crouch);
    const beat = this.clock * lerp(0.5, 0.74, this.vary);
    const drift = Math.tanh(2.6 * (Math.sin(beat) + 0.6 * Math.sin(beat * 0.618 + this.vary * 11))) * calm;
    // Para a esquerda o quadril já vira para lá: o peito fica menos de lado.
    const bladeNow = this.blade * lerp(1, 0.35, clamp(gait.hipYaw, 0, 0.95) / 0.95) * (1 - 1.2 * work) * lerp(1, 0.75, run * mv * (1 - this.ready));
    const freeArms = kind === 'knife' || kind === 'grenade';
    // Arma na mira segura o peito; baixa, na corrida, o ombro volta a girar contra o quadril.
    const counter = gait.chestTwist * (freeArms ? 0.3 : lerp(0.2, 0.08, this.ready));
    this.chestYaw += (-bladeNow - this.chestYaw) * chase(12, dt);
    const chestYaw = this.chestYaw + counter + this.hitTurn.x + this.twist.x - wind * 0.62 + follow * 0.6 + drift * 0.03 - this.lead.x;
    // Andando agachado o tronco deita para a frente: a bacia fica mais alta e o joelho passa longe do chão.
    const creep = crouch * mv * (1 - work);
    // De costas o tronco segue para a frente: quem se deita para trás cai.
    const paceF = mv * lerp(0.05, 0.19, run) * Math.max(-0.1, Math.cos(move));
    const paceL = mv * lerp(0.04, 0.1, run) * Math.sin(move);
    // O que é do jeito de estar, e que define a altura da bacia...
    const rest = this.lean + paceF + crouch * 0.16 + creep * 0.32 + work * 0.8 + dazed * 0.08 + reload * 0.05 - over * 0.02;
    const hipRest = 0.08 + paceF * 0.75 + crouch * 0.06 + creep * 0.3 + work * 0.16;
    // ...e o que é balanço: peso, tranco, coice, arremesso e pouso. Nele a cabeça anda e a bacia não sobe para compensar.
    const front = rest - look * (0.42 - 0.2 * work) + gait.leanF + gait.lagF - gait.squat * 1.1 - breath * 0.02 + this.hitFront.x - this.rock.x
      + recoil.brace * KICK[kind].brace * lerp(1, 0.5, crouch)
      - wind * 0.2 + follow * 0.3 + gait.aloft * 0.07 - gait.dip * 1.3;
    const left = paceL + gait.leanL + gait.lagL + this.hitLeft.x - drift * 0.048 - wind * 0.1 + follow * 0.06 - dazed * 0.06;
    const hipFront = hipRest + gait.leanF * 0.6 - gait.squat * 0.7 + this.hitFront.x * 0.2 - wind * 0.05 + follow * 0.1;
    const hipLeft = (paceL + gait.leanL) * 0.6 + this.hitLeft.x * 0.6 + drift * 0.01;
    const { q } = T;
    const hips = bones.turn[B.hips];
    // No arremesso o quadril abre com o braço e chega antes dele.
    tilt(hips, hipFront, hipLeft).multiply(turn(q, gait.hipYaw + gait.hipTwist - wind * 0.24 + follow * 0.22, 0, gait.hipRoll + drift * 0.075));
    const chest = bones.turn[B.chest];
    tilt(chest, front, left).multiply(turn(q, chestYaw, 0, -gait.hipRoll * 0.4 - drift * 0.012));
    bones.turn[B.spine].copy(hips).slerp(chest, 0.36);
    bones.turn[B.spine1].copy(hips).slerp(chest, 0.72);
    // A cabeça fica na mira; com rifle ela deita na coronha.
    const head = bones.turn[B.head];
    const cheek = this.cheek * lerp(0.35, 1, this.ready) * (1 - work) * (1 - 0.5 * reload) * (1 - 0.7 * over + 0.45 * this.aim) * (1 - 0.6 * this.glance);
    const down = this.chin * this.ready * (1 - over) - look * 0.92 + work * 0.75 + this.headFront.x + reload * 0.24 + dazed * 0.36;
    tilt(head, down, this.headLeft.x - cheek - dazed * 0.12).multiply(turn(q, -cheek * 0.25 + this.headTurn.x + counter * 0.2 + reload * 0.1 - dazed * 0.55, 0, 0));
    bones.turn[B.neck].copy(chest).slerp(head, 0.5);

    // ── Altura: o olho fica onde a engine mira ──
    at[B.hips].set(0, 0, 0);
    for (const b of COLUMN) bones.place(b);
    const eye = T.eye.set(EYE[0], EYE[1], EYE[2]).applyQuaternion(head).add(at[B.head]);
    const wantEye = lerp(EYE_STAND, EYE_LOW, crouch) - (0.02 + mv * lerp(0.03, 0.05, run)) * (1 - crouch) - work * 0.58 - dazed * 0.035 + breath * 0.005;
    // Tronco inclinado: a bacia recua metade do que a cabeça avança, e o peso fica entre os pés.
    const share = chase(14, dt);
    // O tranco do tiro fica de fora: nele quem anda é a cabeça, com o quadril parado.
    gait.shiftF += (-(eye.z - this.hitFront.x * 0.6 + this.rock.x * 0.5 - 0.05) * lerp(lerp(0.55, 0.75, crouch), 0.3, work) - gait.shiftF) * share;
    gait.shiftL += (-(eye.x - this.hitLeft.x * 0.6) * 0.6 + gait.sway + drift * 0.032 - gait.shiftL) * share;
    // Olhando para cima ou para baixo quem trabalha é o pescoço: a perna não dobra nem estica para segurar o olho.
    const gaze = look * (look > 0 ? 0.3 : 0.5);
    const column = this.column(hipRest, rest - gaze * (0.42 - 0.2 * work), this.chin * this.ready * (1 - over) - gaze * 0.92 + work * 0.75);
    let height = clamp(wantEye - column + gait.bob + gait.dip + gait.squat + this.buckle.x - recoil.brace * 0.028 * (1 - crouch), 0.3, 0.885);
    const [pushL, pushF] = [this.shoveLeft.x, this.shoveFront.x - this.rock.x * 0.12 - wind * 0.05 + follow * 0.07];
    at[B.hips].set(gait.shiftL + pushL, height, gait.shiftF + pushF);
    // A bacia desce um pouco para o pé de apoio alcançar o chão. Mais que isso, quem cede é o pé: ele dá o passo.
    const deep = Math.max(0, this.sag(gait.left, B.thighL, i, mv), this.sag(gait.right, B.thighR, i, mv));
    if (this.fresh) this.sink.x = deep;
    else this.sink.step(dt, deep);
    // Muito atrás, a bota sairia do lugar.
    this.sink.x = Math.max(this.sink.x, deep - lerp(0.018, 0.04, mv));
    this.fresh = false;
    height -= this.sink.x;
    at[B.hips].y = height;
    for (const b of COLUMN) bones.place(b);
    eye.set(EYE[0], EYE[1], EYE[2]).applyQuaternion(head).add(at[B.head]);

    this.leg(gait.left, B.thighL, i, crouch);
    this.leg(gait.right, B.thighR, i, crouch);

    // ── Ombros ──
    const stock = kind === 'rifle' || kind === 'sniper';
    const reachF = (stock || kind === 'smg' ? 0.2 : kind === 'pistol' ? 0.16 : 0.06) * (1 - work) + work * 0.3;
    // O peito que enche levanta os ombros.
    bones.follow(B.clavL, turn(T.q, -reachF * 1.1 - (stock ? 0.06 + 0.12 * Math.max(0, look) : 0), 0, 0.05 + 0.04 * this.ready + breath * 0.042));
    // Quem leva o coice é o ombro da coronha: ele vai para trás e o rosto fica na mira.
    bones.follow(B.clavR, turn(q, (stock ? 0.1 : reachF) - this.back.x * (stock ? 3.4 : 1.2), 0, (stock ? -0.16 * this.ready - 0.03 : -0.05) - 0.1 * this.aim - breath * 0.034));
    bones.place(B.clavL);
    bones.place(B.clavR);
    bones.place(B.armL);
    bones.place(B.armR);

    // ── Arma e mãos ──
    this.magOffset.set(0, 0, 0);
    this.magTurn.identity();
    this.magGone = false;
    this.boltPull = this.boltLift = 0;
    if (i.kneel !== this.kneeling) {
      // Ajoelhou: a arma vai para o quadril antes de a mão ir para a bomba. Levantou: a mão volta lá para buscá-la.
      this.putAway(i.kneel && (this.armed || this.stowing), i.kneel);
      this.kneeling = i.kneel;
      this.rack = false;
      this.drill.stop();
    }
    if (i.kneel) this.onBomb(i);
    else if (kind === 'knife') this.knife(i);
    else if (kind === 'grenade') this.grenade(i);
    else this.gun(i, calm);
    if (blind || dazed > 0.01) this.shield(ease(dazed), dt);
    else this.shielding = false;
    this.turnHead();
    if (this.stow > 0 || this.passL.left > 0 || this.passR.left > 0) this.passArms(dt);
    bones.write();
  }

  /** O que ele faz com os olhos: no giro o rosto vai na frente e o tronco atrás; parado há segundos, dá uma olhada para o lado e volta à mira. */
  private watch(i: PoseInput, speed: number): void {
    const { dt, yaw } = i;
    const rate = dt > 0 && this.lastYaw === this.lastYaw ? wrap(yaw - this.lastYaw) / dt : 0;
    this.lastYaw = yaw;
    this.lead.step(dt, clamp(rate * 0.045, -0.17, 0.17) * (1 - ease(this.work)));
    const quiet = speed < 0.3 && Math.abs(rate) < 0.5 && this.sinceShot > 2 && !i.scoped && !i.kneel && !i.blind && !i.air
      && !this.drill.on && this.toss > 5 && this.stow <= 0 && Math.abs(this.hitFront.x) + Math.abs(this.headFront.x) < 0.02;
    this.still = quiet ? this.still + dt : 0;
    const every = lerp(3.6, 6.2, this.vary);
    const n = Math.floor(this.still / every);
    const u = this.still - n * every;
    const want = ramp(u, every - 1.7, every - 1.45) * (1 - ramp(u, every - 0.75, every - 0.5));
    if (!want && this.glance < 0.02) {
      const s = Math.sin(n * 2.4 + this.vary * 40 + this.clock * 0.01);
      this.aside = Math.sign(s) * (0.34 + 0.22 * Math.abs(s));
    }
    // Aconteceu alguma coisa: o rosto volta para a arma na hora.
    this.glance += (want - this.glance) * chase(quiet ? 14 : 24, dt);
  }

  /** O olhar entra por último, em volta do pescoço: a arma e o tronco não vão junto com ele. */
  private turnHead(): void {
    const yaw = this.glance * this.aside + this.lead.x * 0.6;
    if (Math.abs(yaw) < 1e-4) return;
    const { bones } = this;
    bones.turn[B.neck].premultiply(turn(T.q, yaw * 0.4, 0, 0));
    bones.turn[B.head].premultiply(turn(T.q, yaw, 0, 0));
    bones.place(B.head);
  }

  /** A flash estoura: a cabeça foge do clarão, o tronco recua, a arma cai da mira e ele se encolhe. */
  private dazzle(): void {
    const { turn: turns } = this.bones;
    const chest = T.w.copy(turns[B.chest]).invert();
    LEFT_ARM.forEach((b, n) => this.leftLast[n].copy(chest).multiply(turns[b]));
    this.shielding = true;
    this.headFront.v -= 4;
    this.headTurn.v -= 9;
    this.hitFront.v -= 3;
    this.hitTurn.v -= 2;
    this.buckle.v -= 1.1;
    this.jarUp.v -= 3;
  }

  /** Cego: o antebraço esquerdo sobe à frente dos olhos, com a palma para fora. */
  private shield(k: number, dt: number): void {
    const { leftFrom, leftLast } = this;
    const { turn: turns } = this.bones;
    const { eye } = T;
    for (let n = 0; n < LEFT_ARM.length; n++) leftFrom[n].copy(turns[LEFT_ARM[n]]);
    T.wrist.set(eye.x + 0.08, eye.y - 0.04, eye.z + 0.1);
    this.freeHand(false, T.wrist, T.f.set(-0.85, 0.5, 0.1), T.n.set(0.1, 0.15, 1), T.pole.set(0.9, -0.75, 0.3), false);
    const chest = T.w.copy(turns[B.chest]).invert();
    for (let n = 0; n < LEFT_ARM.length; n++) {
      const goal = T.q.copy(leftFrom[n]).slerp(turns[LEFT_ARM[n]], k).premultiply(chest);
      // Correndo de faca o caminho mais curto troca de lado no meio: o braço vira depressa, nunca num quadro só.
      leftLast[n].rotateTowards(goal, 13 * dt);
      turns[LEFT_ARM[n]].copy(turns[B.chest]).multiply(leftLast[n]);
    }
  }

  /** Troca de tarefa: a mão passa pelo quadril, os braços chegam aos poucos, e o que ela segura vai preso a ela. Nada salta nem fica no ar. */
  private passArms(dt: number): void {
    const { bones, pinAt, pinTurn, weaponAt, weaponTurn, oldAt, oldTurn } = this;
    const { turn: turns, at } = bones;
    T.q.copy(turns[B.handR]).invert();
    pinTurn.copy(T.q).multiply(weaponTurn);
    pinAt.copy(weaponAt).sub(at[B.handR]).applyQuaternion(T.q);
    if (this.stow > 0) {
      // Cano para o chão e para a frente, por fora da perna.
      this.freeHand(true, this.toHip(T.wrist), T.f.set(-0.53, -0.74, 0.41), T.n.set(0.84, -0.5, 0.2), T.pole.set(-0.6, -0.1, -0.9), false);
    }
    this.passL.step(dt);
    this.passR.step(dt);
    weaponTurn.copy(turns[B.handR]).multiply(pinTurn);
    weaponAt.copy(pinAt).applyQuaternion(turns[B.handR]).add(at[B.handR]);
    if (this.stow <= 0) return;
    oldTurn.copy(turns[B.handR]).multiply(this.oldPinTurn);
    oldAt.copy(this.oldPinAt).applyQuaternion(turns[B.handR]).add(at[B.handR]);
    this.stow -= dt;
    if (this.stow > 0) return;
    // Chegou ao quadril: larga uma, pega a outra e sobe com ela.
    this.thrown = false;
    this.passR.start(this.kneeling ? ARMS_SECONDS : this.kind === 'grenade' ? 0.13 : RISE_SECONDS);
    if (this.rack) this.drill.draw(this.swap, RACK_SECONDS);
    this.rack = false;
  }

  /** Altura do olho sobre a bacia com estas inclinações, só no plano da frente. */
  private column(hips: number, chest: number, head: number): number {
    const { bones: rest } = this.bones.rest;
    const up = (b: number, a: number) => rest[b].offset.y * Math.cos(a) - rest[b].offset.z * Math.sin(a);
    return up(B.spine, hips) + up(B.spine1, lerp(hips, chest, 0.36)) + up(B.chest, lerp(hips, chest, 0.72)) + up(B.neck, chest)
      + up(B.head, (chest + head) / 2) + EYE[1] * Math.cos(head) - EYE[2] * Math.sin(head);
  }

  /** Quanto a bacia tem de descer para esta perna alcançar o apoio (andando, com o calcanhar no alto), ou o degrau de baixo onde ela vai pisar. */
  private sag(f: Foot, root: LimbRoot, i: PoseInput, mv: number): number {
    if (!f.planted) return clamp(f.drop, 0, 0.3) * ease((f.u - 0.35) / 0.6);
    const { bones } = this;
    const hip = bones.place(root);
    const l = (bones.rest.thigh + bones.rest.shin) * 0.985;
    const [s, c] = [Math.sin(i.yaw), Math.cos(i.yaw)];
    const from = (forward: number, high: number) => {
      const [x, z] = [f.fx + Math.sin(f.fyaw) * forward - i.x, f.fz + Math.cos(f.fyaw) * forward - i.z];
      const d2 = (x * c - z * s - hip.x) ** 2 + (x * s + z * c - hip.z) ** 2;
      return f.fy - i.y + high + Math.sqrt(Math.max(0.01, l * l - d2));
    };
    const flat = from(0, FOOT.ankle);
    const most = mv > 0.05 ? Math.max(flat, lerp(flat, from(0.15, 0.17), mv)) : flat;
    return Math.min(hip.y - most, lerp(0.2, 0.09 + 0.08 * this.gait.brake, mv) + clamp(i.y - f.fy, 0, 0.3));
  }

  /** Tornozelo do mundo para o corpo. */
  private local(f: Foot, i: PoseInput, out: THREE.Vector3): THREE.Vector3 {
    const [s, c] = [Math.sin(i.yaw), Math.cos(i.yaw)];
    const [x, z] = [f.x - i.x, f.z - i.z];
    return out.set(x * c - z * s, f.y - i.y, x * s + z * c);
  }

  private leg(f: Foot, root: LimbRoot, i: PoseInput, crouch: number): void {
    const { bones, gait } = this;
    const hip = bones.place(root);
    const whole = bones.rest.thigh + bones.rest.shin;
    const soft = whole * SOFT_KNEE;
    const target = this.local(f, i, T.b);
    let far = target.distanceTo(hip);
    if (f.planted) {
      const behind = (hip.x - target.x) * Math.sin(f.yaw - i.yaw) + (hip.z - target.z) * Math.cos(f.yaw - i.yaw);
      const most = Math.min(TIPTOE, Math.max(f.pitch, f.heel) + 15 * i.dt);
      if (far > soft && behind > 0 && f.pitch < most) {
        // O corpo passou do ponto: o calcanhar sobe o que faltar, em vez de o joelho estalar.
        let [low, high] = [Math.max(0, f.pitch), most];
        for (let n = 0; n < 6; n++) {
          const mid = (low + high) / 2;
          gait.stand(f, mid);
          if (this.local(f, i, target).distanceTo(hip) > soft) low = mid;
          else high = mid;
        }
        gait.stand(f, high);
        far = this.local(f, i, target).distanceTo(hip);
      }
      f.heel = f.pitch;
      f.strained = far > whole * 1.005;
    }
    if (far > soft) {
      const spare = whole * 0.9985 - soft;
      target.sub(hip).multiplyScalar((soft + spare * (1 - Math.exp((soft - far) / spare))) / far).add(hip);
    }
    const yaw = wrap(f.yaw - i.yaw);
    const knee = gait.hipYaw + wrap(yaw - gait.hipYaw) * 0.55 + f.side * lerp(0.07, f.side > 0 ? 0.2 : 0.12, crouch);
    bones.reach(root, target, T.pole.set(Math.sin(knee), 0, Math.cos(knee)));
    const [foot, toe] = [root + 2, root + 3];
    const out = f.side > 0 ? TOE_OUT.left : TOE_OUT.right;
    turn(bones.turn[foot], yaw, f.pitch, 0).multiply(out);
    turn(bones.turn[toe], yaw, f.pitch - f.toe * 0.9, 0).multiply(out);
    bones.place(toe);
  }

  /** Arma de fogo: apoiada no ombro ou à frente do rosto, sempre apontada para onde a engine mira. `calm` é o quanto ele está parado. */
  private gun(i: PoseInput, calm: number): void {
    const { bones, hold, kind, gait, drill, recoil } = this;
    const { at } = bones;
    const { eye, a } = T;
    const look = i.pitch + recoil.lift;
    const rest = 1 - this.ready;
    const over = kind === 'sniper' ? 1 - this.aim : 0;
    const draw = 1 - ease(this.drawn);
    const stock = kind === 'rifle' || kind === 'sniper';
    const { busy } = drill;
    // Correndo, a arma baixa joga de um lado para o outro com o ombro; na mira ela quase não sai do lugar.
    const beat = gait.moving * gait.run;
    const sway = Math.sin(gait.phase * Math.PI * 2) * beat * lerp(1, 2.6, rest);
    const bounce = Math.cos(gait.phase * Math.PI * 4) * beat * lerp(1, 2.2, rest);
    const nudge = this.nudge() * calm * this.ready * (drill.on ? 0 : 1);
    // Atirando no passo, o cano ainda vai de um lado para o outro com o corpo.
    const wander = Math.sin(gait.phase * Math.PI * 2) * gait.moving * recoil.brace * 0.035;
    const kickUp = this.rise.x + recoil.rise * this.slack + this.jarUp.x;
    const q = this.weaponTurn;
    const [, , , up, aside, tip] = drill.gun;
    const pitch = look - rest * (stock ? 0.2 : 0.3) - draw * 0.6 + kickUp + up * DEG * 1.2 + bounce * 0.012 - Math.abs(nudge) * 0.03 - this.dazed * 0.12 * (this.sinceShot > 0.55 ? 1 : 0.2);
    const yaw = Math.PI + rest * (stock ? 0.13 : 0.05) + this.side.x + recoil.drift * this.slack + wander + this.jarSide.x + aside * DEG * 1.1 + sway * 0.018 + nudge * 0.012;
    const roll = -rest * 0.12 + tip * DEG * 1.25 + sway * 0.03 + this.jarRoll.x + this.side.x * 0.9 + nudge * 0.05;
    turn(q, yaw, pitch, roll);
    if (stock) {
      // A coronha encaixa entre o ombro e o pescoço, e a alça de mira sobe até o olho.
      // Com o olho na luneta ela entra para junto do pescoço e o rosto deita por cima.
      a.set(0.066 + 0.034 * this.aim, 0.012, 0.068).applyQuaternion(bones.turn[B.chest]).add(at[B.armR]);
      a.y += Math.max(-0.036, clamp((eye.y - 0.188 + 0.036 * this.aim - a.y) * (0.7 * this.ready + 0.15), -0.036, 0.047 + 0.03 * this.aim) - over * 0.04) - rest * 0.045 - draw * 0.16 - busy * 0.035 + bounce * 0.006 + Math.abs(nudge) * 0.008 + this.rise.x * 0.1;
      a.z -= this.back.x * 0.45;
      a.x += sway * 0.006;
      this.weaponAt.set(hold.butt[0], hold.butt[1], hold.butt[2]).applyQuaternion(q).negate().add(a);
    } else {
      const pistol = kind === 'pistol';
      const [s, c] = [Math.sin(look), Math.cos(look)];
      const reachOut = (pistol ? 0.47 : 0.35) - rest * 0.1 - busy * 0.13 - draw * 0.16;
      const under = (pistol ? 0.082 : 0.12) + rest * 0.12 + draw * 0.2 + busy * 0.05;
      this.weaponAt.set(eye.x - (pistol ? 0.012 : 0.05) + sway * 0.008, eye.y + s * reachOut - c * under + bounce * 0.008, eye.z + c * reachOut + s * under);
      // O alcance é medido sem o coice, que entra por cima: quem cede no tiro é o cotovelo.
      turn(q, yaw, pitch - kickUp, roll);
      this.withinReach();
      turn(q, yaw, pitch, roll);
      const kicked = this.back.x * 1.1;
      this.weaponAt.y += this.rise.x * (pistol ? 0.16 : 0.05) - s * kicked;
      this.weaponAt.z -= c * kicked;
    }
    // O ferrolho vai e volta a cada bala; no fuzil de precisão quem o puxa é a mão.
    const slam = kind === 'sniper' || this.sinceShot >= SLIDE.seconds ? 0 : Math.sin(Math.PI * (this.sinceShot / SLIDE.seconds) ** 0.7);
    this.boltPull = Math.max(drill.slide, slam * (stock ? SLIDE.long : SLIDE.short));
    this.boltLift = drill.lift;

    this.follow(true, drill.right);
    bones.reach(B.armR, T.wrist, T.pole);
    this.closeHand(true);
    if (!hold.left) return;
    this.follow(false, drill.left);
    // De tempos em tempos a mão da frente corre um pouco no guarda-mão e volta.
    if (stock && nudge) T.wrist.addScaledVector(T.a.copy(Z).applyQuaternion(q), Math.max(0, nudge) * 0.045);
    bones.reach(B.armL, T.wrist, T.pole);
    this.closeHand(false);
    if (drill.on) this.magazine();
  }

  /** Arma sem coronha recua até as duas mãos alcançarem com o cotovelo dobrado. Sem isso ela fica solta, à frente do punho fechado. */
  private withinReach(): void {
    const { bones, hold, weaponAt, weaponTurn } = this;
    const most = (bones.rest.upper + bones.rest.fore) * 0.97;
    for (const root of [B.armR, B.armL] as const) {
      if (root === B.armL && !hold.left) return;
      this.station(root === B.armR, 'hold');
      const from = T.a.copy(T.wrist).sub(bones.place(root));
      const rail = T.c.copy(Z).applyQuaternion(weaponTurn);
      const along = from.dot(rail);
      const missing = from.lengthSq() - most * most;
      if (missing > 0) weaponAt.addScaledVector(rail, -along - Math.sqrt(Math.max(0, along * along - missing)));
    }
  }

  /** Microajuste de quem segura um ângulo: de cinco em cinco segundos ele acomoda a arma, cada vez para um lado. */
  private nudge(): number {
    const beat = this.clock * lerp(0.19, 0.27, this.vary) + this.vary * 5;
    const n = Math.floor(beat);
    const u = (beat - n) / 0.24;
    return u < 1 ? bell(u) * Math.sin(n * 2.4 + this.vary * 40) : 0;
  }

  /** Pulso, giro da mão e lado do cotovelo no ponto do caminho em que ela está. */
  private follow(right: boolean, { from, to, u }: Way): void {
    this.station(right, from);
    if (u <= 0) return;
    const { wrist, pole, w } = T;
    FROM.wrist.copy(wrist);
    FROM.pole.copy(pole);
    FROM.turn.copy(w);
    this.station(right, to);
    if (from === 'mag' && to === 'charge') {
      // Da palma para cima à palma para baixo é meia volta: ela passa pelo jeito da pega, senão gira para o lado errado.
      T.r.copy(w);
      this.station(false, 'hold');
      if (u < 0.5) FROM.turn.slerp(w, u * 2);
      else FROM.turn.copy(w).slerp(T.r, u * 2 - 1);
      this.station(false, to);
      wrist.lerpVectors(FROM.wrist, wrist, u);
      pole.lerpVectors(FROM.pole, pole, u);
      w.copy(FROM.turn);
    } else {
      wrist.lerpVectors(FROM.wrist, wrist, u);
      pole.lerpVectors(FROM.pole, pole, u);
      w.copy(FROM.turn.slerp(w, u));
    }
    if (right) return;
    // Nunca em linha reta por dentro da arma: por cima até a alavanca, por fora e por baixo até o carregador.
    const arc = bell(u);
    const high = (from === 'charge' || to === 'charge') && this.swap !== 'drop';
    wrist.x += arc * (high ? 0.03 : 0.05);
    wrist.y += arc * (high ? 0.07 : -0.045);
  }

  /** Cada lugar da arma em que a mão para: a pega, o carregador, a alavanca, ou a bolsa do colete. */
  private station(right: boolean, spot: Spot): void {
    const { hold, kind, drill, bones, swap } = this;
    const { b, t, n, pole } = T;
    const stock = kind === 'rifle' || kind === 'sniper';
    const [rx, ry, rz] = hold.right;
    const wide = this.habit.elbow * 0.16;
    if (right) {
      // No punho, com o dedo no gatilho; ou na alavanca do ferrolho, que levanta, puxa, empurra e fecha.
      const lean = stock ? 0.28 : 0.2;
      t.set(0, Math.cos(lean), -Math.sin(lean));
      if (spot === 'charge') this.grab(true, b.set(0.07, 0.035 + 0.03 * drill.lift, 0.03 + drill.slide), n.set(-0.55, 0.75, -0.3), t, 0.02);
      // Pistola e submetralhadora: a mão entra mais no punho, até os dedos passarem pela frente dele.
      else this.grab(true, b.set(rx, ry, stock ? rz : rz - 0.026), n.set(-0.9, 0, -0.42), t, 0.02);
      pole.set((spot === 'charge' ? -0.77 : -0.62) - wide, -0.8, stock ? -0.25 : -0.12);
      return;
    }
    if (stock) pole.set(0.5 + wide, -1, 0);
    else pole.set(0.75, -0.8, -0.1);
    if (spot === 'hold') {
      if (!stock) {
        const [lx, ly, lz] = hold.left!;
        if (kind === 'smg') this.grab(false, b.set(lx, ly - 0.02, lz), n.set(0.86, 0, -0.5), t.set(0, 0.97, -0.25), 0.02);
        else this.grab(false, b.set(rx - 0.006, ry - 0.016, rz - 0.034), n.set(0.92, 0.05, -0.38), t.set(0.1, 0.88, -0.48), 0.034);
        return;
      }
      const [lx, ly, lz] = hold.left!;
      this.grab(false, b.set(lx, ly - 0.012, Math.max(lz + 0.045, -0.31)), n.set(0.34, 0.94, 0), t.set(-0.52, 0.05, -0.85), 0.03);
      // Braço curto para a arma: a mão recua no guarda-mão só o que falta para alcançar.
      const max = (bones.rest.upper + bones.rest.fore) * 0.975;
      const from = T.a.copy(T.wrist).sub(bones.at[B.armL]);
      const rail = T.c.copy(Z).applyQuaternion(this.weaponTurn);
      const along = from.dot(rail);
      const far = from.lengthSq() - max * max;
      if (far > 0) T.wrist.addScaledVector(rail, Math.min(0.18, -along - Math.sqrt(Math.max(0, along * along - far))));
      return;
    }
    if (spot === 'charge') {
      if (swap === 'pistol') {
        // Por cima do ferrolho, com a palma para baixo.
        this.grab(false, b.set(0, 0.05, 0.01 + drill.pulled), n.set(0.3, -0.9, 0), t.set(0.09, 0.03, 0.9), 0.012);
        pole.set(0.9, -0.15, 0.1);
      } else if (swap === 'drop') {
        // Tapa no retém: a palma abre para fora e bate.
        const open = ramp(drill.t, 0.62, 0.69) * (1 - ramp(drill.t, 0.7, 0.735));
        this.grab(false, b.set(-0.026 - 0.09 * open, 0, -0.1), n.set(1, 0, 0), t.set(0, 1, 0.2), 0.01);
      } else {
        // Alavanca do lado direito: a mão passa por cima e puxa para trás.
        this.grab(false, b.set(0.045, 0.055, -0.18 + drill.pulled), n.set(-0.1, -0.1, 1), t.set(0.62, 0.78, 0.14), 0.01);
        pole.set(0.9, -0.05, 0.25);
      }
      return;
    }
    // Carregador: a palma embaixo dele. Longe da arma, a mão está na bolsa do colete, à esquerda da barriga.
    const { wrist, w } = T;
    const [mx, my, mz, tip] = drill.mag;
    const far = spot === 'away' ? 1 : ramp(Math.hypot(mx, my), 6, 30);
    if (far < 1) {
      // Ele gira em torno da boca do poço, onde a trava da frente segura.
      const angle = tip * DEG;
      const [py, pz] = swap === 'rock' ? [0.008, -0.214] : [0, -0.15];
      const [y, z] = [hold.mag[1] - 0.03 - py, hold.mag[2] - pz];
      const [s, c] = [Math.sin(angle), Math.cos(angle)];
      b.set(hold.mag[0] + mx / 100, py + y * c - z * s + my / 100, pz + y * s + z * c + mz / 100);
      this.grab(false, b, n.copy(UNDER.n).applyAxisAngle(X, angle), t.copy(UNDER.t).applyAxisAngle(X, angle), MAG_RADIUS);
    }
    if (far <= 0) return;
    const chest = bones.turn[B.chest];
    const at = T.a.copy(POUCH.at).applyQuaternion(chest).add(bones.at[B.chest]);
    const facing = T.q.copy(chest).multiply(POUCH.turn);
    if (far >= 1) {
      wrist.copy(at);
      w.copy(facing);
    } else {
      wrist.lerp(at, far);
      w.slerp(facing, far);
    }
  }

  /** O carregador vai colado na mão que o leva. O vazio que se solta cai no chão, não no eixo da arma. */
  private magazine(): void {
    const { drill, bones, hold, magOffset, magTurn, weaponAt, weaponTurn } = this;
    const back = T.q.copy(weaponTurn).invert();
    if (drill.falling >= 0) {
      if (!this.loose) {
        this.loose = true;
        this.looseAt.copy(weaponAt);
        this.looseTurn.copy(weaponTurn);
      }
      const at = T.a.copy(this.looseAt);
      // Para no piso: é o meio dele que não passa de três centímetros do chão.
      const low = T.c.set(hold.mag[0], hold.mag[1], hold.mag[2]).applyQuaternion(this.looseTurn).y;
      at.y = Math.max(at.y - 6.5 * drill.falling * drill.falling, Math.min(at.y, 0.03 - low));
      magTurn.copy(back).multiply(this.looseTurn);
      magOffset.copy(at).sub(weaponAt).applyQuaternion(back);
      return;
    }
    this.loose = false;
    const [mx, my, mz, tip] = drill.mag;
    if (!mx && !my && !mz && !tip) return;
    const hand = bones.turn[B.handL];
    magTurn.copy(back).multiply(hand).multiply(UNDER.back);
    // Do pulso ao ponto da palma que o segura; dele, de volta à origem da arma.
    magOffset.set(PALM, -(MAG_RADIUS + SKIN), 0).applyQuaternion(hand).add(bones.at[B.handL]).sub(weaponAt).applyQuaternion(back)
      .sub(T.a.set(hold.mag[0], hold.mag[1] - 0.03, hold.mag[2]).applyQuaternion(magTurn));
    this.magGone = Math.hypot(mx, my) > 29.5;
  }

  /** Pulso e giro da mão que segura `at` (espaço da arma), com `palm` para onde a palma olha e `thumb` do lado do polegar. */
  private grab(right: boolean, at: THREE.Vector3, palm: THREE.Vector3, thumb: THREE.Vector3, radius: number): void {
    const { weaponTurn: q } = this;
    thumb.applyQuaternion(q).normalize();
    palm.applyQuaternion(q);
    palm.addScaledVector(thumb, -palm.dot(thumb)).normalize();
    handTurn(right, palm, thumb, T.w);
    T.wrist.copy(at).applyQuaternion(q).add(this.weaponAt).addScaledVector(palm, -(radius + SKIN)).addScaledVector(T.f, -PALM);
  }

  /** Põe a mão no pulso com a orientação de `T.w`; o antebraço leva metade da torção, como um braço de verdade. */
  private closeHand(right: boolean, steady = true): void {
    const { bones } = this;
    const [fore, hand] = right ? [B.foreR, B.handR] : [B.foreL, B.handL];
    const twist = T.q.copy(bones.turn[fore]).invert().multiply(T.w);
    // Parte da rotação em volta do comprimento do antebraço: no repouso, +X no esquerdo e -X no direito.
    // A esquerda vive com a palma para cima (uns -120 graus): o ponto em que a conta vira de sinal fica longe dali.
    const turned = 2 * Math.atan2(twist.x, twist.w);
    let angle = clamp(right ? wrap(turned) : wrap(turned + 0.8) - 0.8, -2.7, 2.2);
    if (steady) {
      const last = right ? this.twistR : this.twistL;
      if (last === last) angle = clamp(angle, last - this.untwist, last + this.untwist);
      if (right) this.twistR = angle;
      else this.twistL = angle;
    }
    bones.twist(fore, angle * 0.5 * (right ? -1 : 1));
    bones.turn[hand].copy(T.w);
  }

  /** Mão livre num ponto do corpo, dedos para `f`, palma para `n`. */
  private freeHand(right: boolean, at: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3, pole: THREE.Vector3, steady = true): void {
    const { bones } = this;
    const dir = T.b.copy(fingers).normalize();
    const n = T.a.copy(palm).addScaledVector(dir, -palm.dot(dir)).normalize();
    const thumb = right ? T.c.crossVectors(dir, n) : T.c.crossVectors(n, dir);
    bones.reach(right ? B.armR : B.armL, at, pole);
    handTurn(right, n, thumb, T.w);
    this.closeHand(right, steady);
  }

  /** Correndo de faca: braços em pêndulo, a mão da faca mais alta e à frente. */
  private knife(i: PoseInput): void {
    const { bones, gait } = this;
    const { at } = bones;
    const pump = gait.moving * lerp(0.35, 1, gait.run);
    const beat = Math.cos(gait.phase * Math.PI * 2);
    // Agachado o tronco deita, mas os braços continuam pendurados: seguindo o peito, as mãos iriam parar atrás dele.
    const hang = turn(T.r, this.chestYaw, 0, 0).slerp(bones.turn[B.chest], 1 - 0.65 * i.crouch);
    const idle = 1 - pump;
    const draw = (1 - ease(this.drawn)) * 0.25;
    const k = chase(28, i.dt);
    // Mão direita: oposta à perna direita.
    const r = T.wrist.set(-0.05 + 0.1 * pump * Math.max(0, -beat), lerp(-0.22, -0.3, pump) + 0.1 * pump * -beat - draw, lerp(0.27, 0.13, pump) + 0.2 * pump * -beat);
    r.applyQuaternion(hang).add(at[B.armR]);
    this.handR.lerp(r, this.handR.lengthSq() === 0 ? 1 : k);
    // No ar o braço livre abre para equilibrar.
    const l = T.wrist.set(0.03 - 0.12 * pump * Math.max(0, beat), lerp(-0.27, -0.33, pump) + 0.13 * pump * beat, lerp(0.22, 0.04, pump) + 0.28 * pump * beat)
      .lerp(T.a.set(0.24, -0.17, 0.22), gait.aloft * 0.8);
    l.applyQuaternion(hang).add(at[B.armL]);
    this.handL.lerp(l, this.handL.lengthSq() === 0 ? 1 : k);
    // Faca: ponta para a frente e para cima, fio para baixo.
    T.pole.set(-0.55, -0.55, -0.8);
    this.freeHand(true, this.handR, T.f.set(0.28 * idle, -0.06 - 0.15 * beat * pump, 1), T.n.set(1, -0.12, -0.1), T.pole);
    this.attach(0.75, 0.66);
    T.pole.set(0.55, -0.5, -0.85);
    this.freeHand(false, this.handL, T.f.set(-0.35 * idle - 0.1, 0.25 + 0.3 * beat * pump, 1), T.n.set(-1, -0.15, -0.1), T.pole);
  }

  /** A arma nasce na mão direita: `along` nos dedos e `across` no polegar dizem para onde vai a ponta. */
  private attach(along: number, across: number): void {
    const { bones, hold } = this;
    const { m, a, b, c, w } = T;
    // Eixos da mão no corpo: dedos em -X, palma em -Y, polegar em +Z do repouso.
    const fingers = a.copy(X).negate().applyQuaternion(w);
    const thumb = b.copy(Z).applyQuaternion(w);
    const l = Math.hypot(along, across);
    const tipZ = c.copy(fingers).multiplyScalar(-along / l).addScaledVector(thumb, -across / l);
    const topY = T.up.copy(fingers).multiplyScalar(-across / l).addScaledVector(thumb, along / l);
    const sideX = T.aim.crossVectors(topY, tipZ);
    this.weaponTurn.setFromRotationMatrix(m.makeBasis(sideX, topY, tipZ));
    const palm = T.n.copy(Y).negate().applyQuaternion(w);
    this.weaponAt.set(hold.right[0], hold.right[1], hold.right[2]).applyQuaternion(this.weaponTurn).negate()
      .add(bones.at[B.handR]).addScaledVector(fingers, PALM).addScaledVector(palm, SKIN + (this.kind === 'grenade' ? 0.03 : 0.012));
  }

  /** 0 a 1 enquanto o braço vai para trás, volta a 0 no arremesso. */
  private windup(): number {
    return ramp(this.toss, -0.325, -0.155) * (1 - ramp(this.toss, -0.155, 0.01));
  }

  /** Granada: as duas mãos se encontram no peito e a esquerda arranca o pino; o braço vai atrás da orelha e chicoteia para a frente. */
  private grenade(i: PoseInput): void {
    const { bones, gait } = this;
    const { at } = bones;
    const draw = (1 - ease(this.drawn)) * 0.12;
    const t = this.toss;
    const throwing = t < 5;
    const bounce = Math.cos(gait.phase * Math.PI * 4) * gait.moving * 0.012;
    const [s, c] = [Math.sin(i.pitch), Math.cos(i.pitch)];
    const shoulder = at[B.armR];
    const hand = T.wrist.set(0.07, -0.13 - draw + bounce, 0.29);
    const fingers = T.f.set(0.35, 0.75, 0.6);
    const palm = T.n.set(0.75, -0.1, -0.5);
    if (throwing) {
      const back = ramp(t, -0.325, -0.155);
      const whip = ramp(t, -0.17, 0.04);
      const after = ramp(t, 0.04, 0.2);
      const home = ramp(t, 0.26, THROW_AFTER);
      hand.lerp(T.a.set(-0.12, 0.15, -0.2), back);
      // Vai por fora do ombro: em linha reta a mão passaria por dentro dele e o braço viraria do avesso.
      hand.x -= 0.17 * Math.sin(Math.PI * back) * (1 - whip);
      hand.lerp(T.a.set(0.02, 0.36 + 0.1 * s, 0.33 * c), whip);
      hand.lerp(T.a.set(0.26, -0.24, 0.34), after);
      hand.lerp(T.a.set(0.05, -0.24, 0.24), home);
      fingers.lerp(T.a.set(0, 0.7, -0.7), back).lerp(T.a.set(0, 0.35, 1), whip).lerp(T.a.set(0.5, -0.8, 0.4), after).lerp(T.a.set(0.35, 0.75, 0.6), home);
      palm.lerp(T.a.set(0.3, 0.6, 0.75), back).lerp(T.a.set(0.1, -0.9, 0.4), whip).lerp(T.a.set(0.6, -0.3, -0.6), after).lerp(T.a.set(0.75, -0.1, -0.5), home);
    }
    hand.add(shoulder);
    this.handR.copy(hand);
    const [fx, fy, fz, nx, ny, nz] = [fingers.x, fingers.y, fingers.z, palm.x, palm.y, palm.z];
    // O cotovelo parte de baixo, passa por fora e termina na altura do ombro: nunca na linha da mão, onde ele viraria num quadro só.
    const raised = throwing ? ramp(t, -0.27, -0.15) * (1 - ramp(t, 0.02, 0.16)) : 0;
    this.freeHand(true, this.handR, T.f.set(fx, fy, fz), T.n.set(nx, ny, nz), T.pole.set(lerp(-0.35, -0.9, raised), lerp(-0.95, -0.15, raised), lerp(-0.3, 0.3, raised)));
    this.attach(-0.1, 1);
    // A esquerda vai ao pino, arranca para fora e para baixo, aponta para o alvo na preparação e recolhe depois.
    const pin = throwing ? 1 - ramp(t, -0.31, -0.25) : 1;
    const yank = throwing ? ramp(t, -0.31, -0.24) * (1 - ramp(t, -0.24, -0.15)) : 0;
    const point = throwing ? ramp(t, -0.24, -0.13) * (1 - ramp(t, -0.06, 0.16)) : 0;
    const l = T.wrist.set(-0.02, -0.2 - draw + bounce, 0.24).lerp(T.a.set(-0.06, 0.08 + 0.2 * s, 0.46), point).add(at[B.armL]);
    l.lerp(T.a.copy(this.handR).add(T.c.set(0.1, 0.03, 0.03)), pin);
    l.x += 0.16 * yank;
    l.y -= 0.07 * yank;
    this.handL.lerp(l, this.handL.lengthSq() === 0 ? 1 : chase(30, i.dt));
    this.freeHand(false, this.handL, T.f.set(-0.5 - 0.5 * pin, 0.3, 1 - 0.7 * pin), T.n.set(-0.8 + 0.7 * pin, -0.3, -0.2 - 0.6 * pin), T.pole.set(0.7, -0.8, -0.2));
  }

  /** De joelhos na bomba: as duas mãos nela, digitando, ou no chão à frente enquanto ela não está lá. A arma vai para as costas. */
  private onBomb(i: PoseInput): void {
    const k = chase(9, i.dt);
    // Do pulso à bomba ainda há a mão: ele fica um pouco antes dela, e só até onde o braço alcança.
    this.bombX += ((i.bomb ? clamp(i.bombX, -0.2, 0.2) : 0) - this.bombX) * k;
    this.bombY += ((i.bomb ? 0.21 : 0.135) - this.bombY) * k;
    this.bombZ += ((i.bomb ? clamp(i.bombZ - 0.03, 0.25, 0.56) : 0.4) - this.bombZ) * k;
    // A direita anda de tecla em tecla e aperta cada uma; a esquerda firma a caixa e se acerta de vez em quando.
    const beat = this.clock * 3.8;
    const n = Math.floor(beat);
    const u = beat - n;
    const spot = (seed: number) => Math.sin(seed * 12.9 + this.vary * 20) * 0.036;
    const go = ramp(u, 0, 0.5);
    const lift = 0.028 * (1 - ramp(u, 0.45, 0.62) * (1 - ramp(u, 0.74, 0.95)));
    this.handL.set(this.bombX + 0.115 + 0.012 * Math.sin(this.clock * 1.7), this.bombY + 0.012 * Math.max(0, Math.sin(this.clock * 2.9)), this.bombZ + 0.02 * Math.sin(this.clock * 2.3));
    this.handR.set(this.bombX - 0.095 + lerp(spot(n - 1), spot(n), go), this.bombY - 0.012 + lift, this.bombZ + 0.01 + lerp(spot(n + 6), spot(n + 7), go) * 0.7);
    const back = i.belt ? this.fetch(i.belt, i.dt) : 0;
    this.freeHand(false, this.handL, T.f.set(-0.35, -0.55 - 0.25 * back, 0.75 - 1.15 * back), T.n.set(-0.2 - 0.6 * back, -0.8 + 0.8 * back, -0.5 + 0.8 * back), T.pole.set(0.9, 0.1, -0.35));
    this.freeHand(true, this.handR, T.f.set(0.35, -0.55, 0.75), T.n.set(0.2, -0.8, -0.5), T.pole.set(-0.9, 0.1, -0.35));
  }
  /** A esquerda busca a C4 no cinto, às costas, e a traz por fora do corpo até o chão. Devolve o quanto a mão ainda está para trás. */
  private fetch(belt: THREE.Vector3, dt: number): number {
    const { bones, chargeAt, handL } = this;
    this.fetched = Math.min(1, this.fetched + dt / FETCH_SECONDS);
    const u = ramp(this.fetched, FETCH_REACH, 1);
    const from = T.a.copy(belt).applyQuaternion(bones.turn[B.hips]).add(bones.at[B.hips]);
    const v = 1 - u;
    chargeAt.set(0, 0, LAID).multiplyScalar(u * u).addScaledVector(T.c.set(0.46, from.y * 0.75, 0.1), 2 * u * v).addScaledVector(from, v * v);
    // Do pulso à alça: na ponta esquerda dela nas costas, por cima no chão.
    handL.lerp(T.c.set(0.13, lerp(0.04, 0.21, u), lerp(0.06, -0.03, u)).add(chargeAt), 1 - ramp(this.fetched, 0.8, 1));
    return v;
  }
}
