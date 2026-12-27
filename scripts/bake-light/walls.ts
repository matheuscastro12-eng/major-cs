// A parede que falta. A malha de colisão de origem não traz o penhasco nem o miolo de prédio que separam um corredor do outro:
// ali o piso acaba no nada, e por esse nada se via, e a engine atirava, de uma base até a outra por fora do mapa.
// Tudo em metros da engine. Sem three e sem DOM: serve ao script e ao teste.
import { RayTree } from '../../src/v3/engine/cs/rays.ts';

/** Lado da coluna. */
const GRID = 0.25;
/**
 * Até onde uma linha de tiro entra no vazio e ainda existe no jogo. Medido nas demos do Major: dos 2.703 tiros que acertaram na
 * Ancient, na Inferno e na Dust2, nenhum passou de 1 m. Na Mirage 18 de 696 chegam a 2 m, por cima do piso que a malha perdeu no
 * bomb A e no meio.
 */
export const DEEP = 1;
/** A parede nova fica logo depois disso. */
const KEEP = 1.1;
/** Olho acima do pé. */
const EYE = 1.62;
/** Piso até aqui abaixo do olho ainda é o chão daquele lugar, e dois pisos mais juntos que isto são um só. */
const BODY = 1;
const SAME = 1.2;
/** Do último lugar em que se pisa, até onde o piso desenhado ainda é beirada daquele lugar. */
const RIM = 6;

export interface Eye { x: number; y: number; z: number }
type Clear = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;

/** O que há em cada coluna do mapa, visto de cima. */
export class Columns {
  readonly nx: number;
  readonly nz: number;
  private readonly x0: number;
  private readonly z0: number;
  /** A superfície mais baixa da coluna. Infinity: não há nada. */
  readonly low: Float32Array;
  /** Todas as deitadas, para seguir o piso de casa em casa. */
  private readonly flat = new Map<number, number[]>();

