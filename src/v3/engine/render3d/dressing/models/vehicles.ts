// Veículos velhos: sedã, picape e van. A lataria é uma malha só, feita de seções ao longo do comprimento, com vinco, arco de
// roda e canto redondo; a cabine é um anel de colunas e vidros recuados. Origem no centro da base, frente para +Z.
import * as THREE from 'three';
import type { Kit, Paint, Rand, Vec3 } from '../kit.ts';
import { tyre } from './crates.ts';
import { aged, boards, disc, grid, noise, off, pick, Quads, rect, ribbon, sheet, slab, smooth, stud, sweep, turned, vary } from './shapes.ts';
import type { Aging, P2, Tint } from './shapes.ts';

const TURN = Math.PI / 2;
const CHROME = '#a9a69d';
const BLACK = '#1b1a18';

/** Coluna da cabine: pé e topo em [x, z]; `kind` é o painel que vai dela até a próxima. */
interface Post { b: P2; r: P2; kind: 'glass' | 'body' }

interface Shell {
  L: number;
  W: number;
  /** Raio e largura do pneu, eixos da frente e de trás, raio da caixa de roda. */
  tyre: number;
  wide: number;
  axles: P2;
  arch: number;
  rocker: number;
  crease: number;
  /** Altura do capô, da cintura e da traseira: pontos [z, y] de trás para a frente. */
  top: readonly P2[];
  crown: number;
  /** Raio do canto em planta, na frente e atrás. */
  corner: P2;
  cabin: { belt: number; roof: number; crown: number; pane: P2; posts: readonly Post[] };
  /** De onde a onde, em z, o topo da lataria não existe (debaixo da cabine ou caçamba). */
  open: P2;
}

/** Curva suave por pontos, sem passar do ponto. */
function along(points: readonly P2[], x: number): number {
  const n = points.length;
  if (x <= points[0][0]) return points[0][1];
  if (x >= points[n - 1][0]) return points[n - 1][1];
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]);
  const lean = (i: number) => (i === 0 ? slope(0) : i === n - 1 ? slope(n - 2) : slope(i - 1) * slope(i) <= 0 ? 0 : (2 * slope(i - 1) * slope(i)) / (slope(i - 1) + slope(i)));
  const i = points.findIndex((p) => p[0] >= x) - 1;
  const [a, b] = [points[i], points[i + 1]];
  const h = b[0] - a[0];
  const t = (x - a[0]) / h;
  return a[1] * (1 + 2 * t) * (1 - t) ** 2 + lean(i) * h * t * (1 - t) ** 2 + b[1] * t * t * (3 - 2 * t) + lean(i + 1) * h * t * t * (t - 1);
}

const ROWS = 21;

/** Lataria de baixo: cada seção tem 21 pontos, da borda de baixo da esquerda, por cima, até a da direita. */
class Body {
  readonly stations: number[];
  readonly s: Shell;

  /** `coarse` = menos seções, para lataria que divide o orçamento com carroceria. */
  constructor(s: Shell, extra: readonly number[] = [], coarse = false) {
    this.s = s;
    const end = s.L / 2;
    const must = [
      ...(coarse ? [0, 0.025, 0.1] : [0, 0.012, 0.045, 0.11]).flatMap((d) => [end - d, d - end]),
      ...s.axles.flatMap((z) => (coarse ? [-1.004, -0.92, -0.7, -0.38, 0, 0.38, 0.7, 0.92, 1.004] : [-1.004, -0.975, -0.8, -0.45, 0, 0.45, 0.8, 0.975, 1.004]).map((k) => z + s.arch * k)),
      ...extra,
    ].filter((z) => Math.abs(z) <= end);
    const list = [...new Set(must)].sort((a, b) => a - b);
    // Trecho comprido ganha cortes: a luz é gravada por vértice.
    for (let i = list.length - 2; i >= 0; i--) {
      const n = Math.ceil((list[i + 1] - list[i]) / (coarse ? 0.6 : 0.4));
      for (let k = n - 1; k > 0; k--) list.splice(i + 1, 0, list[i] + ((list[i + 1] - list[i]) * k) / n);
    }
    this.stations = list.filter((z, i) => i === 0 || i === list.length - 1 || z - list[i - 1] > 0.004);
  }

  get hub(): number {
    return this.s.tyre + 0.015;
  }

  foot(z: number): number {
    const { axles, arch, rocker, L } = this.s;
    let y = rocker + 0.05 * smooth(Math.max(...axles.map(Math.abs)) + arch, L / 2, Math.abs(z));
    for (const a of axles) if (Math.abs(z - a) < arch) y = Math.max(y, this.hub + Math.sqrt(arch * arch - (z - a) ** 2));
    return y;
  }

  half(z: number): number {
    const { W, L, axles, corner } = this.s;
    const r = corner[z > 0 ? 0 : 1];
    const d = L / 2 - Math.abs(z);
    const cut = d < r ? r - Math.sqrt(Math.max(0, r * r - (r - d) ** 2)) : 0;
    return (W / 2) * (1 - 0.028 * smooth(z > 0 ? axles[0] - 0.4 : Math.min(-axles[1] - 0.2, L / 2 - 0.05), L / 2, Math.abs(z))) - cut;
  }

  section(z: number): Vec3[] {
    const { rocker, crease, top, crown, L, axles, arch } = this.s;
    const [hw, foot] = [this.half(z), this.foot(z)];
    const d = L / 2 - Math.abs(z);
    const T = along(top, z) - (d < 0.05 ? 0.05 - Math.sqrt(Math.max(0, 0.0025 - (0.05 - d) ** 2)) : 0);
    const c = Math.min(crease, T - 0.075);
    const side = (y: number): number => {
      const t = Math.min(1, Math.max(0, (y - rocker) / (c - rocker)));
      // Aba do paralama saltada em volta do arco.
      const flare = axles.reduce((sum, a) => { const far = Math.hypot(z - a, y - this.hub); return y > this.hub - 0.1 ? Math.max(sum, 0.016 * (1 - smooth(arch, arch + 0.075, far))) : sum; }, 0);
      return hw * (0.93 + 0.07 * (1 - (1 - t) ** 2.4)) * 0.992 + flare;
    };
    const low = c - 0.012;
    const row = (t: number): P2 => { const y = foot + (low - foot) * t; return [side(y), y]; };
    const half: P2[] = [
      [side(foot) - 0.032, foot + 0.004], [side(foot), foot], row(0.22), row(0.6), [side(low), low], [hw * 1.003, c + 0.012],
      [hw * 0.982, T - 0.04], [hw * 0.945, T - 0.008], [hw * 0.8, T + crown * 0.3], [hw * 0.42, T + crown * 0.82], [0, T + crown],
    ];
    return [...half.map(([x, y]) => [-x, y, z] as Vec3), ...half.slice(0, -1).reverse().map(([x, y]) => [x, y, z] as Vec3)];
  }

  /** Ponto e normal da lataria na posição z e na linha j (pode ser quebrada). Da direita: j de 11 a 20. */
  at(z: number, j: number): { p: Vec3; out: Vec3 } {
    const spot = (zz: number, jj: number) => {
      const row = this.section(zz);
      const k = Math.min(ROWS - 1.000001, Math.max(0, jj));
      return new THREE.Vector3(...row[Math.floor(k)]).lerp(new THREE.Vector3(...row[Math.floor(k) + 1]), k - Math.floor(k));
    };
    const out = spot(z + 0.01, j).sub(spot(z - 0.01, j)).cross(spot(z, j + 0.1).sub(spot(z, j - 0.1))).normalize();
    return { p: spot(z, j).toArray(), out: out.toArray() };
  }

  /** Pontos [z, linha] viram uma fita sobre a lataria: fresta de porta, friso. `s` = 1 direita, -1 esquerda. */
  strip(kit: Kit, finish: 'cloth' | 'steel' | 'rubber' | 'enamel', points: readonly P2[], s: number, wide: number, color: Tint, thick = 0, lift = 0.0015): void {
    const on = points.map(([z, j]) => this.at(z, s > 0 ? ROWS - 1 - j : j));
    kit.add(finish, ribbon(on.map((o) => o.p), on.map((o) => o.out), wide, { thick, lift }), color, [0, 0, 0], { clean: finish === 'cloth' });
  }
}

/** Roda com pneu, aro de aço com furos e calota. Vai de y=0 (dentro) a y=`t` (fora). */
function wheel(kit: Kit, rand: Rand, R: number, t: number, rim: Tint, cap: Tint | null): void {
  tyre(kit, rand, R, t, { road: true, plain: true, segs: 18, rim: 0.62, tone: '#232120' });
  const r = R * 0.62;
  const dish: [number, number, number][] = [[r + 0.013, 0.89, 0.9], [r - 0.004, 0.935, 1.15], [r - 0.02, 0.8, 0.7], [r * 0.84, 0.6, 0.55], [r * 0.58, 0.72, 1.02], [0.0001, 0.75, 0.92]];
  kit.add('paint', turned(dish.map(([a, y]) => [a, y * t] as P2), 13, undefined, { shade: (_, v) => dish[Math.round(v * (dish.length - 1))][2] }), rim, [0, 0, 0], { keepUv: true });
  const holes = new Quads();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const p = (da: number, k: number): Vec3 => [Math.cos(a + da) * r * k, t * (0.6 + (0.84 - k) * 0.42) + 0.0015, Math.sin(a + da) * r * k];
    holes.face([p(-0.13, 0.66), p(0.13, 0.66), p(0.17, 0.79), p(-0.17, 0.79)], [0, 1, 0], [[0, 0], [0.03, 0], [0.03, 0.03], [0, 0.03]]);
  }
  kit.add('cloth', holes.geometry(), '#0d0c0b', [0, 0, 0], { clean: true });
  if (cap !== null) kit.add('steel', turned([[r * 0.5, t * 0.735], [r * 0.5, t * 0.8], [r * 0.44, t * 0.87], [r * 0.2, t * 0.93], [0.0001, t * 0.94]], 11), cap, [0, 0, 0], { keepUv: true });
  else for (let i = 0; i < 5; i++) kit.add('steel', stud(0.013, 0.016, 5), '#6f6b62', [Math.cos(i * 1.257) * r * 0.34, t * 0.745, Math.sin(i * 1.257) * r * 0.34], { turn: [-TURN, 0, 0] });
}

