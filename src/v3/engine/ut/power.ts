// Quanto um quinteto vale em campo, e o que uma carta muda nele. Fica fora de utEngine.ts para a loja saber quem entra no time.
import { computeCsChemistry } from './chemistry.ts';
import type { ChemistryContext } from './chemistry.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { evenPoints } from './coaching.ts';
import { fireBoostOf } from './totw.ts';
import type { UtCard, UtState } from './types.ts';

/** Pontos de chance num jogo parelho: abaixo disto a mudança no quinteto não se sente na partida. */
export const TEAM_WORTH = 2;

/** Força do quinteto em jogo: overall, química de CS e, com a semana informada, as cartas Em Chamas. */
export function squadPower(squad: UtCard[], context: ChemistryContext & { week?: string } = {}): number {
  const { boost } = computeCsChemistry(squad, context);
  return Math.round((squad.reduce((s, c) => s + c.overall + boost + fireBoostOf(c, context.week), 0) / Math.max(1, squad.length)) * 10) / 10;
}

/** Força em jogo do quinteto de hoje: overall, entrosamento e cartas em chamas. */
export const clubPower = (state: UtState): number => squadPower(getActiveSquad(state), chemistryContext(state));

/**
 * O que uma carta põe num jogo parelho, em pontos de chance, se entrar na função dela: a reserva no lugar do titular, ou a
 * versão evoluída de quem já joga (`out` null). null com o quinteto incompleto ou o jogador em outra vaga.
 */
export function cardPoints(state: UtState, card: UtCard): { out: UtCard | null; points: number } | null {
  const five = getActiveSquad(state);
  const out = five.find((c) => c.id === state.activeSquad[card.role]);
  const next = five.map((c) => (c === out ? card : c));
  if (!out || five.length < 5 || next.some((c) => c !== card && c.playerId === card.playerId)) return null;
  const context = chemistryContext(state);
  return { out: out.id === card.id ? null : out, points: evenPoints(squadPower(next, context) - squadPower(five, context)) };
}
