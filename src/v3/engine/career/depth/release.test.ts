// Rescindir: o que custa, o que muda no grupo e quando não dá.
import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { syncFinances } from '../shared.ts';
import { advance, atDesk, career, expectHealthy, patch, quiet, rich, setPlayers, starters } from './testKit.ts';

const club = (s: FmCareerState) => F.getUserClub(s);
const at = (s: FmCareerState, id: string) => club(s).players.find((p) => p.id === id);
const one = (s: FmCareerState, id: string, change: object) => syncFinances(setPlayers(s, (p) => (p.id === id ? change : {})));
/** Segunda-feira com a mesa aberta e gente no banco. */
const s0 = quiet(atDesk(career('mibr')));
const spare = club(s0).players.find((p) => !p.isStarter && !p.loan)!;
const starter = starters(s0).find((p) => !F.saleImpact(s0, p.id, 0)!.idol)!;

describe('o preço', () => {
  it('é metade dos salários que faltam, no mínimo dois e no máximo seis', () => {
    const months = [1, 2, 4, 5, 8, 12, 24, 36];
    expect(months.map((contractMonths) => F.severanceMonths({ ...spare, contractMonths }))).toEqual([2, 2, 2, 2.5, 4, 6, 6, 6]);
    expect(F.severanceK({ ...spare, salaryK: 9.5, contractMonths: 24 })).toBe(57);
  });
});

describe('quem sai', () => {
  it('reserva custa só o caixa: a folha cai, ele fica livre e ninguém no grupo reclama', () => {
    const next = F.releasePlayer(s0, spare.id);
    expect([club(next).balanceK - club(s0).balanceK, next.finances.monthlyPayrollK - s0.finances.monthlyPayrollK]).toEqual([-F.severanceK(spare), -spare.salaryK]);
    expect(next.freeAgents.find((p) => p.id === spare.id)).toMatchObject({ clubId: 'free-agent', isStarter: false, contractMonths: 0 });
    expect([next.chemistry, next.hltv.fanSupport, starters(next).map((p) => p.id)]).toEqual([s0.chemistry, s0.hltv.fanSupport, starters(s0).map((p) => p.id)]);
    expect(next.finances.ledger[0]).toMatchObject({ label: `Rescisão: ${spare.nick}`, amountK: -F.severanceK(spare), category: 'FOLHA' });
    expectHealthy(next);
  });

  it('titular passa a vaga a quem a tela disse, e o grupo perde o que ela mostrou', () => {
    const impact = F.saleImpact(s0, starter.id, 0)!, next = F.releasePlayer(s0, starter.id);
    expect([next.chemistry - s0.chemistry, impact.chemistry]).toEqual([-2, -2]);
    expect(starters(next).map((p) => p.id)).toContain(impact.replacement!.id);
    expectHealthy(next);
  });

  it('ídolo custa também torcida e moral de quem anda com ele', () => {
    const idol = starters(s0).find((p) => F.saleImpact(s0, p.id, 0)!.idol)!;
    const impact = F.saleImpact(s0, idol.id, 0)!, next = F.releasePlayer(s0, idol.id);
    expect(next.chemistry - s0.chemistry).toBe(impact.chemistry);
    expect(next.hltv.fanSupport).toBe(Math.max(0, s0.hltv.fanSupport + impact.fans));
    for (const f of impact.friends) expect(at(next, f.id)!.morale).toBe(Math.max(0, at(s0, f.id)!.morale + f.morale));
    expect(next.news.some((n) => n.title === `O vestiário sente a saída de ${idol.nick}`)).toBe(true);
  });

  it('não deixa conversa pendurada: proposta por ele, promessa e cláusula vão junto', () => {
    const [buyer] = F.interestedClubs(s0, s0.userClubId, starter, 300, 1);
    const asked = F.makePlayerPromise(patch(s0, { clauses: { [starter.id]: { ...F.NO_CLAUSES, prizeSharePct: 5 } } }), starter.id, 'SEM_BANCO');
    const s = F.openSaleOffer(asked, { playerId: starter.id, buyerId: buyer.id, priceK: 300 }), { id } = F.pendingSale(s)!;
    const next = F.releasePlayer(s, starter.id), depth = F.getDepth(next);
    expect([F.findDecision(next, id)!.status, F.pendingSale(next), depth.clauses, depth.promises[0].status]).toEqual(['VOID', null, {}, 'CANCELADA']);
    expect(F.getAdvanceStops(F.syncDecisions(next)).some((x) => x.kind === 'SALE')).toBe(false);
    const later = advance(next, 6);
    expect(at(later, starter.id)).toBeUndefined();
    expectHealthy(later);
  });

  it('a renovação que estava na mesa acaba junto', () => {
    const s = F.openTable(s0, spare.id, 'RENOVACAO');
    expect(F.openTables(s)).toHaveLength(1);
    const next = F.releasePlayer(s, spare.id);
    expect([F.openTables(next), F.getAdvanceStops(F.syncDecisions(next)).filter((x) => x.kind === 'TABLE')]).toEqual([[], []]);
  });
});

