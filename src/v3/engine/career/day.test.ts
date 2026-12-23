import { describe, expect, it } from 'vitest';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { career, expectHealthy, noDiary, pass, quiet, rich } from './depth/testKit.ts';

const passWeek = (s: FmCareerState) => Array.from({ length: 7 }).reduce<FmCareerState>((n) => pass(n), s);

describe('relógio diário', () => {
  it('segunda para terça não mexe em semana, contrato, saldo nem VRS', () => {
    const s = quiet(career());
    const { state, moved, stop } = F.stepCareerDay(s);
    expect([moved, stop, F.getDiary(state).day, state.week]).toEqual([true, undefined, 1, 1]);
    const { vrsPoints, vrsRank, balanceK, players } = F.getUserClub(s);
    // Do elenco, só o treino do dia mexe.
    const contract = ({ id, contractMonths, salaryK, isStarter }: (typeof players)[number]) => ({ id, contractMonths, salaryK, isStarter });
    expect(F.getUserClub(state)).toMatchObject({ vrsPoints, vrsRank, balanceK, players: players.map(contract) });
  });

  it('para no sábado antes do jogo, e insistir não muda nada', () => {
    let s = quiet(career());
    let step = F.stepCareerDay(s);
    while (!step.stop) { s = step.state; step = F.stepCareerDay(s); }
    expect([F.getDiary(step.state).day, step.stop.kind, step.state.matchHistory.length]).toEqual([5, 'FIXTURE', 0]);
    const again = F.stepCareerDay(step.state);
    expect(again.moved).toBe(false);
    expect(again.state).toBe(step.state);
  });

  it('delega uma vez, só no sábado e com a chave certa', () => {
    const monday = quiet(career());
    const key = F.getDayContext(monday).fixture!.key;
    expect(F.delegateCurrentFixture(monday, key)).toBe(monday);
    expect(F.playCurrentFixture(monday, key)).toBe(monday);
    const saturday = Array.from({ length: 5 }).reduce<FmCareerState>((n) => F.stepCareerDay(n).state, monday);
    expect(F.delegateCurrentFixture(saturday, 'outra')).toBe(saturday);
    const played = F.delegateCurrentFixture(saturday, key);
    expect([played.matchHistory.length, played.matchHistory[0].day, F.getDiary(played).day]).toEqual([1, 5, 5]);
    expect(F.delegateCurrentFixture(played, key)).toBe(played);
    expect(F.stepCareerDay(played).state.week).toBe(1);
  });

  it('partida aberta trava tudo', () => {
    const saturday = Array.from({ length: 5 }).reduce<FmCareerState>((n) => F.stepCareerDay(n).state, quiet(career()));
    const live = F.playCurrentFixture(saturday, F.getDayContext(saturday).fixture!.key);
    expect(live.liveMatch).not.toBeNull();
    const step = F.stepCareerDay(live);
    expect([step.moved, step.stop?.kind, step.state === live]).toEqual([false, 'LIVE', true]);
  });

  it('sete dias dão o mesmo que a virada em lote', () => {
    let daily = quiet(career());
    let batch = quiet(career());
    for (let i = 0; i < 6; i++) {
      daily = quiet(passWeek(daily));
      batch = quiet(F.advanceCareerWeek(batch));
      expect(noDiary(daily)).toEqual(noDiary(batch));
    }
  });

  it('fecha o caixa uma vez no mês e faz aniversário uma vez no ano', () => {
    const s = quiet(career());
    const age = F.getUserClub(s).players[0].age;
    let n = s;
    for (let i = 0; i < 26; i++) {
      n = passWeek(n);
      expect(n.finances.ledger.filter((l) => l.label === 'Folha do elenco' && l.week === n.week && l.season === n.season).length).toBe((i + 1) % 4 ? 0 : 1);
    }
    expect([n.season, n.week, F.absDay(n)]).toEqual([2, 1, 182]);
    const id = F.getUserClub(s).players[0].id;
    expect(n.clubs.flatMap((c) => c.players).concat(n.freeAgents).find((p) => p.id === id)?.age ?? age + 1).toBe(age + 1);
    expectHealthy(n);
  });

  it('pausa passa sem partida', () => {
    const s = quiet(rich(F.advanceCareerWeek({ ...career(), week: 9 })));
    expect([s.week, F.getDayContext(s).phase]).toEqual([10, 'PAUSE']);
    const after = passWeek(s);
    expect([after.week, after.matchHistory.length]).toEqual([11, s.matchHistory.length]);
  });
});
