import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../../data/maps.ts';
import { ATTR } from '../../career.ts';
import * as F from '../fmCareer.ts';
import { PRIMARY_ATTRIBUTE, rollStaffCandidates } from './staffPool.ts';
import { advance, career, expectHealthy, patch, playSeries, playWeek, setPlayers, starters } from './testKit.ts';
import type { StaffCandidate } from './types.ts';

const opponentOf = (s: F.FmCareerState) => F.getNextFmOpponent(s)!;

describe('livro de táticas', () => {
  it('existe para os sete mapas, com âncoras titulares', () => {
    const s = career();
    expect(F.getPlaybooks(s).map((b) => b.mapId)).toEqual(MAP_IDS);
    const { ctAnchors } = F.getMapPlaybook(s, 'de_nuke');
    expect(starters(s).map((p) => p.id)).toContain(ctAnchors.A);
    expect(ctAnchors.A).not.toBe(ctAnchors.B);
  });

  it('mudar custa familiaridade, e mudar tudo custa mais que a soma', () => {
    const s = career();
    const before = F.getMapPlaybook(s, 'de_mirage').familiarity;
    const small = F.setMapPlaybook(s, 'de_mirage', { ctSetup: '1-3-1' });
    expect(F.getMapPlaybook(small, 'de_mirage')).toMatchObject({ ctSetup: '1-3-1', familiarity: before - 11 });
    const all = F.setMapPlaybook(s, 'de_mirage', { ctSetup: 'RETAKE_HEAVY', trSetup: 'FAST_EXEC', antiEco: 'AGRESSIVO', pistol: { CT: 'STACK_SURPRESA', TR: 'STACK_SURPRESA' } });
    expect(F.getMapPlaybook(all, 'de_mirage').familiarity).toBeLessThan(before - 11 - 11 - 3 - 4);
    expect(F.getMapPlaybook(all, 'de_nuke')).toEqual(F.getMapPlaybook(s, 'de_nuke'));
    expect(F.setMapPlaybook(s, 'de_mirage', { ctSetup: '2-1-2' })).toBe(s);
    expect(F.setMapPlaybook(s, 'de_mirage', { ctAnchors: { A: 'ninguem', B: null } })).toBe(s);
  });

  it('partida e scrim sobem a familiaridade, e ela pesa na partida', () => {
    const s = F.completeFmVeto(career());
    const played = playWeek(s, true);
    const map = played.matchHistory[0].mapId;
    expect(F.getMapPlaybook(played, map).familiarity).toBeGreaterThan(F.getMapPlaybook(s, map).familiarity);
    const known = Array.from({ length: 30 }).reduce<F.FmCareerState>((n) => F.growFamiliarity(n, s.selectedMapId, 6), s);
    const values = (n: F.FmCareerState) => { const v = F.bookValues(n, opponentOf(n), n.selectedMapId); return [v.side.CT, v.side.TR, v.pistol.CT, v.pistol.TR, v.antiEco]; };
    values(known).forEach((v, i) => expect(v).toBeGreaterThan(values(s)[i]));
    expect(F.estimateFmWinProbability(known)!).toBeGreaterThan(F.estimateFmWinProbability(s)!);
  });
});

describe('anti-strat', () => {
  it('lê o rival, vale na série inteira contra ele e é gasto na partida', () => {
    // Série longa só tem mapa certo com o veto fechado.
    const s = F.completeFmVeto(career());
    const map = s.selectedMapId;
    const ready = F.studyRival(s);
    const plan = F.getActiveAntiStrat(ready)!;
    expect(plan).toMatchObject({ opponentId: s.nextOpponentId, mapId: map, status: 'ATIVO' });
    expect(plan.strengths.length).toBeGreaterThan(1);
    expect(plan.tendencies.length).toBeGreaterThan(1);
    expect(F.demoSessionsLeft(ready)).toBe(F.demoSessionsLeft(s) - 1);
    // O que se descobre fica: outra sessão acha outro vício no mesmo plano.
    const seen = (n: F.FmCareerState) => F.getRevealedVices(n, 'ADVERSARIO').length;
    expect(seen(ready)).toBeGreaterThan(seen(s));
    const again = F.studyRival({ ...ready, demoRoom: { ...ready.demoRoom, sessionsUsed: 0 } });
    expect(seen(again)).toBeGreaterThan(seen(ready));
    expect(F.getActiveAntiStrat(again)!.id).toBe(plan.id);

    // Quem estudou já sai com a melhor resposta de cada mapa; contra outro time ela não existe.
    const answer = (n: F.FmCareerState, id = map, rival = opponentOf(n)) => F.chosenAnswer(n, rival, id);
    expect(answer(s)).toBeNull();
    for (const id of MAP_IDS) expect(answer(ready, id)).toEqual(F.rivalAnswers(ready, opponentOf(ready), id)[0]);
    const stranger = s.clubs.find((c) => c.id !== s.userClubId && c.id !== s.nextOpponentId)!;
    expect(answer(ready, map, stranger)).toBeNull();
    expect(F.startFmCareerMatch(ready).liveMatch!.prep).toContainEqual(answer(ready)!.card);
    expect(F.estimateFmWinProbability(ready)!).toBeGreaterThan(F.estimateFmWinProbability(s)!);

    const after = playSeries(ready, true);
    expect(F.getActiveAntiStrat(after)).toBeNull();
    expect(F.getDepth(after).antiStratPlans[0].status).toBe('CONSUMIDO');
  });

  it('plano não usado vence na virada', () => {
    const s = F.studyRival({ ...career(), lastMatchAbsWeek: null });
    const skipped = F.openDepthWeek({ ...s, week: s.week + 1 }, false);
    expect(F.getDepth(skipped).antiStratPlans[0].status).toBe('EXPIRADO');
  });
});

