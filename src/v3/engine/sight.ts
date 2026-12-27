// Quem consegue brigar com quem: tabela gravada por scripts/bake-sight3d.ts no <mapa>_meta.json, com base na geometria do mapa.
// Sem three e sem DOM: a mesma conta vale no navegador e no servidor.
import type { MapMeta, MapSight } from '../types.ts';

/** 0 parede entre eles; 1 dá para abrir o ângulo com poucos passos; 2 um já vê o outro. */
export type SightLevel = 0 | 1 | 2;
export interface LaneSpot { originLandmark: string; targetLandmark: string; progress: number }

/** Posição do par (i, j) na metade de cima da matriz. */
export const pairBit = (i: number, j: number): number => (i < j ? (j * (j + 1)) / 2 + i : (i * (i + 1)) / 2 + j);

class SightTable {
  private readonly lanes = new Map<string, { start: number; count: number }>();
  private readonly nodes = new Map<string, number>();
  private readonly clear: Uint8Array;
  private readonly open: Uint8Array;

  constructor({ lanes, clear, open }: MapSight) {
    let start = 0;
    for (const [key, count] of Object.entries(lanes)) {
      this.lanes.set(key, { start, count });
      const [a, b] = key.split('|');
      if (!this.nodes.has(a)) this.nodes.set(a, start);
      if (!this.nodes.has(b)) this.nodes.set(b, start + count - 1);
      start += count;
    }
    const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    this.clear = bytes(clear);
    this.open = bytes(open);
  }

  private index({ originLandmark: a, targetLandmark: b, progress }: LaneSpot): number | undefined {
    if (a === b) return this.nodes.get(a);
    const lane = this.lanes.get(`${a}|${b}`);
    if (lane) return lane.start + Math.round(progress * (lane.count - 1));
    const back = this.lanes.get(`${b}|${a}`);
    return back && back.start + Math.round((1 - progress) * (back.count - 1));
  }

  level(a: LaneSpot, b: LaneSpot): SightLevel {
    const [i, j] = [this.index(a), this.index(b)];
    if (i === undefined || j === undefined) return 1;
    const bit = pairBit(i, j);
    const has = (map: Uint8Array) => (map[bit >> 3] >> (bit & 7)) & 1;
    return has(this.clear) ? 2 : has(this.open) ? 1 : 0;
  }
}

const tables = new WeakMap<MapSight, SightTable>();

/** Mapa sem a tabela: vale a regra antiga, só a distância. */
export function sightLevel(meta: MapMeta, a: LaneSpot, b: LaneSpot): SightLevel {
  if (!meta.sight) return 1;
  let table = tables.get(meta.sight);
  if (!table) tables.set(meta.sight, (table = new SightTable(meta.sight)));
  return table.level(a, b);
}
