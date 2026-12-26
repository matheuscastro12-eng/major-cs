// De onde sai cada granada das jogadas: procura, no caminho de quem joga, o lugar em que ela abre onde a jogada promete. Os
// arremessos das demos vêm primeiro; sem um que sirva, resolve o arco no chão da engine.
//   node scripts/bake-play-throws.ts [só estas jogadas: as outras ficam como estão no arquivo] [smoke, flash ou molotov: não grava, mostra o que cada um delas alcança]
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../src/v3/data/maps.ts';
import { MAP_PLAYS, PLAY_ROLES } from '../src/v3/data/plays.ts';
import type { Play, PlayNade } from '../src/v3/data/plays.ts';
import { SMOKE_R } from '../src/v3/engine/cs/combat.ts';
import { Ground } from '../src/v3/engine/cs/ground.ts';
import type { LineUp } from '../src/v3/engine/cs/ground.ts';
import { eyeHeight, KNIFE_TOP } from '../src/v3/engine/cs/guns.ts';
import { FIRE_R, flyNades, LEAP_SPEEDS, repeat, solveThrow, SPEEDS } from '../src/v3/engine/cs/nades.ts';
import { createSim, TICK } from '../src/v3/engine/cs/state.ts';
import type { Report, Stage } from '../src/v3/engine/cs/state.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import { OPENING_SEC } from '../src/v3/engine/plays.ts';
import { ctHolds, trHolds } from '../src/v3/engine/tactics/demoPlaybooks.ts';
import type { Zone } from '../src/v3/engine/tactics/demoPlaybooks.ts';
import type { MapId, MapMeta, UtilityId } from '../src/v3/types.ts';
import { radarOf } from './radar-of.ts';

const MAPS = new URL('../public/maps3d/', import.meta.url).pathname;
const OUT = new URL('../src/v3/data/playThrows.ts', import.meta.url).pathname;
/** Metros até o bomb em que o time para e as granadas da porta saem, o mais perto dele que se joga, e quanto se sai do caminho para jogar. */
const DOOR_M = 28;
const RETAKE_M = 30;
const CLOSE_M = 13;
const ASIDE_M = 12;
const FAR_ASIDE_M = 20;
/** No stack ninguém deixa o posto para jogar: a granada que ele promete sai de até tantos metros dele. */
const POST_M = 10;
/** A que distância do callout prometido cada tipo ainda vale: a fumaça tapa, o fogo queima, a flash cega quem olha dali. */
const OFF_M: Record<UtilityId, number> = { smoke: 4.6, molotov: 4, flash: 7.5, he: 5 };
/** Mais perto que isto a granada cai no pé de quem joga: cega, queima ou tapa ele mesmo. */
const NEAR_M: Record<UtilityId, number> = { smoke: 7, molotov: 8, flash: 6, he: 8 };
/** Quantos metros de volta vale a pena andar para jogar de um lugar que ninguém mira. */
const EXPOSED_COST = 40;
/**
 * O mesmo para a de hora marcada. Chegar depois da hora ela aguenta; o que a perde é chegar aonde o outro lado já mira. Antes de
 * ele ter tempo de chegar, lugar nenhum é perigoso.
 */
const MET_COST = 100;
/** Metros por segundo de quem corre até o lugar, e quantos segundos ele ainda fica ali para jogar. */
const RUN_MPS = 5.4;
const STAY_SEC = 2;
/** Quanto pesa cada metro entre as duas granadas que a mesma mão solta na mesma hora. */
const BETWEEN_COST = 0.8;
/** Os últimos metros da saída, de onde a de hora marcada também sai. */
const LAST_M = 14;
/** Altura do olho a mais no alto do pulo. */
const LEAP_UP = 0.6;
const silent: Report = { damage: () => {}, kill: () => {}, shot: () => {} };
const far = (v: number): number => Number(v.toFixed(2));
const KEPT = ['x', 'y', 'z', 'yaw', 'pitch', 'hx', 'hy', 'hz', 'vx', 'vy', 'vz', 'fly'] as const;
/** O arremesso como o arquivo guarda: um centímetro muda o quique, e o que se mede aqui tem de ser o que o jogo repete. */
const stored = (line: LineUp): LineUp => ({ ...line, ...Object.fromEntries(KEPT.map((k) => [k, far(line[k])])) });

type Found = { line: LineUp; score: number; off: number; pro: boolean };
type Way = { nodes: number[]; metres: number[] };
type Spot = { x: number; y: number; z: number };

