// Caixas, tonéis, sacos e o que mais serve de cobertura. Origem no centro da base; w, h e d são a caixa de colisão.
import * as THREE from 'three';
import type { Finish, Kit, Rand, Vec3 } from '../kit.ts';
import { aged, bar, boards, corrugated, disc, noise, off, pick, pillow, Quads, rect, sheet, slab, smooth, span, stud, surface, turned, vary } from './shapes.ts';
import type { Aging, P2, Tint } from './shapes.ts';

export interface CrateOptions {
  w?: number;
  h?: number;
  d?: number;
  tone?: Tint;
  aging?: Aging;
}

const TURN = Math.PI / 2;

/** Os quatro lados de uma caixa: `work` desenha cada um de frente para +Z, com a origem no meio da borda de baixo. */
function sides(kit: Kit, w: number, d: number, work: (wide: number, front: boolean, i: number) => void): void {
  [[0, d / 2, 0], [w / 2, 0, 1], [0, -d / 2, 2], [-w / 2, 0, 3]].forEach(([x, z, i]) => kit.group([x, 0, z], i * TURN, () => work(i % 2 ? d : w, i % 2 === 0, i)));
}

/** Tábuas deitadas entre x0 e x1, de y0 a y1. */
function lying(kit: Kit, rand: Rand, x: P2, y: P2, z: number, color: Tint, options: { finish?: Finish; board?: number; thick?: number; rows?: number; tones?: number; back?: Tint; skip?: (i: number, n: number) => boolean } = {}): void {
  kit.group([0, 0, 0], [0, 0, TURN], () => boards(kit, rand, { x: y, y: -x[1], top: -x[0], color, rows: 1, z, ...options }));
}

// ─── Madeira ─────────────────────────────────────────────────────────────────

const CRATE_WOODS = ['#a98d68', '#9a7f5e', '#b39a76', '#8d7354'] as const;

export interface WoodCrateOptions extends CrateOptions {
  /** Travessas de cada lado: X, uma diagonal ou nenhuma. */
  brace?: 'x' | 'diagonal' | 'none';
  /** Cantoneiras de ferro. */
  irons?: boolean;
  /** Tampa no lugar, arrombada ou fora (com palha dentro). */
  lid?: 'closed' | 'loose' | 'open';
  /** Pintura de estêncil genérica: seta e barras. */
  stencil?: Tint | false;
}

/** Caixote de madeira: quadro, tábuas rebaixadas, travessas e cantoneiras. */
export function woodCrate(kit: Kit, rand: Rand, { w = 1, h = 1, d = 1, tone, brace = 'x', irons = true, lid = 'closed', stencil = false, aging }: WoodCrateOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.14, dust: 0.4, blotch: 0.2 }));
  const color = vary(rand, tone ?? pick(rand, CRATE_WOODS), 0.06);
  const t = Math.min(0.026, Math.min(w, d) * 0.05);
  const fw = Math.max(0.06, Math.min(0.12, Math.min(w, h, d) * 0.12));
  const iron = '#4a4038';
  const roof = h - (lid === 'closed' ? 0.012 : 0.03);
  sides(kit, w, d, (wide, front) => {
    // O quadro da frente cobre a ponta do quadro do lado.
    const reach = wide / 2 - (front ? 0 : t);
    const rough = () => ({ shade: 1 + off(rand, 0.13), edge: 1.14 });
    for (const s of [-1, 1]) {
      kit.box('wood', [fw, h, t], color, [s * (reach - fw / 2), h / 2, -t / 2], { hide: '-z -y', bevel: 0.006, ...rough() });
      kit.box('wood', [reach * 2 - fw * 2 + 0.01, fw, t], color, [0, s < 0 ? fw / 2 : roof - fw / 2, -t / 2 - 0.001], { hide: '-z -x +x', bevel: 0.006, ...rough() });
    }
    lying(kit, rand, [-reach + fw * 0.8, reach - fw * 0.8], [fw * 0.8, roof - fw * 0.8], -t - 0.008, color, { board: Math.max(0.11, h * 0.17), thick: 0.01, rows: wide > 1.3 ? 2 : 1, back: '#0d0a08' });
    const [a, b] = [[-reach + fw * 0.7, fw * 0.7], [reach - fw * 0.7, roof - fw * 0.7]] as [P2, P2];
    const lean = rand() < 0.5;
    if (brace !== 'none') bar(kit, 'wood', lean ? a : [b[0], a[1]], lean ? b : [a[0], b[1]], fw * 0.92, t * 0.72, color, -t, { hide: '-z -y +y', bevel: 0.005, ...rough() });
    if (brace === 'x') bar(kit, 'wood', lean ? [b[0], a[1]] : a, lean ? [a[0], b[1]] : b, fw * 0.92, t * 0.86, color, -t, { hide: '-z -y +y', bevel: 0.005, ...rough() });
    for (const [x, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      const [px, py] = [x * (reach - fw * 0.5), y ? h - fw * 0.55 : fw * 0.55];
      if (!irons) { kit.add('steel', stud(0.007, 0.003, 4), iron, [px + off(rand, 0.01), py + off(rand, 0.01), 0]); continue; }
      const [cx, cy] = [x * (front ? w / 2 : d / 2), y ? h : 0];
      const k = fw * 1.25;
      const shape: P2[] = [[cx, cy], [cx - x * k, cy], [cx - x * k, cy + (y ? -1 : 1) * k * 0.45], [cx - x * k * 0.45, cy + (y ? -1 : 1) * k], [cx, cy + (y ? -1 : 1) * k]];
      const plate = new Quads();
      const middle: Vec3 = [cx - x * k * 0.35, cy + (y ? -1 : 1) * k * 0.35, 0.0022];
      shape.forEach((p, i) => { const to = shape[(i + 1) % 5]; plate.face([middle, [p[0], p[1], 0.0006], [to[0], to[1], 0.0006]], [0, 0, 1], [middle, p, to].map((q) => [q[0], q[1]] as P2), [1.1, i ? 0.8 : 1.3, i === 4 ? 1.3 : 0.8]); });
      kit.add('rust', plate.geometry(), iron, [0, 0, 0], { keepUv: true, shift: rand() });
      kit.add('steel', stud(0.009, 0.006, 5), iron, [cx - x * k * 0.38, cy + (y ? -1 : 1) * k * 0.38, 0.0018], { shade: 1.5 });
    }
    if (stencil && front) {
      const s = Math.min(wide, h) * 0.13;
      const up: P2[] = [[-s * 0.22, 0], [s * 0.22, 0], [s * 0.22, s], [s * 0.6, s], [0, s * 1.7], [-s * 0.6, s], [-s * 0.22, s]];
      for (const x of [-1, 1]) kit.add('paint', slab(up, 0.0008, 0, { thin: true }), stencil, [wide * 0.2 + x * s * 0.75, h * 0.5 - s * 0.8, -t + 0.0035]);
    }
  });
  const top = (y: number, flat: number) => kit.group([0, y, 0], [-TURN, 0, 0], () => boards(kit, rand, { x: [-w / 2 + flat, w / 2 - flat], y: -d / 2 + flat, top: d / 2 - flat, color, board: Math.max(0.12, w * 0.16), thick: 0.012, rows: d > 1.1 ? 2 : 1, tones: 0.17, capped: true }));
  if (lid === 'closed') {
    top(h - 0.012, 0.001);
    return;
  }
  // Palha: um monte fofo e fios soltos por cima.
  const heap = (x: number, z: number) => h * 0.66 + 0.07 * noise(x * 7 + 3, z * 7) + 0.03 * noise(x * 21, z * 21 + 5);
  kit.add('cloth', surface(6, 6, (u, v) => { const [x, z] = [(u - 0.5) * (w - t * 2), (0.5 - v) * (d - t * 2)]; return [x, heap(x, z), z]; }), '#a3843f', [0, 0, 0], { shade: 0.62 });
  const straw = new Quads();
  for (let i = 0; i < Math.round(w * d * 190); i++) {
    const [x, z, a, long] = [off(rand, w / 2 - t * 2), off(rand, d / 2 - t * 2), rand() * 6.28, span(rand, 0.05, 0.13)];
    const [dx, dz, y] = [Math.cos(a) * long, Math.sin(a) * long, heap(x, z) + 0.004 + rand() * 0.014];
    const tip: Vec3 = [Math.max(-w / 2 + t, Math.min(w / 2 - t, x + dx)), y + rand() * 0.035, Math.max(-d / 2 + t, Math.min(d / 2 - t, z + dz))];
    straw.face([[x - dz * 0.05, y, z + dx * 0.05], [x + dz * 0.05, y, z - dx * 0.05], tip], [0, 1, 0], [[x, z], [x, z + 0.01], [x + long, z]], span(rand, 0.55, 1.25));
  }
  kit.add('cloth', straw.geometry(), '#c9a85c', [0, 0, 0], { keepUv: true });
  sides(kit, w - t * 2.6, d - t * 2.6, (wide) => kit.add('wood', sheet([[wide / 2, h * 0.5, 0], [-wide / 2, h * 0.5, 0], [-wide / 2, roof, 0], [wide / 2, roof, 0]], 2, 2, (_, v) => 0.4 + v * 0.35), color));
  sides(kit, w, d, (wide) => kit.box('wood', [wide, 0.03, t * 1.3], color, [0, roof - 0.006, -t * 0.65], { bevel: 0.004, hide: '-y', shade: 1.05 }));
  const [slip, tilt] = lid === 'loose' ? [0.1, 0.05] : [0, 0];
  if (lid === 'loose') kit.group([w * slip, h + 0.02, d * 0.06], [tilt, 0.16, -0.045], () => {
    kit.box('wood', [w, 0.02, d], color, [0, 0, 0], { bevel: 0.003, shade: 0.7 });
    top(0.01, 0.001);
  });
}