  /** `tris`: nove números por triângulo. `feet`: x, y, z de cada casa andável, que é chão mesmo onde a malha o perdeu. */
  constructor(tris: ArrayLike<number>, feet: ArrayLike<number>) {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < tris.length; i += 3) {
      x0 = Math.min(x0, tris[i]); x1 = Math.max(x1, tris[i]);
      z0 = Math.min(z0, tris[i + 2]); z1 = Math.max(z1, tris[i + 2]);
    }
    // Folga em volta: a parede de fora também tem de caber na grade.
    [this.x0, this.z0] = [x0 - 4, z0 - 4];
    this.nx = Math.ceil((x1 - x0 + 8) / GRID) + 1;
    this.nz = Math.ceil((z1 - z0 + 8) / GRID) + 1;
    this.low = new Float32Array(this.nx * this.nz).fill(Infinity);
    const put = (at: number, y: number) => {
      this.low[at] = Math.min(this.low[at], y);
      const list = this.flat.get(at);
      if (!list) this.flat.set(at, [y]); else list.push(y);
    };
    for (let t = 0; t + 8 < tris.length; t += 9) {
      const p = Array.from({ length: 9 }, (_, k) => tris[t + k]);
      const [ux, uy, uz, vx, vy, vz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2], p[6] - p[0], p[7] - p[1], p[8] - p[2]];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const size = Math.hypot(n[0], n[1], n[2]);
      if (!size || Math.abs(n[1]) / size < 0.3) continue;
      const [b, d] = [-n[0] / n[1], -n[2] / n[1]];
      const a = p[1] - b * p[0] - d * p[2];
      // Meia casa de folga: triângulo fino entre dois centros também tapa a coluna.
      const slack = GRID * Math.sqrt(size) * 0.4;
      const [i0, i1] = [this.i(Math.min(p[0], p[3], p[6])) - 1, this.i(Math.max(p[0], p[3], p[6])) + 1];
      const [k0, k1] = [this.k(Math.min(p[2], p[5], p[8])) - 1, this.k(Math.max(p[2], p[5], p[8])) + 1];
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        const [x, z] = [this.x(i), this.z(k)];
        let [plus, minus] = [true, true];
        for (let v = 0; v < 9; v += 3) {
          const w = (v + 3) % 9;
          const s = (p[w] - p[v]) * (z - p[v + 2]) - (p[w + 2] - p[v + 2]) * (x - p[v]);
          if (s < -slack) plus = false;
          if (s > slack) minus = false;
        }
        if (plus || minus) put(i + this.nx * k, a + b * x + d * z);
      }
    }
    for (let c = 0; c + 2 < feet.length; c += 3) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      put(this.i(feet[c]) + a + this.nx * (this.k(feet[c + 2]) + b), feet[c + 1]);
    }
  }

  i(x: number): number { return Math.round((x - this.x0) / GRID); }
  k(z: number): number { return Math.round((z - this.z0) / GRID); }
  x(i: number): number { return this.x0 + i * GRID; }
  z(k: number): number { return this.z0 + k * GRID; }
  inside(i: number, k: number): boolean { return i >= 1 && k >= 1 && i < this.nx - 1 && k < this.nz - 1; }
  at(i: number, k: number): number { return i < 0 || k < 0 || i >= this.nx || k >= this.nz ? Infinity : this.low[i + this.nx * k]; }
  /** O piso desta coluna perto da altura pedida, ou a própria altura quando ali só há um poço. */
  near(at: number, y: number): number {
    let best = y;
    let gap = 0.6;
    for (const v of this.flat.get(at) ?? []) if (Math.abs(v - y) < gap) [best, gap] = [v, Math.abs(v - y)];
    return best;
  }

  /** Quanto a linha entra no vazio: no ponto mais fundo dela, a distância até a coluna com piso mais perto. Para de medir em `enough`. */
  depth(a: Eye, b: Eye, enough = DEEP): number {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
    let deepest = 0;
    for (let q = 1; q < n; q++) {
      const [x, y, z] = [a.x + ((b.x - a.x) * q) / n, a.y + ((b.y - a.y) * q) / n, a.z + ((b.z - a.z) * q) / n];
      const [i, k] = [this.i(x), this.k(z)];
      if (this.at(i, k) <= y) continue;
      const reach = Math.ceil((enough + GRID) / GRID);
      let near = Infinity;
      for (let c = -reach; c <= reach; c++) for (let d = -reach; d <= reach; d++) {
        if (this.at(i + c, k + d) <= y) near = Math.min(near, Math.hypot(c, d) * GRID);
      }
      deepest = Math.max(deepest, Math.min(near, enough + GRID));
      if (deepest > enough) return deepest;
    }
    return deepest;
  }
}

/** Das linhas livres entre os pares sorteados, as que passam por fora do mapa. */
export function falseLines(columns: Columns, clear: Clear, eyes: Eye[], may: (a: number, b: number) => boolean = () => true): { lines: [Eye, Eye][]; clear: number } {
  const lines: [Eye, Eye][] = [];
  let free = 0;
  for (let a = 0; a < eyes.length; a++) for (let b = 0; b < a; b++) {
    if (!may(a, b)) continue;
    const [p, q] = [eyes[a], eyes[b]];
    if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 4 || !clear(p.x, p.y, p.z, q.x, q.y, q.z)) continue;
    free++;
    if (columns.depth(p, q) > DEEP) lines.push([p, q]);
  }
  return { lines, clear: free };
}

/** Parede de pé: a frente em `points` (a sala fica à esquerda de quem segue a fila), do piso até `high`. */
export interface Wall { points: [x: number, z: number][]; low: number; high: number[]; closed: boolean; thick?: number }

interface Rim { i: number; k: number; a: number; b: number; f: number; from: string; to: string; p: [number, number]; q: [number, number]; count: number; top: number }

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Vão mais estreito que isto depois da faixa é soleira grossa ou piso perdido no meio da sala, e por ali se atira de verdade. */
const BLOCK = 1.25;

/** A volta do vazio: em cada coluna a até KEEP do piso, de que piso é e a que distância; e a beirada de fora dessa faixa. */
class Rims {
  readonly edges: Rim[] = [];
  private readonly niche = new Map<number, { f: number; d: number }[]>();
  private readonly byStep = new Map<string, Rim[]>();
  private readonly columns: Columns;

