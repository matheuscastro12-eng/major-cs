/**
 * De onde dá para ver o quê em cada mapa: grava `sight` no <mapa>_meta.json.
 * Rode com: node scripts/bake-sight3d.ts [de_mirage ...]
 * No fim grava também src/v3/data/laneLengths.ts, com o comprimento real de cada corredor, de todos os mapas.
 *
 * Lê <mapa>_nav.json, <mapa>_solids.bin e <mapa>.bin. Rode de novo depois de bake-nav3d.ts.
 * Amostra os corredores e guarda dois bits por par de pontos: um já vê o outro, ou se veem abrindo até PEEK_REACH_M cada um.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import { MeshRay } from '../src/v3/engine/render3d/meshRay.ts';
import { NavPaths } from '../src/v3/engine/render3d/navPaths.ts';
import type { LanePosition, MapNavData } from '../src/v3/engine/render3d/navPaths.ts';
import { canSee, lanesWithin } from '../src/v3/engine/render3d/playerMotion.ts';
import { parseSolidBoxes, SolidIndex } from '../src/v3/engine/render3d/solids.ts';
import { pairBit } from '../src/v3/engine/sight.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

/** Altura da linha de visão contra a malha desenhada: a mesma da cena. */
const HEAD_M = 1.5;

function mapRay(mapId: MapId): MeshRay {
  const file = readFileSync(`${DIR}${mapId}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const [vertices, triangles] = new Uint32Array(buffer, 0, 2);
  const position = new Float32Array(buffer, 8, vertices * 3);
  const index = new Uint32Array(buffer, 8 + vertices * 20, triangles * 3);
  return new MeshRay(Float32Array.from({ length: triangles * 9 }, (_, i) => position[index[Math.floor(i / 3)] * 3 + (i % 3)]));
}

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
const SAMPLE_M = 2.5;
const PEEK_REACH_M = 4;
/** Além disto nenhuma arma alcança. */
const FAR_M = 48;

function bake(mapId: MapId): string {
  const path = `${DIR}${mapId}_meta.json`;
  const text = readFileSync(path, 'utf8');
  const meta = JSON.parse(text) as MapMeta;
  const data = JSON.parse(readFileSync(`${DIR}${mapId}_nav.json`, 'utf8')) as MapNavData;
  const file = readFileSync(`${DIR}${mapId}_solids.bin`);
  const solids = new SolidIndex(parseSolidBoxes(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer));
  const nav = new NavPaths(meta, data);
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;

  // As caixas deixam frestas que a parede desenhada fecha: só conta como visão o que as duas liberam.
  const ray = mapRay(mapId);
  const head = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y + HEAD_M * metre, z: p.z });

  const lanes: Record<string, number> = {};
  const spots: LanePosition[] = [];
  const starts = new Map<string, number>();
  for (const key of Object.keys(data.lanes)) {
    const [from, to] = key.split('|');
    const count = Math.max(2, Math.round(nav.laneLength(from, to) / metre / SAMPLE_M) + 1);
    lanes[key] = count;
    starts.set(key, spots.length);
    for (let i = 0; i < count; i++) spots.push({ from, to, t: i / (count - 1) });
  }
  const indexOf = ({ from, to, t }: LanePosition) => {
    const key = `${from}|${to}`;
    return starts.has(key) ? starts.get(key)! + Math.round(t * (lanes[key] - 1)) : starts.get(`${to}|${from}`)! + Math.round((1 - t) * (lanes[`${to}|${from}`] - 1));
  };
  const at = spots.map((s) => nav.at(s.from, s.to, s.t));
  const n = spots.length;
  const seen = Array.from({ length: n }, () => new Uint8Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      const d = Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z) / metre;
      if (d < FAR_M && canSee(at[i], at[j], solids, metre) && ray.hit(head(at[i]), head(at[j])) === null) seen[i][j] = seen[j][i] = 1;
    }
  }
  const near = spots.map((s) => [...new Set(lanesWithin(nav, s, PEEK_REACH_M * metre, (SAMPLE_M / 2) * metre).map(({ lane }) => indexOf(lane)))]);
  const size = Math.ceil((n * (n + 1)) / 2 / 8);
  const [clear, open] = [new Uint8Array(size), new Uint8Array(size)];
  let [direct, reachable] = [0, 0];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      const bit = pairBit(i, j);
      if (seen[i][j]) {
        clear[bit >> 3] |= 1 << (bit & 7);
        direct++;
      }
      if (seen[i][j] || near[i].some((a) => near[j].some((b) => seen[a][b]))) {
        open[bit >> 3] |= 1 << (bit & 7);
        reachable++;
      }
    }
  }
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
  const line = `  "sight": ${JSON.stringify({ lanes, clear: base64(clear), open: base64(open) })},\n`;
  // Só a linha da tabela muda: o resto do arquivo fica como build-maps3d.py escreveu.
  const rest = text.replace(/^ {2}"sight": .*\n/m, '');
  writeFileSync(path, rest.replace(/^( {2}"displayName": .*\n)/m, `$1${line}`));
  const share = (v: number) => `${Math.round((200 * v) / (n * (n + 1)))}%`;
  return `${mapId}: ${n} pontos, ${share(direct)} à vista, ${share(reachable)} abrindo, ${(line.length / 1024).toFixed(0)} KB`;
}

for (const id of process.argv.length > 2 ? (process.argv.slice(2) as MapId[]) : MAP_IDS) console.log(bake(id));

/** Metros de caminho andado em cada corredor: a simulação corre por eles, e não pela linha reta entre os callouts. */
function laneLengths(mapId: MapId): Record<string, number> {
  const read = <T>(kind: string) => JSON.parse(readFileSync(`${DIR}${mapId}_${kind}.json`, 'utf8')) as T;
  const meta = read<MapMeta>('meta');
  const data = read<MapNavData>('nav');
  const nav = new NavPaths(meta, data);
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
  return Object.fromEntries(Object.keys(data.lanes).map((key) => {
    const [from, to] = key.split('|');
    return [key, Math.round((nav.laneLength(from, to) / metre) * 10) / 10];
  }));
}
const rows = MAP_IDS.map((id) => `  ${id}: {\n${Object.entries(laneLengths(id)).map(([key, m]) => `    '${key}': ${m},`).join('\n')}\n  },`);
writeFileSync(new URL('../src/v3/data/laneLengths.ts', import.meta.url), `// Gerado por scripts/bake-sight3d.ts a partir de <mapa>_nav.json. Não edite à mão.
import type { MapId } from '../types.ts';

/** Metros de caminho em cada corredor "Origem|Destino". */
export const LANE_METRES: Record<MapId, Record<string, number>> = {
${rows.join('\n')}
};
`);
