// O corpo no mapa: acelera, freia, desliza na parede, sobe degrau, pula e cai. As taxas foram medidas nas demos profissionais.
import { HULL_M, SLIM_M } from './world.ts';
import type { EngineWorld } from './world.ts';
import * as exact from '../exact.ts';

/** Do CS: impulso do pulo e gravidade, em metros. */
const JUMP = 7.67;
export const GRAVITY = 20.32;
/** Arrancada: chega a 90% da velocidade em 0,46 s. */
const START = 5;
/** Frear na tecla contrária e só soltar a tecla, em m/s². */
const COUNTER = 38;
const RELEASE = 24;
/** Abaixo desta velocidade o tiro já sai reto, e quem está no duelo deixa o corpo escorregar em vez de travar. */
const SLIDING = 1.9;
const SLIDE = 5;
/** Segundos para agachar ou levantar. */
const DUCK = 0.18;

/** No ar, entre a borda e o chão de destino. */
export interface Hop { t: number; time: number; rise: number; x: number; y: number; z: number; toX: number; toY: number; toZ: number; land: number }

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** Célula do mundo sob o pé. */
  cell: number;
  /** 0 de pé, 1 agachado. */
  low: number;
  hop: Hop | null;
}

export const speedOf = (b: Body): number => exact.hypot(b.vx, b.vz);

/** Um passo de tempo rumo à velocidade pedida. `counter` = freia na tecla contrária, para atirar; `glide` = solta o fim da freada. */
export function walk(w: EngineWorld, b: Body, toX: number, toZ: number, counter: boolean, dt: number, glide = false): void {
  if (b.hop) return fly(w, b, dt);
  const ax = toX - b.vx;
  const az = toZ - b.vz;
  const gap = exact.hypot(ax, az);
  if (gap > 1e-4) {
    const against = b.vx * ax + b.vz * az < 0;
    const stopping = toX * toX + toZ * toZ < 0.01;
    const step = against ? (stopping && !counter ? RELEASE : glide && speedOf(b) < SLIDING ? SLIDE : COUNTER) * dt : gap * (1 - exact.exp(-START * dt)) + 0.4 * dt;
    const k = Math.min(1, step / gap);
    b.vx += ax * k;
    b.vz += az * k;
  }
  const far = exact.hypot(b.vx, b.vz) * dt;
  if (far < 1e-5) { b.vx = b.vz = 0; return; }
  // Meia célula por vez: nenhum passo pula por cima de uma parede.
  const n = Math.ceil(far / 0.1);
  for (let i = 0; i < n; i++) slide(w, b, (b.vx * dt) / n, (b.vz * dt) / n);
  b.y = w.floor(b.cell, b.x, b.z);
}

/** Empurra o corpo um pouco, respeitando a parede. */
export function shove(w: EngineWorld, b: Body, mx: number, mz: number): void {
  slide(w, b, mx, mz);
  b.y = w.floor(b.cell, b.x, b.z);
}

function slide(w: EngineWorld, b: Body, mx: number, mz: number): void {
  let x = b.x + mx;
  let z = b.z + mz;
  let c = w.walkTo(b.cell, x, z);
  if (c < 0) {
    // Parede ou beirada: segue pelo eixo que está livre.
    const [alongX, alongZ] = [w.walkTo(b.cell, x, b.z), w.walkTo(b.cell, b.x, z)];
    if (alongX >= 0 && (alongZ < 0 || Math.abs(mx) >= Math.abs(mz))) { c = alongX; z = b.z; b.vz *= 0.2; }
    else if (alongZ >= 0) { c = alongZ; x = b.x; b.vx *= 0.2; }
    else { b.vx = b.vz = 0; return; }
  }
  const room = w.roomAt(c, x, z);
  if (room < HULL_M) {
    const e = 0.1;
    const gx = w.roomAt(c, x + e, z) - w.roomAt(c, x - e, z);
    const gz = w.roomAt(c, x, z + e) - w.roomAt(c, x, z - e);
    const g = exact.hypot(gx, gz);
    if (g > 1e-3) {
      // A folga só empurra de lado: quem barra o caminho é a parede, e uma passagem apertada continua passagem.
      const push = Math.min(HULL_M - room, 0.08) / g;
      let [px, pz] = [gx * push, gz * push];
      const m2 = mx * mx + mz * mz;
      const against = m2 > 0 ? (px * mx + pz * mz) / m2 : 0;
      if (against < 0) { px -= against * mx; pz -= against * mz; }
      const o = w.walkTo(c, x + px, z + pz);
      if (o >= 0) { x += px; z += pz; c = o; }
    } else if (room < SLIM_M - 0.06 && room < w.roomAt(b.cell, b.x, b.z)) {
      b.vx = b.vz = 0;
      return;
    }
  }
  b.x = x;
  b.z = z;
  b.cell = c;
}

