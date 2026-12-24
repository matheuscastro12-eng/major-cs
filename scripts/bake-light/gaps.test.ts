// As regras que fecham buraco nos mapas, em maquetes pequenas de 1 unidade = 1 metro. O resultado nos sete mapas está em maps.test.ts.
import { describe, expect, it } from 'vitest';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import type { GroundGrid } from '../../src/v3/engine/render3d/dressing/format.ts';
import { playedCells } from './eyes.ts';
import { drawnRay, findCracks, findFlaps, findHoles, findRims, looseScraps, quilt } from './gaps.ts';
import { sinkGround } from './ground.ts';

type P = [number, number, number];
const quad = (a: P, b: P, c: P, d: P) => [...a, ...b, ...c, ...a, ...c, ...d];
/** Chapa de piso virada para cima. */
const floor = (x0: number, z0: number, x1: number, z1: number, y: number) => quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);
/** Parede no plano z, virada para +z. */
const wall = (x0: number, x1: number, y0: number, y1: number, z = 0) => quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
/** Parede no plano x. */
const across = (z0: number, z1: number, y0: number, y1: number, x: number) => quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]);
const mesh = (...parts: number[][]) => {
  const pos = Float32Array.from(parts.flat());
  const n = pos.length / 9;
  return { pos, open: new Uint8Array(n * 2).fill(1), seen: new Uint8Array(n * 2).fill(1), hidden: new Uint8Array(n), metre: 1 };
};
const CELL = 0.2;
/** Casas andáveis de um retângulo, no nível y. */
const cells = (x0: number, z0: number, x1: number, z1: number, y: number): number[] => {
  const out: number[] = [];
  for (let i = Math.round(x0 / CELL); i <= Math.round(x1 / CELL); i++) for (let k = Math.round(z0 / CELL); k <= Math.round(z1 / CELL); k++) out.push(i * CELL, y, k * CELL);
  return out;
};

describe('fresta entre paredes', () => {
  const find = (...parts: number[][]) => {
    const m = mesh(...parts);
    return findCracks(m, drawnRay(m));
  };
  const tall = (list: ReturnType<typeof find>) => list.reduce((s, { strip }) => s + strip[strip.length - 1][0][1] - strip[0][0][1], 0);

  it('fecha de cima a baixo o vão de 10 cm entre dois pedaços da mesma parede', () => {
    const list = find(wall(0, 2, 0, 3), wall(2.1, 4, 0, 3));
    expect(tall(list)).toBeGreaterThan(2.9);
    for (const { strip } of list) for (const [near, far] of strip) {
      expect([near[0], far[0]].sort()).toEqual([expect.closeTo(1.97, 1), expect.closeTo(2.13, 1)]);
      expect(near[2]).toBeCloseTo(0, 1);
    }
  });

  it('fecha a quina que não encosta e a parede que corre mais ao fundo', () => {
    expect(tall(find(wall(0, 2, 0, 3), across(-2, 2, 0, 3, 2.15)))).toBeGreaterThan(2.9);
    expect(tall(find(wall(0, 2, 0, 3), wall(2.1, 4, 0, 3, -0.3)))).toBeGreaterThan(2.9);
  });

  it('deixa em paz porta, junta sem vão, sulco com fundo e grade', () => {
    expect(find(wall(0, 2, 0, 3), wall(2.9, 4, 0, 3))).toEqual([]);
    // A junta em T: um pedaço inteiro encostado em dois menores.
    expect(find(wall(0, 2, 0, 3), wall(2, 4, 0, 1.4), wall(2, 4, 1.4, 3))).toEqual([]);
    expect(find(wall(0, 2, 0, 3), wall(2.1, 4, 0, 3), wall(0, 4, 0, 3, -0.4))).toEqual([]);
    expect(find(...[0, 0.3, 0.6, 0.9].map((x) => wall(x, x + 0.1, 0, 3)))).toEqual([]);
  });
});

describe('apara e lasca', () => {
  const walk = cells(0, 0, 4, 4, 0);

  it('tira a apara com o piso inteiro embaixo e guarda o pedaço de chão que só tem o andar de baixo sob ele', () => {
    const scrap = floor(1, 1, 1.3, 1.3, 0.05);
    const kept = mesh(floor(0, 0, 4, 4, 0), scrap);
    expect(findFlaps({ ...kept, walk }, CELL)).toEqual([2, 3]);
    // Piso com um rasgo de 60 cm, tapado por esse triângulo; meio metro abaixo há outro piso.
    const patch = mesh(floor(0, 0, 4, 1, 0), floor(0, 1.6, 4, 4, 0), floor(1, 1, 1.6, 1.6, 0.05), floor(0, 0, 4, 4, -0.5));
    expect(findFlaps({ ...patch, walk }, CELL)).toEqual([]);
  });

  it('a lasca que é o único chão ali fica, e o remendo da malha também', () => {
    const m = mesh(floor(0, 0, 4, 1, 0), floor(0, 1.5, 4, 4, 0), floor(1, 1, 1.5, 1.5, 0), floor(1, 3, 1.4, 3.4, 0.03));
    // 4 e 5 tapam o rasgo; 6 e 7 estão soltas em cima do piso.
    expect(looseScraps({ ...m, walk }, [4, 5, 6, 7], CELL, Infinity)).toEqual([6, 7]);
    expect(looseScraps({ ...m, walk }, [4, 5, 6, 7], CELL, 6)).toEqual([]);
  });
});