  constructor(columns: Columns, played: Eye[]) {
    this.columns = columns;
    const { nx } = columns;
    // O piso de cada lugar em que se joga, e o desenhado em volta dele, casa a casa na mesma altura.
    const levels = new Map<number, number[]>();
    let front: [at: number, f: number, far: number][] = [];
    const step = (at: number, f: number, far: number) => {
      const list = levels.get(at);
      if (list?.some((v) => Math.abs(v - f) < SAME)) return;
      if (list) list.push(f); else levels.set(at, [f]);
      front.push([at, f, far]);
    };
    for (const { x, y, z } of played) step(columns.i(x) + nx * columns.k(z), y, 0);
    while (front.length) {
      const now = front;
      front = [];
      for (const [at, f, far] of now) for (const [a, b] of SIDES) {
        const [i, k] = [(at % nx) + a, Math.floor(at / nx) + b];
        if (far * GRID > RIM || !columns.inside(i, k) || columns.at(i, k) > f + BODY) continue;
        step(i + nx * k, columns.near(i + nx * k, f), far + 1);
      }
    }
    const reach = Math.ceil(KEEP / GRID);
    for (const [at, list] of levels) for (const f of list) {
      const [i, k] = [at % nx, Math.floor(at / nx)];
      if (!SIDES.some(([a, b]) => columns.at(i + a, k + b) > f + BODY)) continue;
      for (let c = -reach; c <= reach; c++) for (let e = -reach; e <= reach; e++) {
        const d = Math.hypot(c, e) * GRID;
        if (d >= KEEP || !columns.inside(i + c, k + e) || columns.at(i + c, k + e) <= f + BODY) continue;
        const to = i + c + nx * (k + e);
        const here = this.niche.get(to);
        const same = here?.find((v) => Math.abs(v.f - f) < SAME);
        if (!same) { if (here) here.push({ f, d }); else this.niche.set(to, [{ f, d }]); } else if (d < same.d) [same.f, same.d] = [f, d];
      }
    }
    for (const [at, list] of this.niche) for (const { f } of list) {
      const [i, k] = [at % nx, Math.floor(at / nx)];
      for (const [a, b] of SIDES) {
        if (columns.at(i + a, k + b) <= f + BODY || this.niche.get(at + a + nx * b)?.some((v) => Math.abs(v.f - f) < SAME)) continue;
        if (Array.from({ length: Math.round(BLOCK / GRID) }, (_, r) => columns.at(i + a * (r + 1), k + b * (r + 1))).some((v) => v <= f + BODY)) continue;
        // Cantos em meias casas; de um para o outro, a sala fica sempre do mesmo lado.
        const [mx, mz] = [2 * i + a, 2 * k + b];
        const corner = (x: number, z: number): [number, number] => [columns.x(x / 2), columns.z(z / 2)];
        const edge: Rim = {
          i, k, a, b, f, from: `${mx + b},${mz - a}`, to: `${mx - b},${mz + a}`, p: corner(mx + b, mz - a), q: corner(mx - b, mz + a), count: 0, top: -Infinity,
        };
        this.edges.push(edge);
        const key = `${i},${k},${a},${b}`;
        const known = this.byStep.get(key);
        if (known) known.push(edge); else this.byStep.set(key, [edge]);
      }
    }
  }

  /** As beiradas que a linha corta, com a altura dela em cada uma. */
  private crossings(p: Eye, q: Eye): { edge: Rim; y: number }[] {
    const { columns } = this;
    const [dx, dz] = [q.x - p.x, q.z - p.z];
    const out: { edge: Rim; y: number }[] = [];
    let [i, k] = [columns.i(p.x), columns.k(p.z)];
    const [ie, ke] = [columns.i(q.x), columns.k(q.z)];
    const [si, sk] = [Math.sign(dx), Math.sign(dz)];
    const next = (at: number, s: number, from: number, d: number, pos: (n: number) => number) => (s ? (pos(at) + (s * GRID) / 2 - from) / d : Infinity);
    for (let guard = 0; (i !== ie || k !== ke) && guard < 4000; guard++) {
      const [tx, tz] = [next(i, si, p.x, dx, (n) => columns.x(n)), next(k, sk, p.z, dz, (n) => columns.z(n))];
      const [a, b] = tx < tz ? [si, 0] : [0, sk];
      const y = p.y + (q.y - p.y) * Math.min(tx, tz);
      for (const key of [`${i},${k},${a},${b}`, `${i + a},${k + b},${-a},${-b}`]) {
        let best: Rim | null = null;
        // Um patamar mais alto também é vazio para quem está embaixo: só conta a linha que passa por baixo dele, nunca por cima.
        for (const e of this.byStep.get(key) ?? []) if (e.f < y - 0.15 && columns.at(e.i + e.a, e.k + e.b) > y && (!best || e.f > best.f)) best = e;
        if (best) out.push({ edge: best, y });
      }
      [i, k] = [i + a, k + b];
    }
    return out;
  }

