// O que ainda dá para fazer pelo próximo jogo, e quanto cada coisa muda na chance do mapa.
import type { MapId, MatchTopic } from '../../types.ts';
import { matchChance } from './chance.ts';
import { canStudyRival, hasStudied, studyRival } from './depth/playbook.ts';
import { getWeeklySchedule, restDuty, setTrainingBlock } from './depth/staff.ts';
import type { TrainingBlockKind } from './depth/types.ts';
import { getDiary, MATCH_DAY, trainedDays } from './diary.ts';
import { ASKED, PP_STRENGTH, prepStrength, rivalAsk, SHARP_FROM, sharpnessOf } from './prepCards.ts';
import { TOPIC_BLOCK } from './review.ts';
import { absWeek, getUserClub, startersOf, teamRatingParts, winProbability } from './shared.ts';
import type { FmCareerState } from './types.ts';

/** `gain`: pontos de chance no mapa, quando dá para pôr em número. */
export type PrepMove =
  | { kind: 'VETO' }
  | { kind: 'STUDY'; gain: number }
  /** `booked`: já está na agenda e rende quando os dias passarem. */
  | { kind: 'TRAIN'; gain: number; topic: MatchTopic; block: TrainingBlockKind; days: number[]; booked: boolean }
  | { kind: 'REST'; gain: number };

/** Cansaço que já pesa na mira. */
export const TIRED = 65;

/** Quantos pontos de chance uns pontos de força a mais dão, saindo desta chance. */
export function pointsFor(chance: number, strength: number): number {
  const gap = 6 * Math.log(chance / (1 - chance));
  return (winProbability(gap + strength) - chance) * 100;
}

/** O treino que o jogo pede e que ainda cabe na semana: o assunto, o bloco da agenda, os dias e o que já foi feito. */
function askedTraining(state: FmCareerState): { topic: MatchTopic; block: TrainingBlockKind; days: number[]; done: number; booked: boolean } | null {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  const { day, weekTraining } = getDiary(state);
  // Só quem estudou sabe o que o jogo deles pede.
  if (!opponent || !hasStudied(state, opponent.id) || day >= MATCH_DAY || state.lastMatchAbsWeek === absWeek(state)) return null;
  const topic = rivalAsk(opponent);
  const block = TOPIC_BLOCK[topic];
  const { blocks } = getWeeklySchedule(state);
  const taken = state.workPlan?.schedule?.days ?? [];
  const left = [0, 1, 2, 3, 4].filter((d) => d >= day && !(trainedDays(state) & (1 << d)) && !taken.includes(d));
  const done = weekTraining?.weekAbs === absWeek(state) ? weekTraining.applied.filter((b) => b.kind === block).length : 0;
  if (done >= SHARP_FROM) return null;
  const marked = left.filter((d) => blocks[d].kind === block);
  const need = SHARP_FROM - done - marked.length;
  if (need <= 0) return { topic, block, days: marked, done, booked: true };
  // Folga é a última a sair da agenda, e a prometida não sai.
  const duty = restDuty(state);
  const spare = duty ? Math.max(0, duty.have - duty.promise.target) : left.length;
  const open = left.filter((d) => blocks[d].kind !== block && !blocks[d].playerId);
  const free = [...open.filter((d) => blocks[d].kind !== 'DESCANSO'), ...open.filter((d) => blocks[d].kind === 'DESCANSO').slice(0, spare)];
  return free.length >= need ? { topic, block, days: free.slice(0, need).sort((a, b) => a - b), done, booked: false } : null;
}

/** Põe na agenda o treino que o jogo pede. */
export function trainAsked(state: FmCareerState): FmCareerState {
  const ask = askedTraining(state);
  return ask && !ask.booked ? ask.days.reduce((s, day) => setTrainingBlock(s, day, { kind: ask.block, ...((ask.block === 'SCRIM' || ask.block === 'UTILITARIO') && { mapId: state.selectedMapId }) }), state) : state;
}

/** O que falta preparar, do que mais muda ao que menos muda. O veto vem antes: sem mapa, o resto é aposta. */
export function prepMoves(state: FmCareerState, mapId: MapId): PrepMove[] {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent || state.liveMatch || state.lastMatchAbsWeek === absWeek(state)) return [];
  const { chance } = matchChance(state, opponent, mapId);
  const moves: Exclude<PrepMove, { kind: 'VETO' }>[] = [];
  if (canStudyRival(state) && !hasStudied(state, opponent.id))
    moves.push({ kind: 'STUDY', gain: pointsFor(chance, prepStrength(studyRival(state), opponent, mapId, false) - prepStrength(state, opponent, mapId, false)) });
  const ask = askedTraining(state);
  if (ask) moves.push({ kind: 'TRAIN', topic: ask.topic, block: ask.block, days: ask.days, booked: ask.booked, gain: pointsFor(chance, (sharpnessOf(SHARP_FROM) - sharpnessOf(ask.done)) * ASKED * PP_STRENGTH) });
  if (startersOf(getUserClub(state)).some((p) => p.fatigue > TIRED)) moves.push({ kind: 'REST', gain: pointsFor(chance, -teamRatingParts(state).fatigue) });
  return [...(state.veto.completed ? [] : [{ kind: 'VETO' as const }]), ...moves.sort((a, b) => b.gain - a.gain)];
}
