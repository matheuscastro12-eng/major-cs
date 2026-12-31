// Granadas: o arremesso que resolve o arco, o voo com quique, e o que cada uma faz quando abre.
import type { UtilityId } from '../../types.ts';
import { hurt, note, SMOKE_R, smoked } from './combat.ts';
import { eyeHeight } from './guns.ts';
import { turn } from './ground.ts';
import type { LineUp } from './ground.ts';
import { roll, TICK } from './state.ts';
import type { Bot, Cloud, Nade, Report, Sim, Stage, Toss } from './state.ts';
import type { EngineWorld } from './world.ts';
import * as exact from '../exact.ts';

/** Gravidade da granada no CS: dois quintos da normal. */
export const G = 8.13;
/** Parte da velocidade que sobra de cada quique. */
const BOUNCE = 0.45;
/** Arremesso cheio e médio parado, em m/s; correndo para o alvo e pulando a granada leva o embalo do corpo. */
export const SPEEDS = [17.1, 12.4];
export const RUN_SPEEDS = [17.1, 12.4, 21];
export const LEAP_SPEEDS = [20.5, 17.1, 23.5];
/** Pavio, em segundos: flash e HE abrem nele, o molotov que não achou chão estoura no ar, e a fumaça abre antes, quando para. */
const FUSE: Record<UtilityId, number> = { flash: 1.6, he: 1.6, smoke: 9, molotov: 2 };
export const SMOKE_SECONDS = 18.5;
export const FIRE_SECONDS = 7;
export const FIRE_R = 3.4;
/** Até que diferença de altura ele pega. */
const FIRE_UP = 1.3;
const HE_R = 9;
/** Tempo entre puxar o pino e a granada sair da mão. */
export const WINDUP = 0.55;

/** Quanto uma granada aguenta no ar até o alvo. */
const AIRTIME: Record<UtilityId, number> = { flash: 2.35, he: 2.35, smoke: 4.5, molotov: 1.9 };
/** A quantos metros do alvo ela ainda pode abrir. Mais longe que isso, não joga. */
const MISS: Record<UtilityId, number> = { flash: 3, he: 2.5, smoke: 2, molotov: 2 };
/** Perto o bastante para parar de procurar, e quantas vezes corrige a mira pelo que ela quicou. */
const CLOSE_M = 0.7;
const TRIES = 3;
/** Da mão ao olho, em metros. */
const REACH = 0.35;

/** Flash e HE com arco longo abrem quando chegam, como quem segura o pino. */
const fuseOf = (kind: UtilityId, flight: number): number => (kind === 'flash' || kind === 'he' ? Math.max(1.1, Math.min(2.4, flight + 0.05)) : FUSE[kind]);

type Flight = Pick<Nade, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>;
const still = (n: Flight): boolean => n.vx === 0 && n.vy === 0 && n.vz === 0;

/** Um passo do voo, com o quique do CS: reflete e guarda 45% do embalo, no chão e na parede. Devagar no chão, para. Diz no que bateu. */
function glide(w: EngineWorld, n: Flight, dt: number): 'air' | 'wall' | 'floor' {
  const [x, y, z] = [n.x + n.vx * dt, n.y + n.vy * dt - (G * dt * dt) / 2, n.z + n.vz * dt];
  const hit = w.hit(n.x, n.y, n.z, x, y, z);
  n.vy -= G * dt;
  if (hit === null) {
    n.x = x; n.y = y; n.z = z;
    return 'air';
  }
  const m = w.normal(n.x, n.y, n.z);
  const back = Math.max(0, hit - 0.05);
  n.x += (x - n.x) * back + m.x * 0.03;
  n.y += (y - n.y) * back + m.y * 0.03;
  n.z += (z - n.z) * back + m.z * 0.03;
  const into = n.vx * m.x + n.vy * m.y + n.vz * m.z;
  n.vx = (n.vx - 2 * into * m.x) * BOUNCE;
  n.vy = (n.vy - 2 * into * m.y) * BOUNCE;
  n.vz = (n.vz - 2 * into * m.z) * BOUNCE;
  if (m.y <= 0.7) return 'wall';
  if (exact.hypot(n.vx, n.vy, n.vz) < 1.3) n.vx = n.vy = n.vz = 0;
  return 'floor';
}

