// O round que viaja pela rede no PvP: dez quadros por segundo de jogo de quem o jogador pode ver, e cada lance com a hora dele.
// O servidor escreve (tapeWriter.ts); aqui o cliente refaz o registro de trinta quadros que a cena já sabe tocar (cs/playback.ts).
import type { Side, WeaponId } from '../../types.ts';
import { DemoLog, F_FLAGS, F_HP, F_LOW, F_PITCH, F_VX, F_VZ, F_X, F_Y, F_YAW, F_Z, FRAME, HIDDEN, ON_AIR } from '../cs/demo.ts';
import { GRAVITY } from '../cs/body.ts';
import type { DemoEvent } from '../cs/demo.ts';

/** Passos da engine entre dois quadros enviados. Com o giro junto, refazer os do meio erra 2 cm e meio grau na hora do tiro (p99). */
export const SAMPLE_TICKS = 3;
/** Quadros enviados por segundo de jogo. */
export const SAMPLE_RATE = 30 / SAMPLE_TICKS;
export const PLAYERS = 10;

/**
 * Um jogador num quadro: x, y, z em centímetros; vx, vz em 5 cm/s; yaw em 65536 avos de volta; giro em milésimos de radiano
 * por segundo; altura da mira em décimos de milésimo de radiano; agachado de 0 a 255; bits do registro e vida.
 */
export const RECORD_BYTES = 17;
/** Antes dos jogadores, em cada quadro: quem está nele e quem mudou desde o anterior, um bit por jogador. */
export const HEAD_BYTES = 4;
/** Bits do registro que viajam: os seis do corpo e os três da mão. */
export const BODY_BITS = 0b111111;

export interface TapePacket {
  /** Registro novo (round, volta de uma queda, rede que engasgou): unidades da cena por metro. Sem ele, continua o que já chegou. */
  from?: number;
  round: number;
  /** Número do primeiro quadro, em décimos de segundo do round. */
  at: number;
  /** Os quadros, em base64. */
  data: string;
  events?: TapeEvent[];
}

/** O que cada lance leva, na ordem. Os que a cena não usa não viajam. */
const SHAPES = {
  shot: ['by', 'gun', 'x', 'y', 'z', 'dx', 'dy', 'dz', 'd', 'to', 'part', 'damage', 'plate', 'nx', 'ny', 'nz'],
  hurt: ['by', 'to', 'damage', 'part', 'dx', 'dz'],
  kill: ['by', 'to', 'gun', 'headshot', 'dx', 'dz'],
  throw: ['by', 'id', 'kind', 'x', 'y', 'z'],
  arc: ['id', 'kind', 'x', 'y', 'z', 'vx', 'vy', 'vz'],
  pop: ['id', 'kind', 'x', 'y', 'z', 'ends'],
  reload: ['by'],
  drop: ['by', 'x', 'y', 'z'],
  pickup: ['by', 'x', 'y', 'z'],
  planted: ['by', 'x', 'y', 'z'],
  defused: ['by', 'x', 'y', 'z'],
  explode: ['by', 'x', 'y', 'z'],
} as const satisfies Partial<Record<DemoEvent['k'], readonly string[]>>;
export type TapeKind = keyof typeof SHAPES;
/** Um lance dos que viajam. */
export type Lance = DemoEvent extends infer E ? E extends { k: infer K } ? [K & TapeKind] extends [never] ? never : E & { k: K & TapeKind } : never : never;
export type TapeEvent = [kind: TapeKind, t: number, ...values: (string | number | boolean)[]];

export const travels = (e: DemoEvent): e is Lance => e.k in SHAPES;

const short = (v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 + 0 : v) as string | number | boolean;

export function packEvent(e: Lance): TapeEvent {
  const values = e as unknown as Record<string, unknown>;
  return [e.k, short(e.t) as number, ...SHAPES[e.k].map((key) => short(values[key]))];
}

export function unpackEvent([k, t, ...values]: TapeEvent): DemoEvent {
  return Object.assign({ k, t }, Object.fromEntries(SHAPES[k].map((key, i) => [key, values[i]]))) as unknown as DemoEvent;
}