/** Tambor de freio enferrujado, para carro sem roda. */
function drumHub(kit: Kit, R: number): void {
  kit.add('rust', turned([[R, 0], [R, 0.05], [R * 0.92, 0.062], [R * 0.42, 0.066], [R * 0.4, 0.1], [R * 0.3, 0.108], [0.0001, 0.108]], 14), '#5a4031', [0, 0, 0], { keepUv: true });
  for (let i = 0; i < 4; i++) kit.tube('steel', 0.008, 0.008, 0.035, '#6b5f52', [Math.cos(i * TURN + 0.4) * R * 0.66, 0.08, Math.sin(i * TURN + 0.4) * R * 0.66], { sides: 5 });
}

/** Pilha de tijolo que segura o carro. */
function brickPile(kit: Kit, rand: Rand, x: number, z: number, h: number): void {
  const n = Math.max(2, Math.round(h / 0.062));
  const tall = h / n;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const across = i % 2 === 1;
    kit.box('carved', across ? [0.11, tall - 0.003, 0.23] : [0.23, tall - 0.003, 0.11], vary(rand, '#9a5a3f', 0.16, 0.012), [x + (across ? s * 0.059 : 0) + off(rand, 0.006), tall * (i + 0.5), z + (across ? 0 : s * 0.059) + off(rand, 0.006)], { bevel: 0.005, turn: [0, off(rand, 0.06), 0], shift: rand() * 2 });
  }
}

export interface VehicleOptions {
  tone?: Tint;
  /** Sem roda, em cima de tijolo. */
  wheels?: boolean;
  /** Ferrugem de 0 a 1. */
  rust?: number;
  /** Antena de chicote. */
  antenna?: boolean;
  /** Bagageiro no teto. */
  rack?: boolean;
  aging?: Aging;
}

interface Look { color: THREE.Color; paint: Paint; glass: Paint }

/** Cabine: colunas, vidros recuados com borracha, calha e teto. */
function cabin(kit: Kit, s: Shell, look: Look): void {
  const { belt, roof, crown, pane: [v0, v1], posts } = s.cabin;
  // Volta inteira: frente, direita, trás, esquerda.
  const right = posts.map((p) => p);
  const ring: Post[] = [...right, ...right.slice(1, -1).reverse().map((p) => ({ ...p, b: [-p.b[0], p.b[1]] as P2, r: [-p.r[0], p.r[1]] as P2 }))];
  const n = ring.length;
  // Na volta da esquerda o painel é o do vizinho espelhado.
  const kinds = ring.map((p, i) => (i < right.length - 1 ? p.kind : right[(n - i - 1) % right.length].kind));
  const spot = (i: number, v: number): THREE.Vector3 => {
    const k = ((i % n) + n) % n;
    const [a, b] = [ring[Math.floor(k) % n], ring[(Math.floor(k) + 1) % n]];
    const t = k - Math.floor(k);
    const p = (q: Post) => new THREE.Vector3(q.b[0] + (q.r[0] - q.b[0]) * v, belt - 0.012 + (roof - belt + 0.012) * v, q.b[1] + (q.r[1] - q.b[1]) * v);
    return p(a).lerp(p(b), t);
  };
  const rows = [0, v0, v1, 1];
  const hard = ring.map((_, i) => i).filter((i) => kinds[i] !== kinds[(i - 1 + n) % n]);
  kit.add('enamel', grid(ring.map((_, i) => rows.map((v) => spot(i, v).toArray() as Vec3)), { loop: true, hardCols: hard, skip: (i, j) => j === 1 && kinds[i] === 'glass', shade: (_, j) => (j === 0 ? 0.8 : 1) }), look.color, [0, 0, 0], { paint: look.paint });
  // Teto: calha, curva e pano, abaulado para o centro.
  const middle = (ring[0].r[1] + ring[right.length - 1].r[1]) / 2;
  const inner = (p: Post, k: number, up: number): Vec3 => [p.r[0] * k, roof + up, middle + (p.r[1] - middle) * (0.35 + 0.65 * k)];
  kit.add('enamel', grid(ring.map((p) => [inner(p, 1, 0), inner(p, 0.955, crown * 0.42), inner(p, 0.82, crown * 0.72), inner(p, 0.45, crown * 0.96), inner(p, 0, crown)]), { loop: true }), look.color, [0, 0, 0], { paint: look.paint });
  const solid = hard.length ? ring.map((_, i) => i).filter((i) => i >= 2 && i <= right.length - 2) : [];
  for (const m of [1, -1]) {
    const line = solid.map((i) => { const p = ring[i]; return [m * (p.r[0] + 0.003), roof - 0.012, p.r[1]] as Vec3; });
    kit.add('enamel', ribbon(line, line.map(() => [m, 0.35, 0] as Vec3), 0.02, { thick: 0.012, lift: 0 }), look.color, [0, 0, 0], { shade: 0.9, paint: look.paint });
  }
  // Vidros: cada grupo de painéis seguidos é uma peça curva, recuada, com borracha em volta.
  for (let i = 0; i < n; i++) {
    if (kinds[i] !== 'glass' || (kinds[(i - 1 + n) % n] === 'glass')) continue;
    let end = i;
    while (kinds[end % n] === 'glass') end++;
    const size = (a: number, b: number, v: number) => spot(a, v).distanceTo(spot(b, v));
    const [e0, e1] = [0.02 / size(i, i + 1, 0.5), 0.02 / size(end - 1, end, 0.5)];
    const tall = spot(i + 0.5, v0).distanceTo(spot(i + 0.5, v1));
    const [g0, g1] = [v0 + ((v1 - v0) * 0.02) / tall, v1 - ((v1 - v0) * 0.022) / tall];
    const cols = [i + e0, ...Array.from({ length: end - i - 1 }, (_, k) => i + 1 + k), end - e1];
    if (cols.length === 2) cols.splice(1, 0, (cols[0] + cols[1]) / 2);
    const out = (c: number): THREE.Vector3 => { const [a, b] = [Math.max(i, c - 0.3), Math.min(end, c + 0.3)]; return spot(b, 0.5).sub(spot(a, 0.5)).cross(spot(c, 0.8).sub(spot(c, 0.2))).normalize(); };
    const sunk = (c: number, v: number): Vec3 => spot(c, v).addScaledVector(out(c), -0.012).toArray();
    kit.add('glass', grid(cols.map((c) => [g0, g0 + (g1 - g0) * 0.35, g0 + (g1 - g0) * 0.7, g1].map((v) => sunk(c, v)))), '#20282a', [0, 0, 0], { clean: true, paint: look.glass });
    const q = new Quads();
    const flat: P2[] = [[0, 0], [0.02, 0], [0.02, 0.02], [0, 0.02]];
    const open = [i, ...cols.slice(1, -1), end];
    for (let k = 0; k < cols.length - 1; k++) for (const [v, g] of [[v0, g0], [v1, g1]]) {
      const normal = out((cols[k] + cols[k + 1]) / 2).toArray() as Vec3;
      q.face([spot(open[k], v).toArray(), spot(open[k + 1], v).toArray(), sunk(cols[k + 1], g), sunk(cols[k], g)], normal, flat);
    }
    for (const [c, g] of [[i, cols[0]], [end, cols[cols.length - 1]]]) q.face([spot(c, v0).toArray(), spot(c, v1).toArray(), sunk(g, g1), sunk(g, g0)], out(g).toArray() as Vec3, flat);
    kit.add('rubber', q.geometry(), BLACK, [0, 0, 0], { keepUv: true, clean: true });
  }
}

/** Para-choque que dobra nos cantos, com friso de borracha e batentes. Frente em +Z; `end` = distância até a ponta do carro. */
function bumper(kit: Kit, hw: number, end: number, y: number, color: Tint, { tall = 0.12, wrap = 0.34, stops = true, finish = 'steel' as 'steel' | 'enamel' } = {}): void {
  const half: P2[] = [[hw + 0.012, -(end - wrap)], [hw + 0.014, -(end - 0.1)], [hw - 0.03, -(end + 0.005)], [hw - 0.13, -(end + 0.05)], [hw * 0.45, -(end + 0.068)]];
  const path: P2[] = [...half, [0, -(end + 0.074)], ...half.slice().reverse().map(([x, z]) => [-x, z] as P2)];
  const t = tall / 2;
  const profile: P2[] = [[-0.02, t], [0.014, t], [0.03, t * 0.72], [0.034, 0], [0.03, -t * 0.72], [0.014, -t], [-0.02, -t]];
  kit.add(finish, sweep(profile, path, { caps: true, shades: [0.8, 1.1, 1.05, 1, 0.9, 0.7, 0.5] }), color, [0, y, 0], { turn: [-TURN, 0, 0], keepUv: true });
  kit.add('rubber', sweep([[0.03, 0.016], [0.045, 0.012], [0.045, -0.012], [0.03, -0.016]], path), BLACK, [0, y, 0], { turn: [-TURN, 0, 0], keepUv: true });
  if (stops) for (const s of [-1, 1]) kit.box('rubber', [0.05, tall + 0.035, 0.055], BLACK, [s * hw * 0.42, y, end + 0.092], { bevel: 0.014 });
}

/** Farol redondo ou quadrado, com aro cromado e lente. */
function headlamp(kit: Kit, x: number, y: number, z: number, w: number, h: number, round: boolean): void {
  if (round) {
    const r = h / 2;
    kit.group([x, y, z], [TURN, 0, 0], () => {
      kit.add('steel', turned([[r + 0.014, -0.01], [r + 0.014, 0.012], [r + 0.004, 0.022], [r - 0.006, 0.012]], 16), CHROME, [0, 0, 0], { keepUv: true });
      kit.add('glass', turned([[r - 0.004, 0.008], [r * 0.8, 0.021], [r * 0.45, 0.03], [0.0001, 0.034]], 14, undefined, { shade: (u, v) => (v < 0.1 ? 0.35 : Math.round(u * 14) % 2 ? 0.75 : 1.08) }), '#8d9693', [0, 0, 0], { keepUv: true, clean: true });
    });
    return;
  }
  const lens = (u: number, v: number): Vec3 => [x + (u - 0.5) * w, y + (v - 0.5) * h, z + 0.008 + 0.02 * (1 - (2 * u - 1) ** 4) * (1 - (2 * v - 1) ** 4)];
  kit.add('glass', grid(Array.from({ length: 13 }, (_, i) => [0, 0.2, 0.8, 1].map((v) => lens(i / 12, v))), { shade: (i, j) => (j === 0 || j === 3 || i === 0 || i === 12 ? 0.35 : i % 2 ? 0.72 : 1.1) }), '#8d9693', [0, 0, 0], { clean: true });
  const ring: P2[] = [[x - w / 2, y - h / 2], [x - w / 2, y + h / 2], [x + w / 2, y + h / 2], [x + w / 2, y - h / 2]];
  kit.add('steel', sweep([[-0.004, 0], [-0.004, 0.018], [0.004, 0.024], [0.012, 0.018], [0.014, 0]], ring, { closed: true }), CHROME, [0, 0, z], { keepUv: true });
}

