// O treino das chamadas: o dia que ensaia, o que a partida leva, o que o time esquece, e o save de antes dele.
import { describe, expect, it } from 'vitest';
import { career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';

const open = quiet(F.completeFmVeto(career()));
/** Toca a semana até ela fechar. */
const week = (s: F.FmCareerState) => F.advanceCareerWeek(s);

describe('treinar uma chamada', () => {
  it('o dia dela sobe só ela, e o domínio vai para a partida', () => {
    const day = F.openDays(open)[0], booked = F.setTrainingBlock(open, day, F.callBlock('SPLIT'));
    expect(F.callDays(booked, 'SPLIT')).toEqual([day]);
    const [plain, drilled] = [week(open), week(booked)];
    expect(F.callLevel(drilled, 'SPLIT')).toBeGreaterThan(F.callLevel(plain, 'SPLIT') + 10);
    expect(F.callLevel(drilled, 'LURK')).toBeCloseTo(F.callLevel(plain, 'LURK'), 0);
    expect(F.callDrills(drilled).SPLIT).toBe(Math.round(F.callLevel(drilled, 'SPLIT')));
  });
  it('a previsão melhora com o domínio, e um dia a mais nunca piora', () => {
    for (const { key } of [{ key: 'SPLIT' }, { key: 'CT_FAKE' }]) expect(F.nextLesson(open, key)).toBeGreaterThan(F.callLevel(open, key));
    const [raw, sharp] = [F.forecast(open, 10), F.forecast(open, 95)];
    expect(sharp.delay).toBeLessThan(raw.delay);
    expect(sharp.miss).toBeLessThan(raw.miss);
  });
  it('sem uso, esquece um pouco por semana e nunca passa do que já sabia', () => {
    const first = F.callLevel(open, 'SPLIT');
    let s = F.learnCall(open, 'SPLIT', 40);
    const top = F.callLevel(s, 'SPLIT');
    for (let i = 0; i < 3; i++) s = week(s);
    expect(F.callLevel(s, 'SPLIT')).toBeLessThan(top);
    expect(F.callLevel(s, 'SPLIT')).toBeGreaterThanOrEqual(first);
  });
  it('save de antes do treino abre igual, e chave estranha não entra', () => {
    expect(F.getDepth(open).callDrills).toBeUndefined();
    expect(Object.values(F.callDrills(open)).every((v) => v > 0 && v < 100)).toBe(true);
    expect(F.learnCall(open, 'NADA', 10)).toBe(open);
    expect(F.setTrainingBlock(open, 0, { kind: 'UTILITARIO', callId: 'NADA' }).depth!.schedule?.blocks[0]?.callId).toBeUndefined();
  });
});
