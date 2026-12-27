// No que o plano contra o favorito deu, e por quê. A partida 3D e o jogo do assistente entregam os mesmos fatos, e a tela
// conta os dois com a mesma frase.
import type { LiveMatchState, LivePlan, MatchOdds, PrepCard, PrepWhen, TopicTally, UpsetPath } from '../types.ts';
import { clamp } from './career.ts';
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

/** Com menos rounds do que isto, com ele ou sem ele, não dá para comparar. */
const FEW = 4;
export const comparable = ({ on, off }: Pick<PlanFacts, 'on' | 'off'>): boolean => Math.min(on.total, off.total) >= FEW;
/** Quanto o craque marcado tem de ficar abaixo do normal dele para ter sumido do jogo. Menos que isto, só rendeu um pouco menos. */
const STAR_OUT = 0.2;

/** Aproveitamento em %, do jeito que a tela escreve: quem decide o veredito é o número que a pessoa lê. */
export const rateOf = ({ won, total }: TopicTally): number => Math.round((100 * won) / Math.max(1, total));
/** O normal da hora em que o plano vale, em %, quando ela já é de um dos lados: depois do plant, por exemplo. */
export const usualRate = (when: PrepWhen): number | null => (roundPar(when) === 0.5 ? null : Math.round(roundPar(when) * 100));

/** A noite do craque marcado contra o normal dele. */
export type StarNight = 'OUT' | 'LESS' | 'LOOSE';
export function starNight({ rating, usual }: Pick<NonNullable<PlanFacts['star']>, 'rating' | 'usual'>): StarNight {
  const drop = Math.round((usual - rating) * 100) / 100;
  return drop >= STAR_OUT ? 'OUT' : drop > 0 ? 'LESS' : 'LOOSE';
}

/**
 * WORKED: subiu a chance antes do jogo e, em campo, rendeu mais rounds do que o time fez sem ele. LOWERED: baixou a chance.
 * FAILED: não rendeu mais que o resto do jogo. UNSURE: os números não bastam para dizer. NEVER: a hora dele não chegou.
 */
export type PlanOutcome = 'WORKED' | 'LOWERED' | 'FAILED' | 'UNSURE' | 'NEVER';
export function planOutcome(facts: PlanFacts, odds?: MatchOdds): PlanOutcome {
  const { when, on, off, star } = facts;
  if (!on.total) return 'NEVER';
  if (odds && odds.chance < odds.without) return 'LOWERED';
  const raised = !!odds && odds.chance > odds.without;
  if (star) {
    // Marcado do primeiro ao último round: não existe round sem o plano, e a régua é o normal dele.
    const night = starNight(star);
    return night === 'LOOSE' ? 'FAILED' : night === 'OUT' && raised ? 'WORKED' : 'UNSURE';
  }
  if (!comparable(facts)) return 'UNSURE';
  if (rateOf(on) <= Math.max(rateOf(off), usualRate(when) ?? 0)) return 'FAILED';
  return raised ? 'WORKED' : 'UNSURE';
}

/** O que a tela afirma. DECIDED e SHORT: funcionou, com vitória ou sem. DESPITE e FAILED: não funcionou, idem. STAR_: a noite do craque. */
export type PlanVerdict = 'DECIDED' | 'SHORT' | 'DESPITE' | 'FAILED' | 'LOWERED' | 'UNSURE' | 'NEVER' | `STAR_${StarNight}`;
export function planVerdict(facts: PlanFacts, won: boolean, odds?: MatchOdds): PlanVerdict {
  const outcome = planOutcome(facts, odds);
  if (outcome !== 'LOWERED' && facts.star) return `STAR_${starNight(facts.star)}`;
  if (outcome === 'WORKED') return won ? 'DECIDED' : 'SHORT';
  return outcome === 'FAILED' && won ? 'DESPITE' : outcome;
}

// ─── A zebra ─────────────────────────────────────────────────────────────────

/** Desta chance para baixo a vitória é zebra. O mesmo corte do portal e do bolão. */
const ZEBRA = 35;
/** Daqui para baixo ela já não fica maior. */
const LONGEST = 12;
/** O que a maior zebra rende além de uma vitória: moral dos titulares, confiança da diretoria, torcida e vontade de quem o mercado quer. */
const SPOILS = { morale: 5, board: 6, fans: 6, will: 10 };
export type ZebraSpoils = typeof SPOILS;

/** O tamanho da zebra, 0..1, pela chance que havia sem o plano: ele ajuda a ganhar, e não muda quem era o favorito. 0 quando não é zebra. */
export const zebraSize = (odds: MatchOdds | undefined, won: boolean): number =>
  (!odds || !won || odds.without > ZEBRA ? 0 : 0.3 + 0.7 * clamp((ZEBRA - odds.without) / (ZEBRA - LONGEST), 0, 1));
export function zebraSpoils(odds: MatchOdds | undefined, won: boolean): ZebraSpoils {
  const size = zebraSize(odds, won);
  return { morale: Math.round(SPOILS.morale * size), board: Math.round(SPOILS.board * size), fans: Math.round(SPOILS.fans * size), will: Math.round(SPOILS.will * size) };
}
