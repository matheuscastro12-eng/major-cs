// O registro da partida assistida: o que a pessoa decidiu, carimbado com o passo da engine em que decidiu. A partida é uma conta
// sobre (estado inicial, decisões, passos): com o registro o servidor chega sozinho ao mesmo placar (matchReplay.ts).
// Ele mora dentro do estado: o rolo e a simulação corrida jogam futuros fora, e as decisões deles vão junto.
import type { BuyType, CoachChoice, GuideDuty, LiveMatchState, LiveQuickCall } from '../types.ts';
import type { CoachOrder } from './coach.ts';

/**
 * Versão da simulação. Navegador e servidor só combinam o placar rodando a mesma: suba um quando `proof.test.ts` avisar que a
 * partida de referência mudou. Sessão aberta na versão antiga não paga nem gasta o adversário.
 */
export const ENGINE_REV = 2;

export type MatchMove =
  | ['call', LiveQuickCall, 'A' | 'B' | null]
  | ['plan', string]
  | ['order', CoachOrder]
  | ['bench', CoachChoice, 'TECNICO' | 'ASSISTENTE']
  | ['guide', string, GuideDuty]
  /** Mini-game do clutch: o gesto (MinigamePlay). A nota e o que ela vale em campo quem calcula é a engine. */
  | ['game', 'touch' | 'mouse', number, number[]]
  /** Deixou o clutch com o time. */
  | ['skip']
  /** O mundo 3D do mapa chegou, ou faltou, e a simulação trocou de modo. */
  | ['stage', 0 | 1]
  /** A partida voltou do save: o JSON não guarda tudo, e o round segue do que ele guarda. */
  | ['load'];

/** Passos da engine já andados e as decisões, cada uma com o passo em que entrou. */
export interface MatchProof { token: string; steps: number; stage?: 0 | 1; moves: [number, ...MatchMove][] }

/** `next` é `before` depois da decisão. Sem registro na partida, ou sem mudança nenhuma, devolve o que recebeu. */
export function noted(before: LiveMatchState, next: LiveMatchState, ...move: MatchMove): LiveMatchState {
  if (!before.proof || next === before) return next;
  const proof = next.proof ?? before.proof;
  return { ...next, proof: { ...proof, moves: [...proof.moves, [proof.steps, ...move]] } };
}

/** A partida como ela volta do save. Quem monta a tela chama uma vez; recarregar de novo no mesmo passo não muda nada. */
export function reopened(m: LiveMatchState): LiveMatchState {
  const { proof } = m;
  if (!proof?.steps || m.finished) return m;
  const last = proof.moves.at(-1);
  if (last?.[0] === proof.steps && last[1] === 'load') return m;
  return noted(m, JSON.parse(JSON.stringify(m)) as LiveMatchState, 'load');
}

const BUYS: readonly (BuyType | null)[] = [null, 'FULL', 'FORCE', 'HALF', 'ECO'];
export const isBuy = (buy: unknown): buy is BuyType | null => BUYS.includes(buy as BuyType | null);
