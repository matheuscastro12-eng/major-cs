// O mundo onde a partida acontece, em metros: piso, parede, caminho e visão. Sem three e sem DOM: roda no navegador e no node.
// Os números vêm de <mapa>_engine.bin (scripts/bake-engine.ts) e da malha de colisão <mapa>.bin.
import { growRays, RayTree } from './rays.ts';
import type { RayParts } from './rays.ts';
import type { WorldData } from './worldFormat.ts';
import * as exact from '../exact.ts';

/** Vizinhos na ordem usada por `next` e `ledge`: +x, -x, +z, -z e as quatro diagonais. */
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
/** Degrau que o pé sobe sozinho. */
const STEP_M = 0.47;
/** Quem anda de lado ainda passa com esta folga. */
export const SLIM_M = 0.3;
/** Meia largura do casco. */
export const HULL_M = 0.41;
/** Pulo agachado do CS. */
const JUMP_M = 1.6;
/** Lado do nó de caminho, em células. */
const BLOCK = 3;
/** Alcance do campo em volta de um ponto e quantos ficam guardados. */
const LOCAL_M = 24;
/** Campos guardados, uns 40 KB cada: os de perto, e os de mapa inteiro para os arremessos. O servidor do PvP guarda outro tanto. */
export interface Kept { near: number; afar: number }
const KEPT: Kept = { near: 500, afar: 120 };
/** Folga do que não é célula: dentro da parede. */
const WALL_ROOM = 0.16;

export interface Vec { x: number; y: number; z: number }
/** Custo, em metros, de cada nó até o destino. */
export type Field = Float32Array;

/** O que custa caro montar no mundo (200 a 400 ms), só vetores e uma tabela: sai de um worker (offThread.ts) sem cópia. */
export interface WorldParts {
  rays: RayParts;
  /** Primeira célula de cada coluna. */
  start: Uint32Array;
  /** Oito vizinhos por célula, na ordem de DIRS; -1 = não há. */
  next: Int32Array;
  nodeOf: Uint16Array;
  /** Célula mais folgada de cada nó. */
  nodeCell: Uint32Array;
  edgeStart: Uint32Array;
  edgeTo: Uint16Array;
  edgeCost: Float32Array;
  /** Nó que só se alcança pulando ou caindo a partir deste. */
  hops: Map<number, { to: number; from: number; land: number; up: boolean }[]>;
  /** O que a busca de caminho guarda no primeiro uso. Sem isto vindo pronto, é aberto na hora. */
  paths?: { back: BackEdges; fields: Map<number, Field> };
}
/** As ligações dos nós, do fim para o começo. */
interface BackEdges { start: Uint32Array; to: Uint16Array; cost: Float32Array }

