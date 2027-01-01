// Parado é parado: quem segura ângulo numa partida real não vibra no lugar. Mesmo código que a cena usa, a 60 Hz.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { parseMapMesh } from './environment.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData } from './navPaths.ts';
import { SquadMotion } from './playerMotion.ts';
import { bodyOf, FloorSurface, groundYAt, parseSolidBoxes, solidAt, SolidIndex, TIGHT_RADIUS_M } from './solids.ts';

const PUBLIC = new URL('../../../../public/', import.meta.url);
const bytes = (name: string): ArrayBuffer => {
  const file = readFileSync(new URL(name, PUBLIC));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};
const json = <T>(name: string) => JSON.parse(readFileSync(new URL(name, PUBLIC), 'utf8')) as T;

function world(id: MapId) {
  const meta = json<MapMeta>(`maps3d/${id}_meta.json`);
  const floor = new FloorSurface(parseMapMesh(bytes(`maps3d/${id}.bin`)).getAttribute('position').array);
  const solids = new SolidIndex(parseSolidBoxes(bytes(`maps3d/${id}_solids.bin`)), 2, floor);
  return { meta, solids, nav: new NavPaths(meta, json<MapNavData>(`maps3d/${id}_nav.json`)), metre: 100 / (meta.radarTransform.scale * 1024) / 0.0254 };
}
const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
const live = (mapId: MapId): LiveMatchState => createLiveMatchFromLineups({
  id: `parado-${mapId}`, mapId, seed: 7, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), orders: { trPlanId: MAP_TACTICAL_PLANS[mapId][0].id },
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
});

/**
 * Quadros que voltam no sentido contrário ao anterior com passo > 1 cm enquanto, em 0,5 s, quase não saiu do lugar. Um recuo
 * sozinho é meio passo desistido, que aparece uma vez a cada tantas partidas; tremor é voltar de novo no mesmo meio segundo.
 */
function jitter(id: MapId, round: number) {
  const { meta, solids, nav, metre } = world(id);
  let m = live(id);
  for (let guard = 0; m.round < round && guard < 60 * 60 * 10; guard++) m = tickLiveMatch(m, 4 / 60, meta);
  const squad = new SquadMotion(10, nav, solids, metre);
  const thin = bodyOf(metre, TIGHT_RADIUS_M);
  const step = bodyOf(metre).step;
  const trail: { x: number; z: number }[][] = m.units.map(() => []);
  const turned = m.units.map(() => -Infinity);
  let [reversals, inside, floating, frames] = [0, 0, 0, 0];
  for (let i = 0; m.round === round && i < 60 * 120; i++) {
    if (i % 4 === 0) m = tickLiveMatch(m, 4 / 60, meta);
    squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
    squad.actors.forEach(({ motion: { at } }, k) => {
      if (!m.units[k]?.alive) {
        trail[k].length = 0;
        return;
      }
      const t = trail[k];
      t.push({ x: at.x, z: at.z });
      if (t.length > 31) t.shift();
      frames++;
      if (i > 30 && solidAt(at, solids, thin)) inside++;
      if (i > 30 && Math.abs(groundYAt(at, solids, step, step) - at.y) > 0.25 * metre) floating++;
      if (t.length < 31) return;
      const n = t.length - 1;
      const [a, b, c] = [t[n - 2], t[n - 1], t[n]];
      const [ux, uz, vx, vz] = [b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z];
      const cm = 0.01 * metre;
      if (Math.hypot(vx, vz) <= cm || Math.hypot(ux, uz) <= 1e-6 || ux * vx + uz * vz >= 0) return;
      if (Math.hypot(c.x - t[0].x, c.z - t[0].z) >= 0.1 * metre) return;
      if (i - turned[k] <= 30) reversals++;
      turned[k] = i;
    });
  }
  return { reversals, inside, floating, frames };
}

describe('parado é parado', () => {
  it.each([['de_dust2', 2], ['de_dust2', 3], ['de_mirage', 2], ['de_mirage', 3]] as const)('%s round %i: ninguém vibra no lugar', (id, round) => {
    const r = jitter(id, round);
    expect(r.frames).toBeGreaterThan(1000);
    expect({ reversals: r.reversals, inside: r.inside }).toEqual({ reversals: 0, inside: 0 });
    expect(r.floating / r.frames).toBeLessThan(0.01);
  }, 600_000);
});