export interface Arc { yaw: number; pitch: number; speed: number; time: number }

/** O arco que cruza o ponto sem bater em nada no caminho, ou null. */
function arcTo(w: EngineWorld, x: number, y: number, z: number, tx: number, ty: number, tz: number, v: number, high: boolean, longest: number): Arc | null {
  const far = exact.hypot(tx - x, tz - z);
  if (far < 2.5) return null;
  const [ux, uz] = [(tx - x) / far, (tz - z) / far];
  const [sx, sz, d, h] = [x + ux * REACH, z + uz * REACH, far - REACH, ty + 0.1 - y];
  const root = exact.pow(v, 4) - G * (G * d * d + 2 * h * v * v);
  if (root < 0) return null;
  const angle = exact.atan((v * v + (high ? 1 : -1) * Math.sqrt(root)) / (G * d));
  const [along, up] = [exact.cos(angle) * v, exact.sin(angle) * v];
  const time = d / along;
  if (angle > 1.35 || time > longest) return null;
  const n = Math.min(14, Math.max(5, Math.ceil(time / 0.18)));
  let [px, py, pz] = [x, y, z];
  for (let i = 0; i <= n; i++) {
    // O último trecho para antes do chão, onde a granada quica.
    const t = (time * i) / n - (i === n ? 0.12 / v : 0);
    const [qx, qy, qz] = [sx + ux * along * t, y + up * t - (G * t * t) / 2 + (i === n ? 0.12 : 0), sz + uz * along * t];
    if (!w.clear(px, py, pz, qx, qy, qz)) return null;
    [px, py, pz] = [qx, qy, qz];
  }
  return { yaw: exact.atan2(ux, uz), pitch: angle, speed: v, time };
}

/** Sai do olho como `release` a solta e devolve onde ela abre: o mesmo voo do jogo, com cada quique. */
function opensAt(w: EngineWorld, x: number, y: number, z: number, { yaw, pitch, speed, time }: Arc, kind: UtilityId): Flight {
  const flat = exact.cos(pitch) * speed;
  const n: Flight = { x: x + exact.sin(yaw) * REACH, y, z: z + exact.cos(yaw) * REACH, vx: exact.sin(yaw) * flat, vy: exact.sin(pitch) * speed, vz: exact.cos(yaw) * flat };
  const fuse = fuseOf(kind, time);
  for (let t = TICK; ; t += TICK) {
    const met = glide(w, n, TICK);
    if (t >= fuse || (kind === 'molotov' && met === 'floor') || (kind === 'smoke' && still(n))) return n;
  }
}

/** O arremesso que abre no ponto, ou a menos de `least` metros dele. Mira nele, vê onde a granada para depois de quicar e corrige a mira. Null: daqui não chega. */
export function solveThrow(st: Stage, x: number, y: number, z: number, to: { kind: UtilityId; x: number; y: number; z: number }, speeds: number[] = SPEEDS, least = MISS[to.kind]): Arc | null {
  const w = st.world;
  let best: Arc | null = null;
  for (const v of speeds) for (const high of [false, true]) {
    let [ax, az] = [to.x, to.z];
    for (let k = 0; k < TRIES; k++) {
      const arc = arcTo(w, x, y, z, ax, to.y, az, v, high, AIRTIME[to.kind]);
      if (!arc) break;
      const end = opensAt(w, x, y, z, arc, to.kind);
      const [ex, ez] = [end.x - to.x, end.z - to.z];
      const miss = exact.hypot(ex, ez) + Math.max(0, Math.abs(end.y - to.y) - 1.5);
      if (miss < least) [best, least] = [arc, miss];
      if (miss < CLOSE_M) return arc;
      ax -= ex;
      az -= ez;
    }
  }
  return best;
}

/** Altura do olho a mais no alto do pulo. */
export const LEAP_UP = 0.6;

