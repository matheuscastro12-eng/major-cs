// O portal e o celular escrevem em português. Aqui cada ramo do motor passa por todos os idiomas: texto novo sem par no catálogo quebra.
import { afterAll, describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import { getLocale, setLocale, td } from '../../i18n';
import type { Locale } from '../../i18n';
import type { RoundResult } from '../../types.ts';
import { advancePhoneWeek, createBackstagePhone, reactToMatch } from '../immersion/backstagePhone.ts';
import type { BackstagePhone, PhoneFact } from '../immersion/backstagePhone.ts';
import { buildFragmovie, createHallOfFame, recordHallMatch } from '../immersion/fragmovie.ts';
import { answerInterview, createHltvPortal, openInterview, publishCircuitRound, publishMatch, ranksOf, rollRankingWeek } from './hltvEngine.ts';
import type { HltvInterviewTopic, HltvPortal, MatchStory } from './hltvEngine.ts';

const when = { season: 1, week: 3 };
const SEEDS = Array.from({ length: 16 }, (_, i) => i);
const TOPICS: HltvInterviewTopic[] = ['APRESENTACAO', 'ESTREIA', 'VIRADA', 'COLAPSO', 'CLUTCH', 'ZEBRA', 'MAJOR', 'VITORIA', 'DERROTA'];
const portalOf = (protagonist: string, userClubId: string | null): HltvPortal =>
  createHltvPortal({ ...when, absWeek: 3, clubs: REAL_CLUBS, userClubId, protagonist });
const log = (winners: string): RoundResult[] => [...winners].map((w, i) => ({
  round: i + 1, winner: w === 'U' ? 'USER' as const : 'OPPONENT' as const, winnerSide: 'TR' as const, reason: 'ELIMINACAO' as const,
}));

/** Uma partida por ramo da matéria principal, mais o MVP, o ACE e o clutch. */
const STORIES: Record<string, Partial<MatchStory>> = {
  TITULO: { trophy: true }, VIRADA: { roundLog: log('OOOOOOUUUUUUUUUUUUU') }, AZARAO: { crowdPct: 20 },
  COLAPSO: { scoreUser: 9, scoreOpponent: 13, roundLog: log('UUUUUUOOOO') }, FAVORITO: { scoreUser: 9, scoreOpponent: 13, crowdPct: 80 },
  SERIE: { bestOf: 3, scoreUser: 2, scoreOpponent: 0, crowdPct: 60 }, SERIE_APERTADA: { bestOf: 3, scoreUser: 2, scoreOpponent: 1, crowdPct: 60 },
  ATROPELO: { scoreUser: 13, scoreOpponent: 3 }, APERTADA: { scoreUser: 13, scoreOpponent: 11 }, COMUM: { scoreUser: 13, scoreOpponent: 8 },
};
const story = (id: string, extra: Partial<MatchStory>): MatchStory => ({
  ...when, matchId: id, tournamentName: 'IEM Rio', mapId: 'de_mirage', lan: true, major: false, trophy: false, crowdPct: 50, scoreUser: 13, scoreOpponent: 8,
  user: { clubId: 'furia', name: 'FURIA', rank: 6 }, opponent: { clubId: 'pain', name: 'paiN', rank: 14 }, mvp: { nick: 'yuurih', rating: 1.52, mine: true }, ...extra,
});

function portalTexts(): Set<string> {
  const texts = new Set<string>();
  const read = (p: HltvPortal) => {
    for (const a of p.articles) [a.headline, a.lead, ...a.paragraphs, a.byline, ...a.comments.map((c) => c.text)].forEach((x) => texts.add(x));
    for (const i of p.interviews) [i.outlet, i.question, ...i.options.flatMap((o) => [`“${o.quote}”`, o.headline])].forEach((x) => texts.add(x));
  };
  const empty: HltvPortal = { ...portalOf('FURIA', 'furia'), articles: [], interviews: [] };
  read(portalOf('FURIA', 'furia'));
  /** A mesma notícia sete vezes: sai cada versão da manchete, depois o "De novo" e o número da semana. */
  const again = (publish: (p: HltvPortal) => HltvPortal) =>
    read(Array.from({ length: 7 }).reduce<HltvPortal>((p) => publish({ ...p, weekRanks: ranksOf(REAL_CLUBS) }), empty));

  for (const extra of Object.values(STORIES)) {
    const headlines = new Set<string>();
    for (const n of SEEDS) {
      const done = publishMatch({ ...empty, nextId: n * 10 + 1 }, story(`m${n}`, extra));
      read(done);
      read(publishMatch({ ...empty, nextId: n * 10 + 1 }, story(`m${n}`, { ...extra, tournamentName: 'Major Austin' })));
      headlines.add(done.articles[0].headline);
    }
    // Cada ramo tem duas manchetes: o teste só vale se as duas saíram.
    expect(headlines.size).toBe(2);
    again((p) => publishMatch(p, story('repetida', { ...extra, ace: { nick: 'yuurih', mine: true }, clutch: { nick: 'KSCERATO', against: 3, mine: true } })));
  }
  for (const tournamentName of ['IEM Rio', 'Major Austin']) {
    read(publishMatch(empty, story('lances', { tournamentName, ace: { nick: 'yuurih', mine: true }, clutch: { nick: 'KSCERATO', against: 3, mine: true } })));
  }

  // Ranking: líder novo, faixa cruzada, queda e a maior subida. Quem estava em `from` passa para `to`.
  const moved = (from: number, to: number) => REAL_CLUBS.map((c): RealClub => ({ ...c, vrsRank: c.vrsRank === from ? to : c.vrsRank === to ? from : c.vrsRank }));
  const at = (rank: number) => REAL_CLUBS.find((c) => c.vrsRank === rank)!.id;
  for (const [from, to, user] of [[3, 1, 20], [16, 15, 16], [18, 9, 18], [22, 29, 22], [30, 24, 2]]) again((p) => rollRankingWeek(p, when, moved(from, to), at(user)));
  // Nada mudou: a agenda da semana, e a da pausa.
  for (const week of [5, 10]) again((p) => rollRankingWeek({ ...p, articles: [] }, { season: 1, week }, REAL_CLUBS, at(20)));

  const [low, high] = [at(24), at(4)];
  for (const eventName of ['IEM Rio', 'Circuito online']) {
    again((p) => publishCircuitRound(p, when, [{ aId: low, bId: high, scoreA: 13, scoreB: 8, eventName }], REAL_CLUBS));
  }

  for (const topic of TOPICS) {
    const questions = new Set<string>();
    for (const n of SEEDS) {
      const open = openInterview({ ...empty, nextId: n + 1 }, { ...when, absWeek: 3, topic, teamName: 'FURIA', rivalName: 'Legacy', score: '8–13' });
      questions.add(open.interviews[0].question);
      for (const o of open.interviews[0].options) read(answerInterview(open, when, open.interviews[0].id, o.id).portal);
    }
    expect([topic, questions.size]).toEqual([topic, 2]);
  }
  return texts;
}

const FACTS: PhoneFact[] = [
  { kind: 'CONTRATO', nick: 'yuurih', months: 1 }, { kind: 'CONTRATO', nick: 'yuurih', months: 4 }, { kind: 'MORAL', nick: 'yuurih' },
  { kind: 'ALVO', nick: 'donk', clubName: 'Spirit' }, { kind: 'INTERESSE', clubName: 'paiN', pct: 40 },
];

function phoneTexts(): Set<string> {
  const texts = new Set<string>();
  const read = (p: BackstagePhone) => {
    for (const m of p.messages) [m.senderName, m.body, ...m.replies.flatMap((r) => [r.label, r.outcome])].forEach((x) => texts.add(x));
    for (const x of p.posts) texts.add(x.body);
  };
  for (const n of SEEDS) for (const fact of FACTS) {
    const ctx = { ...when, protagonist: 'FURIA', rival: { name: 'Legacy', star: 'latto' }, facts: [fact], seed: `s${n}` };
    const phone = createBackstagePhone(ctx);
    read(phone);
    read(advancePhoneWeek(phone, ctx));
    for (const won of [true, false]) for (const upset of [true, false]) for (const comeback of [true, false]) {
      read(reactToMatch(phone, { ...when, protagonist: 'FURIA', opponentName: 'Legacy', won, upset, comeback, major: false, score: won ? '13–8' : '8–13' }, `r${n}`));
    }
  }
  return texts;
}

function filmTexts(): Set<string> {
  const texts = new Set<string>();
  const game = { ...when, tournamentName: 'IEM Rio', major: false, trophy: false, rating: 1.1, club: REAL_CLUBS[0], opponent: { id: 'legacy', name: 'Legacy' }, playerIds: [] };
  const lost = { ...game, won: false, scoreUser: 8, scoreOpponent: 13 };
  const won = { ...game, won: true, scoreUser: 13, scoreOpponent: 8, trophy: true };
  for (const games of [[], [lost], [won], [won, lost], [lost, lost], [won, won, lost]]) {
    const film = buildFragmovie(games.reduce(recordHallMatch, createHallOfFame()), 'faísca');
    [film.title, ...film.chapters.flatMap((c) => ('text' in c ? [c.title, c.text] : [c.title]))].forEach((x) => texts.add(x));
  }
  return texts;
}

/** Nome próprio não se traduz: assinatura, veículo e o nick que abre o filme. */
const NAMES = ['Lia Sandoval', 'Tomás Brandt', 'Ivo Marchetti', 'Nora Kessler', 'HLTV', 'Dust2 Brasil', 'faísca'];
/** Em espanhol estas ficam iguais. */
const SAME: Partial<Record<Locale, string[]>> = { es: ['Otávio Prado, agente', 'Página 1.'] };
/** Palavra que só o português tem entre estes idiomas: se aparece, uma frase foi traduzida pela metade. */
const LEFTOVER = /(?<![\p{L}])(para|pelo|pela|contra|não|você|uma|dos|com|foi|mais|sem|meses|quem|seu|torcida|jogos?|camisas?|taças?)(?![\p{L}])/iu;

describe('textos do portal e do celular', () => {
  const before = getLocale();
  afterAll(() => setLocale(before));
  const texts = [...new Set([...portalTexts(), ...phoneTexts(), ...filmTexts()])].filter((x) => !NAMES.includes(x));

  it.each(['en', 'es', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk'] as Locale[])('%s: nada fica em português', async (code) => {
    await setLocale(code);
    expect(texts.filter((x) => td(x) === x && !SAME[code]?.includes(x))).toEqual([]);
    if (code !== 'es' && code !== 'fr') expect(texts.map((x) => td(x)).filter((x) => LEFTOVER.test(x))).toEqual([]);
  });

  it('cada campeonato do calendário tem o artigo dele: "pela Liga", "pelo Major"', () => {
    const o = [
      'CBCS', 'CCT Europe', 'CCT Global Finals', 'CCT South America', 'Circuito de Academias', 'Circuito online', 'Closed Qualifier', 'Major Austin',
      'Major Budapest', 'Major Shanghai', 'Open Qualifier', 'Thunderpick World Championship',
    ];
    const a = [
      'BLAST Open Copenhagen', 'BLAST Rivals Copenhagen', 'Cash Cup', 'ESL Challenger LAN Copenhagen', 'ESL Challenger LAN Malta', 'ESL Challenger League AP', 'ESL Challenger League EU',
      'ESL Challenger League NA', 'ESL Challenger League SA', 'ESL Pro League Malta', 'Elisa Masters', 'Esports World Cup Riyadh', 'FiReLEAGUE', 'GC Série A',
      'IEM Cologne', 'IEM Katowice', 'IEM Rio', 'Ladder da madrugada', 'Liga Dust2 Brasil', 'PGL Masters',
    ];
    // Campeonato novo entra em uma das duas listas.
    const season = SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((x) => x.kind !== 'PAUSA').map((x) => x.name);
    expect([...new Set([...season, 'Circuito de Academias', 'Circuito online', 'Ladder da madrugada'])].sort()).toEqual([...o, ...a].sort());
    for (const [names, article] of [[o, 'pelo'], [a, 'pela']] as const) for (const tournamentName of names) {
      expect(publishMatch(portalOf('FURIA', 'furia'), story('artigo', { tournamentName })).articles[0].lead).toBe(`FURIA fez 13–8 em paiN na Mirage, ${article} ${tournamentName}.`);
    }
  });

  it('a primeira entrevista sabe se fala com um clube ou com um jogador', () => {
    const [club] = portalOf('FURIA', 'furia').interviews;
    const [player] = portalOf('faísca', null).interviews;
    const [signed] = portalOf('faísca', 'furia').interviews;
    expect([club.topic, player.topic, signed.topic]).toEqual(['APRESENTACAO', 'ESTREIA', 'ESTREIA']);
    expect([player.question, ...player.options.map((o) => o.headline)].join(' ')).not.toMatch(/(pel|d|n)a faísca/);
    // A mesma resposta vale o mesmo nos dois casos.
    expect(player.options.map(({ id, effects }) => [id, effects])).toEqual(club.options.map(({ id, effects }) => [id, effects]));
  });

  it('ponto de VRS tem separador de milhar, no formato de cada idioma', async () => {
    // Só o topo da tabela, onde todos passam de mil.
    const top = createHltvPortal({ ...when, absWeek: 3, clubs: REAL_CLUBS.slice(0, 20), userClubId: 'furia', protagonist: 'FURIA' });
    const lead = top.articles.find((x) => x.lead.includes('no VRS, com'))!.lead;
    expect(lead).toMatch(/com \d\.\d{3} pontos\./);
    await setLocale('en');
    expect(td(lead)).toMatch(/\d,\d{3} points/);
    await setLocale(before);
  });

  it('um mês de contrato fica no singular, na mensagem e no boato', () => {
    const phone = createBackstagePhone({ ...when, protagonist: 'FURIA', rival: null, facts: [{ kind: 'CONTRATO', nick: 'yuurih', months: 1 }], seed: 'mes' });
    const said = [...phone.messages.map((m) => m.body), ...phone.posts.map((p) => p.body)].filter((x) => x.includes('yuurih'));
    expect(said).toEqual([
      'Falta 1 mês de contrato para yuurih. Tem clube me ligando. Só avisando.',
      'yuurih tem 1 mês de contrato e ninguém falou em renovar. Fica a dica.',
    ]);
  });
});
