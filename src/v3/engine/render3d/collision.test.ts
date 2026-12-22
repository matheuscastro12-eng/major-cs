// Prova de que ninguém atravessa parede. As AABBs vêm do arquivo que o jogo carrega, e a malha original do mapa
// entra como segunda testemunha, sem passar pelo código que gera as caixas.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_LANES, MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { createLightUniforms, getMapSolidBoxes, parseMapMesh } from './environment.ts';
import { createMapProps } from './mapProps.ts';
import { MAP_THEMES } from './mapThemes.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData, NavNode } from './navPaths.ts';
import { SquadMotion } from './playerMotion.ts';
import {
  bodyOf, eyeClearance, pathClear, PLAYER_RADIUS_M, registerMapSolids, resolvePlayerCollision, slideMove, solidAt, solidBetween, SolidIndex, TIGHT_RADIUS_M,
} from './solids.ts';
import type { Point3, SolidBox } from './solids.ts';

const DIR = new URL('../../../../public/maps3d/', import.meta.url);
const bytes = (name: string): ArrayBuffer => {
  const file = readFileSync(new URL(name, DIR));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};
const json = <T>(name: string) => JSON.parse(readFileSync(new URL(name, DIR), 'utf8')) as T;
const point = ([x, y, z]: NavNode | number[]): Point3 => ({ x, y, z });

function load(id: MapId) {
  const meta = json<MapMeta>(`${id}_meta.json`);
  const nav = json<MapNavData>(`${id}_nav.json`);
  registerMapSolids(id, bytes(`${id}_solids.bin`));
  const boxes = getMapSolidBoxes(id);
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
  return { id, meta, nav, boxes, index: new SolidIndex(boxes), metre, paths: new NavPaths(meta, nav), body: bodyOf(metre), thin: bodyOf(metre, TIGHT_RADIUS_M) };
}
const cache = new Map<MapId, ReturnType<typeof load>>();
const world = (id: MapId) => cache.get(id) ?? cache.set(id, load(id)).get(id)!;

/** Triângulos do mapa numa grade, para testar trechos contra a malha crua. */
function meshHits(id: MapId, segments: [Point3, Point3][]): number {
  const p = parseMapMesh(bytes(`${id}.bin`)).getAttribute('position').array;
  const CELL = 2;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < p.length; i += 9) {
    const [x0, x1] = [Math.min(p[i], p[i + 3], p[i + 6]), Math.max(p[i], p[i + 3], p[i + 6])];
    const [z0, z1] = [Math.min(p[i + 2], p[i + 5], p[i + 8]), Math.max(p[i + 2], p[i + 5], p[i + 8])];
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
      for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
        const key = `${x},${z}`;
        const list = grid.get(key);
        if (list) list.push(i);
        else grid.set(key, [i]);
      }
    }
  }
  const crosses = (a: Point3, b: Point3, i: number): boolean => {
    const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const [ax, ay, az] = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]];
    const [bx, by, bz] = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    const [px, py, pz] = [dy * bz - dz * by, dz * bx - dx * bz, dx * by - dy * bx];
    const det = ax * px + ay * py + az * pz;
    if (Math.abs(det) < 1e-12) return false;
    const [sx, sy, sz] = [a.x - p[i], a.y - p[i + 1], a.z - p[i + 2]];
    const u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) return false;
    const [qx, qy, qz] = [sy * az - sz * ay, sz * ax - sx * az, sx * ay - sy * ax];
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) return false;
    const t = (bx * qx + by * qy + bz * qz) / det;
    return t >= 0 && t <= 1;
  };
  let hits = 0;
  for (const [a, b] of segments) {
    const seen = new Set<number>();
    for (let x = Math.floor(Math.min(a.x, b.x) / CELL); x <= Math.floor(Math.max(a.x, b.x) / CELL); x++) {
      for (let z = Math.floor(Math.min(a.z, b.z) / CELL); z <= Math.floor(Math.max(a.z, b.z) / CELL); z++) for (const i of grid.get(`${x},${z}`) ?? []) seen.add(i);
    }
    if ([...seen].some((i) => crosses(a, b, i))) hits++;
  }
  return hits;
}

const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
const newMatch = (mapId: MapId, seed: number, trPlanId: string): LiveMatchState => createLiveMatchFromLineups({
  id: `colisao-${mapId}-${seed}`, mapId, seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), orders: { trPlanId },
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
});