function plate(kit: Kit, rand: Rand, x: number, y: number, z: number): void {
  kit.add('enamel', slab(rect(0.42, 0.11), 0.004, 0.002, { edge: 0.6 }), '#cdc8b6', [x, y, z], { turn: [0, 0, off(rand, 0.02)] });
  kit.add('enamel', slab(rect(0.3, 0.05), 0.0006, 0, { thin: true }), '#8c8878', [x, y, z + 0.004], { clean: true });
}

/** Lataria com a frente e a traseira fechadas. */
function skin(kit: Kit, body: Body, { color, paint }: Look): void {
  const { s, stations: z } = body;
  const inside = (i: number) => z[i] >= s.open[0] - 1e-6 && z[i + 1] <= s.open[1] + 1e-6;
  kit.add('enamel', grid(z.map((at) => body.section(at)), { hardRows: [1, 4, 5, 15, 16, 19], skip: (i, j) => inside(i) && j >= 8 && j < 12, shade: (_, j) => (j === 0 || j === 20 ? 0.45 : j === 4 || j === 16 ? 0.86 : 1) }), color, [0, 0, 0], { paint });
  for (const m of [1, -1]) {
    const levels = body.section((m * s.L) / 2).slice(1, 11);
    const cols = [0, 0.25, 0.5, 0.75, 1].map((k) => levels.map(([x, y, at], j) => [x * (1 - k * 2), y, at + m * 0.012 * Math.sin(k * Math.PI) * (j < 9 ? 1 : 0)] as Vec3));
    kit.add('enamel', grid(cols, { flip: m < 0, hardRows: [3, 4] }), color, [0, 0, 0], { paint });
  }
}

/** Caixas de roda de um eixo, dos dois lados. */
function well(kit: Kit, { s, hub }: Body, a: number, bottom: number, inner: number): void {
  for (const m of [-1, 1]) {
    const q = new Quads();
    const arc = Array.from({ length: 9 }, (_, i) => (i / 8) * Math.PI).map((t) => [Math.cos(t) * s.arch, Math.sin(t) * s.arch] as P2);
    for (let i = 0; i < 8; i++) {
      const [p, r] = [arc[i], arc[i + 1]];
      const at = ([u, v]: P2, x: number): Vec3 => [m * x, hub + v, a + u];
      const in2 = (([u, v]: P2): Vec3 => [0, -v, -u]);
      q.face([at(p, s.W / 2 - 0.02), at(r, s.W / 2 - 0.02), at(r, inner), at(p, inner)], [in2(p), in2(r), in2(r), in2(p)], [[0, 0], [0.1, 0], [0.1, 0.3], [0, 0.3]]);
      q.face([at(p, inner), at(r, inner), [m * inner, hub, a]], [m, 0, 0], [[0, 0], [0.1, 0], [0.1, 0.3]], 0.7);
    }
    kit.add('cloth', q.geometry(), '#12110f', [0, 0, 0], { keepUv: true, clean: true });
    kit.box('cloth', [0.02, hub - bottom + 0.1, s.arch * 2], '#12110f', [m * (inner - 0.01), (hub + bottom) / 2, a], { bevel: 0, clean: true });
  }
}

/** Tudo que os três têm em comum. `doors` = frestas verticais em z; `face` = altura da grade. */
function carcass(kit: Kit, rand: Rand, s: Shell, { tone, wheels = true, rust = 0.75, aging }: VehicleOptions, more: { doors: readonly number[]; hood: boolean; trunk: boolean; rim: Tint; cap: Tint | null; moulding: boolean; tones: readonly Tint[] }): { body: Body; look: Look } {
  const road = aged(rand, aging ?? { dust: 0.24, dustColor: '#c0a67c', foot: 0.85, footHeight: 0.28, footColor: '#8d7352', blotch: 0.09 });
  const grime = aged(rand, { dust: 0.05, foot: 0.3, footHeight: 0.1, footColor: '#7a6346', blotch: 0.1 });
  kit.weather(road);
  const color = vary(rand, tone ?? pick(rand, more.tones), 0.05, 0.006);
  const seed = rand() * 60;
  const body = new Body(s, [...s.open, ...more.doors, s.open[0] - 0.03, s.open[1] + 0.03]);
  const [iron, pale] = [new THREE.Color('#5e2f16'), color.clone().lerp(new THREE.Color('#d8cfb8'), 0.5)];
  const paint: Paint = (at, n, c) => {
    // Sol queima o que olha para cima; ferrugem come a borda de baixo e o arco da roda.
    c.lerp(pale, 0.24 * Math.max(0, n.y) ** 2 * (0.4 + noise(at.x * 2 + seed, at.z * 2)));
    const near = Math.exp(-Math.max(0, at.y - body.foot(at.z)) / 0.05);
    const spot = noise(at.x * 7 + seed, at.y * 9, at.z * 7);
    c.lerp(iron, smooth(0.62, 0.86, spot * 0.72 + near * 0.42) * rust);
  };
  const film = new THREE.Color('#b59d76');
  const glass: Paint = (at, _, c) => { c.lerp(film, 0.015 + 0.13 * Math.exp(-(at.y - s.cabin.belt) / 0.09) + 0.045 * noise(at.x * 5 + seed, at.y * 5, at.z * 5)); };
  const look = { color, paint, glass };
  const z = body.stations;
  skin(kit, body, look);
  // Fundo e caixas de roda: escuro, para a luz não vazar.
  const [bottom, inner] = [s.rocker + 0.03, s.W / 2 - s.wide - 0.12];
  kit.add('cloth', sheet([[-s.W * 0.44, bottom, s.L / 2 - 0.12], [-s.W * 0.44, bottom, -s.L / 2 + 0.12], [s.W * 0.44, bottom, -s.L / 2 + 0.12], [s.W * 0.44, bottom, s.L / 2 - 0.12]].reverse() as unknown as [Vec3, Vec3, Vec3, Vec3], 2, 4), '#171512', [0, 0, 0], { clean: true });
  for (const a of s.axles) well(kit, body, a, bottom, inner);
  // Frestas de porta, capô e porta-malas; friso e maçaneta.
  const gap = '#12100e';
  for (const m of [1, -1]) {
    more.doors.forEach((d) => body.strip(kit, 'cloth', [[d, 1.2], [d, 2], [d, 3], [d, 4], [d, 5], [d, 6], [d, 7], [d, 7.7]], m, 0.008, gap));
    const [z0, z1] = [Math.min(...more.doors), Math.max(...more.doors)];
    const run = Array.from({ length: 9 }, (_, i) => z0 + ((z1 - z0) * i) / 8);
    body.strip(kit, 'cloth', run.map((d) => [d, 1.3] as P2), m, 0.007, gap);
    if (more.hood) body.strip(kit, 'cloth', z.filter((d) => d > s.open[1] + 0.02 && d < s.L / 2 - 0.02).map((d) => [d, 8] as P2), m, 0.009, gap);
    if (more.trunk) body.strip(kit, 'cloth', z.filter((d) => d < s.open[0] - 0.02 && d > 0.02 - s.L / 2).map((d) => [d, 8] as P2), m, 0.009, gap);
    if (more.moulding) {
      const [a, b] = s.axles;
      const line = Array.from({ length: 8 }, (_, i) => b + s.arch + 0.05 + ((a - b - s.arch * 2 - 0.1) * i) / 7);
      body.strip(kit, 'rubber', line.map((d) => [d, 3.35] as P2), m, 0.034, BLACK, 0.009, 0);
    }
  }
  cabin(kit, s, look);
  // Rodas, ou tambor e tijolo.
  kit.weather(grime);
  s.axles.forEach((a) => {
    for (const m of [-1, 1]) {
      const t = s.wide;
      const face = s.W / 2 - 0.018;
      if (wheels) kit.group([m * (face - t), s.tyre, a], [0, 0, m > 0 ? -TURN : TURN], () => kit.group([0, 0, 0], rand() * 6, () => wheel(kit, rand, s.tyre, t, more.rim, more.cap)));
      else {
        kit.group([m * (face - t * 0.8), body.hub, a], [0, 0, m > 0 ? -TURN : TURN], () => drumHub(kit, s.tyre * 0.44));
        brickPile(kit, rand, m * (s.W / 2 - 0.22), a - Math.sign(a) * (s.arch + 0.16), bottom);
      }
    }
  });
  kit.weather(road);
  if (!wheels) kit.tube('rust', 0.03, 0.03, s.W - 0.4, '#3f332a', [0, body.hub, s.axles[1]], { turn: [0, 0, TURN], sides: 6, open: true });
  return { body, look };
}

/** Maçaneta cromada em rebaixo escuro, sobre a lataria. */
function handle(kit: Kit, body: Body, z: number, j: number, m: number, color: Tint = CHROME): void {
  const { p, out } = body.at(z, m > 0 ? ROWS - 1 - j : j);
  const yaw = Math.atan2(out[0], out[2]);
  kit.group(p, [0, yaw, 0], () => {
    kit.add('cloth', slab(rect(0.13, 0.034), 0.001, 0, { thin: true }), '#15130f', [0, 0, 0.001], { clean: true });
    kit.box('steel', [0.125, 0.02, 0.012], color, [0, 0.004, 0.018], { bevel: 0.004, hide: '-z' });
    for (const e of [-1, 1]) kit.box('steel', [0.016, 0.018, 0.014], color, [e * 0.052, 0.003, 0.006], { bevel: 0, hide: '-z +z' });
    kit.add('steel', stud(0.007, 0.004, 5), color, [0.09, -0.004, 0.001]);
  });
}

function mirrorArm(kit: Kit, x: number, y: number, z: number, m: number, color: Tint, big = false): void {
  const [w, h] = big ? [0.15, 0.24] : [0.15, 0.095];
  kit.wire('steel', [[m * (x - 0.02), y - 0.06, z], [m * (x + 0.05), y - 0.035, z + 0.02], [m * (x + 0.09), y, z + 0.01]], 0.009, BLACK, { sides: 5, steps: 5 });
  kit.box('enamel', [w, h, 0.05], color, [m * (x + 0.1), y, z], { bevel: 0.018, turn: [0, m * 0.22, 0] });
  kit.add('glass', slab(rect(w - 0.025, h - 0.022), 0.0015, 0, { thin: true }), '#7f8d92', [m * (x + 0.1) - m * 0.0055, y, z - 0.0258], { turn: [0, Math.PI + m * 0.22, 0], clean: true });
}

