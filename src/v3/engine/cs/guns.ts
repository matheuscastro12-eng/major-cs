// As armas como o CS2 as descreve: dano, queda com a distância, cadência, erro e recuo. Metros, segundos e radianos.
import type { WeaponId } from '../../types.ts';
import * as exact from '../exact.ts';

export type GunKind = 'rifle' | 'smg' | 'pistol' | 'sniper';

export interface Gun {
  kind: GunKind;
  damage: number;
  /** Quanto do dano passa pelo colete. */
  pen: number;
  /** O dano é multiplicado por isto a cada 12,7 m. */
  fall: number;
  /** Segundos entre dois tiros na maior cadência que um profissional usa. */
  cycle: number;
  mag: number;
  reload: number;
  /** Velocidade máxima com ela na mão. */
  top: number;
  /** Raio do erro parado, agachado e correndo, e quanto cada tiro soma. */
  stand: number;
  crouch: number;
  move: number;
  kick: number;
  /** Tempo para o erro do tiro cair a um décimo. */
  recover: number;
  /** Quanto o recuo sobe, comparado ao da AK. */
  climb: number;
  /** Parte da velocidade que uma bala dela tira de quem a leva. */
  tag: number;
  /** Com luneta: velocidade máxima mirando e erro sem mirar. */
  scope?: { top: number; blind: number };
}

const U = 0.0254;

export const GUNS: Record<WeaponId, Gun> = {
  'AK-47': { kind: 'rifle', damage: 36, pen: 0.775, fall: 0.98, cycle: 0.1, mag: 30, reload: 2.43, top: 215 * U, stand: 0.007, crouch: 0.0054, move: 0.175, kick: 0.0078, recover: 0.37, climb: 1, tag: 0.7 },
  M4A4: { kind: 'rifle', damage: 33, pen: 0.7, fall: 0.97, cycle: 0.09, mag: 30, reload: 3.07, top: 225 * U, stand: 0.0055, crouch: 0.0043, move: 0.138, kick: 0.007, recover: 0.34, climb: 0.7, tag: 0.73 },
  'M4A1-S': { kind: 'rifle', damage: 38, pen: 0.7, fall: 0.94, cycle: 0.1, mag: 20, reload: 3.07, top: 225 * U, stand: 0.0054, crouch: 0.0042, move: 0.122, kick: 0.0065, recover: 0.34, climb: 0.47, tag: 0.73 },
  AWP: { kind: 'sniper', damage: 115, pen: 0.975, fall: 0.99, cycle: 1.46, mag: 5, reload: 3.67, top: 200 * U, stand: 0.0022, crouch: 0.0018, move: 0.176, kick: 0.054, recover: 0.35, climb: 0, tag: 0.75, scope: { top: 100 * U, blind: 0.061 } },
  'Desert Eagle': { kind: 'pistol', damage: 53, pen: 0.932, fall: 0.85, cycle: 0.32, mag: 7, reload: 2.2, top: 230 * U, stand: 0.0062, crouch: 0.0052, move: 0.048, kick: 0.045, recover: 0.55, climb: 0.43, tag: 0.73 },
  'USP-S': { kind: 'pistol', damage: 35, pen: 0.505, fall: 0.91, cycle: 0.19, mag: 12, reload: 2.17, top: 240 * U, stand: 0.0064, crouch: 0.0052, move: 0.0139, kick: 0.02, recover: 0.35, climb: 0.18, tag: 0.58 },
  'Glock-18': { kind: 'pistol', damage: 30, pen: 0.47, fall: 0.85, cycle: 0.17, mag: 20, reload: 2.27, top: 240 * U, stand: 0.0076, crouch: 0.0062, move: 0.012, kick: 0.022, recover: 0.28, climb: 0.18, tag: 0.58 },
  MP9: { kind: 'smg', damage: 26, pen: 0.6, fall: 0.87, cycle: 0.07, mag: 30, reload: 2.13, top: 240 * U, stand: 0.0105, crouch: 0.008, move: 0.0294, kick: 0.004, recover: 0.3, climb: 0.4, tag: 0.78 },
  FAMAS: { kind: 'rifle', damage: 30, pen: 0.7, fall: 0.96, cycle: 0.09, mag: 25, reload: 3.3, top: 220 * U, stand: 0.0075, crouch: 0.0057, move: 0.138, kick: 0.007, recover: 0.38, climb: 0.45, tag: 0.73 },
  Galil: { kind: 'rifle', damage: 30, pen: 0.775, fall: 0.98, cycle: 0.09, mag: 35, reload: 3, top: 215 * U, stand: 0.0078, crouch: 0.006, move: 0.128, kick: 0.007, recover: 0.38, climb: 0.52, tag: 0.7 },
  'SSG 08': { kind: 'sniper', damage: 88, pen: 0.85, fall: 0.98, cycle: 1.25, mag: 10, reload: 3.7, top: 230 * U, stand: 0.0033, crouch: 0.0026, move: 0.123, kick: 0.023, recover: 0.3, climb: 0, tag: 0.75, scope: { top: 230 * U, blind: 0.032 } },
};

