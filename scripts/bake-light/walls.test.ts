// A parede que falta entre dois corredores (walls.ts): em maquetes de 1 unidade = 1 metro, e nos sete mapas como saem do forno.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { RayTree } from '../../src/v3/engine/cs/rays.ts';
import { EngineWorld } from '../../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../../src/v3/engine/cs/worldFormat.ts';
import type { MapId } from '../../src/v3/types.ts';
import { playedCells } from './eyes.ts';
import { PLACED } from './placedWalls.ts';
import type { Eye, Wall } from './walls.ts';
import { closeWalls, Columns, falseLines } from './walls.ts';

type P = [number, number, number];
const quad = (a: P, b: P, c: P, d: P) => [...a, ...b, ...c, ...a, ...c, ...d];
const floor = (x0: number, z0: number, x1: number, z1: number, y = 0) => quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);
/** Casas de meio em meio metro, longe da beirada como as da engine. */
const cells = (x0: number, z0: number, x1: number, z1: number, y = 0): Eye[] => {
  const out: Eye[] = [];
  for (let x = x0 + 0.5; x < x1; x += 0.5) for (let z = z0 + 0.5; z < z1; z += 0.5) out.push({ x, y, z });
  return out;
};
const close = (tris: number[], played: Eye[], whole = false, placed?: Wall[]) =>
  closeWalls({ tris, feet: played.flatMap(({ x, y, z }) => [x, y, z]), played, eyes: played.map((p) => ({ ...p, y: p.y + 1.62 })), whole, placed });

describe('parede que falta', () => {
  it('duas salas com o nada no meio deixam de se ver, e cada uma continua se vendo inteira', () => {
    const tris = [...floor(0, 0, 8, 8), ...floor(20, 0, 28, 8)];
    const [west, east] = [cells(0, 0, 8, 8), cells(20, 0, 28, 8)];
    const made = close(tris, [...west, ...east]);
    expect(made.before).toBe(west.length * east.length);
    expect(made.after).toBe(0);
    const ray = new RayTree(made.tris.flatMap((t) => t.tris));
    for (const room of [west, east]) for (const p of room) for (const q of [room[0], room[room.length - 1]]) {
      expect(ray.clear(p.x, 1.62, p.z, q.x, 1.62, q.z)).toBe(true);
    }
    // A parede fica fora do piso: quem encosta na beirada não esbarra nela.
    for (const { points } of made.walls) for (const [x, z] of points) {
      const off = Math.min(...[0, 20].map((x0) => Math.hypot(Math.max(x0 - x, 0, x - x0 - 8), Math.max(-z, 0, z - 8))));
      expect(off).toBeGreaterThan(0.7);
    }
  });

  it('soleira grossa entre duas salas continua aberta', () => {
    const made = close([...floor(0, 0, 8, 8), ...floor(9.8, 0, 18, 8)], [...cells(0, 0, 8, 8), ...cells(9.8, 0, 18, 8)]);
    expect(made.tris).toHaveLength(0);
  });

  it('embaixo de um patamar a parede para nele, e de cima dele ainda se vê o pátio', () => {
    const [yard, deck] = [cells(0, 0, 10, 10), cells(10, 0, 20, 10, 3)];
    const beyond = cells(20, 0, 30, 10);
    const made = close([...floor(0, 0, 10, 10), ...floor(10, 0, 20, 10, 3), ...floor(20, 0, 30, 10)], [...yard, ...deck, ...beyond]);
    expect(made.before).toBeGreaterThan(0);
    expect(made.after).toBe(0);
    const ray = new RayTree(made.tris.flatMap((t) => t.tris));
    expect(Math.max(...made.tris.flatMap((t) => [t.tris[1], t.tris[4], t.tris[7]]))).toBeLessThan(3.1);
    for (const p of deck) for (const q of [yard[0], beyond[beyond.length - 1]]) expect(ray.clear(p.x, 4.62, p.z, q.x, 1.62, q.z)).toBe(true);
  });

  it('a beira que só mostra o horizonte fica aberta, a não ser no mapa cercado', () => {
    const [tris, played] = [floor(0, 0, 10, 10), cells(0, 0, 10, 10)];
    expect(close(tris, played).tris).toHaveLength(0);
    const made = close(tris, played, true);
    expect(made.open[0]).toBeGreaterThan(1000);
    expect(made.open[1]).toBe(0);
  });

  it('a parede posta à mão fica onde foi desenhada, e nenhuma outra aparece', () => {
    const [west, east] = [cells(0, 0, 8, 8), cells(20, 0, 28, 8)];
    const drawn: Wall = { points: [[9, 8], [9, 0]], low: 0, high: [3], closed: false };
    const made = close([...floor(0, 0, 8, 8), ...floor(20, 0, 28, 8)], [...west, ...east], false, [drawn]);
    expect(made.walls).toEqual([drawn]);
    expect(made.before).toBe(west.length * east.length);
    expect(made.after).toBe(0);
    const xs = made.tris.flatMap((t) => [t.tris[0], t.tris[3], t.tris[6]]);
    expect(Math.min(...xs)).toBeGreaterThan(8.5);
    expect(Math.max(...xs)).toBeLessThan(9.5);
  });
});

