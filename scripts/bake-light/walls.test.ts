// A parede que falta entre dois corredores (walls.ts): em maquetes de 1 unidade = 1 metro, e nos sete mapas como saem do forno.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { RayTree } from '../../src/v3/engine/cs/rays.ts';
import { EngineWorld } from '../../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../../src/v3/engine/cs/worldFormat.ts';
import type { MapId } from '../../src/v3/types.ts';
import { playedCells } from './eyes.ts';
import type { Eye } from './walls.ts';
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
const close = (tris: number[], played: Eye[], whole = false) =>
  closeWalls({ tris, feet: played.flatMap(({ x, y, z }) => [x, y, z]), played, eyes: played.map((p) => ({ ...p, y: p.y + 1.62 })), whole });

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
});

/** Quanto das linhas livres ainda pode passar por fora em cada mapa, em %. A Ancient tinha 20. Na Mirage é o piso perdido do bomb A. */
const LEAK: Partial<Record<MapId, number>> = { de_dust2: 0.3, de_mirage: 1, de_ancient: 0.3 };
const read = (name: string) => readFileSync(new URL(`../../public/maps3d/${name}`, import.meta.url));

describe('nos mapas, ninguém se vê por fora do mapa', () => {
  it.each(Object.entries(LEAK) as [MapId, number][])('%s', (id, most) => {
    const file = read(`${id}.bin`);
    const tris = trianglesOf(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    const w = new EngineWorld(unpackWorld(gunzipSync(read(`${id}_engine.bin`))), tris);
    const played = playedCells(w.data);
    const all = [...played.keys()].filter((c) => played[c]);
    const feet = new Float32Array(all.length * 3);
    all.forEach((c, n) => feet.set([w.cellX(c), w.cellY(c), w.cellZ(c)], n * 3));
    const columns = new Columns(tris.map((v) => v / w.metre), feet);
    // Mil casas espalhadas por igual, todas contra todas, com os mesmos raios que a engine usa para ver e atirar.
    const pick = Array.from({ length: 1000 }, (_, n) => all[Math.floor(((n + 0.5) * all.length) / 1000)]);
    const eyes = pick.map((c) => ({ x: w.cellX(c), y: w.cellY(c) + (w.isLow(c) ? 1.17 : 1.62), z: w.cellZ(c) }));
    const { lines, clear } = falseLines(columns, (...r) => w.clear(...r), eyes);
    expect(clear).toBeGreaterThan(5000);
    expect((100 * lines.length) / clear).toBeLessThan(most);
  }, 60000);
});
