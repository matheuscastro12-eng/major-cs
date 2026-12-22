import { beforeAll, describe, expect, it } from 'vitest';
import { MAP_POOL } from '../../types';
import {
  DEFAULT_PLAN, FRAMES_PER_ROUND, MAP_GEOMETRY, PLANS, SCENARIOS, STORY_LIBRARY, TIMEOUT_DURATION, advanceWeek, applyEventChoice, applyVetoStep,
  assignScout, autoCompleteVeto, buildSeriesResult, buildSquad, callTacticalTimeout, canUse, challengeScore, completeMatchAndUpdateCareer,
  createLiveMatch, createMemoryStorage, createNewCareer, createRng, createVeto, decodeSeed, deleteSaveSlot, dressingRoom, eligibleEvents, encodeSeed,
  evaluateOffer, exportShareCardData, finalizeSigning, hydrateRealWorld, isScenarioUnlocked, listSaveSlots, loadCareerFromSlot, openEvents,
  prepareMatch, previewPlan, promoteProspect, releasePlayer, roundsToWin, runBootcamp, saveCareerToSlot, setPlayerRole, sideForRound,
  simulateNextRound, simulatePendingMatch, simulateToEnd, startNegotiation, submitOffer, swapStarter, teamIdOf, togglePreview, updateTacticalPlan,
  updateTraining, userRoster, userTeam, visibleOvr, weeklyChallengeSeed,
} from '../index';
import type { CareerState, InboxEvent, LiveMatchState, ShareCardKind, TimeoutCallType } from '../index';
import { distance } from '../mapGeometry';
import { stageStory } from '../narrative';
import { assertCareerInvariants, assertCleanData, deepFreeze } from './helpers';

const career = (scenarioId: CareerState['scenarioId'], seed = 2026): CareerState => createNewCareer({ scenarioId, managerName: 'Matheus', seed });
const average = (values: number[]): number => values.reduce((s, v) => s + v, 0) / values.length;
const moraleOf = (state: CareerState): number => average(userRoster(state).map((p) => p.morale));

function liveMatch(state: CareerState, seed: number, mapId: (typeof MAP_POOL)[number] = 'mirage'): LiveMatchState {
  const [a, b] = [state.rankingIds[10], state.rankingIds[11]].map((id) => buildSquad(state, id));
  return createLiveMatch(a, b, mapId, DEFAULT_PLAN, createRng(seed), true);
}

let base: CareerState;
beforeAll(() => { base = deepFreeze(career('fallen_giant')); });

describe('mundo real de 2026', () => {
  const world = hydrateRealWorld(createRng(1));

  it('hidrata 80 times e 400 jogadores sem campo quebrado', () => {
    expect(Object.keys(world.teams)).toHaveLength(80);
    expect(Object.keys(world.players)).toHaveLength(400);
    assertCleanData(world);
    expect(Object.values(world.teams).map((t) => t.worldRank).sort((a, b) => a - b)).toEqual(Array.from({ length: 80 }, (_, i) => i + 1));
    for (const team of Object.values(world.teams)) {
      expect(team.logoUrl).toMatch(/^(https?:\/\/|\/)/);
      expect(team.rosterIds).toHaveLength(5);
      const roles = team.rosterIds.map((id) => world.players[id].role);
      expect(roles).toContain('IGL');
      expect(roles).toContain('AWP');
    }
    for (const p of Object.values(world.players)) {
      expect(['SA', 'EU', 'CIS', 'NA', 'ASIA']).toContain(p.region);
      expect(p.age).toBeGreaterThanOrEqual(16);
      expect(p.age).toBeLessThanOrEqual(45);
      expect(p.contract.salary).toBeGreaterThan(0);
      expect(Object.keys(p.relationships)).toHaveLength(4);
    }
  });

  it('usa idade e foto reais e corrige a inflação de ligas fracas', () => {
    const byNick = (nick: string) => Object.values(world.players).find((p) => p.nick === nick);
    expect(byNick('ZywOo')).toMatchObject({ age: 26, role: 'AWP', country: 'fr' });
    expect(byNick('ZywOo')?.photoUrl).toMatch(/^https:/);
    const strength = (from: number, to: number): number => average(Object.values(world.teams)
      .filter((t) => t.worldRank >= from && t.worldRank <= to).flatMap((t) => t.rosterIds.map((id) => world.players[id].ovr)));
    expect(strength(1, 10)).toBeGreaterThan(strength(35, 45) + 4);
    expect(strength(35, 45)).toBeGreaterThan(strength(71, 80) + 1);
  });
});

