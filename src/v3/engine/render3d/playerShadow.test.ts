import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTOR_SHADOW_RANGE_M, actorShadowFocus, actorShadowFrame, reuseFrameNumber } from './playerShadow.ts';

const SUN = new THREE.Vector3(0.6, 0.82, -0.4).normalize();
const METRE = 40;
const TEXELS = 1024;
const uvw = (frame: ReturnType<typeof actorShadowFrame>, p: THREE.Vector3) => p.clone().applyMatrix4(frame.matrix);

describe('sombra dos jogadores', () => {
  it('o foco cai no meio do alvo', () => {
    const focus = new THREE.Vector3(123.4, 5.6, -78.9);
    const at = uvw(actorShadowFrame(SUN, focus, METRE, TEXELS), focus);
    const texel = 1 / TEXELS;
    expect(Math.abs(at.x - 0.5)).toBeLessThanOrEqual(texel);
    expect(Math.abs(at.y - 0.5)).toBeLessThanOrEqual(texel);
    expect(at.z).toBeGreaterThan(0);
    expect(at.z).toBeLessThan(1);
  });

  it('mover o foco menos de um texel não muda a matriz', () => {
    const texel = (ACTOR_SHADOW_RANGE_M * METRE) / TEXELS;
    const focus = new THREE.Vector3(0, 0, 0);
    const a = actorShadowFrame(SUN, focus, METRE, TEXELS).matrix.elements;
    const b = actorShadowFrame(SUN, focus.clone().add(new THREE.Vector3(0.2, 0, 0.2).multiplyScalar(texel)), METRE, TEXELS).matrix.elements;
    // Só a profundidade pode andar (o centro desliza ao longo do sol, o que não muda u e v).
    [0, 1, 4, 5, 8, 9, 12, 13].forEach((i) => expect(b[i]).toBeCloseTo(a[i], 9));
  });

  it('ponto fora do alcance sai de [0, 1]', () => {
    const focus = new THREE.Vector3(10, 0, 10);
    const frame = actorShadowFrame(SUN, focus, METRE, TEXELS);
    const far = uvw(frame, focus.clone().add(new THREE.Vector3(ACTOR_SHADOW_RANGE_M * METRE, 0, 0)));
    expect(far.x < 0 || far.x > 1 || far.y < 0 || far.y > 1).toBe(true);
  });

  it('ponto a altura h projeta no chão a h vezes horizontal/vertical do sol, do lado oposto ao sol', () => {
    const frame = actorShadowFrame(SUN, new THREE.Vector3(), METRE, TEXELS);
    const h = 1.8 * METRE;
    const head = uvw(frame, new THREE.Vector3(0, h, 0));
    const horizontal = Math.hypot(SUN.x, SUN.z);
    const away = new THREE.Vector3(-SUN.x, 0, -SUN.z).normalize().multiplyScalar((h * horizontal) / SUN.y);
    const ground = uvw(frame, away);
    expect(ground.x).toBeCloseTo(head.x, 6);
    expect(ground.y).toBeCloseTo(head.y, 6);
    // A cabeça fica na frente (mais perto do sol) do chão onde cai a sombra.
    expect(head.z).toBeLessThan(ground.z);
    // Do lado do sol, o mesmo deslocamento não bate.
    const wrong = uvw(frame, away.clone().negate());
    expect(Math.hypot(wrong.x - head.x, wrong.y - head.y)).toBeGreaterThan(0.01);
  });

  it('o foco fica no chão à frente da câmera, entre 2 e 14 m', () => {
    const at = actorShadowFocus(new THREE.Vector3(0, 10 * METRE, 0), new THREE.Vector3(0, -1, 1).normalize(), 0, METRE);
    expect(at.y).toBe(0);
    expect(at.z / METRE).toBeCloseTo(10, 6);
    const flat = actorShadowFocus(new THREE.Vector3(0, 1.7 * METRE, 0), new THREE.Vector3(1, 0, 0), 0, METRE);
    expect(flat.x / METRE).toBeCloseTo(9, 6);
    const down = actorShadowFocus(new THREE.Vector3(0, 1.7 * METRE, 0), new THREE.Vector3(0.01, -1, 0).normalize(), 0, METRE);
    expect(down.x / METRE).toBeCloseTo(2, 6);
  });

  it('o passo roda logo depois do desenho principal (reuseFrameNumber depende disso)', () => {
    const src = readFileSync(new URL('./matchScene.ts', import.meta.url), 'utf8');
    const main = src.indexOf('renderer.render(scene, camera);');
    const pass = src.indexOf('renderActorShadow(', main);
    expect(main).toBeGreaterThan(0);
    expect(pass).toBeGreaterThan(main);
    // Nenhum outro render() entre os dois.
    expect(src.slice(main + 1, pass)).not.toMatch(/renderer\.render\(/);
    const renderer = { info: { render: { frame: 41 } } };
    reuseFrameNumber(renderer);
    expect(renderer.info.render.frame).toBe(40);
  });
});
