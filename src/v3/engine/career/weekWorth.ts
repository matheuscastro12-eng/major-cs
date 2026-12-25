// Quanto a semana vale para o próximo jogo, dia a dia. Os dias que faltam rodam numa cópia, com a mesma conta da partida:
// o número da agenda é o que chega ao sábado.
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId, MatchTopic } from '../../types.ts';
import { averagePp } from '../prep.ts';
import { strengthParts, sumParts } from './chance.ts';
import { hasStudied } from './depth/playbook.ts';
import { canRunSchedule, finishScheduleWeek, getWeeklySchedule, runScheduleDay, scrimLesson, scrimmedMaps } from './depth/staff.ts';
import type { TrainingBlock } from './depth/types.ts';
import { freeDays, getDiary, MATCH_DAY, trainedDays, withDiary } from './diary.ts';
import { careerPrep, drillPrep, PP_STRENGTH, rivalAsk } from './prepCards.ts';
import type { WeekCard } from './prepCards.ts';
import { absWeek, getUserClub, mean, startersOf, winProbability } from './shared.ts';
import type { FmCareerState, FmWorkday } from './types.ts';

export interface DayWorth {
  day: FmWorkday;
  block: TrainingBlock;
  done: boolean;
  /** Pontos de chance no mapa que este dia soma, depois dos anteriores. */
  points: number;
}

export interface WeekWorth {
  mapId: MapId;
  /** Chance no mapa sem treino nenhum nesta semana e com a agenda inteira feita, 0..1. */
  from: number;
  to: number;
  /** A diferença das duas, em pontos de chance. */
  points: number;
  days: DayWorth[];
  /** O que o adversário treinou, o assunto nosso que responde e quantos pontos isso tira. Sem estudo, só os pontos. */
  theirs: { card: WeekCard; ask: MatchTopic | null; points: number };
  /** Médias dos titulares hoje e no sábado, com o que o cansaço tira da chance lá. */
  fatigue: { now: number; then: number; points: number };
  morale: { now: number; then: number };
}

const WORKDAYS: FmWorkday[] = [0, 1, 2, 3, 4];
const rivalOf = (state: FmCareerState): RealClub | undefined => state.clubs.find((c) => c.id === state.nextOpponentId);
const starters = (state: FmCareerState, of: 'fatigue' | 'morale'): number => mean(startersOf(getUserClub(state)).map((p) => p[of]));

/** O mesmo save na véspera do jogo, com os dias que faltam treinados como a agenda está. Sem dia por fazer, o próprio. */
export const weekPlayed = (state: FmCareerState): FmCareerState =>
  (canRunSchedule(state) && getDiary(state).day < MATCH_DAY ? finishScheduleWeek((freeDays(state) as FmWorkday[]).reduce(runScheduleDay, state)) : state);

/** Força contra este rival neste mapa, já com o que as scrims da semana deixam nele quando a agenda fecha. */
function strength(state: FmCareerState, opponent: RealClub, mapId: MapId): number {
  const lesson = canRunSchedule(state) && scrimmedMaps(state).includes(mapId) ? scrimLesson(getUserClub(state).mapWinrates[mapId]) / 10 : 0;
  return sumParts(strengthParts(state, opponent, mapId, hasStudied(state, opponent.id))) + lesson;
}
/** O que os dias feitos afiaram e ensaiaram do plano, em pontos de força. O nível do fundamento não entra: ele fica com o dia que o subiu. */
function sharpened(state: FmCareerState, opponent: RealClub, mapId: MapId): number {
  const known = hasStudied(state, opponent.id);
  const worth = (s: FmCareerState) => drillPrep(s, opponent, mapId, known).reduce((sum, c) => sum + averagePp(c), 0) * PP_STRENGTH + strengthParts(s, opponent, mapId, known).PLAN;
  return worth(state) - worth(withDiary(state, { weekTraining: undefined }));
}

