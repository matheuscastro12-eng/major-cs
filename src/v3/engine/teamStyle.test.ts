// A leitura do time: a mesma nos três modos, com número só de quem tem estatística, e sem uma resposta que sirva para quase todo mundo.
import { describe, expect, it } from 'vitest';
import { ACADEMY_PROSPECTS_POOL, buildPlayer, createYouthPlayer, PLAYER_RATINGS, PLAYER_ROLES, REAL_CLUBS } from '../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../data/realTeams.ts';
import type { TeamStyle } from '../types.ts';
import { rivalStyle } from './career/prepCards.ts';
import { HABIT_OF, HABITS, TEAM_STYLES } from './coach.ts';
import type { LineupUnit } from './liveMatch.ts';
import { readRival } from './solo/week.ts';
import { readTeam } from './teamStyle.ts';
import { createUtCard, getUtTemplate } from './ut/cards.ts';
import * as U from './ut/utEngine.ts';

const five = (club: RealClub) => club.players.filter((p) => p.isStarter);
const known = (list: { id: string }[]) => list.filter((p) => PLAYER_RATINGS[p.id]?.h);
const unit = (p: RealPlayer, more: Partial<LineupUnit> = {}): LineupUnit => ({ id: p.id, nick: p.nick, role: p.role, skill: p.overall + 1, attributes: p.attributes, ...more });
/** Quanto do grupo joga cada estilo. */
const shares = (styles: TeamStyle[]) => Object.fromEntries(TEAM_STYLES.map((s) => [s, styles.filter((x) => x === s).length / styles.length])) as Record<TeamStyle, number>;
/** O ponto da redistribuição: nenhuma resposta pronta serve a mais de quatro em cada dez adversários, e contra a maioria existe uma. */
const spreadOut = (styles: TeamStyle[], least = 0.1) => {
  for (const [style, share] of Object.entries(shares(styles))) {
    expect(share, style).toBeLessThanOrEqual(style === 'PADRAO' ? 0.5 : 0.4);
    expect(share, style).toBeGreaterThanOrEqual(least);
  }
};
/** Sorteio fixo: a mesma lista em toda execução. */
const dealer = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('a leitura', () => {
  it('é a mesma na Carreira, no Solo e no Ultimate para o mesmo quinteto', () => {
    for (const club of REAL_CLUBS) {
      const read = rivalStyle(club);
      expect(readRival(five(club).map((p) => unit(p))), club.id).toEqual(read);
      expect(U.readSquad(five(club).map((p) => createUtCard(getUtTemplate(`base-${p.id}`)!, 1, 1))), club.id).toEqual(read);
      expect(readTeam([...five(club)].reverse()), club.id).toEqual(read);
    }
  });

  it('os números são a soma do arquivo de notas, e o que decide passa do normal pelo menos um ponto na tela', () => {
    const shown = (n: number, h: number) => Math.round(h === 2 ? n : n * 100);
    for (const club of REAL_CLUBS) {
      const { style, numbers, lead } = rivalStyle(club), habit = HABIT_OF[style];
      if (!numbers) continue;
      const own = known(five(club)).map((p) => PLAYER_RATINGS[p.id].h!);
      HABITS.forEach((h, i) => expect(numbers[h].value).toBeCloseTo((own.reduce((sum, row) => sum + row[i], 0) / own.length) * 0.005, 6));
      expect(!!lead).toBe(!!habit);
      if (!habit) continue;
      const at = HABITS.indexOf(habit);
      expect(shown(numbers[habit].value, at) - shown(numbers[habit].usual, at), club.id).toBeGreaterThanOrEqual(1);
      // Quem dá o tom é quem mais faz aquilo.
      expect(PLAYER_RATINGS[lead!.id].h![at]).toBe(Math.max(...own.map((row) => row[at])));
    }
  });

  it('com menos de quatro titulares com estatística não há número, e ainda assim há leitura', () => {
    const few = REAL_CLUBS.filter((c) => known(five(c)).length < 4);
    expect(few.length).toBeGreaterThan(10);
    for (const club of few) expect(rivalStyle(club).numbers, club.id).toBeNull();
    const [club] = REAL_CLUBS;
    const youths = (n: number) => five(club).map((p, i) => (i < n ? createYouthPlayer(club.id, club.region, p.role, i, true) : p));
    expect([1, 2].map((n) => readTeam(youths(n)).numbers === null)).toEqual([false, true]);
    expect(new Set(few.map((c) => rivalStyle(c).style)).size).toBe(4);
  });
});

describe('nenhuma resposta serve para quase todo mundo', () => {
  it('nos 160 clubes e em cada faixa do ranking', () => {
    const styles = REAL_CLUBS.map((c) => rivalStyle(c).style);
    spreadOut(styles, 0.2);
    for (const [from, to] of [[0, 30], [30, 60], [60, 100], [100, 160]]) spreadOut(styles.slice(from, to), 0.15);
  });

  it('depois de temporadas de aposentadoria, com jovens no lugar', () => {
    const draw = dealer(11);
    const aged = REAL_CLUBS.flatMap((club) => [1, 2, 3, 4, 5].map((n) => {
      const gone = new Set([0, 1, 2, 3, 4].map((i) => [draw(), i]).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, i]) => i));
      return five(club).map((p, i) => (gone.has(i)
        ? buildPlayer({ id: `youth-${club.id}-apos-${n}-${p.id}`, nick: p.nick, nationality: p.nationality, age: 20, role: p.role, overall: p.overall - 3, clubId: club.id, isStarter: true }) : p));
    }));
    spreadOut(aged.map((list) => readTeam(list).style), 0.15);
  });

  it('no mix e na academia do Solo, em que cada jovem joga onde sobrou vaga', () => {
    const draw = dealer(7);
    const mixes = Array.from({ length: 600 }, () => {
      const crowd = ACADEMY_PROSPECTS_POOL.map((p) => [draw(), p] as const).sort((a, b) => a[0] - b[0]).slice(0, 5);
      return readRival(crowd.map(([, p], i) => unit(p, { id: `rival-${p.id}`, role: PLAYER_ROLES[i] })));
    });
    expect(mixes.every((r) => r.numbers === null)).toBe(true);
    spreadOut(mixes.map((r) => r.style));
  });

  it('nas casas do Ultimate', () => {
    // Oitocentos elencos: em 120, o sorteio sozinho já anda quatro pontos para cada lado.
    const battles = Array.from({ length: 200 }, (_, i) => U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed: i + 1 })).flatMap((s) => s.squadBattles);
    spreadOut(battles.map((b) => U.readSquad(b.squad).style), 0.15);
  });
});
