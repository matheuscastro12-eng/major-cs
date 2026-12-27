// Olhar de quem anda e distância entre companheiros no execute, numa partida real (seed 7), no mesmo código que a cena usa.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { angleDelta } from './angles.ts';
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
  id: `olhar-${mapId}`, mapId, seed: 7, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), orders: { trPlanId: MAP_TACTICAL_PLANS[mapId][0].id },
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
});

/** Três rounds a 60 quadros por segundo: ângulo entre a mira e o passo de quem anda, e o companheiro mais perto no execute. */
function sample(id: MapId) {
  const { nav, solids, metre, meta } = world(id);
  let m = live(id);
  let squad = new SquadMotion(10, nav, solids, metre);
  const walk = [0, 0, 0, 0];
  const fight = [0, 0, 0, 0];
  let [close, execute, simClose] = [0, 0, 0];
  const last = new Map<number, { x: number; z: number }>();
  for (let i = 0; i < 60 * 60 * 5 && m.round <= 3; i++) {
    const before = m;
    if (i % 4 === 0) m = tickLiveMatch(m, 1 / 15, meta);
    if (m.round !== before.round) {
      squad = new SquadMotion(10, nav, solids, metre);
      last.clear();
    }
    squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
    if (m !== before && m.round === before.round) {
      for (const [a, b] of m.activeTracers.filter((t) => !before.activeTracers.includes(t))) squad.engage(a, b, i / 60 + 1);
    }
    squad.actors.forEach((a, k) => {
      const unit = m.units[k];
      const prev = last.get(k);
      const p = a.motion.at;
      last.set(k, { x: p.x, z: p.z });
      if (!unit?.alive || !a.motion.lane || !prev) return;
      const v = Math.hypot(p.x - prev.x, p.z - prev.z) * 60 / metre;
      if (v > 1.5 && v < 8) {
        const off = Math.abs(angleDelta(a.yaw.value, Math.atan2(p.x - prev.x, p.z - prev.z)));
        const bin = off <= Math.PI / 8 ? 0 : off <= (3 * Math.PI) / 8 ? 1 : off <= (5 * Math.PI) / 8 ? 2 : 3;
        (a.aim ? fight : walk)[bin]++;
      }
      if (i % 15 === 0 && m.roundPhase === 'execute' && unit.side === 'TR' && unit.progress < 1) {
        let near = Infinity;
        let simNear = Infinity;
        const g = a.goal ? nav.at(a.goal.from, a.goal.to, a.goal.t) : p;
        squad.actors.forEach((o, j) => {
          if (j === k || !m.units[j]?.alive || m.units[j].side !== 'TR' || !o.motion.lane) return;
          near = Math.min(near, Math.hypot(o.motion.at.x - p.x, o.motion.at.z - p.z) / metre);
          const h = o.goal ? nav.at(o.goal.from, o.goal.to, o.goal.t) : o.motion.at;
          simNear = Math.min(simNear, Math.hypot(h.x - g.x, h.z - g.z) / metre);
        });
        if (simNear < 3) simClose++;
        if (near < Infinity) {
          execute++;
          if (near < 3) close++;
        }
      }
    });
  }
  const pct = (bins: number[]) => bins.map((b) => (100 * b) / Math.max(1, bins.reduce((s, x) => s + x, 0)));
  return { walk: pct(walk), fight: pct(fight), walkN: walk.reduce((s, x) => s + x, 0), close: (100 * close) / Math.max(1, execute), execute, sim: (100 * simClose) / Math.max(1, execute) };
}

describe('olhar andando e formação (demos: 40% para frente, 31% de lado ou de costas; execute a 7-11 m)', () => {
  it.each(['de_mirage', 'de_dust2'] as const)('%s', (id) => {
    const r = sample(id);
    const f = (xs: number[]) => xs.map((x) => x.toFixed(1)).join(' / ');
    console.info(`[olhar] ${id}: andando ${r.walkN} quadros, frente/diag/lado/costas ${f(r.walk)}; combate ${f(r.fight)}; execute <3 m ${r.close.toFixed(1)}% de ${r.execute} (simulação ${r.sim.toFixed(1)}%)`);
    expect(r.walkN).toBeGreaterThan(500);
    // Mira a até 22,5° do passo entre 35 e 50% do tempo andando; de lado ou de costas em pelo menos 20%.
    expect(r.walk[0]).toBeGreaterThanOrEqual(35);
    expect(r.walk[0]).toBeLessThanOrEqual(50);
    expect(r.walk[2] + r.walk[3]).toBeGreaterThanOrEqual(20);
    // A formação da cena nunca deixa os corpos mais colados do que a própria simulação.
    expect(r.close).toBeLessThanOrEqual(r.sim + 5);
  }, 120000);
});