  /** Marca por onde as linhas falsas saem. */
  mark(lines: [Eye, Eye][]): void {
    for (const [p, q] of lines) {
      const cuts = this.crossings(p, q);
      // Onde a linha passa na altura de quem está ali. Sem isso, onde a parede precisa subir menos.
      const least = Math.min(...cuts.map(({ edge, y }) => y - edge.f));
      for (const { edge, y } of cuts) {
        if (y - edge.f > Math.max(2.6, least + 0.01)) continue;
        edge.count++;
        edge.top = Math.max(edge.top, y);
      }
    }
  }

  /** Beiradas em fila, cada uma começando onde a anterior acaba. */
  chains(): Rim[][] {
    const starts = new Map<string, Rim[]>();
    const ends = new Set(this.edges.map((e) => e.to));
    for (const e of this.edges) { const list = starts.get(e.from); if (list) list.push(e); else starts.set(e.from, [e]); }
    const used = new Set<Rim>();
    const lines: Rim[][] = [];
    for (const first of [...this.edges.filter((e) => !ends.has(e.from)), ...this.edges]) {
      const line: Rim[] = [];
      for (let e: Rim | undefined = first; e && !used.has(e);) {
        used.add(e);
        line.push(e);
        const f: number = e.f;
        e = (starts.get(e.to) ?? []).filter((n) => !used.has(n) && Math.abs(n.f - f) < SAME).sort((m, n) => Math.abs(m.f - f) - Math.abs(n.f - f))[0];
      }
      if (line.length) lines.push(line);
    }
    return lines;
  }
}

/** Trecho sem marca até este tanto, entre dois marcados, fecha junto. */
const BRIDGE = 3;
/** Quanto a parede segue adiante da última marca enquanto a beirada estiver à vista: até a parede vizinha, ou até aqui. */
const RUN_ON = 5;
/** Quanto a parede reta pode se afastar da beirada em degraus: para dentro da sala, e para fora, onde não atrapalha tiro nenhum. */
const SLACK = 0.3;
const SLACK_OUT = 0.9;
/** Sem vizinha para copiar a altura. */
const ALONE = 3.4;
/** Nada passa disto acima do piso. */
const TALLEST = 7;

