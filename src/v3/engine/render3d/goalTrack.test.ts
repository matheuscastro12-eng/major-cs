// Alvo contínuo: velocidade constante entre estados soltos, sem passar do estado mais novo.
import { describe, expect, it } from 'vitest';
import { GoalTrack } from './goalTrack.ts';
import type { TrackRoutes } from './goalTrack.ts';
import type { LanePosition } from './navPaths.ts';

/** Um corredor reto de 1000 unidades (1 unidade = 1 m). */
const LENGTH = 1000;
const routes: TrackRoutes = {
  route: (a, b) => [{ from: 'A', to: 'B', t0: a.t, t1: b.t, length: Math.abs(b.t - a.t) * LENGTH }],
};
const lane = (metres: number): LanePosition => ({ from: 'A', to: 'B', t: metres / LENGTH });
const RUN = 5.72;

/**
 * Roda a 60 Hz. `arrivals` são os quadros entre estados (ciclo), `gameStep` o tempo de jogo de cada estado,
 * `rate` a velocidade da partida (2x, 4x). Devolve o deslocamento por quadro depois de 1 s e o maior avanço sobre o estado.
 */
function run(arrivals: readonly number[], gameStep: number, rate = 1, seconds = 6, path = (t: number) => RUN * t) {
  const track = new GoalTrack(routes);
  let [t, next, k] = [0, 0, 0];
  let prev: number | null = null;
  const moves: number[] = [];
  let ahead = 0;
  for (let frame = 0; frame < seconds * 60; frame++) {
    if (frame === next) {
      if (frame) t += gameStep;
      next += arrivals[k++ % arrivals.length];
    }
    const out = track.follow(lane(path(t)), t, rate / 60, 1).t * LENGTH;
    ahead = Math.max(ahead, out - path(t));
    if (prev !== null && frame > 60) moves.push(Math.abs(out - prev));
    prev = out;
  }
  const mean = moves.reduce((s, v) => s + v, 0) / moves.length;
  const sd = Math.sqrt(moves.reduce((s, v) => s + (v - mean) ** 2, 0) / moves.length);
  return { mean, spread: sd / mean, min: Math.min(...moves), ahead };
}

describe('alvo contínuo', () => {
  it('estados a 15 Hz: o alvo anda na velocidade da simulação, sem serrote', () => {
    const r = run([4], 1 / 15);
    expect(r.spread).toBeLessThan(0.02);
    expect(r.mean * 60).toBeCloseTo(RUN, 1);
  });

  it('chegadas de 67 e 133 ms alternadas: mesmo ritmo, nenhum quadro parado', () => {
    const r = run([4, 8], 0.1);
    expect(r.spread).toBeLessThan(0.03);
    expect(r.min).toBeGreaterThan(0);
    expect(r.mean * 60).toBeCloseTo(RUN, 1);
  });

  it.each([2, 4])('em %dx acompanha a partida', (rate) => {
    const r = run([4], rate / 15, rate);
    expect(r.spread).toBeLessThan(0.03);
    expect(r.mean * 60).toBeCloseTo(RUN * rate, 0);
    const odd = run([4, 8], (rate * 0.1), rate);
    expect(odd.spread).toBeLessThan(0.04);
    expect(odd.min).toBeGreaterThan(0);
  });

  it('nunca passa do estado mais novo', () => {
    for (const [arrivals, step, rate] of [[[4], 1 / 15, 1], [[4, 8], 0.1, 1], [[3, 5, 9], 0.1, 1], [[4], 4 / 15, 4]] as const) {
      expect(run(arrivals, step, rate).ahead).toBeLessThanOrEqual(1e-9);
    }
  });

  it('meia-volta no corredor: volta pelo mesmo caminho e para onde a unidade parou', () => {
    const track = new GoalTrack(routes);
    const path = (t: number) => 100 + RUN * (t < 2 ? t : 4 - t);
    let [t, out] = [0, 0];
    let jump = 0;
    let last = path(0);
    for (let frame = 0; frame < 6 * 60; frame++) {
      if (frame % 4 === 0 && frame) t = Math.min(4, t + 1 / 15);
      out = track.follow(lane(path(t)), t, 1 / 60, 1).t * LENGTH;
      jump = Math.max(jump, Math.abs(out - last));
      last = out;
      expect(out).toBeLessThanOrEqual(path(2) + 1e-6);
      expect(out).toBeGreaterThanOrEqual(100 - 1e-6);
    }
    expect(out).toBeCloseTo(path(4), 6);
    expect(jump * 60).toBeLessThan(RUN * 1.2);
  });

  it('corte, round novo e salto de tempo ressincronizam direto no estado novo', () => {
    const track = new GoalTrack(routes);
    for (let f = 0; f < 120; f++) track.follow(lane(RUN * Math.floor(f / 4) / 15), Math.floor(f / 4) / 15, 1 / 60, 1);
    track.reset();
    expect(track.follow(lane(500), 3, 1 / 60, 1).t * LENGTH).toBeCloseTo(500, 6);
    expect(track.follow(lane(800), 1, 1 / 60, 2).t * LENGTH).toBeCloseTo(800, 6);
    expect(track.follow(lane(200), 9, 1 / 60, 2).t * LENGTH).toBeCloseTo(200, 6);
    // Repetir o mesmo estado em vários subpassos não conta como chegada nova.
    expect(track.follow(lane(200), 9, 1 / 60, 2).t * LENGTH).toBeCloseTo(200, 6);
  });
});
