import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapId, MapMeta, PlayerRole } from '../../types.ts';
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { C4_SECONDS, createLiveMatchFromLineups, DEFUSE_SECONDS, tickLiveMatch } from '../liveMatch.ts';
import { Ground } from './ground.ts';
import type { Stage } from './state.ts';
import { EngineWorld } from './world.ts';
import { trianglesOf, unpackWorld } from './worldFormat.ts';

const MAPS: MapId[] = ['de_dust2', 'de_mirage', 'de_inferno', 'de_ancient', 'de_nuke', 'de_anubis', 'de_train'];
const SITES = ['A', 'B'] as const;
const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const RUN_SPEED = 225 * 0.0254;
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const nameOf = (mapId: MapId, site: 'A' | 'B') => MAP_UNIT_POSITIONS[mapId][site === 'A' ? 'siteA' : 'siteB'];

function stageOf(mapId: MapId): Stage {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${mapId}_engine.bin`)))), trianglesOf(file(`${mapId}.bin`)));
  return { world, ground: new Ground(world, mapId) };
}

const metaOf = (mapId: MapId, stage: Stage): MapMeta => ({ ...JSON.parse(readFileSync(`public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta, stage });

/** O posto de CT que fica mais longe, a pé, de um ponto de plant do mesmo bomb. */
function farthest({ world, ground }: Stage, site: string): { plant: number; post: number; metres: number } {
  let worst = { plant: -1, post: -1, metres: 0 };
  for (const plant of ground.plants(site)) {
    const field = world.reach(plant);
    for (const { cell: post } of ground.spots(site, 'CT')) {
      const metres = world.distance(field, post);
      if (metres > worst.metres) worst = { plant, post, metres };
    }
  }
  return worst;
}

/** A retomada já ganha: TR inteiro no chão, C4 plantada e um CT com kit parado no posto dele. */
function lastOne(meta: MapMeta, mapId: MapId, site: 'A' | 'B', plant: number, post: number, left: number): LiveMatchState {
  const { world } = meta.stage!;
  const name = nameOf(mapId, site);
  const m = tickLiveMatch(createLiveMatchFromLineups({ id: 'c4', mapId, seed: 7, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 }), 0.1, meta);
  const who = m.units.findIndex((u) => u.side === 'CT');
  const sim = m.sim!;
  m.units.forEach((u, i) => {
    u.hasC4 = sim.bots[i].c4 = false;
    if (i !== who) u.hp = sim.bots[i].hp = 0;
    u.alive = sim.bots[i].alive = i === who;
  });
  Object.assign(m.units[who], { hasKit: true, originLandmark: name, targetLandmark: name, route: [], progress: 1 });
  const at = world.at(post);
  Object.assign(sim.bots[who], { ...at, cell: post, goal: post, stepX: at.x, stepZ: at.z, mark: world.anchor(name), post: `${name}+bomba`, road: name, via: [], nades: [], arrived: true, mode: 'hold', task: 'hold' });
  sim.bomb = { ...world.at(plant), cell: plant, planted: true };
  return Object.assign(m, { roundPhase: 'postplant', c4State: 'planted', c4Site: site, targetSite: site, c4TimerSec: left, retakeAtC4Sec: null, retakeGo: true, contacts: [] });
}

describe.each(MAPS)('a C4 plantada na %s', (mapId) => {
  const stage = stageOf(mapId);
  const meta = metaOf(mapId, stage);

  it.each(SITES)('de todo ponto de plant do %s o CT que sai do spawn chega e desarma com kit', (site) => {
    const { world, ground } = stage;
    const plants = ground.plants(nameOf(mapId, site));
    expect(plants.length).toBeGreaterThan(0);
    const metres = Math.max(...plants.flatMap((plant) => { const field = world.reach(plant); return ground.spawns('CT').map((cell) => world.distance(field, cell)); }));
    expect(metres / RUN_SPEED + DEFUSE_SECONDS.kit).toBeLessThan(C4_SECONDS);
  });

  it.each(SITES)('no %s, quem sobrou no posto mais longe vai até ela e desarma', (site) => {
    const { plant, post, metres } = farthest(stage, nameOf(mapId, site));
    let m = lastOne(meta, mapId, site, plant, post, 20);
    while (m.roundPhase === 'postplant') m = tickLiveMatch(m, 0.1, meta);
    expect(m.roundLog[m.roundLog.length - 1]).toMatchObject({ winnerSide: 'CT', reason: 'DEFUSE' });
    // Sai na hora: o que passa da corrida e do kit é parada, curva e freada.
    expect(20 - m.c4TimerSec).toBeLessThan((metres / RUN_SPEED) * 1.35 + DEFUSE_SECONDS.kit + 1.5);
  });
}, 60_000);

