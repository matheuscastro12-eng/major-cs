import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState, TrainingBlock } from '../fmCareer.ts';
import { career, noDiary, playWeek, quiet, setPlayers } from './testKit.ts';

const step = (s: FmCareerState, n = 1) => Array.from({ length: n }).reduce<FmCareerState>((x) => F.stepCareerDay(x).state, s);
const blocks: TrainingBlock[] = [{ kind: 'UTILITARIO' }, { kind: 'SCRIM', opponentId: 'faze' }, { kind: 'DEMO_REVIEW' }, { kind: 'AIM_DM', playerId: 'furia-fallen' }, { kind: 'BOOTCAMP' }];
const planned = () => quiet(F.setWeeklySchedule(career(), blocks));
const ran = (s: FmCareerState) => s.news.filter((n) => n.title === 'Agenda da semana cumprida').length;

describe('agenda dia a dia', () => {
  it('cinco dias dão o mesmo que o lote, inclusive com recarga no meio', () => {
    const s = planned();
    expect(F.getDepth(s).schedule.active).toBe(true);
    const batch = F.runWeeklySchedule(s);
    const daily = step(F.migrateFmCareer(JSON.parse(JSON.stringify(step(s, 3)))), 2);
    expect(noDiary(daily)).toEqual(noDiary(batch));
    expect([F.getDiary(daily).day, ran(daily)]).toEqual([5, 1]);
    expect(F.runWeeklySchedule(daily)).toBe(daily);
  });

  it('ligada na quarta, treina só de quarta em diante', () => {
    const s = F.setWeeklySchedule(step(quiet(career()), 2), blocks);
    const friday = step(s, 3);
    expect(F.getDiary(friday).weekTraining).toMatchObject({ doneMask: 0b11100 });
    expect([ran(friday), F.getDepth(friday).scrims.length]).toEqual([1, 0]);
  });

  it('bloco feito fecha a sessão única e a volta ao manual; sessão única cancela a agenda da semana', () => {
    const tuesday = step(planned());
    expect(F.canTrainThisWeek(tuesday)).toBe(false);
    expect(F.setWeeklyTraining(tuesday, 'RETAKE')).toBe(tuesday);
    expect(F.disableWeeklySchedule(tuesday)).toBe(tuesday);
    const manual = F.setWeeklyTraining(planned(), 'RETAKE');
    expect(F.trainedDays(step(manual, 5))).toBe(0);
  });

  it('scrim com o rival da semana pede troca antes de rodar', () => {
    const s = planned();
    const clash = { ...s, nextOpponentId: 'faze' };
    const tuesday = step(clash);
    const [stop] = F.getAdvanceStops(tuesday);
    expect(stop).toMatchObject({ kind: 'TRAINING', mandatory: true });
    expect(F.getDecisionChoices(tuesday, stop.id)).toEqual(['INTERNAL', 'REST']);
    const inside = F.resolveDecision(tuesday, stop.id, 'INTERNAL').state;
    expect(F.trainedDays(inside)).toBe(1);
    const after = step(inside);
    expect([F.getDiary(after).day, F.getDepth(after).scrims.length]).toEqual([2, 0]);
  });

  it('carga alta avisa uma vez na semana, e descansar troca o bloco', () => {
    const tired = setPlayers(planned(), () => ({ fatigue: 75 }));
    const { state, moved, stop } = F.stepCareerDay(tired);
    expect([moved, stop?.kind]).toEqual([false, 'TRAINING']);
    const rested = F.resolveDecision(state, stop!.id, 'REST').state;
    expect(F.getWeeklySchedule(rested).blocks[0].kind).toBe('DESCANSO');
    const tuesday = step(rested);
    expect([F.getDiary(tuesday).day, F.getAdvanceStops(tuesday)]).toEqual([1, []]);
    expect(F.getUserClub(tuesday).players[0].fatigue).toBeLessThan(75);
    // Confirmar não roda o bloco: quem roda é a saída do dia.
    const sure = F.resolveDecision(state, stop!.id, 'CONFIRM').state;
    expect(F.trainedDays(sure)).toBe(0);
    expect(F.trainedDays(step(sure))).toBe(1);
  });

  it('save antigo que jogou sem treinar roda o lote uma vez no fechamento', () => {
    const played = playWeek(F.setWeeklySchedule(career(), blocks), true);
    const old = noDiary(played);
    const s = quiet(F.migrateFmCareer(old));
    expect(F.getDiary(s)).toMatchObject({ day: 6, legacyBatchDue: true });
    let next = s;
    for (let i = 0; i < 5 && next.week === 1; i++) {
      const r = F.stepCareerDay(next);
      next = r.moved || !r.stop ? r.state : F.resolveDecision(r.state, r.stop.id, 'SKIP').state;
    }
    expect([next.week, ran(next), F.getDiary(next).legacyBatchDue]).toEqual([2, 1, undefined]);
  });
});