describe('comissão', () => {
  it('candidato entra com atributos, ocupa a vaga e pode ser demitido', () => {
    const s = career();
    const { candidates } = F.getStaffMarket(s);
    expect(new Set(candidates.map((c) => c.role)).size).toBe(4);
    const [first, second] = candidates.filter((c) => c.role === 'ANALISTA_DEMO');
    const hired = F.hireStaffCandidate(s, second.id);
    expect(F.staffLevel(hired, 'ANALISTA_DEMO')).toBe(second.level);
    expect(F.getStaffAttributes(hired).analise).toBe(second.attributes.analise);
    expect(hired.finances.monthlyStaffK).toBe(second.salaryK);
    expect(F.getUserClub(hired).balanceK).toBe(50000 - second.signingFeeK);
    expect(F.hireStaffCandidate(hired, first.id)).toBe(hired);
    // Subir de nível não troca a pessoa.
    const up = F.hireOrUpgradeStaff(hired, 'ANALISTA_DEMO').staff[0];
    expect(up).toMatchObject({ name: second.name, level: second.level + 1, salaryK: second.salaryK + 2 });
    expect(up.attributes!.analise).toBeGreaterThan(second.attributes.analise);
    const fired = F.fireStaffMember(hired, 'ANALISTA_DEMO');
    expect(fired.staff).toEqual([]);
    expect(F.getUserClub(hired).balanceK - F.getUserClub(fired).balanceK).toBe(second.salaryK * 2);
    expect(F.fireStaffMember(fired, 'ANALISTA_DEMO')).toBe(fired);
  });

  it('o preço sobe com o que o cargo faz, e número sem efeito não entra na ficha', () => {
    const all = Array.from({ length: 40 }, (_, i) => rollStaffCandidates('teste', i)).flat();
    const own = (c: StaffCandidate) => c.attributes[PRIMARY_ATTRIBUTE[c.role]];
    for (const a of all) {
      expect(Object.keys(a.attributes)).toEqual(['tatica', 'analise', 'psicologia', 'scouting']);
      for (const b of all) {
        if (a.role !== b.role || a.level !== b.level || own(a) <= own(b)) continue;
        expect(a.salaryK).toBeGreaterThanOrEqual(b.salaryK);
        expect(a.signingFeeK).toBeGreaterThanOrEqual(b.signingFeeK);
      }
    }
  });

  it('o mercado de comissão renova a cada quatro semanas', () => {
    const s = career();
    const ids = (n: F.FmCareerState) => F.getStaffMarket(n).candidates.map((c) => c.id);
    expect(ids(advance(s, 3))).toEqual(ids(s));
    expect(ids(advance(s, 4))).not.toEqual(ids(s));
  });
});

