// Faca, mira, peek, espaçamento e tática da transmissão, no mesmo código que a cena usa.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { PRO_TACTICS, tradeDelay, utilityTimeline } from '../../data/proTactics.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { parseMapMesh } from './environment.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData } from './navPaths.ts';
import { parseOpenModel, stripExternalImages } from './openModels.ts';
import {
  ActorMotion, canSee, DRAW_DISTANCE_M, HEAD_HEIGHT_M, KNIFE_SPEED, pathLook, peekOffset, planContact, RUN_SPEED, SquadMotion, tradeSpacing, WALK_SPEED, wantsKnife,
} from './playerMotion.ts';
import type { MotionGoal } from './playerMotion.ts';
import { angleDelta, AngleSpring } from './angles.ts';
import { clipRate, gaitWeights, reachWith, SoldierBody } from './players3d.ts';
import { FloorSurface, parseSolidBoxes, SolidIndex } from './solids.ts';
import { knifeParts } from './weaponModels.ts';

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
/** p90 do atraso no tiro, em metros, na mesma amostra com o motor de antes das funções em campo (85dadd4). */
const GUARD_P90 = 10.97;

const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
const live = (mapId: MapId, seed = 7, planned = true): LiveMatchState => createLiveMatchFromLineups({
  id: `mira-${mapId}`, mapId, seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), ...(planned && { orders: { trPlanId: MAP_TACTICAL_PLANS[mapId][0].id } }),
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
});

describe('rollout de faca', () => {
  const base = { phase: 'setup' as const, elapsedSec: 3, toHold: 30, toEnemy: 60, engaged: false };
  it('corre de faca longe do contato e saca antes do ponto', () => {
    expect(wantsKnife(base)).toBe(true);
    expect(wantsKnife({ ...base, toHold: DRAW_DISTANCE_M - 1 })).toBe(false);
  });
  it('inimigo perto, tiro ou execução guardam a faca', () => {
    expect(wantsKnife({ ...base, toEnemy: 12 })).toBe(false);
    expect(wantsKnife({ ...base, engaged: true })).toBe(false);
    expect(wantsKnife({ ...base, phase: 'execute' })).toBe(false);
  });
});

