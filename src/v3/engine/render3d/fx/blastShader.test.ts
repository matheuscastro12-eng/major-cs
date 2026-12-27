// A explosão sai da idade dela e da altura do piso.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BLAST, blastFrame } from './blastShader.ts';
import type { BlastParts } from './blastShader.ts';

describe('explosão', () => {
  const parts = (): BlastParts => ({ shape: new THREE.Vector4(), more: new THREE.Vector4(), plume: new THREE.Vector4(), crown: new THREE.Vector4(), reach: 0, shade: 0 });

  it('no ar não levanta terra, e a HE acaba no prazo dela', () => {
    const p = parts();
    blastFrame('he', 0.5, 0.1, p);
    expect(p.more.z).toBeLessThan(1);
    blastFrame('he', 0.5, 8, p);
    expect([p.more.z, p.crown.z]).toEqual([1, 1]);
    blastFrame('he', BLAST.he.seconds, 0.1, p);
    expect([p.shape.z, p.more.z, p.crown.z]).toEqual([1, 1, 1]);
  });
});
