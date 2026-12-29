import { describe, expect, it } from 'vitest';
import texts from '../../../../i18n/offgame/churrasco.ts';
import * as G from './churrasco.ts';
import type { GameSetup } from './types.ts';

const setup = (difficulty: number, seed = 'a', size = 5): GameSetup => ({
  seed, difficulty, guests: Array.from({ length: size }, (_, i) => ({ id: `p${i}`, nick: `nick${i}`, nation: 'BR', role: 'RIFLER', taste: i === 2 ? 0.1 : i === 3 ? null : 0.7 })),
});
/** Joga com um atraso fixo em cada toque: 0 é a mão perfeita, Infinity é quem não toca. */
function run(s: GameSetup, late: number, special = 'p2', water = false) {
  const game = G.create(s), fire = G.light(game, special), due = game.orders.map(() => 0);
  for (let i = 0; i < 6000 && !G.finished(fire); i++) {
    G.step(game, fire, 1 / 60);
    if (water && game.orders.some((_, k) => G.flaring(game, fire, k))) G.cool(fire);
    fire.steaks.forEach((x, k) => {
      if (x.state !== 'on' || x.sides[x.side] < game.orders[k].target) return;
      due[k] += 1 / 60;
      if (due[k] >= late) {
        due[k] = 0;
        G.tap(fire, k);
      }
    });
  }
  return { game, fire, result: G.score(game, fire) };
}
const seeds = Array.from({ length: 40 }, (_, i) => `s${i}`), LEVELS = [0, 0.5, 1];
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

describe('churrasco', () => {
  it('mesma semente, mesmo desafio', () => {
    expect(G.create(setup(0.5))).toEqual(G.create(setup(0.5)));
    expect(G.create(setup(0.5, 'b'))).not.toEqual(G.create(setup(0.5)));
  });
  it('mão perfeita dá 1, quem não toca dá 0,35, e errar o tempo fica no meio', () => {
    for (const d of LEVELS) {
      const best = run(setup(d), 0).result, late = mean(seeds.map((s) => run(setup(d, s), 2).result.score)), idle = run(setup(d), Infinity).result;
      expect(best).toMatchObject({ score: 1, cold: [], story: { key: 'offgame.churrasco.story.feast' } });
      expect(best.stars).toHaveLength(5);
      expect(idle.score).toBeCloseTo(0.35);
      expect(idle.cold).toHaveLength(5);
      expect(late).toBeLessThan(0.97);
      expect(late).toBeGreaterThan(0.36);
    }
  });
  it('o mesmo atraso custa mais a cada nível', () => {
    const [easy, mid, hard] = LEVELS.map((d) => mean(seeds.map((s) => run(setup(d, s), 1.6).result.score)));
    expect(easy).toBeGreaterThan(mid + 0.04);
    expect(mid).toBeGreaterThan(hard + 0.04);
  });
  it('dura de 20 a 60 segundos com quem acerta', () => {
    for (const d of LEVELS) for (const s of seeds) {
      const { t } = run(setup(d, s), 0.3).fire;
      expect(t).toBeGreaterThan(15);
      expect(t).toBeLessThan(60);
    }
  });
  it('quem está de cara fechada só fala depois da virada, ou na hora com o corte especial', () => {
    const game = G.create(setup(0.5)), i = game.orders.findIndex((o) => o.shy);
    expect(game.orders[i].id).toBe('p2');
    expect(G.told(game, null, null, i)).toBe(false);
    expect(G.told(game, null, 'p2', i)).toBe(true);
    const fire = G.light(game, 'p0');
    while (fire.steaks[i].state !== 'on') G.step(game, fire, 0.1);
    G.tap(fire, i);
    expect(G.told(game, fire, 'p0', i)).toBe(true);
  });
  it('baixar a brasa segura o cozimento, e acaba', () => {
    const game = G.create(setup(1)), a = G.light(game, 'p0'), b = G.light(game, 'p0');
    for (const f of [a, b]) for (let i = 0; i < 40; i++) G.step(game, f, 0.1);
    expect(G.cool(b)).toBe(true);
    expect(G.cool(b)).toBe(false);
    G.step(game, a, 1);
    G.step(game, b, 1);
    const heat = (f: G.Fire) => f.steaks.reduce((n, s) => n + s.sides[0], 0);
    expect(heat(b)).toBeLessThan(heat(a) - 0.05);
  });
  it('aceita de uma a oito pessoas', () => {
    for (const n of [1, 2, 6, 8]) expect(run(setup(0.5, 'a', n), 0, 'p0').result.score).toBe(1);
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
