// O chão em volta de um ponto: por onde o fogo escorre e até onde a mancha chega. Uma grade quadrada guarda, em cada casa,
// a altura do piso e quantos metros se anda até ela sem atravessar parede. Puro, em metros.
import type { WallTest } from './roomFill.ts';

/** Casas por lado. */
export const PATCH_SIDE = 32;
/** Alturas guardadas, em relação ao ponto de partida: do fundo ao topo. */
export const PATCH_RANGE: readonly [number, number] = [-1.4, 1.4];
/** Quanto se anda, em alcances: passou disto, não chega. */
export const PATCH_FAR = 1.5;
/** Degrau que o fogo sobe e quanto ele escorre para baixo de uma casa para a outra. */
const STEP_UP = 0.5;
const STEP_DOWN = 1.2;
/** Subir custa mais que andar. */
const CLIMB = 1.4;
/** Altura em que a parede é procurada: acima do rodapé e do entulho. */
const SHIN = 0.28;

/** O piso mais alto na vertical do ponto, entre `lo` e `hi`, ou null. */
export type FloorTest = (x: number, z: number, lo: number, hi: number) => number | null;

export class FloorPatch {
  /** Meio lado da grade. */
  readonly half: number;
  /** Altura do piso relativa ao ponto e caminho andado; `Infinity` onde não se chega. */
  readonly height = new Float32Array(PATCH_SIDE * PATCH_SIDE);
  readonly way = new Float32Array(PATCH_SIDE * PATCH_SIDE).fill(Infinity);
  /** Quatro bytes por casa para a textura: altura, caminho, 0, chega ou não. */
  readonly bytes = new Uint8Array(PATCH_SIDE * PATCH_SIDE * 4);
  done = false;
  /** Piso mais baixo e mais alto que se alcança, relativos ao ponto. */
  low = 0;
  high = 0;
  private readonly floor: FloorTest;
  private readonly wall: WallTest;
  private readonly at: { x: number; y: number; z: number };
  private readonly reach: number;
  private readonly closed = new Uint8Array(PATCH_SIDE * PATCH_SIDE);
  private readonly open: number[] = [];

  constructor(floor: FloorTest, wall: WallTest, at: { x: number; y: number; z: number }, reach: number) {
    this.floor = floor;
    this.wall = wall;
    this.at = at;
    this.reach = reach;
    this.half = (reach * PATCH_SIDE) / (PATCH_SIDE - 2);
    const first = (PATCH_SIDE >> 1) * PATCH_SIDE + (PATCH_SIDE >> 1);
    this.way[first] = 0;
    this.open.push(first);
  }

  private spot(i: number): number { return -this.half + ((i + 0.5) * this.half * 2) / PATCH_SIDE; }

  /** Anda até acabar ou até `stop` pedir para parar. Dijkstra com uma lista simples: são poucas centenas de casas. */
  run(stop: () => boolean = () => false): boolean {
    const { open, way, closed } = this;
    for (let turn = 1; open.length; turn++) {
      if (turn % 12 === 0 && stop()) return false;
      let best = 0;
      for (let i = 1; i < open.length; i++) if (way[open[i]] < way[open[best]]) best = i;
      const c = open[best];
      open[best] = open[open.length - 1];
      open.pop();
      if (closed[c]) continue;
      closed[c] = 1;
      this.spill(c);
    }
    if (!this.done) this.pack(this.reach);
    this.done = true;
    return true;
  }

  /** Passa o fogo de uma casa para as oito em volta. */
  private spill(c: number): void {
    const { at, reach, height, way, closed, open } = this;
    const N = PATCH_SIDE;
    const cell = (this.half * 2) / N;
    const [i, k] = [c % N, (c / N) | 0];
    const [x, z, h] = [at.x + this.spot(i), at.z + this.spot(k), height[c]];
    for (let dk = -1; dk <= 1; dk++) for (let di = -1; di <= 1; di++) {
      const [ni, nk] = [i + di, k + dk];
      const n = nk * N + ni;
      if ((!di && !dk) || ni < 0 || nk < 0 || ni >= N || nk >= N || closed[n]) continue;
      const flat = Math.hypot(di, dk) * cell;
      const [nx, nz] = [this.spot(ni), this.spot(nk)];
      if (way[c] + flat >= way[n] || Math.hypot(nx, nz) > reach) continue;
      const y = this.floor(at.x + nx, at.z + nz, at.y + h - STEP_DOWN, at.y + h + STEP_UP);
      if (y === null) continue;
      const nh = y - at.y;
      const cost = way[c] + flat + Math.max(0, nh - h) * CLIMB;
      if (nh < PATCH_RANGE[0] || nh > PATCH_RANGE[1] || cost >= way[n] || cost > reach) continue;
      const eye = Math.max(at.y + h, y) + SHIN;
      if (this.wall(x, eye, z, at.x + nx, eye, at.z + nz) !== null) continue;
      way[n] = cost;
      height[n] = nh;
      this.low = Math.min(this.low, nh);
      this.high = Math.max(this.high, nh);
      open.push(n);
    }
  }

  private pack(reach: number): void {
    const N = PATCH_SIDE;
    const { height, way, bytes } = this;
    const [lo, hi] = PATCH_RANGE;
    // Quem não é alcançado copia a altura do vizinho, para a leitura suave não puxar o fogo da beirada para baixo.
    const known = Array.from(way, (w) => w < Infinity);
    for (let round = 0; round < 3; round++) {
      const add: [number, number][] = [];
      for (let c = 0; c < N * N; c++) {
        if (known[c]) continue;
        const [i, k] = [c % N, (c / N) | 0];
        let [sum, n] = [0, 0];
        for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const [a, b] = [i + di, k + dk];
          if (a < 0 || b < 0 || a >= N || b >= N || !known[b * N + a]) continue;
          sum += height[b * N + a];
          n++;
        }
        if (n) add.push([c, sum / n]);
      }
      for (const [c, h] of add) { height[c] = h; known[c] = true; }
    }
    for (let c = 0; c < N * N; c++) {
      bytes[c * 4] = Math.round(((height[c] - lo) / (hi - lo)) * 255);
      bytes[c * 4 + 1] = Math.round(Math.min(1, way[c] / (reach * PATCH_FAR)) * 255);
      bytes[c * 4 + 3] = way[c] < Infinity ? 255 : 0;
    }
  }

  /** Casa do ponto, medido a partir do centro; -1 fora da grade. */
  private cellAt(x: number, z: number): number {
    const i = Math.floor(((x + this.half) / (this.half * 2)) * PATCH_SIDE);
    const k = Math.floor(((z + this.half) / (this.half * 2)) * PATCH_SIDE);
    return i < 0 || k < 0 || i >= PATCH_SIDE || k >= PATCH_SIDE ? -1 : k * PATCH_SIDE + i;
  }

  /** Metros andados até o ponto; `Infinity` onde não se chega. */
  wayAt(x: number, z: number): number { return this.way[this.cellAt(x, z)] ?? Infinity; }

  /** Altura do piso ali, relativa ao ponto de partida. */
  heightAt(x: number, z: number): number { return this.height[this.cellAt(x, z)] ?? 0; }
}
