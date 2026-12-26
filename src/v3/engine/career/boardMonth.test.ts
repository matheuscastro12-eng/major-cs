// A avaliação do mês: mês bom não tira confiança, e tudo o que mexe na confiança fora da partida deixa a linha na Diretoria.
import { describe, expect, it } from 'vitest';
import { closeDueGoals, DEBT_MONTH, expectedRankNow, reviewBoardMonth } from './board.ts';
import { advance, career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { syncFinances } from './shared.ts';

const base = quiet(advance(career('mibr'), 9));
/** Confiança, posição contra a esperada, vitórias nas últimas 16 e caixa, na mão. */
function month(o: { trust?: number; behind?: number; wins?: number; cash?: number }): FmCareerState {
  const { trust = 90, behind = 0, wins = 8, cash = 50 } = o,
    record = base.matchHistory[0],
    rank = expectedRankNow(base) + behind;
  return {
    ...base, board: { ...base.board, confidence: trust },
    matchHistory: Array.from({ length: 16 }, (_, i) => ({ ...record, id: `m${i}`, result: i < wins ? 'V' as const : 'D' as const })),
    clubs: base.clubs.map((c) => (c.id === base.userClubId ? { ...c, vrsRank: rank, balanceK: cash } : c)),
  };
}
const review = (s: FmCareerState) => {
  const next = reviewBoardMonth(s);
  return { delta: next.board.confidence - s.board.confidence, note: next.boardroom.notes![0] };
};

describe('avaliação do mês', () => {
  it('posição no esperado, metade das séries e caixa no azul: a confiança não cai, nem no teto', () => {
    for (const trust of [60, 75, 90, 100]) expect(review(month({ trust })).delta).toBeGreaterThanOrEqual(0);
    expect(review(month({ trust: 100 })).note).toMatchObject({ kind: 'MES', delta: 0, wins: 8, series: 16, weighed: undefined });
  });

  it('uma parte ruim basta para tirar, e a linha diz qual pesou', () => {
    expect([review(month({ behind: 6 })), review(month({ wins: 5 })), review(month({ cash: -10 }))].map((x) => [x.delta < 0, x.note.weighed])).toEqual([
      [true, 'POSICAO'], [true, 'VITORIAS'], [true, 'CAIXA'],
    ]);
    expect(review(month({ behind: 1, wins: 3, cash: 5 })).note.weighed).toBe('VITORIAS');
  });

  it('confiança baixa em mês bom sobe, e tudo ruim no fundo do poço não inventa um motivo', () => {
    expect(review(month({ trust: 30, wins: 14 }))).toMatchObject({ delta: 6, note: { weighed: 'VITORIAS' } });
    const low = review(month({ trust: 0, behind: 1, wins: 7, cash: -5 }));
    expect([low.delta > 0, low.note.weighed]).toEqual([true, undefined]);
  });

  it('a linha guarda o que a confiança andou de verdade, a posição, as séries e o caixa', () => {
    const { note, delta } = review(month({ trust: 98, wins: 16 }));
    expect(note).toMatchObject({ delta, rank: expectedRankNow(base), against: expectedRankNow(base), wins: 16, series: 16, balanceK: 50, abs: F.absWeek(base) });
    expect(delta).toBeLessThanOrEqual(2);
  });
});

describe('descontos fora da partida', () => {
  /** A semana do primeiro corte, com o clube longe da vaga. */
  const cut = (rank: number, startRank: number) => {
    const s = quiet(advance(career('sementesdomal'), 5)),
      { id } = F.getUserClub(s);
    expect(s.week).toBe(6);
    return quiet(advance({ ...s, boardroom: { ...s.boardroom, startRank }, clubs: s.clubs.map((c) => (c.id === id ? { ...c, vrsRank: rank } : c)) }, 1));
  };
  const line = (s: FmCareerState, kind: string) => s.boardroom.notes?.find((n) => n.kind === kind);

  it('fora do Major e abaixo de onde o ano começou: a linha diz as duas posições', () => {
    const note = line(cut(159, 100), 'CORTE')!;
    expect(note).toMatchObject({ delta: -4, abs: 6, against: 100 });
    expect(note.rank).toBeGreaterThan(100);
    expect(line(cut(159, 160), 'CORTE')).toBeUndefined();
  });

  it('mês fechado no vermelho tira o que a carta cobra, com a dívida na linha', () => {
    const s = quiet(advance(career('sementesdomal'), 3)),
      broke = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, balanceK: -500 } : c)) },
      next = quiet(advance(syncFinances(broke), 1)),
      note = line(next, 'VERMELHO')!;
    expect(note).toMatchObject({ delta: -DEBT_MONTH, abs: 5 });
    expect(note.balanceK).toBeLessThan(0);
    expect(next.inbox.some((m) => m.subject === 'Caixa no vermelho')).toBe(true);
  });

  it('meta de patrocínio que vence deixa a linha com quem pediu e o quê', () => {
    const goal = base.boardroom.goals.find((g) => g.status === 'ATIVA')!,
      s = { ...base, boardroom: { ...base.boardroom, notes: [], goals: [{ ...goal, kind: 'TITULOS' as const, deadlineAbsWeek: F.absWeek(base) - 1 }] } },
      next = closeDueGoals(s);
    expect(line(next, 'META_NAO')).toMatchObject({ delta: next.board.confidence - s.board.confidence, goal: { sponsor: goal.sponsor, label: goal.label } });
    expect(next.board.confidence).toBe(s.board.confidence - goal.confidencePenalty);
  });

  it('save antigo, sem a lista, abre e ganha a linha no mês seguinte', () => {
    const boardroom = { ...base.boardroom, notes: undefined },
      old: FmCareerState = JSON.parse(JSON.stringify({ ...base, boardroom }));
    expect(old.boardroom.notes).toBeUndefined();
    const next = quiet(advance(old, 5));
    expect(next.boardroom.notes!.some((n) => n.kind === 'MES')).toBe(true);
    expect(next.boardroom.notes!.length).toBeLessThanOrEqual(12);
  });
});