/** Sai da borda rumo à célula de baixo, ou pula para a de cima. */
export function takeOff(w: EngineWorld, b: Body, land: number): void {
  let toX = w.cellX(land);
  let toZ = w.cellZ(land);
  let toY = w.cellY(land);
  const climb = toY - b.y;
  const rise = climb > 0 ? Math.max(JUMP, Math.sqrt(2 * GRAVITY * (climb + 0.12))) : speedOf(b) > 3.5 ? 1.2 : 0.4;
  const airtime = (y: number) => (rise + Math.sqrt(Math.max(0, rise * rise - 2 * GRAVITY * (y - b.y)))) / GRAVITY;
  let time = airtime(toY);
  if (climb < 0) {
    // Embalado, cai mais longe: aceita o ponto adiante se houver o mesmo chão lá.
    const d = exact.hypot(toX - b.x, toZ - b.z) || 1;
    const carry = Math.min(speedOf(b) * time, 3.2);
    for (let reach = carry; reach > d + 0.2; reach -= 0.4) {
      const [x, z] = [b.x + ((toX - b.x) / d) * reach, b.z + ((toZ - b.z) / d) * reach];
      if (!w.walkable(land, toX, toZ, x, z, HULL_M)) continue;
      const c = w.walkTo(land, x, z) >= 0 ? w.walkTo(land, x, z) : w.below(x, z, toY);
      if (c < 0) continue;
      [toX, toZ, toY, land] = [x, z, w.floor(c, x, z), c];
      time = airtime(toY);
      break;
    }
  }
  b.hop = { t: 0, time, rise, x: b.x, y: b.y, z: b.z, toX, toY, toZ, land };
  b.vx = (toX - b.x) / time;
  b.vz = (toZ - b.z) / time;
}

/** Folga acima do pé para um pulo inteiro sem bater a cabeça. */
const HEADROOM = 3.2;

/** Pulo no meio da corrida, ou parado: a mesma direção e a mesma velocidade, se a reta à frente está livre. */
export function leap(w: EngineWorld, b: Body): boolean {
  if (b.hop || w.isLow(b.cell)) return false;
  const time = (2 * JUMP) / GRAVITY;
  const [toX, toZ] = [b.x + b.vx * time, b.z + b.vz * time];
  const land = w.stroll(b.cell, b.x, b.z, toX, toZ, HULL_M);
  if (land < 0 || w.data.room[land] < HULL_M * 100) return false;
  const toY = w.floor(land, toX, toZ);
  const up = (x: number, y: number, z: number) => w.clear(x, y + 1.7, z, x, y + HEADROOM, z);
  if (Math.abs(toY - b.y) > 0.5 || !up(b.x, b.y, b.z) || !up((b.x + toX) / 2, b.y, (b.z + toZ) / 2)) return false;
  const air = (JUMP + Math.sqrt(Math.max(0, JUMP * JUMP - 2 * GRAVITY * (toY - b.y)))) / GRAVITY;
  b.hop = { t: 0, time: air, rise: JUMP, x: b.x, y: b.y, z: b.z, toX, toY, toZ, land };
  b.vx = (toX - b.x) / air;
  b.vz = (toZ - b.z) / air;
  return true;
}

function fly(w: EngineWorld, b: Body, dt: number): void {
  const h = b.hop!;
  const t = Math.min(h.time, h.t + dt);
  b.x = h.x + ((h.toX - h.x) * t) / h.time;
  b.z = h.z + ((h.toZ - h.z) * t) / h.time;
  b.y = h.y + h.rise * t - (GRAVITY * t * t) / 2;
  if (t >= h.time) {
    b.x = h.toX;
    b.y = h.toY;
    b.z = h.toZ;
    b.cell = h.land;
    b.hop = null;
    // A queda come parte do embalo.
    const keep = h.y - h.toY > 2 ? 0.4 : 0.8;
    b.vx *= keep;
    b.vz *= keep;
    return;
  }
  b.hop = { ...h, t };
  const c = w.below(b.x, b.z, b.y, 0.5);
  if (c >= 0) b.cell = c;
}

/** Agacha ou levanta; teto baixo não deixa levantar. */
export function duck(w: EngineWorld, b: Body, want: boolean, dt: number): void {
  const down = want || w.isLow(b.cell);
  b.low = down ? Math.min(1, b.low + dt / DUCK) : Math.max(0, b.low - dt / DUCK);
}
