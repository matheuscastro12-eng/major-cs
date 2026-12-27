// O que a partida em 3D pede antes de existir. No veto, com o mapa decidido, a conta dos workers (malha, luz, terreno, mundo da engine)
// já começa: não usa a placa de vídeo, e a partida pega pronta ou no meio do caminho.
import { loadMapAssets } from '../../data/maps.ts';
import type { MapAssets } from '../../data/maps.ts';
import type { MapId } from '../../types.ts';
import { dropStage, loadStage } from '../cs/stage.ts';
import { sceneSignal } from '../matchLoad.ts';
import { PIECE_SKINS } from './environment.ts';
import type { Quality } from './environment.ts';
import { MAP_DRESS } from './mapSkins.ts';
import { DEFAULT_SKY, MAP_THEMES } from './mapThemes.ts';
import { makeSceneParts } from './matchScene.ts';
import type { SceneParts } from './matchScene.ts';
import { loadMapBake } from './navPaths.ts';
import type { MapBake } from './navPaths.ts';
import { OPEN_MODELS } from './openModels.ts';
import { WEAPON_GLB } from './weaponModels.ts';

/** Armas, soldado e bomba, em public/: os mesmos em todo mapa, uns 10 MB. */
export const MODEL_FILES: readonly string[] = [
  ...[...new Set(Object.values(WEAPON_GLB))].map((file) => `models/weapons/${file}.glb`),
  ...[OPEN_MODELS.soldier, OPEN_MODELS.c4].map((file) => `models/${file}`),
  'textures/arsenal/detail.webp',
];

/** Fotos das superfícies e do céu deste mapa, em public/: uns 5 MB. */
export function photoFiles(mapId: MapId): string[] {
  const { terrain, horizon, skyPhoto = DEFAULT_SKY } = MAP_THEMES[mapId];
  // Só o pátio do Train tem peça modelada com pele própria.
  const skins = [...Object.values(MAP_DRESS[mapId].skins), ...(mapId === 'de_train' ? Object.values(PIECE_SKINS) : [])];
  const kinds = new Set([...skins.map((skin) => skin.photo), terrain.photo, horizon.photo]);
  return [...[...kinds].flatMap((kind) => [`pbr/${kind}/diff.webp`, `pbr/${kind}/nra.webp`]), skyPhoto.hdr, ...(skyPhoto.view ? [skyPhoto.view] : [])]
    .map((file) => `textures/${file}`);
}

type Parts = Promise<[MapAssets, SceneParts]>;

/** Entre sair do veto e a partida pedir as peças a tela troca, e o código dela pode estar chegando. Passou disto, a pessoa não foi jogar. */
const KEEP_MS = 10_000;
/** A do mapa da vez, e nenhuma outra: pronta, uma cena pesa dezenas de MB. */
let ahead: { mapId: MapId; quality: Quality; parts: Parts } | null = null;
let leaving: ReturnType<typeof setTimeout> | undefined;
/** O assado do mapa enquanto uma cena o segura. Trocar de gráfico no meio (a placa pesou, caiu, ou a pessoa pediu) monta o mesmo mapa outra vez. */
let baked: { mapId: MapId; bake: WeakRef<MapBake> } | null = null;

async function make(mapId: MapId, quality: Quality): Parts {
  const signal = sceneSignal();
  const known = baked?.mapId === mapId ? baked.bake.deref() : undefined;
  // O minimapa também usa a malha crua: sozinha na rede ela chega antes, e quem tem conexão lenta pode abrir por ele.
  const assets = await loadMapAssets(mapId);
  // Trocaram o 3D pelo minimapa enquanto isto baixava: nada mais dele começa.
  signal.throwIfAborted();
  const bake = known ?? await loadMapBake(mapId);
  signal.throwIfAborted();
  // Faltou um arquivo: a próxima montagem tenta de novo.
  if (Object.values(bake).every(Boolean)) baked = { mapId, bake: new WeakRef(bake) };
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
  if (!found) return make(mapId, quality);
  const signal = sceneSignal();
  return found.catch(() => {
    signal.throwIfAborted();
    return make(mapId, quality);
  });
}
