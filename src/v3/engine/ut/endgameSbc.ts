// DME de fim de jogo: para quem já tem quinteto de elite, troca reserva alta e moedas por um prêmio que se repete toda semana.
import { getActiveSquad } from './club.ts';
import { sealsOf } from './cardLog.ts';
import { averageOverall, utMarketValue } from './cards.ts';
import { recordObjectiveSbc } from './objectives.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { advanceMissions } from './seasonPass.ts';
import { isEvolving } from './store.ts';
import { nextWeekReset, weekOf } from './totw.ts';
import type { UtCard, UtResult, UtState } from './types.ts';

export const ENDGAME_SBC = {
  name: 'Mesa dos Campeões',
  description: 'Duas reservas de elite e uma taxa por um pack do topo da loja.',
  /** Média do quinteto titular que abre o desafio. */
  fromSquad: 87,
  /** Moedas por entrega. */
  fee: 30_000,
  cards: 2,
  minOverall: 86,
  /** Com 3, quem joga muito esgotava a semana e o saldo dele voltava a subir. */
  perWeek: 7,
  reward: { packs: { MAJOR_FOIL: 1 } } as UtReward,
} as const;

/** A contagem mora com a dos outros DMEs. O id leva a semana: sete entregas novas a cada segunda-feira. */
export const endgameSbcId = (now: number) => `fim-de-jogo-${weekOf(now)}`;

/** Reservas que entram: nota alta, fora do quinteto e de trilha, e nunca melhores que o titular da função. */
export function endgameFodder(state: UtState): UtCard[] {
  const five = getActiveSquad(state), starters = new Set(Object.values(state.activeSquad));
  return state.clubCards.filter((c) => {
    const starter = five.find((x) => x.role === c.role);
    return !starters.has(c.id) && c.overall >= ENDGAME_SBC.minOverall && !!starter && c.overall <= starter.overall && !isEvolving(state, c);
  }).sort((a, b) => Number(!a.untradeable) - Number(!b.untradeable) || utMarketValue(a) - utMarketValue(b));
}

/** As mais baratas que servem, sem carta com selo. A presa ao clube vai primeiro: ela não vende. */
export const suggestEndgameCards = (state: UtState): string[] => endgameFodder(state).filter((c) => !sealsOf(c).length).slice(0, ENDGAME_SBC.cards).map((c) => c.id);

export interface EndgameSbcView {
  open: boolean;
  squad: number;
  done: number;
  left: number;
  resetsAt: number;
  fodder: UtCard[];
}

export function getEndgameSbc(state: UtState, now = Date.now()): EndgameSbcView {
  const five = getActiveSquad(state), squad = five.length === 5 ? averageOverall(five) : 0, done = state.completedSbcs[endgameSbcId(now)] ?? 0;
  return { open: squad >= ENDGAME_SBC.fromSquad, squad, done, left: Math.max(0, ENDGAME_SBC.perWeek - done), resetsAt: nextWeekReset(now), fodder: endgameFodder(state) };
}

export function completeEndgameSbc(state: UtState, cardIds: string[], now = Date.now()): UtResult<{ rewardCards: UtCard[] }> {
  const refuse = (message: string) => ({ state, ok: false, message, rewardCards: [] });
  const { fee, cards, fromSquad, minOverall, reward, name } = ENDGAME_SBC, view = getEndgameSbc(state, now), ids = new Set(cardIds);
  if (state.liveMatch) return refuse('Termine a partida antes de enviar cartas.');
  if (!view.open) return refuse(`Este DME abre com o quinteto em ${fromSquad} de overall.`);
  if (!view.left) return refuse('As entregas desta semana acabaram. Segunda-feira tem mais.');
  if (ids.size !== cards || cardIds.length !== cards) return refuse(`Este DME pede ${cards} cartas diferentes.`);
  if (view.fodder.filter((c) => ids.has(c.id)).length !== cards) return refuse(`Só entram reservas de overall ${minOverall} ou mais, que não sejam melhores que o titular da função.`);
  if (state.utCoins < fee) return refuse(`Faltam ${(fee - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  const id = endgameSbcId(now);
  const spent: UtState = {
    ...state, utCoins: state.utCoins - fee, clubCards: state.clubCards.filter((c) => !ids.has(c.id)), completedSbcs: { ...state.completedSbcs, [id]: view.done + 1 },
  };
  const granted = grantReward(spent, reward, `dme-${id}-${view.done}`, now);
  return {
    state: recordObjectiveSbc(advanceMissions(granted.state, { sbcs: 1 }, now), now), ok: true, rewardCards: granted.cards, message: `${name} concluído: ${describeReward(reward)}.`,
  };
}
