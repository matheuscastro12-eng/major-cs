// O que vai preso na parede ou no teto. Origem no meio da borda de baixo da peça, no plano da parede, com +Z saindo dela.
// Peça de teto (hangingLamp, e a luminária de túnel com mount 'ceiling') tem a origem no ponto do teto e desce.
import * as THREE from 'three';
import type { Finish, Kit, Rand, Vec3 } from '../kit.ts';
import { scroll } from './openings.ts';
import { aged, bar, corrugated, disc, noise, off, pick, Quads, rect, sheet, slab, smooth, span, stud, surface, sweep, turned, vary } from './shapes.ts';
import type { Aging, P2, Tint } from './shapes.ts';

const TURN = Math.PI / 2;
const IRON = '#35302c';

export interface WallOptions {
  w?: number;
  h?: number;
  d?: number;
  tone?: Tint;
  aging?: Aging;
}

/** Face retangular com um furo redondo: da borda do círculo à borda do retângulo. */
function holedFace(half: P2, r: number, z: number, steps = 16): THREE.BufferGeometry {
  const [hx, hy] = half;
  const angles = [...Array.from({ length: steps }, (_, i) => (i / steps) * Math.PI * 2), ...[[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => (Math.atan2(y * hy, x * hx) + Math.PI * 2) % (Math.PI * 2))].sort((a, b) => a - b);
  const q = new Quads();
  angles.forEach((a, i) => {
    const b = angles[(i + 1) % angles.length];
    const rim = (t: number): P2 => { const k = Math.min(hx / Math.max(1e-6, Math.abs(Math.cos(t))), hy / Math.max(1e-6, Math.abs(Math.sin(t)))); return [Math.cos(t) * k, Math.sin(t) * k]; };
    const ring = (t: number): P2 => [Math.cos(t) * r, Math.sin(t) * r];
    const points = [ring(a), rim(a), rim(b), ring(b)];
    if (Math.abs(b - a) > 1e-4) q.face(points.map(([x, y]) => [x, y, z] as Vec3), [0, 0, 1], points);
  });
  return q.geometry();
}

/** Pás e miolo de ventilador, de frente para +Z. */
function fan(kit: Kit, rand: Rand, r: number, z: number, blades: number, color: Tint): void {
  const spin = rand() * 6;
  const q = new Quads();
  for (let i = 0; i < blades; i++) {
    const a = spin + (i / blades) * Math.PI * 2;
    const wide = (Math.PI * 1.25) / blades;
    const p = (t: number, k: number, lift: number): Vec3 => [Math.cos(t) * r * k, Math.sin(t) * r * k, z + lift];
    q.face([p(a, 0.2, 0.012), p(a - 0.08, 0.93, 0.02), p(a + wide, 0.93, -0.012), p(a + wide * 0.8, 0.2, -0.008)], new THREE.Vector3(-Math.sin(a) * -0.35, Math.cos(a) * -0.35, 0.9).normalize().toArray() as Vec3, [[0, 0.2], [0, 0.9], [0.1, 0.9], [0.1, 0.2]], [0.7, 1.1, 0.8, 0.6]);
  }
  kit.add('steel', q.geometry(), color);
  kit.add('steel', stud(r * 0.24, 0.03, 8), color, [0, 0, z + 0.004], { shade: 0.9 });
}

/** Escorrido na parede: riscos finos e irregulares, na cor da parede encardida. */
function streaks(kit: Kit, rand: Rand, x: P2, y: number, long: number, color: Tint): void {
  const q = new Quads();
  for (let i = 0; i < 5; i++) {
    const at = span(rand, x[0], x[1]);
    const [wide, l] = [span(rand, 0.008, 0.028), long * span(rand, 0.35, 1)];
    q.face([[at - wide, y, 0.0025], [at + wide, y, 0.0025], [at + wide * 0.35 + off(rand, 0.01), y - l, 0.0025], [at - wide * 0.3, y - l, 0.0025]], [0, 0, 1], [[at, y], [at + wide * 2, y], [at + wide * 2, y - l], [at, y - l]], [0.55, 0.62, 1, 1]);
  }
  kit.add('plaster', q.geometry(), color, [0, 0, 0], { keepUv: true, clean: true });
}

export interface AirConditionerOptions extends WallOptions {
  /** Quanto o cano desce pela parede; 0 = entra logo atrás. */
  pipe?: number;
  /** Cor da parede: com ela, a água escorre embaixo do aparelho. */
  wall?: Tint;
  /** Versão leve, para andar de cima: mesma silhueta, sem parafuso, aleta nem segundo cano. */
  lite?: boolean;
}

/** Condensadora de ar-condicionado em mão-francesa, com hélice, grade, cano isolado e escorrido. */
export function airConditioner(kit: Kit, rand: Rand, { w = 0.84, h = 0.58, d = 0.3, tone = '#c4c0b2', pipe = 1.1, wall, lite = false, aging }: AirConditionerOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.1, dust: 0.5, rust: 0.25, blotch: 0.14 }));
  const color = vary(rand, tone, 0.05);
  const [back, front] = [0.07, 0.07 + d];
  const y = 0.035;
  const top = y + h;
  // Frente: furo da hélice à esquerda, tampa de serviço à direita.
  const r = Math.min(h * 0.43, w * 0.3);
  const cx = -w / 2 + r + 0.045;
  const side = cx + r + 0.035;
  if (lite) {
    kit.box('enamel', [w, h, d], color, [0, y + h / 2, back + d / 2], { hide: '+z', bevel: 0 });
    kit.add('enamel', holedFace([side - cx, h / 2], r, 0, 9), color, [cx, y + h / 2, front]);
    for (const [a, b] of [[-w / 2, cx - (side - cx)], [side, w / 2]]) kit.add('enamel', sheet([[a, y, front], [b, y, front], [b, top, front], [a, top, front]]), color);
    kit.group([cx, y + h / 2, front], 0, () => {
      kit.add('enamel', turned([[r, 0], [r, 0.07], [0.0001, 0.07]], 9, undefined, { flip: true, shade: (_, v) => (v < 0.1 ? 0.75 : 0.14) }), color, [0, 0, 0], { turn: [-TURN, 0, 0], keepUv: true, clean: true });
      fan(kit, rand, r * 0.92, -0.045, 3, '#6e6b63');
      const wires = new Quads();
      for (const k of [0.5, 0.97]) for (let i = 0; i < 9; i++) {
        const p = (t: number, e: number): Vec3 => [Math.cos((t / 9) * Math.PI * 2) * (r * k + e), Math.sin((t / 9) * Math.PI * 2) * (r * k + e), 0.012];
        wires.face([p(i, -0.005), p(i, 0.005), p(i + 1, 0.005), p(i + 1, -0.005)], [0, 0, 1], [[0, 0], [0.01, 0], [0.01, 0.1], [0, 0.1]]);
      }
      kit.add('steel', wires.geometry(), '#d0cdbf', [0, 0, 0], { keepUv: true });
    });
    for (const s of [-1, 1]) {
      kit.box('rust', [0.035, 0.34, 0.012], '#5d564b', [s * w * 0.32, y - 0.15, 0.006], { hide: '-z +y', bevel: 0 });
      kit.box('rust', [0.035, 0.022, front - 0.02], '#5d564b', [s * w * 0.32, y - 0.013, front / 2 - 0.01], { bevel: 0, hide: '-z +y' });
    }
    const out = w / 2 + 0.07;
    kit.wire('cloth', pipe > 0 ? [[w / 2 - 0.01, y + 0.1, back + 0.1], [out - 0.02, y + 0.1, back + 0.09], [out, y - 0.06, 0.028], [out + 0.004, y - pipe * 0.5, 0.024], [out, y - pipe, 0.028]] : [[w / 2 - 0.01, y + 0.1, back + 0.1], [out - 0.02, y + 0.1, back + 0.09], [out - 0.03, y + 0.07, -0.02]], 0.02, '#d6d2c4', { sides: 3, steps: 6 });
    if (wall !== undefined) streaks(kit, rand, [-w * 0.35, w * 0.4], y - 0.04, 0.95, new THREE.Color(wall).multiplyScalar(0.8));
    return;
  }
  kit.box('enamel', [w, h, d], color, [0, y + h / 2, back + d / 2], { hide: '+z', bevel: 0.012, cuts: [2, 2, 1] });
  kit.add('enamel', holedFace([side - cx, h / 2], r, 0, 14), color, [cx, y + h / 2, front]);
  kit.add('enamel', sheet([[-w / 2, y, front], [cx - (side - cx), y, front], [cx - (side - cx), top, front], [-w / 2, top, front]]), color);
  kit.add('enamel', slab(rect(w / 2 - side - 0.012, h - 0.05), 0.006, 0.004), color, [(side + w / 2) / 2, y + h / 2, front], { shade: 1.04 });
  kit.add('enamel', sheet([[side - 0.004, y, front - 0.002], [w / 2, y, front - 0.002], [w / 2, top, front - 0.002], [side - 0.004, top, front - 0.002]]), color, [0, 0, 0], { shade: 0.8 });
  for (const py of [y + 0.05, top - 0.05]) kit.add('steel', stud(0.006, 0.004, 5), '#77736a', [w / 2 - 0.022, py, front + 0.006]);
  // Poço da hélice, pás e grade de arame em anéis.
  kit.group([cx, y + h / 2, front], 0, () => {
    kit.add('enamel', turned([[r, 0], [r, 0.07]], 14, undefined, { flip: true, shade: (_, v) => 0.7 - v * 0.45 }), color, [0, 0, 0], { turn: [-TURN, 0, 0], keepUv: true });
    kit.add('cloth', slab(disc(r, 14), 0.001, 0, { thin: true }), '#14130f', [0, 0, -0.07], { clean: true });
    fan(kit, rand, r * 0.92, -0.045, 3, '#6e6b63');
    const wires = new Quads();
    const thick = 0.0032;
    for (const k of [0.24, 0.5, 0.76, 0.98]) for (let i = 0; i < 14; i++) {
      const [a, b] = [i, i + 1].map((s) => (s / 14) * Math.PI * 2);
      const p = (t: number, e: number, z: number): Vec3 => [Math.cos(t) * (r * k + e), Math.sin(t) * (r * k + e), z];
      wires.face([p(a, -thick, 0.012), p(a, thick, 0.012), p(b, thick, 0.012), p(b, -thick, 0.012)], [0, 0, 1], [[0, 0], [0.01, 0], [0.01, 0.1], [0, 0.1]]);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const n: P2 = [-Math.sin(a) * thick, Math.cos(a) * thick];
      const [p0, p1] = [0.1, 1.03].map((k) => [Math.cos(a) * r * k, Math.sin(a) * r * k] as P2);
      wires.face([[p0[0] - n[0], p0[1] - n[1], 0.0145], [p0[0] + n[0], p0[1] + n[1], 0.0145], [p1[0] + n[0], p1[1] + n[1], 0.0145], [p1[0] - n[0], p1[1] - n[1], 0.0145]], [0, 0, 1], [[0, 0], [0.01, 0], [0.01, 0.2], [0, 0.2]]);
    }
    kit.add('steel', wires.geometry(), '#d0cdbf', [0, 0, 0], { keepUv: true });
    kit.add('steel', stud(r * 0.13, 0.008, 8), '#d0cdbf', [0, 0, 0.012]);
  });
  // Aletas de respiro na lateral que aparece.
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) kit.add('cloth', sheet([[0, 0, 0], [d * 0.62, 0, 0], [d * 0.62, 0.011, 0], [0, 0.011, 0]]), '#1b1a16', [s * (w / 2 + 0.0008), y + h * 0.3 + i * h * 0.1, back + d * (s > 0 ? 0.81 : 0.19)], { turn: [0, s * TURN, 0], clean: true });
  // Mão-francesa.
  for (const s of [-1, 1]) {
    const x = s * w * 0.32;
    kit.box('rust', [0.035, 0.34, 0.005], '#5d564b', [x, y - 0.15, 0.003], { hide: '-z', bevel: 0.0015 });
    kit.box('rust', [0.035, 0.022, front - 0.02], '#5d564b', [x, y - 0.013, front / 2 - 0.01], { bevel: 0.003, hide: '-z' });
    kit.wire('rust', [[x, y - 0.28, 0.006], [x, y - 0.024, front - 0.07]], 0.009, '#5d564b', { sides: 4, steps: 1 });
    for (const py of [y - 0.05, y - 0.27]) kit.add('steel', stud(0.008, 0.006, 5), '#8a8478', [x, py, 0.0055]);
  }
  // Canos isolados saindo da lateral.
  const px = w / 2;
  for (const [i, c] of (['#d6d2c4', '#26241f'] as const).entries()) {
    const z = 0.028 + i * 0.03;
    const out = px + 0.07 + i * 0.025;
    const base: Vec3[] = [[px - 0.01, y + 0.1 + i * 0.05, back + 0.1], [out - 0.02, y + 0.1 + i * 0.05, back + 0.09], [out, y + 0.05, z + 0.03], [out, y - 0.06, z]];
    kit.wire(i ? 'rubber' : 'cloth', pipe > 0 ? [...base, [out + 0.004, y - pipe * 0.5, z - 0.004], [out, y - pipe, z], ...(i ? [] : [[out, y - pipe - 0.03, -0.02] as Vec3])] : [...base.slice(0, 2), [out - 0.01, y + 0.08, z], [out - 0.03, y + 0.07, -0.02]], i ? 0.011 : 0.017, c, { sides: 5, steps: pipe > 0 ? 11 : 7 });
  }
  if (pipe > 0.5) kit.box('steel', [0.1, 0.02, 0.05], '#8d887b', [px + 0.083, y - pipe * 0.55, 0.026], { hide: '-z', bevel: 0.004 });
  if (wall !== undefined) streaks(kit, rand, [-w * 0.35, w * 0.4], y - 0.04, 0.95, new THREE.Color(wall).multiplyScalar(0.8));
}