describe('AABB: varredura, empurrão e deslize', () => {
  const wall: SolidBox = { minX: 0, minY: 0, minZ: -5, maxX: 0.2, maxY: 3, maxZ: 5 };
  const body = bodyOf(1);

  it('pega parede fina no meio do passo, quina, degrau e laje', () => {
    expect(solidBetween({ x: -4, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, [wall], body)).toBe(wall);
    expect(pathClear({ x: -4, y: 0, z: 0 }, { x: -0.43, y: 0, z: 0 }, [wall], body)).toBe(true);
    expect(pathClear({ x: -4, y: 0, z: 0 }, { x: -0.4, y: 0, z: 0 }, [wall], body)).toBe(false);
    // Perto da quina vale o círculo, não o quadrado.
    expect(solidAt({ x: -0.35, y: 0, z: 5.35 }, [wall], body)).toBeNull();
    expect(solidAt({ x: -0.25, y: 0, z: 5.25 }, [wall], body)).toBe(wall);
    expect(pathClear({ x: -4, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, [{ ...wall, maxY: 0.4 }], body)).toBe(true);
    const slab: SolidBox = { minX: -5, minY: 2, minZ: -5, maxX: 5, maxY: 2.3, maxZ: 5 };
    expect(pathClear({ x: 0, y: 0, z: 0 }, { x: 0, y: 4, z: 0 }, [slab], body)).toBe(false);
    expect(eyeClearance({ x: 0, y: 0.9, z: 0 }, 1.63, [slab], 1)).toBeLessThan(1.1);
    expect(eyeClearance({ x: 0, y: 0, z: 0 }, 1.63, [slab], 1)).toBeCloseTo(1.63);
  });

  it('empurra para fora e desliza ao longo da parede, sem passar para o outro lado', () => {
    const out = resolvePlayerCollision({ x: 0.05, y: 0, z: 1 }, [wall], PLAYER_RADIUS_M);
    expect(solidAt(out, [wall], body)).toBeNull();
    const slid = slideMove({ x: -1, y: 0, z: 0 }, { x: 3, y: 0, z: 2 }, [wall], body);
    expect(slid.x).toBeLessThanOrEqual(-0.419);
    expect(pathClear({ x: -1, y: 0, z: 0 }, slid, [wall], body)).toBe(true);
    expect(slideMove({ x: -1, y: 0, z: 0 }, { x: -0.2, y: 0, z: 2 }, [wall], body).z).toBeCloseTo(2);
  });
});

describe.each(MAP_IDS)('%s', (id) => {
  it('tem AABBs, e todo corredor de MAP_LANES tem caminho gravado', () => {
    const { boxes, nav, meta } = world(id);
    expect(boxes.length).toBeGreaterThan(1000);
    expect(boxes.every((b) => b.maxX > b.minX && b.maxY > b.minY && b.maxZ > b.minZ)).toBe(true);
    expect(MAP_LANES[id].filter(([a, b]) => !((nav.lanes[`${a}|${b}`]?.length ?? 0) >= 1))).toEqual([]);
    expect(Object.keys(meta.landmarks).filter((name) => !nav.nodes[name])).toEqual([]);
  });

  it('nenhum waypoint fica dentro de sólido', () => {
    const { nav, index, body, thin } = world(id);
    expect(Object.entries(nav.nodes).filter(([, p]) => solidAt(point(p), index, body)).map(([name]) => name)).toEqual([]);
    for (const [lane, points] of Object.entries(nav.lanes)) expect(points.filter((p) => solidAt(point(p), index, thin)), lane).toEqual([]);
  });

  it('nenhuma aresta corta sólido, nem nas AABBs nem na malha original', () => {
    const { nav, index, body, thin, metre } = world(id);
    let total = 0;
    let narrow = 0;
    const raw: [Point3, Point3][] = [];
    for (const [lane, points] of Object.entries(nav.lanes)) {
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [point(points[i - 1]), point(points[i])];
        const length = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        total += length;
        expect(solidBetween(a, b, index, thin), `${lane} trecho ${i}`).toBeNull();
        if (!pathClear(a, b, index, body)) narrow += length;
        for (const h of [0.7, 1.3]) raw.push([{ ...a, y: a.y + h * metre }, { ...b, y: b.y + h * metre }]);
      }
    }
    // Com 0,42 m passa em quase tudo; o resto são portas que a malha reduzida estreitou, livres a 0,30 m.
    expect(narrow / total).toBeLessThan(0.12);
    expect(meshHits(id, raw)).toBe(0);
  });

  it('caixas e barris da decoração não entram em nenhum corredor', () => {
    const { nav, meta, metre, paths, thin } = world(id);
    const light = createLightUniforms(null, MAP_THEMES[id]);
    const props = createMapProps({
      mapId: id, mapPositions: parseMapMesh(bytes(`${id}.bin`)).getAttribute('position').array, nav, light, metre,
      sites: { A: paths.node('BombsiteA'), B: paths.node('BombsiteB') },
      spots: Object.keys(meta.landmarks).filter((name) => !/Spawn|^Bombsite/.test(name)).map((name) => paths.node(name)),
    });
    expect(props.solids.length).toBeGreaterThanOrEqual(props.placed);
    const index = new SolidIndex(props.solids);
    for (const [lane, points] of Object.entries(nav.lanes)) {
      for (let i = 1; i < points.length; i++) expect(solidBetween(point(points[i - 1]), point(points[i]), index, thin), lane).toBeNull();
    }
    props.dispose();
    light.uLightTex.value.dispose();
  });

  it('rounds reais: nenhum passo corta parede e ninguém termina dentro de uma, ao vivo e no replay', () => {
    const { meta, paths, index, thin, metre } = world(id);
    let steps = 0;
    let cuts = 0;
    let inside = 0;
    let lens = 0;
    const check = (squad: SquadMotion) => squad.actors.forEach(({ motion }) => {
      steps++;
      cuts += motion.swept.filter(([a, b]) => !pathClear(a, b, index, thin)).length;
      if (solidAt(motion.at, index, thin)) inside++;
      // A lente fica no eixo do corpo: nada sólido a menos de 20 cm dela.
      const eye = eyeClearance(motion.at, 1.63 * metre, index, metre);
      if (solidAt({ ...motion.at, y: motion.at.y + eye - 0.05 * metre }, index, { radius: 0.2 * metre, step: 0, height: 0.1 * metre })) lens++;
    });
    MAP_TACTICAL_PLANS[id].forEach((plan, n) => {
      let m = newMatch(id, 100 + n, plan.id);
      const live = new SquadMotion(10, paths, index, metre);
      let last = m;
      for (let t = 0; t < 115 && m.round === 1 && m.roundPhase !== 'ended'; t += 1 / 15) {
        m = tickLiveMatch(m, 1 / 15, meta);
        if (m.roundPhase === 'ended') break;
        last = m;
        live.update(m, { dt: 1 / 15, time: t, clock: t });
        check(live);
      }
      const replay = new SquadMotion(10, paths, index, metre);
      last.replayBuffer.slice(0, 40).forEach((frame, k) => {
        for (let s = 0; s < 5; s++) replay.update({ ...last, roundPhase: 'execute' }, { dt: 0.2, time: k + s / 5, clock: k, frame: frame.units });
        check(replay);
      });
    });
    expect(steps).toBeGreaterThan(4000);
    expect({ cuts, inside, lens }).toEqual({ cuts: 0, inside: 0, lens: 0 });
  });
});

describe('Mirage: o rato e o L', () => {
  it('não existe caminho direto entre o túnel e o L, que têm uma laje no meio', () => {
    const { index, body, paths } = world('de_mirage');
    expect(pathClear({ x: -6.9, y: -1.2, z: -22.4 }, { x: -6.3, y: 2.6, z: -21.2 }, index, body)).toBe(false);
    const legs = paths.route({ from: 'BackAlley', to: 'BackAlley', t: 1 }, { from: 'Underpass', to: 'Underpass', t: 1 });
    expect(legs.length).toBeGreaterThan(3);
    for (const l of legs) if (l.length) expect(paths.neighbours(l.from)).toContain(l.to);
  });

  it('um destino sem corredor direto também vai pelo grafo, nunca em linha reta', () => {
    const { paths, index, thin } = world('de_mirage');
    for (let t = 0.02; t <= 1; t += 0.02) {
      const [a, b] = [paths.at('Apartments', 'BombsiteA', t - 0.02), paths.at('Apartments', 'BombsiteA', t)];
      expect(solidAt(a, index, thin)).toBeNull();
      expect(solidAt(b, index, thin)).toBeNull();
    }
    expect(paths.laneLength('Apartments', 'BombsiteA')).toBeGreaterThan(60);
  });
});