/** As paredes que fecham as beiradas marcadas. */
function wallsFor(rims: Rims, columns: Columns, solid: RayTree): Wall[] {
  const out: Wall[] = [];
  const exposed = (e: Rim) => {
    const [x, z] = [(e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2];
    return [1.2, EYE, 2.1].some((h) => solid.clear(x - e.a * 1.4, e.f + h, z - e.b * 1.4, x + e.a * 0.05, e.f + h, z + e.b * 0.05));
  };
  for (const line of rims.chains()) {
    const n = line.length;
    if (!line.some((e) => e.count)) continue;
    const closed = n > 8 && line[0].from === line[n - 1].to;
    const on = line.map((e) => e.count > 0);
    const at = (v: number) => (closed ? ((v % n) + n) % n : v);
    const ok = (v: number) => closed || (v >= 0 && v < n);
    // Buraco pequeno entre dois trechos marcados.
    const gap = Math.round(BRIDGE / GRID);
    for (let v = 0; v < n; v++) {
      if (!line[v].count || (ok(v + 1) && line[at(v + 1)].count)) continue;
      let w = 1;
      while (w <= gap && ok(v + w) && !line[at(v + w)].count) w++;
      if (w <= gap && ok(v + w)) for (let u = 1; u < w; u++) on[at(v + u)] = true;
    }
    const marked = [...on];
    // Segue até encostar na vizinha.
    const far = Math.round(RUN_ON / GRID);
    for (let v = 0; v < n; v++) for (const dir of [1, -1]) {
      if (!marked[v] || !ok(v + dir) || marked[at(v + dir)]) continue;
      let w = 1;
      while (w <= far && ok(v + dir * w) && !marked[at(v + dir * w)] && exposed(line[at(v + dir * w)])) w++;
      const stop = w > far ? Math.round(1 / GRID) : w;
      for (let u = 1; u < stop && ok(v + dir * u); u++) on[at(v + dir * u)] = true;
    }
    if (on.every(Boolean)) { out.push(...raise(line, closed, columns, solid)); continue; }
    // Começa a volta fechada numa beirada sem parede, para nenhum trecho sair partido.
    const shift = closed ? on.indexOf(false) : 0;
    for (let v = 0; v < n;) {
      if (!on[at(v + shift)]) { v++; continue; }
      const part: Rim[] = [];
      while (v < n && on[at(v + shift)]) part.push(line[at(v++ + shift)]);
      if (part.length * GRID >= 0.5) out.push(...raise(part, false, columns, solid));
    }
  }
  return out;
}

/** De uma fila de beiradas, a parede: pontos em linha reta e a altura de cada pano. */
function raise(line: Rim[], closed: boolean, columns: Columns, solid: RayTree): Wall[] {
  const points = [line[0].p, ...line.map((e) => e.q)];
  const keep = new Set([0, points.length - 1]);
  /** O pano entre dois pontos fica todo sobre o vazio, longe de qualquer piso daquela altura? */
  const stands = (p: number[], q: number[], part: Rim[]) => {
    const f = Math.max(...part.map((e) => e.f));
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / GRID);
    for (let v = 0; v <= n; v++) {
      const [i, k] = [columns.i(p[0] + ((q[0] - p[0]) * v) / n), columns.k(p[1] + ((q[1] - p[1]) * v) / n)];
      for (let c = -2; c <= 2; c++) for (let d = -2; d <= 2; d++) if (Math.hypot(c, d) * GRID < 0.6 && columns.at(i + c, k + d) <= f + BODY) return false;
    }
    return true;
  };
  const split = (a: number, b: number) => {
    let [far, at] = [1, -1];
    const [dx, dz] = [points[b][0] - points[a][0], points[b][1] - points[a][1]];
    const long = Math.hypot(dx, dz);
    for (let n = a + 1; n < b; n++) {
      const [x, z] = [points[n][0] - points[a][0], points[n][1] - points[a][1]];
      // Positivo: a beirada fica do lado da sala, e a reta passa por fora dela.
      const off = long < 1e-6 ? -Math.hypot(x, z) : (x * dz - z * dx) / long;
      const away = off > 0 ? off / SLACK_OUT : -off / SLACK;
      if (away > far) [far, at] = [away, n];
    }
    // A reta que corta caminho por cima de um piso fecharia uma passagem.
    if (at < 0 && b - a > 2 && !stands(points[a], points[b], line.slice(a, b))) at = (a + b) >> 1;
    if (at < 0) return;
    keep.add(at);
    split(a, at);
    split(at, b);
  };
  if (closed) { const half = points.length >> 1; keep.add(half); split(0, half); split(half, points.length - 1); } else split(0, points.length - 1);
  const stops = [...keep].sort((a, b) => a - b);
  const low = Math.min(...line.map((e) => e.f));
  const high = stops.slice(1).map((b, v) => topOf(line.slice(stops[v], b), columns, solid));
  // Degrau pequeno entre dois panos vizinhos parece erro: fica o mais alto.
  for (let turn = 0; turn < 3; turn++) for (let v = 1; v < high.length; v++) if (Math.abs(high[v] - high[v - 1]) < 1.2) high[v] = high[v - 1] = Math.max(high[v], high[v - 1]);
  return [{ points: stops.map((s) => [...points[s]] as [number, number]), low, high, closed }];
}

