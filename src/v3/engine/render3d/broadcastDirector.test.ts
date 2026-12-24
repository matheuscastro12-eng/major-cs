// O observador automático: rollout, corte para o duelo, tempo mínimo de plano, corte no abate e escolha do canto.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapMeta } from '../../types.ts';
import { BroadcastDirector, frameOf, HOLD_SECONDS, POV_FALL_SECONDS, ROLLOUT_SECONDS } from './broadcastDirector.ts';
import type { DirectorInput, DirectorUnit } from './broadcastDirector.ts';
import { parseMapMesh } from './environment.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData } from './navPaths.ts';
import { parseSolidBoxes, solidAt, SolidIndex } from './solids.ts';
import type { Point3, SolidBox } from './solids.ts';

const DT = 1 / 30;
const ROLES = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const;
/** Dois times a 60 m um do outro num campo aberto. */
const teams = (): DirectorUnit[] => (['TR', 'CT'] as const).flatMap((side, s) => ROLES.map((role, i) => ({
  id: `${side}${i}`, nick: `${side}${i}`, side, role, alive: true, at: { x: s * 60 + (i % 2), y: 0, z: i * 1.5 }, hasC4: side === 'TR' && i === 0,
})));
const input = (units: DirectorUnit[], over: Partial<DirectorInput> = {}): DirectorInput => ({
  dt: DT, round: 1, phase: 'setup', elapsedSec: 0, units, shots: [], kills: [], bombAt: { x: 60, y: 0, z: 0 }, planting: false, defusing: false, clutchId: null, ...over,
});
const open = (boxes: SolidBox[] = []) => new BroadcastDirector({ solids: new SolidIndex(boxes), metre: 1, places: [{ name: 'Base', at: { x: 0, y: 0, z: 0 } }] });

/** Roda `seconds` e devolve os cortes: [instante, foco, modo]. */
function run(director: BroadcastDirector, seconds: number, make: (t: number) => DirectorInput) {
  const cuts: { t: number; id: string | null; mode: string }[] = [];
  let last = director.snapshot;
  for (let f = 0; f < Math.round(seconds / DT); f++) {
    const next = director.update(make(f * DT));
    if (next !== last) cuts.push({ t: f * DT, id: next.focusPlayerId, mode: next.mode });
    last = next;
  }
  return cuts;
}
/** Já no meio do round, com a tela em `id`. */
function watching(units: DirectorUnit[], shooter: number, target: number) {
  const director = open();
  director.update(input(units, { phase: 'execute', elapsedSec: 30, shots: [[shooter, target]] }));
  expect(director.snapshot).toMatchObject({ mode: 'POV', focusPlayerId: units[shooter].id });
  return director;
}

