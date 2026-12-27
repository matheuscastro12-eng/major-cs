// O dia de cada notícia e quanta gente está comentando: a semana anda dia a dia, e o portal anda com ela.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { advanceNews } from '../career/dailyEvents.ts';
import { pass } from '../career/depth/testKit.ts';
import { absDay, absWeek, createFmCareer, getDiary } from '../career/fmCareer.ts';
import type { FmCareerState } from '../career/fmCareer.ts';
import { ageOf, byAge, chaptersOf, daysAgo, frontPage, newestFirst, talkNow } from './desk.ts';
import type { Today } from './desk.ts';
import { editionOf } from './hltvEngine.ts';
import type { HltvArticle } from './hltvEngine.ts';
import { talkOf } from './talk.ts';
import { titleOf } from './testKit.ts';

const DAYS = 7 * 9;
const days: FmCareerState[] = [createFmCareer('pain')];
for (let i = 1; i < DAYS; i++) days.push(pass(days[i - 1]));
const todayOf = (s: FmCareerState): Today => ({ absWeek: absWeek(s), day: getDiary(s).day });
const coverOf = (s: FmCareerState) => { const { lead, medium, briefs } = frontPage(s.hltv.articles, todayOf(s), s.userClubId); return [...(lead ? [lead] : []), ...medium, ...briefs]; };
const note = (change: Partial<HltvArticle>): HltvArticle => ({ id: 'n', season: 1, week: 3, kind: 'CIRCUITO', weight: 1, clubIds: [], byline: '', comments: [], headline: 'x', lead: '', paragraphs: [], ...change });

describe('hoje, ontem e antes', () => {
  it('a mesma notícia envelhece com os dias, e a de domingo é de ontem na segunda', () => {
    const ages = (a: HltvArticle, ...at: [week: number, day?: number][]) => at.map(([week, day]) => ageOf(a, { absWeek: week, day }));
    expect(ages(note({ day: 2 }), [3, 2], [3, 3], [3, 4], [5, 0])).toEqual(['HOJE', 'ONTEM', 'ANTES', 'ANTES']);
    expect(ages(note({ day: 6 }), [3, 6], [4, 0], [4, 1])).toEqual(['HOJE', 'ONTEM', 'ANTES']);
    // Sem dia guardado: a que saiu com a semana já fechada é do domingo, e as outras são da segunda.
    expect(ages(note({ late: true }), [4, 0])).toEqual(['ONTEM']);
    expect(ages(note({}), [3, 0], [3, 1])).toEqual(['HOJE', 'ONTEM']);
    // O que é de antes da carreira tem data, e nunca é de hoje.
    expect(ages(note({ week: 1, date: '2026-12-24' }), [1, 0], [1])).toEqual(['ANTES', 'ANTES']);
  });

  it('onde a carreira não anda por dia, a conta é em semanas', () => {
    const at = (a: HltvArticle) => [3, 4, 5].map((absWeek) => ageOf(a, { absWeek }));
    expect(at(note({}))).toEqual(['HOJE', 'ONTEM', 'ANTES']);
    expect(at(note({ late: true }))).toEqual(['HOJE', 'HOJE', 'ONTEM']);
  });

  it('todo dia da carreira a notícia tem dia, nenhuma é de amanhã, e o que saiu hoje está na capa', () => {
    let told = 0;
    for (const s of days) {
      const today = todayOf(s), cover = coverOf(s), { articles } = s.hltv;
      expect(articles.filter((a) => (a.day === undefined) === (a.date === undefined) || daysAgo(a, today) < 0).map(titleOf)).toEqual([]);
      const now = articles.filter((a) => ageOf(a, today) === 'HOJE' && !chaptersOf(articles, a).after.length);
      expect([absDay(s), now.filter((a) => !cover.includes(a)).map(titleOf)]).toEqual([absDay(s), []]);
      expect(byAge(newestFirst(articles), today).flatMap((g) => g.list)).toEqual(newestFirst(articles));
      told += Number(cover.some((a) => ageOf(a, today) !== 'ANTES'));
    }
    // Quem abre o portal quase sempre acha algo de hoje ou de ontem.
    expect(told / days.length).toBeGreaterThan(0.65);
  });

  it('a prévia do campeonato sai da capa quando a semana dela acaba', () => {
    for (const s of days) expect(coverOf(s).filter((a) => a.fact?.kind === 'EVENTO' && !a.date && editionOf(a) < absWeek(s)).map(titleOf)).toEqual([]);
    expect(days.some((s) => coverOf(s).some((a) => a.fact?.kind === 'EVENTO'))).toBe(true);
  });
});

