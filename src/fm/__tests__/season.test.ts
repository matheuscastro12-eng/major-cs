/** Simulações longas, em arquivo separado para o Vitest rodar em paralelo com engine.test.ts. */
import { describe, expect, it } from 'vitest';
import { SCENARIOS, advanceWeek, applyEventChoice, createNewCareer, openEvents, userRoster, userTeam } from '../index';
import type { CareerState } from '../index';
import { assertCareerInvariants } from './helpers';

function playSeason(state: CareerState, decide: boolean): CareerState {
  let current = state;
  const { season } = state;
  while (current.status === 'active' && current.season === season) {
    if (decide) for (const event of openEvents(current)) current = applyEventChoice(current, event.id, event.choices[0].id);
    current = advanceWeek(current);
    assertCareerInvariants(current);
  }
  return current;
}

describe('temporadas inteiras em todos os cenários', () => {
  it.each(SCENARIOS.map((s) => [s.id]))('%s sobrevive com e sem decisões do usuário', (scenarioId) => {
    for (const [seed, decide] of [[101, true], [202, false]] as const) {
      const end = playSeason(createNewCareer({ scenarioId, managerName: 'M', seed }), decide);
      expect(['season_over', 'fired']).toContain(end.status);
      // Um save de temporada completa precisa caber três vezes nos ~5 MB do localStorage.
      expect(JSON.stringify(end).length).toBeLessThan(900_000);
      if (end.status === 'fired') {
        expect(advanceWeek(end)).toBe(end);
        expect(end.pendingFixture).toBeNull();
      } else {
        expect(end.week).toBe(18);
        expect(end.majorChampionId).not.toBeNull();
      }
    }
  }, 20_000);

  it('a carreira continua: duas viradas de temporada com elenco, idade e calendário novos', () => {
    let state = createNewCareer({ scenarioId: 'pro_historic_2016', managerName: 'M', seed: 5 });
    const age = userRoster(state)[0].age;
    for (let year = 2016; year < 2018; year++) {
      state = playSeason(state, true);
      expect(state.status).toBe('season_over');
      state = advanceWeek(state);
      assertCareerInvariants(state);
      expect(state).toMatchObject({ season: year + 1, week: 1, status: 'active' });
      expect(state.pendingFixture).not.toBeNull();
    }
    expect(state.players[Object.keys(state.players).find((id) => id === 'sk2016__fallen') as string].age).toBeGreaterThan(age);
    expect(userTeam(state).rosterIds.length).toBeGreaterThanOrEqual(5);
    expect(state.seasons).toHaveLength(2);
  }, 20_000);
});
