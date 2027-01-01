// Onde mais dá para mandar uma granada na prancheta, além dos callouts: os lugares em que as das demos abrem e, entre eles, chão
// livre a passo regular. Cada ponto leva o nome do callout em que ele fica.
//   node scripts/bake-nade-points.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import { BOUNDS, LOWER_BOUNDS, onFloor } from '../src/v3/components/career/radarFloors.ts';
import { playSpots } from '../src/v3/data/plays.ts';
import { Ground } from '../src/v3/engine/cs/ground.ts';
import { radarOf } from '../src/v3/engine/cs/rehearse.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

const MAPS = new URL('../public/maps3d/', import.meta.url).pathname;
const OUT = new URL('../src/v3/data/nadePoints.ts', import.meta.url).pathname;
/** Metros entre dois pontos: os das demos podem ficar mais juntos, e os do chão preenchem o resto. Menos que isto o dedo não escolhe. */
const DEMO_M = 4;
const FLOOR_M = 6;
/** Espaço livre em volta, em centímetros, para o ponto não ficar colado na parede. */
const ROOM = 60;
/** Diferença de altura que já é outro andar. */
const STOREY_M = 2.4;
const far = (v: number) => Number(v.toFixed(2));

const rows = (MAP_IDS as MapId[]).map((mapId) => {
  const mesh = readFileSync(`${MAPS}${mapId}.bin`);
  const w = new EngineWorld(unpackWorld(gunzipSync(readFileSync(`${MAPS}${mapId}_engine.bin`))), trianglesOf(mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength) as ArrayBuffer));
  const ground = new Ground(w, mapId);
  const radar = radarOf(JSON.parse(readFileSync(`${MAPS}${mapId}_meta.json`, 'utf8')) as MapMeta, w.metre);
  const names = playSpots(mapId);
  const taken = names.map((name) => w.at(w.anchor(name)));
  const spawn = w.field(w.anchor('TSpawn'));
  const out: string[] = [];
  const add = (c: number, metres: number) => {
    const p = w.at(c), at = w.landmarkOf(c);
    if (!names.includes(at) || at === 'TSpawn' || w.data.room[c] < ROOM || w.isLow(c) || !(spawn[w.nodeOf[c]] < 1e4)) return false;
    // Dois andares dividem o mesmo ponto do radar: fica um só, a não ser na Nuke, em que o de baixo tem desenho próprio.
    if (taken.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < metres && (mapId !== 'de_nuke' || Math.abs(q.y - p.y) < STOREY_M))) return false;
    const [rx, ry] = radar(p).map((v) => Math.round(v * 1000));
    const [l, t, r, b] = onFloor(mapId, at, 'upper') ? BOUNDS[mapId] : LOWER_BOUNDS[mapId]!;
    if (rx < l || rx > r || ry < t || ry > b) return false;
    taken.push(p);
    out.push(`    { at: '${at}', spot: [${[far(p.x), far(p.y), far(p.z), rx, ry].join(', ')}] },`);
    return true;
  };
  for (const t of [...ground.throws('TR'), ...ground.throws('CT')].sort((a, b) => b.share - a.share)) {
    const c = w.below(t.px, t.pz, t.py, 0.9);
    if (c >= 0) add(c, DEMO_M);
  }
  const demo = out.length;
  for (const c of w.nodeCell) add(c, FLOOR_M);
  console.log(`${mapId}: ${names.length} callouts, ${demo} das demos, ${out.length - demo} do chão`);
  return `  ${mapId}: [\n${out.join('\n')}\n  ],`;
});
writeFileSync(OUT, `// Gerado por scripts/bake-nade-points.ts a partir do chão da engine e das granadas das demos. Não edite à mão.
import type { MapId } from '../types.ts';
import type { NadeSpot } from './plays.ts';

/** Um ponto a mais para a granada cair, e o callout que lhe dá o nome. */
export interface NadePoint { at: string; spot: NadeSpot }

export const NADE_POINTS: Record<MapId, readonly NadePoint[]> = {
${rows.join('\n')}
};
`);
