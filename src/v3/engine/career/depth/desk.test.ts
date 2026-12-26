// Mercado só entre campeonatos: do primeiro ao último jogo do clube no evento, nenhuma porta abre e nenhum prazo corre.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import { weekEvents } from '../competition.ts';
import { firstDayOf } from '../diary.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { advance, career, expectHealthy, pass, patch, playWeek, quiet, setPlayers, stage, starters } from './testKit.ts';
import type { ClubTerms, NegotiationTable, PlayerTerms } from './types.ts';

const SATURDAY = F.MATCH_DAY, SUNDAY = F.CLOSING_DAY;
const day = (s: FmCareerState) => F.getDiary(s).day;
/** O clube desta posição no ranking de abertura. Os dados do mundo mudam: o teste quer a faixa, não um nome. */
const ranked = (place: number) => [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank)[place - 1].id;
/** Entra direto nos grandes; o último não joga nenhum deles. */
const [LEADER, LAST] = [ranked(1), ranked(REAL_CLUBS.length)];
const until = (s: FmCareerState, done: (x: FmCareerState) => boolean): FmCareerState => {
  let next = s;
  for (let i = 0; i < 30 && !done(next); i++) next = pass(next);
  expect(done(next)).toBe(true);
  return next;
};
/** Segunda-feira do Katowice, que dura duas semanas. O clube entra direto e o mercado ainda está aberto. */
const before = quiet(advance(career(LEADER)));
/** Vence a primeira semana inteira: sábado à noite, vivo. */
const alive = (s: FmCareerState) => playWeek(until(s, (x) => day(x) === SATURDAY), true);
/** Quarta-feira da semana dos playoffs, com o clube vivo. */
const inside = (s: FmCareerState) => until(alive(s), (x) => day(x) === 2 && x.week === 3);
/** Cai no primeiro jogo dos playoffs: o domingo em que o mercado abre. */
const after = (s: FmCareerState) => pass(playWeek(until(s, (x) => day(x) === SATURDAY), false));

const top = (s: FmCareerState): NegotiationTable => F.getDepth(s).tables[0];
/** Gente de clube que não disputa o evento desta semana: só a nossa mesa decide. */
const others = (s: FmCareerState) => s.clubs.filter((c) => c.id !== s.userClubId && !weekEvents(s).some((e) => e.edition.field.some((f) => f.clubId === c.id))).flatMap((c) => c.players);
const sit = (s: FmCareerState, kind?: 'EMPRESTIMO') => others(s).map((p) => F.openTable(s, p.id, kind)).find((x) => x !== s)!;
/** Proposta de compra que dá esta parte do limite deles. */
function bid(s: FmCareerState, share: number): FmCareerState {
  const t = top(s);
  const base = F.baseTerms(t) as ClubTerms;
  const rest = F.packageK(s, F.getTableView(s, t.id)!.player, { ...base, cashK: 0 }, t.temper);
  return F.sendTerms(s, t.id, { ...base, cashK: Math.max(0, Math.round(t.limitK * share - rest)) });
}
const renewing = (s: FmCareerState) => {
  const x = F.openTable(s, starters(s)[1].id);
  return F.sendTerms(x, top(x).id, { ...(F.baseTerms(top(x)) as PlayerTerms), salaryK: Math.ceil(top(x).limitK * 1.1) });
};
const kid = (s: FmCareerState) => s.academy[0].id;
/** Proposta que chegou com a regra antiga, no meio do torneio. */
function oldOffer(s: FmCareerState): FmCareerState {
  const free = { ...s, competitions: [] };
  const [player] = starters(s);
  const buyer = F.interestedClubs(s, s.userClubId, player, 100, 1)[0];
  const offered = F.openSaleOffer(free, { playerId: player.id, buyerId: buyer.id, priceK: 100 });
  return { ...offered, competitions: s.competitions };
}

