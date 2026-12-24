// O portal ao longo de temporadas jogadas nos dois modos: quem lê toda semana nunca vê a mesma manchete duas vezes seguidas.
import { afterAll, describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import { getLocale, setLocale, td } from '../../i18n';
import type { Locale } from '../../i18n';
import { answerPressConference, getOpenPress } from '../career/depth/press.ts';
import { pass } from '../career/depth/testKit.ts';
import { createFmCareer } from '../career/fmCareer.ts';
import { advanceSoloWeek, answerSoloInterview, createSoloCareer, respondSoloOffer, simulateSoloMatch } from '../solo/soloCareer.ts';
import { createHltvPortal, pickCover, publishArticle, publishMatch, ranksOf, rollRankingWeek, weekArticles } from './hltvEngine.ts';
import type { HltvArticle, HltvPortal, MatchStory } from './hltvEngine.ts';

type Reader = { season: number; week: number; hltv: HltvPortal };
const WEEKS = SEASON_WEEKS * 2;

/** Sempre a mesma resposta em toda entrevista e coletiva: é o jeito mais fácil de repetir manchete. played: joga antes de avançar. */
function* solo(seed: number, played: boolean): Generator<Reader> {
  let s = createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed });
  for (let i = 0; i < WEEKS; i++) {
    yield s;
    if (s.offers.length) s = respondSoloOffer(s, s.offers[0].id, 'ACEITAR');
    if (played) yield (s = simulateSoloMatch(s));
    for (const open of s.hltv.interviews.filter((x) => x.status === 'ABERTA')) s = answerSoloInterview(s, open.id, open.options[0].id);
    yield s;
    s = advanceSoloWeek(s);
  }
}
function* manager(clubId: string): Generator<Reader> {
  let f = createFmCareer(clubId);
  while (f.season <= WEEKS / SEASON_WEEKS) {
    yield f;
    for (const press of getOpenPress(f)) yield (f = answerPressConference(f, press.id, 'TRASH_TALK'));
    f = pass(f);
  }
}

/** Abre o portal a cada passo e guarda, por semana, a capa vista, a edição na tela e as matérias que chegaram. */
function follow(steps: Iterable<Reader>) {
  const covers = new Map<number, Set<string>>();
  const editions = new Map<number, Set<string>>();
  const fresh = new Map<number, Set<string>>();
  const known = new Set<string>();
  const add = (into: Map<number, Set<string>>, week: number, text: string) => into.set(week, (into.get(week) ?? new Set()).add(text));
  for (const { season, week, hltv } of steps) {
    const now = (season - 1) * SEASON_WEEKS + week;
    const headlines = hltv.articles.map((a) => a.headline);
    expect([now, headlines.filter((h, i) => headlines.indexOf(h) !== i)]).toEqual([now, []]);
    add(covers, now, pickCover(hltv.articles, now)!.headline);
    for (const a of weekArticles(hltv.articles, now)) add(editions, now, a.headline);
    for (const a of hltv.articles) if (!known.has(a.id)) { known.add(a.id); add(fresh, now, a.headline); }
  }
  return { covers, editions, fresh };
}
const inBoth = (weeks: Map<number, Set<string>>) => [...weeks].flatMap(([week, texts]) => [...texts].filter((x) => weeks.get(week + 1)?.has(x)).map((x) => `${week}: ${x}`));

const RUNS: [string, () => Generator<Reader>][] = [
  ['solo 5', () => solo(5, true)], ['solo 11', () => solo(11, true)], ['solo 5, só avançando a semana', () => solo(5, false)],
  ['carreira FURIA', () => manager('furia')], ['carreira Vitality', () => manager('vitality')],
];