/** Limpador de para-brisa deitado no vidro. */
function wipers(kit: Kit, s: Shell): void {
  const [a, b] = [s.cabin.posts[0], s.cabin.posts[1]];
  const lean = Math.atan2(a.b[1] - a.r[1], s.cabin.roof - s.cabin.belt);
  for (const x of [-0.42, 0.12]) kit.group([x, s.cabin.belt + 0.02, (a.b[1] + b.b[1]) / 2 + 0.012], [-lean, 0, 0], () => {
    kit.box('steel', [0.34, 0.009, 0.008], BLACK, [0.17, 0.055, 0.004], { turn: [0, 0, 0.12], bevel: 0 });
    kit.box('steel', [0.2, 0.012, 0.01], BLACK, [0.1, 0.02, 0.01], { turn: [0, 0, 0.3], bevel: 0 });
  });
}

// ─── Sedã ────────────────────────────────────────────────────────────────────

const SEDAN: Shell = {
  L: 4.36, W: 1.7, tyre: 0.305, wide: 0.185, axles: [1.36, -1.3], arch: 0.365, rocker: 0.22, crease: 0.715, crown: 0.022, corner: [0.13, 0.1],
  top: [[-2.18, 0.875], [-1.5, 0.922], [-1.25, 0.93], [0.7, 0.93], [0.86, 0.925], [1.6, 0.882], [2.18, 0.81]],
  open: [-1.34, 0.7],
  cabin: {
    belt: 0.93, roof: 1.365, crown: 0.04, pane: [0.07, 0.9],
    posts: [
      { b: [0, 0.81], r: [0, 0.22], kind: 'glass' }, { b: [0.4, 0.79], r: [0.31, 0.205], kind: 'glass' }, { b: [0.7, 0.73], r: [0.535, 0.16], kind: 'body' },
      { b: [0.775, 0.63], r: [0.592, 0.075], kind: 'glass' }, { b: [0.785, -0.2], r: [0.6, -0.2], kind: 'body' }, { b: [0.785, -0.285], r: [0.6, -0.275], kind: 'glass' },
      { b: [0.775, -1.0], r: [0.592, -0.8], kind: 'body' }, { b: [0.695, -1.35], r: [0.53, -0.985], kind: 'glass' }, { b: [0.38, -1.41], r: [0.29, -1.03], kind: 'glass' }, { b: [0, -1.425], r: [0, -1.04], kind: 'glass' },
    ],
  },
};

/** Sedã quadrado dos anos 80, quatro portas. */
export function sedan(kit: Kit, rand: Rand, options: VehicleOptions = {}): void {
  const s = SEDAN;
  const { body, look } = carcass(kit, rand, s, options, { doors: [0.66, -0.243, -0.925], hood: true, trunk: true, rim: '#8d8b84', cap: CHROME, moulding: true, tones: ['#8c3a2c', '#c6bda4', '#5b7c8a', '#6c7a58', '#b2873f', '#4a5a66'] });
  const end = s.L / 2;
  // Frente: grade preta de frisos, faróis, piscas.
  const y = 0.635;
  const z = end + 0.012;
  kit.add('cloth', sheet([[-0.4, y - 0.085, z + 0.002], [0.4, y - 0.085, z + 0.002], [0.4, y + 0.085, z + 0.002], [-0.4, y + 0.085, z + 0.002]]), '#0f0e0c', [0, 0, 0], { clean: true });
  for (let i = 0; i < 6; i++) kit.box('enamel', [0.79, 0.009, 0.016], '#35332f', [0, y - 0.07 + i * 0.028, z + 0.008], { bevel: 0.002, hide: '-z -x +x' });
  for (const x of [-0.2, 0, 0.2]) kit.box('enamel', [0.008, 0.165, 0.012], '#35332f', [x, y, z + 0.008], { bevel: 0, hide: '-z -y +y' });
  const ring: P2[] = [[-0.4, y - 0.085], [-0.4, y + 0.085], [0.4, y + 0.085], [0.4, y - 0.085]];
  kit.add('steel', sweep([[-0.004, 0], [-0.004, 0.018], [0.008, 0.02], [0.012, 0]], ring, { closed: true }), CHROME, [0, 0, z - 0.004], { keepUv: true });
  for (const m of [-1, 1]) {
    headlamp(kit, m * 0.535, y, z - 0.004, 0.225, 0.155, false);
    kit.box('enamel', [0.14, 0.055, 0.03], '#b0601d', [m * 0.5, 0.45 + 0.055, end + 0.01], { bevel: 0.008, hide: '-z' });
    // Lanterna traseira em três cores.
    kit.group([m * 0.6, 0.66, -end - 0.006], Math.PI, () => {
      kit.box('enamel', [0.26, 0.15, 0.03], '#7d1410', [0, 0, 0.006], { bevel: 0.01, hide: '-z', clean: false });
      kit.box('enamel', [0.075, 0.13, 0.008], '#a4561a', [-m * 0.085, 0, 0.022], { bevel: 0.003, hide: '-z' });
      kit.box('enamel', [0.06, 0.13, 0.008], '#b9b4a4', [m * 0.03, 0, 0.022], { bevel: 0.003, hide: '-z' });
    });
    for (const [d, j] of [[-0.13, 5.45], [-0.83, 5.45]]) handle(kit, body, d, j, m);
    mirrorArm(kit, 0.76, 0.99, 0.6, m, BLACK);
  }
  bumper(kit, body.half(end - 0.2), end, 0.42, CHROME);
  kit.group([0, 0, 0], Math.PI, () => bumper(kit, body.half(-end + 0.2), end, 0.44, CHROME));
  kit.group([0, 0.64, -end - 0.012], Math.PI, () => plate(kit, rand, 0, 0, 0.002));
  plate(kit, rand, 0, 0.42, end + 0.112);
  // Fresta da tampa do porta-malas, fechadura, escapamento, tampa do tanque.
  kit.add('cloth', ribbon([[-0.67, 0.555, -end - 0.004], [-0.3, 0.555, -end - 0.0125], [0.3, 0.555, -end - 0.0125], [0.67, 0.555, -end - 0.004]], [0, 0, -1], 0.007), '#12100e', [0, 0, 0], { clean: true });
  kit.add('steel', stud(0.014, 0.008, 7), CHROME, [0, 0.76, -end - 0.012], { turn: [0, Math.PI, 0] });
  kit.tube('rust', 0.022, 0.022, 0.34, '#4a3a2e', [0.42, 0.26, -end + 0.1], { turn: [TURN, 0, 0], sides: 7 });
  const tank = body.at(-1.86, ROWS - 1 - 5.35);
  kit.add('cloth', slab(disc(0.062, 12), 0.0008, 0, { thin: true }), '#12100e', tank.p, { turn: [0, TURN, 0], clean: true });
  kit.add('enamel', slab(disc(0.056, 12), 0.003, 0.002, { thin: true }), look.color, [tank.p[0] + 0.0006, tank.p[1], tank.p[2]], { turn: [0, TURN, 0], paint: look.paint });
  wipers(kit, s);
  extras(kit, rand, s, options);
}

/** Antena e bagageiro. */
function extras(kit: Kit, rand: Rand, s: Shell, { antenna = rand() < 0.6, rack = false }: VehicleOptions): void {
  const { roof, crown, posts } = s.cabin;
  if (antenna) {
    const z = s.open[1] + 0.16;
    kit.add('rubber', turned([[0.014, 0], [0.012, 0.02], [0.004, 0.03]], 6), BLACK, [s.W * 0.38, along(s.top, z) + 0.002, z], { keepUv: true });
    kit.wire('steel', [[s.W * 0.38, along(s.top, z) + 0.02, z], [s.W * 0.38 + 0.03, along(s.top, z) + 0.45, z - 0.05], [s.W * 0.38 + 0.05, along(s.top, z) + 0.92, z - 0.17]], 0.0028, '#6d6a62', { sides: 3, steps: 4 });
  }
  if (!rack) return;
  // Bagageiro de tubo com pés na calha, travessas e carga amarrada.
  const [z0, z1] = [posts[posts.length - 2].r[1] + 0.12, posts[2].r[1] - 0.06];
  const x = posts[4].r[0] - 0.02;
  const y = roof + crown + 0.07;
  const iron = '#2c2925';
  for (const m of [-1, 1]) {
    kit.wire('steel', [[m * x, y, z0], [m * x, y, z1]], 0.011, iron, { sides: 5, steps: 1 });
    kit.wire('steel', [[m * x, y + 0.1, z0], [m * x, y + 0.1, z1]], 0.011, iron, { sides: 5, steps: 1 });
    for (const t of [0, 0.5, 1]) kit.wire('steel', [[m * (x + 0.012), roof - 0.01, z0 + (z1 - z0) * t], [m * x, y + 0.1, z0 + (z1 - z0) * t]], 0.009, iron, { sides: 5, steps: 1 });
  }
  const n = Math.round((z1 - z0) / 0.16);
  for (let i = 0; i <= n; i++) kit.wire('steel', [[-x, y, z0 + ((z1 - z0) * i) / n], [x, y, z0 + ((z1 - z0) * i) / n]], 0.008, iron, { sides: 4, steps: 1 });
  for (const z of [z0, z1]) kit.wire('steel', [[-x, y + 0.1, z], [x, y + 0.1, z]], 0.011, iron, { sides: 5, steps: 1 });
}

// ─── Picape ──────────────────────────────────────────────────────────────────

const PICKUP: Shell = {
  L: 4.7, W: 1.7, tyre: 0.35, wide: 0.215, axles: [1.42, -1.36], arch: 0.43, rocker: 0.36, crease: 0.885, crown: 0.024, corner: [0.12, 0.05],
  top: [[-2.35, 1.03], [-0.6, 1.03], [0.62, 1.05], [0.82, 1.045], [1.7, 1.005], [2.35, 0.95]],
  open: [-0.52, 0.7],
  cabin: {
    belt: 1.05, roof: 1.6, crown: 0.045, pane: [0.07, 0.9],
    posts: [
      { b: [0, 0.82], r: [0, 0.36], kind: 'glass' }, { b: [0.4, 0.8], r: [0.33, 0.345], kind: 'glass' }, { b: [0.7, 0.74], r: [0.57, 0.3], kind: 'body' },
      { b: [0.77, 0.64], r: [0.632, 0.215], kind: 'glass' }, { b: [0.78, -0.31], r: [0.64, -0.31], kind: 'body' }, { b: [0.765, -0.5], r: [0.628, -0.46], kind: 'body' },
      { b: [0.68, -0.555], r: [0.56, -0.505], kind: 'body' }, { b: [0.54, -0.56], r: [0.45, -0.51], kind: 'glass' }, { b: [0, -0.57], r: [0, -0.52], kind: 'glass' },
    ],
  },
};

