import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { skipDarkLights } from './darkLights.ts';

describe('luz apagada', () => {
  it('toda luz do three passa pelo teste, uma vez só', () => {
    const calls = THREE.ShaderChunk.lights_fragment_begin.split('RE_Direct( directLight,').length - 1;
    skipDarkLights();
    skipDarkLights();
    const text = THREE.ShaderChunk.lights_fragment_begin;
    expect(calls).toBeGreaterThan(0);
    expect(text.split('if ( directLight.color != vec3( 0.0 ) ) RE_Direct( directLight,').length - 1).toBe(calls);
    expect(text.split('RE_Direct( directLight,').length - 1).toBe(calls);
  });
});