describe('quando o mercado fecha', () => {
  it('evento de uma semana: fecha no sábado do jogo e abre no domingo, com qualquer resultado', () => {
    for (const won of [true, false]) {
      const monday = quiet(career(LEADER));
      expect(F.deskWeek(monday)).toEqual(['ABERTA', 'ABERTA', 'ABERTA', 'ABERTA', 'ABERTA', 'FECHADA', 'ABERTA']);
      const saturday = until(monday, (s) => day(s) === SATURDAY);
      const sunday = firstDayOf(1) + SUNDAY;
      expect(F.deskLock(saturday)).toMatchObject({ from: sunday, until: sunday });
      // Entre um jogo e outro, e depois do último, ainda é dia de campeonato.
      const played = playWeek(saturday, won);
      expect(F.deskLock(played)).toMatchObject({ from: sunday, until: sunday });
      const opened = pass(played);
      expect([F.deskLock(opened), F.openingDay(opened), F.deskOpenedToday(played), F.deskOpenedToday(opened)]).toEqual([null, { day: SUNDAY, sure: true }, false, true]);
    }
  });

  it('evento de duas semanas: fica fechado do primeiro jogo até a queda ou a taça, e diz os dois dias possíveis', () => {
    const [first, last] = [firstDayOf(2) + SUNDAY, firstDayOf(3) + SUNDAY];
    expect(F.deskWeek(before)).toEqual(['ABERTA', 'ABERTA', 'ABERTA', 'ABERTA', 'ABERTA', 'FECHADA', 'TALVEZ']);
    const saturday = until(before, (s) => day(s) === SATURDAY);
    expect(F.deskLock(saturday)).toMatchObject({ from: first, until: last });
    expect(F.deskLock(pass(playWeek(saturday, false)))).toBeNull();
    const won = alive(before);
    expect(F.deskLock(won)).toMatchObject({ from: last, until: last });
    const seen: boolean[] = [];
    let s = won;
    while (F.absDay(s) < last) { s = pass(s); seen.push(!!F.deskLock(s)); }
    expect(seen).toEqual([true, true, true, true, true, true, true, false]);
  });

  it('sem campeonato na semana, ou fora da chave, o mercado fica aberto', () => {
    const out = after(inside(before));
    expect(F.deskLock(out)).toBeNull();
    // A semana que passou continua contada como foi: em campo de segunda a sábado.
    expect(F.deskWeek(out)).toEqual([...Array.from({ length: 6 }, () => 'FECHADA'), 'ABERTA']);
    const rest = advance(quiet(career(LEADER)), 9);
    expect([rest.week, F.closedDesks(rest, SATURDAY).size, F.deskWeek(rest), F.openingDay(rest)]).toEqual([10, 0, Array.from({ length: 7 }, () => 'ABERTA'), null]);
  });

  it('o calendário diz o que esperar das semanas que vêm, e acerta quando elas chegam', () => {
    const plans = [2, 3, 8, 9, 10].map((week) => F.deskPlan(career(LEADER), week));
    expect(plans).toEqual(['PLAYOFFS', 'CONTINUA', 'PLAYOFFS', 'CONTINUA', 'ABERTA']);
    expect(F.openingDay(before)).toEqual({ day: SUNDAY, sure: false });
    // Caiu no sábado: a semana seguinte deixa de ser a dos playoffs dele.
    const saturday = until(before, (s) => day(s) === SATURDAY);
    expect([F.deskPlan(playWeek(saturday, true), 3), F.deskPlan(playWeek(saturday, false), 3)]).toEqual(['CONTINUA', 'ABERTA']);
  });

  it('save de antes das chaves: fecha só no dia do jogo', () => {
    const old = { ...before, competitions: [] };
    expect(F.deskWeek(old)).toEqual(['ABERTA', 'ABERTA', 'ABERTA', 'ABERTA', 'ABERTA', 'FECHADA', 'ABERTA']);
    expect(F.deskLock(old, undefined, SATURDAY)!.eventId).toBeNull();
  });
});