describe('a pauta da semana', () => {
  const small = (kind: HltvArticle['kind']) => (a: HltvArticle) => a.kind === kind && a.weight === 1 && !a.matchId && !a.date;
  const mondays = days.filter((s) => getDiary(s).day === 0);

  it('quem mais sobe é assunto de terça, o campeonato que começa é de sexta, uma vez por semana', () => {
    const seen = new Map<string, HltvArticle>(days.flatMap((s) => s.hltv.articles.map((a) => [a.id, a] as const)));
    const [climbs, previews] = [small('RANKING'), (a: HltvArticle) => small('EDITORIAL')(a) && a.fact?.kind === 'EVENTO' && a.week > 1].map((test) => [...seen.values()].filter(test));
    expect(climbs.length).toBeGreaterThan(2);
    expect(previews.length).toBeGreaterThan(2);
    for (const [list, day] of [[climbs, 1], [previews, 4]] as const) {
      expect([...new Set(list.map((a) => a.day))]).toEqual([day]);
      expect(new Set(list.map((a) => a.week)).size).toBe(list.length);
    }
  });

  it('quem pula dias lê o mesmo que quem passa um por um', () => {
    for (const s of mondays) {
      const at = absDay(s);
      const jump = advanceNews(s, at + 1, at + 5);
      expect([1, 2, 3, 4, 5].reduce((x, d) => advanceNews(x, at + d), s).hltv.articles).toEqual(jump.hltv.articles);
      expect(advanceNews(jump, at + 1, at + 5).hltv.articles).toBe(jump.hltv.articles);
    }
  });

  it('save antigo, que contou as duas na segunda, não conta de novo', () => {
    const s = mondays.at(-1)!, at = absDay(s);
    const written = { season: s.season, week: s.week, weight: 1 as const };
    const old = { ...s, depth: undefined, hltv: { ...s.hltv, articles: [note({ ...written, id: 'a', kind: 'RANKING', clubIds: ['pain'] }), note({ ...written, id: 'b', kind: 'EDITORIAL', headline: 'y' }), ...s.hltv.articles] } };
    expect(advanceNews(old, at + 1, at + 5).hltv.articles.filter((a) => a.week === s.week && !a.late && (a.kind === 'RANKING' || a.kind === 'EDITORIAL') && a.weight === 1).map((a) => a.id)).toEqual(['a', 'b']);
  });
});

describe('o termômetro', () => {
  const [top, last] = [REAL_CLUBS.find((c) => c.vrsRank === 1)!, REAL_CLUBS.reduce((a, b) => (b.vrsRank > a.vrsRank ? b : a))];
  const ranks = Object.fromEntries(REAL_CLUBS.map((c) => [c.id, c.vrsRank]));
  const star = REAL_CLUBS.flatMap((c) => c.players.map((p) => ({ nick: p.nick, clubId: c.id, overall: p.overall }))).reduce((a, b) => (b.overall > a.overall ? b : a));
  const talks = (change: Partial<HltvArticle>) => Array.from({ length: 40 }, (_, i) => talkOf(note({ id: `n-${i}`, ...change }), ranks));
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

  it('craque de clube grande junta centenas, nota de clube pequeno não junta quase ninguém, e nenhuma fica em um', () => {
    const rumor = talks({ kind: 'MERCADO', trust: 'BOATO', clubIds: [star.clubId, top.id], star });
    const small = talks({ kind: 'MERCADO', clubIds: [last.id] });
    expect(Math.min(...rumor)).toBeGreaterThanOrEqual(300);
    expect(Math.max(...small)).toBeLessThanOrEqual(10);
    expect(Math.min(...talks({ kind: 'RANKING', clubIds: [last.id] }), ...small)).toBeGreaterThan(1);
  });

  it('no mesmo fato, clube maior e taça maior juntam mais gente', () => {
    for (const kind of ['CIRCUITO', 'RANKING', 'TITULO', 'RESULTADO', 'MERCADO'] as const) {
      const bySize = [1, 10, 30, 80].map((rank) => mean(talks({ kind, clubIds: [REAL_CLUBS.find((c) => c.vrsRank === rank)!.id] })));
      expect([kind, bySize]).toEqual([kind, [...bySize].sort((a, b) => b - a)]);
      const byWeight = ([1, 2, 3] as const).map((weight) => mean(talks({ kind, weight, clubIds: [top.id] })));
      expect([kind, byWeight]).toEqual([kind, [...byWeight].sort((a, b) => a - b)]);
    }
  });

  it('a conversa só cresce com os dias, e notícia de save antigo fica sem número', () => {
    const a = note({ day: 2, talk: talkOf(note({ clubIds: [top.id] }), ranks) });
    const grow = [2, 3, 4, 5].map((day) => talkNow(a, { absWeek: 3, day })!);
    expect(grow).toEqual([...grow].sort((x, y) => x - y));
    expect([grow[0] < grow[1], grow.at(-1), talkNow(a, { absWeek: 3 })]).toEqual([true, a.talk, a.talk]);
    expect(talkNow(note({ day: 2 }), { absWeek: 3, day: 2 })).toBeNull();
    for (const s of days) expect(s.hltv.articles.every((x) => x.talk! >= 2)).toBe(true);
  });
});