export interface PickupOptions extends VehicleOptions {
  /** Santantônio com faróis atrás da cabine. */
  rollbar?: boolean;
  /** Estepe deitado na caçamba. */
  spare?: boolean;
  /** Quebra-mato na frente. */
  bullbar?: boolean;
}

/** Picape de cabine simples, com caçamba aberta. */
export function pickup(kit: Kit, rand: Rand, options: PickupOptions = {}): void {
  const s: Shell = { ...PICKUP, open: [-PICKUP.L / 2 + 0.05, PICKUP.open[1]] };
  const { rollbar = true, spare = true, bullbar = false } = options;
  const { body, look } = carcass(kit, rand, s, options, { doors: [0.67, -0.36], hood: true, trunk: false, rim: '#b9b4a6', cap: null, moulding: false, tones: ['#4d6f86', '#9b4030', '#c3bba4', '#66735a', '#a88246'] });
  const end = s.L / 2;
  // Caçamba: piso nervurado, paredes, caixas de roda, borda.
  const [z0, z1, floor, hx] = [-end + 0.055, -0.62, 0.665, 0.7];
  const rim = 1.03;
  const bed = look.color.clone().multiplyScalar(0.8);
  const scuff: Paint = (at, _, c) => { c.lerp(new THREE.Color('#5a3a24'), 0.75 * smooth(0.42, 0.75, noise(at.x * 5, at.y * 4, at.z * 4))); };
  const ribs = 12;
  kit.add('paint', grid(Array.from({ length: ribs * 4 + 1 }, (_, i) => { const x = hx - (2 * hx * i) / (ribs * 4); return [z0, (z0 + z1) / 2, z1].map((z) => [x, floor + (i % 4 === 1 || i % 4 === 2 ? 0.014 : 0), z] as Vec3); }), { hardCols: Array.from({ length: ribs * 4 }, (_, i) => i), shade: (i) => (i % 4 === 1 || i % 4 === 2 ? 1.1 : 0.8) }), bed, [0, 0, 0], { paint: scuff });
  const wall = (points: Vec3[], normal: Vec3) => {
    const q = new Quads();
    const n = 5;
    for (let i = 0; i < n; i++) for (const [v0, v1] of [[0, 0.5], [0.5, 1]]) {
      const p = (u: number, v: number): Vec3 => [0, 1, 2].map((k) => (points[0][k] * (1 - u) + points[1][k] * u) * (1 - v) + (points[3][k] * (1 - u) + points[2][k] * u) * v) as unknown as Vec3;
      q.face([p(i / n, v0), p((i + 1) / n, v0), p((i + 1) / n, v1), p(i / n, v1)], normal, [[i, v0], [i + 1, v0], [i + 1, v1], [i, v1]], [0.62 + v0 * 0.38, 0.62 + v0 * 0.38, 0.62 + v1 * 0.38, 0.62 + v1 * 0.38]);
    }
    kit.add('paint', q.geometry(), bed, [0, 0, 0], { paint: scuff });
  };
  for (const m of [-1, 1]) wall([[m * hx, floor, z0], [m * hx, floor, z1], [m * hx, rim, z1], [m * hx, rim, z0]], [-m, 0, 0]);
  wall([[-hx, floor, z1], [hx, floor, z1], [hx, rim, z1], [-hx, rim, z1]], [0, 0, -1]);
  wall([[-hx, floor, z0], [hx, floor, z0], [hx, rim, z0], [-hx, rim, z0]], [0, 0, 1]);
  for (const m of [-1, 1]) {
    kit.box('enamel', [0.125, 0.026, z1 - z0 + 0.06], look.color, [m * (hx + 0.052), rim + 0.004, (z0 + z1) / 2 - 0.02], { bevel: 0.009, cuts: [1, 1, 5], paint: look.paint });
    // Bossa da caixa de roda dentro da caçamba.
    const a = s.axles[1];
    const lift = body.hub + s.arch + 0.02;
    const wide = Math.sqrt(Math.max(0.01, (s.arch + 0.02) ** 2 - (floor - body.hub) ** 2));
    kit.add('paint', grid(Array.from({ length: 9 }, (_, i) => { const t = -1 + (2 * i) / 8; const y = floor + (lift - floor) * Math.sqrt(1 - t * t); const z = a - t * wide; return [[m * hx, y, z], [m * (hx - 0.18), y, z], [m * (hx - 0.18), floor, z]] as Vec3[]; }), { hardRows: [1], flip: m < 0 }), bed, [0, 0, 0], { paint: scuff });
  }
  kit.box('enamel', [hx * 2 + 0.05, 0.026, 0.07], look.color, [0, rim + 0.004, -end + 0.045], { bevel: 0.009, cuts: [4, 1, 1], paint: look.paint });
  kit.box('enamel', [hx * 2 + 0.05, 0.026, 0.06], look.color, [0, rim + 0.004, z1 + 0.02], { bevel: 0.009, cuts: [4, 1, 1], paint: look.paint });
  // Tampa traseira: frestas, vinco prensado, maçaneta, corrente.
  const back = -end - 0.013;
  for (const x of [-0.66, 0.66]) kit.add('cloth', ribbon([[x, 0.5, back + 0.006], [x, 1.0, back + 0.006]], [0, 0, -1], 0.009), '#12100e', [0, 0, 0], { clean: true });
  kit.add('cloth', ribbon([[-0.66, 0.6, back + 0.006], [0, 0.6, back], [0.66, 0.6, back + 0.006]], [0, 0, -1], 0.009), '#12100e', [0, 0, 0], { clean: true });
  kit.group([0, 0.8, back], Math.PI, () => {
    kit.add('enamel', slab(rect(1.05, 0.19), 0.01, 0.014, { edge: 0.8 }), look.color, [0, -0.02, 0], { paint: look.paint });
    kit.add('cloth', slab(rect(0.17, 0.05), 0.001, 0, { thin: true }), '#15130f', [0, 0.13, 0.001], { clean: true });
    kit.box('steel', [0.13, 0.026, 0.014], CHROME, [0, 0.13, 0.009], { bevel: 0.005, hide: '-z' });
  });
  for (const m of [-1, 1]) {
    kit.group([m * 0.745, 0.79, -end - 0.004], Math.PI, () => {
      kit.box('enamel', [0.11, 0.3, 0.032], '#7d1410', [0, 0, 0.008], { bevel: 0.01, hide: '-z' });
      kit.box('enamel', [0.092, 0.08, 0.008], '#a4561a', [0, 0.09, 0.0245], { bevel: 0.003, hide: '-z' });
      kit.box('enamel', [0.092, 0.06, 0.008], '#b9b4a4', [0, -0.09, 0.0245], { bevel: 0.003, hide: '-z' });
    });
    handle(kit, body, -0.24, 5.4, m, BLACK);
    mirrorArm(kit, 0.77, 1.16, 0.62, m, BLACK, true);
  }
  // Frente.
  const z = end + 0.012;
  const y = 0.8;
  kit.add('cloth', sheet([[-0.63, y - 0.105, z + 0.002], [0.63, y - 0.105, z + 0.002], [0.63, y + 0.105, z + 0.002], [-0.63, y + 0.105, z + 0.002]]), '#0f0e0c', [0, 0, 0], { clean: true });
  for (let i = 0; i < 5; i++) kit.box('enamel', [0.78, 0.013, 0.02], '#3a3833', [0, y - 0.076 + i * 0.038, z + 0.01], { bevel: 0.003, hide: '-z -x +x' });
  const ring: P2[] = [[-0.63, y - 0.105], [-0.63, y + 0.105], [0.63, y + 0.105], [0.63, y - 0.105]];
  kit.add('enamel', sweep([[-0.006, 0], [-0.006, 0.022], [0.01, 0.026], [0.018, 0]], ring, { closed: true }), '#3a3833', [0, 0, z - 0.004], { keepUv: true });
  for (const m of [-1, 1]) {
    headlamp(kit, m * 0.51, y, z + 0.004, 0.18, 0.175, true);
    kit.box('enamel', [0.16, 0.05, 0.03], '#b0601d', [m * 0.5, 0.655, end + 0.008], { bevel: 0.008, hide: '-z' });
  }
  bumper(kit, body.half(end - 0.2), end, 0.53, '#3b3935', { tall: 0.15, stops: false, finish: 'enamel' });
  kit.group([0, 0, 0], Math.PI, () => kit.box('steel', [1.5, 0.11, 0.06], '#4a4741', [0, 0.47, end + 0.05], { bevel: 0.014, cuts: [3, 1, 1] }));
  kit.group([0, 0.47, -end - 0.08], Math.PI, () => plate(kit, rand, -0.35, 0, 0.002));
  plate(kit, rand, 0, 0.53, end + 0.112);
  kit.tube('rust', 0.026, 0.026, 0.4, '#4a3a2e', [0.5, 0.38, -end + 0.14], { turn: [TURN, 0, 0], sides: 7 });
  wipers(kit, s);
  if (rollbar) {
    const iron = '#26241f';
    const zb = z1 - 0.14;
    const top = s.cabin.roof + 0.13;
    kit.wire('steel', [[-0.66, floor, zb], [-0.65, top - 0.35, zb], [-0.6, top - 0.06, zb], [-0.45, top, zb], [0, top, zb], [0.45, top, zb], [0.6, top - 0.06, zb], [0.65, top - 0.35, zb], [0.66, floor, zb]], 0.028, iron, { sides: 6, steps: 20 });
    for (const m of [-1, 1]) {
      kit.wire('steel', [[m * 0.63, top - 0.2, zb], [m * 0.66, rim + 0.02, zb - 0.75]], 0.024, iron, { sides: 6, steps: 1 });
      kit.group([m * 0.28, top + 0.1, zb], [TURN, 0, 0], () => { kit.add('steel', turned([[0.03, -0.055], [0.075, -0.03], [0.088, 0.01], [0.08, 0.018]], 10), iron, [0, 0, 0], { keepUv: true }); kit.add('glass', turned([[0.08, 0.012], [0.05, 0.022], [0.0001, 0.026]], 10), '#8d9693', [0, 0, 0], { keepUv: true }); });
      kit.tube('steel', 0.01, 0.01, 0.05, iron, [m * 0.28, top + 0.02, zb], { sides: 5 });
    }
  }
  if (spare) kit.group([0.22, floor + 0.012, z0 + 0.62], [off(rand, 0.03), rand() * 6, 0], () => tyre(kit, rand, 0.34, 0.2, { segs: 15, road: true }));
  if (bullbar) {
    const iron = '#26241f';
    kit.wire('steel', [[-0.56, 0.46, end + 0.1], [-0.56, 0.8, end + 0.17], [-0.48, 1.0, end + 0.16], [0, 1.03, end + 0.17], [0.48, 1.0, end + 0.16], [0.56, 0.8, end + 0.17], [0.56, 0.46, end + 0.1]], 0.026, iron, { sides: 7, steps: 22 });
    kit.wire('steel', [[-0.56, 0.73, end + 0.165], [0.56, 0.73, end + 0.165]], 0.02, iron, { sides: 6, steps: 2 });
    for (const m of [-1, 1]) kit.wire('steel', [[m * 0.22, 0.46, end + 0.1], [m * 0.22, 1.02, end + 0.168]], 0.018, iron, { sides: 6, steps: 2 });
  }
  extras(kit, rand, s, options);
}

