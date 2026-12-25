/**
 * Fecha a parede que falta nos mapas. A malha de colisão de origem não traz o penhasco nem o miolo de prédio entre um corredor e
 * outro: ali o piso acaba no nada, e na Ancient uma em cada cinco linhas de tiro da engine saía por um lado do mapa e entrava pelo
 * outro (do bomb A até a base TR, por baixo do meio). A regra e a altura das paredes estão em bake-light/walls.ts; onde o mapa tem
 * cidade em volta elas são postas à mão, em bake-light/placedWalls.ts.
 *
 * Também desce até o chão a parede que a malha deixou no ar, e recua o miolo de prédio do <mapa>_nav.json que passava dela para o
 * lado de quem joga (bake-light/feet.ts).
 *
 * As paredes entram na malha antes dos remendos de piso, cada pano com o seu plano em <mapa>_shape.bin: valem para a tela, para
 * a bala e para a visão. Precisa do <mapa>_engine.bin de antes, que diz onde se joga.
 *
 * Rode depois de fill-floors3d.ts e refaça a engine e a luz do mapa em seguida (bake-engine.ts, bake-pro.ts, bake-light.mjs):
 *   node scripts/close-walls3d.ts de_ancient [...]
 * Pode rodar de novo: sem linha por fora do mapa, ou com as paredes já postas, não muda nada.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { playedCells } from './bake-light/eyes.ts';
import { feetOf, trimRoofs } from './bake-light/feet.ts';
import type { Foot, Roof } from './bake-light/feet.ts';
import { PANES, PLACED } from './bake-light/placedWalls.ts';
import { closeWalls, Columns, meshOf, SHALLOW } from './bake-light/walls.ts';
import type { Eye, Wall } from './bake-light/walls.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import type { MapId } from '../src/v3/types.ts';
import { readShape, writeShape } from './shapeFile.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
/** Quantas casas entram no sorteio: todas contra todas. */
const EYES = 2500;
/**
 * Mapa cercado de penhasco no jogo, sem cidade nenhuma para ver em volta: a volta toda ganha muro. Nos outros a beira aberta
 * mostra o horizonte de propósito.
 */
const WHOLE: MapId[] = ['de_ancient'];
/** Fração das linhas livres que pode passar por fora sem o mapa contar como aberto. */
const SPARE = 0.001;
/** Onde a parede desce até o chão e o miolo de prédio recua. Nos outros mapas falta ver por foto o que muda. */
const GROUNDED: MapId[] = ['de_ancient'];
/** Quantas voltas os pés de parede dão, no máximo. */
const ROUNDS = 5;
/** Grossura do miolo de prédio na cena (render3d/environment.ts), em unidades dela. */
const ROOF_DEEP = 4;