describe('a manchete não se repete', () => {
  it.each(RUNS)('%s: duas temporadas sem manchete em dobro na lista nem em duas semanas seguidas', (_, play) => {
    const { covers, editions, fresh } = follow(play());
    expect(covers.size).toBe(WEEKS);
    expect(inBoth(covers)).toEqual([]);
    expect(inBoth(editions)).toEqual([]);
    // A edição da semana é o que chegou nela, sem sobra da anterior, e toda semana tem notícia, até a parada do circuito.
    expect(editions).toEqual(fresh);
    expect([...editions.keys()]).toEqual([...covers.keys()]);
  });

  const when = (week: number) => ({ season: 1, week });
  const portal = createHltvPortal({ ...when(1), absWeek: 1, clubs: REAL_CLUBS, userClubId: 'furia', protagonist: 'FURIA' });
  const headlines = (p: HltvPortal) => p.articles.map((a) => a.headline);
  const note = { kind: 'CIRCUITO', weight: 1, clubIds: [], lead: '', paragraphs: [], headline: 'BIG surpreende ENCE', others: ['Zebra no circuito: BIG passa por ENCE'] } as const;

  it('a mesma notícia ganha outra versão, depois "De novo", e por fim o número da semana', () => {
    const draft = { ...note, clubIds: [], paragraphs: [], others: [...note.others] };
    const told = [2, 3, 4, 5, 6, 7].reduce<HltvPortal>((p, week) => publishArticle(p, when(week), draft), { ...portal, articles: [] });
    expect(headlines(told).reverse()).toEqual([
      'BIG surpreende ENCE', 'Zebra no circuito: BIG passa por ENCE', 'De novo: BIG surpreende ENCE', 'De novo: Zebra no circuito: BIG passa por ENCE',
      'Semana 6: BIG surpreende ENCE', 'Semana 7: BIG surpreende ENCE',
    ]);
    // Save gravado antes desta regra: a lista sai limpa na primeira notícia nova.
    const [twin] = told.articles;
    const old: HltvPortal = { ...told, articles: [twin, { ...twin, id: 'velha', week: 2 }, { ...twin, id: 'mais-velha', week: 1 }] };
    expect(publishArticle(old, when(8), draft).articles.map((a) => [a.id, a.headline])).toEqual([
      [`hltv-${told.nextId}`, 'BIG surpreende ENCE'], [twin.id, 'Semana 7: BIG surpreende ENCE'],
    ]);
  });

  it('semana parada abre com a agenda, e a pausa do circuito é dita como pausa', () => {
    const still = (week: number) => rollRankingWeek({ ...portal, weekRanks: ranksOf(REAL_CLUBS) }, when(week), REAL_CLUBS, 'furia').articles[0];
    expect([still(5).headline, still(10).headline]).toEqual(['Em cartaz na semana 5: ESL Pro League Malta', 'Semana 10 sem campeonato: os times descansam']);
    expect(still(5).lead).toBe(`${REAL_CLUBS.find((c) => c.vrsRank === 1)!.name} segue na ponta do ranking mundial.`);
  });

  it('a capa é da semana, e a partida do jogador ganha de nota do mesmo tamanho', () => {
    const article = (id: string, week: number, weight: 1 | 2 | 3, extra: Partial<HltvArticle> = {}): HltvArticle => ({ ...portal.articles[0], id, season: 1, week, weight, ...extra });
    const cover = (list: HltvArticle[], week: number) => pickCover(list, week)?.id;
    // A grande da semana passada fica na lista; a capa é nova.
    expect(cover([article('nota', 5, 1), article('grande', 4, 3)], 5)).toBe('nota');
    const mine = article('minha', 5, 1, { matchId: 'm' });
    expect(cover([article('media', 5, 2), mine], 5)).toBe('minha');
    expect(cover([mine, article('grande', 5, 3)], 5)).toBe('grande');
    // O que saiu com a semana já fechada chega ao leitor na seguinte.
    expect(cover([article('zebra', 4, 1, { late: true }), article('grande', 4, 3)], 5)).toBe('zebra');
    // Sem edição nova, vale a mais forte, com um ponto a menos por semana.
    expect(cover([article('nota', 5, 1), article('grande', 4, 3)], 6)).toBe('grande');
    // Virada de temporada: a semana 1 vem logo depois da última.
    expect(cover([article('nova', 1, 1, { season: 2 }), article('velha', SEASON_WEEKS, 3)], SEASON_WEEKS + 1)).toBe('nova');
    expect(pickCover([], 5)).toBeNull();
  });
});

describe('a manchete repetida em cada idioma', () => {
  const before = getLocale();
  afterAll(() => setLocale(before));
  const stories: Partial<MatchStory>[] = [{ trophy: true }, { bestOf: 3, scoreUser: 2, scoreOpponent: 0 }, { crowdPct: 20 }, { scoreUser: 9, scoreOpponent: 13, crowdPct: 80 }, { scoreUser: 13, scoreOpponent: 11 }, {}];
  const base: MatchStory = {
    season: 1, week: 3, matchId: 'm', tournamentName: 'IEM Rio', mapId: 'de_mirage', lan: true, major: false, trophy: false, crowdPct: 50, scoreUser: 13, scoreOpponent: 8,
    user: { clubId: 'furia', name: 'FURIA', rank: 6 }, opponent: { clubId: 'pain', name: 'paiN', rank: 14 },
  };
  const plain = [...new Set(stories.flatMap((extra) => {
    const portal = createHltvPortal({ season: 1, week: 3, absWeek: 3, clubs: REAL_CLUBS, userClubId: 'furia', protagonist: 'FURIA' });
    return [0, 1].reduce((p) => publishMatch(p, { ...base, ...extra }), portal).articles.map((a) => a.headline);
  })), 'Vitality assume o topo do mundo', 'Vitality passa Team Spirit e vira o número 1', 'B8 é quem mais sobe na semana', 'B8 sobe 4 posições e já é #12', 'BIG surpreende ENCE',
  'faísca pede passagem: rating 1,45', '“Respeito”: técnico do FURIA fala na coletiva', 'Rumor: lioraz na mira de 3DMAX', 'OFICIAL: Lucaozy assina com 9z Team'];

  // "De novo" e a semana abrem a frase em qualquer idioma, mesmo quando o time não vem primeiro nela.
  it.each(['pt-PT', 'en', 'es', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk'] as Locale[])('%s: o aviso de repetição abre a frase', async (code) => {
    await setLocale(code);
    const [again, week] = [td('De novo: @').split('@')[0], td('Semana 8: @').split('@')[0]];
    expect(plain.filter((h) => td(`De novo: ${h}`) !== again + td(h))).toEqual([]);
    expect(plain.filter((h) => td(`Semana 8: ${h}`) !== week + td(h))).toEqual([]);
  });
});
