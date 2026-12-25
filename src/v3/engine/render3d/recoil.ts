// O coice que se vê, no boneco e na arma da mão: a primeira bala bate, as seguintes sobem e fogem para o lado no desenho da arma,
// e tudo volta quando o dedo solta. É só desenho: para onde a bala vai quem decide é a engine (cs/guns.ts).
import { climbAt, GUNS } from '../cs/guns.ts';
import type { WeaponModelId } from './arsenal/specs.ts';
import { chase, lerp, Spring } from './soldier/gait.ts';

/** Quanto a mão da engine segura do coice, e a mola dela no duelo: os mesmos números de `HANDS_85` (cs/combat.ts). */
export const HAND = { pull: 0.945, snap: 21 };
/** Sem atirar por este tempo a rajada acabou, e a mira da engine volta para o alvo. A pistola demora um pouco mais. */
const REST_SECONDS = 0.28;
const PISTOL_REST = 0.1;
/** Quanto o cano sobe acima da linha da bala e foge para o lado numa rajada inteira da AK, em radianos. */
const RISE = 0.062;
const DRIFT = 0.058;
/** Depois deste tanto de ciclos sem outra bala, o dedo soltou. */
const LET_GO = 1.35;

/** Desenho da rajada: [bala, lado], com 1 na ponta esquerda e -1 na direita. A AK sobe reta, foge para a direita e volta longe para a esquerda. */
const PATHS: Partial<Record<WeaponModelId, readonly (readonly [number, number])[]>> = {
  'AK-47': [[1, 0], [3, -0.08], [7, 0.36], [10, -0.6], [14, -1], [17, -0.1], [19, 0.7], [25, 0.5], [29, -0.9]],
  M4A4: [[1, 0], [3, 0.1], [6, -0.2], [9, 0.45], [12, -0.2], [15, -0.8], [19, -1], [23, 0], [29, 0.3]],
  'M4A1-S': [[1, 0], [3, 0.1], [6, -0.2], [9, 0.42], [12, -0.3], [15, -0.8], [19, -1]],
  Galil: [[1, 0], [4, 0.28], [8, 0.5], [11, -0.24], [15, -1], [18, -0.6], [21, 0.4], [24, 0.9], [30, 0.3]],
  FAMAS: [[1, 0], [4, -0.2], [7, 0.4], [11, -0.7], [14, 0.1], [18, 0.95], [22, 0]],
  MP9: [[1, 0], [4, 0.24], [8, -0.5], [13, 0.6], [20, -0.75], [28, 0.5]],
};

/** Lado em que a rajada está na bala `n`. */
export function spraySide(id: WeaponModelId, n: number): number {
  const path = PATHS[id];
  if (!path) return 0;
  let i = 1;
  while (i < path.length - 1 && n > path[i][0]) i++;
  const [a, b] = [path[i - 1], path[i]];
  return lerp(a[1], b[1], Math.min(1, Math.max(0, (n - a[0]) / (b[0] - a[0]))));
}

/** Número entre 0 e 1, fixo para cada tiro: o replay repete o mesmo coice. Com passo irracional, dois seguidos ficam sempre longe um do outro. */
const luck = (n: number, stride: number): number => (n * stride) % 1;
const [SIDEWAYS, FORCE] = [0.6180339887, 0.4142135624];

export class Recoil {
  /** Balas desta rajada. */
  shots = 0;
  /** Segundos desde a última. */
  since = 9;
  /** 0 a 1: o corpo se firmou contra a arma. Entra na rajada e sai devagar. */
  brace = 0;
  /** Para que lado a bala de agora joga o cano, de -1 a 1. */
  jab = 0;
  private id: WeaponModelId | null = null;
  private total = 0;
  private readonly hand = new Spring(HAND.snap, 1);
  private readonly up = new Spring(15, 0.6);
  private readonly aside = new Spring(13, 0.66);

  /** A engine baixa a mira para segurar a rajada e a bala sai acima dela. Somado à mira, isto devolve o cano à linha da bala. */
  get lift(): number { return this.hand.x; }
  /** O cano acima dessa linha, e fugindo para o lado (positivo é a esquerda de quem atira), em radianos. */
  get rise(): number { return this.up.x; }
  get drift(): number { return this.aside.x; }
  /** O dedo ainda está no gatilho. */
  get firing(): boolean { return this.shots > 0 && this.since < this.cycle * LET_GO; }

  private get gun() { return this.id && this.id in GUNS ? GUNS[this.id as keyof typeof GUNS] : null; }
  private get cycle(): number { return this.gun?.cycle ?? 0.1; }

  /** Trocou de arma: a rajada da outra não conta para esta. */
  load(id: WeaponModelId | null): void {
    if (id === this.id) return;
    this.id = id;
    this.shots = 0;
  }

  /** Uma bala saiu. Devolve a força dela: a primeira bate mais, e duas seguidas nunca batem igual. */
  fire(): number {
    const { gun } = this;
    this.shots++;
    this.since = 0;
    const n = this.total++;
    if (!gun) return 1;
    const side = this.id ? spraySide(this.id, this.shots + 1) - spraySide(this.id, this.shots) : 0;
    this.jab = Math.max(-1, Math.min(1, side * 2.4 + (luck(n, SIDEWAYS) - 0.5) * 1.3));
    if (gun.kind === 'sniper') return 1;
    if (this.shots === 1) return 1.3;
    return 0.78 + 0.34 * luck(n, FORCE);
  }

  step(dt: number): void {
    const { gun, shots } = this;
    this.since += dt;
    if (shots && this.since > REST_SECONDS + (gun?.kind === 'pistol' ? PISTOL_REST : 0)) this.shots = 0;
    this.hand.step(dt, gun ? HAND.pull * climbAt(gun, this.shots) : 0);
    const held = this.firing && gun ? gun.climb : 0;
    // Metade da subida já está lá na terceira bala: quase toda rajada de verdade é curta.
    this.up.step(dt, held * RISE * (1 - Math.exp((1 - shots) / 2.4)));
    this.aside.step(dt, held && this.id ? held * DRIFT * spraySide(this.id, shots) : 0);
    const firm = this.since < 0.32 && shots ? 1 - Math.exp(-shots / 2.6) : 0;
    this.brace += (firm - this.brace) * chase(firm > this.brace ? 12 : 4.5, dt);
  }

  reset(): void {
    this.shots = this.brace = this.jab = 0;
    this.since = 9;
    for (const s of [this.hand, this.up, this.aside]) s.reset();
  }
}
