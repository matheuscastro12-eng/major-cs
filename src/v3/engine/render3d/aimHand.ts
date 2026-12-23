// A mão no mouse: flick, correção, acompanhamento e controle de spray. Puro: sem three e sem DOM.
import { angleDelta, AngleSpring } from './angles.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * duel: o inimigo está na tela. spot: sabe de onde ele vem. roam: anda ou segura um ângulo.
 * `from` é o erro que pede um movimento do mouse, `pace` quanto ele demora perto de um flick, `track` a mola de quem só acompanha.
 */
const HAND = {
  // Medido nas demos (NAVI x FURIA 2026): giro de 90 graus em ~0,25 s, de 25 graus em ~0,22 s, de 6,6 graus em ~0,16 s.
  roam: { rank: 0, from: 0.1, pace: 1.1, track: 0.08, shake: 0.0036 },
  spot: { rank: 1, from: 0.08, pace: 1.0, track: 0.07, shake: 0.0024 },
  duel: { rank: 2, from: 0.05, pace: 0.8, track: 0.075, shake: 0.0012 },
} as const;
export type AimMode = keyof typeof HAND;

/** Pausa do olho entre o flick e a correção, e a duração dela. */
const DWELL_SECONDS = 0.04;
const CORRECT_SECONDS = 0.09;
/** O flick erra no máximo isto (2 graus), por maior que seja o giro. */
const MISS_LIMIT = 0.035;
/** Velocidade máxima da mão, em rad/s (~1150 graus/s). */
const PEAK_SPEED = 20;
/** Andando ou segurando, a mira de pro fica parada: só troca de alvo se ele saiu mais que isto (8 graus)... */
const HOLD_ANGLE = 0.14;
/** ...ou depois deste tempo, sorteado pela seed entre o mínimo e o máximo. */
const HOLD_SECONDS = [1.2, 1.8] as const;
/**
 * Quanto a mão puxa a mira para baixo em cada bala de um spray de rifle ou SMG (índice = nº do tiro - 1), em rad.
 * Mediana das demos: 0,9 grau no 3º, 3,4 no 5º, 6,6 no 8º, platô de ~8,8 do 12º em diante.
 */
const RECOIL_PULL = [0, 0.0045, 0.016, 0.035, 0.059, 0.083, 0.098, 0.115, 0.127, 0.132, 0.138, 0.149, 0.151, 0.153, 0.155] as const;

/** Número entre 0 e 1 fixo para cada seed e índice. */
const hash = (seed: number, n: number) => Math.abs(Math.sin((seed + 1) * 12.9898 + n * 78.233) * 43758.5453) % 1;

/** Duração de um flick de `error` radianos: dobrar o ângulo custa quase nada, como na mão de verdade (lei de Fitts). */
export function flickSeconds(error: number): number {
  const e = Math.abs(error);
  return Math.max(clamp(0.075 + 0.034 * Math.log2(1 + e / 0.04), 0.09, 0.25), e * 0.105);
}

/** Quanto a bala espera a mira chegar. `error` em radianos. */
export function aimLead(error: number): number {
  const e = Math.abs(error);
  return e < HAND.duel.from ? 0.1 : Math.min(0.46, flickSeconds(e) + (e > 0.2 ? DWELL_SECONDS + CORRECT_SECONDS * 0.6 : 0.02));
}

/** De `e` com velocidade `v` até `r` parado, em `span` segundos: arranca, tem pico no meio e freia. */
function reach(e: number, v: number, r: number, span: number, t: number): number {
  const k = clamp(t / span, 0, 1);
  const d = r - e;
  // Embalo que já existia entra no movimento, sem jogar a mira para longe.
  const b = clamp(v * span, -1.6 * Math.abs(d), 1.6 * Math.abs(d));
  return e + b * k + (10 * d - 6 * b) * k ** 3 + (8 * b - 15 * d) * k ** 4 + (6 * d - 3 * b) * k ** 5;
}

interface Move { e: [number, number]; v: [number, number]; r: [number, number]; span: number; t: number; stage: 'flick' | 'dwell' | 'correct' }

export class AimHand {
  readonly yaw = new AngleSpring();
  readonly pitch = new AngleSpring();
  private readonly seed: number;
  private move: Move | null = null;
  private mode: AimMode = 'roam';
  private last: [number, number] = [0, 0];
  private flicks = 0;
  private time = 0;
  private sprayed = 0;
  private quiet = 9;
  /** A arma do spray é rifle ou SMG: a mão segue a tabela de contra-recuo. */
  private rifle = false;
  /** Alvo que a mira segura no modo roam, desde quando e quantas trocas já fez. */
  private held: [number, number] | null = null;
  private heldAt = 0;
  private swaps = 0;
  private readonly pull = { yaw: new AngleSpring(), pitch: new AngleSpring() };

  constructor(seed: number) {
    this.seed = seed;
  }

  /** Está no meio de um flick. */
  get flicking(): boolean { return this.move?.stage === 'flick'; }

  snap(yaw: number, pitch: number): void {
    this.yaw.snap(yaw);
    this.pitch.snap(pitch);
    this.last = [yaw, pitch];
    this.move = null;
    this.held = null;
    this.sprayed = 0;
    this.pull.yaw.snap(0);
    this.pull.pitch.snap(0);
  }

  /** Uma bala saiu: a partir da segunda a mão puxa a mira para baixo e segue o desenho do spray. `rifle` vale para rifle e SMG. */
  fired(rifle = false): void {
    this.rifle = rifle;
    this.sprayed = this.quiet > 0.35 ? 1 : this.sprayed + 1;
    this.quiet = 0;
  }

