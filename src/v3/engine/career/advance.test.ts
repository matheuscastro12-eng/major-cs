// A confiança da diretoria vale dinheiro fora da crise: o conselho adianta, pede vitórias em troca e cobra quando elas não vêm.
import { describe, expect, it } from 'vitest';
import { winsGoal } from './board.ts';
import { advance, career, expectHealthy, playSeries, quiet, rich } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState, SponsorGoal } from './fmCareer.ts';

const trust = (s: FmCareerState, confidence: number): FmCareerState => ({ ...s, board: { ...s.board, confidence } });
const cash = (s: FmCareerState) => F.getUserClub(s).balanceK;
const debt = (s: FmCareerState) => s.boardroom.goals.find((g) => g.advance)!;
const edit = (s: FmCareerState, change: Partial<SponsorGoal>): FmCareerState =>
  ({ ...s, boardroom: { ...s.boardroom, goals: s.boardroom.goals.map((g) => (g.advance ? { ...g, ...change } : g)) } });
/** Semana 4, sem conversa esperando. */
const atWork = (id: string, confidence = 80) => trust(rich(quiet(advance(career(id), 3)), 400), confidence);

describe('o adiantamento do conselho', () => {
  it.each(['vitality', 'liquid', 'galorys'])('%s: cada ponto de confiança vale dinheiro, e o pedido faz o que a tela prometeu', (id) => {
    const s = atWork(id), offer = F.boardAdvance(s), month = F.getUserClub(s).monthlySponsorK;
    expect(offer.blocked).toBeNull();
    expect(F.boardAdvance(trust(s, 100)).amountK).toBe(month);
    expect(F.boardAdvance(trust(s, 81)).amountK - offer.amountK).toBeCloseTo(offer.pointK, -1);
    const asked = F.askAdvance(s);
    expect(cash(asked) - cash(s)).toBe(offer.amountK);
    expect(asked.finances.ledger[0]).toMatchObject({ label: 'Adiantamento do conselho', amountK: offer.amountK });
    expect(asked.board.confidence).toBe(80 - F.ADVANCE.cost);
    expect(debt(asked)).toMatchObject({ kind: 'VITORIAS', target: offer.wins, deadlineAbsWeek: offer.deadlineAbsWeek, status: 'ATIVA' });
    expect(offer.wins).toBeGreaterThan(offer.pace * 0.99);
    expectHealthy(asked);
    // Um por split: nem de novo hoje, nem antes de o prazo passar.
    expect(F.boardAdvance(asked)).toMatchObject({ blocked: 'SPLIT', opensAbsWeek: offer.deadlineAbsWeek + 1 });
    expect(F.askAdvance(asked)).toBe(asked);
  });

  it('com as vitórias, o dinheiro fica, a confiança volta e a carta lembra o pedido', () => {
    const s = atWork('liquid', 60), offer = F.boardAdvance(s), asked = F.askAdvance(s);
    const near = edit(asked, { progress: offer.wins - 1 });
    const paid = playSeries(near, true), plain = playSeries(s, true);
    expect(debt(paid).status).toBe('CUMPRIDA');
    expect(cash(paid) - cash(plain)).toBe(offer.amountK);
    expect(paid.board.confidence).toBe(plain.board.confidence);
    const letter = paid.inbox.find((m) => m.subject === 'Adiantamento quitado')!;
    expect(letter.body).toContain(`Na semana ${s.week} você pediu`);
    expect(letter.body).toContain(`prometeu vencer ${offer.wins} séries`);
    // Quitou, mas o próximo só abre no split seguinte.
    expect(F.boardAdvance(paid).blocked).toBe('SPLIT');
  });

  it('sem elas, o dinheiro volta, a confiança cai mais e a pressão sobe', () => {
    const s = atWork('liquid', 70), offer = F.boardAdvance(s), weeks = offer.deadlineAbsWeek - F.absWeek(s);
    const eve = trust(advance(edit(F.askAdvance(s), { target: 99 }), weeks), 60);
    // A mesma virada, com a conta em aberto e com ela já fechada.
    const due = advance(eve), plain = advance(edit(eve, { status: 'CUMPRIDA' }));
    expect(debt(due).status).toBe('FALHOU');
    expect(due.finances.ledger.find((l) => l.label === 'Devolução do adiantamento')).toMatchObject({ amountK: -offer.amountK });
    expect(cash(due) - cash(plain)).toBe(-offer.amountK);
    expect(due.board.confidence - plain.board.confidence).toBe(-F.ADVANCE.penalty);
    expect(F.computeOrgPressure(due) - F.computeOrgPressure(plain)).toBeGreaterThan(12);
    const letter = due.inbox.find((m) => m.subject === 'O conselho cobra o adiantamento')!;
    expect(letter.body).toContain('prometeu vencer 99 séries');
    expect(letter.body).toContain(`Foram ${debt(due).progress}:`);
    // O split virou: as três metas dos patrocinadores entram, e o conselho volta a ouvir se a confiança der.
    expect(due.boardroom.goals.filter((g) => g.status === 'ATIVA' && !g.arcId)).toHaveLength(3);
    expect(F.boardAdvance(trust(due, 80)).blocked).toBeNull();
    expectHealthy(due);
  });

  it('com pouca confiança ou em ultimato, o conselho não adianta', () => {
    const low = atWork('galorys', F.ADVANCE.from - 1);
    expect(F.boardAdvance(low).blocked).toBe('LOW');
    expect(F.askAdvance(low)).toBe(low);
    expect(F.boardAdvance(trust(low, F.ADVANCE.from)).blocked).toBeNull();
    const last = { ...trust(low, 90), boardroom: { ...low.boardroom, ultimatum: { startedAbsWeek: 4, deadlineAbsWeek: 8, winsNeeded: 2, wins: 0 } } };
    expect(F.boardAdvance(last).blocked).toBe('ULTIMATUM');
    expect(F.askAdvance(last)).toBe(last);
  });

  it('a conversa do split aperta a meta do patrocinador, nunca a do adiantamento', () => {
    const asked = F.askAdvance(atWork('galorys'));
    expect(asked.boardroom.goals[0].advance).toBeDefined();
    expect(winsGoal(asked)).toMatchObject({ kind: 'VITORIAS' });
    expect(winsGoal(asked)!.advance).toBeUndefined();
  });
});
