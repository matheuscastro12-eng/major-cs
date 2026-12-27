// Ficha de cada arma: boca, janela, adesivo, enquadramento, coice e como recarrega.
import * as THREE from 'three';
import type { UtilityId, WeaponId } from '../../../types.ts';

export type GrenadeModelId = 'GRENADE_SMOKE' | 'GRENADE_FLASH' | 'GRENADE_MOLOTOV' | 'GRENADE_HE';
/** `DEFUSER` é o alicate de quem desarma. */
export type WeaponModelId = WeaponId | 'KNIFE' | 'C4' | 'DEFUSER' | GrenadeModelId;

export const GRENADE_MODEL: Record<UtilityId, GrenadeModelId> = {
  smoke: 'GRENADE_SMOKE', flash: 'GRENADE_FLASH', molotov: 'GRENADE_MOLOTOV', he: 'GRENADE_HE',
};

type V3 = [number, number, number];
/** Coreografia da recarga. */
export type ReloadKind = 'rock' | 'drop' | 'bolt' | 'pistol' | 'bullpup' | 'smg';

export interface Spec {
  /** Boca do cano e janela de ejeção: [altura, frente] em centímetros. */
  muzzle: [number, number];
  eject?: [number, number];
  /** Onde o boneco em 3ª pessoa fecha as mãos: [x, altura, frente]. `stock` diz se a coronha vai no ombro. */
  hands: { right: V3; left?: V3; stock?: boolean };
  sticker?: { x: number; y: number; f: number; width: number; tilt?: number };
  /** Onde a boca do cano cai na tela (0 a 1, em 16:9) e a que distância do olho fica a origem da arma, em metros. */
  frame?: V3;
  /** Quem não tem cano diz direto onde fica, em metros. */
  view?: V3;
  turn?: V3;
  kick: number;
  flash: number;
  cadence: number;
  burst: number;
  scope?: boolean;
  bolt?: boolean;
  reload?: ReloadKind;
  /** Segundos de recarga e de ciclo do ferrolho, os mesmos da partida. */
  seconds?: number;
  cycle?: number;
}

/**
 * O viewmodel do CS2 usa 68° na horizontal em 4:3, que dá 53,7° na vertical; a câmera da arma aqui abre 68° na vertical.
 * Esticar x e y por este fator dentro do rig tem o mesmo efeito de fechar a lente, sem mexer na câmera de quem chama.
 */
export const LENS = Math.tan((68 * Math.PI) / 360) / Math.tan((53.7 * Math.PI) / 360);

const RIFLE = { cadence: 0.1, burst: 4 };
const PISTOL = { hands: { right: [0, -3.5, 0] as V3, left: [-0.4, -4.9, 0.6] as V3 }, frame: [0.6, 0.625, 0.34] as V3, turn: [0.012, 0.03, 0] as V3, cadence: 0.17, burst: 2, reload: 'pistol' as const };
const GRENADE = { muzzle: [0, 0] as [number, number], view: [0.105, -0.098, -0.33] as V3, turn: [0.1, 0.25, -0.16] as V3, kick: 0, flash: 0, cadence: 1, burst: 1 };