describe('todas as portas', () => {
  const shut = inside(before);
  /** Sexta-feira, a véspera: o prazo de uma conversa aberta aqui ainda está inteiro quando o campeonato começa. */
  const eve = until(before, (s) => day(s) === 4);
  const target = top(sit(eve));
  /** Cada porta: o que se prepara com o mercado aberto e o que se tenta no meio do campeonato. */
  const doors: [string, (s: FmCareerState) => FmCareerState, (s: FmCareerState) => FmCareerState][] = [
    ['sentar para comprar', (s) => s, (s) => F.openTable(s, target.playerId)],
    ['sentar com um agente livre', (s) => s, (s) => F.openTable(s, s.freeAgents[0].id)],
    ['sentar para renovar', (s) => s, (s) => F.openTable(s, starters(s)[0].id)],
    ['responder numa conversa', (s) => sit(s), (s) => bid(s, 0.7)],
    ['aceitar o que pediram', (s) => bid(sit(s), 0.85), (s) => F.acceptCounter(s, top(s).id)],
    ['blefar', (s) => bid(sit(s), 0.85), (s) => F.playBluff(s, top(s).id)],
    ['pressionar', (s) => bid(sit(s), 0.85), (s) => F.playPressure(s, top(s).id)],
    ['sair da mesa', (s) => sit(s), (s) => F.leaveTable(s, top(s).id)],
    ['assinar o combinado', renewing, (s) => F.signTable(s, top(s).id)],
    ['pôr à venda', (s) => s, (s) => F.listPlayer(s, starters(s)[2].id)],
    ['trazer para teste', (s) => s, (s) => F.startPlayerTrial(s, s.freeAgents[1].id)],
    ['emprestar um garoto da base', (s) => s, (s) => F.loanAcademyProspect(s, kid(s), F.loanDestinations(s, kid(s))[0].id, 8)],
    ['chamar o garoto de volta', (s) => F.loanAcademyProspect(s, kid(s), F.loanDestinations(s, kid(s))[0].id, 8), (s) => F.recallAcademyProspect(s, kid(s))],
    ['subir um garoto da base', (s) => s, (s) => F.promoteAcademyProspect(s, kid(s))],
    ['subir pela ordem do olheiro', (s) => s, (s) => F.giveScoutOrder(s, { do: 'PROMOTE', prospectId: kid(s) })],
    ['renovar direto', (s) => s, (s) => F.negotiateContractRenewal(s, starters(s)[0].id, 900, 24)],
    ['assinar direto com um livre', (s) => s, (s) => F.signFreeAgent(s, s.freeAgents[0].id, 900, 24)],
    ['proposta direta a um clube', (s) => s, (s) => F.submitTransferBid(s, target.clubId, target.playerId, { type: 'COMPRA', cashK: 1 })],
  ];

  it.each(doors)('%s: fechada no campeonato, aberta antes e depois', (_, prepare, act) => {
    const ready = prepare(eve);
    expect(act(ready)).not.toBe(ready);
    const closed = inside(ready);
    expect(act(closed)).toBe(closed);
    const opened = after(closed);
    expect(act(opened)).not.toBe(opened);
    expectHealthy(act(opened));
  });

  it('a tela sabe o motivo: a nossa mesa, ou o outro clube em campo', () => {
    const mine = starters(shut)[0].id;
    expect([F.tableBlocker(shut, 'RENOVACAO', mine), F.tableBlocker(shut, 'COMPRA', target.playerId), F.listBlocker(shut, starters(shut)[0])]).toEqual(['MESA_FECHADA', 'MESA_FECHADA', 'CLOSED']);
    expect(F.orderBlocker(shut, { do: 'PROMOTE', prospectId: kid(shut) })).toBe('CLOSED');
    // Fora do evento grande, e bom o bastante para alguém de lá querer vir.
    const small = quiet(advance(career(ranked(20)), 2));
    const busy = small.clubs.filter((c) => F.deskLock(small, c.id));
    expect(F.deskLock(small)).toBeNull();
    // Quem não viria nem com o mercado aberto ouve o motivo de sempre: esperar não resolve.
    expect(new Set(busy.flatMap((c) => c.players.map((p) => F.tableBlocker(small, 'COMPRA', p.id))))).toEqual(new Set(['CLUBE_EM_CAMPO', 'NAO_QUER']));
  });

  it('proposta que chegou com a regra antiga espera o campeonato, e o prazo volta inteiro', () => {
    const s = oldOffer(shut);
    const offer = F.pendingSale(s)!;
    expect(F.saleBlocker(s, offer.ref)).toBe('CLOSED');
    for (const choice of ['ACCEPT', 'DECLINE'] as const) expect(F.resolveDecision(s, offer.id, choice)).toEqual({ state: s, resultCode: 'CLOSED' });
    expect(F.openSaleTable(s, offer.id)).toBe(s);
    expect(F.getAdvanceStops(s)).toEqual([]);
    const opened = after(s);
    const later = F.pendingSale(opened)!;
    expect(later.dueDay! - F.absDay(opened)).toBe(offer.dueDay! - F.absDay(s));
    expect(F.getDecisionChoices(opened, later.id)).toEqual(['ACCEPT', 'DECLINE', 'DEFER']);
    expect(F.getUserClub(F.resolveDecision(opened, later.id, 'ACCEPT').state).players.some((p) => p.id === offer.ref.playerId)).toBe(false);
  });

  it('fechado não é beco: o olheiro sai, o alvo entra na fila e a lista mostra os mesmos nomes', () => {
    const names = (s: FmCareerState) => F.marketTargets(s).map((x) => x.player.id).sort();
    expect(names(shut)).toEqual(names({ ...shut, competitions: [] }));
    expect(F.getDepth(F.assignScoutToPlayer(shut, target.playerId)).scouts).toHaveLength(1);
    expect(F.isQueued(F.queueTalk(shut, target.playerId), target.playerId)).toBe(true);
  });
});