describe('movimento', () => {
  const goalAt = (t: number, over: Partial<MotionGoal> = {}): MotionGoal => ({
    lane: { from: 'TSpawn', to: 'TopofMid', t }, arrived: false, route: [], trailSec: 0, knife: false, engaged: false, toEnemy: 60, rush: true, ...over,
  });
  const lane = mirage.nav.path('TSpawn', 'TopofMid');
  const start = () => {
    const a = new ActorMotion(1, mirage.nav, mirage.solids, mirage.metre);
    a.place({ from: lane[0], to: lane[1], t: 0 });
    return a;
  };
  const ahead = (over: Partial<MotionGoal> = {}) => goalAt(0, { lane: { from: lane[0], to: lane[1], t: 1 }, ...over });

  it('acelera aos poucos e corre mais rápido de faca', () => {
    const [rifle, knife] = [start(), start()];
    rifle.step(ahead(), 0, 1 / 60);
    expect(rifle.speed).toBeGreaterThan(0);
    expect(rifle.speed).toBeLessThan(1.5);
    // Alvo a poucos metros: sem o passo apertado de quem ficou para trás.
    const near = () => 4.5 * mirage.metre / mirage.nav.laneLength(lane[0], lane[1]);
    let [r, k] = [0, 0];
    for (let i = 1; i < 50; i++) {
      const at = (a: ActorMotion) => ({ from: lane[0], to: lane[1], t: Math.min(1, a.lane!.t + near()) });
      rifle.step(goalAt(0, { lane: at(rifle) }), i / 60, 1 / 60);
      knife.step(goalAt(0, { lane: at(knife), knife: true }), i / 60, 1 / 60);
      [r, k] = [rifle.speed, knife.speed];
    }
    expect(r).toBeCloseTo(RUN_SPEED, 1);
    expect(k).toBeCloseTo(KNIFE_SPEED, 1);
  });

  it('counter-strafe para em até 150 ms', () => {
    const a = start();
    for (let i = 0; i < 60; i++) a.step(goalAt(0, { lane: { from: lane[0], to: lane[1], t: Math.min(1, a.lane!.t + 0.1) } }), i / 60, 1 / 60);
    expect(a.speed).toBeGreaterThan(4);
    for (let i = 0; i < 9; i++) a.step(goalAt(0, { lane: { ...a.lane! }, engaged: true }), 1 + i / 60, 1 / 60);
    expect(a.speed).toBe(0);
  });

  /** Alvo que salta a 15 Hz na velocidade da simulação; devolve a velocidade real de cada quadro a 60 Hz. */
  const chase = (over: Partial<MotionGoal> = {}, head = 0, seconds = 3) => {
    const a = start();
    const size = mirage.nav.laneLength(lane[0], lane[1]) / mirage.metre;
    const speeds: number[] = [];
    let sim = head;
    for (let i = 0; i < seconds * 60; i++) {
      if (i % 4 === 0 && i) sim += RUN_SPEED / 15;
      const before = a.lane!.t;
      a.step(goalAt(0, { lane: { from: lane[0], to: lane[1], t: Math.min(1, sim / size) }, ...over }), i / 60, 1 / 60);
      speeds.push(((a.lane!.t - before) * size) * 60);
    }
    return { a, speeds, size };
  };

  it('atrás de alvo que salta a 15 Hz corre em ritmo constante, sem parar um quadro', () => {
    const { speeds, size } = chase();
    expect(size).toBeGreaterThan(RUN_SPEED * 3);
    const steady = speeds.slice(60);
    for (const v of steady) expect(Math.abs(v - RUN_SPEED) / RUN_SPEED).toBeLessThan(0.06);
    steady.forEach((v, i) => {
      if (i && i < steady.length - 1) expect(v).toBeGreaterThanOrEqual(0.5 * Math.min(steady[i - 1], steady[i + 1]));
    });
  });

  it('com 12 m de atraso e à vista, não passa da velocidade da faca', () => {
    const { speeds } = chase({}, 12);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(6.4);
    // Fora da tela pode apertar o passo.
    expect(Math.max(...chase({ unseen: true }, 12).speeds)).toBeGreaterThan(6.4);
  });

  it('chega e para sem passar do ponto', () => {
    const a = start();
    const size = mirage.nav.laneLength(lane[0], lane[1]) / mirage.metre;
    const end = Math.min(1, 8 / size);
    let most = 0;
    for (let i = 0; i < 4 * 60; i++) {
      a.step(goalAt(0, { lane: { from: lane[0], to: lane[1], t: end } }), i / 60, 1 / 60);
      most = Math.max(most, a.lane!.t);
    }
    expect(most).toBeLessThanOrEqual(end + 1e-9);
    expect(a.lane!.t).toBeCloseTo(end, 6);
    expect(a.speed).toBe(0);
  });

  it('anda em silêncio perto do inimigo', () => {
    const a = start();
    const t = 4 * mirage.metre / mirage.nav.laneLength(lane[0], lane[1]);
    for (let i = 0; i < 60; i++) a.step(goalAt(0, { lane: { from: lane[0], to: lane[1], t: Math.min(1, a.lane!.t + t) }, toEnemy: 10, rush: false }), i / 60, 1 / 60);
    expect(a.speed).toBeLessThanOrEqual(WALK_SPEED + 1e-6);
  });

  it('peek abre o ombro e volta, sem salto', () => {
    for (let seed = 0; seed < 10; seed++) {
      const path = Array.from({ length: 2000 }, (_, i) => peekOffset(i / 100, seed));
      expect(Math.max(...path.map(Math.abs))).toBeGreaterThan(0.5);
      expect(Math.max(...path.map(Math.abs))).toBeLessThanOrEqual(1);
      // Parado a maior parte do tempo: é ombro, não dança.
      expect(path.filter((v) => v === 0).length).toBeGreaterThan(path.length * 0.4);
    }
  });
});

