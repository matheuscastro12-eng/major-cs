import { SMOKE_R } from '../cs/combat.ts';
import { FIRE_R } from '../cs/nades.ts';

/** Fumaça ou fogo aceso, no lugar exato em que abriu. Tudo em parte do radar inteiro. */
export interface RadarCloud { x: number; y: number; r: number; fire: boolean }

/** `at` em metros da simulação, `metre` em unidades de cena por metro. */
export const radarCloud = (at: { x: number; z: number }, metre: number, fire: boolean): RadarCloud =>
  ({ x: 0.5 + (at.x * metre) / 100, y: 0.5 + (at.z * metre) / 100, r: ((fire ? FIRE_R : SMOKE_R) * metre) / 100, fire });
