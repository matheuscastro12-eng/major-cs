// A passada: onde cada pé está, no mundo, em metros. O pé de apoio fica preso no chão e o corpo passa por cima dele;
// o outro voa para o ponto onde vai pisar. Assim nada escorrega em nenhuma direção, na arrancada, na freada ou girando parado.
// Aqui mora também o peso: o corpo tomba para onde acelera, senta na freada e demora a assentar.
// As curvas do pé no ar e do quadril saíram da corrida e da caminhada capturadas do Soldier.glb. Puro: sem three.

const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (t: number): number => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
export const ramp = (v: number, a: number, b: number): number => ease((v - a) / (b - a));
export const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
/** Quanto andar para o alvo em `dt`, na taxa `rate` por segundo. */
export const chase = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** Mola: guarda posição e velocidade e vai até o alvo. `damping` abaixo de 1 passa um pouco e volta. */
export class Spring {
  x = 0;
  v = 0;
  private k = 0;
  private c = 0;
  /** Velocidade que a leva do repouso a 1. */
  private snap = 0;
  constructor(rate: number, damping: number) {
    this.tune(rate, damping);
  }
  /** Outro peso na mesma mola: ela segue de onde está. */
  tune(rate: number, damping: number): void {
    this.k = rate * rate;
    this.c = 2 * rate * damping;
    this.snap = rate * Math.exp(damping < 1 ? (damping / Math.sqrt(1 - damping * damping)) * Math.acos(damping) : 1);
  }
  /** Empurrão que, do repouso, a leva até `peak`. */
  push(peak: number): void { this.v += peak * this.snap; }
  step(dt: number, goal = 0): void {
    // Quieta: quase sempre é o caso das molas de tranco.
    if (goal === 0 && Math.abs(this.x) < 1e-6 && Math.abs(this.v) < 1e-6) { this.x = this.v = 0; return; }
    for (let left = Math.min(dt, 0.2); left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.v += (this.k * (goal - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
  }
  reset(): void { this.x = this.v = 0; }
}

/** Valor de uma tabela com pontos em `at`. */
function table(at: readonly number[], of: readonly number[], v: number): number {
  let i = 1;
  while (i < at.length - 1 && v > at[i]) i++;
  return lerp(of[i - 1], of[i], clamp((v - at[i - 1]) / (at[i] - at[i - 1]), 0, 1));
}
/** Curva amostrada em passos iguais de 0 a 1, sem quina nas amostras: quina no pé vira estalo no joelho. */
function curve(of: readonly number[], u: number): number {
  const last = of.length - 1;
  const x = clamp(u, 0, 1) * last;
  const i = Math.min(last - 1, Math.floor(x));
  const t = x - i;
  const [a, b] = [of[i], of[i + 1]];
  const m = (b - (i > 0 ? of[i - 1] : a)) / 2;
  const n = ((i + 2 <= last ? of[i + 2] : b) - a) / 2;
  return a + t * (m + t * (3 * (b - a) - 2 * m - n + t * (2 * (a - b) + m + n)));
}

const SPEED = [0, 1, 1.9, 2.9, 4, 5.5, 6.4] as const;
/** Passadas completas por segundo e parte da passada com o pé no chão. */
const CADENCE = [1.3, 1.35, 1.48, 1.6, 1.58, 1.64, 1.74] as const;
const DUTY = [0.66, 0.62, 0.56, 0.49, 0.34, 0.255, 0.235] as const;
/** Sobe e desce do quadril: na caminhada é mais alto no meio do apoio; na corrida, no voo. */
const BOB = [0, 0.012, 0.014, 0.006, -0.022, -0.031, -0.034] as const;
/** Altura do pé no ar, sobre a da captura. */
const LIFT = [0.6, 0.75, 0.8, 0.7, 0.82, 0.92, 1] as const;

/** Pé no ar, da saída à pisada: avanço, altura sobre a reta e arfagem (graus, ponta para baixo +). */
const RUN_ALONG = [0, -0.05, -0.078, -0.035, 0.045, 0.13, 0.225, 0.345, 0.46, 0.565, 0.68, 0.815, 0.95, 1.06, 1.12, 1.145, 1.13, 1.075, 1];
const RUN_LIFT = [0, 0.064, 0.134, 0.202, 0.262, 0.302, 0.32, 0.324, 0.316, 0.284, 0.243, 0.202, 0.166, 0.135, 0.11, 0.088, 0.067, 0.043, 0];
const RUN_PITCH = [49, 58, 64, 71, 76, 74, 72, 74, 74, 62, 43, 22, 1, -11, -18, -21, -18, -10, -5];
const WALK_ALONG = [0, 0.036, 0.119, 0.225, 0.344, 0.482, 0.644, 0.814, 0.96, 1.03, 1.02, 1];
const WALK_LIFT = [0, 0.041, 0.086, 0.1, 0.084, 0.051, 0.01, -0.001, 0.02, 0.035, 0.022, 0];
const WALK_PITCH = [40, 62, 69, 62, 50, 31, 11, -6, -18, -24, -20, -14];
const RAD = Math.PI / 180;

/** O pé do modelo: tornozelo e bola do pé no repouso, em metros, com o pé apontando para a frente. */
export const FOOT = { ankle: 0.094, ball: 0.146, heel: 0.055 } as const;

export interface Foot {
  /** 1 no esquerdo, -1 no direito. */
  readonly side: 1 | -1;
  /** Tornozelo no mundo, em metros. */
  x: number; y: number; z: number;
  yaw: number;
  /** Ponta para baixo positiva. */
  pitch: number;
  /** Quanto o dedo dobra para ficar deitado no chão com o calcanhar no alto. */
  toe: number;
  planted: boolean;
  /** Pé deitado no chão: projeção do tornozelo, altura do piso e direção. */
  fx: number; fy: number; fz: number; fyaw: number;
  /** Andamento do voo ou do apoio, de 0 a 1. */
  u: number;
  /** De onde saiu: tornozelo em relação ao corpo, nos eixos do mundo, e a altura dele sobre o piso. */
  ox: number; oy: number; oz: number; opitch: number;
  /** Quanto do giro do voo ele já fez, e há quantos segundos a pisada espera o pé chegar. */
  turned: number; late: number;
  /** O mesmo ponto no mundo, com a altura do piso. */
  wx: number; wy: number; wz: number;
  /** Duração do passo de acerto. 0 na passada normal. */
  step: number;
  /** A perna não alcança mais este apoio: o pé sai no próximo quadro. */
  strained: boolean;
  /** Altura do piso onde ele vai pisar, no mundo, e quanto o corpo vai estar acima dela na hora. */
  land: number;
  drop: number;
  /** Piso medido sob o calcanhar e sob a bola do pé, e qual dos dois foi o último. */
  heelAt: number; ballAt: number; tip: boolean;
  /** Freada com o pé no ar: ele pousa aqui, à frente do corpo, e não no lugar de repouso. */
  brake: boolean;
  bx: number; bz: number; byaw: number;
  /** Altura em que já estava ao recomeçar o voo no ar: desconta da passada nova, senão uma soma na outra e a perna sobe. */
  up: number;
  /** Quanto o calcanhar já subiu porque o corpo passou do ponto. */
  heel: number;
}

export interface GaitInput {
  dt: number;
  /** Corpo no mundo, em metros. */
  x: number; y: number; z: number;
  yaw: number;
  vx: number; vz: number;
  crouch: number;
  air: boolean;
  /** Ajoelhado na bomba. */
  kneel: boolean;
  /** Quanto o corpo fica de lado para a mira quando parado, em radianos para a direita, e a abertura dos pés. */
  blade: number;
  /** Altura do piso perto de `y`, no mundo em metros. */
  ground: (x: number, z: number, y: number) => number;
}

const foot = (side: 1 | -1): Foot => ({
  side, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, toe: 0, planted: true, fx: 0, fy: 0, fz: 0, fyaw: 0, u: 0, ox: 0, oy: 0, oz: 0, opitch: 0, turned: 0, late: 0, wx: 0, wy: 0, wz: 0, step: 0, strained: false, land: 0, drop: 0, heelAt: 0, ballAt: 0, tip: false, brake: false, bx: 0, bz: 0, byaw: 0, up: 0, heel: 0,
});

/** O máximo que um pé anda num quadro, em relação ao corpo. */
const most = (i: GaitInput): number => (5 + 2.2 * Math.hypot(i.vx, i.vz)) * i.dt;

/** Piso onde o pé vai pisar, com o corpo em `body`. Beirada ou parede (mais de um degrau de diferença): vale a altura do corpo. */
function level(i: GaitInput, x: number, z: number, body = i.y): number {
  const y = i.ground(x, z, body);
  return Math.abs(y - body) < 0.46 ? y : body;
}
/** Piso sob a bola do pé que pisa em (x, z). */
const tread = (i: GaitInput, x: number, z: number, yaw: number, body = i.y): number => level(i, x + Math.sin(yaw) * FOOT.ball, z + Math.cos(yaw) * FOOT.ball, body);
/** Altura do pé inteiro: na rampa, o meio dele; na quina do degrau, o lado mais alto, com o resto do pé para fora. */
const sole = (heel: number, ball: number): number => (Math.abs(heel - ball) < 0.08 ? (heel + ball) / 2 : Math.max(heel, ball));

export class Gait {
  readonly left = foot(1);
  readonly right = foot(-1);
  private readonly feet = [this.left, this.right] as const;
  /** Fase da passada: o pé esquerdo sai do chão em 0 e o direito em 0,5. */
  phase = 0;
  /** Bacia em relação à mira, para a esquerda. */
  hipYaw = 0;
  /** Sobe e desce, balanço para o lado, rolagem e guinada da bacia, e contragiro do peito. */
  bob = 0;
  sway = 0;
  hipRoll = 0;
  hipTwist = 0;
  chestTwist = 0;
  /** 0 parado, 1 correndo. */
  run = 0;
  /** 0 parado, 1 em movimento: some devagar na freada. */
  moving = 0;
  /** O corpo tomba para onde acelera, nos eixos da mira, em radianos. */
  leanF = 0;
  leanL = 0;
  /** O tronco demora a seguir a bacia: na freada ele ainda vai, na arrancada fica um instante. */
  lagF = 0;
  lagL = 0;
  /** Quanto a bacia senta para frear e para empurrar, em metros (negativo). */
  squat = 0;
  /** 0 a 1: freando. Entra na hora e sai aos poucos. */
  brake = 0;
  /** Afundada ao pousar, em metros. */
  dip = 0;
  /** 0 no chão, 1 no ar. */
  aloft = 0;
  /** Centro dos pés em relação ao corpo (a bacia recua quando o tronco se inclina), nos eixos da mira. */
  shiftF = 0;
  shiftL = 0;
  private readonly tiltX = new Spring(9, 0.52);
  private readonly tiltZ = new Spring(9, 0.52);
  private readonly dragX = new Spring(15, 0.45);
  private readonly dragZ = new Spring(15, 0.45);
  private readonly sit = new Spring(13, 0.62);
  private readonly absorb = new Spring(12, 0.6);
  private readonly springs = [this.tiltX, this.tiltZ, this.dragX, this.dragZ, this.sit, this.absorb] as const;
  private backwards = false;
  /** 0 a 1: o quanto a passada de agora é a de costas. */
  private rear = 0;
  /** Parte da passada com o pé no chão, agora. */
  private duty = 0.6;
  private started = false;
  private still = 0;
  /** Na passada ou parado no lugar, com a velocidade alisada que decide a saída. */
  private going = false;
  private pace = 0;
  /** Velocidade de há pouco: diz com que força ele freou. */
  private recent = 0;
  /** Último sentido do movimento, no mundo. */
  private wayX = 0;
  private wayZ = 1;
  /** Arrancando: passos curtos e rápidos. */
  private burst = 0;
  /** Quanto o corpo subiu neste quadro, e a subida por segundo, alisada: escada e rampa. */
  private climb = 0;
  private slope = 0;
  /** Segundos desde que pousou. */
  private landed = 9;
  private wasAir = false;
  private lastY = 0;
  private fallV = 0;
  private vx = 0;
  private vz = 0;
  /** O jeito de cada um se plantar: abertura, avanço e direção dos pés. */
  private readonly habit: readonly [wide: number, front: number, toes: number];

  constructor(vary = 0.5) {
    this.habit = [0.022 * Math.sin(vary * 41), 0.035 * Math.sin(vary * 67 + 1), 0.09 * Math.sin(vary * 29 + 2)];
  }

  /** Dois pés já no lugar: round novo, corte ou salto. */
  reset(i: GaitInput): void {
    this.started = true;
    this.still = 1;
    this.moving = this.bob = this.sway = this.hipRoll = this.hipTwist = this.chestTwist = this.dip = this.aloft = this.fallV = 0;
    this.leanF = this.leanL = this.lagF = this.lagL = this.squat = this.brake = this.burst = 0;
    for (const s of this.springs) s.reset();
    this.vx = i.vx;
    this.vz = i.vz;
    this.pace = this.recent = Math.hypot(i.vx, i.vz);
    this.going = this.pace > 0.35;
    this.lastY = i.y;
    this.wasAir = i.air;
    for (const f of this.feet) {
      this.home(f, i);
      this.plant(f, H.x, H.z, H.yaw, sole(level(i, H.x, H.z), tread(i, H.x, H.z, H.yaw)));
      f.u = 0.4;
      f.step = 0;
      this.stand(f, H.pitch);
    }
    this.hipYaw = this.restYaw(i);
  }

  /** Ponto do pé parado, no mundo. Rifle: pé esquerdo à frente. Agachado: um pé bem à frente e o outro atrás, com o joelho perto do chão. */
  private home(f: Foot, i: GaitInput): void {
    const { crouch: c, blade } = i;
    const [wide, ahead, toes] = this.habit;
    const open = clamp(blade / 0.45, 0, 1);
    const left = f.side > 0;
    const side = f.side * (lerp(0.15, 0.125, c) + wide);
    const front = left ? lerp(lerp(0.05, 0.16, open) + ahead, 0.3, c) : lerp(lerp(-0.05, -0.18, open) + ahead, -0.33, c);
    const [s, k] = [Math.sin(i.yaw), Math.cos(i.yaw)];
    H.x = i.x + side * k + front * s;
    H.z = i.z - side * s + front * k;
    H.yaw = i.yaw + ((left ? lerp(0.16, -0.06, open) : lerp(-0.2, -0.78, open)) + toes) * lerp(1, 0.6, c);
    // De joelho, a ponta do pé de trás fica no chão e o calcanhar sobe.
    H.pitch = left ? 0 : 1.05 * ramp(c, 0.35, 1);
  }

  private restYaw(i: GaitInput): number { return -i.blade * lerp(1.15, 0.75, i.crouch); }

  private plant(f: Foot, x: number, z: number, yaw: number, floor: number): void {
    f.planted = true;
    f.fx = x;
    f.fz = z;
    f.fy = floor;
    f.fyaw = yaw;
    f.u = f.heel = 0;
  }

  /** Tornozelo de um pé no chão com esta inclinação: gira na bola do pé quando o calcanhar sobe, no calcanhar quando a ponta sobe. */
  stand(f: Foot, pitch: number): void {
    const [s, c] = [Math.sin(pitch), Math.cos(pitch)];
    const pivot = pitch > 0 ? FOOT.ball : -FOOT.heel;
    // Do ponto de giro ao tornozelo, no plano do pé.
    const forward = pivot - pivot * c + FOOT.ankle * s;
    f.y = f.fy + FOOT.ankle * c + pivot * s;
    f.x = f.fx + Math.sin(f.fyaw) * forward;
    f.z = f.fz + Math.cos(f.fyaw) * forward;
    f.yaw = f.fyaw;
    f.pitch = pitch;
    f.toe = pitch > 0 ? pitch : 0;
  }

  /** Virou depressa demais: antes que a perna se torça, o pé de apoio roda na bola do pé e o do ar vai junto com a bacia. */
  private untwist(f: Foot, i: GaitInput): void {
    const hip = i.yaw + this.hipYaw;
    const off = wrap(f.yaw - hip);
    if (Math.abs(off) <= MOST_TWIST) return;
    const yaw = hip + Math.sign(off) * MOST_TWIST;
    if (f.planted) {
      f.fx += (Math.sin(f.fyaw) - Math.sin(yaw)) * FOOT.ball;
      f.fz += (Math.cos(f.fyaw) - Math.cos(yaw)) * FOOT.ball;
      f.fyaw = yaw;
      this.stand(f, f.pitch);
    } else f.yaw = yaw;
  }

  private lift(f: Foot, i: GaitInput, step: number): void {
    f.land = f.planted ? f.fy : level(i, f.x, f.z);
    f.up = f.planted ? 0 : Math.max(0, f.y - FOOT.ankle - f.land);
    f.wx = f.x;
    f.wy = f.heelAt = f.ballAt = f.land;
    f.wz = f.z;
    f.planted = f.strained = f.brake = false;
    f.u = 0;
    f.step = step;
    f.ox = f.x - i.x;
    f.oy = f.y - FOOT.ankle - f.land;
    f.oz = f.z - i.z;
    f.turned = f.late = 0;
    f.opitch = f.pitch;
  }

  /** Vira o pé no ar para `yaw`, com `e` do voo andado: sempre a partir de onde está, porque o alvo gira junto com ele. */
  private aim(f: Foot, yaw: number, e: number): void {
    f.yaw += wrap(yaw - f.yaw) * Math.max(e > f.turned ? (e - f.turned) / (1 - f.turned) : 0, e > 0.9 ? 0.3 : 0);
    f.turned = Math.min(e, 0.9999);
  }

  update(i: GaitInput): void {
    const { dt } = i;
    // Salto do corpo (corte, round novo): o pé ficou longe demais. Mede onde ele está, porque de faca o último apoio já fica a mais de 2 m.
    if (!this.started || Math.hypot(this.left.x - i.x, this.left.z - i.z) > 1.6) this.reset(i);
    if (dt <= 0) return;
    const speed = Math.hypot(i.vx, i.vz);
    // Sair pede mais velocidade do que continuar: quem só se ajeita no lugar não liga e desliga a passada a cada quadro.
    this.pace += (speed - this.pace) * chase(25, dt);
    const go = this.going = speed > 0.35 ? this.going || this.pace > 0.5 : this.going && this.pace > 0.4 && this.pace < 1;
    this.recent = Math.max(speed, this.recent * Math.exp(-7 * dt));
    this.weigh(i, speed);
    this.run += (ramp(speed, 2.6, 4.2) - this.run) * chase(18, dt);
    this.moving += ((go ? Math.min(1, speed / 1.6) : 0) - this.moving) * chase(go ? 16 : 9, dt);

    // Queda e pouso: a perna amortece.
    const fall = (i.y - this.lastY) / dt;
    this.lastY = i.y;
    this.climb = fall * dt;
    this.slope = i.air ? 0 : lerp(this.slope, clamp(fall, -4, 4), chase(9, dt));
    this.landed = i.air ? 0 : this.landed + dt;
    this.aloft += ((i.air ? 1 : 0) - this.aloft) * chase(i.air ? 10 : 15, dt);
    if (i.air) this.fallV = lerp(this.fallV, clamp(fall, -9, 6), chase(20, dt));
    else if (this.wasAir) {
      this.absorb.v -= clamp(-this.fallV, 0.8, 7) * 0.58;
      this.fallV = 0;
      this.touch(i, speed);
    }
    this.absorb.step(dt);
    this.dip = Math.max(this.absorb.x, -0.32);
    for (const f of this.feet) this.untwist(f, i);

    if (i.air) this.hang(i);
    else if (go) this.stride(i, speed);
    else this.settle(i);
    this.wasAir = i.air;

    // O quadril acompanha a passada.
    const w = this.moving * (i.air ? 0.2 : 1);
    const { duty, run, phase: p } = this;
    const low = 1 - 0.5 * i.crouch;
    this.bob = lerp(this.bob, table(SPEED, BOB, speed) * Math.cos(2 * TAU * (p + duty / 2)) * w * low, chase(30, dt));
    this.sway = lerp(this.sway, lerp(0.032, 0.014, run) * Math.cos(TAU * (p + duty / 2)) * w, chase(24, dt));
    // Do lado do apoio o quadril fica alto, e cai do lado da perna que passa.
    this.hipRoll = lerp(this.hipRoll, lerp(0.05, 0.085, run) * Math.cos(TAU * (p + 0.2)) * w, chase(24, dt));
    this.hipTwist = lerp(this.hipTwist, lerp(-0.1 * Math.cos(TAU * (p + duty)), 0.08 * Math.cos(TAU * (p - 0.85)), run) * w, chase(24, dt));
    this.chestTwist = lerp(this.chestTwist, -lerp(0.35, 1, run) * Math.cos(TAU * (p - 0.07)) * w, chase(24, dt));
  }

  /** O peso do corpo: tomba para onde acelera; na freada o tronco ainda vai um instante, a bacia senta e tudo assenta com um balanço. */
  private weigh(i: GaitInput, speed: number): void {
    const { dt } = i;
    const [ax, az] = [clamp((i.vx - this.vx) / dt, -45, 45), clamp((i.vz - this.vz) / dt, -45, 45)];
    this.vx = i.vx;
    this.vz = i.vz;
    const along = speed > 0.05 ? (ax * i.vx + az * i.vz) / speed : Math.hypot(ax, az);
    const brake = ramp(-along, 9, 22);
    this.brake += (brake - this.brake) * chase(brake > this.brake ? 45 : 7, dt);
    const burst = ramp(along, 6, 20);
    this.burst += (burst - this.burst) * chase(burst > this.burst ? 30 : 8, dt);
    // Freando, o tombo para trás quase não aparece: quem segura é a perna da frente.
    // Na curva o ombro cai para dentro.
    const fast = ramp(speed, 0.4, 1.6);
    const cut = speed > 0.05 ? (fast * (along < 0 ? 0.85 : 0.35) * along) / speed : 0;
    this.tiltX.step(dt, (ax - cut * i.vx) * lerp(0.0105, 0.016, fast));
    this.tiltZ.step(dt, (az - cut * i.vz) * lerp(0.0105, 0.016, fast));
    const inert = along < 0 ? -0.0068 : -0.0016;
    this.dragX.step(dt, ax * inert);
    this.dragZ.step(dt, az * inert);
    this.sit.step(dt, -0.066 * this.brake - 0.035 * this.burst);
    this.squat = this.sit.x;
    // No mundo, e não na mira: virar o rosto depressa não balança o corpo.
    const [s, c] = [Math.sin(i.yaw), Math.cos(i.yaw)];
    const hold = 0.3 / Math.max(0.3, Math.hypot(this.tiltX.x, this.tiltZ.x));
    this.leanF = (this.tiltX.x * s + this.tiltZ.x * c) * hold;
    this.leanL = (this.tiltX.x * c - this.tiltZ.x * s) * hold;
    this.lagF = this.dragX.x * s + this.dragZ.x * c;
    this.lagL = this.dragX.x * c - this.dragZ.x * s;
  }

  /** No ar: sobe com a perna de trás esticada do impulso e o joelho da frente alto, recolhe no alto e, caindo, estica os dois pés para achar o chão. */
  private hang(i: GaitInput): void {
    const [s, c] = [Math.sin(i.yaw + this.hipYaw), Math.cos(i.yaw + this.hipYaw)];
    const rise = ramp(this.fallV, 0.8, 3.4);
    const drop = ramp(-this.fallV, 0.2, 2.6);
    const top = 1 - rise - drop;
    // Salto parado abre menos as pernas que o de quem vinha correndo.
    const open = lerp(0.45, 1, this.run);
    // Sai do chão no embalo da passada e estica rápido para achar o piso.
    const k = chase(lerp(4, lerp(12, 22, drop), ramp(this.aloft, 0, 0.75)), i.dt);
    for (const f of this.feet) {
      if (f.planted) this.lift(f, i, 0);
      const lead = f.side > 0;
      const front = (lead ? 0.3 * rise + 0.21 * top + 0.17 * drop : -0.36 * rise - 0.25 * top - 0.1 * drop) * open;
      const high = lead ? 0.27 * rise + 0.22 * top + 0.03 * drop : 0.1 * rise + 0.25 * top + 0.07 * drop;
      const point = lead ? 0.12 * rise + 0.25 * top + 0.2 * drop : 0.95 * rise + 0.8 * top + 0.4 * drop;
      const side = f.side * 0.115;
      f.x += i.vx * i.dt;
      f.z += i.vz * i.dt;
      f.y += this.climb;
      f.x += (i.x + side * c + front * s - f.x) * k;
      f.z += (i.z - side * s + front * c - f.z) * k;
      f.y += (i.y + high + FOOT.ankle - f.y) * k;
      f.yaw += wrap(i.yaw + this.hipYaw + f.side * 0.1 - f.yaw) * k;
      f.pitch += (point - f.pitch) * k;
      f.toe += (0 - f.toe) * k;
      f.land = i.y;
      f.drop = 0;
    }
    this.hipYaw += wrap(0 - this.hipYaw) * chase(8, i.dt);
    this.still = 0;
  }

  /** Pousou: o pé da frente bate no chão na hora e a passada segue dele; parado, batem os dois. */
  private touch(i: GaitInput, speed: number): void {
    const { left, right, going: go } = this;
    const [dx, dz] = go && speed > 0.12 ? [i.vx / speed, i.vz / speed] : [Math.sin(i.yaw), Math.cos(i.yaw)];
    const lead = (left.x - right.x) * dx + (left.z - right.z) * dz >= 0 ? left : right;
    for (const f of this.feet) {
      f.x += i.vx * i.dt;
      f.z += i.vz * i.dt;
      f.y += this.climb;
      if ((f === lead || !go) && f.y - FOOT.ankle - level(i, f.x, f.z) < 0.18) {
        this.plant(f, f.x, f.z, f.yaw, sole(level(i, f.x, f.z), tread(i, f.x, f.z, f.yaw)));
        f.u = 0.12;
        this.stand(f, 0.2);
      } else {
        this.lift(f, i, go ? 0 : 0.14);
        // Pego com o pé ainda alto (degrau baixo): ele termina de descer.
        if (f === lead && go) f.u = 0.8;
      }
    }
    const duty = table(SPEED, DUTY, speed);
    this.phase = ((lead.planted ? 1 - duty + lead.u * duty : 0.8 * (1 - duty)) + (lead === left ? 0 : 0.5)) % 1;
  }

  /** Andando ou correndo, em qualquer direção. */
  private stride(i: GaitInput, speed: number): void {
    const { dt } = i;
    let turned = false;
    if (speed > 0.12) {
      const [x, z] = [i.vx / speed, i.vz / speed];
      turned = x * this.wayX + z * this.wayZ < -0.2;
      this.wayX = x;
      this.wayZ = z;
    }
    const [dx, dz] = [this.wayX, this.wayZ];
    const heading = Math.atan2(dx, dz);
    const move = wrap(heading - i.yaw);
    // Para trás ninguém vira o quadril: ele corre de costas. As duas voltas evitam trocar toda hora na divisa.
    if (Math.abs(move) > 2.05) this.backwards = true;
    else if (Math.abs(move) < 1.72) this.backwards = false;
    const facing = this.backwards ? wrap(move + Math.PI) : move;
    // Com o rifle no ombro direito o tronco já olha para a direita: para a esquerda o quadril vira menos.
    const goal = clamp(facing * 0.86, -0.9, i.blade > 0.2 ? 0.78 : 0.9);
    this.hipYaw += wrap(goal - this.hipYaw) * chase(9, dt);
    const slant = wrap(heading - (i.yaw + this.hipYaw));
    // Aos poucos: na divisa entre correr de lado e de costas o pé no ar trocaria de jeito num quadro só.
    this.rear += ((this.backwards ? ramp(Math.abs(slant), 1.25, 2) : 0) - this.rear) * (this.still > 0 ? 1 : chase(13, dt));
    const { rear } = this;
    const side = Math.abs(Math.sin(slant)) * (1 - rear);
    // Bacia ainda de frente para a mira e o passo de lado: as pernas abrem e fecham sem cruzar.
    const square = ramp(side, 0.8, 1);

    const { run } = this;
    const duty = this.duty = table(SPEED, DUTY, speed) * (1 - 0.1 * side * run);
    // De lado e de costas a perna abre menos: o apoio encurta e os passos vêm mais rápido. Arrancando e na escada também.
    const longest = lerp(lerp(0.86, 0.7, side), 0.68, rear) * lerp(1, 0.85, i.crouch);
    const cadence = Math.max(table(SPEED, CADENCE, speed), (speed * duty) / longest) * (1 + 0.3 * this.burst) * (1 + 0.16 * i.crouch)
      * (1 + 0.4 * Math.min(1, Math.abs(this.slope) / 2));
    if (this.moving < 0.12 || this.still > 0 || turned) this.launch(i, duty, slant, turned);
    this.still = 0;
    this.phase = (this.phase + cadence * dt) % 1;
    const travel = (speed * duty) / cadence;
    // Do apoio inteiro, um pouco menos da metade fica à frente do quadril: na corrida o pé cai quase embaixo do corpo, com o joelho dobrado.
    const ball = FOOT.ball * Math.cos(slant) * 0.8;
    // Agachado o passo é quase todo à frente: a perna que fica para trás põe o joelho no chão.
    const ahead = travel * lerp(lerp(lerp(0.56, 0.46, run), 0.5, rear), 0.68, i.crouch * (1 - rear)) * (1 - 0.3 * square) - ball;
    const spread = 0.1 * square * Math.sign(Math.sin(slant));
    const stretch = lerp(lerp(0.57, 0.46, side), 0.42, rear) * lerp(1, 0.75, i.crouch);
    const [ss, cs] = [Math.sin(i.yaw), Math.cos(i.yaw)];
    const [cx, cz] = [i.x + this.shiftL * cs + this.shiftF * ss, i.z - this.shiftL * ss + this.shiftF * cs];
    const hip = i.yaw + this.hipYaw;
    const width = lerp(lerp(0.085, 0.052, run), 0.115, i.crouch) + 0.035 * side + 0.04 * this.brake;
    const strike = lerp(lerp(lerp(-0.26, -0.1, run), -0.06, side), 0.32, rear) * Math.min(1, speed / 1.4);
    const push = lerp(lerp(lerp(0.75, 1, run), 0.72, side), 0.3, rear) * Math.min(1, speed / 1.6) * lerp(1, 0.8, i.crouch);
    const S = SWING;
    S.dx = dx;
    S.dz = dz;
    S.rear = rear;
    S.side = side;
    S.vigor = Math.min(1, speed / 1.6) * lerp(1, 0.75, i.crouch);
    S.height = table(SPEED, LIFT, speed) * lerp(1, 0.5, i.crouch) * lerp(1, 0.5, rear) * lerp(1, 0.68, side * run);
    for (const f of this.feet) {
      const own = f.planted ? 1 - duty + f.u * duty : f.u * (1 - duty);
      const due = (this.phase + (f.side > 0 ? 0 : 0.5)) % 1;
      const late = due - own - Math.round(due - own);
      const rate = cadence * clamp(1 + late * 5, 0.55, 2.2);
      if (f.planted) {
        // Freando, o apoio espera: é nele que o corpo se segura.
        f.u += (rate / duty) * dt * (1 - 0.8 * this.brake);
        // Contado da junta do quadril dele: cruzada, a perna acaba antes.
        const gone = (cx - f.fx) * dx + (cz - f.fz) * dz + f.side * 0.085 * (Math.cos(hip) * dx - Math.sin(hip) * dz);
        // Acabou de pousar: o corpo ainda desce sobre a perna, e ela segura mesmo esticada.
        if (f.u >= 1 || gone > stretch || (f.strained && this.landed > 0.12)) this.lift(f, i, 0);
        else {
          const heel = lerp(0.5, 0.38, run);
          const pitch = f.u < 0.2 ? strike * (1 - ease(f.u / 0.2)) : f.u > heel ? push * ((f.u - heel) / (1 - heel)) ** 1.5 : 0;
          // Quem sai de agachado estava na ponta do pé: o calcanhar desce, não bate no chão num quadro só.
          this.stand(f, Math.max(pitch, f.pitch - 8 * dt));
          continue;
        }
      }
      // Nenhuma perna troca de lugar em menos de 0,18 s.
      const pass = Math.min((rate / (1 - duty)) * (1 + 0.8 * this.brake), 5.5) * dt;
      f.u += pass;
      // A menos de meio quadro do chão ele já pisa: senão raspa o piso um quadro inteiro.
      if (f.u > 1 - pass / 2) f.u = Math.max(f.u, 1);
      // Onde vai pisar, em relação ao corpo: à frente no sentido do movimento, na linha do quadril.
      const reach = ahead + f.side * spread;
      let tx = cx - i.x + f.side * width * Math.cos(hip) + dx * reach;
      let tz = cz - i.z - f.side * width * Math.sin(hip) + dz * reach;
      let yaw = hip + f.side * 0.1 + clamp(slant, -1.2, 1.2) * 0.35 * (1 - rear) * (1 - 0.5 * square);
      if (this.brake > 0.01) {
        this.brace(f, i, cx, cz);
        tx = lerp(tx, H.x - i.x, this.brake);
        tz = lerp(tz, H.z - i.z, this.brake);
        yaw += wrap(H.yaw - yaw) * this.brake * side;
      }
      const left = Math.max(0, (1 - f.u) / pass) * dt;
      const floor = this.landing(f, i, i.x + tx, i.z + tz, yaw, left);
      if (f.u >= 1) {
        this.plant(f, i.x + tx, i.z + tz, yaw, sole(f.heelAt, f.ballAt));
        this.stand(f, strike);
        continue;
      }
      this.fly(f, i, tx, tz, floor, yaw, left);
    }
  }

  /** Freando, onde pousa o pé que está no ar, em `H`: à frente do corpo, para segurá-lo; se o outro já segura, atrás dele, para os dois não caírem juntos. (x, z) é o meio dos pés. */
  private brace(f: Foot, i: GaitInput, x: number, z: number): void {
    const { wayX: dx, wayZ: dz } = this;
    const other = f === this.left ? this.right : this.left;
    const front = (other.fx - x) * dx + (other.fz - z) * dz;
    const hard = ramp(this.recent, 1, 4.5);
    const far = lerp(0.08, 0.27, hard);
    const hip = i.yaw + this.hipYaw;
    const [px, pz] = [x - i.x + f.side * 0.11 * Math.cos(hip), z - i.z - f.side * 0.11 * Math.sin(hip)];
    let reach = other.planted && front > 0 ? Math.max(-0.2, front - 0.42) : far;
    let across = px * dz - pz * dx;
    let { yaw } = f;
    // De lado quem segura é o pé de fora, e o de dentro fica atrás dele: trocados, ele pararia de pernas cruzadas. E já caem na base de tiro.
    const outer = f.side * (dx * Math.cos(i.yaw) - dz * Math.sin(i.yaw));
    const flank = ramp(Math.abs(outer), 0.4, 0.75);
    if (flank > 0) {
      this.home(f, i);
      const limit = lerp(0.18, 0.42, hard);
      const goal = outer > 0 ? Math.max(far, other.planted ? Math.min(front + 0.28, limit) : 0) : clamp(front - 0.42, -0.2, 0);
      // Quase pisando, ele pisa onde ia, até onde a perna segura: ninguém a recolhe no último instante.
      reach = lerp(reach, lerp(goal, Math.min(limit, (f.x - x) * dx + (f.z - z) * dz), ramp(f.u, 0.7, 0.92)), flank);
      across = lerp(across, (H.x - i.x) * dz - (H.z - i.z) * dx, flank);
      yaw += wrap(H.yaw - yaw) * flank;
    }
    const along = px * dx + pz * dz + reach;
    H.x = i.x + dx * along + dz * across;
    H.z = i.z + dz * along - dx * across;
    H.yaw = yaw;
    H.pitch = 0;
  }

  /** Piso onde o pé vai pisar daqui a `left` segundos, em relação ao corpo. Olha o ponto do mundo em que ele estará na hora: senão, na escada, o degrau de destino troca a cada passo do corpo. */
  private landing(f: Foot, i: GaitInput, x: number, z: number, yaw: number, left: number): number {
    const body = i.y + this.slope * left;
    const [px, pz] = [x + i.vx * left, z + i.vz * left];
    // Medir o piso é caro: no voo, ora sob o calcanhar, ora sob a bola do pé. Pisando, os dois.
    f.tip = f.u > 0.5 && !f.tip;
    if (!f.tip || f.u >= 1) f.heelAt = level(i, px, pz, body);
    if (f.tip || f.u >= 1) f.ballAt = tread(i, px, pz, yaw, body);
    else if (f.u <= 0.5) f.ballAt = f.heelAt;
    const floor = sole(f.heelAt, f.ballAt);
    // Correndo na escada a medida pula de um degrau para outro: o alvo anda depressa, sem salto.
    f.land += clamp((floor - f.land) * chase(lerp(16, 70, Math.min(1, f.u)), i.dt), -5 * i.dt, 5 * i.dt);
    f.drop = body - f.land;
    // O degrau apareceu na hora de pisar, ou o alvo mudou e o pé ainda não chegou: mais um ou dois quadros no ar, cada vez menos exigente.
    if (f.u >= 1) {
      const far = Math.hypot(x - f.x - i.vx * i.dt, f.y + this.climb - FOOT.ankle - floor, z - f.z - i.vz * i.dt);
      if (Math.abs(floor - f.land) > 0.04 || far > most(i) * (0.45 + 9 * f.late)) {
        f.u = 0.97;
        f.late += i.dt;
      }
    }
    return f.land - i.y;
  }

  /** Rédea: em relação ao corpo nenhum pé anda mais rápido que uma perna. (x, y, z) é onde ele estaria só levado pelo corpo. */
  private rein(f: Foot, i: GaitInput, x: number, y: number, z: number): void {
    const [dx, dy, dz] = [f.x - x, f.y - y, f.z - z];
    const far = Math.hypot(dx, dy, dz);
    const k = most(i) / far;
    if (!(k < 1)) return;
    f.x = x + dx * k;
    f.y = y + dy * k;
    f.z = z + dz * k;
  }

  /** Um pé no ar, entre a saída e o ponto (tx, tz) em relação ao corpo, onde ele pisa daqui a `left` segundos. */
  private fly(f: Foot, i: GaitInput, tx: number, tz: number, floor: number, yaw: number, left: number): void {
    const { dx, dz, rear, side, height, vigor } = SWING;
    const { u } = f;
    const r = this.run;
    const straight = ease(u);
    const arc = Math.sin(Math.PI * u);
    const along = lerp(lerp(curve(WALK_ALONG, u), curve(RUN_ALONG, u), r), straight, Math.max(rear * 0.8, side * 0.35));
    const lift = lerp(lerp(curve(WALK_LIFT, u) + 0.035 * arc, curve(RUN_LIFT, u), r), 0.3 * arc, rear * 0.8);
    const [fromA, toA] = [f.ox * dx + f.oz * dz, tx * dx + tz * dz];
    const [fromS, toS] = [f.ox * dz - f.oz * dx, tx * dz - tz * dx];
    const a = lerp(fromA, toA, along);
    const s = lerp(fromS, toS, straight);
    const gx = i.x + dx * a + dz * s;
    const gz = i.z + dz * a - dx * s;
    // Uma mola curta: mudança brusca de direção no meio do passo não vira salto do pé.
    const k = chase(lerp(26, 70, ease(u * 1.4)), i.dt);
    const [x, y, z] = [f.x + i.vx * i.dt, f.y + this.climb, f.z + i.vz * i.dt];
    f.x = x + (gx - x) * k;
    f.z = z + (gz - z) * k;
    // Quanto do caminho no mundo já andou: é ele que diz em que degrau o pé está.
    const [wx, wz] = [i.x + tx + i.vx * left - f.wx, i.z + tz + i.vz * left - f.wz];
    const base = this.stair(f, i, floor, ((f.x - f.wx) * wx + (f.z - f.wz) * wz) / Math.max(0.01, wx * wx + wz * wz));
    // Com o piso dele acima do corpo, o pé passa rente: quem desce, ou sobe, é o corpo.
    const low = 1 - clamp(base / 0.35, 0, 0.85);
    f.y = i.y + FOOT.ankle + base + f.oy * (1 - straight) + lift * height * low * Math.max(0, 1 - f.up / lerp(0.13, 0.33, r));
    this.rein(f, i, x, y, z);
    this.aim(f, yaw, straight);
    const start = lerp(lerp(40, 49, r), 30, rear) * RAD * vigor;
    const swing = lerp(lerp(curve(WALK_PITCH, u), curve(RUN_PITCH, u), r) * (1 - 0.3 * side), lerp(30, 20, u), rear) * RAD * vigor;
    // Vindo do pulo ele entra no meio da passada: a ponta desce depressa, sem salto.
    f.pitch += clamp(swing + (f.opitch - start) * (1 - u) ** 3 - f.pitch, -20 * i.dt, 20 * i.dt);
    f.toe *= 1 - chase(16, i.dt);
    this.clear(f, i, base);
  }

  /** Altura do piso embaixo do voo, em relação ao corpo, com `along` do caminho andado: por cima da reta, para passar das quinas. */
  private stair(f: Foot, i: GaitInput, floor: number, along: number): number {
    const from = clamp(f.wy - i.y, -0.6, 0.6);
    const a = clamp(along, 0, 1);
    return lerp(from, floor, a + (floor > from ? 0.35 : -0.6) * a * (1 - a));
  }

  /** No voo a sola não entra no piso: com o calcanhar alto quem raspa é a ponta da bota; com a ponta alta, o calcanhar. */
  private clear(f: Foot, i: GaitInput, base: number): void {
    const [s, c] = [Math.sin(f.pitch), Math.cos(f.pitch)];
    const pivot = f.pitch > 0 ? FOOT.ball + TIP * (1 - clamp(f.toe / f.pitch, 0, 1)) : -FOOT.heel;
    f.y = Math.max(f.y, i.y + base + FOOT.ankle * c + pivot * s + 0.012 * Math.sin(Math.PI * f.u));
    // Nem chega à altura da bacia: descendo a escada na corrida, a coxa viraria do avesso.
    f.y = Math.min(f.y, i.y + lerp(0.56, 0.4, i.crouch));
  }

  /** Arrancada: para a frente sai o pé que ficou atrás; de lado, ou depois de frear, sai o que já está daquele lado, e o de fora empurra. */
  private launch(i: GaitInput, duty: number, slant: number, turned: boolean): void {
    const { left, right, wayX, wayZ } = this;
    const flying = left.planted ? (right.planted ? null : right) : left;
    if (flying) {
      // Vinha pousando depois de frear, ou mudou de lado no ar: a passada recomeça de onde cada pé está.
      if (this.still > 0 || turned) for (const f of this.feet) if (!f.planted) this.lift(f, i, 0);
      flying.step = 0;
      this.phase = (flying.u * (1 - duty) + (flying === left ? 0 : 0.5)) % 1;
      return;
    }
    const ahead = (left.x - right.x) * wayX + (left.z - right.z) * wayZ > 0 ? left : right;
    const inner = turned || this.brake > 0.25 || Math.abs(Math.sin(slant)) > 0.75;
    const first = (ahead === left) === inner ? left : right;
    const other = first === left ? right : left;
    this.lift(first, i, 0);
    this.phase = first === left ? 0 : 0.5;
    other.u = clamp((0.5 - (1 - duty)) / duty, 0.05, 0.6);
  }

  /** Parado: os pés ficam onde estão. Longe do lugar de repouso, ou com o tronco torcido demais, um pé de cada vez dá um passo. */
  private settle(i: GaitInput): void {
    const { dt } = i;
    const braked = this.still === 0;
    this.still += dt;
    const flying = this.left.planted ? (this.right.planted ? null : this.right) : this.left;
    // Freou forte: segura um instante com a perna aberta e só depois recolhe o pé.
    const eager = ramp(this.recent, 1.2, 3.6);
    for (const f of this.feet) {
      this.home(f, i);
      if (f.planted) {
        this.stand(f, f.pitch + (H.pitch - f.pitch) * chase(12, dt));
        const off = Math.hypot(H.x - f.fx, H.z - f.fz);
        const turned = Math.abs(wrap(H.yaw - f.fyaw));
        const calm = this.still > 0.1 && eager < 0.12;
        const limit = calm ? (this.still < 1 || i.crouch > 0.5 ? 0.085 : 0.11) : 0.5;
        const other = f === this.left ? this.right : this.left;
        if (other.planted && !flying && (off > limit || f.strained || (calm && turned > 0.62)) && this.worst(f, i)) this.lift(f, i, clamp(0.22 + off * 0.22, 0.24, 0.36));
        continue;
      }
      if (braked) {
        // Freou no meio do passo: o pé pousa adiante, no sentido em que ele vinha, e segura o corpo; devagar, pousa onde está.
        const near = !f.step && (f.u > 0.55 || eager > 0);
        const time = clamp((1 - f.u) * 0.22, 0.05, 0.13);
        this.lift(f, i, near ? time : f.step || 0.2);
        f.brake = near;
        const [s, c] = [Math.sin(i.yaw), Math.cos(i.yaw)];
        this.brace(f, i, i.x + this.shiftL * c + this.shiftF * s, i.z - this.shiftL * s + this.shiftF * c);
        f.bx = lerp(f.x, H.x, eager);
        f.bz = lerp(f.z, H.z, eager);
        f.byaw = f.yaw + wrap(H.yaw - f.yaw) * eager;
      }
      if (f.brake) {
        H.x = f.bx;
        H.z = f.bz;
        H.yaw = f.byaw;
        H.pitch = 0;
      }
      const time = f.step || 0.2;
      f.u += dt / time;
      const floor = this.landing(f, i, H.x, H.z, H.yaw, 0);
      if (f.u >= 1) {
        this.plant(f, H.x, H.z, H.yaw, sole(f.heelAt, f.ballAt));
        this.stand(f, 0.25 * H.pitch);
        continue;
      }
      const [tx, tz] = [H.x - i.x, H.z - i.z];
      const e = ease(f.u);
      const k = chase(lerp(24, 90, f.u), dt);
      const [x, y, z] = [f.x + i.vx * dt, f.y + this.climb, f.z + i.vz * dt];
      const high = Math.max(0, 0.04 + 0.13 * Math.min(0.5, Math.hypot(tx - f.ox, tz - f.oz)) - f.up);
      f.x = x + (i.x + lerp(f.ox, tx, e) - x) * k;
      f.z = z + (i.z + lerp(f.oz, tz, e) - z) * k;
      const base = this.stair(f, i, floor, e);
      f.y = i.y + FOOT.ankle + base + f.oy * (1 - e) + high * Math.sin(Math.PI * f.u);
      this.rein(f, i, x, y, z);
      this.aim(f, H.yaw, e);
      f.pitch = lerp(f.opitch, 0.25 * H.pitch, e) + 0.3 * Math.sin(Math.PI * Math.min(1, f.u * 1.3)) * (1 - f.u);
      f.toe *= 1 - chase(16, dt);
      this.clear(f, i, base);
    }
    // A bacia fica entre os dois pés.
    const mean = (wrap(this.left.yaw - i.yaw) + wrap(this.right.yaw - i.yaw)) / 2;
    const goal = clamp(mean * 0.6 + this.restYaw(i) * 0.55, -1.05, 0.8);
    this.hipYaw += (goal - this.hipYaw) * chase(9, dt);
  }

  /** Dos dois pés fora do lugar, vai primeiro o mais longe. */
  private worst(f: Foot, i: GaitInput): boolean {
    const other = f === this.left ? this.right : this.left;
    const own = Math.hypot(H.x - f.fx, H.z - f.fz) + Math.abs(wrap(H.yaw - f.fyaw)) * 0.2;
    this.home(other, i);
    const his = Math.hypot(H.x - other.fx, H.z - other.fz) + Math.abs(wrap(H.yaw - other.fyaw)) * 0.2;
    this.home(f, i);
    return own >= his;
  }
}

/** Da bola do pé à ponta da bota. */
const TIP = 0.07;
/** O máximo que um pé aponta para longe da bacia, em radianos. */
const MOST_TWIST = 1.2;
const H = { x: 0, z: 0, yaw: 0, pitch: 0 };
/** O passo de agora, igual para os dois pés: sentido, quanto é de costas e de lado, altura e vontade. */
const SWING = { dx: 0, dz: 1, rear: 0, side: 0, height: 1, vigor: 1 };