describe('espaço entre os corpos', () => {
  it('no duelo marcado o time sai da formação, mas ninguém fica dentro do outro', () => {
    const lane = mirage.nav.path('TSpawn', 'TopofMid');
    const spot = { from: lane[0], to: lane[1], t: 0.6 };
    const team = [0, 1, 2, 3].map((seed) => new ActorMotion(seed, mirage.nav, mirage.solids, mirage.metre));
    team.forEach((a, i) => a.place(spot, team.slice(0, i).map((o) => o.at)));
    const goal: MotionGoal = { lane: spot, arrived: true, route: [], trailSec: 0, knife: false, engaged: true, toEnemy: 12, rush: false, tight: true };
    for (let f = 1; f <= 240; f++) {
      for (const a of team) a.makeRoom(team.filter((o) => o !== a).map((o) => o.at), 1 / 60);
      for (const a of team) a.step(goal, f / 60, 1 / 60);
    }
    let least = Infinity;
    for (const [i, a] of team.entries()) for (const b of team.slice(i + 1)) least = Math.min(least, Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) / mirage.metre);
    expect(least).toBeGreaterThan(0.6);
  });
});

describe('câmera', () => {
  it('a mola chega ao alvo sem passar e pelo lado curto', () => {
    const spring = new AngleSpring();
    spring.snap(3);
    let last = Math.abs(angleDelta(spring.value, -3));
    const speeds: number[] = [];
    for (let i = 0; i < 90; i++) {
      spring.step(-3, 0.3, 1 / 60);
      const left = Math.abs(angleDelta(spring.value, -3));
      expect(left).toBeLessThanOrEqual(last + 1e-6);
      speeds.push(last - left);
      last = left;
    }
    expect(last).toBeLessThan(0.01);
    // Acelera e freia: o pico de giro não é no primeiro quadro.
    expect(speeds.indexOf(Math.max(...speeds))).toBeGreaterThan(0);
  });

  it('na esquina, mira o ponto visível mais longe, na altura da cabeça', () => {
    const wall = new SolidIndex([{ minX: 1, minY: 0, minZ: -10, maxX: 20, maxY: 4, maxZ: 6 }]);
    const path = [...Array.from({ length: 8 }, (_, i) => ({ x: 0, y: 0, z: i + 1 })), ...Array.from({ length: 10 }, (_, i) => ({ x: i + 1, y: 0, z: 8 }))];
    const look = pathLook({ x: 0, y: 0, z: 0 }, path, wall, 1)!;
    expect(look.y).toBeCloseTo(HEAD_HEIGHT_M);
    expect(canSee({ x: 0, y: 0, z: 0 }, { ...look, y: 0 }, wall, 1)).toBe(true);
    // Mais perto da esquina, a mira varre para dentro do corredor.
    const closer = pathLook({ x: 0, y: 0, z: 6 }, path, wall, 1)!;
    expect(closer.x).toBeGreaterThan(look.x);
  });

  it('na espera do default ninguém fica plantado, e todos seguem perto da posição', () => {
    const { nav, solids, metre } = mirage;
    const base = live('de_mirage');
    const nodes = MAP_UNIT_POSITIONS.de_mirage.tr;
    const m: LiveMatchState = {
      ...base, roundPhase: 'setup', roundElapsedSec: 30,
      units: base.units.map((u, i) => ({ ...u, originLandmark: nodes[i % 5], targetLandmark: nodes[i % 5], progress: 1, route: [] })).filter((u) => u.side === 'TR'),
    };
    const squad = new SquadMotion(m.units.length, nav, solids, metre);
    const walked = m.units.map(() => 0);
    let far = 0;
    for (let i = 0; i < 60 * 30; i++) {
      const before = squad.actors.map((a) => ({ ...a.motion.at }));
      squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
      if (i < 60) continue;
      squad.actors.forEach(({ motion: { at } }, k) => {
        const home = nav.node(nodes[k]);
        walked[k] += Math.hypot(at.x - before[k].x, at.z - before[k].z) / metre;
        far = Math.max(far, Math.hypot(at.x - home.x, at.z - home.z) / metre);
      });
    }
    expect(Math.min(...walked)).toBeGreaterThan(4);
    expect(far).toBeLessThan(10);
  });

  it.each(MAP_IDS)('%s: a mira fica na altura da cabeça e longe da parede', (id) => {
    const { nav, solids, metre, meta } = id === 'de_mirage' ? mirage : world(id);
    let m = live(id);
    const squad = new SquadMotion(10, nav, solids, metre);
    let [looks, blind, steep, knives, jump] = [0, 0, 0, 0, 0];
    for (let i = 0; i < 60 * 25 && m.round === 1; i++) {
      if (i % 4 === 0) m = tickLiveMatch(m, 4 / 60, meta);
      const before = squad.actors.map((a) => a.yaw.value);
      squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
      if (i === 30) knives = squad.actors.filter((a) => a.knife).length;
      squad.actors.forEach((a, k) => {
        if (i) jump = Math.max(jump, Math.abs(angleDelta(before[k], a.yaw.value)));
        if (!m.units[k].alive || !a.look || i % 6) return;
        looks++;
        const { at } = a.motion;
        // 1,2 m à frente, na direção em que a câmera aponta de fato.
        const front = { x: at.x + Math.sin(a.yaw.value) * 1.2 * metre, y: at.y, z: at.z + Math.cos(a.yaw.value) * 1.2 * metre };
        if (!canSee(at, front, solids, metre)) blind++;
        if (Math.abs(a.pitch.value) > 0.45) steep++;
      });
    }
    expect(knives).toBe(10);
    expect(looks).toBeGreaterThan(250);
    expect(blind / looks).toBeLessThan(0.05);
    expect(steep / looks).toBeLessThan(0.05);
    // Menos de 20 graus por quadro: nenhum corte seco de câmera.
    expect(jump).toBeLessThan(0.35);
  });
});