/** Até onde o pano sobe: o teto, o fundo do prédio que ficava no ar atrás dele, ou o topo da parede ao lado. */
function topOf(part: Rim[], columns: Columns, solid: RayTree): number {
  const f = Math.max(...part.map((e) => e.f));
  const need = Math.max(...part.map((e) => (Number.isFinite(e.top) ? e.top : e.f + 2))) + 0.35;
  // Embaixo de um piso, para nele: mais alta, brotaria no meio da sala de cima.
  const lid = Math.min(...part.map((e) => Math.min(columns.at(e.i, e.k), columns.at(e.i + e.a, e.k + e.b)))) + 0.05;
  const cap = Math.min(lid, f + TALLEST);
  let [roof, hung, side] = [0, 0, 0];
  let roofs = 0;
  for (const e of part) {
    const [x, z] = [(e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2];
    const up = solid.hit(x, e.f + BODY, z, x, e.f + TALLEST + 1, z);
    if (up !== null) { roofs++; roof = Math.max(roof, e.f + BODY + up * (TALLEST + 1 - BODY)); }
    // O que paira atrás, a até 15 m, esconde-se atrás da parede.
    for (let r = 1; r <= 60; r++) {
      const low = columns.at(e.i + e.a * r, e.k + e.b * r);
      if (low === Infinity) continue;
      if (low > e.f + BODY) hung = Math.max(hung, low);
      break;
    }
  }
  for (const [e, dir] of [[part[0], -1], [part[part.length - 1], 1]] as const) {
    const [x, z] = dir < 0 ? e.p : e.q;
    let top = 0;
    for (let h = BODY; h <= TALLEST + 1; h += 0.25) {
      let any = false;
      for (let q = 0; q < 12 && !any; q++) any = !solid.clear(x, e.f + h, z, x + Math.cos((q * Math.PI) / 6) * 1.3, e.f + h, z + Math.sin((q * Math.PI) / 6) * 1.3);
      if (any) top = e.f + h; else if (h > 2.2) break;
    }
    if (top > e.f + 2.2) side = side ? Math.min(side, top) : top;
  }
  if (roofs > part.length / 2) return Math.min(lid, Math.max(need, roof + 0.05));
  const wish = Math.max(hung ? hung + 0.15 : 0, side || (hung ? 0 : f + ALONE));
  return Math.min(lid, Math.max(need, Math.min(cap, wish)));
}

const THICK = 0.35;
/** Quanto a parede posta à mão desce abaixo do piso. Mais fundo, a vestimenta não acha o pé dela e a trata como andar de cima. */
export const SHALLOW = 0.6;

/** Triângulos da parede, com o plano de cada um: frente, topo, costas e pontas. `sink`: quanto ela desce abaixo do piso. */
export function meshOf({ points, low, high, closed, thick = THICK }: Wall, sink = 1.2): { tris: number[]; plane: number }[] {
  const n = points.length - 1;
  const base = low - sink;
  const dir = (v: number): [number, number] => {
    const [a, b] = [points[v], points[v + 1]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  };
  const front = points.map((p) => [...p] as [number, number]);
  // As pontas soltas entram na parede vizinha.
  if (!closed) {
    const [a, b] = [dir(0), dir(n - 1)];
    front[0] = [front[0][0] - a[0] * 0.3, front[0][1] - a[1] * 0.3];
    front[n] = [front[n][0] + b[0] * 0.3, front[n][1] + b[1] * 0.3];
  }
  const back = front.map((p, v): [number, number] => {
    const before = v > 0 ? dir(v - 1) : closed ? dir(n - 1) : dir(0);
    const after = v < n ? dir(v) : closed ? dir(0) : dir(n - 1);
    // Fora fica à direita de quem segue a fila.
    let [ox, oz] = [before[1] + after[1], -(before[0] + after[0])];
    const long = Math.hypot(ox, oz) || 1;
    const push = Math.min(2, 1 / Math.max(0.35, (ox * after[1] - oz * after[0]) / long)) * thick;
    [ox, oz] = [(ox / long) * push, (oz / long) * push];
    return [p[0] + ox, p[1] + oz];
  });
  const out: { tris: number[]; plane: number }[] = [];
  let plane = 0;
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { out.push({ tris: [...a, ...b, ...c], plane }, { tris: [...a, ...c, ...d], plane }); plane++; };
  for (let v = 0; v < n; v++) {
    const [p, q, r, s, y] = [front[v], front[v + 1], back[v], back[v + 1], high[v]];
    quad([p[0], base, p[1]], [q[0], base, q[1]], [q[0], y, q[1]], [p[0], y, p[1]]);
    quad([p[0], y, p[1]], [q[0], y, q[1]], [s[0], y, s[1]], [r[0], y, r[1]]);
    quad([s[0], base, s[1]], [r[0], base, r[1]], [r[0], y, r[1]], [s[0], y, s[1]]);
    // Onde o pano seguinte é mais baixo, e nas pontas soltas, a grossura aparece.
    const after = v < n - 1 ? high[v + 1] : closed ? high[0] : base;
    const before = v > 0 ? high[v - 1] : closed ? high[n - 1] : base;
    if (after < y - 0.01) quad([q[0], after, q[1]], [s[0], after, s[1]], [s[0], y, s[1]], [q[0], y, q[1]]);
    if (before < y - 0.01) quad([r[0], before, r[1]], [p[0], before, p[1]], [p[0], y, p[1]], [r[0], y, r[1]]);
  }
  return out;
}

/** Quantas voltas de marcar e fechar. A segunda pega a linha que passava por cima da primeira parede. */
const TURNS = 5;

/** Do olho para o horizonte: quantas direções, e até onde. */
const TURN = 48;
const AWAY = 90;

interface Closing { walls: Wall[]; tris: { tris: number[]; plane: number }[]; before: number; after: number; clear: number; open: [before: number, after: number] }

interface ClosingInput {
  /** Nove números por triângulo. */
  tris: ArrayLike<number>;
  /** x, y, z de cada casa andável. */
  feet: ArrayLike<number>;
  /** O pé de cada casa em que se joga. */
  played: Eye[];
  /** Os olhos sorteados entre elas. */
  eyes: Eye[];
  /** Corta os pares que a engine já não vê. */
  may?: (a: number, b: number) => boolean;
  /** Fecha também o que dá para fora do mapa. Sem isto só fecha o que mostra outro lugar de jogo, e o horizonte fica à vista. */
  whole?: boolean;
  /** Paredes já desenhadas: põe estas e confere, sem procurar outras. */
  placed?: Wall[];
}

/** Fecha o mapa: marca por onde as linhas saem, levanta as paredes e confere, até nada mais passar. */
export function closeWalls({ tris, feet, played, eyes, may, whole = false, placed }: ClosingInput): Closing {
  const columns = new Columns(tris, feet);
  const solid = new RayTree(tris);
  const { lines, clear } = falseLines(columns, (...r) => solid.clear(...r), eyes, may);
  const horizon: [Eye, Eye][] = [];
  if (whole) eyes.forEach((p, n) => {
    for (let q = 0; q < TURN; q++) {
      const a = ((q + (n % 7) / 7) / TURN) * 2 * Math.PI;
      const far = { x: p.x + Math.cos(a) * AWAY, y: p.y, z: p.z + Math.sin(a) * AWAY };
      if (solid.clear(p.x, p.y, p.z, far.x, far.y, far.z)) horizon.push([p, far]);
    }
  });
  let left = [...lines, ...horizon];
  let walls: Wall[] = [];
  let made: { tris: number[]; plane: number }[] = [];
  const raiseAll = (next: Wall[], sink?: number) => {
    walls = next;
    made = walls.flatMap((w) => meshOf(w, sink));
    const extra = new RayTree(made.flatMap((t) => t.tris));
    left = left.filter(([p, q]) => extra.clear(p.x, p.y, p.z, q.x, q.y, q.z));
  };
  if (placed) raiseAll(placed, SHALLOW);
  else {
    const rims = new Rims(columns, played);
    for (let turn = 0; turn < TURNS && left.length; turn++) {
      rims.mark(left);
      const had = left.length;
      raiseAll(wallsFor(rims, columns, solid));
      if (left.length === had) break;
    }
  }
  const out = new Set(horizon);
  const still = left.filter((l) => out.has(l)).length;
  return { walls, tris: made, before: lines.length, after: left.length - still, clear, open: [horizon.length, still] };
}