// ─── Luz ─────────────────────────────────────────────────────────────────────

export interface LampOptions extends WallOptions {
  lit?: boolean;
  /** Cor da luz e força a um metro. */
  light?: Tint;
  power?: number;
}

export interface WallLampOptions extends LampOptions {
  /** Lanterna de ferro, tartaruga com grade ou refletor de prato em cano curvo. */
  style?: 'lantern' | 'bulkhead' | 'gooseneck';
}

/** Lanterna de ferro com seis vidros, pendurada em [x, y, z] pelo topo. Mede 0,36 m de altura. */
function lantern(kit: Kit, [x, y, z]: Vec3, tone: Tint, lit: boolean, light: Tint, power: number): void {
  const n = 6;
  const [r0, r1, low, high] = [0.062, 0.095, -0.31, -0.11];
  const spot = (i: number, r: number, py: number): Vec3 => [Math.cos((i / n) * Math.PI * 2) * r, py, Math.sin((i / n) * Math.PI * 2) * r];
  kit.group([x, y, z], 0.26, () => {
    const panes = new Quads();
    for (let i = 0; i < n; i++) {
      const m = ((i + 0.5) / n) * Math.PI * 2;
      panes.face([spot(i, r0, low), spot(i + 1, r0, low), spot(i + 1, r1, high), spot(i, r1, high)], new THREE.Vector3(Math.cos(m), -0.16, Math.sin(m)).normalize().toArray() as Vec3, [[0, low], [0.06, low], [0.09, high], [0, high]], lit ? [0.75, 0.75, 0.5, 0.5] : 1);
    }
    kit.add(lit ? 'glow' : 'glass', panes.geometry(), lit ? light : '#4a4536', [0, 0, 0], { clean: true });
    for (let i = 0; i < n; i++) kit.wire('rust', [spot(i, r0 + 0.002, low - 0.004), spot(i, r1 + 0.003, high)], 0.0055, tone, { sides: 4, steps: 1 });
    kit.add('rust', turned([[0.0001, low - 0.075], [0.014, low - 0.055], [0.01, low - 0.04], [r0 * 0.8, low - 0.018], [r0 + 0.012, low - 0.012], [r0 + 0.012, low + 0.004]], n), tone, [0, 0, 0], { keepUv: true });
    kit.add('rust', turned([[r1 + 0.004, high - 0.006], [r1 + 0.024, high], [r1 + 0.02, high + 0.012], [0.045, high + 0.055], [0.036, high + 0.075], [0.008, high + 0.095], [0.008, high + 0.105]], n), tone, [0, 0, 0], { keepUv: true });
    kit.add('steel', new THREE.TorusGeometry(0.012, 0.0032, 3, 7), tone, [0, -0.004, 0]);
  });
  if (lit) kit.lamp([x, y + (low + high) / 2, z], light, power);
}

/** Luminária de parede. */
export function wallLamp(kit: Kit, rand: Rand, { style, tone = IRON, lit = false, light = '#ffb768', power = 1.6, aging }: WallLampOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.4, rust: 0.2 }));
  const kind = style ?? 'lantern';
  if (kind === 'lantern') {
    // Espelho, braço com voluta e a lanterna na ponta.
    const plate: P2[] = [[0, 0.16], [0.032, 0.2], [0.032, 0.43], [0, 0.48], [-0.032, 0.43], [-0.032, 0.2]];
    kit.add('rust', slab(plate, 0.008, 0.004), tone, [0, 0, 0]);
    for (const y of [0.22, 0.41]) kit.add('steel', stud(0.008, 0.005, 5), tone, [0, y, 0.008], { shade: 1.5 });
    kit.wire('rust', [[0, 0.3, 0.004], [0, 0.36, 0.05], [0, 0.445, 0.12], [0, 0.44, 0.19], [0, 0.405, 0.205], [0, 0.4, 0.18]], 0.0075, tone, { sides: 5, steps: 12 });
    kit.group([0, 0, 0], [0, -TURN, 0], () => scroll(kit, [0.062, 0.29, 0], 0.17, tone, -1, 0.005));
    lantern(kit, [0, 0.4, 0.19], tone, lit, light, power);
    return;
  }
  if (kind === 'bulkhead') {
    // Tartaruga: corpo fundido oval, vidro e grade de proteção.
    const [w, h] = [0.17, 0.25];
    const oval = (k: number, z: number) => (u: number): Vec3 => { const a = u * Math.PI * 2; return [(Math.cos(a) * w * k) / 2, h / 2 + (Math.sin(a) * h * k) / 2, z]; };
    const dome = (rings: readonly P2[]) => surface(14, rings.length - 1, (u, v) => {
      const f = Math.min(rings.length - 1.000001, v * (rings.length - 1));
      const [a, b] = [rings[Math.floor(f)], rings[Math.floor(f) + 1]];
      const t = f - Math.floor(f);
      return oval(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)(u);
    });
    kit.add('paint', dome([[1.08, 0], [1.06, 0.03], [0.96, 0.042], [0.86, 0.042]]), vary(rand, tone === IRON ? '#7c8078' : tone, 0.06));
    kit.add(lit ? 'glow' : 'glass', dome([[0.88, 0.04], [0.8, 0.075], [0.45, 0.098], [0.001, 0.105]]), lit ? light : '#8f9287', [0, 0, 0], { clean: lit, shade: lit ? 0.8 : 1 });
    const hoop = (points: Vec3[]) => kit.wire('steel', points, 0.0042, '#8a8d86', { sides: 4, steps: 8 });
    for (const x of [-0.045, 0.045]) hoop([[x, h * 0.05, 0.038], [x, h * 0.16, 0.092], [x, h * 0.5, 0.114], [x, h * 0.84, 0.092], [x, h * 0.95, 0.038]]);
    hoop([[-w * 0.5, h / 2, 0.036], [-w * 0.36, h / 2, 0.092], [0, h / 2, 0.115], [w * 0.36, h / 2, 0.092], [w * 0.5, h / 2, 0.036]]);
    kit.tube('steel', 0.011, 0.011, 0.5, '#85877f', [0, h + 0.26, 0.018], { sides: 6, open: true });
    if (lit) kit.lamp([0, h / 2, 0.16], light, power, [0, -0.3, 1], -0.2);
    return;
  }
  // Prato esmaltado em cano curvo.
  const color = vary(rand, tone === IRON ? '#5b6f6a' : tone, 0.06);
  kit.add('steel', slab(disc(0.05, 9), 0.01, 0.004), color, [0, 0.42, 0], { shade: 0.9 });
  kit.wire('steel', [[0, 0.42, 0], [0, 0.45, 0.12], [0, 0.53, 0.24], [0, 0.52, 0.38], [0, 0.42, 0.44], [0, 0.3, 0.45]], 0.0115, color, { sides: 6, steps: 14 });
  const profile: P2[] = [[0.158, 0.098], [0.15, 0.12], [0.06, 0.225], [0.03, 0.25], [0.024, 0.3]];
  kit.add('enamel', turned(profile, 16), color, [0, 0, 0.45], { keepUv: true });
  kit.add('enamel', turned(profile.map(([r, y]) => [r - 0.003, y] as P2), 16, undefined, { flip: true }), '#d9d5c6', [0, 0, 0.45], { keepUv: true });
  kit.add(lit ? 'glow' : 'glass', turned([[0.0001, 0.092], [0.024, 0.1], [0.034, 0.125], [0.028, 0.155], [0.014, 0.185]], 8), lit ? light : '#c9c4b0', [0, 0, 0.45], { keepUv: true, clean: true });
  if (lit) kit.lamp([0, 0.08, 0.45], light, power, [0, -1, 0], 0.25);
}

