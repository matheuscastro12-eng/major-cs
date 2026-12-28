// As fichas dos mapas no servidor: lidas do disco uma vez por processo.
import { readFileSync } from 'node:fs';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

export const MAP_METAS: ReadonlyMap<MapId, MapMeta> = new Map(MAP_IDS.map((id) => [
  id, JSON.parse(readFileSync(new URL(`../public/maps3d/${id}_meta.json`, import.meta.url), 'utf8')) as MapMeta,
]));
