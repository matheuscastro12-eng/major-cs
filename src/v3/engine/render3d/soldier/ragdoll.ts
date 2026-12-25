// A morte: o corpo vira dezesseis pontos ligados pelos ossos, com o embalo de quem corria e o empurrão da bala.
// Os joelhos cedem, o tronco tomba para onde a bala levou e tudo assenta no piso de verdade, inclinado ou não.
import * as THREE from 'three';
import { clamp, ease, ramp } from './gait.ts';
import { B, basisYX, limbBasis, Skeleton } from './skeleton.ts';

const [HEAD, NECK, SL, SR, HL, HR, EL, ER, WL, WR, KL, KR, AL, AR, TL, TR] = Array.from({ length: 16 }, (_, i) => i);
const COUNT = 16;
/** Junta do esqueleto de cada ponto; a cabeça fica no meio do crânio. */
const JOINT = [B.head, B.neck, B.armL, B.armR, B.thighL, B.thighR, B.foreL, B.foreR, B.handL, B.handR, B.shinL, B.shinR, B.footL, B.footR, B.toeL, B.toeR];
/** Distância do ponto à pele, para o corpo deitar no piso sem entrar nele. */
const RADIUS = [0.105, 0.09, 0.1, 0.1, 0.115, 0.115, 0.06, 0.06, 0.045, 0.045, 0.065, 0.065, 0.055, 0.055, 0.03, 0.03];
/** Peso relativo: o tronco manda nos membros. */
const MASS = [5, 5, 9, 9, 11, 11, 2.4, 2.4, 1.4, 1.4, 5, 5, 2.6, 2.6, 1.2, 1.2];
/** Quanto o contato segura: bota agarra, colete escorrega. */
const GRIP = [0.2, 0.16, 0.16, 0.16, 0.2, 0.2, 0.18, 0.18, 0.2, 0.2, 0.24, 0.24, 0.5, 0.5, 0.45, 0.45];
/** Ossos: comprimento fixo. */
const RIGID: readonly (readonly [number, number])[] = [
  [HEAD, NECK], [NECK, SL], [NECK, SR], [SL, SR], [HL, HR], [SL, EL], [SR, ER], [EL, WL], [ER, WR], [HL, KL], [HR, KR], [KL, AL], [KR, AR], [AL, TL], [AR, TR],
];
/** Pares com folga: [a, b, mínimo, máximo] em parte da distância de repouso. */
const LOOSE: readonly (readonly [number, number, number, number])[] = [
  [SL, HL, 0.88, 1.02], [SR, HR, 0.88, 1.02], [SL, HR, 0.9, 1.03], [SR, HL, 0.9, 1.03], [NECK, HL, 0.93, 1.01], [NECK, HR, 0.93, 1.01],
  [HEAD, SL, 0.78, 1.16], [HEAD, SR, 0.78, 1.16], [KL, TL, 0.86, 1.06], [KR, TR, 0.86, 1.06],
  // A cabeça tomba uns 50 graus para qualquer lado, e não mais.
  [HEAD, HL, 0.92, 1.05], [HEAD, HR, 0.92, 1.05],
];
/** Distância mínima em metros entre partes que não podem se atravessar. */
const APART: readonly (readonly [number, number, number])[] = [
  [KL, KR, 0.18], [AL, AR, 0.2], [KL, AR, 0.14], [KR, AL, 0.14], [HL, AL, 0.34], [HR, AR, 0.34], [NECK, KL, 0.5], [NECK, KR, 0.5], [EL, HL, 0.2], [ER, HR, 0.2],
  [WL, HL, 0.17], [WR, HR, 0.17], [WL, HR, 0.2], [WR, HL, 0.2], [WL, NECK, 0.2], [WR, NECK, 0.2], [SL, WL, 0.2], [SR, WR, 0.2], [EL, ER, 0.32], [HEAD, KL, 0.35], [HEAD, KR, 0.35],
];
const STEP = 1 / 120;
const GRAVITY = 12.5;
const ROOM_RAYS = 10;
/** Empurrão de lado em quem ficou escorado, em m/s². Cresce se ele teima. */
const TOPPLE = 8;

/** Corpo no mundo, em metros. Os pontos ficam em relação a ele, com os eixos do mundo. */
export interface BodyFrame { x: number; y: number; z: number; yaw: number }

