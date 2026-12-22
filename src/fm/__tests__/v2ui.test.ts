import { isScenarioUnlocked, previewPlan } from '../monetization';
import { describe, expect, it } from 'vitest';
import { MAP_POOL } from '../../types';
import { createShowcaseRound, realTeams } from '../arena3d/showcase';
import { buildRoundTimeline } from '../arena3d/mapLayouts3d';
import { createNewCareer, userTeam } from '../index';

describe('escolha de clube', () => {
  it('lista 80 clubes em ordem de ranking', () => {
    const teams = realTeams();
    expect(teams).toHaveLength(80);
    expect(teams.map((t) => t.worldRank)).toEqual(teams.map((_, i) => i + 1));
  });

  it.each([0, 15, 40, 79])('assume o clube da posição %i e abre a temporada com ele', (index) => {
    const club = realTeams()[index];
    for (const scenarioId of ['club_title_race', 'club_rebuild'] as const) {
      const state = createNewCareer({ scenarioId, managerName: 'M', seed: 7, teamId: club.id });
      expect(userTeam(state).id).toBe(club.id);
      expect(userTeam(state).name).toBe(club.name);
      expect(Object.values(state.teams).filter((t) => t.isUser)).toHaveLength(1);
      expect(state.tournament?.entries.some((e) => e.teamId === club.id) ?? true).toBe(true);
    }
  });

  it('recusa clube inexistente e ignora teamId em cenário de time fixo', () => {
    expect(() => createNewCareer({ scenarioId: 'club_rebuild', managerName: 'M', seed: 1, teamId: 'nao_existe' })).toThrow();
    const base = createNewCareer({ scenarioId: 'fallen_giant', managerName: 'M', seed: 1 });
    expect(createNewCareer({ scenarioId: 'fallen_giant', managerName: 'M', seed: 1, teamId: realTeams()[0].id })).toEqual(base);
  });
});

describe('round de vitrine', () => {
  it.each(MAP_POOL)('%s: plant, tiroteio e times reais, sempre igual para a mesma take', (map) => {
    const shot = createShowcaseRound(map);
    expect(shot.teams.map((t) => t.worldRank)).toEqual([1, 2]);
    expect(shot.round.planted).toBe(true);
    expect(shot.round.kills.length).toBeGreaterThanOrEqual(5);
    expect(buildRoundTimeline(map, shot.round).duration).toBeGreaterThan(5);
    expect(createShowcaseRound(map).round).toEqual(shot.round);
    expect(createShowcaseRound(map, 1).round).not.toEqual(shot.round);
  });
});

describe('modo de clube no plano gratuito', () => {
  it('assumir um clube real nunca depende do Pro', () => {
    const free = previewPlan('free');
    expect(isScenarioUnlocked(free, 'club_title_race')).toBe(true);
    expect(isScenarioUnlocked(free, 'club_rebuild')).toBe(true);
    expect(isScenarioUnlocked(free, 'pro_bankrupt_giant')).toBe(false);
  });
});
