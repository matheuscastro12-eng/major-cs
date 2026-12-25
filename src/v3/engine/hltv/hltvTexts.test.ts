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
import type { HltvArticle, HltvInterviewTopic, HltvPortal, MatchStory } from './hltvEngine.ts';
import type { MatchTable } from './newsroom.ts';
import { textsOf, titleOf, unsaid, untranslated } from './testKit.ts';

// O título que guarda o fato sai no idioma de agora: as versões são contadas em português.
setLocale('pt-BR');
const when = { season: 1, week: 3 };
const SEEDS = Array.from({ length: 16 }, (_, i) => i);
const TOPICS: HltvInterviewTopic[] = ['APRESENTACAO', 'ESTREIA', 'VIRADA', 'COLAPSO', 'CLUTCH', 'ZEBRA', 'MAJOR', 'VITORIA', 'DERROTA'];
const portalOf = (protagonist: string, userClubId: string | null): HltvPortal =>
  createHltvPortal({ ...when, absWeek: 3, clubs: REAL_CLUBS, userClubId, protagonist });
const log = (winners: string): RoundResult[] => [...winners].map((w, i) => ({
  round: i + 1, winner: w === 'U' ? 'USER' as const : 'OPPONENT' as const, winnerSide: 'TR' as const, reason: 'ELIMINACAO' as const,
}));

const LOST = { scoreUser: 8, scoreOpponent: 13 };
const at = (table: MatchTable, extra: Partial<MatchStory> = {}): Partial<MatchStory> => ({ table: { vrsDelta: 14, rankTo: 6, ...table }, ...extra });
const NEXT = { name: 'MIBR', rank: 18 };
/** Uma partida por ramo da matéria principal, mais o MVP, o ACE e o clutch. */
const STORIES: Record<string, Partial<MatchStory>> = {
  TITULO: { trophy: true }, VIRADA: { roundLog: log('OOOOOOUUUUUUUUUUUUU') }, AZARAO: { crowdPct: 20 },
  COLAPSO: { scoreUser: 9, scoreOpponent: 13, roundLog: log('UUUUUUOOOO') }, FAVORITO: { scoreUser: 9, scoreOpponent: 13, crowdPct: 80 },
  SERIE: { bestOf: 3, scoreUser: 2, scoreOpponent: 0, crowdPct: 60 }, SERIE_APERTADA: { bestOf: 3, scoreUser: 2, scoreOpponent: 1, crowdPct: 60 },
  ATROPELO: { scoreUser: 13, scoreOpponent: 3 }, APERTADA: { scoreUser: 13, scoreOpponent: 11 }, COMUM: { scoreUser: 13, scoreOpponent: 8 }, DERROTA: LOST,
  // O que o jogo decidiu no campeonato, o que ele vale e o que falta.
  TACA: at({ round: 'F', outcome: { kind: 'TITLE' }, place: [1, 1], prizeK: 400, vrsDelta: 48, rankTo: 4 }, { trophy: true, bestOf: 5, scoreUser: 3, scoreOpponent: 1 }),
  VICE: at({ round: 'F', outcome: { kind: 'OUT' }, place: [2, 2], prizeK: 136, vrsDelta: -1 }, { bestOf: 5, scoreUser: 1, scoreOpponent: 3 }),
  ...Object.fromEntries((['R16', 'QF', 'SF'] as const).flatMap((round, i) => [
    [`PASSA_${round}`, at({ round, outcome: { kind: 'ROUND', round: (['QF', 'SF', 'F'] as const)[i] }, next: NEXT })],
    [`CAI_${round}`, at({ round, outcome: { kind: 'OUT' }, place: [3, 4], prizeK: i * 64, vrsDelta: -12, rankTo: 8 }, LOST)],
  ])),
  FORA: at({ round: 'R5', outcome: { kind: 'OUT' }, place: [9, 11], prizeK: 16, vrsDelta: -9 }, LOST),
  PLAYOFFS: at({ round: 'R5', outcome: { kind: 'QUALIFIED' }, toPlayoffs: true, next: NEXT }), PASSA: at({ round: 'R4', outcome: { kind: 'QUALIFIED' } }),
  UMA_DA_VAGA: at({ round: 'R3', outcome: { kind: 'RECORD', wins: 2, losses: 0 }, next: NEXT }), DOIS_A_DOIS: at({ round: 'R4', outcome: { kind: 'RECORD', wins: 2, losses: 2 } }),
  NO_LIMITE: at({ round: 'R3', outcome: { kind: 'RECORD', wins: 1, losses: 2 } }, LOST), DECISAO: at({ round: 'WINNERS', outcome: { kind: 'ROUND', round: 'DECIDER' } }, LOST),
  INFERIOR: at({ round: 'UB1', outcome: { kind: 'ROUND', round: 'LB1' } }, LOST),
  ZEBRA: { crowdPct: 20, user: { clubId: 'furia', name: 'FURIA', rank: 14 }, opponent: { clubId: 'pain', name: 'paiN', rank: 6 } },
};
const twice = { rerun: { beat: 2, out: 2, finals: 2, titles: 2 } };
/** O mesmo resultado, contra o mesmo rival, pela segunda vez na temporada. */
const RERUNS: Partial<MatchStory>[] = [
  at({ round: 'F', outcome: { kind: 'TITLE' }, ...twice }, { trophy: true }), at({ round: 'F', outcome: { kind: 'OUT' }, ...twice }, LOST),
  at({ round: 'QF', outcome: { kind: 'ROUND', round: 'SF' }, ...twice }), at({ round: 'QF', outcome: { kind: 'OUT' }, ...twice }, LOST),
  at({ round: 'R5', outcome: { kind: 'OUT' }, ...twice }, LOST), at({ round: 'R5', outcome: { kind: 'QUALIFIED' }, toPlayoffs: true, ...twice }),
];
const story = (id: string, extra: Partial<MatchStory>): MatchStory => ({
  ...when, matchId: id, tournamentName: 'IEM Rio', mapId: 'de_mirage', lan: true, major: false, trophy: false, crowdPct: 50, scoreUser: 13, scoreOpponent: 8,
  user: { clubId: 'furia', name: 'FURIA', rank: 6 }, opponent: { clubId: 'pain', name: 'paiN', rank: 14 }, mvp: { nick: 'yuurih', rating: 1.52, mine: true, kills: 24, deaths: 13, adr: 98.4 }, ...extra,
});

