// Quem anda, anda todo quadro: o corpo não pode avançar em degraus de 30 Hz (parado num quadro, passo dobrado no outro).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { parseMapMesh } from './environment.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData } from './navPaths.ts';
import { SquadMotion } from './playerMotion.ts';
import { FloorSurface, parseSolidBoxes, SolidIndex } from './solids.ts';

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
  id: `cadencia-${mapId}`, mapId, seed: 7, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), orders: { trPlanId: MAP_TACTICAL_PLANS[mapId][0].id },
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
});

/** Trios de quadros em que um ator vivo, andando firme a mais de 2 m/s, fica parado entre dois passos (padrão 0/2x). */
function cadence(id: MapId, round: number) {
  const { meta, solids, nav, metre } = world(id);
  let m = live(id);
  for (let guard = 0; m.round < round && guard < 60 * 60 * 10; guard++) m = tickLiveMatch(m, 4 / 60, meta);
  const squad = new SquadMotion(10, nav, solids, metre);
  const last = m.units.map(() => [] as number[]);
  const prev: ({ x: number; z: number } | null)[] = m.units.map(() => null);
  let [stalls, moving] = [0, 0];
  const where: string[] = [];
  for (let i = 0; m.round === round && i < 60 * 90; i++) {
    if (i % 4 === 0) m = tickLiveMatch(m, 4 / 60, meta);
    squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
    squad.actors.forEach(({ motion: { at } }, k) => {
      const p = prev[k];
      prev[k] = { x: at.x, z: at.z };
      if (!m.units[k]?.alive || !p) return void (last[k].length = 0);
      const v = (Math.hypot(at.x - p.x, at.z - p.z) / metre) * 60;
      const t = last[k];
      t.push(v);
      if (t.length > 3) t.shift();
      if (t.length < 3) return;
      // Andando firme dos dois lados (nem freando até parar nem arrancando do zero) e no ritmo de quem está à vista.
      const mean = (t[0] + t[2]) / 2;
      if (mean < 2 || mean > 14 || Math.min(t[0], t[2]) < 0.6 * Math.max(t[0], t[2])) return;
      moving++;
      if (t[1] < 0.15 * mean) {
        stalls++;
        if (where.length < 12) where.push(`${k}@${(i / 60).toFixed(2)} ${t.map((x) => x.toFixed(2)).join('/')}`);
      }
    });
  }
  return { stalls, moving, where };
}

describe('cadência do passo', () => {
  it.each([['de_dust2', 2], ['de_dust2', 3], ['de_mirage', 2]] as const)('%s round %i: ninguém anda em degraus', (id, round) => {
    const r = cadence(id, round);
    expect(r.moving).toBeGreaterThan(5000);
    // Antes do conserto: 3,5 a 5,5 por mil quadros andando. Sobra menos de 2 por mil, de quem desliza na parede atrás
    // de uma abertura lateral que não cabe.
    expect(r.stalls / r.moving, r.where.join(' | ')).toBeLessThan(0.002);
  }, 600_000);
});
