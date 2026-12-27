// Rua: cabos, varal, luzes, poste, barraca, banco, carrinho, cone, barreira, cerca e caçamba. Origem no centro da base.
// Peça de ponto a ponto (cabo, varal, luzes, bandeirinhas): origem no primeiro ponto; `to` diz onde fica o segundo.
import * as THREE from 'three';
import type { Kit, Paint, Rand, Vec3 } from '../kit.ts';
import { cardboardBox, juteSack, slatCrate, tyre } from './crates.ts';
import { aged, bar, boards, boulder, disc, fleck, grid, noise, off, pick, pillow, Quads, rect, ribbon, sheet, slab, smooth, span, stud, surface, sweep, turned, vary } from './shapes.ts';
import type { Aging, P2, Tint } from './shapes.ts';

const TURN = Math.PI / 2;
const IRON = '#3a3631';

export interface StreetOptions {
  w?: number;
  h?: number;
  d?: number;
  tone?: Tint;
  aging?: Aging;
}

// ─── De ponto a ponto ────────────────────────────────────────────────────────

export interface SpanOptions {
  /** Segundo ponto, medido a partir do primeiro. */
  to?: Vec3;
  /** Barriga no meio, em metros. */
  sag?: number;
  tone?: Tint;
  aging?: Aging;
}

/** Curva do cabo: reta de um ponto ao outro com a barriga embaixo. `t` de 0 a 1. */
const hang = ([x, y, z]: Vec3, sag: number) => (t: number): Vec3 => [x * t, y * t - sag * 4 * t * (1 - t), z * t];

function rope(kit: Kit, at: (t: number) => Vec3, r: number, color: Tint, steps = 9, sides = 3): void {
  kit.wire('rubber', Array.from({ length: steps + 1 }, (_, i) => at(i / steps)), r, color, { sides, steps });
}

/** Cabo entre dois pontos; `n` faz um feixe, com cada fio na sua barriga e amarras. */
export function cable(kit: Kit, rand: Rand, { to = [4, 0, 0], sag = 0.3, tone = '#1f1d1a', n = 1, r = 0.011 }: SpanOptions & { n?: number; r?: number } = {}): void {
  const long = Math.hypot(...to);
  const steps = Math.max(8, Math.min(13, Math.round(long / 0.38)));
  const side = new THREE.Vector3(...to).cross(new THREE.Vector3(0, 1, 0)).normalize();
  for (let i = 0; i < n; i++) {
    const s = sag * (n > 1 ? span(rand, 0.75, 1.35) : 1);
    const shift = n > 1 ? off(rand, 0.03) : 0;
    const at = hang(to, s);
    rope(kit, (t) => { const p = at(t); const k = Math.sin(t * Math.PI) * shift; return [p[0] + side.x * k, p[1], p[2] + side.z * k]; }, r * (n > 1 ? span(rand, 0.6, 1.1) : 1), vary(rand, tone, 0.2), steps);
  }
  // Amarras do feixe.
  if (n > 2) for (let i = 1; i < Math.round(long / 1.1); i++) {
    const [x, y, z] = hang(to, sag)(i / Math.round(long / 1.1));
    kit.group([x, y, z], Math.atan2(-to[2], to[0]), () => kit.tube('rubber', 0.034, 0.034, 0.022, '#c2baa6', [0, 0, 0], { sides: 6, open: true, turn: [0, 0, TURN] }));
  }
}

/** Varal: corda e roupa pendurada, cada peça com a sua dobra. */
export function clothesline(kit: Kit, rand: Rand, { to = [4, 0, 0], sag = 0.18, tone = '#8b8272', n, tones = ['#c9c2b0', '#8a4a3a', '#5a7687', '#b59a5e', '#6d7a5c', '#d6d0c2', '#7b6c84'] }: SpanOptions & { n?: number; tones?: readonly Tint[] } = {}): void {
  kit.weather(aged(rand, { foot: 0, dust: 0.1, blotch: 0.12 }));
  const long = Math.hypot(to[0], to[2]);
  const at = hang(to, sag);
  rope(kit, at, 0.005, tone, 12);
  const yaw = Math.atan2(-to[2], to[0]);
  const count = n ?? Math.max(1, Math.floor(long / 0.62));
  let last: unknown;
  const from = Math.floor(rand() * tones.length);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5 + off(rand, 0.12)) / count;
    const p = at(t);
    const room = (long / count) * 0.94;
    // Passo de 3 na lista de cores: vizinho nunca repete.
    const color = vary(rand, tones[(from + i * 3) % tones.length], 0.08);
    const kind = pick(rand, (['shirt', 'towel', 'trousers', 'sheet'] as const).filter((k) => k !== last));
    last = kind;
    const [wave, pleat] = [rand() * 6, span(rand, 13, 19)];
    const lean = Math.atan2(to[1] - sag * 4 * (1 - 2 * t), long);
    const deep = (x: number, y: number, fold: number) => { const k = Math.min(1, -y / 0.8); return fold * (0.3 + k) * Math.sin(x * pleat + wave + y * 1.6) + 0.035 * k * Math.sin(wave + x * 3.4); };
    kit.group(p, yaw, () => kit.group([0, 0, 0], [off(rand, 0.09), off(rand, 0.06), lean], () => {
      /** Pano entre duas larguras, de y0 (em cima) para baixo; o vão da prega escurece. */
      const panel = (x0: P2, x1: P2, y0: number, y1: number, cols: number, rows: number, fold: number, { neck = 0, lift = 0, tint = color }: { neck?: number; lift?: number; tint?: Tint } = {}) => kit.add('cloth', surface(cols, rows, (u, v) => {
        const k = 1 - v;
        const [l, r] = [x0[0] + (x1[0] - x0[0]) * k, x0[1] + (x1[1] - x0[1]) * k];
        const x = l + (r - l) * u;
        const y = y0 + (y1 - y0) * k - neck * Math.exp(-((x / 0.075) ** 2)) * v ** 6;
        return [x, y, deep(x, y, fold) + lift];
      }, { both: 0.004 + lift * 2, shade: (u, v) => { const x = x1[0] + (x1[1] - x1[0]) * u; return (v < 0.04 || v > 0.96 ? 0.86 : 1) * (0.86 + 0.16 * Math.sin(x * pleat + wave + (y0 + (y1 - y0) * (1 - v)) * 1.6)); } }), tint);
      if (kind === 'sheet') { const w = Math.min(room, span(rand, 0.75, 1.1)) / 2; panel([-w, w], [-w * 0.96, w * 0.96], 0.012, -span(rand, 0.9, 1.25), 11, 3, 0.03); }
      if (kind === 'towel') {
        const w = Math.min(room, span(rand, 0.4, 0.55)) / 2;
        const h = span(rand, 0.6, 0.85);
        panel([-w, w], [-w, w], 0.012, -h, 6, 3, 0.017);
        for (const y of [0.1, 0.16]) panel([-w, w], [-w, w], -h + y + 0.026, -h + y, 6, 1, 0.017, { lift: 0.0015, tint: '#d8d0bd' });
      }
      if (kind === 'trousers') {
        const w = Math.min(room, 0.42) / 2;
        panel([-w, w], [-w * 1.06, w * 1.06], 0.012, -0.24, 6, 1, 0.012);
        for (const m of [-1, 1]) panel(m < 0 ? [-w * 1.06, 0] : [0, w * 1.06], m < 0 ? [-w * 0.9, -w * 0.24] : [w * 0.24, w * 0.9], -0.24, -span(rand, 0.86, 0.94), 3, 3, 0.012);
        panel([-w, w], [-w, w], 0.013, -0.022, 6, 1, 0.012, { lift: 0.002, tint: color.clone().multiplyScalar(0.72) });
      }
      if (kind === 'shirt') {
        const w = Math.min(room * 0.66, 0.46) / 2;
        const h = span(rand, 0.56, 0.68);
        panel([-w, w], [-w * 1.02, w * 1.02], 0.012, -h, 8, 3, 0.015, { neck: 0.075 });
        // Mangas caindo do ombro.
        for (const m of [-1, 1]) {
          const q = new Quads();
          const swing = off(rand, 0.03);
          const pts: P2[] = [[m * w * 0.99, 0.01], [m * (w + 0.15), -0.17 + swing], [m * (w + 0.045), -0.265 + swing], [m * w * 0.99, -0.17]];
          for (const s of [1, -1]) q.face(pts.map(([x, y], k) => [x, y, s * 0.003 + deep(m * w, y, 0.015) + (k === 1 || k === 2 ? 0.03 : 0)] as Vec3), [0, 0.1, s], pts, [0.95, 0.9, 0.78, 0.7]);
          kit.add('cloth', q.geometry(), color, [0, 0, 0], { keepUv: true });
        }
      }
      // Pregadores.
      for (const x of [-0.14, 0.14]) kit.box('wood', [0.012, 0.06, 0.016], '#a98c60', [x, 0.005, deep(x, 0, 0.015)], { bevel: 0 });
    }));
  }
}

