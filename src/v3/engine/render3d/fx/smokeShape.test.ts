// A fumaça que se vê é a da simulação, abre com a HE e para em parede.
import { describe, expect, it } from 'vitest';
import { smoked } from '../../cs/combat.ts';
import type { Sim } from '../../cs/state.ts';
import { seeded } from '../textures.ts';
import { RoomFill } from './roomFill.ts';
import { clearance, HOLE_SECONDS, holeRadius, SMOKE_REACH, SMOKE_RISE, smokeRadius, smokeShape } from './smokeShape.ts';
import type { Ball } from './smokeShape.ts';

describe('fumaça', () => {
  it('em toda idade cobre a esfera da simulação', () => {
    for (const age of [0.05, 0.2, 0.5, 0.7, 3, 12, 17.4, 18, 18.4]) {
      const { core } = smokeShape(age, 18.5 - age);
      expect(core).toBeGreaterThan(smokeRadius(0, 18.5, age) - 0.05);
    }
    expect(smokeShape(20.5, -2).wisp).toBe(0);
  });

  it.each([[0.35, 18.15], [0.6, 17.9], [6, 12.5], [17.6, 0.9], [18.1, 0.4]])('aos %s s esconde quem a simulação esconde', (age, left) => {
    const sim = { t: age, smokes: [{ x: 0, y: 0, z: 0, born: 0, ends: age + left }] } as unknown as Sim;
    const shape = smokeShape(age, left);
    const cloud = { x: 0, y: shape.rise, z: 0, shape };
    const rand = seeded(5);
    const spot = (): Ball => ({ x: (rand() - 0.5) * 18, y: 0.3 + rand() * 2.6, z: (rand() - 0.5) * 18 });
    let [hidden, worst] = [0, 0];
    for (let i = 0; i < 4000; i++) {
      const [a, b] = [spot(), spot()];
      if (!smoked(sim, a.x, a.y, a.z, b.x, b.y, b.z)) continue;
      hidden++;
      // Vinco fundo o caminho todo. O fundo de verdade (1) só dura um pedaço do raio: medido na tela, 0,04 % deixam passar mais de 10 %.
      worst = Math.max(worst, clearance([cloud], a, b, 0.8));
    }
    expect(hidden).toBeGreaterThan(100);
    expect(worst).toBeLessThan(0.05);
  });

  it('não tapa quem passa longe da nuvem', () => {
    const cloud = { x: 0, y: SMOKE_RISE, z: 0, shape: smokeShape(6, 12.5) };
    const side = SMOKE_REACH + 0.05;
    expect(clearance([cloud], { x: side, y: 1.4, z: -8 }, { x: side, y: 1.4, z: 8 }, 0)).toBe(1);
  });

  it('a HE abre um buraco que fecha em três segundos', () => {
    const cloud = { x: 0, y: SMOKE_RISE, z: 0, shape: smokeShape(6, 12) };
    const through = (age: number) => clearance([cloud], { x: 2.6, y: 1.4, z: -8 }, { x: 2.6, y: 1.4, z: 8 }, 0.45, [{ x: 3, y: 1.4, z: 0, r: holeRadius(age) }]);
    expect(through(0.3)).toBeGreaterThan(0.5);
    expect(through(HOLE_SECONDS)).toBeLessThan(0.02);
  });

  it('não atravessa parede, e contorna a quina', () => {
    // Parede em x = 1, que acaba em z = 2.
    const wall = (ax: number, _ay: number, az: number, bx: number, _by: number, bz: number) => {
      if ((ax - 1) * (bx - 1) >= 0) return null;
      const t = (1 - ax) / (bx - ax);
      return az + (bz - az) * t < 2 ? t : null;
    };
    const fill = new RoomFill(wall, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0.2, z: 0 }, 4.75);
    fill.run();
    expect(fill.open(0.5, 1.4, 0)).toBe(1);
    expect(fill.open(1.5, 1.4, 3)).toBe(1);
    const shut = new RoomFill((ax, _y, _z, bx) => ((ax - 1) * (bx - 1) < 0 ? (1 - ax) / (bx - ax) : null), { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0.2, z: 0 }, 4.75);
    shut.run();
    expect(shut.open(1.4, 1.4, 0)).toBe(0);
  });
});
