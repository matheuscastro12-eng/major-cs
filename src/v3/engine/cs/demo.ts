// O registro do round, como uma demo do CS: trinta quadros por segundo de cada jogador e tudo que aconteceu, com hora exata.
// A cena só lê isto. O registro só cresce, e várias cópias da partida o dividem: cada uma guarda até onde ele é dela.
import type { Side, UtilityId, WeaponId } from '../../types.ts';
import type { Hand } from './state.ts';

/** Números por jogador em cada quadro. */
export const FRAME = 10;
export const F_X = 0, F_Y = 1, F_Z = 2, F_VX = 3, F_VZ = 4, F_YAW = 5, F_PITCH = 6, F_LOW = 7, F_FLAGS = 8, F_HP = 9;
/** Bits de F_FLAGS. A mão vai nos bits de cima. */
export const ON_AIR = 1, SCOPED = 2, RELOADING = 4, BLIND = 8, ON_BOMB = 16, HAS_C4 = 32;
/** SPOTTED: alguém vivo do outro lado o tem à vista neste quadro. HIDDEN: quem assiste não sabe onde ele está; só no registro que chega pela rede (ut/tape.ts). */
export const SPOTTED = 64, HIDDEN = 128;
export const HAND_SHIFT = 8;
export const HANDS: Hand[] = ['gun', 'knife', 'c4', 'smoke', 'flash', 'molotov', 'he'];

export type DemoEvent =
  /** Tiro: do olho, na direção, por `d` metros. `to` é quem levou e em que parte, ou -1 com a parede e a normal dela. `damage` 0 num corpo é o companheiro que segurou a bala; `plate`, o colete ou o capacete na frente. */
  | { k: 'shot'; t: number; by: number; gun: WeaponId; x: number; y: number; z: number; dx: number; dy: number; dz: number; d: number; to: number; part: number; damage: number; plate: boolean; nx: number; ny: number; nz: number }
  /** (dx, dz) é o sentido da bala ou do estilhaço; fogo não tem. */
  | { k: 'hurt'; t: number; by: number; to: number; damage: number; part: number; dx: number; dz: number }
  | { k: 'kill'; t: number; by: number; to: number; gun: WeaponId; headshot: boolean; dx: number; dz: number }
  | { k: 'throw'; t: number; by: number; id: number; kind: UtilityId; x: number; y: number; z: number }
  /** Trecho do voo: a granada sai deste ponto com esta velocidade. */
  | { k: 'arc'; t: number; id: number; kind: UtilityId; x: number; y: number; z: number; vx: number; vy: number; vz: number }
  | { k: 'pop'; t: number; id: number; kind: UtilityId; x: number; y: number; z: number; ends: number }
  | { k: 'reload' | 'draw' | 'scope'; t: number; by: number }
  | { k: 'jump'; t: number; by: number }
  | { k: 'drop' | 'pickup' | 'plant' | 'planted' | 'defuse' | 'defused' | 'explode'; t: number; by: number; x: number; y: number; z: number };

export class DemoLog {
  readonly players: number;
  readonly sides: readonly Side[];
  /** Arma de cada um neste round. */
  readonly guns: readonly WeaponId[];
  /** Tempo de cada quadro. */
  times: Float32Array;
  data: Float32Array;
  readonly events: DemoEvent[] = [];
  frames = 0;

  constructor(sides: readonly Side[], guns: readonly WeaponId[], seconds = 60) {
    this.players = sides.length;
    this.sides = sides;
    this.guns = guns;
    this.times = new Float32Array(seconds * 30);
    this.data = new Float32Array(seconds * 30 * sides.length * FRAME);
  }

  /** Reserva o quadro `at` e devolve onde escrever. */
  frame(at: number, t: number): number {
    if (at >= this.times.length) {
      const [times, data] = [new Float32Array(this.times.length * 2), new Float32Array(this.data.length * 2)];
      times.set(this.times);
      data.set(this.data);
      this.times = times;
      this.data = data;
    }
    this.times[at] = t;
    this.frames = at + 1;
    return at * this.players * FRAME;
  }

  /** Não entra em save nem em mensagem de rede: é grande e se refaz jogando. */
  toJSON(): null { return null; }

  /** O mesmo registro até certo ponto, para um futuro diferente. */
  fork(frames: number, events: number): DemoLog {
    const copy = new DemoLog(this.sides, this.guns, 1);
    copy.times = this.times.slice();
    copy.data = this.data.slice();
    copy.frames = frames;
    copy.events.push(...this.events.slice(0, events));
    return copy;
  }
}
