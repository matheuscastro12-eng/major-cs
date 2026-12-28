// O portal ao longo de temporadas jogadas nos dois modos: quem lê toda semana nunca vê a mesma manchete duas vezes seguidas.
import { afterAll, describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { getCalendarWeek, SEASON_WEEKS, seriesOf } from '../../data/tournaments.ts';
import { getLocale, setLocale, td } from '../../i18n';
import type { Locale } from '../../i18n';
import { answerPressConference, getOpenPress } from '../career/depth/press.ts';
import { pass } from '../career/depth/testKit.ts';
import { createFmCareer, MATCH_DAY } from '../career/fmCareer.ts';
import { advanceSoloWeek, answerSoloInterview, createSoloCareer, respondSoloOffer, simulateSoloMatch } from '../solo/soloCareer.ts';
import { frontPage } from './desk.ts';
import { createHltvPortal, isWeekendNews, pickCover, publishArticle, publishMatch, ranksOf, rollRankingWeek, weekArticles } from './hltvEngine.ts';
import type { HltvArticle, HltvPortal, MatchStory, ReigningOf } from './hltvEngine.ts';
import { plainTitle, versionsOf } from './tale.ts';
import { textsOf, titleOf, unsaid, untranslated } from './testKit.ts';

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
  const said = new Set<string>();
  const tales: HltvArticle[] = [];
  const weekend = new Set<string>();
  /** Títulos de temporada inteira, e o pior caso de frase repetida numa página. */
  const all: string[] = [];
  const worst = { cover: 0, list: 0 };
  const add = (into: Map<number, Set<string>>, week: number, text: string) => into.set(week, (into.get(week) ?? new Set()).add(text));
  for (const { season, week, hltv } of steps) {
    const now = (season - 1) * SEASON_WEEKS + week;
    const headlines = hltv.articles.map(titleOf);
    expect([now, headlines.filter((h, i) => headlines.indexOf(h) !== i)]).toEqual([now, []]);
    add(covers, now, titleOf(pickCover(hltv.articles, now)!));
    for (const a of weekArticles(hltv.articles, now)) add(editions, now, titleOf(a));
    for (const a of hltv.articles) if (isWeekendNews(a)) weekend.add(titleOf(a));
    for (const a of hltv.articles) if (!known.has(a.id)) { known.add(a.id); add(fresh, now, titleOf(a)); all.push(`${a.season} ${titleOf(a)}`); if (a.tale) tales.push(a); for (const x of textsOf(a)) said.add(x); }
    const { lead, medium, briefs } = frontPage(hltv.articles, { absWeek: now }, null);
    worst.cover = Math.max(worst.cover, mostUsed([...(lead ? [lead] : []), ...medium, ...briefs]));
    worst.list = Math.max(worst.list, mostUsed(hltv.articles));
  }
  return { covers, editions, fresh, said, tales, weekend, worst, copies: all.length - new Set(all).size, total: all.length };
}
/** Quantas vezes a mesma frase de título, com outros nomes, aparece numa lista. */
const mostUsed = (list: HltvArticle[]) => {
  const used = new Map<string, number>();
  for (const { tale } of list) if (tale) { const key = `${tale.code}.${tale.v % versionsOf(`news.${tale.code}`)}`; used.set(key, (used.get(key) ?? 0) + 1); }
  return Math.max(0, ...used.values());
};
const inBoth = (weeks: Map<number, Set<string>>) => [...weeks].flatMap(([week, texts]) => [...texts].filter((x) => weeks.get(week + 1)?.has(x)).map((x) => `${week}: ${x}`));

const RUNS: [string, () => Generator<Reader>][] = [
  ['solo 5', () => solo(5, true)], ['solo 11', () => solo(11, true)], ['solo 5, só avançando a semana', () => solo(5, false)],
  ['carreira FURIA', () => manager('furia')], ['carreira Vitality', () => manager('vitality')],
];

