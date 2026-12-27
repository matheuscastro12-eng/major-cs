import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer';
import type { FmCareerState, ScoutOrder } from '../types';
import { advance, career, expectHealthy, quiet } from './testKit';

const cashOf = (s: FmCareerState) => F.getUserClub(s).balanceK;
const letter = (s: FmCareerState) => s.inbox.find((m) => m.from === 'OLHEIRO' && !m.answered && m.choices.length)!;
/** Manda os olheiros e anda até a carta chegar. */
const withReport = (id = 'galorys', region: 'BR/SA' | 'NA' = 'BR/SA') => {
  let s = F.launchScoutingMission(quiet(career(id)), region);
  for (let i = 0; i < 4 && !letter(s); i++) s = quiet(advance(s));
  return s;
};
const orderOf = (s: FmCareerState, id: string): ScoutOrder => letter(s).choices.find((c) => c.id === id)!.scout!;
const grown = (s: FmCareerState, id: string) => s.academy.find((p) => p.id === id)!;

describe('priorizar um nome da base', () => {
  it('cobra do caixa e entrega exatamente os pontos que a tela prometeu', () => {
    const before = withReport();
    const order = orderOf(before, 'priorizar') as { do: 'FOCUS'; prospectId: string };
    const kid = grown(before, order.prospectId), gain = F.focusGain(kid), costK = F.focusCostK(before);
    expect(gain).toBeGreaterThanOrEqual(4);
    let s = F.answerInboxMessage(before, letter(before).id, 'priorizar');
    expect(cashOf(s)).toBe(cashOf(before) - costK);
    expect(s.board.confidence).toBe(before.board.confidence);
    const week = s.week;
    s = quiet(advance(s, F.FOCUS_WEEKS / 2));
    expect(grown(s, kid.id).overall).toBe(kid.overall + F.focusDone(gain, F.FOCUS_WEEKS / 2));
    s = advance(s, F.FOCUS_WEEKS / 2);
    expect(grown(s, kid.id).overall).toBe(kid.overall + gain);
    expect(F.getDepth(s).academyFocus).toBeUndefined();
    const end = s.inbox.find((m) => m.subject === `${kid.nick} terminou o trabalho na base`)!;
    expect(end.body).toContain(`Na semana ${week} você priorizou ${kid.nick}`);
    expect(end.body).toContain(`de ${kid.overall} para ${kid.overall + gain}`);
    expect(end.choices.map((c) => c.scout?.do)).toEqual(['PROMOTE', 'KEEP']);
    expectHealthy(s);
    // Quem ninguém prioriza fica onde estava.
    const idle = advance(before, F.FOCUS_WEEKS);
    expect(grown(idle, kid.id).overall).toBe(kid.overall);
    const up = F.answerInboxMessage(s, end.id, 'subir');
    expect(F.getUserClub(up).players.find((p) => p.id === kid.id)?.overall).toBe(kid.overall + gain);
  });

  it('é um por vez, não combina com empréstimo e acaba quando ele sobe', () => {
    const before = withReport();
    const id = (orderOf(before, 'priorizar') as { prospectId: string }).prospectId;
    const other = before.academy.find((p) => p.id !== id)!;
    const s = F.giveScoutOrder(before, { do: 'FOCUS', prospectId: id });
    expect(F.orderBlocker(s, { do: 'FOCUS', prospectId: other.id })).toBe('BUSY');
    expect(F.giveScoutOrder(s, { do: 'FOCUS', prospectId: other.id })).toBe(s);
    expect(F.loanAcademyProspect(s, id, F.loanDestinations(s, id)[0].id, 8)).toBe(s);
    const up = F.promoteAcademyProspect(s, id);
    expect(F.getDepth(up).academyFocus).toBeUndefined();
    expect(F.orderBlocker(up, { do: 'FOCUS', prospectId: other.id })).toBeNull();
  });

  it('sem caixa, a carta espera', () => {
    const report = withReport();
    const broke = { ...report, clubs: report.clubs.map((c) => (c.id === report.userClubId ? { ...c, balanceK: 1 } : c)) };
    expect(F.orderBlocker(broke, orderOf(broke, 'priorizar'))).toBe('CASH');
    expect(F.answerInboxMessage(broke, letter(broke).id, 'priorizar')).toBe(broke);
  });
});

describe('seguir observando', () => {
  it('sai de graça e volta com um nome a mais, os de maior teto primeiro', () => {
    const before = withReport();
    const plan = F.missionPlan(before);
    const known = new Set(before.academy.map((p) => p.id));
    let s = F.answerInboxMessage(before, letter(before).id, 'observar');
    expect(cashOf(s)).toBe(cashOf(before));
    expect(s.scoutingMissions).toHaveLength(1);
    const week = s.week;
    s = advance(quiet(s), plan.weeks);
    const found = s.academy.filter((p) => !known.has(p.id));
    expect(found).toHaveLength(plan.names + 1);
    // A missão paga sorteia; esta traz o melhor que a região ainda escondia.
    const common = advance(F.launchScoutingMission(quiet(before), 'BR/SA'), plan.weeks).academy.filter((p) => !known.has(p.id));
    expect(common).toHaveLength(plan.names);
    expect(Math.min(...found.map((p) => p.potential))).toBeGreaterThanOrEqual(Math.min(...common.map((p) => p.potential)));
    expect(letter(s).body).toMatch(new RegExp(`^Na semana ${week} você pediu para seguir observando\\.`));
  });

  it('ocupa um olheiro e some quando a região acabou', () => {
    let s = withReport();
    const order = orderOf(s, 'observar');
    s = F.launchScoutingMission(F.launchScoutingMission(s, 'EU'), 'CIS');
    expect(F.orderBlocker(s, order)).toBe('SLOTS');
    // A América do Norte esconde três nomes: a segunda ida zera, e a carta para de oferecer.
    s = withReport('liquid', 'NA');
    for (let i = 0; i < 3 && letter(s).choices.some((c) => c.id === 'observar'); i++) {
      s = F.answerInboxMessage(s, letter(s).id, 'observar');
      for (let w = 0; w < 4 && !letter(s); w++) s = advance(s);
    }
    expect(letter(s).choices.map((c) => c.id)).toEqual(['priorizar', 'guardar']);
  });
});

it('só guardar os nomes não mexe em nada além da carta', () => {
  const before = withReport();
  const s = F.answerInboxMessage(before, letter(before).id, 'guardar');
  expect({ ...s, inbox: [] }).toEqual({ ...before, inbox: [] });
  expect(s.inbox.find((m) => m.id === letter(before).id)?.answered).toBe(true);
});

it('carta e save de antes da mudança seguem abrindo e respondendo', () => {
  const s = withReport();
  const id = letter(s).id;
  const old: FmCareerState = JSON.parse(JSON.stringify({
    ...s, inbox: s.inbox.map((m) => (m.id === id ? { ...m, choices: [{ id: 'priorizar', label: 'Priorizar x', moraleDelta: 0, chemistryDelta: 0, boardDelta: 2, responseSummary: 'A diretoria gostou do plano para a base.' }] } : m)),
  }));
  const after = F.answerInboxMessage(old, id, 'priorizar');
  expect(after.board.confidence).toBe(Math.min(100, old.board.confidence + 2));
  expect(after.inbox.find((m) => m.id === id)?.answerSummary).toBe('A diretoria gostou do plano para a base.');
  expectHealthy(advance(after, 2));
});
