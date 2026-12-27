// O treino das chamadas: o dia que ensaia, o que a partida leva, o que o time esquece, e o save de antes dele.
import { describe, expect, it } from 'vitest';
import { career, quiet } from './depth/testKit.ts';
import { CALLER_PACE, obeyOdds } from '../callObey.ts';
import * as F from './fmCareer.ts';

const open = quiet(F.completeFmVeto(career()));
/** O dia do jogo, com a partida aberta. */
function atMatch(s: F.FmCareerState): F.FmCareerState {
  for (let i = 0; i < 12; i++, s = F.advanceCareerWeek(s)) {
    const live = F.startFmCareerMatch(F.completeFmVeto(s));
    if (live.liveMatch) return live;
  }
  throw new Error('sem partida');
}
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
  it('a previsão da aba é a conta que o campo faz, com a química dentro', () => {
    const live = atMatch(open), m = live.liveMatch!, team = m.units.filter((u) => u.side === m.userSide), igl = team.find((u) => u.role === 'IGL')!;
    const best = Math.max(...F.getUserClub(live).players.filter((p) => p.isStarter).map((p) => p.overall)), rated = (id: string) => F.getUserClub(live).players.find((p) => p.id === id)!.overall;
    const field = (hear: Record<string, number>) => {
      const odds = team.map((u) => ({ u, o: obeyOdds({ comms: u.attributes![5], mental: u.attributes![8], tilt: 0, star: u !== igl && rated(u.id) === best, bond: hear[u.id] }, { drill: 40, igl: igl.attributes![5], morale: m.userMorale, pressure: 0 }) }));
      return { delay: odds.reduce((sum, { u, o }) => sum + o.delay * (u === igl ? CALLER_PACE : 1), 0) / 5, miss: 100 * (1 - odds.reduce((all, { u, o }) => all * (u === igl ? 1 : 1 - o.deaf) * (1 - o.stubborn), 1)) };
    };
    const told = F.forecast(live, 40), real = field(m.teamwork!.hear!);
    expect(Math.abs(told.delay - real.delay)).toBeLessThanOrEqual(0.06);
    expect(Math.abs(told.miss - real.miss)).toBeLessThanOrEqual(0.6);
    // Time que não se dá demora mais que o que se dá, com tudo o mais igual.
    const all = (v: number) => field(Object.fromEntries(team.map((u) => [u.id, v])));
    expect(all(-6).delay).toBeGreaterThan(all(6).delay + 0.5);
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
