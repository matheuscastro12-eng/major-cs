// O que pode acontecer num dia: proposta pelo elenco, a conversa da semana e a coletiva que vale parar. Sorteio por clube, semana, dia e assunto.
import { getCalendarWeek } from '../../data/tournaments.ts';
import { openComingOffer, rollIncomingSale } from './depth/deals.ts';
import { endsThisWeek } from './depth/desk.ts';
import { advanceLines, rollLines } from './depth/lineDeal.ts';
import { CLASSIC_HEAT, rivalryHeat } from './depth/press.ts';
import { rollListedSale } from './depth/selling.ts';
import { getDepth } from './depth/state.ts';
import { advanceTables } from './depth/table.ts';
import { advanceRumors } from './depth/transfers.ts';
import { getAdvanceStops, openCalendarStops, syncDecisions } from './decisions.ts';
import { absDay, addNote, firstDayOf, getDiary, MATCH_DAY, onCooldown, openDecision, setCooldown, wasShown, withDiary } from './diary.ts';
import { sendFirstPress } from './firstDay.ts';
import { tellWeekday } from './news.ts';
import { tellPhone } from './phone/phone.ts';
import { syncRebuild } from './rebuild/rebuild.ts';
import { absWeek, getUserClub, isBuilding } from './shared.ts';
import { openAftermath, tellStory } from './story/story.ts';
import type { DecisionRef, FmCareerState } from './types.ts';

const STORY_GAP_DAYS = 3;
const THEME_GAP_DAYS = 14;
const LOSING_RUN = 5;

type StoryRef = Exclude<Extract<DecisionRef, { sourceId: string }>, { kind: 'REVIEW' }>;

/** Abre uma narrativa opcional e guarda o intervalo da semana, do dia e do tema. */
function openStory(state: FmCareerState, ref: StoryRef): FmCareerState {
  const nextWeek = firstDayOf(absWeek(state) + 1) - absDay(state);
  return setCooldown(setCooldown(openDecision(state, ref), 'story', Math.max(STORY_GAP_DAYS, nextWeek)), `story:${ref.kind}`, THEME_GAP_DAYS);
}
/** Informes do dia: entram no registro e não param nada. */
function writeReminders(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  const now = absWeek(state);
  let next = state;
  if (day !== 0) return next;
  for (const p of getUserClub(state).players.filter((x) => endsThisWeek(state, x))) next = addNote(next, { code: 'CONTRACT_ENDING', refId: p.id });
  for (const w of getDepth(state).biddingWars.filter((x) => x.status === 'ABERTA' && x.deadlineAbsWeek === now)) next = addNote(next, { code: 'WAR_ENDING', refId: w.playerId });
  return next;
}

/** A primeira coletiva para o avanço: é nela que a decisão do primeiro dia volta. */
function openFirstPress(state: FmCareerState): FmCareerState {
  const next = sendFirstPress(state);
  return next === state ? state : openStory(next, { kind: 'MAIL', sourceId: next.inbox[0].id });
}

/** As notícias do circuito de um dia ao outro: o boato que vence e a pauta do dia. */
export function advanceNews(state: FmCareerState, from = absDay(state), to = from): FmCareerState {
  const monday = firstDayOf(absWeek(state));
  let next = state;
  for (let day = from; day <= to; day++) next = tellWeekday(advanceRumors(next, day), day - monday);
  return next;
}

/** Abertura do dia, uma vez: prazos, calendário e, sem trava, os sorteios. */
export function enterDay(state: FmCareerState): FmCareerState {
  const today = absDay(state);
  if (getDiary(state).enteredThrough >= today) return state;
  // A proposta combinada numa conversa chega mesmo em dia cheio: foi o que a resposta disse.
  let next = openFirstPress(writeReminders(openCalendarStops(openComingOffer(advanceNews(syncRebuild(advanceLines(advanceTables(syncDecisions(withDiary(state, { enteredThrough: today }))))))))));
  // Com vagas abertas ninguém pergunta por quem acabou de assinar, e ainda não há vestiário para ter história.
  if (getDiary(next).day < MATCH_DAY && !isBuilding(next) && !getAdvanceStops(next).length) {
    next = rollListedSale(next);
    if (!getAdvanceStops(next).length) next = rollIncomingSale(next);
    if (!getAdvanceStops(next).length) next = rollLines(next);
    if (!getAdvanceStops(next).length) next = tellStory(next);
  }
  // O celular por último: ele só toca em dia que não pede outra decisão.
  return tellPhone(next, !getAdvanceStops(next).length && !onCooldown(next, 'phone'));
}

/** Depois do apito: primeiro a taça, a queda ou o recado do outro lado; sem eles, só a coletiva de clássico, de Major ou de derrota que já virou sequência pede atenção. */
export function openPostMatchStory(state: FmCareerState): FmCareerState {
  const [match] = state.matchHistory;
  if (!match || state.lastMatchAbsWeek !== absWeek(state)) return state;
  const told = openAftermath(state);
  if (told !== state) return told;
  const losing = state.matchHistory.slice(0, LOSING_RUN);
  const major = getCalendarWeek(match.week).tournaments.some((t) => t.id === match.tournamentId && t.kind === 'MAJOR');
  const matters = major || rivalryHeat(state, match.opponentId) >= CLASSIC_HEAT || (losing.length === LOSING_RUN && losing.every((m) => m.result === 'D'));
  if (!matters || onCooldown(state, 'story')) return state;
  const letter = state.inbox.find((m) => m.pressId && !m.answered && m.season === state.season && m.week === state.week
    && getDepth(state).press.some((p) => p.id === m.pressId && p.kind === 'POS_JOGO' && !p.answeredTone));
  return letter && !wasShown(state, { kind: 'MAIL', sourceId: letter.id }) ? openStory(state, { kind: 'MAIL', sourceId: letter.id }) : state;
}