describe('ritmo do diretor', () => {
  it('abre com a câmera alta no rollout e corta para a entrada ou o AWP', () => {
    const units = teams();
    const director = open();
    const first = director.update(input(units));
    expect(first).toMatchObject({ mode: 'CINEMATIC', focusSide: 'TR', cameraLabel: 'Rollout Base', xrayActive: true });
    const height = director.camera().position.y;
    expect(height).toBeGreaterThanOrEqual(3.5);
    expect(height).toBeLessThanOrEqual(7);
    const cuts = run(director, ROLLOUT_SECONDS + 0.3, (t) => input(units, { elapsedSec: t }));
    expect(cuts).toHaveLength(1);
    expect(cuts[0].t).toBeCloseTo(ROLLOUT_SECONDS, 0);
    expect(cuts[0].mode).toBe('POV');
    expect(units.find((u) => u.id === cuts[0].id)!.role).toMatch(/ENTRY|AWP/);
  });

  it('só mostra a entrada com utilitárias quando tem gente chegando onde elas caem', () => {
    const reasons = (at: Point3, lurker?: Point3) => {
      const units = teams();
      if (lurker) units[3].at = lurker;
      const director = watching(units, 2, 7);
      const seen = new Set<string>();
      for (let f = 0; f < 8 / DT; f++) {
        const t = f * DT;
        seen.add(director.update(input(units, { phase: 'execute', elapsedSec: 31 + t, utility: f % 30 === 0 ? [at] : [] })).reason);
      }
      return seen;
    };
    // Smoke a 40 m do time: a câmera não vende como entrada quem ainda está andando.
    expect(reasons({ x: 40, y: 0, z: 3 })).not.toContain('Entrada com utilitárias');
    expect(reasons({ x: 14, y: 0, z: 3 })).toContain('Entrada com utilitárias');
    // Só o lurker por perto: também não é entrada.
    expect(reasons({ x: 34, y: 0, z: 3 }, { x: 22, y: 0, z: 3 })).not.toContain('Entrada com utilitárias');
  });

  it('contra gente nunca vai até o rival: nem no tiro dele, nem no abate, nem com ele na bomba', () => {
    for (const mine of ['TR', 'CT'] as const) {
      const units = teams().map((u) => ({ ...u, guest: u.side !== mine, speed: 4 }));
      const [own, foe] = mine === 'TR' ? [0, 5] : [5, 0];
      const contacts = [{ tr: 3, ct: 8, in: 0.8, star: foe + 3 }];
      const cuts = run(open(), 60, (t) => input(units, {
        elapsedSec: t, phase: t < 20 ? 'setup' : t < 40 ? 'execute' : 'postplant', contacts: t % 7 < 1 ? contacts : [],
        shots: Math.round(t / DT) % 17 === 0 ? [[foe + (Math.floor(t) % 5), own + (Math.floor(t) % 4)]] : [],
        kills: t > 30 ? [{ killerId: units[foe + 1].id, victimId: units[own + 4].id }] : [],
        planting: t > 36 && t < 39, defusing: t > 50, defuserId: units[7].id, utility: t > 21 && t < 24 ? [units[2].at] : [],
      }));
      expect(cuts.length).toBeGreaterThan(8);
      expect(cuts.filter((c) => !c.id?.startsWith(mine))).toEqual([]);
      // A saída do spawn é a do time de quem assiste.
      expect(cuts[0]).toMatchObject({ t: 0, mode: 'CINEMATIC' });
    }
  });

  it('não fica nos olhos de quem está dentro da fumaça', () => {
    const units = teams();
    const director = watching(units, 2, 7);
    units[2].smoked = true;
    let white = 0;
    for (let f = 0; f < 6 / DT; f++) {
      const { mode, focusPlayerId } = director.update(input(units, { phase: 'execute', elapsedSec: 31 + f * DT }));
      if (mode === 'POV' && focusPlayerId === units[2].id) white += DT;
    }
    expect(white).toBeLessThan(1);
  });

  it('o primeiro tiro encerra o rollout na tela de quem atirou', () => {
    const units = teams();
    const director = open();
    director.update(input(units));
    director.update(input(units, { elapsedSec: 1, shots: [[6, 2]] }));
    expect(director.snapshot).toMatchObject({ mode: 'POV', focusPlayerId: 'CT1' });
  });

  it('segura o plano de 2,8 a 4 s mesmo com outro duelo mais quente, e depois corta', () => {
    const units = teams();
    // Outro duelo, longe o bastante para não ser à queima-roupa.
    units[3].at = { x: 30, y: 0, z: 40 };
    units[8].at = { x: 50, y: 0, z: 40 };
    const director = watching(units, 1, 6);
    const cuts = run(director, 6, (t) => input(units, { phase: 'execute', elapsedSec: 30 + t, shots: t % 0.5 < DT ? [[3, 8]] : [] }));
    expect(cuts[0].t).toBeGreaterThanOrEqual(HOLD_SECONDS[0] - DT * 2);
    expect(cuts[0].t).toBeLessThanOrEqual(HOLD_SECONDS[1] + DT * 2);
    expect(cuts[0].id).toBe('TR3');
  });

  it('a câmera chega antes do tiro, em quem está abrindo o ângulo', () => {
    const units = teams();
    units[3].speed = 5;
    const director = watching(units, 1, 6);
    // O duelo da tela esfria; do outro lado, um contato vai estourar em 1,5 s.
    run(director, 1.6, (t) => input(units, { phase: 'execute', elapsedSec: 30 + t }));
    const cuts = run(director, 0.2, (t) => input(units, { phase: 'execute', elapsedSec: 32 + t, contacts: [{ tr: 3, ct: 8, in: 1.5 - t }] }));
    expect(cuts).toMatchObject([{ id: 'TR3', mode: 'POV' }]);
    expect(director.snapshot.reason).toBe('TR3 abre o ângulo contra CT3');
  });

  it('quem está no próprio contato não perde a câmera para outro', () => {
    const units = teams();
    const director = watching(units, 1, 6);
    const contacts = [{ tr: 3, ct: 8, in: 0.5 }, { tr: 1, ct: 6, in: 1 }];
    expect(run(director, 2.5, (t) => input(units, { phase: 'execute', elapsedSec: 30 + t, contacts }))).toHaveLength(0);
  });

  it('nenhum plano dura menos que o mínimo num round sem abates', () => {
    const units = teams();
    units[2].at = { x: 40, y: 0, z: 0 };
    const cuts = run(open(), 60, (t) => input(units, { elapsedSec: t, phase: t < 20 ? 'setup' : 'execute', shots: t > 20 && Math.round(t / DT) % 25 === 0 ? [[2, 5 + Math.floor(t) % 5]] : [] }));
    expect(cuts.length).toBeGreaterThan(6);
    for (let i = 1; i < cuts.length; i++) expect(cuts[i].t - cuts[i - 1].t).toBeGreaterThan(HOLD_SECONDS[0] - DT * 2);
    expect(new Set(cuts.map((c) => c.mode))).toEqual(new Set(['POV', 'CINEMATIC']));
  });

  it('na calmaria a tela roda entre os jogadores, sem insistir em um só', () => {
    const units = teams();
    // Um deles está sempre um pouco mais perto do contato que os outros.
    units[2].at = { x: 40, y: 0, z: 0 };
    const director = open();
    const seconds = new Map<string, number>();
    run(director, 60, (t) => {
      const id = director.snapshot.focusPlayerId ?? '';
      seconds.set(id, (seconds.get(id) ?? 0) + DT);
      return input(units, { elapsedSec: t });
    });
    expect(seconds.size).toBeGreaterThanOrEqual(5);
    expect(Math.max(...seconds.values())).toBeLessThan(25);
  });

  it('na calmaria não corta para quem está de cara para a parede', () => {
    // A entrada (TR2) seria a primeira escolha; na frente dela há uma parede a 1 m.
    const wall: SolidBox = { minX: -4, minY: 0, minZ: 4, maxX: 4, maxY: 6, maxZ: 5 };
    const first = (boxes: SolidBox[]) => {
      // Só o TR2 tem função de abrir: sem parede, o primeiro contato é dele.
      const units = teams().map((u, i) => ({ ...u, yaw: 0, role: i === 2 ? u.role : ('ANCHOR' as const) }));
      return run(open(boxes), ROLLOUT_SECONDS + 0.3, (t) => input(units, { elapsedSec: t })).find((c) => c.mode === 'POV')?.id;
    };
    expect(first([])).toBe('TR2');
    expect(first([wall])).not.toBe('TR2');
  });

  it('quando o jogador da tela morre, a queda dele aparece e só então corta para quem o matou', () => {
    const units = teams();
    const director = watching(units, 1, 6);
    units[1] = { ...units[1], alive: false };
    const cuts = run(director, POV_FALL_SECONDS + 0.2, (t) => input(units, { phase: 'execute', elapsedSec: 30.1 + t, kills: [{ killerId: 'CT3', victimId: 'TR1' }] }));
    expect(cuts).toHaveLength(1);
    expect(cuts[0]).toMatchObject({ mode: 'POV', id: 'CT3' });
    expect(cuts[0].t).toBeGreaterThanOrEqual(POV_FALL_SECONDS - DT);
    expect(director.snapshot.reason).toBe('Abate de CT3');
  });

  it('abate em outro ponto fura o tempo mínimo; quem está no meio do duelo fica na tela', () => {
    const units = teams();
    const kill = [{ killerId: 'CT4', victimId: 'TR3' }];
    const at = (t: number, over: Partial<DirectorInput> = {}) => input(units, { phase: 'execute', elapsedSec: 30 + t, ...over });
    const calm = watching(units, 1, 6);
    run(calm, 1.7, (t) => at(t));
    units[3] = { ...units[3], alive: false };
    calm.update(at(1.8, { kills: kill }));
    expect(calm.age).toBeLessThan(HOLD_SECONDS[0]);
    expect(calm.snapshot.focusPlayerId).toBe('CT4');

    units[3] = { ...units[3], alive: true };
    const busy = watching(units, 1, 6);
    run(busy, 1.7, (t) => at(t, { shots: [[1, 6]] }));
    units[3] = { ...units[3], alive: false };
    busy.update(at(1.8, { kills: kill, shots: [[1, 6]] }));
    expect(busy.snapshot.focusPlayerId).toBe('TR1');
  });

  it('duelo à queima-roupa também fura o tempo mínimo', () => {
    const units = teams();
    units[3].at = { x: 30, y: 0, z: 40 };
    units[8].at = { x: 35, y: 0, z: 40 };
    const director = watching(units, 1, 6);
    run(director, 1.8, (t) => input(units, { phase: 'execute', elapsedSec: 30 + t }));
    director.update(input(units, { phase: 'execute', elapsedSec: 32, shots: [[8, 3]] }));
    expect(director.snapshot).toMatchObject({ mode: 'POV', focusPlayerId: 'CT3' });
  });

  it('plant, defuse e clutch vão para a tela de quem decide', () => {
    const units = teams();
    const late = { phase: 'postplant' as const, elapsedSec: 60 };
    expect(open().update(input(units, { ...late, phase: 'execute', planting: true })).focusPlayerId).toBe('TR0');
    expect(open().update(input(units, { ...late, defusing: true })).reason).toBe('CT0 desarmando');
    expect(open().update(input(units, { ...late, clutchId: 'CT2' })).focusPlayerId).toBe('CT2');
  });

  it('a câmera segue quem está com o kit, não o CT mais perto, e mostra cada tentativa uma vez', () => {
    const units = teams();
    const director = watching(units, 6, 1);
    const cuts: string[] = [];
    let last = director.snapshot;
    for (let f = 0; f < 5 / DT; f++) {
      const next = director.update(input(units, { phase: 'postplant', elapsedSec: 60 + f * DT, defusing: true, defuserId: 'CT3' }));
      if (next !== last && next.reason === 'CT3 desarmando') cuts.push(next.mode);
      last = next;
    }
    expect(cuts.length).toBeGreaterThanOrEqual(1);
    expect(cuts[0]).not.toBe('POV');
    expect(cuts.filter((mode) => mode !== 'POV')).toHaveLength(1);
    expect(open().update(input(units, { phase: 'postplant', elapsedSec: 60, defusing: true, defuserId: 'CT3' })).focusPlayerId).toBe('CT3');
  });

  it('trocação com três ou mais atirando abre a câmera de canto', () => {
    const units = teams();
    units[2].at = { x: 50, y: 0, z: 0 };
    const director = watching(units, 2, 5);
    const cuts = run(director, 4.5, (t) => input(units, { phase: 'execute', elapsedSec: 30 + t, shots: [[2, 5], [5, 2], [6, 2]] }));
    // Quem está na tela segue atirando: o plano só abre quando o dele cansa.
    expect(cuts).toHaveLength(0);
    const wide = run(director, 6, (t) => input(units, { phase: 'execute', elapsedSec: 35 + t, shots: [[2, 5], [5, 2], [6, 2]] }));
    expect(wide[0]).toMatchObject({ mode: 'CINEMATIC' });
    expect(director.camera().target.x).toBeGreaterThan(45);
  });

  it('round novo recomeça do rollout, e o xray acompanha a opção', () => {
    const units = teams();
    const director = watching(units, 1, 6);
    expect(director.update(input(units, { round: 2, xray: false }))).toMatchObject({ mode: 'CINEMATIC', reason: 'Saída do spawn', xrayActive: false });
  });
});

