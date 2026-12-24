// Granadas: o arremesso que resolve o arco, o voo com quique, e o que cada uma faz quando abre.
import type { UtilityId } from '../../types.ts';
import { hurt, note, SMOKE_R, smoked } from './combat.ts';
import { eyeHeight } from './guns.ts';
import { turn } from './ground.ts';
import type { LineUp } from './ground.ts';
import { roll } from './state.ts';
import type { Bot, Nade, Report, Sim, Stage, Toss } from './state.ts';

/** Gravidade da granada no CS: dois quintos da normal. */
export const G = 8.13;
/** Parte da velocidade que sobra de cada quique. */
const BOUNCE = 0.45;
/** Arremesso cheio e médio parado, em m/s; correndo para o alvo e pulando a granada leva o embalo do corpo. */
export const SPEEDS = [17.1, 12.4];
export const RUN_SPEEDS = [17.1, 12.4, 21];
export const LEAP_SPEEDS = [20.5, 17.1, 23.5];
const FUSE: Record<UtilityId, number> = { flash: 1.6, he: 1.6, smoke: 9, molotov: 3 };
export const SMOKE_SECONDS = 18.5;
export const FIRE_SECONDS = 7;
export const FIRE_R = 3.4;
const HE_R = 9;
/** Tempo entre puxar o pino e a granada sair da mão. */
export const WINDUP = 0.55;

/** Quanto uma granada aguenta no ar: flash e HE abrem sozinhas depois disso, longe do alvo. */
const AIRTIME: Record<UtilityId, number> = { flash: 2.35, he: 2.35, smoke: 4.5, molotov: 4.5 };

/** Arco que sai do olho e cai no ponto sem bater em nada no caminho, ou null. */
export function solveThrow(st: Stage, x: number, y: number, z: number, to: { kind: UtilityId; x: number; y: number; z: number }, speeds: number[] = SPEEDS): { yaw: number; pitch: number; speed: number; time: number } | null {
  const w = st.world;
  const [dx, dz] = [to.x - x, to.z - z];
  const d = Math.hypot(dx, dz);
  if (d < 2.5) return null;
  const h = to.y + 0.1 - y;
  const [ux, uz] = [dx / d, dz / d];
  for (const v of speeds) {
    const root = v ** 4 - G * (G * d * d + 2 * h * v * v);
    if (root < 0) continue;
    for (const sign of [-1, 1]) {
      const tan = (v * v + sign * Math.sqrt(root)) / (G * d);
      const angle = Math.atan(tan);
      if (angle > 1.35) continue;
      const [along, up] = [Math.cos(angle) * v, Math.sin(angle) * v];
      const time = d / along;
      if (time > AIRTIME[to.kind]) continue;
      const n = Math.min(14, Math.max(5, Math.ceil(time / 0.18)));
      let [px, py, pz] = [x, y, z];
      let free = true;
      for (let i = 1; i <= n && free; i++) {
        // O último trecho para antes do chão, onde a granada quica.
        const t = (time * i) / n - (i === n ? 0.12 / v : 0);
        const [qx, qy, qz] = [x + ux * along * t, y + up * t - (G * t * t) / 2 + (i === n ? 0.12 : 0), z + uz * along * t];
        free = w.clear(px, py, pz, qx, qy, qz);
        [px, py, pz] = [qx, qy, qz];
      }
      if (free) return { yaw: Math.atan2(dx, dz), pitch: angle, speed: v, time };
    }
  }
  return null;
}

/** Solta a granada que está na mão. */
export function release(s: Sim, b: Bot, toss: Toss): void {
  const flat = Math.cos(toss.pitch) * toss.speed;
  const [x, y, z] = [b.x + Math.sin(toss.yaw) * 0.35, b.y + eyeHeight(b.low), b.z + Math.cos(toss.yaw) * 0.35];
  const n: Nade = {
    id: s.nextId++, kind: toss.kind, by: b.i, x, y, z,
    vx: Math.sin(toss.yaw) * flat, vy: Math.sin(toss.pitch) * toss.speed, vz: Math.cos(toss.yaw) * flat, pop: s.t + FUSE[toss.kind],
  };
  // Flash e HE com arco longo abrem quando chegam, como quem segura o pino.
  const flight = Math.hypot(toss.x - x, toss.z - z) / Math.max(1, flat);
  if (toss.kind === 'flash' || toss.kind === 'he') n.pop = s.t + Math.max(1.1, Math.min(2.4, flight + 0.05));
  loose(s, b, n);
}