  step(yaw: number, pitch: number, mode: AimMode, dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    this.quiet += dt;
    [yaw, pitch] = this.hold(yaw, pitch, mode);
    const [ty, tp] = this.wanted(yaw, pitch, mode, dt);
    const moved = [angleDelta(this.last[0], ty), tp - this.last[1]];
    // O alvo andou: a mão vai junto. O alvo mudou de lugar: é outro movimento.
    const jumped = Math.hypot(moved[0], moved[1]) > 3.5 * dt + 0.02;
    this.last = [ty, tp];
    const hand = HAND[mode];
    const before = [this.yaw.value, this.pitch.value];
    if (jumped || hand.rank > HAND[this.mode].rank) this.move = null;
    this.mode = mode;

    const error: [number, number] = [-angleDelta(before[0], ty), before[1] - tp];
    if (!this.move && Math.hypot(...error) > hand.from) this.begin(error, moved, jumped, mode, dt);
    const { move } = this;
    if (move) {
      move.t += dt;
      this.yaw.value = ty + reach(move.e[0], move.v[0], move.r[0], move.span, move.t);
      this.pitch.value = tp + reach(move.e[1], move.v[1], move.r[1], move.span, move.t);
      // Volta sempre pelo lado curto, perto do valor anterior. Nem com embalo a mão passa do teto de velocidade.
      this.yaw.value = before[0] + clamp(angleDelta(before[0], this.yaw.value), -PEAK_SPEED * dt, PEAK_SPEED * dt);
      this.yaw.velocity = angleDelta(before[0], this.yaw.value) / dt;
      this.pitch.velocity = (this.pitch.value - before[1]) / dt;
      if (move.t >= move.span) this.advance(move);
      return;
    }
    this.yaw.step(ty, hand.track, dt);
    this.pitch.step(tp, hand.track * 1.15, dt);
  }

  private begin(error: [number, number], moved: number[], jumped: boolean, mode: AimMode, dt: number): void {
    const size = Math.hypot(...error);
    const luck = hash(this.seed, this.flicks++);
    // Flick curto costuma passar; giro longo costuma faltar.
    const miss = mode === 'duel' ? clamp(size * (0.03 + 0.05 * luck), 0, MISS_LIMIT) / size * (size < 0.5 === luck > 0.25 ? -1 : 1) : 0;
    const drift = jumped ? [0, 0] : [moved[0] / dt, moved[1] / dt];
    this.move = {
      e: error, v: [this.yaw.velocity - drift[0], this.pitch.velocity - drift[1]],
      // O erro vertical é menor: o movimento sai em arco, e não numa reta.
      r: [error[0] * miss, error[1] * miss * 0.4 + (mode === 'duel' ? (luck - 0.5) * 0.008 : 0)],
      // O pico de um movimento de jerk mínimo é 1,875 vezes a média: o teto segura o giro de 180 graus abaixo de 20 graus por quadro.
      span: Math.max(flickSeconds(size) * HAND[mode].pace, (size * 1.875) / PEAK_SPEED), t: 0, stage: 'flick',
    };
  }

  private advance(move: Move): void {
    if (move.stage === 'correct' || Math.hypot(...move.r) < 0.004) {
      this.move = null;
      return;
    }
    this.move = move.stage === 'flick'
      ? { e: move.r, v: [0, 0], r: move.r, span: DWELL_SECONDS, t: 0, stage: 'dwell' }
      : { e: move.r, v: [0, 0], r: [0, 0], span: CORRECT_SECONDS, t: 0, stage: 'correct' };
  }

  /** Fora de duelo a mira não persegue cada passo do caminho: segura o alvo até ele sair do lugar ou o tempo de olhar acabar. */
  private hold(yaw: number, pitch: number, mode: AimMode): [number, number] {
    if (mode !== 'roam') {
      this.held = null;
      return [yaw, pitch];
    }
    const { held } = this;
    const window = HOLD_SECONDS[0] + (HOLD_SECONDS[1] - HOLD_SECONDS[0]) * hash(this.seed + 31, this.swaps);
    if (!held || Math.hypot(angleDelta(held[0], yaw), pitch - held[1]) > HOLD_ANGLE || this.time - this.heldAt > window) {
      this.held = [yaw, pitch];
      this.heldAt = this.time;
      this.swaps++;
      return [yaw, pitch];
    }
    return held;
  }

  /** Para onde a mão quer ir: o alvo, o tremor de quem segura o mouse e o contra-spray. */
  private wanted(yaw: number, pitch: number, mode: AimMode, dt: number): [number, number] {
    const spraying = this.quiet < 0.25 ? this.sprayed : 0;
    // Rifle e SMG: a mão mira duas balas à frente da tabela, porque a mola e a mira chegam um pouco atrasadas.
    const down = this.rifle && spraying ? -RECOIL_PULL[Math.min(spraying + 1, RECOIL_PULL.length - 1)] : -0.0075 * clamp(spraying - 2, 0, 6);
    const across = spraying > 4 ? 0.013 * Math.sin((spraying - 4) * 0.85 + this.seed) : 0;
    this.pull.pitch.step(down, spraying ? (this.rifle ? 0.06 : 0.12) : 0.32, dt);
    this.pull.yaw.step(across, spraying ? 0.14 : 0.32, dt);
    const { shake } = HAND[mode];
    const t = this.time;
    const s = this.seed * 1.7;
    return [
      yaw + this.pull.yaw.value + shake * (Math.sin(t * 2.3 + s) * 0.6 + Math.sin(t * 5.1 + s * 2) * 0.28 + Math.sin(t * 0.9 + s) * 0.7),
      pitch + this.pull.pitch.value + shake * 0.6 * (Math.sin(t * 1.9 + s * 3) * 0.7 + Math.sin(t * 4.3 + s) * 0.3),
    ];
  }
}