/** Cordão de luzes: fio, soquetes e lâmpadas. */
export function stringLights(kit: Kit, rand: Rand, { to = [5, 0, 0], sag = 0.45, tone = '#22201c', every = 0.5, lit = true, light = '#ffc27a', power = 0.35 }: SpanOptions & { every?: number; lit?: boolean; light?: Tint; power?: number } = {}): void {
  const at = hang(to, sag);
  const long = Math.hypot(...to);
  const n = Math.max(2, Math.round(long / every));
  rope(kit, at, 0.006, tone, Math.min(16, n + 2));
  for (let i = 0; i < n; i++) {
    const [x, y, z] = at((i + 0.5) / n);
    const tilt: Vec3 = [off(rand, 0.12), 0, off(rand, 0.12)];
    kit.group([x, y, z], tilt, () => {
      kit.tube('rubber', 0.013, 0.013, 0.042, '#1c1a17', [0, -0.022, 0], { sides: 6, open: true });
      const dead = lit && rand() < 0.08;
      kit.add(lit && !dead ? 'glow' : 'glass', turned([[0.0001, -0.11], [0.017, -0.104], [0.027, -0.085], [0.022, -0.062], [0.013, -0.042]], 8), lit && !dead ? light : '#a39c86', [0, 0, 0], { keepUv: true, clean: true, shade: lit ? 0.8 : 1 });
      if (lit && !dead && i % 2 === 0) kit.lamp([0, -0.1, 0], light, power);
    });
  }
}

/** Bandeirinhas de festa em triângulo ou retângulo com rabo. */
export function bunting(kit: Kit, rand: Rand, { to = [5, 0, 0], sag = 0.35, tone = '#b9ab8c', every = 0.32, tones = ['#a8443a', '#cba24a', '#48757c', '#d3cab2', '#6b7d4f'] }: SpanOptions & { every?: number; tones?: readonly Tint[] } = {}): void {
  kit.weather(aged(rand, { foot: 0, dust: 0.1, blotch: 0.2 }));
  const at = hang(to, sag);
  const long = Math.hypot(...to);
  const n = Math.max(2, Math.round(long / every));
  rope(kit, at, 0.0045, tone, Math.min(16, n));
  const yaw = Math.atan2(-to[2], to[0]);
  const by = tones.map(() => new Quads());
  const place = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    place.compose(new THREE.Vector3(...at(t)), new THREE.Quaternion().setFromEuler(new THREE.Euler(off(rand, 0.4), yaw + off(rand, 0.2), Math.atan2(to[1] - sag * 4 * (1 - 2 * t), long), 'YXZ')), new THREE.Vector3(1, 1, 1));
    const [w, h] = [every * 0.38, every * span(rand, 0.72, 0.84)];
    const [bend, mid] = [off(rand, 0.03), -h * 0.5];
    const front = new THREE.Vector3(0, 0, 1).transformDirection(place);
    const put = (p: Vec3, s: number) => new THREE.Vector3(...p).applyMatrix4(place).addScaledVector(front, s * 0.0015).toArray() as Vec3;
    for (const s of [1, -1]) {
      const normal = front.clone().multiplyScalar(s).toArray() as Vec3;
      by[i % tones.length].face([[-w, 0, 0], [w, 0, 0], [w * 0.5, mid, bend], [-w * 0.5, mid, bend]].map((p) => put(p as unknown as Vec3, s)), normal, [[0, 0], [w * 2, 0], [w * 1.5, h / 2], [w / 2, h / 2]], [0.85, 0.85, 1, 1]);
      by[i % tones.length].face([[-w * 0.5, mid, bend], [w * 0.5, mid, bend], [0, -h, bend * 0.4]].map((p) => put(p as unknown as Vec3, s)), normal, [[w / 2, h / 2], [w * 1.5, h / 2], [w, h]], 1);
    }
  }
  by.forEach((q, i) => kit.add('cloth', q.geometry(), vary(rand, tones[i], 0.06), [0, 0, 0], { keepUv: true }));
}

// ─── Postes ──────────────────────────────────────────────────────────────────

export interface PoleOptions extends StreetOptions {
  /** De madeira com cruzeta e isoladores, ou de aço com luminária de braço. */
  style?: 'wood' | 'steel';
  lit?: boolean;
  light?: Tint;
  power?: number;
}

/** Poste de rua. Na madeira os cabos saem em y = h - 0,35, x = ±0,75, ±0,35. */
export function pole(kit: Kit, rand: Rand, { h = 6.2, style = 'wood', tone, lit = false, light = '#ffc27a', power = 6, aging }: PoleOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.35, dust: 0.3, rust: style === 'steel' ? 0.5 : 0, blotch: 0.2 }));
  if (style === 'steel') {
    const color = vary(rand, tone ?? '#6f7a74', 0.06);
    kit.add('paint', turned([[0.15, 0], [0.15, 0.03], [0.095, 0.05], [0.09, 0.9], [0.072, 0.95], [0.06, h * 0.55], [0.045, h - 0.3]], 10), color, [0, 0, 0], { keepUv: true });
    kit.wire('paint', [[0, h - 0.35, 0], [0, h - 0.08, 0.1], [0, h + 0.06, 0.5], [0, h + 0.05, 1.05]], 0.032, color, { sides: 7, steps: 10 });
    kit.group([0, h + 0.03, 1.25], [0.08, 0, 0], () => {
      kit.add('paint', grid(Array.from({ length: 10 }, (_, i) => { const a = -(i / 10) * Math.PI * 2; const p = (k: number, y: number): Vec3 => [Math.cos(a) * 0.13 * k, y, Math.sin(a) * 0.32 * k]; return [p(0.96, -0.035), p(1, -0.01), p(0.8, 0.06), p(0.3, 0.09), p(0, 0.095)]; }), { loop: true }), color);
      kit.add(lit ? 'glow' : 'glass', grid(Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; const p = (k: number, y: number): Vec3 => [Math.cos(a) * 0.12 * k, y, Math.sin(a) * 0.29 * k]; return [p(1, -0.034), p(0.7, -0.062), p(0, -0.072)]; }), { loop: true }), lit ? light : '#a7a493', [0, 0, 0], { clean: true });
    });
    if (lit) kit.lamp([0, h - 0.1, 1.25], light, power, [0, -1, 0], 0.2);
    kit.box('steel', [0.09, 0.3, 0.012], color, [0, 0.55, 0.092], { bevel: 0.004, shade: 0.8 });
    return;
  }
  const color = vary(rand, tone ?? '#7d6a55', 0.08);
  const lump = rand() * 6;
  // Tronco em três lances: o veio não emenda no meio do poste.
  const cuts = [0, h * 0.34, h * 0.67, h];
  for (let i = 0; i < 3; i++) {
    const [y0, y1] = [cuts[i], cuts[i + 1]];
    const r = (y: number) => 0.14 - 0.045 * (y / h);
    kit.add('wood', turned([0, 0.25, 0.5, 0.75, 1].map((t) => { const y = y0 + (y1 - y0) * t; return [r(y), y] as P2; }), 11, (a, y) => 0.008 * Math.sin(a * 3 + y * 1.3 + lump) + 0.005 * Math.sin(a * 7 + y * 3)), color, [0, 0, 0], { grain: 1, wide: true });
  }
  // Cinta de aço em cada emenda.
  for (const y of cuts.slice(1, 3)) { const r = 0.153 - 0.045 * (y / h); kit.add('steel', turned([[r, y - 0.03], [r + 0.006, y - 0.027], [r + 0.006, y + 0.027], [r, y + 0.03]], 11), '#6f6b62', [0, 0, 0], { keepUv: true }); }
  kit.add('wood', slab(disc(0.094, 11), 0.006, 0.004), color, [0, h - 0.002, 0], { turn: [-TURN, 0, 0], shade: 0.8 });
  const y = h - 0.45;
  kit.box('wood', [1.8, 0.11, 0.09], '#857058', [0, y, 0.12], { bevel: 0.01, cuts: [4, 1, 1] });
  for (const s of [-1, 1]) {
    bar(kit, 'steel', [s * 0.5, y - 0.02], [0, y - 0.52], 0.035, 0.006, '#6f6b62', 0.17);
    for (const x of [0.35, 0.75]) {
      kit.tube('steel', 0.008, 0.008, 0.09, '#6f6b62', [s * x, y + 0.09, 0.12], { sides: 5 });
      kit.add('enamel', turned([[0.02, 0.1], [0.036, 0.11], [0.028, 0.13], [0.038, 0.142], [0.028, 0.16], [0.0001, 0.17]], 8), '#5b4334', [s * x, y, 0.12], { keepUv: true });
    }
  }
  kit.tube('steel', 0.01, 0.01, 0.34, '#6f6b62', [0, y, 0.06], { turn: [TURN, 0, 0], sides: 5 });
  // Degraus, cinta e aterramento.
  for (let i = 0; i < 6; i++) kit.tube('steel', 0.009, 0.009, 0.14, '#6f6b62', [(i % 2 ? -1 : 1) * 0.17, 2.4 + i * 0.38, 0], { turn: [0, 0, TURN], sides: 5 });
  kit.wire('rubber', [[0.03, y, 0.14], [0.06, h * 0.6, 0.125], [0.05, h * 0.3, 0.14], [0.055, 0.02, 0.15]], 0.009, '#24221e', { sides: 4, steps: 8 });
  kit.box('steel', [0.13, 0.09, 0.004], '#a39a83', [0, 1.75, 0.139], { bevel: 0.002 });
}

// ─── Feira e calçada ─────────────────────────────────────────────────────────

export interface StallOptions extends StreetOptions {
  /** Listras da lona. */
  tones?: readonly Tint[];
  /** Mercadoria: frutas, sacos de grão, ou bancada vazia. */
  goods?: 'fruit' | 'sacks' | 'none';
}