export function toText(bytes: Uint8Array): string {
  let text = '';
  // Em pedaços: argumento demais numa chamada só estoura a pilha.
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
export const toBytes = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const TURN = 2 * Math.PI;
export const wrap = (a: number): number => (a > Math.PI ? a - TURN : a < -Math.PI ? a + TURN : a);
/** Metros entre dois quadros enviados que nenhum corpo anda: apareceu em outro lugar. */
const TELEPORT_M = 1.6;
/** Quem some atrás da quina ainda dá estes passos, cada vez menores: o corpo entra na parede em vez de piscar. */
const COAST = [0.9, 0.6, 0.3];

/** Um jogador como veio no último quadro. */
interface Pose { x: number; y: number; z: number; vx: number; vz: number; yaw: number; spin: number; pitch: number; low: number; flags: number; hp: number }
const NOWHERE: Pose = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, spin: 0, pitch: 0, low: 0, flags: 0, hp: 100 };

function readPose(view: DataView, o: number): Pose {
  const state = view.getUint16(o + 15, true);
  return {
    x: view.getInt16(o, true) / 100, y: view.getInt16(o + 2, true) / 100, z: view.getInt16(o + 4, true) / 100,
    vx: view.getInt8(o + 6) / 20, vz: view.getInt8(o + 7) / 20,
    yaw: wrap((view.getUint16(o + 8, true) / 65536) * TURN), spin: view.getInt16(o + 10, true) / 1000, pitch: view.getInt16(o + 12, true) / 10000,
    low: view.getUint8(o + 14) / 255,
    // Os bits do corpo ficam onde estavam e a mão volta para os de cima (HAND_SHIFT).
    flags: (state & BODY_BITS) | (((state >> 6) & 7) << 8), hp: state >> 9,
  };
}

/** Refaz no cliente o registro do round. Um por partida. */
export class TapeReader {
  /** O round que está chegando, na mesma forma do que a engine grava. null antes do primeiro. */
  log: DemoLog | null = null;
  /** Unidades da cena por metro. */
  metre = 1;
  round = -1;
  /** Número do último quadro que chegou. */
  private last = -1;
  private readonly poses: Pose[] = Array.from({ length: PLAYERS }, () => NOWHERE);
  /** Quadros desde que cada um foi visto. */
  private readonly unseen = new Uint16Array(PLAYERS).fill(9999);

  /** Instante do último quadro que chegou, em segundos do round. */
  get t(): number { return this.last / SAMPLE_RATE; }

  /** false quando o pacote não emenda no que já chegou: falta pedir tudo de novo. */
  read(packet: TapePacket, sides: readonly Side[], guns: readonly WeaponId[]): boolean {
    if (packet.from) {
      this.log = new DemoLog(sides, guns);
      this.metre = packet.from;
      this.round = packet.round;
      this.last = -1;
      this.unseen.fill(9999);
    } else if (!this.log || packet.round !== this.round || packet.at !== this.last + 1) return false;
    const bytes = toBytes(packet.data);
    const view = new DataView(bytes.buffer);
    let o = 0;
    for (let n = packet.at; o < bytes.length; n++) {
      const [here, moved] = [view.getUint16(o, true), view.getUint16(o + 2, true)];
      o += HEAD_BYTES;
      const next = this.poses.map((old, i) => {
        if (!((moved >> i) & 1)) return old;
        o += RECORD_BYTES;
        return readPose(view, o - RECORD_BYTES);
      });
      this.step(n, here, next);
    }
    for (const e of packet.events ?? []) this.log.events.push(unpackEvent(e));
    return true;
  }

  /** Escreve os quadros entre o último e este. */
  private step(n: number, here: number, next: Pose[]): void {
    const log = this.log!;
    const fresh = this.last < 0;
    this.last = n;
    const span = 1 / SAMPLE_RATE;
    for (let k = fresh ? SAMPLE_TICKS : 1; k <= SAMPLE_TICKS; k++) {
      const at = log.frame(log.frames, n * span - (SAMPLE_TICKS - k) / 30);
      for (let i = 0; i < PLAYERS; i++) {
        const seen = ((here >> i) & 1) === 1;
        const [a, b] = [this.poses[i], next[i]];
        // Quem acabou de aparecer só existe a partir do quadro em que apareceu.
        const known = seen ? this.unseen[i] === 0 || k === SAMPLE_TICKS : this.unseen[i] < COAST.length;
        const p = !known ? { ...a, vx: 0, vz: 0, flags: HIDDEN } : !seen ? this.coast(a, this.unseen[i], k) : k === SAMPLE_TICKS ? b : between(a, b, k, span);
        write(log.data, at + i * FRAME, p);
      }
    }
    for (let i = 0; i < PLAYERS; i++) {
      if ((here >> i) & 1) [this.poses[i], this.unseen[i]] = [next[i], 0];
      else {
        if (this.unseen[i] < COAST.length) this.poses[i] = this.coast(this.poses[i], this.unseen[i], SAMPLE_TICKS);
        this.unseen[i]++;
      }
    }
  }