/**
 * Guarda o que um dia mexeu fora do que ele afiou: cansaço, moral, mapa, duplas e fundamento, em pontos de força. O que
 * ele afiou fica de fora porque muda de valor quando o rival é estudado no meio da semana.
 */
export function noteWorth(before: FmCareerState, after: FmCareerState, day: FmWorkday): FmCareerState {
  const opponent = rivalOf(after);
  const { weekTraining } = getDiary(after);
  if (!opponent || !weekTraining) return after;
  const mapId = after.selectedMapId;
  const rest = (s: FmCareerState) => strength(s, opponent, mapId) - sharpened(s, opponent, mapId);
  return withDiary(after, { weekTraining: { ...weekTraining, worth: { ...weekTraining.worth, [day]: Math.round((rest(after) - rest(before)) * 1e3) / 1e3 + 0 } } });
}

/** O valor de cada dia já feito, com o que se sabe hoje do rival. */
function doneDays(state: FmCareerState, opponent: RealClub, mapId: MapId): { day: FmWorkday; block: TrainingBlock; strength: number }[] {
  const mask = trainedDays(state);
  if (!mask) return [];
  const week = getDiary(state).weekTraining!;
  const at = (k: number) => {
    const days = WORKDAYS.filter((d) => mask & (1 << d)).slice(0, k);
    return sharpened(withDiary(state, { weekTraining: { ...week, applied: week.applied.slice(0, k), doneMask: days.reduce<number>((m, d) => m | (1 << d), 0) } }), opponent, mapId);
  };
  return WORKDAYS.filter((d) => mask & (1 << d)).map((day, k) => ({ day, block: week.applied[k], strength: at(k + 1) - at(k) + (week.worth?.[day] ?? 0) }));
}

const tenth = (n: number): number => Math.round(n * 10) / 10 + 0;
/** Quanto o total anda de uma semana para outra, na casa em que a tela escreve os dois: a subtração entre eles fecha com este número. */
export const weekChange = (from: WeekWorth, to: WeekWorth): number => tenth(tenth(to.points) - tenth(from.points));

/** null sem adversário marcado, ou com a partida da semana já jogada. */
export function weekWorth(state: FmCareerState, mapId: MapId = state.selectedMapId): WeekWorth | null {
  const opponent = rivalOf(state);
  if (!opponent || state.lastMatchAbsWeek === absWeek(state)) return null;
  const done = doneDays(state, opponent, mapId);
  const steps = done.map((d) => ({ ...d, done: true }));
  let end = state;
  let now = strength(state, opponent, mapId);
  const start = now - done.reduce((sum, d) => sum + d.strength, 0);
  if (canRunSchedule(state) && getDiary(state).day < MATCH_DAY) for (const day of freeDays(state) as FmWorkday[]) {
    end = runScheduleDay(end, day);
    const then = strength(end, opponent, mapId);
    steps.push({ day, block: getWeeklySchedule(state).blocks[day], strength: then - now, done: false });
    now = then;
  }
  let level = start;
  const days = steps.map(({ day, block, done: ran, strength: worth }): DayWorth => {
    const before = winProbability(level);
    level += worth;
    return { day, block, done: ran, points: (winProbability(level) - before) * 100 };
  });
  const [from, to] = [winProbability(start), winProbability(now)];
  const known = hasStudied(state, opponent.id);
  const card = careerPrep(state, opponent, mapId, known).find((c) => c.source === 'RIVAL')!;
  const tired = Math.max(0, starters(end, 'fatigue') - 30) * 0.06;
  return {
    mapId, from, to, points: (to - from) * 100, days,
    theirs: { card, ask: known ? rivalAsk(state, opponent) : null, points: (to - winProbability(now - averagePp(card) * PP_STRENGTH)) * 100 },
    fatigue: { now: starters(state, 'fatigue'), then: starters(end, 'fatigue'), points: (to - winProbability(now + tired)) * 100 },
    morale: { now: starters(state, 'morale'), then: starters(end, 'morale') },
  };
}
