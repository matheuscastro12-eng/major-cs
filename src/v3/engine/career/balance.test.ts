// As contas que a tela mostra batem com o que o jogo pagou, e cada balanço para o relógio uma vez só.
import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, getCalendarWeek, MAJOR_FIELD, SEASON_CALENDAR, seriesOf } from '../../data/tournaments.ts';
import { marketSponsorK, openBoardYear } from './board.ts';
import { advance, career, expectHealthy, pass, playWeek, quiet, setPlayers, starters } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import type { YearVerdict } from './types.ts';

const find = (s: FmCareerState, kind: string) => F.getAdvanceStops(s).find((x) => x.kind === kind);
const until = (s: FmCareerState, done: (x: FmCareerState) => boolean) => {
  let next = s;
  for (let i = 0; i < 40 && !done(next); i++) next = pass(next);
  expect(done(next)).toBe(true);
  return next;
};
const atRank = (s: FmCareerState, vrsRank: number): FmCareerState => {
  const { id, vrsRank: from } = F.getUserClub(s);
  return { ...s, clubs: s.clubs.map((c) => (c.id === id ? { ...c, vrsRank } : c.vrsRank === vrsRank ? { ...c, vrsRank: from } : c)) };
};

describe('virada da temporada', () => {
  const last = quiet(advance(career('galorys'), 25)),
    s = until(last, (x) => x.season === 2);

  it('para na segunda com o ano inteiro: posição, séries, prêmio e o pedido novo', () => {
    const stop = find(s, 'SEASON')!;
    expect(stop.ref).toEqual({ kind: 'SEASON', sourceId: '1' });
    const played = s.matchHistory.filter((m) => m.season === 1);
    expect(s.seasonReview).toMatchObject({
      season: 1, fromRank: last.boardroom.startRank, askedRank: last.boardroom.expectedRank, nextRank: s.boardroom.expectedRank,
      wins: played.filter((m) => m.result === 'V').length, series: played.length, prizeK: played.reduce((n, m) => n + m.prizeK, 0),
    });
    expect(s.board.expectation).toBe(`Atingir o top ${s.boardroom.expectedRank} do VRS`);
    expect([s.boardroom.startRank, s.boardroom.startAbsWeek]).toEqual([F.getUserClub(s).vrsRank, F.absWeek(s)]);
    const { ask, verdict, trust, toRank, askedRank } = s.seasonReview!;
    // Pedido cumprido antes da hora: o balanço cobra o que foi pedido primeiro, e o novo vai em `early`.
    expect([ask, verdict]).toEqual([last.boardroom.met?.ask ?? last.board.expectation, last.boardroom.met || toRank <= askedRank ? 'CUMPRIU' : 'NAO']);
    // A confiança do balanço é a que a virada deixou: nenhum prazo de patrocinador vence por cima dela.
    expect(trust![1]).toBe(s.board.confidence);
    expect(s.boardroom.notes![0]).toMatchObject({ kind: verdict, delta: trust![1] - trust![0] });
    const read = F.resolveDecision(s, stop.id, 'SKIP');
    expect(read.resultCode).toBe('SEEN');
    expect(find(read.state, 'SEASON')).toBeUndefined();
    expect(find(pass(s), 'SEASON')).toBeUndefined();
    expectHealthy(s);
  });

  it('save antigo, sem o balanço, abre e anda sem a parada', () => {
    const old: FmCareerState = JSON.parse(JSON.stringify({ ...s, seasonReview: undefined, diary: { ...F.getDiary(s), events: [] } }));
    expect(find(F.syncDecisions(old), 'SEASON')).toBeUndefined();
    expect(F.getDiary(pass(old)).day).toBe(1);
  });

  it('o pedido do ano sai da posição de agora, e o patrocínio sobe conforme ele fechou', () => {
    const base = career('mibr'),
      { monthlySponsorK } = F.getUserClub(base),
      sponsor = (rank: number, verdict: YearVerdict) => F.getUserClub(openBoardYear(atRank(base, rank), verdict)).monthlySponsorK,
      half = (rank: number) => Math.round((monthlySponsorK + marketSponsorK(rank)) / 2);
    for (const [rank, asked] of [[4, 3], [12, 12], [20, 18], [33, 27], [44, 36]]) {
      expect(openBoardYear(atRank(base, rank), 'NAO').boardroom).toMatchObject({ startRank: rank, expectedRank: asked });
      expect(sponsor(rank, 'EM_PARTE')).toBe(half(rank));
    }
    // Para cima, quem cumpriu recebe tudo e quem falhou não recebe nada. Para baixo, é metade do caminho em qualquer caso.
    expect([sponsor(1, 'CUMPRIU'), sponsor(1, 'NAO')]).toEqual([marketSponsorK(1), monthlySponsorK]);
    expect([sponsor(40, 'CUMPRIU'), sponsor(40, 'NAO')]).toEqual([half(40), half(40)]);
    expect(half(40)).toBeLessThan(monthlySponsorK);
  });

  it('meta de patrocinador que fecha manda carta com o dinheiro e a confiança, e não para o relógio', () => {
    const goals = s.boardroom.goals.filter((g) => g.season === 1 && g.deadlineAbsWeek === 26 && !g.arcId);
    expect(goals.length).toBeGreaterThan(0);
    for (const g of goals) {
      const letter = s.inbox.find((m) => m.senderName === g.sponsor && m.body.startsWith(g.label))!;
      expect(letter).toMatchObject({ from: 'DIRETORIA', link: 'FINANCAS', choices: [] });
      expect(letter.body).toContain(String(g.status === 'CUMPRIDA' ? g.confidenceReward : g.confidencePenalty));
    }
    expect(find(s, 'MAIL')).toBeUndefined();
  });
});

