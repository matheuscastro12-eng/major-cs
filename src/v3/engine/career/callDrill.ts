// O treino das chamadas do meio do round: quanto o time domina cada uma, o dia que a ensaia, o que o uso ensina e o que o
// tempo apaga. A partida leva o domínio em board.drills, e lá ele decide quem ouve e quando sai (engine/callObey.ts).
import type { CallRecord, LiveQuickCall, Side } from '../../types.ts';
import { DRILL_KEYS, DRILLED_CALLS, drillKey, isBookCall } from '../callBook.ts';
import { CALLER_PACE, obeyOdds } from '../callObey.ts';
import { ATTR } from '../career.ts';
import { callHearing } from './chem/chem.ts';
import { getStaffAttributes, getWeeklySchedule } from './depth/staff.ts';
import { getDepth, hash01, pct, round1, withDepth } from './depth/state.ts';
import type { TrainingBlock } from './depth/types.ts';
import { livingMoraleShift } from './living.ts';
import { getUserClub, startersOf } from './shared.ts';
import type { FmCareerState, FmWorkday } from './types.ts';

/** Com quanto o clube chega: o básico todo time já fez; o resto é novidade. */
const FIRST = { basic: 58, book: 24, spread: 14 };
/** O que um dia inteiro de ensaio, um bootcamp e cada vez em campo ensinam. */
export const CALL_LESSON = 28;
const CAMP_LESSON = 4;
const LIVE_LESSON = 2;
/** Parte do que se aprendeu que some numa semana sem usar. */
const RUST = 0.07;

export const isDrillKey = (key: unknown): key is string => typeof key === 'string' && DRILL_KEYS.includes(key);
/** O lado e a chamada de uma chave de treino. */
export function drillOfKey(key: string): { side: Side; call: LiveQuickCall } {
  for (const side of ['TR', 'CT'] as const) for (const call of DRILLED_CALLS[side]) if (drillKey(side, call) === key) return { side, call };
  throw new Error(`Chamada sem treino: ${key}`);
}
const firstLevel = (state: FmCareerState, key: string): number =>
  Math.round((isBookCall(key) ? FIRST.book : FIRST.basic) + (hash01(`${state.userClubId}-${key}-chamada`) - 0.5) * FIRST.spread);

/** Domínio de uma chamada, de 0 a 100. */
export const callLevel = (state: FmCareerState, key: string): number => getDepth(state).callDrills?.[key] ?? firstLevel(state, key);
/** O domínio de todas, do jeito que a partida leva. */
export const callDrills = (state: FmCareerState): Record<string, number> => Object.fromEntries(DRILL_KEYS.map((key) => [key, Math.round(callLevel(state, key))]));

const save = (state: FmCareerState, change: Record<string, number>): FmCareerState => withDepth(state, { callDrills: { ...getDepth(state).callDrills, ...change } });
/** Quem ensina bem acelera, e perto do teto cada treino acrescenta menos: a mesma régua das jogadas. */
const learned = (state: FmCareerState, key: string, amount: number): number => {
  const level = callLevel(state, key);
  return round1(pct(level + amount * (1 + getStaffAttributes(state).tatica / 200) * (1 - level / 120)));
};
export const learnCall = (state: FmCareerState, key: string, amount: number): FmCareerState => (isDrillKey(key) ? save(state, { [key]: learned(state, key, amount) }) : state);
/** No bootcamp e na scrim de calls passa-se por todas, um pouco cada. */
export const learnCalls = (state: FmCareerState, amount = CAMP_LESSON): FmCareerState => save(state, Object.fromEntries(DRILL_KEYS.map((key) => [key, learned(state, key, amount)])));

/** Depois do mapa: cada chamada do banco que saiu ensina um pouco. */
export const creditCallDrills = (state: FmCareerState, calls: readonly CallRecord[] = []): FmCareerState =>
  calls.filter((c) => !c.rehearsed).reduce((s, c) => learnCall(s, drillKey(c.side, c.call), LIVE_LESSON), state);

/** Fim da semana: o que passou do que o time já sabia se perde aos poucos. */
export function rustCalls(state: FmCareerState): FmCareerState {
  const { callDrills: saved } = getDepth(state);
  if (!saved) return state;
  return save(state, Object.fromEntries(Object.entries(saved).map(([key, level]) => {
    const first = firstLevel(state, key);
    return [key, level > first ? round1(level - (level - first) * RUST) : level];
  })));
}

// ─── A aba ───────────────────────────────────────────────────────────────────

export const callBlock = (key: string): TrainingBlock => ({ kind: 'UTILITARIO', callId: key });
/** Os dias da semana que ensaiam esta chamada. */
export const callDays = (state: FmCareerState, key: string): FmWorkday[] => getWeeklySchedule(state).blocks.flatMap((b, i) => (b.callId === key ? [i as FmWorkday] : []));

/** O que esperar do quinteto com este domínio: quanto demora, e a chance de alguém não ouvir ou teimar. */
export interface CallForecast { delay: number; miss: number }
export function forecast(state: FmCareerState, level: number): CallForecast {
  const team = startersOf(getUserClub(state));
  const igl = team.find((p) => p.role === 'IGL');
  // Em campo a moral é a do time, com o que a vida fora do jogo soma.
  const morale = Math.min(100, Math.max(0, team.reduce((sum, p) => sum + p.morale, 0) / Math.max(1, team.length) + livingMoraleShift(state)));
  const best = Math.max(...team.map((p) => p.overall));
  const odds = team.map((p) => { const o = obeyOdds(
    { comms: p.attributes[ATTR.COMUNICACAO], mental: p.attributes[ATTR.MENTAL], tilt: 0, star: p !== igl && p.overall === best, bond: callHearing(state, p.id) },
    { drill: level, igl: igl?.attributes[ATTR.COMUNICACAO] ?? 35, morale, pressure: 0 },
  ); return p === igl ? { ...o, delay: o.delay * CALLER_PACE, deaf: 0 } : o; });
  return {
    delay: round1(odds.reduce((s, o) => s + o.delay, 0) / Math.max(1, odds.length)),
    miss: Math.round(100 * (1 - odds.reduce((all, o) => all * (1 - o.deaf) * (1 - o.stubborn), 1))),
  };
}
/** Um dia a mais desta chamada: o domínio e a previsão depois dele. */
export const nextLesson = (state: FmCareerState, key: string): number => Math.round(learned(state, key, CALL_LESSON));
