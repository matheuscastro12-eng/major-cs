import { describe, expect, it } from 'vitest';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { pushInbox } from './shared.ts';
import { career, patch, playWeek, quiet, setPlayers, starters } from './depth/testKit.ts';

const step = (s: FmCareerState, n = 1) => Array.from({ length: n }).reduce<FmCareerState>((x) => F.stepCareerDay(x).state, s);
const offer = (s: FmCareerState) => F.openSaleOffer(s, { playerId: 'furia-trovz', buyerId: 'aurora', priceK: 310 });
const kinds = (s: FmCareerState) => F.getAdvanceStops(s).map((x) => x.kind);
const wednesday = () => step(quiet(career()), 2);

/** A demo da partida, ou o resumo da semana quando não há o que rever, vem por último na fila do domingo e tem teste próprio (review.test.ts): aqui ela é deixada como está. */
const afterReview = (s: FmCareerState) => {
  const last = F.getAdvanceStops(s).at(-1);
  return last?.kind === 'REVIEW' || last?.kind === 'WEEK' ? F.resolveDecision(s, last.id, 'SKIP').state : s;
};

describe('fila de decisões', () => {
  it('ordena por prioridade, sem depender da ordem da lista', () => {
    const hurt = F.syncDecisions(setPlayers(offer(wednesday()), (p) => (p.id === 'furia-fallen' ? { morale: 30 } : {})));
    expect(kinds(hurt)).toEqual(['SALE', 'MORALE']);
    const flipped = { ...hurt, diary: { ...hurt.diary!, events: [...hurt.diary!.events].reverse() } };
    expect(F.getAdvanceStops(flipped)).toEqual(F.getAdvanceStops(hurt));
  });

  it('proposta para o dia, dorme quando adiada e volta obrigatória no prazo', () => {
    const open = offer(wednesday());
    const id = F.getAdvanceStops(open)[0].id;
    expect(F.stepCareerDay(open).moved).toBe(false);
    const later = F.resolveDecision(open, id, 'DEFER').state;
    expect(kinds(later)).toEqual([]);
    expect(F.getDeferredDecisions(later).map((d) => d.id)).toEqual([id]);
    const friday = step(later, 2);
    expect([F.getDiary(friday).day, F.getAdvanceStops(friday)[0].priority, F.getDecisionChoices(friday, id)]).toEqual([4, 2, ['ACCEPT', 'DECLINE', 'LAPSE']]);
    const lapsed = F.resolveDecision(friday, id, 'LAPSE');
    expect(lapsed.resultCode).toBe('LAPSED');
    expect(F.getUserClub(lapsed.state)).toEqual(F.getUserClub(friday));
    expect(F.getDiary(step(lapsed.state)).day).toBe(5);
  });

  it('ler não resolve, responder duas vezes devolve a mesma referência', () => {
    const open = offer(wednesday());
    const id = F.getAdvanceStops(open)[0].id;
    expect(kinds(F.markInboxRead(open, open.inbox[0].id))).toEqual(['SALE']);
    const done = F.resolveDecision(open, id, 'DECLINE').state;
    expect(F.resolveDecision(done, id, 'DECLINE').state).toBe(done);
    expect(F.resolveDecision(done, id, 'ACCEPT').state).toBe(done);
    expect(F.resolveDecision(done, 'nada', 'ACCEPT').resultCode).toBe('NOT_FOUND');
  });

  it('proposta aberta não sai da caixa com 60 cartas novas', () => {
    let s = offer(wednesday());
    const { id } = s.inbox[0];
    for (let i = 0; i < 60; i++) s = pushInbox(s, { from: 'IMPRENSA', senderName: 'x', subject: `${i}`, body: '', choices: [] });
    expect(s.inbox.some((m) => m.id === id)).toBe(true);
    expect(s.inbox.length).toBe(51);
  });

  it('resposta por outra tela libera o relógio', () => {
    const fresh = { ...career(), matchHistory: [] };
    // Perder o clássico abre coletiva.
    let s = playWeek(F.shiftRivalry(fresh, F.getNextFmOpponent(fresh)!.id, 60, 'teste'), false);
    s = { ...s, matchHistory: [s.matchHistory[0], s.matchHistory[0], s.matchHistory[0]] };
    const press = F.getOpenPress(s)[0];
    const letter = s.inbox.find((m) => m.pressId === press.id)!;
    s = { ...s, diary: { ...F.getDiary(s), events: [{ id: 'c', ref: { kind: 'MAIL', sourceId: letter.id }, openedDay: 5, status: 'OPEN' }] } };
    expect(kinds(s)).toContain('MAIL');
    const answered = F.syncDecisions(F.answerPressConference(s, press.id, 'HUMILDE_PROFISSIONAL'));
    expect(kinds(answered)).not.toContain('MAIL');
    expect(F.getDiary(answered).events.find((e) => e.id === 'c')!.status).toBe('RESOLVED');
  });

  it('quinteto inválido vem antes do pré-jogo', () => {
    const saturday = step(quiet(career()), 5);
    const four = setPlayers(saturday, (p) => (p.id === starters(saturday)[0].id ? { isStarter: false } : {}));
    expect(kinds(four)).toEqual(['LINEUP', 'FIXTURE']);
    expect(F.delegateCurrentFixture(four, F.getDayContext(four).fixture!.key)).toBe(four);
  });

  it('com menos de cinco, nenhuma porta abre a partida, e completar o time a reabre', () => {
    const saturday = step(quiet(career()), 5), key = F.getDayContext(saturday).fixture!.key;
    for (const missing of [1, 2, 5]) {
      const out = new Set(starters(saturday).slice(0, missing).map((p) => p.id));
      const short = setPlayers(saturday, (p) => (out.has(p.id) ? { isStarter: false } : {}));
      expect([F.canPlayFixture(short, key), F.getAdvanceStops(short)[0].kind], `faltam ${missing}`).toEqual([false, 'LINEUP']);
      expect([F.playCurrentFixture(short, key), F.delegateCurrentFixture(short, key), F.delegateRestOfWeek(short)].every((x) => x === short), `faltam ${missing}`).toBe(true);
      expect(F.playCurrentFixture(F.completeLineup(short), key).liveMatch?.units).toHaveLength(10);
    }
  });

  it('último mês de contrato para no domingo do fechamento e só ali', () => {
    let s = quiet({ ...career(), week: 4 });
    s = setPlayers(s, (p) => (p.id === 'furia-fallen' ? { contractMonths: 1 } : {}));
    s = step(quiet({ ...s, diary: { ...F.getDiary(s), day: 5, enteredThrough: 26 } }), 1);
    s = F.delegateRestOfWeek(s);
    s = afterReview(step(s));
    expect([F.getDiary(s).day, kinds(s)]).toEqual([6, ['CONTRACT']]);
    const { id } = F.getAdvanceStops(s)[0];
    const renewed = F.negotiateContractRenewal(s, 'furia-fallen', 999, 24);
    expect(kinds(F.syncDecisions(renewed))).toEqual([]);
    const gone = step(F.resolveDecision(s, id, 'LET_GO').state);
    expect(gone.freeAgents.some((p) => p.id === 'furia-fallen')).toBe(true);
  });

  it('quem já foi embora para o relógio no mesmo domingo, e a carta da segunda diz quem ficou com a vaga', () => {
    const [who] = starters(career());
    let s = setPlayers(quiet({ ...career(), week: 4 }), (p) => (p.id === who.id ? { contractMonths: 0 } : {}));
    s = step(quiet({ ...s, diary: { ...F.getDiary(s), day: 5, enteredThrough: 26 } }), 1);
    s = afterReview(step(F.delegateRestOfWeek(s)));
    expect([F.getDiary(s).day, kinds(s)]).toEqual([6, ['CONTRACT']]);
    const sub = F.saleImpact(s, who.id, 0)!.replacement!;
    const monday = step(F.resolveDecision(s, F.getAdvanceStops(s)[0].id, 'LET_GO').state);
    expect(monday.freeAgents.some((p) => p.id === who.id)).toBe(true);
    expect(starters(monday).some((p) => p.id === sub.id)).toBe(true);
    expect(monday.inbox.find((m) => m.subject === `${who.nick} foi embora`)!.body).toContain(`${sub.nick} entra no time titular.`);
  });

  it('o fim do empréstimo também chega por carta, com quem entra no lugar', () => {
    const who = starters(career())[4];
    const lent = setPlayers(career(), (p) => (p.id === who.id ? { loan: { ownerClubId: 'mouz', weeksLeft: 1 } } : {}));
    const next = F.advanceCareerWeek(lent);
    const letter = next.inbox.find((m) => m.subject === `Fim do empréstimo de ${who.nick}`)!;
    expect(starters(next).some((p) => letter.body.includes(`${p.nick} entra no time titular.`))).toBe(true);
  });

  it('leilão no último domingo pede confirmação', () => {
    const saturday = step(quiet(career()), 5);
    const war = { id: 'g', playerId: 'x', playerNick: 'x', sellerClubId: 'faze', sellerName: 'FaZe', askK: 1, userBidK: 1, clauses: F.NO_CLAUSES, rivals: [], round: 1, deadlineAbsWeek: 1, status: 'ABERTA' as const, log: [] };
    let s = patch(saturday, { biddingWars: [war] });
    s = afterReview(step(quiet(F.delegateRestOfWeek(s))));
    expect(kinds(s)).toEqual(['WAR']);
    expect(kinds(F.resolveDecision(s, F.getAdvanceStops(s)[0].id, 'HOLD').state)).toEqual([]);
  });
});
