// O que cada estouro joga no ar: receitas de clarão, faísca, terra, pó e pedaço. Só escolhem números; quem anda com cada
// coisa é particles.ts (o que se desfaz) e debris.ts (o que cai e fica). `age` é há quanto tempo aconteceu: o que já teria
// sumido nem nasce, e o que ficou no chão aparece no lugar.
import * as THREE from 'three';
import type { Debris } from './debris.ts';
import type { Particles } from './particles.ts';
import type { Strike } from './surfaces.ts';

export interface Kit {
  dots: Particles;
  chips: Debris;
  metre: number;
  rand: () => number;
  /** Relógio dos efeitos. */
  now: number;
  /** Cor do pó do mapa. */
  dust: THREE.Color;
}

type Rgb = readonly [number, number, number];
/** Metal em brasa e fagulha: vermelho por fora, quase branco no começo. */
const HOT: Rgb = [1, 0.27, 0.03];
const WHITE_HOT: Rgb = [1, 0.68, 0.32];
const SOOT: Rgb = [0.055, 0.052, 0.05];
const GLASS: Rgb = [0.09, 0.055, 0.02];
const GUN_SMOKE: Rgb = [0.56, 0.56, 0.57];

const times = (n: number, make: (i: number) => void): void => { for (let i = 0; i < n; i++) make(i); };

