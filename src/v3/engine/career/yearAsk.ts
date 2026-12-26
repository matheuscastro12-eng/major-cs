// O pedido do ano: o que a diretoria escreveu, em partes que se conferem. Só leitura.
import type { MajorStage } from '../../data/tournaments.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import { getUserClub } from './shared.ts';
import type { FmCareerState, YearVerdict } from './types.ts';

/** Até onde ir num Major: jogar, passar aos playoffs ou levantar a taça. */
export type MajorAsk = 'VAGA' | 'PLAYOFFS' | 'TITULO';

export interface YearAsk {
  /** Posição no VRS no fim do prazo. null: o pedido fala só do Major. */
  rank: number | null;
  major: MajorAsk | null;
  /** Temporada em que o prazo acaba. */
  lastSeason: number;
  /** Quantas o pedido do ano dura. */
  seasons: 1 | 2;
}

const seasonOf = (abs: number) => Math.ceil(abs / SEASON_WEEKS);

/** O pedido mora no texto da diretoria desde o primeiro save: as partes saem dele. */
export function yearAsk({ board, boardroom }: Pick<FmCareerState, 'board' | 'boardroom'>): YearAsk {
  const { met, startAbsWeek, expectedRank } = boardroom;
  const seasons = (met?.ask ?? board.expectation).endsWith('em duas temporadas') ? 2 : 1;
  // O pedido maior fecha com o ano em que o original veio.
  return { ...partsOf(board.expectation, expectedRank), seasons, lastSeason: met ? seasonOf(met.abs) : seasonOf(startAbsWeek) + seasons - 1 };
}

/** `goal`: a posição que a diretoria marcou no começo, para o texto que fala dela sem dizer o número. */
function partsOf(text: string, goal: number): Pick<YearAsk, 'rank' | 'major'> {
  const top = /top (\d+)/.exec(text);
  return {
    rank: top ? Number(top[1]) : text.includes('topo do VRS') ? 1 : text.startsWith('Vaga no') ? null : goal,
    major: text.startsWith('Título do Major') ? 'TITULO' : text.startsWith('Playoffs do Major') ? 'PLAYOFFS' : /Major|RMR/.test(text) ? 'VAGA' : null,
  };
}

const REACH: Record<MajorStage, number> = { CHALLENGERS: 1, LEGENDS: 2, CHAMPIONS: 3 };
const NEEDS: Record<MajorAsk, number> = { VAGA: 1, PLAYOFFS: 2, TITULO: 3 };

/** O mais longe que o clube foi num Major desde que o pedido começou. A vaga garantida já conta como jogar. */
const majorReach = (state: FmCareerState): number => Math.max(
  Number(!!state.majorSpot), ...state.majorStickers.history.filter((h) => h.season >= seasonOf(state.boardroom.startAbsWeek)).map((h) => REACH[h.stage]),
);

export interface YearSide {
  kind: 'POSICAO' | 'MAJOR';
  done: boolean;
}

/** Cada lado do pedido, e se ele está cumprido hoje. */
export function yearSides(state: FmCareerState): YearSide[] {
  const { rank, major } = yearAsk(state);
  return [
    ...(rank === null ? [] : [{ kind: 'POSICAO' as const, done: getUserClub(state).vrsRank <= rank }]),
    ...(major ? [{ kind: 'MAJOR' as const, done: majorReach(state) >= NEEDS[major] }] : []),
  ];
}

/** O que a diretoria diria se o ano acabasse hoje. */
export function judgeYear(state: FmCareerState): Exclude<YearVerdict, 'CORRE'> {
  const sides = yearSides(state), done = sides.filter((x) => x.done).length;
  return done === sides.length ? 'CUMPRIU' : done ? 'EM_PARTE' : 'NAO';
}

/** Como o pedido fecha a temporada. O de duas que não veio na primeira continua valendo. */
export const closeYear = (state: FmCareerState): YearVerdict => {
  const verdict = judgeYear(state);
  return verdict !== 'CUMPRIU' && state.season < yearAsk(state).lastSeason ? 'CORRE' : verdict;
};