/** Luminária de túnel: calha com vidro e grade de arame. `w` é o comprimento. */
export function tunnelLamp(kit: Kit, rand: Rand, { w = 0.66, tone = '#83877f', lit = true, light = '#ffd9a0', power = 2.2, mount = 'wall', aging }: LampOptions & { mount?: 'wall' | 'ceiling' } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.3, rust: 0.35 }));
  const color = vary(rand, tone, 0.06);
  const h = 0.13;
  // No teto a peça vira de barriga para baixo; na parede fica com o eixo em h/2.
  kit.group(mount === 'ceiling' ? [0, 0, 0] : [0, h / 2, 0], mount === 'ceiling' ? [TURN, 0, 0] : 0, () => {
    kit.box('paint', [w, h, 0.05], color, [0, 0, 0.025], { hide: '-z', bevel: 0.008, edge: 1.2, cuts: [2, 1, 1] });
    for (const s of [-1, 1]) kit.box('paint', [0.04, h * 0.86, 0.075], color, [s * (w / 2 - 0.045), 0, 0.075], { hide: '-z', bevel: 0.012, edge: 1.2, shade: 0.95 });
    const long = w - 0.13;
    kit.add(lit ? 'glow' : 'glass', surface(1, 7, (u, v) => { const a = (v - 0.5) * Math.PI; return [(u - 0.5) * long, Math.sin(a) * h * 0.33, 0.05 + Math.cos(a) * 0.045]; }, { flip: false }), lit ? light : '#a7a99c', [0, 0, 0], { clean: lit, shade: lit ? 0.85 : 1 });
    const n = Math.max(3, Math.round(long / 0.11));
    for (let i = 0; i <= n; i++) {
      const x = -long / 2 + (long * i) / n;
      kit.wire('steel', [[x, -h * 0.46, 0.05], [x, -h * 0.4, 0.09], [x, 0, 0.116], [x, h * 0.4, 0.09], [x, h * 0.46, 0.05]], 0.0036, '#8f928a', { sides: 3, steps: 6 });
    }
    for (const y of [-h * 0.24, h * 0.24]) kit.wire('steel', [[-long / 2, y, 0.105], [long / 2, y, 0.105]], 0.0036, '#8f928a', { sides: 3, steps: 1 });
    if (lit) kit.lamp([0, 0, 0.14], light, power, [0, 0, 1], -0.3);
    // Eletroduto que alimenta a peça.
    kit.wire('steel', [[-w / 2 + 0.01, 0, 0.022], [-w / 2 - 0.16, 0, 0.022]], 0.011, color, { sides: 5, steps: 1, shade: 0.85 });
  });
}

export interface HangingLampOptions extends LampOptions {
  /** Comprimento do fio, do teto ao soquete. */
  drop?: number;
  style?: 'bulb' | 'shade' | 'lantern';
}

/** Lâmpada pendurada no fio: nua, com prato esmaltado ou lanterna. Origem no teto; a peça desce. */
export function hangingLamp(kit: Kit, rand: Rand, { drop = 0.7, style = 'bulb', tone, lit = true, light = '#ffc27a', power = 1.8, aging }: HangingLampOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.35 }));
  const [sx, sz] = [off(rand, 0.02), off(rand, 0.02)];
  kit.add('rubber', turned([[0.008, -0.034], [0.03, -0.022], [0.036, -0.002], [0.001, 0.001]], 8), '#3a3632', [0, 0, 0], { keepUv: true });
  kit.wire('rubber', [[0, -0.02, 0], [sx * 0.5, -drop * 0.5, sz * 0.5], [sx, -drop, sz]], 0.0042, '#26231f', { sides: 4, steps: 4 });
  kit.group([sx, -drop, sz], [off(rand, 0.05), 0, off(rand, 0.05)], () => {
    if (style === 'lantern') { lantern(kit, [0, 0, 0], tone ?? IRON, lit, light, power); return; }
    kit.add('rubber', turned([[0.017, -0.07], [0.02, -0.055], [0.02, -0.02], [0.008, 0.004]], 8), '#2c2824', [0, 0, 0], { keepUv: true });
    kit.add(lit ? 'glow' : 'glass', turned([[0.0001, -0.168], [0.02, -0.162], [0.031, -0.138], [0.028, -0.112], [0.014, -0.082], [0.013, -0.068]], 9), lit ? light : '#8f8a78', [0, 0, 0], { keepUv: true, clean: true });
    if (style === 'shade') {
      const color = vary(rand, tone ?? '#5f7a72', 0.06);
      const profile: P2[] = [[0.17, -0.12], [0.165, -0.105], [0.1, -0.05], [0.04, -0.025], [0.022, 0.006]];
      kit.add('enamel', turned(profile, 16), color, [0, 0, 0], { keepUv: true });
      kit.add('enamel', turned(profile.map(([r, y]) => [r - 0.003, y - 0.001] as P2), 16, undefined, { flip: true }), '#d6d1c0', [0, 0, 0], { keepUv: true });
    }
    if (lit) kit.lamp([0, -0.2, 0], light, power);
  });
}

// ─── Instalação ──────────────────────────────────────────────────────────────

/** Cano por vários pontos com cotovelo arredondado: cada quina vira uma curva curta de raio `bend`. */
export function piping(kit: Kit, finish: Finish, points: readonly Vec3[], r: number, color: Tint, { bend = 0.05, sides = 7 }: { bend?: number; sides?: number } = {}): void {
  const v = points.map((p) => new THREE.Vector3(...p));
  const line: THREE.Vector3[] = [v[0]];
  for (let i = 1; i < v.length - 1; i++) {
    const [a, b] = [v[i - 1].clone().sub(v[i]).normalize(), v[i + 1].clone().sub(v[i]).normalize()];
    const [p, q] = [v[i].clone().addScaledVector(a, bend), v[i].clone().addScaledVector(b, bend)];
    for (const t of [0, 0.33, 0.67, 1]) line.push(p.clone().multiplyScalar((1 - t) ** 2).addScaledVector(v[i], 2 * t * (1 - t)).addScaledVector(q, t * t));
  }
  line.push(v[v.length - 1]);
  const q = new Quads();
  // Anel levado de ponta a ponta sem torcer.
  let side = new THREE.Vector3(0, 0, 1);
  const rings = line.map((p, i) => {
    const way = (line[i + 1] ?? p).clone().sub(line[i - 1] ?? p).normalize();
    if (Math.abs(side.dot(way)) > 0.95) side = Math.abs(way.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    side = side.clone().addScaledVector(way, -side.dot(way)).normalize();
    const other = way.clone().cross(side);
    return Array.from({ length: sides }, (_, k) => { const a = (k / sides) * Math.PI * 2; return side.clone().multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a)); });
  });
  let along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const long = line[i].distanceTo(line[i + 1]);
    for (let k = 0; k < sides; k++) {
      const m = (k + 1) % sides;
      const at = (j: number, s: number) => line[j].clone().addScaledVector(rings[j][s], r).toArray() as Vec3;
      const [u0, u1] = [(k / sides) * r * 6.28, ((k + 1) / sides) * r * 6.28];
      q.face([at(i, k), at(i, m), at(i + 1, m), at(i + 1, k)], [rings[i][k], rings[i][m], rings[i + 1][m], rings[i + 1][k]].map((n) => n.toArray() as Vec3), [[u0, along], [u1, along], [u1, along + long], [u0, along + long]]);
    }
    along += long;
  }
  kit.add(finish, q.geometry(), color, [0, 0, 0], { keepUv: true });
}

/** Braçadeira de cano em x, y, sobre a parede. */
function clamp(kit: Kit, x: number, y: number, z: number, r: number, color: Tint, flat = false): void {
  kit.group([x, y, 0], [0, 0, flat ? TURN : 0], () => {
    kit.box('steel', [r * 2 + 0.05, 0.026, 0.004], color, [0, 0, 0.002], { hide: '-z', bevel: 0.0015 });
    kit.add('steel', surface(6, 1, (u, v) => { const a = (1 - u) * Math.PI; return [Math.cos(a) * (r + 0.004), (v - 0.5) * 0.026, z + Math.sin(a) * (r + 0.004)]; }), color, [0, 0, 0], { shade: 1.1 });
    for (const s of [-1, 1]) kit.add('steel', stud(0.007, 0.005, 5), color, [s * (r + 0.015), 0, 0.004], { shade: 1.3 });
  });
}

export interface MeterBoxOptions extends WallOptions {
  /** Relógios de luz ao lado do quadro. */
  meters?: number;
  /** Eletroduto para cima e para baixo, em metros. */
  conduit?: readonly [number, number];
}