/** Barril de aduelas com aros de ferro: vinho, pólvora, azeitona. */
export function woodBarrel(kit: Kit, rand: Rand, { w = 0.62, h = 0.88, tone = '#8f7150', lying: down = false, aging }: CrateOptions & { lying?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.12, dust: 0.35 }));
  const color = vary(rand, tone, 0.06);
  const R = w / 2;
  const n = 18;
  const radius = (y: number) => R * (0.84 + 0.16 * (1 - ((y / h - 0.5) * 2) ** 2));
  const tones = Array.from({ length: n }, () => 1 + off(rand, 0.16));
  const seeds = Array.from({ length: n }, () => Math.floor(rand() * 9));
  const rows = [0, 0.14, 0.32, 0.5, 0.68, 0.86, 1];
  const work = () => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [i, i + 1].map((k) => (-k / n) * Math.PI * 2);
      const q = new Quads();
      const cell = (k: number, j: number): Vec3 => { const y = rows[j] * h; const r = radius(y); const t = k ? b : a; return [Math.cos(t) * r, y, Math.sin(t) * r]; };
      for (let j = 0; j < rows.length - 1; j++) {
        const lean = (t: number, y: number): Vec3 => new THREE.Vector3(Math.cos(t), (radius(y - 0.01) - radius(y + 0.01)) / 0.02, Math.sin(t)).normalize().toArray();
        const m = (a + b) / 2;
        q.face([cell(0, j), cell(1, j), cell(1, j + 1), cell(0, j + 1)], [lean((a + m) / 2, rows[j] * h), lean((b + m) / 2, rows[j] * h), lean((b + m) / 2, rows[j + 1] * h), lean((a + m) / 2, rows[j + 1] * h)],
          [[0.03, rows[j] * h], [0.12, rows[j] * h], [0.12, rows[j + 1] * h], [0.03, rows[j + 1] * h]].map(([u, v]) => [u + [0.02, 0.18, 0.33, 0.48, 0.61, 0.75, 0.9, 1.03, 1.16][seeds[i]], v] as P2), [0.72, 0.9, 0.9, 0.72]);
      }
      kit.add('wood', q.geometry(), color, [0, 0, 0], { keepUv: true, shade: tones[i] });
    }
    for (const k of [0.05, 0.2, 0.8, 0.95]) {
      const y = k * h;
      const tall = 0.036;
      kit.add('rust', turned([[radius(y - tall / 2) + 0.004, y - tall / 2], [radius(y + tall / 2) + 0.004, y + tall / 2], [radius(y + tall / 2), y + tall / 2 + 0.001]], n, undefined, { shade: (_, v) => (v > 0.75 ? 0.7 : 1) }), '#4a4039', [0, 0, 0], { keepUv: true, shade: 1 + off(rand, 0.1) });
    }
    for (const top of [false, true]) {
      const r = radius(0) - 0.012;
      const q = new Quads();
      const planks = 5;
      for (let i = 0; i < planks; i++) {
        const [x0, x1] = [-r + (2 * r * i) / planks, -r + (2 * r * (i + 1)) / planks];
        const z = (x: number) => Math.sqrt(Math.max(0, r * r - x * x));
        q.face([[x0, 0, -z(x0)], [x1, 0, -z(x1)], [x1, 0, z(x1)], [x0, 0, z(x0)]], [0, top ? 1 : -1, 0], [[0.03, 0], [0.13, 0], [0.13, z(x1) * 2], [0.03, z(x0) * 2]].map(([u, v]) => [u + [0.02, 0.18, 0.33, 0.48, 0.61][i], v] as P2), 0.72 + (i % 2) * 0.14);
      }
      kit.add('wood', q.geometry(), color, [0, top ? h - 0.028 : 0.028, 0], { keepUv: true });
      const lip = radius(0);
      kit.add('wood', turned(top ? [[lip, h - 0.0005], [lip - 0.014, h], [lip - 0.018, h - 0.03]] : [[lip - 0.018, 0.03], [lip - 0.014, 0], [lip, 0.0005]], n), color, [0, 0, 0], { keepUv: true, shade: 0.85 });
    }
    kit.add('wood', stud(0.024, 0.014, 7), '#6b4c30', [radius(h / 2) - 0.001, h * 0.5, 0], { turn: [0, TURN, 0] });
  };
  if (down) {
    kit.group([-h / 2, R, 0], [0, 0, -TURN], work);
    for (const x of [-0.26, 0.26]) for (const s of [-1, 1]) kit.add('wood', slab([[0, 0], [0.16, 0], [0.02, 0.1]], 0.07, 0.004, { back: true }), color, [x * h - 0.035 * s, 0, s * R * 0.62], { turn: [0, s > 0 ? -TURN : TURN, 0], shade: 0.9 });
  } else work();
}

/** Palete: tábuas de cima, travessas, tocos e tábuas de baixo. Com h maior que 15 cm, vira pilha. */
export function pallet(kit: Kit, rand: Rand, { w = 1.2, h = 0.145, d = 0.8, tone = '#a78f6d', aging }: CrateOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.06, dust: 0.35, blotch: 0.22 }));
  const layers = Math.max(1, Math.round(h / 0.145));
  const tall = h / layers;
  for (let k = 0; k < layers; k++) kit.group([k ? off(rand, 0.02) : 0, k * tall, k ? off(rand, 0.02) : 0], k ? off(rand, 0.03) : 0, () => {
    const color = vary(rand, tone, 0.1, 0.006);
    const t = tall * 0.15;
    const n = Math.max(4, Math.round(w / 0.2));
    const deck = tall - t / 2;
    const step = w / n;
    for (let i = 0; i < n; i++) {
      if (k === layers - 1 && rand() < 0.05) continue;
      const wide = step * (i % 3 === 0 ? 0.88 : 0.62) * span(rand, 0.95, 1.05);
      kit.box('wood', [wide, t, d * span(rand, 0.985, 1)], color, [-w / 2 + step * (i + 0.5), deck, off(rand, 0.004)], { bevel: 0.004, shade: 1 + off(rand, 0.17), edge: 1.12, turn: [0, off(rand, 0.012), 0] });
    }
    for (const z of [-1, 0, 1]) {
      kit.box('wood', [w, t, 0.1], color, [0, tall - t * 1.5, z * (d / 2 - 0.05)], { bevel: 0.003, shade: 0.92 });
      for (const x of [-1, 0, 1]) kit.box('wood', [x ? 0.1 : 0.145, tall - t * 3, 0.1], color, [x * (w / 2 - 0.05), t + (tall - t * 3) / 2, z * (d / 2 - 0.05)], { bevel: 0, hide: '-y +y', grain: 0, shade: 0.85 + rand() * 0.2 });
      kit.box('wood', [w, t, 0.1], color, [0, t / 2, z * (d / 2 - 0.05)], { bevel: 0.003, hide: '-y', shade: 0.85 });
    }
  });
}