/** Barraca de feira: varas de madeira, lona com barriga, bancada de tábuas e caixotes. Frente para +Z. */
export function marketStall(kit: Kit, rand: Rand, { w = 2.4, h = 2.35, d = 1.5, tone = '#8b7050', tones = ['#a8493a', '#d3c8ac'], goods = 'fruit', aging }: StallOptions = {}): void {
  const age = aging ?? { foot: 0.4, footHeight: 0.18, dust: 0.3, blotch: 0.18 };
  kit.weather(aged(rand, age));
  const [hx, hz] = [w / 2 - 0.06, d / 2 - 0.08];
  const back = h - 0.12;
  const front = h - 0.42;
  const post = (x: number, z: number, tall: number) => kit.group([x, 0, z], [off(rand, 0.02), rand() * 3, off(rand, 0.02)], () => kit.add('wood', turned([[0.034, 0], [0.031, tall * 0.5], [0.028, tall]], 7, (a, y) => 0.004 * Math.sin(a * 2 + y * 4)), vary(rand, tone, 0.1), [0, 0, 0], { grain: 1 }));
  for (const s of [-1, 1]) { post(s * hx, -hz, back); post(s * hx, hz, front); }
  const pole2 = (a: Vec3, b: Vec3, r = 0.024) => kit.wire('wood', [a, b], r, vary(rand, tone, 0.1), { sides: 6, steps: 1 });
  pole2([-w / 2, front, hz], [w / 2, front, hz]);
  pole2([-w / 2, back, -hz], [w / 2, back, -hz]);
  for (const s of [-1, 1]) pole2([s * hx, back + 0.02, -hz - 0.1], [s * hx, front - 0.02, hz + 0.2]);
  // Lona: listras no comprimento, barriga entre as varas e saia na frente.
  const n = Math.max(4, Math.round(w / 0.24));
  const wave = rand() * 6;
  const lona = (x: number, v: number): Vec3 => {
    const sag = 0.07 * Math.sin(v * Math.PI) * (1 - (x / (w / 2)) ** 2 * 0.7) + 0.012 * Math.sin(x * 7 + v * 6 + wave);
    return [x * 1.05, back + 0.035 + (front - back) * v - sag, -hz - 0.12 + (hz * 2 + 0.3) * v];
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [-w / 2 + (w * i) / n, -w / 2 + (w * (i + 1)) / n];
    const color = vary(rand, tones[i % tones.length], 0.05, 0.004);
    kit.add('cloth', surface(1, 5, (u, v) => lona(a + (b - a) * u, 1 - v), { both: 0.003 }), color);
    const [l, r] = [lona(a, 1), lona(b, 1)];
    const drop = 0.17 + 0.02 * Math.sin(i * 2.1 + wave);
    const q = new Quads();
    const flap: Vec3[] = [l, r, [r[0], r[1] - drop * 0.55, r[2] + 0.012], [(l[0] + r[0]) / 2, l[1] - drop, l[2] + 0.02], [l[0], l[1] - drop * 0.55, l[2] + 0.012]];
    for (const s of [1, -1]) { q.face([flap[0], flap[1], flap[2], flap[4]].map(([x, y, z]) => [x, y, z + s * 0.0015] as Vec3), [0, 0, s], [[0, 0], [0.2, 0], [0.2, 0.1], [0, 0.1]]); q.face([flap[4], flap[2], flap[3]].map(([x, y, z]) => [x, y, z + s * 0.0015] as Vec3), [0, 0, s], [[0, 0.1], [0.2, 0.1], [0.1, 0.2]], 0.95); }
    kit.add('cloth', q.geometry(), color, [0, 0, 0], { keepUv: true });
  }
  // Bancada inclinada para o freguês, com saia de tábua e pés.
  const top = 0.82;
  kit.group([0, top, 0.06], [0.1, 0, 0], () => kit.group([0, 0, 0], [-TURN, 0, 0], () => boards(kit, rand, { x: [-w / 2 + 0.12, w / 2 - 0.12], y: -d * 0.36, top: d * 0.36, color: tone, board: 0.19, thick: 0.022, rows: 2, capped: true })));
  kit.box('wood', [w - 0.22, 0.14, 0.022], vary(rand, tone, 0.1), [0, top - 0.13, d * 0.36 + 0.05], { bevel: 0.005, cuts: [3, 1, 1] });
  for (const s of [-1, 1]) { kit.box('wood', [0.05, top - 0.07, 0.05], vary(rand, tone, 0.12), [s * (w / 2 - 0.18), (top - 0.07) / 2, d * 0.3], { bevel: 0.006 }); kit.box('wood', [0.05, top, 0.05], vary(rand, tone, 0.12), [s * (w / 2 - 0.18), top / 2, -d * 0.28], { bevel: 0.006 }); }
  kit.add('wood', sheet([[-w / 2 + 0.13, top - 0.09, d * 0.36 + 0.03], [-w / 2 + 0.13, top + 0.005, 0.08 - d * 0.36], [w / 2 - 0.13, top + 0.005, 0.08 - d * 0.36], [w / 2 - 0.13, top - 0.09, d * 0.36 + 0.03]]), tone, [0, 0, 0], { shade: 0.4 });
  if (goods === 'none') return;
  const fruit = ['#c9682c', '#a83a2a', '#7f8f3a', '#d0a23c', '#8f5a7a', '#c9b45a'];
  const room = w - 0.34;
  const slots = Math.max(2, Math.round(room / 0.54));
  for (let i = 0; i < slots; i++) {
    const x = -room / 2 + (room * (i + 0.5)) / slots;
    kit.group([x + off(rand, 0.015), top + 0.035, 0.1], [0.1, off(rand, 0.05), 0], () => {
      if (goods === 'fruit') slatCrate(kit, rand, { w: 0.48, h: 0.17, d: 0.36, wood: true, fill: fruit[(i * 2 + 1) % fruit.length], aging: age });
      else juteSack(kit, rand, { w: 0.4, h: 0.36, d: 0.34, open: true, fill: ['#c9a75a', '#a85a32', '#8f8a4a', '#d2c49a'][i % 4], aging: age });
    });
  }
  kit.group([-w * 0.24, 0, d * 0.08], off(rand, 0.3), () => cardboardBox(kit, rand, { w: 0.5, h: 0.34, d: 0.38, aging: age }));
  kit.group([w * 0.22, 0, d * 0.02], off(rand, 0.2), () => slatCrate(kit, rand, { w: 0.5, h: 0.28, d: 0.36, aging: age }));
}

/** Banco de rua: ripas com pés de ferro fundido, ou bloco de pedra. */
export function bench(kit: Kit, rand: Rand, { w = 1.6, h = 0.82, d = 0.6, tone, style = 'slats', aging }: StreetOptions & { style?: 'slats' | 'stone' } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.12, dust: 0.3 }));
  if (style === 'stone') {
    const color = tone ?? '#c0a884';
    kit.box('carved', [w, 0.11, d * 0.8], vary(rand, color, 0.05), [0, 0.42, 0], { bevel: 0.016, cuts: [4, 1, 1], edge: 1.08 });
    for (const s of [-1, 1]) kit.box('carved', [0.2, 0.37, d * 0.66], vary(rand, color, 0.08), [s * (w / 2 - 0.24), 0.185, 0], { bevel: 0.014, hide: '-y', edge: 1.06 });
    return;
  }
  const wood = tone ?? '#8d6a48';
  const seat = 0.44;
  for (let i = 0; i < 4; i++) kit.box('wood', [w, 0.026, 0.085], vary(rand, wood, 0.12), [0, seat + 0.004 * Math.abs(i - 1.5), d / 2 - 0.09 - i * 0.1], { bevel: 0.006, cuts: [2, 1, 1] });
  for (let i = 0; i < 3; i++) kit.box('wood', [w, 0.085, 0.024], vary(rand, wood, 0.12), [0, seat + 0.13 + i * 0.105, -d / 2 + 0.115 - i * 0.026], { bevel: 0.006, cuts: [2, 1, 1], turn: [-0.24, 0, 0] });
  for (const s of [-1, 1]) for (const x of [s * (w / 2 - 0.14)]) {
    const iron = IRON;
    kit.wire('rust', [[x, 0, d / 2 - 0.06], [x, 0.16, d / 2 - 0.1], [x, 0.36, d / 2 - 0.05], [x, seat - 0.018, d / 2 - 0.14], [x, seat - 0.018, -d / 2 + 0.2], [x, seat + 0.1, -d / 2 + 0.1], [x, h, -d / 2 + 0.03]], 0.016, iron, { sides: 5, steps: 18 });
    kit.wire('rust', [[x, 0, -d / 2 + 0.04], [x, 0.2, -d / 2 + 0.1], [x, seat - 0.02, -d / 2 + 0.22]], 0.016, iron, { sides: 5, steps: 6 });
    kit.wire('rust', [[x, seat + 0.17, -d / 2 + 0.1], [x, seat + 0.24, 0], [x, seat + 0.23, d / 2 - 0.1], [x, seat + 0.16, d / 2 - 0.05], [x, seat, d / 2 - 0.1]], 0.014, iron, { sides: 5, steps: 12 });
    for (const z of [d / 2 - 0.06, -d / 2 + 0.04]) kit.box('rust', [0.06, 0.014, 0.08], iron, [x, 0.007, z], { bevel: 0.004, hide: '-y' });
  }
}