/** Quadro de luz com porta, relógios, aviso e eletrodutos. */
export function meterBox(kit: Kit, rand: Rand, { w = 0.42, h = 0.6, d = 0.17, tone = '#8a8f86', meters = 1, conduit = [1.3, 0.5], aging }: MeterBoxOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.2, footHeight: 0.08, dust: 0.45, rust: 0.45 }));
  const color = vary(rand, tone, 0.06);
  kit.box('paint', [w, h, d], color, [0, h / 2, d / 2], { hide: '-z', bevel: 0.008, edge: 1.2, cuts: [1, 2, 1] });
  // Aba de chuva, porta saltada, dobradiças e fecho.
  kit.box('paint', [w + 0.03, 0.012, d + 0.03], color, [0, h + 0.003, d / 2 + 0.014], { hide: '-z', bevel: 0.004, turn: [0.08, 0, 0], shade: 0.95 });
  kit.add('paint', slab(rect(w - 0.05, h - 0.07), 0.01, 0.005, { edge: 1.25 }), color, [0, h / 2 - 0.008, d], { shade: 1.05, turn: [0, off(rand, 0.02), 0] });
  for (const y of [0.24, 0.76]) kit.tube('steel', 0.007, 0.007, 0.06, color, [-w / 2 + 0.022, h * y, d + 0.009], { sides: 5, open: true, shade: 0.8 });
  kit.add('steel', slab(disc(0.022, 8), 0.012, 0.004), '#6e6b62', [w / 2 - 0.06, h * 0.5, d + 0.01]);
  kit.add('steel', slab(rect(0.03, 0.006), 0.004, 0, { thin: true }), '#2a2824', [w / 2 - 0.06, h * 0.5, d + 0.022], { turn: [0, 0, 0.6] });
  // Triângulo de perigo com raio, sem texto.
  const s = Math.min(0.075, w * 0.18);
  const sign = (points: P2[], c: Tint, z: number) => kit.add('paint', slab(points, 0.0008, 0, { thin: true }), c, [-w * 0.06, h * 0.62, d + 0.0102 + z]);
  sign([[-s, -s * 0.7], [s, -s * 0.7], [0, s]], '#1f1c18', 0);
  sign([[-s * 0.78, -s * 0.56], [s * 0.78, -s * 0.56], [0, s * 0.76]], '#c79f2b', 0.0006);
  sign([[0.02 * s, s * 0.42], [-s * 0.26, -s * 0.08], [-s * 0.02, -s * 0.06], [-s * 0.12, -s * 0.46], [s * 0.26, s * 0.06], [s * 0.04, s * 0.04]], '#1f1c18', 0.0012);
  for (let i = 0; i < meters; i++) {
    // Relógio: caixa de baquelite com vidro redondo.
    const x = w / 2 + 0.13 + i * 0.2;
    const y = h * 0.62;
    kit.box('enamel', [0.16, 0.23, 0.07], '#3a3733', [x, y, 0.035], { hide: '-z', bevel: 0.012 });
    kit.add('glass', surface(9, 2, (u, v) => { const a = u * Math.PI * 2; const r = 0.066 * (1 - v); return [Math.cos(a) * r, Math.sin(a) * r, 0.03 * Math.sqrt(Math.max(0, 1 - (r / 0.066) ** 2)) + 0.012]; }), '#4c5250', [x, y + 0.025, 0.066], { clean: true });
    kit.add('steel', turned([[0.074, 0], [0.074, 0.012], [0.064, 0.016]], 10), '#8b877b', [x, y + 0.025, 0.066], { turn: [TURN, 0, 0], keepUv: true });
    kit.add('steel', slab(rect(0.07, 0.016), 0.001, 0, { thin: true }), '#d2cdbb', [x, y - 0.075, 0.0705]);
    piping(kit, 'steel', [[x, y - 0.11, 0.024], [x, y - 0.19, 0.024], [w / 2 - 0.004, y - 0.19, 0.024]], 0.011, '#7d7b72', { bend: 0.03, sides: 5 });
  }
  const [up, down] = conduit;
  const x = -w * 0.24;
  if (up > 0) { piping(kit, 'steel', [[x, h, 0.05], [x, h + 0.09, 0.05], [x, h + 0.14, 0.02], [x, h + up, 0.02]], 0.0135, '#7f7d74', { bend: 0.03, sides: 6 }); for (let y = h + 0.35; y < h + up; y += 0.7) clamp(kit, x, y, 0.02, 0.0135, '#77756c'); }
  if (up > 0) { piping(kit, 'rubber', [[x + 0.06, h, 0.05], [x + 0.065, h + 0.12, 0.02], [x + 0.055, h + up * 0.6, 0.014], [x + 0.03, h + up, 0.014]], 0.006, '#1f1d1a', { bend: 0.03, sides: 4 }); }
  if (down > 0) piping(kit, 'steel', [[x + 0.04, 0, 0.06], [x + 0.04, -0.07, 0.06], [x + 0.04, -0.11, 0.025], [x + 0.04, -down, 0.025]], 0.0165, '#7f7d74', { bend: 0.03, sides: 6 });
}

export interface PipesOptions extends WallOptions {
  /** Comprimento do trecho, em pé (padrão) ou deitado (`lying`). */
  length?: number;
  n?: number;
  r?: number;
  lying?: boolean;
  /** Ponta de cima: entra na parede ou segue reta. */
  end?: 'wall' | 'open';
  /** Registro de roda em um dos canos. */
  valve?: boolean;
}

/** Canos na parede com braçadeiras, luvas, curvas e registro. */
export function pipes(kit: Kit, rand: Rand, { length = 2.6, n = 2, r = 0.032, lying = false, tone, end = 'wall', valve = true, aging }: PipesOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.25, dust: 0.4, rust: 0.6 }));
  const tones = tone !== undefined ? [tone] : ['#7f7c72', '#6e5a47', '#8a8f88'];
  kit.group(lying ? [-length / 2, r + 0.03, 0] : [0, 0, 0], [0, 0, lying ? -TURN : 0], () => {
    for (let i = 0; i < n; i++) {
      const R = r * (i ? span(rand, 0.55, 0.9) : 1);
      const x = (lying ? -1 : 1) * (i - (n - 1) / 2) * r * 3.4;
      const color = vary(rand, tones[i % tones.length], 0.1);
      const z = r + 0.022;
      const top = length - (end === 'wall' ? i * r * 3.4 + 0.02 : 0);
      piping(kit, i % 2 ? 'rust' : 'paint', end === 'wall' ? [[x, 0, z], [x, top - R * 2, z], [x, top - R * 2, -0.03]] : [[x, 0, z], [x, length / 2, z], [x, length, z]], R, color, { bend: end === 'wall' ? R * 2.2 : 0.01, sides: 8 });
      for (let y = span(rand, 0.3, 0.5); y < top - 0.2; y += span(rand, 0.85, 1.1)) clamp(kit, x, y, z, R, '#7d7a70');
      // Luva de emenda.
      const joint = top * span(rand, 0.45, 0.65);
      kit.add('steel', turned([[R + 0.001, joint - 0.05], [R + 0.008, joint - 0.045], [R + 0.008, joint + 0.045], [R + 0.001, joint + 0.05]], 8), color, [x, 0, z], { keepUv: true, shade: 0.85 });
      if (end === 'wall') kit.add('steel', slab(disc(R * 1.9, 9), 0.008, 0.003), color, [x, top - R * 2, 0], { shade: 0.8 });
      if (valve && i === 0) {
        const y = Math.min(1.15, top * 0.42);
        kit.tube('paint', R * 1.45, R * 1.45, R * 3, color, [x, y, z], { sides: 8, shade: 0.8 });
        kit.tube('steel', R * 0.4, R * 0.4, 0.07, '#8b877c', [x, y, z + R + 0.03], { sides: 6, turn: [TURN, 0, 0] });
        kit.add('paint', new THREE.TorusGeometry(R * 1.9, 0.0075, 4, 12), '#93402f', [x, y, z + R + 0.066], {});
        for (const a of [0, 1.047, 2.094]) kit.box('paint', [R * 3.7, 0.009, 0.006], '#93402f', [x, y, z + R + 0.066], { turn: [0, 0, a], bevel: 0 });
      }
    }
  });
}

/** Antena parabólica com braço, captador e suporte. `yaw` e `pitch` apontam o prato. */
export function satelliteDish(kit: Kit, rand: Rand, { w = 0.82, tone = '#c9c6ba', yaw = 0.5, pitch = 0.62, aging }: WallOptions & { yaw?: number; pitch?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.4, rust: 0.4, blotch: 0.18 }));
  const color = vary(rand, tone, 0.05);
  const R = w / 2;
  const [y, z] = [R * 0.95, R * 0.62 + 0.12];
  kit.add('rust', slab(rect(0.12, 0.16), 0.008, 0.003), '#6f6a5f', [0, y, 0]);
  for (const s of [-1, 1]) for (const p of [-1, 1]) kit.add('steel', stud(0.009, 0.007, 5), '#8d887c', [s * 0.042, y + p * 0.058, 0.008]);
  piping(kit, 'steel', [[0, y, 0], [0, y, z * 0.6], [0, y + 0.13, z * 0.6]], 0.02, '#77736a', { bend: 0.04, sides: 7 });
  kit.group([0, y + 0.1, z * 0.6 + 0.02], [-pitch, yaw, 0], () => {
    const deep = (r: number) => 0.055 + 0.17 * R * (r / R) ** 2;
    const face = (u: number, v: number): Vec3 => { const a = u * Math.PI * 2; const r = R * v; return [Math.cos(a) * r, Math.sin(a) * r * 1.06, deep(r)]; };
    kit.add('enamel', surface(20, 4, (u, v) => face(u, 1 - v)), color);
    kit.add('enamel', surface(20, 3, (u, v) => { const [px, py, pz] = face(u, v); return [px, py, pz - 0.006]; }), color, [0, 0, 0], { shade: 0.75 });
    kit.add('enamel', surface(20, 1, (u, v) => { const [px, py, pz] = face(u, 1.012 - v * 0.012); return [px, py, pz - (1 - v) * 0.012 + 0.002]; }), color, [0, 0, 0], { shade: 1.1 });
    kit.box('steel', [0.1, 0.16, 0.05], '#77736a', [0, 0, 0.02], { bevel: 0.006 });
    // Braço do captador saindo de baixo do prato.
    const tip: Vec3 = [0, -R * 0.42, R * 1.05 + 0.06];
    piping(kit, 'steel', [[0, -0.06, 0.02], [0, -R * 1.08, 0.05], [0, -R * 1.02, deep(R) + 0.05], tip], 0.0095, '#7d796f', { bend: 0.04, sides: 5 });
    kit.group(tip, [-1.0, 0, 0], () => { kit.tube('enamel', 0.022, 0.03, 0.085, '#b9b5a8', [0, 0.02, 0], { sides: 9 }); kit.tube('enamel', 0.016, 0.016, 0.05, '#4a4741', [0, -0.045, 0], { sides: 7 }); });
  });
  kit.wire('rubber', [[0.012, y + 0.08, z * 0.55], [0.05, y - 0.06, z * 0.3], [0.06, y - 0.12, 0.02], [0.065, y - R * 0.7, 0.012], [0.05, 0, 0.012]], 0.005, '#1f1d1a', { sides: 4, steps: 10 });
}

