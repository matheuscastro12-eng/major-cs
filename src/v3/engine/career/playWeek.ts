// A semana que ensaia o livro: em que dia a jogada escolhida cabe, o que cada dia faz com ela, e como o assistente deixaria tudo.
import { playById } from '../../data/plays.ts';
import type { MapId, Side } from '../../types.ts';
import { getMapPlaybook, isUsualBook, learnPlay, levelOf, resetBook, weakestPlay } from './depth/playbook.ts';
import { canRunSchedule, getWeeklySchedule, PLAY_LESSON, runScheduleDay, SAME_AGAIN, setTrainingBlock, setTrainingFocus, trainingFocus } from './depth/staff.ts';
import type { TrainingBlock } from './depth/types.ts';
import { freeDays } from './diary.ts';
import { LEVEL_PP } from './playCards.ts';
import { resolveFmSidePlan, setFmSidePlan } from './tactics.ts';
import type { FmCareerState, FmWorkday } from './types.ts';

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
 * propósito. Folga, sessão individual, rival de scrim, outra jogada, o trabalho da semana e o dia que já ensina esta jogada
 * ficam. null = semana cheia.
 */
export function dayFor(state: FmCareerState, playId: string): FmWorkday | null {
  const { blocks } = getWeeklySchedule(state);
  const kept = [...(state.workPlan?.schedule?.days ?? []), ...lessonDays(state, playId)];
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

/** Tira a jogada da semana: os dias dela voltam ao treino que o assistente daria. */
export function unbookPlay(state: FmCareerState, playId: string): FmCareerState {
  // A semana pronta que está por baixo se lê nos dias sem jogada marcada.
  const booked = WORKDAYS.filter((d) => getWeeklySchedule(state).blocks[d].playId);
  const usual = getWeeklySchedule(setTrainingFocus(state, trainingFocus(state, booked) ?? 'MAPA', state.selectedMapId)).blocks;
  return playDays(state, playId).reduce((s, d) => setTrainingBlock(s, d, usual[d]), state);
}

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
