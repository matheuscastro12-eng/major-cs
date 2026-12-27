// Churrasco: cada carne tem dois lados e um ponto pedido. Vira quando o lado chega no ponto, serve quando o outro chega.
import { makeRng, shuffle } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import type { GameResult, GameSetup } from './types.ts';

export type PointId = 'rare' | 'mrare' | 'medium' | 'mwell' | 'well';
/** Quanto calor cada ponto pede por lado. */
export const POINTS: Record<PointId, number> = { rare: 0.32, mrare: 0.45, medium: 0.58, mwell: 0.71, well: 0.84 };
const POINT_IDS = Object.keys(POINTS) as PointId[];
/** Daqui para cima o lado virou carvão. */
export const BURN = 1.12;
const MAX_GUESTS = 6;
const FLARE = { boost: 2.3, secs: 3.4 };
const COOL = { slow: 0.3, secs: 3.2 };
/** O corte especial: mais fino, cozinha mais rápido e pesa o dobro. */
export const SPECIAL = { speed: 1.25, weight: 2 };
const SHY_WEIGHT = 1.5;

export interface Order {
  id: string;
  nick: string;
  point: PointId;
  target: number;
  /** Calor por segundo. */
  rate: number;
  /** Segundo em que a carne vai para a grelha. */
  at: number;
  /** Está de cara fechada: só diz o ponto depois que a carne vira. */
  shy: boolean;
}
export interface Flare { at: number; slot: number }
export interface Churrasco {
  orders: Order[];
  /** Folga para cada lado do ponto. */
  tol: number;
  flares: Flare[];
  cools: number;
  /** No nível fácil a carne avisa que chegou. */
  hint: boolean;
  /** A dificuldade, de 0 a 1: no fácil a nota pede mais capricho. */
  hard: number;
}
export interface Steak { sides: [number, number]; side: 0 | 1; state: 'wait' | 'on' | 'served' | 'burnt' }
export interface Fire { t: number; steaks: Steak[]; cooling: number; cools: number; special: string | null }
export type Grade = 'perfect' | 'good' | 'under' | 'over' | 'burnt';
export type FireEvent = { kind: 'on' | 'burnt' | 'flare'; slot: number };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function create(setup: GameSetup): Churrasco {
  const rng = makeRng(hashSeed(`${setup.seed}-churrasco`)), hard = clamp01(setup.difficulty), guests = setup.guests.slice(0, MAX_GUESTS);
  const deck: PointId[] = [];
  while (deck.length < guests.length) deck.push(...shuffle(rng, POINT_IDS));
  // Quem menos gosta chega de cara fechada. Sem ninguém conhecido, a sorte diz quem é.
  const known = guests.filter((g) => g.taste !== null).sort((a, b) => a.taste! - b.taste!)[0], shy = known ?? guests[Math.floor(rng() * guests.length)];
  const turns = shuffle(rng, guests.map((_, i) => i)), gap = 2.3 - hard * 0.9;
  const orders = guests.map((g, i): Order => ({
    id: g.id, nick: g.nick, point: deck[i], target: POINTS[deck[i]], rate: (0.054 + hard * 0.04) * (0.88 + rng() * 0.24), at: 0.4 + turns.indexOf(i) * gap, shy: g.id === shy?.id,
  }));
  const count = 1 + Math.round(hard * 2);
  const flares = orders.length ? Array.from({ length: count }, (_, i): Flare => ({ at: 6 + i * (7 - hard * 2) + rng() * 3, slot: Math.floor(rng() * orders.length) })) : [];
  return { orders, tol: 0.05 - hard * 0.02, flares, cools: hard > 0.66 ? 1 : 2, hint: hard < 0.34, hard };
}

export const light = (game: Churrasco, special: string | null): Fire => ({
  t: 0, steaks: game.orders.map(() => ({ sides: [0, 0], side: 0, state: 'wait' })), cooling: 0, cools: game.cools, special,
});

export const flaring = (game: Churrasco, fire: Fire, slot: number): boolean => game.flares.some((f) => f.slot === slot && fire.t >= f.at && fire.t < f.at + FLARE.secs);
/** O ponto que a pessoa já contou. */
export const told = (game: Churrasco, fire: Fire | null, special: string | null, slot: number): boolean => {
  const o = game.orders[slot];
  return !o.shy || special === o.id || (!!fire && (fire.steaks[slot].side === 1 || over(fire.steaks[slot])));
};
const over = (s: Steak) => s.state === 'served' || s.state === 'burnt';
export const finished = (fire: Fire): boolean => fire.steaks.every(over);
/** O lado de baixo está dentro da marca. */
export const ready = (game: Churrasco, fire: Fire, slot: number): boolean => {
  const s = fire.steaks[slot];
  return s.state === 'on' && Math.abs(s.sides[s.side] - game.orders[slot].target) <= game.tol;
};

