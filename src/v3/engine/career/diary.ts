// Diário da carreira: o dia da semana, as decisões que param o relógio e o registro do que passou.
import type { FmCareerState, FmDay, FmDecision, FmDiary, FmDiaryNote, DecisionRef } from './types.ts';
import { absWeek, getUserClub } from './shared.ts';

export const DAYS_PER_WEEK = 7;
/** Sábado de jogo e domingo de balanço. */
export const MATCH_DAY = 5;
export const CLOSING_DAY = 6;
const LOG_LIMIT = 40;
const CLOSED_LIMIT = 32;

/** Primeiro dia absoluto de uma semana absoluta. A S1 da T1 começa no dia 0. */
export const firstDayOf = (weekAbs: number) => DAYS_PER_WEEK * (weekAbs - 1);

export const isPending = (d: FmDecision) => d.status === 'OPEN' || d.status === 'DEFERRED';

// ─── Leitura e criação ───────────────────────────────────────────────────────

const moraleOf = (state: FmCareerState) => Object.fromEntries(getUserClub(state).players.map((p) => [p.id, p.morale]));
/** Moral a partir da qual uma nova queda volta a avisar. */
export const MORALE_LOW = 45;

/** Abertura do dia já consumida: nenhum fato retroativo entra. */
export function createDiary(state: FmCareerState, day: FmDay = 0): FmDiary {
  const lastMorale = moraleOf(state);
  return {
    version: 1, day, enteredThrough: firstDayOf(absWeek(state)) + day, events: [], cooldownUntil: {},
    moraleArmed: Object.fromEntries(Object.entries(lastMorale).map(([id, v]) => [id, v >= MORALE_LOW])), lastMorale, log: [],
  };
}

export const getDiary = (state: FmCareerState): FmDiary => state.diary ?? createDiary(state);
export const withDiary = (state: FmCareerState, change: Partial<FmDiary>): FmCareerState =>
  ({ ...state, diary: { ...getDiary(state), ...change } });

export const absDay = (state: FmCareerState) => firstDayOf(absWeek(state)) + getDiary(state).day;
/** Sessões da agenda já feitas nesta semana, um bit por dia útil. */
export function trainedDays(state: FmCareerState): number {
  const week = state.diary?.weekTraining;
  return week?.weekAbs === absWeek(state) ? week.doneMask : 0;
}
/** Dias úteis de hoje em diante com o treino ainda por fazer. */
export const freeDays = (state: FmCareerState): number[] => [0, 1, 2, 3, 4].filter((d) => d >= getDiary(state).day && !(trainedDays(state) & (1 << d)));

export const addNote = (state: FmCareerState, note: Omit<FmDiaryNote, 'at'>): FmCareerState =>
  withDiary(state, { log: [{ at: absDay(state), ...note }, ...getDiary(state).log].slice(0, LOG_LIMIT) });

/** Guarda o dia em que a pessoa decidiu um preparo: a partida e o domingo citam. */
export const stampPrep = (state: FmCareerState, id: string): FmCareerState => ({ ...state, prepDays: { ...state.prepDays, [id]: absDay(state) } });

// ─── Decisões ────────────────────────────────────────────────────────────────

/** A mesma origem não cria duas paradas. */
export function sourceKey(ref: DecisionRef): string {
  switch (ref.kind) {
    case 'SALE': return `SALE:${ref.messageId}`;
    case 'DRAW': return `DRAW:${ref.tournamentId}:${ref.opponentId}`;
    case 'TRAINING': return `TRAINING:${ref.block}:${ref.cause}`;
    case 'BOARD': return `BOARD:${ref.startedAbsWeek}`;
    case 'CONTRACT':
    case 'MORALE': return `${ref.kind}:${ref.playerId}`;
    default: return `${ref.kind}:${ref.sourceId}`;
  }
}

export const findDecision = (state: FmCareerState, id: string) => state.diary?.events.find((e) => e.id === id);

/** Ids derivam de clube, dia e origem: o mesmo save sempre gera os mesmos. */
const decisionId = (state: FmCareerState, ref: DecisionRef) => `d1-${state.userClubId}-${absDay(state)}-${sourceKey(ref).toLowerCase().replaceAll(':', '-')}`;

export function openDecision(state: FmCareerState, ref: DecisionRef, extra: Pick<FmDecision, 'dueDay'> = {}): FmCareerState {
  const { events } = getDiary(state);
  if (events.some((e) => isPending(e) && sourceKey(e.ref) === sourceKey(ref))) return state;
  // Segundo caso da mesma origem no mesmo dia, com o primeiro já respondido.
  const base = decisionId(state, ref);
  const again = events.filter((e) => e.id === base || e.id.startsWith(`${base}~`)).length;
  const id = again ? `${base}~${again + 1}` : base;
  return withDiary(state, { events: [...events, { id, ref, openedDay: absDay(state), status: 'OPEN', ...extra }] });
}