// ─── Van ─────────────────────────────────────────────────────────────────────

const VAN: Shell = {
  L: 4.75, W: 1.82, tyre: 0.33, wide: 0.195, axles: [1.55, -1.42], arch: 0.4, rocker: 0.3, crease: 0.82, crown: 0.03, corner: [0.17, 0.07],
  top: [[-2.375, 1.15], [1.2, 1.15], [1.6, 1.14], [2.0, 1.06], [2.375, 0.93]],
  open: [-2.3, 1.58],
  cabin: {
    belt: 1.15, roof: 1.98, crown: 0.07, pane: [0.05, 0.72],
    posts: [
      { b: [0, 1.73], r: [0, 1.02], kind: 'glass' }, { b: [0.45, 1.7], r: [0.38, 0.995], kind: 'glass' }, { b: [0.77, 1.6], r: [0.665, 0.92], kind: 'body' },
      { b: [0.845, 1.46], r: [0.745, 0.79], kind: 'glass' }, { b: [0.858, 0.56], r: [0.76, 0.5], kind: 'body' }, { b: [0.86, 0.44], r: [0.762, 0.42], kind: 'body' },
      { b: [0.86, -0.42], r: [0.762, -0.42], kind: 'body' }, { b: [0.86, -1.3], r: [0.762, -1.3], kind: 'body' }, { b: [0.852, -2.2], r: [0.752, -2.17], kind: 'body' },
      { b: [0.79, -2.31], r: [0.69, -2.27], kind: 'body' }, { b: [0.68, -2.33], r: [0.6, -2.285], kind: 'glass' }, { b: [0.06, -2.34], r: [0.055, -2.295], kind: 'body' }, { b: [0, -2.34], r: [0, -2.295], kind: 'body' },
    ],
  },
};

/** Furgão de focinho curto: portas de correr, painel com nervuras, teto alto. */
export function van(kit: Kit, rand: Rand, options: VehicleOptions = {}): void {
  const s = VAN;
  const { body, look } = carcass(kit, rand, s, options, { doors: [1.44, 0.5, -0.86], hood: false, trunk: false, rim: '#a5a196', cap: null, moulding: true, tones: ['#c9c4b2', '#5f8390', '#b8a06a', '#7a8a78', '#a9563c'] });
  const end = s.L / 2;
  const { belt, roof } = s.cabin;
  // Frestas que sobem pela parede da cabine: portas da frente, de correr e de trás.
  const wall = (z: number, v: number, m: number): Vec3 => [m * (0.8605 - 0.098 * v), belt + (roof - belt) * v, z];
  for (const m of [-1, 1]) {
    for (const z of [0.5, -0.86]) kit.add('cloth', ribbon([wall(z, 0, m), wall(z, 0.5, m), wall(z, 0.95, m)], [m, 0.12, 0], 0.009), '#12100e', [0, 0, 0], { clean: true });
    kit.add('cloth', ribbon([wall(0.5, 0.95, m), wall(-0.2, 0.95, m), wall(-0.86, 0.95, m)], [m, 0.12, 0], 0.009), '#12100e', [0, 0, 0], { clean: true });
    // Trilho da porta de correr e nervuras prensadas.
    body.strip(kit, 'steel', [[-0.92, 5.6], [-1.5, 5.6], [-2.12, 5.6]], m, 0.03, '#4a4843', 0.012, 0);
    for (const [za, zb] of [[0.36, -0.72], [-1.0, -2.08]]) for (const v of [0.22, 0.42, 0.62]) {
      const line = [0, 0.5, 1].map((t) => wall(za + (zb - za) * t, v, m));
      kit.add('enamel', ribbon(line, [m, 0.12, 0], 0.05, { thick: 0.009, lift: 0 }), look.color, [0, 0, 0], { paint: look.paint, shade: 1.04 });
    }
    handle(kit, body, 0.62, 5.5, m, BLACK);
    handle(kit, body, 0.36, 5.5, m, BLACK);
    mirrorArm(kit, 0.86, 1.36, 1.42, m, BLACK, true);
    kit.group([m * 0.79, 0.86, -end - 0.002], Math.PI, () => {
      kit.box('enamel', [0.1, 0.34, 0.032], '#7d1410', [0, 0, 0.004], { bevel: 0.01, hide: '-z' });
      kit.box('enamel', [0.084, 0.09, 0.008], '#a4561a', [0, 0.1, 0.0205], { bevel: 0.003, hide: '-z' });
      kit.box('enamel', [0.084, 0.07, 0.008], '#b9b4a4', [0, -0.1, 0.0205], { bevel: 0.003, hide: '-z' });
    });
    // Dobradiças da porta de trás.
    for (const y of [0.62, 1.05, 1.86]) kit.box('steel', [0.07, 0.035, 0.018], '#5a5852', [m * 0.7, y, y > 1.15 ? -2.318 : -end - 0.012], { bevel: 0.004 });
  }
  // Portas de trás: fresta do meio, trinco e placa.
  kit.add('cloth', ribbon([[0, 0.44, -end - 0.0128], [0, belt - 0.02, -end - 0.0128]], [0, 0, -1], 0.009), '#12100e', [0, 0, 0], { clean: true });
  kit.add('cloth', ribbon([[0, belt, -2.341], [0, roof - 0.03, -2.297]], [0, 0, -1], 0.009), '#12100e', [0, 0, 0], { clean: true });
  kit.box('steel', [0.03, 0.16, 0.03], BLACK, [0.05, 0.95, -end - 0.025], { bevel: 0.006 });
  kit.group([0, 0.62, -end - 0.0125], Math.PI, () => plate(kit, rand, 0.32, 0, 0.001));
  // Nervuras do teto.
  for (const x of [-0.45, -0.15, 0.15, 0.45]) kit.add('enamel', ribbon([[x, roof + 0.058 - Math.abs(x) * 0.03, 0.62], [x, roof + 0.0705 - Math.abs(x) * 0.03, -0.65], [x, roof + 0.058 - Math.abs(x) * 0.03, -1.9]], [0, 1, 0], 0.07, { thick: 0.012, lift: 0 }), look.color, [0, 0, 0], { paint: look.paint });
  // Frente.
  const z = end + 0.012;
  const y = 0.71;
  kit.add('cloth', sheet([[-0.6, y - 0.095, z + 0.002], [0.6, y - 0.095, z + 0.002], [0.6, y + 0.095, z + 0.002], [-0.6, y + 0.095, z + 0.002]]), '#0f0e0c', [0, 0, 0], { clean: true });
  for (let i = 0; i < 5; i++) kit.box('enamel', [0.74, 0.012, 0.018], '#35332f', [0, y - 0.07 + i * 0.035, z + 0.009], { bevel: 0.003, hide: '-z -x +x' });
  const ring: P2[] = [[-0.6, y - 0.095], [-0.6, y + 0.095], [0.6, y + 0.095], [0.6, y - 0.095]];
  kit.add('enamel', sweep([[-0.006, 0], [-0.006, 0.02], [0.008, 0.024], [0.016, 0]], ring, { closed: true }), '#35332f', [0, 0, z - 0.004], { keepUv: true });
  for (const m of [-1, 1]) {
    headlamp(kit, m * 0.485, y, z + 0.003, 0.19, 0.155, true);
    kit.box('enamel', [0.14, 0.045, 0.03], '#b0601d', [m * 0.48, 0.575, end + 0.008], { bevel: 0.008, hide: '-z' });
  }
  bumper(kit, body.half(end - 0.25), end, 0.46, '#3b3935', { tall: 0.16, stops: false, finish: 'enamel' });
  kit.group([0, 0, 0], Math.PI, () => bumper(kit, body.half(-end + 0.2), end, 0.42, '#3b3935', { tall: 0.13, wrap: 0.2, stops: false, finish: 'enamel' }));
  plate(kit, rand, 0, 0.46, end + 0.112);
  kit.tube('rust', 0.025, 0.025, 0.36, '#4a3a2e', [-0.5, 0.32, -end + 0.12], { turn: [TURN, 0, 0], sides: 7 });
  wipers(kit, s);
  extras(kit, rand, s, options);
}

// ─── Caminhão ────────────────────────────────────────────────────────────────

/** Só a cabine: o meio dela fica em z = `CAB`; o eixo de trás do chassi não conta para a lataria. */
const CAB = 1.62;
const TRUCK: Shell = {
  L: 2.1, W: 2.12, tyre: 0.46, wide: 0.25, axles: [0.2, -3], arch: 0.55, rocker: 0.56, crease: 1.17, crown: 0.03, corner: [0.2, 0.05],
  top: [[-1.05, 1.44], [0.36, 1.44], [0.55, 1.43], [0.82, 1.385], [1.05, 1.285]],
  open: [-1.0, 0.36],
  cabin: {
    belt: 1.44, roof: 2.36, crown: 0.085, pane: [0.06, 0.84],
    posts: [
      { b: [0, 0.52], r: [0, 0.2], kind: 'glass' }, { b: [0.52, 0.5], r: [0.47, 0.18], kind: 'glass' }, { b: [0.9, 0.38], r: [0.815, 0.09], kind: 'body' },
      { b: [0.985, 0.2], r: [0.89, -0.05], kind: 'glass' }, { b: [1.0, -0.6], r: [0.905, -0.58], kind: 'body' }, { b: [1.0, -0.86], r: [0.905, -0.83], kind: 'body' },
      { b: [0.92, -0.985], r: [0.83, -0.945], kind: 'body' }, { b: [0.56, -1.0], r: [0.51, -0.96], kind: 'glass' }, { b: [0, -1.0], r: [0, -0.96], kind: 'glass' },
    ],
  },
};

export interface TruckOptions extends VehicleOptions {
  /** Carga: caixotes e lona amarrada. */
  load?: boolean;
  /** Cor da lona. */
  tarp?: Tint;
  /** Cor da madeira da carroceria. */
  bed?: Tint;
}

