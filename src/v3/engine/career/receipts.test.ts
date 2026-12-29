import { describe, expect, it } from 'vitest';
import type { LiveMatchState } from '../../types.ts';
import { playById } from '../../data/plays.ts';
import { averagePp, benchLogit, cardLogit } from '../prep.ts';
import { career } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState, FmPrepReceipt } from './fmCareer.ts';
import { delegatedReceipts, fileReceipts, liveReceipts } from './receipts.ts';

const week = () => F.studyRival(F.completeFmVeto(career()));
const rivalOf = (s: FmCareerState) => F.getNextFmOpponent(s)!;
/** 13 a 9, com as vitórias espalhadas pelos dois lados. */
const ROUNDS = 'UOUUOUOUOUUOUOUUOUOUOU';
const receipt = (over: Partial<FmPrepReceipt>): FmPrepReceipt => ({ id: 'x', source: 'BOOK', when: 'CT', pp: 2, label: 'Defesa 2-1-2', total: 8, won: 5, ...over });

describe('o preparo vale o mesmo ao vivo e no jogo do assistente', () => {
  it('cada ficha acesa soma na partida o que ela declara, e o treino usa a mesma régua', () => {
    const s = { ...week(), workPlan: { topic: 'RETAKE', answer: 'TALK', before: { won: 1, total: 6 }, opponentId: 'x', mapId: 'de_nuke', openedAbsWeek: 1 } } as FmCareerState;
    const m = F.startFmCareerMatch(s).liveMatch!;
    expect(m.prep).toEqual(F.careerPrep(s, rivalOf(s), m.mapId));
    for (const card of m.prep!.filter((c) => c.source === 'TRAINING')) expect(card.logit).toBeCloseTo(cardLogit(card), 3);
    // Retomada: o lado de CT com a bomba no chão. Uma ficha só, com e sem o logit pronto, dá o mesmo.
    const focus = m.prep!.find((c) => c.id === 'focus')!;
    const retake: LiveMatchState = { ...m, userSide: 'CT', c4State: 'planted', roundPhase: 'execute', coach: undefined, tacticalBonus: 0 } as LiveMatchState;
    const bare = benchLogit({ ...retake, prep: [] });
    const declared = benchLogit({ ...retake, prep: [{ ...focus, logit: undefined }] }) - bare;
    expect(declared).toBeGreaterThan(0);
    expect(benchLogit({ ...retake, prep: [focus] }) - bare).toBeCloseTo(declared, 3);
  });

  it('no jogo do assistente cada ficha aparece com a frequência do momento dela', () => {
    const s = week();
    const rival = rivalOf(s);
    const map = s.veto.pickedMaps[0];
    const cards = F.careerPrep(s, rival, map).filter((c) => Math.abs(averagePp(c)) > 0);
    const seen = new Map<string, number>();
    const N = 200;
    for (let i = 0; i < N; i++) for (const r of delegatedReceipts(s, rival, map, { rounds: ROUNDS }, `jogo-${i}`)) {
      expect(r.won).toBeLessThanOrEqual(r.total);
      expect(r.total).toBeLessThanOrEqual(ROUNDS.length);
      seen.set(r.id, (seen.get(r.id) ?? 0) + r.total / ROUNDS.length / N);
    }
    for (const c of cards) {
      expect([c.id, seen.has(c.id)]).toEqual([c.id, true]);
      expect(Math.abs(seen.get(c.id)! - F.cardShare(c))).toBeLessThan(0.16);
    }
  });

  it('ficha que ajuda aparece mais nos rounds ganhos', () => {
    const s = week();
    const rival = rivalOf(s);
    const map = s.veto.pickedMaps[0];
    const rate = (id: string) => {
      let [won, total] = [0, 0];
      for (let i = 0; i < 300; i++) for (const r of delegatedReceipts(s, rival, map, { rounds: ROUNDS }, `${id}-${i}`)) if (r.id === 'answer') [won, total] = [won + r.won, total + r.total];
      return won / total;
    };
    const answer = F.chosenAnswer(s, rival, map)!.card;
    expect(answer.pp).toBeGreaterThan(0);
    if (['FORCE', 'AWP', 'PAUSE'].includes(answer.when)) expect(rate('a')).toBeGreaterThan([...ROUNDS].filter((r) => r === 'U').length / ROUNDS.length);
  });
});