/** De onde ele está, parado ou pulando, a granada chega lá? */
export const reaches = (st: Stage, b: Bot, to: { kind: UtilityId; x: number; y: number; z: number }): boolean =>
  !!(solveThrow(st, b.x, b.y + eyeHeight(0), b.z, to) ?? solveThrow(st, b.x, b.y + eyeHeight(0) + LEAP_UP, b.z, to, LEAP_SPEEDS));

/** Solta a granada que está na mão. */
export function release(s: Sim, b: Bot, toss: Toss): void {
  const flat = exact.cos(toss.pitch) * toss.speed;
  const [x, y, z] = [b.x + exact.sin(toss.yaw) * REACH, b.y + eyeHeight(b.low), b.z + exact.cos(toss.yaw) * REACH];
  const n: Nade = {
    id: s.nextId++, kind: toss.kind, by: b.i, x, y, z,
    vx: exact.sin(toss.yaw) * flat, vy: exact.sin(toss.pitch) * toss.speed, vz: exact.cos(toss.yaw) * flat,
    pop: s.t + fuseOf(toss.kind, exact.hypot(toss.x - x, toss.z - z) / Math.max(1, flat)), tx: toss.x, tz: toss.z,
  };
  loose(s, b, n);
}

/** Repete um arremesso das demos: a mesma saída e a mesma velocidade abrem no mesmo lugar. Fora do ponto certo, sai da mão dele. */
export function repeat(s: Sim, b: Bot, pro: LineUp): void {
  const off = exact.hypot(b.x - pro.x, b.z - pro.z) > 0.7;
  const [x, y, z] = off ? [b.x + pro.hx - pro.x, b.y + pro.hy - pro.y, b.z + pro.hz - pro.z] : [pro.hx, pro.hy, pro.hz];
  const pop = s.t + (pro.kind === 'flash' || pro.kind === 'he' ? Math.max(0.6, pro.fly) : FUSE[pro.kind]);
  loose(s, b, { id: s.nextId++, kind: pro.kind, by: b.i, x, y, z, vx: pro.vx, vy: pro.vy, vz: pro.vz, pop, tx: pro.px, tz: pro.pz });
}

/** A granada deixa a mão: sai do bolso dele e entra no ar. */
function loose(s: Sim, b: Bot, n: Nade): void {
  const { x, y, z } = n;
  s.nades.push(n);
  const slot = b.nades.indexOf(n.kind);
  b.nades.splice(slot, 1);
  b.ripe.splice(slot, 1);
  note(s, { k: 'throw', t: s.t, by: b.i, id: n.id, kind: n.kind, x, y, z });
  note(s, { k: 'arc', t: s.t, id: n.id, kind: n.kind, x, y, z, vx: n.vx, vy: n.vy, vz: n.vz });
}

export function flyNades(st: Stage, s: Sim, dt: number, report: Report): void {
  const w = st.world;
  if (s.nades.length) {
    const flying: Nade[] = [];
    for (const n of s.nades) {
      const met = still(n) ? 'air' : glide(w, n, dt);
      if (met !== 'air') note(s, { k: 'arc', t: s.t, id: n.id, kind: n.kind, x: n.x, y: n.y, z: n.z, vx: n.vx, vy: n.vy, vz: n.vz });
      if ((n.kind === 'molotov' && met === 'floor') || (n.kind === 'smoke' && still(n)) || s.t >= n.pop) pop(st, s, n, report);
      else flying.push(n);
    }
    s.nades = flying;
  }
  if (s.smokes.length && s.smokes.some((c) => c.ends <= s.t)) s.smokes = s.smokes.filter((c) => c.ends > s.t);
  if (s.fires.length) {
    if (s.fires.some((c) => c.ends <= s.t)) s.fires = s.fires.filter((c) => c.ends > s.t);
    // O fogo queima cinco vezes por segundo.
    if (s.tick % 6 === 0) {
      for (const f of s.fires) {
        if (doused(s, f)) continue;
        const r = fireRadius(f.born, s.t);
        for (const b of s.bots) {
          if (!b.alive || exact.hypot(b.x - f.x, b.z - f.z) > r || Math.abs(b.y - f.y) > FIRE_UP) continue;
          const by = s.bots[f.by];
          if (by.side !== b.side) hurt(s, b, by, 8 * Math.min(1, 0.4 + (s.t - f.born) * 0.5), -1, 0, 0, report);
        }
      }
    }
  }
}

