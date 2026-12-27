import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findHeroSpot, HERO_FOV, HERO_TOP_M, heroFrame, heroPose } from './heroShot.ts';
import type { HeroFrame } from './heroShot.ts';

const OPEN = () => true;
const screen = (w: number, h: number) => heroFrame(w / h, h);
const DESK = screen(1440, 813), TALL = screen(390, 844), FLAT = screen(844, 390);
const SCREENS: Record<string, HeroFrame> = { DESK, wide: screen(1920, 945), tablet: screen(1024, 768), TALL, FLAT, small: screen(667, 375) };

/** A lente como a cena monta, com o jogador na origem. */
function lens(angle: number, range: number, frame: HeroFrame, low = 0): THREE.PerspectiveCamera {
  const at = range * frame.reach, pose = heroPose(at, HERO_TOP_M - low, frame);
  const camera = new THREE.PerspectiveCamera(HERO_FOV, frame.aspect, 0.15, 100);
  camera.position.set(Math.sin(angle) * at, pose.height, Math.cos(angle) * at);
  camera.quaternion.setFromEuler(new THREE.Euler(pose.pitch, angle + pose.yaw, 0, 'YXZ'));
  camera.updateMatrixWorld();
  return camera;
}

describe('retrato da hora da decisão', () => {
  it('mostra a cabeça inteira em qualquer distância, em pé, agachado e em qualquer tela', () => {
    for (const [name, frame] of Object.entries(SCREENS)) for (const range of [3.1, 2.5, 1.9, 1.4]) for (const push of [1, 0.91]) for (const low of [0, 0.45]) {
      const camera = lens(0.9, range * push, frame, low);
      const top = new THREE.Vector3(0, HERO_TOP_M - low, 0).project(camera), chin = new THREE.Vector3(0, HERO_TOP_M - low - 0.36, 0).project(camera);
      const where = `${name} a ${range} m`;
      expect(top.y, where).toBeLessThan(0.93);
      expect(top.y, where).toBeGreaterThan(0.75);
      // Deitada, o rosto fica acima das escolhas. Em pé, acima do título, que começa num quarto da tela; no canto mais apertado o queixo encosta nele.
      expect(chin.y, where).toBeGreaterThan(frame.aspect > 1 ? -0.1 : range > 1.4 ? 0.42 : 0.25);
      expect(top.x, where).toBeCloseTo(frame.x, 1);
    }
  });

  it('troca de lado quando um companheiro está entre a lente e o jogador', () => {
    const free = findHeroSpot(0, DESK, [], OPEN);
    expect(free.hide).toEqual([]);
    const mate = { x: Math.sin(free.angle) * 1.2, z: Math.cos(free.angle) * 1.2 };
    const moved = findHeroSpot(0, DESK, [null, mate], OPEN);
    expect(moved.hide).toEqual([]);
    expect(moved.angle).not.toBeCloseTo(free.angle, 2);
    expect(moved.range).toBe(free.range);
  });

  it('cercado pelos quatro, tira da cena só quem está na frente', () => {
    const ring = Array.from({ length: 8 }, (_, i) => ({ x: Math.sin((i * Math.PI) / 4) * 1.1, z: Math.cos((i * Math.PI) / 4) * 1.1 }));
    const spot = findHeroSpot(0.4, DESK, ring, OPEN);
    expect(spot.hide.length).toBeGreaterThan(0);
    expect(spot.hide.length).toBeLessThan(5);
    const camera = lens(spot.angle, spot.range, DESK), reach = spot.range * DESK.reach;
    for (const [i, at] of ring.entries()) {
      if (spot.hide.includes(i)) continue;
      const seen = new THREE.Vector3(at.x, 1.3, at.z), d = seen.distanceTo(camera.position);
      seen.project(camera);
      if (seen.z < 1 && d < reach - 0.6) expect(Math.abs(seen.x), `companheiro ${i}`).toBeGreaterThan(1);
    }
  });

  it('chega mais perto quando a parede não deixa recuar, e nunca fica sem lugar', () => {
    const tight = findHeroSpot(0, DESK, [], (x, z) => Math.hypot(x, z) < 2.2);
    expect(tight.range).toBe(1.9);
    expect(findHeroSpot(0, DESK, [], () => false)).toMatchObject({ range: 1.4, hide: [] });
  });
});