// ─── Metal e plástico ────────────────────────────────────────────────────────

/** Fecho de pressão: chapa, alavanca e gancho. */
function latch(kit: Kit, x: number, y: number, z: number, color: Tint = '#8a857a'): void {
  kit.add('steel', slab(rect(0.045, 0.05), 0.004, 0.003, { thin: true }), color, [x, y - 0.045, z]);
  kit.box('steel', [0.03, 0.055, 0.012], color, [x, y - 0.045, z + 0.008], { hide: '-z', bevel: 0.004, shade: 1.15 });
  kit.box('steel', [0.022, 0.05, 0.005], color, [x, y + 0.006, z + 0.006], { hide: '-z', bevel: 0.002, shade: 0.9 });
  kit.add('steel', slab(rect(0.04, 0.026), 0.007, 0.004, { thin: true }), color, [x, y + 0.035, z]);
}

/** Alça de ferro ou de corda na lateral. */
function handle(kit: Kit, x: number, y: number, z: number, wide: number, finish: Finish, color: Tint, thick = 0.007): void {
  kit.wire(finish, [[x - wide / 2, y, z], [x - wide / 2, y - 0.012, z + 0.02], [x - wide * 0.32, y - 0.05, z + 0.03], [x + wide * 0.32, y - 0.05, z + 0.03], [x + wide / 2, y - 0.012, z + 0.02], [x + wide / 2, y, z]], thick, color, { sides: 5, steps: 9, tension: 0.4 });
  for (const s of [-1, 1]) kit.add('steel', slab(rect(0.05, 0.04), 0.004, 0.003, { thin: true }), '#6f6a60', [x + (s * wide) / 2, y + 0.006, z]);
}

/** Caixote militar: madeira pintada, sarrafos, cantos de ferro, fechos, dobradiças e alças de corda. */
export function militaryCrate(kit: Kit, rand: Rand, { w = 1, h = 0.45, d = 0.55, tone = '#676650', mark = '#c9bf9b', aging }: CrateOptions & { mark?: Tint | false } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.1, dust: 0.4 }));
  const color = vary(rand, tone, 0.06);
  const t = 0.018;
  const lid = h * 0.8;
  const slat = Math.min(0.075, w * 0.09);
  sides(kit, w, d, (wide, front, i) => {
    const reach = wide / 2 - (front ? t : t * 0.9);
    lying(kit, rand, [-reach, reach], [0, lid - 0.004], -t - 0.001, color, { finish: 'woodpaint', board: Math.max(0.1, lid / 3), thick: 0.004, tones: 0.06, rows: 2 });
    lying(kit, rand, [-reach, reach], [lid + 0.004, h - 0.012], -t + 0.001, color, { finish: 'woodpaint', board: 0.3, thick: 0.004, tones: 0.04, rows: 2 });
    // Fresta da tampa.
    kit.add('cloth', sheet([[-reach, lid - 0.01, 0], [reach, lid - 0.01, 0], [reach, lid + 0.01, 0], [-reach, lid + 0.01, 0]]), '#12100c', [0, 0, -t - 0.003], { clean: true });
    if (front) for (const x of [-1, 1]) for (const [y0, y1] of [[0, lid - 0.005], [lid + 0.005, h]]) {
      kit.box('woodpaint', [slat, y1 - y0, t], color, [x * (wide / 2 - slat * 1.7), (y0 + y1) / 2, -t / 2], { hide: '-z -y', bevel: 0.005, edge: 1.35, shade: 1.03 });
    }
    // Cantos de chapa: dobram na quina.
    for (const x of [-1, 1]) for (const [y0, y1] of [[0, h * 0.2], [lid + 0.006, h]]) {
      kit.box('steel', [0.05, y1 - y0, t], '#5c5a4a', [x * (wide / 2 - 0.025), (y0 + y1) / 2, -t / 2], { hide: y0 ? '-z -y +y' : '-z -y', bevel: 0.004, edge: 1.5 });
      kit.add('steel', stud(0.007, 0.004, 5), '#8b8a72', [x * (wide / 2 - 0.025), (y0 + y1) / 2, 0]);
    }
    if (i === 0) for (const x of w > 0.7 ? [-0.2, 0.2] : [0]) latch(kit, x * w, lid - 0.004, -t + 0.004);
    if (i === 2) for (const x of [-0.25, 0.25]) kit.box('steel', [0.09, 0.09, 0.006], '#6f6d5c', [x * w, lid, -t + 0.006], { hide: '-z', bevel: 0.002 });
    if (!front) handle(kit, 0, h * 0.6, -t + 0.004, Math.min(0.24, wide * 0.5), 'cloth', '#a08d62', 0.011);
    if (mark && i === 0) {
      // Faixas de estêncil sem texto.
      const y = lid * 0.42;
      [[-0.1, 0.16], [0.03, 0.05], [0.11, 0.07]].forEach(([x, long]) => kit.add('paint', slab(rect(long * w, 0.026), 0.0007, 0, { thin: true }), mark, [x * w, y, -t + 0.0032], { shade: 0.85 }));
      kit.add('paint', slab([[-0.03, -0.025], [0.03, -0.025], [0, 0.03]], 0.0007, 0, { thin: true }), mark, [-0.25 * w, y, -t + 0.0032], { shade: 0.85 });
    }
  });
  kit.group([0, h - 0.012, 0], [-TURN, 0, 0], () => boards(kit, rand, { x: [-w / 2 + t, w / 2 - t], y: -d / 2 + t, top: d / 2 - t, color, finish: 'woodpaint', board: w, thick: 0.004, rows: 2, tones: 0.03 }));
  sides(kit, w, d, (wide, front) => kit.box('woodpaint', [wide - (front ? 0 : t * 2), t, slat * 0.8], color, [0, h - t / 2, -slat * 0.4], { hide: '-y', bevel: 0.004, edge: 1.35 }));
}