/** `tris` são os triângulos soltos da malha, nas unidades da cena. */
export function buildWorld(data: WorldData, tris: ArrayLike<number>): WorldParts {
  const { gx, gz, col, height, room, flags, links } = data;
  const n = col.length;
  const size = data.cell / data.metre;
  const [x0, y0, z0] = data.origin.map((v) => v / data.metre) as [number, number, number];
  // As mesmas contas de cellX, cellY e cellZ, na mesma ordem: o resultado não muda nem no último bit.
  const x = (c: number) => x0 + (col[c] % gx) * size;
  const y = (c: number) => y0 + height[c] / 200;
  const z = (c: number) => z0 + Math.floor(col[c] / gx) * size;
  const gap = (a: number, b: number) => exact.hypot(x(a) - x(b), y(a) - y(b), z(a) - z(b));

  const start = new Uint32Array(gx * gz + 1);
  for (let i = 0; i < n; i++) start[col[i] + 1]++;
  for (let c = 0; c < gx * gz; c++) start[c + 1] += start[c];

  const next = new Int32Array(n * 8).fill(-1);
  const step = STEP_M * 200;
  for (let i = 0; i < n; i++) {
    const [cx, cz] = [col[i] % gx, Math.floor(col[i] / gx)];
    for (let d = 0; d < 8; d++) {
      const [X, Z] = [cx + DIRS[d][0], cz + DIRS[d][1]];
      if (X < 0 || Z < 0 || X >= gx || Z >= gz) continue;
      let best = step + 1;
      for (let o = start[X + gx * Z]; o < start[X + gx * Z + 1]; o++) {
        const gap = Math.abs(height[o] - height[i]);
        if (gap < best) [best, next[i * 8 + d]] = [gap, o];
      }
    }
  }

  // ── Nós: dentro de cada bloco, o que se liga a pé vira um nó só ──
  const nodeOf = new Uint16Array(n);
  const nodeCell: number[] = [];
  const known = new Uint8Array(n);
  const block = (i: number) => Math.floor((col[i] % gx) / BLOCK) + 4096 * Math.floor(Math.floor(col[i] / gx) / BLOCK);
  for (let s = 0; s < n; s++) {
    if (known[s]) continue;
    const id = nodeCell.length;
    const home = block(s);
    const list = [s];
    known[s] = 1;
    let best = s;
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      nodeOf[c] = id;
      if (room[c] > room[best]) best = c;
      for (let d = 0; d < 8; d++) {
        const o = next[c * 8 + d];
        if (o >= 0 && !known[o] && block(o) === home) { known[o] = 1; list.push(o); }
      }
    }
    nodeCell.push(best);
  }
  if (nodeCell.length > 65535) throw new Error('Mapa grande demais para os nós de 16 bits.');
  const nodes = nodeCell.length;

  const edges: Map<number, number>[] = Array.from({ length: nodes }, () => new Map());
  for (let i = 0; i < n; i++) {
    for (let d = 0; d < 8; d++) {
      const o = next[i * 8 + d];
      if (o < 0 || nodeOf[o] === nodeOf[i] || edges[nodeOf[i]].has(nodeOf[o])) continue;
      const [a, b] = [nodeCell[nodeOf[i]], nodeCell[nodeOf[o]]];
      // Encostado na parede custa mais: o caminho prefere o meio do corredor. Agachado também.
      const narrow = Math.min(room[a], room[b]) / 100;
      const tight = Math.max(0, 0.9 - narrow) * 0.7 + (narrow < 0.4 ? 0.8 : 0);
      edges[nodeOf[i]].set(nodeOf[o], gap(a, b) * (1 + tight) * (flags[a] || flags[b] ? 1.7 : 1));
    }
  }
  const hops: WorldParts['hops'] = new Map();
  const addHop = (from: number, land: number, cost: number, up: boolean) => {
    const [a, b] = [nodeOf[from], nodeOf[land]];
    if (a === b || (edges[a].get(b) ?? Infinity) <= cost) return;
    edges[a].set(b, cost);
    const list = hops.get(a)?.filter((h) => h.to !== b) ?? [];
    hops.set(a, [...list, { to: b, from, land, up }]);
  };
  for (let k = 0; k < links.length; k += 3) {
    const [a, b, cm] = [links[k], links[k + 1], links[k + 2]];
    const drop = cm / 100;
    addHop(a, b, gap(a, b) + 1.5 + Math.max(0, drop - 2) * 3, false);
    if (drop <= JUMP_M) addHop(b, a, gap(a, b) + 4 + drop * 3, true);
  }
  const edgeStart = new Uint32Array(nodes + 1);
  edges.forEach((list, i) => { edgeStart[i + 1] = edgeStart[i] + list.size; });
  return {
    rays: growRays(tris, 1 / data.metre), start, next, nodeOf, nodeCell: Uint32Array.from(nodeCell), edgeStart,
    edgeTo: Uint16Array.from(edges.flatMap((list) => [...list.keys()])), edgeCost: Float32Array.from(edges.flatMap((list) => [...list.values()])), hops,
  };
}

export class EngineWorld {
  readonly data: WorldData;
  /** Unidades da cena por metro. */
  readonly metre: number;
  /** Quantas células. */
  readonly count: number;
  /** Lado da célula em metros. */
  readonly size: number;
  readonly x0: number;
  readonly y0: number;
  readonly z0: number;
  /** Oito vizinhos por célula, na ordem de DIRS; -1 = não há. */
  readonly next: Int32Array;
  /** Primeira célula de cada coluna. */
  private readonly start: Uint32Array;
  private readonly rays: RayTree;