describe('corte do Major', () => {
  const week = SEASON_CALENDAR.find((w) => w.cutFor)!.week;
  it.each([['furia', true], ['bountyhunters', false]])('%s: a segunda seguinte diz se entrou e por quantos pontos', (id, inside) => {
    const s = until(quiet(advance(career(id), week - 1)), (x) => x.week === week + 1),
      stop = find(s, 'CUT')!,
      line = F.cutLine(s, week)!;
    expect(stop.ref).toEqual({ kind: 'CUT', sourceId: line.id });
    expect(line.inside).toBe(inside);
    expect(s.majorInvites!.clubIds.includes(id)).toBe(inside);
    expect(getCalendarWeek(line.startWeek).tournaments.some((t) => t.kind === 'MAJOR')).toBe(true);
    // Com os pontos da conta, o clube cruza a linha.
    const at = (rank: number) => s.clubs.find((c) => c.vrsRank === rank)!.vrsPoints;
    if (inside) expect(line.points).toBe(Math.round(F.getUserClub(s).vrsPoints - at(MAJOR_FIELD + 1)));
    else expect(F.getUserClub(s).vrsPoints + line.points).toBeGreaterThan(at(MAJOR_FIELD));
    expect(find(F.resolveDecision(s, stop.id, 'SKIP').state, 'CUT')).toBeUndefined();
  });
});

describe('convite e prêmio do Major', () => {
  const start = SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.kind === 'MAJOR'))!,
    major = start.tournaments.find((t) => t.kind === 'MAJOR')!;

  it('quem foi convidado joga o Major mesmo que caia no ranking', () => {
    const s = { ...atRank(career('furia'), MAJOR_FIELD + 1), majorInvites: { cycle: major.majorCycle!, clubIds: ['furia'] } };
    expect(F.likelyEvent(s, start.week)?.id).toBe(major.id);
    expect(getActiveTournamentForWeek({ ...s, week: start.week })?.id).toBe(major.id);
    // Sem o convite, a mesma posição fica fora.
    expect(F.likelyEvent({ ...s, majorInvites: { ...s.majorInvites, clubIds: [] } }, start.week)?.kind).not.toBe('MAJOR');
  });

  it('o caixa recebe o que a tabela mostra, até quando ela mostra nada', () => {
    const cut = SEASON_CALENDAR.find((w) => w.cutFor === major.majorCycle)!.week,
      eve = advance(career('galorys'), cut - 1),
      // Com folga na linha: a semana do corte ainda mexe no ranking.
      points = eve.clubs.find((c) => c.vrsRank === MAJOR_FIELD - 6)!.vrsPoints - 1,
      inside = advance({ ...eve, clubs: eve.clubs.map((c) => (c.id === 'galorys' ? { ...c, vrsPoints: points } : c)) }, start.week - cut),
      [last] = playWeek(quiet(inside), false).matchHistory;
    expect(last).toMatchObject({ tournamentName: major.name, place: [25, 32], prizeK: 0 });
    expect(F.clubPrizeK(major, last.place!)).toBe(0);
  });
});

describe('domingo', () => {
  /** Sábado jogado sem nada fora do normal, e domingo aberto. */
  const sunday = (won: boolean) => {
    const played = playWeek(quiet(career()), won),
      calm = { ...played, matchHistory: played.matchHistory.map((m) => ({ ...m, tallies: {} })), diary: { ...F.getDiary(played), day: 5, events: [] } };
    return F.stepCareerDay(calm as FmCareerState).state;
  };

  it('semana boa também tem o balanço, com a taça primeiro e o caixa certo', () => {
    const s = sunday(true),
      stop = find(s, 'WEEK')!,
      [cup] = F.weekCampaigns(s),
      played = s.matchHistory.filter((m) => m.competitionId === cup.id),
      event = getCalendarWeek(s.week).tournaments.find((x) => x.name === cup.name)!;
    expect(stop.ref).toEqual({ kind: 'WEEK', sourceId: s.matchHistory[0].id });
    expect(F.isTitle(cup)).toBe(true);
    expect([cup.wins, cup.series, cup.vrs]).toEqual([played.length, played.length, played.reduce((n, m) => n + m.vrsDelta, 0)]);
    expect(cup.prizeK).toBe(F.clubPrizeK(event, [1, 1]));
    expect(F.weekMoney(s).income.find((l) => l.label === `Premiação: ${cup.name}`)!.amountK).toBe(cup.prizeK);
    expect(find(F.resolveDecision(s, stop.id, 'SKIP').state, 'WEEK')).toBeUndefined();
  });

  it('semana perdida também fecha com a conta, e semana sem jogo não para', () => {
    const lost = sunday(false);
    expect(find(lost, 'WEEK')).toBeDefined();
    expect(F.isTitle(F.weekCampaigns(lost)[0])).toBe(false);
    const pause = SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.kind === 'PAUSA'))!.week,
      rest = until(quiet(advance(career(), pause - 1)), (x) => F.getDiary(x).day === 6);
    expect(rest.week).toBe(pause);
    expect(find(rest, 'WEEK')).toBeUndefined();
  });

  it('a coletiva depois do título começa pela taça', () => {
    const s = playWeek(quiet(career('galorys')), true),
      [last] = s.matchHistory,
      opened = F.getDepth(s).press.find((p) => p.kind === 'POS_JOGO' && p.week === last.week && p.season === last.season);
    expect(last.place).toEqual([1, 1]);
    // A sala só abre quando há assunto; aberta, a taça é a pergunta.
    if (opened && !opened.recall) expect(opened.question).toContain(`Campeões do ${last.tournamentName}.`);
  });
});

