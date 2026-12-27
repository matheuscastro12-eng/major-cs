import { describe, expect, it } from 'vitest';
import { grade } from './grade.ts';

describe('régua da nota', () => {
  it('parado 0,35, perfeito 1, e nunca sai disso', () => {
    for (const bend of [1, 1.4, 2.9]) {
      expect([grade(0, bend), grade(1, bend), grade(-1, bend), grade(3, bend)]).toEqual([0.35, 1, 0.35, 1]);
      for (let x = 0.1; x <= 1; x += 0.1) expect(grade(x, bend)).toBeGreaterThan(grade(x - 0.1, bend));
    }
    expect(grade(0.5, 2)).toBeLessThan(grade(0.5, 1));
  });
});
