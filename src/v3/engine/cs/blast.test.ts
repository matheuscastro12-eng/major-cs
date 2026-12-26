// A C4 machuca quem está perto, e quem pode sai de perto antes.
import { describe, expect, it } from 'vitest';
import { blastDamage } from './blast.ts';
import type { Stage } from './state.ts';

const stage = (open: boolean) => ({ world: { clear: () => open } }) as unknown as Stage;
const bomb = { x: 0, y: 0, z: 0 };
const at = (x: number, armor: 'none' | 'helmet' = 'helmet') => ({ x, y: 0, z: 0, armor });

describe('dano da explosão', () => {
  it('no aberto mata quem está inteiro até uns 26 m, fere a 33 e não chega a 60', () => {
    expect(blastDamage(stage(true), bomb, at(2))).toBeGreaterThan(400);
    expect(blastDamage(stage(true), bomb, at(18))).toBeGreaterThan(200);
    expect(blastDamage(stage(true), bomb, at(26))).toBeGreaterThanOrEqual(100);
    const far = blastDamage(stage(true), bomb, at(33));
    expect(far).toBeGreaterThan(25);
    expect(far).toBeLessThan(60);
    expect(blastDamage(stage(true), bomb, at(60))).toBe(0);
  });

  it('a parede segura a maior parte, e o colete também conta', () => {
    expect(blastDamage(stage(false), bomb, at(18))).toBeLessThan(60);
    expect(blastDamage(stage(true), bomb, at(33, 'none'))).toBeGreaterThan(blastDamage(stage(true), bomb, at(33)));
  });

  it('nunca cresce com a distância', () => {
    const hurt = Array.from({ length: 80 }, (_, m) => blastDamage(stage(true), bomb, at(m)));
    hurt.slice(1).forEach((d, i) => expect(d).toBeLessThanOrEqual(hurt[i]));
  });
});