/** Caixa de metal: maleta de transporte com frisos e cantos de bola ou, com `style: 'steel'`, contêiner pequeno de chapa dobrada. */
export function metalCrate(kit: Kit, rand: Rand, { w = 0.9, h = 0.6, d = 0.6, tone, style, rust, aging }: CrateOptions & { style?: 'case' | 'steel'; rust?: number } = {}): void {
  const kind = style ?? (Math.max(w, h, d) > 1.15 ? 'steel' : 'case');
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.12, dust: 0.35, rust: rust ?? (kind === 'steel' ? 0.5 : 0.12) }));
  const color = vary(rand, tone ?? (kind === 'steel' ? '#5b7276' : '#7b817d'), 0.05);
  if (kind === 'steel') {
    const post = Math.max(0.05, Math.min(0.09, Math.min(w, h, d) * 0.07));
    sides(kit, w, d, (wide, front) => {
      const inner = wide - post * 1.9;
      const n = Math.max(3, Math.round(inner / 0.24));
      // Chapa dobrada em trapézio, afundada no quadro.
      const q = new Quads();
      const pitch = inner / n;
      const deep = post * 0.45;
      const line: P2[] = [];
      for (let i = 0; i < n; i++) line.push([i * pitch, 0], [i * pitch + pitch * 0.32, 0], [i * pitch + pitch * 0.45, 1], [i * pitch + pitch * 0.87, 1]);
      line.push([inner, 0]);
      const rows = h > 1.2 ? 3 : 2;
      for (let i = 0; i < line.length - 1; i++) for (let r = 0; r < rows; r++) {
        const [[xa, za], [xb, zb]] = [line[i], line[i + 1]];
        const [y0, y1] = [post * 0.9 + ((h - post * 1.8) * r) / rows, post * 0.9 + ((h - post * 1.8) * (r + 1)) / rows];
        const slope = new THREE.Vector3(-(zb - za) * deep, 0, xb - xa).normalize().toArray() as Vec3;
        const at = (x: number, z: number, y: number): Vec3 => [x - inner / 2, y, -deep * 0.35 - deep + z * deep];
        q.face([at(xa, za, y0), at(xb, zb, y0), at(xb, zb, y1), at(xa, za, y1)], slope, [[xa, y0], [xb, y0], [xb, y1], [xa, y1]], [0.75 + za * 0.25, 0.75 + zb * 0.25, 0.75 + zb * 0.25, 0.75 + za * 0.25]);
      }
      kit.add('paint', q.geometry(), color, [0, 0, 0], { keepUv: true });
      const cut = front ? 0 : post;
      for (const y of [post / 2, h - post / 2]) kit.box('paint', [wide - cut * 2, post, post], color, [0, y, -post / 2], { hide: '-z -x +x', bevel: 0.008, edge: 1.25, shade: 0.92, cuts: [2, 1, 1] });
      if (front) for (const x of [-1, 1]) kit.box('paint', [post, h, post], color, [x * (w / 2 - post / 2), h / 2, -post / 2 + 0.001], { bevel: 0.008, edge: 1.25, shade: 0.95, cuts: [1, 2, 1] });
    });
    kit.add('paint', sheet([[-w / 2 + post * 0.5, h - post * 0.35, d / 2 - post * 0.5], [w / 2 - post * 0.5, h - post * 0.35, d / 2 - post * 0.5], [w / 2 - post * 0.5, h - post * 0.35, -d / 2 + post * 0.5], [-w / 2 + post * 0.5, h - post * 0.35, -d / 2 + post * 0.5]], 3, 3), color, [0, 0, 0], { shade: 0.9 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) kit.box('steel', [post * 1.25, 0.012, post * 1.25], color, [x * (w / 2 - post * 0.62), h - 0.004, z * (d / 2 - post * 0.62)], { hide: '-y', bevel: 0.004, shade: 0.8 });
    return;
  }
  const lid = h * 0.74;
  const rim = 0.026;
  sides(kit, w, d, (wide, front, i) => {
    const ribs = [0.2, 0.42, 0.62].map((k) => k * lid * 1.1);
    const q = new Quads();
    // Frisos prensados na chapa.
    const levels: P2[] = [[rim * 0.5, -0.006], ...ribs.flatMap((y) => [[y - 0.02, -0.006], [y - 0.008, -0.0005], [y + 0.008, -0.0005], [y + 0.02, -0.006]] as P2[]), [lid - 0.006, -0.006], [lid - 0.004, -0.012], [lid + 0.004, -0.012], [lid + 0.006, -0.005], [h - rim * 0.5, -0.005]];
    for (let r = 0; r < levels.length - 1; r++) {
      const [[y0, z0], [y1, z1]] = [levels[r], levels[r + 1]];
      const n = new THREE.Vector3(0, -(z1 - z0), y1 - y0).normalize().toArray() as Vec3;
      const dark = z0 < -0.01 && z1 < -0.01 ? 0.25 : 1;
      q.face([[-wide / 2 + 0.01, y0, z0], [wide / 2 - 0.01, y0, z0], [wide / 2 - 0.01, y1, z1], [-wide / 2 + 0.01, y1, z1]], n, [[0, y0], [wide, y0], [wide, y1], [0, y1]], dark);
    }
    kit.add('steel', q.geometry(), color, [0, 0, 0], { keepUv: true, shade: 1 });
    for (const y of [rim / 2, lid - rim * 0.62, lid + rim * 0.62, h - rim / 2]) kit.box('steel', [wide, rim, 0.008], '#a4a8a4', [0, y, -0.004 + (front ? 0.0004 : 0)], { hide: '-z -x +x', bevel: 0.0025, edge: 1.15 });
    for (const x of [-1, 1]) kit.box('steel', [rim, h, 0.008], '#a4a8a4', [x * (wide / 2 - rim / 2), h / 2, -0.0032], { hide: '-z -y +y', bevel: 0.0025, edge: 1.15 });
    if (i === 0) for (const x of w > 0.6 ? [-0.26, 0.26] : [0]) latch(kit, x * w, lid, 0.002, '#b9bbb4');
    if (!front) { kit.add('steel', slab(rect(0.17, 0.1), 0.004, 0.003, { thin: true }), '#8d918d', [0, h * 0.5, -0.003]); handle(kit, 0, h * 0.53, 0.001, 0.12, 'rubber', '#2b2a28', 0.009); }
  });
  kit.box('steel', [w - 0.01, 0.01, d - 0.01], color, [0, h - 0.006, 0], { hide: '-y', bevel: 0.004, cuts: [2, 1, 2] });
  for (const x of [-1, 1]) for (const y of [0.018, h - 0.018]) for (const z of [-1, 1]) kit.add('steel', turned([[0.0001, -0.022], [0.024, -0.006], [0.024, 0.006], [0.0001, 0.022]], 6), '#b2b5b0', [x * (w / 2 - 0.018), y, z * (d / 2 - 0.018)], { keepUv: true });
}

export interface DrumOptions extends CrateOptions {
  state?: 'clean' | 'dented' | 'rusty';
  /** Faixa pintada no meio. */
  band?: Tint | false;
  /** Sem tampa, com água ou cinza dentro. */
  open?: boolean;
  /** Deitado, com o comprimento em x. */
  lying?: boolean;
}

