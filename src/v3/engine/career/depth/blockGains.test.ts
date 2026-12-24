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
  it('um dia não basta, dois viram ficha', () => {
    const one = F.weekDrills(week({ kind: 'RETAKE' }, rest, rest, rest, rest));
    expect(one).toMatchObject([{ when: 'RETAKE', days: 1, pp: 0 }]);
    const [two] = F.weekDrills(week({ kind: 'RETAKE' }, { kind: 'RETAKE' }, rest, rest, rest));
    expect(two).toMatchObject({ when: 'RETAKE', days: 2 });
    expect(two.pp).toBeGreaterThan(0);
    expect(F.weekDrills(week(rest, rest, rest, rest, rest))).toEqual([]);
  });

  it('a promessa da agenda é o que chega ao jogo', () => {
    const s = week({ kind: 'AIM_DM' }, { kind: 'AIM_DM' }, { kind: 'AIM_DM' }, rest, rest);
    const [mira] = F.weekDrills(s);
    const state = F.runWeeklySchedule(s);
    const rival = F.getNextFmOpponent(state)!;
    const card = F.careerPrep(state, rival, state.selectedMapId).find((c) => c.id === 'drill-OPENING')!;
    expect(card).toMatchObject({ pp: mira.pp, label: mira.label });
  });
});
