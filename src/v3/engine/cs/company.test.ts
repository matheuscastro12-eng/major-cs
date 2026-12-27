import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LiveMatchState, MapId, MapMeta, PlayerRole } from '../../types.ts';
import { applyGuide, createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { think } from './brain.ts';
import { Ground } from './ground.ts';
import { gunOf } from './state.ts';
import type { Bot } from './state.ts';
import { EngineWorld } from './world.ts';
import { trianglesOf, unpackWorld } from './worldFormat.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
function metaOf(mapId: MapId): MapMeta {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${mapId}_engine.bin`)))), trianglesOf(file(`${mapId}.bin`)));
  return { ...JSON.parse(readFileSync(`public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta, stage: { world, ground: new Ground(world, mapId) } };
}
const open = (mapId: MapId, meta: MapMeta, seed = 5) => tickLiveMatch(createLiveMatchFromLineups({ id: 'c', mapId, seed, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 }), 0.1, meta);

let meta: MapMeta;
beforeAll(() => { meta = metaOf('de_mirage'); }, 60_000);

/** Põe o jogador `i` naquele callout, como quem chegou lá pela rota. */
function place(m: LiveMatchState, i: number, landmark: string, cell = meta.stage!.world.anchor(landmark)): Bot {
  const at = meta.stage!.world.at(cell);
  Object.assign(m.units[i], { originLandmark: landmark, targetLandmark: landmark, route: [], progress: 1 });
  return Object.assign(m.sim!.bots[i], { ...at, cell, goal: cell, mark: cell, stepX: at.x, stepZ: at.z, post: landmark, road: landmark, via: [], arrived: true, mode: 'hold', task: 'hold', toss: null, nades: [], until: 0 });
}
function fall(m: LiveMatchState, i: number): void {
  m.units[i].alive = m.sim!.bots[i].alive = false;
  m.units[i].hp = m.sim!.bots[i].hp = 0;
}

describe('o TR que ficou sozinho na execução', () => {
  /** Dois TRs vivos, um no palácio e o outro em `where`, com o CT longe dos dois. */
  function scene(where: string): { m: LiveMatchState; me: number; mate: number } {
    const m = open('de_mirage', meta);
    const tr = m.units.flatMap((u, i) => (u.side === 'TR' ? [i] : []));
    const ct = m.units.flatMap((u, i) => (u.side === 'CT' ? [i] : []));
    const [me, mate] = tr.filter((i) => m.units[i].role !== 'LURKER');
    for (const i of [...tr, ...ct]) if (i !== me && i !== mate && i !== ct[0] && i !== ct[1]) fall(m, i);
    for (const i of tr) m.units[i].hasC4 = m.sim!.bots[i].c4 = i === mate;
    place(m, ct[0], 'BombsiteB');
    place(m, ct[1], 'BombsiteB');
    place(m, me, 'PalaceInterior');
    place(m, mate, where);
    m.sim!.asks = [];
    return { m: Object.assign(m, { roundPhase: 'execute', targetSite: 'A', utilityPending: true, executeAtClockSec: 60, roundClockSec: 60 }), me, mate };
  }
  const gap = (m: LiveMatchState, a: number, b: number) => Math.hypot(m.sim!.bots[a].x - m.sim!.bots[b].x, m.sim!.bots[a].z - m.sim!.bots[b].z);

  it('vai ao encontro do companheiro, sem procurar briga', () => {
    const { m, me, mate } = scene('Scaffolding');
    const before = gap(m, me, mate);
    expect(before).toBeGreaterThan(18);
    let next = tickLiveMatch(m, 0.1, meta);
    expect(next.sim!.bots[me]).toMatchObject({ post: 'junta', bold: false });
    let least = before;
    for (let k = 0; k < 60; k++) { next = tickLiveMatch(next, 0.1, meta); least = Math.min(least, gap(next, me, mate)); }
    expect(least).toBeLessThan(before - 5);
  });

  it('com alguém do lado, segue a rota do time', () => {
    const { m, me } = scene('PalaceInterior');
    expect(tickLiveMatch(m, 0.1, meta).sim!.bots[me].post).not.toBe('junta');
  });

  it('a ordem do técnico vale mais que a companhia', () => {
    const { m, me } = scene('Scaffolding');
    // Ele leva uns dois segundos para obedecer.
    const after = (from: LiveMatchState) => { let n = from; for (let k = 0; k < 23; k++) n = tickLiveMatch(n, 0.1, meta); return n.sim!.bots[me].post; };
    expect(m.units[me].side).toBe(m.userSide);
    expect(after(m)).toBe('junta');
    expect(after(applyGuide(m, m.units[me].id, 'SEGURA'))).not.toBe('junta');
  });
});