describe('porta do evento', () => {
  it('a previsão é o evento que a semana abre, para clube grande e pequeno', () => {
    for (const id of ['furia', 'galorys', 'imperial']) {
      for (const s of [career(id), advance(career(id), 3), advance(career(id), 11)]) {
        const cal = getCalendarWeek(s.week);
        if (cal.tournaments.some((t) => t.kind === 'MAJOR' || t.opensAt)) continue;
        expect([id, s.week, F.likelyEvent(s, s.week)?.id ?? null]).toEqual([id, s.week, getActiveTournamentForWeek(s)?.id ?? null]);
      }
    }
  });

  it('diz a razão certa: região, posição com os pontos, ou já passou da faixa', () => {
    const s = career('galorys'),
      all = SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((t) => t.kind !== 'PAUSA' && t.kind !== 'MAJOR'),
      { region, vrsPoints } = F.getUserClub(s);
    for (const t of all) {
      const bar = F.entryBar(s, t);
      if (t.regions.length && !t.regions.includes(region)) expect([t.id, bar?.why]).toEqual([t.id, 'REGION']);
      if (bar?.why === 'RANK') {
        expect(bar.rank).toBe(t.maxVrsRank);
        expect(vrsPoints + bar.points).toBeGreaterThan(s.clubs.find((c) => c.vrsRank === bar.rank)!.vrsPoints);
      }
    }
    expect(all.some((t) => F.entryBar(s, t)?.why === 'REGION')).toBe(true);
    expect(all.some((t) => F.entryBar(atRank(s, 1), t)?.why === 'ABOVE')).toBe(true);
    const door = F.nextDoor(s)!;
    // Na posição que a tela promete, os eventos citados abrem mesmo.
    const there = atRank(s, door.rank);
    for (const name of door.events) expect(all.filter((t) => t.name === name && t.maxVrsRank === door.rank).some((t) => F.entryBar(there, t)?.why !== 'RANK')).toBe(true);
    expect(F.nextDoor(atRank(s, 1))).toBeNull();
  });

  it('a porta cita a próxima edição de cada evento, nunca a que já passou no ano', () => {
    const s = atRank(career('galorys'), 80), all = SEASON_CALENDAR.flatMap((w) => w.tournaments.map((t) => ({ ...t, week: w.week })));
    for (const week of [1, 4, 13, 26]) {
      const { rank, events } = F.nextDoor({ ...s, week })!, named = events.map((name) => all.find((t) => t.name === name && !t.opensAt)!);
      expect(new Set(named.map((t) => seriesOf(t.id))).size).toBe(events.length);
      for (const t of named) {
        const later = all.filter((x) => seriesOf(x.id) === seriesOf(t.id) && x.maxVrsRank === rank && x.week > week);
        expect([week, t.name, t.week]).toEqual([week, t.name, (later[0] ?? all.find((x) => seriesOf(x.id) === seriesOf(t.id) && x.maxVrsRank === rank)!).week]);
      }
    }
  });
});

describe('dono do bomb', () => {
  it('quem entra herda o bomb de quem saiu, e nunca há o mesmo dono nos dois', () => {
    const s0 = career(),
      [one, two] = starters(s0),
      s = F.setMapPlaybook(s0, 'de_nuke', { ctAnchors: { A: one.id, B: two.id } }),
      { ctAnchors } = F.getMapPlaybook(s, 'de_nuke'),
      gone = setPlayers(s, (p) => (p.id === one.id ? { isStarter: false } : {})),
      after = F.getMapPlaybook(gone, 'de_nuke').ctAnchors;
    expect(ctAnchors).toEqual({ A: one.id, B: two.id });
    expect(after.B).toBe(ctAnchors.B);
    expect(starters(gone).map((p) => p.id)).toContain(after.A);
    expect(after.A).not.toBe(ctAnchors.A);
    expect(after.A).not.toBe(after.B);
  });
});