export interface Push {
  /** Velocidade de quem corria, no mundo. */
  vx: number; vz: number;
  /** Sentido da bala no mundo, unitário no plano. Zero quando não se sabe. */
  dx: number; dz: number;
  headshot: boolean;
  /** 1 no rifle; mais na AWP, menos na pistola. */
  force: number;
}

export interface Terrain {
  ground: (x: number, z: number, y: number) => number;
  /** Quanto há de chão livre de parede nesta direção, em metros, até `far`. */
  room?: (x: number, y: number, z: number, dx: number, dz: number, far: number) => number;
}

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const T = { a: V(), b: V(), c: V(), d: V(), e: V(), x: V(), up: V(), front: V(), chestUp: V(), chestFront: V(), q: Q(), r: Q() };

export class Ragdoll {
  asleep = true;
  /** Segundos desde o tiro. */
  time = 0;
  /** Grossura do que ele leva nas costas, em metros: de costas no chão, a mochila segura o tronco no alto. */
  bulk = 0;
  private readonly p = new Float64Array(COUNT * 3);
  private readonly o = new Float64Array(COUNT * 3);
  private readonly floor = new Float64Array(COUNT);
  /** Onde a altura do piso de cada ponto foi lida. */
  private readonly asked = new Float64Array(COUNT * 2);
  private readonly length: number[] = [];
  private readonly span: number[] = [];
  private readonly room = new Float64Array(ROOM_RAYS).fill(9);
  private headshot = false;
  private debt = 0;
  private calm = 0;
  /** Lado para onde tomba quem ficou escorado. */
  private lean = 1;
  private sideX = 0;
  private sideZ = 0;
  private propped = false;
  /** Alguma parte do tronco encostou no chão neste passo. */
  private landed = false;
  /** Base de repouso de cada pedaço, invertida. */
  private readonly rest: { pelvis: THREE.Quaternion; chest: THREE.Quaternion; head: THREE.Quaternion; foot: THREE.Quaternion[]; hipMid: THREE.Vector3 };
  /** A pose de quando a bala chegou: a queda começa dela, sem salto. */
  private readonly from: THREE.Quaternion[];
  private readonly start = V();

  constructor(bones: Skeleton) {
    const at = bones.rest.bones.map((b) => b.at);
    const skull = at[B.head].clone().add(new THREE.Vector3(0, 0.1, 0.02));
    const point = (i: number) => (i === HEAD ? skull : at[JOINT[i]]);
    this.length = RIGID.map(([a, b]) => point(a).distanceTo(point(b)));
    this.span = LOOSE.map(([a, b]) => point(a).distanceTo(point(b)));
    const mid = point(HL).clone().add(point(HR)).multiplyScalar(0.5);
    const up = point(NECK).clone().sub(mid);
    this.rest = {
      pelvis: basisYX(up, point(HL).clone().sub(point(HR)), Q()).invert(), chest: basisYX(up, point(SL).clone().sub(point(SR)), Q()).invert(),
      head: basisYX(skull.clone().sub(point(NECK)), point(SL).clone().sub(point(SR)), Q()).invert(),
      foot: [[AL, TL], [AR, TR]].map(([a, t]) => limbBasis(point(t).clone().sub(point(a)), new THREE.Vector3(0, 1, 0), Q()).invert()),
      hipMid: mid.sub(at[B.hips]),
    };
    this.from = bones.turn.map(Q);
  }

