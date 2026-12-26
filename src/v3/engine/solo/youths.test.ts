import { describe, expect, it } from 'vitest';
import { ACADEMY_PROSPECTS_POOL, ALL_CLUBS, isRealPlayer, PLAYER_ROLES } from '../../data/realTeams.ts';
import { playerPhoto } from '../../data/playerPhotos.ts';
import { chooseSoloAction, createSoloCareer, createSoloMatch, getSoloFixture } from './soloCareer.ts';
import type { SoloCareerState } from './types.ts';
import { academyFive, youthNicks } from './youths.ts';

const nicksOf = (five: { nick: string }[]) => five.map((p) => p.nick);
const base = (seed: number): SoloCareerState => createSoloCareer({ nick: 'faísca', age: 17, role: 'ENTRY', archetype: 'AGRO_ENTRY', seed, startPath: 'ACADEMIA' });
/** Os dois quintetos de cada semana com jogo, sem o jogador. */
const weeks = (s: SoloCareerState) => Array.from({ length: 16 }, (_, i) => ({ ...s, week: i + 1 })).flatMap((w) => {
  const fixture = getSoloFixture(w);
  if (!fixture) return [];
  const { units } = createSoloMatch(w)!;
  return [{ rival: fixture.opponentId, duel: fixture.duel, ours: nicksOf(units.slice(0, 5)), theirs: nicksOf(units.slice(5)) }];
});

describe('a base de cada clube', () => {
  it('tem um jovem fictício por função, e nenhum nick se repete no circuito', () => {
    for (const seed of [1, 7, 99999]) for (let season = 1; season <= 8; season++) {
      const fives = ALL_CLUBS.map((c) => academyFive(c, season, seed));
      for (const five of fives) {
        expect(five.map((p) => p.role)).toEqual(PLAYER_ROLES);
        for (const p of five) expect(p.age).toBeGreaterThanOrEqual(16);
      }
      const nicks = fives.flatMap(nicksOf);
      expect(new Set(nicks).size).toBe(nicks.length);
    }
  });

  it('não usa o nome nem a foto de ninguém de verdade', () => {
    const prospects = new Set(ACADEMY_PROSPECTS_POOL.map((p) => p.nick));
    expect(youthNicks().filter((n) => isRealPlayer(n) || prospects.has(n) || playerPhoto(n))).toEqual([]);
  });

  it('troca parte do quinteto na virada da temporada, e quem fica envelhece um ano', () => {
    for (const club of ALL_CLUBS) {
      const [now, next] = [1, 2].map((season) => academyFive(club, season, 5));
      const stay = now.filter((p) => next.some((q) => q.id === p.id));
      expect([2, 3]).toContain(stay.length);
      for (const p of stay) expect(next.find((q) => q.id === p.id)).toMatchObject({ nick: p.nick, age: p.age + 1 });
    }
  });
});

describe('os colegas no Solo', () => {
  it('são os mesmos quatro toda semana, e cada academia rival tem os dela', () => {
    for (const seed of [1, 2, 3, 4]) {
      const games = weeks(base(seed));
      expect(games.length).toBeGreaterThan(8);
      expect(new Set(games.map((g) => g.ours.join())).size).toBe(1);
      const rivals = new Map<string, string>();
      for (const g of games.filter((x) => !x.duel)) {
        expect(rivals.get(g.rival) ?? g.theirs.join()).toBe(g.theirs.join());
        rivals.set(g.rival, g.theirs.join());
        expect(g.theirs.filter((n) => g.ours.includes(n))).toEqual([]);
      }
      expect(new Set(rivals.values()).size).toBe(rivals.size);
    }
  });

  it('mudam quando ele troca de clube', () => {
    const s = base(3);
    const other = s.clubs.find((c) => c.id !== s.contract!.clubId)!;
    expect(weeks({ ...s, contract: { ...s.contract!, clubId: other.id } })[0].ours).not.toEqual(weeks(s)[0].ours);
  });

  it('não mudam com o treino da semana', () => {
    const s = { ...base(3), week: 2 };
    const trained = chooseSoloAction(chooseSoloAction(s, 'DM_AIM'), 'TREINO_TATICO');
    expect(nicksOf(createSoloMatch(trained)!.units)).toEqual(nicksOf(createSoloMatch(s)!.units));
  });

  it('no mix continuam sendo quem apareceu na fila', () => {
    const { contract, ...rest } = base(1);
    expect(contract).not.toBeNull();
    const games = weeks({ ...rest, contract: null });
    expect(new Set(games.map((g) => g.ours.join())).size).toBeGreaterThan(5);
  });
});
