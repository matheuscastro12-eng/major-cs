// Plano de evolução: um jogador do elenco trabalha um lado do jogo dele até o fim do prazo. Tudo é sabido antes de
// começar: o que sobe, em quantas semanas e quanto cansa. O acaso fica com o treino do time.
import type { PlayerAttributes } from '../../../types.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { ATTR } from '../../career.ts';
import { addNote, getDiary } from '../diary.ts';
import { fileGrowth } from '../growth.ts';
import { absWeek, changeOverall, getUserClub, staffLevel, updateUserPlayers } from '../shared.ts';
import { growthPull } from '../story/effects.ts';
import type { FmCareerState } from '../types.ts';
import { getPersonalityTraits } from './scouting.ts';
import { getDepth, withDepth } from './state.ts';
import type { GrowPlan, GrowTopic, RolePlan } from './types.ts';

/** O que cada plano trabalha, em ordem de peso. */
export const GROW_TOPICS: Record<GrowTopic, readonly number[]> = {
  MIRA: [ATTR.AIM, ATTR.REFLEXO, ATTR.CONSISTENCIA],
  UTILITARIA: [ATTR.UTILITARIO, ATTR.POSICIONAMENTO, ATTR.COMUNICACAO],
  CLUTCH: [ATTR.CLUTCH, ATTR.POSICIONAMENTO, ATTR.MENTAL],
  LIDERANCA: [ATTR.LIDERANCA, ATTR.COMUNICACAO, ATTR.MENTAL],
};
/** Quanto cada atributo do plano sobe no fim, e o cansaço de cada semana. */
export const GROW_POINTS = 2;
export const GROW_FATIGUE = 5;
/** Cada sessão individual dele na agenda adianta meia semana. */
export const GROW_SESSION = 0.5;
/** Com o assistente neste nível, a comissão dá conta de dois planos. */
export const SECOND_PLAN_LEVEL = 3;

export const growSlots = (state: FmCareerState): number => (staffLevel(state, 'ASSISTENTE_TATICO') >= SECOND_PLAN_LEVEL ? 2 : 1);
export const growPlans = (state: FmCareerState): readonly GrowPlan[] => getDepth(state).growPlans ?? [];
export const growPlanOf = (state: FmCareerState, playerId: string): GrowPlan | undefined => growPlans(state).find((p) => p.playerId === playerId);
/** Os treinos de função em curso (rolePlan.ts). */
export const rolePlans = (state: FmCareerState): readonly RolePlan[] => getDepth(state).rolePlans ?? [];
export const rolePlanOf = (state: FmCareerState, playerId: string): RolePlan | undefined => rolePlans(state).find((p) => p.playerId === playerId);
/** A mesma comissão cuida dos planos de evolução e dos treinos de função. */
export const plansFull = (state: FmCareerState): boolean => growPlans(state).length + rolePlans(state).length >= growSlots(state);

/** Semanas até o fim: garoto aprende rápido, e quem treina bem ganha uma. No teto só os atributos mexem, com prazo fixo. */
export function growWeeks(player: RealPlayer): number {
  if (player.overall >= player.potential) return 6;
  const base = player.age <= 19 ? 4 : player.age <= 22 ? 5 : player.age <= 25 ? 8 : 10;
  return base - (getPersonalityTraits(player.id).workEthic > 62 ? 1 : 0);
}

const finish = (player: RealPlayer, topic: GrowTopic): RealPlayer => {
  const trained = GROW_TOPICS[topic];
  // Subir de overall já dá um ponto em cada atributo do plano.
  const up = player.overall < player.potential ? changeOverall(player, 1, () => 0, trained) : player;
  const more = GROW_POINTS - (up === player ? 0 : 1);
  return { ...up, attributes: up.attributes.map((v, i) => (trained.includes(i) ? Math.min(99, v + more) : v)) as PlayerAttributes };
};
/** Como ele fica no fim do plano. A tela mostra este jogador, e o plano entrega este. */
export const growResult = (player: RealPlayer, topic: GrowTopic): Pick<RealPlayer, 'overall' | 'attributes'> => finish(player, topic);

export type GrowBlocker = 'GONE' | 'BUSY' | 'MAXED' | 'ROLE';
export function growBlocker(state: FmCareerState, playerId: string, topic: GrowTopic): GrowBlocker | null {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  if (!player) return 'GONE';
  if (GROW_TOPICS[topic].every((i) => player.attributes[i] >= 99) && player.overall >= player.potential) return 'MAXED';
  if (rolePlanOf(state, playerId)) return 'ROLE';
  return !growPlanOf(state, playerId) && plansFull(state) ? 'BUSY' : null;
}

/** Começa o plano, ou troca o assunto dele do zero. Sem vaga, devolve o mesmo estado. */
export function startGrowPlan(state: FmCareerState, playerId: string, topic: GrowTopic): FmCareerState {
  if (growBlocker(state, playerId, topic) || growPlanOf(state, playerId)?.topic === topic) return state;
  const player = getUserClub(state).players.find((p) => p.id === playerId)!;
  const plan: GrowPlan = { playerId, topic, weeks: growWeeks(player), done: 0, startedAbsWeek: absWeek(state) };
  return withDepth(state, { growPlans: [...growPlans(state).filter((p) => p.playerId !== playerId), plan] });
}
export const stopGrowPlan = (state: FmCareerState, playerId: string): FmCareerState =>
  (growPlanOf(state, playerId) ? withDepth(state, { growPlans: growPlans(state).filter((p) => p.playerId !== playerId) }) : state);

/** Quanto o plano anda numa semana com tantas sessões individuais dele. */
export const growPace = (state: FmCareerState, playerId: string, sessions: number): number => growthPull(state, playerId) + sessions * GROW_SESSION;

/** Uma semana de trabalho. Quem saiu do clube leva o plano junto. */
export function advanceGrowPlans(state: FmCareerState): FmCareerState {
  const plans = growPlans(state);
  if (!plans.length) return state;
  const { weekTraining } = getDiary(state);
  const blocks = weekTraining?.weekAbs === absWeek(state) ? weekTraining.applied : [];
  let next = state;
  const left: GrowPlan[] = [];
  for (const plan of plans) {
    const player = getUserClub(next).players.find((p) => p.id === plan.playerId);
    if (!player) continue;
    const done = plan.done + growPace(state, plan.playerId, blocks.filter((b) => b.playerId === plan.playerId).length);
    const over = done >= plan.weeks;
    next = updateUserPlayers(next, (p) => (p.id !== plan.playerId ? p
      : { ...(over ? finish(p, plan.topic) : p), fatigue: Math.min(100, p.fatigue + GROW_FATIGUE) }));
    if (over) {
      const { overall } = finish(player, plan.topic);
      next = addNote(next, { code: `PLAN_${plan.topic}`, refId: plan.playerId, delta: overall });
      // A subida do plano também conta no balanço do ano.
      if (overall > player.overall) next = fileGrowth(next, [{ weekAbs: absWeek(state), playerId: plan.playerId, overall, plan: true }]);
    } else left.push({ ...plan, done });
  }
  return withDepth(next, { growPlans: left });
}
