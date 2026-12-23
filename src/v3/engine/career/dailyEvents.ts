// O que pode acontecer num dia: proposta pelo elenco, bastidor e a coletiva que vale parar. Sorteio por clube, semana, dia e assunto.
import { getCalendarWeek } from '../../data/tournaments.ts';
import { rollIncomingSale } from './depth/deals.ts';
import { CLASSIC_HEAT, rivalryHeat } from './depth/press.ts';
import { canRunSchedule } from './depth/staff.ts';
import { getDepth } from './depth/state.ts';
import { getAdvanceStops, openCalendarStops, syncDecisions } from './decisions.ts';
import { absDay, addNote, firstDayOf, getDiary, MATCH_DAY, onCooldown, openDecision, setCooldown, trainedDays, wasShown, withDiary } from './diary.ts';
import { absWeek, benchOf, getUserClub, rngFor } from './shared.ts';
import type { DecisionRef, FmCareerState } from './types.ts';

const STORY_CHANCE = 0.22;
const STORY_GAP_DAYS = 3;
const THEME_GAP_DAYS = 14;
const PHONE_PRESSURE = 60;
const LOSING_RUN = 5;

type StoryRef = Exclude<Extract<DecisionRef, { sourceId: string }>, { kind: 'REVIEW' }>;

/** Abre uma narrativa opcional e guarda o intervalo da semana, do dia e do tema. */
function openStory(state: FmCareerState, ref: StoryRef): FmCareerState {
  const nextWeek = firstDayOf(absWeek(state) + 1) - absDay(state);
  return setCooldown(setCooldown(openDecision(state, ref), 'story', Math.max(STORY_GAP_DAYS, nextWeek)), `story:${ref.kind}`, THEME_GAP_DAYS);
}
const canTell = (state: FmCareerState, ref: StoryRef) => !wasShown(state, ref) && !onCooldown(state, `story:${ref.kind}`);

/** Uma por semana, no máximo. Áudio tenso novo passa na frente; o resto depende do sorteio do dia. */
function rollStory(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  if (day < 1 || day > 4 || onCooldown(state, 'story')) return state;
  const tense = state.comms.find((c) => c.status === 'ABERTA' && c.tone === 'TENSAO' && canTell(state, { kind: 'COMMS', sourceId: c.id }));
  if (tense) return openStory(state, { kind: 'COMMS', sourceId: tense.id });
  if (rngFor(state, `diary:v1:d${day}:story:gate`)() >= STORY_CHANCE) return state;
  const { phone } = state.immersion;
  const bench = new Set(benchOf(getUserClub(state)).map((p) => p.id));
  const refs: (StoryRef | null)[] = [
    pickRef('PHONE', phone.pressure > PHONE_PRESSURE ? phone.messages.find((m) => m.from === 'AGENTE' && m.replies.length > 0 && !m.answeredId)?.id : undefined),
    pickRef('INTERVIEW', state.hltv.interviews.find((i) => i.status === 'ABERTA' && i.topic !== 'APRESENTACAO')?.id),
    pickRef('MAIL', state.inbox.find((m) => m.from === 'JOGADOR' && !m.answered && m.choices.length > 0 && !!m.playerId && bench.has(m.playerId))?.id),
  ];
  const ref = refs.find((r): r is StoryRef => !!r && canTell(state, r));
  return ref ? openStory(state, ref) : state;
}
const pickRef = (kind: StoryRef['kind'], sourceId: string | undefined): StoryRef | null => (sourceId ? { kind, sourceId } : null);

/** Informes do dia: entram no registro e não param nada. */
function writeReminders(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  const now = absWeek(state);
  let next = state;
  if (day === 1 && !canRunSchedule(state) && !trainedDays(state) && state.weeklyPlan.lastTrainedAbsWeek !== now) next = addNote(next, { code: 'FREE_SESSION' });
  if (day !== 0) return next;
  if (now % 4 === 0) for (const p of getUserClub(state).players.filter((x) => !x.loan && x.contractMonths === 1)) next = addNote(next, { code: 'CONTRACT_ENDING', refId: p.id });
  for (const w of getDepth(state).biddingWars.filter((x) => x.status === 'ABERTA' && x.deadlineAbsWeek === now)) next = addNote(next, { code: 'WAR_ENDING', refId: w.playerId });
  return next;
}

/** Abertura do dia, uma vez: prazos, calendário e, sem trava, os sorteios. */
export function enterDay(state: FmCareerState): FmCareerState {
  const today = absDay(state);
  if (getDiary(state).enteredThrough >= today) return state;
  let next = writeReminders(openCalendarStops(syncDecisions(withDiary(state, { enteredThrough: today }))));
  if (getDiary(next).day < MATCH_DAY && !getAdvanceStops(next).length) {
    next = rollIncomingSale(next);
    if (!getAdvanceStops(next).length) next = rollStory(next);
  }
  return next;
}

/** Depois do apito: só a coletiva de clássico, de Major ou de derrota que já virou sequência pede atenção. */
export function openPostMatchStory(state: FmCareerState): FmCareerState {
  const [match] = state.matchHistory;
  if (!match || state.lastMatchAbsWeek !== absWeek(state)) return state;
  const losing = state.matchHistory.slice(0, LOSING_RUN);
  const major = getCalendarWeek(match.week).tournaments.some((t) => t.id === match.tournamentId && t.kind === 'MAJOR');
  const matters = major || rivalryHeat(state, match.opponentId) >= CLASSIC_HEAT || (losing.length === LOSING_RUN && losing.every((m) => m.result === 'D'));
  if (!matters || onCooldown(state, 'story')) return state;
  const letter = state.inbox.find((m) => m.pressId && !m.answered && m.season === state.season && m.week === state.week
    && getDepth(state).press.some((p) => p.id === m.pressId && p.kind === 'POS_JOGO' && !p.answeredTone));
  return letter && !wasShown(state, { kind: 'MAIL', sourceId: letter.id }) ? openStory(state, { kind: 'MAIL', sourceId: letter.id }) : state;
}
