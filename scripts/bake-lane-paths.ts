// Por onde se anda de um callout ao vizinho, tirado do chão da engine: é o que a prancheta desenha no radar, para a rota de
// uma jogada seguir o corredor e não cortar parede.  node scripts/bake-lane-paths.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MAP_IDS, MAP_LANES } from '../src/v3/data/maps.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';
import { radarOf } from './radar-of.ts';

const MAPS = new URL('../public/maps3d/', import.meta.url).pathname;
const OUT = new URL('../src/v3/data/lanePaths.ts', import.meta.url).pathname;
/** Folga de corpo na linha reta entre duas viradas, em metros, e o desvio no radar que não aparece no desenho. */
const ROOM = 0.5;
const PLAIN = 0.005;

type Point = [x: number, y: number];

/** Tira os pontos que não mudam o desenho (Douglas-Peucker). */
function simplify(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
  const off = ([x, y]: Point) => Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / long;
  let far = 0;
  for (let i = 1; i < points.length - 1; i++) if (off(points[i]) > off(points[far])) far = i;
  return far === 0 || off(points[far]) < PLAIN ? [a, b] : [...simplify(points.slice(0, far + 1)).slice(0, -1), ...simplify(points.slice(far))];
}

function lanesOf(mapId: MapId): Record<string, number[]> {
  const mesh = readFileSync(`${MAPS}${mapId}.bin`);
  const world = new EngineWorld(unpackWorld(gunzipSync(readFileSync(`${MAPS}${mapId}_engine.bin`))), trianglesOf(mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength) as ArrayBuffer));
  const radar = radarOf(JSON.parse(readFileSync(`${MAPS}${mapId}_meta.json`, 'utf8')) as MapMeta, world.metre);
  return Object.fromEntries(MAP_LANES[mapId].map(([from, to]) => {
    const [start, goal] = [world.anchor(from), world.anchor(to)];
    const field = world.field(goal);
    const cells = [start];
    for (let node = world.nodeOf[start], k = 0; field[node] > 0 && k < 4000; k++) {
      const next = world.onward(field, node);
      if (next === node) break;
      cells.push(world.nodeCell[(node = next)]);
    }
    cells.push(goal);
    // Estica a linha: de cada virada, vai ao ponto mais longe a que se chega andando reto.
    const turns = [start];
    for (let i = 0; i < cells.length - 1;) {
      const at = world.at(cells[i]);
      let j = cells.length - 1;
      while (j > i + 1 && !world.straight(cells[i], at.x, at.z, cells[j], ROOM)) j--;
      turns.push(cells[j]);
      i = j;
    }
    const line = simplify(turns.map((c) => radar(world.at(c))));
    return [`${from}|${to}`, line.slice(1, -1).flat().map((v) => Math.round(v * 1000))];
  }));
}

const body = MAP_IDS.map((mapId) => {
  const lanes = Object.entries(lanesOf(mapId));
  console.log(mapId, lanes.length, 'corredores', lanes.reduce((n, [, p]) => n + p.length / 2, 0), 'viradas');
  return `  ${mapId}: {\n${lanes.map(([lane, points]) => `    '${lane}': [${points.join(', ')}],`).join('\n')}\n  },`;
}).join('\n');
writeFileSync(OUT, `// Gerado por scripts/bake-lane-paths.ts a partir do chão da engine. Não edite à mão.
import type { MapId } from '../types.ts';

/** As viradas do caminho a pé em cada corredor "Origem|Destino", no radar: x e y em milésimos, um atrás do outro. */
export const LANE_PATHS: Record<MapId, Record<string, number[]>> = {
${body}
};
`);