describe('prazo não corre com o mercado fechado', () => {
  it('a conversa aberta volta com os mesmos dias, e a carta chama uma vez só', () => {
    const friday = until(before, (s) => day(s) === 4);
    const s = bid(sit(friday), 0.8);
    const left = top(s).dueDay - F.absDay(s);
    const shut = inside(s);
    expect(top(shut)).toMatchObject({ status: 'ABERTA', heldSince: firstDayOf(2) + SATURDAY });
    expect(F.getAdvanceStops(shut)).toEqual([]);
    const opened = after(shut);
    // Sexta para sábado já tinha passado um dia.
    expect([top(opened).status, top(opened).heldSince, top(opened).dueDay - F.absDay(opened)]).toEqual(['ABERTA', undefined, left - 1]);
    const letters = (x: FmCareerState) => x.inbox.filter((m) => m.desk);
    expect(letters(opened).map((m) => m.desk!.tables)).toEqual([[top(s).playerId]]);
    expect(F.getAdvanceStops(opened).map((x) => x.kind)).toContain('MARKET');
    expect(letters(until(opened, (x) => day(x) === 2))).toHaveLength(1);
  });

  it('contrato que venceria no torneio espera, ganha a semana seguinte e só então acaba', () => {
    // O mês fecha na virada da semana 8 para a 9, no meio do Major.
    const [star] = starters(career(LEADER));
    const major = until(quiet(setPlayers(advance(career(LEADER), 7), (p) => (p.id === star.id ? { contractMonths: 1 } : {}))), (s) => day(s) === SATURDAY);
    const has = (s: FmCareerState) => F.getUserClub(s).players.some((p) => p.id === star.id);
    const lost = advance(playWeek(major, false));
    expect([lost.week, has(lost)]).toEqual([9, false]);
    const held = until(playWeek(major, true), (s) => s.week === 9);
    expect([has(held), F.heldContract(held, star.id)]).toEqual([true, true]);
    const opened = after(held);
    expect(opened.inbox[0].desk!.contracts).toEqual([star.id]);
    const last = until(opened, (s) => s.week === 10 && day(s) === SUNDAY);
    expect([has(last), F.getAdvanceStops(last).some((x) => x.ref?.kind === 'CONTRACT')]).toEqual([true, true]);
    expect([has(pass(last)), F.getDepth(pass(last)).heldContracts]).toEqual([false, {}]);
    const renewed = F.negotiateContractRenewal(opened, star.id, 900, 24);
    expect([F.heldContract(renewed, star.id), has(advance(renewed, 2))]).toEqual([false, true]);
    expectHealthy(pass(last));
  });

  it('a última semana dita no começo é a última semana dele no clube', () => {
    const [one, two, three, loose] = F.getUserClub(career(LAST)).players.map((p) => p.id), months: Record<string, number> = { [one]: 1, [two]: 2, [three]: 3 };
    let s = quiet(setPlayers(career(LAST), (p) => ({ contractMonths: months[p.id] ?? 24 })));
    const at = (id: string) => F.getUserClub(s).players.find((p) => p.id === id);
    expect([one, two, three, loose].map((id) => F.contractEnd(s, at(id)!))).toEqual([4, 8, 12, 96]);
    for (const [id, end] of [[one, 4], [two, 8], [three, 12]] as const) {
      while (F.absWeek(s) < end) s = quiet(advance(s));
      expect([id, F.contractEnd(s, at(id)!), !!at(id)]).toEqual([id, end, true]);
      s = quiet(advance(s));
      expect([id, !!at(id)]).toEqual([id, false]);
    }
    // Com a mesa fechada no fim do mês, a semana que ele ganhou entra na conta.
    const held = patch(setPlayers(s, (p) => ({ contractMonths: p.id === loose ? 1 : 24 })), { heldContracts: { [loose]: F.absWeek(s) + 1 } });
    expect(F.contractEnd(held, F.getUserClub(held).players.find((p) => p.id === loose)!)).toBe(F.absWeek(s) + 1);
  });

  it('disputa, empréstimo e promessa de renovar ganham a semana que o campeonato tomou', () => {
    const player = others(before).find((p) => F.isValuedPlayer(p) && F.openBiddingWar(before, p.id, 1) !== before)!;
    const war = F.openBiddingWar(before, player.id, 1);
    const due = F.getDepth(war).biddingWars[0].deadlineAbsWeek;
    const ends = patch(war, { biddingWars: F.getDepth(war).biddingWars.map((w) => ({ ...w, deadlineAbsWeek: 2 })) });
    const shut = until(alive(ends), (s) => s.week === 3);
    expect([due, F.getDepth(shut).biddingWars[0]]).toEqual([4, expect.objectContaining({ status: 'ABERTA', deadlineAbsWeek: 3 })]);
    const promised = F.makePlayerPromise(before, starters(before)[1].id, 'RENOVAR');
    const [promise] = F.getDepth(promised).promises;
    expect(F.getDepth(until(alive(promised), (s) => s.week === 4)).promises.find((p) => p.id === promise.id)!.deadlineAbsWeek).toBe(promise.deadlineAbsWeek + 1);
    const loaned = setPlayers(before, (p) => (p.id === starters(before)[4].id ? { loan: { ownerClubId: ranked(12), weeksLeft: 1 } } : {}));
    const staying = (s: FmCareerState) => F.getUserClub(s).players.some((p) => p.id === starters(before)[4].id);
    expect([staying(until(alive(loaned), (s) => s.week === 3)), staying(until(alive(loaned), (s) => s.week === 4))]).toEqual([true, false]);
  });

  it('carta sobre contrato não chega nem vale como silêncio no meio do campeonato', () => {
    const shut = inside(before);
    const short = setPlayers(shut, () => ({ contractMonths: 3 }));
    const asked = stage(short, 'CONTRATO', 'ABRE', starters(short)[0].id);
    expect(F.getDepth(asked).arcs.find((a) => a.id === 'arco')!.asked).toBeUndefined();
    const friday = until(before, (s) => day(s) === 2);
    const letter = stage(setPlayers(friday, () => ({ contractMonths: 3 })), 'CONTRATO', 'ABRE', starters(friday)[0].id);
    const arc = (s: FmCareerState) => F.getDepth(s).arcs.find((a) => a.id === 'arco')!;
    expect(arc(letter).asked).toBeTruthy();
    expect(arc(until(alive(letter), (s) => s.week === 3)).asked).toBe(arc(letter).asked);
  });
});

