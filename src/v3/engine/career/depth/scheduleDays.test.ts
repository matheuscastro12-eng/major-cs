import { describe, expect, it } from 'vitest';
import { openCalendarStops } from '../decisions.ts';
import { forgetPlayer } from './deals.ts';
import { endRest } from './staff.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState, TrainingBlock } from '../fmCareer.ts';
import { advance, career, expectHealthy, noDiary, pass, patch, playWeek, quiet, setPlayers, stage, starters } from './testKit.ts';

const step = (s: FmCareerState, n = 1) => Array.from({ length: n }).reduce<FmCareerState>((x) => F.stepCareerDay(x).state, s);
const blocks: TrainingBlock[] = [{ kind: 'UTILITARIO' }, { kind: 'SCRIM', opponentId: 'faze' }, { kind: 'DEMO_REVIEW' }, { kind: 'AIM_DM', playerId: 'furia-fallen' }, { kind: 'BOOTCAMP' }];
// Só o treino está em jogo aqui. O boato do circuito anda no dia dele, e quem prova que os dois caminhos contam o mesmo é o chapters.test.
const planned = () => patch(quiet(F.setWeeklySchedule(career(), blocks)), { moves: [] });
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

describe('a folga prometida na agenda', () => {
  const asked = (() => {
    const s0 = career();
    const s = stage(s0, 'CORPO', 'ABRE', starters(s0)[0].id);
    return quiet(F.answerInboxMessage(s, s.inbox.find((m) => m.story?.arcId === 'arco')!.id, 'DOSA'));
  })();
  const promised = F.getDepth(asked).promises[0];
  const kinds = (s: FmCareerState) => F.getWeeklySchedule(s).blocks.map((b) => b.kind);
  const word = (s: FmCareerState) => F.getDepth(s).promises.find((p) => p.id === promised.id)!;
  const stop = (s: FmCareerState) => F.getAdvanceStops(s).find((x) => x.kind === 'REST');
  const until = (s: FmCareerState, done: (x: FmCareerState) => boolean, days = 40) => {
    let next = s;
    for (let i = 0; i < days && !done(next); i++) next = pass(next);
    expect(done(next)).toBe(true);
    return next;
  };
  const monday = until(asked, (s) => F.absWeek(s) > promised.madeAbsWeek);
  const answer = (s: FmCareerState, choice: 'REST' | 'CONFIRM') => F.resolveDecision(s, stop(s)!.id, choice).state;

  it('na semana da conversa ainda não cobra, e a agenda já avisa da próxima', () => {
    expect(stop(asked)).toBeUndefined();
    // A agenda padrão tem um descanso só: quem apenas avança quebraria a palavra.
    expect(F.restDuty({ ...asked, depth: { ...F.getDepth(asked), schedule: F.getWeeklySchedule(career()) } })).toMatchObject({ next: true, have: 1, promise: { target: 2 }, swap: [3] });
  });

  it('na segunda o avanço para antes do primeiro treino, com a conta e as duas saídas', () => {
    expect([F.getDiary(monday).day, F.trainedDays(monday)]).toEqual([0, 0]);
    expect(stop(monday)).toMatchObject({ mandatory: true, ref: { kind: 'REST', sourceId: promised.id } });
    expect(F.getDecisionChoices(monday, stop(monday)!.id)).toEqual(['REST', 'CONFIRM']);
    expect(F.restDuty(monday)).toMatchObject({ next: false, have: 1, swap: [3] });
    expect(F.stepCareerDay(monday)).toMatchObject({ moved: false, stop: { kind: 'REST' } });
  });

  it('dar a folga cumpre a palavra, e no fim os treinos voltam', () => {
    const before = kinds(monday);
    const granted = answer(monday, 'REST');
    expect(kinds(granted)).toEqual(before.map((k, i) => (i === 3 ? 'DESCANSO' : k)));
    expect([stop(granted), F.restDuty(granted)]).toMatchObject([undefined, { have: 2, swap: [] }]);
    let stops = 0;
    const kept = until(granted, (s) => {
      stops += Number(!!stop(s));
      return word(s).status !== 'ATIVA';
    });
    expect([word(kept).status, stops]).toEqual(['CUMPRIDA', 0]);
    expect(kinds(kept)).toEqual(before);
    expect(F.getDiary(kept).log.some((n) => n.code === 'REST_OVER' && n.refId === promised.playerId)).toBe(true);
    expect(word(kept)).not.toHaveProperty('swapped');
    expectHealthy(kept);
  });

  it('o treino que o jogo pede não toma a folga prometida', () => {
    const studied = F.studyRival(answer(monday, 'REST'));
    const rests = kinds(studied).filter((k) => k === 'DESCANSO').length;
    const packed = [0, 1, 2, 3, 4].reduce((s, day) => (kinds(s)[day] === 'DESCANSO' ? s : F.setTrainingBlock(s, day, { kind: 'BOOTCAMP' })), studied);
    // De segunda a sexta, a cada dia que passa: o pedido usa treino, nunca a folga.
    for (const day of [0, 1, 2, 3, 4] as const) {
      const asked = F.trainAsked({ ...packed, diary: { ...F.getDiary(packed), day } });
      expect([day, kinds(asked).filter((k) => k === 'DESCANSO').length]).toEqual([day, rests]);
    }
  });

  it('o treino guardado volta mesmo se o rival da scrim virou o próximo jogo, e sem quem saiu do elenco', () => {
    const [scrim, solo] = [{ kind: 'SCRIM' as const, opponentId: 'faze' }, { kind: 'AIM_DM' as const, playerId: starters(monday)[1].id }];
    const swapped = (s: FmCareerState, block: TrainingBlock) => patch(s, { promises: F.getDepth(s).promises.map((p) => (p.id === promised.id ? { ...p, status: 'CUMPRIDA' as const, swapped: [{ day: 3, block }] } : p)) });
    const rested = F.setTrainingBlock(monday, 3, { kind: 'DESCANSO' });
    expect(F.getWeeklySchedule(endRest({ ...swapped(rested, scrim), nextOpponentId: 'faze' })).blocks[3]).toEqual(scrim);
    expect(F.getWeeklySchedule(endRest(forgetPlayer(swapped(rested, solo), solo.playerId))).blocks[3]).toEqual({ kind: 'AIM_DM' });
  });

  it('o dia que a pessoa mudou depois fica como ela deixou', () => {
    const granted = answer(monday, 'REST');
    const mine = F.setTrainingBlock(F.setTrainingBlock(granted, 3, { kind: 'RETAKE' }), 0, { kind: 'DESCANSO' });
    const kept = until(mine, (s) => word(s).status !== 'ATIVA');
    expect([word(kept).status, kinds(kept)[0], kinds(kept)[3]]).toEqual(['CUMPRIDA', 'DESCANSO', 'RETAKE']);
  });

  it('treinar assim mesmo segue sem perguntar de novo, e quebra no domingo', () => {
    const worked = answer(monday, 'CONFIRM');
    expect([kinds(worked), stop(worked)]).toEqual([kinds(monday), undefined]);
    let stops = 0;
    const broken = until(worked, (s) => {
      stops += Number(!!stop(s));
      return word(s).status !== 'ATIVA';
    });
    expect([word(broken).status, stops, F.absWeek(broken)]).toEqual(['QUEBRADA', 0, F.absWeek(monday) + 1]);
  });

  it('marcar o descanso à mão resolve a parada; tirar um dia no meio da semana traz ela', () => {
    const fixed = F.setTrainingBlock(monday, 1, { kind: 'DESCANSO' });
    expect(stop(fixed)).toBeUndefined();
    const planned = F.setTrainingBlock(F.setTrainingBlock(asked, 1, { kind: 'DESCANSO' }), 4, { kind: 'DESCANSO' });
    const tuesday = until(planned, (s) => F.absWeek(s) > promised.madeAbsWeek && F.getDiary(s).day === 1);
    expect(stop(tuesday)).toBeUndefined();
    const undone = F.stepCareerDay(F.setTrainingBlock(tuesday, 1, { kind: 'RETAKE' }));
    expect(undone).toMatchObject({ moved: false, stop: { kind: 'REST' } });
    expect(F.restDuty(undone.state)).toMatchObject({ have: 1, swap: [3] });
  });

  it('quando já não cabe, não há o que perguntar: a agenda só diz a conta', () => {
    const friday = { ...monday, diary: { ...F.getDiary(monday), day: 4 as const, events: [], weekTraining: { weekAbs: F.absWeek(monday), doneMask: 0b01111, applied: Array.from({ length: 4 }, () => ({ kind: 'RETAKE' as const })) } } };
    expect(F.restDuty(friday)).toMatchObject({ have: 1, swap: [] });
    expect(stop(openCalendarStops(friday))).toBeUndefined();
  });

  it('o treino que corrige um erro é o último a sair', () => {
    const plan = { ...monday, workPlan: { topic: 'RETAKE', openedAbsWeek: F.absWeek(monday), schedule: { days: [2, 3], blocks: F.getWeeklySchedule(monday).blocks } } } as unknown as FmCareerState;
    expect(F.restDuty(plan)!.swap).toEqual([1]);
  });
});
