// O recibo do preparo: em quantos rounds cada ficha valeu e quantos o time ganhou neles. O jogo ao vivo devolve a conta
// pronta; no do assistente ela sai da mesma sequência de rounds que explica as causas da partida.
import type { RealClub } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, PrepWhen, RoundFacts, Side } from '../../types.ts';
import { roundPar } from '../matchCauses.ts';
import { opensHalf } from '../overtime.ts';
import { TELLS_AFTER } from '../coach.ts';
import { averagePp, ppNow } from '../prep.ts';
import { creditPlays, getMapPlaybook, levelOf } from './depth/playbook.ts';
import { bookShare, matchPace, styleCards } from './prepCards.ts';
import type { WeekCard } from './prepCards.ts';
import { quickRounds } from './quickMatch.ts';
import { imaginedRounds } from './review.ts';
import { rngFor } from './shared.ts';
import type { FmCareerState, FmMapResult, FmMatchRecord, FmPrepReceipt } from './types.ts';
import { matchPrep } from './upset.ts';

/** Menos casos que isto não provam nada. */
export const FEW_CASES = 5;
/** Fichas guardadas por jogo, e em quantos jogos: o save não engorda com a temporada. */
const KEPT = 6;
const RECENT = 24;

export type ReceiptVerdict = 'NEVER' | 'FEW' | 'WORKED' | 'FAILED' | 'HELD' | 'HURT';
/** O que dá para dizer da ficha, sem prometer mais do que os casos mostram. Ficha que tira chance não rende: ou pesou, ou o time segurou. */
export const receiptVerdict = ({ when, total, won, pp }: Pick<FmPrepReceipt, 'when' | 'total' | 'won' | 'pp'>): ReceiptVerdict => {
  if (total < FEW_CASES) return total ? 'FEW' : 'NEVER';
  const good = won / total >= roundPar(when);
  return pp < 0 ? (good ? 'HELD' : 'HURT') : good ? 'WORKED' : 'FAILED';
};

const receiptOf = ({ id, source, when, side, pp, label, play, day }: WeekCard, total: number, won: number): FmPrepReceipt =>
  ({ id, source, when, ...(side && { side }), pp, label, ...(play && { play }), ...(day !== undefined && { day }), total, won });

/** O que mais mexeu no jogo primeiro: o valor da ficha vezes os rounds em que ela valeu. */
const byWeight = (a: FmPrepReceipt, b: FmPrepReceipt) => Math.abs(b.pp * b.total) - Math.abs(a.pp * a.total) || Math.abs(b.pp) - Math.abs(a.pp);

/** Junta mapas de uma série ou jogos de uma semana, da ficha que mais pesou à que menos pesou. */
export function mergeReceipts(lists: readonly (readonly FmPrepReceipt[])[]): FmPrepReceipt[] {
  const sum = new Map<string, FmPrepReceipt>();
  for (const r of lists.flat()) {
    const key = `${r.id}|${r.label}`;
    const had = sum.get(key);
    const total = (had?.total ?? 0) + r.total;
    sum.set(key, had ? { ...had, total, won: had.won + r.won, ...(total && { pp: Math.round(((had.pp * had.total + r.pp * r.total) / total) * 10) / 10 + 0 }) } : r);
  }
  return [...sum.values()].sort(byWeight);
}

type Played = { round: number; mine: boolean; userSide: Side };
/** O ritmo não é ficha da partida: ele vale em todos os rounds do lado em que foi escolhido. */
const paceReceipts = (cards: WeekCard[], rounds: Played[]): FmPrepReceipt[] => cards.map((c) => {
  const on = rounds.filter((r) => r.userSide === c.when);
  return receiptOf(c, on.length, on.filter((r) => r.mine).length);
});

/** A conta que a partida 3D devolveu. O ritmo trocado no meio do jogo não é mais o da semana, e fica de fora. */
export function liveReceipts(state: FmCareerState, opponent: RealClub, match: LiveMatchState, rounds: string): FmPrepReceipt[] {
  const kept = styleCards(state, opponent, match.mapId).filter(({ when }) => match.coach?.plans[when as Side].style === matchPace(state, opponent.id, match.mapId, when as Side));
  return [...(match.prep ?? []).map((c: WeekCard) => receiptOf({ ...c, pp: ppNow(match, c) }, c.rounds?.length ?? 0, c.won ?? 0)), ...paceReceipts(kept, quickRounds({ rounds, start: match.start }))].sort(byWeight);
}

/** O momento da ficha aconteceu neste round? null quando o registro do round não conta isso. */
function happened(when: PrepWhen, f: RoundFacts, { round, pistol, point }: { round: number; pistol: boolean; point: boolean }): boolean | null {
  switch (when) {
    case 'ALWAYS': case 'OPENING': case 'STAR': return true;
    case 'TR': case 'CT': return f.side === when;
    case 'PISTOL': return pistol;
    case 'LAST': return opensHalf(round + 1);
    case 'POINT': return point;
    case 'RETAKE': return f.side === 'CT' && f.planted;
    case 'POSTPLANT': return f.side === 'TR' && f.planted;
    case 'SITE_A': case 'SITE_B': return f.side === 'CT' && f.site === when[5];
    case 'HIT_A': case 'HIT_B': return f.side === 'TR' && f.site === when[4];
    case 'TRADES': return f.fallen > 0;
    case 'ANTI_ECO': return !!f.eco && f.eco !== f.side;
    default: return null;
  }
}
/** Momentos que só existem de um lado. */
const ONE_SIDE: Partial<Record<PrepWhen, Side>> = { EXECUTE: 'TR', FAKE: 'TR', SPLIT: 'TR', DEFEND: 'CT' };

