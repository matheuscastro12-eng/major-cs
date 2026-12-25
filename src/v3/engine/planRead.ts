// No que o plano contra o favorito deu, e por quê. A partida 3D e o jogo do assistente entregam os mesmos fatos, e a tela
// conta os dois com a mesma frase.
import type { LiveMatchState, LivePlan, PrepCard, TopicTally, UpsetPath } from '../types.ts';
import { roundPar } from './matchCauses.ts';

type Marked = { id: string; nick: string; rating: number };
/** O que o plano fez em campo, num mapa ou na série inteira. */
export interface PlanFacts extends Pick<PrepCard, 'label' | 'when'>, Pick<LivePlan, 'rehearsed'> {
  path: UpsetPath;
  /** Rounds com ele em campo, e os outros. */
  on: TopicTally;
  off: TopicTally;
  /** CHAOS: em quantos mapas a aposta pegou. */
  bets?: TopicTally;
  /** STAR: o que o craque marcado fez, e o que ele costuma fazer. */
  star?: Marked & { usual: number };
}
/** Um mapa em que o plano valia: a ficha dele no fim, o mapa inteiro, a aposta e o craque marcado. */
export interface PlanMap {
  card: Pick<PrepCard, 'label' | 'when'> & TopicTally;
  rounds: TopicTally;
  hit?: boolean;
  star?: Marked;
}

const sum = (list: readonly TopicTally[]): TopicTally => list.reduce((a, b) => ({ won: a.won + b.won, total: a.total + b.total }), { won: 0, total: 0 });

/** Junta os mapas em que o plano valia. null quando ele não valia em nenhum. */
export function planFacts({ path, usual, rehearsed }: LivePlan, maps: readonly PlanMap[]): PlanFacts | null {
  if (!maps.length) return null;
  const { label, when } = maps[maps.length - 1].card;
  const on = sum(maps.map((m) => m.card));
  const all = sum(maps.map((m) => m.rounds));
  const bets = maps.filter((m) => m.hit !== undefined);
  const stars = maps.flatMap((m) => m.star ?? []);
  return {
    path, label, when, on, off: { won: all.won - on.won, total: all.total - on.total }, ...(rehearsed && { rehearsed }),
    ...(bets.length && { bets: { won: bets.filter((m) => m.hit).length, total: bets.length } }),
    ...(stars.length && usual !== undefined && { star: { ...stars[0], rating: Math.round((stars.reduce((r, s) => r + s.rating, 0) / stars.length) * 100) / 100, usual } }),
  };
}

/** A partida 3D contada pelo plano. `lines`: os números de cada um no fim do mapa. */
export function livePlanFacts(m: LiveMatchState, lines: readonly Marked[]): PlanFacts | null {
  const card = m.prep?.find((c) => c.source === 'PLAN');
  if (!m.plan || !card) return null;
  const star = lines.find((l) => l.id === m.plan!.starId);
  return planFacts(m.plan, [{
    card: { label: card.label, when: card.when, won: card.won ?? 0, total: card.rounds?.length ?? 0 },
    rounds: { won: m.roundLog.filter((r) => r.winner === 'USER').length, total: m.roundLog.length },
    hit: m.plan.hit, ...(star && { star: { id: star.id, nick: star.nick, rating: star.rating } }),
  }]);
}

/** Quanto abaixo do normal dele o craque marcado tem de ficar. */
const STAR_DROP = 0.05;
/** Contra um favorito, ganhar menos que isto não é plano funcionando, nem que o resto do jogo tenha ido pior. */
const LEAST = 0.4;
const share = ({ won, total }: TopicTally): number => won / Math.max(1, total);

/** NEVER: a hora dele não chegou. */
export type PlanOutcome = 'WORKED' | 'FAILED' | 'NEVER';
export function planOutcome({ path, when, on, off, bets, star }: PlanFacts): PlanOutcome {
  if (path === 'CHAOS' && bets) return bets.won * 2 >= bets.total ? 'WORKED' : 'FAILED';
  if (path === 'STAR' && star) return star.rating <= star.usual - STAR_DROP ? 'WORKED' : 'FAILED';
  if (!on.total) return 'NEVER';
  return share(on) >= roundPar(when) || (when === 'MOVE' && share(on) >= LEAST && share(on) > share(off)) ? 'WORKED' : 'FAILED';
}

/** DECIDED: ganhou, e o plano funcionou. DESPITE: ganhou sem ele. SHORT: funcionou e não bastou. FAILED: não funcionou. */
export type PlanVerdict = 'DECIDED' | 'DESPITE' | 'SHORT' | 'FAILED' | 'NEVER';
export function planVerdict(facts: PlanFacts, won: boolean): PlanVerdict {
  const outcome = planOutcome(facts);
  return outcome === 'NEVER' ? outcome : outcome === 'WORKED' ? (won ? 'DECIDED' : 'SHORT') : won ? 'DESPITE' : 'FAILED';
}