describe('agenda, scrim, burnout e jetlag', () => {
  const week = (...kinds: F.TrainingBlockKind[]): F.TrainingBlock[] => kinds.map((kind) => ({ kind }));

  it('scrim contra time real: valida o rival, registra o placar e ensina o mapa', () => {
    const s = career();
    const rival = s.clubs.find((c) => F.canScrimAgainst(s, c.id).ok)!;
    expect(F.canScrimAgainst(s, s.nextOpponentId!).ok).toBe(false);
    expect(F.scheduleScrim(s, 1, s.nextOpponentId!, 'de_nuke')).toBe(s);
    expect(F.scheduleScrim(s, 7, rival.id, 'de_nuke')).toBe(s);
    const ran = F.runWeeklySchedule(F.scheduleScrim(s, 1, rival.id, 'de_nuke'));
    const [scrim] = F.getDepth(ran).scrims;
    expect(scrim).toMatchObject({ opponentId: rival.id, mapId: 'de_nuke' });
    expect(scrim.roundsUser + scrim.roundsOpponent).toBe(24);
    expect(F.getMapPlaybook(ran, 'de_nuke').familiarity).toBeGreaterThan(F.getMapPlaybook(s, 'de_nuke').familiarity);
    expect(F.getStarterPairs(ran)[0].affinity).toBeGreaterThanOrEqual(F.getStarterPairs(s)[0].affinity);
  });

  it('roda uma vez por semana, e já nasce ligada', () => {
    const s = career();
    expect(F.getDepth(F.runWeeklySchedule(s)).schedule.lastRunAbsWeek).toBe(1);
    const ran = F.runWeeklySchedule(F.setWeeklySchedule(s, week('UTILITARIO', 'UTILITARIO', 'DEMO_REVIEW', 'BOOTCAMP', 'MEDIA_DAY')));
    expect(F.runWeeklySchedule(ran)).toBe(ran);
    expect(F.canRunSchedule(ran)).toBe(false);
    expect(ran.weeklyPlan.proficiency.utility).toBeGreaterThan(s.weeklyPlan.proficiency.utility);
    expect(ran.hltv.fanSupport).toBeGreaterThan(s.hltv.fanSupport);
    const auto = F.setWeeklySchedule(s, week('SCRIM', 'SCRIM', 'SCRIM', 'SCRIM', 'SCRIM'));
    expect(F.getDepth(advance(auto)).schedule.lastRunAbsWeek).toBe(1);
    expect(F.setWeeklySchedule(s, week('SCRIM'))).toBe(s);
  });

  it('burnout tira mira e consistência na partida e avisa uma vez; descanso alivia', () => {
    const s = setPlayers(career(), () => ({ fatigue: 95 }));
    const id = starters(s)[0].id;
    const burn = (risk: number) => patch(s, { condition: Object.fromEntries(F.getUserClub(s).players.map((p) => [p.id, { burnoutRisk: risk, jetlag: 0 }])) });
    const player = starters(s)[0];
    const worn = burn(90);
    const [fresh, tired] = [burn(10), worn].map((n) => F.getEffectiveAttributes(n, player));
    expect(tired[ATTR.AIM]).toBeLessThan(fresh[ATTR.AIM]);
    expect(tired[ATTR.CONSISTENCIA]).toBeLessThan(fresh[ATTR.CONSISTENCIA]);
    expect(tired[ATTR.UTILITARIO]).toBe(fresh[ATTR.UTILITARIO]);
    const skill = (n: F.FmCareerState) => F.startFmCareerMatch(n).liveMatch!.units.find((u) => u.id === id)!.skill;
    expect(skill(worn)).toBeLessThan(skill(burn(10)));
    expect(F.estimateFmWinProbability(worn)!).toBeLessThan(F.estimateFmWinProbability(burn(10))!);

    const alerts = (n: F.FmCareerState) => n.inbox.filter((m) => m.subject.startsWith('Risco de burnout')).length;
    const crossed = F.advanceCondition(burn(69));
    expect(alerts(crossed)).toBe(1);
    expect(alerts(F.advanceCondition(crossed))).toBe(1);
    const rested = F.runWeeklySchedule(F.setWeeklySchedule(worn, week('DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO')));
    expect(F.getPlayerCondition(rested, player).burnoutRisk).toBeLessThan(75);
  });

  it('LAN em outro fuso dá jetlag; em casa, não; psicólogo acelera a volta', () => {
    const s = career();
    const player = starters(s)[0];
    const jetlag = (n: F.FmCareerState) => F.getPlayerCondition(n, player).jetlag;
    const abroad = Array.from({ length: 26 }, (_, i) => ({ ...s, week: i + 1 })).find((n) => F.timezoneOfWeek(n) !== -3)!;
    const flown = F.applyTravel(abroad);
    expect(jetlag(flown)).toBeGreaterThan(20);
    expect(F.applyTravel(flown)).toBe(flown);
    const rio = { ...s, week: 12 };
    expect(F.timezoneOfWeek(rio)).toBe(-3);
    expect(F.applyTravel(rio)).toBe(rio);
    const alone = jetlag(F.advanceCondition(flown));
    expect(alone).toBeLessThan(jetlag(flown));
    const doctor = F.hireOrUpgradeStaff(flown, 'PSICOLOGO');
    expect(jetlag(F.advanceCondition(doctor))).toBeLessThanOrEqual(alone);
  });

  it('duas temporadas com agenda ligada mantêm o save saudável', () => {
    const s = F.setWeeklySchedule(career('pain'), week('SCRIM', 'UTILITARIO', 'AIM_DM', 'DEMO_REVIEW', 'DESCANSO'));
    const end = advance(s, 52);
    expectHealthy(end);
    expect(end.season).toBe(3);
  });
});
