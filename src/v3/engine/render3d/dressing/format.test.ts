import { describe, expect, it } from 'vitest';
import { seeded } from '../textures.ts';
import { DRESS_VERSION, packDress, unpackDress } from './format.ts';
import type { DressData } from './format.ts';

const sample = (): DressData => {
  const rand = seeded(4);
  const [vertices, triangles] = [900, 1400];
  const chunks = [0, 1].map((c) => ({ min: [c, 2, 3] as [number, number, number], span: 4.5, vertex: c * vertices, vertices, index: c * triangles * 3, indices: triangles * 3, far: 300 }));
  // Índices como o buildDress faz: vértice novo sempre é o próximo.
  const index: number[] = [];
  for (let c = 0; c < 2; c++) {
    let next = 0;
    for (let i = 0; i < triangles * 3; i++) index.push(next < vertices && (next === 0 || rand() < 0.4) ? next++ : Math.floor(rand() * next));
  }
  const n = vertices * 2;
  const wild = (from: number, to: number) => () => Math.floor(from + rand() * (to - from + 1));
  return {
    hash: 123, scale: 7.5, vista: true, chunks,
    position: Uint16Array.from({ length: n * 4 }, wild(0, 65535)), normal: Int8Array.from({ length: n * 4 }, wild(-128, 127)), uv: Int16Array.from({ length: n * 2 }, wild(-32768, 32767)),
    color: Uint8Array.from({ length: n * 4 }, wild(0, 255)), light: Uint8Array.from({ length: n * 4 }, wild(0, 255)), index: Uint32Array.from(index),
  };
};

describe('arquivo do cenário', () => {
  it('volta igual, inclusive nos limites de cada tipo', () => {
    const data = sample();
    data.position.set([0, 65535, 0, 65535, 65535, 0, 65535, 0]);
    data.normal.set([-128, 127, -127, 0, 127, -128, 127, 0]);
    data.uv.set([-32768, 32767, 32767, -32768]);
    const packed = packDress(data);
    expect(unpackDress(packed.buffer as ArrayBuffer)).toEqual(data);
  });

  it('recusa versão velha', () => {
    const packed = packDress(sample());
    const text = new TextDecoder().decode(packed.subarray(4, 40));
    packed.set(new TextEncoder().encode(text.replace(`"version":${DRESS_VERSION}`, '"version":1')), 4);
    expect(() => unpackDress(packed.buffer as ArrayBuffer)).toThrow(/versão 1/);
  });
});