it('quem cortou caminho e já está do lado da C4 não vai embora por causa do corredor atrasado', () => {
  const meta = metaOf('de_anubis', stageOf('de_anubis'));
  const { ground, world } = meta.stage!;
  const site = nameOf('de_anubis', 'B');
  const [plant] = ground.plants(site);
  const field = world.reach(plant);
  // A 15 m dela, com a rota ainda parada no começo: pelo corredor faltariam mais de 150 m.
  const post = world.nodeCell[field.findIndex((d) => d > 15 && d < 16)];
  let m = lastOne(meta, 'de_anubis', 'B', plant, post, 30);
  const u = m.units.find((x) => x.alive)!;
  Object.assign(u, { originLandmark: 'Fountain', targetLandmark: 'BombsiteA', route: ['Walkway', 'Canal', 'Connector', 'BackofB', site], progress: 0 });
  Object.assign(m.sim!.bots[m.units.indexOf(u)], { arrived: false, goal: ground.spots(site, 'CT')[0].cell });
  while (m.roundPhase === 'postplant') m = tickLiveMatch(m, 0.1, meta);
  expect(m.roundLog[m.roundLog.length - 1]).toMatchObject({ winnerSide: 'CT', reason: 'DEFUSE' });
}, 60_000);

it('sem tempo para a volta e o kit, ele larga a bomba uma vez só e não fica indo e voltando', () => {
  const stage = stageOf('de_inferno');
  const meta = metaOf('de_inferno', stage);
  const { plant, post } = farthest(stage, nameOf('de_inferno', 'A'));
  let m = lastOne(meta, 'de_inferno', 'A', plant, post, 9);
  const who = m.units.findIndex((u) => u.alive);
  const goals: string[] = [];
  while (m.roundPhase === 'postplant') {
    m = tickLiveMatch(m, 0.1, meta);
    const u = m.units[who];
    const goal = u.route[u.route.length - 1] ?? u.targetLandmark;
    if (goals[goals.length - 1] !== goal) goals.push(goal);
    expect(m.defuserId).toBeNull();
  }
  expect(goals).toEqual(['CTSpawn']);
}, 60_000);

describe('a explosão', () => {
  const mapId: MapId = 'de_mirage';
  const meta = metaOf(mapId, stageOf(mapId));
  const { world, ground } = meta.stage!;
  const plant = ground.plants(nameOf(mapId, 'A'))[0];
  /** Só o CT que salvou longe e o TR em volta da bomba, com `left` segundos no relógio. */
  const held = (left: number, onIt = false): LiveMatchState => {
    const m = lastOne(meta, mapId, 'A', plant, plant, left);
    const far = nameOf(mapId, 'B');
    const ct = m.units.findIndex((u) => u.side === 'CT' && u.alive);
    // Com vida de sobra: o round tem de acabar na bomba, e não num duelo no caminho.
    Object.assign(m.units[ct], { hp: 9999, hasKit: false, originLandmark: far, targetLandmark: far });
    const home = world.at(world.anchor(far));
    Object.assign(m.sim!.bots[ct], { ...home, hp: 9999, cell: world.anchor(far), goal: world.anchor(far), stepX: home.x, stepZ: home.z, mark: world.anchor(far), post: `${far}+bomba`, road: far });
    const posts = ground.spots(nameOf(mapId, 'A'), 'TR');
    m.units.forEach((u, i) => {
      if (u.side !== 'TR') return;
      const cell = onIt ? plant : posts[i % posts.length].cell;
      Object.assign(u, { hp: 100, alive: true, armor: 'helmet', originLandmark: nameOf(mapId, 'A'), targetLandmark: nameOf(mapId, 'A'), progress: 1, route: [] });
      Object.assign(m.sim!.bots[i], { ...world.at(cell), cell, goal: cell, hp: 100, alive: true, armor: 'helmet', nades: [], task: 'hold', mode: 'hold', arrived: true, via: [], post: `${nameOf(mapId, 'A')}+bomba`, road: nameOf(mapId, 'A') });
    });
    return m;
  };
  const blow = (m: LiveMatchState): LiveMatchState => {
    let x = m;
    for (let i = 0; i < 400 && x.c4State === 'planted'; i++) x = tickLiveMatch(x, 0.1, meta);
    expect(x.c4State).toBe('exploded');
    return x;
  };

  it('com o desarme perdido, quem segura o bomb larga o posto e ninguém morre', () => {
    const x = blow(held(14));
    expect(x.killFeed.filter((k) => k.bomb)).toEqual([]);
    const { bomb, bots } = x.sim!;
    for (const b of bots.filter((o) => o.side === 'TR' && o.alive)) expect(Math.hypot(b.x - bomb!.x, b.y - bomb!.y, b.z - bomb!.z)).toBeGreaterThan(26);
  });

  it('quem ficou em cima dela morre, sem abate para ninguém, e começa o round seguinte sem a arma', () => {
    const m = held(0.4, true);
    const kills = m.units.map((u) => u.kills);
    const x = blow(m);
    const dead = x.units.filter((u) => u.side === 'TR' && !u.alive);
    expect(dead.length).toBeGreaterThan(0);
    expect(x.units.map((u) => u.kills)).toEqual(kills);
    expect(x.killFeed.filter((k) => k.bomb).map((k) => k.victim).sort()).toEqual(dead.map((u) => u.nick).sort());
    expect(x.roundLog.at(-1)).toMatchObject({ winnerSide: 'TR', reason: 'BOMBA' });
    let next = x;
    while (next.roundPhase === 'ended') next = tickLiveMatch(next, 0.1, meta);
    expect(next.units.every((u) => u.alive && u.hp === 100 && u.fleeing === undefined)).toBe(true);
  });
});