/** Exaustor de parede: quadro, aletas de gravidade ou hélice com grade, aba de chuva opcional. */
export function exhaustFan(kit: Kit, rand: Rand, { w = 0.6, h = w, tone = '#858a84', style = 'fan', aging }: WallOptions & { style?: 'fan' | 'louver' } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.15, footHeight: 0.06, dust: 0.45, rust: 0.45 }));
  const color = vary(rand, tone, 0.06);
  const deep = 0.12;
  const ring: P2[] = [[-w / 2, 0], [-w / 2, h], [w / 2, h], [w / 2, 0]];
  kit.add('paint', sweep([[-0.05, 0.02], [-0.05, deep - 0.012], [-0.04, deep], [-0.006, deep], [0, deep - 0.006], [0, 0]], ring, { closed: true, shades: [0.35, 0.8, 1.2, 1.15, 1, 0.8] }), color, [0, 0, 0], { keepUv: true });
  kit.add('cloth', sheet([[-w / 2 + 0.04, 0.04, 0.02], [w / 2 - 0.04, 0.04, 0.02], [w / 2 - 0.04, h - 0.04, 0.02], [-w / 2 + 0.04, h - 0.04, 0.02]]), '#12110e', [0, 0, 0], { clean: true });
  for (const x of [-1, 1]) for (const y of [0.026, h - 0.026]) kit.add('steel', stud(0.009, 0.006, 5), color, [x * (w / 2 - 0.026), y, deep], { shade: 1.4 });
  if (style === 'louver') {
    const n = Math.max(4, Math.round((h - 0.1) / 0.08));
    for (let i = 0; i < n; i++) {
      const y = 0.055 + ((h - 0.1) * (i + 0.5)) / n;
      kit.box('paint', [w - 0.104, (h - 0.1) / n + 0.012, 0.0035], color, [0, y, deep - 0.05], { bevel: 0.001, hide: '-x +x', turn: [-0.42 - rand() * 0.35 * (rand() < 0.3 ? 1 : 0.2), 0, off(rand, 0.008)], shade: 1 + off(rand, 0.12) });
    }
    return;
  }
  const r = Math.min(w, h) / 2 - 0.055;
  kit.group([0, h / 2, 0], 0, () => {
    kit.add('paint', holedFace([w / 2 - 0.045, h / 2 - 0.045], r, 0.07, 16), color, [0, 0, 0], { shade: 0.85 });
    kit.add('paint', turned([[r, 0], [r, 0.05]], 16, undefined, { flip: true, shade: (_, v) => 0.3 + v * 0.5 }), color, [0, 0, 0.02], { turn: [TURN, 0, 0], keepUv: true });
    fan(kit, rand, r * 0.94, 0.04, 5, '#75736a');
    for (const k of [0.4, 0.75, 1.02]) kit.add('steel', new THREE.TorusGeometry(r * k, 0.0032, 3, 16), '#8f8c80', [0, 0, 0.084]);
    for (let i = 0; i < 4; i++) kit.box('steel', [r * 2.06, 0.007, 0.004], '#8f8c80', [0, 0, 0.088], { turn: [0, 0, (i * Math.PI) / 4 + 0.2], bevel: 0, hide: '-z -x +x' });
  });
}

export interface SignOptions extends WallOptions {
  shape?: 'rect' | 'round' | 'arrow' | 'triangle';
  pattern?: 'plain' | 'border' | 'stripes' | 'lines' | 'hazard';
  mark?: Tint;
  /** Placa pendurada de lado em braço de ferro, vista da rua. */
  blade?: boolean;
}

/** Placa esmaltada sem marca: borda, faixas, linhas de texto cegas ou alerta. */
export function sign(kit: Kit, rand: Rand, { w = 0.7, h = 0.45, tone = '#c9c1ab', mark = '#7a3a2c', shape = 'rect', pattern = 'border', blade = false, aging }: SignOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.1, footHeight: 0.05, dust: 0.25, rust: 0.55, blotch: 0.16 }));
  const color = vary(rand, tone, 0.05);
  const [cx, cy] = [w / 2, h / 2];
  const cut = Math.min(w, h) * 0.08;
  const outline: Record<NonNullable<SignOptions['shape']>, P2[]> = {
    rect: [[-cx + cut, -cy], [cx - cut, -cy], [cx, -cy + cut], [cx, cy - cut], [cx - cut, cy], [-cx + cut, cy], [-cx, cy - cut], [-cx, -cy + cut]],
    round: disc(1, 20).map(([x, y]) => [x * cx, y * cy] as P2),
    arrow: [[-cx, -cy * 0.8], [cx * 0.55, -cy * 0.8], [cx, 0], [cx * 0.55, cy * 0.8], [-cx, cy * 0.8], [-cx * 0.86, 0]],
    triangle: [[-cx, -cy], [cx, -cy], [0, cy]],
  };
  const points = outline[shape];
  const shrink = (k: number): P2[] => (shape === 'round' ? points.map(([x, y]) => [x * (1 - k / cx), y * (1 - k / cy)] as P2) : points.map(([x, y]) => [x - Math.sign(x) * Math.min(Math.abs(x), k), (shape === 'triangle' ? -cy * 0.33 + (y + cy * 0.33) * (1 - (k * 3) / h) : y - Math.sign(y) * Math.min(Math.abs(y), k))] as P2));
  const face = () => {
    kit.add('enamel', slab(points, 0.006, 0.004, { edge: 0.75 }), color);
    const flat = (p: P2[], c: Tint, z: number, shade = 1) => kit.add('enamel', slab(p, 0.0006, 0, { thin: true }), c, [0, 0, z], { shade });
    if (pattern !== 'plain' && pattern !== 'stripes') { flat(shrink(Math.min(w, h) * 0.06), mark, 0.0068); flat(shrink(Math.min(w, h) * 0.1), color, 0.0082); }
    if (pattern === 'lines') for (const [y, long, tall] of [[0.2, 0.62, 0.13], [-0.02, 0.5, 0.07], [-0.18, 0.56, 0.07]]) flat([[-w * long * 0.5, h * (y - tall / 2)], [w * long * 0.5, h * (y - tall / 2)], [w * long * 0.5, h * (y + tall / 2)], [-w * long * 0.5, h * (y + tall / 2)]], mark, 0.0096, 1 + off(rand, 0.1));
    if (pattern === 'stripes') for (const y of [-0.22, 0.22]) flat([[-cx * 0.97, h * (y - 0.09)], [cx * 0.97, h * (y - 0.09)], [cx * 0.97, h * (y + 0.09)], [-cx * 0.97, h * (y + 0.09)]], mark, 0.0072);
    if (pattern === 'hazard') {
      const s = Math.min(w, h) * 0.3;
      flat([[-s * 0.09, -s * 0.15], [s * 0.09, -s * 0.15], [s * 0.15, s * 0.75], [-s * 0.15, s * 0.75]], mark, 0.0096);
      flat(disc(s * 0.12, 8).map(([x, y]) => [x, y - s * 0.42] as P2), mark, 0.0096);
    }
    const holes: P2[] = shape === 'triangle' ? [[0, cy * 0.72], [-cx * 0.8, -cy * 0.88], [cx * 0.8, -cy * 0.88]] : [[-cx * 0.9, cy * (shape === 'round' ? 0 : 0.84)], [cx * (shape === 'arrow' ? 0.4 : 0.9), cy * (shape === 'round' ? 0 : 0.84 * (shape === 'arrow' ? 0.7 : 1))]];
    for (const [x, y] of holes) { const [r, run] = [span(rand, 0.009, 0.014), span(rand, 0.02, 0.05)];
      flat(([[-r, 0], [-r * 0.7, -r * 1.1], [-r * 0.25, -r - run], [r * 0.1, -r - run * 0.8], [r * 0.5, -r * 1.3], [r, -r * 0.1], [r * 0.5, r * 0.75], [-r * 0.5, r * 0.8]] as P2[]).map(([a, b]) => [a + x, b + y] as P2), '#5b341d', 0.0105);
       kit.add('steel', stud(0.008, 0.006, 5), '#7c756a', [x, y, 0.0115]); }
  };
  if (!blade) { kit.group([0, cy, 0.004], [0, 0, off(rand, 0.02)], face); return; }
  // Braço de ferro com voluta e a placa balançando de lado.
  const arm = w + 0.12;
  kit.add('rust', slab(rect(0.06, 0.24), 0.008, 0.003), IRON, [0, h + 0.06, 0]);
  kit.wire('rust', [[0, h + 0.12, 0], [0, h + 0.12, arm]], 0.009, IRON, { sides: 5, steps: 1 });
  kit.wire('rust', [[0, h - 0.03, 0.005], [0, h + 0.02, arm * 0.14], [0, h + 0.115, arm * 0.4]], 0.007, IRON, { sides: 4, steps: 5 });
  kit.group([0, cy, arm / 2 + 0.04], [0, -TURN, off(rand, 0.03)], () => { face(); kit.group([0, 0, 0], Math.PI, face); });
  const [hang, up] = shape === 'round' ? [cx * 0.5, cy + cy * 0.84] : shape === 'triangle' ? [0, h - 0.02] : [cx * 0.8, h - 0.02];
  for (const s of [-1, 1]) kit.wire('rust', [[0, up, arm / 2 + 0.04 + s * hang], [0, h + 0.12, arm / 2 + 0.04 + s * hang]], 0.004, IRON, { sides: 4, steps: 1 });
}

// ─── Sombra e pano ───────────────────────────────────────────────────────────

export interface AwningOptions extends WallOptions {
  /** Cores das listras, em rodízio. */
  tones?: readonly Tint[];
  /** Queda da parede até a ponta. */
  drop?: number;
  /** Altura da saia da frente. */
  valance?: number;
}

/** Toldo de lona listrada com armação de ferro, barriga no pano e saia recortada. */
export function awning(kit: Kit, rand: Rand, { w = 2.2, d = 1.15, drop = 0.5, valance = 0.2, tones = ['#a8493a', '#d3c8ac'], aging }: AwningOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.42, blotch: 0.16 }));
  const top = valance + drop;
  const n = Math.max(3, Math.round(w / 0.17));
  const wave = rand() * 6;
  const cloth = (x: number, v: number): Vec3 => {
    const rib = Math.abs(Math.sin(((x / w + 0.5) * Math.PI * Math.max(2, Math.round(w / 1.1)))));
    const sag = Math.sin(v * Math.PI) * (0.03 + 0.055 * rib) + 0.01 * Math.sin(x * 9 + v * 5 + wave);
    return [x, top - drop * v - sag, 0.02 + d * v];
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [-w / 2 + (w * i) / n, -w / 2 + (w * (i + 1)) / n];
    const color = vary(rand, tones[i % tones.length], 0.05, 0.004);
    kit.add('cloth', surface(1, 5, (u, v) => cloth(a + (b - a) * u, 1 - v), { both: 0.003 }), color);
    // Saia: cada listra termina em meia-lua.
    const flap: P2[] = [[a, valance], [a, valance * 0.42], [a + (b - a) * 0.2, valance * 0.14], [(a + b) / 2, 0.004 + rand() * 0.012], [b - (b - a) * 0.2, valance * 0.14], [b, valance * 0.42], [b, valance]];
    const q = new Quads();
    const sway = (x: number, y: number): Vec3 => [x, y - 0.012, d + 0.022 + 0.022 * Math.sin(x * 11 + wave) * (1 - y / valance)];
    for (let k = 1; k < flap.length - 1; k++) for (const s of [1, -1]) q.face([flap[0], flap[k], flap[k + 1]].map(([x, y]) => { const p = sway(x, y); return [p[0], p[1], p[2] + (s < 0 ? -0.003 : 0)] as Vec3; }), [0, 0, s], [flap[0], flap[k], flap[k + 1]], s > 0 ? 1.03 : 0.75);
    kit.add('cloth', q.geometry(), color, [0, 0, 0], { keepUv: true });
  }
  const iron = '#6b665c';
  kit.wire('steel', [[-w / 2 - 0.01, valance - 0.006, d + 0.012], [w / 2 + 0.01, valance - 0.006, d + 0.012]], 0.014, iron, { sides: 6, steps: 2 });
  kit.wire('steel', [[-w / 2, top - 0.02, 0.018], [w / 2, top - 0.02, 0.018]], 0.014, iron, { sides: 5, steps: 2 });
  const arms = Math.max(2, Math.round(w / 1.4) + 1);
  for (let i = 0; i < arms; i++) {
    const x = -w / 2 + 0.03 + ((w - 0.06) * i) / (arms - 1);
    kit.wire('steel', [[x, top - 0.03, 0.02], [x, valance - 0.004, d + 0.01]], 0.0105, iron, { sides: 5, steps: 1 });
    kit.wire('steel', [[x, valance - 0.32, 0.015], [x, valance + 0.02, d * 0.72]], 0.009, iron, { sides: 5, steps: 1, shade: 0.9 });
    kit.add('steel', slab(rect(0.05, 0.09), 0.006, 0.002, { thin: true }), iron, [x, valance - 0.32, 0]);
  }
}

