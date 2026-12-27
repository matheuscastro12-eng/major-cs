// Vãos: portas, janelas, portões e o contorno de pedra. Origem no meio da borda de baixo do vão, no plano da parede.
// O vão entra `depth` em -Z; com depth 0 a peça fica colada na parede lisa. Nada passa luz: atrás de fresta há fundo escuro.
import * as THREE from 'three';
import type { Finish, Kit, Paint, Rand, Vec3 } from '../kit.ts';
import { aged, bar, boards, corrugated, noise, off, outline, pick, Quads, rect, sheet, shrink, slab, smooth, span, stud, surface, sweep, topAt, vary } from './shapes.ts';
import type { Aging, Hole, P2, Tint } from './shapes.ts';

export type Trim = 'none' | 'stone' | 'plaster' | 'wood';

export interface OpeningOptions {
  w?: number;
  h?: number;
  /** Quanto o vão entra na parede; 0 = parede lisa. */
  depth?: number;
  /** Altura do arco no topo; 0 = reto. */
  arch?: number;
  tone?: Tint;
  /** Contorno por fora, no plano da parede. */
  trim?: Trim;
  trimTone?: Tint;
  aging?: Aging;
}

export interface WindowOptions extends OpeningOptions {
  /** Versão leve para vão alto, que ninguém vê a menos de 3 m: mesma silhueta e cor, um terço dos triângulos. */
  lite?: boolean;
}

const DARK = '#0b0908';
const IRON = '#3a3430';
/** Quanto a peça entra na parede em volta, para não vazar luz. */
const BITE = 0.015;

/** Fundo escuro do vão, no plano z. Passa 2 cm para trás do batente. */
function voidAt(kit: Kit, hole: Hole, z: number, color: Tint = DARK, finish: Finish = 'cloth', steps = 12): void {
  const points = outline({ w: hole.w + 0.03, h: hole.h + 0.015, arch: hole.arch ? hole.arch + 0.005 : 0 }, steps, -0.005);
  const q = new Quads();
  const middle: Vec3 = [0, hole.h * 0.4, z];
  points.forEach((p, i) => {
    const to = points[(i + 1) % points.length];
    q.face([middle, [to[0], to[1], z], [p[0], p[1], z]], [0, 0, 1], [[0, 0], [1, 0], [1, 1]]);
  });
  kit.add(finish, q.geometry(), color, [0, 0, 0], { clean: true });
}

/** Batente: moldura dentro do vão, de z a z+thick. Se passar da parede, o lado de fora também aparece. */
function jamb(kit: Kit, hole: Hole, finish: Finish, color: Tint, z: number, wide: number, thick: number, { bottom = false, board = 2, steps = 10, lite = false } = {}): void {
  const front = z + thick;
  const c = 0.007;
  const profile: P2[] = [[-wide, z], [-wide, front - c], [-wide + c, front], [BITE - (front > 0 ? c : 0), front]];
  const shades = [0.6, 1, 1.05, 0.95];
  if (front > 0.001) { profile.push([BITE, front - c], [BITE, Math.min(0, z)]); shades.push(1, 0.6); }
  const path = outline(hole, lite ? 6 : steps);
  // Leve: só a face de dentro e a da frente, sem chanfro.
  if (lite) kit.add(finish, sweep([[-wide, z], [-wide, front], [BITE, front], ...(front > 0.001 ? [[BITE, Math.min(0, z)] as P2] : [])], path, { closed: bottom, shades: [0.6, 1.02, 0.97, 0.6], board }), color, [0, 0, 0], { keepUv: true });
  else kit.add(finish, sweep(profile, path, { closed: bottom, shades, board, step: hole.h > 1.3 ? 0.85 : undefined }), color, [0, 0, 0], { keepUv: true });
}

export interface SurroundOptions extends OpeningOptions {
  style?: Exclude<Trim, 'none'>;
  /** Largura da moldura. */
  wide?: number;
  /** Pedra do meio do arco ou da verga saliente. */
  keystone?: boolean;
  /** Menos blocos e sem chanfro, para vão alto. */
  lite?: boolean;
}

/** Contorno por fora do vão: blocos de pedra, massa moldada ou guarnição de madeira. */
export function stoneSurround(kit: Kit, rand: Rand, { w = 1, h = 2.2, arch = 0, tone = '#c9b08a', style = 'stone', wide = 0.17, keystone = true, lite = false, aging }: SurroundOptions = {}): void {
  const hole = { w, h, arch };
  if (aging) kit.weather(aged(rand, aging));
  if (style !== 'stone') {
    const profile: P2[] = lite ? [[-0.004, 0], [-0.004, style === 'wood' ? 0.024 : 0.036], [wide * (style === 'wood' ? 0.5 : 0.94), style === 'wood' ? 0.024 : 0.046], [wide * (style === 'wood' ? 0.5 : 1), 0]] : style === 'wood'
      ? [[-0.004, 0], [-0.004, 0.016], [0.004, 0.024], [wide * 0.5 - 0.008, 0.024], [wide * 0.5, 0.016], [wide * 0.5, 0]]
      : [[-0.004, 0], [-0.004, 0.026], [0.008, 0.034], [wide * 0.66, 0.034], [wide * 0.72, 0.048], [wide * 0.92, 0.048], [wide, 0.034], [wide, 0]];
    kit.add(style === 'wood' ? 'wood' : 'plaster', sweep(profile, outline(hole, lite ? 6 : 12), { board: style === 'wood' ? 3 : undefined, step: lite ? undefined : 0.7 }), vary(rand, tone, 0.06), [0, 0, 0], { keepUv: true });
    return;
  }
  const block = (points: readonly P2[], thick: number) => kit.add('carved', slab(points.map(([x, y]) => [x + off(rand, 0.004), y + off(rand, 0.004)] as P2), thick, lite ? 0 : 0.009, { edge: 1.05 }), vary(rand, tone, 0.09), [0, 0, -0.002], { shift: rand() * 2 });
  const spring = arch > 0 ? h - arch : h;
  for (const side of [-1, 1]) {
    const n = Math.max(1, Math.round(spring / (lite ? 0.46 : 0.36)));
    let y = 0;
    const cuts = Array.from({ length: n }, () => span(rand, 0.8, 1.2));
    const sum = cuts.reduce((a, b) => a + b, 0);
    cuts.forEach((k, i) => {
      const tall = (spring * k) / sum;
      const long = wide * ((i + (side > 0 ? 1 : 0)) % 2 ? 0.86 : 1.35) * span(rand, 0.95, 1.05);
      const [a, b] = [side * (w / 2 - 0.006), side * (w / 2 + long)];
      const [l, r] = [Math.min(a, b), Math.max(a, b)];
      block([[l, y + 0.003], [r, y + 0.003], [r, y + tall - 0.003], [l, y + tall - 0.003]], span(rand, 0.034, 0.05));
      y += tall;
    });
  }
  if (arch > 0) {
    // Aduelas: cada uma vai da borda do vão até a moldura, apontada para o centro do arco.
    const curve = outline(hole, 40).slice(1, -1);
    const around = curve.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - curve[i][0], p[1] - curve[i][1]), 0);
    const n = Math.max(lite ? 5 : 7, Math.round(around / (lite ? 0.27 : 0.17)) | 1);
    const spot = (t: number, out: number): P2 => {
      const f = Math.min(39.999, Math.max(0, t * 40));
      const i = Math.floor(f);
      const [a, b] = [curve[i], curve[i + 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [a[0] + (b[0] - a[0]) * (f - i) - ((b[1] - a[1]) / l) * out, a[1] + (b[1] - a[1]) * (f - i) + ((b[0] - a[0]) / l) * out];
    };
    for (let i = 0; i < n; i++) {
      const key = keystone && i === (n - 1) / 2;
      const [t0, t1] = [i / n + 0.004, (i + 1) / n - 0.004];
      const out = wide * (key ? 1.5 : 1.12) * span(rand, 0.96, 1.05);
      block([spot(t0, -0.006), spot(t1, -0.006), spot(t1, out), spot(t0, out)].reverse(), key ? 0.066 : span(rand, 0.036, 0.05));
    }
    return;
  }
  const reach = w / 2 + wide * 1.5;
  const tall = wide * 1.35;
  if (lite || !keystone || w < 0.7) {
    block([[-reach, h - 0.004], [reach, h - 0.004], [reach, h + tall], [-reach, h + tall]], 0.052);
    return;
  }
  const k = wide * 0.5;
  block([[-reach, h - 0.004], [-k - 0.004, h - 0.004], [-k * 1.35 - 0.004, h + tall], [-reach, h + tall]], 0.045);
  block([[k + 0.004, h - 0.004], [reach, h - 0.004], [reach, h + tall], [k * 1.35 + 0.004, h + tall]], 0.045);
  block([[-k, h - 0.012], [k, h - 0.012], [k * 1.35, h + tall * 1.12], [-k * 1.35, h + tall * 1.12]], 0.066);
}

/** Soleira de porta ou peitoril de janela, em pedra. */
export function stoneSill(kit: Kit, rand: Rand, { w = 1, depth = 0.2, tone = '#c4ab86', door = false, lite = false }: { w?: number; depth?: number; tone?: Tint; door?: boolean; lite?: boolean } = {}): void {
  const [out, tall] = door ? [0.14, 0.05] : [0.065, 0.055];
  const wide = w + (door ? 0.24 : 0.16);
  const y = door ? 0.022 : 0.006;
  // A tampa passa por dentro do vão; a parte da frente avança e tem as pontas à mostra.
  if (depth > 0.01) kit.add('carved', sheet([[-w / 2 - BITE, y, 0.002], [w / 2 + BITE, y, 0.002], [w / 2 + BITE, y + 0.006, -depth], [-w / 2 - BITE, y + 0.006, -depth]], lite ? 1 : 2, 1), tone, [0, 0, 0], { shade: 0.92 });
  kit.box('carved', [wide, tall, out + 0.01], vary(rand, tone, 0.06), [off(rand, 0.004), y - tall / 2, out / 2 - 0.005], { bevel: lite ? 0 : 0.011, hide: '-z', cuts: [lite ? 1 : 2, 1, 1], edge: 1.14, turn: [door ? 0 : 0.04, 0, off(rand, 0.004)] });
  if (!door && !lite) kit.box('carved', [wide - 0.05, 0.03, out * 0.6], tone, [0, y - tall - 0.012, out * 0.3 - 0.004], { bevel: 0.006, hide: '-z +y', shade: 0.9 });
}

