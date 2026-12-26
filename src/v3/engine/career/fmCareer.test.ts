import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../data/maps.ts';
import { playById } from '../../data/plays.ts';
import { RADAR_POINTS } from '../../data/radarPoints.ts';
import {
  ACADEMY_PROSPECTS_POOL, createCustomClub, FREE_AGENTS, getAllRealPlayers, getClubById, PLAYER_ROLES, REAL_CLUBS,
} from '../../data/realTeams.ts';
import {
  BRAZIL_JOURNEY_MILESTONES, getActiveTournamentForWeek, getEligibleTournamentsForClub, SEASON_CALENDAR, VENUE_THEMES,
} from '../../data/tournaments.ts';
import type { MapId, MapMeta, TeamStyle } from '../../types.ts';
import { counterOf, matchupPp, TEAM_STYLES } from '../coach.ts';
import {
  advanceCareerWeek, answerInboxMessage, chosenAnswer, computeFmTeamRating, computeMajorStickerMoney, createFmCareer, estimateFmWinProbability, finishFmCareerMatch,
  generateOpponentHeatmap, getCurrentVenueTheme, getDepth, getNextFmOpponent, getUserClub, getMapPlaybook, movePlay, orderedStarters, playCast, playSpotsNow, resolveFmSidePlan,
  setFmSidePlan, studyRival, hireOrUpgradeStaff, launchScoutingMission, loanFeeK,
  migrateFmCareer, negotiateContractRenewal, openDemoReview, promoteAcademyProspect, renewalAskFor, rivalStyle, selectAntiStrat, runWeeklySchedule, setPreviewVenueTheme, setTrainingFocus,
  signFreeAgent, startEuropeBootcamp, startFmCareerMatch, stepFmVeto, submitTransferBid, toggleStarterStatus, transferAskK,
} from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { playSeries, playWeek } from './depth/testKit.ts';

/** Só as chaves: prova que o arquivo existe sem carregar nada. */
const logoFiles = Object.keys(import.meta.glob('/public/logos/*', { query: '?url' }));
const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });

const journey = () => createFmCareer('custom', {
  careerMode: 'BRASIL_MAJOR',
  customClub: { name: 'Brasa Esports', tag: 'BRS', region: 'BR/SA', primaryColor: '#FF6A1A', secondaryColor: '#151922' },
});
const rich = (s: FmCareerState, balanceK = 5000): FmCareerState => ({
  ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, balanceK } : c)),
});
const advance = (s: FmCareerState, weeks: number) => {
  let next = s;
  for (let i = 0; i < weeks; i++) next = advanceCareerWeek(next);
  return next;
};
function expectHealthy(s: FmCareerState) {
  expect(s.clubs).toHaveLength(REAL_CLUBS.length);
  expect(s.clubs.map((c) => c.vrsRank)).toEqual(s.clubs.map((_, i) => i + 1));
  const ids = [...s.clubs.flatMap((c) => c.players), ...s.freeAgents, ...s.academy].map((p) => p.id);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  for (const c of s.clubs) {
    expect([c.id, c.players.filter((p) => p.isStarter).length]).toEqual([c.id, 5]);
    for (const p of c.players) {
      expect(p.clubId).toBe(c.id);
      for (const v of [p.overall, p.morale, p.fatigue, ...p.attributes]) expect(v).toBeGreaterThanOrEqual(0);
      expect(p.overall).toBeLessThanOrEqual(p.potential);
    }
  }
  const club = getUserClub(s);
  expect(s.finances.balanceK).toBe(club.balanceK);
  expect(s.finances.monthlyPayrollK).toBe(club.players.reduce((sum, p) => sum + p.salaryK, 0));
}