describe('falar com ele depois do torneio', () => {
  it('o nome marcado chega numa carta quando o mercado abre, e sentar tira ele da fila', () => {
    const shut = inside(before);
    const [a, b] = [shut.freeAgents[0].id, shut.freeAgents[1].id];
    expect(F.queueTalk(before, a)).toBe(before);
    const marked = F.queueTalk(F.queueTalk(shut, a), b);
    expect(F.queueTalk(marked, a)).toBe(marked);
    expect([F.isQueued(marked, a), F.isQueued(F.unqueueTalk(marked, b), b)]).toEqual([true, false]);
    const opened = after(marked);
    const [letter] = opened.inbox.filter((m) => m.desk);
    expect(letter.desk).toEqual({ event: F.deskLock(shut)!.name, talks: [a, b], tables: [], contracts: [] });
    const stop = F.getAdvanceStops(opened).find((x) => x.kind === 'MARKET')!;
    expect([stop.mandatory, F.getAdvanceStops(opened).at(-1)!.kind]).toEqual([false, 'MARKET']);
    const seated = F.openTable(opened, a);
    expect([F.isQueued(seated, a), F.deskPending(seated, letter.desk!).talks]).toEqual([false, [b]]);
    // Falou com os dois: a parada se resolve sozinha.
    const both = F.syncDecisions(F.openTable(seated, b));
    expect(F.getAdvanceStops(both).some((x) => x.kind === 'MARKET')).toBe(false);
    expect(F.syncDecisions(both)).toBe(both);
    expectHealthy(both);
  });

  it('renovar com o nosso titular não espera o Major acabar para os outros: ele vem na carta do domingo em que caímos', () => {
    const major = until(playWeek(until(quiet(advance(career(LEADER), 7)), (s) => day(s) === SATURDAY), true), (s) => s.week === 9 && day(s) === 2);
    const own = starters(major)[1];
    expect([F.tableBlocker(major, 'RENOVACAO', own.id), F.heldByMajor(major, own)]).toEqual(['MESA_FECHADA', true]);
    const opened = after(F.queueTalk(major, own.id));
    expect([day(opened), F.tableBlocker(opened, 'RENOVACAO', own.id)]).toEqual([SUNDAY, null]);
    expect(opened.inbox.find((m) => m.desk)?.desk?.talks).toEqual([own.id]);
  });

  it('a fila é só para quem um campeonato segura: quem não quer vir continua sem querer', () => {
    const saturday = until(quiet(career(LAST)), (s) => day(s) === SATURDAY);
    const why = (s: FmCareerState, id: string) => F.tableBlocker(s, 'COMPRA', id);
    const never = others(saturday).find((p) => why(saturday, p.id) === 'NAO_QUER')!;
    const later = others(saturday).find((p) => why(saturday, p.id) === 'MESA_FECHADA')!;
    const sunday = pass(playWeek(saturday, true));
    expect([F.opensLater('NAO_QUER'), why(sunday, never.id), F.opensLater('MESA_FECHADA'), why(sunday, later.id)]).toEqual([false, 'NAO_QUER', true, null]);
    // Do corte ao fim do Major, o titular de um classificado espera mesmo com o nosso mercado aberto.
    const major = quiet(advance(career(LAST), 6));
    const held = major.clubs.find((c) => major.majorInvites!.clubIds.includes(c.id) && !F.deskLock(major, c.id))!.players.find((p) => p.isStarter)!;
    expect([F.deskLock(major), F.heldByMajor(major, held)]).toEqual([null, true]);
    const marked = F.queueTalk(major, held.id);
    expect([F.isQueued(marked, held.id), F.whoWaits(marked).talks]).toEqual([true, [held.id]]);
    // O Major de Austin acaba no domingo da semana 9.
    expect(F.whoWaits(until(marked, (s) => s.week === 9)).talks).toEqual([held.id]);
    const told = until(marked, (s) => s.week === 10);
    expect([F.whoWaits(told).talks, told.inbox.find((m) => m.desk)!.desk]).toEqual([[], { event: null, talks: [held.id], tables: [], contracts: [] }]);
  });

  it('sem ninguém esperando, o mercado abre sem parar o relógio, e o diário registra uma vez por evento', () => {
    const opened = after(inside(before));
    expect(F.getAdvanceStops(opened).some((x) => x.kind === 'MARKET')).toBe(false);
    expect(F.getDiary(opened).log.filter((n) => n.code === 'DESK_OPEN' && n.at === F.absDay(opened))).toHaveLength(1);
    expect(F.getDiary(until(opened, (s) => day(s) === 3)).log.filter((n) => n.code === 'DESK_OPEN' && n.at >= F.absDay(opened))).toHaveLength(1);
  });
});

