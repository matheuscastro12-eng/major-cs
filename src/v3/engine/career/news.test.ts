// O que o técnico decide e o que os campeonatos entregam sai no portal: com o fato certo, a frase dele citada e tradução em todo idioma.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storyText } from '../../components/portal/tale.ts';
import { getActiveTournamentForWeek, getCalendarWeek } from '../../data/tournaments.ts';
import { getLocale, setLocale } from '../../i18n';
import type { Locale } from '../../i18n';
import type { HltvArticle } from '../hltv/hltvEngine.ts';
import { textsOf, titleOf, unsaid, untranslated } from '../hltv/testKit.ts';
import { advanceBoardWeek, recordBoardMatch } from './board.ts';
import { advance, atDesk, career, patch, playSeries, quiet, rich, setPlayers, starters } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState, FmMatchRecord } from './fmCareer.ts';
import { championOf } from './formats.ts';
import { reigningOf, tellRun, tellSigning } from './news.ts';

const spoken = getLocale();
beforeAll(() => setLocale('pt-BR'));
afterAll(() => setLocale(spoken));

const said: HltvArticle[] = [];
/** O que o portal ganhou entre dois saves, do mais novo ao mais antigo. Fica guardado para a prova de tradução. */
function news(before: FmCareerState, after: FmCareerState): HltvArticle[] {
  const known = new Set(before.hltv.articles.map((a) => a.id));
  const fresh = after.hltv.articles.filter((a) => !known.has(a.id));
  said.push(...fresh);
  return fresh;
}
const only = (before: FmCareerState, after: FmCareerState): HltvArticle => {
  const list = news(before, after);
  expect(list).toHaveLength(1);
  return list[0];
};
const club = (s: FmCareerState, id: string) => s.clubs.find((c) => c.id === id)!;

describe('mercado', () => {
  const s = quiet(rich(atDesk(career())));
  const us = F.getUserClub(s);

  it('a venda diz por quanto, para quem e quem ficou com a vaga', () => {
    const player = starters(s).find((p) => !p.loan)!;
    const buyer = s.clubs.find((c) => c.id !== us.id && c.players.length < 8)!;
    const open = F.openSaleOffer(rich({ ...s, clubs: s.clubs.map((c) => (c.id === buyer.id ? { ...c, balanceK: 9000 } : c)) }), { playerId: player.id, buyerId: buyer.id, priceK: 310 });
    const { state } = F.resolveDecision(open, F.getDiary(open).events[0].id, 'ACCEPT');
    const five = new Set(starters(s).map((p) => p.id));
    const heir = starters(state).find((p) => !five.has(p.id))!;
    const a = only(open, state);
    expect(a).toMatchObject({
      kind: 'MERCADO', weight: 3, trust: 'OFICIAL', tale: { code: 'VENDA' }, fact: { kind: 'NEGOCIO', playerId: player.id, from: us.id, to: buyer.id, priceK: 310 }, star: { nick: player.nick },
    });
    const { headline, lead, paragraphs } = storyText(a);
    expect([headline.includes(player.nick), headline.includes(buyer.name), lead]).toEqual([true, true, `A vaga fica com ${heir.nick}.`]);
    // O preço sai uma vez só: no título ou no texto.
    expect([headline, ...paragraphs].join(' ').split('US$ 310 mil')).toHaveLength(2);
    expect(a.comments).toHaveLength(2);
  });

  it('reforço sai no dia da assinatura, com o preço de cada tipo de negócio', () => {
    const [free] = s.freeAgents;
    const signed = F.signFreeAgent(s, free.id, free.salaryK * 3, 24);
    const arrival = only(s, signed);
    expect(arrival).toMatchObject({ trust: 'OFICIAL', tale: { code: 'LIVRE' }, fact: { from: null, to: us.id, priceK: 0 } });
    expect([titleOf(arrival).includes(free.nick), storyText(arrival).lead]).toEqual([true, 'Estava livre no mercado.']);
    const seller = s.clubs.find((c) => c.id !== us.id)!;
    const [target] = seller.players;
    const tell = (kind: Parameters<typeof tellSigning>[3], k: number) => only(s, tellSigning(s, target, seller, kind, k));
    const bought = tell('COMPRA', 450);
    expect(bought).toMatchObject({ tale: { code: 'TROCA', w: { priceK: 450 } }, fact: { from: seller.id, priceK: 450 } });
    expect([titleOf(bought).includes(target.nick), storyText(bought).lead]).toEqual([true, `Chega de ${seller.name}.`]);
    // Sem dinheiro no meio, a notícia não fala em preço.
    const swapped = tell('TROCA', 0);
    expect([swapped.tale!.code, swapped.tale!.w.priceK]).toEqual(['TROCA_SECA', undefined]);
    expect(tell('EMPRESTIMO', 20)).toMatchObject({ tale: { code: 'EMPRESTIMO' }, fact: { priceK: 20 } });
    // Proposta recusada fica entre os dois.
    expect(news(s, F.signFreeAgent(s, free.id, 1, 24))).toEqual([]);
  });
});

