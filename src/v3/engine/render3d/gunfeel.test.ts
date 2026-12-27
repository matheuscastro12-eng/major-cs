// O que faz a troca de tiros parecer de gente: a mão no mouse, a câmera, a bala e o furo na parede.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AimHand, aimLead, flickSeconds } from './aimHand.ts';
import { angleDelta } from './angles.ts';
import { BulletTrails } from './bulletTrails.ts';
import { CameraBody, deathRoll } from './cameraBody.ts';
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

describe('mão de pro (demos NAVI x FURIA 2026)', () => {
  /** Duração do flick, da mira parada até ela assentar no alvo novo (depois que a troca de alvo foi aceita). */
  const turnSeconds = (turn: number) => {
    const hand = new AimHand(3);
    hand.snap(0, 0);
    let clock = 0;
    let start = -1;
    for (let i = 0; i < 400; i++) {
      hand.step(turn, 0, 'roam', DT);
      clock += DT;
      if (start < 0 && hand.flicking) start = clock - DT;
      if (start >= 0 && !hand.flicking) {
        expect(Math.abs(angleDelta(hand.yaw.value, turn))).toBeLessThan(0.008);
        return clock - start;
      }
    }
    return Infinity;
  };

  it('giro fora de combate no tempo da demo: 90° em ~0,27 s, 30° em ~0,22 s, 6,6° em ~0,16 s', () => {
    const rad = Math.PI / 180;
    const [g90, g30, g7] = [turnSeconds(90 * rad), turnSeconds(30 * rad), turnSeconds(6.6 * rad)];
    console.info(`giro roam: 90°=${g90.toFixed(3)}s 30°=${g30.toFixed(3)}s 6,6°=${g7.toFixed(3)}s`);
    expect(g90).toBeGreaterThanOrEqual(0.23);
    expect(g90).toBeLessThanOrEqual(0.3);
    expect(g30).toBeGreaterThanOrEqual(0.19);
    expect(g30).toBeLessThanOrEqual(0.26);
    expect(g7).toBeGreaterThanOrEqual(0.13);
    expect(g7).toBeLessThanOrEqual(0.21);
  });

  it('a bala nunca sai antes da mira chegar, em qualquer modo', () => {
    // Flick só existe acima do limiar de cada modo: duelo 0,05 (pace 0,8), spot 0,08 (1,0), roam 0,1 (1,1).
    for (let e = 0.05; e < Math.PI; e += 0.01) {
      const pace = e >= 0.1 ? 1.1 : e >= 0.08 ? 1 : 0.8;
      expect(aimLead(e)).toBeGreaterThanOrEqual(flickSeconds(e) * pace);
    }
  });

  /** % de quadros com yaw abaixo de 5°/s seguindo um alvo de caminho que desliza e pula de leve a cada 4 ticks. */
  const stillShare = (drift: number, wobble: number, seed: number) => {
    const hand = new AimHand(seed);
    hand.snap(1, 0);
    let target = 1;
    let jitter = 0;
    let still = 0;
    const frames = 60 * 30;
    for (let i = 0; i < frames; i++) {
      const t = i * DT;
      target += drift * (0.6 + 0.4 * Math.sin(t * 0.7 + seed)) * DT;
      // O alvo do olhar é refeito a cada 4 ticks (15 Hz): dá um passinho.
      if (i % 16 === 0) jitter = wobble * Math.sin(i * 12.9898 + seed * 7);
      // De vez em quando a esquina pede um giro grande.
      if (i % 240 === 120) target += (seed % 2 ? 1 : -1) * 0.9;
      const before = hand.yaw.value;
      hand.step(target + jitter, 0.02 * Math.sin(t * 0.5), 'roam', DT);
      if (i > 60 && Math.abs(angleDelta(before, hand.yaw.value)) / DT < (5 * Math.PI) / 180) still++;
    }
    return still / (frames - 61);
  };

  it('a mira fica parada entre giros: andando e segurando', () => {
    const walking = [0, 1, 2, 3, 4, 5].map((seed) => stillShare(0.35, 0.03, seed));
    const holding = [0, 1, 2, 3, 4, 5].map((seed) => stillShare(0.01, 0.012, seed));
    const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
    console.info(`yaw < 5°/s: andando ${(100 * mean(walking)).toFixed(1)}% (min ${(100 * Math.min(...walking)).toFixed(1)}), segurando ${(100 * mean(holding)).toFixed(1)}% (min ${(100 * Math.min(...holding)).toFixed(1)})`);
    expect(Math.min(...walking)).toBeGreaterThanOrEqual(0.4);
    expect(Math.min(...holding)).toBeGreaterThanOrEqual(0.85);
  });

  it('a troca de alvo segura de 1,2 a 1,8 s, pela seed e sem sorteio novo', () => {
    const swapAt = (seed: number) => {
      const hand = new AimHand(seed);
      hand.snap(0, 0);
      hand.step(0, 0, 'roam', DT);
      for (let i = 1; i < 200; i++) {
        hand.step(0.05, 0, 'roam', DT);
        if (Math.abs(hand.yaw.velocity) > 0.05) return i * DT;
      }
      return Infinity;
    };
    const times = Array.from({ length: 12 }, (_, s) => swapAt(s));
    for (const t of times) {
      expect(t).toBeGreaterThan(1.18);
      expect(t).toBeLessThan(1.84);
    }
    expect(new Set(times.map((t) => t.toFixed(2))).size).toBeGreaterThan(3);
    expect(swapAt(5)).toBe(swapAt(5));
  });

  it('spray de rifle segue a tabela da demo; pistola mal mexe', () => {
    const pitchAt = (rifle: boolean, shot: number) => {
      const hand = new AimHand(2);
      hand.snap(0, 0);
      let clock = 0;
      let n = 0;
      let next = 0;
      for (;;) {
        if (clock >= next - 1e-9) {
          if (++n === shot) return -hand.pitch.value;
          hand.fired(rifle);
          next += 0.1;
        }
        hand.step(0, 0, 'duel', DT);
        clock += DT;
      }
    };
    const eighth = pitchAt(true, 8);
    console.info(`pitch do 8º tiro: ${eighth.toFixed(4)} rad; 3º ${pitchAt(true, 3).toFixed(4)}; 5º ${pitchAt(true, 5).toFixed(4)}; 14º ${pitchAt(true, 14).toFixed(4)}`);
    expect(eighth).toBeGreaterThanOrEqual(0.1);
    expect(eighth).toBeLessThanOrEqual(0.13);
    expect(pitchAt(true, 2)).toBeLessThan(0.02);
    expect(pitchAt(false, 8)).toBeLessThan(0.06);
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

  it('quem morre tomba de uma vez, e o mundo se endireita antes de um segundo', () => {
    const at = (sec: number) => (deathRoll(sec) * 180) / Math.PI;
    expect(at(0)).toBe(0);
    expect(at(0.15)).toBeGreaterThan(10);
    expect(at(0.5)).toBeLessThan(6);
    expect(at(0.8)).toBeLessThan(2);
    expect(at(20)).toBeLessThan(0.01);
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