/** Tonel de 200 litros: aros, borda, tampa funda com bujões e amassado. */
export function drum(kit: Kit, rand: Rand, { w = 0.6, h = 0.9, d = w, tone, state, band = false, open = false, lying: down = false, aging }: DrumOptions = {}): void {
  const kind = state ?? pick(rand, ['clean', 'dented', 'rusty'] as const);
  const rusty = kind === 'rusty';
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.12, dust: 0.35, rust: rusty ? 1 : kind === 'dented' ? 0.45 : 0.2 }));
  const color = vary(rand, tone ?? pick(rand, ['#5a7480', '#80594a', '#6b7159', '#8d8467']), 0.06);
  const R = Math.min(w, d) / 2;
  const finish: Finish = rusty ? 'rust' : 'paint';
  const hits = kind === 'clean' ? [] : Array.from({ length: kind === 'dented' ? 3 : 2 }, () => [span(rand, 0, 6.28), span(rand, h * 0.2, h * 0.75), span(rand, 0.35, 0.7), span(rand, 0.018, 0.04)]);
  const push = (a: number, y: number) => -hits.reduce((sum, [at, up, wide, deep]) => { const da = Math.atan2(Math.sin(a - at), Math.cos(a - at)); return sum + deep * Math.exp(-((da / wide) ** 2) - ((y - up) / (wide * 0.3)) ** 2); }, 0) * smooth(0, 0.08, y) * smooth(h, h - 0.08, y);
  const [r0, hoop] = [R - 0.014, R - 0.002];
  const third = [h * 0.34, h * 0.66];
  const profile: P2[] = [[R - 0.01, 0], [R - 0.001, 0.007], [R - 0.003, 0.02], [r0, 0.03], ...third.flatMap((y) => [[r0, y - 0.017], [hoop, y - 0.004], [hoop, y + 0.004], [r0, y + 0.017]] as P2[]), [r0, h - 0.03], [R - 0.003, h - 0.02], [R - 0.001, h - 0.007], [R - 0.01, h]];
  // Crista dos aros gasta, pé deles sujo.
  const last = profile.length - 1;
  const tint = [0.7, 1.1, 0.75, 0.95, 0.72, 1.22, 1.22, 0.8, 0.72, 1.22, 1.22, 0.8, 0.92, 0.7, 1.15, 0.9];
  const work = () => {
    kit.add(finish, turned(profile, 18, push, { shade: (_, v) => tint[Math.round(v * last)] ?? 1 }), color, [0, 0, 0], { keepUv: true, paint: band ? (at, _, c) => { const y = down ? at.x + h / 2 : at.y; if (y > third[0] && y < third[1]) c.copy(new THREE.Color(band)).multiplyScalar(0.95); } : undefined });
    const lids = down ? [0, 1] : [1];
    for (const top of lids) {
      const ring: P2[] = [[R - 0.01, h], [R - 0.018, h - 0.004], [R - 0.024, h - (open ? 0.12 : 0.022)], ...(open ? [] : [[0.0001, h - 0.018] as P2])];
      const g = turned(ring, 18);
      const lid = () => {
        kit.add(finish, g, color, [0, 0, 0], { keepUv: true, shade: 0.94 });
        if (open) kit.add('glass', slab(disc(R - 0.022, 14), 0.002, 0), '#1c1a14', [0, h - 0.12, 0], { turn: [-TURN, 0, 0], clean: true });
        else for (const [a, r, size] of [[0.6, 0.7, 0.032], [3.6, 0.68, 0.019]]) kit.add('steel', stud(size, 0.014, 7), color, [Math.cos(a) * R * r, h - 0.021, Math.sin(a) * R * r], { turn: [-TURN, 0, 0], shade: 1.3 });
      };
      if (top) lid(); else kit.group([0, h, 0], [Math.PI, 0, 0], lid);
    }
  };
  if (down) kit.group([-h / 2, R, 0], [0, 0, -TURN], work); else work();
}

/** Botijão de gás baixo com alça e pé, ou cilindro industrial alto com capacete. */
export function gasBottle(kit: Kit, rand: Rand, { w, h, tone, tall = false, aging }: CrateOptions & { tall?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.08, dust: 0.18, rust: 0.5, blotch: 0.24 }));
  const [R, H] = [(w ?? (tall ? 0.24 : 0.37)) / 2, h ?? (tall ? 1.5 : 0.5)];
  const color = vary(rand, tone ?? (tall ? pick(rand, ['#3f6350', '#7c3128', '#6b7a82']) : pick(rand, ['#3f6f8c', '#a34a2c', '#6d837c'])), 0.05);
  const body = tall ? H - 0.14 : H - 0.1;
  const dome = tall ? R * 1.05 : R * 0.72;
  const foot = tall ? 0 : 0.05;
  const curve = (k: number): P2[] => [0.35, 0.65, 0.88, 1].map((t) => [R * Math.cos((t * Math.PI) / 2) ** 0.8, body - dome + Math.sin((t * Math.PI) / 2) * dome * k] as P2);
  const profile: P2[] = tall
    ? [[R * 0.9, 0], [R, 0.02], [R, H * 0.45], [R, body - dome], ...curve(1)]
    : [[R * 0.55, foot - 0.02], [R * 0.88, foot + 0.02], [R, foot + dome * 0.55], [R, (body + foot) / 2 - 0.008], [R + 0.004, (body + foot) / 2], [R, (body + foot) / 2 + 0.008], [R, body - dome * 0.85], ...curve(1)];
  kit.add('paint', turned(profile, 16), color, [0, 0, 0], { keepUv: true });
  if (tall) {
    kit.add('paint', turned([[0.045, body - 0.03], [0.045, body + 0.09], [0.036, body + 0.125], [0.0001, body + 0.135]], 10), '#8d8a80', [0, 0, 0], { keepUv: true });
    kit.add('paint', turned([[R + 0.0012, body - dome - 0.12], [R + 0.0012, body - dome - 0.02]], 16), '#c9c3b0', [0, 0, 0], { keepUv: true });
    return;
  }
  // Pé e gola de proteção, com duas janelas para a mão.
  kit.add('paint', turned([[R * 0.78, 0], [R * 0.8, 0.002], [R * 0.76, 0.055]], 16), color, [0, 0, 0], { keepUv: true, shade: 0.8 });
  for (const s of [0, Math.PI]) {
    const at = (r: number) => (u: number, v: number): Vec3 => { const a = s - 0.95 + u * 1.9; const lift = v * 0.1 * Math.min(1, Math.sin(u * Math.PI) * 4 + 0.45); return [Math.cos(-a) * r, body - 0.018 + lift, Math.sin(-a) * r]; };
    kit.add('paint', surface(7, 1, at(R * 0.56), { both: 0.004 }), color, [0, 0, 0], { shade: 1.05 });
  }
  kit.add('steel', turned([[0.02, body - 0.01], [0.02, body + 0.03], [0.013, body + 0.035], [0.013, body + 0.055], [0.024, body + 0.058], [0.024, body + 0.074], [0.0001, body + 0.076]], 7), '#a58f55', [0, 0, 0], { keepUv: true });
  kit.tube('steel', 0.009, 0.009, 0.05, '#a58f55', [0.025, body + 0.02, 0], { turn: [0, 0, TURN], sides: 5 });
}

/** Galão: de combustível em chapa, com X prensado e três alças, ou de plástico com tampa. */
export function jerrycan(kit: Kit, rand: Rand, { w = 0.35, h = 0.47, d = 0.17, tone, plastic = false, aging }: CrateOptions & { plastic?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.25, footHeight: 0.06, dust: 0.18, rust: plastic ? 0 : 0.16 }));
  const color = vary(rand, tone ?? (plastic ? pick(rand, ['#b8b9ac', '#4c7ea0', '#c4b36a']) : pick(rand, ['#46562f', '#7f2f24', '#4d5b3a'])), 0.05);
  const body = h - 0.055;
  const finish: Finish = plastic ? 'enamel' : 'paint';
  const levels: [number, number][] = [[0, 0.86], [0.02, 0.97], [0.05, 1], [body * 0.5, 1], [body - 0.07, 1], [body - 0.025, 0.93], [body, 0.7]];
  const ring = (u: number, k: number): P2 => {
    const a = -u * Math.PI * 2;
    const c = (v: number) => Math.sign(v) * Math.abs(v) ** 0.34;
    return [(c(Math.cos(a)) * w * k) / 2, (c(Math.sin(a)) * d * k) / 2];
  };
  kit.add(finish, surface(16, levels.length - 1, (u, v) => {
    const f = Math.min(levels.length - 1.000001, v * (levels.length - 1));
    const [a, b] = [levels[Math.floor(f)], levels[Math.floor(f) + 1]];
    const t = f - Math.floor(f);
    const [x, z] = ring(u, a[1] + (b[1] - a[1]) * t);
    return [x, a[0] + (b[0] - a[0]) * t, z];
  }), color);
  const top = ring(0, 0.72);
  kit.box(finish, [top[0] * 2, 0.012, d * 0.7], color, [0, body - 0.004, 0], { hide: '-y', bevel: 0.004 });
  if (plastic) {
    kit.wire(finish, [[-w * 0.28, body - 0.01, 0], [-w * 0.26, h - 0.012, 0], [w * 0.1, h - 0.01, 0], [w * 0.14, body - 0.01, 0]], 0.015, color, { sides: 7, steps: 10, tension: 0.3 });
    kit.tube(finish, 0.028, 0.026, 0.045, '#8d3a2c', [w * 0.32, body + 0.02, 0], { sides: 10 });
    return;
  }
  for (const s of [-1, 1]) kit.group([0, 0, (s * d) / 2], s > 0 ? 0 : Math.PI, () => {
    const [x, y0, y1] = [w * 0.33, body * 0.16, body * 0.78];
    bar(kit, finish, [-x, y0], [x, y1], 0.036, 0.009, color, -0.002, { bevel: 0.007, shade: 1.12, edge: 0.72, hide: '-z -y +y' });
    bar(kit, finish, [x, y0], [-x, y1], 0.036, 0.0088, color, -0.002, { bevel: 0.007, shade: 1.12, edge: 0.72, hide: '-z -y +y' });
  });
  for (const z of [-1, 0, 1]) kit.wire(finish, [[-w * 0.36, body - 0.006, z * d * 0.27], [-w * 0.3, h - 0.012, z * d * 0.27], [w * 0.06, h - 0.012, z * d * 0.27], [w * 0.12, body - 0.004, z * d * 0.27]], 0.0085, color, { sides: 5, steps: 8, tension: 0.25, shade: 1.08 });
  kit.tube('steel', 0.026, 0.024, 0.05, color, [w * 0.33, body + 0.004, 0], { sides: 9, turn: [0, 0, -0.35], shade: 0.8 });
  kit.box('steel', [0.05, 0.012, 0.05], color, [w * 0.35, body + 0.034, 0], { turn: [0, 0, -0.35], bevel: 0.004, shade: 1.1 });
}

