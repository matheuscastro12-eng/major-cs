// Por onde a fumaça passa. Uma grade em volta da granada, enchida de vizinho em vizinho: parede e piso cortam a nuvem,
// porta e quina deixam escorrer. Puro, em metros. Guarda também o atraso de quem só recebe fumaça dando a volta.

/** Lado da grade. */
export const FILL_SIDE = 24;
const N = FILL_SIDE;
const TOTAL = N * N * N;
/** Valor da casa que a fumaça não alcança. Entre uma casa livre (1) e a de trás da parede, o 0,5 cai em cima da parede. */
const SHUT = -1.5;
/** A fumaça que contorna uma quina anda a esta velocidade, em m/s. */
const FLOW = 7;
/** Maior atraso guardado, em segundos. */
export const FILL_MAX_DELAY = 0.8;
/** Abaixo disto, em casas, a parede está colada no centro da casa: o valor guardado não desce mais. */
const NEAREST = 0.2;

/** Fração 0..1 do segmento até a primeira parede, ou null com o caminho livre. */
export type WallTest = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => number | null;

const STEPS = [1, -1, N, -N, N * N, -N * N];

export class RoomFill {
  /** Dois bytes por casa, prontos para a textura: passagem (SHUT..1) e atraso (0..FILL_MAX_DELAY). */
  readonly data = new Uint8Array(TOTAL * 2);
  /** Meio lado da grade, em metros. */
  readonly half: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  done = false;
  private readonly cell: number;
  private readonly reach: number;
  private readonly wall: WallTest;
  private readonly from: { x: number; y: number; z: number };
  private readonly way = new Float32Array(TOTAL).fill(SHUT);
  /** Metros andados até a casa; Infinity em quem ainda não foi alcançado. */
  private readonly walked = new Float32Array(TOTAL).fill(Infinity);
  /** Casa que enxerga a granada: chega em linha reta. */
  private readonly sees = new Uint8Array(TOTAL);
  private readonly queue = new Uint16Array(TOTAL);
  private head = 0;
  private tail = 0;

  /** Centro da nuvem em `at`, saindo de `from`, até `reach` metros do centro. */
  constructor(wall: WallTest, at: { x: number; y: number; z: number }, from: { x: number; y: number; z: number }, reach: number) {
    this.wall = wall;
    this.x = at.x;
    this.y = at.y;
    this.z = at.z;
    this.from = { x: from.x, y: from.y, z: from.z };
    this.reach = reach;
    // Uma casa de folga em volta: a interpolação da borda nunca lê fora da grade.
    this.half = (reach * N) / (N - 2);
    this.cell = (this.half * 2) / N;
    this.start();
  }

  private put(i: number, walked: number, sees: boolean): void {
    this.walked[i] = walked;
    this.sees[i] = sees ? 1 : 0;
    this.way[i] = 1;
    this.queue[this.tail++] = i;
    const straight = Math.hypot(this.cx(i) - this.from.x, this.cy(i) - this.from.y, this.cz(i) - this.from.z);
    this.data[i * 2] = 255;
    this.data[i * 2 + 1] = Math.round(Math.min(1, Math.max(0, walked - straight) / FLOW / FILL_MAX_DELAY) * 255);
  }

  private cx(i: number): number { return this.x - this.half + ((i % N) + 0.5) * this.cell; }
  private cy(i: number): number { return this.y - this.half + ((Math.floor(i / N) % N) + 0.5) * this.cell; }
  private cz(i: number): number { return this.z - this.half + (Math.floor(i / (N * N)) + 0.5) * this.cell; }