function trimOf(kit: Kit, rand: Rand, hole: Hole, depth: number, trim: Trim, tone: Tint, door: boolean, lite = false): void {
  if (trim === 'none') return;
  stoneSurround(kit, rand, { ...hole, tone, style: trim, wide: door ? 0.19 : 0.13, lite });
  stoneSill(kit, rand, { w: hole.w, depth, tone, door, lite });
}

// ─── Ferragem ────────────────────────────────────────────────────────────────

/** Tira de ferro batido com ponta de lança e cravos; a dobradiça fica em x=0 e a tira corre para `dir`. */
function strap(kit: Kit, rand: Rand, x: number, y: number, z: number, long: number, dir: number, color: Tint = IRON): void {
  const t = 0.025;
  const shape: P2[] = [[0, -t], [long * 0.86, -t * 0.72], [long * 0.9, -t * 1.5], [long, 0], [long * 0.9, t * 1.5], [long * 0.86, t * 0.72], [0, t]];
  const points = dir > 0 ? shape : shape.map(([a, b]) => [-a, b] as P2).reverse();
  kit.group([x, y, z], [0, 0, off(rand, 0.012)], () => {
    kit.add('rust', slab(points, 0.007, 0.004, { edge: 1.3, thin: true }), color, [0, 0, 0], { shift: rand() });
    for (const k of [0.12, 0.45, 0.78]) kit.add('steel', stud(0.013, 0.009, 5), color, [dir * long * k, 0, 0.0065], { shade: 1.3 });
    kit.tube('rust', 0.013, 0.013, 0.085, color, [-dir * 0.006, 0, 0.006], { sides: 5, shade: 0.9, open: true });
  });
}

/** Argola de puxar com espelho redondo. */
function ringPull(kit: Kit, rand: Rand, x: number, y: number, z: number, r = 0.055, color: Tint = '#4a3f36'): void {
  kit.add('steel', stud(r * 0.85, 0.012, 8), color, [x, y, z]);
  kit.add('steel', stud(0.016, 0.02, 5), color, [x, y, z + 0.008], { shade: 1.25 });
  kit.add('steel', new THREE.TorusGeometry(r, 0.0075, 4, 11), color, [x, y - r * 0.82, z + 0.017], { turn: [off(rand, 0.06) - 0.1, 0, off(rand, 0.2)], shade: 1.35 });
}

/** Ferrolho corrido com guias e cadeado. */
function slideBolt(kit: Kit, rand: Rand, x: number, y: number, z: number, long = 0.34, color: Tint = '#4b443e'): void {
  kit.add('steel', slab(rect(long * 0.42, 0.075), 0.005, 0.003, { thin: true }), color, [x - long * 0.2, y, z], { shade: 0.8 });
  kit.add('steel', slab(rect(long * 0.2, 0.075), 0.005, 0.003, { thin: true }), color, [x + long * 0.3, y, z], { shade: 0.8 });
  kit.tube('steel', 0.009, 0.009, long, color, [x, y, z + 0.018], { turn: [0, 0, Math.PI / 2], sides: 5, shade: 1.4 });
  for (const k of [-0.34, -0.1, 0.3]) kit.box('steel', [0.022, 0.034, 0.026], color, [x + long * k, y, z + 0.015], { hide: '-z', bevel: 0 });
  // Cadeado pendurado na ponta.
  const lx = x - long * 0.3;
  kit.add('steel', new THREE.TorusGeometry(0.015, 0.0034, 3, 6, Math.PI), '#8b8880', [lx, y - 0.03, z + 0.028], { turn: [0.1, 0, off(rand, 0.15)] });
  kit.box('steel', [0.044, 0.038, 0.016], '#9a7a3a', [lx, y - 0.05, z + 0.028], { bevel: 0.004, hide: '-z', turn: [0.1, 0, off(rand, 0.12)] });
}

/** Contorno de uma folha entre x0 e x1, com o topo do vão. */
function leafPath(x0: number, x1: number, y0: number, top: (x: number) => number, steps: number): P2[] {
  const points: P2[] = [[x0, y0]];
  for (let i = 0; i <= steps; i++) points.push([x0 + ((x1 - x0) * i) / steps, top(x0 + ((x1 - x0) * i) / steps)]);
  points.push([x1, y0]);
  return points;
}

// ─── Portas de madeira ───────────────────────────────────────────────────────

export type DoorStyle = 'straps' | 'ledged' | 'studded' | 'panel';

interface LeafOptions {
  style: DoorStyle;
  tone: Tint;
  finish: Finish;
  iron: Tint;
  /** Lado da dobradiça: -1 esquerda, 1 direita. */
  hinge: number;
  open: number;
}

/** Folha de porta entre x0 e x1, com o topo do vão; a frente das tábuas fica logo acima de z. */
function woodLeaf(kit: Kit, rand: Rand, x0: number, x1: number, top: (x: number) => number, z: number, { style, tone, finish, iron, hinge, open }: LeafOptions): void {
  const wide = x1 - x0;
  const foot = 0.018;
  const tall = Math.min(top(x0 + 0.01), top(x1 - 0.01));
  const arched = Math.abs(top(x0 + 0.01) - top((x0 + x1) / 2)) > 0.02 || Math.abs(top(x1 - 0.01) - top((x0 + x1) / 2)) > 0.02;
  const pivot = hinge < 0 ? x0 : x1;
  const work = () => {
    if (open > 0.02) {
      // Folha aberta mostra a espessura e as costas.
      const points = leafPath(x0 - pivot, x1 - pivot, foot, (x) => top(x + pivot), arched ? 9 : 1).reverse();
      kit.add(finish, slab(points, 0.036, 0.002, { back: true }), tone, [0, 0, -0.036], { shade: 0.8 });
      for (const y of [0.32, tall * 0.55, tall - 0.3]) kit.box(finish, [wide - 0.12, 0.11, 0.022], tone, [(x0 + x1) / 2 - pivot, y, -0.047], { hide: '+z', shade: 0.75 });
    }
    kit.group([-pivot, 0, 0], 0, () => face());
  };
  const face = () => {
    if (style === 'panel') {
      const stile = Math.min(0.11, wide * 0.17);
      const path = leafPath(x0, x1, foot, top, arched ? 9 : 1);
      kit.add(finish, sheet([[x0, foot, 0], [x1, foot, 0], [x1, tall, 0], [x0, tall, 0]], 1, 3), tone, [0, 0, 0.002], { shade: 0.62 });
      if (arched) kit.add(finish, slab([[x0, tall - 0.02] as P2, ...path.slice(1, -1), [x1, tall - 0.02] as P2].reverse(), 0.004, 0), tone, [0, 0, -0.001], { shade: 0.62 });
      kit.add(finish, sweep([[-stile, 0.002], [-stile, 0.02], [-stile + 0.008, 0.027], [-0.006, 0.027], [0, 0.021], [0, 0]], path, { closed: true, shades: [0.45, 0.8, 1.05, 1, 0.9, 0.5], board: Math.floor(rand() * 9), step: 0.8 }), tone, [0, 0, 0], { keepUv: true });
      const rails = tall > 1.9 ? [foot + stile + (tall - foot) * 0.2, foot + (tall - foot) * 0.46] : [foot + (tall - foot) * 0.45];
      for (const y of rails) kit.box(finish, [wide - stile * 2 + 0.01, stile * 0.9, 0.025], tone, [(x0 + x1) / 2, y, 0.0145], { hide: '-z -x +x', bevel: 0.006, shade: 1 + off(rand, 0.06) });
      const edges = [foot + stile, ...rails.flatMap((y) => [y - stile * 0.45, y + stile * 0.45]), tall - stile];
      for (let i = 0; i < edges.length; i += 2) {
        const [a, b] = [edges[i] + 0.016, edges[i + 1] - 0.016];
        const [l, r] = [x0 + stile + 0.016, x1 - stile - 0.016];
        if (b - a > 0.05) kit.add(finish, slab([[l, a], [r, a], [r, b], [l, b]], 0.017, 0.03, { edge: 0.86 }), tone, [0, 0, 0.002], { shade: 1 + off(rand, 0.07), shift: rand() });
      }
      return;
    }
    boards(kit, rand, { x: [x0, x1], y: foot, top, color: tone, finish, board: 0.155, thick: 0.016, groove: 0.007, rows: tall > 1.5 ? 4 : 2, ragged: 0.022, back: DARK });
    const lines = tall > 1.7 ? [0.34, tall * 0.52, tall - 0.26] : [tall * 0.2, tall * 0.8];
    if (style === 'ledged') {
      for (const y of lines) {
        kit.box(finish, [wide - 0.05, 0.13, 0.03], tone, [(x0 + x1) / 2, y, 0.03], { hide: '-z', bevel: 0.006, edge: 1.2, shade: 1.06 + off(rand, 0.1), turn: [0, 0, off(rand, 0.008)] });
        for (let i = 0; i < Math.round(wide / 0.16); i++) kit.add('rust', stud(0.0085, 0.006, 5), iron, [x0 + 0.08 + i * 0.158 + off(rand, 0.01), y + (i % 2 ? 0.032 : -0.032) + off(rand, 0.006), 0.0445]);
      }
      return;
    }
    if (style === 'studded') {
      const [cols, rows] = [Math.max(3, Math.round(wide / 0.2)), Math.max(3, Math.round(tall / 0.42))];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        kit.add('steel', stud(0.021, 0.018, 6), iron, [x0 + (wide * (c + 0.5)) / cols, foot + 0.17 + ((tall - 0.36) * r) / (rows - 1), 0.016], { shade: 1.2 });
      }
      kit.box('rust', [wide - 0.02, 0.2, 0.004], iron, [(x0 + x1) / 2, foot + 0.12, 0.02], { hide: '-z', bevel: 0.002, shade: 0.95 });
      return;
    }
    kit.box(finish, [wide - 0.06, 0.12, 0.026], tone, [(x0 + x1) / 2, lines[1] + 0.02, 0.028], { hide: '-z', bevel: 0.006, edge: 1.2, shade: 1.05 });
    for (const y of [lines[0], lines[lines.length - 1]]) strap(kit, rand, hinge < 0 ? x0 + 0.004 : x1 - 0.004, y, 0.017, wide * 0.86, -hinge, iron);
    for (let i = 0; i < 3; i++) kit.add('rust', stud(0.009, 0.007, 5), iron, [x0 + wide * (0.2 + i * 0.3), lines[1] + 0.02, 0.0405]);
  };
  kit.group([pivot, 0, z], hinge < 0 ? -open : open, work);
}