describe('faltou gente', () => {
  it('com menos de cinco, a base e um empréstimo de quatro semanas valem no meio do campeonato', () => {
    const shut = inside(before);
    const four = { ...shut, clubs: shut.clubs.map((c) => (c.id === shut.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter).slice(0, 4) } : c)) };
    expect([F.needsCover(shut), F.needsCover(four)]).toEqual([false, true]);
    const up = F.promoteAcademyProspect(four, kid(four));
    expect(F.getUserClub(up).players).toHaveLength(5);
    // Chegou alguém: a porta volta a fechar.
    expect([F.needsCover(up), F.promoteAcademyProspect(up, up.academy[0].id)]).toEqual([false, up]);
    const seated = sit(four, 'EMPRESTIMO');
    let deal = seated;
    for (let i = 0; i < 4 && top(deal).status === 'ABERTA'; i++) deal = top(deal).counter ? F.acceptCounter(deal, top(deal).id) : bid(deal, 1.05);
    expect(top(deal).status).toBe('ACORDO');
    const signed = F.signTable(deal, top(deal).id, true);
    expect(F.getUserClub(signed).players.find((p) => p.id === top(seated).playerId)!.loan!.weeksLeft).toBe(F.COVER_WEEKS);
    // Comprar segue fechado, com a base e o empréstimo abertos.
    const buying = others(four).map((p) => F.tableBlocker(four, 'COMPRA', p.id));
    expect([buying.includes(null), buying.includes('MESA_FECHADA')]).toEqual([false, true]);
  });
});

