// As texturas do mapa na engine, na ordem em que o BSP numera. O conversor e a página leem a mesma lista.
import type { MapId } from '../../types.ts';
import { MAP_DRESS, skinNames } from '../render3d/mapSkins.ts';
import type { Skin } from '../render3d/mapSkins.ts';

export interface Paint {
  /** Nome da textura no BSP. */
  file: string;
  skin: Skin;
  /** Só na parede: número da tinta que cobre o pé dela, e até que altura, em metros. */
  band?: { paint: number; height: number };
}

export function mapPaints(mapId: MapId): Paint[] {
  const dress = MAP_DRESS[mapId];
  const list: Paint[] = skinNames(dress).map((name, i) => ({ file: `rtm_${i}`, skin: dress.skins[name] }));
  for (const wall of [...list]) {
    const { band, contrast = 1 } = wall.skin;
    if (!band) continue;
    // A barra cobre a cor da foto e deixa o relevo, como no shader do GOTV.
    wall.band = { paint: list.length, height: band.height };
    list.push({ file: `rtm_${list.length}`, skin: { ...wall.skin, color: band.color, own: 0, contrast: contrast * 0.7 } });
  }
  return list;
}