describe('câmera de ombro', () => {
  /** TR0 corre em +z para dentro de um corredor de `width` m (de z = 0 em diante); os outros ficam longe e parados. */
  const corridor = (width: number) => {
    const half = width / 2;
    const walls: SolidBox[] = [
      { minX: -half - 2, minY: 0, minZ: 0, maxX: -half, maxY: 12, maxZ: 60 },
      { minX: half, minY: 0, minZ: 0, maxX: half + 2, maxY: 12, maxZ: 60 },
    ];
    const director = open(walls);
    const units = teams().map((u, i) => (i === 0 ? u : { ...u, at: { ...u.at, x: u.at.x + 200 } }));
    const at = (t: number) => ({ x: 0, y: 0, z: -6 + 5 * t });
    const make = (t: number) => input(units.map((u, i) => (i === 0 ? { ...u, at: at(t), yaw: 0, speed: 5 } : u)), { elapsedSec: 30 + t, phase: 'execute' });
    director.update(make(0));
    (director as unknown as { cutToChase(i: DirectorInput, n: number, r: string): boolean }).cutToChase(make(0), 0, 'teste');
    expect(director.snapshot.shot).toBe('CHASE');
    const frames: { t: number; shot: string; gap: number }[] = [];
    for (let f = 1; f < Math.round(3 / DT); f++) {
      const t = f * DT;
      const snap = director.update(make(t));
      const p = director.camera().position;
      const feet = at(t);
      frames.push({ t, shot: snap.shot, gap: Math.hypot(p.x - feet.x, p.y - feet.y - 1.6, p.z - feet.z) });
    }
    return frames;
  };

  it('parede no ombro: a câmera passa para o lado livre e o corpo não tampa a tela', () => {
    const frames = corridor(2.2);
    // Entra no corredor em t = 1,2 s; meio segundo depois o braço já se ajeitou.
    const inside = frames.filter((f) => f.t > 1.8 && f.shot === 'CHASE');
    expect(inside.length).toBeGreaterThan(20);
    expect(Math.min(...inside.map((f) => f.gap))).toBeGreaterThan(1.7);
  });

  it('sem lado livre, sai do plano em vez de ficar colada nas costas', () => {
    const frames = corridor(1.15);
    const left = frames.find((f) => f.shot !== 'CHASE');
    expect(left).toBeDefined();
    expect(left!.t).toBeLessThan(1.5);
    // A parede que vem aí já tira a câmera antes de o braço encolher até a nuca.
    expect(frames.filter((f) => f.shot === 'CHASE' && f.gap < 1.2).length).toBeLessThan(3);
  });
});

