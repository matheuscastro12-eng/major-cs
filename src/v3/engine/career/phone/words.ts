// O que o técnico garantiu pelo celular: a condição que o jogo confere, o prazo e o que cada final custa. Promessa de vestiário e meta
// do conselho continuam morando na conta delas; aqui fica só quem ouviu, para ligar de volta.
import { clamp } from '../../career.ts';
import { publishArticle } from '../../hltv/hltvEngine.ts';
import { addPledgedGoal, buildFinanceReport, goalBaseK, winsPerWeek } from '../board.ts';
import { pledge, promiseBlocker, PROMISE_TOLL } from '../depth/lockerRoom.ts';
import { getDepth } from '../depth/state.ts';
import type { PlayerPromiseKind } from '../depth/types.ts';
import { absDay, CLOSING_DAY, getDiary } from '../diary.ts';
import { absWeek, clubById, getUserClub, lineupStrength, startersOf, weekOfYear, winProbability } from '../shared.ts';
import type { FmCareerState, FmMatchRecord } from '../types.ts';
import { readFx } from './scripts.ts';
import type { ScriptId } from './scripts.ts';
import type { PhoneCall, PhoneWord, StoryFacts, StoryFx, WordKind, WordStatus } from './types.ts';

/** Combinados abertos ao mesmo tempo, e quantos o save guarda contando os fechados. */
export const OPEN_WORDS = 6;
export const WORD_LIMIT = 10;
/** Semanas sem jogo que não contam no prazo de quem prometeu vitória. */
const MAX_STRETCH = 2;

interface WordSpec {
  kind: WordKind;
  /** Semanas inteiras depois desta. */
  weeks: number;
  pledge?: PlayerPromiseKind;
  /** Vitórias além do ritmo do time. */
  more?: number;
  n?: number;
  win?: string;
  lose?: string;
}
/** A resposta de cada roteiro que vira combinado. Nas de um jogo só, os dois lados são medidos pela chance de ganhar. */
const WORDS: Partial<Record<ScriptId, Partial<Record<number, WordSpec>>>> = {
  pres_queda: { 3: { kind: 'META', weeks: 2, win: 'b8 $2', lose: 'b-8' } },
  pres_seca: { 1: { kind: 'META', weeks: 2, win: 'b8 $2', lose: 'b-7' } },
  pres_taca: { 2: { kind: 'TACA', weeks: 10, n: 1, win: 'b8 $2', lose: 'b-8' } },
  pres_line: { 0: { kind: 'META', weeks: 4, win: 'b8 $2', lose: 'b-9' } },
  pres_caixa: { 0: { kind: 'CAIXA', weeks: 4, win: 'b6', lose: 'b-6' } },
  pres_treta: { 4: { kind: 'REDE', weeks: 1, win: 'b3', lose: 'b-6' } },
  patro_treta: { 0: { kind: 'LIMPO', weeks: 3, win: '$2 b1', lose: '$-3 b-2' } },
  patro_boa: { 4: { kind: 'VITORIAS', weeks: 3, win: '$4 h4', lose: '$-3 h-3' } },
  agente_contrato: { 0: { kind: 'PROMESSA', weeks: 3, pledge: 'RENOVAR' } },
  agente_oferta: { 3: { kind: 'FICA', weeks: 8, win: 'o5 l6', lose: 'm-5 p4' } },
  jorn_vespera: { 5: { kind: 'DUELO', weeks: 1, win: 'h5 f4', lose: 'h-3 f-4 p4' } },
  jorn_queda: { 1: { kind: 'MUDAR', weeks: 3, win: 'f3 h2', lose: 'f-5 p3' } },
  torc_queda: { 4: { kind: 'PROXIMO', weeks: 3, win: 'f7', lose: 'f-7 p2' } },
  torc_vespera: { 0: { kind: 'DUELO', weeks: 1, win: 'f6 h2', lose: 'f-6 p2' } },
  torc_line: { 0: { kind: 'VITORIAS', weeks: 4, win: 'f7', lose: 'f-7' } },
  riv_vespera: { 2: { kind: 'DUELO', weeks: 1, win: 'f5 h4 w1', lose: 'f-5 m-2 r4' } },
  riv_depois: { 6: { kind: 'DUELO', weeks: 8, win: 'f5 h4', lose: 'f-4 p3 r3' } },
  riv_line: { 1: { kind: 'DUELO', weeks: 8, win: 'f5 h4', lose: 'f-4 p3 r3' } },
  ex_reencontro: { 0: { kind: 'DUELO', weeks: 1, win: 'l4 f3', lose: 'l2 f-3 p2' } },
  jog_insone: { 5: { kind: 'PROMESSA', weeks: 3, pledge: 'TREINO_INDIVIDUAL', n: 2 } },
  jog_banco: { 0: { kind: 'PROMESSA', weeks: 4, pledge: 'TITULAR_FIXO', n: 2 } },
  jog_line: { 0: { kind: 'PROMESSA', weeks: 4, pledge: 'TITULAR_FIXO', n: 2 } },
  jog_moral: { 1: { kind: 'PROMESSA', weeks: 1, pledge: 'FOLGA', n: 1 } },
  // Quem ligou de volta e ouviu outra garantia: o prazo aperta e o tombo cresce.
  pres_cumpriu: { 1: { kind: 'META', weeks: 3, more: 1, win: 'b9 $3', lose: 'b-8' } },
  pres_quebrou: { 1: { kind: 'META', weeks: 2, win: 'b10 $1', lose: 'b-12' } },
  patro_cumpriu: { 1: { kind: 'VITORIAS', weeks: 3, more: 1, win: '$5 h4', lose: '$-3 h-3' } },
  patro_quebrou: { 1: { kind: 'VITORIAS', weeks: 2, win: '$4 h2', lose: '$-5 h-3' } },
  agente_cumpriu: { 1: { kind: 'FICA', weeks: 8, win: 'o5 l6', lose: 'm-5 p4' } },
  agente_quebrou: { 1: { kind: 'PROMESSA', weeks: 3, pledge: 'RENOVAR' } },
  jorn_cumpriu: { 1: { kind: 'PROXIMO', weeks: 3, win: 'h6 f4', lose: 'h-4 f-5 p4' } },
  jorn_quebrou: { 1: { kind: 'PROXIMO', weeks: 3, win: 'h5 f5', lose: 'h-3 f-7 p5' } },
  torc_cumpriu: { 1: { kind: 'PROXIMO', weeks: 3, win: 'f7 h2', lose: 'f-7 p2' } },
  torc_quebrou: { 1: { kind: 'PROXIMO', weeks: 3, win: 'f9', lose: 'f-10 p4' } },
  riv_cumpriu: { 1: { kind: 'DUELO', weeks: 10, win: 'f5 h4', lose: 'f-5 p3 r3' } },
  riv_quebrou: { 1: { kind: 'DUELO', weeks: 10, win: 'f7 h4 w1', lose: 'f-6 p4 r4' } },
  jog_cumpriu: { 1: { kind: 'PROMESSA', weeks: 3, pledge: 'TREINO_INDIVIDUAL', n: 2 } },
  jog_quebrou: { 1: { kind: 'PROMESSA', weeks: 3, pledge: 'TREINO_INDIVIDUAL', n: 2 } },
};
/** Quanto vale cada ponto de caixa: um décimo do patrocínio do mês. */
export const moneyUnit = (state: FmCareerState) => Math.max(2, Math.round(goalBaseK(state) * 0.25));
/** Os dois finais como a tela mostra: dinheiro em mil, não em pontos. */
export const inCash = (state: FmCareerState, fx: StoryFx): StoryFx => (fx.moneyK ? { ...fx, moneyK: fx.moneyK * moneyUnit(state) } : fx);

