// A agenda em números: o que cada dia muda e o que a semana leva para o jogo.
import { describe, expect, it } from 'vitest';
import type { MapId } from '../../../types.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../types.ts';
import type { TrainingBlock } from './types.ts';

const start = F.createFmCareer('furia');
const week = (...blocks: TrainingBlock[]) => F.setWeeklySchedule(start, blocks);
const rest: TrainingBlock = { kind: 'DESCANSO' };

describe('o que um dia de agenda mudou', () => {
  it('a previsão é o que o dia entrega', () => {
    const s = week({ kind: 'SCRIM', mapId: 'de_nuke' as MapId }, { kind: 'RETAKE' }, rest, rest, rest);
    const preview = F.previewGains(s, 0);
    expect(preview.find((g) => g.of === 'MAP')).toMatchObject({ mapId: 'de_nuke' });
    expect(preview.at(-1)!.of).toBe('FATIGUE');
    const after = F.runScheduleDay(s, 0);
    expect(F.trainingGains(after)[0]!.filter((g) => g.of !== 'SKILL')).toEqual(preview);
    const [map] = F.trainingGains(after)[0]!;
    expect(map.to).toBe(Math.round(F.getMapPlaybook(after, 'de_nuke').familiarity));
    expect(map.to).toBeGreaterThan(map.from);
  });

  it('o dia de jogada mostra a jogada que aprendeu, e não o mapa', () => {
    const [, playId] = F.getMapPlaybook(start, 'de_nuke').plays.TR;
    const [gain, ...more] = F.previewGains(week({ kind: 'UTILITARIO', playId }, rest, rest, rest, rest), 0);
    expect(gain).toMatchObject({ of: 'PLAY', playId, mapId: 'de_nuke' });
    expect(gain.to).toBeGreaterThan(gain.from);
    expect(more.some((g) => g.of === 'MAP' || g.of === 'PLAY')).toBe(false);
  });

  it('guarda dia a dia e sobrevive ao save', () => {
    const s = week({ kind: 'UTILITARIO', mapId: 'de_nuke' as MapId }, { kind: 'RETAKE' }, rest, rest, rest);
    const two = JSON.parse(JSON.stringify(F.runScheduleDay(F.runScheduleDay(s, 0), 1))) as FmCareerState;
    expect(Object.keys(F.trainingGains(two))).toEqual(['0', '1']);
    expect(F.trainingGains(two)[1]!.map((g) => g.of)).toContain('RETAKE');
    // Save de antes: o dia está feito e não tem número para mostrar.
    const { gains, ...old } = two.diary!.weekTraining!;
    expect(gains).toBeDefined();
    expect(F.trainingGains({ ...two, diary: { ...two.diary!, weekTraining: old } })).toEqual({});
  });
});

describe('o que a semana afia para o jogo', () => {
  it('um dia já conta, e o segundo rende mais que o primeiro', () => {
    const [one] = F.weekDrills(week({ kind: 'RETAKE' }, rest, rest, rest, rest));
    expect(one).toMatchObject({ when: 'RETAKE', days: 1 });
    expect(one.pp).toBeGreaterThan(0);
    const [two] = F.weekDrills(week({ kind: 'RETAKE' }, { kind: 'RETAKE' }, rest, rest, rest));
    expect(two).toMatchObject({ when: 'RETAKE', days: 2 });
    expect(two.pp - one.pp).toBeGreaterThan(one.pp);
    expect(F.weekDrills(week(rest, rest, rest, rest, rest))).toEqual([]);
  });

  it('a promessa da agenda é o que chega ao jogo', () => {
    const aim = week({ kind: 'AIM_DM' }, { kind: 'AIM_DM' }, { kind: 'AIM_DM' }, rest, rest);
    const s = F.studyRival(aim);
    const [mira] = F.weekDrills(s);
    const state = F.runWeeklySchedule(s);
    const rival = F.getNextFmOpponent(state)!;
    const card = F.careerPrep(state, rival, state.selectedMapId).find((c) => c.id === 'drill-OPENING')!;
    expect(card).toMatchObject({ pp: mira.pp, label: mira.label });
    // Sem estudo a agenda não sabe se o treino responde ao deles: conta o valor simples e não marca nada.
    const [blind] = F.weekDrills(aim);
    expect(blind.asked).toBe(false);
    expect(blind.pp).toBeCloseTo(mira.asked ? mira.pp / 2 : mira.pp, 1);
  });
});