/** Direção sorteada na meia esfera de cima; `low` e `high` são os senos da altura. */
function dome(rand: () => number, low: number, high: number): Rgb {
  const a = rand() * 6.283;
  const y = low + rand() * (high - low);
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

/** Direção em volta de um eixo: 0 é só o eixo, 1 abre meia esfera. */
function cone(rand: () => number, axis: THREE.Vector3Like, open: number): Rgb {
  const v = [axis.x + (rand() * 2 - 1) * open, axis.y + (rand() * 2 - 1) * open, axis.z + (rand() * 2 - 1) * open];
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

const shade = (c: THREE.Color, k: number): Rgb => [c.r * k, c.g * k, c.b * k];
/** Pó é a superfície moída: o mesmo tom, mais claro. `white` puxa para o branco; muito dele, na sombra azul do céu, vira cinza. */
const powder = (c: THREE.Color, white: number): Rgb => {
  const lift = Math.min(1.45, 0.8 / Math.max(c.r, c.g, c.b));
  const mixed = (v: number, pale: number) => v * lift + (pale - v * lift) * white;
  return [mixed(c.r, 0.8), mixed(c.g, 0.77), mixed(c.b, 0.7)];
};
const rgb = ([r, g, b]: Rgb, k = 1): { r: number; g: number; b: number } => ({ r: r * k, g: g * k, b: b * k });

/** Pedaço em brasa e o rastro de fumaça que ele deixa: uma fita contínua ao longo da parábola, que nasce atrás dele. */
function trail(k: Kit, at: THREE.Vector3Like, d: Rgb, speed: number, count: number, every: number, size: number, age: number): void {
  const { metre: m, rand } = k;
  const spot = (t: number): Rgb => [d[0] * speed * t, d[1] * speed * t - 4.9 * t * t, d[2] * speed * t];
  for (let i = 0; i < count; i++) {
    const [a, b] = [spot(i * every), spot((i + 1) * every)];
    const thin = 1 - i / count;
    k.dots.add('wisp', k.now, {
      x: at.x + a[0] * m, y: at.y + a[1] * m, z: at.z + a[2] * m, vx: b[0] - a[0], vy: b[1] - a[1], vz: b[2] - a[2],
      life: 0.6 + 1.1 * thin, size: size * (0.25 + 0.5 * thin), grow: size * (1.1 + 1.5 * thin), gravity: -0.25, ...rgb(SOOT, 1.8), alpha: 0.8 * (0.25 + 0.75 * thin), trail: 0.25 / size,
    }, age - (i + 0.5) * every);
  }
  k.dots.add('streak', k.now, { x: at.x, y: at.y, z: at.z, vx: d[0] * speed, vy: d[1] * speed, vz: d[2] * speed, life: count * every * 1.2, size: size * (0.16 + 0.08 * rand()), gravity: 9.8, ...rgb(HOT, 9), trail: 0.04 }, age);
}

// ── Molotov ──

/** A garrafa quebra: clarão, gotas acesas e cacos. A labareda que sobe na hora é do próprio fogo (fireShader.ts). */
export function breakBottle(k: Kit, at: THREE.Vector3Like, age: number): void {
  const { dots, chips, rand, now, metre: m } = k;
  const y = at.y + 0.12 * m;
  dots.add('glow', now, { x: at.x, y: at.y + 0.5 * m, z: at.z, life: 0.26, size: 5, grow: 7, ...rgb(HOT, 16) }, age);
  times(34, () => {
    const d = dome(rand, 0.12, 0.85);
    const v = 2.5 + rand() * 6;
    dots.add('streak', now, { x: at.x, y, z: at.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.35 + rand() * 0.6, size: 0.022 + rand() * 0.02, drag: 0.9, gravity: 9.8, ...rgb(HOT, 9), trail: 0.035, floor: at.y }, age);
  });
  times(14, () => {
    const d = dome(rand, 0.2, 0.8);
    const v = 1.5 + rand() * 3.4;
    const s = 0.024 + rand() * 0.04;
    chips.add('rock', { x: at.x, y, z: at.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, size: [s, 0.005, s * (0.5 + rand())], ...rgb(GLASS), shine: 0.85, spin: 5, bounce: 0.25 }, now - age, now);
  });
}

/** Brasa que sobe do fogo. `x`, `y`, `z` na cena. */
export function ember(k: Kit, x: number, y: number, z: number, power: number, age: number): void {
  const { rand } = k;
  const quick = rand() < 0.12;
  k.dots.add('streak', k.now, {
    x, y, z, vx: (rand() - 0.5) * (quick ? 3 : 0.7), vy: (quick ? 2.4 : 0.9) + rand() * 1.6, vz: (rand() - 0.5) * (quick ? 3 : 0.7),
    life: (0.6 + rand() * 1.1) * (0.5 + 0.5 * power), size: 0.007 + rand() * 0.007, drag: 0.7, gravity: quick ? 2.5 : -0.9, ...rgb(HOT, 4 + rand() * 5), trail: 0.045,
  }, age);
}

/** Fumaça quente que sai de cima das chamas e sobe. */
export function fume(k: Kit, x: number, y: number, z: number, power: number, age: number): void {
  const { rand } = k;
  k.dots.add('puff', k.now, {
    x, y, z, vx: (rand() - 0.5) * 0.4, vy: 1.4 + rand() * 0.8, vz: (rand() - 0.5) * 0.4, life: 2.2 + rand() * 1.3, size: 0.6, grow: 2.6 + rand() * 1.2, drag: 0.35, gravity: -0.12,
    ...rgb(SOOT, 1.2), alpha: 0.3 * power, trail: 0.4,
  }, age);
}

/** Vapor claro de quando a fumaça apaga o fogo. */
export function steam(k: Kit, x: number, y: number, z: number, age: number): void {
  const { rand } = k;
  k.dots.add('puff', k.now, { x, y, z, vx: (rand() - 0.5) * 0.6, vy: 1.1 + rand() * 1.1, vz: (rand() - 0.5) * 0.6, life: 1 + rand() * 0.8, size: 0.4, grow: 1.7, drag: 0.8, gravity: -0.4, r: 0.7, g: 0.69, b: 0.67, alpha: 0.4, trail: 0.2 }, age);
}

// ── Explosões ──

/** A bola, a terra e a poeira são volume (blastShader.ts); aqui fica o que voa solto. `floor` é a altura do chão embaixo, na cena. */
export function burstHe(k: Kit, at: THREE.Vector3Like, floor: number, age: number): void {
  const { dots, chips, rand, now, metre: m, dust } = k;
  /** 1 no chão, 0 a mais de 2,5 m dele: no ar não há terra para levantar. */
  const low = 1 - THREE.MathUtils.smoothstep((at.y - floor) / m, 0.8, 2.5);
  const y = at.y + 0.1 * m;
  dots.add('glow', now, { x: at.x, y: y + 0.3 * m, z: at.z, life: 0.1, size: 10, grow: 12, ...rgb(WHITE_HOT, 20) }, age);
  dots.add('glow', now, { x: at.x, y: y + 0.4 * m, z: at.z, life: 0.26, size: 5.5, grow: 7, ...rgb(HOT, 3.5) }, age);
  // Estilhaço: poucos vão muito longe, a maioria morre perto.
  times(64, () => {
    const d = dome(rand, -0.05, 0.95);
    const v = 9 + rand() * rand() * 38;
    dots.add('streak', now, { x: at.x, y, z: at.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.25 + rand() * rand() * 1.1, size: 0.014 + rand() * 0.018, drag: 2.1, gravity: 9.8, ...rgb(rand() < 0.4 ? WHITE_HOT : HOT, 12), trail: 0.03, floor }, age);
  });
  times(4, () => { const d = dome(rand, 0.35, 0.85); trail(k, at, d, 8 + rand() * 4.5, 14, 0.045, 0.24, age); });
  if (low <= 0) return;
  times(44, () => {
    const d = dome(rand, 0.35, 0.97);
    const v = 3.5 + rand() * 8;
    const s = 0.014 + rand() * rand() * 0.06;
    chips.add('rock', { x: at.x + d[0] * 0.2 * m, y: floor + 0.12 * m, z: at.z + d[2] * 0.2 * m, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, size: [s, s * (0.5 + 0.4 * rand()), s * (0.7 + 0.5 * rand())], ...rgb(shade(dust, 0.4 + rand() * 0.45)), spin: 4 }, now - age, now);
  });
}

export function burstC4(k: Kit, at: THREE.Vector3Like, floor: number, age: number): void {
  const { dots, chips, rand, now, metre: m, dust } = k;
  const y = floor + 0.6 * m;
  dots.add('glow', now, { x: at.x, y: y + 1.5 * m, z: at.z, life: 0.2, size: 40, grow: 55, ...rgb(WHITE_HOT, 22) }, age);
  dots.add('glow', now, { x: at.x, y: y + 2.5 * m, z: at.z, life: 0.8, size: 20, grow: 30, ...rgb(HOT, 3) }, age);
  times(170, () => {
    const d = dome(rand, 0.02, 0.97);
    const v = 14 + rand() * 38;
    dots.add('streak', now, { x: at.x, y, z: at.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.7 + rand() * 1.8, size: 0.03 + rand() * 0.045, drag: 1.1, gravity: 9.8, ...rgb(rand() < 0.35 ? WHITE_HOT : HOT, 12), trail: 0.045, floor }, age);
  });
  times(12, () => { const d = dome(rand, 0.4, 0.92); trail(k, { x: at.x, y, z: at.z }, d, 17 + rand() * 11, 24, 0.075, 1.1, age); });
  times(130, () => {
    const d = dome(rand, 0.3, 0.98);
    const v = 6 + rand() * 20;
    const s = 0.03 + rand() * rand() * 0.2;
    chips.add('rock', { x: at.x + d[0] * 0.8 * m, y: floor + 0.4 * m, z: at.z + d[2] * 0.8 * m, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, size: [s, s * (0.45 + 0.4 * rand()), s * (0.7 + 0.5 * rand())], ...rgb(shade(dust, 0.35 + rand() * 0.5)), spin: 2.5 }, now - age, now);
  });
}

/** Flashbang: branco puro, faísca clara e um resto de fumaça. */
export function burstFlash(k: Kit, at: THREE.Vector3Like, age: number): void {
  const { dots, rand, now, metre: m } = k;
  dots.add('glow', now, { x: at.x, y: at.y, z: at.z, life: 0.2, size: 9, grow: 5, r: 34, g: 35, b: 38 }, age);
  dots.add('glow', now, { x: at.x, y: at.y, z: at.z, life: 0.42, size: 2.2, grow: 0.8, r: 16, g: 16, b: 18 }, age);
  times(26, () => {
    const d = dome(rand, -0.8, 0.95);
    const v = 5 + rand() * 12;
    dots.add('streak', now, { x: at.x, y: at.y, z: at.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.18 + rand() * 0.4, size: 0.02, drag: 3, gravity: 8, r: 13, g: 12.5, b: 11, trail: 0.03 }, age);
  });
  times(6, () => {
    const d = dome(rand, -0.2, 0.9);
    dots.add('puff', now, { x: at.x, y: at.y + 0.05 * m, z: at.z, vx: d[0] * 1.6, vy: d[1] * 1.4 + 0.4, vz: d[2] * 1.6, life: 1.3 + rand() * 0.9, size: 0.3, grow: 1.5, drag: 2.2, gravity: -0.15, r: 0.62, g: 0.62, b: 0.62, alpha: 0.34, trail: 0.15 }, age);
  });
}

// ── Tiro visto de fora ──

/** Clarão de quem atira: o jato da boca, línguas de lado, o miolo branco e um bafo de fumaça. `power` é o clarão da ficha da arma. */
export function muzzleBlast(k: Kit, at: THREE.Vector3Like, way: THREE.Vector3Like, power: number): void {
  const { dots, rand, now } = k;
  const place = { x: at.x, y: at.y, z: at.z };
  const long = 0.16 + 0.36 * power;
  const jet = ([x, y, z]: Rgb, length: number, wide: number) => dots.add('jet', now, { ...place, vx: x * length, vy: y * length, vz: z * length, life: 0.055, size: wide, grow: wide * 1.35, r: 1, g: 1, b: 1 });
  jet([way.x, way.y, way.z], long * (0.85 + 0.35 * rand()), 0.17 + 0.2 * power);
  times(power > 0.6 ? 5 : 3, () => jet(cone(rand, way, 1.1), long * (0.35 + 0.35 * rand()), 0.1 + 0.11 * power));
  dots.add('glow', now, { ...place, life: 0.05, size: 0.22 + 0.34 * power, ...rgb(WHITE_HOT, 1.5 + 5 * power) });
  dots.add('puff', now, { ...place, vx: way.x * 2.4, vy: way.y * 2.4 + 0.15, vz: way.z * 2.4, life: 0.45 + rand() * 0.35, size: 0.07, grow: 0.4 + rand() * 0.3, drag: 4.2, gravity: -0.3, ...rgb(GUN_SMOKE), alpha: 0.13, trail: 0.06 });
}

/** Fio de fumaça que sobe do cano quando a rajada para. Cada pedaço nasce um instante depois do de baixo. `heat`: 0 a 1. */
export function barrelSmoke(k: Kit, at: THREE.Vector3Like, heat: number): void {
  const { dots, rand, now, metre: m } = k;
  const [dx, dz] = [(rand() - 0.5) * 0.05, (rand() - 0.5) * 0.05];
  times(9, (i) => dots.add('wisp', now, {
    x: at.x + dx * i * m, y: at.y + 0.085 * i * m, z: at.z + dz * i * m, vx: dx, vy: 0.085, vz: dz, life: 1.1 - i * 0.05, size: 0.022 + 0.008 * i, grow: 0.06 + 0.025 * i, gravity: -0.12,
    ...rgb(GUN_SMOKE), alpha: 0.42 * heat * (1 - i / 11), trail: 3,
  }, -i * 0.075));
}

/** Diâmetro e comprimento da cápsula, em metros. */
const SHELLS = { rifle: [0.0113, 0.043], sniper: [0.0148, 0.07], pistol: [0.0099, 0.02] } as const;
const BRASS: Rgb = [0.62, 0.36, 0.075];

/** Cápsula que sai pela direita da arma, quica e fica no chão até o fim do round. `at` é a janela de ejeção; `delay` pode ser no futuro. */
export function ejectCasing(k: Kit, at: THREE.Vector3Like, way: THREE.Vector3Like, shell: keyof typeof SHELLS, delay: number): void {
  const { chips, rand, now } = k;
  const flat = Math.hypot(way.x, way.z) || 1;
  // Direita de quem atira.
  const [rx, rz] = [-way.z / flat, way.x / flat];
  const [out, up, back] = [1.5 + rand() * 1.3, 1.1 + rand() * 1.1, 0.2 + rand() * 0.7];
  const [wide, long] = SHELLS[shell];
  chips.add('casing', { x: at.x, y: at.y, z: at.z, vx: rx * out - way.x * back, vy: up, vz: rz * out - way.z * back, size: [wide, long, wide], ...rgb(BRASS), shine: 0.9, spin: 6, bounce: 0.42 }, now + delay, now);
}

// ── Granada no ar ──

/** Quique: um sopro de pó onde ela bateu. */
export function bounceDust(k: Kit, at: THREE.Vector3Like): void {
  const { dots, rand, now, dust } = k;
  times(4, () => {
    const d = dome(rand, 0.1, 0.5);
    dots.add('puff', now, { x: at.x, y: at.y, z: at.z, vx: d[0] * 0.9, vy: d[1] * 0.9, vz: d[2] * 0.9, life: 0.4 + rand() * 0.4, size: 0.05, grow: 0.3 + rand() * 0.15, drag: 3.4, gravity: 0.2, ...rgb(powder(dust, 0.25)), alpha: 0.3, trail: 0.04 });
  });
}

/** Chiado da fumaça um instante antes de abrir: jato fino e branco para cima. `power` cresce até 1 na hora. */
export function hiss(k: Kit, at: THREE.Vector3Like, power: number): void {
  const { dots, rand, now } = k;
  const d = cone(rand, { x: 0, y: 1, z: 0 }, 0.55);
  const v = 1.4 + 2.2 * power;
  dots.add('puff', now, { x: at.x, y: at.y, z: at.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.5 + rand() * 0.4, size: 0.06, grow: 0.5 + 0.6 * power, drag: 3, gravity: -0.2, r: 0.62, g: 0.62, b: 0.62, alpha: 0.55, trail: 0.05 });
}

/** Pano aceso da garrafa em voo: uma labareda curta que fica para trás e, às vezes, uma brasa. */
export function ragFire(k: Kit, at: THREE.Vector3Like): void {
  const { dots, rand, now } = k;
  dots.add('flame', now, { x: at.x, y: at.y, z: at.z, vy: 0.5, life: 0.16 + rand() * 0.12, size: 0.17, grow: 0.05, gravity: -1, r: 1, g: 1, b: 1, alpha: 0.9, trail: 0.02 });
  if (rand() < 0.25) dots.add('streak', now, { x: at.x, y: at.y, z: at.z, vx: (rand() - 0.5) * 1.4, vy: rand() * 0.8, vz: (rand() - 0.5) * 1.4, life: 0.3 + rand() * 0.4, size: 0.01, drag: 1, gravity: 3, ...rgb(HOT, 7), trail: 0.04 });
}

// ── Bala na parede ──

/** O que a bala levanta onde bate. `way` é a direção dela; `power`: 1 fuzil, 2 AWP. */
export function impact(k: Kit, { at, normal, kind, color, leaves }: Strike, way: THREE.Vector3, power: number, age: number): void {
  const { dots, chips, rand, now, metre: m } = k;
  const born = now - age;
  const big = Math.sqrt(power);
  if (leaves) foliage(k, leaves.at, way, leaves.color, big, age);
  // Recuado da parede, senão metade da bola de pó nasce dentro dela.
  const [x, y, z] = [at.x + normal.x * 0.04 * m, at.y + normal.y * 0.04 * m, at.z + normal.z * 0.04 * m];
  BOUNCE.copy(way).addScaledVector(normal, -2 * way.dot(normal)).addScaledVector(normal, 0.25).normalize();
  /** Bolas de pó que saem juntas: as da frente andam mais, e o conjunto desenha um cone de `far` metros a partir da parede. */
  const jet = (count: number, far: number, size: number, alpha: number, tint: Rgb, open: number, life: number, gravity = 0.5) => times(count, (i) => {
    const d = cone(rand, normal, open);
    const v = far * 7.5 * (0.12 + (0.95 * (i + rand() * 0.6)) / count) * big;
    dots.add('puff', now, { x, y, z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: life * (0.6 + rand() * 0.7), size: size * 0.42, grow: size * (0.95 + rand() * 0.5) * big, drag: 7.5, gravity, ...rgb(tint), alpha, trail: 0.04 }, age);
  });
  /** Esguichos finos e rápidos: a primeira coisa que se vê, some em menos de meio segundo. */
  const spurts = (count: number, speed: number, alpha: number, tint: Rgb, open: number) => times(count, () => {
    const d = cone(rand, normal, open);
    const v = speed * (0.6 + rand() * 0.8) * big;
    dots.add('puff', now, { x, y, z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.13 + rand() * 0.13, size: 0.06, grow: 0.2 + rand() * 0.12, drag: 5, gravity: 2, ...rgb(tint), alpha, trail: 0 }, age);
  });
  const sparks = (count: number, speed: number, heat: number, open: number) => times(Math.round(count * big), () => {
    const d = cone(rand, BOUNCE, open);
    const v = speed * (0.3 + rand() * 0.9);
    dots.add('streak', now, { x, y, z, vx: d[0] * v, vy: d[1] * v + 0.6, vz: d[2] * v, life: 0.12 + rand() * 0.32, size: 0.008 + rand() * 0.008, drag: 1.6, gravity: 9.8, ...rgb(rand() < 0.5 ? WHITE_HOT : HOT, heat), trail: 0.022 }, age);
  });
  /** Lascas: `flat` é a espessura em relação ao lado, `long` o comprimento. */
  const pieces = (count: number, side: number, flat: number, long: number, tint: () => Rgb, speed: number, open: number, shine = 0) => times(Math.round(count * big), () => {
    const d = cone(rand, normal, open);
    const v = speed * (0.3 + rand() * 0.9);
    const s = side * (0.45 + 0.9 * rand());
    chips.add('rock', { x, y, z, vx: d[0] * v, vy: d[1] * v + 0.7, vz: d[2] * v, size: [s * long, Math.max(0.0025, s * flat), s], ...rgb(tint()), shine, spin: 6, bounce: 0.28 }, born, now);
  });
  /** Resto fino que escorre pela parede e demora a sumir. */
  const haze = (count: number, size: number, alpha: number, tint: Rgb) => times(count, () => dots.add('puff', now, {
    x, y, z, vx: normal.x * 0.35 + (rand() - 0.5) * 0.35, vy: -0.15 + normal.y * 0.3, vz: normal.z * 0.35 + (rand() - 0.5) * 0.35, life: 1.3 + rand() * 0.9, size: 0.14, grow: size * big, drag: 1.6, gravity: 0.4, ...rgb(tint), alpha, trail: 0.08,
  }, age));
  if (kind === 'metal') {
    dots.add('glow', now, { x, y, z, life: 0.06, size: 0.42 * big, ...rgb(WHITE_HOT, 8) }, age);
    sparks(16, 11, 13, 0.55);
    jet(3, 0.22, 0.3, 0.2, [0.42, 0.42, 0.42], 0.4, 0.6, -0.1);
    return;
  }
  if (kind === 'glass') {
    const shard: Rgb = [0.3, 0.34, 0.35];
    spurts(4, 4, 0.35, [0.75, 0.78, 0.8], 0.6);
    pieces(22, 0.026, 0.1, 1.5, () => shard, 3.4, 0.8, 0.85);
    times(9, () => {
      const d = cone(rand, normal, 0.8);
      const v = 2 + rand() * 5;
      dots.add('streak', now, { x, y, z, vx: d[0] * v, vy: d[1] * v + 0.8, vz: d[2] * v, life: 0.2 + rand() * 0.3, size: 0.009, drag: 1.4, gravity: 9.8, r: 1.5, g: 1.7, b: 1.8, trail: 0.012 }, age);
    });
    return;
  }
  if (kind === 'soft') {
    jet(3, 0.2, 0.3, 0.26, powder(color, 0.35), 0.5, 0.7);
    return;
  }
  if (kind === 'wood') {
    const pale = powder(color, 0.3);
    spurts(5, 5, 0.6, pale, 0.5);
    jet(6, 0.32, 0.42, 0.42, powder(color, 0.3), 0.45, 0.8);
    // Farpas: finas, compridas e mais claras que a tábua por fora.
    pieces(24, 0.0125, 0.5, 7.5, () => {
      const [r, g, b] = powder(color, rand() * 0.25);
      const lit = 0.8 + rand() * 0.7;
      return [r * lit, g * lit, b * lit];
    }, 3.6, 0.85);
    return;
  }
  if (kind === 'sand') {
    // Tufo: sobe reto, para e cai de volta.
    const dark = shade(color, 0.72);
    times(5, () => {
      AXIS.copy(normal).lerp(BOUNCE, 0.4 * rand()).normalize();
      const top = (2.3 + rand() * 1.9) * big;
      times(5, (i) => {
        const d = cone(rand, AXIS, 0.13);
        const v = top * (0.35 + 0.17 * i);
        dots.add('puff', now, { x, y, z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: 0.4 + rand() * 0.35, size: 0.07, grow: (0.3 - i * 0.035) * big, drag: 1.8, gravity: 8, ...rgb(i > 2 ? dark : shade(color, 1)), alpha: 0.62, trail: 0.02, floor: at.y }, age);
      });
    });
    haze(3, 0.8, 0.3, powder(color, 0.15));
    pieces(14, 0.008, 0.8, 1, () => shade(color, 0.6 + 0.3 * rand()), 3.8, 0.55);
    return;
  }
  const pale = powder(color, kind === 'plaster' ? 0.35 : kind === 'tile' ? 0.35 : kind === 'brick' ? 0.12 : 0.25);
  const soft = kind === 'plaster';
  spurts(soft ? 7 : 6, 5.6, 0.7, pale, 0.6);
  jet(soft ? 9 : 8, soft ? 0.5 : 0.42, soft ? 0.6 : 0.52, soft ? 0.5 : 0.46, pale, 0.42, 0.95);
  haze(3, soft ? 0.95 : 0.8, 0.24, pale);
  if (soft) pieces(15, 0.026, 0.2, 1.3, () => powder(color, rand() * 0.6), 3, 0.9);
  else if (kind === 'tile') pieces(15, 0.024, 0.2, 1.5, () => powder(color, rand() * 0.3), 3.8, 0.9);
  else pieces(14, 0.02, 0.6, 1.1, () => shade(color, 0.5 + rand() * 0.7), 3.8, 0.8);
  if (rand() < (kind === 'stone' ? 0.5 : 0.2)) sparks(4, 7, 8, 0.7);
}

/** Folha picada: pedaços leves que saltam e caem devagar. */
function foliage(k: Kit, at: THREE.Vector3, way: THREE.Vector3, color: THREE.Color, big: number, age: number): void {
  const { dots, chips, rand, now } = k;
  // Pedaço de folha pula do pé para todo lado, e não só para onde a bala vai.
  times(Math.round(16 * big), () => {
    const d = dome(rand, -0.5, 0.9);
    const v = 0.6 + rand() * 1.6;
    const s = 0.02 + rand() * 0.026;
    chips.add('rock', { x: at.x, y: at.y, z: at.z, vx: d[0] * v + way.x * 0.6, vy: d[1] * v + 0.9, vz: d[2] * v + way.z * 0.6, size: [s * 1.9, 0.002, s], ...rgb(shade(color, 0.9 + rand() * 0.9)), spin: 3, bounce: 0.05 }, now - age, now);
  });
  dots.add('puff', now, { x: at.x, y: at.y, z: at.z, vx: way.x, vy: 0.1, vz: way.z, life: 0.5, size: 0.1, grow: 0.35, drag: 4, ...rgb(powder(color, 0.2)), alpha: 0.2, trail: 0.05 }, age);
}

const BOUNCE = new THREE.Vector3();
const AXIS = new THREE.Vector3();