export interface WoodDoorOptions extends OpeningOptions {
  style?: DoorStyle;
  /** Tinta velha por cima da madeira, na cor de `tone`. */
  painted?: boolean;
  iron?: Tint;
  /** Abertura das folhas em radianos, para fora: 0 = fechada. Um número ou um por folha. */
  ajar?: number | readonly [number, number];
  /** Ferrolho e cadeado por fora. */
  bolt?: boolean;
}

const WOODS = ['#9c8062', '#8b7155', '#a98e6c', '#7d654c'] as const;

function frameFor(kit: Kit, hole: Hole, depth: number, finish: Finish, tone: Tint, wide: number): { inner: Hole; z: number } {
  const z = -depth;
  jamb(kit, hole, finish, tone, z, wide, Math.max(0.075, Math.min(0.1, depth)), { board: 1, steps: 14 });
  return { inner: shrink(hole, wide - 0.004), z: z + 0.022 };
}

/** Porta dupla de madeira velha: tábuas, travessas, tiras de ferro, cravos, argolas e ferrolho. */
export function doubleDoor(kit: Kit, rand: Rand, { w = 1.9, h = 2.6, depth = 0.22, arch = 0, tone, trim = 'stone', trimTone = '#c9b08a', style = 'straps', painted = false, iron = IRON, ajar = 0, bolt = true, aging }: WoodDoorOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.45, footHeight: 0.24 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone ?? pick(rand, WOODS), 0.05);
  const finish: Finish = painted ? 'woodpaint' : 'wood';
  const { inner, z } = frameFor(kit, hole, depth, finish, color.clone().multiplyScalar(0.78), 0.075);
  voidAt(kit, inner, z - 0.012);
  const top = (x: number) => topAt(inner, x) - 0.004;
  const open = typeof ajar === 'number' ? [ajar, ajar * span(rand, 0.2, 0.7)] : ajar;
  const [l, r] = [-inner.w / 2, inner.w / 2];
  const seam = off(rand, 0.003);
  woodLeaf(kit, rand, l + 0.004, seam - 0.004, top, z, { style, tone: color, finish, iron, hinge: -1, open: open[0] });
  woodLeaf(kit, rand, seam + 0.004, r - 0.004, top, z, { style, tone: color, finish, iron, hinge: 1, open: open[1] });
  const shut = open[0] < 0.02 && open[1] < 0.02;
  // Mata-junta no encontro das folhas.
  if (shut) kit.box(finish, [0.05, top(0) - 0.03, 0.02], color, [seam, (top(0) + 0.03) / 2, z + 0.027], { hide: '-z', bevel: 0.006, cuts: [1, 3, 1], edge: 1.2, shade: 0.95 });
  if (shut) for (const side of [-1, 1]) ringPull(kit, rand, side * 0.13, Math.min(1.08, h * 0.45), z + (style === 'panel' ? 0.03 : 0.018));
  if (shut && bolt) slideBolt(kit, rand, 0, Math.min(1.3, h * 0.54), z + 0.042);
  trimOf(kit, rand, hole, depth, trim, trimTone, true);
}

/** Porta simples de madeira. */
export function woodDoor(kit: Kit, rand: Rand, { w = 0.95, h = 2.1, depth = 0.16, arch = 0, tone, trim = 'stone', trimTone = '#c9b08a', style, painted = false, iron = IRON, ajar = 0, bolt = false, aging }: WoodDoorOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.45, footHeight: 0.22 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone ?? pick(rand, WOODS), 0.05);
  const finish: Finish = painted ? 'woodpaint' : 'wood';
  const look = style ?? pick(rand, ['ledged', 'straps', 'panel'] as const);
  const { inner, z } = frameFor(kit, hole, depth, finish, color.clone().multiplyScalar(0.8), 0.065);
  voidAt(kit, inner, z - 0.012);
  const hinge = rand() < 0.5 ? -1 : 1;
  const open = typeof ajar === 'number' ? ajar : ajar[0];
  woodLeaf(kit, rand, -inner.w / 2 + 0.004, inner.w / 2 - 0.004, (x) => topAt(inner, x) - 0.004, z, { style: look, tone: color, finish, iron, hinge, open });
  if (open < 0.02) {
    const x = -hinge * (inner.w / 2 - 0.075);
    if (look === 'panel') {
      kit.box('steel', [0.042, 0.2, 0.005], '#6b5836', [x, 1.02, z + 0.0295], { hide: '-z', bevel: 0.002 });
      kit.wire('steel', [[x, 1.05, z + 0.03], [x, 1.05, z + 0.065], [x + hinge * 0.03, 1.052, z + 0.07], [x + hinge * 0.11, 1.045, z + 0.066]], 0.0075, '#8d7444', { sides: 5, steps: 7 });
    } else ringPull(kit, rand, x, 1.02, z + 0.018, 0.045);
    if (bolt) slideBolt(kit, rand, -hinge * (inner.w / 2 - 0.12), 1.26, z + 0.018, 0.26);
  }
  trimOf(kit, rand, hole, depth, trim, trimTone, true);
}

export interface DoorLeafOptions {
  w?: number;
  /** Altura da borda livre; a da dobradiça fica em h - rise. */
  h?: number;
  d?: number;
  rise?: number;
  /** Lado da dobradiça em x. */
  hinge?: -1 | 1;
  tone?: Tint;
  /** Tinta velha descascando por cima da madeira, na cor de `tone`. */
  painted?: boolean;
  iron?: Tint;
  aging?: Aging;
}

/**
 * Folha de portão grande, solta, vista dos dois lados: tábuas em duas alturas, moldura, travessas, tiras de ferro com cravos,
 * argola, e nas costas escoras em diagonal e ferrolho de chão. Origem no centro da base; enche a caixa w x h x d.
 */