  // Nós de caminho: pedaços de 0,6 m ligados por dentro.
  readonly nodes: number;
  readonly nodeOf: Uint16Array;
  /** Célula mais folgada de cada nó. */
  readonly nodeCell: Uint32Array;
  private readonly edgeStart: Uint32Array;
  private readonly edgeTo: Uint16Array;
  private readonly edgeCost: Float32Array;
  /** Nó que só se alcança pulando ou caindo a partir deste. */
  private readonly hops: WorldParts['hops'];
  private readonly anchors: Map<string, number>;
  private readonly fields: Map<number, Field>;
  private readonly nearby = new Map<number, Field>();
  private readonly afar = new Map<number, Field>();
  private readonly kept: Kept;

  /** Com os triângulos soltos da malha, nas unidades da cena, ou com o que `buildWorld` já montou. */
  constructor(data: WorldData, made: ArrayLike<number> | WorldParts, kept = KEPT) {
    this.data = data;
    this.kept = kept;
    this.metre = data.metre;
    this.count = data.col.length;
    this.anchors = new Map(data.names.map((name, i) => [name, data.anchors[i]]));
    this.size = data.cell / data.metre;
    [this.x0, this.y0, this.z0] = data.origin.map((v) => v / data.metre) as [number, number, number];
    const parts = 'rays' in made ? made : buildWorld(data, made);
    this.rays = new RayTree(parts.rays);
    this.start = parts.start;
    this.next = parts.next;
    this.nodes = parts.nodeCell.length;
    this.nodeOf = parts.nodeOf;
    this.nodeCell = parts.nodeCell;
    this.edgeStart = parts.edgeStart;
    this.edgeTo = parts.edgeTo;
    this.edgeCost = parts.edgeCost;
    this.hops = parts.hops;
    this.fields = parts.paths?.fields ?? new Map();
    this.backEdges = parts.paths?.back ?? null;
    this.cost = new Float32Array(this.nodes);
    this.place = new Int32Array(this.nodes);
    this.stamp = new Uint32Array(this.nodes);
    this.order = new Uint32Array(this.nodes);
    this.heap = new Uint32Array(this.nodes);
  }

  // ─── Células ────────────────────────────────────────────────────────────

  cellX(c: number): number { return this.x0 + (this.data.col[c] % this.data.gx) * this.size; }
  cellZ(c: number): number { return this.z0 + Math.floor(this.data.col[c] / this.data.gx) * this.size; }
  cellY(c: number): number { return this.y0 + this.data.height[c] / 200; }
  at(c: number): Vec { return { x: this.cellX(c), y: this.cellY(c), z: this.cellZ(c) }; }
  /** Metros entre duas células, em linha reta. */
  gap(a: number, b: number): number {
    return exact.hypot(this.cellX(a) - this.cellX(b), this.cellY(a) - this.cellY(b), this.cellZ(a) - this.cellZ(b));
  }
  isLow(c: number): boolean { return this.data.flags[c] === 1; }
  landmarkOf(c: number): string { return this.data.names[this.data.zone[c]]; }
  anchor(name: string): number {
    const c = this.anchors.get(name);
    if (c === undefined) throw new Error(`Landmark desconhecido: ${name}`);
    return c;
  }

  /** Piso mais alto da coluna que não passa de `y + up`, ou -1. */
  below(x: number, z: number, y: number, up = STEP_M): number {
    const [ix, iz] = [Math.round((x - this.x0) / this.size), Math.round((z - this.z0) / this.size)];
    if (ix < 0 || iz < 0 || ix >= this.data.gx || iz >= this.data.gz) return -1;
    const c = ix + this.data.gx * iz;
    const limit = (y + up - this.y0) * 200;
    for (let o = this.start[c + 1] - 1; o >= this.start[c]; o--) if (this.data.height[o] <= limit) return o;
    return -1;
  }