/** Roda de caminhão, mais leve que a de carro: pneu liso de lado, aro com porcas. */
function truckWheel(kit: Kit, R: number, t: number, rim: Tint, deep: boolean): void {
  kit.add('rubber', turned([[R * 0.9, 0.03 * t], [R, 0.2 * t], [R, 0.8 * t], [R * 0.94, 0.97 * t], [R * 0.63, 0.9 * t]], 16, undefined, { shade: (_, v) => (v > 0.3 && v < 0.6 ? 0.8 : v > 0.9 ? 0.6 : 1) }), '#242220', [0, 0, 0], { keepUv: true });
  // Atrás o aro é fundo (roda dupla); na frente o cubo salta.
  const [web, cup] = deep ? [0.2, 0.32] : [0.62, 0.86];
  const dish: [number, number, number][] = [[0.645, 0.89, 0.8], [0.58, 0.93, 1.15], [0.49, web, 0.66], [0.25, cup, 1.05], [0.0001, cup + 0.06, 0.95]];
  kit.add('paint', turned(dish.map(([r, y]) => [r * R, y * t] as P2), 11, undefined, { shade: (_, v) => dish[Math.round(v * (dish.length - 1))][2] }), rim, [0, 0, 0], { keepUv: true });
  for (let i = 0; i < 6; i++) kit.add('steel', stud(0.017, 0.022, 4), '#6f6b62', [Math.cos(i * 1.047) * R * 0.4, t * (web + (cup - web) * 0.37), Math.sin(i * 1.047) * R * 0.4], { turn: [-TURN, 0, 0] });
}