export function doorLeaf(kit: Kit, rand: Rand, { w = 2.44, h = 5.2, d = 0.12, rise = 0.5, hinge = -1, tone, painted = false, iron = IRON, aging }: DoorLeafOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.9, footHeight: 0.24, footColor: '#4a3823', dust: 0.4, blotch: 0.26 }));
  const color = vary(rand, tone ?? (painted ? '#5b8489' : pick(rand, ['#806549', '#765c41', '#88704f'])), 0.04);
  const wood: Finish = painted ? 'woodpaint' : 'wood';
  const bare = new THREE.Color('#8f775b');
  const seed = rand() * 40;
  const free = -hinge;
  const k = Math.min(1, d / 0.12);
  // Do meio para fora: tábua, moldura e travessa, ferro, cravo; o cravo encosta na face da caixa.
  const [plank, frame, plate] = [d / 2 - 0.034 * k, d / 2 - 0.012 * k, 0.006 * k];
  const top = (x: number) => topAt({ w: w * 2, h, arch: rise }, Math.min(w * 0.9999, Math.max(0, w / 2 - x * free)));
  // Gasto: descascado em tira, mais forte embaixo e na altura da mão; madeira crua clareia onde se pega.
  const wearOf = (lane: number | null): Paint => (at, _, c) => {
    const hand = Math.exp(-(((at.x * free - w * 0.42) / 0.3) ** 2) - ((at.y - 1.2) / 0.5) ** 2);
    const run = noise(lane ?? at.x * 5 + seed, at.y * 1.3, seed);
    if (painted) c.lerp(bare, Math.min(0.92, smooth(0.6, 0.78, run + 0.3 * Math.exp(-at.y / 0.35) + hand * 0.25)));
    else c.lerp(bare, hand * 0.45);
    // Escorrido de chuva, do topo para baixo.
    c.multiplyScalar(1 - 0.34 * smooth(0.45, 0.85, noise(lane ?? at.x * 5, at.y * 0.5, seed + 7)) - 0.14 * smooth(h * 0.6, h, at.y));
  };
  const wear = wearOf(null);
  const half = h * 0.5;
  const rail = 0.17;
  const stile = 0.15;
  // Miolo: a espessura vista de lado, em cima e embaixo.
  const path = leafPath(-w / 2, w / 2, 0.012, top, 8);
  kit.add(wood, sweep([[-0.004, plank], [0, plank - 0.004], [0, -plank + 0.004], [-0.004, -plank]], path, { closed: true, step: 1.3 }), color, [0, 0, 0], { shade: 0.72, paint: wear });
  for (const face of [0, 1]) kit.group([0, 0, 0], face ? Math.PI : 0, () => {
    const s = face ? -1 : 1;
    const [hang, open] = [hinge * s, free * s];
    const roof = (x: number) => top(x * s);
    const [x0, x1] = [-w / 2, w / 2];
    const base = plank - 0.018 * k;
    // Tábuas: metade de baixo e metade de cima, com a emenda atrás da travessa do meio.
    const row = { x: [x0 + 0.03, x1 - 0.03] as P2, color, finish: wood, board: 0.23, thick: 0.018 * k, groove: 0.009, tones: 0.24, back: DARK, z: base, paintOf: () => wearOf(rand() * 60) };
    boards(kit, rand, { ...row, y: 0.006, top: half, rows: [0, 0.045, 0.13, 0.34, 0.66, 1], ragged: 0.05 });
    const lost = face === 0 && rand() < 0.5 ? 2 + Math.floor(rand() * 6) : -1;
    boards(kit, rand, { ...row, y: half + 0.004, top: (x) => roof(x) - 0.03, rows: 3, skip: (i) => i === lost });
    if (lost >= 0) kit.add(wood, surface(6, 1, (u, v) => { const x = (x0 + 0.05) * (1 - 2 * u); return [x, half + (roof(x) - 0.04 - half) * v, base - 0.002]; }), color, [0, 0, 0], { shade: 0.38 });
    const part = (size: Vec3, at: Vec3, options: Parameters<Kit['box']>[4] = {}) => kit.box(wood, size, color, at, { hide: '-z', bevel: 0.009, edge: 1.22, shade: 1 + off(rand, 0.09), paint: wear, ...options });
    const deep = frame - plank + 0.004;
    const fz = plank - 0.004 + deep / 2;
    // Moldura: montantes em duas peças e o arco em cima.
    for (const e of [-1, 1]) {
      const tall = roof(e * (w / 2 - stile)) - rail * 0.7;
      part([stile, half - 0.01, deep], [e * (w / 2 - stile / 2), half / 2 + 0.008, fz], { cuts: [1, 3, 1], shade: 0.94 });
      part([stile, tall - half, deep], [e * (w / 2 - stile / 2), (tall + half) / 2, fz], { cuts: [1, 2, 1], shade: 0.98 });
    }
    kit.add(wood, sweep([[-rail, plank - 0.002], [-rail, frame - 0.008], [-rail + 0.008, frame], [-0.008, frame], [0, frame - 0.008], [0, plank - 0.004]], leafPath(x0, x1, 0, roof, 8).slice(1, -1), { caps: true, shades: [0.5, 0.9, 1.2, 1.1, 1.05, 0.7], board: Math.floor(rand() * 9) }), color, [0, 0, 0], { keepUv: true, paint: wear });
    // Travessas.
    const lines = [0.66, half, h - rise - 0.62];
    const inner = w - stile * 2 + 0.006;
    lines.forEach((y, i) => part([inner, i === 1 ? 0.2 : 0.17, deep], [0, y, fz], { hide: '-z -x +x', cuts: [3, 1, 1], turn: [0, 0, off(rand, 0.004)] }));
    const nail = (x: number, y: number, z: number, r = 0.013) => kit.add('steel', stud(r, Math.min(0.012 * k, d / 2 - z), 5), iron, [x, y, z], { shade: 1.35 });
    for (let i = 0; i < 10; i++) nail(x0 + stile + (inner * (i + 0.5)) / 10, half + (i % 2 ? 0.05 : -0.05), frame);
    // Chapa da argola, com o buraco da chave.
    const px = open * (w / 2 - stile / 2);
    kit.add('rust', slab([[px - 0.06, 1.02], [px - 0.045, 1], [px + 0.045, 1], [px + 0.06, 1.02], [px + 0.06, 1.36], [px, 1.41], [px - 0.06, 1.36]], plate, 0.003, { edge: 1.25, thin: true }), iron, [0, 0, frame]);
    if (face === 0) {
      // Frente: tiras de ferro saindo da dobradiça.
      for (const y of [lines[0], lines[2]]) {
        const t = 0.042;
        const long = w * 0.84;
        const shape: P2[] = [[0, -t], [long * 0.84, -t * 0.62], [long * 0.89, -t * 1.7], [long, 0], [long * 0.89, t * 1.7], [long * 0.84, t * 0.62], [0, t]];
        const from = hang * (w / 2 - 0.004);
        kit.add('rust', slab(hang < 0 ? shape : shape.map(([a, b]) => [-a, b] as P2).reverse(), plate, 0.005, { edge: 1.35, thin: true }), iron, [from, y, frame], { turn: [0, 0, off(rand, 0.004)] });
        for (let i = 0; i < 7; i++) nail(from - hang * long * (0.05 + i * 0.128), y, frame + plate, 0.018);
      }
      const r = 0.062;
      kit.add('steel', stud(0.03, 0.006 * k, 7), iron, [px, 1.3, frame + plate], { shade: 1.2 });
      kit.add('steel', new THREE.TorusGeometry(r, 0.0062 * k, 3, 11), iron, [px, 1.3 - r, frame + plate], { turn: [0, 0, off(rand, 0.2)], shade: 1.5 });
      kit.add('cloth', slab([[px - 0.007, 1.045], [px + 0.007, 1.045], [px + 0.004, 1.085], [px - 0.004, 1.085]], 0.0008, 0, { thin: true }), DARK, [0, 0, frame + plate], { clean: true });
      // Remendo pregado de qualquer jeito.
      if (rand() < 0.6) {
        const [cx, cy, turn] = [off(rand, w * 0.18), span(rand, 1.35, 1.9), off(rand, 0.16)];
        kit.box('wood', [w * 0.36, 0.13, 0.016], '#a58d6c', [cx, cy, plank + 0.007], { hide: '-z', bevel: 0.004, turn: [0, 0, turn], shade: 0.95 });
        for (const e of [-1, 1]) for (const f of [-1, 1]) nail(cx + e * w * 0.155 * Math.cos(turn) - f * 0.035 * Math.sin(turn), cy + e * w * 0.155 * Math.sin(turn) + f * 0.035, plank + 0.015, 0.008);
      }
      return;
    }
    // Costas: escoras do pé da dobradiça para a ponta livre, e ferrolho de chão.
    for (const [a, b] of [[lines[0] + 0.085, lines[1] - 0.1], [lines[1] + 0.1, lines[2] - 0.085]]) {
      const [p, q] = [[hang * (w / 2 - stile - 0.02), a], [open * (w / 2 - stile - 0.02), b]];
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const turn = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const [c, n] = [Math.cos(turn), Math.sin(turn)];
      // Pontas cortadas rente à travessa.
      const cut = Math.abs((0.075 * c) / (n || 1e-3));
      const up = Math.sign(n * c) || 1;
      const local: P2[] = [[-long / 2 - up * cut, -0.075], [long / 2 - up * cut, -0.075], [long / 2 + up * cut, 0.075], [-long / 2 + up * cut, 0.075]];
      kit.add(wood, slab(c < 0 ? local.map(([x, y]) => [x, y] as P2) : local, deep, 0.008, { edge: 1.2 }), color, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, plank - 0.004], { turn: [0, 0, turn], grain: 0, shade: 0.97 + off(rand, 0.06), paint: wear });
    }
    for (const y of [lines[0], lines[2]]) for (let i = 0; i < 7; i++) nail(x0 + stile + (inner * (i + 0.5)) / 7, y + (i % 2 ? 0.045 : -0.045), frame, 0.011);
    kit.box('steel', [0.018, 1.02, 0.01 * k], iron, [px, 0.53, frame + 0.005 * k], { bevel: 0.003, hide: '-z', shade: 1.4 });
    for (const y of [0.14, 0.52, 0.9]) kit.box('rust', [0.075, 0.03, 0.0118 * k], iron, [px, y, frame + 0.0059 * k], { bevel: 0.002, hide: '-z', shade: 1.15 });
    for (const y of [lines[0], lines[2]]) kit.box('rust', [0.3, 0.075, plate], iron, [hang * (w / 2 - 0.155), y, frame + plate / 2], { hide: '-z', bevel: 0.002, edge: 1.3 });
  });
}

// ─── Portas de metal ─────────────────────────────────────────────────────────

export interface MetalDoorOptions extends OpeningOptions {
  /** Respiro de aletas, vidro aramado ou chapa lisa. */
  panel?: 'vent' | 'glass' | 'plain';
  /** Faixa de alerta amarela e preta no pé. */
  hazard?: boolean;
  rust?: number;
}

/** Porta de aço: folha com vincos, chapa de pé rebitada, dobradiças, maçaneta de alavanca e fechadura. */
export function metalDoor(kit: Kit, rand: Rand, { w = 0.95, h = 2.1, depth = 0.14, arch = 0, tone = '#5d7468', trim = 'none', trimTone = '#c9b08a', panel, hazard = false, rust = 0.5, aging }: MetalDoorOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, rust, dust: 0.25 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone, 0.05);
  const z = -depth;
  jamb(kit, hole, 'paint', color.clone().multiplyScalar(0.72), z, 0.055, Math.max(0.07, Math.min(0.1, depth)));
  const inner = shrink(hole, 0.05);
  const at = z + 0.03;
  const path = leafPath(-inner.w / 2, inner.w / 2, 0.012, (x) => topAt(inner, x), arch ? 8 : 1);
  kit.add('paint', slab(path.slice().reverse(), 0.022, 0.004, { edge: 1.18 }), color, [0, 0, at - 0.022]);
  // Vincos da chapa: dois quadros afundados.
  const kind = panel ?? pick(rand, ['vent', 'plain', 'glass'] as const);
  const top = topAt(inner, inner.w / 2 - 0.05);
  const [px, wide] = [0, inner.w - 0.26];
  const frame = (y0: number, y1: number, shade: number) => {
    const ring: P2[] = [[px - wide / 2, y0], [px - wide / 2, y1], [px + wide / 2, y1], [px + wide / 2, y0]];
    kit.add('paint', sweep([[-0.012, 0.0005], [0, 0.006], [0.012, 0.0005]], ring, { closed: true, shades: [0.75, 1.2, 0.8] }), color, [0, 0, at], { keepUv: true, shade });
  };
  frame(0.42, 0.95, 1);
  if (kind === 'plain') frame(1.2, top - 0.16, 1);
  const hinge = rand() < 0.5 ? -1 : 1;
  if (kind === 'vent') {
    const q = new Quads();
    const [y0, y1] = [top - 0.5, top - 0.18];
    for (let i = 0; i < 7; i++) {
      const [a, b] = [y0 + ((y1 - y0) * i) / 7, y0 + ((y1 - y0) * (i + 1)) / 7];
      q.face([[-wide / 2, a, 0.016], [wide / 2, a, 0.016], [wide / 2, b, 0.001], [-wide / 2, b, 0.001]], [0, 0.4, 0.92], [[0, a], [wide, a], [wide, b], [0, b]], [1.1, 1.1, 0.45, 0.45]);
      q.face([[-wide / 2, a, 0.001], [wide / 2, a, 0.001], [wide / 2, a, 0.016], [-wide / 2, a, 0.016]], [0, -1, 0], [[0, 0], [wide, 0], [wide, 0.02], [0, 0.02]], 0.35);
    }
    kit.add('paint', q.geometry(), color, [0, 0, at], { keepUv: true });
    frame(y0 - 0.012, y1 + 0.012, 1.05);
  }
  if (kind === 'glass') {
    const [y0, y1, x] = [top - 0.62, top - 0.18, 0.13];
    kit.add('glass', sheet([[-x, y0, 0], [x, y0, 0], [x, y1, 0], [-x, y1, 0]]), '#1a2422', [0, 0, at + 0.002]);
    // Arame dentro do vidro.
    for (let i = 1; i < 4; i++) bar(kit, 'steel', [-x + (x * i) / 2, y0], [-x + (x * i) / 2, y1], 0.002, 0.0008, '#5a615f', at + 0.002, { bevel: 0, hide: '-z -x +x -y +y' });
    for (let i = 1; i < 6; i++) bar(kit, 'steel', [-x, y0 + ((y1 - y0) * i) / 6], [x, y0 + ((y1 - y0) * i) / 6], 0.002, 0.0008, '#5a615f', at + 0.002, { bevel: 0, hide: '-z -x +x -y +y' });
    kit.add('paint', sweep([[-0.006, 0], [-0.006, 0.01], [0.002, 0.014], [0.026, 0.014], [0.032, 0]], [[-x, y0], [-x, y1], [x, y1], [x, y0]], { closed: true, shades: [0.5, 1.1, 1.1, 1, 0.7] }), color, [0, 0, at], { keepUv: true });
  }
  // Chapa de pé, com faixa de alerta se pedirem.
  if (hazard) {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const [x, s] = [-inner.w / 2 + 0.05 + ((inner.w - 0.1) * i) / n, (inner.w - 0.1) / n];
      kit.add('paint', slab([[x, 0.05], [x + s, 0.05], [x + s, 0.25], [x, 0.25]], 0.003, 0), i % 2 ? '#1d1b19' : '#c99a1e', [0, 0, at]);
    }
  } else kit.box('steel', [inner.w - 0.08, 0.2, 0.003], '#7c7f7d', [0, 0.15, at + 0.0015], { hide: '-z', bevel: 0.001, shade: 0.9 });
  for (const x of [-1, 1]) for (const y of [0.07, 0.23]) kit.add('steel', stud(0.007, 0.004, 5), '#8a8d8a', [x * (inner.w / 2 - 0.06), y, at + 0.003]);
  for (const y of [0.25, h * 0.5, top - 0.22]) {
    kit.tube('steel', 0.011, 0.011, 0.11, color, [hinge * (inner.w / 2 - 0.014), y, at + 0.012], { sides: 6, shade: 0.8 });
    kit.box('paint', [0.045, 0.1, 0.004], color, [hinge * (inner.w / 2 - 0.03), y, at + 0.002], { hide: '-z', bevel: 0.0015, shade: 0.9 });
  }
  const x = -hinge * (inner.w / 2 - 0.075);
  kit.box('steel', [0.05, 0.19, 0.008], '#8f9290', [x, 1.03, at + 0.004], { hide: '-z', bevel: 0.003 });
  kit.wire('steel', [[x, 1.06, at], [x, 1.06, at + 0.045], [x + hinge * 0.02, 1.06, at + 0.055], [x + hinge * 0.12, 1.058, at + 0.054]], 0.009, '#a5a8a6', { sides: 6, steps: 7 });
  kit.add('steel', stud(0.012, 0.006, 6), '#5d5f5e', [x, 0.985, at + 0.008]);
  if (trim !== 'none') trimOf(kit, rand, hole, depth, trim, trimTone, true);
}