export const specOf = (script: ScriptId, choice: number): WordSpec | undefined => WORDS[script]?.[choice];

/** Os jogos que vieram depois da conversa, do mais antigo ao mais novo. */
function playedSince(state: FmCareerState, word: PhoneWord): FmMatchRecord[] {
  const at = word.after ? state.matchHistory.findIndex((m) => m.id === word.after) : -1;
  // O registro antigo pode ter saído da lista: aí a semana decide.
  const list = at >= 0 ? state.matchHistory.slice(0, at) : word.after ? state.matchHistory.filter((m) => absWeek(m) > weekOfDay(word.day)) : state.matchHistory;
  return [...list].reverse();
}
const weekOfDay = (day: number) => Math.floor(day / 7) + 1;

/** Chance do jogo prometido. Sem rival à vista, a parte das últimas séries que o time ganhou. */
function chanceOf(state: FmCareerState, rivalId?: string): number {
  const rival = rivalId ? clubById(state, rivalId) : undefined;
  if (rival) return winProbability(lineupStrength(getUserClub(state)) - lineupStrength(rival));
  const last = state.matchHistory.slice(0, 10);
  return last.length ? last.filter((m) => m.result === 'V').length / last.length : 0.5;
}
/** Prometer o óbvio rende pouco e custa caro se falhar; prometer a zebra, o contrário. */
const scaled = (fx: StoryFx, by: number): StoryFx =>
  Object.fromEntries(Object.entries(fx).map(([k, v]) => [k, k === 'field' ? v : Math.sign(v) * Math.max(1, Math.round(Math.abs(v) * by))]));