export const SPECS: Record<WeaponModelId, Spec> = {
  'AK-47': {
    muzzle: [3, 72], eject: [4.4, 16], hands: { right: [0, -5.2, 3.6], left: [0, 1.6, 35], stock: true },
    sticker: { y: 2.2, f: 8.6, x: -1.72, width: 6.4 }, frame: [0.6, 0.625, 0.17], turn: [0.012, 0.03, 0], kick: 1, flash: 1, ...RIFLE, reload: 'rock', seconds: 2.43,
  },
  'M4A1-S': {
    muzzle: [4, 77], eject: [4.4, 11], hands: { right: [0, -5, 1.4], left: [0, 4, 33], stock: true },
    sticker: { y: 3.9, f: 10.5, x: -1.68, width: 3.6 }, frame: [0.6, 0.625, 0.19], turn: [0.012, 0.03, 0], kick: 0.75, flash: 0.35, ...RIFLE, reload: 'drop', seconds: 3.07,
  },
  M4A4: {
    muzzle: [4, 65], eject: [4.4, 11], hands: { right: [0, -5, 1.4], left: [0, 4, 32], stock: true },
    sticker: { y: 3.9, f: 10.5, x: -1.68, width: 3.6 }, frame: [0.6, 0.625, 0.19], turn: [0.012, 0.03, 0], kick: 0.85, flash: 0.95, ...RIFLE, cadence: 0.09, reload: 'drop', seconds: 3.07,
  },
  AWP: {
    muzzle: [4.4, 96], eject: [5, 12], hands: { right: [0, -5.6, -5], left: [0, -0.4, 34], stock: true },
    sticker: { y: 0.6, f: 15, x: -2.24, width: 5 }, frame: [0.6, 0.63, 0.24], turn: [0.012, 0.03, 0], kick: 2.6, flash: 1.5, cadence: 1.4, burst: 1, scope: true, bolt: true, reload: 'bolt', seconds: 3.67, cycle: 1.46,
  },
  'SSG 08': {
    muzzle: [4.4, 77], eject: [5, 12], hands: { right: [0, -5.6, -2.4], left: [0, 0.4, 32], stock: true },
    frame: [0.6, 0.63, 0.24], turn: [0.012, 0.03, 0], kick: 1.8, flash: 1.1, cadence: 1.2, burst: 1, scope: true, bolt: true, reload: 'bolt', seconds: 3.7, cycle: 1.25,
  },
  Galil: {
    muzzle: [3, 72], eject: [4.4, 16], hands: { right: [0, -5.2, 3.6], left: [0, 1.6, 35], stock: true },
    frame: [0.6, 0.625, 0.17], turn: [0.012, 0.03, 0], kick: 0.85, flash: 0.95, ...RIFLE, reload: 'rock', seconds: 3,
  },
  FAMAS: {
    muzzle: [2.6, 45], eject: [3, -19], hands: { right: [0, -5.4, 0], left: [0, 1.2, 16], stock: true },
    frame: [0.6, 0.655, 0.37], turn: [0.012, 0.04, 0], kick: 0.8, flash: 0.95, ...RIFLE, reload: 'bullpup', seconds: 3.3,
  },
  MP9: {
    muzzle: [3.4, 26], eject: [4, 6], hands: { right: [0, -4.4, 2.6], left: [0, -2.6, 15] },
    frame: [0.6, 0.625, 0.3], turn: [0.012, 0.04, 0], kick: 0.5, flash: 0.8, cadence: 0.07, burst: 5, reload: 'smg', seconds: 2.13,
  },
  'Desert Eagle': { muzzle: [4, 23], eject: [5, 5], ...PISTOL, sticker: { y: 1.2, f: 10.2, x: -1.54, width: 4 }, kick: 2, flash: 1.25, cadence: 0.24, seconds: 2.2 },
  'USP-S': { muzzle: [4, 36], eject: [5, 6], ...PISTOL, kick: 0.7, flash: 0.25, seconds: 2.17 },
  'Glock-18': { muzzle: [4, 17], eject: [5, 6], ...PISTOL, kick: 0.6, flash: 0.8, cadence: 0.12, burst: 3, seconds: 2.27 },
  KNIFE: { muzzle: [0, 16], hands: { right: [0, 0.2, -2] }, view: [0.163, -0.162, -0.34], turn: [0.86, 0.48, 1], kick: 0, flash: 0, cadence: 0.5, burst: 1 },
  C4: { muzzle: [4, 7], hands: { right: [6, -2, -2], left: [-6, -2, -2] }, view: [0.02, -0.15, -0.36], turn: [0.78, 0, 0], kick: 0, flash: 0, cadence: 1, burst: 1 },
  DEFUSER: { muzzle: [0, 6], hands: { right: [0, 0, -6] }, view: [0.06, -0.1, -0.37], turn: [0.62, 0.42, 0.15], kick: 0, flash: 0, cadence: 1, burst: 1 },
  GRENADE_SMOKE: { ...GRENADE, hands: { right: [0, -1.6, 0] } },
  GRENADE_FLASH: { ...GRENADE, hands: { right: [0, -1.6, 0] } },
  GRENADE_MOLOTOV: { ...GRENADE, hands: { right: [0, -3.4, 0] }, view: [0.11, -0.125, -0.36] },
  GRENADE_HE: { ...GRENADE, hands: { right: [0, -1.4, 0] } },
};

export const WEAPON_MODEL_IDS = Object.keys(SPECS) as WeaponModelId[];
export const STICKER_WEAPONS = WEAPON_MODEL_IDS.filter((id) => SPECS[id].sticker);

/** Posição da arma na vista, em metros, para a boca do cano cair no ponto pedido da tela. */
export function viewOf({ frame, view, turn = [0, 0, 0], muzzle }: Spec): THREE.Vector3 {
  if (!frame) return new THREE.Vector3(...(view ?? [0, 0, -0.3]));
  const tip = new THREE.Vector3(0, muzzle[0] / 100, -muzzle[1] / 100).applyEuler(new THREE.Euler(...turn));
  const depth = frame[2] - tip.z;
  const half = Math.tan((68 * Math.PI) / 360) * depth / LENS;
  return new THREE.Vector3((frame[0] * 2 - 1) * half * (16 / 9) - tip.x, (1 - frame[1] * 2) * half - tip.y, -frame[2]);
}

export interface WeaponFeel {
  cadence: number;
  burst: number;
  scope: boolean;
  bolt: boolean;
  kick: number;
  flash: number;
}

export function weaponFeel(id: WeaponModelId): WeaponFeel {
  const { cadence, burst, scope = false, bolt = false, kick, flash } = SPECS[id];
  return { cadence, burst, scope, bolt, kick, flash };
}

/** Onde as mãos pegam a arma, em metros no espaço dela (cano para -Z). O boneco em 3ª pessoa fecha os braços aqui. */
export function weaponGrip(id: WeaponModelId): { right: V3; left: V3 | null; stock: boolean } {
  const { right, left, stock = false } = SPECS[id].hands;
  const at = ([x, y, f]: V3): V3 => [x / 100, y / 100, -f / 100];
  return { right: at(right), left: left ? at(left) : null, stock };
}