/** Portão ou porta de chapa ondulada com quadro de cantoneira, travessa em diagonal e cadeado. */
export function sheetDoor(kit: Kit, rand: Rand, { w = 1.1, h = 2.15, depth = 0.12, arch = 0, tone = '#6f8a8c', trim = 'none', trimTone = '#c9b08a', rust = 0.75, aging }: MetalDoorOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.4, rust, dust: 0.2 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone, 0.06);
  const frame = '#5a4a3d';
  const z = -depth;
  jamb(kit, hole, 'rust', frame, z, 0.045, Math.max(0.06, Math.min(0.09, depth)));
  const inner = shrink(hole, 0.042);
  voidAt(kit, inner, z + 0.004);
  const leaves = w > 1.5 ? 2 : 1;
  const at = z + 0.024;
  for (let i = 0; i < leaves; i++) {
    const wide = inner.w / leaves - 0.01;
    const x = leaves === 1 ? 0 : (i ? 1 : -1) * (inner.w / 4);
    const top = Math.min(topAt(inner, x - wide / 2), topAt(inner, x + wide / 2)) - 0.008;
    const kick = [off(rand, wide * 0.25), span(rand, 0.3, 0.6)];
    // Chute na chapa: um amassado raso; e a ponta de baixo levantada.
    const dent = (px: number, y: number) => -0.02 * Math.exp(-(((px - kick[0]) / 0.16) ** 2 + ((y - kick[1]) / 0.2) ** 2)) + 0.03 * smooth(0.25, 0, y) * smooth(wide * 0.1, wide * 0.5, px * (i ? -1 : 1));
    kit.group([x, 0.03, at], [0, 0, off(rand, 0.006)], () => {
      if (arch) kit.add('sheet', slab([...leafPath(-wide / 2, wide / 2, top - 0.05, (px) => topAt(inner, px + x) - 0.036, 8)].reverse(), 0.004, 0), color, [0, 0, 0], { shade: 0.9 });
      kit.add('sheet', corrugated(wide, top - 0.03, { rows: 4, amp: 0.0085, bend: dent }), color, [0, 0, 0.004], { keepUv: true });
      // Quadro de cantoneira por cima.
      const ring: P2[] = [[-wide / 2, 0.02], [-wide / 2, top - 0.05], [wide / 2, top - 0.05], [wide / 2, 0.02]];
      kit.add('rust', sweep([[-0.036, 0.013], [-0.036, 0.019], [0, 0.019], [0, 0]], ring, { closed: true, shades: [0.6, 1.1, 1, 0.7] }), frame, [0, 0, 0], { keepUv: true });
      bar(kit, 'rust', [-wide / 2 + 0.02, top * 0.5], [wide / 2 - 0.02, top * 0.5], 0.036, 0.006, frame, 0.013, { bevel: 0.002 });
      bar(kit, 'rust', [-wide / 2 + 0.03, 0.05], [wide / 2 - 0.03, top * 0.48], 0.032, 0.005, frame, 0.0125, { bevel: 0.002, shade: 0.92 });
      for (const y of [0.05, top * 0.25, top * 0.5, top * 0.75, top - 0.08]) for (const s of [-1, 1]) kit.add('steel', stud(0.008, 0.005, 5), '#8a7a6c', [s * (wide / 2 - 0.018), y, 0.019]);
    });
  }
  const hx = leaves === 2 ? 0 : (inner.w / 2 - 0.05) * (rand() < 0.5 ? -1 : 1);
  slideBolt(kit, rand, hx, 1.06, at + 0.02, 0.24, '#5b4d42');
  if (trim !== 'none') trimOf(kit, rand, hole, depth, trim, trimTone, true);
}

export interface RollerGateOptions extends OpeningOptions {
  /** 0 = fechado, 1 = todo enrolado. */
  open?: number;
  /** Caixa do rolo à mostra em cima. */
  box?: boolean;
  rust?: number;
  /** Pintado na cor de `tone`; falso = aço zincado. */
  painted?: boolean;
}

/** Portão de enrolar: lâminas curvas, guias, soleira com puxador e tranca, caixa do rolo e amassado. */
export function rollerGate(kit: Kit, rand: Rand, { w = 2.6, h = 2.6, depth = 0.2, arch = 0, tone = '#8c9896', trim = 'none', trimTone = '#c9b08a', open = 0, box = true, painted = true, rust = 0.55, aging }: RollerGateOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.4, rust, dust: 0.2, blotch: 0.2 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone, 0.05);
  const metal: Finish = painted ? 'paint' : 'steel';
  const z = -depth;
  voidAt(kit, hole, z + 0.002);
  const roof = box ? 0.26 : 0.03;
  const top = (arch ? h - arch : h) - roof;
  const foot = 0.03 + open * (top - 0.2);
  const at = z + 0.05;
  const [l, r] = [-w / 2 + 0.03, w / 2 - 0.03];
  const pitch = 0.088;
  const count = Math.ceil((top - foot) / pitch);
  const hits = Array.from({ length: 2 + Math.round(w / 1.6) }, () => [span(rand, l, r), span(rand, foot + 0.2, foot + 1.3), span(rand, 0.12, 0.3), span(rand, 0.008, 0.028)]);
  const dent = (x: number, y: number) => -hits.reduce((sum, [a, b, s, deep]) => sum + deep * Math.exp(-(((x - a) / s) ** 2) - ((y - b) / (s * 0.8)) ** 2), 0) - 0.006 * smooth(0.6, 0, Math.min(x - l, r - x)) * noise(y * 3, x);
  const cols = Math.max(3, Math.round(w / 0.42));
  const q = new Quads();
  // Cada lâmina: barriga para fora e encaixe escuro embaixo.
  const rib: [number, number, Vec3, number][] = [[0, 0.002, [0, -0.7, 0.71], 0.45], [0.2, 0.013, [0, -0.25, 0.97], 1], [0.72, 0.014, [0, 0.22, 0.97], 1.06], [1, 0.001, [0, 0.75, 0.66], 0.55]];
  for (let s = 0; s < count; s++) {
    const y = foot + s * pitch;
    const sag = off(rand, 0.0015);
    for (let c = 0; c < cols; c++) for (let k = 0; k < 3; k++) {
      const cells = [[c, k], [c + 1, k], [c + 1, k + 1], [c, k + 1]];
      q.face(cells.map(([a, b]) => { const x = l + ((r - l) * a) / cols; const py = Math.min(top + 0.02, y + rib[b][0] * pitch); return [x, py + sag * (a - cols / 2), rib[b][1] + dent(x, py)] as Vec3; }),
        cells.map(([, b]) => rib[b][2]), cells.map(([a, b]) => [y + rib[b][0] * pitch, ((r - l) * a) / cols] as P2), cells.map(([, b]) => rib[b][3]));
    }
  }
  kit.add(metal, q.geometry(), color, [0, 0, at], { keepUv: true });
  // Barra de baixo com aba, dois puxadores e tranca no meio.
  kit.box(metal, [r - l, 0.07, 0.036], color, [0, foot - 0.002, at + 0.008], { bevel: 0.006, cuts: [cols > 5 ? 3 : 2, 1, 1], shade: 0.8, edge: 1.15 });
  for (const x of [-w * 0.24, w * 0.24]) kit.wire('steel', [[x - 0.06, foot + 0.11, at + 0.012], [x - 0.055, foot + 0.11, at + 0.05], [x + 0.055, foot + 0.11, at + 0.05], [x + 0.06, foot + 0.11, at + 0.012]], 0.007, '#6d6f6c', { sides: 5, steps: 8, tension: 0.2 });
  kit.box('steel', [0.13, 0.09, 0.02], '#5f625f', [0, foot + 0.13, at + 0.02], { hide: '-z', bevel: 0.004 });
  kit.add('steel', stud(0.018, 0.012, 7), '#9b9d99', [0, foot + 0.13, at + 0.03]);
  // Guias em U dos dois lados.
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.028 + BITE / 2);
    kit.box(metal, [0.06 + BITE, top + 0.04, 0.09], color, [x, top / 2, at + 0.004], { hide: '-z -y', bevel: 0.005, cuts: [1, 3, 1], shade: 0.7, edge: 1.2 });
    for (let i = 0; i < 4; i++) kit.add('steel', stud(0.009, 0.006, 5), '#8d8f8b', [x, 0.25 + ((top - 0.4) * i) / 3, at + 0.049]);
  }
  if (box) {
    const deep = Math.max(0.16, Math.min(depth, 0.3));
    kit.add(metal, surface(3, 6, (u, v) => {
      // Tampa curva da caixa do rolo.
      const a = v * Math.PI * 0.5;
      return [(u - 0.5) * (w + BITE), top - 0.01 + (1 - Math.cos(a)) * roof * 0.4 + v * roof * 0.62, z + 0.06 + Math.sin(a + 0.35) * deep * 0.62 + dent((u - 0.5) * w, top)];
    }), color, [0, 0, 0], { keepUv: true, shade: 0.88 });
    kit.box(metal, [w + BITE, 0.03, deep * 0.6], color, [0, top - 0.008, z + 0.06 + deep * 0.2], { bevel: 0.004, shade: 0.6, hide: '-z' });
  }
  if (arch) kit.add(metal, slab(leafPath(-w / 2 - BITE, w / 2 + BITE, h - arch - 0.02, (x) => topAt({ w: w + BITE * 2, h: h + BITE, arch }, x), 12).reverse(), 0.01, 0.002), color, [0, 0, z + 0.03], { shade: 0.75 });
  if (trim !== 'none') trimOf(kit, rand, hole, depth, trim, trimTone, true);
}