/** O combinado que esta resposta cria hoje, com a condição e os dois finais. null: não cabe, e a resposta não aparece. */
export function draftWord(state: FmCareerState, open: readonly PhoneWord[], call: Pick<PhoneCall, 'id' | 'script' | 'who' | 'name' | 'facts'>, choice: number): PhoneWord | null {
  const spec = specOf(call.script, choice);
  if (!spec) return null;
  const { kind, weeks, pledge: promise } = spec;
  const { playerId, rivalId } = call.facts;
  const live = open.filter((w) => w.status === 'ABERTA');
  const club = getUserClub(state);
  const mine = club.players.find((p) => p.id === playerId);
  if (live.length >= OPEN_WORDS) return null;
  // Duas metas com a mesma pessoa seriam a mesma cobrança em dobro.
  if (live.some((w) => w.kind === kind && (kind === 'PROMESSA' || kind === 'FICA' ? w.facts.playerId === playerId : kind === 'DUELO' ? w.facts.rivalId === rivalId : true))) return null;
  if (promise && (!playerId || !mine || (promise === 'RENOVAR' && mine.loan) || promiseBlocker(state, playerId, promise))) return null;
  if (kind === 'FICA' && (!mine || mine.loan)) return null;
  if (kind === 'DUELO' && (!rivalId || !clubById(state, rivalId))) return null;
  let win = readFx(spec.win ?? ''), lose = readFx(spec.lose ?? '');
  if (kind === 'PROXIMO' || kind === 'DUELO') {
    const p = clamp(chanceOf(state, kind === 'DUELO' ? rivalId : undefined), 0.15, 0.85);
    win = scaled(win, 2 * (1 - p));
    lose = scaled(lose, 2 * p);
  } else if (kind === 'PROMESSA') {
    win = { one: PROMISE_TOLL.CUMPRIDA.morale, bond: PROMISE_TOLL.CUMPRIDA.bond };
    lose = { one: PROMISE_TOLL.QUEBRADA.morale, bond: PROMISE_TOLL.QUEBRADA.bond };
  }
  const n = kind === 'META' || kind === 'VITORIAS' ? clamp(Math.round(winsPerWeek(state) * weeks) + (spec.more ?? 0), 1, 9)
    // Na conta fixa do clube, o caixa tem de fechar onde está ou melhor.
    : kind === 'CAIXA' ? Math.max(1, Math.round(club.balanceK + Math.max(0, buildFinanceReport(state).monthly.netK))) : spec.n;
  return {
    id: call.id, script: call.script, choice, who: call.who, ...(call.name && { name: call.name }), facts: call.facts, kind, day: absDay(state), until: absWeek(state) + weeks,
    ...(n && { n }), ...(promise && { pledge: promise }), ...(state.matchHistory[0] && { after: state.matchHistory[0].id }),
    ...(kind === 'MUDAR' && { five: startersOf(club).map((p) => p.id) }), win, lose, status: 'ABERTA',
  };
}

/** Põe o combinado na conta de quem cobra: a promessa no vestiário, a meta no conselho. */
export function giveWord(state: FmCareerState, word: PhoneWord): { state: FmCareerState; word: PhoneWord } {
  const arcId = `fone-${word.id}`;
  if (word.kind === 'PROMESSA') {
    const weeks = word.pledge === 'FOLGA' ? word.until - absWeek(state) : word.until - absWeek(state) + 1;
    const next = pledge(state, word.facts.playerId!, word.pledge!, weeks, arcId, word.n);
    return { state: next, word: { ...word, ref: getDepth(next).promises[0].id } };
  }
  if (word.kind === 'META' || word.kind === 'TACA') {
    const next = addPledgedGoal(state, {
      kind: word.kind === 'TACA' ? 'TITULOS' : 'VITORIAS', target: word.n!, rewardK: inCash(state, word.win).moneyK ?? 0, confidenceReward: word.win.board ?? 0, confidencePenalty: -(word.lose.board ?? 0), deadlineAbsWeek: word.until, arcId,
    });
    return { state: next, word: { ...word, ref: next.boardroom.goals[0].id } };
  }
  return { state, word };
}