/** Passa o tempo na brasa. Muda `fire` no lugar e conta o que aconteceu. */
export function step(game: Churrasco, fire: Fire, dt: number): FireEvent[] {
  const events: FireEvent[] = [], from = fire.t;
  fire.t += dt;
  for (const f of game.flares) if (f.at > from && f.at <= fire.t && fire.steaks[f.slot].state === 'on') events.push({ kind: 'flare', slot: f.slot });
  const slow = fire.cooling > 0 ? COOL.slow : 1;
  fire.cooling = Math.max(0, fire.cooling - dt);
  fire.steaks.forEach((s, slot) => {
    const o = game.orders[slot];
    if (s.state === 'wait' && fire.t >= o.at) {
      s.state = 'on';
      events.push({ kind: 'on', slot });
    } else if (s.state === 'on') {
      s.sides[s.side] += o.rate * dt * slow * (fire.special === o.id ? SPECIAL.speed : 1) * (slow === 1 && flaring(game, fire, slot) ? FLARE.boost : 1);
      if (s.sides[s.side] >= BURN) {
        s.sides[s.side] = BURN;
        s.state = 'burnt';
        events.push({ kind: 'burnt', slot });
      }
    }
  });
  return events;
}
export function tap(fire: Fire, slot: number): 'flip' | 'serve' | null {
  const s = fire.steaks[slot];
  if (s?.state !== 'on') return null;
  if (s.side === 0) {
    s.side = 1;
    return 'flip';
  }
  s.state = 'served';
  return 'serve';
}
/** Joga água na brasa: tudo cozinha devagar por uns segundos, e a labareda apaga. */
export function cool(fire: Fire): boolean {
  if (!fire.cools || fire.cooling > 0) return false;
  fire.cools--;
  fire.cooling = COOL.secs;
  return true;
}

export function quality(game: Churrasco, fire: Fire, slot: number): number {
  const s = fire.steaks[slot], { target } = game.orders[slot];
  if (s.state !== 'served') return 0;
  const side = (v: number) => clamp01(1 - Math.max(0, Math.abs(v - target) - game.tol) / 0.24);
  return (side(s.sides[0]) + side(s.sides[1])) / 2;
}
export function gradeOf(game: Churrasco, fire: Fire, slot: number): Grade {
  const s = fire.steaks[slot], q = quality(game, fire, slot);
  if (s.state === 'burnt') return 'burnt';
  if (q >= 0.95) return 'perfect';
  if (q >= 0.7) return 'good';
  return s.sides[0] + s.sides[1] < game.orders[slot].target * 2 ? 'under' : 'over';
}

export function score(game: Churrasco, fire: Fire): GameResult {
  const all = game.orders.map((o, i) => ({ o, q: quality(game, fire, i), grade: gradeOf(game, fire, i), w: (o.shy ? SHY_WEIGHT : 1) * (fire.special === o.id ? SPECIAL.weight : 1) }));
  const sum = all.reduce((n, x) => n + x.w, 0), mean = sum ? all.reduce((n, x) => n + x.q * x.w, 0) / sum : 0;
  const stars = all.filter((x) => x.grade === 'perfect').map((x) => x.o.id), cold = all.filter((x) => x.q < 0.35).map((x) => x.o.id);
  const shy = all.find((x) => x.o.shy), burnt = all.find((x) => x.grade === 'burnt'), best = [...all].sort((a, b) => b.q - a.q)[0];
  const story = all.length > 1 && stars.length === all.length ? { key: 'offgame.churrasco.story.feast' }
    : shy && shy.q >= 0.7 ? { key: 'offgame.churrasco.story.shy', params: { nick: shy.o.nick } }
    : burnt ? { key: 'offgame.churrasco.story.burnt', params: { nick: burnt.o.nick } }
    : best ? { key: 'offgame.churrasco.story.plain', params: { nick: best.o.nick } } : undefined;
  return { score: grade(mean, 4.1 - 1.7 * game.hard), stars, cold, ...(story && { story }) };
}
