// O que os workers de offThread.ts sabem fazer. Tudo aqui é função pura: entra dado, sai vetor, e o resultado é o mesmo em qualquer thread.
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { assetBytes } from '../assets.ts';
import { buildWorld, EngineWorld } from './cs/world.ts';
import type { WorldParts } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import type { WorldData } from './cs/worldFormat.ts';
import { growHand } from './render3d/arsenal/hand.ts';
import { unpackDress } from './render3d/dressing/format.ts';
import type { DressData } from './render3d/dressing/format.ts';
import { buildMapParts } from './render3d/environment.ts';
import { packGeometry } from './render3d/packed.ts';
import type { PackedGeometry } from './render3d/packed.ts';
import { packPhotos, surfacePixels } from './render3d/textures.ts';

const gunzip = (body: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<ArrayBuffer> => new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

/** Arquivo em gzip, já aberto. null quando não existe: o servidor de SPA responde a página inicial com 200. */
async function opened(url: string): Promise<ArrayBuffer | null> {
  const res = await fetch(url);
  if (!res.ok || !res.body || res.headers.get('content-type')?.includes('text/html')) return null;
  return gunzip(res.body);
}

export const JOBS = {
  /** Mundo da engine: colunas, caminhos e a árvore de raios. `mesh` é <mapa>.bin. */
  async world(url: string, mesh: ArrayBuffer): Promise<{ data: WorldData; parts: WorldParts }> {
    const raw = await opened(url);
    if (!raw) throw new Error(`Sem ${url}`);
    const data = unpackWorld(new Uint8Array(raw));
    const parts = buildWorld(data, trianglesOf(mesh));
    return { data, parts: { ...parts, paths: new EngineWorld(data, parts).openPaths() } };
  },
  /** Cenário modelado. Vem baixado: daqui de dentro ninguém consegue cancelar o download, e ele é o maior arquivo do mapa. */
  async dress(file: Blob): Promise<DressData> {
    return unpackDress(await gunzip(file.stream()));
  },
  map: buildMapParts,
  surface: surfacePixels,
  photos: packPhotos,
  async sky(url: string): Promise<{ data: Uint16Array<ArrayBuffer>; width: number; height: number }> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const { data, width, height } = new HDRLoader().parse(await assetBytes(res)) as unknown as { data: Uint16Array<ArrayBuffer>; width: number; height: number };
    return { data, width, height };
  },
  hand(): { geometry: PackedGeometry; inverse: number[][] } {
    const { geometry, inverse } = growHand();
    return { geometry: packGeometry(geometry), inverse: inverse.map((m) => m.toArray()) };
  },
};
