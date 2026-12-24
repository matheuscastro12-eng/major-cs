import { describe, expect, it } from 'vitest';
import { matchStory, raceChance } from './matchStory.ts';

const play = (line: string) => matchStory([...line].map((c) => ({ mine: c === 'U', winnerSide: 'TR' as const })))!;

describe('história da partida', () => {
  it('a chance é simétrica, cresce com o placar e termina em certeza', () => {
    for (let a = 0; a <= 13; a++) for (let b = 0; b <= 13; b++) {
      if (a === 13 && b === 13) continue;
      expect(raceChance(a, b) + raceChance(b, a)).toBeCloseTo(1, 10);
      if (a < 13 && b < 13) expect(raceChance(a + 1, b)).toBeGreaterThan(raceChance(a, b));
    }
    expect(raceChance(12, 12)).toBe(0.5);
    expect(raceChance(13, 5)).toBe(1);
  });

  it('acha a virada, a sequência e o round que decidiu', () => {
    const s = play('OOOOOO' + 'UUUUUUUUUUUUU');
    expect(s).toMatchObject({ won: true, kind: 'COMEBACK', deficit: 6, streak: { mine: true, from: 7, to: 19 } });
    expect(s.turning.mine).toBe(true);
    expect(s.rounds.at(-1)).toMatchObject({ scoreUser: 13, scoreOpponent: 6, chance: 1 });
  });

  it('conta a derrota pelo lado de quem venceu', () => {
    const s = play('UUUUUOOOOOOOOOOOOO');
    expect(s).toMatchObject({ won: false, kind: 'COMEBACK', deficit: 5 });
    expect(s.turning.mine).toBe(false);
  });

  it('no 16 a 14 da prorrogação, o último round é o que decide', () => {
    const s = play('UO'.repeat(12) + 'UOUOUU');
    expect(s.kind).toBe('THRILLER');
    expect(s.turning.round).toBe(30);
  });

  it('ganho de ponta a ponta, vale o round que matou o jogo', () => {
    const s = play('OOOOOOUOOUOOUUUOUUUOO');
    expect(s).toMatchObject({ won: false, sealed: true });
    expect(s.turning.mine).toBe(false);
    expect(s.turning.round).toBeGreaterThan(4);
    expect(s.rounds.slice(s.turning.round - 1).every((r) => r.chance <= 0.1)).toBe(true);
    expect(play('OOOOOO' + 'UUUUUUUUUUUUU').sealed).toBe(false);
  });

  it('com o histórico cortado, o round que decidiu continua existindo', () => {
    for (const log of ['U', 'O', 'OOOOU', 'UUUUUUUU', 'OUOUOUO']) {
      const { rounds, turning } = play(log);
      expect(rounds).toContain(turning);
    }
  });

  it('atropelo e jogo controlado', () => {
    expect(play('UUUUUUUOOUUUUUU').kind).toBe('STOMP');
    expect(play('UUOUUOUOUOUOUOUOUUUU').kind).toBe('SOLID');
    expect(matchStory([])).toBeNull();
  });
});