/** Onde a granada abre de verdade, com os quiques. null se ela estoura no ar ou não para. */
function landing(st: Stage, line: LineUp): Spot | null {
  const s = createSim(st.world, 1, [{ side: 'TR', skill: 80, gun: 'AK-47', armor: 'none', cell: line.cell, nades: [line.kind] }]);
  const [b] = s.bots;
  Object.assign(b, { x: line.x, y: line.y, z: line.z, alive: false });
  repeat(s, b, line);
  let last = { ...line };
  for (let k = 0; k < 15 / TICK && s.nades.length; k++) {
    const [n] = s.nades;
    last = { ...last, x: n.x, y: n.y, z: n.z };
    s.tick++;
    s.t = s.tick * TICK;
    flyNades(st, s, TICK, silent);
  }
  if (line.kind === 'smoke') return s.smokes[0] ?? null;
  if (line.kind === 'molotov') return s.fires[0] ?? null;
  return last;
}

/** Os nós do caminho a pé por estes callouts. */
function walk(w: EngineWorld, stops: string[]): Way {
  const nodes = [w.nodeOf[w.anchor(stops[0])]];
  for (const to of stops.slice(1)) {
    const field = w.field(w.anchor(to));
    for (let node = nodes.at(-1)!, k = 0; field[node] > 1.5 && k < 4000; k++) {
      const next = w.onward(field, node);
      if (next === node) break;
      nodes.push((node = next));
    }
  }
  const metres = [0];
  for (let i = 1; i < nodes.length; i++) metres.push(metres[i - 1] + w.gap(w.nodeCell[nodes[i - 1]], w.nodeCell[nodes[i]]));
  return { nodes, metres };
}

/** O trecho do caminho em que ela pode sair, e o ponto em que quem joga estará na hora. */
function stretch(w: EngineWorld, play: Play, nade: PlayNade): { way: Way; at: number } {
  const stops = play.men[nade.by];
  const { siteA, siteB } = MAP_UNIT_POSITIONS[play.mapId];
  const goal = play.site && w.field(w.anchor(play.site === 'A' ? siteA : siteB));
  // A do começo sai do ponto de espera; a de quem abre ou segura o mapa, também de onde ele ainda está quando a hora chega.
  if (nade.early || !goal || play.kind === 'STACK') {
    const near = walk(w, [play.side === 'TR' ? 'TSpawn' : 'CTSpawn', stops[0]]);
    const hour = play.kind === 'PUSH' ? undefined : OPENING_SEC[play.kind];
    const from = hour ? near.metres.findIndex((d) => near.metres.at(-1)! - d < LAST_M || d > hour * RUN_MPS - LAST_M) : near.nodes.length - 1;
    const nodes = near.nodes.slice(from);
    return { way: { nodes, metres: near.metres.slice(from) }, at: nodes.length - 1 };
  }
  const way = walk(w, play.side === 'CT' ? [stops[0], play.site === 'A' ? siteA : siteB] : stops);
  const door = way.nodes.findIndex((node) => goal[node] <= (play.kind === 'RETAKE' ? RETAKE_M : DOOR_M));
  const end = door < 0 ? way.nodes.length - 1 : door;
  return { way: { nodes: way.nodes.slice(0, end + 1), metres: way.metres.slice(0, end + 1) }, at: end };
}

/** Onde o fogo atrapalha quem joga: o caminho que os nossos ainda têm de fazer quando ele cai. O da largada do ataque apaga antes de eles saírem. */
function ours(w: EngineWorld, play: Play, nade: PlayNade): Spot[] {
  if (play.side === 'TR' && nade.early) return [];
  const { siteA, siteB } = MAP_UNIT_POSITIONS[play.mapId];
  const site = play.site === 'B' ? siteB : siteA;
  const goal = play.site && w.field(w.anchor(site));
  return PLAY_ROLES.flatMap((role) => {
    const stops = play.men[role];
    if (play.kind === 'HOLD' || play.kind === 'STACK') return [w.at(w.anchor(stops[0]))];
    const { nodes } = walk(w, play.kind === 'RETAKE' ? [stops[0], site] : stops);
    const door = play.side === 'CT' || !goal ? 0 : nodes.findIndex((node) => goal[node] <= DOOR_M);
    return nodes.slice(door < 0 ? nodes.length - 1 : door).map((node) => w.at(w.nodeCell[node]));
  });
}