  /** Célula sob o ponto no mesmo piso de `from`, ou -1 em parede e beirada. */
  walkTo(from: number, x: number, z: number): number {
    const { gx, col } = this.data;
    let c = from;
    // Um passo de quadro anda no máximo duas células: vai de vizinho em vizinho, sem trocar de andar.
    for (let k = 0; k < 4; k++) {
      const dx = Math.round((x - this.x0) / this.size) - (col[c] % gx);
      const dz = Math.round((z - this.z0) / this.size) - Math.floor(col[c] / gx);
      if (!dx && !dz) return c;
      const [sx, sz] = [Math.sign(dx), Math.sign(dz)];
      const d = sx && sz ? (sx > 0 ? (sz > 0 ? 4 : 5) : sz > 0 ? 6 : 7) : sx ? (sx > 0 ? 0 : 1) : sz > 0 ? 2 : 3;
      let o = this.next[c * 8 + d];
      // Diagonal tapada pela quina: contorna por um dos lados.
      if (o < 0 && d > 3) o = this.next[c * 8 + (sx > 0 ? 0 : 1)] >= 0 ? this.next[c * 8 + (sx > 0 ? 0 : 1)] : this.next[c * 8 + (sz > 0 ? 2 : 3)];
      if (o < 0) return -1;
      c = o;
    }
    return -1;
  }

  /** Cantos da interpolação em volta do ponto: escreve em `corner` e devolve os pesos em `weight`. */
  private readonly corner = new Int32Array(4);
  private readonly weight = new Float64Array(4);
  private corners(c: number, x: number, z: number): void {
    const { gx, col } = this.data;
    const fx = (x - this.x0) / this.size - (col[c] % gx);
    const fz = (z - this.z0) / this.size - Math.floor(col[c] / gx);
    const [sx, sz] = [fx < 0 ? 1 : 0, fz < 0 ? 3 : 2];
    const [ax, az] = [Math.min(1, Math.abs(fx)), Math.min(1, Math.abs(fz))];
    const { corner, weight, next } = this;
    corner[0] = c;
    corner[1] = next[c * 8 + sx];
    corner[2] = next[c * 8 + sz];
    corner[3] = next[c * 8 + (sx === 0 ? (sz === 2 ? 4 : 5) : sz === 2 ? 6 : 7)];
    weight[0] = (1 - ax) * (1 - az);
    weight[1] = ax * (1 - az);
    weight[2] = (1 - ax) * az;
    weight[3] = ax * az;
  }

  /** Altura do piso no ponto: contínua, a escada vira rampa como no CS. */
  floor(c: number, x: number, z: number): number {
    this.corners(c, x, z);
    const { height } = this.data;
    let sum = 0;
    let total = 0;
    for (let k = 0; k < 4; k++) if (this.corner[k] >= 0) { sum += height[this.corner[k]] * this.weight[k]; total += this.weight[k]; }
    return this.y0 + (total > 0 ? sum / total : height[c]) / 200;
  }

  /** Folga até a parede no ponto, em metros. */
  roomAt(c: number, x: number, z: number): number {
    this.corners(c, x, z);
    const { room, ledge } = this.data;
    const own = room[c] / 100;
    let sum = own * this.weight[0];
    for (let k = 1; k < 4; k++) {
      const o = this.corner[k];
      if (o >= 0) sum += (room[o] / 100) * this.weight[k];
      else {
        // Beirada não é parede: o vazio não empurra ninguém.
        const d = this.missing(c, x, z, k);
        sum += ((ledge[c] >> d) & 1 ? own : WALL_ROOM) * this.weight[k];
      }
    }
    return sum;
  }

  private missing(c: number, x: number, z: number, k: number): number {
    const { gx, col } = this.data;
    const sx = (x - this.x0) / this.size - (col[c] % gx) < 0;
    const sz = (z - this.z0) / this.size - Math.floor(col[c] / gx) < 0;
    return k === 1 ? (sx ? 1 : 0) : k === 2 ? (sz ? 3 : 2) : sx ? (sz ? 7 : 6) : sz ? 5 : 4;
  }

  /** Célula em que se chega andando em linha reta até o ponto, com folga de corpo, ou -1. */
  stroll(from: number, x: number, z: number, toX: number, toZ: number, room = 0.36): number {
    const d = exact.hypot(toX - x, toZ - z);
    const n = Math.max(1, Math.ceil(d / (this.size * 0.9)));
    let c = from;
    for (let i = 1; i <= n; i++) {
      c = this.walkTo(c, x + ((toX - x) * i) / n, z + ((toZ - z) * i) / n);
      if (c < 0 || (this.data.room[c] / 100 < room && i > 1 && i < n)) return -1;
    }
    return c;
  }
  walkable(from: number, x: number, z: number, toX: number, toZ: number, room = 0.36): boolean {
    return this.stroll(from, x, z, toX, toZ, room) >= 0;
  }
  /** Dá para ir em linha reta até aquela célula, no piso dela. */
  straight(from: number, x: number, z: number, to: number, room = 0.36): boolean {
    return this.stroll(from, x, z, this.cellX(to), this.cellZ(to), room) === to;
  }

