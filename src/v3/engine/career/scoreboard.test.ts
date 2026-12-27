import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import type { HltvStatLine } from '../hltv/hltvEngine.ts';
import { quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import { seriesLines } from './quickMatch.ts';
import { withKills } from './scoreboard.ts';

const sum = (lines: HltvStatLine[], key: 'kills' | 'assists' | 'deaths') => lines.reduce((n, l) => n + l[key]!, 0);
/** Uma partida inteira da engine: [meu, abates, assistências, mortes, rating, KAST, impact, ADR]. */
const PLAYED: [number, number, number, number, number, number, number, number][] = [
  [0, 21, 3, 5, 1.87, 84.2, 2.01, 113.4],
  [0, 18, 1, 8, 1.49, 73.7, 1.63, 91],
  [1, 17, 0, 11, 1.2, 57.9, 1.5, 79.6],
  [0, 11, 3, 13, 0.97, 73.7, 0.89, 67.8],
  [0, 10, 0, 10, 0.89, 63.2, 0.71, 58.9],
  [1, 11, 1, 14, 0.63, 36.8, 0.85, 59.3],
  [1, 7, 2, 13, 0.56, 52.6, 0.42, 46.3],
  [1, 5, 2, 11, 0.53, 52.6, 0.19, 47.5],
  [1, 5, 4, 13, 0.48, 52.6, 0.24, 46.4],
  [0, 2, 1, 9, 0.4, 52.6, 0, 20.9],
];
const ROUNDS = 19;

describe('placar do TAB', () => {
  const monday = quiet(F.createFmCareer('furia'));
  const game = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((s) => F.stepCareerDay(s).state, monday);
  const after = F.delegateCurrentFixture(game, F.getDayContext(game).fixture!.key);

  it('no jogo do assistente, quem abateu de um lado é quem morreu do outro', () => {
    const { lines, rounds, maps } = after.quickMatch!, played = (maps ?? [{ rounds }]).reduce((n, m) => n + m.rounds.length, 0);
    const [us, them] = [lines.filter((l) => l.mine), lines.filter((l) => !l.mine)];
    expect([us.length, them.length]).toEqual([5, 5]);
    expect(sum(us, 'kills')).toBe(sum(them, 'deaths'));
    expect(sum(them, 'kills')).toBe(sum(us, 'deaths'));
    for (const l of lines) {
      expect(l.deaths).toBeLessThanOrEqual(played);
      expect(l.hs).toBeGreaterThan(10);
      expect(l.hs).toBeLessThan(80);
    }
    // Cerca de 0,6 abate por jogador e por round, como na partida jogada.
    expect(sum(lines, 'kills') / 10 / played).toBeGreaterThan(0.4);
    expect(sum(lines, 'kills') / 10 / played).toBeLessThan(0.9);
  });

  it('o relatório antigo ganha os números de volta, com erro de no máximo um', () => {
    const old = PLAYED.map(([mine, , , , rating, kast, impact, adr], i): HltvStatLine & { mine: boolean } => ({ playerId: `p${i}`, mine: !!mine, rating, kast, impact, adr, clutches: 0 }));
    const lines = withKills(old, (l) => l.mine, ROUNDS);
    lines.forEach((l, i) => {
      expect(Math.abs(l.kills! - PLAYED[i][1])).toBeLessThanOrEqual(1);
      expect(Math.abs(l.deaths! - PLAYED[i][3])).toBeLessThanOrEqual(1);
      expect(l.hs).toBeUndefined();
    });
    expect(sum(lines.filter((l) => l.mine), 'kills')).toBe(sum(lines.filter((l) => !l.mine), 'deaths'));
  });

  it('quem já tem a conta fica como está', () => {
    const { lines } = after.quickMatch!;
    expect(withKills(lines, (l) => l.mine, 24, makeRng(1))).toBe(lines);
  });

  it('a série soma os mapas, e o tiro na cabeça pesa pelos abates', () => {
    const line = (kills: number, hs: number): HltvStatLine => ({ playerId: 'a', rating: 1, adr: 80, kast: 70, impact: 1, clutches: 1, kills, assists: 2, deaths: 9, hs });
    expect(seriesLines([{ lines: [line(30, 60)] }, { lines: [line(10, 20)] }])[0]).toMatchObject({ kills: 40, assists: 4, deaths: 18, hs: 50, clutches: 2 });
    const half = seriesLines([{ lines: [line(30, 60)] }, { lines: [{ playerId: 'a', rating: 1, adr: 80, kast: 70, impact: 1, clutches: 1 }] }])[0];
    expect(half.kills).toBeUndefined();
  });
});
