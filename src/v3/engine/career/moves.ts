// O que ainda dá para fazer pelo próximo jogo, e quanto cada coisa muda na chance do mapa.
import type { MapId, MatchTopic } from '../../types.ts';
import { matchChance } from './chance.ts';
import { canStudyRival, hasStudied, studyRival } from './depth/playbook.ts';
import { getWeeklySchedule, restDuty, setTrainingBlock } from './depth/staff.ts';
import type { TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import { getDiary, MATCH_DAY, trainedDays } from './diary.ts';
import { prepStrength, rivalAsk, SHARP_FROM, sharpensOf } from './prepCards.ts';
import { TOPIC_BLOCK } from './review.ts';
import { absWeek, getUserClub, startersOf, teamRatingParts, winProbability } from './shared.ts';
import type { FmCareerState } from './types.ts';
import { plannedDays } from './upset.ts';
import { weekChange, weekWorth } from './weekWorth.ts';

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
  const topic = rivalAsk(state, opponent);
  const block = TOPIC_BLOCK[topic];
  const { blocks } = getWeeklySchedule(state);
  const taken = state.workPlan?.schedule?.days ?? [];
  const left = [0, 1, 2, 3, 4].filter((d) => d >= day && !(trainedDays(state) & (1 << d)) && !taken.includes(d) && !blocks[d].scrim);
  // O dia de uma jogada de CT não responde a quem pede a entrada de TR.
  const fits = (b: TrainingBlock) => b.kind === block && sharpensOf(state, b).some((x) => x.when === topic);
  const done = weekTraining?.weekAbs === absWeek(state) ? weekTraining.applied.filter(fits).length : 0;
  if (done >= SHARP_FROM) return null;
  const marked = left.filter((d) => fits(blocks[d]));
  const need = SHARP_FROM - done - marked.length;
  if (need <= 0) return { topic, block, days: marked, done, booked: true };
  // Folga é a última a sair da agenda, e a prometida não sai.
  const duty = restDuty(state);
  const spare = duty ? Math.max(0, duty.have - duty.promise.target) : left.length;
  // Primeiro os assuntos de um dia só: quem já tem dois dias marcados é o que mais rende.
  const paired = (d: number) => Number(left.filter((x) => blocks[x].kind === blocks[d].kind).length >= SHARP_FROM);
  // Os dias do plano contra o favorito ficam como estão.
  const planned = plannedDays(state).map((d) => d.day);
  const open = left.filter((d) => !fits(blocks[d]) && !blocks[d].playerId && !planned.includes(d)).sort((a, b) => paired(a) - paired(b) || a - b);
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
  // Só a resposta entra no ganho do estudo: se o treino já feito vale o dobro, isso é o que o estudo conta.
  if (canStudyRival(state) && !hasStudied(state, opponent.id))
    moves.push({ kind: 'STUDY', gain: pointsFor(chance, prepStrength(studyRival(state), opponent, mapId, false, false) - prepStrength(state, opponent, mapId, false, false)) });
  const ask = askedTraining(state);
  const week = ask && weekWorth(state, mapId);
  if (ask && week) {
    // Marcado, vale o que os dias dele somam. Por marcar, o que a semana ganha com a troca, já sem o que sai da agenda.
    const gain = ask.booked ? week.days.reduce((sum, d) => sum + (ask.days.includes(d.day) ? d.points : 0), 0) : weekChange(week, weekWorth(trainAsked(state), mapId)!);
    moves.push({ kind: 'TRAIN', topic: ask.topic, block: ask.block, days: ask.days, booked: ask.booked, gain });
  }
  if (startersOf(getUserClub(state)).some((p) => p.fatigue > TIRED)) moves.push({ kind: 'REST', gain: pointsFor(chance, -teamRatingParts(state).fatigue) });
  return [...(state.veto.completed ? [] : [{ kind: 'VETO' as const }]), ...moves.sort((a, b) => b.gain - a.gain)];
}