/** Engradado de plástico para garrafa ou, com `wood`, caixinha de feira de ripas. */
export function slatCrate(kit: Kit, rand: Rand, { w = 0.5, h = 0.3, d = 0.35, tone, wood = false, fill, aging }: CrateOptions & { wood?: boolean; fill?: Tint } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.06, dust: 0.3 }));
  const color = vary(rand, tone ?? (wood ? '#b79b70' : pick(rand, ['#8d3a30', '#3f6a86', '#c3a23f', '#4c7352'])), 0.06);
  const finish: Finish = wood ? 'wood' : 'enamel';
  const t = wood ? 0.01 : 0.014;
  const slats = wood ? 3 : 4;
  sides(kit, w, d, (wide, front) => {
    const reach = wide - (front ? 0 : t * 2);
    for (let i = 0; i < slats; i++) {
      const tall = (h / slats) * (wood ? 0.72 : i === slats - 1 ? 0.62 : 0.5);
      const y = (h * (i + 0.5)) / slats + (i === slats - 1 ? h / slats / 2 - tall / 2 - 0.001 : i === 0 ? -(h / slats) / 2 + tall / 2 + 0.001 : 0);
      kit.box(finish, [reach, tall, t], color, [0, y, -t / 2], { bevel: 0, hide: front && wood ? '' : '-x +x', shade: 1 + off(rand, wood ? 0.16 : 0.04), edge: wood ? 1.1 : 1 });
    }
    const posts = wood ? (front ? [] : [-1, 1]) : [-1, -0.33, 0.33, 1];
    for (const p of posts) kit.box(finish, [wood ? 0.035 : 0.022, h, t * 0.8], color, [p * (reach / 2 - 0.012), h / 2, wood ? -t * 1.4 : -t * 0.45], { hide: wood ? '+z -y' : '-y +y', bevel: wood ? 0.003 : 0, shade: 0.94 });
  });
  kit.box(finish, [w - t, t, d - t], color, [0, t / 2, 0], { hide: '-y', bevel: 0, shade: 0.75 });
  if (fill !== undefined) {
    // Fruta empilhada: meia bola por cima do monte, em grade torta.
    const r = 0.041;
    const [cols, rows] = [Math.floor((w - t * 2) / (r * 1.95)), Math.floor((d - t * 2) / (r * 1.85))];
    for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) {
      const [x, z] = [((i + 0.5) / cols - 0.5) * (w - t * 3) + off(rand, 0.008) + (k % 2 ? 0.012 : -0.012), ((k + 0.5) / rows - 0.5) * (d - t * 3) + off(rand, 0.008)];
      const lift = 0.05 * (1 - (x / w) ** 2 * 3) * (1 - (z / d) ** 2 * 3) + rand() * 0.014;
      kit.add('leaf', turned([[r * 0.94, -r * 0.3], [r * 0.82, r * 0.56], [0.0001, r * 0.96]], 6), vary(rand, fill, 0.16, 0.02), [x, h - 0.05 + lift, z], { keepUv: true, turn: [off(rand, 0.3), rand() * 6, off(rand, 0.3)] });
    }
    kit.add('leaf', sheet([[-w / 2 + t, 0, d / 2 - t], [w / 2 - t, 0, d / 2 - t], [w / 2 - t, 0, -d / 2 + t], [-w / 2 + t, 0, -d / 2 + t]], 2, 2), fill, [0, h - 0.05, 0], { shade: 0.28 });
  }
}

/** Caixa de papelão com fita, abas e quina batida. */
export function cardboardBox(kit: Kit, rand: Rand, { w = 0.5, h = 0.4, d = 0.4, tone = '#a98a5f', open = false, aging }: CrateOptions & { open?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.45, footHeight: 0.07, dust: 0.25, blotch: 0.14 }));
  const color = vary(rand, tone, 0.07);
  const dent = [off(rand, w / 2), h * span(rand, 0.5, 1), off(rand, d / 2)];
  // Papelão cansado: barriga nos lados e um canto afundado.
  const soft = (p: THREE.Vector3) => {
    const [bx, bz] = [Math.cos((p.x / w) * Math.PI), Math.cos((p.z / d) * Math.PI)];
    const k = Math.sin((Math.min(1, Math.max(0, p.y / h + 0.5))) * Math.PI);
    if (Math.abs(p.z) > d * 0.45) p.z -= Math.sign(p.z) * 0.012 * k * bx;
    if (Math.abs(p.x) > w * 0.45) p.x -= Math.sign(p.x) * 0.012 * k * bz;
    const far = Math.hypot(p.x - Math.sign(dent[0]) * w * 0.5, p.y - h * 0.5, p.z - Math.sign(dent[2]) * d * 0.5);
    p.y -= 0.035 * smooth(0.16, 0, far);
  };
  kit.box('cloth', [w, h, d], color, [0, h / 2, 0], { bevel: 0.006, hide: open ? '-y +y' : '-y', cuts: [3, 3, 3], bend: soft, edge: 0.88 });
  const flap = (x: number, z: number, yaw: number, wide: number, long: number, tilt: number) => kit.group([x, h - 0.003, z], yaw, () => kit.box('cloth', [wide, 0.005, long], color, [0, 0, 0], { bevel: 0.0015, shade: 1.06 + off(rand, 0.05), turn: [tilt, 0, 0], bend: (p) => { p.z += long / 2; } }));
  if (open) {
    kit.add('cloth', sheet([[-w / 2, h * 0.35, d / 2], [w / 2, h * 0.35, d / 2], [w / 2, h * 0.35, -d / 2], [-w / 2, h * 0.35, -d / 2]]), '#3a2d1d');
    sides(kit, w - 0.012, d - 0.012, (wide) => kit.add('cloth', sheet([[wide / 2, h * 0.3, 0], [-wide / 2, h * 0.3, 0], [-wide / 2, h, 0], [wide / 2, h, 0]], 1, 2, (_, v) => 0.35 + v * 0.45), color));
    flap(0, d / 2, 0, w - 0.01, d * 0.46, span(rand, 0.5, 1.1));
    flap(0, -d / 2, Math.PI, w - 0.01, d * 0.46, span(rand, 0.3, 0.9));
    flap(w / 2, 0, TURN, d - 0.01, w * 0.3, span(rand, 0.6, 1.2));
    flap(-w / 2, 0, -TURN, d - 0.01, w * 0.3, span(rand, 0.4, 1.3));
    return;
  }
  // Fita marrom no meio e descendo na frente, risco da emenda das abas.
  kit.box('enamel', [w + 0.002, 0.001, 0.05], '#9b7c4e', [0, h + 0.0004, 0], { bevel: 0, hide: '-y', cuts: [3, 1, 1], bend: (p) => { p.y += h / 2; soft(p); p.y -= h / 2; }, shade: 1.1 });
  for (const s of [-1, 1]) kit.box('enamel', [0.001, 0.09, 0.05], '#9b7c4e', [s * (w / 2 + 0.0006), h - 0.045, 0], { bevel: 0, hide: s > 0 ? '-x' : '+x', shade: 1.1 });
  const s = Math.min(w, h) * 0.09;
  const up: P2[] = [[-s * 0.25, 0], [s * 0.25, 0], [s * 0.25, s], [s * 0.65, s], [0, s * 1.8], [-s * 0.65, s], [-s * 0.25, s]];
  for (const x of [0, 1]) kit.add('cloth', slab(up, 0.0006, 0, { thin: true }), '#4b3a28', [w * 0.24 + x * s * 1.5, h * 0.52, d / 2 - 0.004]);
}