describe('vestiário e cargo', () => {
  const s = quiet(career());

  it('promessa quebrada volta com a frase que foi dita', () => {
    const calm = setPlayers(s, () => ({ morale: 60 }));
    const breaks = (kind: F.PlayerPromiseKind, rank: F.SquadRank) => {
      const { id, nick } = F.getUserClub(calm).players.find((p) => F.getSquadHierarchy(calm)[p.id].rank === rank)!;
      let next = F.makePlayerPromise(calm, id, kind, 2);
      for (let i = 0; i < 2; i++) next = { ...F.evaluatePromisesWeekly(next), week: next.week + 1 };
      expect(F.getDepth(next).promises[0].status).toBe('QUEBRADA');
      return { nick, list: news(calm, next) };
    };
    const { nick, list: [loud] } = breaks('AUMENTO_SALARIAL', 'LIDER');
    expect(loud).toMatchObject({
      kind: 'ENTREVISTA', headline: `${nick} cobra a promessa do técnico`, lead: `“Aumento de salário”: foi o combinado na semana ${s.week}, e não aconteceu.`, star: { nick }, paragraphs: ['O vestiário inteiro está comentando.'],
    });
    expect(breaks('AUMENTO_SALARIAL', 'NOVATO').list[0].paragraphs).toEqual([]);
    // Treino é assunto de dentro.
    expect(breaks('TREINO_INDIVIDUAL', 'LIDER').list).toEqual([]);
  });

  it('o prazo da diretoria é notícia quando sai, quando vence e quando é cumprido', () => {
    const name = F.getUserClub(s).name;
    const low = { ...s, board: { ...s.board, confidence: 10 } };
    const told = advanceBoardWeek(low);
    const { ultimatum } = told.boardroom;
    const weeks = F.getBoardReport(told).ultimatum!.weeksLeft;
    expect(only(low, told)).toMatchObject({
      weight: 3, day: 0, headline: `Diretoria de ${name} dá ${weeks} semanas ao técnico`, lead: `O conselho quer ${ultimatum!.winsNeeded} vitórias até a semana ${ultimatum!.deadlineAbsWeek}.`, fact: { kind: 'SEQUENCIA' },
    });
    const late = { ...told, week: ultimatum!.deadlineAbsWeek + 1, boardroom: { ...told.boardroom, ultimatum: { ...ultimatum!, job: undefined } } };
    expect(only(late, advanceBoardWeek(late)).headline).toBe(`Prazo vence em ${name}, e o patrocínio cai 10%`);
    const played = playSeries(quiet(career()), true);
    const tournament = getActiveTournamentForWeek(played)!;
    const almost = { ...told, boardroom: { ...told.boardroom, ultimatum: { ...ultimatum!, wins: ultimatum!.winsNeeded - 1 } } };
    expect(only(almost, recordBoardMatch(almost, { ...played.matchHistory[0], result: 'V' }, tournament, 1)).headline).toBe(`Técnico de ${name} cumpre o prazo do conselho`);
  });

  it('a sequência sai na semana em que passa da marca, com o último resultado diferente', () => {
    const [sample] = playSeries(quiet(career()), true).matchHistory;
    /** Semanas da mais nova à mais antiga, uma letra por jogo. */
    const playedOut = (weeks: string[]) => {
      const matchHistory = weeks.flatMap((games, i) => [...games].map((result, j): FmMatchRecord => ({ ...sample, id: `m${i}-${j}`, season: 1, week: 9 - i, result: result as 'V' | 'D', opponentName: `Rival ${i}` })));
      const told = { ...s, week: 9, matchHistory };
      return news(told, tellRun(told));
    };
    const after = (...weeks: string[]) => playedOut(weeks).map((a) => [a.tale!.code, a.tale!.w.run, a.tale!.w.week, a.tale!.w.last, a.weight]);
    expect(after('D', 'DD', 'V')).toEqual([['SEQ_D', 3, 7, 'Rival 2', 2]]);
    expect(after('DDD', 'DD', 'V')).toEqual([['SEQ_D', 5, 7, 'Rival 2', 3]]);
    expect(after('VVV', 'VV', 'VD')).toEqual([['SEQ_V', 6, 7, 'Rival 2', 2]]);
    // Cada marca tem o seu título, com a semana ou o rival de onde a sequência vem, e a linha de apoio conta o resto.
    const { name } = F.getUserClub(s);
    const written = (...weeks: string[]) => { const { headline, lead } = storyText(playedOut(weeks)[0]); return `${headline} | ${lead}`; };
    expect(written('D', 'DD', 'V')).toBe(`Desde a semana 7, ${name} só perde: 3 seguidas | Rival 2 foi o último time que ${name} venceu.`);
    expect(written('DDD', 'DD', 'V')).toBe(`${name} soma 5 derrotas desde a vitória sobre Rival 2 | Isso foi na semana 7. A derrota mais recente veio contra Rival 0.`);
    // Começou nesta semana mesmo: "desde a semana 9" na semana 9 não diz nada.
    expect(written('DDDV')).toBe(`${name} perde para Rival 0: 3 derrotas seguidas | A última vitória foi na semana 9, contra Rival 0.`);
    // Já era assunto na semana passada, ou ainda não é.
    expect([after('D', 'DDD', 'V'), after('DD', 'V'), after('VVVV', 'D')]).toEqual([[], [], []]);
    // Sem jogo do outro lado nesta temporada, a notícia é essa, e embaixo vai onde o clube está.
    const [none] = playedOut(['D', 'DD']);
    expect([none.tale!.code, none.tale!.w.run]).toEqual(['SEM_VENCER', 3]);
    expect(storyText(none).lead).toMatch(/^O clube é #\d+ no VRS, com [\d.]+ pontos\.$/);
  });
});

describe('a coletiva e o placar', () => {
  it('a provocação sai com quem ela citou, e o jogo seguinte cobra a frase', () => {
    const s = quiet(career());
    const rival = club(s, s.nextOpponentId!);
    const [label, question] = [`${rival.name} sabe que vai perder`, `É clássico contra ${rival.name}. O clima esquentou de vez?`];
    const open = patch(s, { press: [{
      id: 'c1', kind: 'PRE_CLASSICO', season: s.season, week: s.week, opponentId: rival.id, opponentName: rival.name, question, answeredTone: null,
      answers: [{ tone: 'TRASH_TALK', label, outcome: `A torcida foi à loucura. ${rival.name} colou a frase na parede.`, morale: 3, chemistry: 0, board: -2, fans: 5, rivalry: 20 }],
    }] });
    const provoked = F.answerPressConference(open, 'c1', 'TRASH_TALK');
    const { name } = F.getUserClub(s);
    expect(only(open, provoked)).toMatchObject({ kind: 'ENTREVISTA', headline: `“${label}”: técnico de ${name} provoca ${rival.name}`, paragraphs: [question] });
    for (const [won, verb] of [[true, 'deu razão'], [false, 'respondeu']] as const) {
      const played = playSeries(provoked, won);
      const [match] = news(provoked, played).filter((a) => a.fact?.kind === 'PLACAR');
      expect(match.paragraphs).toContain(`O placar ${verb} ao técnico, que tinha dito: “${label}”`);
    }
    // Da segunda vez em diante a notícia é a insistência, contada por temporada, e a frase vai para dentro do texto.
    const ask = (from: FmCareerState, id: string) => patch(from, { press: [{ ...F.getDepth(from).press[0], id, season: from.season, answeredTone: null }] });
    const second = ask(provoked, 'c2');
    const insisted = F.answerPressConference(second, 'c2', 'TRASH_TALK');
    const repeated = only(second, insisted);
    expect(repeated.tale).toMatchObject({ code: 'PROVOCA_BIS', w: { club: name, rival: rival.name, times: 2, nth: 2 } });
    expect(storyText(repeated)).toMatchObject({ lead: `“${label}”, disse o técnico. A torcida foi à loucura. ${rival.name} colou a frase na parede.`, paragraphs: [question] });
    const nextYear = ask({ ...insisted, season: insisted.season + 1 }, 'c3');
    expect(only(nextYear, F.answerPressConference(nextYear, 'c3', 'TRASH_TALK')).headline).toContain(`técnico de ${name} provoca ${rival.name}`);
  });
});

describe('campeonatos', () => {
  it('quem levou uma etapa chega à seguinte defendendo a taça, com o nome de hoje ou com o que o save antigo guardou', () => {
    const [one, two, three] = [5, 7, 11].map((week) => getCalendarWeek(week).tournaments[0]);
    const won = (event: typeof one, week: number, name = event.name) => ({ id: `t1-${event.id}`, season: 1, week, tournamentId: event.id, name, championId: 'vitality', runnerUpId: 'furia' });
    const holds = (honours: FmCareerState['honours']) => reigningOf({ ...career(), honours });
    expect(two.name).not.toBe(one.name);
    expect(holds([won(one, 5, 'ESL Pro League Malta')])(two.id)).toEqual({ championId: 'vitality', runnerUpId: 'furia', times: 1 });
    expect(holds([won(two, 7), won(one, 5)])(three.id)).toMatchObject({ championId: 'vitality', times: 2 });
    // A taça é daquele evento, não de qualquer um.
    expect(holds([won(one, 5)])(getCalendarWeek(6).tournaments[0].id)).toBeNull();
  });

  it('o campeão de cada evento grande sai na edição seguinte, e o que continua diz quem segue vivo', () => {
    let s = quiet(career('legacy'));
    const champions: string[] = [];
    let running = 0;
    for (let i = 0; i < 9; i++) {
      const next = quiet(advance(s));
      const fresh = news(s, next).filter((a) => a.late);
      const editions = (next.competitions ?? []).filter((c) => c.season === s.season);
      for (const a of fresh.filter((x) => x.fact?.kind === 'PLACAR' && x.fact.trophy)) {
        const [won] = a.clubIds;
        champions.push(won);
        expect(editions.some((c) => championOf(c) === won && c.nodes.some((n) => n.round === 'F' && n.winnerId === won && n.slots.includes(a.clubIds[1])))).toBe(true);
        expect(won).not.toBe(s.userClubId);
        expect(titleOf(a)).toContain(club(s, won).name);
        // A taça, os títulos e a campanha que a notícia conta são os do histórico.
        const { w, code } = a.tale!;
        const mine = (next.honours ?? []).filter((h) => h.season === s.season && h.championId === won);
        const again = mine.filter((h) => h.name === w.event).length;
        expect([w.titles ?? 1, code, w.times ?? 1]).toEqual([mine.length, again > 1 ? 'CAMPEAO_BIS' : 'CAMPEAO', again]);
        expect(Number(w.won) + Number(w.lost)).toBe(w.games);
      }
      for (const a of fresh.filter((x) => / chega à decisão com \d+ times$/.test(x.headline ?? ''))) {
        running++;
        const alive = a.lead!.replace(/^Seguem vivos: |\.$/g, '').split(', ');
        expect(a.headline).toContain(`com ${alive.length} times`);
        for (const name of alive) expect(next.clubs.map((c) => c.name)).toContain(name);
      }
      s = next;
    }
    expect(champions.length).toBeGreaterThan(4);
    expect(running).toBeGreaterThan(1);
  });
});

describe('em cada idioma', () => {
  it.each(['en', 'es', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk', 'pl', 'tr'] as Locale[])('%s: nenhuma destas notícias fica em português', async (code) => {
    await setLocale(code);
    expect(said.length).toBeGreaterThan(20);
    expect([untranslated(said.flatMap(textsOf), code), unsaid(said, code)]).toEqual([[], []]);
  });
});