describe('briga na tela', () => {
  it('a mira vai para o adversário que a parede desenhada deixa ver, mesmo quando as caixas negam', () => {
    const { nav, metre, solids } = mirage;
    const base = live('de_mirage');
    const place = (i: number, name: string) => ({ ...base.units[i], originLandmark: name, targetLandmark: name, progress: 1, route: [] });
    const [tr, ct] = [base.units.findIndex((u) => u.side === 'TR'), base.units.findIndex((u) => u.side === 'CT')];
    const units = base.units.map((u, i) => (i === tr ? place(i, 'TopofMid') : i === ct ? place(i, 'BombsiteB') : { ...u, alive: false }));
    const squad = new SquadMotion(units.length, nav, solids, metre, () => true);
    const m = { ...base, units, roundPhase: 'execute' as const, contacts: [{ tr, ct, in: 1, left: 1 }] };
    expect(canSee(nav.node('TopofMid'), nav.node('BombsiteB'), solids, metre)).toBe(false);
    for (let i = 0; i < 60 * 2; i++) {
      if (i) for (const [a, b] of [[tr, ct], [ct, tr]]) squad.engage(a, b, 9);
      squad.update(m, { dt: 1 / 60, time: i / 60, clock: i / 60 });
    }
    for (const [me, foe] of [[tr, ct], [ct, tr]].map((pair) => pair.map((i) => squad.actors[i]))) {
      const yaw = Math.atan2(foe.motion.at.x - me.motion.at.x, foe.motion.at.z - me.motion.at.z);
      expect(Math.abs(angleDelta(me.yaw.value, yaw))).toBeLessThan(0.1);
    }
  });

  it('encontro que não deu visão é remarcado em outro ponto', () => {
    const { nav, solids, metre } = mirage;
    const sees = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) => canSee(p, q, solids, metre);
    const spot = (l: { from: string; to: string; t: number }) => nav.at(l.from, l.to, l.t);
    let replanned = 0;
    for (const [a, b] of [['BombsiteA', 'CTSpawn'], ['BombsiteA', 'TRamp'], ['BombsiteB', 'Apartments'], ['TopofMid', 'Connector'], ['BombsiteA', 'PalaceInterior']]) {
      const [from, to] = [a, b].map((name) => ({ lane: { from: name, to: name, t: 1 }, fixed: false, holding: false }));
      const first = planContact(from, to, nav, metre, sees);
      const second = first && planContact(from, to, nav, metre, sees, undefined, [[spot(first[0]), spot(first[1])]]);
      if (!first || !second) continue;
      replanned++;
      const moved = [0, 1].map((i) => Math.hypot(spot(first[i]).x - spot(second[i]).x, spot(first[i]).z - spot(second[i]).z) / metre);
      expect(Math.max(...moved)).toBeGreaterThan(1.1);
      expect(sees(spot(second[0]), spot(second[1]))).toBe(true);
    }
    expect(replanned).toBeGreaterThan(1);
  });

  it.each(['de_mirage', 'de_inferno', 'de_nuke'] as const)('%s: os dois abrem o ângulo e se veem na hora do tiro', (id) => {
    const { nav, solids, metre, meta } = id === 'de_mirage' ? mirage : world(id);
    let m = live(id);
    let squad = new SquadMotion(10, nav, solids, metre);
    let [shots, clean] = [0, 0];
    // A cena segura a bala por até 0,9 s enquanto o ângulo abre.
    let waiting: { a: number; b: number; left: number }[] = [];
    for (let i = 0; i < 15 * 60 * 5 && m.round <= 3; i++) {
      const before = m;
      m = tickLiveMatch(m, 1 / 15, meta);
      if (m.round !== before.round) {
        squad = new SquadMotion(10, nav, solids, metre);
        waiting = [];
      }
      squad.update(m, { dt: 1 / 15, time: i / 15, clock: i / 15 });
      if (m.round === before.round) for (const [a, b] of m.activeTracers.filter((t) => !before.activeTracers.includes(t))) {
        shots++;
        squad.engage(a, b, i / 15 + 1);
        waiting.push({ a, b, left: 0.9 });
      }
      waiting = waiting.filter((w) => {
        if (!canSee(squad.actors[w.a].motion.at, squad.actors[w.b].motion.at, solids, metre)) return (w.left -= 1 / 15) > 0;
        clean++;
        return false;
      });
    }
    expect(shots).toBeGreaterThan(20);
    expect(clean / shots).toBeGreaterThan(0.8);
  }, 20000);
});

