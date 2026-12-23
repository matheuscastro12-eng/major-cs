import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState, TrainingBlock } from '../fmCareer.ts';
import { advance, career, noDiary, patch, playWeek, quiet, setPlayers } from './testKit.ts';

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

  it('trocada na quarta, vale só de quarta em diante', () => {
    const wednesday = step(quiet(career()), 2);
    const before = F.getDiary(wednesday).weekTraining!.applied;
    const friday = step(F.setWeeklySchedule(wednesday, blocks), 3);
    expect(F.getDiary(friday).weekTraining).toMatchObject({ doneMask: 0b11111 });
    expect(F.getDiary(friday).weekTraining!.applied.slice(0, 2)).toEqual(before);
    expect(F.getDiary(friday).weekTraining!.applied.slice(2)).toEqual(blocks.slice(2).map((b) => expect.objectContaining(b)));
    expect(ran(friday)).toBe(1);
  });

  it('o foco preenche a semana e respeita o dia já treinado e a sessão individual', () => {
    const tuesday = step(planned());
    const focused = F.setTrainingFocus(tuesday, 'RETAKE', 'de_nuke');
    const kinds = F.getWeeklySchedule(focused).blocks.map((b) => b.kind);
    expect(kinds).toEqual(['UTILITARIO', 'SCRIM', 'RETAKE', 'AIM_DM', 'DESCANSO']);
    expect(F.getWeeklySchedule(focused).blocks[1].mapId).toBe('de_nuke');
    expect(F.getWeeklySchedule(focused).blocks[3].playerId).toBe('furia-fallen');
    const fresh = F.setTrainingFocus(quiet(career()), 'DESCANSO');
    expect(F.trainingFocus(fresh)).toBe('DESCANSO');
    expect(F.trainingFocus(planned())).toBeNull();
    // Repete toda semana, até mudar.
    expect(F.trainingFocus(advance(fresh, 2))).toBe('DESCANSO');
  });

  it('save antigo com a agenda desligada volta com ela ligada', () => {
    const s = planned();
    const old = patch(s, { schedule: { ...F.getWeeklySchedule(s), active: false } });
    expect(F.getWeeklySchedule(F.migrateFmCareer(JSON.parse(JSON.stringify(old)))).active).toBe(true);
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
