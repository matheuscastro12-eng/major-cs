// O circuito inteiro cresce junto: o ano não pode ficar mais fácil só porque passou.
import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import { matchChance } from './chance.ts';
import { advance, career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import { averagePp } from '../prep.ts';
import { careerPrep } from './prepCards.ts';
import { rivalMood, rivalRoutine } from './rivalForm.ts';

const start = career('mibr'),
  later = { ...start, season: 2 },
  foe = F.getNextFmOpponent(start)!;

describe('o rival vive a temporada', () => {
  it('começa sem rotina, chega à cheia em 24 semanas e para ali; o clube menor sustenta menos', () => {
    expect(rivalRoutine(start, { tier: 1 })).toBe(0);
    expect(rivalRoutine({ ...start, week: 13 }, { tier: 1 })).toBeCloseTo(0.5);
    expect(rivalRoutine(later, { tier: 1 })).toBe(1);
    expect(rivalRoutine({ ...start, season: 9 }, { tier: 1 })).toBe(1);
    expect(rivalRoutine(later, { tier: 3 })).toBeLessThan(rivalRoutine(later, { tier: 2 }));
  });

  it('o mesmo elenco nosso, um ano depois e sem crescer, tem menos chance contra o mesmo rival', () => {
    expect(rivalMood(later, foe)).toBeGreaterThan(rivalMood(start, foe) + 0.8);
    const theirs = (s: typeof start) => averagePp(careerPrep(s, foe, 'de_mirage', false).find((c) => c.source === 'RIVAL')!);
    expect(theirs(later)).toBeLessThan(theirs(start) - 2);
    const drop = matchChance(start, foe, 'de_mirage', true).chance - matchChance(later, foe, 'de_mirage', true).chance;
    expect(drop).toBeGreaterThan(0.05);
    expect(drop).toBeLessThan(0.2);
  });

  it('no 3D eles entram com a mesma moral que a chance contou', () => {
    const live = F.startFmCareerMatch(start).liveMatch!,
      harder = F.startFmCareerMatch({ ...start, clubs: start.clubs.map((c) => (c.id === live.opponent.id ? { ...c, players: c.players.map((p) => ({ ...p, morale: 100 })) } : c)) }).liveMatch!;
    const strength = (m: typeof live) => m.units.slice(5).reduce((sum, u) => sum + u.skill, 0) / 5;
    expect(strength(harder)).toBeGreaterThan(strength(live) + 0.3);
  });
});

describe('IEM Kraków', () => {
  it('muda o nome e fica com o id que os saves guardam', () => {
    const [first, second] = [SEASON_CALENDAR[1], SEASON_CALENDAR[2]].map((w) => w.tournaments.find((t) => t.name === 'IEM Kraków')!);
    expect(first.id).toBe('w02-iem-katowice');
    expect(second).toMatchObject({ id: 'w03-iem-katowice', opensAt: 'w02-iem-katowice' });
    expect(getActiveTournamentForWeek(quiet(advance(career('furia'))))?.name).toBe('IEM Kraków');
  });
});
