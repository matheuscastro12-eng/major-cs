// O que um time já viu do outro no mapa: a jogada que se repete rende menos, e no bomb que se repete o outro lado já espera.
// A partida, os rounds de quem não assistiu e a ficha da semana perguntam aqui.
import { findPlay } from '../data/plays.ts';
import type { Play } from '../data/plays.ts';
import type { BoardPlay, RoundFacts, RoundResult, Side } from '../types.ts';
import { HALFTIME_AFTER_ROUND } from './overtime.ts';
import { sameIdea } from './playDesign.ts';
import * as exact from './exact.ts';

type Bomb = 'A' | 'B';
const BOMBS = ['A', 'B'] as const;
/** Os rounds já jogados do mapa, e as jogadas que o técnico desenhou para ele. */
export interface Rounds { roundLog: readonly Pick<RoundResult, 'facts'>[]; board?: { own?: readonly Play[] } }

/** Foi esta que saiu naquele round? A cópia com um retoque conta como a mesma: quem está do outro lado não vê diferença. */
const isSame = ({ board }: Rounds, a: string | undefined, b: string): boolean =>
  !!a && (a === b || (!!board?.own?.length && sameIdea(findPlay(a, board.own), findPlay(b, board.own))));

/** Quantas vezes a jogada já saiu neste mapa. */
export const timesCalled = (m: Rounds, id: string): number => m.roundLog.filter((r) => isSame(m, r.facts?.play, id)).length;

/** Até onde a memória de um time vai: repetição além disto não pesa mais. */
const MEMORY = 3;
/** Quanto de uma jogada eles esquecem em cada round em que ela não sai. */
const FORGET = 0.5;
/** Quanto a jogada vem se repetindo: soma um no round em que ela sai, e eles vão esquecendo nos outros. */
export const seenLately = (m: Rounds, id: string): number =>
  m.roundLog.reduce((n, r) => (isSame(m, r.facts?.play, id) ? Math.min(MEMORY, n + 1) : Math.max(0, n - FORGET)), 0);

/** Entradas seguidas no mesmo bomb até o outro time esperar a próxima lá. Cada round sem ela desfaz uma. */
const EXPECTED = 2;
/** O bomb que se repete round a round, e em que o outro lado já espera. */
function repeated({ roundLog }: Rounds, where: (facts: RoundFacts) => Bomb | null): Bomb | null {
  const run = { A: 0, B: 0 };
  for (const { facts } of roundLog) {
    const site = facts ? where(facts) : null;
    for (const at of BOMBS) run[at] = at === site ? Math.min(MEMORY, run[at] + 1) : Math.max(0, run[at] - 1);
  }
  return BOMBS.find((at) => run[at] >= EXPECTED) ?? null;
}
/** O bomb que a jogada entrega a quem a vê de novo: o da entrada, de TR, e o do reforço, de CT. As outras não têm endereço. */
export const addressOf = (play: Play | undefined): Bomb | null =>
  (play && (play.side === 'TR' ? play.kind !== 'DEFAULT' : play.kind === 'STACK') ? play.site : null);
/** O bomb em que eles já nos esperam. De TR vale onde o time entrou de verdade, que o banco pode ter trocado no meio do round. */
export const awaitedAt = (m: Rounds, side: Side): Bomb | null => repeated(m, ({ play: id, site }) => {
  const play = findPlay(id, m.board?.own), address = addressOf(play);
  return address && play!.side === side ? (side === 'TR' ? site : address) : null;
});
/** O bomb em que o nosso CT já espera o ataque deles, pela mesma régua. */
export const awaitingAt = (m: Rounds): Bomb | null => repeated(m, ({ side, site }) => (side === 'CT' ? site : null));

/** Cada vez que uma jogada sai, a chance de ela sair de novo cai para esta parte: o IGL varia, para o rival não decorar. */
export const AGAIN = 0.75;
/** O quanto ele ainda chama a do bomb em que eles já esperam, e quanto mais chama o reforço do bomb que eles vêm repetindo. */
const SHY = 0.3;
const ANSWER = 2.5;
/** Quanto o IGL pende para esta jogada agora, com o que já aconteceu no mapa. */
export function callOdds(m: Rounds, { id, weight = 1 }: Pick<BoardPlay, 'id' | 'weight'>): number {
  const play = findPlay(id, m.board?.own)!;
  const address = addressOf(play);
  const theirs = play.side === 'CT' && address ? awaitingAt(m) : null;
  return weight * exact.pow(AGAIN, timesCalled(m, id)) * (address && awaitedAt(m, play.side) === address ? SHY : 1) * (theirs ? (theirs === address ? ANSWER : 1 / ANSWER) : 1);
}

/** O que a repetição da mesma jogada vale, em pontos no round: a nova surpreende, e cada vez que eles a viram há pouco vale um a menos. */
export const repeatPp = (seen: number): number => 0.4 - seen;
/** A jogada neste round, sabendo o que eles já viram. Onde eles já esperam o ganho dela acaba: ele vinha de ninguém saber para onde o time ia. */
export function playedPp(pp: number, seen: number, awaited: boolean): number {
  const now = pp + repeatPp(seen);
  return Math.round((awaited ? Math.min(0, now) : now) * 10) / 10;
}
/** Pontos que a defesa a mais e a rotação adiantada tiram em campo de quem vai aonde é esperado. Já estão no round: servem para a tela e para a conta de quem não assiste. */
export const AWAITED_PP: Record<Side, number> = { TR: 2, CT: 2 };

/** A média, por chamada, do que `cost` diz para cada tamanho da memória deles. `goes`: a chance de ela sair num round, com a memória em k. */
function remembered(size: number, up: number, goes: (k: number) => number, cost: (k: number) => number): number {
  const chance = new Float64Array(size + 1), price = new Float64Array(size + 1);
  for (let k = 0; k <= size; k++) [chance[k], price[k]] = [goes(k), cost(k)];
  let odds = new Float64Array(size + 1), next = new Float64Array(size + 1);
  odds[0] = 1;
  let calls = 0, sum = 0;
  for (let round = 0; round < HALFTIME_AFTER_ROUND; round++) {
    next.fill(0);
    for (let k = 0; k <= size; k++) {
      const out = odds[k] * chance[k];
      calls += out;
      sum += out * price[k];
      next[Math.min(size, k + up)] += out;
      next[Math.max(0, k - 1)] += odds[k] - out;
    }
    [odds, next] = [next, odds];
  }
  return calls ? sum / calls : 0;
}
/** O que a repetição soma ou tira na média das vezes em que a jogada sai: `times` neste lado do mapa, e o bomb dela em `part` das `calls` chamadas. */
export function averageRepeat({ side }: Pick<Play, 'side'>, pp: number, times: number, part: number, calls: number): number {
  const seen = remembered(MEMORY / FORGET, 1 / FORGET, () => Math.min(1, times / HALFTIME_AFTER_ROUND), (k) => k * FORGET);
  const goes = (k: number) => { const w = part * (k < EXPECTED ? 1 : SHY); return w && (Math.min(1, calls / HALFTIME_AFTER_ROUND) * w) / (w + 1 - part); };
  const awaited = remembered(MEMORY, 1, goes, (k) => Number(k >= EXPECTED));
  return repeatPp(seen) - awaited * (Math.max(0, pp + repeatPp(seen)) + AWAITED_PP[side]);
}
