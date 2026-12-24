/**
 * Postos de guarda tirados das demos do Major: onde os profissionais param em cada callout, o que a mira deles vigia dali e
 * se ficam agachados. Sai no formato de ponto assado, para o bake pôr no lugar dos calculados (engine/cs/ground.ts).
 *
 * Só mede e mostra, não grava nada: node scripts/bake-holds.ts <pasta das tabelas> [mapas]
 * As tabelas (holds_<mapa>.json) saem da régua das demos, fora do repo.
 */
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Ground, turn } from '../src/v3/engine/cs/ground.ts';
import { eyeHeight } from '../src/v3/engine/cs/guns.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import type { BakedSpot } from '../src/v3/engine/cs/worldFormat.ts';
import type { MapId, Side } from '../src/v3/types.ts';

type Row = (string | number | number[][])[];
/** Tabela de postos de um mapa: uma linha por lugar em que alguém ficou 2 s ou mais, separadas por fase do round. */
export interface HoldTable { cols: string[]; sets: Record<string, Row[]> }
/** Os pontos por "callout|lado" e, na mesma ordem, quanto do tempo se fica agachado em cada um, de 0 a 1. */
export interface ProHolds { spots: Record<string, BakedSpot[]>; low: Record<string, number[]> }

/** Fases que contam para cada lado. A retomada e a execução são passagem, não guarda. */
const PHASES: Record<Side, string[]> = {
  CT: ['ct_setup', 'ct_meio'],
  TR: ['tr_setup', 'tr_meio', 'tr_posplant_a', 'tr_posplant_b'],
};
/** Em cima de caixa ou mureta que a grade não tem: a engine não sobe ali. */
const LIFTED_M = 0.4;
/** Até onde do posto real se procura chão em que o bot cabe em pé. */
const STAND_M = 0.8;
const ROOM_CM = 45;
/** Postos mais perto que isto são o mesmo lugar. */
const SAME_M = 1;
const FEWEST = 4;
const MOST = 10;
/** Distância e peso dos pontos calculados que completam um callout com poucos postos reais. */
const FILL_APART_M = 1.9;
const FILL_WEIGHT = 0.25;
const SIGHT_M = 46;
const WATCHED = 4;
const WATCH_APART_M = 2.5;
/**
 * Em três de cada quatro postos o pro passa 90% do tempo ou mais no mesmo ângulo. As vigias calculadas só entram nos outros,
 * e só até tantos graus do ângulo principal. Com STEADY acima de 1 elas entram em todos.
 */
const STEADY = 0.9;
const ASIDE_DEG = 50;
/** Peso de uma vigia de apoio contra a principal. Perto dele, para valer quando um companheiro já cobre a principal. */
const ASIDE = 0.6;
/** O ângulo guardado fica rente à quina: sem alcance em linha reta, vale a mira um pouco para o lado, em graus. */
const FAN = [0, 1.5, -1.5, 3, -3, 5, -5];
const DEEP_M = 8;
/** Um em cada seis espera escondido, com a mira na parede a um metro: o bot olha para a beirada mais perto dela. */
const EDGE = Array.from({ length: 11 }, (_, i) => 10 + i * 5).flatMap((a) => [a, -a]);

interface Post { cell: number; weight: number; low: number; still: number; aims: number[] }

/** Chão alcançável em que o bot cabe em pé, no posto ou o mais perto dele; -1 se não há. */
function footing(w: EngineWorld, x: number, y: number, z: number): number {
  const home = w.field(w.anchor('CTSpawn'));
  let [best, least] = [-1, STAND_M + 1e-6];
  const reach = Math.ceil(STAND_M / w.size);
  for (let a = -reach; a <= reach; a++) {
    for (let b = -reach; b <= reach; b++) {
      const c = w.below(x + a * w.size, z + b * w.size, y, 0.5);
      if (c < 0 || w.data.room[c] < ROOM_CM || w.isLow(c) || Math.abs(w.cellY(c) - y) > 0.6 || w.distance(home, c) === Infinity) continue;
      const d = Math.hypot(w.cellX(c) - x, w.cellZ(c) - z);
      if (d < least) [best, least] = [c, d];
    }
  }
  return best;
}

/**
 * A célula que a mira de verdade vigia: segue o raio do olho até a parede e volta até um piso em que a cabeça de alguém
 * apareceria na altura dela. -1 se o ponto não enxerga nada por ali.
 */
