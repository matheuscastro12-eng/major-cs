// O fogo anda pelo piso de verdade.
import { describe, expect, it } from 'vitest';
import { steps } from './steps.testkit.ts';

describe('chão que o fogo alcança', () => {
  const { patch } = steps();

  it('desce o degrau e para na parede', () => {
    expect(patch.wayAt(0, 1.8)).toBeLessThan(3);
    expect(patch.heightAt(0, 1.8)).toBeCloseTo(-0.4);
    expect(patch.wayAt(2.2, 0)).toBe(Infinity);
  });

  it('não passa do alcance, contado pelo caminho andado', () => {
    expect(patch.wayAt(0, -3)).toBeLessThanOrEqual(3.4);
    expect(patch.wayAt(0, -3.5)).toBe(Infinity);
    expect(patch.wayAt(-2.6, 2.6)).toBe(Infinity);
  });
});
