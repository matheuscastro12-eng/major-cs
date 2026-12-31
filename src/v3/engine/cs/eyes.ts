// Para onde cada um olha: o que o time acabou de ver, o ângulo que segura, a quina que está para abrir, ou só o caminho.
import { speedOf } from './body.ts';
import { turn } from './ground.ts';
import type { Watch } from './ground.ts';
import { eyeHeight } from './guns.ts';
import { between, gauss, gunOf, opposite, roll } from './state.ts';
import type { Bot, Sim, Stage } from './state.ts';
import * as exact from '../exact.ts';

/** Olha para um ponto do mundo, e o acompanha enquanto anda. */
export function lookAt(b: Bot, x: number, y: number, z: number, until: number): void {
  b.lookX = x;
  b.lookY = y;
  b.lookZ = z;
  b.lookUntil = until;
}

/** Longe o bastante para o ângulo não mudar enquanto o corpo anda. */
const FAR = 400;
/** Segura o ângulo, e não um ponto: a mira fica parada na tela e o cenário é que passa. */
export function face(b: Bot, yaw: number, pitch: number, until: number): void {
  lookAt(b, b.x + exact.sin(yaw) * FAR, b.y + eyeHeight(b.low) + exact.tan(pitch) * FAR, b.z + exact.cos(yaw) * FAR, until);
}

/** Por onde um inimigo naquele ponto apareceria para mim: a primeira célula do caminho dele que eu vejo. */
export function intercept(st: Stage, b: Bot, from: number): number {
  const w = st.world;
  const near = w.local(b.goal);
  let node = w.nodeOf[from];
  const field = near[node] < Infinity ? near : w.field(b.mark);
  for (let k = 0; k < 90; k++) {
    const c = w.nodeCell[node];
    if (w.maySee(b.cell, c)) return c;
    const next = w.onward(field, node);
    if (next === node) return -1;
    node = next;
  }
  return -1;
}

/** Por onde o outro lado aparece para quem está naquela célula: o primeiro ponto à vista de cada caminho comum até o meu destino. */
function openings(st: Stage, b: Bot, from: number): Watch[] {
  const w = st.world;
  const list: Watch[] = [];
  for (const { weight, cells } of st.ground.roads(w.landmarkOf(b.mark), opposite(b))) {
    for (let i = 0; i < cells.length; i += 2) {
      const cell = cells[i];
      if (!w.maySee(from, cell)) continue;
      const same = list.find((p) => w.gap(p.cell, cell) < 2.5);
      if (same) same.weight += weight;
      else list.push({ x: w.cellX(cell), y: w.cellY(cell) + 1.62, z: w.cellZ(cell), weight, cell });
      break;
    }
  }
  return list;
}

/** Quem segura um ângulo só larga ele por um aviso de até aqui, em metros. */
const DISTRACT_M = 14;

export function gaze(st: Stage, s: Sim, b: Bot): void {
  const w = st.world;
  const moving = (b.mode === 'go' || b.mode === 'pace' || b.mode === 'toss') && speedOf(b) > 0.8;
  // A quina que está abrindo vem antes de tudo: a mira já chega na altura da cabeça de quem costuma ficar ali.
  if (b.peek) {
    lookAt(b, b.peek.x, b.peek.y - 0.04, b.peek.z, s.t + 0.15);
    return scope(s, b, moving);
  }
  if (s.t < b.lookUntil) return scope(s, b, moving);
  if (notice(st, s, b, moving)) return scope(s, b, moving);
  if (!moving) {
    const list = b.arrived && b.watch.length && b.mode !== 'toss' ? b.watch : [...openings(st, b, b.cell), ...st.ground.posts(w.landmarkOf(b.cell), opposite(b)).filter((p) => w.maySee(b.cell, p.cell))];
    const at = choose(s, list);
    if (at) lookAt(b, at.x, at.y - 0.03, at.z, s.t + (at === list[0] ? between(s, 2.5, 7) : between(s, 0.45, 1.1)));
    else face(b, b.yaw + roll(s) * 1.6 - 0.8, 0, s.t + between(s, 1, 2.5));
    return scope(s, b, moving);
  }
  if (b.hand === 'gun') return sweep(st, s, b);
  // De faca ou com a granada na mão ele olha para onde corre, e de vez em quando espia de lado.
  const heading = exact.atan2(b.vx, b.vz);
  if (roll(s) < 0.1) face(b, heading + (roll(s) < 0.5 ? -1 : 1) * between(s, 0.5, 1.9), 0, s.t + between(s, 0.25, 0.55));
  else face(b, heading + gauss(s) * 0.12, gauss(s) * 0.03, s.t + between(s, 0.15, 0.4));
}

