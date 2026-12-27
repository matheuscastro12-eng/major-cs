import { describe, expect, it } from 'vitest';
import { makeRng } from '../../engine/rng.ts';
import { isLastChance, isMapOver, isMapPoint, mapScore, opensHalf, OVERTIME_MONEY, roundsToWin, swapsBy } from './overtime.ts';
import { drawRounds, quickRounds } from './career/quickMatch.ts';
import { raceChance } from './matchStory.ts';
import { career } from './career/depth/testKit.ts';
import { completeFmVeto, startFmCareerMatch } from './career/fmCareer.ts';
import { startNextRound } from './liveMatch.ts';

describe('prorrogação', () => {
  it('o mapa acaba nos 13; do 12 a 12 em diante, com quatro de seis rounds', () => {
    expect([[0, 0], [12, 11], [12, 12], [15, 12], [15, 14], [15, 15], [18, 17], [18, 18]].map(([a, b]) => roundsToWin(a, b))).toEqual([13, 13, 16, 16, 16, 19, 19, 22]);
    expect([[13, 11], [16, 14], [19, 17], [16, 12]].every(([a, b]) => isMapOver(a, b))).toBe(true);
    expect([[13, 12], [15, 15], [16, 15], [12, 12]].some(([a, b]) => isMapOver(a, b))).toBe(false);
    expect([[12, 11], [15, 14], [18, 16]].every(([a, b]) => isMapPoint(a, b))).toBe(true);
    expect([[12, 12], [15, 15], [13, 12]].some(([a, b]) => isMapPoint(a, b))).toBe(false);
    // Último da metade, match point deles e último da prorrogação: a arma não passa. No match point de quem ganha, passa.
    expect([[12, 6, 5], [18, 5, 12], [24, 12, 11], [24, 11, 12], [27, 13, 13], [28, 12, 15]].every(([r, a, b]) => isLastChance(r, a, b))).toBe(true);
    expect([[1, 0, 0], [11, 5, 5], [13, 6, 6], [18, 12, 5], [23, 11, 11], [25, 12, 12]].some(([r, a, b]) => isLastChance(r, a, b))).toBe(false);
  });

  it('troca de lado no 13, no meio de cada prorrogação e nunca na abertura dela', () => {
    const rounds = Array.from({ length: 40 }, (_, i) => i + 1);
    expect(rounds.filter((r) => r > 1 && swapsBy(r) > swapsBy(r - 1))).toEqual([13, 28, 34, 40]);
    expect(rounds.filter(opensHalf)).toEqual([13, 25, 28, 31, 34, 37, 40]);
  });

  it('a sequência sorteada passa pelo 12 a 12 e só fecha no último round', () => {
    for (let seed = 0; seed < 60; seed++) {
      const [high, low] = [16, 12 + (seed % 3)];
      const rounds = quickRounds({ rounds: drawRounds(makeRng(seed), ...(seed % 2 ? [high, low] as const : [low, high] as const)) });
      expect([rounds[23].scoreUser, rounds[23].scoreOpponent]).toEqual([12, 12]);
      expect(rounds.findIndex((r) => isMapOver(r.scoreUser, r.scoreOpponent))).toBe(rounds.length - 1);
      expect(rounds[23].userSide).toBe(rounds[24].userSide);
    }
  });

  it('placar sorteado é sempre de mapa encerrado', () => {
    const rng = makeRng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) {
      const [high, low] = mapScore(rng, 3 + (i % 9));
      seen.add(high);
      expect(isMapOver(high, low)).toBe(true);
      expect(isMapOver(high - 1, low)).toBe(false);
    }
    expect([...seen].sort()).toEqual([13, 16]);
  });

  it('a chance é meio a meio no empate e certeza no fim', () => {
    expect([raceChance(12, 12), raceChance(15, 15), raceChance(16, 14), raceChance(14, 16), raceChance(13, 12) > 0.5]).toEqual([0.5, 0.5, 1, 0, true]);
  });

  it('no 3D, a prorrogação abre com dez mil no bolso, do mesmo lado, e troca três rounds depois', () => {
    const m = startFmCareerMatch(completeFmVeto(career())).liveMatch!;
    const at = (round: number, scoreTR: number, scoreCT: number) => startNextRound({ ...m, round, scoreTR, scoreCT, roundPhase: 'ended' as const });
    const open = at(24, 12, 12);
    expect([open.round, open.userSide, open.finished]).toEqual([25, m.userSide, false]);
    expect(open.units.every((u) => u.money > OVERTIME_MONEY - 9000 && u.money < OVERTIME_MONEY)).toBe(true);
    const swap = at(27, 14, 13);
    expect([swap.userSide === m.userSide, swap.scoreTR, swap.scoreCT]).toEqual([false, 13, 14]);
  });
});