  // ─── Visão ──────────────────────────────────────────────────────────────

  /** Pode haver linha entre as duas células: descarta de graça quase todos os pares, antes do raio. */
  maySee(a: number, b: number): boolean {
    const [i, j] = [this.data.visOf[a], this.data.visOf[b]];
    const bit = i < j ? (j * (j + 1)) / 2 + i : (i * (i + 1)) / 2 + j;
    return ((this.data.sight[bit >> 3] >> (bit & 7)) & 1) === 1;
  }

  /** Fração do segmento até a parede, ou null se o caminho está livre. */
  hit(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number | null {
    return this.rays.hit(ax, ay, az, bx, by, bz);
  }
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return this.rays.clear(ax, ay, az, bx, by, bz);
  }
  /** Normal da última parede que `hit` achou, virada para o ponto. */
  normal(x: number, y: number, z: number): Vec { return this.rays.normalTo(x, y, z); }

  // ─── Caminho ────────────────────────────────────────────────────────────

  /** Metros de caminho de cada nó até a célula. Guardado: serve para os callouts, que são poucos e se repetem. */
  field(goal: number): Field {
    const target = this.nodeOf[goal];
    let field = this.fields.get(target);
    if (!field) this.fields.set(target, (field = this.solve(target, Infinity)));
    return field;
  }

  /** O mesmo só em volta do destino, para os últimos metros até um ponto qualquer: longe dele é Infinity. */
  local(goal: number): Field {
    return this.recall(this.nearby, this.nodeOf[goal], this.kept.near, LOCAL_M);
  }

  /** Metros de qualquer lugar do mapa até uma célula que não é de callout: serve para quem sai do caminho para jogar uma granada. */
  reach(goal: number): Field {
    return this.recall(this.afar, this.nodeOf[goal], this.kept.afar, Infinity);
  }

  /** O campo guardado, ou a conta. Cheio, sai o que ninguém pede há mais tempo: os cantos de sempre ficam. */
  private recall(list: Map<number, Field>, target: number, most: number, limit: number): Field {
    const known = list.get(target);
    if (known && list.size < most) return known;
    if (known) list.delete(target);
    else if (list.size >= most) list.delete(list.keys().next().value!);
    const field = known ?? this.solve(target, limit);
    list.set(target, field);
    return field;
  }

  /** Metros de caminho até cada nó que está a menos de `limit` do destino. */
  private solve(target: number, limit: number): Field {
    const field = new Float32Array(this.nodes).fill(Infinity);
    const { start, to, cost } = this.reversed();
    this.flood([target], limit, start, to, cost);
    for (let i = 0; i < this.reached; i++) field[this.order[i]] = this.cost[this.order[i]];
    return field;
  }

  /** Visita os nós a menos de `limit` metros daqui, do mais perto ao mais longe, até `visit` devolver true. De vários lugares, conta o mais perto. */
  around(from: number | readonly number[], limit: number, visit: (node: number, metres: number) => boolean | void): void {
    const cells = typeof from === 'number' ? [from] : from;
    this.flood(cells.map((c) => this.nodeOf[c]), limit, this.edgeStart, this.edgeTo, this.edgeCost);
    for (let i = 0; i < this.reached; i++) if (visit(this.order[i], this.cost[this.order[i]])) return;
  }