/** Toldo de chapa ondulada sobre mão-francesa de madeira. */
export function sheetAwning(kit: Kit, rand: Rand, { w = 2, d = 0.95, drop = 0.28, tone = '#7d8783', aging }: AwningOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.3, rust: 0.85 }));
  const h = drop + 0.42;
  const slope = Math.atan2(drop, d);
  const long = Math.hypot(drop, d);
  const panels = Math.max(1, Math.round(w / 0.85));
  for (let i = 0; i < panels; i++) {
    const wide = w / panels + 0.05;
    const x = -w / 2 + (w / panels) * (i + 0.5);
    const lift = 0.006 * (i % 2);
    const curl = off(rand, 0.03);
    kit.group([x, h - drop + lift, d + 0.05 + off(rand, 0.03)], [-(TURN - slope), 0, off(rand, 0.015)], () => kit.add('sheet', corrugated(wide, long + 0.05, { pitch: 0.1, amp: 0.012, rows: 2, both: true, bend: (px, y) => curl * smooth(0.3, 0, y) * (px / wide) - 0.012 * Math.sin((y / long) * Math.PI) }), vary(rand, tone, 0.12), [0, 0, 0], { keepUv: true }));
  }
  const wood = '#8d7a5f';
  const arms = Math.max(2, Math.round(w / 1.3) + 1);
  for (let i = 0; i < arms; i++) {
    const x = -w / 2 + 0.08 + ((w - 0.16) * i) / (arms - 1);
    kit.box('wood', [0.055, h, 0.05], wood, [x, h / 2 - 0.04, 0.025], { hide: '-z', bevel: 0.006, shade: 1 + off(rand, 0.12) });
    kit.box('wood', [0.05, 0.06, long], wood, [x, h - drop / 2 - 0.052, d / 2 + 0.02], { bevel: 0.005, turn: [slope, 0, 0], shade: 0.95 });
    const b = Math.hypot(d * 0.68, 0.38);
    kit.box('wood', [0.045, b, 0.045], wood, [x, 0.2 + 0.04, d * 0.36], { bevel: 0.005, turn: [Math.atan2(d * 0.68, 0.38), 0, 0], shade: 0.9 });
  }
  for (const k of [0.12, 0.88]) kit.box('wood', [w - 0.02, 0.045, 0.05], wood, [0, h - drop * k - 0.022, d * k + 0.02], { bevel: 0.005, turn: [slope, 0, 0], shade: 0.9 });
}

/** Pontas de viga saindo da parede, como em casa de barro. `w` é a largura coberta. */
export function wallBeams(kit: Kit, rand: Rand, { w = 2.4, d = 0.38, n, r = 0.07, square = false, tone = '#8a6f52', aging }: WallOptions & { n?: number; r?: number; square?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.45, blotch: 0.22 }));
  const count = n ?? Math.max(2, Math.round(w / 0.6));
  for (let i = 0; i < count; i++) {
    const x = count === 1 ? 0 : -w / 2 + r + ((w - r * 2) * i) / (count - 1);
    const long = d * span(rand, 0.82, 1.08);
    const R = r * span(rand, 0.86, 1.08);
    const color = vary(rand, tone, 0.14, 0.008);
    const tilt: Vec3 = [off(rand, 0.03) + 0.02, off(rand, 0.03), 0];
    kit.group([x, r + off(rand, 0.01), 0], tilt, () => {
      if (square) { kit.box('wood', [R * 1.8, R * 2, long + 0.03], color, [0, 0, long / 2 - 0.015], { bevel: 0.012, hide: '-z', edge: 1.15 }); return; }
      const lump = rand() * 6;
      kit.group([0, 0, 0], [TURN, 0, 0], () => {
        kit.add('wood', turned([[R * 1.05, -0.03], [R, long * 0.5], [R * 0.97, long - 0.012], [R * 0.86, long]], 9, (a, y) => 0.007 * Math.sin(a * 3 + y * 5 + lump)), color, [0, 0, 0], { grain: 1 });
        // Topo serrado: claro, com racha.
        kit.add('wood', slab(disc(R * 0.87, 9), 0.001, 0, { thin: true }), '#b79a72', [0, long - 0.0005, 0], { turn: [-TURN, 0, 0], shade: 0.8 });
        kit.add('cloth', slab([[-R * 0.05, -R * 0.7], [R * 0.07, -R * 0.1], [R * 0.02, R * 0.5]], 0.0006, 0, { thin: true }), '#231a11', [0, long + 0.0008, 0], { turn: [-TURN, rand() * 6, 0] });
      });
    });
  }
}

export interface HangingClothOptions extends WallOptions {
  /** Tapete com desenho, pano listrado ou tecido liso com dobras. */
  style?: 'rug' | 'stripes' | 'plain';
  tones?: readonly Tint[];
  /** Vara de madeira em cima. */
  rod?: boolean;
}

/** Desenho de tapete recortado sem sobrepor: moldura, barra em dentes e losangos um dentro do outro. */
function kilim(w: number, h: number, put: (c: number, points: readonly P2[]) => void): void {
  const box = (by: number): P2[] => [[-w / 2 + by, by], [w / 2 - by, by], [w / 2 - by, h - by], [-w / 2 + by, h - by]];
  const [a, b, c] = [w * 0.035, w * 0.105, w * 0.13].map(box);
  const frame = (o: P2[], i: P2[], tone: number) => { for (let k = 0; k < 4; k++) put(tone, [o[k], o[(k + 1) % 4], i[(k + 1) % 4], i[k]]); };
  frame(box(0), a, 2);
  frame(b, c, 2);
  // Barra: dentes que se encaixam, com um quadrado em cada canto.
  const wide = b[0][0] - a[0][0];
  for (let k = 0; k < 4; k++) {
    const [p, r] = [a[k], a[(k + 1) % 4]];
    const long = Math.hypot(r[0] - p[0], r[1] - p[1]);
    const [ux, uy] = [(r[0] - p[0]) / long, (r[1] - p[1]) / long];
    const spot = (s: number, t: number): P2 => [p[0] + ux * s - uy * t, p[1] + uy * s + ux * t];
    put(0, [spot(0, 0), spot(wide, 0), spot(wide, wide), spot(0, wide)]);
    const n = Math.max(3, Math.round((long - wide * 2) / (wide * 1.05)));
    const pitch = (long - wide * 2) / n;
    for (let i = 0; i < n; i++) {
      const s = wide + pitch * i;
      put(1, [spot(s, 0), spot(s + pitch, 0), spot(s + pitch / 2, wide)]);
      put(i % 2 ? 3 : 0, [spot(s, 0), spot(s + pitch / 2, wide), spot(s, wide)]);
      put(i % 2 ? 0 : 3, [spot(s + pitch, 0), spot(s + pitch, wide), spot(s + pitch / 2, wide)]);
    }
  }
  const [x0, y0, x1, y1] = [c[0][0], c[0][1], c[2][0], c[2][1]];
  const n = Math.max(1, Math.round((y1 - y0) / ((x1 - x0) * 0.72)));
  const [rx, ry] = [(x1 - x0) / 2, (y1 - y0) / n / 2];
  const rings: [number, number][] = [[1, 1], [0.86, 2], [0.7, 3], [0.52, 0], [0.34, 1], [0.17, 2]];
  for (let m = 0; m < n; m++) {
    const cy = y0 + ry * (2 * m + 1);
    const tip = (k: number): P2[] => [[-rx * k, cy], [0, cy - ry * k], [rx * k, cy], [0, cy + ry * k]];
    rings.forEach(([k, tone], i) => { if (i < rings.length - 1) frame(tip(k), tip(rings[i + 1][0]), tone); else put(tone, tip(k)); });
    // Cantos entre um losango e outro, com um triângulo dentro.
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const outer: P2[] = [[sx * rx, cy + sy * ry], [sx * rx, cy], [0, cy + sy * ry]];
      const mid: P2 = [outer.reduce((s, p) => s + p[0], 0) / 3, outer.reduce((s, p) => s + p[1], 0) / 3];
      const inner = outer.map(([x, y]) => [mid[0] + (x - mid[0]) * 0.5, mid[1] + (y - mid[1]) * 0.5] as P2);
      for (let k = 0; k < 3; k++) put(0, [outer[k], outer[(k + 1) % 3], inner[(k + 1) % 3], inner[k]]);
      put(3, inner);
    }
  }
}

