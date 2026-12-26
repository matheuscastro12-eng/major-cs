// O cargo: prazo vencido demite, três ou quatro clubes ligam, e o circuito continua de onde estava no clube novo.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { getActiveTournamentForWeek } from '../../data/tournaments.ts';
import { advanceBoardWeek } from './board.ts';
import { advance, career, expectHealthy } from './depth/testKit.ts';
import * as F from './fmCareer.ts';

const byRank = (rank: number) => REAL_CLUBS.find((c) => c.vrsRank === rank)!.id;
const lost = (s: F.FmCareerState, series: number): F.FmCareerState =>
  ({ ...s, matchHistory: Array.from({ length: series }, (_, i) => ({ ...s.matchHistory[0], id: `d${i}`, season: s.season, week: s.week, result: 'D' as const })) });
/** Demitido na segunda-feira de hoje: o prazo venceu na semana passada, com quatro derrotas dentro dele. */
function fire(s: F.FmCareerState, series = 4): F.FmCareerState {
  const now = F.absWeek(s);
  const due = { ...lost(s, series), boardroom: { ...s.boardroom, ultimatum: { startedAbsWeek: now, deadlineAbsWeek: now - 1, winsNeeded: 2, wins: 1, job: true as const } } };
  return advanceBoardWeek(due);
}
const five = advance(career(), 5);

describe('a demissão', () => {
  it('o ultimato avisa que vale o cargo, e só o prazo vencido demite', () => {
    const low = advanceBoardWeek({ ...five, board: { ...five.board, confidence: 10 } });
    expect(low.inbox[0].body).toContain('o conselho troca de técnico');
    const { ultimatum } = low.boardroom, last = { ...lost(low, 4), week: ultimatum!.deadlineAbsWeek };
    expect(advanceBoardWeek(last).fired).toBeUndefined();
    const out = advanceBoardWeek({ ...last, week: last.week + 1 });
    expect(out.fired).toEqual({ wins: 0, needed: 2, series: 4 });
    expect(out.boardroom.ultimatum).toBeNull();
    expect(out.hltv.articles[0].headline).toBe(`${F.getUserClub(out).name} demite o técnico`);
  });

  it('com poucos jogos no prazo ele estica, uma vez só', () => {
    const more = fire(five, 2);
    expect([more.fired, more.boardroom.ultimatum?.extended]).toEqual([undefined, true]);
    expect(more.inbox[0].subject).toBe('O prazo foi esticado');
    const { deadlineAbsWeek } = more.boardroom.ultimatum!;
    expect(advanceBoardWeek({ ...more, week: deadlineAbsWeek + 1 }).fired).toBeDefined();
  });

  it('prazo de save antigo cobra o que prometia, e o seguinte vale o cargo', () => {
    const now = F.absWeek(five);
    const old = advanceBoardWeek({ ...lost(five, 4), boardroom: { ...five.boardroom, ultimatum: { startedAbsWeek: now - 5, deadlineAbsWeek: now - 1, winsNeeded: 2, wins: 0 } } });
    expect([old.fired, old.boardroom.ultimatum?.job]).toEqual([undefined, true]);
    expect(old.finances.monthlySponsorK).toBeLessThan(five.finances.monthlySponsorK);
  });

  it('sem clube o relógio para, e o save guarda isso', () => {
    const out = fire(five), step = F.stepCareerDay(out);
    expect([step.moved, step.stop?.id]).toEqual([false, 'fired']);
    expect(F.jobOffers(F.migrateFmCareer(JSON.parse(JSON.stringify(out)))).map((x) => x.club.id)).toEqual(F.jobOffers(out).map((x) => x.club.id));
  });
});