/** O que o portal escreve pronto, em português, e as notícias que guardam o fato, uma de cada versão. */
function portalTexts(): { texts: Set<string>; tales: HltvArticle[] } {
  const texts = new Set<string>();
  const tales = new Map<string, HltvArticle>();
  const read = (p: HltvPortal) => {
    for (const a of p.articles) {
      [...textsOf(a), a.byline].forEach((x) => texts.add(x));
      if (a.tale) tales.set(`${a.tale.code} ${a.tale.v % 60} ${a.tale.say.join('|')}`, a);
    }
    for (const i of p.interviews) [i.outlet, i.question, ...i.options.flatMap((o) => [`“${o.quote}”`, o.headline])].forEach((x) => texts.add(x));
  };
  const empty: HltvPortal = { ...portalOf('FURIA', 'furia'), articles: [], interviews: [] };
  read(portalOf('FURIA', 'furia'));
  /** A mesma notícia sete vezes: sai cada versão da manchete. A que guarda o texto pronto ainda ganha o "De novo" e o número da semana. */
  const again = (publish: (p: HltvPortal) => HltvPortal): string[] => {
    const told = Array.from({ length: 7 }).reduce<HltvPortal>((p) => publish({ ...p, weekRanks: ranksOf(REAL_CLUBS) }), empty);
    read(told);
    return [...new Set(told.articles.map(titleOf))];
  };

  for (const [name, extra] of Object.entries(STORIES)) {
    for (const n of SEEDS) for (const tournamentName of ['IEM Rio', 'Major Austin']) read(publishMatch({ ...empty, nextId: n * 10 + 1 }, story(`m${n}`, { ...extra, tournamentName })));
    // A mesma partida contada de novo tem outra manchete antes do "De novo".
    const plain = again((p) => publishMatch(p, story('repetida', { ...extra, mvp: undefined }))).filter((h) => !/^(De novo:|Semana \d)/.test(h));
    expect([name, plain.length >= 2]).toEqual([name, true]);
    again((p) => publishMatch(p, story('repetida', { ...extra, ace: { nick: 'yuurih', mine: true }, clutch: { nick: 'KSCERATO', against: 3, mine: true } })));
    // A frase do técnico, a do jogador da solo e o destaque de quem não foi o melhor.
    for (const said of [{ quote: 'paiN sabe que vai perder' }, { by: 'faísca', quote: 'Vim para ganhar. Podem cobrar.' }]) read(publishMatch(empty, story('frase', { ...extra, said, athlete: { nick: 'faísca', rating: 0.94 } })));
  }
  for (const extra of RERUNS) again((p) => publishMatch(p, story('de-novo', extra)));
  for (const tournamentName of ['IEM Rio', 'Major Austin']) {
    read(publishMatch(empty, story('lances', { tournamentName, ace: { nick: 'yuurih', mine: true }, clutch: { nick: 'KSCERATO', against: 3, mine: true } })));
  }

  // Ranking: líder novo, faixa cruzada, queda e a maior subida. Quem estava em `from` passa para `to`.
  const moved = (from: number, to: number) => REAL_CLUBS.map((c): RealClub => ({ ...c, vrsRank: c.vrsRank === from ? to : c.vrsRank === to ? from : c.vrsRank }));
  const idAt = (rank: number) => REAL_CLUBS.find((c) => c.vrsRank === rank)!.id;
  for (const [from, to, user] of [[3, 1, 20], [16, 15, 16], [18, 9, 18], [22, 29, 22], [30, 24, 2]]) again((p) => rollRankingWeek(p, when, moved(from, to), idAt(user)));
  // Quem mais subiu conta a forma quando tem mais de um jogo nela.
  again((p) => rollRankingWeek(p, when, moved(30, 24).map((c) => ({ ...c, form: ['V', 'D', 'V'] })), idAt(2)));
  // Nada mudou: a agenda de cada semana, a da pausa e a da decisão.
  for (const { week } of SEASON_CALENDAR) {
    const agenda = (times: number | null) => rollRankingWeek(
      { ...empty, weekRanks: ranksOf(REAL_CLUBS) }, { season: 1, week }, REAL_CLUBS, idAt(20), () => (times ? { championId: idAt(3), runnerUpId: idAt(5), times } : null),
    );
    // Sem dono da taça, com o campeão da última edição e com quem ganhou as três últimas.
    for (const times of [null, 1, 3]) read(agenda(times));
  }
  again((p) => rollRankingWeek({ ...p, articles: [] }, { season: 1, week: 5 }, REAL_CLUBS, idAt(20)));

  const [low, high] = [idAt(24), idAt(4)];
  for (const eventName of ['IEM Rio', 'Circuito online']) {
    again((p) => publishCircuitRound(p, when, [{ aId: low, bId: high, scoreA: 13, scoreB: 8, eventName }], REAL_CLUBS));
    again((p) => publishCircuitRound(p, when, [{ aId: idAt(9), bId: high, scoreA: 13, scoreB: 8, eventName }], REAL_CLUBS));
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
  return { texts, tales: [...tales.values()] };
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

describe('textos do portal e do celular', () => {
  const before = getLocale();
  afterAll(() => setLocale(before));
  const { texts: written, tales } = portalTexts();
  const texts = [...new Set([...written, ...phoneTexts(), ...filmTexts()])].filter((x) => !NAMES.includes(x));

  it.each(['en', 'es', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk'] as Locale[])('%s: nada fica em português', async (code) => {
    await setLocale(code);
    expect([untranslated(texts, code), unsaid(tales, code)]).toEqual([[], []]);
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
    const lead = top.articles.find((x) => x.lead?.includes('no VRS, com'))!.lead!;
    expect(lead).toMatch(/com \d\.\d{3} pontos\./);
    await setLocale('en');
    expect(td(lead)).toMatch(/\d,\d{3} points/);
    await setLocale(before);
  });

  it('a vez que se repete sai como cada idioma escreve', async () => {
    const [sample] = portalOf('FURIA', 'furia').articles;
    const told = (nth: number) => titleOf({ ...sample, tale: { code: 'VENCE_BIS', v: 0, say: [], w: { club: 'FURIA', rival: 'paiN', times: nth, nth } } });
    const said: Partial<Record<Locale, string>> = {};
    for (const code of ['pt-BR', 'pt-PT', 'es', 'fr', 'de', 'ru'] as Locale[]) {
      await setLocale(code);
      said[code] = /\S*2\S*/.exec(told(2))![0];
    }
    expect(said).toEqual({ 'pt-BR': '2ª', 'pt-PT': '2.ª', es: '2.ª', fr: '2e', de: '2.', ru: '2-й' });
    await setLocale('en');
    expect([2, 3, 4, 11, 21, 22].map((n) => /\d+\S*/.exec(told(n))![0])).toEqual(['2nd', '3rd', '4th', '11th', '21st', '22nd']);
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
