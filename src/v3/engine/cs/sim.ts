// Um passo da engine: cada um olha, decide, anda, mira e atira; depois os tiros, as granadas e o registro.
import { shove } from './body.ts';
import { drive, think } from './brain.ts';
import { resolve, sense, steer, trigger } from './combat.ts';
import type { Shot } from './combat.ts';
import { BLIND, F_FLAGS, F_HP, F_LOW, F_PITCH, F_VX, F_VZ, F_X, F_Y, F_YAW, F_Z, FRAME, HAND_SHIFT, HANDS, HAS_C4, ON_AIR, ON_BOMB, RELOADING, SCOPED, SPOTTED } from './demo.ts';
import { flyNades } from './nades.ts';
import { TICK } from './state.ts';
import type { Report, Sim, Stage } from './state.ts';

const shots: Shot[] = [];

export function tickSim(st: Stage, s: Sim, report: Report): void {
  s.tick++;
  s.t = s.tick * TICK;
  shots.length = 0;
  const { bots } = s;
  // Uma fase por vez para os dez: se cada um fizesse tudo na sua vez, quem está no fim da lista veria os outros já no lugar novo.
  // Olho a 15 Hz e cabeça a 10 Hz, cada um no seu passo.
  for (const b of bots) if (b.alive && (s.tick + b.i) % 2 === 0) sense(st, s, b, TICK * 2);
  for (const b of bots) if (b.alive && (s.tick + b.i) % 3 === 0) think(st, s, b);
  for (const b of bots) if (b.alive) drive(st, s, b, TICK);
  for (const b of bots) if (b.alive) steer(s, b, TICK);
  for (const b of bots) if (b.alive) trigger(s, b, TICK, shots);
  spread(st, s);
  if (shots.length) resolve(st, s, shots, report);
  if (s.nades.length || s.smokes.length || s.fires.length) flyNades(st, s, TICK, report);
  if (s.log) record(s);
}

/** Dois corpos não ocupam o mesmo lugar. */
function spread(st: Stage, s: Sim): void {
  const { bots } = s;
  for (let i = 0; i < bots.length; i++) {
    const a = bots[i];
    if (!a.alive || a.hop) continue;
    for (let j = i + 1; j < bots.length; j++) {
      const b = bots[j];
      const dx = b.x - a.x;
      if (!b.alive || b.hop || dx > 0.8 || dx < -0.8) continue;
      const dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.64 || Math.abs(a.y - b.y) > 1.4) continue;
      const d = Math.sqrt(d2);
      const push = (0.8 - d) * 0.3;
      const [ux, uz] = d > 0.01 ? [dx / d, dz / d] : [1, 0];
      shove(st.world, a, -ux * push, -uz * push);
      shove(st.world, b, ux * push, uz * push);
    }
  }
}

/** Alguém do outro lado, vivo, o tem à vista agora. */
function spotted(s: Sim, i: number): boolean {
  for (const b of s.bots) if (b.alive && b.vis[i] > 0) return true;
  return false;
}

function record(s: Sim): void {
  let log = s.log!;
  if (log.frames !== s.frames || log.events.length !== s.events) s.log = log = log.fork(s.frames, s.events);
  let at = log.frame(s.frames++, s.t);
  const { data } = log;
  for (const b of s.bots) {
    data[at + F_X] = b.x;
    data[at + F_Y] = b.y;
    data[at + F_Z] = b.z;
    data[at + F_VX] = b.vx;
    data[at + F_VZ] = b.vz;
    data[at + F_YAW] = b.yaw;
    data[at + F_PITCH] = b.pitch;
    data[at + F_LOW] = b.low;
    data[at + F_FLAGS] = (b.hop ? ON_AIR : 0) | (b.scoped ? SCOPED : 0) | (b.reloading ? RELOADING : 0) | (s.t < b.blind ? BLIND : 0)
      | (b.c4 ? HAS_C4 : 0) | (b.alive && b.mode === 'bomb' ? ON_BOMB : 0) | (spotted(s, b.i) ? SPOTTED : 0) | (HANDS.indexOf(b.hand) << HAND_SHIFT);
    data[at + F_HP] = b.hp;
    at += FRAME;
  }
}