describe('os convites', () => {
  it('do topo ao fim da tabela, três ou mais, todos com motivo verdadeiro', () => {
    for (const rank of [1, 40, 100, 160]) {
      const out = fire(advance(career(byRank(rank)), 2)), offers = F.jobOffers(out);
      expect(offers.length).toBeGreaterThanOrEqual(3);
      expect(new Set(offers.map((x) => x.club.id)).size).toBe(offers.length);
      for (const { why, fact, club, room } of offers) {
        expect(club.id).not.toBe(out.userClubId);
        if (why === 'CRISE') expect([fact, Number(fact) >= 3]).toEqual([String(club.form.filter((x) => x === 'D').length), true]);
        if (why === 'REGIAO') expect(club.region).toBe(F.getUserClub(out).region);
        if (why === 'FOLGA') expect(room).toBeGreaterThan(0);
      }
    }
  });

  it('quem levantou taça recebe o convite de um clube melhor', () => {
    const out = fire(advance(career(byRank(40)), 2)), won = { ...out, honours: [{ id: 't', season: 1, week: 2, tournamentId: 'x', name: 'Copa', championId: out.userClubId, runnerUpId: 'x', place: [1, 1] as [number, number] }, ...(out.honours ?? [])] };
    const cup = F.jobOffers(won).find((x) => x.why === 'TACA')!;
    expect([cup.fact, cup.club.vrsRank < F.getUserClub(out).vrsRank]).toEqual(['Copa', true]);
  });
});

describe('o clube novo', () => {
  it('o circuito é o mesmo, a mesa é nova e a análise do elenco abre', () => {
    const out = fire(five), [offer] = F.jobOffers(out), next = F.takeJob(out, offer.club.id);
    expectHealthy(next);
    expect([next.userClubId, next.season, next.week, next.fired]).toEqual([offer.club.id, out.season, out.week, undefined]);
    expect(next.clubs.map((c) => [c.id, c.vrsRank])).toEqual(out.clubs.map((c) => [c.id, c.vrsRank]));
    expect([next.board.confidence, next.matchHistory, next.boardroom.ultimatum]).toEqual([60, [], null]);
    expect(F.firstDayWaits(next)).toBe(true);
    expect(next.past).toMatchObject([{ clubId: 'furia', from: 1, to: F.absWeek(out), series: 4, wins: 0 }]);
    expect(F.getClubRivalries(next)[0]).toMatchObject({ clubId: 'furia', heat: 35 });
    // A carreira é a mesma: a semente dos sorteios e o nome do save vão junto.
    const named = F.takeJob({ ...out, seed: 'semente', matchSalt: 'semente', saveName: 'Minha volta' }, offer.club.id);
    expect([named.seed, named.matchSalt, named.saveName]).toEqual(['semente', 'semente', 'Minha volta']);
    // Clube que não ligou não contrata.
    expect(F.takeJob(out, 'furia')).toBe(out);
    expect(F.takeJob(next, 'furia')).toBe(next);
  });

  it('quem tem jogo na semana encontra o jogo do clube novo', () => {
    const out = fire(five);
    for (const { club } of F.jobOffers(out)) {
      const next = F.takeJob(out, club.id);
      if (getActiveTournamentForWeek(next)?.format) expect(next.clubs.some((c) => c.id === next.nextOpponentId && c.id !== club.id)).toBe(true);
    }
  });

  it.each([[2, 8], [60, 14], [130, 24]])('do #%i, na semana %i, joga mais uma temporada inteira', (rank, week) => {
    const out = fire(advance(career(byRank(rank)), week));
    const next = F.takeJob(out, F.jobOffers(out)[1].club.id);
    const later = advance({ ...next, board: { ...next.board, confidence: 80 } }, 27);
    expectHealthy(later);
    expect(F.absWeek(later)).toBe(F.absWeek(next) + 27);
    expect(later.matchHistory.length).toBeGreaterThan(20);
  }, 60000);

  it('perto do fim do ano o pedido vai até a temporada seguinte', () => {
    const out = fire(advance(career(byRank(60)), 20)), next = F.takeJob(out, F.jobOffers(out)[0].club.id);
    expect(F.yearAsk(next)).toMatchObject({ rank: next.boardroom.expectedRank, lastSeason: 2, major: null });
  });
});