/** Carrinho de mão de pedreiro. */
export function wheelbarrow(kit: Kit, rand: Rand, { tone = '#5f7f6d', aging, load = rand() < 0.5 }: StreetOptions & { load?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.12, dust: 0.25, rust: 0.6 }));
  const color = vary(rand, tone, 0.06);
  // Caçamba: quatro paredes abertas para fora, beirada enrolada.
  const rim: Vec3[] = [[-0.33, 0.66, -0.36], [0.33, 0.66, -0.36], [0.36, 0.6, 0.52], [0.24, 0.6, 0.66], [-0.24, 0.6, 0.66], [-0.36, 0.6, 0.52]];
  const base: Vec3[] = [[-0.22, 0.36, -0.24], [0.22, 0.36, -0.24], [0.22, 0.34, 0.2], [0.16, 0.34, 0.26], [-0.16, 0.34, 0.26], [-0.22, 0.34, 0.2]];
  const mid = rim.map((p, i) => p.map((v, k) => (v + base[i][k]) / 2 + (k === 1 ? -0.015 : 0)) as unknown as Vec3);
  const cols = rim.map((_, i) => [base[i], mid[i], rim[i]]);
  kit.add('paint', grid(cols, { loop: true, flip: true, hardCols: [0, 1, 2, 3, 4, 5] }), color, [0, 0, 0], { shade: 0.85 });
  kit.add('paint', grid(cols.map((c) => c.map(([x, y, z]) => [x - Math.sign(x) * 0.003, y + 0.001, z - Math.sign(z - 0.1) * 0.003] as Vec3)), { loop: true, hardCols: [0, 1, 2, 3, 4, 5], shade: (_, j) => 0.6 + j * 0.2 }), '#8a7a62');
  const floor = new Quads();
  for (const [up, shade] of [[1, 0.66], [-1, 0.6]]) for (const four of [[0, 1, 2, 5], [5, 2, 3, 4]]) floor.face(four.map((i) => [base[i][0], base[i][1] + up * 0.0015, base[i][2]] as Vec3), [0, up, 0], four.map((i) => [base[i][0], base[i][2]] as P2), shade);
  kit.add('paint', floor.geometry(), '#8a7a62', [0, 0, 0], { keepUv: true });
  kit.wire('paint', [...rim, rim[0], rim[1]].map(([x, y, z]) => [x, y, z] as Vec3), 0.009, color, { sides: 5, steps: 24, tension: 0.08 });
  for (const s of [-1, 1]) {
    kit.wire('steel', [[s * 0.06, 0.2, 0.84], [s * 0.14, 0.288, 0.42], [s * 0.21, 0.316, 0], [s * 0.25, 0.385, -0.36], [s * 0.27, 0.53, -0.72], [s * 0.27, 0.55, -0.86]], 0.015, '#6a665d', { sides: 6, steps: 14 });
    kit.tube('rubber', 0.02, 0.02, 0.13, '#24211e', [s * 0.27, 0.549, -0.82], { turn: [TURN - 0.12, 0, 0], sides: 7 });
    kit.wire('steel', [[s * 0.22, 0.34, -0.06], [s * 0.25, 0.014, -0.24], [s * 0.25, 0.014, -0.34], [s * 0.24, 0.39, -0.32]], 0.012, '#6a665d', { sides: 5, steps: 12, tension: 0.12 });
  }
  kit.group([-0.045, 0.19, 0.84], [0, 0, -TURN], () => { tyre(kit, rand, 0.19, 0.09, { road: true, segs: 14 }); kit.add('paint', turned([[0.12, 0.078], [0.09, 0.05], [0.03, 0.06], [0.0001, 0.09]], 10), '#a5452f', [0, 0, 0], { keepUv: true }); kit.add('paint', turned([[0.12, 0.012], [0.09, 0.04], [0.03, 0.03], [0.0001, 0]], 10, undefined, { flip: true }), '#a5452f', [0, 0, 0], { keepUv: true }); });
  kit.tube('steel', 0.01, 0.01, 0.17, '#6a665d', [0, 0.19, 0.84], { turn: [0, 0, TURN], sides: 6 });
  if (load) kit.add('carved', grid(Array.from({ length: 9 }, (_, i) => Array.from({ length: 7 }, (__, j) => { const [u, v] = [i / 8, j / 6]; const x = (u - 0.5) * (0.6 - 0.2 * smooth(0.42, 0.58, -0.31 + v * 0.88)); const e = Math.min(1, 4 * Math.min(u, 1 - u, v, 1 - v)); return [-x, 0.55 + 0.15 * e * (0.6 + 0.5 * noise(u * 4, v * 4, 3)), -0.31 + v * 0.88] as Vec3; }))), '#b29a72', [0, 0, 0], { shade: 0.95 });
}

/** Cone de trânsito com faixa clara. */
export function cone(kit: Kit, rand: Rand, { h = 0.7, tone = '#c4502a', aging }: StreetOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.45, footHeight: 0.1, dust: 0.2, blotch: 0.14 }));
  const r = h * 0.19;
  kit.box('rubber', [h * 0.54, 0.035, h * 0.54], '#2d2a27', [0, 0.0175, 0], { bevel: 0.012, hide: '-y' });
  const at = (y: number) => r * (1 - y / h) + 0.022 * (y / h) + 0.006;
  const bands: [number, number, Tint, number][] = [[0.034, 0.36, tone, 1], [0.36, 0.56, '#d2cdbd', 1], [0.56, 0.66, tone, 1], [0.66, 0.79, '#d2cdbd', 1], [0.79, 1, tone, 1]];
  for (const [a, b, c, k] of bands) kit.add('enamel', turned([[at(a * h), a * h], [at(b * h), b * h]], 14, undefined, { shade: () => k }), vary(rand, c, 0.05), [0, 0, 0], { keepUv: true });
  kit.add('enamel', turned([[at(0.034 * h) + 0.03, 0.034], [at(0.034 * h) + 0.026, 0.045], [at(0.05 * h), 0.052]], 14), tone, [0, 0, 0], { keepUv: true });
  kit.add('cloth', turned([[at(h), h], [at(h) * 0.7, h - 0.004], [at(h) * 0.6, h - 0.05]], 10), '#1a1715', [0, 0, 0], { keepUv: true });
}

/** Barreira de concreto de estrada. `w` é o comprimento. */
export function concreteBarrier(kit: Kit, rand: Rand, { w = 2, h = 0.82, d = 0.6, tone = '#a8a08f', stripes, aging }: StreetOptions & { stripes?: Tint } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.14, dust: 0.4, blotch: 0.26 }));
  const color = vary(rand, tone, 0.05);
  const [a, b] = [d / 2, d * 0.13];
  const half: P2[] = [[a, 0], [a, h * 0.09], [a * 0.62, h * 0.38], [b + 0.012, h - 0.03], [b - 0.012, h]];
  const line: P2[] = [...half, ...half.slice().reverse().map(([z, y]) => [-z, y] as P2)];
  const seed = rand() * 40;
  const n = Math.max(3, Math.round(w / 0.24));
  // Quina lascada: some um pedaço da borda de cima e do pé.
  const nick = (x: number, y: number, z: number) => 0.022 * smooth(0.62, 0.8, noise(x * 6 + seed, y * 9, z > 0 ? 3 : 8)) * (y > h * 0.9 || y < h * 0.12 ? 1 : 0.15);
  const cols = Array.from({ length: n + 1 }, (_, i) => { const x = w / 2 - (w * i) / n; return line.map(([z, y]) => { const k = nick(x, y, z); return [x, Math.max(0, y - (y > h * 0.9 ? k : 0)), z - Math.sign(z) * k] as Vec3; }); });
  kit.add('concrete', grid(cols, { flip: true, hardRows: [1, 2, 3, 4, 5, 6, 7, 8], shade: (_, j) => (j === 0 || j === 9 ? 0.7 : 1) }), color);
  // Faixas inclinadas na parte de cima, gastas pelo tempo.
  if (stripes !== undefined) for (const s of [-1, 1]) for (let x = -w / 2 + 0.02; x < w / 2 - 0.34; x += 0.36) {
    const spots = [0.4, 0.62, 0.8, 0.955].map((k) => { const y = h * k; return [x + (y - h * 0.4) * 0.55 + 0.07, y, s * (a * 0.62 + (b + 0.012 - a * 0.62) * ((y - h * 0.38) / (h * 0.62 - 0.03)))] as Vec3; });
    kit.add('paint', ribbon(spots, [0, 0.16, s], 0.15, { lift: 0.002 }), vary(rand, stripes, 0.1), [0, 0, 0], { keepUv: true, shade: 0.95 });
  }
  for (const s of [-1, 1]) {
    const q = new Quads();
    const pts = line.map(([z, y]) => [z, y] as P2);
    for (let j = 0; j < 4; j++) q.face([[pts[j][0], pts[j][1]], [pts[j + 1][0], pts[j + 1][1]], [pts[8 - j][0], pts[8 - j][1]], [pts[9 - j][0], pts[9 - j][1]]].map(([z, y]) => [s * w / 2, y, z] as Vec3), [s, 0, 0], [pts[j], pts[j + 1], pts[8 - j], pts[9 - j]], 0.92);
    kit.add('concrete', q.geometry(), color, [0, 0, 0], { keepUv: true });
    // Alça de ferro e vão de empilhadeira.
    kit.wire('rust', [[s * w * 0.28, h - 0.02, -0.03], [s * w * 0.28, h + 0.05, -0.02], [s * w * 0.28, h + 0.05, 0.02], [s * w * 0.28, h - 0.02, 0.03]], 0.008, '#5a4030', { sides: 4, steps: 7 });
    for (const m of [-1, 1]) kit.add('cloth', slab(rect(0.24, h * 0.085), 0.001, 0, { thin: true }), '#14120f', [s * w * 0.24, h * 0.045, m * (a + 0.0008)], { turn: [0, m > 0 ? 0 : Math.PI, 0], clean: true });
  }
}