/** Tapete ou pano pendurado na parede. */
export function hangingCloth(kit: Kit, rand: Rand, { w = 1.1, h = 1.7, style = 'rug', tones, rod = true, aging }: HangingClothOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.15, footHeight: 0.1, dust: 0.2, blotch: 0.14 }));
  const palette = tones ?? pick(rand, [['#8f3b2c', '#d1b98a', '#2f3f55', '#b98436'], ['#2f5a63', '#d8c79d', '#8c4632', '#c79a4b'], ['#6f2d2b', '#c9a86b', '#3c4a3a', '#d9cdb0']] as const);
  const wave = rand() * 6;
  const folds = style === 'plain' ? 0.03 : style === 'stripes' ? 0.018 : 0.003;
  const out = rod ? 0.035 : 0.012;
  const at = (x: number, y: number): Vec3 => {
    const loose = smooth(h, h * 0.55, y);
    const k = (x / w + 0.5) * Math.PI * 2;
    return [x * (1 - 0.02 * loose), y + 0.012 * Math.sin(k * 0.5 + wave) * loose, out + folds * (0.35 + loose) * (1 + Math.sin(k * (style === 'plain' ? 4 : 2.5) + wave + y * 0.9)) + 0.006 * loose];
  };
  const normal = ([x, y]: P2): Vec3 => { const e = 0.004; const [l, r] = [at(x - e, y), at(x + e, y)]; return new THREE.Vector3(-(r[2] - l[2]) / (2 * e), 0, 1).normalize().toArray() as Vec3; };
  const cloth = palette.map(() => new Quads());
  const put = (c: number, points: readonly P2[]) => cloth[c % palette.length].face(points.map(([x, y]) => at(x, y)), points.map(normal), points, points.map(([x, y]) => 0.9 + 0.2 * noise(x * 3 + wave, y * 7)));
  if (style === 'rug') kilim(w, h, put);
  else {
    const [cols, rows] = style === 'stripes' ? [15, 5] : [18, 6];
    const motif = (i: number, j: number): number => (style === 'plain' ? (j === rows - 1 || j === 0 ? 1 : 0) : [2, 0, 1, 3, 0][i % 5]);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) put(motif(i, j), ([[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const).map(([a, b]) => [(a / cols - 0.5) * w, (b / rows) * h] as P2));
  }
  cloth.forEach((q, c) => kit.add('cloth', q.geometry(), palette[c], [0, 0, 0], { keepUv: true }));
  if (style === 'rug') {
    const fringe = new Quads();
    const n = Math.round(w / 0.035);
    for (let i = 0; i < n; i++) { const x = (-0.5 + (i + 0.5) / n) * w; const p = at(x, 0.003); fringe.face([[p[0] - 0.012, p[1], p[2]], [p[0] + 0.012, p[1], p[2]], [p[0] + off(rand, 0.012), p[1] - 0.075 - rand() * 0.02, p[2] + off(rand, 0.004)]], [0, 0, 1], [[0, 0], [0.02, 0], [0.01, 0.08]], [1, 1, 0.8]); }
    kit.add('cloth', fringe.geometry(), palette[1], [0, 0, 0], { keepUv: true });
  }
  if (rod) {
    kit.wire('wood', [[-w / 2 - 0.09, h + 0.004, 0.034], [w / 2 + 0.09, h + 0.004, 0.034]], 0.015, '#7b5d3f', { sides: 6, steps: 1 });
    for (const s of [-1, 1]) { kit.add('wood', turned([[0.0001, -0.024], [0.022, -0.008], [0.022, 0.01], [0.0001, 0.026]], 7), '#7b5d3f', [s * (w / 2 + 0.1), h + 0.004, 0.034], { turn: [0, 0, TURN] }); kit.box('rust', [0.014, 0.03, 0.05], IRON, [s * (w / 2 + 0.03), h - 0.008, 0.022], { bevel: 0.002, hide: '-z' }); }
  }
}

/** Varandinha de ferro: laje de pedra com mísulas e guarda-corpo com barras, voluta e bolas. */
export function balcony(kit: Kit, rand: Rand, { w = 1.7, d = 0.5, h = 1.25, tone = '#c4ad88', iron = IRON, ornate = true, lite = false, aging }: WallOptions & { iron?: Tint; ornate?: boolean; lite?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.2, dust: 0.45, rust: 0.2 }));
  const stone = vary(rand, tone, 0.05);
  const base = 0.24;
  // Laje com friso e mísulas embaixo.
  kit.box('carved', [w + 0.1, 0.075, d + 0.05], stone, [0, base - 0.0375, (d + 0.05) / 2], lite ? { hide: '-z', bevel: 0, cuts: [2, 1, 1] } : { hide: '-z', bevel: 0.012, cuts: [3, 1, 1], edge: 1.1 });
  kit.box('carved', [w, 0.05, d], stone, [0, base - 0.1, d / 2], lite ? { hide: '-z +y', bevel: 0, shade: 0.92 } : { hide: '-z +y', bevel: 0.014, cuts: [2, 1, 1], shade: 0.92 });
  const profile: P2[] = [[0, -0.115], [d * 0.18, -0.1], [d * 0.3, -0.03], [d * 0.55, 0.0], [d * 0.8, 0.045], [d * 0.86, 0.115], [0, 0.115]];
  for (const x of w > 2.2 ? [-0.4, 0, 0.4] : [-0.36, 0.36]) kit.add('carved', slab(profile, 0.12, lite ? 0 : 0.008, { back: true }), stone, [x * w + 0.06, 0.0, 0], { turn: [0, -TURN, 0], shade: 0.95 });
  const rail = (y: number, thick: number, tall: number) => kit.add('rust', sweep(lite ? [[thick / 2, -tall / 2], [-thick / 2, -tall / 2], [-thick / 2, tall / 2], [thick / 2, tall / 2]] : [[-thick / 2, -tall / 2], [-thick / 2, tall / 2], [thick / 2, tall / 2], [thick / 2, -tall / 2], [-thick / 2, -tall / 2]], [[-w / 2, 0], [-w / 2, -d], [w / 2, -d], [w / 2, 0]]), iron, [0, y, 0], { turn: [-TURN, 0, 0], keepUv: true });
  const top = h;
  rail(top - 0.012, 0.042, 0.018);
  rail(top - 0.17, 0.018, 0.012);
  rail(base + 0.07, 0.026, 0.014);
  const post = (x: number, z: number) => { kit.box('rust', [0.024, top - base, 0.024], iron, [x, (top + base) / 2, z], { bevel: lite ? 0 : 0.004, hide: lite ? '-y +y' : '-y' }); kit.add('steel', turned(lite ? [[0.014, 0], [0.026, 0.026], [0.0001, 0.055]] : [[0.012, 0], [0.024, 0.02], [0.024, 0.036], [0.0001, 0.055]], lite ? 5 : 7), iron, [x, top, z], { keepUv: true, shade: 1.3 }); };
  post(-w / 2, d); post(w / 2, d);
  const line: Vec3[] = [];
  const step = lite ? 0.16 : 0.115;
  const front = Math.round(w / step);
  for (let i = 1; i < front; i++) line.push([-w / 2 + (w * i) / front, 0, d]);
  const side = Math.max(2, Math.round(d / step));
  for (let i = 1; i < side; i++) for (const s of [-1, 1]) line.push([(s * w) / 2, 0, (d * i) / side]);
  line.forEach(([x, , z], i) => {
    const tall = top - 0.17 - base - 0.07;
    kit.tube('rust', lite ? 0.0095 : 0.0068, lite ? 0.0095 : 0.0068, tall, iron, [x, base + 0.07 + tall / 2, z], { sides: lite ? 3 : 4, open: true, turn: [0, 0.78, 0], shade: 1 + off(rand, 0.1) });
    if (!lite && i % 2 === 0) kit.add('rust', turned([[0.006, -0.022], [0.017, 0], [0.006, 0.022]], 5), iron, [x, base + 0.07 + tall * 0.5, z], { keepUv: true, shade: 1.15 });
  });
  if (ornate) {
    const n = Math.max(3, Math.round(w / (lite ? 0.3 : 0.2)));
    for (let i = 0; i < n; i++) kit.add('rust', lite ? new THREE.RingGeometry(0.05, 0.064, 7) : new THREE.TorusGeometry(0.055, 0.0048, 3, 10), iron, [-w / 2 + (w * (i + 0.5)) / n, top - 0.092, d], { shade: 1.1 });
  }
}

// ─── Peças lineares ──────────────────────────────────────────────────────────

export interface WallCapOptions {
  /** Comprimento, em x, com a origem no meio. */
  length?: number;
  /** Espessura da parede que ele cobre, para trás do plano da frente. */
  depth?: number;
  /** Pedra, telha, tijolo, barro arredondado ou ameia em degrau. */
  style?: 'stone' | 'tile' | 'brick' | 'adobe' | 'merlon';
  tone?: Tint;
  /** Beiral para fora do plano da parede. */
  over?: number;
  /** Beiral também do lado de trás. */
  both?: boolean;
  aging?: Aging;
}