describe('criação de carreira', () => {
  it.each(SCENARIOS.map((s) => [s.id]))('cenário %s nasce jogável', (id) => {
    const state = career(id);
    assertCareerInvariants(state);
    const team = userTeam(state);
    expect(team.isUser).toBe(true);
    expect(team.rosterIds).toHaveLength(5);
    expect(state.calendar.map((e) => e.week)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(state.pendingFixture).toMatchObject({ stage: 'open_qualifier', isUserMatch: true });
    expect(state.pendingFixture?.teamIds[0]).toBe(team.id);
    expect(openEvents(state).length).toBeGreaterThanOrEqual(2);
    expect(state.feed.length).toBeGreaterThanOrEqual(3);
    expect(state.scouts).toHaveLength(3);
    expect(state.academy).toHaveLength(2);
    expect(team.sponsors).toHaveLength(2);
  });

  it('BR Last Dance reúne os cinco sem duplicar ninguém', () => {
    const state = career('br_last_dance');
    expect(userRoster(state).map((p) => p.nick).sort()).toEqual(['FalleN', 'TACO', 'coldzera', 'fer', 'fnx']);
    for (const nick of ['FalleN', 'fer', 'coldzera', 'TACO', 'fnx']) {
      expect(Object.values(state.players).filter((p) => p.nick.toLowerCase() === nick.toLowerCase())).toHaveLength(1);
    }
  });

  it('respeita nome, tag e usa o padrão quando vierem vazios', () => {
    const named = createNewCareer({ scenarioId: 'open_qualifier', customOrgName: '  Trovão  ', customOrgTag: 'trv', managerName: ' ', seed: 1 });
    expect(userTeam(named)).toMatchObject({ name: 'Trovão', tag: 'TRV' });
    expect(named.managerName).toBe('Técnico');
  });

  it('Desafio Semanal é idêntico para todos na mesma seed e muda com ela', () => {
    expect(career('weekly_challenge', 77)).toEqual(career('weekly_challenge', 77));
    expect(career('weekly_challenge', 77).twist).not.toBeNull();
    const teams = new Set([1, 2, 3, 4, 5, 6].map((seed) => career('weekly_challenge', seed).userTeamId));
    expect(teams.size).toBeGreaterThan(1);
  });

  it('mesma seed e mesmas decisões levam ao mesmo futuro', () => {
    const play = (): CareerState => {
      let state = career('weekly_challenge', 9);
      const [event] = openEvents(state);
      state = applyEventChoice(state, event.id, event.choices[0].id);
      return advanceWeek(advanceWeek(state));
    };
    expect(play()).toEqual(play());
  });

  it('a seed semanal vira na segunda-feira e o código do card volta para a mesma seed', () => {
    const at = (iso: string): number => weeklyChallengeSeed(new Date(iso));
    expect(at('2026-12-21T00:00:00Z')).toBe(at('2026-12-27T23:59:59Z'));
    expect(at('2026-12-27T23:59:59Z')).not.toBe(at('2026-12-28T00:00:00Z'));
    expect(at('2026-12-31T12:00:00Z')).toBe(at('2027-01-03T12:00:00Z')); // semana ISO atravessa o ano
    for (const seed of [0, 1, 123456789, 0xffffffff]) expect(decodeSeed(encodeSeed(seed))).toBe(seed);
    expect(decodeSeed('RTM-ZZZZZZZ')).toBeNull();
    expect(decodeSeed('qualquer coisa')).toBeNull();
  });
});

describe('motor narrativo', () => {
  /** Estado editado à mão para forçar uma situação. */
  const tweak = (edit: (draft: CareerState) => void): CareerState => {
    const draft = structuredClone(base) as CareerState;
    draft.inbox = [];
    edit(draft);
    return draft;
  };
  const stageIn = (state: CareerState, id: string, subject: string | null = null): InboxEvent => {
    const event = stageStory(state, id, subject, createRng(5));
    if (!event) throw new Error(`${id} não coube no estado`);
    return event;
  };
  const ids = (state: CareerState): string[] => eligibleEvents(state).map((e) => e.templateId);

  it('tem mais de 30 histórias, com ids únicos e todas as categorias', () => {
    expect(STORY_LIBRARY.length).toBeGreaterThanOrEqual(30);
    expect(new Set(STORY_LIBRARY.map((t) => t.id)).size).toBe(STORY_LIBRARY.length);
    expect(new Set(STORY_LIBRARY.map((t) => t.category)).size).toBe(8);
  });

  it('a situação do time decide quais histórias cabem', () => {
    const calm = tweak((d) => { userRoster(d).forEach((p) => { p.morale = 70; p.fatigue = 5; }); userTeam(d).boardConfidence = 60; });
    expect(ids(calm)).not.toContain('mutiny');
    expect(ids(calm)).not.toContain('payroll');
    expect(ids(calm)).not.toContain('board_ultimatum');

    expect(ids(tweak((d) => userRoster(d).forEach((p) => { p.morale = 25; })))).toContain('mutiny');
    expect(ids(tweak((d) => userRoster(d).forEach((p) => { p.fatigue = 80; })))).toContain('burnout');
    expect(ids(tweak((d) => { userTeam(d).boardConfidence = 20; }))).toContain('board_ultimatum');
    const broke = ids(tweak((d) => { userTeam(d).budget = 1_000; }));
    expect(broke).toEqual(expect.arrayContaining(['payroll', 'sponsor_ultimatum']));
    const star = tweak((d) => {
      const p = userRoster(d)[0];
      Object.assign(p, { ego: 90, ovr: 90, potential: 90, seasonStats: { ...p.seasonStats, maps: 5, ratingSum: 7 } });
    });
    expect(ids(star)).toEqual(expect.arrayContaining(['buyout_bid', 'star_demands', 'viral_clip']));
  });

  it('escolhas mudam moral, caixa, diretoria e feed de verdade, uma única vez', () => {
    const state = tweak((d) => userRoster(d).forEach((p) => { p.morale = 25; }));
    const mutiny = stageIn(state, 'mutiny');
    deepFreeze(state);

    const listened = applyEventChoice(state, mutiny.id, 'listen');
    expect(moraleOf(listened)).toBeCloseTo(moraleOf(state) + 10);
    expect(userTeam(listened).chemistry).toBeCloseTo(userTeam(state).chemistry + 5);
    expect(listened.feed.length).toBe(state.feed.length + 1);
    expect(listened.inbox.find((e) => e.id === mutiny.id)).toMatchObject({ resolvedChoiceId: 'listen' });

    const paid = applyEventChoice(state, mutiny.id, 'bonus');
    expect(userTeam(paid).budget).toBeLessThan(userTeam(state).budget);
    expect(paid.finances[0].amount).toBeLessThan(0);

    expect(applyEventChoice(listened, mutiny.id, 'bonus')).toBe(listened);
    expect(applyEventChoice(state, mutiny.id, 'inexistente')).toBe(state);
    expect(applyEventChoice(state, 'evt_nada', 'listen')).toBe(state);
  });

  it('vender a estrela leva o jogador embora, paga e repõe o time', () => {
    const state = tweak((d) => { Object.assign(userRoster(d)[0], { ego: 90, ovr: 90, potential: 90 }); });
    const bid = stageIn(state, 'buyout_bid');
    const next = applyEventChoice(state, bid.id, 'sell');
    const sold = bid.subjectId as string;
    expect(userTeam(next).rosterIds).not.toContain(sold);
    expect(teamIdOf(next, sold)).not.toBeNull();
    expect(userTeam(next).budget).toBeGreaterThan(userTeam(state).budget);
    assertCareerInvariants(next);
  });

  it('promessa vira cobrança: o encadeamento volta semanas depois', () => {
    const state = tweak((d) => { Object.assign(userRoster(d)[0], { ego: 95, ovr: 92, potential: 92 }); });
    const demand = stageIn(state, 'star_demands');
    let next = applyEventChoice(state, demand.id, 'grant');
    expect(next.followUps).toHaveLength(1);
    for (let i = 0; i < 3; i++) next = advanceWeek(next);
    expect(next.inbox.some((e) => e.templateId === 'star_bill')).toBe(true);
  });

  it('ignorar um dilema crítico cobra o preço quando o prazo vence', () => {
    const state = tweak((d) => { userTeam(d).budget = 1_000; });
    const event = stageIn(state, 'payroll');
    let next = advanceWeek(state);
    next = advanceWeek(next);
    const expired = next.inbox.find((e) => e.id === event.id);
    expect(expired?.resolvedChoiceId).toBe('ignored');
    expect(expired?.outcomeSummary).toMatch(/diretoria/i);
  });

  it('toda história tem saída: cada escolha de cada cena mantém a carreira válida', () => {
    const worlds = [
      tweak((d) => {
        const [a, b, c, d1, e] = userRoster(d);
        Object.assign(a, { ego: 95, ovr: 90, potential: 90, form: 30, professionalism: 30, age: 31, fatigue: 90, composure: 30, seasonStats: { ...a.seasonStats, maps: 4, ratingSum: 6 } });
        a.relationships[b.id] = -80; b.relationships[a.id] = -80;
        c.relationships[d1.id] = 90; d1.relationships[c.id] = 90; c.form = 20;
        Object.assign(d1, { role: d1.role === 'Entry' ? 'Lurker' : 'Entry', igl: 80 });
        Object.assign(e, { region: 'NA', loyalty: 20, contract: { ...e.contract, salary: 800, endSeason: d.season } });
        [a.country, b.country, c.country, d1.country] = ['fr', 'de', 'br', 'us'];
        const team = userTeam(d);
        Object.assign(team, { budget: 900, boardConfidence: 20, chemistry: 40, region: 'SA', tier: 3 });
        d.week = 11; d.jetlag = 60; d.lastBootcampWeek = 10;
        for (const p of userRoster(d)) p.morale = 20;
        for (const prospect of d.academy) { prospect.readiness = 90; d.players[prospect.playerId].age = 16; d.players[prospect.playerId].potential = 95; }
        d.history = [0, 1].map(() => ({ season: d.season, week: 10, stage: 'rmr', label: 'x', opponentId: d.rankingIds[0], won: false, mapsWon: [0, 2], mapScores: [], mvpId: a.id }));
      }),
      tweak((d) => {
        for (const p of userRoster(d)) Object.assign(p, { morale: 90, fatigue: 10 });
        Object.assign(userTeam(d), { boardConfidence: 95, chemistry: 90, fanHype: 80 });
        userRoster(d)[0].age = 33;
      }),
    ];
    const staged = new Set<string>();
    for (const world of worlds) {
      const bench = world.freeAgentIds[0];
      userTeam(world).rosterIds.push(bench);
      world.freeAgentIds = world.freeAgentIds.slice(1);
      world.players[bench].morale = 30;
      const [first] = userTeam(world).rosterIds;
      for (const template of STORY_LIBRARY) {
        const state = structuredClone(world);
        const event = stageStory(state, template.id, template.id === 'bench_deadline' ? bench : first, createRng(3));
        if (!event) continue;
        staged.add(template.id);
        expect(event.choices.length).toBeGreaterThanOrEqual(2);
        expect(`${event.title}${event.headline}${event.body}`).not.toMatch(/undefined|NaN|\[object/);
        for (const choice of event.choices) {
          const next = applyEventChoice(state, event.id, choice.id);
          assertCareerInvariants(next);
          expect(next.inbox.find((e) => e.id === event.id)?.outcomeSummary).toBeTruthy();
          expect(choice.effects.length + (choice.gamble ? 1 : 0)).toBeGreaterThan(0);
        }
      }
    }
    expect(STORY_LIBRARY.map((t) => t.id).filter((id) => !staged.has(id))).toEqual([]);
  });
});

describe('veto', () => {
  const squads = (): Parameters<typeof autoCompleteVeto>[1] => [buildSquad(base, base.rankingIds[0]), buildSquad(base, base.rankingIds[1])];

  it.each([[1, 1], [3, 3], [5, 5]] as const)('MD%i termina com %i mapa(s) sem repetição', (bestOf, count) => {
    const veto = autoCompleteVeto(createVeto(bestOf, ['a', 'b']), squads());
    expect(veto.done).toBe(true);
    expect(veto.maps).toHaveLength(count);
    expect(new Set(veto.steps.map((s) => s.map)).size).toBe(7);
    expect(veto.maps[count - 1].pickedBy).toBeNull();
  });

  it('é interativo: aplica o ban, recusa mapa repetido e devolve a vez', () => {
    const start = createVeto(3, ['a', 'b']);
    const banned = applyVetoStep(start, 'nuke');
    expect(banned.remaining).not.toContain('nuke');
    expect(applyVetoStep(banned, 'nuke')).toBe(banned);
    const back = autoCompleteVeto(banned, squads(), 1);
    expect(back.steps[back.current].slot).toBe(0);
    expect(start.remaining).toHaveLength(7);
  });
});

describe('geometria tática', () => {
  it.each(MAP_POOL.map((m) => [m]))('%s: tudo dentro do radar e rotas só por corredores que existem', (mapId) => {
    const map = MAP_GEOMETRY[mapId];
    const linked = new Set(map.links.flatMap((l) => [`${l.from}>${l.to}`, `${l.to}>${l.from}`]));
    for (const node of Object.values(map.nodes)) {
      expect(node.x - node.radius).toBeGreaterThanOrEqual(0);
      expect(node.x + node.radius).toBeLessThanOrEqual(100);
      expect(node.y - node.radius).toBeGreaterThanOrEqual(0);
      expect(node.y + node.radius).toBeLessThanOrEqual(100);
      expect(map.links.some((l) => l.from === node.id || l.to === node.id)).toBe(true);
    }
    for (const link of map.links) expect(map.nodes[link.from] && map.nodes[link.to]).toBeTruthy();
    for (const site of ['A', 'B'] as const) {
      for (const route of map.tRoutes[site]) {
        expect(route[0]).toBe(map.spawns.T);
        expect(route[route.length - 1]).toBe(map.sites[site]);
        route.slice(1).forEach((id, i) => expect(linked).toContain(`${route[i]}>${id}`));
      }
    }
    for (const id of Object.values(map.ctHolds).flat()) expect(map.nodes[id]).toBeDefined();
    expect(map.nodes[map.mid]).toBeDefined();
  });
});

describe('partida ao vivo', () => {
  it('MR12 completo: placar, radar, kills e estatística contam a mesma história', () => {
    const start = deepFreeze(liveMatch(base, 11));
    const match = simulateToEnd(start);
    expect(start.rounds).toHaveLength(0);
    assertCleanData(match);
    expect(match.status).toBe('finished');
    expect(match.score[0] + match.score[1]).toBe(match.rounds.length);
    expect(Math.max(...match.score)).toBe(roundsToWin(match.overtimes));
    expect(match.scoreboard).toHaveLength(10);
    expect(match.scoreboard.map((r) => r.playerId)).toContain(match.mvpId);

    for (const round of match.rounds) {
      expect(round.frames).toHaveLength(FRAMES_PER_ROUND);
      const victims = new Set<string>();
      round.frames.forEach((frame, index) => {
        expect(frame.players).toHaveLength(10);
        for (const p of frame.players) {
          for (const v of [p.x, p.y]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
          expect(p.angle).toBeGreaterThanOrEqual(0);
          expect(p.angle).toBeLessThan(360);
          // Ninguém teleporta: no máximo ~metade do mapa entre dois keyframes.
          if (index > 0) expect(distance(p, round.frames[index - 1].players.find((o) => o.playerId === p.playerId) ?? p)).toBeLessThan(62);
        }
        for (const kill of frame.kills) {
          expect(victims.has(kill.killerId)).toBe(false); // morto não mata
          expect(victims.has(kill.victimId)).toBe(false);
          victims.add(kill.victimId);
          expect(frame.players.find((p) => p.playerId === kill.victimId)).toMatchObject({ alive: false, x: kill.victimX, y: kill.victimY });
        }
        for (const p of frame.players) expect(p.alive).toBe(!victims.has(p.playerId));
      });
      expect(victims.size).toBe(round.kills.length);
      if (round.reason === 'bomb_defused' || round.reason === 'bomb_exploded') expect(round.planted).toBe(true);
      if (round.reason === 'bomb_exploded') expect(round.winnerSide).toBe('T');
      if (round.reason === 'bomb_defused' || round.reason === 'time_expired') expect(round.winnerSide).toBe('CT');
    }

    const total = (key: 'kills' | 'deaths' | 'openingKills' | 'openingDeaths'): number => match.scoreboard.reduce((s, r) => s + r[key], 0);
    expect(total('kills')).toBe(match.rounds.reduce((s, r) => s + r.kills.length, 0));
    expect(total('kills')).toBe(total('deaths'));
    expect(total('openingKills')).toBe(total('openingDeaths'));
    for (const row of match.scoreboard) {
      expect(row.rounds).toBe(match.rounds.length);
      expect(row.headshots).toBeLessThanOrEqual(row.kills);
      expect(row.kast).toBeLessThanOrEqual(100);
      expect(row.damage).toBeLessThanOrEqual(500 * row.rounds);
    }
    expect(simulateNextRound(match)).toBe(match);
  });

  it('prorrogação MR3 quando empata em 12 a 12, com lados corretos', () => {
    let overtime: LiveMatchState | null = null;
    for (let seed = 0; seed < 120 && !overtime; seed++) {
      const match = simulateToEnd(liveMatch(base, seed, MAP_POOL[seed % 7]));
      if (match.overtimes > 0) overtime = match;
    }
    expect(overtime).not.toBeNull();
    const match = overtime as LiveMatchState;
    expect(match.rounds[23].score).toEqual([12, 12]);
    expect(Math.max(...match.score)).toBe(13 + match.overtimes * 3);
    expect(match.rounds.length).toBeGreaterThanOrEqual(28);

    const sides = Array.from({ length: 36 }, (_, i) => sideForRound('CT', i + 1));
    expect(sides.slice(0, 12).every((s) => s === 'CT') && sides.slice(12, 24).every((s) => s === 'T')).toBe(true);
    expect(sides.slice(24, 27)).toEqual(['T', 'T', 'T']);
    expect(sides.slice(27, 33).every((s) => s === 'CT')).toBe(true);
    expect(sides.slice(33, 36)).toEqual(['T', 'T', 'T']);
  });

  it('economia segue o CS: pistol sem primária e loss bonus que cresce', () => {
    const match = simulateToEnd(liveMatch(base, 3));
    expect(match.rounds[0].buys).toEqual(['pistol', 'pistol']);
    if (match.rounds[12]) expect(match.rounds[12].buys).toEqual(['pistol', 'pistol']);
    const primary = ['mac10', 'mp9', 'galil', 'famas', 'ak47', 'm4a1s', 'awp'];
    expect(match.rounds[0].frames[0].players.some((p) => primary.includes(p.weapon))).toBe(false);
    for (const round of match.rounds) round.buys.forEach((buy, i) => { if (buy === 'full') expect(round.equipment[i]).toBeGreaterThan(12_000); });
    let state = liveMatch(base, 3);
    for (let i = 0; i < 11; i++) {
      const losses = state.teams.map((t) => t.lossCount);
      state = simulateNextRound(state);
      const loser = state.rounds[i].winner === 0 ? 1 : 0;
      expect(state.teams[loser].lossCount).toBe(Math.min(4, losses[loser] + 1));
      for (const team of state.teams) for (const p of team.players) expect(p.money).toBeLessThanOrEqual(16_000);
    }
  });

  it.each(['calm_tilt', 'anti_strat', 'pace_switch', 'force_gamble'] as TimeoutCallType[])('timeout %s altera a partida por 3 rounds', (type) => {
    let match = liveMatch(base, 21);
    for (let i = 0; i < 5; i++) match = simulateNextRound(match);
    match = { ...match, teams: [{ ...match.teams[0], players: match.teams[0].players.map((p) => ({ ...p, tilt: 70 })) }, match.teams[1]] };
    deepFreeze(match);
    const called = callTacticalTimeout(match, type);
    expect(called.accepted).toBe(true);
    expect(called.match.timeouts[0]).toMatchObject({ slot: 0, type, beforeRound: 6 });
    expect(called.message).not.toMatch(/\{star\}/);
    expect(called.match.teams[0].timeoutsLeft).toBe(1);
    const tilt = (m: LiveMatchState): number => average(m.teams[0].players.map((p) => p.tilt));
    expect(tilt(called.match)).toBe(type === 'calm_tilt' ? 40 : 64);
    expect(called.match.effects[0]).toMatchObject({ type, roundsLeft: TIMEOUT_DURATION, targetId: type === 'anti_strat' ? expect.any(String) : null });

    expect(callTacticalTimeout(called.match, type)).toMatchObject({ accepted: false, match: called.match });
    let after = simulateNextRound(called.match);
    expect(after.effects.find((e) => e.slot === 0)?.roundsLeft).toBe(2);
    after = simulateNextRound(simulateNextRound(after));
    expect(after.effects.some((e) => e.slot === 0)).toBe(false);
    const second = callTacticalTimeout(after, type);
    expect(second.accepted).toBe(true);
    expect(callTacticalTimeout(simulateNextRound(second.match), type).message).toMatch(/Sem pausas/);
  });

  it('o melhor time vence bem mais, e a estatística média é realista', () => {
    const strong = buildSquad(base, base.rankingIds[0]);
    const weak = buildSquad(base, base.rankingIds[40]);
    const rng = createRng(8);
    const matches = Array.from({ length: 60 }, (_, i) => simulateToEnd(createLiveMatch(strong, weak, MAP_POOL[i % 7], DEFAULT_PLAN, rng)));
    expect(matches.filter((m) => m.winner === 0).length).toBeGreaterThan(48);
    const rows = matches.flatMap((m) => m.scoreboard);
    expect(average(rows.map((r) => r.rating))).toBeGreaterThan(0.9);
    expect(average(rows.map((r) => r.rating))).toBeLessThan(1.12);
    expect(average(rows.map((r) => r.adr))).toBeGreaterThan(65);
    expect(average(rows.map((r) => r.adr))).toBeLessThan(92);
  });
});

describe('scouting', () => {
  it('a névoa só diminui, sempre contém a verdade e termina no valor exato', () => {
    const target = base.players[base.teams[base.rankingIds[4]].rosterIds[0]];
    const [low, high] = visibleOvr(base, target.id);
    expect(high - low).toBeGreaterThanOrEqual(12);

    const assigned = assignScout(base, 'scout_1', { kind: 'player', playerId: target.id });
    expect(assigned.ok).toBe(true);
    let state = assigned.state;
    expect(state.reports[target.id].personality).toBeNull();
    for (let week = 0; week < 6; week++) {
      const before = state.reports[target.id];
      state = advanceWeek(state);
      const after = state.reports[target.id];
      const real = state.players[target.id];
      expect(after.uncertainty).toBeLessThanOrEqual(before.uncertainty);
      expect(after.ovrRange[0]).toBeLessThanOrEqual(real.ovr);
      expect(after.ovrRange[1]).toBeGreaterThanOrEqual(real.ovr);
      expect(after.ovrRange[1] - after.ovrRange[0]).toBeLessThanOrEqual(before.ovrRange[1] - before.ovrRange[0]);
      expect(after.potentialRange[0]).toBeLessThanOrEqual(real.potential);
      expect(after.potentialRange[1]).toBeGreaterThanOrEqual(real.potential);
    }
    const final = state.reports[target.id];
    expect(final.uncertainty).toBe(0);
    expect(final.ovrRange).toEqual([state.players[target.id].ovr, state.players[target.id].ovr]);
    expect(final.personality?.ego).toBe(state.players[target.id].ego);
  });

  it('varredura por região descobre nomes novos dela e cobra a viagem', () => {
    const state = assignScout(base, 'scout_2', { kind: 'region', region: 'SA' }).state;
    const next = advanceWeek(advanceWeek(state));
    const reports = Object.values(next.reports);
    expect(reports.length).toBeGreaterThanOrEqual(2);
    expect(reports.every((r) => r.region === 'SA' && r.uncertainty < 1)).toBe(true);
    expect(next.finances.some((f) => f.label === 'Viagens de olheiros' && f.amount < 0)).toBe(true);
    expect(assignScout(base, 'scout_99', null).ok).toBe(false);
  });
});

describe('negociação', () => {
  const agentId = (): string => {
    const id = base.freeAgentIds.find((x) => base.players[x].ovr <= 78 && startNegotiation(base, x).session);
    if (!id) throw new Error('Sem free agent negociável');
    return id;
  };

  it('oferecer o que o agente pede sempre fecha, e a assinatura muda o elenco', () => {
    const opened = startNegotiation(base, agentId());
    const session = opened.session!;
    const accepted = submitOffer(opened.state, session.id, session.demand);
    expect(accepted.session?.status).toBe('accepted');
    const starter = userTeam(base).rosterIds[4];
    const signed = finalizeSigning(accepted.state, session.id, starter);
    expect(signed.ok).toBe(true);
    const roster = userTeam(signed.state).rosterIds;
    expect(roster[4]).toBe(session.playerId);
    expect(roster[5]).toBe(starter);
    expect(signed.state.players[session.playerId].contract.salary).toBe(session.demand.salary);
    expect(signed.state.freeAgentIds).not.toContain(session.playerId);
    assertCareerInvariants(signed.state);
    expect(finalizeSigning(signed.state, session.id).ok).toBe(false);

    const benched = swapStarter(signed.state, session.playerId, starter);
    expect(userTeam(benched.state).rosterIds[4]).toBe(starter);
    const released = releasePlayer(benched.state, session.playerId);
    expect(released.ok).toBe(true);
    expect(releasePlayer(released.state, starter).ok).toBe(false);
  });

  it('proposta média gera contraproposta aceitável; ofensa derruba a conversa', () => {
    const opened = startNegotiation(base, agentId());
    const session = opened.session!;
    const countered = submitOffer(opened.state, session.id, { ...session.demand, salary: Math.round(session.demand.salary * 0.62) });
    expect(countered.session?.status).toBe('open');
    expect(countered.session!.patience).toBeLessThan(session.patience);
    expect(submitOffer(countered.state, session.id, countered.session!.demand).session?.status).toBe('accepted');

    let result = opened;
    for (let i = 0; i < 6 && result.session?.status === 'open'; i++) {
      result = submitOffer(result.state, session.id, { salary: 100, buyout: 9_000_000, majorBonus: 0, promisedRole: 'IGL', seasons: 1 });
    }
    expect(result.session?.status).toBe('collapsed');
    expect(result.session?.patience).toBe(0);
    expect(startNegotiation(result.state, session.playerId).ok).toBe(false);
    expect(submitOffer(opened.state, session.id, { ...session.demand, salary: NaN }).ok).toBe(false);
  });

  it('mais salário nunca piora a proposta, para nenhum perfil', () => {
    for (const id of base.freeAgentIds.slice(0, 25)) {
      const player = base.players[id];
      let previous = -1;
      for (let salary = 500; salary < 60_000; salary += 2_500) {
        const score = evaluateOffer(player, { salary, buyout: 100_000, majorBonus: 5_000, promisedRole: player.role, seasons: 2 }, { kind: 'free_agent', userRank: 60, currentRank: 70 });
        expect(score).toBeGreaterThanOrEqual(previous);
        previous = score;
      }
    }
  });

  it('contratar de outro clube paga a multa e o vendedor se recompõe; sem caixa, não assina', () => {
    const rich = structuredClone(base) as CareerState;
    userTeam(rich).budget = 50_000_000;
    const sellerId = rich.rankingIds.find((id) => id !== rich.userTeamId && rich.teams[id].worldRank > 70) as string;
    const target = rich.teams[sellerId].rosterIds.find((id) => startNegotiation(rich, id).session) as string;
    const opened = startNegotiation(rich, target);
    const agreed = submitOffer(opened.state, opened.session!.id, opened.session!.demand);
    const signed = finalizeSigning(agreed.state, opened.session!.id);
    expect(signed.ok).toBe(true);
    expect(userTeam(signed.state).budget).toBe(50_000_000 - opened.session!.transferFee);
    expect(signed.state.teams[sellerId].rosterIds).toHaveLength(5);
    assertCareerInvariants(signed.state);

    const poor = structuredClone(agreed.state) as CareerState;
    userTeam(poor).budget = 0;
    expect(finalizeSigning(poor, opened.session!.id)).toMatchObject({ ok: false, state: poor });
  });
});

describe('academy', () => {
  it('garotos têm de 16 a 18 anos e potencial escondido em um intervalo', () => {
    for (const prospect of base.academy) {
      const player = base.players[prospect.playerId];
      expect(player.age).toBeGreaterThanOrEqual(16);
      expect(player.age).toBeLessThanOrEqual(18);
      expect(prospect.potentialRange[0]).toBeLessThanOrEqual(player.potential);
      expect(prospect.potentialRange[1]).toBeGreaterThanOrEqual(player.potential);
      expect(prospect.potentialRange[1] - prospect.potentialRange[0]).toBeGreaterThan(8);
    }
  });

  it('promove para o banco ou no lugar de um titular', () => {
    const [first, second] = base.academy.map((a) => a.playerId);
    const starter = userTeam(base).rosterIds[2];
    const benched = promoteProspect(base, first);
    expect(userTeam(benched.state).rosterIds[5]).toBe(first);
    const started = promoteProspect(benched.state, second, starter);
    expect(userTeam(started.state).rosterIds[2]).toBe(second);
    expect(userTeam(started.state).rosterIds).toContain(starter);
    expect(started.state.academy).toHaveLength(0);
    assertCareerInvariants(started.state);
    expect(promoteProspect(started.state, first).ok).toBe(false);
    expect(promoteProspect(base, first, 'ninguém').ok).toBe(false);
  });
});

describe('decisões do técnico', () => {
  it('leitura do vestiário acha dupla, panelinha, rixa e quem ficou isolado', () => {
    const state = structuredClone(base) as CareerState;
    const [a, b, c, d, e] = userRoster(state);
    const bond = (x: typeof a, y: typeof a, value: number): void => { x.relationships[y.id] = value; y.relationships[x.id] = value; };
    for (const [x, y] of [[a, b], [a, c], [b, c]]) bond(x, y, 70);
    for (const x of [a, b, c]) { bond(x, d, 10); bond(x, e, -40); }
    bond(d, e, 0);
    const room = dressingRoom(userRoster(state));
    expect(room.cliques).toEqual([[a.id, b.id, c.id]]);
    expect(room.duos).toHaveLength(3);
    expect(room.feuds).toHaveLength(3);
    expect(room.isolatedIds).toEqual([e.id]);
    for (const x of [a, b, c]) bond(x, d, 60);
    expect(dressingRoom(userRoster(state)).cliques).toEqual([[a.id, b.id, c.id, d.id]]);
  });

  it('plano, treino, função e bootcamp mudam o time', () => {
    const planned = updateTacticalPlan(base, { pace: 'slow', utilityUsage: 400 });
    expect(planned.plan).toMatchObject({ pace: 'slow', utilityUsage: 100, siteFocus: base.plan.siteFocus });

    const trained = updateTraining(base, { intensity: 'hard', mapFocus: 'nuke' });
    const week = advanceWeek(trained);
    expect(userTeam(week).mapMastery.nuke).toBeGreaterThan(userTeam(base).mapMastery.nuke);

    const player = userRoster(base).find((p) => p.role === 'Support' || p.role === 'Lurker' || p.role === 'StarRifler')!;
    const switched = setPlayerRole(base, player.id, 'Entry');
    expect(switched.state.players[player.id]).toMatchObject({ role: 'Entry', contract: { promisedRole: player.contract.promisedRole } });
    expect(eligibleEvents(switched.state).map((e) => e.templateId)).toContain('broken_promise');

    const options = { location: 'home', intensity: 'brutal', mapFocus: 'train' } as const;
    expect(runBootcamp(base, options).ok).toBe(false); // há jogo oficial na semana
    const free: CareerState = { ...base, pendingFixture: null };
    const camp = runBootcamp(free, options);
    expect(camp.ok).toBe(true);
    expect(userTeam(camp.state).mapMastery.train).toBeGreaterThan(userTeam(base).mapMastery.train);
    expect(average(userRoster(camp.state).map((p) => p.fatigue))).toBeGreaterThan(average(userRoster(base).map((p) => p.fatigue)));
    expect(userTeam(camp.state).budget).toBeLessThan(userTeam(base).budget);
    expect(runBootcamp(camp.state, options).ok).toBe(false);
  });
});

describe('fluxo de partida na carreira', () => {
  it('veto, mapas ao vivo e resultado atualizam stats, ranking, inbox e feed', () => {
    const briefing = prepareMatch(base)!;
    const veto = autoCompleteVeto(createVeto(briefing.bestOf, briefing.fixture.teamIds), briefing.squads);
    const rng = createRng(4);
    const played: LiveMatchState[] = [];
    const wins = [0, 0];
    for (const { map } of veto.maps) {
      if (Math.max(...wins) === Math.ceil(briefing.bestOf / 2)) break;
      const match = simulateToEnd(createLiveMatch(...briefing.squads, map, base.plan, rng, briefing.isLan));
      wins[match.winner!]++;
      played.push(match);
    }
    const result = buildSeriesResult(briefing.fixture.id, briefing.bestOf, played);
    const next = completeMatchAndUpdateCareer(base, result);
    assertCareerInvariants(next);
    expect(next.history).toHaveLength(1);
    expect(next.pendingFixture?.id).not.toBe(briefing.fixture.id);
    for (const p of userRoster(next)) expect(p.seasonStats.maps).toBe(played.length);
    expect(next.tournament?.fixtures.filter((f) => f.round === 1).every((f) => f.winnerId !== null)).toBe(true);
    expect(userTeam(next).vrsPoints).not.toBe(userTeam(base).vrsPoints);
    expect(next.inbox[0].templateId).toMatch(/^press_/);
    expect(next.feed.length).toBeGreaterThan(base.feed.length);
    expect(() => completeMatchAndUpdateCareer(next, result)).toThrow();
    // Nenhum keyframe pode vazar para o save.
    expect(JSON.stringify(next)).not.toContain('"frames"');
  });
});

describe('planos e saves', () => {
  it('Free joga completo; Pro libera conteúdo, nunca vantagem', () => {
    const free = previewPlan('free');
    expect(PLANS.free.features.unlockedScenarios).toHaveLength(4);
    expect(isScenarioUnlocked(free, 'pro_historic_2016')).toBe(false);
    expect(canUse(free, 'databaseEditor')).toBe(false);
    const pro = togglePreview(free);
    expect(pro).toEqual({ plan: 'pro_monthly', source: 'preview' });
    expect(isScenarioUnlocked(pro, 'pro_bankrupt_giant')).toBe(true);
    expect(canUse(pro, 'rankedWeekly')).toBe(true);
    expect(togglePreview(pro)).toEqual(free);
    expect([PLANS.pro_monthly.priceBRL, PLANS.founder_lifetime.priceBRL]).toEqual([14.9, 79.9]);
  });

  it('salva, lista, carrega idêntico, respeita limite e apaga', () => {
    const storage = createMemoryStorage();
    expect(saveCareerToSlot('a', base, { storage }).ok).toBe(true);
    expect(loadCareerFromSlot('a', storage)).toEqual(base);
    // Continuar do save precisa dar no mesmo que nunca ter fechado o navegador.
    expect(advanceWeek(loadCareerFromSlot('a', storage)!)).toEqual(advanceWeek(base));
    saveCareerToSlot('b', base, { storage });
    saveCareerToSlot('c', base, { storage });
    expect(saveCareerToSlot('d', base, { storage }).ok).toBe(false);
    expect(saveCareerToSlot('a', base, { storage, label: 'De novo' }).ok).toBe(true);
    expect(saveCareerToSlot('d', base, { storage, tier: previewPlan('founder_lifetime') }).ok).toBe(true);
    expect(listSaveSlots(storage).map((s) => s.slotId)).toEqual(['d', 'a', 'c', 'b']);
    deleteSaveSlot('a', storage);
    expect(loadCareerFromSlot('a', storage)).toBeNull();
    expect(listSaveSlots(storage)).toHaveLength(3);
  });

  it('save corrompido vira null e disco cheio vira mensagem', () => {
    const storage = createMemoryStorage();
    storage.setItem('rtm2:slot:x', '{quebrado');
    storage.setItem('rtm2:slot:y', '{"version":1}');
    storage.setItem('rtm2:slots', 'lixo');
    expect(loadCareerFromSlot('x', storage)).toBeNull();
    expect(loadCareerFromSlot('y', storage)).toBeNull();
    expect(listSaveSlots(storage)).toEqual([]);
    const full = { ...createMemoryStorage(), setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(saveCareerToSlot('z', base, { storage: full }).ok).toBe(false);
  });
});

describe('temporada completa', () => {
  it('18 semanas até o fim do Major, com o usuário decidindo e jogando', () => {
    let state = career('br_last_dance', 31);
    const stages = new Set<string>();
    for (let week = 1; week <= 18; week++) {
      expect(state.week).toBe(week);
      for (const event of openEvents(state)) state = applyEventChoice(state, event.id, event.choices[week % event.choices.length].id);
      while (state.pendingFixture) {
        stages.add(state.pendingFixture.stage);
        const played = simulatePendingMatch(state);
        expect(played.result).not.toBeNull();
        state = played.state;
      }
      state = advanceWeek(state);
      assertCareerInvariants(state);
    }
    expect(state.status).toBe('season_over');
    expect(stages.has('open_qualifier') && stages.has('regional_league')).toBe(true);
    expect(state.majorChampionId).not.toBeNull();
    expect(state.teams[state.majorChampionId!].trophies.some((t) => t.tier === 'major')).toBe(true);
    expect(state.seasons).toHaveLength(1);
    expect(challengeScore(state)).toBeGreaterThan(0);
    for (const kind of ['breaking_news', 'major_champion', 'locker_room_drama', 'sacked', 'weekly_challenge'] as ShareCardKind[]) {
      const card = exportShareCardData(state, kind);
      assertCleanData(card);
      expect(card.headline.length).toBeGreaterThan(5);
      expect(decodeSeed(card.seedCode)).toBe(31);
    }
  });
});
