// O que para o relógio, em que ordem, e o que cada resposta faz. Os seletores não mudam estado nem sorteiam.
import { getActiveTournamentForWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import { cutLine } from './balance.ts';
import { closeSaleOffer, endSaleTalk, isPaused, saleBlocker } from './depth/deals.ts';
import { deskPending, endsThisWeek, hasNames, syncDesk } from './depth/desk.ts';
import { lineLock, openLineDeal } from './depth/lineDeal.ts';
import { makePlayerPromise } from './depth/lockerRoom.ts';
import { refuseSale, sellPlayer } from './depth/selling.ts';
import { canScrimAgainst, getWeeklySchedule, grantRest, pendingBlock, restDuty, setTrainingBlock, TRAINING_BLOCKS } from './depth/staff.ts';
import { getDepth } from './depth/state.ts';
import { openTables } from './depth/table.ts';
import { deskLock, ourMajorLock, tableLock, talkLock } from './depth/window.ts';
import {
  absDay, addNote, closeDecision, CLOSING_DAY, findDecision, firstDayOf, getDiary, isPending, MATCH_DAY, MORALE_LOW, onCooldown, openDecision, pruneDiary, setCooldown,
  updateDecision, wasShown, wasShownThisWeek, withDiary,
} from './diary.ts';
import { boardFix, openWorkPlan, reviewPlayerId, reviewTopic, topicMatch } from './review.ts';
import { absWeek, getUserClub, mean, startersOf, updateUserPlayers } from './shared.ts';
import { currentFixtureNode } from './competition.ts';
import { dropGoneStories } from './story/story.ts';
import type { DecisionRef, FmBestOf, FmCareerState, FmDecision, FmMatchRecord, FmNode, FmWorkday } from './types.ts';

// ─── Contexto do dia ─────────────────────────────────────────────────────────

export type FmPhase = 'LIVE' | 'PLAYED' | 'MATCH_DAY' | 'PREP' | 'FREE' | 'PAUSE';

export interface FmFixture {
  key: string;
  tournamentId: string;
  tournamentName: string;
  opponentId: string;
  bestOf: FmBestOf;
  /** Jogo na chave do evento. */
  node?: FmNode;
}

export interface FmDayContext {
  season: number;
  week: number;
  day: FmDayIndex;
  absDay: number;
  phase: FmPhase;
  /** Confronto da semana, jogado ou não. */
  fixture: FmFixture | null;
  /** Registro da partida desta semana. */
  record: FmMatchRecord | null;
  /** Dias até o sábado. 0 no dia do jogo ou em atraso; null sem jogo por fazer. */
  daysToMatch: number | null;
}
type FmDayIndex = NonNullable<FmCareerState['diary']>['day'];

/** Cada jogo da chave é um confronto: no mesmo evento, o mesmo rival pode voltar. */
export const fixtureKeyOf = (season: number, tournamentId: string, opponentId: string, nodeId?: string) => nodeId ?? `t${season}-${tournamentId}-${opponentId}`;

export function getDayContext(state: FmCareerState): FmDayContext {
  const { day } = getDiary(state);
  const played = state.lastMatchAbsWeek === absWeek(state);
  const last = state.matchHistory[0];
  // Depois do jogo vale o registro: a queda no ranking já pode ter trocado o torneio da semana.
  const record = played && last?.season === state.season && last.week === state.week ? last : null;
  const tournament = getActiveTournamentForWeek(state);
  const open = played ? null : currentFixtureNode(state);
  const node = open?.node ?? state.competitions?.find((c) => c.id === record?.competitionId)?.nodes.find((n) => n.id === record?.nodeId);
  const fixture: FmFixture | null = record
    ? { key: fixtureKeyOf(state.season, record.tournamentId, record.opponentId, record.nodeId), tournamentId: record.tournamentId, tournamentName: record.tournamentName, opponentId: record.opponentId, bestOf: record.bestOf ?? 1, ...(node && { node }) }
    : !played && tournament && state.nextOpponentId
      ? { key: fixtureKeyOf(state.season, tournament.id, state.nextOpponentId, open?.node.id), tournamentId: tournament.id, tournamentName: tournament.name, opponentId: state.nextOpponentId, bestOf: open?.bestOf ?? 1, ...(node && { node }) }
      : null;
  const phase: FmPhase = state.liveMatch ? 'LIVE' : played ? 'PLAYED' : fixture ? (day >= MATCH_DAY ? 'MATCH_DAY' : 'PREP') : isBreakWeek(state) ? 'PAUSE' : 'FREE';
  return {
    season: state.season, week: state.week, day, absDay: absDay(state), phase, fixture, record,
    daysToMatch: fixture && !played ? Math.max(0, MATCH_DAY - day) : null,
  };
}

const BREAK_WEEKS = new Set(SEASON_CALENDAR.filter((w) => w.tournaments.some((t) => t.kind === 'PAUSA')).map((w) => w.week));
const isBreakWeek = (state: FmCareerState) => BREAK_WEEKS.has(state.week);

// ─── Fila ────────────────────────────────────────────────────────────────────

export type FmStopKind = 'LIVE' | 'LINEUP' | 'FIXTURE' | DecisionRef['kind'];

export interface FmStop {
  id: string;
  kind: FmStopKind;
  /** 0 = mais urgente. */
  priority: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** true quando não há como seguir sem resolver; false aceita "seguir sem responder". */
  mandatory: boolean;
  openedDay: number;
  dueDay?: number;
  ref?: DecisionRef;
}

const MORALE_CRITICAL = 35;

/** Um campeonato no meio deixa a resposta para depois: ninguém cobra hoje e o prazo não corre. */
function isHeld(state: FmCareerState, ref: DecisionRef): boolean {
  switch (ref.kind) {
    case 'SALE': return !!(ourMajorLock(state, ref.playerId) ?? deskLock(state) ?? deskLock(state, ref.buyerId));
    case 'TABLE': return openTables(state).some((t) => t.id === ref.sourceId && tableLock(state, t));
    case 'LINE': { const deal = openLineDeal(state); return deal?.id === ref.sourceId && !!lineLock(state, deal); }
    case 'WAR': return getDepth(state).biddingWars.some((w) => w.id === ref.sourceId && talkLock(state, 'COMPRA', w.sellerClubId));
    case 'TRIAL':
    case 'CONTRACT': return !!deskLock(state);
    default: return false;
  }
}

/** Quem controla a resposta ainda a aceita? */
const sourceIsOpen = (state: FmCareerState, ref: DecisionRef): boolean => !isHeld(state, ref) && stillStands(state, ref);

function stillStands(state: FmCareerState, ref: DecisionRef): boolean {
  switch (ref.kind) {
    case 'SALE': return !saleBlocker(state, ref);
    case 'MORALE': return (getUserClub(state).players.find((p) => p.id === ref.playerId)?.morale ?? 100) < MORALE_RECOVERED;
    case 'DRAW': return getActiveTournamentForWeek(state)?.id === ref.tournamentId && state.nextOpponentId === ref.opponentId && state.lastMatchAbsWeek !== absWeek(state);
    case 'TRAINING': return ref.block === getDiary(state).day && trainingNeed(state)?.cause === ref.cause;
    case 'MAIL': return state.inbox.some((m) => m.id === ref.sourceId && !m.answered && m.choices.length > 0);
    case 'COMMS': return state.comms.some((c) => c.id === ref.sourceId && c.status === 'ABERTA');
    case 'PHONE': return state.immersion.phone.messages.some((m) => m.id === ref.sourceId && !m.answeredId && m.replies.length > 0);
    case 'INTERVIEW': return state.hltv.interviews.some((i) => i.id === ref.sourceId && i.status === 'ABERTA');
    case 'WAR': return getDepth(state).biddingWars.some((w) => w.id === ref.sourceId && w.status === 'ABERTA');
    case 'TRIAL': return getDepth(state).trials.some((t) => t.id === ref.sourceId && t.status === 'CONCLUIDO');
    case 'TABLE': return openTables(state).some((t) => t.id === ref.sourceId);
    case 'LINE': return openLineDeal(state)?.id === ref.sourceId;
    case 'MARKET': return !deskLock(state) && state.inbox.some((m) => m.id === ref.sourceId && m.desk && hasNames(deskPending(state, m.desk)));
    case 'REST': return missedRest(state)?.promise.id === ref.sourceId;
    case 'WEEK':
    case 'REVIEW': return state.matchHistory[0]?.id === ref.sourceId && state.lastMatchAbsWeek === absWeek(state);
    case 'CUT': return cutLine(state, state.week - 1)?.id === ref.sourceId;
    case 'SEASON': return state.week === 1 && String(state.seasonReview?.season) === ref.sourceId;
    case 'BOARD': return state.boardroom.ultimatum?.startedAbsWeek === ref.startedAbsWeek;
    case 'CONTRACT': return getUserClub(state).players.some((p) => p.id === ref.playerId && !p.loan && p.contractMonths <= 1);
  }
}

const isMandatory = (d: FmDecision): boolean => {
  switch (d.ref.kind) {
    case 'SALE': case 'DRAW': case 'TRAINING': case 'REST': case 'CONTRACT': case 'WAR': return true;
    case 'MORALE': return !!d.ref.promiseId || d.ref.after < MORALE_CRITICAL;
    default: return false;
  }
};
/** O domingo primeiro olha o jogo, depois o mercado. */
const PRIORITY: Record<DecisionRef['kind'], 3 | 4 | 6 | 7> = {
  SEASON: 3, SALE: 3, MORALE: 3, CUT: 4, DRAW: 4, TRAINING: 4, REST: 4, CONTRACT: 4, WAR: 4, TABLE: 4, LINE: 4, REVIEW: 6, WEEK: 6, COMMS: 6, PHONE: 6, INTERVIEW: 6, BOARD: 6, TRIAL: 6, MAIL: 6, MARKET: 7,
};
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Só cinco titulares diferentes entram no servidor. */
export function isLineupValid(state: FmCareerState): boolean {
  const ids = startersOf(getUserClub(state)).map((p) => p.id);
  return ids.length === 5 && new Set(ids).size === 5;
}

/** Tudo que impede o próximo dia, do mais urgente ao menos. A primeira alimenta botão, faixa e interrupção. */
export function getAdvanceStops(state: FmCareerState): FmStop[] {
  const today = absDay(state);
  // Sem clube, o tempo só volta a andar com a assinatura.
  if (state.fired) return [{ id: 'fired', kind: 'BOARD', priority: 0, mandatory: true, openedDay: today }];
  const context = getDayContext(state);
  const stops: FmStop[] = getDiary(state).events
    .filter((d) => (d.status === 'OPEN' || (d.status === 'DEFERRED' && (d.wakeDay ?? 0) <= today)) && (d.dueDay ?? today) >= today && sourceIsOpen(state, d.ref))
    .map((d) => ({
      id: d.id, kind: d.ref.kind, ref: d.ref, openedDay: d.openedDay, mandatory: isMandatory(d), priority: d.dueDay === today ? 2 : PRIORITY[d.ref.kind],
      ...(d.dueDay === undefined ? {} : { dueDay: d.dueDay }),
    }));
  if (state.liveMatch) stops.push({ id: `live-${state.liveMatch.id}`, kind: 'LIVE', priority: 0, mandatory: true, openedDay: today });
  else if (context.phase === 'MATCH_DAY') {
    if (!isLineupValid(state)) stops.push({ id: 'lineup', kind: 'LINEUP', priority: 1, mandatory: true, openedDay: today });
    stops.push({ id: `fixture-${context.fixture!.key}`, kind: 'FIXTURE', priority: 5, mandatory: true, openedDay: today });
  }
  return stops.sort((a, b) => a.priority - b.priority || (a.dueDay ?? Infinity) - (b.dueDay ?? Infinity) || a.openedDay - b.openedDay || byCode(a.id, b.id));
}

/** Pendências adiadas, para a caixa prioritária: não param o dia, mas ainda esperam. */
export const getDeferredDecisions = (state: FmCareerState): FmDecision[] => getDiary(state).events
  .filter((d) => d.status === 'DEFERRED' && (d.wakeDay ?? 0) > absDay(state) && sourceIsOpen(state, d.ref))
  .sort((a, b) => (a.dueDay ?? Infinity) - (b.dueDay ?? Infinity) || byCode(a.id, b.id));

// ─── Treino que pede confirmação ─────────────────────────────────────────────

const FATIGUE_LIMIT = 65;

export interface TrainingNeed { cause: 'SCRIM' | 'FATIGUE' | 'DATE'; /** O adversário marcado não pode mais treinar. */ invalidOpponent: boolean }

/** O bloco de hoje merece uma segunda olhada? */
export function trainingNeed(state: FmCareerState): TrainingNeed | null {
  const block = pendingBlock(state);
  if (!block) return null;
  if (block.kind === 'SCRIM' && block.opponentId) {
    if (!canScrimAgainst(state, block.opponentId).ok) return { cause: 'SCRIM', invalidOpponent: true };
    const tournament = getActiveTournamentForWeek(state);
    const rival = state.clubs.find((c) => c.id === block.opponentId);
    if (tournament?.kind === 'MAJOR' && (rival?.vrsRank ?? 99) <= 10 && (block.mapId ?? state.selectedMapId) === state.selectedMapId) {
      return { cause: 'SCRIM', invalidOpponent: false };
    }
  }
  if (block.scrim) return { cause: 'DATE', invalidOpponent: false };
  const tired = mean(startersOf(getUserClub(state)).map((p) => p.fatigue)) > FATIGUE_LIMIT;
  return tired && TRAINING_BLOCKS[block.kind].fatigue > 0 ? { cause: 'FATIGUE', invalidOpponent: false } : null;
}

function openTrainingStop(state: FmCareerState): FmCareerState {
  const need = trainingNeed(state);
  if (!need) return state;
  const ref: DecisionRef = { kind: 'TRAINING', block: getDiary(state).day as FmWorkday, cause: need.cause };
  // Um aviso de carga por semana. Adversário inválido insiste até o plano mudar.
  if (need.cause === 'FATIGUE') return onCooldown(state, 'load') ? state : openDecision(setCooldown(state, 'load', firstDayOf(absWeek(state) + 1) - absDay(state)), ref);
  const shown = getDiary(state).events.find((e) => e.openedDay >= firstDayOf(absWeek(state)) && e.ref.kind === 'TRAINING' && e.ref.block === ref.block && e.ref.cause === need.cause);
  if (!shown) return openDecision(state, ref);
  return need.invalidOpponent && !isPending(shown) ? reopen(state, shown) : state;
}

/** A folga prometida que falta nesta semana, enquanto ainda cabe nela. */
function missedRest(state: FmCareerState) {
  const duty = restDuty(state);
  return duty && !duty.next && duty.swap.length ? duty : null;
}

/** Avisa antes de a palavra quebrar, uma vez por semana. */
function openRestStop(state: FmCareerState): FmCareerState {
  const missed = missedRest(state);
  const ref: DecisionRef | null = missed && { kind: 'REST', sourceId: missed.promise.id };
  return !ref || wasShownThisWeek(state, ref) ? state : openDecision(state, ref);
}

const putDecision = (state: FmCareerState, d: FmDecision): FmCareerState => withDiary(state, { events: getDiary(state).events.map((e) => (e.id === d.id ? d : e)) });
const reopen = (state: FmCareerState, { id, ref, openedDay }: FmDecision): FmCareerState => putDecision(state, { id, ref, openedDay, status: 'OPEN' });

/** Fatos do calendário de hoje. Pode ser chamada quantas vezes for: cada origem entra uma vez. */
export function openCalendarStops(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  const now = absWeek(state);
  let next = state;
  const tell = (kind: 'WEEK' | 'CUT' | 'SEASON', sourceId: string) => {
    const ref: DecisionRef = { kind, sourceId };
    if (!wasShown(next, ref)) next = openDecision(next, ref);
  };
  if (day === 0 && state.week === 1 && state.seasonReview?.season === state.season - 1) tell('SEASON', String(state.seasonReview.season));
  const cut = day === 0 ? cutLine(state, state.week - 1) : null;
  if (cut && state.majorInvites) tell('CUT', cut.id);
  const tournament = getActiveTournamentForWeek(state);
  if (day < MATCH_DAY && tournament && state.nextOpponentId && tournament.kind === 'MAJOR' && state.lastMatchAbsWeek !== now) {
    const ref: DecisionRef = { kind: 'DRAW', tournamentId: tournament.id, opponentId: state.nextOpponentId };
    if (!wasShownThisWeek(next, ref)) next = openDecision(next, ref);
  }
  if (day < MATCH_DAY) next = openTrainingStop(openRestStop(next));
  // Briga vazada aparece na segunda, com a semana inteira para responder. Áudio bom espera na sala: ignorar não custa nada.
  for (const audio of day === 0 ? state.comms.filter((c) => c.status === 'ABERTA' && c.tone === 'TENSAO') : []) {
    const ref: DecisionRef = { kind: 'COMMS', sourceId: audio.id };
    if (!wasShown(next, ref)) next = openDecision(next, ref);
  }
  if (day === CLOSING_DAY) {
    const review = reviewTopic(state);
    if (review) {
      const { matchId, cause: { topic, won, total } } = review;
      const ref: DecisionRef = { kind: 'REVIEW', sourceId: matchId, topic, tally: { won, total }, playerId: reviewPlayerId(state) };
      if (!wasShown(next, ref)) next = openDecision(next, ref);
    } else if (state.lastMatchAbsWeek === now && state.matchHistory[0]) tell('WEEK', state.matchHistory[0].id);
    for (const p of getUserClub(state).players.filter((x) => endsThisWeek(state, x))) next = lastDay(next, { kind: 'CONTRACT', playerId: p.id });
    for (const war of getDepth(state).biddingWars.filter((w) => w.status === 'ABERTA' && w.deadlineAbsWeek <= now)) next = lastDay(next, { kind: 'WAR', sourceId: war.id });
  }
  // Último dia de uma conversa aberta: responder, assinar ou deixar esfriar.
  for (const table of openTables(state).filter((t) => t.kind !== 'VENDA' && t.dueDay === absDay(state))) next = lastDay(next, { kind: 'TABLE', sourceId: table.id });
  const line = openLineDeal(state);
  if (line?.dueDay === absDay(state)) next = lastDay(next, { kind: 'LINE', sourceId: line.id });
  if (state.boardroom.ultimatum?.startedAbsWeek === now) {
    const ref: DecisionRef = { kind: 'BOARD', startedAbsWeek: now };
    if (!wasShown(next, ref)) next = openDecision(next, ref);
  }
  for (const trial of getDepth(state).trials.filter((t) => t.status === 'CONCLUIDO')) {
    const ref: DecisionRef = { kind: 'TRIAL', sourceId: trial.id };
    if (!wasShown(next, ref) && !isHeld(next, ref)) next = openDecision(next, ref);
  }
  return next;
}
/** O prazo acaba hoje. Com a mesa fechada ninguém cobra: ele espera. */
const lastDay = (state: FmCareerState, ref: DecisionRef): FmCareerState =>
  (isHeld(state, ref) || wasShownThisWeek(state, ref) ? state : openDecision(state, ref, { dueDay: absDay(state) }));

// ─── Sincronização ───────────────────────────────────────────────────────────

const MORALE_RECOVERED = 50;
const MORALE_DROP = 12;
const MORALE_DROP_CEILING = 55;
const MORALE_GAP_DAYS = 14;

/** Promessa recém-quebrada e ainda sem conversa. */
const brokenPromise = (state: FmCareerState, playerId: string) => getDepth(state).promises.find((p) =>
  p.playerId === playerId && p.status === 'QUEBRADA' && !p.arcId && (p.closedAbsWeek ?? 0) >= absWeek(state) - 1
  && !getDiary(state).events.some((e) => e.ref.kind === 'MORALE' && e.ref.promiseId === p.id));

function watchMorale(state: FmCareerState): FmCareerState {
  const { players } = getUserClub(state);
  const diary = getDiary(state);
  const same = players.length === Object.keys(diary.lastMorale).length && players.every((p) => diary.lastMorale[p.id] === p.morale);
  if (same && !getDepth(state).promises.some((p) => p.status === 'QUEBRADA' && brokenPromise(state, p.playerId))) return state;
  const armed: Record<string, boolean> = {};
  let next = state;
  const cases: { id: string; before: number; after: number; promiseId?: string }[] = [];
  for (const p of players) {
    const before = diary.lastMorale[p.id] ?? p.morale;
    const wasArmed = diary.moraleArmed[p.id] ?? p.morale >= MORALE_LOW;
    armed[p.id] = wasArmed || p.morale >= MORALE_RECOVERED;
    const promise = brokenPromise(state, p.id);
    const crossed = wasArmed && before >= MORALE_LOW && p.morale < MORALE_LOW;
    const plunged = before - p.morale >= MORALE_DROP && p.morale < MORALE_DROP_CEILING;
    const critical = before >= MORALE_CRITICAL && p.morale < MORALE_CRITICAL;
    if (!promise && !critical && (!(crossed || plunged) || onCooldown(state, `morale:${p.id}`))) continue;
    // Moral boa mesmo depois da quebra: fica o informe na caixa.
    if (p.morale >= MORALE_RECOVERED) continue;
    armed[p.id] = false;
    cases.push({ id: p.id, before, after: p.morale, ...(promise ? { promiseId: promise.id } : {}) });
  }
  next = withDiary(next, { moraleArmed: armed, lastMorale: Object.fromEntries(players.map((p) => [p.id, p.morale])) });
  for (const c of cases.sort((a, b) => Number(!!b.promiseId) - Number(!!a.promiseId) || a.after - b.after || byCode(a.id, b.id))) {
    const { id, ...rest } = c;
    const open = getDiary(next).events.find((e) => isPending(e) && e.ref.kind === 'MORALE' && e.ref.playerId === id);
    // Um caso por atleta: a causa nova entra no que já está aberto.
    if (open) next = updateDecision(next, open.id, { ref: { kind: 'MORALE', playerId: id, ...rest, before: open.ref.kind === 'MORALE' ? open.ref.before : rest.before } });
    else next = addNote(openDecision(setCooldown(next, `morale:${id}`, MORALE_GAP_DAYS), { kind: 'MORALE', playerId: id, ...rest }), { code: 'MORALE_DROP', refId: id, delta: rest.after - rest.before });
  }
  return next;
}

/** Cada dia parado conta de novo. */
const resume = ({ heldSince = 0, ...d }: FmDecision, today: number): FmDecision => ({
  ...d, ...(d.dueDay !== undefined && { dueDay: d.dueDay + today - heldSince }), ...(d.wakeDay !== undefined && { wakeDay: d.wakeDay + today - heldSince }),
});

/** Abre ou fecha a mesa, encerra o que outra tela já respondeu, o que venceu e o que perdeu a validade; depois olha a moral. */
export function syncDecisions(state: FmCareerState): FmCareerState {
  if (!state.diary) return state;
  const today = absDay(state);
  let next = syncDesk(dropGoneStories(state));
  for (const seen of state.diary.events) {
    if (!isPending(seen)) continue;
    if (isHeld(next, seen.ref)) {
      if (seen.heldSince === undefined) next = putDecision(next, { ...seen, heldSince: today });
      continue;
    }
    const d = seen.heldSince === undefined ? seen : resume(seen, today);
    if (d !== seen) next = putDecision(next, d);
    if (d.dueDay !== undefined && d.dueDay < today) {
      next = d.ref.kind === 'SALE' ? closeSaleOffer(next, d.id, 'EXPIRED', 'EXPIRED') : closeDecision(next, d.id, 'EXPIRED', 'EXPIRED');
      continue;
    }
    if (d.status === 'DEFERRED' && (d.wakeDay ?? 0) <= today) next = updateDecision(next, d.id, { status: 'OPEN' });
    if (sourceIsOpen(next, d.ref)) continue;
    const blocker = d.ref.kind === 'SALE' ? saleBlocker(next, d.ref) : null;
    // Partida aberta só congela o negócio.
    if (blocker === 'LIVE') continue;
    next = blocker ? closeSaleOffer(next, d.id, blocker, 'VOID') : closeDecision(next, d.id, 'ANSWERED');
  }
  return pruneDiary(watchMorale(next));
}

// ─── Respostas ───────────────────────────────────────────────────────────────

export type DecisionChoice =
  | 'ACCEPT' | 'DECLINE' | 'DEFER' | 'LAPSE'
  | 'TALK' | 'PROMISE' | 'KEEP'
  | 'DRILL' | 'REBOARD'
  | 'CONFIRM' | 'REST' | 'INTERNAL'
  | 'LET_GO' | 'HOLD' | 'SKIP';

export type DecisionResult = { state: FmCareerState; resultCode: string };

const TALK_MORALE = 3;

/** Alternativas que valem agora, na ordem em que a tela mostra. */
export function getDecisionChoices(state: FmCareerState, id: string): DecisionChoice[] {
  const d = findDecision(state, id);
  if (!d || !isPending(d) || !sourceIsOpen(state, d.ref)) return [];
  switch (d.ref.kind) {
    case 'SALE': return absDay(state) < d.dueDay! ? ['ACCEPT', 'DECLINE', ...(d.status === 'OPEN' ? ['DEFER' as const] : [])] : ['ACCEPT', 'DECLINE', 'LAPSE'];
    case 'MORALE': return ['TALK', ...(makePlayerPromise(state, d.ref.playerId, 'TITULAR_FIXO') !== state ? ['PROMISE' as const] : []), 'KEEP'];
    case 'DRAW': return ['CONFIRM'];
    case 'TRAINING': {
      const block = getWeeklySchedule(state).blocks[d.ref.block];
      return [...(trainingNeed(state)?.invalidOpponent ? [] : ['CONFIRM' as const]), ...(block.opponentId && d.ref.cause !== 'DATE' ? ['INTERNAL' as const] : []), 'REST'];
    }
    case 'REST': return ['REST', 'CONFIRM'];
    case 'CONTRACT': return ['LET_GO'];
    case 'WAR': return ['HOLD'];
    case 'REVIEW': return ['DRILL', ...(boardFix(state, d.ref.topic, topicMatch(state, d.ref.topic)!.mapId) ? ['REBOARD' as const] : []), 'TALK', 'SKIP'];
    default: return ['SKIP'];
  }
}

/** Desiste de uma venda que está à mesa. Se a proposta já tinha caído, só encerra a conversa. */
export function leaveSaleTable(state: FmCareerState, tableId: string): FmCareerState {
  const table = openTables(state).find((t) => t.id === tableId && t.kind === 'VENDA');
  if (!table?.decisionId) return state;
  const next = resolveDecision(state, table.decisionId, 'DECLINE').state;
  const offer = findDecision(next, table.decisionId);
  return offer && isPending(offer) ? next : endSaleTalk(next, table.decisionId, 'ESFRIOU');
}

/** Responde uma vez. Escolha inválida, item fechado ou repetido devolve a mesma referência. */
export function resolveDecision(state: FmCareerState, id: string, choice: DecisionChoice): DecisionResult {
  const d = findDecision(state, id);
  const same = (resultCode: string): DecisionResult => ({ state, resultCode });
  if (!d) return same('NOT_FOUND');
  if (!isPending(d)) return same(d.outcome ?? d.status);
  if (d.dueDay !== undefined && d.dueDay < absDay(state)) return same('EXPIRED');
  if (d.ref.kind === 'SALE') {
    const blocker = saleBlocker(state, d.ref);
    if (blocker && isPaused(blocker)) return same(blocker);
    if (blocker) return { state: closeSaleOffer(state, id, blocker, 'VOID'), resultCode: 'WITHDRAWN' };
  }
  if (!getDecisionChoices(state, id).includes(choice)) return same('UNAVAILABLE');
  const done = (next: FmCareerState, resultCode: string): DecisionResult => ({ state: syncDecisions(closeDecision(next, id, resultCode)), resultCode });
  switch (choice) {
    case 'ACCEPT': return { state: syncDecisions(sellPlayer(state, id)), resultCode: 'SOLD' };
    case 'DECLINE': return { state: refuseSale(state, id, 'DECLINED'), resultCode: 'DECLINED' };
    case 'LAPSE': return { state: refuseSale(state, id, 'LAPSED'), resultCode: 'LAPSED' };
    case 'DEFER': return { state: updateDecision(state, id, { status: 'DEFERRED', wakeDay: d.dueDay! }), resultCode: 'DEFERRED' };
    case 'DRILL': case 'REBOARD':
      return d.ref.kind === 'REVIEW' ? done(openWorkPlan(state, d.ref.topic, choice === 'DRILL' ? 'DRILL' : 'BOARD'), choice === 'DRILL' ? 'DRILLED' : 'REBOARDED') : same('UNAVAILABLE');
    case 'TALK': {
      if (d.ref.kind === 'REVIEW') return done(openWorkPlan(state, d.ref.topic, 'TALK'), 'WORK_TALKED');
      const playerId = d.ref.kind === 'MORALE' ? d.ref.playerId : '';
      return done(updateUserPlayers(state, (p) => (p.id === playerId ? { ...p, morale: Math.min(100, p.morale + TALK_MORALE) } : p)), 'TALKED');
    }
    case 'PROMISE': return done(makePlayerPromise(state, d.ref.kind === 'MORALE' ? d.ref.playerId : '', 'TITULAR_FIXO'), 'PROMISED');
    case 'KEEP': return done(state, 'KEPT');
    case 'CONFIRM': return done(state, d.ref.kind === 'REST' ? 'WORKED' : 'CONFIRMED');
    case 'REST': return done(d.ref.kind === 'TRAINING' ? setTrainingBlock(state, d.ref.block, { kind: 'DESCANSO' }) : grantRest(state), d.ref.kind === 'REST' ? 'REST_GRANTED' : 'RESTED');
    case 'INTERNAL': {
      if (d.ref.kind !== 'TRAINING') return same('UNAVAILABLE');
      const block = getWeeklySchedule(state).blocks[d.ref.block];
      return done(setTrainingBlock(state, d.ref.block, { kind: 'SCRIM', mapId: block.mapId ?? state.selectedMapId }), 'INTERNAL');
    }
    case 'LET_GO': return done(state, 'LET_GO');
    case 'HOLD': return done(state, 'HELD');
    case 'SKIP': return done(state, d.ref.kind === 'WEEK' || d.ref.kind === 'CUT' || d.ref.kind === 'SEASON' ? 'SEEN' : 'DISMISSED');
  }
}