describe('fumaça', () => {
  /** Nuvem de 3 m de raio em volta de `at`. */
  const cloud = (at: Point3) => (p: Point3) => (Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < 3 ? 1 : 0);

  it('a câmera de ombro sai quando o jogador entra na fumaça, e não abre plano com a lente dentro dela', () => {
    const smoke = { x: 0, y: 1.5, z: 10 };
    const director = new BroadcastDirector({ solids: new SolidIndex([]), metre: 1, haze: cloud(smoke) });
    const units = teams().map((u, i) => (i === 0 ? u : { ...u, at: { ...u.at, x: u.at.x + 200 } }));
    const at = (t: number) => ({ x: 0, y: 0, z: 5 * t });
    const make = (t: number) => input(units.map((u, i) => (i === 0 ? { ...u, at: at(t), yaw: 0, speed: 5, smoked: Math.hypot(at(t).z - smoke.z, 1.6 - smoke.y) < 3 } : u)), { elapsedSec: 30 + t, phase: 'execute' });
    director.update(make(0));
    const chase = (director as unknown as { cutToChase(i: DirectorInput, n: number, r: string): boolean }).cutToChase.bind(director);
    expect(chase(make(0), 0, 'teste')).toBe(true);
    let left = -1;
    for (let f = 1; f < Math.round(3 / DT) && left < 0; f++) if (director.update(make(f * DT)).shot !== 'CHASE') left = f * DT;
    // Entra na nuvem em t = 1,4 s; a tela branca não pode durar.
    expect(left).toBeGreaterThan(1.2);
    expect(left).toBeLessThan(1.9);
    // Já dentro dela, não há câmera de ombro.
    expect(chase(make(2), 0, 'teste')).toBe(false);
  });

  it('o canto nunca fica dentro da fumaça nem olha através dela', () => {
    const centre = { x: 0, y: 0, z: 0 };
    const smoke = { x: 4, y: 3, z: 4 };
    const director = new BroadcastDirector({ solids: new SolidIndex([]), metre: 1, haze: cloud(smoke) });
    const anchor = director.findAnchor(centre)!;
    expect(anchor).not.toBeNull();
    for (let k = 0; k <= 1; k += 0.1) {
      const p = { x: anchor.x + (centre.x - anchor.x) * k, y: anchor.y + (1.2 - anchor.y) * k, z: anchor.z + (centre.z - anchor.z) * k };
      expect(Math.hypot(p.x - smoke.x, p.y - smoke.y, p.z - smoke.z)).toBeGreaterThan(2.2);
    }
  });
  it('uma nuvem pequena no meio de um plano longo não passa entre as amostras', () => {
    // Nuvem de 1 m a 6 m da lente, num plano de 20 m: com cinco amostras fixas (0, 4, 8, 12, 16 m) ela não era vista.
    const director = new BroadcastDirector({ solids: new SolidIndex([]), metre: 1, haze: (p) => (Math.hypot(p.x, p.y - 1, p.z - 6) < 1 ? 1 : 0) });
    const hazy = (director as unknown as { hazy(a: Point3, b: Point3): boolean }).hazy.bind(director);
    expect(hazy({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 20 })).toBe(true);
    expect(hazy({ x: 3, y: 1, z: 0 }, { x: 3, y: 1, z: 20 })).toBe(false);
  });
});