describe('o recibo', () => {
  it('menos de cinco casos não vira veredito, e retomada tem régua própria', () => {
    expect(F.receiptVerdict(receipt({ total: 0, won: 0 }))).toBe('NEVER');
    expect(F.receiptVerdict(receipt({ total: 4, won: 4 }))).toBe('FEW');
    expect(F.receiptVerdict(receipt({ total: 6, won: 4 }))).toBe('WORKED');
    expect(F.receiptVerdict(receipt({ total: 6, won: 2 }))).toBe('FAILED');
    expect(F.receiptVerdict(receipt({ when: 'RETAKE', total: 6, won: 2 }))).toBe('WORKED');
    expect(F.receiptVerdict(receipt({ when: 'POSTPLANT', total: 8, won: 5 }))).toBe('FAILED');
  });

  it('ficha que tira chance não rende: ou pesou contra, ou o time segurou', () => {
    expect(F.receiptVerdict(receipt({ pp: -1, total: 10, won: 7 }))).toBe('HELD');
    expect(F.receiptVerdict(receipt({ pp: -1, total: 10, won: 3 }))).toBe('HURT');
    expect(F.receiptVerdict(receipt({ pp: -1, total: 2, won: 0 }))).toBe('FEW');
  });

  it('a partida ao vivo devolve os rounds de cada ficha, e o ritmo trocado no meio fica de fora', () => {
    const s = week();
    const rival = rivalOf(s);
    const m = F.startFmCareerMatch(s).liveMatch!;
    const [first] = m.prep!;
    const played = { ...m, prep: m.prep!.map((c) => (c.id === first.id ? { ...c, rounds: [2, 5, 9], won: 2 } : c)) };
    const list = liveReceipts(s, rival, played, ROUNDS);
    expect(list.find((r) => r.id === first.id)).toMatchObject({ total: 3, won: 2, label: first.label });
    expect(list.filter((r) => r.total === 0).length).toBe(m.prep!.length - 1);
    const slow = F.setFmSidePlan(s, m.mapId, 'TR', { pace: 'LENTO' });
    const pace = (coach: LiveMatchState['coach']) => liveReceipts(slow, rival, { ...played, coach }, ROUNDS).find((r) => r.id === 'style-tr');
    const declared = F.styleCards(slow, rival, m.mapId).some((c) => c.id === 'style-tr');
    const same = pace({ ...m.coach!, plans: { ...m.coach!.plans, TR: { ...m.coach!.plans.TR, style: 'LENTO' } } });
    expect(!!same).toBe(declared);
    if (same) expect(same.total).toBe(12);
    expect(pace({ ...m.coach!, plans: { ...m.coach!.plans, TR: { ...m.coach!.plans.TR, style: 'AGRESSIVO' } } })).toBeUndefined();
  });

  it('série e semana somam a mesma ficha, e o domingo lê a semana', () => {
    const merged = F.mergeReceipts([[receipt({ total: 4, won: 3, pp: 2 })], [receipt({ total: 6, won: 2, pp: 1 }), receipt({ id: 'y', pp: 9, total: 2, won: 2 })]]);
    expect(merged.map((r) => r.id)).toEqual(['y', 'x']);
    expect(merged[1]).toMatchObject({ total: 10, won: 5, pp: 1.4 });
  });

  it('o jogo delegado guarda o recibo no registro, e só os recentes ficam com ele', () => {
    const s = week();
    const next = F.delegateRestOfWeek({ ...s, diary: { ...F.getDiary(s), day: 5 } });
    const [last] = next.matchHistory;
    expect(last.prep!.length).toBeGreaterThan(2);
    expect(last.prep!.length).toBeLessThanOrEqual(6);
    expect(last.prep!.some((r) => r.total > 0)).toBe(true);
    expect(F.weekReceipts(next).length).toBeGreaterThan(0);
    const old = Array.from({ length: 40 }, (_, i) => ({ ...last, id: `velho-${i}` }));
    const filed = fileReceipts({ ...next, matchHistory: [last, ...old] }, [{ mapId: last.mapId, scoreUser: 13, scoreOpponent: 9, playedLive: false, rounds: ROUNDS, prep: last.prep }]);
    expect(filed.matchHistory.filter((m) => m.prep).length).toBe(25);
  });

  it('trabalho com poucos casos segue em teste e soma com o jogo seguinte', () => {
    const s = { ...week(), workPlan: { topic: 'RETAKE', answer: 'TALK', before: { won: 0, total: 8 }, after: { won: 1, total: 1 }, opponentId: 'x', mapId: 'de_nuke', openedAbsWeek: 1 } } as FmCareerState;
    const next = F.delegateRestOfWeek({ ...s, diary: { ...F.getDiary(s), day: 5 } });
    const tested = next.matchHistory.find((m) => m.work);
    if (tested) expect(tested.work!.after.total).toBeGreaterThanOrEqual(F.MIN_TEST);
    else expect(next.workPlan!.after!.total).toBeLessThan(F.MIN_TEST);
  });

  it('o jogo do assistente devolve cada jogada ao livro: os rounds, as granadas e o domínio que ela ganhou', () => {
    const s = week();
    let next = s;
    for (let i = 0; i < 6 && !next.matchHistory.length; i++) next = F.advanceCareerWeek(next);
    const [record] = next.matchHistory;
    expect(record.plays!.length).toBeGreaterThan(2);
    for (const r of record.plays!) {
      const book = F.getMapPlaybook(next, playById(r.id)!.mapId);
      expect(book.tally![r.id].total).toBeGreaterThanOrEqual(r.total);
      expect(r.asked).toBe(r.total * playById(r.id)!.nades.length);
      expect(r.out).toBeLessThanOrEqual(r.asked);
      expect(r.to!).toBeGreaterThanOrEqual(r.from!);
    }
    // As jogadas têm o bloco delas: o recibo não as repete.
    expect(F.listedReceipts(record)!.some((r) => r.play)).toBe(false);
  });
});
