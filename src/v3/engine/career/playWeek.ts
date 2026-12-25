// A semana que ensaia o livro: em que dia a jogada escolhida cabe, o que cada dia faz com ela, e como o assistente deixaria tudo.
// O dia que o plano contra o favorito reservou é dele: nenhuma escolha daqui passa por cima.
import { playById } from '../../data/plays.ts';
import type { MapId, Side } from '../../types.ts';
import { getMapPlaybook, isUsualBook, learnPlay, levelOf, resetBook, weakestPlay } from './depth/playbook.ts';
import { blockOf, canRunSchedule, fillWeek, focusOf, getWeeklySchedule, PLAY_LESSON, runScheduleDay, SAME_AGAIN, setTrainingBlock } from './depth/staff.ts';
import type { TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import { freeDays, trainedDays } from './diary.ts';
import { LEVEL_PP } from './playCards.ts';
import { resolveFmSidePlan, setFmSidePlan } from './tactics.ts';
import type { FmCareerState, FmTrainingFocus, FmWorkday } from './types.ts';
import { bookPlan, closeUpsetPlan, dropUpsetPath, plannedDays, programOf, upsetPlanFor } from './upset.ts';
import { planWeek } from './upsetView.ts';

const WORKDAYS: FmWorkday[] = [0, 1, 2, 3, 4];
const SIDES: Side[] = ['TR', 'CT'];

// ─── Dias ────────────────────────────────────────────────────────────────────

/** A semana de treino já fechou: o que se marca agora vale para a próxima. */
export const isWeekClosed = (state: FmCareerState): boolean => !canRunSchedule(state) || !freeDays(state).length;
/** Dias que ainda dá para marcar. Com a semana fechada, os da próxima: a agenda se repete. */
export const openDays = (state: FmCareerState): FmWorkday[] => (isWeekClosed(state) ? WORKDAYS : (freeDays(state) as FmWorkday[]));

/** Dias por fazer que ensaiam esta jogada. */
export const playDays = (state: FmCareerState, playId: string): FmWorkday[] =>
  openDays(state).filter((d) => getWeeklySchedule(state).blocks[d].playId === playId);

/** Dias em que o time já vai ensaiar esta jogada: os marcados e os que o assistente deu a ela por ser a mais crua. */
const lessonDays = (state: FmCareerState, playId: string): FmWorkday[] => playLessons(state).filter((l) => l.playId === playId).map((l) => l.day);

/**
 * O próximo dia livre para ensaiar uma jogada: primeiro o que o assistente ia escolher, depois o treino que ninguém marcou de
 * propósito. Folga, sessão individual, rival de scrim, outra jogada, o trabalho da semana, o dia do plano contra o favorito e
 * o que já ensina esta jogada ficam. null = semana cheia.
 */
export function dayFor(state: FmCareerState, playId: string): FmWorkday | null {
  const { blocks } = getWeeklySchedule(state);
  // O utilitário que o plano pediu neste mapa ensaia a jogada também: os dois ganham.
  const planned = plannedDays(state).filter(({ day, kind }) => kind !== 'UTILITARIO' || (blocks[day].mapId ?? state.selectedMapId) !== playById(playId)?.mapId);
  const kept = [...(state.workPlan?.schedule?.days ?? []), ...lessonDays(state, playId), ...planned.map(({ day }) => day)];
  const free = openDays(state).filter((d) => !kept.includes(d) && blocks[d].kind !== 'DESCANSO' && !blocks[d].playId && !blocks[d].playerId && !blocks[d].opponentId);
  return free.find((d) => blocks[d].kind === 'UTILITARIO') ?? free[0] ?? null;
}

/**
 * Marca o ensaio da jogada num dia. Sem dia livre devolve o mesmo estado. O dia que o assistente já dava a ela fica marcado
 * junto: com um ensaio antes, a mais crua do livro passaria a ser outra, e o dia a mais não somaria nada.
 */
export function bookPlay(state: FmCareerState, playId: string, day: FmWorkday | null = dayFor(state, playId)): FmCareerState {
  const play = playById(playId);
  if (!play || day === null) return state;
  const { blocks } = getWeeklySchedule(state);
  const held = lessonDays(state, playId).reduce((s, d) => setTrainingBlock(s, d, { ...blocks[d], mapId: play.mapId, playId }), state);
  return setTrainingBlock(held, day, { kind: 'UTILITARIO', mapId: play.mapId, playId });
}

/** O que o plano contra o favorito ainda pede e a agenda desta semana não tem. */
function planLacks(state: FmCareerState): TrainingBlockKind[] {
  const plan = isWeekClosed(state) ? null : planWeek(state);
  const left = plan ? programOf(state, plan.opponent, plan.path) : [];
  for (const { kind } of plan?.days ?? []) left.splice(left.indexOf(kind), 1);
  return left;
}

/** Tira a jogada da semana: os dias dela voltam ao treino que o plano contra o favorito pede, ou ao que o assistente daria. */
export function unbookPlay(state: FmCareerState, playId: string): FmCareerState {
  const { blocks } = getWeeklySchedule(state);
  // A semana pronta que está por baixo se lê nos dias sem jogada marcada.
  const booked = WORKDAYS.filter((d) => blocks[d].playId);
  const usual = getWeeklySchedule(fillWeek(state, trainingFocus(state, booked) ?? 'MAPA', state.selectedMapId)).blocks;
  const asked = [...(state.upsetPlan?.swaps ?? []), ...plannedDays(state)];
  const own = (d: FmWorkday) => asked.find(({ day }) => day === d)?.kind;
  const days = playDays(state, playId);
  const where = planWeek(state)?.mapId ?? state.selectedMapId;
  // Primeiro os dias que o plano tinha escolhido. Nos outros entra o que ainda falta dele.
  return [...days.filter(own), ...days.filter((d) => !own(d))].reduce((s, d) => {
    const kind = own(d) ?? planLacks(s)[0];
    return setTrainingBlock(s, d, kind ? blockOf(kind, where) : usual[d]);
  }, state);
}

// ─── Semanas prontas ─────────────────────────────────────────────────────────

/**
 * Preenche a agenda com o foco pedido, e ela se repete toda semana até mudar. O plano contra o favorito entra de novo por cima
 * dela com o que falta ensaiar, e devolve a semana pronta inteira quando acabar.
 */
export function setTrainingFocus(state: FmCareerState, focus: FmTrainingFocus, mapId: MapId = state.selectedMapId): FmCareerState {
  const next = fillWeek(dropUpsetPath(state), focus, mapId);
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  const plan = opponent && upsetPlanFor(state, opponent.id);
  return plan ? bookPlan(next, opponent, { ...plan, swaps: plan.swaps.filter(({ day }) => trainedDays(state) & (1 << day)) }) : next;
}

/** O foco que a agenda segue, ou null quando ela foi montada dia a dia. O treino que o plano contra o favorito trocou conta como era. */
export const trainingFocus = (state: FmCareerState, aside: readonly number[] = []): FmTrainingFocus | null => focusOf(closeUpsetPlan(state), aside);

/** Um dia que ensaia uma jogada só: qual, e o domínio dela antes e depois. */
export interface PlayLesson { day: FmWorkday; playId: string; from: number; to: number }

/** O que os dias que faltam ensinam, um depois do outro. Dia sem jogada marcada ensaia a mais crua do livro. */
export function playLessons(state: FmCareerState): PlayLesson[] {
  const closed = isWeekClosed(state);
  const { blocks } = getWeeklySchedule(state);
  let at = state;
  return openDays(state).flatMap((day): PlayLesson[] => {
    const block = blocks[day];
    const mapId = playById(block.playId)?.mapId ?? block.mapId ?? state.selectedMapId;
    const playId = block.playId ?? weakestPlay(at, mapId);
    const from = levelOf(getMapPlaybook(at, mapId), playId);
    const again = blocks.slice(0, day + 1).filter((b) => b.kind === block.kind).length >= SAME_AGAIN.from;
    if (!closed) at = runScheduleDay(at, day);
    else if (block.kind === 'UTILITARIO') at = learnPlay(at, playId, PLAY_LESSON * (again ? SAME_AGAIN.learn : 1) * (block.playerId ? 0.5 : 1));
    return block.kind === 'UTILITARIO' ? [{ day, playId, from: Math.round(from), to: Math.round(levelOf(getMapPlaybook(at, mapId), playId)) }] : [];
  });
}

/** O que subir o domínio de um ponto a outro muda no round em que a jogada sai. */
export const levelGain = (from: number, to: number): number => (to - from) * LEVEL_PP;

// ─── Assistente ──────────────────────────────────────────────────────────────

const sameBlock = (a: TrainingBlock, b: TrainingBlock) => a.kind === b.kind && a.mapId === b.mapId && a.playId === b.playId && a.opponentId === b.opponentId;

/** O mapa e a semana como o assistente deixaria: as jogadas da casa, os homens, o ritmo e o treino para o próximo jogo. */
export const withAssistant = (state: FmCareerState, mapId: MapId): FmCareerState =>
  setTrainingFocus(SIDES.reduce((s, side) => setFmSidePlan(s, mapId, side, { pace: 'PADRAO' }), resetBook(state, mapId)), 'MAPA', state.selectedMapId);

/** Já está como o assistente deixaria? */
export function isWithAssistant(state: FmCareerState, mapId: MapId): boolean {
  if (!isUsualBook(state, mapId) || SIDES.some((side) => resolveFmSidePlan(state, mapId, side).pace !== 'PADRAO')) return false;
  const [now, then] = [getWeeklySchedule(state).blocks, getWeeklySchedule(setTrainingFocus(state, 'MAPA', state.selectedMapId)).blocks];
  return now.every((b, i) => sameBlock(b, then[i]));
}