describe('rasgo no piso', () => {
  // Plataforma a 0,75 m da rua, com uma quina mordida: ali se via a laje de baixo do mapa.
  const parts = [floor(0, 0, 4, 1, 0.75), floor(0, 2, 4, 4, 0.75), floor(0, 1, 3.4, 2, 0.75), floor(4, 0, 8, 4, 0), floor(0, 0, 4, 4, -0.6)];
  const street = cells(4, 0, 8, 4, 0);
  const top = [...cells(0, 0, 3.8, 0.8, 0.75), ...cells(0, 1, 3.2, 1.8, 0.75), ...cells(0, 2, 3.8, 4, 0.75)];
  const pocket = cells(3.4, 1, 3.8, 1.8, -0.6);
  const walk = [...street, ...top, ...pocket];
  const played = walk.filter((_, i) => i % 3 === 0).map((_, c) => (c < (street.length + top.length) / 3 ? 1 : 0));
  const m = mesh(...parts);
  const { holes, bare } = findHoles({ metre: 1, walk, played }, drawnRay(m), CELL);

  it('o bolsão de baixo não esconde a mordida, que é tapada no nível da rua', () => {
    const inside = holes.filter((h) => h.x > 3.5 && h.x < 3.9 && h.z > 1.1 && h.z < 1.9);
    expect(inside.length).toBeGreaterThanOrEqual(4);
    for (const h of inside) expect(h.y).toBeCloseTo(0, 5);
  });

  it('a beirada da plataforma não conta como buraco', () => {
    expect(bare.filter((h) => h.x > 3 && h.y > 0.5 && (Math.abs(h.z - 0.5) < 0.3 || Math.abs(h.z - 3) < 0.7))).toEqual([]);
  });

  it('a frente da plataforma ganha pedra até a rua', () => {
    const lids = holes.flatMap((h) => floor(h.x - CELL, h.z - CELL, h.x + CELL, h.z + CELL, h.y - 0.014));
    const rims = findRims({ ...m, walk, played }, drawnRay(m, lids)).filter((r) => r.a[1] > 0.7 && r.bare > 0.9);
    const front = rims.filter((r) => Math.abs(r.a[0] - 4) < 0.01 && r.n[0] > 0.9);
    expect(front.reduce((s, r) => s + r.long, 0)).toBeGreaterThan(2.8);
    for (const r of rims) expect(Math.max(...r.drop)).toBeLessThan(0.8);
  });
});

describe('chão em que se joga', () => {
  // Três faixas de 3x3 m: a rua, a plataforma a um pulo dela e o bolsão agachado embaixo de tudo.
  const gx = 64;
  const [col, height, flags]: [number[], number[], number[]] = [[], [], []];
  const put = (x0: number, y: number, crouch = 0) => { const from = col.length; for (let i = 0; i < 15; i++) for (let k = 0; k < 15; k++) { col.push(x0 + i + k * gx); height.push(y); flags.push(crouch); } return from; };
  const [street, platform, pocket] = [put(0, 400), put(15, 550), put(0, 200, 1)];
  const data = { anchors: Uint32Array.of(street), col: Uint32Array.from(col), gx, height: Uint16Array.from(height), flags: Uint8Array.from(flags), cell: 0.2, metre: 1 };

  it('entra a plataforma que se alcança com um pulo, e fica de fora o bolsão', () => {
    const played = playedCells({ ...data, links: Uint32Array.of(platform, street + 14 * 15, 75, street, pocket, 100) });
    expect([played[street], played[platform], played[pocket]]).toEqual([1, 1, 0]);
    expect(playedCells({ ...data, links: Uint32Array.of(platform, street + 14 * 15, 190) })[platform]).toBe(0);
  });
});

it('casas do mesmo nível viram placas sem perder área', () => {
  const list = [0, 1, 2, 3, 4, 5, 6].flatMap((i) => [0, 1, 2].map((k) => ({ x: i * CELL, y: 1, z: k * CELL })));
  const plates = quilt([...list, { x: 0, y: 2, z: 0 }], CELL, 6);
  expect(plates.length).toBe(3);
  expect(plates.reduce((s, [a, b, c, d]) => s + (c - a) * (d - b), 0)).toBeCloseTo(22 * CELL * CELL, 6);
});

it('o terreno desce para baixo do corredor e continua onde estava fora dele', () => {
  const grid: GroundGrid = { min: [0, 0], cell: 1, size: [12, 12], y: new Array<number>(144).fill(2), covered: '0'.repeat(144) };
  const heightAt = (x: number, z: number) => {
    const [i, k] = [Math.min(10, Math.floor(x)), Math.min(10, Math.floor(z))];
    const [a, b] = [x - i, z - k];
    const y = (p: number, q: number) => grid.y[p + 12 * q];
    return (y(i, k) * (1 - a) + y(i + 1, k) * a) * (1 - b) + (y(i, k + 1) * (1 - a) + y(i + 1, k + 1) * a) * b;
  };
  const soil = Float32Array.from(Array.from({ length: 11 }, (_, i) => Array.from({ length: 11 }, (_, k) => floor(i, k, i + 1, k + 1, 2))).flat(2));
  const walk = cells(5, 2, 6, 9, 1);
  const played = new Uint8Array(walk.length / 3).fill(1);
  const ray = new MeshRay(floor(4.8, 1.8, 6.2, 9.2, 1));
  expect(sinkGround(grid, { walk, played, metre: 1, ray, soils: [soil], heightAt })).toBeGreaterThan(8);
  for (let c = 0; c < walk.length; c += 3) expect(heightAt(walk[c], walk[c + 2])).toBeLessThan(1);
  expect(heightAt(0.5, 0.5)).toBe(2);
  expect(heightAt(10.5, 5)).toBe(2);
});
