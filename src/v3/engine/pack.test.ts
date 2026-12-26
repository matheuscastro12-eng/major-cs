import { describe, expect, it } from 'vitest';
import { makeRng } from '../../engine/rng.ts';
import * as F from './career/fmCareer.ts';
import { isPacked, pack, unpack } from './pack.ts';

describe('save parado, compactado', () => {
  it('ida e volta em 400 textos sorteados, com repetição, acento, japonês e emoji', () => {
    const rng = makeRng(11), bits = ['a', '{"id":', 'ção', '選手', '🏆', '\n', '0', '"', 'xxxxxxxxxxxxxxxxxxxx', '\u0000'];
    for (let n = 0; n < 400; n++) {
      const text = Array.from({ length: Math.floor(rng() * 300) }, () => bits[Math.floor(rng() * (1 + rng() * bits.length))]).join('');
      const small = pack(text);
      expect(unpack(small)).toBe(text);
      // Nenhum par substituto nem controle: cabe em qualquer armazenamento.
      expect([...small].every((c) => c.length === 1 && c.charCodeAt(0) >= 32 && !(c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff))).toBe(true);
    }
  });
  it('blocos longos: sem repetição nenhuma e com uma repetição só', () => {
    const rng = makeRng(3), noise = Array.from({ length: 200_000 }, () => String.fromCharCode(33 + Math.floor(rng() * 90))).join('');
    for (const text of [noise, 'z'.repeat(500_000), noise.slice(0, 70_000) + noise.slice(0, 70_000)]) expect(unpack(pack(text)) === text).toBe(true);
  });
  it('uma carreira ocupa menos de um quinto', () => {
    const text = JSON.stringify(F.createFmCareer('furia', { seed: 'x' })), small = pack(text);
    expect(unpack(small) === text).toBe(true);
    expect(small.length).toBeLessThan(text.length / 5);
  });
  it('texto comum volta igual, e compactado estragado não derruba nada', () => {
    const small = pack('{"a":1,"b":"repetido repetido repetido"}');
    expect(isPacked(small)).toBe(true);
    for (const bad of ['{"a":1}', '', 'LZ1:', 'LZ1:9.9:', small.slice(0, -2), small + 'x']) expect(unpack(bad)).toBe(bad);
  });
});