describe('depois do plant', () => {
  it('o TR que estava em cima da bomba abre: menos da metade fica no bomb e os postos se dividem', () => {
    const { world, ground } = meta.stage!;
    const [plant] = ground.plants('BombsiteA');
    const posts: string[][] = [];
    let hugging = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = open('de_mirage', meta, seed);
      m.units.forEach((u, i) => {
        if (u.side === 'CT') return void place(m, i, 'BombsiteB');
        const b = place(m, i, 'BombsiteA', ground.spots('BombsiteA', 'TR')[i % 4].cell);
        u.hasC4 = b.c4 = false;
      });
      const planter = m.units.findIndex((u) => u.side === 'TR');
      m.units[planter].hasC4 = m.sim!.bots[planter].c4 = true;
      Object.assign(place(m, planter, 'BombsiteA', plant), { c4: true, post: 'BombsiteA+C4', task: 'plant', mode: 'bomb' });
      m.sim!.asks = [];
      let next: LiveMatchState = Object.assign(m, { roundPhase: 'execute', targetSite: 'A', utilityPending: false, executeAtClockSec: 60, roundClockSec: 50, plantProgressSec: 3.15 });
      for (let k = 0; k < 10; k++) next = tickLiveMatch(next, 0.1, meta);
      expect(next.c4State).toBe('planted');
      const team = next.units.flatMap((u, i) => (u.side === 'TR' && u.alive ? [i] : []));
      posts.push(team.map((i) => next.units[i].route.at(-1) ?? next.units[i].targetLandmark));
      hugging += team.filter((i) => world.gap(next.sim!.bots[i].goal, next.sim!.bomb!.cell) < 11).length / team.length / 6;
    }
    for (const team of posts) {
      expect(new Set(team).size).toBeGreaterThanOrEqual(3);
      expect(team.filter((name) => name === 'BombsiteA').length).toBeLessThanOrEqual(team.length / 2);
    }
    expect(hugging).toBeLessThan(0.5);
  });
});

describe('a recarga atrás da quina', () => {
  /** Já no abrigo, com meio pente. `seen` é há quanto tempo o time viu alguém a dez metros dali. */
  function hidden(seen: number): Bot {
    const s = open('de_mirage', meta).sim!;
    s.t = 40;
    const me = s.bots.find((b) => b.side === 'TR')!;
    const foe = s.bots.find((b) => b.side === 'CT')!;
    Object.assign(me, { gun: 'AK-47', hand: 'gun', mode: 'cover', refuge: me.cell, until: s.t + 2, reloading: false, foe: -1, toss: null });
    me.ammo = Math.round(gunOf(me).mag / 2);
    s.know.TR[foe.i] = { x: me.x + 10, y: me.y, z: me.z, cell: me.cell, t: s.t - seen, seen: true };
    think(meta.stage!, s, me);
    return me;
  }

  it('com alguém logo ali ele fica de arma pronta', () => expect(hidden(1).reloading).toBe(false));
  it('com a área quieta ele recarrega', () => expect(hidden(10).reloading).toBe(true));
});
