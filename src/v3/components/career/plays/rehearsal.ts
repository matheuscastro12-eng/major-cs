import { loadMapAssets } from "../../../data/maps";
import type { Play } from "../../../data/plays";
import type { PlayThrow } from "../../../data/playThrows";
import { rehearsing } from "../../../engine/cs/rehearse";
import { loadStage } from "../../../engine/cs/stage";

/** O que muda o ensaio das granadas: quem anda por onde, e o que cada um joga. O nome e o ritmo não contam. */
export const nadeKey = ({ mapId, kind, site, men, nades }: Play): string => JSON.stringify([mapId, kind, site, men, nades]);

/** De onde sai cada granada, medido no mapa da partida. null quando o mapa não veio: a jogada vale mesmo assim, e a granada sai no improviso. */
export async function rehearseHere(play: Play, stale: () => boolean): Promise<(PlayThrow | null)[] | null> {
  if (!play.nades.length) return [];
  const [assets, stage] = await Promise.all([loadMapAssets(play.mapId).catch(() => null), loadStage(play.mapId)]);
  if (!assets || !stage) return null;
  const lines: (PlayThrow | null)[] = [];
  for (const line of rehearsing(stage, play, assets.meta)) {
    lines.push(line);
    await new Promise((go) => setTimeout(go, 0));
    if (stale()) return null;
  }
  return lines;
}