describe('guarda do combate', () => {
  // Atraso do atirador atrás da simulação na hora do disparo: o alvo contínuo não pode deixar o corpo longe do tiro.
  const remainingAtShots = (id: MapId) => {
    const { nav, solids, metre, meta } = id === 'de_mirage' ? mirage : world(id);
    const out: number[] = [];
    for (const seed of [7, 14]) {
      let m = live(id, seed, false);
      let squad = new SquadMotion(10, nav, solids, metre);
      for (let i = 0; i < 30 * 60 * 5 && m.round <= 3; i++) {
        const before = m;
        if (i % 2 === 0) m = tickLiveMatch(m, 1 / 15, meta);
        if (m.round !== before.round) squad = new SquadMotion(10, nav, solids, metre);
        squad.update(m, { dt: 1 / 30, time: i / 30, clock: i / 30 });
        if (m === before || m.round !== before.round) continue;
        for (const [a, b] of m.activeTracers.filter((t) => !before.activeTracers.includes(t))) {
          // Até o estado mais novo da partida, não até o alvo que a cena entrega ao corpo.
          const shooter = squad.actors[a];
          out.push(shooter.goal && shooter.motion.lane ? nav.route(shooter.motion.lane, shooter.goal).reduce((s, l) => s + l.length, 0) / metre : 0);
          squad.engage(a, b, i / 30 + 1);
        }
      }
    }
    return out;
  };
  // Seis partidas de três mapas: numa só, um duelo longo com o encontro marcado longe repete o mesmo atraso em quinze tiros
  // e decide o p90 sozinho. Com esta amostra o ruído entre sementes fica dentro da folga.
  it('o p90 do atraso no tiro fica perto do que era', () => {
    const shots = (['de_mirage', 'de_dust2', 'de_inferno'] as const).flatMap(remainingAtShots).sort((x, y) => x - y);
    const p90 = shots[Math.floor(shots.length * 0.9)];
    console.info(`[guarda] ${shots.length} tiros, p90 ${p90.toFixed(2)} m`);
    expect(shots.length).toBeGreaterThan(250);
    expect(p90).toBeLessThanOrEqual(GUARD_P90 + 1.5);
    // Seis partidas inteiras quadro a quadro: numa máquina ocupada passa de um minuto.
  }, 240000);
});

