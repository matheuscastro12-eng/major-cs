// Modelos .glb de licença aberta: soldado animado, C4 no chão, barril, container e maleta.
// Tudo opcional: sem rede ou fora do navegador, cada cena fica com o desenho procedural que já tinha.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { assetBytes, assetUrl } from '../../assets.ts';
import { sceneSignal } from '../matchLoad.ts';

export const OPEN_MODELS = {
  soldier: 'characters/operators.glb',
  c4: 'props/c4.glb',
  barrel: 'props/k-survival-barrel.glb',
  container: 'props/k-watercraft-cargo-container-a.glb',
  case: 'props/k-blaster-crate-medium.glb',
} as const;
export type OpenModelId = keyof typeof OPEN_MODELS;

const canFetch = () => typeof window !== 'undefined' && /^https?:$/.test(window.location?.protocol ?? '');

/**
 * Os props da Kenney apontam para uma paleta externa (Textures/colormap.png) que não vem no pacote. Sem isto o
 * carregador pede um arquivo que não existe; a cor e a textura deles são postas pela cena.
 */
export function stripExternalImages(data: ArrayBuffer): ArrayBuffer {
  const view = new DataView(data);
  const length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length))) as {
    images?: { uri?: string }[]; textures?: unknown; materials?: { pbrMetallicRoughness?: { baseColorTexture?: unknown } }[]; extensionsUsed?: string[];
  };
  if (!json.images?.some((image) => image.uri && !image.uri.startsWith('data:'))) return data;
  delete json.images;
  delete json.textures;
  for (const m of json.materials ?? []) delete m.pbrMetallicRoughness?.baseColorTexture;
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(text.length / 4) * 4;
  const rest = new Uint8Array(data, 20 + length);
  const out = new Uint8Array(20 + padded + rest.length).fill(0x20, 20, 20 + padded);
  out.set(new Uint8Array(data, 0, 12));
  const header = new DataView(out.buffer);
  header.setUint32(8, out.length, true);
  header.setUint32(12, padded, true);
  header.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20);
  out.set(rest, 20 + padded);
  return out.buffer;
}

export const parseOpenModel = (data: ArrayBuffer): Promise<GLTF> => new GLTFLoader().parseAsync(stripExternalImages(data), '');

const requests = new Map<OpenModelId, Promise<GLTF | null>>();

/** Uma vez por sessão. null sem rede, sem navegador ou com arquivo ruim; uma falha não fica em cache. */
export function loadOpenModel(id: OpenModelId): Promise<GLTF | null> {
  if (!canFetch()) return Promise.resolve(null);
  let pending = requests.get(id);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(assetUrl(`models/${OPEN_MODELS[id]}`), { signal: sceneSignal() });
      // Servidor de SPA responde index.html com 200 para arquivo que não existe.
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error(`${id}: ${response.status}`);
      return parseOpenModel(await assetBytes(response));
    })().catch(() => {
      requests.delete(id);
      return null;
    });
    requests.set(id, pending);
  }
  return pending;
}

/** Junta todas as malhas em uma geometria só, já com a posição de cada nó aplicada. Só posição e normal. */
export function bakedGeometry(root: THREE.Object3D): THREE.BufferGeometry[] {
  root.updateMatrixWorld(true);
  const out: THREE.BufferGeometry[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const source = object.geometry as THREE.BufferGeometry;
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    geometry.applyMatrix4(object.matrixWorld);
    out.push(geometry);
  });
  return out;
}