describe('o circuito segue a mesma regra', () => {
  // Um que joga todo playoff, um do meio e um que quase não joga.
  it('duas temporadas no automático: ninguém vivo num evento compra ou vende, o circuito negocia como antes e o elenco nunca fica curto', { timeout: 120_000 }, () => {
    const total: number[] = [];
    for (const id of [ranked(2), ranked(20), LAST]) {
      let s = F.createFmCareer(id);
      for (const season of [1, 2]) {
        const seen = new Set<string>();
        while (s.season === season) {
          const closed = F.closedDesks(s, 0);
          for (const m of F.getDepth(s).moves.filter((x) => x.status === 'FECHADO' && x.dueAbsWeek === F.absWeek(s))) {
            seen.add(m.id);
            expect([m.playerNick, closed.has(m.fromClubId) || closed.has(m.toClubId)]).toEqual([m.playerNick, false]);
          }
          const week = F.absWeek(s);
          expect(F.getUserClub(s).players.length).toBeGreaterThanOrEqual(5);
          s = F.advanceCareerWeek(s);
          expect(F.absWeek(s)).toBe(week + 1);
        }
        total.push(seen.size);
      }
      expectHealthy(s);
    }
    // Antes da regra eram 37,4 por temporada.
    const mean = total.reduce((a, b) => a + b, 0) / total.length;
    expect(mean).toBeGreaterThan(33);
    expect(mean).toBeLessThan(42);
  });
});