describe('quando não dá', () => {
  const why = (s: FmCareerState, id = spare.id) => {
    const code = F.releaseBlocker(s, at(s, id)!);
    // O botão que não aparece também não funciona.
    if (code) expect(F.releasePlayer(s, id)).toBe(s);
    return code;
  };
  it('ficar com menos de cinco, emprestado, quem já foi embora e partida aberta', () => {
    const five = { ...s0, clubs: s0.clubs.map((c) => (c.id === s0.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter) } : c)) };
    expect([why(s0), why(five, starter.id)]).toEqual([null, 'NO_REPLACEMENT']);
    expect(why(one(s0, spare.id, { loan: { ownerClubId: 'furia', weeksLeft: 3 } }))).toBe('LOANED');
    expect(why(one(s0, spare.id, { contractMonths: 0 }))).toBe('NO_CONTRACT');
    expect(why({ ...s0, liveMatch: {} as FmCareerState['liveMatch'] })).toBe('LIVE');
  });

  it('durante o campeonato o mercado está fechado, e do corte ao fim do Major o titular fica', () => {
    const cup: FmCareerState = { ...s0, diary: { ...F.getDiary(s0), day: F.MATCH_DAY } };
    const shut = Array.from({ length: 12 }).reduce<FmCareerState>((s) => (F.deskLock(s) ? s : { ...quiet(advance(s)), diary: { ...F.getDiary(quiet(advance(s))), day: F.MATCH_DAY } }), cup);
    expect(F.deskLock(shut)).not.toBeNull();
    expect(why(shut, club(shut).players.find((p) => !p.loan && p.contractMonths > 0 && !p.isStarter)!.id)).toBe('CLOSED');
    const major = quiet(advance(career('furia'), 6)), out = club(major).players.find((p) => !p.isStarter)!;
    expect([why(major, starters(major)[0].id), why(major, out.id)]).toEqual(['MAJOR', null]);
  });

  it('no ultimato pode: cortar folha é a saída dele', () => {
    const s = { ...s0, boardroom: { ...s0.boardroom, ultimatum: { startedAbsWeek: 1, deadlineAbsWeek: 9, winsNeeded: 3, wins: 0 } } };
    expect([F.listBlocker(s, spare), why(s)]).toEqual(['FROZEN', null]);
    expect(F.releasePlayer(s, spare.id).finances.monthlyPayrollK).toBe(s.finances.monthlyPayrollK - spare.salaryK);
  });
});

describe('caixa no vermelho', () => {
  it('a carta leva ao elenco e diz onde se corta folha', () => {
    const next = quiet(advance(syncFinances(rich(quiet(advance(career('sementesdomal'), 3)), -500)), 1));
    const letter = next.inbox.find((m) => m.subject === 'Caixa no vermelho')!;
    expect([letter.link, letter.body.endsWith('No Elenco, abra um jogador para vender ou rescindir.')]).toEqual(['ELENCO', true]);
  });
});
