import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import { advance, career, expectHealthy, quiet, starters } from '../depth/testKit.ts';
import { affinityOf, getLanguageAdaptation, pairsOf } from '../depth/lockerRoom.ts';
import { getDiary, stepCareerDay } from '../fmCareer.ts';
import { closeOutingWeek, STAFF_SCORE, tasteOf } from './outings.ts';
import type { OutingId, OutingPlan } from './types.ts';

const at = (chemistry = 55) => ({ ...quiet(career()), chemistry });
const planOf = (s: F.FmCareerState, what: OutingId, ids = F.suggestGuests(s, what), day: F.OutingDay = 1): OutingPlan => ({ absWeek: F.absWeek(s), day, what, ids });
const gain = (s: F.FmCareerState, plan: OutingPlan, score: number | null, stars?: string[]) => {
  const next = F.runOuting(s, plan, score === null ? null : { score, ...(stars && { stars }) });
  const who = pairsOf(starters(s).filter((p) => plan.ids.includes(p.id)));
  return who.reduce((n, [a, b]) => n + affinityOf(next, a, b) - affinityOf(s, a, b), 0) / who.length;
};

describe('atividades fora do jogo', () => {
  it('são nove, e todas rodam com a comissão', () => {
    expect(F.OUTING_IDS).toEqual(['jogos', 'quem', 'karaoke', 'cartas', 'churrasco', 'boliche', 'kart', 'escape', 'idioma']);
    for (const what of F.OUTING_IDS) {
      const s = at(), next = F.runOuting(s, planOf(s, what), null), [night] = F.chemOf(next).nights;
      expect([what, night?.what, night?.score]).toEqual([what, what, null]);
      expect(F.getUserClub(next).balanceK).toBeLessThan(F.getUserClub(s).balanceK);
      expect(gain(s, planOf(s, what), null)).toBeGreaterThan(0);
      expectHealthy(next);
    }
  });
  it('jogar bem rende mais que a comissão, que rende mais que jogar mal', () => {
    for (const what of F.OUTING_IDS) {
      const s = at(), plan = planOf(s, what);
      expect(gain(s, plan, 1)).toBeGreaterThan(gain(s, plan, null) * 1.8);
      expect(gain(s, plan, STAFF_SCORE)).toBeCloseTo(gain(s, plan, null), 5);
      expect(gain(s, plan, 0.35)).toBeLessThan(gain(s, plan, null));
    }
  });
  it('sair a dois mexe só naquela dupla', () => {
    const s = at(), plan = planOf(s, 'karaoke'), next = F.runOuting(s, plan, { score: 1 });
    for (const [a, b] of pairsOf(starters(s))) {
      const moved = affinityOf(next, a, b) !== affinityOf(s, a, b);
      expect(moved).toBe(plan.ids.includes(a.id) && plan.ids.includes(b.id));
    }
  });
  it('repetir o mesmo programa rende menos', () => {
    let s = at();
    const first = gain(s, planOf(s, 'cartas'), 0.8);
    s = advance(F.runOuting(s, planOf(s, 'cartas'), { score: 0.8 }));
    expect(F.outingFade(s, 'cartas', planOf(s, 'cartas').ids)).toBe(0.8);
    expect(gain(quiet(s), planOf(s, 'cartas'), 0.8)).toBeLessThan(first);
  });
  it('uma vez cada, duas por semana, e nunca no sábado', () => {
    let s = at();
    const ids = starters(s).map((p) => p.id);
    s = F.planOuting(s, 'jogos', ids, 1);
    expect(F.outingBlock(s, 'jogos', ids, 2)).toBe('SAME');
    expect(F.outingBlock(s, 'cartas', ids, 1)).toBe('DAY');
    expect(F.outingBlock(s, 'cartas', ids, 5 as F.OutingDay)).toBe('DAY');
    expect(F.outingBlock(s, 'cartas', ids.slice(0, 2), 2)).toBe('FEW');
    s = F.planOuting(s, 'cartas', ids, 2);
    expect(F.outingBlock(s, 'quem', ids, 3)).toBe('LIMIT');
    expect(F.weekOutings(F.dropOuting(s, 'cartas')).plans).toHaveLength(1);
    const broke = { ...at(), clubs: at().clubs.map((c) => (c.id === s.userClubId ? { ...c, balanceK: 0 } : c)) };
    expect(F.outingBlock(broke, 'jogos', ids, 1)).toBe('CASH');
  });
  it('marcada e não conduzida: a comissão toca quando o dia vira, ou quando a semana vira', () => {
    const s = F.planOuting(at(), 'jogos', starters(at()).map((p) => p.id), 0);
    const day = stepCareerDay(s).state;
    expect(F.chemOf(day).nights.map((n) => [n.what, n.score])).toEqual([['jogos', null]]);
    expect(getDiary(day).log.some((n) => n.code === 'OUTING')).toBe(true);
    const week = closeOutingWeek(F.planOuting(at(), 'jogos', starters(at()).map((p) => p.id), 3));
    expect([F.chemOf(week).nights.length, F.chemOf(week).plans.length]).toEqual([1, 0]);
  });
  it('noite que não dá mais para acontecer diz por quê, antes de a pessoa jogar, e some sem cobrar', () => {
    const ids = starters(at()).map((p) => p.id), s = F.planOuting(at(), 'jogos', ids, 1), [plan] = F.weekOutings(s).plans;
    expect(F.planBlock(s, plan)).toBeNull();
    const club = (edit: (c: F.FmCareerState['clubs'][number]) => object): F.FmCareerState => ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, ...edit(c) } : c)) });
    const sold = club((c) => ({ players: c.players.filter((p) => !ids.slice(0, 3).includes(p.id)) })), broke = club(() => ({ balanceK: 0 }));
    for (const [x, why] of [[sold, 'FEW'], [broke, 'CASH']] as const) {
      expect(F.planBlock(x, plan)).toBe(why);
      const next = F.runOuting(x, plan, { score: 1 });
      expect([F.chemOf(next).nights.length, F.chemOf(next).plans.length, next.chemistry, F.getUserClub(next).balanceK]).toEqual([0, 0, x.chemistry, F.getUserClub(x).balanceK]);
    }
    // Um convidado a menos, com gente suficiente: a noite acontece com quem ficou.
    const four = club((c) => ({ players: c.players.filter((p) => p.id !== ids[0]) }));
    expect(F.planBlock(four, plan)).toBeNull();
    expect(F.chemOf(F.runOuting(four, plan, { score: 1 })).nights[0].ids).toEqual(ids.slice(1));
    // Atividade que saiu do jogo: não derruba o save.
    const gone = { ...plan, what: 'antiga' as OutingId };
    expect(F.planBlock(s, gone)).toBeNull();
    expect(F.runOuting(s, gone, null).chemistry).toBe(s.chemistry);
  });
  it('gosto: ninguém sabe até conviver', () => {
    const s = at(), [p] = starters(s);
    expect(F.knownTaste(s, p, 'kart')).toBeNull();
    const next = F.runOuting(s, planOf(s, 'kart'), null);
    expect(F.knownTaste(next, p, 'kart')).toBe(tasteOf(p, 'kart'));
    const talk = F.runOuting(s, planOf(s, 'quem'), { score: 1 });
    expect(F.chemOf(talk).nights[0].learned.filter((x) => x.what !== 'quem').length).toBeGreaterThan(1);
  });
  it('a comissão sozinha: uma por semana, só se pedirem, e só até o normal', () => {
    expect(F.chemOf(closeOutingWeek(at())).nights).toHaveLength(0);
    const auto = closeOutingWeek(F.setOutingAuto(at(), true));
    expect(F.chemOf(auto).nights).toHaveLength(1);
    const high = at(80);
    expect(F.runOuting(high, planOf(high, 'jogos'), null).chemistry).toBeLessThanOrEqual(80);
    expect(F.setOutingAuto(auto, false).depth!.chem!.auto).toBeUndefined();
  });
  it('noite de idiomas ajuda quem ainda se perde na call', () => {
    const s = { ...quiet(career('vitality')), chemistry: 55 }, p = starters(s).find((x) => getLanguageAdaptation({ ...s, depth: { ...F.getDepth(s), languageAdaptation: { [x.id]: 40 } } }, x) === 40)!;
    const low = { ...s, depth: { ...F.getDepth(s), languageAdaptation: { ...F.getDepth(s).languageAdaptation, [p.id]: 40 } } };
    const next = F.runOuting(low, planOf(low, 'idioma'), { score: 1 }), me = F.getUserClub(next).players.find((x) => x.id === p.id)!;
    expect(getLanguageAdaptation(next, me)).toBeGreaterThan(getLanguageAdaptation(low, p) + 5);
  });
  it('do zero: juntos toda semana, o time chega ao normal bem antes de quem não sai; nenhum dos dois é imediato', () => {
    const own = quiet(F.createFmCareer('', { customClub: { name: 'Clube Novo', tag: 'CNV', region: 'BR/SA', primaryColor: '#111111', secondaryColor: '#eeeeee' }, matchSalt: 't' }));
    let alone = own, out = own;
    const seen: number[][] = [];
    for (let w = 0; w < 10; w++) {
      alone = quiet(advance(alone));
      const what = F.OUTING_IDS.filter((x) => F.OUTINGS[x].max >= 5)[w % 8], ids = starters(out).map((p) => p.id);
      const plan = planOf(out, what, ids);
      out = quiet(advance(F.outingBlock(out, what, ids, 1) ? out : F.runOuting(out, plan, { score: 0.85 })));
      seen.push([F.duoMean(alone), F.duoMean(out), alone.chemistry, out.chemistry]);
    }
    console.info('10 semanas do zero (duplas sem sair, duplas saindo, química sem, química com):', JSON.stringify([[F.duoMean(own), F.duoMean(own), own.chemistry, own.chemistry], ...seen]));
    expect(seen[9][1]).toBeGreaterThan(seen[9][0] + 5);
    expect(seen[1][1]).toBeLessThan(60);
  });
});