/** Arremate do topo da parede. Origem no meio do comprimento, no topo da parede, no plano da frente; a parede fica em -Z. */
export function wallCap(kit: Kit, rand: Rand, { length = 3, depth = 0.3, style = 'stone', tone, over = 0.055, both = true, aging }: WallCapOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: style === 'tile' ? 0.16 : 0.45, blotch: 0.2 }));
  const back = -depth - (both ? over : 0);
  const [mid, wide] = [(over + back) / 2, over - back];
  if (style === 'stone' || style === 'merlon') {
    const color = tone ?? '#c6ac84';
    let x = -length / 2;
    while (x < length / 2 - 0.01) {
      let long = span(rand, 0.42, 0.72);
      if (length / 2 - x - long < 0.25) long = length / 2 - x;
      const tall = 0.075 * span(rand, 0.92, 1.1);
      kit.box('carved', [long - 0.006, tall, wide + off(rand, 0.008)], vary(rand, color, 0.1), [x + long / 2, tall / 2 - 0.004, mid], { bevel: 0.012, edge: 1.08, turn: [off(rand, 0.008), off(rand, 0.004), off(rand, 0.006)], shift: rand() * 2 });
      x += long;
    }
    if (style === 'merlon') {
      // Ameia em degraus, no jeito das casas do deserto.
      const n = Math.max(1, Math.round(length / 0.95));
      const step = length / n;
      for (let i = 0; i < n; i++) {
        const w = Math.min(0.6, step * 0.62);
        const cx = -length / 2 + step * (i + 0.5);
        const t = Math.min(0.2, depth * 0.8);
        [[1, 0.16], [0.68, 0.14], [0.36, 0.13]].reduce((y, [k, tall]) => { kit.box('plaster', [w * k, tall, t], vary(rand, tone ?? '#cdb48c', 0.05), [cx + off(rand, 0.004), y + tall / 2, -depth / 2 + off(rand, 0.004)], { bevel: 0.016, hide: '-y', edge: 1.06 }); return y + tall - 0.002; }, 0.066);
      }
    }
    return;
  }
  if (style === 'adobe') {
    // Topo de barro: curva irregular, passada à mão.
    const seed = rand() * 50;
    const n = Math.max(4, Math.round(length / 0.28));
    kit.add('plaster', surface(n, 7, (u, v) => {
      const x = (u - 0.5) * length;
      const a = v * Math.PI;
      const lump = 0.022 * (noise(x * 2.3 + seed, v * 2) - 0.5) + 0.03 * (noise(x * 0.8 + seed, 4) - 0.5);
      const pinch = Math.max(0, Math.sin(a)) ** 0.62;
      return [x, pinch * (0.085 + lump) - 0.012 + (v < 0.01 || v > 0.99 ? -0.012 : 0), mid + Math.cos(a) * (wide / 2 + lump * 0.4) * (0.97 + 0.03 * pinch)];
    }, { flip: false }), tone ?? '#cbb086', [0, 0, 0], { keepUv: true });
    return;
  }
  if (style === 'brick') {
    const color = tone ?? '#a5684a';
    const long = 0.105;
    const n = Math.round(length / long);
    for (let i = 0; i < n; i++) {
      const x = -length / 2 + (length * (i + 0.5)) / n;
      const lift = off(rand, 0.004);
      kit.box('carved', [length / n - 0.008, 0.062, wide + off(rand, 0.012)], vary(rand, color, 0.2, 0.012), [x, 0.031 + 0.045 + lift, mid], { bevel: 0.006, turn: [0, off(rand, 0.012), off(rand, 0.012)], shift: rand() * 2, hide: '-y' });
    }
    kit.box('plaster', [length, 0.05, wide - 0.02], '#b3a38a', [0, 0.072, mid], { bevel: 0, hide: '-y -x +x', shade: 0.72 });
    // Fiada de baixo com dentes.
    kit.box('carved', [length, 0.046, wide - over * 0.9], vary(rand, color, 0.06), [0, 0.022, mid], { bevel: 0.004, hide: '-y', shade: 0.85, cuts: [Math.max(1, Math.round(length)), 1, 1] });
    for (let i = 0; i < Math.round(length / 0.2); i++) kit.box('carved', [0.1, 0.045, 0.06], vary(rand, color, 0.2, 0.012), [-length / 2 + 0.1 + i * 0.2, 0.0225, over - 0.04], { bevel: 0.004, hide: '-z +y' });
    return;
  }
  // Telha de barro: canais e capas em duas águas, com cumeeira.
  const color = tone ?? '#a85a3a';
  const run = wide / 2 + 0.04;
  const rise = 0.09;
  const pitch = 0.17;
  const n = Math.max(1, Math.round(length / pitch));
  const tile = (x: number, side: number, r: number, long: number, y0: number, lift: number, tint: THREE.Color) => {
    const slope = Math.atan2(rise, run);
    kit.group([x, y0, mid + side * (run + 0.015)], [0, side > 0 ? 0 : Math.PI, 0], () => kit.group([0, 0, 0], [-slope, 0, off(rand, 0.02)], () => {
      const s = 5;
      const at = (u: number, v: number): Vec3 => { const a = Math.PI * (1 - u); const R = r * (1 - 0.14 * v); return [Math.cos(a) * R, Math.sin(a) * R * 0.85 + lift, -v * long]; };
      kit.add('carved', surface(s, 1, at), tint, [0, 0, 0], { keepUv: true, shift: rand() * 2 });
      // Espessura na ponta da telha.
      const q = new Quads();
      for (let i = 0; i < s; i++) { const [a, b] = [at(i / s, 0), at((i + 1) / s, 0)]; const inner = (p: Vec3): Vec3 => [p[0] * 0.82, lift + (p[1] - lift) * 0.8, 0]; q.face([a, b, inner(b), inner(a)], [0, 0, 1], [[0, 0], [0.03, 0], [0.03, 0.02], [0, 0.02]], [0.9, 0.9, 0.55, 0.55]); }
      kit.add('carved', q.geometry(), tint);
    }));
  };
  for (const side of both ? [1, -1] : [1]) {
    kit.add('carved', sheet([[side > 0 ? -length / 2 : length / 2, 0.004, mid + side * run], [side > 0 ? length / 2 : -length / 2, 0.004, mid + side * run], [side > 0 ? length / 2 : -length / 2, rise + 0.004, mid], [side > 0 ? -length / 2 : length / 2, rise + 0.004, mid]], Math.max(1, Math.round(length / 0.5)), 1), color, [0, 0, 0], { shade: 0.45 });
    for (let i = 0; i < n; i++) tile(-length / 2 + (length * (i + 0.5)) / n, side, pitch * 0.46, Math.hypot(run, rise) + 0.01, 0.006 + off(rand, 0.004), 0, vary(rand, color, 0.2, 0.014));
  }
  if (!both) kit.box('plaster', [length, rise, 0.02], '#b3a38a', [0, rise / 2, mid - 0.01], { bevel: 0, hide: '-y' });
  const ridge = 0.36;
  const m = Math.max(1, Math.round(length / ridge));
  for (let i = 0; i < m; i++) {
    const x = -length / 2 + (length * i) / m;
    kit.add('carved', surface(1, 6, (u, v) => { const a = v * Math.PI; const R = 0.085 * (1 - 0.1 * u); return [x + u * (length / m + 0.03), rise - 0.02 + Math.sin(a) * R, mid + Math.cos(a) * R]; }), vary(rand, color, 0.16, 0.014), [0, i % 2 ? 0.004 : 0, 0], { keepUv: true, shift: rand() * 2 });
  }
}

export interface PlinthOptions {
  length?: number;
  h?: number;
  d?: number;
  tone?: Tint;
  /** Blocos de pedra, faixa de massa ou ladrilho pintado. */
  style?: 'stone' | 'plaster' | 'tile';
  accent?: Tint;
  aging?: Aging;
}

/** Rodapé de parede. Origem no chão, no meio do comprimento, no plano da parede. */
export function plinth(kit: Kit, rand: Rand, { length = 3, h = 0.32, d = 0.05, tone, style = 'stone', accent = '#3f6f78', aging }: PlinthOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.12, dust: 0.4, blotch: 0.18 }));
  if (style === 'plaster') {
    kit.box('plaster', [length, h, d], tone ?? '#b79c78', [0, h / 2, d / 2], { hide: '-z -y', bevel: 0.014, cuts: [Math.max(1, Math.round(length / 0.6)), 1, 1], edge: 1.06 });
    return;
  }
  const unit = style === 'tile' ? 0.15 : 0.5;
  let x = -length / 2;
  let i = 0;
  while (x < length / 2 - 0.01) {
    let long = style === 'tile' ? length / Math.round(length / unit) : span(rand, unit * 0.72, unit * 1.3);
    if (style !== 'tile' && length / 2 - x - long < unit * 0.45) long = length / 2 - x;
    if (style === 'tile') {
      const rows = Math.max(1, Math.round(h / long));
      for (let r = 0; r < rows; r++) kit.add('enamel', slab(rect(long - 0.004, h / rows - 0.004), d * 0.4, 0.003), vary(rand, (i + r) % 2 ? accent : tone ?? '#d2c7a8', 0.08), [x + long / 2, (h / rows) * (r + 0.5), 0]);
    } else kit.box('carved', [long - 0.007, h * span(rand, 0.93, 1.05), d * span(rand, 0.85, 1.15)], vary(rand, tone ?? '#b59b75', 0.11), [x + long / 2, h / 2, d / 2], { hide: '-z -y', bevel: 0.012, edge: 1.1, shift: rand() * 2, turn: [0, 0, off(rand, 0.006)] });
    x += long;
    i++;
  }
  if (style === 'tile') kit.box('enamel', [length, 0.022, d * 0.6], accent, [0, h + 0.009, d * 0.3], { hide: '-z', bevel: 0.006, cuts: [Math.max(1, Math.round(length)), 1, 1] });
}

/** Mão-francesa ou chapa de reforço solta, útil para prender prateleira e viga. */
export function bracket(kit: Kit, rand: Rand, { h = 0.3, d = 0.3, tone = IRON }: WallOptions = {}): void {
  kit.weather(aged(rand, { foot: 0, dust: 0.3, rust: 0.3 }));
  bar(kit, 'rust', [0, 0], [0, h], 0.03, 0.006, tone);
  kit.box('rust', [0.03, 0.006, d], tone, [0, h - 0.003, d / 2], { bevel: 0.0015, hide: '-z' });
  kit.group([0, 0, 0], [0, -TURN, 0], () => scroll(kit, [d * 0.36, h * 0.6, 0], h * 0.62, tone, -1, 0.0055));
}

/** Escada de marinheiro: longarina chata, degrau redondo e suporte chumbado na parede. Sobe de y=0 a `h`. */
export function ladder(kit: Kit, rand: Rand, { w = 0.44, h = 3, d = 0.17, tone = '#6d6a60', aging }: WallOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.3, footHeight: 0.3, dust: 0.2, rust: 0.85, blotch: 0.16 }));
  const color = vary(rand, tone, 0.06);
  const pieces = Math.max(2, Math.ceil(h / 0.7));
  for (const m of [-1, 1]) kit.box('rust', [0.012, h, 0.055], color, [m * (w / 2 - 0.006), h / 2, d - 0.0275], { bevel: 0, cuts: [1, pieces, 1] });
  // Degrau: gasto e claro no meio, onde o pé passa.
  const n = Math.max(2, Math.floor((h - 0.2) / 0.29));
  const worn = new THREE.Color('#a39d8f');
  for (let i = 0; i < n; i++) kit.tube('rust', 0.0125, 0.0125, w - 0.02, color, [0, 0.26 + i * 0.29, d - 0.028], { turn: [0, 0, Math.PI / 2 + off(rand, 0.006)], sides: 6, open: true, paint: (at, _, c) => { c.lerp(worn, 0.35 * Math.max(0, 1 - Math.abs(at.x) / (w / 2))); } });
  const hold = Math.max(2, Math.round(h / 1.4) + 1);
  for (let k = 0; k < hold; k++) for (const m of [-1, 1]) {
    const y = 0.22 + ((h - 0.44) * k) / (hold - 1);
    kit.box('rust', [0.01, 0.045, d - 0.03], color, [m * (w / 2 + 0.005), y, (d - 0.03) / 2], { bevel: 0, hide: '-z' });
    kit.box('rust', [0.05, 0.1, 0.008], color, [m * (w / 2 + 0.03), y, 0.004], { bevel: 0, hide: '-z' });
    for (const s of [-1, 1]) kit.add('steel', stud(0.01, 0.009, 5), '#77716a', [m * (w / 2 + 0.034), y + s * 0.03, 0.008]);
    kit.add('steel', stud(0.01, 0.008, 5), '#77716a', [m * (w / 2 + 0.01), y, d - 0.05], { turn: [0, m * Math.PI / 2, 0] });
  }
}