export interface FenceOptions extends StreetOptions {
  /** Grade de ferro, ripas de madeira ou alambrado de arame. */
  style?: 'iron' | 'wood' | 'mesh';
}

/** Cerca. `w` é o comprimento, com poste em cada ponta. Vista dos dois lados. */
export function fence(kit: Kit, rand: Rand, { w = 2.4, h, style = 'iron', tone, aging }: FenceOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.4, footHeight: 0.16, dust: 0.25, rust: style === 'wood' ? 0 : 0.5 }));
  const tall = h ?? (style === 'wood' ? 1.1 : style === 'iron' ? 1.4 : 2);
  if (style === 'wood') {
    const wood = tone ?? '#94806a';
    const posts = Math.max(2, Math.round(w / 1.6) + 1);
    for (let i = 0; i < posts; i++) kit.box('wood', [0.09, tall - 0.04, 0.08], vary(rand, wood, 0.14), [-w / 2 + 0.045 + ((w - 0.09) * i) / (posts - 1), (tall - 0.04) / 2, -0.055], { bevel: 0.01, hide: '-y', turn: [off(rand, 0.02), 0, off(rand, 0.02)] });
    for (const y of [tall * 0.28, tall * 0.76]) for (let x = -w / 2; x < w / 2 - 0.1; x += 2.4) { const long = Math.min(2.4, w / 2 - x); kit.box('wood', [long, 0.08, 0.03], vary(rand, wood, 0.14), [x + long / 2, y, 0], { bevel: 0.006, cuts: [2, 1, 1] }); }
    const n = Math.round(w / 0.145);
    for (let i = 0; i < n; i++) {
      if (rand() < 0.05) continue;
      const [ph, pw] = [tall * span(rand, 0.93, 1.02), 0.105 * span(rand, 0.9, 1.1)];
      const x = -w / 2 + (w * (i + 0.5)) / n;
      const shape: P2[] = [[-pw / 2, 0], [pw / 2, 0], [pw / 2, ph - 0.07], [0, ph], [-pw / 2, ph - 0.07]];
      kit.add('wood', slab(shape, 0.019, 0.004, { back: true, edge: 1.15 }), vary(rand, wood, 0.2), [x, 0.03, 0.016], { grain: 1, turn: [0, 0, off(rand, 0.025)] });
      for (const y of [tall * 0.28, tall * 0.76]) kit.add('steel', stud(0.007, 0.004, 4), '#4f473e', [x, y, 0.035]);
    }
    return;
  }
  const iron = tone ?? (style === 'iron' ? '#33302c' : '#8c8c84');
  const post = (x: number) => { kit.tube('paint', 0.032, 0.032, tall + 0.06, iron, [x, (tall + 0.06) / 2, 0], { sides: 8, open: true }); kit.add('steel', turned([[0.034, tall + 0.05], [0.038, tall + 0.07], [0.024, tall + 0.095], [0.0001, tall + 0.1]], 8), iron, [x, 0, 0], { keepUv: true, shade: 1.2 }); kit.add('concrete', turned([[0.1, 0], [0.09, 0.03], [0.04, 0.045]], 8), '#9c9484', [x, 0, 0], { keepUv: true }); };
  const n = Math.max(1, Math.round(w / 2.6));
  for (let i = 0; i <= n; i++) post(-w / 2 + 0.035 + ((w - 0.07) * i) / n);
  if (style === 'iron') {
    for (const y of [0.13, tall - 0.2, tall - 0.06]) kit.box('rust', [w - 0.06, 0.03, 0.012], iron, [0, y, 0], { bevel: 0.002, hide: '-x +x', cuts: [2, 1, 1] });
    const bars = Math.round(w / 0.12);
    for (let i = 1; i < bars; i++) {
      const x = -w / 2 + (w * i) / bars;
      kit.tube('rust', 0.0075, 0.0075, tall - 0.05, iron, [x, 0.07 + (tall - 0.05) / 2, 0], { sides: 4, open: true, turn: [0, 0.78, 0], shade: 1 + off(rand, 0.1) });
      kit.add('steel', turned([[0.0075, tall + 0.01], [0.018, tall + 0.03], [0.0001, tall + 0.095]], 4), iron, [x, 0, 0], { keepUv: true, shade: 1.25 });
    }
    return;
  }
  // Alambrado: fitas finas em losango, viradas para os dois lados.
  for (const y of [0.06, tall - 0.02]) kit.wire('steel', [[-w / 2, y, 0], [w / 2, y, 0]], y > 1 ? 0.018 : 0.004, iron, { sides: 5, steps: 2 });
  const q = new Quads();
  const pitch = 0.095;
  const [y0, y1] = [0.06, tall - 0.02];
  const r = 0.0021;
  const sagAt = (x: number, y: number) => 0.018 * Math.sin((x / w) * 5 + 1) * Math.sin(((y - y0) / (y1 - y0)) * Math.PI);
  for (const s of [1, -1]) for (let k = -Math.ceil((y1 - y0) / pitch); k <= w / pitch; k++) {
    // Reta x = x0 + s (y - y0), cortada no retângulo.
    const start = -w / 2 + k * pitch;
    const at = (y: number) => (s > 0 ? start + (y - y0) : -start - (y - y0));
    const cut = [-w / 2, w / 2].map((x) => y0 + (s > 0 ? x - start : -x - start)).sort((a, b) => a - b);
    const [a, b] = [Math.max(y0, cut[0]), Math.min(y1, cut[1])];
    if (b - a < 0.02) continue;
    const [p, t] = [[at(a), a], [at(b), b]];
    for (const m of [1, -1]) q.face([[p[0] - r * 1.4, p[1], sagAt(p[0], p[1])], [p[0] + r * 1.4, p[1], sagAt(p[0], p[1])], [t[0] + r * 1.4, t[1], sagAt(t[0], t[1])], [t[0] - r * 1.4, t[1], sagAt(t[0], t[1])]].map(([x, y, z]) => [x, y, z + s * 0.0014 + m * 0.0005] as Vec3), [0, 0, m], [[0, 0], [0.004, 0], [0.004, b - a], [0, b - a]]);
  }
  kit.add('steel', q.geometry(), iron, [0, 0, 0], { keepUv: true });
}

// ─── Caçamba ─────────────────────────────────────────────────────────────────

