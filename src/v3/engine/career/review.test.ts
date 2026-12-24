import { describe, expect, it } from 'vitest';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { career, expectHealthy, pass, quiet } from './depth/testKit.ts';
import type { MatchTopic, TopicTally } from '../../types.ts';

/** Sábado jogado com a situação do jeito que o teste pede, e domingo aberto. */
function sunday(topic: MatchTopic, tally: TopicTally, s: FmCareerState = quiet(career())): FmCareerState {
  let next = s;
  while (next.matchHistory.length === s.matchHistory.length) next = pass(next);
  // pass() delega e já anda um dia: volta ao sábado para gravar o que o teste quer.
  // Semana com mais de um jogo: os outros ficam sem nada a dizer.
  next = { ...next, matchHistory: next.matchHistory.map((m, i) => ({ ...m, tallies: i ? {} : { [topic]: tally } })), workPlan: null };
  next = { ...next, diary: { ...F.getDiary(next), events: [] } };
  return F.stepCareerDay(next).state;
}
const review = (s: FmCareerState) => F.getAdvanceStops(s).find((x) => x.kind === 'REVIEW');

describe('a partida alimenta a semana', () => {
  it('domingo para com o problema do jogo e três respostas, e dá para deixar como está', () => {
    const s = sunday('RETAKE', { won: 0, total: 6 });
    const stop = review(s)!;
    expect(stop.ref).toMatchObject({ kind: 'REVIEW', topic: 'RETAKE', tally: { won: 0, total: 6 } });
    expect(stop.mandatory).toBe(false);
    // Mexer no livro só aparece quando rende: aqui a retomada não tem quem comande.
    expect(F.boardFix(s, 'RETAKE', F.topicMatch(s, 'RETAKE')!.mapId)).toBeNull();
    expect(F.getDecisionChoices(s, stop.id)).toEqual(['DRILL', 'TALK', 'SKIP']);
    const left = F.resolveDecision(s, stop.id, 'SKIP').state;
    expect([left.workPlan ?? null, review(left)]).toEqual([null, undefined]);
  });

  it('jogo dentro do normal não para o domingo', () => {
    expect(review(sunday('RETAKE', { won: 2, total: 6 }))).toBeUndefined();
  });

  it('treino entra na agenda da semana seguinte, vale no jogo e devolve a agenda depois do veredito', () => {
    const s = sunday('RETAKE', { won: 0, total: 6 });
    const before = F.getWeeklySchedule(s);
    const planned = F.resolveDecision(s, review(s)!.id, 'DRILL').state;
    expect(F.getWeeklySchedule(planned).blocks.map((b) => b.kind === 'RETAKE')).toEqual([false, true, false, true, false]);
    expect(F.isPlanReady(planned, planned.workPlan!)).toBe(false);
    let next = planned;
    while (F.getDiary(next).day !== 5) next = pass(next);
    expect(F.planFocus(next, 'de_nuke')).toMatchObject({ topic: 'RETAKE' });
    expect(next.weeklyPlan.proficiency.retake).toBeGreaterThan(s.weeklyPlan.proficiency.retake);
    const live = F.playCurrentFixture(next, F.getDayContext(next).fixture!.key);
    expect(live.liveMatch!.prep!.find((c) => c.id === 'focus')).toMatchObject({ source: 'TRAINING', when: 'RETAKE' });
    // Joga até a retomada aparecer: enquanto não aparece, o trabalho continua aberto.
    for (let i = 0; i < 90 && next.workPlan; i++) next = pass(next);
    const tested = next.matchHistory.find((m) => m.work);
    expect(tested?.work).toMatchObject({ topic: 'RETAKE', before: { won: 0, total: 6 } });
    // Com menos de cinco casos o jogo soma com o seguinte.
    expect(tested!.work!.after.total).toBeGreaterThanOrEqual(F.MIN_TEST);
    expect(F.getWeeklySchedule(next).blocks).toEqual(before.blocks);
    expect(F.getWeeklySchedule(next).active).toBe(before.active);
    expectHealthy(next);
  });

  it('prancheta muda o livro só daquele mapa, custa familiaridade e só vale nele', () => {
    // A comissão só oferece a mudança que rende: procura uma nos clubes de mesmo calendário.
    const topics: MatchTopic[] = ['SITE_B', 'EXECUTE', 'OPENING', 'ANTI_ECO', 'RETAKE'];
    const found = ['furia', 'mibr', 'imperial', 'redcanids'].flatMap((id) => {
      const probe = sunday('SITE_B', { won: 0, total: 7 }, quiet(career(id)));
      const topic = topics.find((x) => F.boardFix(probe, x, probe.matchHistory[0].mapId));
      return topic ? [{ s: sunday(topic, { won: 0, total: 7 }, quiet(career(id))), topic }] : [];
    });
    expect(found.length).toBeGreaterThan(0);
    const [{ s, topic }] = found;
    const { mapId } = s.matchHistory[0];
    expect(F.getDecisionChoices(s, review(s)!.id)).toContain('REBOARD');
    const next = F.resolveDecision(s, review(s)!.id, 'REBOARD').state;
    expect(F.getMapPlaybook(next, mapId)).not.toEqual(F.getMapPlaybook(s, mapId));
    expect(F.getMapPlaybook(next, mapId).familiarity).toBeLessThan(F.getMapPlaybook(s, mapId).familiarity);
    const other = mapId === 'de_nuke' ? 'de_mirage' : 'de_nuke';
    expect([F.planFocus(next, mapId)?.topic, F.planFocus(next, other)]).toEqual([topic, null]);
  });

  it('conversa vale na hora e melhora a moral de quem ouviu', () => {
    const s = sunday('TRADES', { won: 3, total: 60 });
    const next = F.resolveDecision(s, review(s)!.id, 'TALK').state;
    const id = next.workPlan!.playerId!;
    const morale = (x: FmCareerState) => F.getUserClub(x).players.find((p) => p.id === id)!.morale;
    expect(morale(next)).toBeGreaterThan(morale(s));
    expect(F.planFocus(next, 'de_nuke')?.topic).toBe('TRADES');
  });

  it('desistir devolve a agenda; dia que o técnico mexeu fica como ele deixou', () => {
    const s = sunday('OPENING', { won: 3, total: 20 });
    const planned = F.openWorkPlan(s, 'OPENING', 'DRILL');
    const touched = F.setTrainingBlock(planned, 1, { kind: 'DESCANSO' });
    const dropped = F.dropWorkPlan(touched);
    expect(dropped.workPlan).toBeNull();
    expect(F.getWeeklySchedule(dropped).blocks[1].kind).toBe('DESCANSO');
    expect(F.getWeeklySchedule(dropped).blocks[3]).toEqual(F.getWeeklySchedule(s).blocks[3]);
  });
});
