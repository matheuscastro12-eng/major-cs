import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../data/maps.ts';
import { MINI, packMini, unpackMini } from './miniFormat.ts';

describe('maquete do veto', () => {
  it('volta igual depois de compactada, com saltos grandes e negativos', () => {
    const mesh = {
      at: Int16Array.from([-2000, 0, 2000, 2000, -2000, 0, 1, -1, 7, -32768 / 2, 32767 / 2, 0]),
      tone: Uint8Array.from([0, 255, 3, 0, 9, 8, 7, 255, 1, 2, 3, 0, 255, 255, 255, 255]),
      lump: Uint8Array.from([0, 254, 3, 9]),
      index: Uint32Array.from([0, 1, 2, 3, 0, 2]),
    };
    expect(unpackMini(packMini(mesh))).toEqual(mesh);
  });

  it.each(MAP_IDS)('%s cabe no círculo da mesa, sem índice solto', (id) => {
    const { at, tone, lump, index } = unpackMini(gunzipSync(readFileSync(`public/maps3d/${id}_mini.bin`)));
    expect(tone.length).toBe(lump.length * 4);
    expect(index.length % 3).toBe(0);
    expect(index.reduce((a, b) => Math.max(a, b), 0)).toBe(lump.length - 1);
    let far = 0;
    for (let i = 0; i < at.length; i += 3) far = Math.max(far, Math.hypot(at[i], at[i + 2]));
    expect(far / MINI.grid).toBeGreaterThan(0.8);
    expect(far / MINI.grid).toBeLessThan(1.1);
  });
});