describe('tática', () => {
  it.each(MAP_IDS)('%s: cada CT tem posição real, com ângulos que existem', (id) => {
    const { meta, nav } = id === 'de_mirage' ? mirage : world(id);
    const tactics = PRO_TACTICS[id];
    expect([...tactics.ct.map((s) => s.node)].sort()).toEqual([...MAP_UNIT_POSITIONS[id].ct].sort());
    expect(new Set(tactics.ct.map((s) => s.role)).size).toBe(5);
    const angles = [...tactics.ct.flatMap((s) => s.watch), ...Object.values(tactics.clear).flat(), ...Object.values(tactics.retake).flat()];
    for (const name of angles) expect(meta.landmarks[name], name).toBeDefined();
    for (const s of tactics.ct) for (const w of s.watch) expect(nav.graphDistance(s.node, w), `${s.node} ${w}`).toBeLessThan(Infinity);
  });

  it('Mirage: AWP na janela, âncora no B e as três jogadas com as smokes certas', () => {
    const at = (role: string) => PRO_TACTICS.de_mirage.ct.find((s) => s.role === role)!.node;
    expect([at('AWP'), at('ANCHOR')]).toEqual(['SnipersNest', 'BombsiteB']);
    const plan = (id: string) => MAP_TACTICAL_PLANS.de_mirage.find((p) => p.id === id)!;
    // Exec A: escada, jungle e CT; entrada por Palácio e Rampa.
    expect(plan('mirage-exec-a').smokes).toEqual(['Stairs', 'Jungle', 'CTSpawn']);
    expect(plan('mirage-exec-a').routes.map((r) => r[0])).toEqual(expect.arrayContaining(['PalaceInterior', 'TRamp']));
    // Split pelo meio: janela e conector.
    expect(plan('mirage-split-b').smokes).toEqual(['SnipersNest', 'Connector']);
    // Exec B pelo tapete: mercado na porta e na janela, molotov na van.
    expect(plan('mirage-exec-b')).toMatchObject({ smokes: ['Shop', 'SnipersNest'], molly: 'Truck' });
  });

  it('smokes, molotov e flash saem nesta ordem', () => {
    for (const plan of Object.values(MAP_TACTICAL_PLANS).flat()) {
      const line = utilityTimeline(plan);
      expect(line.map((t) => t.at)).toEqual([...line.map((t) => t.at)].sort((a, b) => a - b));
      expect(line.map((t) => t.kind)).toEqual([...plan.smokes.map(() => 'smoke'), 'molotov', 'flash']);
    }
  });

  it('quem vem atrás chega de 1,8 a 2,5 s depois da entrada', () => {
    const units = live('de_mirage').units.map((u) => ({ ...u, side: 'TR' as const, progress: 0, targetLandmark: 'BombsiteA', route: [] }));
    const spacing = tradeSpacing(units);
    expect(spacing.filter((s) => s === 0)).toHaveLength(1);
    for (const s of spacing.filter((v) => v > 0)) {
      expect(s).toBeGreaterThanOrEqual(1.8);
      expect(s).toBeLessThanOrEqual(2.5);
    }
    expect(tradeDelay('ENTRY')).toBe(0);
  });
});

