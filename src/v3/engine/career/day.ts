// Um dia de cada vez. Regras puras; o que mexe na semana inteira chega por argumento, de fmCareer.ts.
import { getAdvanceStops, openCalendarStops, syncDecisions } from './decisions.ts';
import type { FmStop } from './decisions.ts';
import { enterDay } from './dailyEvents.ts';
import { finishScheduleWeek, pendingBlock, runHomeDay, runScheduleDay } from './depth/staff.ts';
import { addNote, CLOSING_DAY, firstDayOf, getDiary, MATCH_DAY, withDiary } from './diary.ts';
import { closeOutingDay } from './offgame/outings.ts';
import { absWeek } from './shared.ts';
import type { FmCareerState, FmDay, FmDiary, FmDiaryNote, FmWorkday } from './types.ts';
import { noteWorth } from './weekWorth.ts';

export interface DayStep {
  state: FmCareerState;
  moved: boolean;
  stop?: FmStop;
  /** O que entrou no registro neste passo, do mais antigo ao mais novo. */
  notes: FmDiaryNote[];
  /** A semana não virou como devia: nada foi aplicado. */
  failed?: true;
}

export interface WeekOps {
  /** Agenda em lote de um save antigo que jogou antes de treinar. */
  runBatch: (state: FmCareerState) => FmCareerState;
  /** Fecha a semana liquidada e abre a próxima. */
  closeWeek: (state: FmCareerState) => FmCareerState;
}

const FRIDAY = 4;

function newNotes(before: FmCareerState, after: FmCareerState): FmDiaryNote[] {
  const old = new Set(getDiary(before).log);
  return getDiary(after).log.filter((n) => !old.has(n)).reverse();
}

const answer = (before: FmCareerState, state: FmCareerState, moved: boolean): DayStep => {
  const [stop] = getAdvanceStops(state);
  return { state, moved, ...(stop ? { stop } : {}), notes: newNotes(before, state) };
};

/** Segunda nova: cursor no começo e controle semanal zerado. */
export function startWeek(state: FmCareerState): FmCareerState {
  const diary: FmDiary = { ...getDiary(state), day: 0 };
  delete diary.weekTraining;
  delete diary.legacyBatchDue;
  return { ...state, diary };
}

/** Faz o treino de hoje, uma vez. Quem assiste ao treino chega aqui pela tela; quem não, ao avançar o dia. */
export function trainToday(state: FmCareerState): FmCareerState {
  const day = getDiary(state).day;
  const block = pendingBlock(state, day);
  if (!block) return state;
  const trained = noteWorth(state, runScheduleDay(state, day as FmWorkday), day as FmWorkday);
  return addNote(trained, { code: `BLOCK_${block.kind}`, ...(block.opponentId ? { refId: block.opponentId } : {}) });
}

/** Avança zero ou um dia. Nunca joga, delega nem responde por conta própria. */
export function stepDay(input: FmCareerState, ops: WeekOps): DayStep {
  let state = openCalendarStops(syncDecisions(input));
  if (getAdvanceStops(state).length) return answer(input, state, false);
  const { day } = getDiary(state);
  if (day < MATCH_DAY) {
    state = trainToday(state);
    if (day === FRIDAY) state = finishScheduleWeek(state);
    // O bloco pode ter criado um fato. Se parar aqui, ele já está feito e não se repete.
    state = syncDecisions(state);
    if (getAdvanceStops(state).length) return answer(input, state, false);
  }
  if (day === MATCH_DAY) {
    const trained = runHomeDay(state);
    if (trained !== state) state = addNote(trained, { code: `BLOCK_${getDiary(trained).weekTraining!.applied.at(-1)!.kind}` });
  }
  // Ninguém conduziu a atividade marcada: a comissão toca antes de o dia virar.
  state = closeOutingDay(state, day);
  if (day < CLOSING_DAY) return answer(input, enterDay(withDiary(state, { day: (day + 1) as FmDay })), true);
  const week = absWeek(state);
  const closed = ops.closeWeek(getDiary(state).legacyBatchDue ? ops.runBatch(state) : state);
  if (absWeek(closed) !== week + 1) return { state: input, moved: false, notes: [], failed: true };
  return answer(input, enterDay(startWeek(closed)), true);
}

/** Depois de virar em lote: segunda nova, abertura consumida, nenhuma resposta escolhida pelo jogador. */
export function rebaseDiary(state: FmCareerState): FmCareerState {
  const next = startWeek(state);
  return syncDecisions(withDiary(next, { enteredThrough: firstDayOf(absWeek(next)) }));
}