const read = (name: string) => readFileSync(new URL(`../../public/maps3d/${name}`, import.meta.url));

function shipped(id: MapId) {
  const file = read(`${id}.bin`);
  const tris = trianglesOf(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  return { tris, w: new EngineWorld(unpackWorld(gunzipSync(read(`${id}_engine.bin`))), tris) };
}

/**
 * Das linhas livres entre mil casas espalhadas por igual, quantas saem do mapa, em %: com os mesmos raios que a engine usa para ver
 * e atirar. Com `between`, só as casas e as linhas entre esses pares de lugares.
 */
function leak(id: MapId, between?: string[]): number {
  const { tris, w } = shipped(id);
  const played = playedCells(w.data);
  const all = [...played.keys()].filter((c) => played[c]);
  const feet = new Float32Array(all.length * 3);
  all.forEach((c, n) => feet.set([w.cellX(c), w.cellY(c), w.cellZ(c)], n * 3));
  const columns = new Columns(tris.map((v) => v / w.metre), feet);
  const places = new Set(between?.flatMap((pair) => pair.split('|')));
  const from = between ? all.filter((c) => places.has(w.landmarkOf(c))) : all;
  const pick = Array.from({ length: 1000 }, (_, n) => from[Math.floor(((n + 0.5) * from.length) / 1000)]);
  const eyes = pick.map((c) => ({ x: w.cellX(c), y: w.cellY(c) + (w.isLow(c) ? 1.17 : 1.62), z: w.cellZ(c) }));
  const names = pick.map((c) => w.landmarkOf(c));
  const pairs = new Set(between);
  const { lines, clear } = falseLines(columns, (...r) => w.clear(...r), eyes, between && ((a, b) => pairs.has([names[a], names[b]].sort().join('|'))));
  expect(clear).toBeGreaterThan(between ? 200 : 5000);
  return (100 * lines.length) / clear;
}

/** Quanto das linhas livres ainda pode passar por fora em cada mapa, em %. A Ancient tinha 20. Na Mirage é o piso perdido do bomb A. */
const LEAK: Partial<Record<MapId, number>> = { de_dust2: 0.3, de_mirage: 1, de_ancient: 0.3 };

/**
 * O mesmo só entre os lugares das mortes, em %. Antes das paredes postas à mão eram 92 na Train, 65 na Anubis e 69 na Inferno. Na
 * Anubis fica aberta a faixa de 1,25 m na frente da parede do Palace: por ela passa um tiro de verdade das demos.
 */
const BETWEEN: Partial<Record<MapId, number>> = { de_anubis: 2.5 };

describe('nos mapas, ninguém se vê por fora do mapa', () => {
  it.each(Object.entries(LEAK) as [MapId, number][])('%s', (id, most) => expect(leak(id)).toBeLessThan(most), 60000);

  it.each(Object.entries(PLACED).map(([id, { between }]) => [id as MapId, between] as const))('%s, entre os lugares das mortes', (id, between) => {
    expect(leak(id, between)).toBeLessThan(BETWEEN[id] ?? 1);
  }, 60000);
});

it('Mirage: a pilha do meio do bomb A para a bala nos dois andares', () => {
  const { w } = shipped('de_mirage');
  const [x, z] = [0.767, 31.67];
  const open = [3.8, 5.2].flatMap((y) => Array.from({ length: 16 }, (_, q) => {
    const [dx, dz] = [Math.cos((q * Math.PI) / 8) * 2.2, Math.sin((q * Math.PI) / 8) * 2.2];
    return w.clear(x + dx, y, z + dz, x - dx, y, z - dz);
  }));
  // Só com as tampas e os estrados, 28 destas 32 linhas passavam por dentro dela.
  expect(open.filter(Boolean)).toEqual([]);
});
