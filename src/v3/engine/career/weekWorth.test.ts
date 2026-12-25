// O número da agenda: quanto a semana vale contra este rival, dia a dia, e se é o que chega ao sábado.
import { describe, expect, it } from 'vitest';
import { averagePp } from '../prep.ts';
import { career, quiet } from './depth/testKit.ts';
import type { TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

const base = quiet(F.completeFmVeto(career()));
const rivalOf = (s: FmCareerState) => F.getNextFmOpponent(s)!;
const plan = (s: FmCareerState, ...kinds: TrainingBlockKind[]) =>
  F.setWeeklySchedule(s, kinds.map((kind): TrainingBlock => ({ kind, ...((kind === 'SCRIM' || kind === 'UTILITARIO') && { mapId: s.selectedMapId }) })));
const pct = (s: FmCareerState) => F.explainFmChance(s, s.selectedMapId)!.chance * 100;
/** Uns dias do calendário, do jeito que o jogo passa. Sem número, até sábado. */
const run = (s: FmCareerState, days = 5): FmCareerState => Array.from({ length: days }).reduce<FmCareerState>((n) => F.stepCareerDay(n).state, s);

describe('quanto a semana vale', () => {
  it('o número de segunda é o que chega ao sábado', () => {
    for (const kinds of [['RETAKE', 'RETAKE', 'SCRIM', 'AIM_DM', 'DESCANSO'], ['DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO'], ['SCRIM', 'SCRIM', 'SCRIM', 'SCRIM', 'SCRIM']] as TrainingBlockKind[][]) {
      const s = plan(base, ...kinds);
      const worth = F.weekWorth(s)!;
      expect(worth.days.map((d) => d.block.kind)).toEqual(kinds);
      expect(worth.days.reduce((sum, d) => sum + d.points, 0)).toBeCloseTo(worth.points, 6);
      const saturday = run(s);
      expect(Math.abs(pct(saturday) - worth.to * 100)).toBeLessThan(0.5);
      // Com os dias feitos, a conta de cada um continua a mesma.
      const late = F.weekWorth(saturday)!;
      expect(late.days.every((d) => d.done)).toBe(true);
      late.days.forEach((d, i) => expect(Math.abs(d.points - worth.days[i].points)).toBeLessThan(0.3));
    }
  });

  it('a chance de sábado que a segunda promete é a do dia do jogo, em mapa único e em série, e anda com o treino', () => {
    for (const id of ['m80', 'legacy', 'galorys']) {
      const s = quiet(F.completeFmVeto(career(id)));
      const promised = F.saturdayChance(s)!;
      const saturday = run(s);
      expect(F.getDayContext(saturday).day, id).toBe(F.MATCH_DAY);
      expect(promised, id).toBeCloseTo(F.estimateFmSeriesProbability(saturday)!, 6);
      expect(promised, id).toBeGreaterThan(F.estimateFmSeriesProbability(s)! + 0.02);
      const idle = plan(s, 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO');
      expect(F.saturdayChance(idle)!, id).toBeLessThan(promised - 0.02);
      // No sábado a chance de hoje já é a do jogo.
      expect(F.saturdayChance(saturday), id).toBeNull();
    }
    expect(F.saturdayChance({ ...base, nextOpponentId: null as unknown as string })).toBeNull();
  });

  it('treinar com critério rende bem mais que repetir, e folgar a semana inteira custa', () => {
    // Um clube médio, com o jogo aberto: é onde cada ponto aparece inteiro.
    const s = F.studyRival(quiet(F.completeFmVeto(career('m80'))));
    const ask = F.TOPIC_BLOCK[F.rivalAsk(s, rivalOf(s))];
    const other: TrainingBlockKind = ask === 'RETAKE' ? 'AIM_DM' : 'RETAKE';
    const to = (...kinds: TrainingBlockKind[]) => F.weekWorth(plan(s, ...kinds))!.to * 100;
    const [mixed, same, idle] = [to(ask, ask, other, other, 'DESCANSO'), to(other, other, other, other, other), to('DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO')];
    expect(mixed).toBeGreaterThan(same + 2);
    expect(mixed - idle).toBeGreaterThan(7);
    expect(mixed - idle).toBeLessThan(15);
    expect(idle).toBeLessThan(pct(s) + 1);
  });

  it('trocar um dia muda o número na hora, e o treino deles aparece ao lado', () => {
    // O jogo aberto de um clube médio: contra quem é muito pior, o treino deles tira menos.
    const s = plan(quiet(F.completeFmVeto(career('m80'))), 'RETAKE', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO');
    const two = F.setTrainingBlock(s, 1, { kind: 'RETAKE' });
    const [a, b] = [F.weekWorth(s)!, F.weekWorth(two)!];
    expect(b.points).toBeGreaterThan(a.points + 1);
    expect(b.days[1].points).toBeGreaterThan(b.days[0].points);
    expect(a.theirs).toMatchObject({ ask: null, card: { label: 'Treino deles' } });
    expect(a.theirs.points).toBeLessThan(-4);
    const studied = F.weekWorth(F.studyRival(s))!;
    expect(studied.theirs.ask).toBe(F.rivalAsk(s, rivalOf(s)));
    expect(Math.abs(studied.theirs.points - a.theirs.points)).toBeLessThan(0.6);
  });

  it('repetir o mesmo treino pela terceira vez cansa mais e baixa a moral', () => {
    const [mixed, same] = [plan(base, 'RETAKE', 'RETAKE', 'AIM_DM', 'DESCANSO', 'DESCANSO'), plan(base, 'RETAKE', 'RETAKE', 'RETAKE', 'DESCANSO', 'DESCANSO')];
    expect([F.isSameAgain(same, 1), F.isSameAgain(same, 2), F.isSameAgain(mixed, 2), F.isSameAgain(same, 4)]).toEqual([false, true, false, false]);
    const [a, b] = [F.weekWorth(mixed)!, F.weekWorth(same)!];
    expect(b.fatigue.then).toBeGreaterThan(a.fatigue.then);
    expect(b.morale.then).toBeLessThan(a.morale.then);
  });

  it('sem adversário ou com a partida jogada não há número; save de antes do valor por dia abre', () => {
    expect(F.weekWorth({ ...base, nextOpponentId: null as unknown as string })).toBeNull();
    expect(F.weekWorth({ ...base, lastMatchAbsWeek: F.absWeek(base) })).toBeNull();
    const two = run(plan(base, 'RETAKE', 'RETAKE', 'DESCANSO', 'DESCANSO', 'DESCANSO'), 2);
    const old = JSON.parse(JSON.stringify(two)) as FmCareerState;
    delete old.diary!.weekTraining!.worth;
    const worth = F.weekWorth(old)!;
    expect(worth.days.map((d) => d.done)).toEqual([true, true, false, false, false]);
    expect(Number.isFinite(worth.points)).toBe(true);
  });

  it('o que a agenda conta é o que a partida recebe', () => {
    const s = run(plan(F.studyRival(base), 'RETAKE', 'RETAKE', 'AIM_DM', 'AIM_DM', 'DESCANSO'));
    const m = F.startFmCareerMatch(s).liveMatch!;
    const drills = F.careerPrep(s, rivalOf(s), m.mapId).filter((c) => c.source === 'TRAINING');
    expect(drills.length).toBeGreaterThan(1);
    expect(m.prep!.filter((c) => c.source === 'TRAINING')).toEqual(drills);
    expect(drills.reduce((sum, c) => sum + averagePp(c), 0)).toBeGreaterThan(2);
  });
});
