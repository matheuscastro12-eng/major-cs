// A jogada que o técnico desenha, na partida: as granadas saem de lugares que existem, os cinco andam por onde ele mandou, e o rival a lê quando se repete.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { NADE_POINTS } from '../data/nadePoints.ts';
import { findPlay, PLAY_ROLES, playsOf } from '../data/plays.ts';
import type { Play } from '../data/plays.ts';
import type { LiveMatchState, MapMeta, PlayerRole, PlayMastery, TeamBoard } from '../types.ts';
import { Ground } from './cs/ground.ts';
import { placeNade, radarOf, rehearse, rowOf } from './cs/rehearse.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { createLiveMatchFromLineups, startNextRound, tickLiveMatch } from './liveMatch.ts';
import { fitPlay, sameIdea, studyPlay } from './playDesign.ts';
import { seenLately } from './playMemory.ts';
import { playThrow } from './plays.ts';

const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file('de_mirage_engine.bin')))), trianglesOf(file('de_mirage.bin')));
const meta: MapMeta = { ...JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8')) as MapMeta, stage: { world, ground: new Ground(world, 'de_mirage') } };
const line = (p: string) => PLAY_ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));

const palace = playsOf('de_mirage', 'TR')[1];
const drawn = fitPlay({
  ...palace, id: 'own-de_mirage-1', name: 'Rampa e palácio', from: undefined,
  men: { IGL: ['PalaceAlley', 'TRamp', 'BombsiteA'], AWP: ['TopofMid', 'Middle', 'Connector'], ENTRY: ['TRamp', 'BombsiteA'], LURKER: ['PalaceInterior', 'Scaffolding', 'BombsiteA'], ANCHOR: ['PalaceInterior', 'Scaffolding', 'BombsiteA'] },
  nades: [{ by: 'IGL', kind: 'smoke', at: 'Jungle' }, { by: 'ANCHOR', kind: 'smoke', at: 'Stairs' }, { by: 'ENTRY', kind: 'flash', at: 'BombsiteA' }],
});
const own: Play = { ...drawn, throws: rehearse(meta.stage!, drawn, meta) };
function buyRound(play: Play, seed: number, mastery: PlayMastery, board: TeamBoard = { plays: [{ id: play.id, mastery }], own: [own] }): LiveMatchState {
  const m = createLiveMatchFromLineups({ id: `d${seed}`, mapId: 'de_mirage', seed, stageLabel: '', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1, opponent: { id: 'x', name: 'X', tag: 'X' } as never, board });
  return startNextRound({
    ...m, roundPhase: 'ended', round: 5, scoreTR: 3, scoreCT: 2, userSide: 'TR', roundLog: [],
    units: m.units.map((u) => ({ ...u, side: u.id.startsWith('u') ? 'TR' : 'CT', money: 16_000, alive: true, hp: 100 })),
  });
}
/** Quantos metros a mais se anda para passar por aqui, indo pelo caminho desenhado. */
function aside(cell: number, way: string[]): number {
  const at = world.nodeOf[cell], from = (name: string) => world.field(world.anchor(name));
  return Math.min(...way.slice(1).map((to, i) => from(way[i])[at] + from(to)[at] - from(way[i])[world.nodeOf[world.anchor(to)]]));
}

describe('a jogada do técnico em campo', () => {
  it('é uma jogada boa, com lugar para cada granada, e só existe para quem a tem', () => {
    expect(studyPlay(own)).toMatchObject({ blocked: false, pp: 0 });
    expect(own.throws).toHaveLength(own.nades.length);
    expect(own.throws!.every(Boolean)).toBe(true);
    expect([findPlay(own.id), findPlay(own.id, [own])]).toEqual([undefined, own]);
  });

  it('a granada mirada num ponto fora dos callouts abre nele, e não no meio do callout', () => {
    const radar = radarOf(meta, world.metre), reached = NADE_POINTS.de_mirage.filter((p) => ['Jungle', 'Stairs', 'Connector'].includes(p.at)).flatMap((point) => {
      const nade = { by: 'IGL', kind: 'smoke', ...point } as const, hit = placeNade(meta.stage!, { ...drawn, nades: [nade] }, nade);
      if (!hit) return [];
      const aim = playThrow(world, nade, rowOf(hit.line, radar));
      expect([aim.px, aim.py, aim.pz]).toEqual(point.spot.slice(0, 3));
      return [hit.off];
    });
    expect(reached.length).toBeGreaterThan(2);
    for (const off of reached) expect(off).toBeLessThan(4.7);
  });

  it('os cinco andam pelo caminho dela, e não pelo da jogada de onde ela saiu; afiada leva mais granada do que crua', () => {
    const tally = { mine: [] as number[], house: [] as number[], RAW: [0, 0], SHARP: [0, 0] };
    for (const seed of [31, 32, 33, 34, 35, 36, 37, 38]) for (const mastery of ['RAW', 'SHARP'] as const) {
      let m = buyRound(own, seed, mastery);
      expect(m.play?.id).toBe(own.id);
      while (m.roundPhase !== 'ended') {
        m = tickLiveMatch(m, 0.5, meta);
        if (!m.sim || m.roundPhase !== 'execute' || m.c4State !== 'carried') continue;
        m.units.forEach((u, i) => {
          const slot: PlayerRole | undefined = m.play?.men[u.id];
          if (!slot || !u.alive || m.roundElapsedSec < 12) return;
          tally.mine.push(aside(m.sim!.bots[i].cell, own.men[slot]));
          tally.house.push(aside(m.sim!.bots[i].cell, palace.men[slot].length > 1 ? palace.men[slot] : [palace.men[slot][0], palace.men[slot][0]]));
        });
      }
      const { run } = m.roundLog[0].facts!;
      tally[mastery][0] += run!.out;
      tally[mastery][1] += run!.asked;
    }
    const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];
    expect(tally.mine.length).toBeGreaterThan(200);
    expect(middle(tally.mine)).toBeLessThan(8);
    expect(middle(tally.mine)).toBeLessThan(middle(tally.house));
    expect(tally.SHARP[0] / tally.SHARP[1]).toBeGreaterThan(tally.RAW[0] / tally.RAW[1]);
  }, 120_000);

  it('o rival lê a jogada que se repete, e um retoque nela não o engana', () => {
    const touched: Play = { ...own, id: 'own-de_mirage-2', name: 'Outra', nades: own.nades.slice(0, 2), throws: own.throws!.slice(0, 2) };
    expect([sameIdea(own, touched), sameIdea(own, playsOf('de_mirage', 'TR')[2])]).toEqual([true, false]);
    const m = buyRound(own, 41, 'DRILLED', { plays: [], own: [own, touched] });
    const log = (id: string) => ({ ...m, roundLog: [1, 2].map((round) => ({ round, winner: 'USER', winnerSide: 'TR', reason: 'ELIMINACAO', facts: { side: 'TR', site: 'A', planted: true, fallen: 0, avenged: 0, play: id } })) as LiveMatchState['roundLog'] });
    expect([seenLately(log(own.id), own.id), seenLately(log(own.id), touched.id), seenLately(log(own.id), playsOf('de_mirage', 'TR')[2].id)]).toEqual([2, 2, 0]);
  });
});
