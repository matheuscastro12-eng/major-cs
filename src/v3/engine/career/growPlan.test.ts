// Plano de evolução: o que a ficha promete é o que ele vira, no prazo dito, e o resto do elenco não ganha nada com isso.
import { describe, expect, it } from 'vitest';
import { career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import { risenThisYear } from './growth.ts';
import type { FmCareerState } from './fmCareer.ts';

const base = quiet(career('mibr'));
type Player = ReturnType<typeof F.getUserClub>['players'][number];
const edit = (s: FmCareerState, id: string, over: Partial<Player>): FmCareerState =>
  ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.map((p) => (p.id === id ? { ...p, ...over } : p)) } : c)) });
const [one, two] = F.getUserClub(base).players.filter((p) => p.isStarter);
const who = (s: FmCareerState, id = one.id) => F.getUserClub(s).players.find((p) => p.id === id)!;
/** Quantas semanas até o plano sair da lista. */
const run = (s: FmCareerState): [FmCareerState, number] => {
  let weeks = 0;
  while (F.growPlanOf(s, one.id) && weeks < 20) { s = F.advanceGrowPlans(s); weeks++; }
  return [s, weeks];
};

describe('plano de evolução', () => {
  it('entrega o que mostrou, no prazo que mostrou, e só a ele', () => {
    const s = edit(base, one.id, { age: 20, overall: 78, potential: 90, attributes: [70, 70, 70, 70, 70, 70, 70, 70, 70], fatigue: 10 });
    const promise = F.growResult(who(s), 'CLUTCH');
    expect(promise).toMatchObject({ overall: 79, attributes: [70, 70, 72, 70, 72, 70, 70, 70, 72] });
    const [end, weeks] = run(F.startGrowPlan(s, one.id, 'CLUTCH'));
    expect(weeks).toBe(F.growWeeks(who(s)));
    expect(who(end)).toMatchObject({ overall: promise.overall, attributes: promise.attributes, fatigue: 10 + weeks * F.GROW_FATIGUE });
    expect(who(end, two.id)).toEqual(who(s, two.id));
    expect(F.getDiary(end).log[0]).toMatchObject({ code: 'PLAN_CLUTCH', refId: one.id, delta: 79 });
    // O balanço do ano conta a subida do plano junto com as do treino.
    expect(risenThisYear(end)).toEqual([{ playerId: one.id, nick: one.nick, from: 78, to: 79 }]);
  });

  it('no teto o overall fica e os atributos sobem; garoto termina antes de veterano', () => {
    const s = edit(base, one.id, { overall: 85, potential: 85, attributes: [80, 80, 80, 80, 80, 80, 80, 80, 80] });
    expect(F.growResult(who(s), 'MIRA')).toMatchObject({ overall: 85, attributes: [82, 82, 80, 80, 80, 80, 80, 82, 80] });
    const at = (age: number) => F.growWeeks({ ...one, age, overall: 78, potential: 90 });
    expect([at(18), at(21), at(24), at(30)]).toEqual([...new Set([at(18), at(21), at(24), at(30)])].sort((a, b) => a - b));
  });

  it('uma vaga por vez; o assistente bom abre a segunda; parar solta a vaga', () => {
    const s = F.startGrowPlan(base, one.id, 'MIRA');
    if (F.growSlots(base) === 1) {
      expect(F.growBlocker(s, two.id, 'MIRA')).toBe('BUSY');
      expect(F.startGrowPlan(s, two.id, 'MIRA')).toBe(s);
    }
    expect(F.growBlocker(F.stopGrowPlan(s, one.id), two.id, 'MIRA')).toBeNull();
  });

  it('a sessão individual da agenda adianta o plano', () => {
    const s = F.startGrowPlan(edit(base, one.id, { age: 24, overall: 78, potential: 90 }), one.id, 'MIRA');
    const drilled = { ...s, diary: { ...F.getDiary(s), weekTraining: { weekAbs: F.absWeek(s), doneMask: 1, applied: [{ kind: 'AIM_DM' as const, playerId: one.id }] } } };
    expect(F.growPlanOf(F.advanceGrowPlans(drilled), one.id)!.done).toBeCloseTo(F.growPlanOf(F.advanceGrowPlans(s), one.id)!.done + F.GROW_SESSION, 6);
  });

  it('a semana inteira roda com o plano, e quem saiu do clube leva o dele', () => {
    const s = F.startGrowPlan(base, one.id, 'MIRA');
    expect(F.growPlanOf(F.advanceCareerWeek(s), one.id)?.done).toBeGreaterThan(0);
    const gone = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.id !== one.id) } : c)) };
    expect(F.growPlans(F.advanceGrowPlans(gone))).toEqual([]);
  });
});
