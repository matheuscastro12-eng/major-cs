// O que a partida em 3D pede antes de existir. No veto, com o mapa decidido, a conta dos workers (malha, luz, terreno, mundo da engine)
// já começa: não usa a placa de vídeo, e a partida pega pronta ou no meio do caminho.
import { loadMapAssets } from '../../data/maps.ts';
import type { MapAssets } from '../../data/maps.ts';
import type { MapId } from '../../types.ts';
import { dropStage, loadStage } from '../cs/stage.ts';
import type { Quality } from './environment.ts';
import { makeSceneParts } from './matchScene.ts';
import type { SceneParts } from './matchScene.ts';
import { loadMapBake } from './navPaths.ts';

type Parts = Promise<[MapAssets, SceneParts]>;

/** Entre sair do veto e a partida pedir as peças a tela troca, e o código dela pode estar chegando. Passou disto, a pessoa não foi jogar. */
const KEEP_MS = 10_000;
/** A do mapa da vez, e nenhuma outra: pronta, uma cena pesa dezenas de MB. */
let ahead: { mapId: MapId; quality: Quality; parts: Parts } | null = null;
let leaving: ReturnType<typeof setTimeout> | undefined;

async function make(mapId: MapId, quality: Quality): Parts {
  const [assets, bake] = await Promise.all([loadMapAssets(mapId), loadMapBake(mapId)]);
  return [assets, await makeSceneParts(mapId, assets, bake, quality)];
}

/** Começa a cena deste mapa e larga a de outro. Devolve como desistir dela. */
export function startScene(mapId: MapId, quality: Quality): () => void {
  clearTimeout(leaving);
  if (ahead?.mapId !== mapId || ahead.quality !== quality) {
    const parts = make(mapId, quality);
    // Falhou aqui, ninguém está vendo: a partida tenta de novo e é ela quem avisa.
    parts.catch(() => {});
    ahead = { mapId, quality, parts };
  }
  void loadStage(mapId);
  const mine = ahead;
  return () => {
    if (ahead !== mine) return;
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      ahead = null;
      dropStage(mapId);
    }, KEEP_MS);
  };
}

/** As peças saem daqui uma vez só: a cena que as leva fica com a memória delas. */
export function takeScene(mapId: MapId, quality: Quality): Parts {
  const found = ahead?.mapId === mapId && ahead.quality === quality ? ahead.parts : null;
  clearTimeout(leaving);
  ahead = null;
  return found ? found.catch(() => make(mapId, quality)) : make(mapId, quality);
}