function aimed(ground: Ground, cell: number, x: number, y: number, z: number, yaw: number, pitch: number, low: number): number {
  const w = ground.world;
  const eye = y + eyeHeight(low);
  // Primeiro com a cabeça perto da linha da mira; depois em qualquer altura; por último, na beirada da parede que ela encara.
  for (const [fan, slack, enough] of [[FAN, 0.7, DEEP_M], [FAN, 3, DEEP_M], [EDGE, 0.7, 0]] as const) {
    let [best, deep] = [-1, 0];
    for (const aside of fan) {
      const a = yaw + (aside * Math.PI) / 180;
      const [dx, dy, dz] = [Math.sin(a) * Math.cos(pitch), Math.sin(pitch), Math.cos(a) * Math.cos(pitch)];
      const wall = SIGHT_M * (w.hit(x, eye, z, x + dx * SIGHT_M, eye + dy * SIGHT_M, z + dz * SIGHT_M) ?? 1);
      for (let d = wall - 0.3; d > Math.max(3, deep); d -= w.size) {
        const c = w.below(x + dx * d, z + dz * d, eye + dy * d, 0);
        if (c < 0 || Math.abs(eye + dy * d - w.cellY(c) - eyeHeight(0)) > slack || w.gap(cell, c) > SIGHT_M || !ground.sees(cell, c)) continue;
        [best, deep] = [c, d];
        break;
      }
      if (best >= 0 && deep >= enough) break;
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** O que se vigia de um ponto: a mira real, a de quem mais parou ali, e o que os pontos calculados perto dele já olham. */
function watching(ground: Ground, post: Post, near: ReturnType<Ground['spots']>): BakedSpot[2] {
  const w = ground.world;
  const [main, ...rest] = post.aims;
  const yaw = (c: number) => Math.atan2(w.cellX(c) - w.cellX(post.cell), w.cellZ(c) - w.cellZ(post.cell));
  const list: [number, number][] = [[main, 1]];
  const add = (cell: number, weight: number) => {
    if (list.length < WATCHED && list.every(([c]) => w.gap(c, cell) >= WATCH_APART_M) && ground.sees(post.cell, cell)) list.push([cell, weight]);
  };
  for (const cell of rest) add(cell, ASIDE);
  if (post.still < STEADY) for (const spot of [...near].sort((a, b) => w.gap(a.cell, post.cell) - w.gap(b.cell, post.cell))) {
    const top = spot.watch[0]?.weight || 1;
    for (const p of spot.watch) if (Math.abs(turn(yaw(p.cell) - yaw(main))) < (ASIDE_DEG * Math.PI) / 180) add(p.cell, (ASIDE * p.weight) / top);
  }
  return list.map(([cell, weight]) => [cell, round(weight)]);
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** Postos reais de cada callout, com os calculados de `ground` completando onde faltam. `skipped` conta o que ficou de fora e por quê. */
export function proHolds(world: EngineWorld, ground: Ground, holds: HoldTable, skipped: Record<string, number> = {}): ProHolds {
  const at = Object.fromEntries(holds.cols.map((c, i) => [c, i]));
  const out: ProHolds = { spots: {}, low: {} };
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  // O bot vai até o centro do callout e dali só acha o ponto se ele estiver no campo local (world.ts, LOCAL_M: 15 m). Mais
  // longe ele desiste e fica no centro. Com LOCAL_M maior entram mais postos sem mexer aqui.
  const reached = (anchor: number, cell: number) => world.local(cell)[world.nodeOf[anchor]] < Infinity && world.local(anchor)[world.nodeOf[cell]] < Infinity;
  for (const side of ['CT', 'TR'] as const) {
    const byCallout = new Map<string, Post[]>();
    for (const row of PHASES[side].flatMap((phase) => holds.sets[phase] ?? []).sort((a, b) => Number(b[at.w]) - Number(a[at.w]))) {
      const [x, y, z, yaw, pitch, low, weight, lift, still] = ['x', 'y', 'z', 'yaw', 'pitch', 'low', 'w', 'lift', 'still'].map((k) => Number(row[at[k]]));
      if (lift >= LIFTED_M) { skip('em cima de caixa'); continue; }
      const cell = footing(world, x, y, z);
      if (cell < 0) { skip('sem chão'); continue; }
      const name = String(row[at.zone]);
      if (!reached(world.anchor(name), cell)) { skip('longe do centro do callout'); continue; }
      const aim = aimed(ground, cell, x, y, z, yaw, pitch, low);
      if (aim < 0) { skip('mira sem piso'); continue; }
      const posts = byCallout.get(name) ?? [];
      const same = posts.find((p) => world.gap(p.cell, cell) < SAME_M);
      if (same) {
        const sum = same.weight + weight;
        same.low = (same.low * same.weight + low * weight) / sum;
        same.still = (same.still * same.weight + still * weight) / sum;
        same.weight = sum;
        same.aims.push(aim);
      } else posts.push({ cell, weight, low, still, aims: [aim] });
      byCallout.set(name, posts);
    }
    for (const [name, posts] of byCallout) {
      const near = ground.spots(name, side);
      const kept = posts.sort((a, b) => b.weight - a.weight).slice(0, MOST);
      const top = kept[0].weight;
      const list = kept.map((p): { spot: BakedSpot; low: number } => ({ spot: [p.cell, round(p.weight / top), watching(ground, p, near)], low: round(p.low) }));
      for (const s of near) {
        if (list.length >= FEWEST) break;
        if (list.every((p) => world.gap(p.spot[0], s.cell) > FILL_APART_M)) list.push({ spot: [s.cell, round(FILL_WEIGHT * s.weight), s.watch.map((p) => [p.cell, round(p.weight)])], low: 0 });
      }
      out.spots[`${name}|${side}`] = list.map((p) => p.spot);
      out.low[`${name}|${side}`] = list.map((p) => p.low);
    }
  }
  return out;
}

export const proSpots = (world: EngineWorld, ground: Ground, holds: HoldTable): Record<string, BakedSpot[]> => proHolds(world, ground, holds).spots;

if (import.meta.filename === process.argv[1]) {
  const [folder, ...maps] = process.argv.slice(2);
  if (!folder) throw new Error('Diga a pasta das tabelas.');
  const dir = new URL('../public/maps3d/', import.meta.url).pathname;
  for (const mapId of (maps.length ? maps : ['de_ancient', 'de_dust2', 'de_mirage', 'de_inferno']) as MapId[]) {
    const source = `${folder}/holds_${mapId.slice(3)}.json`;
    if (!existsSync(source)) continue;
    const mesh = readFileSync(`${dir}${mapId}.bin`);
    const world = new EngineWorld(unpackWorld(gunzipSync(readFileSync(`${dir}${mapId}_engine.bin`))), trianglesOf(mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength) as ArrayBuffer));
    const ground = new Ground(world, mapId);
    const holds = JSON.parse(readFileSync(source, 'utf8')) as HoldTable;
    const skipped: Record<string, number> = {};
    const { spots, low } = proHolds(world, ground, holds, skipped);
    // Quanto a primeira vigia de cada ponto se afasta da mira real do posto mais perto.
    const at = Object.fromEntries(holds.cols.map((c, i) => [c, i]));
    const off: number[] = [];
    let blind = 0;
    for (const [key, list] of Object.entries(spots)) {
      const [name, side] = key.split('|') as [string, Side];
      const rows = PHASES[side].flatMap((phase) => holds.sets[phase] ?? []).filter((r) => r[at.zone] === name && Number(r[at.lift]) < LIFTED_M);
      for (const [cell, , watch] of list) {
        blind += watch.filter(([c]) => !ground.sees(cell, c)).length;
        const [cx, cz] = [world.cellX(cell), world.cellZ(cell)];
        const yaw = Math.atan2(world.cellX(watch[0][0]) - cx, world.cellZ(watch[0][0]) - cz);
        const real = rows.filter((r) => Math.hypot(Number(r[at.x]) - cx, Number(r[at.z]) - cz) < STAND_M + 0.2).map((r) => (Math.abs(turn(yaw - Number(r[at.yaw]))) * 180) / Math.PI);
        if (real.length) off.push(Math.min(...real));
      }
    }
    off.sort((a, b) => a - b);
    const sizes = Object.values(spots).map((l) => l.length);
    const crouched = Object.values(low).flat().filter((v) => v >= 0.5).length;
    console.log(`${mapId}: ${sizes.length} callouts, ${sizes.reduce((s, n) => s + n, 0)} pontos (${Math.min(...sizes)} a ${Math.max(...sizes)} por callout), ${crouched} agachados; `
      + `mira a ${off[off.length >> 1]?.toFixed(1)} graus da real na mediana, ${off[Math.floor(off.length * 0.9)]?.toFixed(1)} em 90%; ${blind} vigias que não se veem; fora: ${JSON.stringify(skipped)}`);
  }
}
