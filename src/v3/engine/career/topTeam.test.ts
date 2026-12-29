// Quem só ganha vira alvo, craque custa caro e o teto dos jovens muda de uma carreira para a outra.
import { describe, expect, it } from 'vitest';
import { FREE_AGENTS, REAL_CLUBS, starShare, worthK } from '../../data/realTeams.ts';
import { matchChance } from './chance.ts';
import { career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState, FmMatchRecord } from './fmCareer.ts';
import { huntOf } from './rivalForm.ts';
import { circuitChance, winProbability } from './shared.ts';

const best = [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank)[0];
/** O save com `matches` jogos no histórico, `won` deles ganhos, todos no mesmo mapa. */
function record(won: number, matches: number, rank = 1, map = 'de_inferno'): FmCareerState {
  const s = quiet(career(best.id));
  const matchHistory = Array.from({ length: matches }, (_, i) => ({ result: i < won ? 'V' : 'D', mapId: map }) as unknown as FmMatchRecord);
  return { ...s, matchHistory, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, vrsRank: rank } : c)) };
}

describe('o time a ser batido', () => {
  it('só quem ganha muito, com jogos na conta e perto do topo, é estudado', () => {
    expect(huntOf(record(5, 5), 'de_inferno').strength).toBe(0);
    expect(huntOf(record(15, 30), 'de_inferno').strength).toBe(0);
    expect(huntOf(record(30, 30, 40), 'de_inferno').strength).toBe(0);
    expect(huntOf(record(27, 30), 'de_inferno').strength).toBeGreaterThan(6);
  });
  it('pesa mais quanto mais o time ganha, e menos no mapa que ele não mostrou', () => {
    const at = (won: number) => huntOf(record(won, 30), 'de_inferno').strength;
    expect(at(20)).toBeLessThan(at(24));
    expect(at(24)).toBeLessThan(at(27));
    expect(huntOf(record(27, 30), 'de_nuke').strength).toBeLessThan(at(27));
  });
  it('sai da chance e aparece na conta dela', () => {
    const calm = record(15, 30), hot = record(27, 30), rival = F.getNextFmOpponent(calm)!;
    const before = matchChance(calm, rival, 'de_inferno', true), after = matchChance(hot, rival, 'de_inferno', true);
    expect(before.parts.HUNT).toBeCloseTo(0);
    expect(after.parts.HUNT).toBeLessThan(-5);
    expect(after.chance).toBeLessThan(before.chance);
  });
});

describe('preço de craque', () => {
  it('até 84 é a multa; daí para cima cada ponto custa mais que o anterior', () => {
    expect(starShare(70)).toBe(1);
    expect(starShare(84)).toBe(1);
    const steps = [85, 86, 87, 88, 89, 90, 91, 92, 93].map((o) => starShare(o) - starShare(o - 1));
    steps.slice(1).forEach((step, i) => expect(step).toBeGreaterThan(steps[i]));
    expect(worthK({ buyoutK: 1000, overall: 92 })).toBeGreaterThan(3000);
  });
});

describe('cada carreira tem os seus jovens', () => {
  const futures = (seed?: string) => new Map(F.createFmCareer(best.id, { seed }).clubs.flatMap((c) => c.players).map((p) => [p.id, p]));
  it('o teto muda com a semente, só até 22 anos, e nunca fica abaixo do que ele já joga', () => {
    const real = futures(), a = futures('um'), b = futures('dois');
    let moved = 0;
    for (const [id, p] of real) {
      const [x, y] = [a.get(id)!, b.get(id)!];
      if (p.age > 22) { expect(x.potential).toBe(p.potential); continue; }
      expect(Math.abs(x.potential - p.potential)).toBeLessThanOrEqual(4);
      expect(x.potential).toBeGreaterThanOrEqual(x.overall);
      if (x.potential !== y.potential) moved++;
    }
    expect(moved).toBeGreaterThan(30);
    expect(futures('um')).toEqual(a);
    expect(FREE_AGENTS.length).toBeGreaterThan(0);
  });
});

it('entre os outros clubes o elenco melhor leva, com mais zebra que na conta da partida', () => {
  const [a, b] = [best, REAL_CLUBS.find((c) => c.vrsRank === 60)!];
  expect(circuitChance(a, b)).toBeGreaterThan(0.5);
  expect(circuitChance(a, b)).toBeLessThan(winProbability(20));
  expect(circuitChance(a, b) + circuitChance(b, a)).toBeCloseTo(1);
});