describe('a manchete não se repete', () => {
  const spoken = getLocale();
  afterAll(() => setLocale(spoken));

  it.each(RUNS)('%s: duas temporadas sem manchete em dobro na lista nem em duas semanas seguidas, e tudo traduzido', async (_, play) => {
    await setLocale('pt-BR');
    const { covers, editions, fresh, said, tales, weekend, worst, copies, total } = follow(play());
    expect(covers.size).toBe(WEEKS);
    // Na capa, a mesma frase com outros nomes sai no máximo três vezes; na lista inteira, que guarda meses, quatro. Título igual na temporada, só o que a própria pessoa repete na entrevista.
    expect([worst.cover <= 3, worst.list <= 4, copies / total < 0.03]).toEqual([true, true, true]);
    // Só a grande notícia do fim de semana segue na capa na segunda-feira, e nenhuma chega à terceira semana.
    expect(inBoth(covers).filter((x) => !weekend.has(x.slice(x.indexOf(': ') + 2)))).toEqual([]);
    expect([...covers].flatMap(([week, texts]) => [...texts].filter((x) => covers.get(week + 2)?.has(x)))).toEqual([]);
    expect(inBoth(editions)).toEqual([]);
    // A edição da semana é o que chegou nela, sem sobra da anterior, e toda semana tem notícia, até a parada do circuito.
    expect(editions).toEqual(fresh);
    expect([...editions.keys()]).toEqual([...covers.keys()]);
    for (const code of ['en', 'de', 'zh-CN'] as Locale[]) {
      await setLocale(code);
      expect([code, untranslated(said, code), unsaid(tales, code)]).toEqual([code, [], []]);
    }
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

  it('o melhor em campo com os mesmos números contra o mesmo rival leva outro título', () => {
    const best = (nick: string, matchId: string): MatchStory => ({
      ...when(2), matchId, tournamentName: 'IEM Rio', mapId: 'de_mirage', lan: true, major: false, trophy: false, crowdPct: 50, scoreUser: 13, scoreOpponent: 8,
      user: { clubId: 'vitality', name: 'Vitality', rank: 3 }, opponent: { clubId: 'furia', name: 'FURIA', rank: 2 }, mvp: { nick, mine: true, kills: 21, deaths: 12, rating: 1.38, adr: 91.2 },
    });
    // Com cinco nomes no meio, a roda dos títulos volta ao começo justo na segunda partida igual.
    const nicks = ['ZywOo', 'a', 'b', 'c', 'd', 'e', 'ZywOo', 'f', 'ZywOo'];
    const told = nicks.reduce<HltvPortal>((p, nick, i) => publishMatch(p, best(nick, `m${i}`)), { ...portal, articles: [] }).articles.filter((a) => a.tale?.code === 'MVP').map(titleOf);
    expect([told.length, new Set(told).size]).toEqual([nicks.length, nicks.length]);
  });

  it('todo título pula a versão que a lista já tem, seja de outro fato, da que pediram ou de manchete pronta', () => {
    const streak = (v?: number): Parameters<typeof publishArticle>[2] =>
      ({ kind: 'EDITORIAL', weight: 2, clubIds: [], tale: { code: 'SEQ_V', say: [], w: { club: 'MIBR', rival: 'FURIA', run: 8, week: 3, last: 'Legacy' }, ...(v !== undefined && { v }) } });
    const plain = (p: HltvPortal) => p.articles.map(plainTitle);
    const size = versionsOf('news.SEQ_V');
    // O mesmo fato, uma vez por versão. Quem escreve pede a mesma nas duas primeiras, e a segunda cede.
    const told = Array.from({ length: size }, (_, i) => i).reduce<HltvPortal>((p, i) => publishArticle(p, when(i + 2), streak(i < 2 ? 2 : undefined)), { ...portal, articles: [] });
    expect(new Set(plain(told)).size).toBe(size);
    const [newest] = plain(told);
    expect(plain(publishArticle(told, when(20), { ...note, clubIds: [], paragraphs: [], others: [], headline: newest }))[0]).toBe(`De novo: ${newest}`);
    // Já saíram todas: volta a que saiu há mais tempo.
    expect(plain(publishArticle(told, when(20), streak(told.articles[0].tale!.v)))[0]).toBe(plain(told)[size - 1]);
  });

  it('toda semana abre com o campeonato dela, e a pausa do circuito é dita como pausa', () => {
    const still = (week: number, last?: ReigningOf) => rollRankingWeek({ ...portal, weekRanks: ranksOf(REAL_CLUBS) }, when(week), REAL_CLUBS, 'furia', last).articles[0];
    const [first, second, third] = [1, 2, 3].map((rank) => REAL_CLUBS.find((c) => c.vrsRank === rank)!.name);
    const league = { teams: 24, prizeK: 750, club: first, second, third };
    expect(still(5)).toMatchObject({ tale: { code: 'ABRE', w: { ...league, event: 'ESL Pro League Stage 1' } }, fact: { kind: 'EVENTO', venue: 'malta' } });
    expect(still(10)).toMatchObject({ headline: 'Semana 10 sem campeonato: os times descansam', lead: 'A volta é na semana 11, com ESL Pro League Stage 3.', paragraphs: [`${first} segue na ponta do ranking mundial.`] });
    // A segunda semana do mesmo evento é a da decisão, e o Major é sempre a maior notícia.
    expect(still(3)).toMatchObject({ headline: 'IEM Kraków chega à semana de decisão', lead: 'São US$ 1 mi em prêmios e só um campeão.', weight: 2 });
    expect([still(8).weight, still(9).weight]).toEqual([3, 3]);
    // O evento que volta na temporada diz em que etapa está, a não ser que o nome já diga, e quando se sabe quem ganhou a última, quem defende a taça.
    expect(still(14).tale).toMatchObject({ code: 'ABRE_VOLTA', w: { event: 'PGL Astana', stop: 2, stops: 3 } });
    expect(still(7).tale).toMatchObject({ code: 'ABRE', w: { ...league, event: 'ESL Pro League Stage 2' } });
    const [champ, rival] = [2, 9].map((rank) => REAL_CLUBS.find((c) => c.vrsRank === rank)!);
    const held = (times: number, championId = champ.id): ReigningOf => (id) => (seriesOf(id) === seriesOf(getCalendarWeek(5).tournaments[0].id) ? { championId, runnerUpId: rival.id, times } : null);
    expect([1, 2].map((times) => still(7, held(times)).tale)).toMatchObject([
      { code: 'ABRE_DEFESA', w: { champ: champ.name, rival: rival.name } }, { code: 'ABRE_TRI', w: { champ: champ.name, times: 2 } },
    ]);
    // Com o mesmo campeão nas quatro etapas, quatro títulos.
    expect(new Set([5, 7, 11, 24].map((week) => titleOf(still(week, held(1))))).size).toBe(4);
    // Sem ranking para entrar no campeonato, ninguém defende a taça.
    expect(still(7, held(1, REAL_CLUBS.find((c) => c.vrsRank === 60)!.id)).tale!.code).toBe('ABRE');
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
    // Na segunda, a taça de domingo ainda é a capa; quando ele joga de novo, a partida nova assume.
    const cup = article('taça', 4, 3, { matchId: 'final', day: MATCH_DAY });
    expect(cover([article('rumor', 5, 3, { day: 0 }), cup], 5)).toBe('taça');
    expect(cover([article('derrota', 5, 2, { matchId: 'nova', day: MATCH_DAY }), cup], 5)).toBe('derrota');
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
    return [0, 1].reduce((p) => publishMatch(p, { ...base, ...extra }), portal).articles.flatMap((a) => a.headline ?? []);
  })), 'Vitality assume o topo do mundo', 'Vitality passa Team Spirit e vira o número 1', 'B8 é quem mais sobe na semana', 'B8 sobe 4 posições e já é #12', 'BIG surpreende ENCE',
  'faísca pede passagem: rating 1,45', '“Respeito”: técnico do FURIA fala na coletiva', 'Rumor: lioraz na mira de 3DMAX', 'OFICIAL: Lucaozy assina com 9z Team',
  // As que abrem com outra coisa que não o time em algum idioma. As de campeão, abertura e sequência seguem em save antigo.
  'MOUZ conquista a IEM Rio', 'MOUZ vence FURIA na final e fica com a taça', 'BIG derruba Vitality, #1 do mundo', 'IEM Rio começa com 16 times e US$ 1 mi em prêmios', 'IEM Rio chega à decisão com 6 times',
  'IEM Rio chega à semana de decisão', 'donk faz 1,52 de rating contra FURIA', 'ACE de donk na Mirage', 'donk vence um 1v3 contra FURIA', 'BIG quer donk, de Team Spirit', 'BIG quer donk, que está sem clube',
  'BIG paga US$ 450 mil por donk', 'donk assina com BIG', 'donk troca Team Spirit por BIG', 'donk reforça BIG por empréstimo', 'FURIA vende yuurih para BIG', 'BIG paga a multa e leva yuurih',
  'yuurih cobra a promessa do técnico', 'Diretoria de FURIA dá 4 semanas ao técnico', 'Prazo vence em FURIA, e o patrocínio cai 10%', 'Técnico de FURIA cumpre o prazo e segue no cargo',
  'FURIA chega a 3 derrotas seguidas', 'FURIA chega a 6 vitórias seguidas', '“Respeito”, diz o técnico de FURIA', '“paiN sabe que vai perder”: técnico de FURIA provoca paiN'];

  // "De novo" e a semana abrem a frase em qualquer idioma, mesmo quando o time não vem primeiro nela.
  it.each(['pt-PT', 'en', 'es', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk', 'pl', 'tr'] as Locale[])('%s: o aviso de repetição abre a frase', async (code) => {
    await setLocale(code);
    const [again, week] = [td('De novo: @').split('@')[0], td('Semana 8: @').split('@')[0]];
    expect(plain.filter((h) => td(`De novo: ${h}`) !== again + td(h))).toEqual([]);
    expect(plain.filter((h) => td(`Semana 8: ${h}`) !== week + td(h))).toEqual([]);
  });
});
