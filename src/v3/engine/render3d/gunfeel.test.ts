// O que faz a troca de tiros parecer de gente: a mão no mouse, a câmera, a bala e o furo na parede.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AimHand, aimLead, flickSeconds } from './aimHand.ts';
import { angleDelta } from './angles.ts';
import { BulletTrails } from './bulletTrails.ts';
import { CameraBody } from './cameraBody.ts';
import { CombatEffects } from './cs2Effects.ts';
import { MeshRay } from './meshRay.ts';

const DT = 1 / 60;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('mão no mouse', () => {
  it.each([0.15, 0.6, 1.4, -2.6])('flick de %s rad chega no corpo antes da bala, sem salto e sem passar da conta', (turn) => {
    for (let seed = 0; seed < 10; seed++) {
      const hand = new AimHand(seed);
      hand.snap(3, 0);
      let before = hand.yaw.value;
      let clock = 0;
      const step = () => {
        hand.step(3 + turn, 0.05, 'duel', DT);
        expect(Math.abs(angleDelta(before, hand.yaw.value))).toBeLessThan(0.45);
        before = hand.yaw.value;
        clock += DT;
      };
      step();
      expect(hand.flicking).toBe(true);
      while (clock < aimLead(turn) + DT) step();
      expect(Math.abs(angleDelta(hand.yaw.value, 3 + turn))).toBeLessThan(0.045);
      while (clock < aimLead(turn) + 0.35) step();
      expect(Math.abs(angleDelta(hand.yaw.value, 3 + turn))).toBeLessThan(0.008);
    }
  });

  it('dobrar o ângulo custa pouco tempo a mais', () => {
    expect(flickSeconds(1)).toBeLessThan(flickSeconds(0.5) * 1.5);
    expect(flickSeconds(-0.5)).toBe(flickSeconds(0.5));
  });

  it('no spray a mão puxa a mira para baixo e depois volta', () => {
    const hand = new AimHand(1);
    hand.snap(0, 0);
    let low = 0;
    for (let i = 0; i < 60; i++) {
      if (i % 6 === 0) hand.fired();
      hand.step(0, 0, 'duel', DT);
      low = Math.min(low, hand.pitch.value);
    }
    expect(low).toBeLessThan(-0.02);
    for (let i = 0; i < 120; i++) hand.step(0, 0, 'duel', DT);
    expect(Math.abs(hand.pitch.value)).toBeLessThan(0.006);
  });
});

describe('corpo da câmera', () => {
  it('tiro tomado e freada mexem a cabeça, e tudo volta ao lugar', () => {
    const body = new CameraBody();
    body.step(1, 0, DT);
    body.flinch(60);
    body.step(0, 0, DT);
    for (let i = 0; i < 5; i++) body.step(0, 0, DT);
    expect(body.pitch).toBeGreaterThan(0.01);
    expect(body.drop).toBeLessThan(0);
    for (let i = 0; i < 120; i++) body.step(0, 0, DT);
    for (const rest of [body.pitch, body.yaw, body.roll, body.drop]) expect(Math.abs(rest)).toBeLessThan(1e-4);
  });
});

describe('bala', () => {
  it('o impacto espera a bala chegar, e a de quem está na câmera demora mais', () => {
    const fx = new CombatEffects({ quality: 'low', metre: 1 });
    const landed = vi.fn();
    fx.shoot(v(0, 1, 0), v(41, 1, 0), { hit: true, landed });
    for (let i = 0; i < 9; i++) fx.update(0.02, v(0, 1, 5));
    expect(landed).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) fx.update(0.02, v(0, 1, 5));
    expect(landed).toHaveBeenCalledTimes(1);
    // Troca de round: o que estava no ar some sem chegar.
    fx.shoot(v(0, 1, 0), v(41, 1, 0), { landed });
    fx.reset();
    for (let i = 0; i < 30; i++) fx.update(0.02, v(0, 1, 5));
    expect(landed).toHaveBeenCalledTimes(1);
    fx.dispose();
    const trails = new BulletTrails(1, 'high');
    expect(trails.fire(v(0, 0, 0), v(30, 0, 0), false, true)).toBeGreaterThan(trails.fire(v(0, 0, 0), v(30, 0, 0), false));
    trails.dispose();
  });

  it('os furos têm teto, e a normal da parede olha para quem atirou', () => {
    const trails = new BulletTrails(1, 'high');
    for (let i = 0; i < 200; i++) trails.hole(v(i, 0, 0), v(0, 0, 1));
    expect(trails.holeCount).toBe(90);
    trails.reset();
    expect(trails.holeCount).toBe(0);
    trails.dispose();
    const ray = new MeshRay([5, 0, -5, 5, 0, 5, 5, 6, 0]);
    for (const x of [0, 10]) {
      const from = v(x, 1, 0);
      expect(ray.hit(from, v(10 - x, 1, 0))).toBeCloseTo(0.5);
      expect(ray.normalTo(from).x).toBeCloseTo(x ? 1 : -1);
    }
  });
});