/** `other` é de onde a mesma mão solta a outra granada desta hora. */
function search(st: Stage, play: Play, nade: PlayNade, aside: number, other?: number): Found | null {
  const w = st.world;
  // O fogo não fecha o nosso caminho, e a fumaça que sai junto não pode cair em cima dele.
  const lane = nade.kind === 'molotov' ? ours(w, play, nade) : [];
  const wet = nade.kind === 'molotov' ? play.nades.filter((n) => n.kind === 'smoke' && n.early === nade.early).map((n) => w.at(w.anchor(n.at))) : [];
  const { ground } = st;
  const { siteA, siteB } = MAP_UNIT_POSITIONS[play.mapId];
  const goal = play.site ? w.field(w.anchor(play.site === 'A' ? siteA : siteB)) : null;
  const { way, at } = stretch(w, play, nade);
  const target = w.at(w.anchor(nade.at));
  const danger = ground.danger(play.side);
  const [arrival, met] = [ground.arrival(play.side), ground.exposedAt(play.side)];
  const hour = OPENING_SEC[play.kind];
  const between = other === undefined ? null : w.reach(other);
  // Quanto cada lugar custa antes de se saber se dá para jogar dali.
  const cost = new Map<number, number>();
  let lastAt = -9;
  way.nodes.forEach((node, i) => {
    if (way.metres[i] - lastAt < 2 && i !== at) return;
    lastAt = way.metres[i];
    const early = (way.metres[at] - way.metres[i]) * 0.5;
    w.around(w.nodeCell[node], aside, (n, metres) => {
      const c = w.nodeCell[n];
      if (w.data.room[c] < 45 || w.isLow(c)) return;
      const close = goal ? Math.max(0, CLOSE_M - goal[n]) * 3 : 0;
      const vis = w.data.visOf[c];
      const there = hour && Math.max(hour, (arrival[n] * KNIFE_TOP) / RUN_MPS) + STAY_SEC;
      const value = early + metres + close + danger[vis] * (!there ? EXPOSED_COST : met[vis] < there ? MET_COST : 0) + (between ? between[n] * BETWEEN_COST : 0);
      if (value < (cost.get(n) ?? Infinity)) cost.set(n, value);
    });
  });
  const wanted = [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((k) => {
    const [x, z] = k ? [target.x + Math.sin((k * Math.PI) / 4) * 2.2, target.z + Math.cos((k * Math.PI) / 4) * 2.2] : [target.x, target.z];
    const c = w.below(x, z, target.y, 0.9);
    return c < 0 || Math.abs(w.cellY(c) - target.y) > 1.2 ? [] : [{ x, y: w.cellY(c) + (nade.kind === 'flash' ? 1.8 : 0), z }];
  });
  let best: Found | null = null;
  const consider = (exact: LineUp, base: number, pro: boolean): void => {
    const line = stored(exact);
    const end = landing(st, line);
    if (!end) return;
    const off = Math.hypot(end.x - target.x, end.z - target.z);
    if (Math.hypot(end.x - line.x, end.z - line.z) < NEAR_M[nade.kind]) return;
    if (off > OFF_M[nade.kind] || Math.abs(end.y - target.y) > (nade.kind === 'flash' ? 5 : 2)) return;
    if (lane.some((p) => Math.abs(p.y - end.y) < 2 && Math.hypot(p.x - end.x, p.z - end.z) < FIRE_R + 0.5)) return;
    if (wet.some((p) => Math.abs(p.y - end.y) < 3 && Math.hypot(p.x - end.x, p.z - end.z) < SMOKE_R + 1)) return;
    const score = base + off * 1.5 + (line.air ? 2 : 0) + line.fly;
    if (!best || score < best.score) best = { line, score, off, pro };
  };
  for (const t of ground.throws(play.side)) {
    const base = cost.get(w.nodeOf[t.cell]);
    if (t.kind !== nade.kind || t.after || t.run >= 1 || base === undefined || Math.hypot(t.px - target.x, t.pz - target.z) > 9) continue;
    consider(t, base - 6, true);
  }
  for (const [node, base] of [...cost].sort((a, b) => a[1] - b[1])) {
    if (best && base > (best as Found).score) break;
    const cell = w.nodeCell[node];
    const [x, y, z] = [w.cellX(cell), w.cellY(cell), w.cellZ(cell)];
    for (const leap of [false, true]) {
      const eye = y + eyeHeight(0) + (leap ? LEAP_UP : 0);
      const reach = (p: Spot, slack?: number) => solveThrow(st, x, eye, z, { kind: nade.kind, ...p }, leap ? LEAP_SPEEDS : SPEEDS, slack);
      const to = wanted.find((p) => reach(p)) ?? wanted.find((p) => reach(p, OFF_M[nade.kind]));
      const arc = to && (reach(to) ?? reach(to, OFF_M[nade.kind]));
      if (!arc) continue;
      const flat = Math.cos(arc.pitch) * arc.speed;
      const [vx, vy, vz] = [Math.sin(arc.yaw) * flat, Math.sin(arc.pitch) * arc.speed, Math.cos(arc.yaw) * flat];
      consider({
        kind: nade.kind, share: 0, from: 0, until: 999, after: false, x, y, z, cell, run: 0, dir: 0, air: leap, yaw: arc.yaw, pitch: arc.pitch,
        hx: x + Math.sin(arc.yaw) * 0.35, hy: eye, hz: z + Math.cos(arc.yaw) * 0.35, vx, vy, vz, fly: Math.min(2.4, arc.time + 0.05), px: to.x, py: to.y, pz: to.z,
      }, base, false);
      break;
    }
  }
  return best;
}

const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
/** Com um tipo no segundo argumento, mostra que callouts cada um da jogada alcança com ele: serve para escolher o que o catálogo promete. */
const table = process.argv[3] as UtilityId | undefined;
const baked: [id: string, row: string][] = [];
let [found, pros, missing] = [0, 0, 0];
for (const mapId of MAP_IDS as MapId[]) {
  const plays = MAP_PLAYS[mapId].filter((p) => !only || only.test(p.id));
  if (!plays.length) continue;
  const mesh = readFileSync(`${MAPS}${mapId}.bin`);
  const world = new EngineWorld(unpackWorld(gunzipSync(readFileSync(`${MAPS}${mapId}_engine.bin`))), trianglesOf(mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength) as ArrayBuffer));
  const st: Stage = { world, ground: new Ground(world, mapId) };
  const radar = radarOf(JSON.parse(readFileSync(`${MAPS}${mapId}_meta.json`, 'utf8')) as MapMeta, world.metre);
  for (const play of plays) {
    if (table) {
      // Só o que importa: onde o outro lado segura perto do bomb, e o meio.
      const zones: Zone[] = play.site ? [play.site, 'M'] : ['A', 'M', 'B'];
      const held = new Set(zones.flatMap((zone) => (play.side === 'TR' ? ctHolds(mapId, zone) : trHolds(mapId, zone)).filter((h) => h.share >= 0.03).map((h) => h.k)));
      const rows = [...held].flatMap((at) => {
        const who = [false, true].flatMap((early) => PLAY_ROLES.flatMap((by) => {
          const hit = search(st, play, { by, kind: table, at, ...(early && { early: true as const }) }, play.kind === 'STACK' ? POST_M : FAR_ASIDE_M);
          return hit && hit.score < 40 ? [`${by}${early ? '*' : ''} ${hit.score.toFixed(0)}`] : [];
        }));
        return who.length ? [`${at}: ${who.join(' ')}`] : [`${at}: -`];
      });
      console.log(`${play.id} ${table} | ${rows.join(' | ')}`);
      continue;
    }
    const places = new Map<string, number>();
    const row = play.nades.map((nade) => {
      const hand = `${nade.by}${nade.early ?? ''}`;
      const other = places.get(hand);
      const hit = play.kind === 'STACK' ? search(st, play, nade, POST_M, other) : search(st, play, nade, ASIDE_M, other) ?? search(st, play, nade, FAR_ASIDE_M, other);
      if (!hit) {
        missing++;
        console.log(`SEM LUGAR ${play.id}: ${nade.by} ${nade.kind} ${nade.at}${nade.early ? ' early' : ''} (${play.men[nade.by].join('>')})`);
        return 'null';
      }
      found++;
      pros += Number(hit.pro);
      const { line } = hit;
      places.set(hand, line.cell);
      if (only) console.log(`${play.id}: ${nade.by} ${nade.kind} ${nade.at} ${hit.pro ? 'demo' : 'arco'}${line.air ? ' pulando' : ''} de ${world.landmarkOf(line.cell)}, custo ${hit.score.toFixed(1)}, cai a ${hit.off.toFixed(1)} m, voa ${line.fly.toFixed(1)} s`);
      const [rx, ry] = radar(line);
      return `[${KEPT.map((k) => line[k]).join(', ')}, ${Number(line.air)}, ${Math.round(rx * 1000)}, ${Math.round(ry * 1000)}]`;
    });
    baked.push([play.id, `  '${play.id}': [\n${row.map((r) => `    ${r},`).join('\n')}\n  ],`]);
  }
}
if (!table) console.log(`${found} com lugar (${pros} das demos), ${missing} sem`);
if (only && !table) writeFileSync(OUT, baked.reduce((file, [id, row]) => file.replace(new RegExp(`^  '${id}': \\[\\n(?:    .*\\n)*  \\],$`, 'm'), () => row), readFileSync(OUT, 'utf8')));
if (!only) writeFileSync(OUT, `// Gerado por scripts/bake-play-throws.ts a partir do chão da engine e dos arremessos das demos. Não edite à mão.

/** Um arremesso: os pés, o rumo e a altura da mira, a mão, a velocidade da saída, os segundos no ar, se é pulando, e os pés no radar em milésimos. */
export type PlayThrow = readonly [
  x: number, y: number, z: number, yaw: number, pitch: number, hx: number, hy: number, hz: number, vx: number, vy: number, vz: number, fly: number, air: number, rx: number, ry: number,
];

/** De onde sai cada granada da jogada, na ordem da lista dela. */
export const PLAY_THROWS: Record<string, readonly PlayThrow[]> = {
${baked.map(([, row]) => row).join('\n')}
};
`);