/** Caminhão velho de carroceria aberta de tábua. O retrovisor passa 9 cm de cada lado da largura. */
export function truck(kit: Kit, rand: Rand, { tone, wheels = true, rust = 0.8, load = false, tarp = '#66704f', bed = '#8b7657', aging }: TruckOptions = {}): void {
  const s = TRUCK;
  const road = aged(rand, aging ?? { dust: 0.26, dustColor: '#c0a67c', foot: 0.85, footHeight: 0.4, footColor: '#8d7352', blotch: 0.12 });
  const grime = aged(rand, { dust: 0.05, foot: 0.3, footHeight: 0.12, footColor: '#7a6346', blotch: 0.1 });
  kit.weather(road);
  const color = vary(rand, tone ?? pick(rand, ['#54788a', '#9a4a32', '#6f8062', '#b98f45']), 0.05, 0.006);
  const seed = rand() * 60;
  const body = new Body(s, [...s.open, -0.9, 0.33], true);
  const [iron, pale] = [new THREE.Color('#5e2f16'), color.clone().lerp(new THREE.Color('#d8cfb8'), 0.5)];
  const paint: Paint = (at, n, c) => {
    c.lerp(pale, 0.3 * Math.max(0, n.y) ** 2 * (0.4 + noise(at.x * 2 + seed, at.z * 2)));
    const near = Math.exp(-Math.max(0, at.y - body.foot(at.z - CAB)) / 0.07);
    c.lerp(iron, smooth(0.6, 0.86, noise(at.x * 6 + seed, at.y * 8, at.z * 6) * 0.72 + near * 0.42) * rust);
  };
  const film = new THREE.Color('#b59d76');
  const glass: Paint = (at, _, c) => { c.lerp(film, 0.02 + 0.15 * Math.exp(-(at.y - s.cabin.belt) / 0.1) + 0.05 * noise(at.x * 5 + seed, at.y * 5, at.z * 5)); };
  const look = { color, paint, glass };
  const gap = '#12100e';
  const end = s.L / 2;
  kit.group([0, 0, CAB], 0, () => {
    skin(kit, body, look);
    const bottom = s.rocker + 0.06;
    kit.add('cloth', sheet([[-1, bottom, -end + 0.04], [1, bottom, -end + 0.04], [1, bottom, end - 0.1], [-1, bottom, end - 0.1]], 1, 2), '#171512', [0, 0, 0], { clean: true });
    well(kit, body, s.axles[0], bottom, s.W / 2 - 0.42);
    for (const m of [1, -1]) {
      for (const z of [-0.9, 0.33]) body.strip(kit, 'cloth', [1.2, 2, 3, 4, 5, 6, 7.6].map((j) => [z, j] as P2), m, 0.01, gap, 0, 0.002);
      // Maçaneta, dobradiças, estribo e espelho grande.
      const { p } = body.at(-0.74, m > 0 ? ROWS - 1 - 5.5 : 5.5);
      kit.box('steel', [0.022, 0.026, 0.15], CHROME, [p[0] + m * 0.016, p[1], p[2]], { bevel: 0 });
      for (const y of [1.02, 1.32]) kit.box('enamel', [0.016, 0.05, 0.075], color, [m * (y > 1.2 ? 1.063 : 1.052), y, 0.335], { bevel: 0, paint, hide: m > 0 ? '-x' : '+x' });
      kit.box('steel', [0.2, 0.03, 0.56], '#4b4842', [m * 0.98, 0.42, -0.62], { bevel: 0 });
      for (const z of [-0.84, -0.4]) kit.box('steel', [0.03, 0.24, 0.04], '#4b4842', [m * 0.93, 0.53, z], { bevel: 0, hide: '-y +y' });
      kit.wire('steel', [[m * 0.97, 1.62, 0.3], [m * 1.1, 1.7, 0.36], [m * 1.1, 2.1, 0.32], [m * 0.92, 2.16, 0.1]], 0.009, BLACK, { sides: 3, steps: 7, tension: 0.2 });
      kit.box('steel', [0.17, 0.3, 0.035], BLACK, [m * 1.11, 1.9, 0.345], { bevel: 0.01, hide: '-z', turn: [0, m * 0.18, 0] });
      kit.add('glass', sheet([[0.07, -0.135, 0], [-0.07, -0.135, 0], [-0.07, 0.135, 0], [0.07, 0.135, 0]]), '#7f8d92', [m * 1.1135, 1.9, 0.3265], { turn: [0, m * 0.18, 0], clean: true });
      kit.box('steel', [0.166, 0.296, 0.003], BLACK, [m * 1.113, 1.9, 0.329], { bevel: 0, hide: '+z -x +x -y +y', turn: [0, m * 0.18, 0] });
    }
    cabin(kit, s, look);
    // Pala de sol e luzes no teto.
    const brow: Vec3[] = [[-0.83, 2.3, 0.1], [-0.48, 2.31, 0.19], [0, 2.31, 0.21], [0.48, 2.31, 0.19], [0.83, 2.3, 0.1]];
    for (const up of [1, -1]) kit.add('enamel', grid(brow.map(([x, y, z]) => [[x, y + up * 0.004, z], [x * 1.01, y - 0.075 + up * 0.004, z + 0.2]] as Vec3[]), { flip: up > 0 }), color, [0, 0, 0], { paint, shade: up > 0 ? 1 : 0.6 });
    for (const x of [-0.56, 0, 0.56]) kit.box('enamel', [0.1, 0.045, 0.06], '#b0641d', [x, 2.425 - Math.abs(x) * 0.03, 0.02], { bevel: 0, hide: '-y' });
    // Limpadores.
    for (const x of [-0.5, 0.1]) kit.box('steel', [0.4, 0.012, 0.012], BLACK, [x + 0.2, 1.53, 0.505], { turn: [-0.33, 0, 0.16], bevel: 0 });
    // Frente: grade funda com frisos, faróis em aro, piscas e para-choque de viga.
    const [y, z] = [0.96, end + 0.012];
    kit.add('cloth', sheet([[-0.5, y - 0.17, z + 0.002], [0.5, y - 0.17, z + 0.002], [0.5, y + 0.17, z + 0.002], [-0.5, y + 0.17, z + 0.002]]), '#0f0e0c', [0, 0, 0], { clean: true });
    // Friso em telhado: face de cima clara e a de baixo na sombra.
    for (let i = 0; i < 6; i++) {
      const at = y - 0.135 + i * 0.054;
      for (const [y0, z0, y1, z1, k] of [[at - 0.004, 0.028, at + 0.016, 0.002, 1.08], [at - 0.016, 0.004, at - 0.004, 0.028, 0.6]]) kit.add('enamel', sheet([[-0.5, y0, z + z0], [0.5, y0, z + z0], [0.5, y1, z + z1], [-0.5, y1, z + z1]]), pale, [0, 0, 0], { shade: k });
    }
    kit.add('enamel', sweep([[-0.006, 0], [-0.006, 0.034], [0.03, 0.03], [0.036, 0]], [[-0.5, y - 0.17], [-0.5, y + 0.17], [0.5, y + 0.17], [0.5, y - 0.17]], { closed: true }), color, [0, 0, z - 0.004], { keepUv: true });
    for (const m of [-1, 1]) {
      kit.group([m * 0.71, y - 0.02, z - 0.012], [TURN, 0, 0], () => {
        kit.add('enamel', turned([[0.135, 0], [0.128, 0.03], [0.1, 0.036]], 12), pale, [0, 0, 0], { keepUv: true });
        kit.add('glass', turned([[0.1, 0.022], [0.07, 0.044], [0.0001, 0.055]], 12, undefined, { shade: (u, v) => (v < 0.1 ? 0.35 : Math.round(u * 12) % 2 ? 0.75 : 1.08) }), '#8d9693', [0, 0, 0], { keepUv: true, clean: true });
      });
      kit.box('enamel', [0.13, 0.07, 0.04], '#b0601d', [m * 0.74, y + 0.19, z - 0.004], { bevel: 0, hide: '-z' });
    }
    kit.box('steel', [2.14, 0.2, 0.09], '#4a4741', [0, 0.6, end + 0.035], { bevel: 0.022, hide: '-z', cuts: [4, 1, 1], paint });
    plate(kit, rand, 0, 0.6, end + 0.081);
  });
  // Chassi: longarinas, travessas, eixos com feixe de mola, tanque e escapamento.
  const steel = '#3b3631';
  const rear = -1.62;
  const [z0, z1, floor] = [-2.75, 0.52, 1.12];
  for (const m of [-1, 1]) {
    kit.box('rust', [0.07, 0.18, 4.6], steel, [m * 0.42, 0.83, -0.42], { bevel: 0, cuts: [1, 1, 4], hide: '-z +z +y' });
    kit.wire('rust', [[m * 0.42, 0.74, rear + 0.62], [m * 0.42, 0.57, rear], [m * 0.42, 0.74, rear - 0.62]], 0.034, steel, { sides: 4, steps: 4 });
    kit.box('rubber', [0.52, 0.44, 0.014], '#262320', [m * 0.8, 0.62, rear - 0.6], { bevel: 0, turn: [0.06, 0, 0] });
  }
  for (const z of [0.4, -0.55, -2.5]) kit.box('rust', [0.8, 0.12, 0.07], steel, [0, 0.83, z], { bevel: 0, hide: '-x +x' });
  for (const z of [CAB + s.axles[0], rear]) kit.tube('rust', 0.055, 0.055, 1.6, steel, [0, s.tyre, z], { turn: [0, 0, TURN], sides: 6, open: true });
  kit.add('rust', turned([[0.05, -0.17], [0.16, -0.07], [0.16, 0.07], [0.05, 0.17]], 7), steel, [0, s.tyre, rear], { turn: [0, 0, TURN], keepUv: true });
  kit.wire('rust', [[0, 0.66, 0.9], [0, 0.5, rear + 0.1]], 0.035, steel, { sides: 5, steps: 1 });
  kit.box('steel', [0.4, 0.36, 0.74], '#5b574e', [0.8, 0.72, -0.18], { bevel: 0.05, paint });
  kit.wire('rust', [[-0.6, 0.6, 0.8], [-0.72, 0.62, -0.2], [-0.72, 0.62, -0.7], [-1.0, 0.6, -0.86]], 0.035, '#4a3a2e', { sides: 5, steps: 5 });
  // Assoalho de tábua sobre travessas, com longarina de borda.
  const wood = vary(rand, bed, 0.06);
  const scuff = new THREE.Color('#5d4a35');
  const worn: Paint = (at, _, c) => { c.lerp(scuff, 0.55 * smooth(0.45, 0.8, noise(at.x * 3 + seed, at.y * 5, at.z * 3))); };
  kit.group([0, floor - 0.018, 0], [-TURN, 0, 0], () => boards(kit, rand, { x: [-1.04, 1.04], y: -z1, top: -z0 - 0.02, color: wood, board: 0.26, thick: 0.018, rows: 3, paint: worn }));
  kit.add('cloth', sheet([[-1.04, floor - 0.06, z0 + 0.02], [1.04, floor - 0.06, z0 + 0.02], [1.04, floor - 0.06, z1], [-1.04, floor - 0.06, z1]], 1, 2), '#2a241d', [0, 0, 0], { clean: true });
  for (let i = 0; i < 6; i++) kit.box('wood', [2.02, 0.1, 0.07], wood, [0, floor - 0.11, z1 - 0.22 - i * 0.57], { bevel: 0, hide: '+y -x +x', shade: 0.7 });
  for (const m of [-1, 1]) kit.box('paint', [0.05, 0.13, z1 - z0], color, [m * 1.06, floor - 0.05, (z0 + z1) / 2], { bevel: 0, cuts: [1, 1, 5], hide: `-z +z ${m > 0 ? '-x' : '+x'}`, paint });
  kit.box('paint', [2.17, 0.13, 0.05], color, [0, floor - 0.05, z0 + 0.025], { bevel: 0.01, cuts: [3, 1, 1], hide: '+z', paint, edge: 1.1 });
  // Guarda-corpo: cinco tábuas por lado, a de cima pintada, presas em fueiros de ferro.
  const plank = (long: number, x: number, z: number, yaw: number, row: number, hide: string) => {
    const y = floor + 0.085 + row * 0.2085;
    if (rand() < 0.04 && row % 4) return;
    const top = row === 4;
    kit.box(top ? 'woodpaint' : 'wood', [long, 0.166, 0.026], top ? vary(rand, color, 0.06) : vary(rand, wood, 0.15, 0.01), [x, y + off(rand, 0.004), z], { bevel: 0, cuts: [2, 1, 1], hide: `${hide}${row < 2 ? ' -y' : ''}`, turn: [0, yaw, off(rand, 0.004)], paint: worn });
  };
  const half = (z1 - z0) / 2;
  const stake = (x: number, z: number, yaw: number) => {
    kit.box('rust', [0.075, 1.12, 0.018], steel, [x, floor + 0.455, z], { bevel: 0, turn: [0, yaw, 0], hide: '-y' });
    for (const k of [0, 4]) kit.add('steel', stud(0.015, 0.01, 4), '#77736a', [x + Math.sin(yaw) * 0.009, floor + 0.085 + k * 0.2085, z + Math.cos(yaw) * 0.009], { turn: [0, yaw, 0] });
  };
  for (const m of [-1, 1]) {
    for (let row = 0; row < 5; row++) for (const k of [0, 1]) plank(half - 0.035, m * 1.066, z1 - half * (k + 0.5), TURN, row, k ? '-x' : '-x +x');
    for (const k of [0.03, 0.5, 0.97, 1.03, 1.5, 1.965]) stake(m * 1.09, z1 - half * k, m * TURN);
  }
  for (const [z, face] of [[z1 - 0.02, 0], [z0 + 0.036, Math.PI]]) {
    for (let row = 0; row < 5; row++) plank(2.09, 0, z, 0, row, '');
    for (const x of face ? [-0.86, -0.3, 0.3, 0.86] : [-0.6, 0.6]) stake(x, z + (face ? -0.023 : 0.023), face);
  }
  // Traseira: lanternas em caixa, placa e barra.
  kit.box('steel', [1.96, 0.1, 0.06], '#4a4741', [0, 0.66, z0 + 0.06], { bevel: 0, cuts: [2, 1, 1] });
  for (const m of [-1, 1]) {
    kit.box('steel', [0.04, 0.26, 0.05], steel, [m * 0.6, 0.83, z0 + 0.09], { bevel: 0, hide: '-y +y' });
    kit.box('enamel', [0.2, 0.1, 0.05], '#7d1410', [m * 0.84, 0.77, z0 + 0.05], { bevel: 0.01, hide: '+z' });
    kit.box('enamel', [0.08, 0.1, 0.05], '#a4561a', [m * 0.98, 0.77, z0 + 0.05], { bevel: 0, hide: '+z' });
  }
  kit.group([0, 0.77, z0 + 0.03], Math.PI, () => plate(kit, rand, 0, 0, 0));
  // Rodas: simples na frente, dupla atrás.
  kit.weather(grime);
  for (const m of [-1, 1]) {
    const lie: Vec3 = [0, 0, m > 0 ? -TURN : TURN];
    if (!wheels) {
      kit.group([m * 0.8, s.tyre, CAB + s.axles[0]], lie, () => drumHub(kit, 0.2));
      kit.group([m * 0.74, s.tyre, rear], lie, () => drumHub(kit, 0.2));
      for (const z of [CAB - 0.55, rear + 0.62]) brickPile(kit, rand, m * 0.42, z, 0.73);
      continue;
    }
    kit.group([m * 0.76, s.tyre, CAB + s.axles[0]], lie, () => kit.group([0, 0, 0], [m * 0.1, rand() * 6, 0], () => truckWheel(kit, s.tyre, s.wide, '#b9b09a', false)));
    kit.group([m * 0.82, s.tyre, rear], lie, () => kit.group([0, 0, 0], rand() * 6, () => truckWheel(kit, s.tyre, s.wide, '#b9b09a', true)));
    kit.tube('rubber', s.tyre * 0.985, s.tyre * 0.985, s.wide * 0.9, '#1f1d1b', [m * 0.66, s.tyre, rear], { turn: [0, 0, TURN], sides: 16, open: true });
  }
  if (!load) return;
  // Carga: caixotes empilhados atrás e lona amarrada na frente, mais altos que o guarda-corpo.
  kit.weather(aged(rand, { foot: 0, dust: 0.3, blotch: 0.2 }));
  const crate = (x: number, y: number, z: number, w: number, h: number, d: number) => kit.group([x, floor + y, z], off(rand, 0.08), () => {
    const tint = vary(rand, '#9c8054', 0.12);
    kit.box('wood', [w - 0.03, h - 0.02, d - 0.03], tint, [0, h / 2, 0], { bevel: 0, hide: '-y', shade: 0.8, wide: true });
    for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) kit.box('wood', [0.08, h, 0.08], tint, [a * (w / 2 - 0.04), h / 2, b * (d / 2 - 0.04)], { bevel: 0, hide: '-y', shade: 1.05 });
    for (const b of [-1, 1]) for (const t of [0.05, h - 0.045]) {
      kit.box('wood', [w - 0.16, 0.09, 0.025], tint, [0, t, b * (d / 2 - 0.0125)], { bevel: 0, hide: `-x +x ${b > 0 ? '-z' : '+z'}` });
      kit.box('wood', [0.025, 0.09, d - 0.16], tint, [b * (w / 2 - 0.0125), t, 0], { bevel: 0, hide: `-z +z ${b > 0 ? '-x' : '+x'}` });
    }
  });
  crate(-0.52, 0, -2.18, 0.92, 0.72, 0.86);
  crate(0.5, 0, -2.2, 0.9, 0.6, 0.9);
  crate(-0.46, 0.72, -2.2, 0.7, 0.52, 0.66);
  crate(0.1, 0, -1.28, 1.1, 0.8, 0.62);
  // Volumes debaixo da lona: [x, z, meia largura, meia profundidade, altura].
  const lumps = [[-0.48, 0.02, 0.42, 0.36, 1.18], [0.5, -0.08, 0.36, 0.4, 0.94], [0.02, -0.55, 0.62, 0.2, 0.72]];
  const [a, b] = [z1 - 0.06, -0.92];
  const drape = (u: number, v: number): Vec3 => {
    const [x, z] = [-1.02 + 2.04 * u, a + (b - a) * v];
    const lift = lumps.reduce((most, [cx, cz, hx, hz, h]) => {
      const far = Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(z - cz) - hz));
      return Math.max(most, h * (1 - smooth(0, 0.42, far) * 0.75) - Math.max(0, far - 0.42) * 0.9);
    }, 0.06);
    const hem = Math.min(1, Math.min(u, 1 - u) * 14) * Math.min(1, Math.min(v + 0.2, 1 - v) * 9);
    return [x, floor + 0.04 + (lift - 0.04) * hem + (0.022 + 0.03 * (1 - hem)) * (Math.sin(z * 13 + x * 9) * 0.6 + Math.sin(x * 17 - z * 7) * 0.4), z];
  };
  const canvas = vary(rand, tarp, 0.05);
  const [nu, nv] = [16, 11];
  kit.add('cloth', grid(Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (__, j) => drape(i / nu, j / nv))), { shade: (i, j) => 0.7 + 0.3 * Math.min(1, Math.min(i, nu - i, nv - j) / 2) }), canvas);
  for (const v of [0.24, 0.52, 0.78]) kit.wire('cloth', Array.from({ length: 13 }, (_, i) => { const [x, y, z] = drape(0.02 + (0.96 * i) / 12, v); return [x, y + 0.016, z] as Vec3; }), 0.009, '#b7a47c', { sides: 3, steps: 14, tension: 0.1 });
}