  /** As casas em volta da granada que ela enxerga. */
  private start(): void {
    const { from, half, cell } = this;
    const at = (v: number, c: number) => Math.min(N - 1, Math.max(0, Math.floor((v - c + half) / cell)));
    const [i, j, k] = [at(from.x, this.x), at(from.y, this.y), at(from.z, this.z)];
    for (let ring = 0; ring < 3 && !this.tail; ring++) {
      for (let dz = -ring; dz <= ring; dz++) for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
        const [a, b, c] = [i + dx, j + dy, k + dz];
        if (a < 0 || b < 0 || c < 0 || a >= N || b >= N || c >= N) continue;
        const n = a + N * (b + N * c);
        if (this.walked[n] < Infinity) continue;
        const [x, y, z] = [this.cx(n), this.cy(n), this.cz(n)];
        if (this.wall(from.x, from.y, from.z, x, y, z) === null) this.put(n, Math.hypot(x - from.x, y - from.y, z - from.z), true);
      }
    }
    if (!this.tail) this.finish();
  }

  /** Enche até acabar ou até `stop` pedir pausa. Devolve se acabou. */
  run(stop: () => boolean = () => false): boolean {
    const { reach, cell, wall, from } = this;
    let count = 0;
    while (!this.done) {
      if (this.head === this.tail) {
        this.finish();
        break;
      }
      if ((++count & 31) === 0 && stop()) return false;
      const i = this.queue[this.head++];
      const [x, y, z] = [this.cx(i), this.cy(i), this.cz(i)];
      const [a, b, c] = [i % N, Math.floor(i / N) % N, Math.floor(i / (N * N))];
      for (let s = 0; s < 6; s++) {
        if ((s === 0 && a === N - 1) || (s === 1 && a === 0) || (s === 2 && b === N - 1) || (s === 3 && b === 0) || (s === 4 && c === N - 1) || (s === 5 && c === 0)) continue;
        const o = i + STEPS[s];
        if (this.walked[o] < Infinity) continue;
        const [ox, oy, oz] = [this.cx(o), this.cy(o), this.cz(o)];
        const t = wall(x, y, z, ox, oy, oz);
        if (t !== null) {
          // Mais de um vizinho encosta na mesma parede: vale o corte mais folgado, que não descola a fumaça dela.
          const v = 1 - 0.5 / Math.max(NEAREST, t);
          if (v > this.way[o]) this.way[o] = v;
          continue;
        }
        if (Math.hypot(ox - this.x, oy - this.y, oz - this.z) > reach + cell) {
          // Fora do alcance ninguém enche, mas a casa vale como livre: a borda da nuvem não encosta em corte falso.
          this.way[o] = 1;
          this.data[o * 2] = 255;
          continue;
        }
        const sees = this.sees[i] === 1 && wall(from.x, from.y, from.z, ox, oy, oz) === null;
        this.put(o, sees ? Math.hypot(ox - from.x, oy - from.y, oz - from.z) : this.walked[i] + cell, sees);
      }
    }
    return true;
  }

  /** Escreve as casas fechadas. A de trás da que encosta na parede continua a descida, para o corte ficar reto. */
  private finish(): void {
    this.done = true;
    for (let i = 0; i < TOTAL; i++) {
      if (this.way[i] === 1) continue;
      let v = this.way[i];
      if (v === SHUT) {
        const [a, b, c] = [i % N, Math.floor(i / N) % N, Math.floor(i / (N * N))];
        for (let s = 0; s < 6; s++) {
          if ((s === 0 && a === N - 1) || (s === 1 && a === 0) || (s === 2 && b === N - 1) || (s === 3 && b === 0) || (s === 4 && c === N - 1) || (s === 5 && c === 0)) continue;
          const near = this.way[i + STEPS[s]];
          if (near !== 1 && near > SHUT) v = Math.max(v, near - 1);
        }
      }
      this.data[i * 2] = Math.round(((Math.max(SHUT, v) - SHUT) / (1 - SHUT)) * 255);
    }
  }

  /** Passagem num ponto, com a mesma interpolação da placa: acima de 0,5 a fumaça está lá. */
  passage(x: number, y: number, z: number): number {
    const at = (v: number, c: number) => Math.min(N - 1.001, Math.max(0, (v - c + this.half) / this.cell - 0.5));
    const [u, v, w] = [at(x, this.x), at(y, this.y), at(z, this.z)];
    const [i, j, k] = [Math.floor(u), Math.floor(v), Math.floor(w)];
    let sum = 0;
    for (let c = 0; c < 8; c++) {
      const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
      const weight = (a ? u - i : 1 - u + i) * (b ? v - j : 1 - v + j) * (d ? w - k : 1 - w + k);
      sum += weight * this.data[(i + a + N * (j + b + N * (k + d))) * 2];
    }
    return (sum / 255) * (1 - SHUT) + SHUT;
  }

  /** 0 atrás da parede, 1 onde a fumaça chega. */
  open(x: number, y: number, z: number): number {
    return Math.min(1, Math.max(0, (this.passage(x, y, z) - FILL_CUT) / FILL_BLUR + 0.5));
  }
}

/** Onde a passagem vira parede, e a largura dessa virada. Um tico além do meio: a fumaça encosta na parede sem deixar fresta. */
export const FILL_CUT = 0.42;
export const FILL_BLUR = 0.1;
/** Byte 0 e 255 da passagem, para o shader. */
export const FILL_RANGE = [SHUT, 1] as const;
