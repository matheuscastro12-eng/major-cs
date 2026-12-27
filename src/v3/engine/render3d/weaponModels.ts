// Modelos .glb das armas, gerados por scripts/generate-weapon-glbs.mjs a partir do mesmo desenho de arsenal/, com a oclusão já assada.
// O .glb traz só geometria: cada malha se chama "parte|material" e o material é o compartilhado da WeaponLibrary.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetBytes, assetUrl } from '../../assets.ts';
import { sceneSignal } from '../matchLoad.ts';
import type { ArsenalId } from './arsenal/draws.ts';
import type { ArsenalPart, PartMaterial, Slot } from './arsenal/kit.ts';
import type { WeaponModelId } from './arsenal/specs.ts';
import { loadArsenalTextures } from './arsenal/surface.ts';

/** Arquivo de cada desenho. As duas pistolas iniciais viajam juntas, e tudo que não é arma de fogo também. */
export const WEAPON_GLB: Record<ArsenalId, string> = {
  'AK-47': 'ak47', AWP: 'awp', 'M4A1-S': 'm4a1s', M4A4: 'm4a4', 'SSG 08': 'ssg08', Galil: 'galil', FAMAS: 'famas', MP9: 'mp9',
  'Desert Eagle': 'deagle', 'Glock-18': 'pistol', 'USP-S': 'pistol',
  KNIFE: 'gear', KARAMBIT: 'gear', C4: 'gear', DEFUSER: 'gear', GRENADE_HE: 'gear', GRENADE_FLASH: 'gear', GRENADE_SMOKE: 'gear', GRENADE_MOLOTOV: 'gear',
};
/** Nome do modelo dentro do arquivo: a versão de 1ª pessoa, ou a leve que os outros jogadores carregam. */
export const modelName = (id: ArsenalId, fine: boolean): string => (fine ? id : `${id}|longe`);

const requests = new Map<string, Promise<void>>();
const models = new Map<string, ArsenalPart[]>();

/** O three troca caracteres dos nomes de nó; o original viaja em `userData.part`. */
function partsOf(root: THREE.Object3D): ArsenalPart[] {
  const parts: ArsenalPart[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const [slot, material] = String(object.userData.part).split('|') as [Slot, PartMaterial];
    const geometry = object.geometry as THREE.BufferGeometry;
    // No glTF, atributo próprio começa com sublinhado.
    const surf = geometry.getAttribute('_surf');
    if (!surf) throw new Error('Modelo .glb de outra versão.');
    geometry.setAttribute('surf', surf);
    geometry.deleteAttribute('_surf');
    parts.push({ slot, material, geometry });
    for (const m of [object.material as THREE.Material | THREE.Material[]].flat()) m.dispose();
  });
  if (!parts.length) throw new Error('Modelo .glb sem malhas.');
  return parts;
}

/** Lê um .glb já baixado: um grupo por arma, com o nome em `userData.model`. */
export async function parseModelGlb(data: ArrayBuffer): Promise<Map<string, ArsenalPart[]>> {
  const { scene } = await new GLTFLoader().parseAsync(data, '');
  const out = new Map<string, ArsenalPart[]>();
  scene.traverse((object) => {
    const { model } = object.userData as { model?: string };
    if (model) out.set(model, partsOf(object));
  });
  if (!out.size) throw new Error('Arquivo .glb sem modelos.');
  return out;
}

async function download(name: string): Promise<ArrayBuffer> {
  const response = await fetch(assetUrl(`models/weapons/${name}.glb`), { signal: sceneSignal() });
  if (!response.ok) throw new Error(`${name}.glb: ${response.status}`);
  return assetBytes(response);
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

/** Baixa armas e texturas uma vez por sessão. Nunca rejeita: sem arquivo ou fora do navegador, fica a geometria síncrona. */
export async function preloadWeaponModels(ids = Object.keys(WEAPON_GLB) as WeaponModelId[]): Promise<void> {
  if (typeof window === 'undefined' || !/^https?:$/.test(window.location?.protocol ?? '')) return;
  const files = new Set([...ids.map((id) => WEAPON_GLB[id]), 'gear']);
  await Promise.allSettled([
    loadArsenalTextures(),
    ...[...files].map((name) => once(name, async (data) => {
      for (const [id, parts] of await parseModelGlb(data)) models.set(id, parts);
    })),
  ]);
}

export const weaponParts = (id: ArsenalId, fine: boolean): ArsenalPart[] | undefined => models.get(modelName(id, fine));