describe('modelos abertos', () => {
  it('tira a imagem externa que não vem no pacote e o modelo continua válido', async () => {
    const data = bytes('models/props/k-survival-barrel.glb');
    const clean = stripExternalImages(data);
    expect(new TextDecoder().decode(clean)).not.toContain('colormap.png');
    const { scene } = await parseOpenModel(data);
    expect(new THREE.Box3().setFromObject(scene).isEmpty()).toBe(false);
  });

  it('knife.glb vira faca e braço para cada lado', async () => {
    const { scene } = await parseOpenModel(bytes('models/weapons/knife.glb'));
    const { knife, arm } = knifeParts(scene, 'CT');
    expect(knife.map((p) => p.material)).toContain('blade');
    expect(arm.map((p) => p.material).sort()).toEqual(['gloveCT', 'palmCT', 'rubber', 'sleeveCT']);
  });

  it('a passada mistura parado, andar e correr pela velocidade real', () => {
    expect(gaitWeights(0)).toEqual({ Idle: 1, Walk: 0, Run: 0 });
    expect(gaitWeights(WALK_SPEED * 0.9).Walk).toBeGreaterThan(0.95);
    expect(gaitWeights(RUN_SPEED).Run).toBe(1);
    for (const v of [0, 0.7, 2, 3.5, 6]) expect(Object.values(gaitWeights(v)).reduce((a, b) => a + b)).toBeCloseTo(1);
    expect(clipRate('Run', RUN_SPEED)).toBeGreaterThan(clipRate('Run', 4));
  });

  it('o braço do soldado alcança a arma sem esticar o osso', () => {
    // Só o esqueleto: em node não há imagem para as fotos do uniforme.
    const root = new THREE.Group();
    const bone = (parent: THREE.Object3D, y: number) => { const b = new THREE.Bone(); b.position.y = y; parent.add(b); return b; };
    const upper = bone(root, 1.4);
    const lower = bone(upper, 0.23);
    const hand = bone(lower, 0.24);
    root.scale.setScalar(0.77);
    root.rotation.y = 1.1;
    root.updateMatrixWorld(true);
    const target = root.localToWorld(new THREE.Vector3(-0.1, 1.3, 0.3));
    reachWith({ upper, lower, hand }, target, new THREE.Vector3(0, -1, 0));
    root.updateMatrixWorld(true);
    expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(target)).toBeLessThan(1e-3);
    expect(lower.getWorldPosition(new THREE.Vector3()).y).toBeLessThan(target.y + 0.05);
  });
});

/** GLB sem materiais: em node não há quem decodifique a foto embutida, e aqui só importa o esqueleto. */
function withoutMaterials(glb: ArrayBuffer): ArrayBuffer {
  const length = new DataView(glb).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length)));
  for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  const out = glb.slice(0);
  new Uint8Array(out, 20, length).set(new TextEncoder().encode(JSON.stringify(doc).padEnd(length)));
  return out;
}

describe('partida que abre pausada', () => {
  it('o soldado já nasce em guarda, sem os braços em T', async () => {
    const gltf = await parseOpenModel(withoutMaterials(bytes('models/characters/operators.glb')));
    const material = new THREE.MeshStandardMaterial();
    const pair = [material, material];
    const body = new SoldierBody({ gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as unknown as ConstructorParameters<typeof SoldierBody>[0]);
    const holder = new THREE.Group().add(body.root);
    body.desync(0.37);
    body.update(0, 0, 0, true);
    holder.updateMatrixWorld(true);
    for (const side of ['Left', 'Right']) {
      const at = (name: string) => body.root.getObjectByName(`mixamorig${side}${name}`)!.getWorldPosition(new THREE.Vector3());
      const arm = at('ForeArm').sub(at('Arm')).normalize();
      // Em T o braço fica na horizontal.
      expect(arm.y).toBeLessThan(-0.4);
    }
  });
});