  // Dijkstra com os mesmos vetores toda vez: `stamp` diz quais valores são desta busca.
  private readonly cost: Float32Array;
  private readonly place: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly order: Uint32Array;
  private readonly heap: Uint32Array;
  private search = 0;
  private reached = 0;
  private flood(from: readonly number[], limit: number, start: Uint32Array, to: Uint16Array, weight: Float32Array): void {
    const { cost, place, stamp, order, heap } = this;
    const now = ++this.search;
    let size = 0;
    let done = 0;
    for (const n of from) {
      if (stamp[n] === now) continue;
      cost[n] = 0;
      stamp[n] = now;
      place[n] = size;
      heap[size++] = n;
    }
    while (size) {
      const n = heap[0];
      const base = cost[n];
      order[done++] = n;
      place[n] = -1;
      const last = heap[--size];
      if (size) {
        let i = 0;
        const c = cost[last];
        for (;;) {
          let m = 2 * i + 1;
          if (m >= size) break;
          if (m + 1 < size && cost[heap[m + 1]] < cost[heap[m]]) m++;
          if (cost[heap[m]] >= c) break;
          heap[i] = heap[m];
          place[heap[i]] = i;
          i = m;
        }
        heap[i] = last;
        place[last] = i;
      }
      for (let e = start[n]; e < start[n + 1]; e++) {
        const o = to[e];
        const c = base + weight[e];
        const known = stamp[o] === now;
        if (c > limit || (known && (place[o] < 0 || c >= cost[o]))) continue;
        cost[o] = c;
        stamp[o] = now;
        let i = known ? place[o] : size++;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (cost[heap[p]] <= c) break;
          heap[i] = heap[p];
          place[heap[i]] = i;
          i = p;
        }
        heap[i] = o;
        place[o] = i;
      }
    }
    this.reached = done;
  }

  /** Abre os caminhos até todos os callouts: no meio do round cada um custava 3 a 10 ms no primeiro uso. */
  openPaths(): NonNullable<WorldParts['paths']> {
    for (const cell of this.anchors.values()) this.field(cell);
    return { back: this.reversed(), fields: this.fields };
  }

  private backEdges: BackEdges | null;
  private reversed(): BackEdges {
    if (this.backEdges) return this.backEdges;
    const { nodes, edgeStart, edgeTo, edgeCost } = this;
    const start = new Uint32Array(nodes + 1);
    for (const to of edgeTo) start[to + 1]++;
    for (let n = 0; n < nodes; n++) start[n + 1] += start[n];
    const fill = start.slice();
    const to = new Uint16Array(edgeTo.length);
    const cost = new Float32Array(edgeTo.length);
    for (let n = 0; n < nodes; n++) {
      for (let e = edgeStart[n]; e < edgeStart[n + 1]; e++) {
        const k = fill[edgeTo[e]]++;
        to[k] = n;
        cost[k] = edgeCost[e];
      }
    }
    return (this.backEdges = { start, to, cost });
  }

  /** Metros de caminho da célula até o destino do campo. */
  distance(field: Field, c: number): number { return field[this.nodeOf[c]]; }

  /** O próximo nó rumo ao destino, ou o próprio se já chegou ou não há saída. */
  onward(field: Field, node: number): number {
    let best = node;
    let least = Infinity;
    for (let e = this.edgeStart[node]; e < this.edgeStart[node + 1]; e++) {
      const o = this.edgeTo[e];
      const c = field[o] + this.edgeCost[e];
      if (c < least) [least, best] = [c, o];
    }
    return field[node] <= 0 || least === Infinity ? node : best;
  }

  /** Células da mais próxima à primeira do nó vizinho, por dentro do nó de agora: é por onde os dois se ligam. */
  link(from: number, to: number): number[] {
    const { next, nodeOf } = this;
    const home = nodeOf[from];
    const before = new Map([[from, -1]]);
    const list = [from];
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      if (nodeOf[c] === to) {
        const path = [c];
        for (let at = before.get(c)!; at >= 0; at = before.get(at)!) path.unshift(at);
        return path;
      }
      for (let d = 0; d < 8; d++) {
        const o = next[c * 8 + d];
        if (o < 0 || before.has(o) || (nodeOf[o] !== home && nodeOf[o] !== to)) continue;
        before.set(o, c);
        list.push(o);
      }
    }
    return [from];
  }

  /** Pulo ou queda que liga os dois nós, se eles não se ligam a pé. */
  hop(from: number, to: number): { from: number; land: number; up: boolean } | undefined {
    return this.hops.get(from)?.find((h) => h.to === to);
  }
}
