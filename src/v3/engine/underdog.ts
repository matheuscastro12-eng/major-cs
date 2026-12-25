// O plano contra o favorito em campo: o que o time combina para cada round. Aqui só a regra; quem monta o round e fala é
// liveMatch.ts.
import type { LiveMatchState, PlanMove, Side } from '../types.ts';
import { HABIT_ROUNDS, habitRoll, hitSite, stackSite } from './habits.ts';
import { isLive, MOVE_ROUNDS } from './prep.ts';
import { demoAttackShare } from './tactics/demoPlaybooks.ts';
import type { TrShape } from './tactics/demoPlaybooks.ts';

type MoveKind = PlanMove['kind'];

/** No jogo sem controle, a cada round um ritmo: a jogada e até onde vai o sorteio dela. */
const CHAOS: Record<Side, readonly (readonly [MoveKind, number])[]> = { TR: [['RUSH', 0.5], ['SLOW', MOVE_ROUNDS]], CT: [['STACK', 0.45], ['PUSH', MOVE_ROUNDS]] };
/** A jogada da casa sai quase sempre pelo lado em que o time mais ensaiou. */
const HOME_FIRST = 0.7;

/** O que cada combinado faz com o relógio: quantos segundos antes o TR executa, e quanto cada um demora a abrir ângulo. */
export const MOVE_TEMPO: Record<MoveKind, { execute: number; brave: number }> = {
  RUSH: { execute: 26, brave: 0.5 }, SLOW: { execute: -22, brave: 1.6 }, SET: { execute: 0, brave: 1 }, STACK: { execute: 0, brave: 1.2 },
  PUSH: { execute: 0, brave: 0.35 }, HIDDEN: { execute: 14, brave: 1.3 },
};
/** E com a forma do ataque. */
export const MOVE_SHAPE: Partial<Record<MoveKind, TrShape>> = { RUSH: 'grouped', SLOW: 'late', SET: 'split', HIDDEN: 'grouped' };

const either = (first: boolean): 'A' | 'B' => (first ? 'A' : 'B');
/** O bomb por onde o rival mais entra neste mapa. */
const theirSite = (m: LiveMatchState) => either((m.rivalLean?.attackA ?? demoAttackShare(m.mapId)) >= 0.5);

/** O combinado do round que abre agora. null quando ele é jogado como sempre. */
export function planMove(m: LiveMatchState): PlanMove | null {
  const { plan, userSide } = m;
  const card = m.prep?.find((c) => c.source === 'PLAN');
  if (!plan || !card || plan.dropped !== undefined) return null;
  const attack = userSide === 'TR';
  const [roll, side] = [habitRoll(m, 'plano'), habitRoll(m, 'lado')];
  if (plan.path === 'HIDDEN') return isLive(m, card) ? { kind: 'HIDDEN', site: attack ? either(side < 0.5) : theirSite(m) } : null;
  if (card.when === 'MOVE') {
    if (roll >= MOVE_ROUNDS) return null;
    if (plan.path === 'CHAOS') {
      const [kind] = CHAOS[userSide].find(([, upTo]) => roll < upTo)!;
      return { kind, ...(kind !== 'PUSH' && { site: either(side < 0.5) }) };
    }
    return attack ? { kind: 'SET', site: either(side < HOME_FIRST === demoAttackShare(m.mapId) >= 0.5) } : { kind: 'STACK', site: theirSite(m) };
  }
  // A resposta a um costume deles entra em campo do jeito dela; aqui só o bomb que ela escolhe.
  const site = attack ? (roll < HABIT_ROUNDS ? hitSite(m) : null) : stackSite(m);
  return site && plan.path === 'VICE' ? { kind: attack ? 'SET' : 'STACK', site } : null;
}
