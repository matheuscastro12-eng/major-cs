// O pedido do ano: cumprir paga, falhar cobra, o Major conta quando o texto fala dele, e bater antes da hora nunca custa.
import { describe, expect, it } from 'vitest';
import { boardExpectationFor } from '../../data/realTeams.ts';
import type { MajorStage } from '../../data/tournaments.ts';
import { setLocale, td } from '../../i18n/core.ts';
import { LOCALES } from '../../i18n/types.ts';
import { advanceBoardWeek, EARLY_ASK, expectedRankNow, marketSponsorK, openBoardYear, YEAR_TRUST } from './board.ts';
import { career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import type { YearVerdict } from './types.ts';
import { closeYear, judgeYear, yearAsk } from './yearAsk.ts';

const base = quiet(career('mibr'));
interface Year { ask: string; start?: number; goal?: number; rank?: number; trust?: number; sponsor?: number; season?: number; week?: number; majors?: [season: number, stage: MajorStage][]; spot?: boolean }
/** O clube no ponto do ano que o caso pede, sem simular semana nenhuma. */
function year({ ask, start = 60, goal = 50, rank = 60, trust = 60, sponsor = 40, season = 1, week = 26, majors = [], spot = false }: Year): FmCareerState {
  const { id, vrsRank: from } = F.getUserClub(base);
  return {
    ...base, season, week, majorSpot: spot ? 'austin' : null,
    board: { ...base.board, confidence: trust, expectation: ask }, boardroom: { ...base.boardroom, startRank: start, startAbsWeek: 1, expectedRank: goal },
    majorStickers: { totalK: 0, history: majors.map(([of, stage]) => ({ season: of, majorName: 'Major', stage, paidK: 1 })) },
    clubs: base.clubs.map((c) => (c.id === id ? { ...c, vrsRank: rank, monthlySponsorK: sponsor } : c.vrsRank === rank ? { ...c, vrsRank: from } : c)),
  };
}
const turn = (s: FmCareerState): { verdict: YearVerdict; trust: number; sponsorK: number; next: FmCareerState } => {
  const verdict = closeYear(s), next = openBoardYear({ ...s, season: s.season + 1, week: 1, majorSpot: null }, verdict);
  return { verdict, trust: next.board.confidence - s.board.confidence, sponsorK: F.getUserClub(next).monthlySponsorK, next };
};
const TOP = 'Atingir o top 50 do VRS';
const TITLE = 'Título do Major e top 3 no VRS';
const JOURNEY = boardExpectationFor(150, true);

describe('o que o texto pede', () => {
  it('separa a posição do Major, inclusive nos textos de save antigo', () => {
    const parts = (ask: string, goal = 36) => { const { rank, major, seasons } = yearAsk(year({ ask, goal })); return [rank, major, seasons]; };
    expect([1, 10, 20, 30, 45, 90].map((rank) => parts(boardExpectationFor(rank)))).toEqual([[3, 'TITULO', 1], [12, 'PLAYOFFS', 1], [null, 'VAGA', 1], [null, 'VAGA', 1], [36, 'VAGA', 1], [70, null, 1]]);
    expect(parts(JOURNEY, 110)).toEqual([110, 'VAGA', 2]);
    expect([parts('Vaga no Major pelo RMR'), parts('Subir para o Tier 2 e jogar um RMR'), parts('Terminar o ano no topo do VRS')]).toEqual([[null, 'VAGA', 1], [36, 'VAGA', 1], [1, null, 1]]);
  });

  it('pedido que cita o Major é julgado pelo Major, com meio-termo quando só um lado veio', () => {
    const judge = (o: Omit<Year, 'ask'>, ask = TITLE) => judgeYear(year({ ask, start: 2, goal: 3, ...o }));
    expect([judge({ rank: 2, majors: [[1, 'CHAMPIONS']] }), judge({ rank: 2, majors: [[1, 'LEGENDS']] }), judge({ rank: 9, majors: [[1, 'CHAMPIONS']] }), judge({ rank: 9 })]).toEqual(['CUMPRIU', 'EM_PARTE', 'EM_PARTE', 'NAO']);
    // "Vaga no próximo Major" fala só do Major: a vaga garantida no corte já cumpre, em qualquer posição.
    const spot = 'Vaga no próximo Major';
    expect([judge({ rank: 30, spot: true }, spot), judge({ rank: 33, majors: [[1, 'CHALLENGERS']] }, spot), judge({ rank: 5 }, spot)]).toEqual(['CUMPRIU', 'CUMPRIU', 'NAO']);
  });
});

describe('a virada do ano', () => {
  const worth = (rank: number) => marketSponsorK(rank);

  it('cumprir dá confiança e leva o patrocínio inteiro ao que a posição vale', () => {
    const s = year({ ask: TOP, rank: 40, sponsor: 20 });
    expect(turn(s)).toMatchObject({ verdict: 'CUMPRIU', trust: YEAR_TRUST.met, sponsorK: worth(40) });
    expect(worth(40)).toBeGreaterThan(20);
    // Patrocínio acima do que a posição vale desce só metade do caminho.
    expect(turn(year({ ask: TOP, rank: 40, sponsor: worth(40) + 20 })).sponsorK).toBe(worth(40) + 10);
  });

  it('falhar tira confiança, e o patrocínio não sobe', () => {
    expect(turn(year({ ask: TOP, rank: 55, sponsor: 5 }))).toMatchObject({ verdict: 'NAO', trust: YEAR_TRUST.missed, sponsorK: 5 });
    expect(turn(year({ ask: TOP, rank: 55, sponsor: worth(55) + 20 })).sponsorK).toBe(worth(55) + 10);
  });

  it('em parte: a confiança não anda e o patrocínio vai metade do caminho', () => {
    const s = year({ ask: TITLE, start: 2, goal: 3, rank: 1, sponsor: 100 });
    expect(turn(s)).toMatchObject({ verdict: 'EM_PARTE', trust: 0, sponsorK: Math.round((100 + worth(1)) / 2) });
  });

  it('o ano novo pede pela posição de agora, e a linha fica na Diretoria', () => {
    const { next } = turn(year({ ask: TOP, rank: 40 }));
    expect([next.board.expectation, next.boardroom.startRank, next.boardroom.expectedRank, next.boardroom.startAbsWeek]).toEqual(['Atingir o top 36 do VRS', 40, 36, 27]);
    expect(next.boardroom.notes![0]).toMatchObject({ kind: 'CUMPRIU', delta: YEAR_TRUST.met, rank: 40, abs: 27 });
  });

  it('pedido de duas temporadas vale duas: a primeira virada não julga, a segunda soma os Majors das duas', () => {
    const first = turn(year({ ask: JOURNEY, start: 150, goal: 110, rank: 105, majors: [[1, 'CHALLENGERS']] }));
    expect(first.verdict).toBe('CUMPRIU');
    const open = turn(year({ ask: JOURNEY, start: 150, goal: 110, rank: 130, majors: [[1, 'CHALLENGERS']] }));
    expect([open.verdict, open.trust, open.next.board.expectation, open.next.boardroom.startAbsWeek]).toEqual(['CORRE', 0, JOURNEY, 1]);
    const last = (rank: number, majors: Year['majors']) => turn(year({ ask: JOURNEY, start: 150, goal: 110, rank, season: 2, majors })).verdict;
    expect([last(105, [[1, 'CHALLENGERS']]), last(105, []), last(130, [])]).toEqual(['CUMPRIU', 'EM_PARTE', 'NAO']);
    // A posição esperada anda no mesmo prazo: no meio do caminho no fim da primeira, na meta no fim da segunda.
    const s = year({ ask: JOURNEY, start: 150, goal: 110 });
    expect([1, 2].map((season) => expectedRankNow({ ...s, season: season + 1, week: 1 }))).toEqual([130, 110]);
  });
});

describe('antes da hora', () => {
  /** Vira as semanas com o clube parado nestas posições. */
  const weeks = (s: FmCareerState, ranks: number[]) => ranks.reduce((n, rank) => {
    const { id } = F.getUserClub(n);
    return advanceBoardWeek({ ...n, week: n.week + 1, clubs: n.clubs.map((c) => (c.id === id ? { ...c, vrsRank: rank } : c)) });
  }, s);
  const start = year({ ask: TOP, rank: 60, week: 4 });

  it('três semanas seguidas dentro: carta, confiança na hora e um pedido mais alto', () => {
    const two = weeks(start, [48, 47]), three = weeks(two, [46]);
    expect([two.boardroom.inside, two.boardroom.met, two.board.confidence]).toEqual([2, undefined, start.board.confidence]);
    expect(three.board.confidence - two.board.confidence).toBeGreaterThanOrEqual(YEAR_TRUST.early);
    expect([three.board.expectation, three.boardroom.met]).toEqual(['Atingir o top 36 do VRS', { ask: TOP, abs: 7 }]);
    const mail = three.inbox.find((m) => m.subject === 'Pedido do ano cumprido antes da hora')!;
    expect(mail).toMatchObject({ from: 'DIRETORIA', link: 'FINANCAS' });
    for (const { code } of LOCALES.filter((l) => !l.code.startsWith('pt'))) {
      void setLocale(code);
      for (const text of [mail.subject, mail.body, three.board.expectation, 'Terminar o ano no topo do VRS']) expect([code, td(text)]).toEqual([code, expect.not.stringMatching(/[Pp]edido|Atingir|Terminar o|Já são/)]);
    }
    void setLocale('pt-BR');
    // Só uma vez por ano, e sem apertar a posição que a avaliação do mês espera.
    const later = weeks(three, [30, 30, 30, 30]);
    expect(later.inbox.filter((m) => m.subject === mail.subject)).toHaveLength(1);
    expect(expectedRankNow(three)).toBe(expectedRankNow({ ...three, board: start.board, boardroom: { ...three.boardroom, met: undefined } }));
  });

  it('sair no meio zera a conta, e depois da semana limite não há mais carta', () => {
    const broke = weeks(start, [48, 47, 55, 48, 47]);
    expect([broke.boardroom.inside, broke.boardroom.met]).toEqual([2, undefined]);
    const late = weeks({ ...start, week: EARLY_ASK.until - 2 }, [48, 47, 46, 45]);
    expect(late.boardroom.met).toBeUndefined();
  });

  it('falhar o pedido maior não custa nada: o ano rende o mesmo de quem cumpriu só na virada', () => {
    const early = weeks({ ...start, board: { ...start.board, confidence: 50 } }, [48, 47, 46]),
      end = (rank: number): FmCareerState => ({ ...early, week: 26, clubs: early.clubs.map((c) => (c.id === early.userClubId ? { ...c, vrsRank: rank, monthlySponsorK: 5 } : c)) });
    const [kept, fell, more] = [turn(end(46)), turn(end(70)), turn(end(30))];
    expect([kept.trust, fell.trust, more.trust].map((x) => x + YEAR_TRUST.early)).toEqual([YEAR_TRUST.met, YEAR_TRUST.met, YEAR_TRUST.met + YEAR_TRUST.early]);
    expect([kept.sponsorK, fell.sponsorK, more.sponsorK]).toEqual([46, 70, 30].map(marketSponsorK));
    expect(kept.next.boardroom.met).toBeUndefined();
  });

  it('quem começa o ano dentro da posição tem de segurar até o fim', () => {
    const inside = weeks(year({ ask: 'Atingir o top 12 do VRS', start: 8, goal: 12, rank: 8, week: 1 }), [8, 8, 8, 8, 8]);
    expect([inside.boardroom.met, inside.inbox.some((m) => m.subject === 'Pedido do ano cumprido antes da hora')]).toEqual([undefined, false]);
  });

  it('o degrau seguinte é sempre acima de onde o clube está', () => {
    for (const [ask, rank, next] of [[110, 105, 90], [18, 17, 15], [12, 9, 8], [3, 2, 1], [3, 1, 1]]) {
      const s = weeks(year({ ask: `Atingir o top ${ask} do VRS`, start: 130, goal: ask, rank, week: 1 }), [rank, rank, rank]);
      expect(yearAsk(s).rank, `${ask} em #${rank}`).toBe(next);
    }
  });
});