  /** O corpo solta a partir da pose de agora. */
  begin(bones: Skeleton, frame: BodyFrame, push: Push, land: Terrain, vary: number): void {
    const { p, o } = this;
    this.asleep = false;
    this.time = this.debt = this.calm = 0;
    this.headshot = push.headshot;
    this.lean = vary > 0.5 ? 1 : -1;
    bones.turn.forEach((q, i) => this.from[i].copy(q));
    this.start.copy(bones.at[B.hips]);
    const [s, c] = [Math.sin(frame.yaw), Math.cos(frame.yaw)];
    const twist = (vary > 0.5 ? 1 : -1) * (0.5 + vary * 0.8);
    for (let i = 0; i < COUNT; i++) {
      const at = T.a.copy(bones.at[JOINT[i]]);
      if (i === HEAD) at.add(T.b.set(0, 0.1, 0.02).applyQuaternion(bones.turn[B.head]));
      const k = i * 3;
      p[k] = at.x * c + at.z * s;
      p[k + 1] = at.y;
      p[k + 2] = -at.x * s + at.z * c;
      // O pé que está no chão fica; quem está em cima leva o embalo inteiro.
      const high = clamp((at.y - 0.08) / 0.7, 0.15, 1);
      let [vx, vy, vz] = [push.vx * high, 0, push.vz * high];
      const f = push.force;
      const torso = i === NECK || i === SL || i === SR;
      const shove = push.headshot ? (i === HEAD ? 3.4 : torso ? 1.4 : i === HL || i === HR ? 0.3 : 0.1) : i === HEAD ? 1.5 : torso ? 2.5 : i === HL || i === HR ? 1.35 : 0.15;
      vx += push.dx * shove * f;
      vz += push.dz * shove * f;
      if (push.headshot && i === HEAD) vy += 0.7;
      // Um ombro fica para trás: ninguém cai reto como uma tábua.
      const spin = i === SL || i === EL ? twist : i === SR || i === ER ? -twist : 0;
      vx += push.dz * spin * 0.7 + push.dx * Math.abs(spin) * 0.2;
      vz += -push.dx * spin * 0.7;
      if (!push.headshot && (i === WL || i === WR || i === EL || i === ER)) vy += 0.4;
      // Os joelhos cedem para a frente e cada um para o seu lado: as pernas não caem coladas nem retas.
      if (i === KL || i === KR) {
        const out = (i === KL ? 1 : -1) * (0.25 + 0.75 * (i === KL ? vary : 1 - vary));
        const ahead = push.headshot ? 0.5 : 0.9;
        vx += c * out + s * ahead;
        vz += -s * out + c * ahead;
      }
      o[k] = p[k] - vx * STEP;
      o[k + 1] = p[k + 1] - vy * STEP;
      o[k + 2] = p[k + 2] - vz * STEP;
      this.asked[i * 2] = Infinity;
    }
    for (let n = 0; n < ROOM_RAYS; n++) {
      const a = (n / ROOM_RAYS) * Math.PI * 2;
      this.room[n] = land.room ? land.room(frame.x, frame.y, frame.z, Math.sin(a), Math.cos(a), 2.6) : 9;
    }
  }

  step(dt: number, land: Terrain, frame: BodyFrame): void {
    if (this.asleep) return;
    this.debt = Math.min(this.debt + dt, 0.25);
    while (this.debt >= STEP) {
      this.debt -= STEP;
      this.time += STEP;
      this.tick(land, frame);
    }
    let fastest = 0;
    for (let k = 0; k < COUNT * 3; k++) fastest = Math.max(fastest, Math.abs(this.p[k] - this.o[k]));
    this.calm = fastest / STEP < 0.12 && !this.propped ? this.calm + dt : 0;
    if ((this.time > 1 && this.calm > 0.3) || this.time > 4) this.asleep = true;
  }