describe('canto da câmera', () => {
  it('nunca escolhe um lugar atrás da parede ou dentro dela', () => {
    const wall: SolidBox = { minX: 2, minY: 0, minZ: -30, maxX: 4, maxY: 12, maxZ: 30 };
    const director = open([wall]);
    const anchor = director.findAnchor({ x: 0, y: 0, z: 0 })!;
    expect(anchor.x).toBeLessThan(2);
    // Num quarto com teto baixo não há canto: o diretor fica no POV.
    const room: SolidBox[] = [{ minX: -20, minY: 2.6, minZ: -20, maxX: 20, maxY: 3, maxZ: 20 }];
    expect(open(room).findAnchor({ x: 0, y: 0, z: 0 })).toBeNull();
    // A malha tem a última palavra.
    expect(new BroadcastDirector({ solids: new SolidIndex([]), metre: 1, clear: () => false }).findAnchor({ x: 0, y: 0, z: 0 })).toBeNull();
  });

  it('não pousa a câmera rente ao teto de um vagão', () => {
    // Vagões de 3,4 m de altura em volta do centro, deixando só um corredor livre em -z.
    const cars: SolidBox[] = [
      { minX: -12, minY: 0, minZ: 3, maxX: 12, maxY: 3.4, maxZ: 12 },
      { minX: 3, minY: 0, minZ: -12, maxX: 12, maxY: 3.4, maxZ: 3 },
      { minX: -12, minY: 0, minZ: -12, maxX: -3, maxY: 3.4, maxZ: 3 },
    ];
    const anchor = open(cars).findAnchor({ x: 0, y: 0, z: 0 })!;
    expect(anchor).not.toBeNull();
    const below = solidAt({ x: anchor.x, y: anchor.y - 1.6, z: anchor.z }, new SolidIndex(cars), { radius: 0.7, step: 0, height: 1.3 });
    expect(below).toBeNull();
  });

  it('Mirage: bombs, meio e rampa têm canto elevado, com visão limpa também na malha original', () => {
    const DIR = new URL('../../../../public/maps3d/', import.meta.url);
    const bytes = (name: string) => {
      const f = readFileSync(new URL(name, DIR));
      return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
    };
    const json = <T>(name: string) => JSON.parse(readFileSync(new URL(name, DIR), 'utf8')) as T;
    const meta = json<MapMeta>('de_mirage_meta.json');
    const nav = new NavPaths(meta, json<MapNavData>('de_mirage_nav.json'));
    const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
    const solids = new SolidIndex(parseSolidBoxes(bytes('de_mirage_solids.bin')));
    const p = parseMapMesh(bytes('de_mirage.bin')).getAttribute('position').array;
    /** Möller–Trumbore direto nos triângulos. */
    const clear = (a: Point3, b: Point3): boolean => {
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
      for (let i = 0; i < p.length; i += 9) {
        const [ax, ay, az] = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]];
        const [bx, by, bz] = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
        const [px, py, pz] = [dy * bz - dz * by, dz * bx - dx * bz, dx * by - dy * bx];
        const det = ax * px + ay * py + az * pz;
        if (Math.abs(det) < 1e-12) continue;
        const [sx, sy, sz] = [a.x - p[i], a.y - p[i + 1], a.z - p[i + 2]];
        const u = (sx * px + sy * py + sz * pz) / det;
        const [qx, qy, qz] = [sy * az - sz * ay, sz * ax - sx * az, sx * ay - sy * ax];
        const v = (dx * qx + dy * qy + dz * qz) / det;
        const t = (bx * qx + by * qy + bz * qz) / det;
        if (u >= 0 && v >= 0 && u + v <= 1 && t >= 0 && t <= 1) return false;
      }
      return true;
    };
    const director = new BroadcastDirector({ solids, metre, clear });
    for (const name of ['BombsiteA', 'BombsiteB', 'Middle', 'TRamp', 'TSpawn']) {
      const at = nav.node(name);
      const anchor = director.findAnchor(at);
      expect(anchor, name).not.toBeNull();
      const height = (anchor!.y - at.y) / metre;
      expect(height, name).toBeGreaterThanOrEqual(3.5);
      expect(height, name).toBeLessThanOrEqual(7.5);
      expect(solidAt(anchor!, solids, { radius: 0.4 * metre, step: 0, height: 0.1 * metre }), name).toBeNull();
      expect(clear(anchor!, { x: at.x, y: at.y + 1.2 * metre, z: at.z }), name).toBe(true);
    }
  });
});