// ─── Janelas ─────────────────────────────────────────────────────────────────

const SHUTTERS = ['#5f8087', '#6d7f5c', '#7b5f43', '#8a8f86', '#4f6f7f'] as const;

/** Um lado do vão em que a altura `y` ainda cabe: resolve onde o arco corta. */
function clampX(top: (x: number) => number, y: number, inside: number, outside: number): number {
  if (top(outside) >= y) return outside;
  let [a, b] = [inside, outside];
  for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (top(m) >= y) a = m; else b = m; }
  return a;
}

/** Folha de veneziana entre x0 e x1: quadro, travessa e aletas inclinadas. A frente do quadro fica em z=0.028. */
function louvers(kit: Kit, rand: Rand, x0: number, x1: number, y0: number, top: (x: number) => number, color: Tint, { both = false, broken = 0.05, lite = false } = {}): void {
  const stile = Math.min(0.055, (x1 - x0) * 0.16);
  const curved = Math.abs(top(x0) - top(x1)) > 0.01 || top((x0 + x1) / 2) - top(x0) > 0.01;
  const path = leafPath(x0, x1, y0, top, curved ? (lite ? 4 : 8) : 1);
  const profile: P2[] = lite ? [[-stile, 0], [-stile, 0.027], [0, 0.028], ...(both ? [[0, -0.006] as P2] : [])] : [[-stile, -0.004], [-stile, 0.022], [-stile + 0.005, 0.028], [-0.005, 0.028], [0, 0.022], [0, both ? -0.006 : 0]];
  kit.add('woodpaint', sweep(profile, path, { closed: true, shades: lite ? [0.5, 1.02, 1.08, 0.6] : [0.4, 0.85, 1.1, 1.05, 1.1, 0.6], board: Math.floor(rand() * 9) }), color, [0, 0, 0], { keepUv: true });
  const roof = Math.max(top(x0), top(x1), top((x0 + x1) / 2));
  const middle = y0 + (Math.min(top(x0), top(x1)) - y0) * 0.44;
  const rails = roof - y0 > 0.75 ? [middle] : [];
  if (lite) for (const y of rails) kit.add('woodpaint', sheet([[x0 + stile * 0.9, y - 0.025, 0.026], [x1 - stile * 0.9, y - 0.025, 0.026], [x1 - stile * 0.9, y + 0.025, 0.026], [x0 + stile * 0.9, y + 0.025, 0.026]]), color);
  else for (const y of rails) kit.box('woodpaint', [x1 - x0 - stile * 1.9, 0.05, 0.026], color, [(x0 + x1) / 2, y, 0.013], { hide: '-z -x +x', bevel: 0.005, edge: 1.1 });
  // De longe, metade das aletas com o dobro da largura; a sombra debaixo de cada uma é o fundo escuro.
  const pitch = lite ? 0.092 : 0.044;
  const q = new Quads();
  const [l, r] = [x0 + stile * 0.9, x1 - stile * 0.9];
  const inner = (x: number) => top(x) - stile * 0.9;
  for (let y = y0 + stile * 0.9; y < roof - stile; y += pitch) {
    const upper = Math.min(y + pitch, roof - stile * 0.9);
    if (rails.some((m) => y > m - 0.03 && upper < m + 0.03)) continue;
    const mid = (l + r) / 2;
    const [a, b] = [clampX(inner, y + pitch * 0.5, mid, l), clampX(inner, y + pitch * 0.5, mid, r)];
    if (b - a < 0.04) continue;
    // Uma aleta ou outra saiu do lugar.
    const slip = rand() < broken ? off(rand, 0.02) : 0;
    const [ya, yb] = [y - Math.max(0, slip), y + Math.min(0, slip)];
    q.face([[a, ya, 0.02], [b, yb, 0.02], [b, upper, 0.001], [a, upper, 0.001]], [0, 0.42, 0.91], [[0, a], [0, b], [pitch, b], [pitch, a]].map(([u, v]) => [0.55 + u, v] as P2), [1.1, 1.1, 0.5, 0.5]);
    if (!lite || both) q.face([[a, y, 0.001], [b, y, 0.001], [b, yb, 0.02], [a, ya, 0.02]], [0, -1, 0], [[0.5, a], [0.5, b], [0.52, b], [0.52, a]], 0.3);
  }
  kit.add('woodpaint', q.geometry(), color, [0, 0, 0], { keepUv: true });
  if (both) kit.add('woodpaint', slab(path.slice().reverse(), 0.006, 0, { back: true, thin: lite }), color, [0, 0, -0.012], { shade: 0.7 });
}

/** Folhas de vidro com pinázios, cada vidro numa inclinação um pouco diferente: o reflexo nunca é um espelho só. */
function glazing(kit: Kit, rand: Rand, hole: Hole, z: number, { color, cols = 2, rows = 3, broken = 0, finish = 'paint' as Finish, sash = 0.045, curtain = 0.25, lite = false }: { color: Tint; cols?: number; rows?: number; broken?: number; finish?: Finish; sash?: number; curtain?: number; lite?: boolean }): void {
  const inner = shrink(hole, sash);
  const y0 = sash;
  kit.add(finish, sweep(lite ? [[-sash, 0], [-sash, 0.025], [BITE, 0.027]] : [[-sash, 0], [-sash, 0.02], [-sash + 0.006, 0.027], [BITE, 0.027]], outline(hole, lite ? 6 : 10), { closed: true, shades: lite ? [0.6, 1.02, 1] : [0.6, 1, 1.08, 1], board: 4 }), color, [0, 0, z], { keepUv: true });
  if (hole.arch) voidAt(kit, inner, z + 0.001, '#11181b', 'glass', lite ? 6 : 12);
  const roof = (x: number) => topAt(inner, x);
  const spring = hole.arch ? inner.h - (inner.arch ?? 0) : inner.h;
  const [stepX, stepY] = [inner.w / cols, (spring - y0) / rows];
  const lace = rand() < curtain;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const [a, b] = [-inner.w / 2 + c * stepX, -inner.w / 2 + (c + 1) * stepX];
    const y = y0 + r * stepY;
    const gone = rand() < broken;
    const pane = lace && !gone ? '#5b5548' : '#11181b';
    const [ty, tx] = [off(rand, 0.012), off(rand, 0.012)];
    const q = new Quads();
    const n = new THREE.Vector3(tx, ty, 1).normalize().toArray() as Vec3;
    if (gone) {
      // Vidro quebrado: sobra o escuro e umas pontas no canto.
      q.face([[a, y, 0], [b, y, 0], [b, y + stepY, 0], [a, y + stepY, 0]], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      kit.add('cloth', q.geometry(), DARK, [0, 0, z + 0.002], { clean: true });
      const s = new Quads();
      const [w, h] = [b - a, stepY];
      s.face([[a, y, 0], [a + w * span(rand, 0.4, 0.8), y, 0], [a + w * 0.12, y + h * span(rand, 0.3, 0.6), 0]], n, [[0, 0], [1, 0], [0, 1]]);
      s.face([[b, y + h, 0], [b - w * span(rand, 0.3, 0.7), y + h, 0], [b - w * 0.08, y + h * span(rand, 0.35, 0.7), 0]], n, [[0, 0], [1, 0], [0, 1]]);
      kit.add('glass', s.geometry(), '#2a3638', [0, 0, z + 0.006]);
      continue;
    }
    q.face([[a, y, 0], [b, y, 0], [b, y + stepY, 0], [a, y + stepY, 0]], n, [[a, y], [b, y], [b, y + stepY], [a, y + stepY]], lace ? [0.7, 1, 1.15, 0.85] : 1);
    kit.add('glass', q.geometry(), pane, [0, 0, z + 0.004], { keepUv: true, shade: 1 + off(rand, 0.2) });
  }
  const slim = lite ? 0.026 : 0.022;
  const cut = lite ? { bevel: 0, hide: '-z -y +y' } : { bevel: 0.004, hide: '-z -y +y' };
  for (let c = 1; c < cols; c++) {
    const x = -inner.w / 2 + c * stepX;
    const fat = cols % 2 === 0 && c === cols / 2 ? sash * 1.5 : slim;
    bar(kit, finish, [x, y0 - 0.005], [x, roof(x) + 0.005], fat, fat === slim ? 0.018 : 0.03, color, z + 0.003, cut);
  }
  for (let r = 1; r < rows + (hole.arch ? 1 : 0); r++) bar(kit, finish, [-inner.w / 2 - 0.004, y0 + r * stepY], [inner.w / 2 + 0.004, y0 + r * stepY], slim, 0.016, color, z + 0.003, cut);
}