/** O que o time acabou de ver ou ouvir. Quem já segura um ângulo só se vira para o que está perto ou à vista. */
function notice(st: Stage, s: Sim, b: Bot, moving: boolean): boolean {
  const w = st.world;
  const posted = !moving && b.arrived && b.watch.length > 0;
  let fresh = -1;
  let best = 0.35;
  for (const e of s.bots) {
    const k = s.know[b.side][e.i];
    if (!k || !e.alive || e.side === b.side) continue;
    const age = s.t - k.t;
    const d = exact.hypot(k.x - b.x, k.z - b.z);
    if (age > (posted ? 2 : 6) || d > 48 || (posted && d > DISTRACT_M && !w.maySee(b.cell, k.cell))) continue;
    const score = (k.seen ? 1.2 : 0.8) * (1 - age / 7) * (1.2 - d / 60) * (0.7 + roll(s) * 0.6);
    if (score > best) [best, fresh] = [score, e.i];
  }
  if (fresh < 0) return false;
  const k = s.know[b.side][fresh]!;
  const c = w.maySee(b.cell, k.cell) ? k.cell : intercept(st, b, k.cell);
  if (c < 0) return false;
  const there = c === k.cell;
  lookAt(b, there ? k.x : w.cellX(c), (there ? k.y : w.cellY(c)) + 1.58, there ? k.z : w.cellZ(c), s.t + between(s, 0.5, 1.3));
  return true;
}

/** Andando com a arma na mão: a mira vai na frente, no canto que está para abrir, e o corpo passa de lado. */
function sweep(st: Stage, s: Sim, b: Bot): void {
  const w = st.world;
  const { vx, vz } = b;
  const soon = Math.max(0, w.below(b.x + vx * 0.55, b.z + vz * 0.55, b.y, 0.8));
  const heading = exact.atan2(vx, vz);
  let pick: Watch | null = null;
  let top = 0.012;
  // Na retomada o perigo está em volta da bomba; antes dela, vem pelos caminhos.
  const retake = b.side === 'CT' && s.bomb?.planted;
  const corners = retake ? st.ground.posts(w.landmarkOf(s.bomb!.cell), 'TR').map((p) => ({ ...p, weight: p.weight * 6 })) : openings(st, b, soon);
  for (const p of [...st.ground.posts(w.landmarkOf(b.cell), opposite(b)), ...corners]) {
    const later = w.maySee(soon, p.cell);
    const now = w.maySee(b.cell, p.cell);
    if (!later && !now) continue;
    const [dx, dz] = [p.x - b.x, p.z - b.z];
    const d = exact.hypot(dx, dz);
    if (d < 2.5 || d > 52) continue;
    const yaw = exact.atan2(dx, dz);
    const side = Math.abs(turn(yaw - heading));
    const score = p.weight * (later && !now ? 1.6 : later ? 1 : 0.45) * (side < 0.5 ? 1 : side < 1.4 ? 1.1 : side < 2.2 ? 0.55 : 0.03)
      * (d < 7 ? 0.8 : d < 32 ? 1 : 0.6) * (0.5 + roll(s)) / (1 + Math.abs(turn(yaw - b.yaw)) * 0.5);
    if (score > top) [top, pick] = [score, p];
  }
  const dwell = between(s, 0.3, 0.9);
  if (!pick) {
    // Nada para conferir: olha para onde vai, com um desvio de quem está passeando.
    return face(b, heading + (roll(s) - 0.5) * (roll(s) < 0.25 ? 1.8 : 0.5), -0.02, s.t + dwell);
  }
  // Metade das vezes a mira gruda na quina e gira com o passo dele; na outra, já para no ângulo do meio do intervalo.
  if (roll(s) < TRACK) return lookAt(b, pick.x, pick.y - 0.04, pick.z, s.t + dwell);
  const [dx, dz] = [pick.x - b.x - vx * dwell * 0.5, pick.z - b.z - vz * dwell * 0.5];
  face(b, exact.atan2(dx, dz), exact.atan2(pick.y - 0.04 - b.y - eyeHeight(b.low), Math.max(2, exact.hypot(dx, dz))), s.t + dwell);
}

/** Parte das olhadas de quem anda em que a mira acompanha a quina. */
const TRACK = 0.55;

/** Sorteia para onde olhar. O primeiro ponto é o principal e leva quase todo o tempo. */
const MAIN = 9;
const choose = (s: Sim, list: Watch[]): Watch | null => {
  if (!list.length) return null;
  let r = roll(s) * list.reduce((sum, p, i) => sum + p.weight * (i ? 1 : MAIN), 0);
  for (let i = 0; i < list.length; i++) {
    r -= list[i].weight * (i ? 1 : MAIN);
    if (r <= 0) return list[i];
  }
  return list[0];
};

/** Quem segura de luneta espera mirando; andando, tira. */
function scope(s: Sim, b: Bot, moving: boolean): void {
  if (!gunOf(b).scope || b.hand !== 'gun' || b.reloading) return;
  const slow = b.peek !== null && b.peek.kind !== 'wide';
  const want = (!moving || slow) && exact.hypot(b.lookX - b.x, b.lookZ - b.z) > 11;
  if (want === b.scoped) return;
  b.scoped = want;
  if (want) b.ready = Math.max(b.ready, s.t + 0.17);
}
