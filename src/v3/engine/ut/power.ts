// O que o quinteto de hoje vale em campo, e o que uma carta muda nele. Fica fora de utEngine.ts para a loja saber quem entra no time.
import type { LogNews } from './cardLog.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { evenPoints, squadPower } from './coaching.ts';
import { weekOf } from './totw.ts';
import type { UtCard, UtState } from './types.ts';

/** Pontos de chance num jogo parelho: abaixo disto a mudança no quinteto não se sente na partida. */
export const TEAM_WORTH = 2;

/** O que pesa na partida de hoje além das cartas: o técnico, as partidas juntos e quem está Em Chamas nesta semana. */
export const powerContext = (state: UtState, now: number) => ({ ...chemistryContext(state), week: weekOf(now) });

/** Quanto o quinteto de hoje vale em campo. */
export const clubPower = (state: UtState, now = Date.now()): number => squadPower(getActiveSquad(state), powerContext(state, now));

/**
 * O que uma carta põe num jogo parelho, em pontos de chance, se entrar na função dela: a reserva no lugar do titular, ou a
 * versão evoluída de quem já joga (`out` null). null com o quinteto incompleto ou o jogador em outra vaga.
 */
export function cardPoints(state: UtState, card: UtCard, now = Date.now()): { out: UtCard | null; points: number } | null {
  const five = getActiveSquad(state);
  const out = five.find((c) => c.id === state.activeSquad[card.role]);
  const next = five.map((c) => (c === out ? card : c));
  if (!out || five.length < 5 || next.some((c) => c !== card && c.playerId === card.playerId)) return null;
  const context = powerContext(state, now);
  return { out: out.id === card.id ? null : out, points: evenPoints(squadPower(next, context) - squadPower(five, context)) };
}

/** O que o selo que acabou de sair põe num jogo parelho: o quinteto de hoje com ele e sem ele. */
export function sealPoints(state: UtState, { seal, cards }: LogNews['seals'][number], now = Date.now()): number {
  const five = getActiveSquad(state);
  const without = five.map((c) => (c.log && cards.some((x) => x.id === c.id) ? { ...c, log: { ...c.log, [seal.counts]: 0 } } : c));
  const context = powerContext(state, now);
  return evenPoints(squadPower(five, context) - squadPower(without, context));
}