describe('a partida contada pelos nossos', () => {
  /** Um dos nossos e um rival abrem o ângulo ao mesmo tempo. */
  const contact = (own?: 'TR' | 'CT') => {
    const units = teams();
    const director = watching(units, 4, 9);
    run(director, 3, (t) => input(units, { own, phase: 'execute', elapsedSec: 30 + t }));
    director.update(input(units, { own, phase: 'execute', elapsedSec: 33, contacts: [{ tr: 2, ct: 7, in: 0.6 }] }));
    return director.snapshot.focusPlayerId;
  };

  it('no duelo que vem aí a tela é de quem é do time de quem joga', () => {
    expect(contact('TR')).toBe('TR2');
    expect(contact('CT')).toBe('CT2');
  });

  it('abate do rival longe da tela não tira a câmera dos nossos', () => {
    const at = (own?: 'TR' | 'CT') => {
      const units = teams();
      const director = watching(units, 1, 6);
      run(director, 1.7, (t) => input(units, { own, phase: 'execute', elapsedSec: 30 + t }));
      units[3] = { ...units[3], alive: false };
      director.update(input(units, { own, phase: 'execute', elapsedSec: 31.8, kills: [{ killerId: 'CT4', victimId: 'TR3' }] }));
      return director.snapshot.focusPlayerId;
    };
    expect(at()).toBe('CT4');
    expect(at('TR')).toBe('TR1');
  });

  it('o rollout mostra o nosso time, do lado que ele estiver', () => {
    for (const own of ['TR', 'CT'] as const) expect(open().update(input(teams(), { own })).focusSide).toBe(own);
  });
});