/** Caçamba de obra aberta em cima: chapa com nervuras, cantoneiras, portas na ponta (+X) e entulho dentro. Enche a caixa w x h x d. */
export function openSkip(kit: Kit, rand: Rand, { w = 4.35, h = 3, d = 2.9, tone, aging }: StreetOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.6, footHeight: 0.3, dust: 0.35, rust: 0.6, blotch: 0.14 }));
  const color = vary(rand, tone ?? pick(rand, ['#4a6f63', '#4b6a80', '#8a5a34']), 0.04);
  const seed = rand() * 50;
  const [iron, scratch] = [new THREE.Color('#5a2f18'), color.clone().lerp(new THREE.Color('#b5ad98'), 0.55)];
  // Riscos deitados na altura do peito e ferrugem escorrendo da borda.
  const wear: Paint = (at, _, c) => {
    c.lerp(scratch, 0.5 * smooth(0.6, 0.82, noise(at.x * 1.1 + seed, at.y * 9, at.z * 1.1)) * Math.exp(-(((at.y - 1.1) / 0.7) ** 2)));
    c.lerp(iron, 0.85 * smooth(0.56, 0.8, noise(at.x * 5 + seed, at.y * 0.9, at.z * 5) + 0.16 * smooth(h - 0.6, h, at.y) + 0.2 * Math.exp(-at.y / 0.3)));
  };
  const post = 0.11;
  const [low, top] = [0.17, h - 0.12];
  const rows = [low, 0.5, 1.15, 1.95, top];
  const side = (long: number, z: number, yaw: number, ribs: boolean) => kit.group([0, 0, 0], yaw, () => {
    const inner = long - post * 2 + 0.01;
    const n = Math.max(2, Math.round(inner / (ribs ? 0.42 : 0.3)));
    const pitch = inner / n;
    // Nervura trapezoidal: chapa funda, rampa, crista na face da caixa.
    const line: P2[] = [];
    for (let i = 0; i < n; i++) { const x = -inner / 2 + pitch * i; line.push([x, z - 0.055], [x + pitch * 0.42, z - 0.055], [x + pitch * 0.54, z - 0.004], [x + pitch * 0.88, z - 0.004]); }
    line.push([inner / 2, z - 0.055]);
    kit.add('paint', grid(line.map(([x, zz]) => rows.map((y) => [x + 0, y, zz + (zz > z - 0.02 ? 0 : 0.006 * Math.sin(x * 3 + y * 2 + seed))] as Vec3)), { hardCols: line.map((_, i) => i), shade: (i) => (i % 4 < 2 ? 0.88 : 1.06) }), color, [0, 0, 0], { paint: wear });
    // Travessas de baixo e de cima.
    kit.box('paint', [long - post, 0.15, 0.09], color, [0, low - 0.075, z - 0.045], { hide: '-z', bevel: 0.012, edge: 1.15, cuts: [4, 1, 1], paint: wear, shade: 0.94 });
    kit.box('paint', [long, 0.13, 0.11], color, [0, h - 0.065, z - 0.055], { bevel: 0.014, edge: 1.25, cuts: [4, 1, 1], paint: wear });
  });
  side(w, d / 2, 0, true);
  side(w, d / 2, Math.PI, true);
  side(d, w / 2, -TURN, false);
  // Portas na ponta +X: duas folhas com varão, dobradiça e alavanca.
  kit.group([0, 0, 0], TURN, () => {
    const z = w / 2;
    kit.box('rubber', [0.05, top - low + 0.06, 0.03], '#1b1917', [0, (top + low) / 2, z - 0.055], { bevel: 0.004, hide: '-z -y' });
    for (const s of [-1, 1]) {
      const leaf = d / 2 - post - 0.008;
      const cx = s * (leaf / 2 + 0.008);
      kit.add('paint', grid([-leaf / 2, 0, leaf / 2].map((x) => rows.map((y) => [cx + x, y, z - 0.062] as Vec3))), color, [0, 0, 0], { paint: wear, shade: 0.92 });
      const frame: P2[] = [[cx - leaf / 2, low + 0.01], [cx - leaf / 2, top - 0.02], [cx + leaf / 2, top - 0.02], [cx + leaf / 2, low + 0.01]];
      kit.add('paint', sweep([[-0.08, z - 0.063], [-0.08, z - 0.032], [-0.07, z - 0.026], [-0.01, z - 0.026], [0, z - 0.034], [0, z - 0.063]], frame, { closed: true, step: 0.7, shades: [0.6, 1, 1.15, 1.1, 1, 0.6] }), color, [0, 0, 0], { keepUv: true, paint: wear });
      for (const y of [0.95, 1.95]) kit.box('paint', [leaf - 0.15, 0.09, 0.03], color, [cx, y, z - 0.048], { hide: '-z -x +x', bevel: 0.008, edge: 1.2, paint: wear, cuts: [2, 1, 1] });
      // Varão de trava com mancais, garras e alavanca.
      const vx = s * 0.3;
      kit.tube('steel', 0.017, 0.017, top - low + 0.08, '#7d7a72', [vx, (top + low) / 2, z - 0.019], { sides: 7, open: true, paint: wear });
      for (const y of [0.4, 1.45, 2.5]) kit.box('steel', [0.1, 0.06, 0.03], '#5f5a52', [vx, y, z - 0.0165], { bevel: 0.006, hide: '-z' });
      for (const y of [low + 0.0, top + 0.01]) kit.box('steel', [0.075, 0.05, 0.034], '#6b665c', [vx, y, z - 0.018], { bevel: 0.006 });
      kit.wire('steel', [[vx, 1.18, z - 0.014], [vx + s * 0.05, 1.16, z - 0.011], [vx + s * 0.42, 1.12, z - 0.011]], 0.0105, '#8a867b', { sides: 5, steps: 4 });
      kit.box('steel', [0.05, 0.11, 0.026], '#6b665c', [vx + s * 0.43, 1.125, z - 0.0165], { bevel: 0.006, hide: '-z' });
      for (let i = 0; i < 4; i++) kit.add('rust', fleck(rand, span(rand, 0.05, 0.17), span(rand, 0.04, 0.14), { rough: 0.42 }), color.clone().lerp(new THREE.Color('#74492f'), 0.75), [cx + s * span(rand, -0.34, 0.34), pick(rand, [low + 0.24, low + 0.3, 1.25, 1.62, 2.3]) + off(rand, 0.1), z - 0.0608]);
      for (const y of [0.55, 1.5, 2.45]) kit.box('steel', [0.13, 0.075, 0.022], '#5f5a52', [s * (d / 2 - post - 0.02), y, z - 0.015], { bevel: 0.006, hide: '-z' });
    }
    kit.box('paint', [d - post, 0.15, 0.09], color, [0, low - 0.075, z - 0.045], { hide: '-z', bevel: 0.012, edge: 1.15, cuts: [4, 1, 1], paint: wear, shade: 0.94 });
    kit.box('paint', [d, 0.13, 0.11], color, [0, h - 0.065, z - 0.055], { bevel: 0.014, edge: 1.25, cuts: [4, 1, 1], paint: wear });
  });
  // Cantoneiras e faixas de alerta.
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    kit.box('paint', [post, h - 0.04, post], color, [x * (w / 2 - post / 2), (h - 0.04) / 2, z * (d / 2 - post / 2)], { bevel: 0.014, edge: 1.25, cuts: [1, 4, 1], paint: wear });
    const q = [new Quads(), new Quads()];
    for (let i = 0; i < 5; i++) { const y = 0.62 + i * 0.09; q[i % 2].face([[-0.042, y, 0], [0.042, y + 0.045, 0], [0.042, y + 0.135, 0], [-0.042, y + 0.09, 0]], [0, 0, 1], [[0, 0], [0.08, 0], [0.08, 0.09], [0, 0.09]]); }
    q.forEach((g, i) => kit.add('enamel', g.geometry(), i ? '#c9c2ae' : '#9a3327', [x * (w / 2 - post / 2), 0, z * (d / 2 + 0.0008)], { turn: [0, z > 0 ? 0 : Math.PI, 0], keepUv: true }));
  }
  kit.add('cloth', sheet([[w / 2 - 0.1, 0.03, d / 2 - 0.1], [-w / 2 + 0.1, 0.03, d / 2 - 0.1], [-w / 2 + 0.1, 0.03, -d / 2 + 0.1], [w / 2 - 0.1, 0.03, -d / 2 + 0.1]]), '#15130f', [0, 0, 0], { clean: true });
  // Lado de dentro: só a faixa acima do entulho.
  const [ix, iz, fill] = [w / 2 - 0.1, d / 2 - 0.1, h - 0.62];
  for (const [a, b] of [[[-ix, iz], [ix, iz]], [[ix, iz], [ix, -iz]], [[ix, -iz], [-ix, -iz]], [[-ix, -iz], [-ix, iz]]] as [P2, P2][]) kit.add('rust', sheet([[a[0], fill - 0.35, a[1]], [b[0], fill - 0.35, b[1]], [b[0], h - 0.05, b[1]], [a[0], h - 0.05, a[1]]].map((p) => p as unknown as Vec3).reverse() as unknown as [Vec3, Vec3, Vec3, Vec3], 5, 2), '#5d4a3a');
  // Entulho: monte de terra com cacos, tijolos, tábua e vergalhão.
  const heap = (x: number, z: number) => { const e = Math.min(1, 1.6 * Math.min(1 - Math.abs(x) / ix, 1 - Math.abs(z) / iz)); return fill - 0.12 + 0.36 * e * (0.55 + 0.6 * noise(x * 1.3 + seed, z * 1.3)) + 0.1 * (noise(x * 4 + seed, z * 4) - 0.5); };
  kit.add('carved', grid(Array.from({ length: 13 }, (_, i) => Array.from({ length: 9 }, (__, j) => { const [x, z] = [-ix + (2 * ix * i) / 12, iz - (2 * iz * j) / 8]; return [x, heap(x, z), z] as Vec3; }))), '#a18d6d', [0, 0, 0], { shade: 0.9 });
  for (let i = 0; i < 17; i++) {
    const [x, z] = [off(rand, ix * 0.82), off(rand, iz * 0.8)];
    const y = heap(x, z);
    const s = span(rand, 0.16, 0.44);
    const tall = Math.min(s * 0.6, h - 0.06 - y);
    if (i % 3 === 0) kit.box('carved', [0.23, 0.065, 0.11], vary(rand, '#9a5a3f', 0.18, 0.012), [x, Math.min(h - 0.1, y + 0.03), z], { bevel: 0.006, turn: [off(rand, 0.6), rand() * 6, off(rand, 0.6)] });
    else kit.group([x, y - tall * 0.25, z], [off(rand, 0.2), rand() * 6, off(rand, 0.2)], () => kit.add('concrete', boulder(rand, s, tall, s * span(rand, 0.6, 0.9), { cols: 6, rows: 4, edges: true }), vary(rand, '#aaa294', 0.12)));
  }
  for (let i = 0; i < 3; i++) { const [x, z, yaw] = [off(rand, ix * 0.4), off(rand, iz * 0.4), rand() * 3]; kit.box('wood', [span(rand, 1.1, 1.7), 0.03, 0.15], vary(rand, '#8f7656', 0.15), [x, Math.min(h - 0.09, heap(x, z) + 0.05), z], { bevel: 0.005, turn: [off(rand, 0.1), yaw, off(rand, 0.06)], cuts: [2, 1, 1] }); }
  for (let i = 0; i < 4; i++) { const [x, z] = [off(rand, ix * 0.7), off(rand, iz * 0.7)]; const y = heap(x, z); kit.wire('rust', [[x, y - 0.05, z], [x + off(rand, 0.2), Math.min(h - 0.05, y + 0.14), z + off(rand, 0.2)], [x + off(rand, 0.55), Math.min(h - 0.04, y + 0.2), z + off(rand, 0.55)]], 0.008, '#5d3a24', { sides: 4, steps: 5 }); }
}