// ─── Saco, pneu e barro ──────────────────────────────────────────────────────

/** Pilha de sacos de areia, em fiadas desencontradas que enchem a caixa pedida. */
export function sandbags(kit: Kit, rand: Rand, { w = 1.6, h = 0.75, d = 0.55, tone = '#b09a70', aging }: CrateOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.14, dust: 0.4, blotch: 0.16 }));
  const rows = Math.max(1, Math.round(h / 0.15));
  const tall = h / rows;
  const deep = Math.max(1, Math.round(d / 0.36));
  for (let r = 0; r < rows; r++) for (let z = 0; z < deep; z++) {
    const n = Math.max(1, Math.round(w / 0.52));
    const half = r % 2 === 1 && n > 1;
    const count = n + (half ? 1 : 0);
    let x = -w / 2;
    for (let i = 0; i < count; i++) {
      const long = (w / n) * (half && (i === 0 || i === count - 1) ? 0.5 : 1);
      const g = pillow(long * 1.05, tall * 1.26, (d / deep) * 1.04, { around: 8, along: long < 0.35 ? 4 : 5, end: 0.2 });
      kit.add('cloth', g, vary(rand, tone, 0.14, 0.012), [x + long / 2 + off(rand, 0.01), r * tall + tall / 2 - 0.006, -d / 2 + (d / deep) * (z + 0.5) + off(rand, 0.016)], {
        keepUv: true, shift: rand(), turn: [off(rand, 0.05), off(rand, 0.07), off(rand, 0.045)],
        bend: (p) => { p.y -= tall * 0.09 * Math.cos((p.x / long) * Math.PI) * (p.y > 0 ? 1 : 0.6); },
      });
      x += long;
    }
  }
}

export interface TyreOptions {
  /** Raio do aro em relação ao pneu. */
  rim?: number;
  segs?: number;
  /** Blocos nos ombros da banda; sem eles ficam só os sulcos. */
  lugs?: boolean;
  /** Parede de dentro, até o aro. */
  core?: boolean;
  /** Pneu de carro montado: sulco no meio da banda, e o lado de dentro (y=0) simples. */
  road?: boolean;
  /** Com `road`: sem sulco e sem parede de dentro, para roda debaixo de carro. */
  plain?: boolean;
  tone?: Tint;
}

/** Pneu deitado, do chão até `t`: flanco gordo, ombro e banda com nervura no meio e blocos dos dois lados. */
export function tyre(kit: Kit, rand: Rand, R: number, t: number, { rim = 0.6, segs = 18, lugs = true, core = true, road = false, plain = false, tone = '#1f1d1b' }: TyreOptions = {}): void {
  const color = vary(rand, tone, 0.12);
  if (road) {
    const low = R * 0.978;
    const line: [number, number, number][] = plain ? [[R * 0.84, 0, 0.8], [R * 0.97, 0.09, 0.9], [R, 0.2, 1], [R, 0.82, 1.1], [R * 0.965, 0.93, 1.15], [R * 0.86, 1, 1.05], [R * (rim + 0.05), 0.93, 1], [R * rim, 0.9, 0.5]] : [[R * rim, 0.1, 0.5], [R * 0.84, 0, 0.8], [R * 0.97, 0.09, 0.9], [R, 0.2, 1], [R, 0.42, 1], [low, 0.44, 0.3], [low, 0.5, 0.3], [R, 0.52, 1], [R, 0.82, 1.1], [R * 0.965, 0.93, 1.15], [R * 0.86, 1, 1.05], [R * (rim + 0.05), 0.93, 1], [R * rim, 0.9, 0.5]];
    kit.add('rubber', turned(line.map(([r, y]) => [r, y * t] as P2), segs, undefined, { shade: (_, v) => line[Math.round(v * (line.length - 1))][2] }), color, [0, 0, 0], { keepUv: true, shift: rand() });
    return;
  }
  const deep = R * (lugs ? 0.034 : 0.022);
  // Meia seção: raio, altura (0 a 0,5 da largura) e sombra.
  const half: [number, number, number][] = [
    ...(core ? [[R * rim, 0.5, 0.35], [R * rim, 0.2, 0.45]] as [number, number, number][] : []),
    [R * (rim + 0.03), 0.07, 0.75], [R * (rim + 0.07), 0.05, 0.62], [R * 0.8, 0, 1.05], [R * 0.9, 0.02, 1.1], [R * 0.97, 0.1, 1.05],
    ...(lugs ? [[R - deep, 0.16, 0.5], [R - deep, 0.5, 0.42]] : [[R, 0.17, 1.15], [R, 0.36, 1.1], [R - deep, 0.39, 0.32], [R - deep, 0.47, 0.32], [R, 0.5, 1.1]]) as [number, number, number][],
  ];
  const all = [...half, ...half.slice(0, -1).reverse().map(([r, y, k]) => [r, 1 - y, k] as [number, number, number])];
  const last = all.length - 1;
  kit.add('rubber', turned(all.map(([r, y]) => [r, y * t] as P2), segs, undefined, { shade: (_, v) => all[Math.round(v * last)][2] }), color, [0, 0, 0], { keepUv: true, shift: rand() });
  if (!lugs) return;
  const q = new Quads();
  const at = (a: number, r: number, y: number): Vec3 => [Math.cos(a) * r, y * t, Math.sin(a) * r];
  const out = (a: number): Vec3 => [Math.cos(a), 0, Math.sin(a)];
  const pitch = (Math.PI * 2) / segs;
  for (const s of [0, 1]) for (let i = 0; i < segs; i++) {
    // Bloco em cunha, desencontrado do vizinho do outro ombro.
    const [y0, y1, side] = s ? [0.93, 0.6, 1] : [0.07, 0.4, -1];
    const a = (i + s * 0.5) * pitch;
    const [b, lean] = [a + pitch * 0.66, pitch * 0.2];
    const [o0, o1, i0, i1] = [at(a, R * 0.985, y0), at(b, R * 0.985, y0), at(a + lean, R, y1), at(b + lean, R, y1)];
    const flat: P2[] = [[0, 0], [0.06, 0], [0.06, 0.06], [0, 0.06]];
    q.face([o0, o1, i1, i0], [out(a), out(b), out(b), out(a)], flat, 1.25);
    for (const [p, r, f, g] of [[o0, i0, a, a + lean], [o1, i1, b, b + lean]] as const) q.face([p, r, at(g, R - deep, y1), at(f, R - deep, y0)], [-Math.sin(f) * (f === a ? -1 : 1), 0, Math.cos(f) * (f === a ? -1 : 1)], flat, 0.7);
    q.face([i0, i1, at(b + lean, R - deep, y1), at(a + lean, R - deep, y1)], [0, -side, 0], flat, 0.6);
  }
  kit.add('rubber', q.geometry(), color, [0, 0, 0], { keepUv: true });
  kit.add('rubber', turned([[R - deep, 0.445 * t], [R, 0.45 * t], [R, 0.55 * t], [R - deep, 0.555 * t]], segs), color, [0, 0, 0], { keepUv: true, shade: 1.15 });
}