export interface ShutterWindowOptions extends WindowOptions {
  /** closed = fechada; ajar = folhas entreabertas; open = abertas na parede; broken = uma folha pendurada torta. */
  state?: 'closed' | 'ajar' | 'open' | 'broken';
  frameTone?: Tint;
}

/** Janela com veneziana de duas folhas. */
export function shutterWindow(kit: Kit, rand: Rand, { w = 0.95, h = 1.25, depth = 0.18, arch = 0, tone, frameTone, trim = 'plaster', trimTone = '#d6bf98', state = 'closed', lite = false, aging }: ShutterWindowOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.25, footHeight: 0.12, dust: 0.45, blotch: 0.2 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone ?? pick(rand, SHUTTERS), 0.08);
  const wood = frameTone ?? color.clone().multiplyScalar(0.8);
  const z = -depth;
  const shut = state === 'closed';
  const deep = Math.max(0.055, Math.min(0.09, depth));
  jamb(kit, hole, 'woodpaint', wood, z, 0.04, deep, { bottom: true, steps: 8, lite });
  const inner = shrink(hole, 0.036);
  // Com a folha aberta, aparece a janela de vidro atrás.
  if (shut) voidAt(kit, inner, z + 0.004, DARK, 'cloth', lite ? 6 : 12);
  else kit.group([0, 0.03, 0], 0, () => glazing(kit, rand, { ...inner, h: inner.h - 0.03 }, z + 0.006, { color: wood, rows: h > 1 ? 3 : 2, broken: state === 'broken' ? 0.3 : 0.06, lite }));
  const top = (x: number) => topAt(inner, x) - 0.003;
  const front = z + deep;
  const hinges = [0.2, h * 0.72 - arch * 0.5];
  for (const side of [-1, 1]) {
    const leaf = inner.w / 2 - 0.003;
    const shift = side * (inner.w / 2);
    const roof = (x: number) => top(Math.max(-inner.w / 2, Math.min(inner.w / 2, x + shift)));
    if (state === 'open') {
      // Encostada na parede: quem olha da rua vê as aletas do outro lado da folha.
      const out = side * (w / 2 + (trim === 'none' ? 0.01 : 0.03));
      kit.group([out, 0, trim === 'none' ? 0.012 : 0.05], [0, -side * span(rand, 0.06, 0.3), off(rand, 0.012)], () => {
        louvers(kit, rand, side < 0 ? -leaf : 0, side < 0 ? 0 : leaf, 0.042, (x) => roof(-x), color, { both: true, lite });
        if (!lite) for (const y of hinges) kit.box('rust', [0.09, 0.02, 0.005], IRON, [side * 0.045, y, 0.0305], { hide: '-z', bevel: 0.0015 });
      });
      continue;
    }
    const swing = shut ? 0 : state === 'ajar' ? span(rand, 0.35, 1.25) : side < 0 ? span(rand, 0.9, 1.9) : 0.12;
    const fallen = state === 'broken' && side < 0;
    const hz = shut ? z + 0.018 : Math.max(front - 0.03, -0.02);
    kit.group([side * (inner.w / 2), 0, hz], [0, side < 0 ? -swing : swing, fallen ? span(rand, 0.09, 0.16) : 0], () => {
      louvers(kit, rand, side < 0 ? 0 : -leaf, side < 0 ? leaf : 0, 0.042, roof, color, { both: !shut, broken: state === 'broken' ? 0.2 : 0.05, lite });
      if (!lite) for (const y of hinges) kit.box('rust', [0.09, 0.02, 0.005], IRON, [-side * 0.045, y, 0.0305], { hide: '-z', bevel: 0.0015 });
    });
    if (!lite) for (const y of hinges) kit.tube('rust', 0.008, 0.008, 0.06, IRON, [side * (inner.w / 2 + 0.004), y, hz + 0.03], { sides: 5, open: true });
  }
  if (shut && !lite) kit.box('rust', [0.12, 0.016, 0.008], IRON, [0, h * 0.46, z + 0.05], { hide: '-z', bevel: 0.002, turn: [0, 0, off(rand, 0.1)] });
  trimOf(kit, rand, hole, depth, trim, trimTone, false, lite);
}

export interface GlassWindowOptions extends WindowOptions {
  cols?: number;
  rows?: number;
  /** Chance de cada vidro estar quebrado. */
  broken?: number;
  /** Caixilho de ferro fino, de galpão. */
  steel?: boolean;
}

/** Janela de vidro com caixilho e pinázios. */
export function glassWindow(kit: Kit, rand: Rand, { w = 1, h = 1.25, depth = 0.16, arch = 0, tone = '#c9c2b0', trim = 'plaster', trimTone = '#d6bf98', cols, rows, broken = 0.08, steel = false, lite = false, aging }: GlassWindowOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.1, dust: 0.4, rust: steel ? 0.4 : 0 }));
  const hole = { w, h, arch };
  const color = vary(rand, tone, 0.05);
  const z = -depth;
  jamb(kit, hole, steel ? 'paint' : 'woodpaint', color, z, 0.035, Math.max(0.05, Math.min(0.08, depth)), { bottom: true, steps: 8, lite });
  const inner = shrink(hole, 0.03);
  const [c, r] = [cols ?? (steel ? Math.max(2, Math.round(w / 0.32)) : 2), rows ?? (steel ? Math.max(2, Math.round(h / 0.36)) : h > 1 ? 3 : 2)];
  kit.group([0, 0.03, 0], 0, () => glazing(kit, rand, { ...inner, h: inner.h - 0.03 }, z + 0.004, { color, cols: c, rows: r, broken, finish: steel ? 'paint' : 'woodpaint', sash: steel ? 0.03 : 0.05, lite }));
  if (!steel && !lite) kit.box('steel', [0.018, 0.09, 0.012], '#8c7a4e', [0.012, h * 0.45, z + 0.036], { hide: '-z', bevel: 0.003 });
  trimOf(kit, rand, hole, depth, trim, trimTone, false, lite);
}

/** Voluta de ferro em S: a curva aperta aos poucos até enrolar nas duas pontas. */
export function scroll(kit: Kit, [x, y, z]: Vec3, tall: number, color: Tint, dir = 1, thick = 0.0055, lite = false): void {
  const half: P2[] = [[0, 0]];
  const steps = 60;
  let [px, py] = [0, 0];
  for (let i = 0; i < steps; i++) {
    const t = ((i + 0.5) / steps) * 1.9;
    const a = Math.PI / 2 + (Math.PI * t * t) / 2;
    px += (Math.cos(a) * 1.9) / steps;
    py += (Math.sin(a) * 1.9) / steps;
    half.push([px, py]);
  }
  const reach = Math.max(...half.map((p) => p[1])) * 2;
  const k = tall / reach;
  const line = [...half.slice(1).reverse().map(([a, b]) => [-a, -b] as P2), ...half].filter((_, i) => i % 6 === 0);
  kit.wire('rust', line.map(([a, b]) => [x + a * k * dir, y + b * k, z] as Vec3), thick, color, { sides: lite ? 3 : 4, steps: lite ? 9 : 20, shade: 1.1 });
}

export interface BarredWindowOptions extends WindowOptions {
  /** Barras retas, com argolas e volutas, ou barriga para fora. */
  style?: 'plain' | 'scroll' | 'belly';
  behind?: 'glass' | 'dark' | 'shutter';
  frameTone?: Tint;
}

/** Janela com grade de ferro. */
export function barredWindow(kit: Kit, rand: Rand, { w = 0.95, h = 1.2, depth = 0.18, arch = 0, tone = '#2f2b28', frameTone = '#8b7a62', trim = 'plaster', trimTone = '#d6bf98', style = 'plain', behind = 'glass', lite = false, aging }: BarredWindowOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.1, dust: 0.4, rust: 0.25 }));
  const hole = { w, h, arch };
  const z = -depth;
  const wood = vary(rand, frameTone, 0.08);
  jamb(kit, hole, 'woodpaint', wood, z, 0.04, Math.max(0.05, Math.min(0.07, depth)), { bottom: true, steps: 8, lite });
  const inner = shrink(hole, 0.035);
  if (behind === 'dark') voidAt(kit, inner, z + 0.004, DARK, 'cloth', lite ? 6 : 12);
  else if (behind === 'glass') kit.group([0, 0.03, 0], 0, () => glazing(kit, rand, { ...inner, h: inner.h - 0.03 }, z + 0.004, { color: wood, rows: h > 1 ? 2 : 1, broken: 0.12, finish: 'woodpaint', lite }));
  else {
    voidAt(kit, inner, z + 0.002, DARK, 'cloth', lite ? 6 : 12);
    for (const s of [-1, 1]) kit.group([0, 0, z + 0.004], 0, () => louvers(kit, rand, s < 0 ? -inner.w / 2 : 0.003, s < 0 ? -0.003 : inner.w / 2, 0.04, (x) => topAt(inner, x), wood, { lite }));
  }
  // Grade: na boca do vão, ou por fora quando a parede é lisa.
  const gz = depth > 0.1 ? -0.03 : Math.max(0.07, z + 0.09);
  const out = (y: number) => (style === 'belly' ? 0.17 * Math.exp(-(((y / h - 0.26) / 0.24) ** 2)) : 0);
  const n = Math.max(3, Math.round(w / (lite ? 0.15 : 0.115)));
  const thick = lite ? 0.0095 : 0.0075;
  for (let i = 1; i < n; i++) {
    const x = -w / 2 + (w * i) / n;
    const top = topAt(hole, x) + 0.01;
    if (style === 'belly') kit.wire('rust', [0, 0.12, 0.26, 0.42, 0.62, 0.8, 1].map((t) => [x, t * top, gz + out(t * top)] as Vec3), thick, tone, { sides: lite ? 3 : 4, steps: lite ? 6 : 9 });
    else kit.tube('rust', thick, thick, top, tone, [x, top / 2, gz], { sides: lite ? 4 : 5, open: true, turn: [0, off(rand, 0.4), off(rand, 0.004)], shade: 1 + off(rand, 0.12) });
  }
  const lines = style === 'belly' ? [0.05, 0.62, 0.95] : h > 1 ? [0.09, 0.5, 0.91] : [0.12, 0.88];
  for (const k of lines) {
    const y = h * k - (arch ? arch * 0.5 * k : 0);
    const reach = clampX((x) => topAt(hole, x), y, 0, w / 2) + 0.012;
    kit.box('rust', [reach * 2, 0.026, 0.008], tone, [0, y, gz + out(y) + 0.004], lite ? { bevel: 0, shade: 1.08, hide: '-z -x +x' } : { bevel: 0.002, shade: 1.08, cuts: [2, 1, 1] });
  }
  if (style === 'scroll') {
    // Volutas em S entre as duas travessas de cima.
    const [y0, y1] = [h * 0.53, h * 0.88 - arch * 0.42];
    const pairs = Math.max(2, Math.round(w / (lite ? 0.36 : 0.26)));
    for (let i = 0; i < pairs; i++) scroll(kit, [-w / 2 + (w * (i + 0.5)) / pairs, (y0 + y1) / 2, gz + 0.013], (y1 - y0) * 0.98, tone, i % 2 ? -1 : 1, lite ? 0.0075 : 0.0055, lite);
  }
  trimOf(kit, rand, hole, depth, trim, trimTone, false, lite);
}