describe('banco de clubes reais', () => {
  it('tem 160 clubes, 16/20/124 por tier, em ordem de VRS', () => {
    expect([1, 2, 3].map((t) => REAL_CLUBS.filter((c) => c.tier === t).length)).toEqual([16, 20, 124]);
    expect(REAL_CLUBS.map((c) => c.vrsRank)).toEqual(REAL_CLUBS.map((_, i) => i + 1));
    expect(new Set(REAL_CLUBS.map((c) => c.id)).size).toBe(160);
    expect(getClubById('furia')?.name).toBe('FURIA');
  });

  it('cada clube tem um titular por função, um jovem e logo que existe em public/', () => {
    for (const c of REAL_CLUBS) {
      expect([c.id, c.players.filter((p) => p.isStarter).map((p) => p.role).sort()]).toEqual([c.id, [...PLAYER_ROLES].sort()]);
      expect(c.players.filter((p) => !p.isStarter && p.academy)).toHaveLength(1);
      if (c.logoUrl) expect(logoFiles).toContain(`/public${c.logoUrl}`);
      for (const id of MAP_IDS) expect(c.mapWinrates[id]).toBeGreaterThan(0);
    }
  });

  it('ninguém aparece em dois lugares, e os números ficam na faixa', () => {
    const everyone = [...getAllRealPlayers(), ...ACADEMY_PROSPECTS_POOL];
    const nicks = everyone.map((p) => p.nick.toLowerCase());
    expect(nicks.filter((n, i) => nicks.indexOf(n) !== i)).toEqual([]);
    for (const p of getAllRealPlayers()) {
      expect(p.overall).toBeGreaterThanOrEqual(60);
      expect(p.overall).toBeLessThanOrEqual(96);
      expect(p.potential).toBeGreaterThanOrEqual(p.overall);
      expect(p.potential).toBeLessThanOrEqual(97);
      expect(p.nationality).toMatch(/^[A-Z]{2}$/);
    }
  });

  it('agentes livres não têm multa, e a maioria é do Brasil; a base U-19 tem peso BR', () => {
    expect(FREE_AGENTS.filter((p) => p.nationality === 'BR').length).toBeGreaterThanOrEqual(18);
    for (const p of FREE_AGENTS) expect(p).toMatchObject({ buyoutK: 0, contractMonths: 0 });
    expect(ACADEMY_PROSPECTS_POOL.length).toBeGreaterThanOrEqual(25);
    expect(ACADEMY_PROSPECTS_POOL.filter((p) => p.nationality === 'BR').length).toBeGreaterThanOrEqual(12);
    expect(new Set(ACADEMY_PROSPECTS_POOL.map((p) => p.region)).size).toBe(5);
    for (const p of ACADEMY_PROSPECTS_POOL) {
      expect(p.age).toBeGreaterThanOrEqual(16);
      expect(p.age).toBeLessThanOrEqual(19);
      expect(p.potential).toBeGreaterThanOrEqual(84);
      expect(p.potential).toBeLessThanOrEqual(94);
    }
  });

  it('clube próprio nasce completo em qualquer região', () => {
    for (const region of ['BR/SA', 'EU', 'CIS', 'NA', 'ASIA'] as const) {
      const club = createCustomClub('Teste', 'TST', region, { primary: '#fff', secondary: '#000' });
      expect(club.players.filter((p) => p.isStarter).map((p) => p.role)).toEqual(PLAYER_ROLES);
      expect(club).toMatchObject({ region, tier: 3 });
    }
  });
});

describe('calendário', () => {
  it('tem 26 semanas, quinze temas, três Majors em duas fases e pausa', () => {
    expect(SEASON_CALENDAR).toHaveLength(26);
    expect(Object.keys(VENUE_THEMES)).toHaveLength(15);
    const events = SEASON_CALENDAR.flatMap((w) => w.tournaments);
    expect(new Set(events.map((t) => t.id)).size).toBe(events.length);
    expect(events.filter((t) => t.kind === 'MAJOR').map((t) => t.majorStage)).toEqual(
      ['CHALLENGERS', 'LEGENDS', 'CHALLENGERS', 'LEGENDS', 'CHALLENGERS', 'LEGENDS'],
    );
    expect(events.some((t) => t.kind === 'PAUSA')).toBe(true);
    expect(BRAZIL_JOURNEY_MILESTONES.length).toBeGreaterThan(4);
  });

  it('todo clube, de qualquer região e posição, tem torneio fora da pausa e do mata-mata do Major', () => {
    for (const { week, tournaments } of SEASON_CALENDAR) {
      if (tournaments.some((t) => t.kind === 'PAUSA')) continue;
      for (const region of ['BR/SA', 'EU', 'CIS', 'NA', 'ASIA'] as const) {
        for (let rank = 1; rank <= 40; rank++) {
          const list = getEligibleTournamentsForClub(rank <= 15 ? 1 : rank <= 27 ? 2 : 3, rank, week, false, region);
          expect([week, region, rank, list.length > 0]).toEqual([week, region, rank, true]);
        }
      }
    }
  });

  it('a Jornada Brasil começa na cena BR, não na Europa', () => {
    const names = getEligibleTournamentsForClub(3, 40, 1, true).map((t) => t.name);
    expect(names).toContain('CCT South America Series 1');
    expect(names.filter((n) => n.startsWith('CCT Europe'))).toEqual([]);
  });
});