/** Pneu solto ou pilha deles: `h` diz quantos. `lean` encosta um pneu em pé na parede de trás. */
export function tires(kit: Kit, rand: Rand, { w = 0.64, h = 0.2, tone, lean = false, aging }: CrateOptions & { lean?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.1, footHeight: 0.07, dust: 0.045, blotch: 0.25 }));
  const R = w / 2;
  const n = Math.max(1, Math.round(h / 0.2));
  const t = lean ? 0.2 : h / n;
  if (lean) { kit.group([0, R * 0.98, 0.1 + R * 0.12], [TURN - 0.16, 0, 0], () => kit.group([0, -t / 2, 0], off(rand, 1), () => tyre(kit, rand, R, t, { tone }))); return; }
  for (let i = 0; i < n; i++) kit.group([i ? off(rand, 0.025) : 0, i * t, i ? off(rand, 0.025) : 0], [i ? off(rand, 0.012) : 0, rand() * 6, 0], () => tyre(kit, rand, R, t, { tone, segs: n > 2 ? 13 : 18, core: i === n - 1 }));
}

/** Saco de juta: fechado e amarrado, ou aberto com grão, para feira. */
export function juteSack(kit: Kit, rand: Rand, { w = 0.46, h = 0.62, d = 0.36, tone = '#b39b70', open = false, fill = '#c9a75a', aging }: CrateOptions & { open?: boolean; fill?: Tint } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.1, dust: 0.25 }));
  const color = vary(rand, tone, 0.08);
  const phase = rand() * 6;
  const top = open ? h * 0.86 : h * 0.8;
  const levels: P2[] = open
    ? [[0.78, 0], [0.98, 0.025], [1.04, 0.13], [1, 0.36], [0.92, 0.62], [0.88, 0.84], [0.95, 0.88], [1.02, 0.94], [1, 1.02], [0.9, 1.03], [0.82, 0.9]]
    : [[0.76, 0], [0.98, 0.03], [1.04, 0.16], [0.98, 0.42], [0.88, 0.66], [0.68, 0.85], [0.4, 0.98], [0.16, 1.05], [0.2, 1.12], [0.34, 1.2], [0.28, 1.21], [0.08, 1.12]];
  const n = levels.length - 1;
  kit.add('cloth', surface(18, n, (u, v) => {
    const f = Math.min(n - 1e-6, v * n);
    const [a, b] = [levels[Math.floor(f)], levels[Math.floor(f) + 1]];
    const t = f - Math.floor(f);
    const [k, y] = [a[0] + (b[0] - a[0]) * t, (a[1] + (b[1] - a[1]) * t) * top];
    const turn = -u * Math.PI * 2;
    // Pregas: mais fortes perto da boca.
    const fold = 1 + (0.018 + 0.1 * smooth(0.45, 1, y / top)) * Math.sin(turn * 7 + phase) + 0.07 * (noise(Math.cos(turn) * 1.7 + phase, y * 6, Math.sin(turn) * 1.7) - 0.5);
    const lip = open ? 0.03 * smooth(0.6, 1, y / top) * Math.sin(turn * 2 + phase) : 0;
    return [(Math.cos(turn) * w * k * fold) / 2, y + lip, (Math.sin(turn) * d * k * fold) / 2];
  }, { shade: (_, v) => (open && v > 0.92 ? 0.6 : 1) }), color);
  if (open) kit.add('carved', surface(10, 3, (u, v) => { const a = -u * Math.PI * 2; const r = 1 - v; return [(Math.cos(a) * w * 0.86 * r) / 2, top * 0.93 + 0.05 * (1 - r * r), (Math.sin(a) * d * 0.86 * r) / 2]; }), fill, [0, 0, 0], { keepUv: true });
  else kit.add('cloth', turned([[w * 0.095, top * 1.03], [w * 0.115, top * 1.05], [w * 0.095, top * 1.07]], 8), '#6d5532', [0, 0, 0], { keepUv: true });
}

export type PotShape = 'urn' | 'amphora' | 'jar' | 'bowl' | 'planter';

const POTS: Record<PotShape, readonly P2[]> = {
  urn: [[0.3, 0], [0.33, 0.02], [0.42, 0.18], [0.5, 0.42], [0.49, 0.6], [0.38, 0.78], [0.27, 0.86], [0.26, 0.9], [0.34, 0.97], [0.34, 1], [0.27, 0.985], [0.2, 0.86], [0.2, 0.7]],
  amphora: [[0.14, 0], [0.17, 0.02], [0.2, 0.08], [0.36, 0.3], [0.45, 0.5], [0.4, 0.66], [0.22, 0.76], [0.15, 0.82], [0.15, 0.92], [0.22, 0.98], [0.21, 1], [0.13, 0.97], [0.1, 0.85]],
  jar: [[0.36, 0], [0.4, 0.03], [0.49, 0.3], [0.5, 0.6], [0.45, 0.82], [0.4, 0.9], [0.44, 0.97], [0.43, 1], [0.36, 0.98], [0.32, 0.88], [0.32, 0.7]],
  bowl: [[0.2, 0], [0.24, 0.05], [0.36, 0.35], [0.46, 0.75], [0.5, 0.95], [0.5, 1], [0.45, 0.98], [0.38, 0.7], [0.2, 0.4], [0.0001, 0.32]],
  planter: [[0.32, 0], [0.33, 0.01], [0.42, 0.7], [0.43, 0.76], [0.5, 0.78], [0.5, 0.99], [0.48, 1], [0.41, 0.98], [0.4, 0.86], [0.0001, 0.86]],
};

/** Vaso de barro torneado. */
export function clayPot(kit: Kit, rand: Rand, { w = 0.46, h = 0.62, shape = 'urn', tone = '#a8643f', band, aging }: CrateOptions & { shape?: PotShape; band?: Tint } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.4, footHeight: 0.09, dust: 0.45, blotch: 0.2 }));
  const color = vary(rand, tone, 0.08, 0.014);
  const wobble = rand() * 6;
  const profile = POTS[shape].map(([r, y]) => [r * w, y * h] as P2);
  const last = profile.length - 1;
  kit.add('plaster', turned(profile, 16, (a) => 0.004 * Math.sin(a * 2 + wobble), { shade: (_, v) => (v * last > last - 1.5 ? 0.35 : v * last > last - 2.5 ? 0.7 : 1) }), color, [0, 0, 0], { keepUv: true });
  if (band !== undefined) {
    const [y0, y1] = [h * 0.5, h * 0.62];
    const at = (y: number) => { const i = profile.findIndex((p, k) => k > 0 && p[1] >= y); const [a, b] = [profile[i - 1], profile[i]]; return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + 0.0015; };
    kit.add('plaster', turned([[at(y0), y0], [at((y0 + y1) / 2), (y0 + y1) / 2], [at(y1), y1]], 16, (a) => 0.004 * Math.sin(a * 2 + wobble)), band, [0, 0, 0], { keepUv: true });
  }
  if (shape === 'amphora') for (const s of [-1, 1]) kit.wire('plaster', [[s * w * 0.14, h * 0.9, 0], [s * w * 0.32, h * 0.92, 0], [s * w * 0.36, h * 0.8, 0], [s * w * 0.3, h * 0.7, 0]], w * 0.032, color, { sides: 6, steps: 8 });
}

/** Chapa ondulada solta, para cobrir pilha ou encostar na parede. */
export function looseSheet(kit: Kit, rand: Rand, { w = 0.9, h = 1.6, tone = '#7f8a86', aging }: CrateOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, rust: 0.7, dust: 0.2 }));
  kit.group([0, 0, 0.3], [-0.17, 0, off(rand, 0.05)], () => kit.add('sheet', corrugated(w, h, { rows: 4, both: true, bend: (x, y) => 0.02 * Math.sin(y * 2 + x) }), vary(rand, tone, 0.08), [0, 0, 0], { keepUv: true }));
}