export interface WordNow { status: WordStatus; /** Quanto já andou, quando dá para contar. */ got?: number; /** Quem estava do outro lado do jogo que decidiu. */ match?: FmMatchRecord; until: number }
/** Como o combinado está hoje, pelo que o save mostra. */
export function readWord(state: FmCareerState, word: PhoneWord): WordNow {
  const now = absWeek(state), over = now > word.until, { until } = word;
  const as = (status: WordStatus, more: Partial<WordNow> = {}): WordNow => ({ status, until, ...more });
  switch (word.kind) {
    case 'PROMESSA': {
      const p = getDepth(state).promises.find((x) => x.id === word.ref);
      return !p || p.status === 'CANCELADA' ? as('CAIU') : as(p.status === 'ATIVA' ? 'ABERTA' : p.status, { got: p.progress, until: p.deadlineAbsWeek });
    }
    case 'META': case 'TACA': {
      const g = state.boardroom.goals.find((x) => x.id === word.ref);
      return !g ? as('CAIU') : as(g.status === 'ATIVA' ? 'ABERTA' : g.status === 'CUMPRIDA' ? 'CUMPRIDA' : 'QUEBRADA', { got: g.progress, until: g.deadlineAbsWeek });
    }
    case 'VITORIAS': {
      const got = playedSince(state, word).filter((m) => m.result === 'V').length;
      return as(got >= word.n! ? 'CUMPRIDA' : over ? 'QUEBRADA' : 'ABERTA', { got });
    }
    case 'PROXIMO': case 'DUELO': {
      const match = playedSince(state, word).find((m) => word.kind === 'PROXIMO' || m.opponentId === word.facts.rivalId);
      return match ? as(match.result === 'V' ? 'CUMPRIDA' : 'QUEBRADA', { match }) : as(over ? 'CAIU' : 'ABERTA');
    }
    case 'CAIXA': { const got = getUserClub(state).balanceK; return as(!over ? 'ABERTA' : got >= word.n! ? 'CUMPRIDA' : 'QUEBRADA', { got }); }
    case 'MUDAR': return as(startersOf(getUserClub(state)).some((p) => !word.five?.includes(p.id)) ? 'CUMPRIDA' : over ? 'QUEBRADA' : 'ABERTA');
    case 'FICA': return as(!getUserClub(state).players.some((p) => p.id === word.facts.playerId) ? 'QUEBRADA' : over ? 'CUMPRIDA' : 'ABERTA');
    case 'REDE': case 'LIMPO': return as(word.bust ? 'QUEBRADA' : over ? 'CUMPRIDA' : 'ABERTA');
  }
}

/** Estes a promessa e a meta já cobraram na conta delas. */
export const paidElsewhere = (kind: WordKind): boolean => kind === 'PROMESSA' || kind === 'META' || kind === 'TACA';

/** Domingo do prazo sem nenhum jogo no caminho: a semana parada não conta contra o técnico. */
export function stretchWord(state: FmCareerState, word: PhoneWord): { state: FmCareerState; word: PhoneWord } {
  const waits = word.kind === 'META' || word.kind === 'VITORIAS' || word.kind === 'PROXIMO';
  const { until, status } = readWord(state, word);
  if (!waits || status !== 'ABERTA' || until !== absWeek(state) || getDiary(state).day !== CLOSING_DAY || (word.stretched ?? 0) >= MAX_STRETCH || playedSince(state, word).length) return { state, word };
  const longer = { ...word, until: until + 1, stretched: (word.stretched ?? 0) + 1 };
  return {
    word: longer,
    state: word.kind !== 'META' ? state : { ...state, boardroom: { ...state.boardroom, goals: state.boardroom.goals.map((g) => (g.id === word.ref ? { ...g, deadlineAbsWeek: until + 1 } : g)) } },
  };
}

/** Frase dita à imprensa, à torcida ou ao rival tem plateia: o final vira notícia. */
export function tellWord(state: FmCareerState, word: PhoneWord, { status, match }: WordNow): FmCareerState {
  const kept = status === 'CUMPRIDA';
  if (!match && word.kind !== 'MUDAR') return state;
  const us = getUserClub(state).name, them = match?.opponentName ?? '';
  const headline = word.kind === 'MUDAR' ? (kept ? `Técnico de ${us} avisou e mudou o time` : `Técnico de ${us} falou em mudança, e o time é o mesmo`)
    : kept ? `Técnico de ${us} garantiu e entregou contra ${them}` : `${them} responde em campo à frase do técnico de ${us}`;
  return { ...state, hltv: publishArticle(state.hltv, { season: state.season, week: state.week, day: getDiary(state).day }, {
    kind: 'ENTREVISTA', weight: 2, clubIds: [state.userClubId, ...(match ? [match.opponentId] : [])], headline, lead: `A frase saiu por telefone na semana ${weekOfYear(weekOfDay(word.day))}, e tinha prazo.`, paragraphs: [],
  }, kept ? 'BOM' : 'RUIM') };
}

/** Quem jogou a partida que decidiu, para a conversa de volta. */
export const factsAfter = (word: PhoneWord, { match }: WordNow): StoryFacts =>
  ({ ...word.facts, ...(match && { rival: match.opponentName, rivalId: match.opponentId, score: `${match.scoreUser}–${match.scoreOpponent}` }) });
