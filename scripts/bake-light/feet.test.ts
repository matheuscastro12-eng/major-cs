// O que ficou no ar (feet.ts): em maquetes de 1 unidade = 1 metro.
import { describe, expect, it } from 'vitest';
import { RayTree } from '../../src/v3/engine/cs/rays.ts';
import { feetOf, trimRoofs } from './feet.ts';
import type { Roof } from './feet.ts';
import { Columns } from './walls.ts';
import type { Eye } from './walls.ts';

type P = [number, number, number];
const quad = (a: P, b: P, c: P, d: P) => [...a, ...b, ...c, ...a, ...c, ...d];
const floor = (x0: number, z0: number, x1: number, z1: number, y = 0) => quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);
/** Parede de frente para o pátio, de pé em `z`, ou tombada `lean` metros para trás a cada metro que desce. */
const wall = (x0: number, x1: number, y0: number, y1: number, z: number, lean = 0) => quad([x0, y0, z - lean * (y1 - y0)], [x1, y0, z - lean * (y1 - y0)], [x1, y1, z], [x0, y1, z]);
const cells = (x0: number, z0: number, x1: number, z1: number, y = 0): Eye[] => {
  const out: Eye[] = [];
  for (let x = x0 + 0.5; x < x1; x += 0.5) for (let z = z0 + 0.5; z < z1; z += 0.5) out.push({ x, y, z });
  return out;
};
const hang = (tris: number[], played: Eye[]) => feetOf({
  tris, columns: new Columns(tris, played.flatMap(({ x, y, z }) => [x, y, z])), cells: played, played, eyes: played.map((p) => ({ ...p, y: p.y + 1.62 })),
});
const areaOf = (tris: number[]) => {
  let sum = 0;
  for (let t = 0; t < tris.length; t += 9) {
    const [u, v] = [3, 6].map((o) => [0, 1, 2].map((k) => tris[t + o + k] - tris[t + k]));
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return sum;
};
const yard = [floor(0, 0, 8, 8), cells(0, 0, 8, 8)] as const;

describe('pé de parede', () => {
  it('a parede que acaba a um metro do chão desce até ele no mesmo plano', () => {
    const tris = [...yard[0], ...wall(0, 8, 1, 4, -0.4)];
    const feet = hang(tris, yard[1]);
    const made = feet.flatMap((f) => f.tris);
    // 8 m de largura, do vão de 1 m até 35 cm dentro do chão.
    expect(areaOf(made)).toBeCloseTo(8 * 1.35, 1);
    for (let i = 2; i < made.length; i += 3) expect(made[i]).toBeCloseTo(-0.4, 5);
    // A face continua virada para o mesmo lado da parede de onde desce.
    for (const { tris: t, from } of feet) {
      const facing = (p: ArrayLike<number>, o: number) => Math.sign((p[o + 3] - p[o]) * (p[o + 7] - p[o + 1]) - (p[o + 4] - p[o + 1]) * (p[o + 6] - p[o]));
      expect(facing(t, 0)).toBe(facing(tris, from * 9));
    }
    const ray = new RayTree(made);
    expect(ray.clear(4, 1.6, 4, 4, 0.2, -2)).toBe(false);
  });

  it('parede tombada desce tombada', () => {
    const made = hang([...yard[0], ...wall(0, 8, 1, 4, -0.4, 0.3)], yard[1]).flatMap((f) => f.tris);
    expect(made.length).toBeGreaterThan(0);
    for (let i = 0; i < made.length; i += 3) expect(made[i + 2]).toBeCloseTo(-0.4 - 0.3 * (4 - made[i + 1]), 4);
  });

  it('parede grossa ganha um pé só, na face que se vê', () => {
    const block = [...wall(0, 8, 1, 4, -0.4), ...wall(0, 8, 1, 4, -0.8), ...floor(0, -0.8, 8, -0.4, 1)];
    const made = hang([...yard[0], ...block], yard[1]).flatMap((f) => f.tris);
    for (let i = 2; i < made.length; i += 3) expect(made[i]).toBeCloseTo(-0.4, 5);
  });

  it('passagem, janela baixa e viga ficam como estão', () => {
    // Chão dos dois lados.
    expect(hang([...floor(0, -8, 8, 8), ...wall(0, 8, 1, 4, 0)], cells(0, -8, 8, 8))).toHaveLength(0);
    // Atrás, chão desenhado em que não se pisa e outra sala dois metros abaixo: por ali se atira.
    const deck = [...floor(0, -3, 8, 8), ...floor(0, -12, 8, -3, -2), ...wall(0, 8, 1, 4, 0)];
    expect(hang(deck, [...cells(0, 0, 8, 8), ...cells(0, -12, 8, -3, -2)])).toHaveLength(0);
    // Só de um lado se joga: ali falta o pé.
    expect(hang(deck, cells(0, 0, 8, 8)).length).toBeGreaterThan(0);
    expect(hang([...yard[0], ...wall(0, 8, 1, 1.5, -0.4)], yard[1])).toHaveLength(0);
    expect(hang([...yard[0], ...wall(0, 8, 2.2, 5, -0.4)], yard[1])).toHaveLength(0);
  });
});

describe('miolo de prédio', () => {
  // Um pátio que acaba em z = 0, e a parede do prédio dois metros depois.
  const tris = [...yard[0], ...wall(0, 8, 0, 12, -2)];
  const trim = (roofs: Roof[]) => trimRoofs({ roofs, deep: 5, tris, played: yard[1] });

  it('o bloco que passa da parede para o lado do pátio recua para trás dela', () => {
    const cut = trim([[1, -9, 7, -0.3, 15]]);
    expect(cut.length).toBeGreaterThan(0);
    for (const [, , , z1, top] of cut) { expect(z1).toBeLessThanOrEqual(-2); expect(top).toBe(15); }
    expect(cut.reduce((sum, [x0, z0, x1, z1]) => sum + (x1 - x0) * (z1 - z0), 0)).toBeGreaterThan(6 * 6.2);
    expect(trim(cut)).toEqual(cut);
  });

  it('o que já estava atrás da parede não muda, nem o de fundo abaixo da cabeça', () => {
    const [behind, low]: Roof[] = [[1, -9, 7, -2.5, 15], [1, -1.5, 7, -0.5, 6]];
    const cut = trim([behind, low]);
    expect(cut[0]).toBe(behind);
    expect(cut[1]).toBe(low);
  });
});