  private coast(p: Pose, since: number, k: number): Pose {
    const s = (COAST[since] * k) / 30;
    return { ...p, x: p.x + p.vx * s, z: p.z + p.vz * s, spin: 0 };
  }

  /** Onde `i` está no instante `t`, nas unidades da cena, ou null se o jogador não sabe. */
  place(i: number, t: number): { x: number; y: number; z: number } | null {
    const { log, metre } = this;
    if (!log?.frames) return null;
    const n = Math.max(0, Math.min(log.frames - 1, Math.round((t - log.times[0]) * 30)));
    const at = (n * PLAYERS + i) * FRAME;
    if (log.data[at + F_FLAGS] & HIDDEN) return null;
    return { x: log.data[at + F_X] * metre, y: log.data[at + F_Y] * metre, z: log.data[at + F_Z] * metre };
  }
}

/**
 * Um eixo do corpo no passo `k` entre dois quadros enviados. A engine anda cada passo com a velocidade que acabou de achar, então o
 * último do meio é exato: o quadro que chegou, menos o passo que o trouxe. Os de antes dividem o que falta andar, freando ou
 * arrancando por igual. Se a conta pede uma velocidade que ele não tinha em nenhuma das pontas, uma parede o segurou
 * ou ele trocou de lado no meio: vai pela curva que passa pelos dois.
 */
const HELD = 0.6;
function stride(p: number, vp: number, q: number, vq: number, k: number): number {
  const early = SAMPLE_TICKS - 1, rest = q - vq / 30 - p;
  const mean = rest / early;
  if (mean * 30 < Math.min(vp, vq) - HELD || mean * 30 > Math.max(vp, vq) + HELD) {
    const s = k / SAMPLE_TICKS, flow = (s * (1 - s)) / SAMPLE_RATE;
    return p + (q - p) * s * s * (3 - 2 * s) + vp * flow * (1 - s) - vq * flow * s;
  }
  const slope = (vq - vp) / SAMPLE_TICKS / 30;
  return p + k * mean + (slope * k * (k - early)) / 2;
}

/** O corpo no passo `k` entre dois quadros enviados. O giro passa pelos dois com a velocidade que tinha em cada um. */
function between(a: Pose, b: Pose, k: number, span: number): Pose {
  if (Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > TELEPORT_M) return a;
  const s = k / SAMPLE_TICKS, [s2, s3] = [s * s, s * s * s];
  const [h10, h01, h11] = [(s3 - 2 * s2 + s) * span, 3 * s2 - 2 * s3, (s3 - s2) * span];
  const mix = (p: number, q: number) => p + (q - p) * s;
  // No ar o corpo faz o arco do pulo, e não a reta entre os dois quadros.
  const arc = a.flags & b.flags & ON_AIR ? (GRAVITY * s * (1 - s) * span * span) / 2 : 0;
  return {
    x: stride(a.x, a.vx, b.x, b.vx, k), y: mix(a.y, b.y) + arc, z: stride(a.z, a.vz, b.z, b.vz, k),
    vx: mix(a.vx, b.vx), vz: mix(a.vz, b.vz),
    yaw: wrap(a.yaw + h10 * a.spin + h01 * wrap(b.yaw - a.yaw) + h11 * b.spin), spin: 0,
    pitch: mix(a.pitch, b.pitch), low: mix(a.low, b.low), flags: a.flags, hp: a.hp,
  };
}

function write(data: Float32Array, at: number, p: Pose): void {
  data[at + F_X] = p.x;
  data[at + F_Y] = p.y;
  data[at + F_Z] = p.z;
  data[at + F_VX] = p.vx;
  data[at + F_VZ] = p.vz;
  data[at + F_YAW] = p.yaw;
  data[at + F_PITCH] = p.pitch;
  data[at + F_LOW] = p.low;
  data[at + F_FLAGS] = p.flags;
  data[at + F_HP] = p.hp;
}