  private tick(land: Terrain, frame: BodyFrame): void {
    const { p, o, time } = this;
    // Tiro no corpo: a perna ainda segura um instante e vai cedendo. Na cabeça apaga na hora.
    const limp = this.headshot ? 1 : ramp(time, 0, 0.26);
    const drag = time > 1.4 ? 0.965 : 0.994;
    // Ninguém morre sentado nem de quatro: o que do tronco sobrou no alto tomba de lado.
    const topple = time > 0.42 ? TOPPLE * (1 + 3 * Math.max(0, time - 0.8)) * STEP * STEP : 0;
    if (!this.propped) {
      const [lx, lz] = [p[HL * 3] - p[HR * 3], p[HL * 3 + 2] - p[HR * 3 + 2]];
      const l = (Math.hypot(lx, lz) || 1) * this.lean;
      this.sideX = lx / l;
      this.sideZ = lz / l;
    }
    this.propped = false;
    // Tronco no chão é peso morto: o que ainda subia para na hora, em vez de rolar por cima da cabeça.
    const thud = this.landed ? 0.84 : 1;
    this.landed = false;
    let energy = 0;
    for (let i = 0; i < COUNT; i++) {
      const k = i * 3;
      const weight = GRAVITY * (i <= HR ? 0.25 + 0.75 * limp : 1) * STEP * STEP;
      energy += MASS[i] * weight * p[k + 1];
      for (let d = 0; d < 3; d++) {
        let v = clamp(p[k + d] - o[k + d], -0.09, 0.09) * drag;
        if (d === 1 && v > 0) v *= thud;
        energy += 0.5 * MASS[i] * v * v;
        o[k + d] = p[k + d];
        p[k + d] += v - (d === 1 ? weight : 0);
      }
      if (topple === 0 || i > HR || p[k + 1] - this.floor[i] < (i >= HL ? 0.4 : 0.5)) continue;
      this.propped = true;
      p[k] += this.sideX * topple;
      p[k + 2] += this.sideZ * topple;
      energy += MASS[i] * topple * Math.max(0, (p[k] - o[k]) * this.sideX + (p[k + 2] - o[k + 2]) * this.sideZ);
    }
    for (let n = 0; n < 7; n++) {
      RIGID.forEach(([a, b], i) => this.link(a, b, this.length[i], this.length[i], 1));
      LOOSE.forEach(([a, b, lo, hi], i) => this.link(a, b, this.span[i] * lo, this.span[i] * hi, 0.8));
      for (const [a, b, min] of APART) this.link(a, b, min, 9, 0.6);
      this.joints();
      this.touch(land, frame, n === 6);
    }
    // Queda só perde energia. Junta que estala no impacto não pode devolver mais do que o corpo tinha: seria cambalhota.
    let moving = 0;
    for (let i = 0; i < COUNT; i++) {
      const k = i * 3;
      energy -= MASS[i] * GRAVITY * (i <= HR ? 0.25 + 0.75 * limp : 1) * STEP * STEP * p[k + 1];
      moving += 0.5 * MASS[i] * ((p[k] - o[k]) ** 2 + (p[k + 1] - o[k + 1]) ** 2 + (p[k + 2] - o[k + 2]) ** 2);
    }
    if (moving <= energy) return;
    const keep = Math.sqrt(Math.max(0, energy) / moving);
    for (let k = 0; k < COUNT * 3; k++) o[k] = p[k] - (p[k] - o[k]) * keep;
  }