describe('o lance que decide o round', () => {
  it('a câmera chega antes, pelos olhos de quem decide, e nenhum abate ou tiro a tira de lá', () => {
    const units = teams();
    const director = watching(units, 1, 6);
    const cuts = run(director, 3, (t) => input(units, {
      own: 'TR', phase: 'execute', elapsedSec: 40 + t, spotlight: { index: 3 },
      shots: t > 1 ? [[8, 2]] : [], kills: t > 1.5 ? [{ killerId: 'CT3', victimId: 'TR2' }] : [],
    }));
    expect(cuts).toHaveLength(1);
    expect(cuts[0]).toMatchObject({ id: 'TR3', mode: 'POV' });
    expect(cuts[0].t).toBeLessThan(0.1);
  });

  it('no replay a câmera fica de fora e pega os dois no instante do lance, num plano só', () => {
    // Uma parede colada nas costas de quem atira: a câmera passa para trás de quem cai.
    const back: SolidBox = { minX: 18.6, maxX: 19.2, minY: 0, maxY: 6, minZ: 0, maxZ: 40 };
    for (const [fall, walls] of [[{ x: 30, y: 0, z: 20 }, []], [{ x: 24, y: 0, z: 24 }, []], [{ x: 34, y: 3, z: 20 }, []], [{ x: 30, y: 0, z: 20 }, [back]]] as [Point3, SolidBox[]][]) {
      const units = teams();
      const director = open(walls);
      const star = { x: 20, y: 0, z: 20 };
      // Vem de lado até o ponto do tiro, olhando para outro canto no começo.
      const pose = (t: number) => {
        units[3].at = { x: star.x, y: 0, z: star.z - Math.max(0, 1.5 - t) * 2 };
        units[3].yaw = t < 1 ? 0 : Math.atan2(fall.x - star.x, fall.z - star.z);
        units[8].at = { ...fall };
      };
      const cuts = run(director, 2.4, (t) => {
        pose(t);
        return input(units, { own: 'TR', phase: 'execute', elapsedSec: 40 + t, spotlight: { index: 3, outside: true, pair: { star, victim: 8, fall } } });
      });
      expect(cuts).toHaveLength(1);
      expect(director.snapshot).toMatchObject({ mode: 'CINEMATIC', focusPlayerId: 'TR3' });
      for (const at of [star, fall]) expect(frameOf(director.camera(), at, 1).inside).toBe(true);
    }
  });

  it('sem saber onde vai ser, o replay fica de fora com quem fez no foco', () => {
    const units = teams();
    const director = open();
    run(director, 4, (t) => input(units, { own: 'TR', phase: 'execute', elapsedSec: 40 + t, spotlight: { index: 3, outside: true } }));
    expect(director.snapshot).toMatchObject({ mode: 'CINEMATIC', focusPlayerId: 'TR3' });
  });

  it('quem ia decidir caiu: a transmissão segue', () => {
    const units = teams();
    units[3] = { ...units[3], alive: false };
    const director = watching(units, 1, 6);
    run(director, 2, (t) => input(units, { own: 'TR', phase: 'execute', elapsedSec: 40 + t, spotlight: { index: 3 } }));
    expect(director.snapshot.focusPlayerId).not.toBe('TR3');
  });
});
