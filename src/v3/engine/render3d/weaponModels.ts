// Modelos .glb das armas e dos braços, gerados por scripts/generate-weapon-glbs.mjs a partir do mesmo desenho de weapons3d.ts.
// O .glb traz só geometria: cada malha se chama "parte|material" e o material é o compartilhado da WeaponLibrary.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Side } from '../../types.ts';
import type { MaterialKey, Slot, WeaponModelId, WeaponPart } from './weapons3d.ts';

/** Armas com arquivo próprio; pistol.glb traz as duas pistolas iniciais. As outras usam sempre a geometria desenhada na hora. */
export const WEAPON_GLB: Partial<Record<WeaponModelId, string>> = {
  'AK-47': 'ak47', AWP: 'awp', 'M4A1-S': 'm4a1s', 'Glock-18': 'pistol', 'USP-S': 'pistol',
};
export const ARMS_GLB: Record<Side, string> = { TR: 'arms_t', CT: 'arms_ct' };
export type Hand = 'right' | 'left';
/** As duas pistolas têm a mesma empunhadura, então o arquivo guarda uma só. */
export const armsNode = (id: WeaponModelId, hand: Hand) => `${id === 'Glock-18' ? 'USP-S' : id}|${hand}`;

const BASE = '/models/weapons/';
const requests = new Map<string, Promise<void>>();
const weapons = new Map<WeaponModelId, WeaponPart[]>();
const arms = new Map<string, WeaponPart[]>();

/** O three troca caracteres dos nomes de nó; o original viaja em `userData.part`. */
function partsOf(root: THREE.Object3D): WeaponPart[] {
  const parts: WeaponPart[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const [slot, material] = String(object.userData.part).split('|') as [Slot, MaterialKey];
    parts.push({ slot, material, geometry: object.geometry as THREE.BufferGeometry });
    for (const m of [object.material as THREE.Material | THREE.Material[]].flat()) m.dispose();
  });
  if (!parts.length) throw new Error('Modelo .glb sem malhas.');
  return parts;
}

/** Lê um .glb já baixado: um grupo por arma ou por empunhadura, com o nome em `userData.model`. */
export async function parseModelGlb(data: ArrayBuffer): Promise<Map<string, WeaponPart[]>> {
  const { scene } = await new GLTFLoader().parseAsync(data, '');
  const out = new Map<string, WeaponPart[]>();
  scene.traverse((object) => {
    const { model } = object.userData as { model?: string };
    if (model) out.set(model, partsOf(object));
  });
  if (!out.size) throw new Error('Arquivo .glb sem modelos.');
  return out;
}

async function download(name: string): Promise<ArrayBuffer> {
  const response = await fetch(`${BASE}${name}.glb`);
  if (!response.ok) throw new Error(`${name}.glb: ${response.status}`);
  return response.arrayBuffer();
}

function once(name: string, read: (data: ArrayBuffer) => Promise<void>): Promise<void> {
  let pending = requests.get(name);
  if (!pending) {
    pending = download(name).then(read);
    requests.set(name, pending);
    // Falhou: a próxima partida tenta de novo. Até lá, vale a geometria desenhada na hora.
    pending.catch(() => requests.delete(name));
  }
  return pending;
}

/** Baixa armas e braços uma vez por sessão. Nunca rejeita: sem arquivo ou fora do navegador, fica a geometria síncrona. */
export async function preloadWeaponModels(ids = Object.keys(WEAPON_GLB) as WeaponModelId[]): Promise<void> {
  if (typeof window === 'undefined' || !/^https?:$/.test(window.location?.protocol ?? '')) return;
  const files = new Set(ids.flatMap((id) => WEAPON_GLB[id] ?? []));
  await Promise.allSettled([
    ...[...files].map((name) => once(name, async (data) => {
      for (const [id, parts] of await parseModelGlb(data)) weapons.set(id as WeaponModelId, parts);
    })),
    ...(['TR', 'CT'] as const).map((side) => once(ARMS_GLB[side], async (data) => {
      for (const [grip, parts] of await parseModelGlb(data)) arms.set(`${side}|${grip}`, parts);
    })),
  ]);
}

export const weaponParts = (id: WeaponModelId): WeaponPart[] | undefined => weapons.get(id);
export const armsParts = (id: WeaponModelId, hand: Hand, side: Side): WeaponPart[] | undefined => arms.get(`${side}|${armsNode(id, hand)}`);