export interface ContainerOptions extends StreetOptions {
  /** Abertura das portas de +X, de 0 a 1. Aberta, a folha gira para fora da medida. */
  open?: number;
}

/** Contêiner marítimo: chapa trapezoidal, cantoneira de aço, teto e, em +X, as duas portas de varão. Preenche a caixa de colisão. */
export function container(kit: Kit, rand: Rand, { w = 6.06, h = 2.6, d = 2.44, tone, open = 0, aging }: ContainerOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.45, footHeight: 0.25, dust: 0.3, rust: 0.25, blotch: 0.12 }));
  const color = vary(rand, tone ?? pick(rand, ['#7d3d2c', '#2f5570', '#4f6b4a', '#b0803a', '#7b8286']), 0.04);
  const seed = rand() * 50;
  const [iron, faded] = [new THREE.Color('#5a2f18'), color.clone().lerp(new THREE.Color('#c9c0ac'), 0.5)];
  // Tinta queimada de sol no alto, ferrugem que escorre da borda e sobe do pé.
  const wear: Paint = (at, _, c) => {
    c.lerp(faded, 0.3 * smooth(0.35, 0.8, noise(at.x * 0.9 + seed, at.y * 1.4, at.z * 0.9)));
    c.lerp(iron, 0.85 * smooth(0.58, 0.8, noise(at.x * 4 + seed, at.y * 0.8, at.z * 4) + 0.13 * smooth(h - 0.5, h, at.y) + 0.2 * Math.exp(-at.y / 0.22)));
  };
  const post = 0.12;
  const [low, top] = [0.16, h - 0.1];
  const rows = [low, 0.62, 1.55, top];
  // Nervura funda, de 38 mm.
  const ribs = (long: number, z: number, yaw: number) => kit.group([0, 0, 0], yaw, () => {
    const inner = long - post * 2 + 0.01;
    const n = Math.max(3, Math.round(inner / 0.43));
    const pitch = inner / n;
    const line: P2[] = [[-inner / 2, z - 0.006]];
    for (let i = 0; i < n; i++) { const x = -inner / 2 + pitch * i; line.push([x, z - 0.05], [x + pitch * 0.3, z - 0.05], [x + pitch * 0.5, z - 0.012], [x + pitch * 0.8, z - 0.012]); }
    line.push([inner / 2, z - 0.05], [inner / 2, z - 0.006]);
    kit.add('paint', grid(line.map(([x, zz]) => rows.map((y) => [x, y, zz] as Vec3)), { hardCols: line.map((_, i) => i), shade: (i, j) => ((i + 3) % 4 < 2 ? 0.86 : 1.05) * (j === 0 || j === rows.length - 1 ? 0.8 : 1) }), color, [0, 0, 0], { paint: wear });
    kit.box('paint', [long - 0.2, 0.16, 0.06], color, [0, 0.09, z - 0.032], { hide: '-z -x +x -y', bevel: 0.01, edge: 1.15, cuts: [Math.ceil(long / 1.6), 1, 1], paint: wear, shade: 0.94 });
    kit.box('paint', [long - 0.2, 0.09, 0.07], color, [0, h - 0.055, z - 0.037], { hide: '-z -x +x', bevel: 0.01, edge: 1.2, cuts: [Math.ceil(long / 1.6), 1, 1], paint: wear });
  });
  ribs(w, d / 2, 0);
  ribs(w, d / 2, Math.PI);
  ribs(d, w / 2, -TURN);
  // Teto: chapa ondulada larga, com poça de ferrugem.
  const [bays, wide] = [Math.max(2, Math.round(w / 1.2)), d - 0.12];
  const roof = Array.from({ length: bays * 2 + 1 }, (_, i) => -w / 2 + 0.06 + ((w - 0.12) * i) / (bays * 2));
  kit.add('paint', grid(roof.map((x, i) => [wide / 2, 0, -wide / 2].map((z) => [x, h - (i % 2 ? 0.016 : 0.034), z] as Vec3))), color, [0, 0, 0], { paint: wear });
  kit.add('cloth', sheet([[w / 2 - 0.05, 0.05, d / 2 - 0.05], [-w / 2 + 0.05, 0.05, d / 2 - 0.05], [-w / 2 + 0.05, 0.05, -d / 2 + 0.05], [w / 2 - 0.05, 0.05, -d / 2 + 0.05]]), '#15130f', [0, 0, 0], { clean: true });
  // Colunas e as oito cantoneiras de aço, com o furo oblongo.
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const back = `${x > 0 ? '-x' : '+x'} ${z > 0 ? '-z' : '+z'}`;
    kit.box('paint', [post, h - 0.2, post], color, [x * (w / 2 - post / 2 - 0.004), h / 2, z * (d / 2 - post / 2 - 0.004)], { bevel: 0.014, edge: 1.2, cuts: [1, 3, 1], hide: `-y +y ${x > 0 ? '' : back}`, paint: wear });
    for (const y of [0.059, h - 0.059]) {
      kit.box('rust', [0.178, 0.118, 0.162], '#5f564c', [x * (w / 2 - 0.089), y, z * (d / 2 - 0.081)], { bevel: 0.008, edge: 1.2, hide: `${back} ${y < 1 ? '-y' : ''}` });
      const hole = (at: Vec3, yaw: number) => {
        const q = new Quads();
        for (const m of [-1, 1]) q.face([[-0.044, 0, 0], [-0.022, m * 0.031, 0], [0.022, m * 0.031, 0], [0.044, 0, 0]], [0, 0, 1], [[0, 0], [0.02, 0.03], [0.06, 0.03], [0.08, 0]]);
        kit.add('cloth', q.geometry(), '#0f0d0b', at, { turn: [0, yaw, 0], clean: true });
      };
      hole([x * (w / 2 - 0.089), y, z * (d / 2 + 0.001)], z > 0 ? 0 : Math.PI);
      hole([x * (w / 2 + 0.001), y, z * (d / 2 - 0.081)], x * TURN);
    }
  }
  // Portas na ponta +X.
  const [z, leaf] = [w / 2, d / 2 - post - 0.006];
  const cream = new THREE.Color('#b9b3a4');
  kit.group([0, 0, 0], TURN, () => {
    kit.box('paint', [d - 0.24, 0.13, 0.08], color, [0, 0.075, z - 0.042], { hide: '-z -x +x -y', bevel: 0.01, edge: 1.15, cuts: [3, 1, 1], paint: wear });
    kit.box('paint', [d - 0.24, 0.1, 0.08], color, [0, h - 0.055, z - 0.042], { hide: '-z -x +x', bevel: 0.01, edge: 1.15, cuts: [3, 1, 1], paint: wear });
    if (open > 0.02) {
      // Dentro: paredes escuras e piso de madeira.
      const [ix, far] = [d / 2 - 0.06, -w / 2 + 0.07];
      for (const s of [-1, 1]) kit.add('paint', sheet(s < 0 ? [[-ix, 0.15, z - 0.1], [-ix, 0.15, far], [-ix, h - 0.06, far], [-ix, h - 0.06, z - 0.1]] : [[ix, 0.15, far], [ix, 0.15, z - 0.1], [ix, h - 0.06, z - 0.1], [ix, h - 0.06, far]], 5, 2), color, [0, 0, 0], { shade: 0.6, paint: wear });
      kit.add('paint', sheet([[-ix, 0.15, far], [ix, 0.15, far], [ix, h - 0.06, far], [-ix, h - 0.06, far]], 2, 2), color, [0, 0, 0], { shade: 0.6, paint: wear });
      kit.add('wood', sheet([[-ix, 0.152, z - 0.03], [ix, 0.152, z - 0.03], [ix, 0.152, far], [-ix, 0.152, far]], 2, 6), '#6f5b42', [0, 0, 0], { wide: true, grain: 2 });
    }
    for (const s of [-1, 1]) kit.group([s * (d / 2 - post), 0, z - 0.02], [0, s * open * 1.95, 0], () => {
      const cx = -s * leaf / 2;
      const [y0, y1] = [0.15, h - 0.11];
      kit.add('paint', grid([-1, 0, 1].map((k) => [y0, 0.75, 1.4, 2, y1].map((y) => [cx + (k * leaf) / 2, y, -0.034] as Vec3))), color, [0, 0, 0], { paint: wear, shade: 0.93 });
      if (open > 0.02) kit.add('paint', grid([1, 0, -1].map((k) => [y0, 0.75, 1.4, 2, y1].map((y) => [cx + (k * leaf) / 2, y, -0.052] as Vec3))), color, [0, 0, 0], { paint: wear, shade: 0.8 });
      const frame: P2[] = [[cx - leaf / 2, y0], [cx - leaf / 2, y1], [cx + leaf / 2, y1], [cx + leaf / 2, y0]];
      kit.add('paint', sweep([[-0.075, -0.035], [-0.075, -0.006], [-0.01, -0.002], [0, -0.05]], frame, { closed: true, step: 1.2, shades: [0.6, 1.08, 1.12, 0.7] }), color, [0, 0, 0], { keepUv: true, paint: wear });
      // Duas nervuras deitadas por folha.
      for (const y of [0.95, 1.72]) kit.box('paint', [leaf - 0.14, 0.085, 0.024], color, [cx, y, -0.022], { hide: '-z -x +x', bevel: 0.01, paint: wear, edge: 1.15 });
      // Dois varões por folha, com garra e alavanca no trinco.
      for (const k of [0.27, 0.73]) {
        const x = -s * leaf * k;
        kit.tube('steel', 0.017, 0.017, y1 - y0 + 0.02, cream, [x, (y0 + y1) / 2, 0.012], { sides: 6, open: true, paint: wear });
        for (const y of [y0 + 0.02, y1 - 0.02]) kit.box('steel', [0.085, 0.055, 0.032], '#8d877a', [x, y, 0.004], { bevel: 0, hide: '-z' });
        const to = x + (k < 0.5 ? -s : s) * 0.36;
        const tall = k < 0.5 ? 1.12 : 1.2;
        kit.box('steel', [0.36, 0.026, 0.012], cream, [(x + to) / 2, tall, 0.024], { bevel: 0, turn: [0, 0, off(rand, 0.03)] });
        kit.box('steel', [0.05, 0.1, 0.034], '#6b665c', [to, tall, 0.006], { bevel: 0, hide: '-z' });
      }
      for (const y of [0.42, 1.3, 2.15]) kit.box('steel', [0.09, 0.07, 0.03], '#6b665c', [-s * 0.012, y, 0.0], { bevel: 0, hide: '-z' });
    });
    if (open <= 0.02) kit.box('rubber', [0.03, h - 0.27, 0.02], '#1b1917', [0, (h + 0.04) / 2, z - 0.034], { bevel: 0, hide: '-z -y +y' });
    // Placa de dados e plaquetas, sem marca.
    if (open <= 0.02) for (const [x, y, pw, ph, c] of [[-0.78, 0.68, 0.16, 0.2, '#b9b6ac'], [0.62, 2.12, 0.5, 0.07, '#cfc8b8'], [0.62, 2.02, 0.32, 0.05, '#cfc8b8']] as const) kit.add('enamel', sheet([[x - pw / 2, y, z - 0.0535], [x + pw / 2, y, z - 0.0535], [x + pw / 2, y + ph, z - 0.0535], [x - pw / 2, y + ph, z - 0.0535]]), c);
  });
}