/** Janela tapada com tábuas pregadas de qualquer jeito. */
export function boardedWindow(kit: Kit, rand: Rand, { w = 1, h = 1.2, depth = 0.16, arch = 0, tone = '#a3906f', trim = 'none', trimTone = '#d6bf98', planks, lite = false, aging }: WindowOptions & { planks?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.2, footHeight: 0.12, dust: 0.45, blotch: 0.22 }));
  const hole = { w, h, arch };
  const z = -depth;
  const wood = vary(rand, '#77644d', 0.1);
  jamb(kit, hole, 'wood', wood, z, 0.05, Math.max(0.05, Math.min(0.08, depth)), { bottom: true, steps: 8, lite });
  voidAt(kit, shrink(hole, 0.04), z + 0.004, DARK, 'cloth', lite ? 6 : 12);
  // Resto do caixilho antigo.
  bar(kit, 'woodpaint', [0.01, 0.03], [-0.02, h * 0.98 - arch * 0.1], 0.045, 0.03, '#a59c87', z + 0.008, lite ? { bevel: 0, hide: '-z -y +y' } : { cuts: [1, 2, 1] });
  if (!lite) bar(kit, 'woodpaint', [-w / 2 + 0.04, h * 0.5], [w * 0.1, h * 0.47], 0.026, 0.02, '#a59c87', z + 0.008);
  const n = planks ?? Math.max(3, Math.round(h / 0.24));
  const out = Math.max(0.004, z + 0.06);
  for (let i = 0; i < n; i++) {
    const wide = span(rand, 0.13, 0.19);
    const y = (h * (i + 0.5)) / n + off(rand, 0.03);
    const tilt = off(rand, 0.09) + (rand() < 0.16 ? off(rand, 0.35) : 0);
    const reach = clampX((x) => topAt(hole, x), Math.min(y, h - 0.02), 0, w / 2);
    const long = reach * 2 + span(rand, 0.12, 0.3);
    const x = off(rand, 0.04);
    const thick = span(rand, 0.02, 0.028);
    const lift = out + (i % 2 ? 0.02 : 0) + rand() * 0.004;
    const chipped = span(rand, 0.01, 0.05);
    kit.group([x, y, lift], [0, 0, tilt], () => {
      // Pontas serradas tortas ou lascadas.
      const [l, r] = [-long / 2, long / 2];
      const shape: P2[] = [[l, -wide / 2], [r - chipped, -wide / 2], [r, -wide * 0.1], [r - chipped * 0.4, wide / 2], [l + chipped * 0.7, wide / 2], [l - chipped * 0.3, wide * 0.12]];
      kit.add('wood', slab(shape, thick, lite ? 0 : 0.004, { edge: 1.12 }), vary(rand, tone, 0.2, 0.008), [0, 0, 0], { grain: 0, bend: (p) => { p.z += 0.012 * Math.sin((p.x / long) * 3 + i) * (p.x / long); } });
      if (!lite) for (const s of [-1, 1]) for (const k of [-0.25, 0.25]) kit.add('steel', stud(0.007, 0.003, 5), '#5f564d', [s * (reach + 0.03), wide * k + off(rand, 0.01), thick]);
    });
  }
  trimOf(kit, rand, hole, depth, trim, trimTone, false, lite);
}

export interface VentWindowOptions extends WindowOptions {
  /** Aletas, treliça de madeira, cobogó de barro ou tela com barras. */
  style?: 'slats' | 'lattice' | 'block' | 'bars';
}

/** Janelinha de respiro. */
export function ventWindow(kit: Kit, rand: Rand, { w = 0.45, h = 0.35, depth = 0.14, arch = 0, tone, trim = 'none', trimTone = '#d6bf98', style, lite = false, aging }: VentWindowOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.06, dust: 0.45 }));
  const hole = { w, h, arch };
  const z = -depth;
  const kind = style ?? pick(rand, ['slats', 'lattice', 'block', 'bars'] as const);
  const color = vary(rand, tone ?? (kind === 'block' ? '#b98f62' : kind === 'lattice' ? '#7d5c3e' : '#6f7d7a'), 0.08);
  voidAt(kit, hole, z + 0.002, DARK, 'cloth', lite ? 6 : 12);
  const front = Math.max(z + 0.05, z * 0.4);
  if (kind !== 'block') jamb(kit, hole, kind === 'lattice' ? 'wood' : 'paint', color, front - 0.05, 0.032, 0.05, { bottom: true, steps: 8, lite });
  const inner = shrink(hole, 0.03);
  const top = (x: number) => topAt(hole, x);
  if (kind === 'slats') {
    const n = Math.max(3, Math.round((h - 0.06) / (lite ? 0.09 : 0.055)));
    for (let i = 0; i < n; i++) {
      const y = 0.035 + ((h - 0.07) * (i + 0.5)) / n;
      const reach = clampX(top, Math.min(h - 0.01, y + 0.02), 0, w / 2);
      if (lite) kit.add('paint', sheet([[0.025 - reach, y - 0.03, front - 0.006], [reach - 0.025, y - 0.03, front - 0.006], [reach - 0.025, y + 0.022, front - 0.045], [0.025 - reach, y + 0.022, front - 0.045]]), color, [0, 0, 0], { shade: 1 + off(rand, 0.1) });
      else kit.box('paint', [reach * 2 - 0.05, 0.004, 0.052], color, [0, y, front - 0.03], { turn: [0.7 + off(rand, 0.08), 0, off(rand, 0.01)], bevel: 0.001, hide: '-x +x', shade: 1 + off(rand, 0.1) });
    }
  } else if (kind === 'bars') {
    const bars = lite ? 4 : 5;
    for (let i = 1; i < bars; i++) { const x = -w / 2 + (w * i) / bars; kit.tube('rust', lite ? 0.009 : 0.0075, lite ? 0.009 : 0.0075, top(x), '#3a332d', [x, top(x) / 2, front - 0.02], { sides: lite ? 4 : 5, open: true }); }
    if (!lite) kit.box('rust', [w, 0.02, 0.008], '#3a332d', [0, h * 0.5, front - 0.012], { bevel: 0.002, hide: '-x +x' });
  } else if (kind === 'lattice') {
    // Ripas cruzadas em diagonal, uma camada sobre a outra.
    const step = lite ? 0.115 : 0.075;
    for (const s of [-1, 1]) for (let k = -(w + h); k < w + h; k += step * 1.414) {
      const line: P2[] = [];
      for (let t = 0; t <= 30; t++) { const x = -inner.w / 2 + (inner.w * t) / 30; const y = s * (x + inner.w / 2) + k + (s < 0 ? h : 0); if (y > 0.02 && y < topAt(inner, x) + 0.004) line.push([x, y]); }
      if (line.length > 2) bar(kit, 'wood', line[0], line[line.length - 1], lite ? 0.024 : 0.017, 0.01, color, front - 0.03 + (s > 0 ? 0.009 : 0), { bevel: lite ? 0 : 0.002, hide: '-z -y +y', shade: 1 + off(rand, 0.15) });
    }
  } else {
    // Cobogó: blocos vazados com um losango no meio.
    const cell = lite ? 0.22 : 0.17;
    const [cols, rows] = [Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(h / cell))];
    const [sx, sy] = [(w + BITE) / cols, (h + BITE) / rows];
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const [cx, cy] = [-(w + BITE) / 2 + sx * (c + 0.5), sy * (r + 0.5) - BITE / 2];
      if (cy > top(cx) + sy * 0.2) continue;
      const hue = vary(rand, color, 0.1);
      kit.add('carved', sweep(lite ? [[-sx * 0.13, -0.045], [-sx * 0.12, 0], [0, 0]] : [[-sx * 0.13, -0.045], [-sx * 0.13, -0.006], [-sx * 0.1, 0], [0, 0]], [[cx - sx / 2, cy - sy / 2], [cx - sx / 2, cy + sy / 2], [cx + sx / 2, cy + sy / 2], [cx + sx / 2, cy - sy / 2]], { closed: true, shades: lite ? [0.4, 1.02, 1] : [0.4, 0.9, 1.1, 1] }), hue, [0, 0, front], { keepUv: true });
      for (const s of [-1, 1]) bar(kit, 'carved', [cx - sx * 0.4, cy - s * sy * 0.4], [cx + sx * 0.4, cy + s * sy * 0.4], 0.026, 0.035, hue, front - 0.042, { bevel: lite ? 0 : 0.004, hide: '-z -y +y' });
    }
  }
  trimOf(kit, rand, hole, depth, trim, trimTone, false, lite);
}
