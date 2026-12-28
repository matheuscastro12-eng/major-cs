// O mundo da engine no servidor: cada mapa sai do disco uma vez por processo e todas as salas jogam no mesmo.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import { Ground } from '../src/v3/engine/cs/ground.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import type { Stage } from '../src/v3/engine/cs/state.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';
import { MAP_METAS } from './ut-maps.ts';

const FILES = new URL('../public/maps3d/', import.meta.url);
/**
 * Campos de caminho guardados por mapa, uns 60 KB cada. Com 20 salas no mesmo mapa, 200 dos mais usados poupam as mesmas
 * contas que os 500 do navegador, e os sete mapas cheios ficam 105 MB menores.
 */
const KEPT = { near: 200, afar: 40 };

/** mapId → meta do mapa com o mundo e o chão dentro. */
export type StagedMeta = MapMeta & { stage: Stage };
const metas = new Map<MapId, StagedMeta>();

function load(mapId: MapId): StagedMeta {
  const { buffer, byteOffset, byteLength } = readFileSync(new URL(`${mapId}.bin`, FILES));
  const data = unpackWorld(gunzipSync(readFileSync(new URL(`${mapId}_engine.bin`, FILES))));
  const world = new EngineWorld(data, trianglesOf(buffer.slice(byteOffset, byteOffset + byteLength)), KEPT);
  // O que a engine abriria no meio do round, uns 5 a 20 ms de cada vez.
  world.openPaths();
  const ground = new Ground(world, mapId);
  ground.danger('TR');
  ground.danger('CT');
  // Um segundo de registro basta: a sala o lê e esvazia a cada passo (ut/tapeWriter.ts).
  return { ...MAP_METAS.get(mapId)!, stage: { world, ground, record: 1 } };
}

/** Meta de um mapa pronto para a engine. O primeiro pedido carrega, de 0,2 a 0,4 s de processador. */
export function stagedMeta(mapId: MapId): StagedMeta {
  let meta = metas.get(mapId);
  if (!meta) metas.set(mapId, (meta = load(mapId)));
  return meta;
}

/** Carrega os sete antes de aceitar gente: no meio das partidas, cada um travaria todas as salas. Falta de arquivo aparece aqui. */
export function loadStages(): void {
  for (const id of MAP_IDS) stagedMeta(id);
}
