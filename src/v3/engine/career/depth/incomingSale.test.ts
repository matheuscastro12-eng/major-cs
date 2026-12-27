import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { ensureFiveStarters } from '../shared.ts';
import { career, expectHealthy, patch, quiet, setPlayers, starters } from './testKit.ts';

const offer = (s: FmCareerState, playerId = 'furia-trovz') => F.openSaleOffer(quiet(s), { playerId, buyerId: 'aurora', priceK: 310 });
const id = (s: FmCareerState) => F.getDiary(s).events[0].id;
const club = (s: FmCareerState, c = s.userClubId) => s.clubs.find((x) => x.id === c)!;
const money = (s: FmCareerState) => s.clubs.reduce((n, c) => n + c.balanceK, 0);
const editBuyer = (s: FmCareerState, change: object) => ({ ...s, clubs: s.clubs.map((c) => (c.id === 'aurora' ? { ...c, ...change } : c)) });

describe('proposta recebida', () => {
  it('vende reserva uma vez, com dinheiro conservado', () => {
    const s = offer(career());
    const { state, resultCode } = F.resolveDecision(s, id(s), 'ACCEPT');
    expect(resultCode).toBe('SOLD');
    expect([club(state).balanceK - club(s).balanceK, money(state), state.chemistry]).toEqual([310, money(s), s.chemistry]);
    expect(club(state, 'aurora').players.some((p) => p.id === 'furia-trovz')).toBe(true);
    expect(state.inbox[0]).toMatchObject({ answered: true, decisionId: id(s) });
    expect(F.resolveDecision(state, id(s), 'ACCEPT').state).toBe(state);
    expect(state.negotiations).toEqual(s.negotiations);
    expectHealthy(state);
  });

  it('vende titular: o reserva sobe, a química cai 2 e a preparação esquece quem saiu', () => {
    let s = F.makePlayerPromise(career(), 'furia-yekindar', 'SEM_BANCO');
    s = patch(s, { clauses: { 'furia-yekindar': { ...F.NO_CLAUSES, prizeSharePct: 5 } } });
    s = F.setWeeklySchedule(s, [{ kind: 'AIM_DM', playerId: 'furia-yekindar' }, { kind: 'DESCANSO' }, { kind: 'DESCANSO' }, { kind: 'DESCANSO' }, { kind: 'DESCANSO' }]);
    s = F.setMapPlaybook(s, 'de_nuke', { ctAnchors: { A: 'furia-yekindar', B: starters(s).find((p) => p.id !== 'furia-yekindar')!.id } });
    s = offer(s, 'furia-yekindar');
    const { state } = F.resolveDecision(s, id(s), 'ACCEPT');
    expect(starters(state).map((p) => p.id)).toContain('furia-trovz');
    expect(state.chemistry).toBe(s.chemistry - 2);
    const d = F.getDepth(state);
    expect([d.clauses, d.promises[0].status, d.schedule.blocks[0]]).toEqual([{}, 'CANCELADA', { kind: 'AIM_DM' }]);
    expect(JSON.stringify(d.playbooks.de_nuke!.ctAnchors)).not.toContain('furia-yekindar');
    expectHealthy(state);
  });

  it('recusar não mexe em posse nem caixa', () => {
    const s = offer(career());
    const { state } = F.resolveDecision(s, id(s), 'DECLINE');
    expect(state.clubs).toBe(s.clubs);
    expect(F.getAdvanceStops(state)).toEqual([]);
  });

  it('negócio que perdeu a validade vira retirada, sem transferência', () => {
    const s = offer(career());
    const full = Array.from({ length: 3 }, (_, i) => ({ ...club(s, 'aurora').players[0], id: `x${i}`, isStarter: false }));
    const cases: [string, FmCareerState][] = [
      ['BUYER_FUNDS', editBuyer(s, { balanceK: 10 })],
      ['BUYER_FULL', editBuyer(s, { players: [...club(s, 'aurora').players, ...full] })],
      ['LOANED', setPlayers(s, (p) => (p.id === 'furia-trovz' ? { loan: { ownerClubId: 'faze', weeksLeft: 3 } } : {}))],
      ['FROZEN', { ...s, boardroom: { ...s.boardroom, ultimatum: { startedAbsWeek: 0, deadlineAbsWeek: 5, winsNeeded: 1, wins: 0 } } }],
      ['CLAUSE', patch(s, { clauses: { 'furia-trovz': { ...F.NO_CLAUSES, releaseClauseK: 200 } } })],
      ['PLAYER_GONE', { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.id !== 'furia-trovz') } : c)) }],
    ];
    for (const [reason, broken] of cases) {
      const r = F.resolveDecision(broken, id(s), 'ACCEPT');
      expect([reason, r.resultCode, F.findDecision(r.state, id(s))]).toMatchObject([reason, 'WITHDRAWN', { status: 'VOID', outcome: reason }]);
      expect(r.state.clubs).toBe(broken.clubs);
      expect(F.getAdvanceStops(broken).map((x) => x.kind)).not.toContain('SALE');
    }
  });

  it('com cinco jogadores não há venda nem jovem inventado', () => {
    const s = career();
    const five = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? ensureFiveStarters({ ...c, players: c.players.filter((p) => p.isStarter) }, 'x') : c)) };
    expect(F.openSaleOffer(five, { playerId: 'furia-fallen', buyerId: 'aurora', priceK: 100 })).toBe(five);
  });

  it('a carta comum não liquida venda', () => {
    const s = offer(career());
    expect(F.answerInboxMessage(s, s.inbox[0].id, 'ACCEPT')).toBe(s);
  });
});