/** Repete um arremesso das demos: a mesma saída e a mesma velocidade abrem no mesmo lugar. Fora do ponto certo, sai da mão dele. */
export function repeat(s: Sim, b: Bot, pro: LineUp): void {
  const off = Math.hypot(b.x - pro.x, b.z - pro.z) > 0.7;
  const [x, y, z] = off ? [b.x + pro.hx - pro.x, b.y + pro.hy - pro.y, b.z + pro.hz - pro.z] : [pro.hx, pro.hy, pro.hz];
  const pop = s.t + (pro.kind === 'flash' || pro.kind === 'he' ? Math.max(0.6, pro.fly) : FUSE[pro.kind]);
  loose(s, b, { id: s.nextId++, kind: pro.kind, by: b.i, x, y, z, vx: pro.vx, vy: pro.vy, vz: pro.vz, pop });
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
      const slow = n.vx * n.vx + n.vy * n.vy + n.vz * n.vz;
      let landed = false;
      if (slow > 0.02) {
        const [x, y, z] = [n.x + n.vx * dt, n.y + n.vy * dt - (G * dt * dt) / 2, n.z + n.vz * dt];
        const hit = w.hit(n.x, n.y, n.z, x, y, z);
        n.vy -= G * dt;
        if (hit === null) { n.x = x; n.y = y; n.z = z; }
        else {
          const m = w.normal(n.x, n.y, n.z);
          const back = Math.max(0, hit - 0.05);
          n.x += (x - n.x) * back + m.x * 0.03;
          n.y += (y - n.y) * back + m.y * 0.03;
          n.z += (z - n.z) * back + m.z * 0.03;
          const into = n.vx * m.x + n.vy * m.y + n.vz * m.z;
          const floor = m.y > 0.7;
          landed = floor;
          // O quique do CS: reflete e guarda 45% do embalo, no chão e na parede. Devagar no chão, para.
          n.vx = (n.vx - 2 * into * m.x) * BOUNCE;
          n.vy = (n.vy - 2 * into * m.y) * BOUNCE;
          n.vz = (n.vz - 2 * into * m.z) * BOUNCE;
          if (floor && Math.hypot(n.vx, n.vy, n.vz) < 1.3) n.vx = n.vy = n.vz = 0;
          note(s, { k: 'arc', t: s.t, id: n.id, kind: n.kind, x: n.x, y: n.y, z: n.z, vx: n.vx, vy: n.vy, vz: n.vz });
        }
      }
      const still = n.vx === 0 && n.vy === 0 && n.vz === 0;
      if ((n.kind === 'molotov' && landed) || (n.kind === 'smoke' && still) || s.t >= n.pop) pop(st, s, n, report);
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
        const r = fireRadius(f.born, s.t);
        for (const b of s.bots) {
          if (!b.alive || Math.hypot(b.x - f.x, b.z - f.z) > r || Math.abs(b.y - f.y) > 1.3) continue;
          if (s.smokes.some((c) => Math.hypot(c.x - f.x, c.z - f.z) < SMOKE_R)) continue;
          const by = s.bots[f.by];
          if (by.side !== b.side) hurt(s, b, by, 8 * Math.min(1, 0.4 + (s.t - f.born) * 0.5), -1, 0, 0, report);
        }
      }
    }
  }
}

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
    const d = Math.hypot(b.x - n.x, ey - n.y, b.z - n.z);
    if (n.kind === 'he') {
      if (d > HE_R || b.side === by.side || !w.clear(n.x, n.y + 0.2, n.z, b.x, b.y + 1, b.z)) continue;
      const raw = 98 * Math.exp(-(d * d) / (2 * 3.2 * 3.2));
      hurt(s, b, by, raw * (b.armor === 'none' ? 1 : 0.6), -1, b.x - n.x, b.z - n.z, report);
      continue;
    }
    if (d > 38 || !w.clear(n.x, n.y, n.z, b.x, ey, b.z) || smoked(s, n.x, n.y, n.z, b.x, ey, b.z)) continue;
    const off = Math.abs(turn(Math.atan2(n.x - b.x, n.z - b.z) - b.yaw));
    const facing = off < 0.95 ? 1 : off < 1.7 ? 0.45 : 0.16;
    // O time sabe da própria flash e vira o rosto.
    const warned = b.side === by.side ? 0.25 : 1;
    const time = 4.6 * s.flash[by.side] * facing * warned * Math.min(1, 1.25 - d / 34) * (0.85 + roll(s) * 0.3);
    if (time < 0.35) continue;
    b.blind = Math.max(b.blind, s.t + time * 0.62);
    if (b.side !== by.side) s.hurts.push({ to: b.i, by: by.i, damage: 0, flash: true, t: s.t + time * 0.62 });
  }
}
