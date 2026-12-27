// Boliche em duplas: três rodadas, uma pessoa abre e a outra fecha. A bola e os pinos são discos vistos de cima, em metros.
import { makeRng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import type { GameGuest, GameResult, GameSetup } from './types.ts';

export const FRAMES = 3;
export const LANE = { half: 0.525, pinsAt: 18.29, end: 20.1, ball: 0.108, pin: 0.06 };
/** Pontos da noite perfeita, e os que qualquer bola solta faz: daí para baixo ninguém se aproximou. */
export const FULL = 44;
const FLOOR = 14;
/** Segundos para jogar a bola antes de passar a vez. */
export const TURN_SECS = 14;
/** Força boa: abaixo a bola perde o rumo, acima a mão escapa. */
export const SWEET: [number, number] = [0.6, 0.84];
/** Mão trocada: com este tanto de pinos a rodada dobra; sem ele, cai pela metade. */
export const DARE_PINS = 8;
const CHARGE_SECS = 1.15, STEP = 1 / 240;
const MASS = { ball: 6.4, pin: 1.5 };

export interface Boliche {
  guests: GameGuest[];
  /** Quanto a pista puxa de lado em cada rodada, em m/s². */
  drift: number[];
  /** Balanço da mira, em radianos, para quem adora boliche. */
  sway: number;
  /** Balanços por segundo. */
  pace: number;
}
export interface Shot { x: number; angle: number; power: number }
export interface Pin { spot: number; x: number; z: number; vx: number; vz: number; /** Segundo em que caiu. */ down: number | null; /** Balançou e ficou em pé. */ wobble: number | null }
export interface Roll { t: number; ball: { x: number; z: number; vx: number; vz: number; gutter: boolean }; pins: Pin[]; drift: number; hits: number; over: boolean; left: number }
export interface Frame { balls: number[]; dare: boolean }

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function create(setup: GameSetup): Boliche {
  const rng = makeRng(hashSeed(`${setup.seed}-boliche`)), hard = clamp01(setup.difficulty), side = rng() < 0.5 ? -1 : 1;
  const pull = hard < 0.34 ? 0 : 0.03 + hard * 0.055;
  return {
    guests: setup.guests, sway: 0.009 + hard * 0.011, pace: 0.42 + hard * 0.3,
    drift: Array.from({ length: FRAMES }, (_, i) => pull * side * (i === 1 ? -1 : 1) * (0.75 + rng() * 0.5)),
  };
}

const tasteOf = (game: Boliche, id: string) => game.guests.find((g) => g.id === id)?.taste ?? 0.5;
/** 0 a 1: o tanto que falta de vontade na dupla. Treme mais e aproxima mais. */
export const stretch = (game: Boliche, pair: readonly string[]): number => (pair.length ? 1 - pair.reduce((n, id) => n + clamp01(tasteOf(game, id)), 0) / pair.length : 0);
/** Quanto a noite rende a mais para essa dupla. */
export const gain = (game: Boliche, pair: readonly string[]): number => 1 + 0.3 * stretch(game, pair);
export const swayOf = (game: Boliche, id: string, dare: boolean): number => game.sway * (1 + 0.8 * (1 - clamp01(tasteOf(game, id)))) * (dare ? 1.8 : 1);
export const aimAt = (game: Boliche, id: string, dare: boolean, t: number): number => swayOf(game, id, dare) * Math.sin(t * game.pace * 2 * Math.PI);
/** A força sobe até o fim e volta, enquanto a pessoa segura. */
export const powerAt = (held: number): number => {
  const k = (held / CHARGE_SECS) % 2;
  return k <= 1 ? k : 2 - k;
};
/** Quem joga: uma pessoa abre a rodada, a outra fecha, e na rodada seguinte trocam. */
export const thrower = (pair: readonly string[], frame: number, ball: number): string => pair[(frame + ball) % pair.length];

export const rack = (): Pin[] => {
  const pins: Pin[] = [];
  for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) pins.push({ spot: pins.length, x: (i - row / 2) * 0.305, z: LANE.pinsAt + row * 0.264, vx: 0, vz: 0, down: null, wobble: null });
  return pins;
};
export const standing = (pins: readonly Pin[]): Pin[] => pins.filter((p) => p.down === null).map((p) => ({ ...p, wobble: null }));

export function throwBall(shot: Shot, pins: readonly Pin[], drift: number): Roll {
  const power = clamp01(shot.power), speed = 5.2 + power * 3.8, slip = power > SWEET[1] ? 1 + (power - SWEET[1]) * 5 : 1, angle = shot.angle * slip;
  const max = LANE.half - LANE.ball * 0.6;
  return {
    t: 0, ball: { x: Math.min(max, Math.max(-max, shot.x)), z: 0, vx: Math.sin(angle) * speed, vz: Math.cos(angle) * speed, gutter: false },
    // Sem força a pista manda mais na bola.
    pins: standing(pins), drift: drift * (power < SWEET[0] ? 1 + (SWEET[0] - power) * 1.6 : 1), hits: 0, over: false, left: 0,
  };
}

