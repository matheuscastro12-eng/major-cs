// Passo de pro: arrancada, counter-strafe, velocidade no tiro e agachar no spray, com os números das demos NAVI x FURIA 2026.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { parseMapMesh } from './environment.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData } from './navPaths.ts';
import { ActorMotion, RUN_SPEED, SquadMotion } from './playerMotion.ts';
import type { MotionGoal } from './playerMotion.ts';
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
const mirage = world('de_mirage');
const lane = mirage.nav.path('TSpawn', 'TopofMid');
const goalAt = (over: Partial<MotionGoal> = {}): MotionGoal => ({
  lane: { from: lane[0], to: lane[1], t: 0 }, arrived: false, route: [], trailSec: 0, knife: false, engaged: false, toEnemy: 60, rush: true, ...over,
});
const start = () => {
  const a = new ActorMotion(1, mirage.nav, mirage.solids, mirage.metre);
  a.place({ from: lane[0], to: lane[1], t: 0 });
  return a;
};
/** Alvo sempre 4,5 m à frente: sem o passo apertado de quem ficou para trás. */
const near = (a: ActorMotion) => ({ from: lane[0], to: lane[1], t: Math.min(1, a.lane!.t + (4.5 * mirage.metre) / mirage.nav.laneLength(lane[0], lane[1])) });

describe('passo de pro', () => {
  it('arrancada côncava: segue a curva das demos em ±15%', () => {
    const a = start();
    const seen: number[] = [];
    for (let i = 1; i <= 30; i++) {
      a.step(goalAt({ lane: near(a) }), i / 60, 1 / 60);
      seen[i] = a.speed;
    }
    // 1/16, 1/8, 1/4, 3/8 e 1/2 s, em quadros de 60 Hz (1/16 s fica entre o 3º e o 4º quadro).
    const at = (s: number) => {
      const f = s * 60;
      const lo = Math.floor(f);
      return lo === f ? seen[lo] : seen[lo] + (seen[lo + 1] - seen[lo]) * (f - lo);
    };
    const demo = [[1 / 16, 1.39], [1 / 8, 2.41], [1 / 4, 3.69], [3 / 8, 4.38], [1 / 2, 4.74]] as const;
    for (const [s, v] of demo) expect(Math.abs(at(s) - v) / v, `${s} s: ${at(s).toFixed(2)} contra ${v}`).toBeLessThanOrEqual(0.15);
  });

  it('counter-strafe: de 75% a 34% do topo em 0,05 a 0,08 s', () => {
    const a = start();
    for (let i = 0; i < 90; i++) a.step(goalAt({ lane: near(a) }), i / 60, 1 / 60);
    expect(a.speed).toBeGreaterThan(0.95 * RUN_SPEED);
    let [t75, t34, t] = [-1, -1, 0];
    const dt = 1 / 1000;
    for (let i = 0; i < 400 && t34 < 0; i++) {
      a.step(goalAt({ lane: near(a), engaged: true }), 2 + i * dt, dt);
      t += dt;
      if (t75 < 0 && a.speed <= 0.75 * RUN_SPEED) t75 = t;
      if (t34 < 0 && a.speed <= 0.34 * RUN_SPEED) t34 = t;
    }
    expect(t34 - t75).toBeGreaterThanOrEqual(0.05);
    expect(t34 - t75).toBeLessThanOrEqual(0.08);
  });

  it('em 3 rounds reais: tiro com o pé quase parado e agachar só depois do spray começar', () => {
    const { meta, solids, nav, metre } = world('de_dust2');
    const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
    const start = (seed: number): LiveMatchState => createLiveMatchFromLineups({
      id: 'passo-pro', mapId: 'de_dust2', seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), orders: { trPlanId: MAP_TACTICAL_PLANS.de_dust2[0].id },
      opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
    });
    const speeds: number[] = [];
    const crouched: [number, number][] = [[0, 0], [0, 0], [0, 0]];
    const squad = new SquadMotion(10, nav, solids, metre);
    // O agachar é sorteado por rajada: três partidas dão rajadas bastantes para a taxa não ser a de um spray só.
    for (const seed of [7, 14, 21]) for (let i = 0, m = start(seed), prev = squad.actors.map((a) => ({ ...a.motion.at })); i < 60 * 60 * 5 && m.round <= 3; i++) {
      if (i === 0) squad.reset();
      const before = m;
      if (i % 4 === 0) m = tickLiveMatch(m, 1 / 15, meta);
      // Como na cena: o time é o mesmo a partida inteira, e o sorteio da rajada não recomeça a cada round.
      if (m.round !== before.round) squad.reset();
      squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
      const now = squad.actors.map((a) => ({ ...a.motion.at }));
      if (m !== before && m.round === before.round) {
        for (const [a, b] of m.activeTracers.filter((t) => !before.activeTracers.includes(t))) {
          const s = squad.actors[a];
          const order = s.aim ? s.motion.shots + 1 : 1;
          speeds.push((Math.hypot(now[a].x - prev[a].x, now[a].z - prev[a].z) / metre) * 60);
          const row = crouched[Math.min(3, order) - 1];
          row[0] += Number(s.crouching);
          row[1]++;
          squad.engage(a, b, i / 60 + 1);
        }
      }
      prev = now;
    }
    speeds.sort((x, y) => x - y);
    const slow = speeds.filter((v) => v <= 1.94).length / speeds.length;
    const median = speeds[Math.floor(speeds.length / 2)];
    const rate = ([c, n]: [number, number]) => c / Math.max(1, n);
    console.info(`[passo] ${speeds.length} tiros, ${(slow * 100).toFixed(1)}% a ≤ 1,94 m/s, mediana ${median.toFixed(2)} m/s; agachado 1º ${(rate(crouched[0]) * 100).toFixed(0)}% (${crouched[0][1]}), 2º ${(rate(crouched[1]) * 100).toFixed(0)}% (${crouched[1][1]}), 3º+ ${(rate(crouched[2]) * 100).toFixed(0)}% (${crouched[2][1]})`);
    expect(speeds.length).toBeGreaterThan(20);
    expect(slow).toBeGreaterThanOrEqual(0.8);
    expect(median).toBeLessThanOrEqual(0.8);
    expect(rate(crouched[0])).toBeLessThanOrEqual(0.2);
    expect(rate(crouched[2])).toBeGreaterThanOrEqual(0.25);
    expect(rate(crouched[2])).toBeLessThanOrEqual(0.45);
  }, 90000);
});
