// O tamanho do caixote desenhado, em maquetes de 1 unidade = 1 metro.
import { describe, expect, it } from 'vitest';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import { shared, tighten } from './boxes.ts';

type P = [number, number];
/** Faces em pé, uma por trecho, de y0 a y1. */
const walls = (y0: number, y1: number, ...runs: [P, P][]) => runs.flatMap(([a, b]) => [a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]]);
/** As quatro faces de uma caixa; `yaw` gira como Kit.at: +X vira (cos, −sen). */
const ring = (w: number, d: number, [x, z]: P = [0, 0], yaw = 0): [P, P][] => {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const p = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]): P => [x + ((i * w) / 2) * c + ((k * d) / 2) * s, z - ((i * w) / 2) * s + ((k * d) / 2) * c]);
  return p.map((a, i) => [a, p[(i + 1) % 4]]);
};
const ray = (...parts: number[][]) => new MeshRay(Float32Array.from(parts.flat()));

describe('caixote do tamanho do corpo', () => {
  it('a tampa larga não vira madeira: o lado vai até a face que para a bala, com a caixa em qualquer giro', () => {
    for (const yaw of [0, 0.5, -1.2]) {
      const at: [number, number, number] = [5, 1, -3];
      // Corpo de 2 x 1,8 m, 10 cm fora do meio da tampa de 2,4 m.
      const [mx, mz] = [0.1 * Math.cos(yaw), -0.1 * Math.sin(yaw)];
      const crate = ray(walls(1, 2.4, ...ring(2, 1.8, [5 + mx, -3 + mz], yaw)), walls(2.4, 2.5, ...ring(2.4, 2.4, [5, -3], yaw)));
      const b = tighten({ at, yaw, w: 2.4, h: 1.5, d: 2.4 }, crate, 1);
      expect(b.w).toBeCloseTo(2.04, 1);
      expect(b.d).toBeCloseTo(1.84, 1);
      expect(Math.hypot(b.at[0] - 5 - mx, b.at[2] + 3 - mz)).toBeLessThan(0.02);
      expect([b.at[1], b.h, b.yaw]).toEqual([1, 1.5, yaw]);
    }
  });

  it('o lado que a malha não tem fica como estava', () => {
    const [back, right, , left] = ring(2, 2);
    const b = tighten({ at: [0, 0, 0], yaw: 0, w: 2.4, h: 1.5, d: 2.4 }, ray(walls(0, 1.5, back, right, left)), 1);
    expect(b.w).toBeCloseTo(2.04, 1);
    expect(b.d).toBeCloseTo(1.2 + 1.02, 1);
    expect(b.at[2]).toBeCloseTo((1.2 - 1.02) / 2, 1);
  });

  it('a caixa vizinha, encostada torta, não estica este', () => {
    // A face dela vai de 0 a 37 cm da nossa; a caixa achada tinha crescido até o meio dela.
    const both = ray(walls(0, 1.5, ...ring(1.6, 1.6)), walls(0, 1.5, [[-0.8, -1.17], [0.8, -0.8]]));
    const b = tighten({ at: [0, 0, -0.125], yaw: 0, w: 1.6, h: 1.5, d: 1.85 }, both, 1);
    expect(b.d).toBeCloseTo(1.64, 1);
    expect(b.at[2]).toBeCloseTo(0, 1);
  });

  it('mede quanto de uma caixa já está dentro de outra', () => {
    const box = (x: number, y: number, yaw = 0, w = 2, d = 2) => ({ at: [x, y, 0] as [number, number, number], yaw, w, h: 1, d });
    expect(shared(box(0, 0), box(0, 0, 0, 2.2, 2.2), 1)).toBe(1);
    expect(shared(box(0, 0, Math.PI / 2, 2, 1.6), box(0, 0, 0, 1.6, 2), 1)).toBeGreaterThan(0.95);
    expect(shared(box(1, 0), box(0, 0), 1)).toBeCloseTo(0.4, 1);
    expect(shared(box(0, 1), box(0, 0), 1)).toBe(0);
  });
});