/**
 * A conta do jogo do assistente. O que o registro do round não conta sai da frequência do momento, pendendo para os
 * rounds ganhos na medida do que a ficha vale: a mesma vantagem que já entrou na chance da partida. `map.hit`: a aposta do
 * jogo sem controle, já sorteada.
 */
export function delegatedReceipts(state: FmCareerState, opponent: RealClub, mapId: MapId, map: Pick<FmMapResult, 'rounds' | 'start' | 'hit'>, id: string): FmPrepReceipt[] {
  const { hit } = map;
  const quick = quickRounds(map);
  const played = quick.map((r, i) => ({ ...r, point: quick[i - 1]?.mapPoint === true }));
  const log = imaginedRounds(state, mapId, map, id);
  const rng = rngFor(state, `recibo-${id}`);
  const rate = Math.min(0.8, Math.max(0.2, played.filter((r) => r.mine).length / Math.max(1, played.length)));
  const offBook = bookShare(state, opponent.id) < 1;
  const cards = matchPrep(state, opponent, mapId, hit).map((card) => {
    const { when, side, pp, play } = card;
    const only = ONE_SIDE[when];
    const share = averagePp({ pp: 1, when }) * (only ? 2 : 1);
    const on = played.filter((r, i) => {
      if (side && side !== r.userSide) return false;
      // A aposta que não pegou é largada assim que o time percebe. E, no round em que o livro abriu, o combinado não saiu.
      if (when === 'MOVE' && ((hit === false && r.round > TELLS_AFTER) || (offBook && log[i].facts!.play))) return false;
      const known = play ? log[i].facts!.play === play : happened(when, log[i].facts!, r);
      if (known !== null) return known;
      if (only && only !== r.userSide) return false;
      const lean = r.mine ? (rate + pp / 100) / rate : (1 - rate - pp / 100) / (1 - rate);
      return rng() < share * lean;
    });
    return receiptOf(card, on.length, on.filter((r) => r.mine).length);
  });
  return [...cards, ...paceReceipts(styleCards(state, opponent, mapId), played)].sort(byWeight);
}

/** Em quantos jogos o registro ainda conta as jogadas uma a uma. */
const PLAYS_KEPT = 4;
/** O que cada jogada do livro fez na série: o time aprende com ela, a demo fica para os próximos, e o registro guarda o antes e o depois. */
export function creditCalls(state: FmCareerState, maps: readonly FmMapResult[]): FmCareerState {
  const next = maps.reduce((s, m) => creditPlays(s, m.mapId, (m.prep ?? []).flatMap(({ play, total, won }) => (play ? [{ ...m.plays?.find((r) => r.id === play), id: play, total, won }] : []))), state);
  const [record, ...past] = next.matchHistory;
  const level = (s: FmCareerState, mapId: MapId, id: string) => Math.round(levelOf(getMapPlaybook(s, mapId), id));
  const plays = maps.flatMap(({ mapId, plays: rows = [] }) => rows.map((r) => ({ ...r, from: level(state, mapId, r.id), to: level(next, mapId, r.id) })));
  if (!record || !plays.length) return next;
  return { ...next, matchHistory: [{ ...record, plays }, ...past.map((m, i) => (m.plays && i >= PLAYS_KEPT - 1 ? { ...m, plays: undefined } : m))] };
}

/** Guarda no registro do jogo o recibo da série inteira. */
export function fileReceipts(state: FmCareerState, maps: readonly FmMapResult[]): FmCareerState {
  const [record, ...past] = state.matchHistory;
  const prep = mergeReceipts(maps.map((m) => m.prep ?? [])).slice(0, KEPT);
  if (!record || !prep.length) return state;
  const old = ({ upset, ...m }: FmMatchRecord): FmMatchRecord => ({ ...m, prep: undefined, ...(upset && { upset: { chance: upset.chance, without: upset.without } }) });
  return { ...state, matchHistory: [{ ...record, prep }, ...past.map((m, i) => (m.prep && i >= RECENT ? old(m) : m))] };
}

/** As fichas que o resultado lista. A do plano tem um bloco só dela, e as jogadas também, enquanto o registro as conta uma a uma. */
export const listedReceipts = ({ prep, plays, upset }: FmMatchRecord): FmPrepReceipt[] | undefined =>
  (upset?.plan || plays ? prep?.filter((r) => !(upset?.plan && r.source === 'PLAN') && !(plays && r.play)) : prep);

/** O recibo da semana inteira: é o que o domingo presta contas. */
export const weekReceipts = (state: FmCareerState): FmPrepReceipt[] =>
  mergeReceipts(state.matchHistory.filter((m) => m.season === state.season && m.week === state.week).map((m) => m.prep ?? []));