/** Fita sobre superfície reaproveitada por quem monta varais e toldos no mapa. */
export { ribbon };

export interface WoodCartOptions extends StreetOptions {
  /** Sacos na carroceria. */
  load?: boolean;
}

/** Carroça de duas rodas, frente para +Z, com os varais apoiados no chão. `w` é a largura entre as pontas do eixo. */
export function woodCart(kit: Kit, rand: Rand, { w = 1.62, h = 1.32, d = 3.3, tone = '#8a7355', load = false, aging }: WoodCartOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.22, dust: 0.3, blotch: 0.18 }));
  const wood = vary(rand, tone, 0.06);
  const R = Math.min(0.56, h * 0.42);
  const [track, thick] = [w / 2 - 0.1, 0.06];
  const back = -d / 2 + R * 0.86 + 0.24;
  // Roda: aro de madeira com cinta de ferro, dez raios e cubo torneado.
  for (const m of [-1, 1]) kit.group([m * track, R, back], [0, 0, m > 0 ? -TURN : TURN], () => kit.group([0, 0, 0], [0, rand() * 6, 0], () => {
    const t = thick / 2;
    kit.add('wood', turned([[R * 0.985, t], [R * 0.86, t * 0.95], [R * 0.86, -t * 0.95], [R * 0.985, -t]], 18, undefined, { turnUv: true }), wood, [0, 0, 0], { keepUv: true });
    kit.add('rust', turned([[R * 0.984, -t], [R, -t * 0.9], [R, t * 0.9], [R * 0.984, t]], 18), '#4d3f35', [0, 0, 0], { keepUv: true });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      kit.box('wood', [R * 0.76, 0.034, 0.046], vary(rand, wood, 0.12), [Math.cos(a) * R * 0.49, 0, -Math.sin(a) * R * 0.49], { bevel: 0, hide: '-x +x', turn: [0, a, 0] });
    }
    kit.add('wood', turned([[0.055, -0.1], [0.085, -0.06], [0.085, 0.05], [0.055, 0.09], [0.05, 0.13], [0.0001, 0.135]], 9), wood, [0, 0, 0], { shade: 0.85 });
    kit.add('rust', turned([[0.0565, 0.088], [0.06, 0.1], [0.055, 0.118]], 9), '#4d3f35', [0, 0, 0], { keepUv: true });
  }));
  kit.box('wood', [track * 2 - 0.05, 0.08, 0.08], wood, [0, R, back], { bevel: 0, hide: '-x +x', shade: 0.75, cuts: [2, 1, 1] });
  // Leito inclinado: gira no eixo até a ponta dos varais encostar no chão.
  const reach = d / 2 - back - 0.02;
  const lift = 0.09;
  const pitch = Math.asin((R + lift - 0.03) / Math.hypot(reach, 0));
  const [long, half] = [R * 2 + 0.42, track - 0.16];
  kit.group([0, R + 0.02, back], [pitch, 0, 0], () => {
    const [z0, z1] = [-long * 0.47, long * 0.53];
    // Varais: uma peça só, da traseira até a ponta, que afina e fecha de leve.
    for (const m of [-1, 1]) {
      const tip = reach / Math.cos(pitch);
      kit.add('wood', sweepBeam([[m * (half - 0.08), lift, z0], [m * (half - 0.08), lift, z1], [m * (half - 0.06), lift + 0.03, (z1 + tip) / 2], [m * (half - 0.14), lift, tip]], [0.042, 0.042, 0.036, 0.024]), vary(rand, wood, 0.08), [0, 0, 0], { grain: 2 });
    }
    for (const z of [z0 + 0.12, 0, z1 - 0.12]) kit.box('wood', [half * 2 + 0.06, 0.07, 0.07], wood, [0, lift + 0.07, z], { bevel: 0.006, shade: 0.85 });
    const deck = lift + 0.107;
    kit.group([0, deck, 0], [-TURN, 0, 0], () => boards(kit, rand, { x: [-half - 0.02, half + 0.02], y: -z1, top: -z0, color: wood, board: 0.17, thick: 0.024, rows: 3, tones: 0.2, capped: true }));
    kit.add('wood', sheet([[-half - 0.02, deck, z0], [half + 0.02, deck, z0], [half + 0.02, deck, z1], [-half - 0.02, deck, z1]], 2, 2), wood, [0, 0, 0], { shade: 0.55, wide: true, grain: 2 });
    // Laterais: fueiros e duas tábuas, com uma mais curta e torta.
    for (const m of [-1, 1]) {
      for (const [y, short] of [[0.13, 0], [0.33, rand() < 0.5 ? 0.18 : 0]]) kit.box('wood', [0.024, 0.15, z1 - z0 - short], vary(rand, wood, 0.16, 0.01), [m * (half + 0.006), deck + y, (z0 + z1 - short) / 2], { bevel: 0.005, edge: 1.15, cuts: [1, 1, 2], turn: [off(rand, 0.012), 0, 0] });
      for (const z of [z0 + 0.1, (z0 + z1) / 2, z1 - 0.1]) kit.box('wood', [0.045, 0.52, 0.06], vary(rand, wood, 0.1), [m * (half + 0.04), deck + 0.18, z], { bevel: 0.006, edge: 1.15, hide: '-y', turn: [0, 0, -m * 0.05] });
    }
    for (const y of [0.1, 0.28]) kit.box('wood', [half * 2 - 0.02, 0.14, 0.024], vary(rand, wood, 0.16, 0.01), [0, deck + y, z1 - 0.03], { bevel: 0.005, edge: 1.15, cuts: [2, 1, 1] });
    if (!load) return;
    // Sacos deitados, um por cima dos outros dois, com a boca costurada.
    for (const [x, y, z, yaw] of [[-half * 0.5, 0.14, -0.2, 1.45], [half * 0.45, 0.14, -0.12, 1.7], [-0.03, 0.37, -0.1, 0.25]]) kit.group([x, deck + y, z], [off(rand, 0.06), yaw, off(rand, 0.06)], () => {
      const sack = vary(rand, '#b39a6c', 0.08);
      const seed = rand() * 40;
      kit.add('cloth', pillow(0.86, 0.27, 0.46, { around: 10, along: 8 }), sack, [0, 0, 0], { bend: (at) => { at.y += 0.02 * (noise(at.x * 7 + seed, at.z * 7) - 0.5) - (at.y < 0 ? 0.25 * at.y : 0); }, paint: (at, _, c) => { c.multiplyScalar(0.86 + 0.26 * noise(at.x * 16 + seed, at.y * 16, at.z * 16)); } });
      for (const m of [-1, 1]) kit.wire('cloth', [[m * 0.425, 0, -0.15], [m * 0.435, 0.012, 0], [m * 0.425, 0, 0.15]], 0.006, '#7d6a48', { sides: 3, steps: 4 });
    });
  });
}

/** Viga de quatro lados que segue os pontos, com meia largura por ponto. */
function sweepBeam(points: readonly Vec3[], half: readonly number[]): THREE.BufferGeometry {
  const ring = points.map(([x, y, z], i) => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => [x + a * half[i], y + b * half[i], z] as Vec3));
  return grid([0, 1, 2, 3].map((k) => ring.map((r) => r[k])), { loop: true, hardCols: [0, 1, 2, 3] });
}