describe('save da carreira', () => {
  it('carreira de antes de um escudo entrar no jogo abre com o escudo de hoje, e o resto fica igual', () => {
    const s = createFmCareer('100thieves'), bare = { ...s, clubs: s.clubs.map((c) => ({ ...c, logoUrl: undefined })) };
    expect(getClubById('100thieves', migrateFmCareer(bare).clubs)!.logoUrl).toBe('/logos/100thieves.webp');
    expect(migrateFmCareer(bare)).toEqual(s);
    expect(migrateFmCareer(journey()).clubs.find((c) => c.tag === 'BRS')!.logoUrl).toBeUndefined();
  });

  it('abre com clube real sem alterar o banco original', () => {
    const before = structuredClone(REAL_CLUBS);
    const s = createFmCareer('furia');
    expectHealthy(s);
    expectHealthy(advance(s, 3));
    expect(REAL_CLUBS).toEqual(before);
    expect(s).toMatchObject({ careerMode: 'GLOBAL', week: 1, brazilMilestones: [] });
    expect(() => createFmCareer('inexistente')).toThrow();
  });

  it('Jornada Brasil: clube próprio entra no meio da base do ranking, com elenco tirado dos agentes livres', () => {
    const s = journey();
    expectHealthy(s);
    const { vrsRank, vrsPoints } = getUserClub(s);
    expect(vrsRank).toBeGreaterThan(90);
    expect(s.clubs.filter((c) => c.vrsRank > vrsRank && c.vrsPoints > vrsPoints)).toEqual([]);
    expect(getUserClub(s).players.filter((p) => p.isStarter).every((p) => p.nationality === 'BR')).toBe(true);
    expect(s.brazilMilestones).toHaveLength(BRAZIL_JOURNEY_MILESTONES.length);
    expect(getActiveTournamentForWeek(s)?.tier).toBe(3);
  });

  it('não tem nada de carta, pack ou foil', () => {
    expect(JSON.stringify(advance(journey(), 6))).not.toMatch(/rarity|foil|unopenedPacks|"PACK"|collection|serial":"#/i);
  });

  it('sobrevive a duas temporadas em clubes de tiers diferentes, de forma determinística', () => {
    for (const id of ['vitality', 'pain', 'galorys']) {
      const end = advance(createFmCareer(id), 52);
      expectHealthy(end);
      expect(end).toMatchObject({ season: 3, week: 1 });
      expect(end.matchHistory.length).toBeGreaterThan(40);
    }
    expect(advance(journey(), 10)).toEqual(advance(journey(), 10));
  });

  it('o save passa por JSON sem perder nada', () => {
    const s = startFmCareerMatch(advance(createFmCareer('mibr'), 2));
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('semana, treino e bootcamp', () => {
  it('a cada quatro semanas entra patrocínio e sai folha', () => {
    const s = advance(createFmCareer('pain'), 4);
    const month = s.finances.ledger.filter((l) => l.week === 5 && ['PATROCINIO', 'FOLHA'].includes(l.category));
    expect(month.map((l) => Math.sign(l.amountK)).sort()).toEqual([-1, 1]);
  });

  it('a semana puxa tudo para o meio: ninguém gruda no teto nem no chão', () => {
    const extreme = (v: number) => {
      const s = setTrainingFocus(createFmCareer('furia'), 'DESCANSO');
      return {
        ...s, weeklyPlan: { ...s.weeklyPlan, proficiency: { utility: v, retake: v, antiEco: v } },
        clubs: s.clubs.map((c) => (c.id === s.userClubId ? {
          ...c, players: c.players.map((p) => ({ ...p, morale: v, fatigue: v })),
          mapWinrates: Object.fromEntries(MAP_IDS.map((id) => [id, v ? 88 : 22])) as typeof c.mapWinrates,
        } : c)),
      };
    };
    const read = (s: FmCareerState) => {
      const c = getUserClub(s), avg = (values: number[]) => values.reduce((x, y) => x + y, 0) / values.length;
      return { morale: avg(c.players.map((p) => p.morale)), fatigue: avg(c.players.map((p) => p.fatigue)), maps: avg(Object.values(c.mapWinrates)), retake: s.weeklyPlan.proficiency.retake };
    };
    const later = (s: FmCareerState) => read(Array.from({ length: 6 }).reduce<FmCareerState>((n) => advanceCareerWeek(n), s));
    const [high, low] = [later(extreme(100)), later(extreme(0))];
    expect(high.morale - low.morale).toBeLessThan(70);
    expect(high.fatigue).toBeLessThan(40);
    // Quem ganha quase tudo segura um pouco mais do domínio.
    expect(high.maps).toBeLessThan(86);
    expect(low.maps).toBeGreaterThan(24);
    expect(high.retake).toBeLessThan(85);
    expect(low.retake).toBe(0);
  });

  it('treino vale uma vez por semana e mexe no alvo', () => {
    const s = journey();
    const before = getUserClub(s);
    const train = (focus: Parameters<typeof setTrainingFocus>[1]) => runWeeklySchedule(setTrainingFocus(s, focus, 'de_nuke'));
    const map = train('MAPA');
    expect(getUserClub(map).mapWinrates.de_nuke).toBeGreaterThan(before.mapWinrates.de_nuke);
    expect(runWeeklySchedule(map)).toBe(map);
    expect(train('RETAKE').weeklyPlan.proficiency.retake).toBeGreaterThan(s.weeklyPlan.proficiency.retake);
    const rest = train('DESCANSO');
    getUserClub(rest).players.forEach((p, i) => expect(p.fatigue).toBeLessThanOrEqual(before.players[i].fatigue));
  });

  it('bootcamp custa 45 mil, dura duas semanas, sobe os sete mapas e entra em espera', () => {
    const s = journey();
    const started = startEuropeBootcamp(s);
    expect(getUserClub(started).balanceK).toBe(getUserClub(s).balanceK - 45);
    expect(startEuropeBootcamp(started)).toBe(started);
    const done = advance(started, 2);
    const idle = advance(s, 2);
    expect(done.europeBootcamp).toMatchObject({ activeWeeks: 0, totalCompleted: 1 });
    expect(done.europeBootcamp.cooldownWeeks).toBeGreaterThan(0);
    const total = (x: FmCareerState) => MAP_IDS.reduce((sum, id) => sum + getUserClub(x).mapWinrates[id], 0);
    expect(total(done)).toBeGreaterThan(total(idle) + 20);
    expect(done.brazilMilestones.find((m) => m.id === 'bootcamp-europa')?.completed).toBe(true);
    expect(startEuropeBootcamp(rich(s, 44)).europeBootcamp.activeWeeks).toBe(0);
  });
});

describe('demo e anti-strat', () => {
  it('os pontos do radar batem com os metadados dos mapas', () => {
    for (const id of MAP_IDS) {
      for (const [name, { rx, ry }] of Object.entries(metaFiles[`/public/maps3d/${id}_meta.json`].landmarks)) {
        expect(RADAR_POINTS[id][name][0]).toBeCloseTo(rx, 2);
        expect(RADAR_POINTS[id][name][1]).toBeCloseTo(ry, 2);
      }
    }
  });

  it.each(MAP_IDS)('%s: heatmap dentro do radar, taxas que somam 100 e 3 a 4 opções', (mapId) => {
    const club = getClubById('spirit')!;
    const low = generateOpponentHeatmap(club, mapId, 0);
    const high = generateOpponentHeatmap(club, mapId, 5);
    expect(low).toEqual(generateOpponentHeatmap(club, mapId, 0));
    expect(high.points.length).toBeGreaterThan(low.points.length);
    expect(high.confidencePct).toBeGreaterThan(low.confidencePct);
    for (const map of [low, high]) {
      for (const rates of [map.attackRates, map.defenseRates]) expect(rates.A + rates.MID + rates.B).toBe(100);
      expect(new Set(map.points.map((p) => p.zone))).toEqual(new Set(['A', 'MID', 'B']));
      for (const p of map.points) for (const v of [p.rx, p.ry, p.weight]) expect(v >= 0 && v <= 1).toBe(true);
      expect(map.options.length).toBeGreaterThanOrEqual(3);
      expect(map.options.length).toBeLessThanOrEqual(4);
    }
  });

  it('a resposta ensaiada vale em todo mapa da série, no valor de cada um', () => {
    const s = journey();
    const option = s.demoReview!.options[0];
    const picked = selectAntiStrat(s, option.id);
    const answerIn = (map?: MapId) => startFmCareerMatch(picked, map).liveMatch!.prep!.find((c) => c.id === 'answer')!;
    const rival = getNextFmOpponent(picked)!;
    expect(chosenAnswer(picked, rival, s.demoReview!.mapId)).toMatchObject({ id: option.id, card: answerIn() });
    const otherMap = MAP_IDS.find((id) => id !== s.demoReview!.mapId)!;
    const same = openDemoReview(picked, otherMap).demoReview!;
    expect(chosenAnswer(picked, rival, otherMap)).toMatchObject({ id: same.selectedAntiStratId, card: answerIn(otherMap) });
    expect(answerIn(otherMap).pp).toBeGreaterThan(0);
    expect(selectAntiStrat(s, 'nada')).toBe(s);
  });
});

describe('mercado', () => {
  it('renovação: aceita no pedido, contrapropõe perto e recusa longe', () => {
    const s = createFmCareer('vitality');
    const player = getUserClub(s).players[1];
    const ask = renewalAskFor(s, player, 24);
    const yes = negotiateContractRenewal(s, player.id, ask, 24);
    expect(yes.negotiations[0]).toMatchObject({ status: 'ACEITA' });
    expect(getUserClub(yes).players[1]).toMatchObject({ salaryK: ask, contractMonths: 24 });
    expectHealthy(yes);
    expect(negotiateContractRenewal(s, player.id, Math.ceil(ask * 0.85), 24).negotiations[0]).toMatchObject({ status: 'CONTRAPROPOSTA', counterK: ask });
    expect(negotiateContractRenewal(s, player.id, 1, 24).negotiations[0].status).toBe('RECUSADA');
    expect(negotiateContractRenewal(s, player.id, ask, 60)).toBe(s);
  });

  it('agente livre chega sem taxa e sai da lista', () => {
    const s = journey();
    const target = s.freeAgents.find((p) => p.nick === 'coldzera')!;
    const signed = signFreeAgent(s, target.id, 30, 12);
    expect(signed.negotiations[0].status).toBe('ACEITA');
    expect(getUserClub(signed).balanceK).toBe(getUserClub(s).balanceK);
    expect(getUserClub(signed).players.find((p) => p.id === target.id)).toMatchObject({ isStarter: false, contractMonths: 12 });
    expect(signed.freeAgents.some((p) => p.id === target.id)).toBe(false);
    expectHealthy(signed);
    const swapped = toggleStarterStatus(signed, target.id);
    expect(getUserClub(swapped).players.find((p) => p.id === target.id)?.isStarter).toBe(true);
    expectHealthy(swapped);
  });

  it('compra: aceita no preço, contrapropõe, recusa e respeita o caixa', () => {
    const s = rich(createFmCareer('legacy'));
    const seller = getClubById('mibr', s.clubs)!;
    const target = seller.players[2];
    const ask = transferAskK(seller, target);
    const bid = (cashK: number, state = s) => submitTransferBid(state, 'mibr', target.id, { type: 'COMPRA', cashK });
    const bought = bid(ask);
    expect(bought.negotiations[0].status).toBe('ACEITA');
    expect(getUserClub(bought).balanceK).toBe(5000 - ask);
    expect(getClubById('mibr', bought.clubs)!.balanceK).toBe(seller.balanceK + ask);
    expectHealthy(bought);
    expect(bid(Math.ceil(ask * 0.8)).negotiations[0]).toMatchObject({ status: 'CONTRAPROPOSTA', counterK: ask });
    expect(bid(1).negotiations[0].status).toBe('RECUSADA');
    expect(getUserClub(bid(ask, rich(s, 10))).balanceK).toBe(10);
  });

  it('troca e empréstimo movem os dois lados, e o emprestado volta', () => {
    const s = rich(createFmCareer('legacy'));
    const [mine] = getUserClub(s).players;
    const swap = submitTransferBid(s, 'mibr', 'mibr-insani', { type: 'TROCA', cashK: 3000, swapPlayerId: mine.id });
    expect(swap.negotiations[0].status).toBe('ACEITA');
    expect(getClubById('mibr', swap.clubs)!.players.some((p) => p.id === mine.id)).toBe(true);
    expectHealthy(swap);

    const youth = getClubById('mibr', s.clubs)!.players.find((p) => !p.isStarter)!;
    const loan = submitTransferBid(s, 'mibr', youth.id, { type: 'EMPRESTIMO', cashK: loanFeeK(youth) });
    expect(getUserClub(loan).players.some((p) => p.id === youth.id)).toBe(true);
    expect(submitTransferBid(s, 'mibr', 'mibr-insani', { type: 'EMPRESTIMO', cashK: 900 }).negotiations[0].status).toBe('RECUSADA');
    const back = advance(loan, 13);
    expect(getUserClub(back).players.some((p) => p.id === youth.id)).toBe(false);
    expect(getClubById('mibr', back.clubs)!.players.some((p) => p.id === youth.id)).toBe(true);
    expectHealthy(back);
  });

  it('estrela do topo não desce para o fim do ranking', () => {
    const star = getClubById('spirit')!.players.find((p) => p.nick === 'donk')!;
    const s = submitTransferBid(rich(journey(), 99999), 'spirit', star.id, { type: 'COMPRA', cashK: 90000 });
    expect(s.negotiations[0].status).toBe('RECUSADA');
  });
});

describe('comissão e base', () => {
  it('contrata, sobe de nível e cobra na folha', () => {
    const s = rich(journey());
    const one = hireOrUpgradeStaff(s, 'PSICOLOGO');
    const two = hireOrUpgradeStaff(one, 'PSICOLOGO');
    expect(two.staff).toHaveLength(1);
    expect(two.staff[0].level).toBe(2);
    expect(two.finances.monthlyStaffK).toBeGreaterThan(one.finances.monthlyStaffK);
    expect(startFmCareerMatch(two).liveMatch!.psychologistLevel).toBe(2);
    const max = Array.from({ length: 9 }).reduce<FmCareerState>((x) => hireOrUpgradeStaff(x, 'PSICOLOGO'), s);
    expect(max.staff[0].level).toBe(5);
    const poor = rich(s, 0);
    expect(hireOrUpgradeStaff(poor, 'PSICOLOGO')).toBe(poor);
  });

  it('missão revela prospectos, e o promovido vai para o banco', () => {
    const s = rich(journey());
    const sent = launchScoutingMission(s, 'BR/SA');
    expect(launchScoutingMission(sent, 'BR/SA')).toBe(sent);
    const back = advance(sent, 3);
    expect(back.academy.length).toBeGreaterThan(s.academy.length);
    expect(back.inbox.some((m) => m.from === 'OLHEIRO')).toBe(true);
    const up = promoteAcademyProspect(back, back.academy[0].id);
    expect(getUserClub(up).players.at(-1)).toMatchObject({ id: back.academy[0].id, isStarter: false });
    expectHealthy(up);
  });
});

describe('caixa de entrada', () => {
  /** Carta de um save antigo, com os efeitos escritos na própria escolha. */
  const letter = (s: FmCareerState, playerId?: string): FmCareerState => ({ ...s, inbox: [{
    id: 'msg-x', from: playerId ? 'JOGADOR' : 'IMPRENSA', senderName: 'x', subject: 'x', body: '', season: 1, week: 1, read: false, answered: false, ...(playerId && { playerId }),
    choices: [{ id: 'a', label: 'a', moraleDelta: 3, chemistryDelta: 2, boardDelta: 4, responseSummary: 'feito' }],
  }, ...s.inbox] });

  it('resposta aplica os deltas uma vez e guarda o resumo', () => {
    const s = letter(journey());
    const [message] = s.inbox;
    const [choice] = message.choices;
    const after = answerInboxMessage(s, message.id, choice.id);
    expect(after.inbox.find((m) => m.id === message.id)).toMatchObject({ answered: true, read: true, answerSummary: choice.responseSummary });
    expect(after.board.confidence).toBe(s.board.confidence + choice.boardDelta);
    expect(after.chemistry).toBe(s.chemistry + choice.chemistryDelta);
    getUserClub(after).players.forEach((p, i) =>
      expect(p.morale).toBe(Math.min(100, getUserClub(s).players[i].morale + choice.moraleDelta)));
    expect(answerInboxMessage(after, message.id, choice.id)).toBe(after);
  });

  it('conversa com jogador mexe só na moral dele', () => {
    const s = letter(journey(), getUserClub(journey()).players[2].id);
    const [message] = s.inbox;
    const after = answerInboxMessage(s, message.id, message.choices[0].id);
    const changed = getUserClub(after).players.filter((p, i) => p.morale !== getUserClub(s).players[i].morale);
    expect(changed.map((p) => p.id)).toEqual([message.playerId]);
  });

  it('save novo abre com cinco cartas: duas conversas e três informes do staff', () => {
    const s = createFmCareer('furia');
    expect(s.inbox.map((m) => m.from)).toEqual(['DIRETORIA', 'JOGADOR', 'TECNICO', 'TECNICO', 'TORNEIO']);
    expect(s.inbox.filter((m) => m.choices.length).map((m) => m.choices.map((c) => c.id))).toEqual([['TITULO', 'JOVENS', 'JOGO_A_JOGO'], ['LIVRE', 'MEIO', 'PROTOCOLO']]);
    const scout = s.inbox.find((m) => m.kind === 'SCOUT')!;
    expect(scout).toMatchObject({ opponentId: s.nextOpponentId, mapId: s.demoReview!.mapId, link: 'DEMO' });
    expect(scout.body).toContain(`${s.demoReview!.confidencePct}% de confiança`);
    const board = s.inbox[0];
    const after = answerInboxMessage(s, board.id, 'JOGO_A_JOGO');
    expect(after.board.confidence).toBe(s.board.confidence - 4);
    expect(answerInboxMessage(after, board.id, 'JOGO_A_JOGO')).toBe(after);
    expect(after.inbox.filter((m) => !m.answered && m.choices.length)).toHaveLength(1);
  });

  it('coletiva abre quando o jogo rende assunto, e não toda semana', () => {
    const weeks = 12;
    const { press } = getDepth(advance(journey(), weeks));
    expect(press.length).toBeGreaterThan(0);
    expect(press.length).toBeLessThan(weeks);
  });
});

describe('prancheta do treinador', () => {
  it('cada jogada tem os cinco titulares no lugar, e o que o técnico mudou sobrevive à troca de titular', () => {
    const s = createFmCareer('furia');
    const id = getMapPlaybook(s, 'de_nuke').plays.CT[0];
    const play = playById(id)!;
    const cast = playCast(s, play);
    expect(Object.values(cast).sort()).toEqual(orderedStarters(s).map((p) => p.id).sort());
    const moved = movePlay(s, id, 'IGL', { spot: 'Hell' });
    const swapped = toggleStarterStatus(moved, getUserClub(moved).players.find((p) => !p.isStarter)!.id);
    expect(playSpotsNow(play, getMapPlaybook(swapped, 'de_nuke')).IGL).toBe('Hell');
    expect(Object.values(playCast(swapped, play)).sort()).toEqual(orderedStarters(swapped).map((p) => p.id).sort());
    const slow = setFmSidePlan(moved, 'de_nuke', 'CT', { pace: 'LENTO' });
    expect([resolveFmSidePlan(slow, 'de_nuke', 'CT').pace, resolveFmSidePlan(slow, 'de_nuke', 'TR').pace]).toEqual(['LENTO', 'PADRAO']);
  });
});

describe('forma de jogar na simulação', () => {
  it('o estilo certo aumenta a chance e o errado diminui, mas só depois da demo', () => {
    // Contra quem joga o padrão não há estilo certo: procura um rival com cara própria.
    const s = REAL_CLUBS.map((c) => createFmCareer(c.id)).find((x) => getNextFmOpponent(x) && rivalStyle(getNextFmOpponent(x)!).style !== 'PADRAO')!;
    const rival = getNextFmOpponent(s)!;
    const map = s.selectedMapId;
    const playing = (pace: TeamStyle, seen: boolean) => {
      const base = seen ? studyRival(s) : s;
      return (['TR', 'CT'] as const).reduce((x, side) => setFmSidePlan(x, map, side, { pace }), base);
    };
    const home = rivalStyle(rival).style;
    const good = counterOf(home);
    const bad = TEAM_STYLES.find((x) => matchupPp(x, home) < 0)!;
    const chance = (pace: TeamStyle, seen: boolean, full = false) => estimateFmWinProbability(playing(pace, seen), map, full)!;
    expect(chance(good, true)).toBeGreaterThan(chance('PADRAO', true));
    expect(chance(bad, true)).toBeLessThan(chance('PADRAO', true));
    for (const x of TEAM_STYLES) expect(chance(x, false)).toBe(chance('PADRAO', false));
    // A simulação conta o confronto mesmo sem a demo.
    expect(chance(good, false, true)).toBeGreaterThan(chance('PADRAO', false, true));
  });
});

describe('partida da carreira e Major', () => {
  it('leva jogadores reais, arena e pressão; o resultado mexe em tudo uma vez só', () => {
    const s = createFmCareer('furia');
    const rio = advance(s, 11);
    expect(startFmCareerMatch(rio).liveMatch!.venueContext).toMatchObject({ venueId: 'rio', pressure: 'MAXIMA', event: 'IEM Rio', major: false });
    const live = startFmCareerMatch(s);
    // Só a final vale a taça, e é o mesmo sinal que abre a cerimônia.
    expect(live.liveMatch!.venueContext!.stakes).toBeUndefined();
    expect(live.liveMatch!.units.slice(0, 5).map((u) => u.nick)).toEqual(['FalleN', 'molodoy', 'YEKINDAR', 'KSCERATO', 'yuurih']);
    expect(live.liveMatch!.units.every((u) => (u.age ?? 0) > 15)).toBe(true);
    expect(advanceCareerWeek(live)).toBe(live);
    expect(finishFmCareerMatch(live, live.liveMatch!)).toBe(live);

    const first = playSeries(s, true);
    expect(first.liveMatch).toBeNull();
    expect(first.matchHistory[0]).toMatchObject({ result: 'V', bestOf: 3, scoreUser: 2, scoreOpponent: 0, playedLive: true });
    expect(first.finances.prizeMoneyK).toBe(0);
    const won = playWeek(first, true);
    expect(won.matchHistory[0].vrsDelta).toBeGreaterThan(0);
    expect(won.finances.prizeMoneyK).toBeGreaterThan(0);
    expect(won.board.confidence).toBeGreaterThan(s.board.confidence);
    expect(startFmCareerMatch(won)).toBe(won);
    expect(advanceCareerWeek(won).matchHistory).toEqual(won.matchHistory);
    expect(playWeek(s, false).matchHistory[0].vrsDelta).toBeLessThan(0);
  });

  it('stickers: 150, 450 e 1.200 mil', () => {
    expect((['CHALLENGERS', 'LEGENDS', 'CHAMPIONS'] as const).map((x) => computeMajorStickerMoney(x, 8).amountK)).toEqual([150, 450, 1200]);
  });

  it('Jornada Brasil até o título: corte do VRS, vaga, stickers por diferença e marcos completos', () => {
    let s = startEuropeBootcamp(journey());
    s = advance(s, 5);
    expect(s.week).toBe(6);
    // Sobe no ranking para estar entre os convidados do corte.
    s = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, vrsRank: 20, vrsPoints: 1200 } : c)) };
    s = advance(playWeek(s, true), 1);
    expect(s.majorSpot).toBe('austin');
    s = advance(s, 1);
    expect(s).toMatchObject({ week: 8, majorStickers: { totalK: 150 } });
    s = advance(playWeek(s, true), 1);
    expect(s.majorStickers.totalK).toBe(450);
    expect(getActiveTournamentForWeek(s)?.majorStage).toBe('LEGENDS');
    expect(startFmCareerMatch(s).liveMatch!.venueContext).toMatchObject({ stakes: 'PLAYOFF', major: true });
    s = playSeries(playSeries(s, true), true);
    expect(startFmCareerMatch(s).liveMatch!.venueContext).toMatchObject({ stakes: 'FINAL', major: true });
    s = playSeries(s, true);
    expect(s.majorStickers.totalK).toBe(1200);
    expect(s.finances.stickerMoneyK).toBe(1200);
    expect(s.brazilMilestones.filter((m) => !m.completed)).toEqual([]);
    expectHealthy(s);
  });

  it('quem cai no suíço não joga a semana dos playoffs', () => {
    let s = advance(createFmCareer('vitality'), 7);
    expect(s.majorStickers.totalK).toBe(150);
    s = advance(playWeek(s, false), 1);
    expect(getActiveTournamentForWeek(s)?.kind).not.toBe('MAJOR');
    expect(s.majorStickers.totalK).toBe(150);
  });

  it('veto completa, define o mapa e refaz a demo', () => {
    let s = journey();
    while (!s.veto.completed) s = stepFmVeto(s, s.veto.available[0]);
    expect(s.selectedMapId).toBe(s.veto.pickedMaps[0]);
    expect(s.demoReview?.mapId).toBe(s.selectedMapId);
    expect(startFmCareerMatch(s).liveMatch!.mapId).toBe(s.selectedMapId);
  });

  it('tema: prévia vence, null volta ao torneio', () => {
    const s = setPreviewVenueTheme(journey(), 'rio');
    expect(getCurrentVenueTheme(s).id).toBe('rio');
    expect(getCurrentVenueTheme(setPreviewVenueTheme(s, null)).id).toBe('bootcamp');
    expect(computeFmTeamRating(s)).toBeGreaterThan(60);
  });
});

describe('sorteio da carreira', () => {
  const first = (matchSalt?: string) => {
    let s = createFmCareer('furia', { matchSalt });
    for (let i = 0; i < 6 && !startFmCareerMatch(s).liveMatch; i++) s = advanceCareerWeek(s);
    return startFmCareerMatch(s).liveMatch!;
  };

  it('duas carreiras no mesmo clube não repetem a mesma partida; a mesma carreira repete', () => {
    const [a, b] = [first('a'), first('b')];
    expect(a.id).toBe(b.id);
    expect(a.rngState).not.toBe(b.rngState);
    expect(first('a').rngState).toBe(a.rngState);
  });

  it('save antigo, sem sorteio próprio, continua valendo', () => {
    expect(first().rngState).toBe(first().rngState);
  });
});
