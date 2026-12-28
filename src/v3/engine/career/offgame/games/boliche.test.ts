import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../../../engine/rng.ts';
import texts from '../../../../i18n/offgame/boliche.ts';
import * as B from './boliche.ts';
import type { GameSetup } from './types.ts';

const setup = (difficulty: number, seed = 'a', size = 5): GameSetup => ({
  seed, difficulty, guests: Array.from({ length: size }, (_, i) => ({ id: `p${i}`, nick: `nick${i}`, nation: 'BR', role: 'RIFLER', taste: [0.9, 0.8, 0.1, null, 0.2][i % 5] })),
});
type Hand = (game: B.Boliche, id: string, dare: boolean, frame: number, pins: B.Pin[]) => B.Shot | null;
function run(s: GameSetup, pair: string[], hand: Hand, dare = false) {
  const game = B.create(s), frames: B.Frame[] = [];
  for (let i = 0; i < B.FRAMES; i++) {
    const f: B.Frame = { balls: [], dare: dare && i === B.FRAMES - 1 };
    let pins = B.rack();
    while (!B.closed(f)) {
      const shot = hand(game, B.thrower(pair, i, f.balls.length), f.dare, i, pins);
      if (!shot) {
        f.balls.push(0);
        continue;
      }
      const roll = B.settle(shot, pins, game.drift[i]);
      f.balls.push(roll.hits);
      pins = B.standing(roll.pins);
    }
    frames.push(f);
  }
  return { frames, result: B.score(game, s, pair, frames) };
}
/** Quem joga bem: testa os lugares e os momentos do balanço e solta no melhor. */
const good: Hand = (game, id, dare, frame, pins) => {
  let best: B.Shot = { x: 0, angle: 0, power: 0.72 }, top = -1;
  for (let x = -0.4; x <= 0.4; x += 0.05) for (const t of [0, 0.4, 0.9]) {
    const shot = { x, angle: B.aimAt(game, id, dare, t), power: 0.72 }, { hits } = B.settle(shot, pins, game.drift[frame]);
    if (hits > top) [best, top] = [shot, hits];
  }
  return best;
};
/** Quem solta de qualquer jeito, no meio da pista. */
const loose = (seed: string): Hand => {
  const rng = makeRng(seed.length * 7919 + seed.charCodeAt(1) * 31 + (seed.charCodeAt(2) || 0));
  return (game, id, dare) => ({ x: (rng() - 0.5) * 0.7, angle: B.aimAt(game, id, dare, rng() * 9), power: rng() });
};
const seeds = Array.from({ length: 30 }, (_, i) => `s${i}`), mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

describe('boliche', () => {
  it('mesma semente, mesmo desafio; mesmo arremesso, mesmos pinos', () => {
    expect(B.create(setup(1))).toEqual(B.create(setup(1)));
    const shot = { x: 0.1, angle: 0.003, power: 0.7 }, a = B.settle(shot, B.rack(), 0.05), b = B.throwBall(shot, B.rack(), 0.05);
    for (let i = 0; !b.over && i < 4000; i++) B.advance(b, 0.0137);
    expect(b.hits).toBe(a.hits);
    expect(b.pins.map((p) => p.down)).toEqual(a.pins.map((p) => p.down));
  });
  it('strike sai no canto do primeiro pino, a canaleta não derruba nada', () => {
    expect(B.settle({ x: 0.12, angle: 0, power: 0.72 }, B.rack(), 0).hits).toBe(10);
    const wide = B.settle({ x: 0.45, angle: 0.03, power: 0.72 }, B.rack(), 0);
    expect(wide.ball.gutter).toBe(true);
    expect(wide.hits).toBe(0);
  });
  it('jogar bem passa de jogar de qualquer jeito, que passa de ficar parado', () => {
    for (const d of [0, 0.5, 1]) {
      const best = mean(seeds.slice(0, 6).map((s) => run(setup(d, s), ['p0', 'p1'], good).result.score)), any = mean(seeds.map((s) => run(setup(d, s), ['p0', 'p1'], loose(s)).result.score));
      const idle = run(setup(d), ['p0', 'p1'], () => null).result;
      expect(best).toBeGreaterThan(0.95);
      expect(best).toBeLessThanOrEqual(1);
      expect(any).toBeLessThan(best - 0.12);
      expect(any).toBeGreaterThan(0.4);
      expect(idle).toMatchObject({ score: 0.35, stars: [], cold: ['p0', 'p1'] });
    }
  });
  it('dupla que não curte treme mais e rende mais com os mesmos pinos', () => {
    const s = setup(0.5), game = B.create(s), frames: B.Frame[] = [{ balls: [7, 1], dare: false }, { balls: [6, 2], dare: false }, { balls: [8, 0], dare: false }];
    expect(B.swayOf(game, 'p2', false)).toBeGreaterThan(B.swayOf(game, 'p0', false) * 1.3);
    expect(B.score(game, s, ['p2', 'p4'], frames).score).toBeGreaterThan(B.score(game, s, ['p0', 'p1'], frames).score + 0.05);
  });
  it('o desafio da última rodada dobra com 8 pinos e corta pela metade com menos', () => {
    expect(B.pointsOf({ balls: [10], dare: true })).toBe(30);
    expect(B.pointsOf({ balls: [6, 2], dare: true })).toBe(16);
    expect(B.pointsOf({ balls: [5, 2], dare: true })).toBe(3);
    expect(B.pointsOf({ balls: [6, 4], dare: false })).toBe(13);
  });
  it('a pista só puxa a partir do nível médio, e as pessoas se revezam', () => {
    expect(B.create(setup(0)).drift.every((d) => d === 0)).toBe(true);
    expect(Math.abs(B.create(setup(1)).drift[0])).toBeGreaterThan(Math.abs(B.create(setup(0.4)).drift[0]));
    expect([0, 1].map((i) => B.thrower(['a', 'b'], 0, i))).toEqual(['a', 'b']);
    expect([0, 1].map((i) => B.thrower(['a', 'b'], 1, i))).toEqual(['b', 'a']);
  });
  it('os outros viram duplas, e quem sobra joga com o técnico', () => {
    const s = setup(0.5), others = B.otherPairs(B.create(s), s, ['p0', 'p3']);
    expect(others.map((o) => o.pair)).toEqual([['p1', 'p2'], ['p4', null]]);
  });
  it('os doze idiomas têm as mesmas chaves e marcadores', () => {
    const marks = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort(), base = texts['pt-BR'] as Record<string, string>;
    expect(Object.keys(texts)).toHaveLength(12);
    for (const list of Object.values(texts) as Record<string, string>[]) {
      expect(Object.keys(list)).toEqual(Object.keys(base));
      for (const [k, v] of Object.entries(list)) expect([k, ...marks(v)]).toEqual([k, ...marks(base[k])]);
    }
  });
});