/** O freio da bala, medido em 1 400 acertos das demos NAVI x FURIA: a velocidade cai na hora e volta 40% por segundo. */
export const TAG_BACK = 0.4;
/** O estilhaço da HE freia pelo dano, entre estes dois limites. */
const TAG_BLAST = 0.021;
const TAG_LEAST = 0.33;
const TAG_MOST = 0.78;
export const blastTag = (damage: number): number => Math.min(TAG_MOST, Math.max(TAG_LEAST, damage * TAG_BLAST));

export const KNIFE_TOP = 250 * U;
export const NADE_TOP = 245 * U;
/** Com o shift e agachado, em parte da velocidade da arma. Medido nas demos. */
export const WALK = 0.52;
export const CROUCH = 0.34;
/** Acima desta parte da velocidade máxima o tiro começa a sair torto. */
const STILL = 0.34;

/**
 * O que sobe a cada tiro da rajada da AK, em radianos: o ângulo entre o olhar e a parte do corpo que a bala pegou, em 1 100 acertos de
 * nove mapas do Major. As outras armas usam a mesma curva, na proporção medida nos acertos delas.
 */
const CLIMB = [0, 0.005, 0.026, 0.054, 0.085, 0.112, 0.138, 0.157, 0.164, 0.168, 0.172, 0.175, 0.177, 0.179, 0.18];
export const climbAt = (gun: Gun, shot: number): number => CLIMB[Math.min(shot, CLIMB.length - 1)] * gun.climb;

/** Segundos da mão para puxar o recuo de cada bala, e para devolver a mira depois da rajada. */
const PULL_DOWN = 0.03;
const PULL_BACK = 0.1;
/** Quanto a mão segura do recuo um passo depois. A engine e o desenho usam esta mesma conta: é ela que mantém o cano na linha da bala. */
export const holdDown = (held: number, climb: number, dt: number): number => held + (climb - held) * (1 - exact.exp(-dt / (climb > held ? PULL_DOWN : PULL_BACK)));

/** Raio do cone de erro agora. `speed` em metros por segundo, `heat` é o que os tiros anteriores somaram. */
export function spreadOf(gun: Gun, speed: number, low: number, scoped: boolean, heat: number): number {
  const still = gun.stand + (gun.crouch - gun.stand) * low + (gun.scope && !scoped ? gun.scope.blind : 0);
  const pace = speed / gun.top;
  const moving = pace <= STILL ? 0 : gun.move * exact.pow(Math.min(1, (pace - STILL) / 0.61), 0.25);
  return still + moving + heat;
}

/** Parte do corpo atingida. */
export const HEAD = 0;
export const CHEST = 1;
export const STOMACH = 2;
export const LEGS = 3;
const PART = [4, 1, 1.25, 0.75];

export type Armor = 'none' | 'kevlar' | 'helmet';

/** O colete ou o capacete está na frente desta parte. */
export const covered = (part: number, armor: Armor): boolean => (part === HEAD ? armor === 'helmet' : part !== LEGS && armor !== 'none');

export function damageOf(gun: Gun, part: number, metres: number, armor: Armor): number {
  return gun.damage * PART[part] * exact.pow(gun.fall, metres / 12.7) * (covered(part, armor) ? gun.pen : 1);
}

/** Quanto a bala joga a mira de quem a leva para cima, em radianos. Das mesmas demos: 36° na cabeça sem capacete, quase nada com proteção. */
export const punchOf = (part: number, armor: Armor): number => (part === LEGS ? 0 : covered(part, armor) ? (part === HEAD ? 0 : 0.005) : part === HEAD ? 0.63 : 0.03);

/**
 * Onde a bala pega num corpo em pé no ponto, ou -1. `d` é unitário e a bala sai de `o`. Devolve a parte; a distância fica em `reach`.
 * `low` vai de 0 (de pé) a 1 (agachado).
 */
export const reach = { t: 0 };
export function bodyHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, x: number, y: number, z: number, low: number): number {
  const flat = dx * dx + dz * dz;
  if (flat < 1e-6) return -1;
  const t = ((x - ox) * dx + (z - oz) * dz) / flat;
  if (t <= 0) return -1;
  const side = exact.hypot(ox + dx * t - x, oz + dz * t - z);
  if (side > 0.24) return -1;
  const h = oy + dy * t - y;
  reach.t = t;
  if (exact.hypot(side, h - headHeight(low)) < HEAD_R) return HEAD;
  const k = 1 - 0.27 * low;
  if (h > 1.5 * k || h < 0.02) return -1;
  if (h > 1.05 * k) return side < 0.22 ? CHEST : -1;
  if (h > 0.86 * k) return side < 0.19 ? STOMACH : -1;
  return side < 0.17 ? LEGS : -1;
}
export const HEAD_R = 0.115;
/** Centro da cabeça e altura do olho acima do pé. */
export const headHeight = (low: number): number => 1.64 - 0.45 * low;
export const eyeHeight = (low: number): number => 1.62 - 0.45 * low;
