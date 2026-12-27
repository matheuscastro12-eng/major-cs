// O manejo da arma em 3ª pessoa, lido dos mesmos quadros-chave da 1ª: quem assiste e quem joga veem o mesmo gesto no mesmo instante.
import { CYCLE, DRAW, RELOAD, sample } from '../arsenal/motion.ts';
import type { Clip, Keys, Path, Spot } from '../arsenal/motion.ts';
import type { ReloadKind } from '../arsenal/specs.ts';
import { ease, ramp } from './gait.ts';

/** Trecho do caminho de uma mão: de `from` para `to`, com `u` de 0 a 1. */
export interface Way { from: Spot; to: Spot; u: number }

const track = (keys: Keys | undefined, t: number, out: number[]): number => (keys ? sample(keys, t, out)[0] : 0);

function follow(path: Path | undefined, t: number, way: Way): void {
  way.from = way.to = 'hold';
  way.u = 0;
  if (!path) return;
  let n = 0;
  while (n < path.length - 1 && t >= path[n + 1][0]) n++;
  way.from = way.to = path[n][1];
  if (n === path.length - 1) return;
  way.to = path[n + 1][1];
  way.u = way.from === way.to ? 0 : ease((t - path[n][0]) / (path[n + 1][0] - path[n][0]));
}

export class Drill {
  /** Arma inteira: x, y e z em centímetros, e giros em graus (cano para cima, para a esquerda, deitada). */
  readonly gun = [0, 0, 0, 0, 0, 0];
  /** Carregador na mão: x, y e z em centímetros e o tombo dele em graus. */
  readonly mag = [0, 0, 0, 0];
  readonly left: Way = { from: 'hold', to: 'hold', u: 0 };
  readonly right: Way = { from: 'hold', to: 'hold', u: 0 };
  /** Ferrolho em metros para trás, e a alavanca levantada de 0 a 1. */
  slide = 0;
  lift = 0;
  /** Até onde a mão esquerda puxou: ela solta lá atrás, e o ferrolho volta sozinho. */
  pulled = 0;
  /** Tempo dentro do gesto, de 0 a 1. */
  t = 0;
  /** Segundos desde que o carregador vazio caiu sozinho; negativo fora disso. */
  falling = -1;
  /** 0 a 1 enquanto recarrega: o corpo se dobra sobre a arma e volta. */
  busy = 0;
  private clip: Clip | null = null;
  private seconds = 1;
  /** Quando o carregador solta e quando a mão já tem o novo. Só onde ele cai sozinho. */
  private drop = 9;
  private fetch = 9;
  private readonly one = [0];

  get on(): boolean { return this.clip !== null; }

  reload(kind: ReloadKind, seconds: number): void { this.play(RELOAD[kind], seconds); }
  cycle(seconds: number): void { this.play(CYCLE, seconds); }
  /** Só puxa a alavanca no saque quem tem alavanca para a mão esquerda. */
  draw(kind: ReloadKind, seconds: number): void { if (DRAW[kind].left) this.play(DRAW[kind], seconds); }

  private play(clip: Clip, seconds: number): void {
    this.clip = clip;
    this.seconds = seconds;
    this.t = this.pulled = 0;
    const loose = clip.mag && clip.left?.some(([, spot]) => spot === 'away');
    this.drop = loose ? clip.mag![1][0] : 9;
    this.fetch = loose ? clip.left!.find(([, spot]) => spot === 'mag')![0] : 9;
    this.read();
  }

  stop(): void {
    this.clip = null;
    this.gun.fill(0);
    this.mag.fill(0);
    this.slide = this.lift = this.busy = 0;
    this.falling = -1;
    this.left.from = this.left.to = this.right.from = this.right.to = 'hold';
  }

  /** Anda o gesto e devolve a força do tranco que caiu neste quadro (encaixe, ferrolho batendo). */
  step(dt: number): number {
    const { clip } = this;
    if (!clip) return 0;
    const before = this.t;
    this.t += dt / this.seconds;
    let jolt = 0;
    for (const [at, force] of clip.jolts ?? []) if (before < at && this.t >= at) jolt += force;
    if (this.t >= 1) this.stop();
    else this.read();
    return jolt;
  }

  private read(): void {
    const { t, one } = this;
    const clip = this.clip!;
    sample(clip.gun, t, this.gun);
    // No saque quem traz a arma do quadril é o braço: do gesto fica só a puxada da alavanca.
    if (!clip.mag && clip !== CYCLE) { const k = ramp(t, 0.22, 0.4); for (let n = 0; n < 6; n++) this.gun[n] *= k; }
    if (clip.mag) sample(clip.mag, t, this.mag);
    this.slide = track(clip.slide, t, one) / 100;
    this.pulled = Math.max(this.pulled, this.slide);
    this.lift = track(clip.lift, t, one) / 62;
    this.busy = clip.mag ? ramp(t, 0, 0.16) * (1 - ramp(t, 0.84, 1)) : 0;
    this.falling = t >= this.drop && t < this.fetch ? (t - this.drop) * this.seconds : -1;
    follow(clip.left, t, this.left);
    follow(clip.right, t, this.right);
  }
}
