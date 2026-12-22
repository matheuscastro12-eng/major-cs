// Modelos .glb das armas e dos braços, gerados por scripts/generate-weapon-glbs.mjs a partir do mesmo desenho de weapons3d.ts.
// O .glb traz só geometria: cada malha se chama "parte|material" e o material é o compartilhado da WeaponLibrary.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Side } from '../../types.ts';
import { loadOpenModel } from './openModels.ts';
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

const KNIFE_MATERIALS: Record<string, (side: Side) => MaterialKey> = {
  knife_handle: () => 'polymer', gun_steel: () => 'steel', gun_rubber: () => 'rubber', knife_blade: () => 'blade', knife_edge: () => 'chrome',
  glove: (side) => `glove${side}`, glove_palm: (side) => `palm${side}`, sleeve: (side) => `sleeve${side}`,
};
/** O modelo aberto traz o braço por cima da faca; girado assim, ele entra pelo canto inferior direito da tela. */
const KNIFE_ROLL = -2.25;

/** knife.glb usa nós Knife, HandR e ArmR, sem `userData`: aqui viram as mesmas peças das outras armas. */
export function knifeParts(root: THREE.Object3D, side: Side): { knife: WeaponPart[]; arm: WeaponPart[] } {
  root.updateMatrixWorld(true);
  const out = { knife: [] as WeaponPart[], arm: [] as WeaponPart[] };
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = KNIFE_MATERIALS[(object.material as THREE.Material).name]?.(side);
    if (!material) return;
    const geometry = (object.geometry as THREE.BufferGeometry).clone().applyMatrix4(object.matrixWorld).rotateZ(KNIFE_ROLL);
    // As texturas da biblioteca contam UV em centímetros.
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(uv.array, (v) => v * 12), 2));
    const inHand = /^(handle|Knife)/.test(object.name) || object.parent?.name === 'Knife';
    out[inHand ? 'knife' : 'arm'].push({ slot: 'body', material, geometry });
  });
  if (!out.knife.length || !out.arm.length) throw new Error('knife.glb sem faca ou sem braço.');
  return out;
}

async function loadKnife(): Promise<void> {
  if (weapons.has('KNIFE')) return;
  const model = await loadOpenModel('knife');
  if (!model) return;
  for (const side of ['TR', 'CT'] as const) {
    const { knife, arm } = knifeParts(model.scene, side);
    if (side === 'TR') weapons.set('KNIFE', knife);
    arms.set(`${side}|KNIFE|right`, arm);
  }
}

/** Baixa armas e braços uma vez por sessão. Nunca rejeita: sem arquivo ou fora do navegador, fica a geometria síncrona. */
export async function preloadWeaponModels(ids = Object.keys(WEAPON_GLB) as WeaponModelId[]): Promise<void> {
  if (typeof window === 'undefined' || !/^https?:$/.test(window.location?.protocol ?? '')) return;
  const files = new Set(ids.flatMap((id) => WEAPON_GLB[id] ?? []));
  await Promise.allSettled([
    loadKnife(),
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
