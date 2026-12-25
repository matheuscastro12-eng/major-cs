// Traz o mundo da engine para a partida no navegador: baixa o mapa assado uma vez e o pendura no meta que a simulação já recebe.
import { loadMapAssets } from '../../data/maps.ts';
import type { MapId, MapMeta } from '../../types.ts';
import { offThread, publicUrl } from '../offThread.ts';
import '../offThread.hire.ts';
import { Ground } from './ground.ts';
import type { Stage } from './state.ts';
import { EngineWorld } from './world.ts';

/** Um mundo pesa uns 50 MB: ficam só o mapa que está em jogo e o anterior. */
const STAGES_KEPT = 2;
const stages = new Map<MapId, Promise<Stage | null>>();

async function fetchStage(mapId: MapId): Promise<Stage> {
  const { data, parts } = await offThread('world', publicUrl(`maps3d/${mapId}_engine.bin`), (await loadMapAssets(mapId)).buffer);
  const ground = new Ground(new EngineWorld(data, parts), mapId);
  // Quem está exposto a quem, dos dois lados: na primeira pergunta do round custava de 5 a 20 ms.
  ground.danger('TR');
  ground.danger('CT');
  return { world: ground.world, ground };
}

/** O mundo de um mapa, ou null quando não deu para baixar: aí a partida corre na simulação antiga. Uma falha não fica guardada. */
export function loadStage(mapId: MapId): Promise<Stage | null> {
  let stage = stages.get(mapId);
  if (!stage) {
    stage = fetchStage(mapId).catch((error: unknown) => {
      console.warn(`Engine sem o mundo de ${mapId}:`, error);
      stages.delete(mapId);
      return null;
    });
    if (stages.size >= STAGES_KEPT) stages.delete(stages.keys().next().value!);
  } else stages.delete(mapId);
  stages.set(mapId, stage);
  return stage;
}

/** O mundo foi adiantado e a partida não veio: devolve a memória dele. */
export const dropStage = (mapId: MapId): void => void stages.delete(mapId);

/** Meta do mapa com o mundo dentro. `record` guarda os quadros para quem vai desenhar a partida. */
export async function loadStagedMeta(mapId: MapId, record: boolean): Promise<MapMeta> {
  const [{ meta }, stage] = await Promise.all([loadMapAssets(mapId), loadStage(mapId)]);
  return stage ? { ...meta, stage: { ...stage, record } } : meta;
}