export const updateDecision = (state: FmCareerState, id: string, change: Partial<FmDecision>): FmCareerState =>
  withDiary(state, { events: getDiary(state).events.map((e) => (e.id === id ? { ...e, ...change } : e)) });

export const closeDecision = (state: FmCareerState, id: string, outcome: string, status: FmDecision['status'] = 'RESOLVED'): FmCareerState =>
  updateDecision(state, id, { status, outcome });

/** Já apresentada nesta semana, respondida ou não. */
export const wasShownThisWeek = (state: FmCareerState, ref: DecisionRef) => {
  const start = firstDayOf(absWeek(state));
  return getDiary(state).events.some((e) => e.openedDay >= start && sourceKey(e.ref) === sourceKey(ref));
};
export const wasShown = (state: FmCareerState, ref: DecisionRef) => getDiary(state).events.some((e) => sourceKey(e.ref) === sourceKey(ref));

export const onCooldown = (state: FmCareerState, key: string) => (getDiary(state).cooldownUntil[key] ?? 0) > absDay(state);
export const setCooldown = (state: FmCareerState, key: string, days: number): FmCareerState =>
  withDiary(state, { cooldownUntil: { ...getDiary(state).cooldownUntil, [key]: absDay(state) + days } });

/** Corta decisões fechadas antigas, esperas vencidas e atletas que saíram. Sem nada a cortar, a mesma referência. */
export function pruneDiary(state: FmCareerState): FmCareerState {
  const diary = getDiary(state);
  const today = absDay(state);
  const closed = diary.events.filter((e) => !isPending(e));
  const drop = new Set(closed.slice(0, Math.max(0, closed.length - CLOSED_LIMIT)).map((e) => e.id));
  const stale = Object.entries(diary.cooldownUntil).filter(([, until]) => until <= today).map(([key]) => key);
  if (!drop.size && !stale.length) return state;
  return withDiary(state, {
    events: diary.events.filter((e) => !drop.has(e.id)),
    cooldownUntil: Object.fromEntries(Object.entries(diary.cooldownUntil).filter(([key]) => !stale.includes(key))),
  });
}

// ─── Save ────────────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = (v: unknown): v is FmDay => Number.isInteger(v) && (v as number) >= 0 && (v as number) < DAYS_PER_WEEK;

/** Arquivo de uma versão mais nova: joga em memória, sem gravar por cima. */
export const isNewerSave = (state: FmCareerState) => Number(state.diary?.version ?? 1) > 1;

/**
 * Save antigo ganha o diário no dia que faz sentido; save parcial é consertado; completo volta na mesma referência.
 * canRunBatch diz se a agenda da semana ainda não rodou: num save que já jogou, ela roda no fechamento.
 */
export function hydrateDiary(input: FmCareerState, canRunBatch: (state: FmCareerState) => boolean): FmCareerState {
  if (isNewerSave(input)) return input;
  const last = input.matchHistory[0];
  // Partida desta semana gravada sem o carimbo: não jogar de novo. Com chave, a semana só acaba quando ela diz.
  const state = last && input.entry?.week !== input.week && last.season === input.season && last.week === input.week && input.lastMatchAbsWeek !== absWeek(input)
    ? { ...input, lastMatchAbsWeek: absWeek(input) } : input;
  const now = absWeek(state);
  const played = state.lastMatchAbsWeek === now;
  const raw: unknown = state.diary;
  if (!isRecord(raw) || raw.version !== 1 || !isDay(raw.day)) {
    const day = state.liveMatch ? MATCH_DAY : played ? CLOSING_DAY : 0;
    const diary = createDiary(state, day);
    return { ...state, diary: day && canRunBatch(state) ? { ...diary, legacyBatchDue: true } : diary };
  }
  const diary = raw as unknown as FmDiary;
  // A partida aberta manda no dia; com resultado, a semana não volta para antes do sábado.
  const day: FmDay = state.liveMatch && diary.day !== CLOSING_DAY ? MATCH_DAY : played && diary.day < MATCH_DAY ? CLOSING_DAY : diary.day;
  const today = firstDayOf(now) + day;
  const base = createDiary(state, day);
  const sound = Array.isArray(diary.events) && Array.isArray(diary.log) && isRecord(diary.cooldownUntil) && isRecord(diary.moraleArmed)
    && isRecord(diary.lastMorale) && diary.day === day && diary.enteredThrough === today;
  if (sound) return state;
  return {
    ...state, diary: {
      ...diary, day, enteredThrough: today,
      events: Array.isArray(diary.events) ? diary.events.filter((e) => isRecord(e) && isRecord(e.ref) && typeof e.id === 'string') : [],
      log: Array.isArray(diary.log) ? diary.log : [],
      cooldownUntil: isRecord(diary.cooldownUntil) ? diary.cooldownUntil : {},
      moraleArmed: isRecord(diary.moraleArmed) ? diary.moraleArmed : base.moraleArmed,
      lastMorale: isRecord(diary.lastMorale) ? diary.lastMorale : base.lastMorale,
    },
  };
}
