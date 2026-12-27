// Corrida de kart com o elenco. Regra pura: a mesma semente e os mesmos comandos dão a mesma corrida, em passos fixos.
import { makeRng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import type { GameResult, GameSetup } from './types.ts';

export const STEP = 1 / 60;
export const LAPS = 2;
/** Metros de cada pedaço da pista. */
export const SEG = 4;
/** Segundos de luz vermelha antes da largada. */
export const LIGHTS = 3;
const SEGS = 132;
const TOP = 26;
/** Quem não chega até aqui é classificado onde estiver. */
const LIMIT = 75;
const TURBO = 1.7;
const LONG = 3.4;
const WIDE = 0.36;

export interface KartTrack {
  /** Curva de cada pedaço, de -1 (esquerda) a 1 (direita). */
  bend: number[];
  /** Altura do chão, em metros. */
  rise: number[];
  length: number;
}
export interface Kart {
  id: string;
  /** Metros andados desde a linha. Quem larga atrás começa no negativo. */
  s: number;
  /** -1 e 1 são as beiradas da pista. */
  x: number;
  vx: number;
  v: number;
  /** Segundos que faltam de turbo e de rodada. */
  boost: number;
  spin: number;
  /** 0 a 1. Cheia, solta um turbo. */
  charge: number;
  /** Segundos de raiva de você: vem para cima. */
  anger: number;
  pace: number;
  lane: number;
  nextBoost: number;
}
export type KartEvent =
  | { kind: 'go' | 'early' | 'perfect' | 'turbo' | 'ready' | 'lap' | 'finish' | 'wall' }
  /** Você passou alguém ou alguém passou você. */
  | { kind: 'pass' | 'passed'; id: string }
  /** `shove`: você tirou a pessoa da pista. `tap`: encostada leve. `payback`: o troco. */
  | { kind: 'shove' | 'tap' | 'payback'; id: string }
  | { kind: 'tangle'; id: string; other: string };
export interface Race {
  setup: GameSetup;
  track: KartTrack;
  /** O primeiro é você. */
  karts: Kart[];
  /** Negativo enquanto as luzes estão acesas. */
  t: number;
  order: string[];
  over: boolean;
  shoves: Record<string, number>;
  paybacks: Record<string, number>;
  /** Trocas de posição com cada um: é o duelo. */
  duels: Record<string, number>;
  passes: number;
  turbos: number;
  tangleAt: number;
  tangle: [string, string] | null;
  stalled: number;
  turboHeld: boolean;
  touched: number;
}
export interface KartInput {
  /** -1 (esquerda) a 1 (direita). */
  steer: number;
  turbo: boolean;
}

export const ME = 'me';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const at = (list: number[], s: number) => {
  const p = (((s / SEG) % SEGS) + SEGS) % SEGS, i = Math.floor(p);
  return list[i] + (list[(i + 1) % SEGS] - list[i]) * (p - i);
};
export const bendAt = (track: KartTrack, s: number) => at(track.bend, s);
export const riseAt = (track: KartTrack, s: number) => at(track.rise, s);

function layTrack(rng: () => number, difficulty: number): KartTrack {
  const bend = Array<number>(SEGS).fill(0);
  // Reta na largada e na chegada; no meio, curvas para lados que não se repetem mais de duas vezes.
  let i = 13, side = rng() < 0.5 ? 1 : -1, same = 0;
  while (i < SEGS - 20) {
    const size = 11 + Math.floor(rng() * 9), k = (0.42 + 0.3 * rng() + 0.28 * difficulty) * side;
    for (let j = 0; j < size && i + j < SEGS - 10; j++) bend[i + j] = k * Math.min(1, Math.sin((Math.PI * (j + 0.5)) / size) * 1.5);
    i += size + 3 + Math.floor(rng() * 5);
    if (same || rng() < 0.7) { side = -side; same = 0; } else same = 1;
  }
  const a = rng() * 6.28, b = rng() * 6.28, turn = (Math.PI * 2) / SEGS;
  const rise = bend.map((_, n) => 2.1 * Math.sin(2 * turn * n + a) + 1.1 * Math.sin(5 * turn * n + b));
  return { bend, rise, length: SEGS * SEG };
}

export function create(setup: GameSetup): Race {
  const rng = makeRng(hashSeed(`kart-${setup.seed}`)), hard = clamp(setup.difficulty, 0, 1);
  const kart = (id: string, s: number, x: number): Kart => ({ id, s, x, vx: 0, v: 0, boost: 0, spin: 0, charge: 0, anger: 0, pace: 1, lane: 0, nextBoost: 0 });
  // Quem gosta de kart anda um pouco mais. Sem gosto conhecido, a semente decide.
  const rivals = setup.guests.map((g) => ({ g, pace: 0.93 + 0.055 * hard + 0.03 * (g.taste ?? rng()) + 0.02 * rng(), lane: rng() * 0.7 - 0.35, nextBoost: 5 + rng() * 9 }))
    .sort((a, b) => b.pace - a.pace);
  const karts = [kart(ME, -4 - rivals.length * 4.5, rivals.length % 2 ? 0.42 : -0.42)];
  rivals.forEach((r, i) => karts.push({ ...kart(r.g.id, -4 - i * 4.5, i % 2 ? 0.42 : -0.42), pace: r.pace, lane: r.lane, nextBoost: r.nextBoost }));
  return {
    setup, track: layTrack(rng, hard), karts, t: -LIGHTS, order: [], over: false, shoves: {}, paybacks: {}, duels: {}, passes: 0, turbos: 0,
    tangleAt: 0.42 + rng() * 0.2, tangle: null, stalled: 0, turboHeld: false, touched: 0,
  };
}

/** Do primeiro ao último agora: quem já cruzou a linha, na ordem em que cruzou, e depois quem está mais à frente. */
export const standings = (race: Race): string[] => [
  ...race.order,
  ...race.karts.filter((k) => !race.order.includes(k.id)).sort((a, b) => b.s - a.s).map((k) => k.id),
];
export const placeOf = (race: Race, id = ME) => standings(race).indexOf(id) + 1;
export const lapOf = (race: Race) => clamp(Math.floor(race.karts[0].s / race.track.length) + 1, 1, LAPS);

const turn = (k: Kart, target: number, rate: number, dt: number) => { k.x += clamp(target - k.x, -rate * dt, rate * dt); };

function moveRival(race: Race, k: Kart, dt: number): void {
  const me = race.karts[0], gap = k.s - me.s;
  k.anger = Math.max(0, k.anger - dt);
  k.nextBoost -= dt;
  if (k.nextBoost <= 0 && Math.abs(bendAt(race.track, k.s)) < 0.4) { k.boost = 1.2; k.nextBoost = 9 + 5 * k.pace; }
  const ahead = bendAt(race.track, k.s + 14);
  let target = clamp(ahead * 0.7 + k.lane, -0.8, 0.8), rate = 0.85;
  if (k.anger > 0 && Math.abs(gap) < 16) { target = me.x; rate = 1.25; }
  else for (const o of race.karts) {
    // Alguém mais lento na frente: sai para o lado que tem mais pista.
    if (o !== k && o.s > k.s && o.s - k.s < 11 && Math.abs(o.x - k.x) < WIDE + 0.1 && o.v < k.v + 1.5) target = o.x > 0 ? o.x - 0.55 : o.x + 0.55;
  }
  if (k.spin <= 0) turn(k, target, rate, dt);
  // O pelotão não se desfaz: quem disparou alivia, quem ficou aperta.
  const pack = gap > 0 ? 1 - 0.05 * Math.min(1, gap / 30) : 1 + (0.05 + 0.025 * race.setup.difficulty) * Math.min(1, -gap / 22), angry = k.anger > 0 && gap < 0 ? 1.06 : 1;
  drive(k, TOP * k.pace * pack * angry * (1 - 0.05 * Math.abs(bendAt(race.track, k.s))), dt);
}

function drive(k: Kart, cruise: number, dt: number): void {
  k.boost = Math.max(0, k.boost - dt);
  k.spin = Math.max(0, k.spin - dt);
  const top = cruise * (k.boost > 0 ? 1.3 : 1) * (Math.abs(k.x) > 1.02 ? 0.55 : 1) * (k.spin > 0 ? 0.35 : 1);
  k.v += (top - k.v) * Math.min(1, (k.v < top ? (k.boost > 0 ? 2.4 : 0.95) : 2.3) * dt);
  k.s += k.v * dt;
}

/** Quanto a curva joga o kart para fora, na velocidade em que ele está. */
const outward = (race: Race, k: Kart) => bendAt(race.track, k.s) * 1.12 * (k.v / TOP) ** 2;

function moveMe(race: Race, input: KartInput, dt: number, events: KartEvent[]): void {
  const me = race.karts[0], bend = bendAt(race.track, me.s), steer = me.spin > 0 ? 0 : clamp(input.steer, -1, 1);
  if (steer) race.touched += dt;
  const press = input.turbo && !race.turboHeld;
  if (press && me.charge >= 1 && me.spin <= 0) {
    me.boost = TURBO; me.charge = 0; race.turbos++;
    events.push({ kind: 'turbo' });
  }
  // O volante tem peso: o kart demora um instante para obedecer, e a curva empurra para fora.
  me.vx += (steer * 1.95 - me.vx) * Math.min(1, 7 * dt);
  me.x += (me.vx - outward(race, me)) * dt;
  if (Math.abs(me.x) > 1.7) {
    if (me.v > 12 && Math.abs(me.vx) > 0.2) events.push({ kind: 'wall' });
    me.x = Math.sign(me.x) * 1.7; me.vx = 0; me.v *= 1 - 0.8 * dt;
  }
  const full = me.charge >= 1, tow = race.karts.some((k) => k !== me && k.s - me.s > LONG && k.s - me.s < 17 && Math.abs(k.x - me.x) < 0.38);
  const inside = me.x * Math.sign(bend), apex = Math.abs(bend) > 0.35 && inside > 0.4 && inside < 1.02;
  if (me.v > 12) me.charge = Math.min(1, me.charge + dt * (0.025 + (tow ? 0.4 : 0) + (apex ? 0.3 : 0)));
  if (!full && me.charge >= 1) events.push({ kind: 'ready' });
  race.stalled = Math.max(0, race.stalled - dt);
  drive(me, race.stalled > 0 ? 3 : TOP * (tow ? 1.035 : 1) * (1 - 0.03 * Math.abs(me.vx)), dt);
}

/** Batida entre você e alguém. Encostar segura os dois; entrar com força tira a pessoa da pista, e ela lembra. */
function clash(race: Race, k: Kart, events: KartEvent[]): void {
  const me = race.karts[0], ds = k.s - me.s, dx = k.x - me.x;
  if (Math.abs(ds) >= LONG || Math.abs(dx) >= WIDE || me.spin > 0 || k.spin > 0.2) return;
  const side = Math.sign(dx) || 1;
  if (k.anger > 0 && ds < 1.5 && race.paybacks[k.id] !== race.shoves[k.id]) {
    race.paybacks[k.id] = race.shoves[k.id];
    k.anger = 0;
    me.spin = 0.75; me.vx = -side * 1.5; me.boost = 0;
    events.push({ kind: 'payback', id: k.id });
    return;
  }
  // No bolo da largada ninguém roda.
  const push = race.t > 3 && ds > 2.2 && Math.abs(dx) < 0.3 && me.v - k.v > (me.boost > 0 ? 6 : 8), slam = race.t > 3 && Math.abs(ds) < 2.4 && (me.vx - outward(race, me)) * side > 1.5;
  // Quem acabou de rodar ainda está se ajeitando: encostar de novo é só encostar.
  if ((push || slam) && k.anger < 11) {
    race.shoves[k.id] = (race.shoves[k.id] ?? 0) + 1;
    k.spin = 1.2; k.x = clamp(k.x + side * 0.5, -1.4, 1.4); k.anger = 14; k.boost = 0;
    me.v *= 0.93; me.vx *= -0.3;
    events.push({ kind: 'shove', id: k.id });
  } else {
    const hard = Math.abs(me.v - k.v) > 1.5 || Math.abs(me.vx) > 0.5;
    if (ds > LONG * 0.6) me.v = Math.min(me.v, k.v * 0.97);
    else { me.x -= side * 0.03; k.x += side * 0.03; me.vx = -side * 0.35; }
    if (hard) events.push({ kind: 'tap', id: k.id });
  }
}

/** Uma vez por corrida, dois do elenco se enroscam na sua frente e alguém fica atravessado na pista. */
function tangle(race: Race, events: KartEvent[]): void {
  const me = race.karts[0], total = race.track.length * LAPS;
  if (race.tangle || race.karts.length < 3 || me.s < total * race.tangleAt) return;
  const pair = race.setup.pair, near = race.karts.slice(1).filter((k) => !race.order.includes(k.id))
    .sort((a, b) => Math.abs(a.s - me.s - 30) - Math.abs(b.s - me.s - 30));
  if (near.length < 2) return;
  const [a, b] = pair && pair.every((id) => near.some((k) => k.id === id)) ? pair.map((id) => near.find((k) => k.id === id)!) : near;
  a.spin = 1.5; a.x *= 0.3; b.spin = 0.6; b.x = clamp(b.x + (b.x > a.x ? 0.4 : -0.4), -1.2, 1.2);
  race.tangle = [a.id, b.id];
  events.push({ kind: 'tangle', id: a.id, other: b.id });
}

/** Anda um passo fixo (STEP). Muda `race` no lugar e conta o que aconteceu. */
export function step(race: Race, input: KartInput): KartEvent[] {
  const events: KartEvent[] = [], dt = STEP, me = race.karts[0];
  if (race.over) return events;
  const before = race.t;
  race.t += dt;
  // Turbo na luz: no verde, sai na frente; antes dele, o motor afoga.
  const press = input.turbo && !race.turboHeld;
  if (press && race.t < 0 && race.t > -0.9 && !race.stalled) { race.stalled = 1.1; events.push({ kind: 'early' }); }
  if (press && race.t >= 0 && race.t < 0.45 && !race.stalled && me.boost <= 0) { me.boost = 1.2; me.v = 9; events.push({ kind: 'perfect' }); }
  if (before < 0 && race.t >= 0) events.push({ kind: 'go' });
  if (race.t < 0) { race.turboHeld = input.turbo; return events; }

  const ranks = new Map(race.karts.map((k) => [k.id, k.s > me.s])), lap = lapOf(race);
  moveMe(race, input, dt, events);
  for (const k of race.karts.slice(1)) moveRival(race, k, dt);
  for (const k of race.karts.slice(1)) clash(race, k, events);
  race.turboHeld = input.turbo;
  tangle(race, events);
  for (const k of race.karts.slice(1)) {
    const ahead = k.s > me.s;
    if (ahead === ranks.get(k.id) || race.order.includes(k.id)) continue;
    race.duels[k.id] = (race.duels[k.id] ?? 0) + 1;
    if (!ahead) race.passes++;
    events.push({ kind: ahead ? 'passed' : 'pass', id: k.id });
  }
  if (lapOf(race) > lap) events.push({ kind: 'lap' });
  const end = race.track.length * LAPS;
  for (const k of [...race.karts].sort((a, b) => b.s - a.s)) if (k.s >= end && !race.order.includes(k.id)) race.order.push(k.id);
  if (me.s >= end || race.t > LIMIT) { race.order = standings(race); race.over = true; events.push({ kind: 'finish' }); }
  return events;
}

/** Correr bem aproxima; tirar gente da pista dá posição e cobra na convivência. */
export function score(race: Race): GameResult {
  const guests = race.setup.guests, nick = (id: string) => guests.find((g) => g.id === id)?.nick ?? id;
  const order = standings(race), place = order.indexOf(ME) + 1, field = Math.max(1, race.karts.length - 1);
  const shoved = Object.entries(race.shoves).sort((a, b) => b[1] - a[1]), shoves = shoved.reduce((sum, [, n]) => sum + n, 0);
  // Sem pegar no volante não houve corrida com ninguém.
  const drove = Math.min(1, race.touched / 4);
  const fun = Math.min(1, (race.passes + race.turbos * 0.7) / 5);
  const quality = drove * (0.12 + 0.5 * (1 - (place - 1) / field) + 0.38 * fun) * Math.max(0.5, 1 - 0.1 * Math.max(0, shoves - 1));
  const [rival, swaps] = Object.entries(race.duels).sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const grudge = shoved.filter(([, n]) => n >= 2).map(([id]) => id), best = order.find((id) => id !== ME);
  const cold = [...new Set([...grudge, ...(race.tangle && !shoves ? [race.tangle[0]] : [])])];
  const stars = [...new Set([best, swaps >= 3 ? rival : null])].filter((id): id is string => !!id && !cold.includes(id) && !race.shoves[id]);
  const story: GameResult['story'] = shoved.length && shoved[0][1] >= 2 ? { key: 'offgame.kart.story.grudge', params: { nick: nick(shoved[0][0]), n: shoved[0][1] } }
    : Object.keys(race.paybacks).length ? { key: 'offgame.kart.story.payback', params: { nick: nick(Object.keys(race.paybacks)[0]) } }
    : place === 1 ? { key: shoves ? 'offgame.kart.story.dirtyWin' : 'offgame.kart.story.win', params: { nick: nick(shoves ? shoved[0][0] : order[1] ?? '') } }
    : swaps >= 3 && rival ? { key: 'offgame.kart.story.duel', params: { nick: nick(rival), n: swaps } }
    : race.tangle ? { key: 'offgame.kart.story.tangle', params: { a: nick(race.tangle[0]), b: nick(race.tangle[1]) } }
    : best ? { key: 'offgame.kart.story.lost', params: { nick: nick(best), place } } : undefined;
  return { score: grade(quality, 1.1), stars, cold, story };
}