const buffer = (file: string) => {
  const b = readFileSync(`${DIR}${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const bytes = (view: ArrayBufferView) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);

function close(mapId: MapId): void {
  const raw = buffer(`${mapId}.bin`);
  const tris = trianglesOf(raw);
  const world = new EngineWorld(unpackWorld(gunzipSync(readFileSync(`${DIR}${mapId}_engine.bin`))), tris);
  const m = world.metre;
  const on = playedCells(world.data);
  const cells = [...on.keys()].filter((c) => on[c]);
  const foot = (c: number): Eye => ({ x: world.cellX(c), y: world.cellY(c), z: world.cellZ(c) });
  const feet = Float32Array.from([...on.keys()].flatMap((c) => { const { x, y, z } = foot(c); return [x, y, z]; }));
  let seed = 7;
  const draw = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = Array.from({ length: EYES }, () => cells[Math.floor(draw() * cells.length)]);
  const eyes = pick.map((c) => { const p = foot(c); return { ...p, y: p.y + (world.isLow(c) ? 1.17 : 1.62) }; });
  /** Já há parede no meio do primeiro pano? */
  const stands = ({ points: [[ax, az], [bx, bz]], low, high: [top] }: Wall) => {
    const long = Math.hypot(bx - ax, bz - az) * 10;
    const [x, y, z, ox, oz] = [(ax + bx) / 2, (low + top) / 2, (az + bz) / 2, (bz - az) / long, (ax - bx) / long];
    return !world.clear(x - ox, y, z - oz, x + ox, y, z + oz);
  };
  const placed = PLACED[mapId]?.walls.filter((w) => !stands(w));
  const names = pick.map((c) => world.landmarkOf(c));
  const wanted = (a: number, b: number) => PLACED[mapId]?.between.includes([names[a], names[b]].sort().join('|')) ?? true;
  const flat = Float64Array.from(tris, (v) => v / m);
  /** O que entra na malha: o plano é o de um triângulo que já existe (`of`), ou um novo por pano. */
  const added: { tris: number[]; plane: number; of?: number }[] = [];
  if (placed && !placed.length) console.log(`${mapId}: as paredes já estão na malha`);
  else if (placed || WHOLE.includes(mapId)) {
    const made = closeWalls({
      tris: flat, feet, played: cells.map(foot), eyes, may: (a, b) => wanted(a, b) && world.maySee(pick[a], pick[b]), whole: WHOLE.includes(mapId), placed,
    });
    // O resto que a volta anterior não alcançou não vale parede nova.
    const shut = made.before < made.clear * SPARE;
    if (!shut) added.push(...made.tris);
    console.log(`${mapId}: ${made.before} linhas por fora de ${made.clear} livres (${((100 * made.before) / made.clear).toFixed(1)}%), ${made.open[0]} olhares para o horizonte; com ${made.walls.length} paredes e ${made.tris.length} triângulos sobram ${made.after} e ${made.open[1]}${shut ? '; já fechado, nada entra' : ''}`);
  }
  // O pano afunda no piso; a caixa fica em pé em cima dele, para sair de cena com o caixote que a troca.
  for (const pane of PANES[mapId]?.filter((w) => !stands(w)) ?? []) added.push(...meshOf(pane, pane.closed ? 0 : SHALLOW));
  if (GROUNDED.includes(mapId)) {
    const played = cells.map(foot);
    const all = [...on.keys()].map(foot);
    const start = [...flat, ...added.flatMap((t) => t.tris)];
    const hung: Foot[] = [];
    // O pé que desce mostra o vizinho que ele não alcançou: vai até não sobrar nenhum.
    for (let turn = 0; turn < ROUNDS; turn++) {
      const now = Float64Array.from([...start, ...hung.flatMap((f) => f.tris)]);
      const more = feetOf({ tris: now, columns: new Columns(now, feet), cells: all, played, eyes, may: (a, b) => world.maySee(pick[a], pick[b]) })
        // O plano é o da parede de onde o pé desceu. A parede desta mesma rodada ainda não tem um: fica para a próxima.
        .map((f) => ({ ...f, from: f.from * 9 < start.length ? f.from : hung[(f.from - start.length / 9) >> 1].from }))
        .filter((f) => f.from * 9 < flat.length);
      if (!more.length) break;
      hung.push(...more);
    }
    const now = [...start, ...hung.flatMap((f) => f.tris)];
    added.push(...hung.flatMap((f) => [0, 9].map((v) => ({ tris: f.tris.slice(v, v + 9), plane: 0, of: f.from }))));
    const file = `${DIR}${mapId}_nav.json`;
    const nav = JSON.parse(readFileSync(file, 'utf8')) as { roofs: Roof[] };
    const roofs = nav.roofs.map((r) => r.map((v) => v / m) as Roof);
    const kept = trimRoofs({ roofs, deep: ROOF_DEEP / m, tris: Float64Array.from(now), played })
      .map((r) => nav.roofs[roofs.indexOf(r)] ?? r.map((v) => Math.round(v * m * 1000) / 1000) as Roof);
    console.log(`${mapId}: ${hung.length} pés de parede; ${nav.roofs.length} blocos de telhado viram ${kept.length}`);
    writeFileSync(file, JSON.stringify({ ...nav, roofs: kept }));
  }
  if (!added.length) return;

  const [nv, nt] = new Uint32Array(raw, 0, 2);
  const [pos, uv, idx] = [new Float32Array(raw, 8, nv * 3), new Float32Array(raw, 8 + nv * 12, nv * 2), new Uint32Array(raw, 8 + nv * 20, nt * 3)];
  const shape = readShape(`${DIR}${mapId}_shape.bin`);
  const corners = Float32Array.from(added.flatMap((t) => t.tris.map((v) => v * m)));
  const n = added.length;
  const at = shape.filled * 3;
  writeFileSync(`${DIR}${mapId}.bin`, Buffer.concat([
    bytes(Uint32Array.of(nv + n * 3, nt + n)), bytes(pos), bytes(corners),
    bytes(uv), bytes(Float32Array.from({ length: n * 6 }, (_, i) => (i % 2 ? 0.5 - corners[(i >> 1) * 3 + 2] / 100 : 0.5 + corners[(i >> 1) * 3] / 100))),
    bytes(idx.subarray(0, at)), bytes(Uint32Array.from({ length: n * 3 }, (_, i) => nv + i)), bytes(idx.subarray(at)),
  ]));

  // Um plano por pano: normal e área, como os outros. O pé soma a área dele no plano da parede.
  const table = [...shape.table];
  let last = -1;
  const of = added.map((t, i) => {
    const p = t.tris.map((v) => v * m);
    const [ux, uy, uz, vx, vy, vz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2], p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const c = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const size = Math.hypot(c[0], c[1], c[2]) || 1;
    if (t.of === undefined && (t.plane !== last || (i && t.plane === 0 && added[i - 1].plane !== 0))) { table.push(...c.map((v) => v / size), 0); last = t.plane; }
    const plane = t.of === undefined ? table.length / 4 - 1 : shape.of[t.of];
    if (plane < shape.table.length / 4 || t.of === undefined) table[plane * 4 + 3] += size / 2;
    return plane;
  });
  const faces = Uint16Array.from([...shape.of.subarray(0, shape.filled), ...of, ...shape.of.subarray(shape.filled)]);
  writeShape(`${DIR}${mapId}_shape.bin`, { table: Float32Array.from(table), of: faces, filled: shape.filled + n });
  const text = readFileSync(`${DIR}${mapId}_meta.json`, 'utf8');
  writeFileSync(`${DIR}${mapId}_meta.json`, text.replace(/"vertices": \d+/, `"vertices": ${nv + n * 3}`).replace(/"triangles": \d+/, `"triangles": ${nt + n}`));
}

for (const id of process.argv.slice(2) as MapId[]) close(id);