  /** Mantém dois pontos entre `lo` e `hi`. */
  private link(a: number, b: number, lo: number, hi: number, stiff: number): void {
    const { p } = this;
    const [i, j] = [a * 3, b * 3];
    const [dx, dy, dz] = [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    if (d >= lo && d <= hi) return;
    const k = ((d - (d < lo ? lo : hi)) / d) * stiff;
    const share = MASS[b] / (MASS[a] + MASS[b]);
    p[i] += dx * k * share;
    p[i + 1] += dy * k * share;
    p[i + 2] += dz * k * share;
    p[j] -= dx * k * (1 - share);
    p[j + 1] -= dy * k * (1 - share);
    p[j + 2] -= dz * k * (1 - share);
  }

  private read(i: number, out: THREE.Vector3): THREE.Vector3 { return out.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]); }

  /** Frente e cima da bacia e do peito, em `T`. */
  private axes(): void {
    const { a, b, x, up, front, chestUp, chestFront } = T;
    this.read(HL, a);
    this.read(HR, b);
    x.copy(a).sub(b).normalize();
    a.add(b).multiplyScalar(0.5);
    up.copy(this.read(NECK, b)).sub(a).normalize();
    front.crossVectors(x, up).normalize();
    x.copy(this.read(SL, a)).sub(this.read(SR, b)).normalize();
    chestUp.copy(up);
    chestFront.crossVectors(x, chestUp).normalize();
  }

  /** Joelho dobra para a frente, a coxa não passa muito para trás do tronco e o pé não vira para trás da canela. */
  private joints(): void {
    this.axes();
    const { up, front } = T;
    this.hinge(HL, KL, AL, up, front, 0.012);
    this.hinge(HR, KR, AR, up, front, 0.012);
    this.limit(NECK, HL, KL, front, -0.42);
    this.limit(NECK, HR, KR, front, -0.42);
    this.limit(KL, AL, TL, front, -0.35);
    this.limit(KR, AR, TR, front, -0.35);
  }

  /** Leva `mid` por `amount` ao longo de `axis`, contra os dois vizinhos, sem criar embalo nem giro no corpo: sem isso a junta vira motor e dá cambalhota. */
  private bend(top: number, mid: number, end: number, axis: THREE.Vector3, amount: number): void {
    const { p } = this;
    const [i, j, k] = [top * 3, mid * 3, end * 3];
    let [along, whole] = [0, 1e-9];
    for (let n = 0; n < 3; n++) {
      const d = p[k + n] - p[i + n];
      along += (p[j + n] - p[i + n]) * d;
      whole += d * d;
    }
    const f = clamp(along / whole, 0, 1);
    const [wt, wm, we] = [1 / MASS[top], 1 / MASS[mid], 1 / MASS[end]];
    const push = amount / (wm + (1 - f) ** 2 * wt + f * f * we);
    for (let n = 0; n < 3; n++) {
      const v = axis.getComponent(n) * push;
      p[j + n] += v * wm;
      p[i + n] -= v * (1 - f) * wt;
      p[k + n] -= v * f * we;
    }
  }

  /** `mid` fica do lado certo da reta entre `top` e `end`. O lado acompanha o giro da coxa. */
  private hinge(top: number, mid: number, end: number, up: THREE.Vector3, front: THREE.Vector3, least: number): void {
    const { a, b, c, d, e } = T;
    this.read(top, a);
    this.read(end, b).sub(a);
    const l = b.length() || 1e-6;
    b.multiplyScalar(1 / l);
    // Leva a frente da bacia pela rotação que põe a perna reta nesta direção.
    c.copy(up).negate();
    const dot = c.dot(b);
    const ref = d.copy(front);
    if (dot > -0.98) {
      e.copy(c).add(b);
      ref.addScaledVector(e, -e.dot(front) / (1 + dot)).addScaledVector(b, 2 * c.dot(front));
    }
    this.read(mid, e).sub(a);
    e.addScaledVector(b, -e.dot(b));
    const side = e.dot(ref);
    if (side < least) this.bend(top, mid, end, ref, (least - side) * 0.5);
  }

  /** O osso de `a` a `b` não passa de `most` (seno) contra `axis`; `root` é o osso de onde ele sai. */
  private limit(root: number, a: number, b: number, axis: THREE.Vector3, most: number): void {
    const { p } = this;
    const [i, j] = [a * 3, b * 3];
    const [dx, dy, dz] = [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]];
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const over = most - (dx * axis.x + dy * axis.y + dz * axis.z) / l;
    if (over > 0) this.bend(root, a, b, axis, -over * l * 0.35);
  }

  /** Piso e parede. */
  private touch(land: Terrain, frame: BodyFrame, last: boolean): void {
    const { p, o, floor, asked, room } = this;
    for (let i = 0; i < COUNT; i++) {
      const k = i * 3;
      const r = RADIUS[i] + (i === SL || i === SR ? this.bulk * Math.max(0, T.chestFront.y) : i === NECK ? this.bulk * 0.6 * Math.max(0, T.chestFront.y) : 0);
      for (let n = 0; n < ROOM_RAYS; n++) {
        if (room[n] >= 2.6) continue;
        const a = (n / ROOM_RAYS) * Math.PI * 2;
        const [dx, dz] = [Math.sin(a), Math.cos(a)];
        const over = p[k] * dx + p[k + 2] * dz - Math.max(0.12, room[n] - r - 0.05);
        if (over <= 0) continue;
        p[k] -= dx * over;
        p[k + 2] -= dz * over;
      }
      // O piso só é lido de novo quando o ponto anda um palmo.
      if (Math.abs(p[k] - asked[i * 2]) + Math.abs(p[k + 2] - asked[i * 2 + 1]) > 0.05 || asked[i * 2] === Infinity) {
        asked[i * 2] = p[k];
        asked[i * 2 + 1] = p[k + 2];
        floor[i] = land.ground(frame.x + p[k], frame.z + p[k + 2], frame.y + p[k + 1] - r) - frame.y;
      }
      const deep = floor[i] + r - p[k + 1];
      if (deep <= 0) continue;
      p[k + 1] += deep;
      if (!last) continue;
      if (i <= HR) this.landed = true;
      const hold = GRIP[i];
      o[k] += (p[k] - o[k]) * hold;
      o[k + 2] += (p[k + 2] - o[k + 2]) * hold;
      // Quase sem quique: carne e colete não pulam.
      if (o[k + 1] > p[k + 1]) o[k + 1] = p[k + 1] + (o[k + 1] - p[k + 1]) * 0.1;
    }
  }

  /** Passa os pontos para o esqueleto, no corpo que olha para `yaw`. */
  apply(bones: Skeleton, yaw: number): void {
    const { rest, from } = this;
    const { turn, at } = bones;
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const local = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      const [x, z] = [this.p[i * 3], this.p[i * 3 + 2]];
      return out.set(x * c - z * s, this.p[i * 3 + 1], x * s + z * c);
    };
    const { a, b, d, e, x, up, q } = T;
    const mid = T.c.copy(local(HL, a)).add(local(HR, b)).multiplyScalar(0.5);
    x.copy(a).sub(b);
    up.copy(local(NECK, d)).sub(mid);
    basisYX(up, x, turn[B.hips]).multiply(rest.pelvis);
    x.copy(local(SL, a)).sub(local(SR, b));
    basisYX(up, x, turn[B.chest]).multiply(rest.chest);
    turn[B.spine].copy(turn[B.hips]).slerp(turn[B.chest], 0.36);
    turn[B.spine1].copy(turn[B.hips]).slerp(turn[B.chest], 0.72);
    up.copy(local(HEAD, a)).sub(d);
    basisYX(up, x, turn[B.head]).multiply(rest.head);
    turn[B.neck].copy(turn[B.chest]).slerp(turn[B.head], 0.5);
    turn[B.clavL].copy(turn[B.chest]);
    turn[B.clavR].copy(turn[B.chest]);
    at[B.hips].copy(rest.hipMid).applyQuaternion(turn[B.hips]).negate().add(mid);

    const front = T.front.set(0, 0, 1).applyQuaternion(turn[B.hips]);
    const chestBack = T.chestFront.set(0, 0, -1).applyQuaternion(turn[B.chest]);
    const { limb } = bones.rest;
    const pair = (top: number, m: number, end: number, root: number, upper: THREE.Quaternion, lower: THREE.Quaternion, side: THREE.Vector3) => {
      local(top, a);
      local(m, b);
      local(end, d);
      // A dobra da junta dá o lado; quase reta, vale o lado natural do corpo.
      e.copy(b).sub(T.up.copy(a).add(d).multiplyScalar(0.5));
      const bent = clamp(e.length() / 0.06, 0, 1);
      e.normalize().multiplyScalar(bent).addScaledVector(side, 1.02 - bent);
      limbBasis(T.up.copy(b).sub(a), e, turn[root]).multiply(upper);
      limbBasis(T.up.copy(d).sub(b), e, turn[root + 1]).multiply(lower);
    };
    pair(SL, EL, WL, B.armL, limb.armL, limb.foreL, chestBack);
    pair(SR, ER, WR, B.armR, limb.armR, limb.foreR, chestBack);
    pair(HL, KL, AL, B.thighL, limb.thighL, limb.shinL, front);
    pair(HR, KR, AR, B.thighR, limb.thighR, limb.shinR, front);
    turn[B.handL].copy(turn[B.foreL]);
    turn[B.handR].copy(turn[B.foreR]);
    for (const [n, [ankle, toe, knee, foot]] of FEET.entries()) {
      local(ankle, a);
      local(toe, b).sub(a);
      local(knee, d).sub(a);
      limbBasis(b, d, turn[foot]).multiply(rest.foot[n]);
      turn[foot + 1].copy(turn[foot]);
    }
    // Os primeiros instantes saem da pose de quem estava vivo.
    const k = ease(this.time / (this.headshot ? 0.1 : 0.16));
    if (k < 1) {
      for (let i = 0; i < turn.length; i++) turn[i].copy(q.copy(from[i]).slerp(turn[i], k));
      at[B.hips].lerp(this.start, 1 - k);
    }
    for (let i = 1; i < turn.length; i++) bones.place(i);
    bones.write();
  }
}

const FEET = [[AL, TL, KL, B.footL], [AR, TR, KR, B.footR]] as const;
