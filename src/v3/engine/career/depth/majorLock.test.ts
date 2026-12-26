// Do corte ao fim do Major, titular de clube classificado não sai. Vale para os dois lados: o nosso também fica.
import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { checkReleaseClauses, rollIncomingSale } from './deals.ts';
import { advance, career, patch, quiet, starters } from './testKit.ts';

/** Segunda-feira depois do corte, com o clube classificado e a mesa dele aberta. */
const locked = quiet(advance(career('furia'), 6));
const own = starters(locked)[1];
/** O mesmo dia, sem a lista de convidados: é como se o clube tivesse ficado fora. */
const free = (s: FmCareerState): FmCareerState => ({ ...s, majorInvites: null });
/** A mesma semana 7 em outra temporada: o sorteio é outro, e o elenco, o mesmo. */
const at = (s: FmCareerState, day: F.FmDay, season: number): FmCareerState => ({ ...s, season, diary: { ...F.getDiary(s), day, cooldownUntil: {}, events: [] } });
const SEASONS = Array.from({ length: 400 }, (_, i) => i + 1);
const sale = (s: FmCareerState) => F.pendingSale(s)?.ref ?? null;
/** Proposta que já estava na mesa quando a trava chegou. */
function waiting(): FmCareerState {
  const [buyer] = F.interestedClubs(free(locked), 'furia', own, 300, 1);
  const s = F.openSaleOffer(free(locked), { playerId: own.id, buyerId: buyer.id, priceK: 300 });
  expect(sale(s)?.playerId).toBe(own.id);
  return { ...s, majorInvites: locked.majorInvites };
}

describe('titular nosso, classificado para o Major', () => {
  it('a semana 7 vem depois do corte, e a FURIA está na lista', () => {
    expect([locked.week, F.getMarketWindow(7).phase, F.heldByMajor(locked, own), F.deskLock(locked)]).toEqual([7, 'TRAVADA', true, null]);
  });

  it('proposta que já estava na mesa espera: ninguém assina, ninguém cobra e o prazo não corre', () => {
    const s = waiting(), { id, dueDay } = F.pendingSale(s)!;
    const answer = F.resolveDecision(s, id, 'ACCEPT');
    expect([answer.resultCode, answer.state]).toEqual(['MAJOR', s]);
    expect([F.isPaused('MAJOR'), F.getAdvanceStops(s).some((x) => x.id === id)]).toEqual([true, false]);
    // O Major acaba no domingo da semana 9: ele volta a poder sair na segunda da 10.
    expect(F.ourMajorLock(s, own.id)).toMatchObject({ from: 9 * F.DAYS_PER_WEEK, until: 9 * F.DAYS_PER_WEEK });
    const friday = F.syncDecisions({ ...F.syncDecisions(s), week: 9, diary: { ...F.getDiary(F.syncDecisions(s)), day: 4 } });
    expect(F.findDecision(friday, id)).toMatchObject({ status: 'OPEN', dueDay });
  });

  it('o prazo volta inteiro na segunda depois do Major', () => {
    const s = F.syncDecisions(waiting()), { id, dueDay } = F.pendingSale(s)!, days = 21;
    const later: FmCareerState = { ...s, week: 10, diary: { ...F.getDiary(s), day: 0 } };
    const back = F.syncDecisions(later);
    expect(F.findDecision(back, id)).toMatchObject({ status: 'OPEN', dueDay: dueDay! + days });
  });

  it('clube nenhum liga por ele, e o sorteio dos outros é o mesmo de antes', () => {
    const seen = { same: 0, silent: 0 };
    for (const season of SEASONS) for (const day of [1, 2, 3] as const) {
      const s = at(locked, day, season), was = sale(rollIncomingSale(free(s))), now = sale(rollIncomingSale(s));
      if (!was) { expect(now).toBeNull(); continue; }
      const starter = starters(s).some((p) => p.id === was.playerId);
      expect([season, day, now && { ...now, messageId: '' }]).toEqual([season, day, starter ? null : { ...was, messageId: '' }]);
      seen[starter ? 'silent' : 'same']++;
    }
    expect([seen.same > 0, seen.silent > 0]).toEqual([true, true]);
  });

  it('nem a multa barata tira ele daqui', () => {
    const tied = patch(locked, { clauses: { [own.id]: { ...F.NO_CLAUSES, releaseClauseK: 10 } } });
    const leaves = (s: FmCareerState) => !F.getUserClub(checkReleaseClauses(s)).players.some((p) => p.id === own.id);
    const paid = SEASONS.filter((season) => leaves({ ...free(tied), season }));
    expect(paid.length).toBeGreaterThan(0);
    expect(paid.filter((season) => leaves({ ...tied, season }))).toEqual([]);
  });

  it('colocar à venda e pôr na troca ficam para depois', () => {
    expect([F.listBlocker(locked, own), F.listPlayer(locked, own.id) === locked]).toEqual(['MAJOR', true]);
    expect([F.listBlocker(free(locked), own), F.canList(free(locked), own)]).toEqual([null, true]);
  });

  it('a conversa de compra por um titular travado também para, dos dois lados', () => {
    const rival = locked.clubs.find((c) => c.id !== 'furia' && locked.majorInvites!.clubIds.includes(c.id))!, target = rival.players.find((p) => p.isStarter)!;
    const table = { kind: 'COMPRA' as const, clubId: rival.id, playerId: target.id };
    expect(F.tableLock(locked, table)?.from).toBe(F.ourMajorLock(locked, own.id)!.from);
    expect(F.tableLock(locked, { kind: 'VENDA', clubId: rival.id, playerId: own.id })?.from).toBe(F.ourMajorLock(locked, own.id)!.from);
    expect(F.tableLock(locked, { kind: 'RENOVACAO', clubId: 'furia', playerId: own.id })).toBeNull();
  });
});
