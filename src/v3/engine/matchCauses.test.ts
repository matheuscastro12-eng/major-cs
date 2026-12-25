import { describe, expect, it } from 'vitest';
import type { RoundFacts, RoundResult, Side } from '../types.ts';
import { makeRng } from '../../engine/rng.ts';
import { imagineFacts, matchCauses, matchStrengths, tallyRounds } from './matchCauses.ts';

const round = (mine: boolean, facts: Partial<RoundFacts> = {}): Pick<RoundResult, 'winner' | 'facts'> =>
  ({ winner: mine ? 'USER' : 'OPPONENT', facts: { side: 'CT', site: 'A', planted: false, fallen: 0, avenged: 0, ...facts } });

describe('causas da partida', () => {
  it('conta retomada só no CT com a bomba plantada, e pós-plant só no TR', () => {
    const t = tallyRounds([
      round(true, { planted: true }), round(false, { planted: true }), round(true), round(true, { side: 'TR', planted: true }), round(false, { side: 'TR' }),
    ])!;
    expect(t).toEqual({ SITE_A: { won: 1, total: 3 }, RETAKE: { won: 1, total: 2 }, EXECUTE: { won: 1, total: 2 }, POSTPLANT: { won: 1, total: 1 } });
  });

  it('seis retomadas perdidas são a causa quando o bomb segurou a metade normal; três ganhas em quatro são ponto forte', () => {
    const half = Array.from({ length: 12 }, (_, i) => round(i >= 6, { planted: i < 6 }));
    expect(matchCauses(tallyRounds(half)!)[0]).toMatchObject({ topic: 'RETAKE', won: 0, total: 6 });
    expect(matchStrengths(tallyRounds([true, true, true, false].map((w) => round(w, { planted: true })))!)[0].topic).toBe('RETAKE');
  });

  it('dois casos não viram tendência, e save antigo não inventa causa', () => {
    expect(matchCauses(tallyRounds([round(false, { planted: true }), round(false, { planted: true })])!)).toEqual([]);
    expect(tallyRounds([{ winner: 'USER' }])).toBeNull();
  });

  it('partida simulada: o placar das situações bate com o dos rounds, e o treino aparece', () => {
    const rounds = Array.from({ length: 24 }, (_, i) => ({ mine: i % 2 === 0, userSide: (i < 12 ? 'TR' : 'CT') as Side }));
    const rate = (focus?: 'RETAKE') => {
      let [won, total] = [0, 0];
      for (let seed = 0; seed < 200; seed++) {
        const log = imagineFacts(rounds, makeRng(seed), focus);
        expect(log.map((r) => r.winner === 'USER')).toEqual(rounds.map((r) => r.mine));
        const t = tallyRounds(log)!.RETAKE;
        won += t?.won ?? 0;
        total += t?.total ?? 0;
      }
      return won / total;
    };
    expect(rate('RETAKE')).toBeGreaterThan(rate() + 0.05);
  });
});
