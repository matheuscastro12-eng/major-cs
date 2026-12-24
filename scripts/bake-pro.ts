/**
 * Leva para o mundo da engine o que as demos do Major mostram: onde cada um segura e o que vigia dali, os arremessos de verdade e
 * onde a C4 é plantada. Rode depois de cada scripts/bake-engine.ts, que grava só o que sai da geometria.
 * node scripts/bake-pro.ts <pasta das tabelas> [mapas]
 *
 * As tabelas (holds_<mapa>.json, nades_<mapa>.json e plants.json) saem da régua das demos, fora do repo. Só entram os arremessos que,
 * soltos com a mesma velocidade no voo da engine, abrem a até dois metros de onde abriram na partida.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Ground } from '../src/v3/engine/cs/ground.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { packWorld, THROW_KINDS, trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import type { BakedSpot, BakedThrow } from '../src/v3/engine/cs/worldFormat.ts';
import { proHolds } from './bake-holds.ts';
import type { HoldTable } from './bake-holds.ts';
import { MAP_UNIT_POSITIONS } from '../src/v3/data/maps.ts';
import type { MapId, UtilityId } from '../src/v3/types.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
/** Erro máximo, em metros, entre onde a granada abriu na demo e onde abre na engine. */
const MISS_M = 2;
type Row = (number | string | null)[];
interface Table { rounds: number; cols: string[]; rows: Row[] }
interface Plants { maps: Record<string, Record<'A' | 'B', { spots: number[][] }>> }

const [folder, ...chosen] = process.argv.slice(2);
if (!folder) throw new Error('Diga a pasta das tabelas.');
const plants = JSON.parse(readFileSync(`${folder}/plants.json`, 'utf8')) as Plants;
const round = (v: number, by = 100) => Math.round(v * by) / by;

for (const mapId of (chosen.length ? chosen : Object.keys(plants.maps)) as MapId[]) {
  const source = `${folder}/nades_${mapId.slice(3)}.json`;
  if (!existsSync(source)) continue;
  const { rounds, cols, rows } = JSON.parse(readFileSync(source, 'utf8')) as Table;
  const at = Object.fromEntries(cols.map((c, i) => [c, i]));
  const path = `${DIR}${mapId}_engine.bin`;
  const data = unpackWorld(gunzipSync(readFileSync(path)));
  const mesh = readFileSync(`${DIR}${mapId}.bin`);
  // Sem os pontos já gravados: os calculados que completam os reais saem da geometria, rode quantas vezes rodar.
  const world = new EngineWorld({ ...data, spots: undefined }, trianglesOf(mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength) as ArrayBuffer));
  const num = (r: Row, k: string) => Number(r[at[k]] ?? 0);
  const throws = rows.filter((r) => Number(r[at.errcs] ?? r[at.err] ?? 99) <= MISS_M).filter((r) => {
    const c = world.below(num(r, 'x'), num(r, 'z'), num(r, 'y'), 0.6);
    return c >= 0 && Math.abs(world.cellY(c) - num(r, 'y')) < 0.7;
  }).map((r): BakedThrow => [
    THROW_KINDS.indexOf(r[at.kind] as UtilityId), r[at.side] === 'TR' ? 0 : 1, round(num(r, 'n') / rounds, 1000), round(num(r, 't25'), 10), round(num(r, 't75'), 10), num(r, 'after') > 0.5 ? 1 : 0,
    ...(['x', 'y', 'z', 'run', 'dir'] as const).map((k) => round(num(r, k))), num(r, 'air') > 0.5 ? 1 : 0,
    ...(['yaw', 'pitch', 'hx', 'hy', 'hz', 'vx', 'vy', 'vz', 'fly', 'px', 'py', 'pz'] as const).map((k) => round(num(r, k))),
  ] as unknown as BakedThrow);
  const cells: Record<string, number[]> = {};
  for (const site of ['A', 'B'] as const) {
    const list = (plants.maps[mapId]?.[site].spots ?? []).flatMap(([x, y, z, , , n]) => {
      const c = world.below(x, z, y, 0.6);
      return c >= 0 ? Array.from({ length: Math.min(6, n) }, () => c) : [];
    });
    if (list.length) cells[MAP_UNIT_POSITIONS[mapId][site === 'A' ? 'siteA' : 'siteB']] = list;
  }
  const { spots, low } = proHolds(world, new Ground(world, mapId), JSON.parse(readFileSync(`${folder}/holds_${mapId.slice(3)}.json`, 'utf8')) as HoldTable);
  const held = Object.fromEntries(Object.entries(spots).map(([key, list]) => [key, list.map(([cell, weight, watch], i): BakedSpot => [cell, weight, watch, low[key][i]])]));
  const file = gzipSync(packWorld({ ...data, spots: { ...data.spots, ...held }, throws, plants: cells }), { level: 9 });
  writeFileSync(path, file);
  console.log(`${mapId}: ${Object.values(held).flat().length} postos em ${Object.keys(held).length} callouts, ${throws.length} de ${rows.length} arremessos, ${throws.reduce((s, t) => s + t[2], 0).toFixed(1)} por round; plants ${Object.entries(cells).map(([k, c]) => `${k} ${new Set(c).size}`).join(', ')}; ${(file.length / 1024).toFixed(0)} KB`);
}