/** O fogo que queima neste ponto, já com o tamanho que vai ter, ou nenhum. Debaixo de fumaça ele apaga. */
export const burnsAt = (s: Sim, x: number, y: number, z: number, pad = 0): Cloud | undefined =>
  s.fires.find((f) => exact.hypot(x - f.x, z - f.z) < FIRE_R + pad && Math.abs(y - f.y) <= FIRE_UP + pad && !doused(s, f));
const doused = (s: Sim, f: Cloud): boolean => s.smokes.some((c) => exact.hypot(c.x - f.x, c.z - f.z) < SMOKE_R);

export const fireRadius = (born: number, t: number): number => FIRE_R * Math.min(1, 0.35 + (t - born) * 0.9);

function pop(st: Stage, s: Sim, n: Nade, report: Report): void {
  const w = st.world;
  const by = s.bots[n.by];
  const c = w.below(n.x, n.z, n.y, 0.6);
  const floor = c >= 0 ? w.cellY(c) : n.y;
  if (n.kind === 'smoke' || n.kind === 'molotov') {
    // Molotov que estoura no ar não pega fogo no chão.
    if (n.kind === 'molotov' && n.y - floor > 2) return note(s, { k: 'pop', t: s.t, id: n.id, kind: 'he', x: n.x, y: n.y, z: n.z, ends: s.t });
    const cloud = { id: n.id, by: n.by, x: n.x, y: floor, z: n.z, born: s.t, ends: s.t + (n.kind === 'smoke' ? SMOKE_SECONDS : FIRE_SECONDS) };
    if (n.kind === 'smoke') s.smokes = [...s.smokes, cloud];
    else s.fires = [...s.fires, cloud];
    return note(s, { k: 'pop', t: s.t, id: n.id, kind: n.kind, x: cloud.x, y: floor, z: cloud.z, ends: cloud.ends });
  }
  note(s, { k: 'pop', t: s.t, id: n.id, kind: n.kind, x: n.x, y: n.y, z: n.z, ends: s.t });
  for (const b of s.bots) {
    if (!b.alive) continue;
    const ey = b.y + eyeHeight(b.low);
    const d = exact.hypot(b.x - n.x, ey - n.y, b.z - n.z);
    if (n.kind === 'he') {
      if (d > HE_R || b.side === by.side || !w.clear(n.x, n.y + 0.2, n.z, b.x, b.y + 1, b.z)) continue;
      const raw = 98 * exact.exp(-(d * d) / (2 * 3.2 * 3.2));
      hurt(s, b, by, raw * (b.armor === 'none' ? 1 : 0.6), -1, b.x - n.x, b.z - n.z, report);
      continue;
    }
    if (d > 38 || !w.clear(n.x, n.y, n.z, b.x, ey, b.z) || smoked(s, n.x, n.y, n.z, b.x, ey, b.z)) continue;
    const off = Math.abs(turn(exact.atan2(n.x - b.x, n.z - b.z) - b.yaw));
    const facing = off < 0.95 ? 1 : off < 1.7 ? 0.45 : 0.16;
    // O time sabe da própria flash e vira o rosto.
    const warned = b.side === by.side ? 0.25 : 1;
    const time = 4.6 * s.flash[by.side] * facing * warned * Math.min(1, 1.25 - d / 34) * (0.85 + roll(s) * 0.3);
    if (time < 0.35) continue;
    b.blind = Math.max(b.blind, s.t + time * 0.62);
    if (b.side !== by.side) s.hurts.push({ to: b.i, by: by.i, damage: 0, flash: true, t: s.t + time * 0.62 });
  }
}