function knock(roll: Roll, p: Pin, vx: number, vz: number): void {
  // Toque fraco: o pino balança e fica.
  if (p.down === null && Math.hypot(vx, vz) < 0.5) {
    p.wobble ??= roll.t;
    return;
  }
  p.vx = vx;
  p.vz = vz;
  if (p.down === null) {
    p.down = roll.t;
    roll.hits++;
  }
}
function tick(roll: Roll): void {
  const { ball, pins } = roll;
  roll.t += STEP;
  if (ball.z < LANE.end + 0.6) {
    if (!ball.gutter) {
      ball.vx += roll.drift * STEP;
      ball.x += ball.vx * STEP;
      if (Math.abs(ball.x) > LANE.half && ball.z < LANE.end) {
        ball.gutter = true;
        ball.x = Math.sign(ball.x) * (LANE.half + 0.1);
        ball.vx = 0;
      }
    }
    ball.z += ball.vz * STEP;
    if (!ball.gutter) for (const p of pins) {
      const dx = p.x - ball.x, dz = p.z - ball.z, d = Math.hypot(dx, dz), reach = LANE.ball + LANE.pin;
      if (d >= reach || d === 0) continue;
      const nx = dx / d, nz = dz / d, rel = (ball.vx - p.vx) * nx + (ball.vz - p.vz) * nz;
      if (rel <= 0) continue;
      const j = (1.68 * rel) / (1 / MASS.ball + 1 / MASS.pin);
      ball.vx -= (j / MASS.ball) * nx;
      ball.vz -= (j / MASS.ball) * nz;
      knock(roll, p, p.vx + (j / MASS.pin) * nx, p.vz + (j / MASS.pin) * nz);
    }
  }
  let moving = false;
  for (const p of pins) {
    if (p.down === null) continue;
    const v = Math.hypot(p.vx, p.vz);
    if (v < 0.05) continue;
    moving = true;
    p.x += p.vx * STEP;
    p.z += p.vz * STEP;
    const next = Math.max(0, v - 6 * STEP) / v;
    p.vx *= next;
    p.vz *= next;
    // A parede do lado devolve o pino para dentro.
    if (Math.abs(p.x) > 0.78 && p.x * p.vx > 0) p.vx *= -0.45;
    // Pino caindo varre mais que o próprio pé.
    for (const q of pins) {
      if (q === p || q.down !== null) continue;
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      if (d >= 0.172 || d === 0) continue;
      const nx = dx / d, nz = dz / d, rel = p.vx * nx + p.vz * nz;
      if (rel <= 0) continue;
      const push = rel * 0.78;
      p.vx -= push * nx;
      p.vz -= push * nz;
      knock(roll, q, push * nx, push * nz);
    }
  }
  if (roll.t > 9 || (ball.z >= LANE.end + 0.6 && !moving)) roll.over = true;
}
/** Anda em passos fixos: o mesmo arremesso derruba os mesmos pinos em qualquer máquina. */
export function advance(roll: Roll, dt: number): void {
  roll.left += dt;
  while (roll.left >= STEP && !roll.over) {
    roll.left -= STEP;
    tick(roll);
  }
}
export function settle(shot: Shot, pins: readonly Pin[], drift: number): Roll {
  const roll = throwBall(shot, pins, drift);
  while (!roll.over) tick(roll);
  return roll;
}

export const pinsOf = (f: Frame): number => f.balls.reduce((a, b) => a + b, 0);
export const markOf = (f: Frame): 'strike' | 'spare' | null => (f.balls[0] === 10 ? 'strike' : pinsOf(f) === 10 ? 'spare' : null);
export const closed = (f: Frame): boolean => f.balls.length === 2 || f.balls[0] === 10;
export function pointsOf(f: Frame): number {
  const mark = markOf(f), base = pinsOf(f) + (mark === 'strike' ? 5 : mark === 'spare' ? 3 : 0);
  return !f.dare || !closed(f) ? base : pinsOf(f) >= DARE_PINS ? base * 2 : Math.floor(base / 2);
}
export const totalOf = (frames: readonly Frame[]): number => frames.reduce((n, f) => n + pointsOf(f), 0);

/** As outras duplas, montadas com quem sobrou. Sem par, a pessoa joga com o técnico (null). */
export function otherPairs(game: Boliche, setup: GameSetup, pair: readonly string[]): { pair: [string, string | null]; points: number }[] {
  const rest = game.guests.filter((g) => !pair.includes(g.id)).map((g) => g.id), out: { pair: [string, string | null]; points: number }[] = [];
  for (let i = 0; i < rest.length; i += 2) {
    const two: [string, string | null] = [rest[i], rest[i + 1] ?? null], rng = makeRng(hashSeed(`${setup.seed}-boliche-${two.join('-')}`));
    out.push({ pair: two, points: Array.from({ length: FRAMES }, () => 7 + Math.floor(rng() * (5 + clamp01(setup.difficulty) * 4))).reduce((a, b) => a + b, 0) });
  }
  return out;
}

export function score(game: Boliche, setup: GameSetup, pair: readonly string[], frames: readonly Frame[]): GameResult {
  const total = totalOf(frames), rate = clamp01((total * gain(game, pair) - FLOOR) / (FULL - FLOOR)), others = otherPairs(game, setup, pair), won = others.every((o) => total > o.points);
  const nick = (id: string | undefined) => game.guests.find((g) => g.id === id)?.nick ?? '', params = { a: nick(pair[0]), b: nick(pair[1] ?? pair[0]) };
  const value = grade(rate, setup.difficulty < 0.34 ? 3.4 : 2.4 - 1.1 * clamp01(setup.difficulty)), good = value >= 0.7, cold = value < 0.5;
  return {
    score: value, stars: good ? [...pair] : [], cold: cold ? [...pair] : [],
    story: { key: `offgame.boliche.story.${cold ? 'cold' : won && others.length ? 'win' : 'close'}`, params },
  };
}
