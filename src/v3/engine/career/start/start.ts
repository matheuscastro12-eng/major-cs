// As primeiras semanas contadas como história: dois titulares brigam no primeiro treino, e cada passo para consertar o time
// apresenta uma parte do jogo. Nada aqui é de mentira: a briga tira entrosamento, a saída devolve, e cada capítulo só fecha
// quando a pessoa usou de verdade a parte que ele mostra.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { hash01, getDepth, withDepth } from '../depth/state.ts';
import { chemOf } from '../chem/chem.ts';
import { callLevel, nextLesson } from '../callDrill.ts';
import { demoSessionsLeft, getHiddenVices } from '../depthMechanics.ts';
import { growBlocker, growPlans } from '../depth/growPlan.ts';
import { affinityOf, growPairs, pairKey, pairsOf } from '../depth/lockerRoom.ts';
import { getWeeklySchedule } from '../depth/staff.ts';
import { absDay, getDiary, MATCH_DAY } from '../diary.ts';
import { outingBlock, outingForecast, outingToll, STAFF_SCORE, suggestGuests } from '../offgame/outings.ts';
import type { OutingDay, OutingId, OutingPlan } from '../offgame/types.ts';
import { getRoom } from '../scrim/groups.ts';
import { openScrimDays } from '../scrim/room.ts';
import { absWeek, getUserClub, isBuilding, startersOf, updateUserPlayers } from '../shared.ts';
import { addEffect } from '../story/effects.ts';
import { frictionOf } from '../story/people.ts';
import type { FmCareerState } from '../types.ts';
import { CHAPTERS } from './types.ts';
import type { ChapterEnd, ChapterId, ChapterMark, ClashCode, StartStory } from './types.ts';

/** O que a briga tira da dupla, em entrosamento e em moral de cada um. */
export const CLASH_TOLL = { pair: 8, morale: 3 } as const;
/** O que as pazes devolvem: a conversa na sala, a saída com a comissão e o quanto a nota do minigame soma. */
export const PEACE = { talk: 6, outing: 10, score: 8 } as const;
/** A dupla que se acertou: pontos em campo e semanas. */
export const DUO = { pp: 1.5, weeks: 6, up: 5 } as const;
/** Semanas depois do começo em que cada capítulo pode abrir. */
const AFTER: Record<ChapterId, number> = { BRIGA: 0, CHAMADA: 0, ESTREIA: 0, VIDEO: 0, TREINO: 1, PLANO: 1, BASE: 2, DUPLA: 2 };

export const startOf = (state: FmCareerState): StartStory | undefined => getDepth(state).start;
const put = (state: FmCareerState, change: Partial<StartStory>): FmCareerState => withDepth(state, { start: { ...startOf(state)!, ...change } });
const markOf = (start: StartStory, id: ChapterId) => start.marks.find((m) => m.id === id);

/** Os dois da briga, se ainda estão no elenco. */
export function startPair(state: FmCareerState): [RealPlayer, RealPlayer] | null {
  const start = startOf(state);
  if (!start) return null;
  const { players } = getUserClub(state);
  const [a, b] = start.pair.map((id) => players.find((p) => p.id === id));
  return a && b ? [a, b] : null;
}

// ─── A briga ─────────────────────────────────────────────────────────────────

function clashOf(state: FmCareerState, a: RealPlayer, b: RealPlayer): { pair: [string, string]; clash: ClashCode } {
  const with_ = (role: RealPlayer['role']) => (a.role === role ? [b, a] : b.role === role ? [a, b] : null);
  const igl = with_('IGL'), awp = with_('AWP');
  const luck = hash01(`${state.matchSalt ?? ''}-${state.userClubId}-${pairKey(a.id, b.id)}-briga`);
  const ids = ([x, y]: RealPlayer[]): [string, string] => [x.id, y.id];
  if (igl) return { pair: ids(igl), clash: 'CALL' };
  if (awp) return { pair: ids(awp), clash: 'AWP' };
  return { pair: luck < 0.5 ? [a.id, b.id] : [b.id, a.id], clash: hash01(`${luck}`) < 0.5 ? 'FLASH' : 'ATRASO' };
}

/** Só a primeira carreira de verdade: clube novo, ninguém jogou ainda, e o quinteto está completo. */
const canOpen = (state: FmCareerState): boolean =>
  !startOf(state) && !state.fired && !state.past?.length && state.season === 1 && !state.matchHistory.length && !state.liveMatch && !isBuilding(state) && startersOf(getUserClub(state)).length === 5;

/** Abre a história: a dupla que menos se dá discute, e os dois sentem. */
export function openStart(state: FmCareerState): FmCareerState {
  if (!canOpen(state)) return state;
  const [[a, b]] = pairsOf(startersOf(getUserClub(state)))
    .map((pair) => ({ pair, heat: frictionOf(...pair) - affinityOf(state, ...pair) / 200 })).sort((x, y) => y.heat - x.heat || (x.pair[0].id < y.pair[0].id ? -1 : 1)).map((x) => x.pair);
  const { pair, clash } = clashOf(state, a, b);
  const hurt = updateUserPlayers(growPairs(state, pair, -CLASH_TOLL.pair), (p) => (pair.includes(p.id) ? { ...p, morale: Math.max(0, p.morale - CLASH_TOLL.morale) } : p));
  return withDepth(hurt, { start: { pair, clash, from: absWeek(state), low: Math.round(affinityOf(hurt, a, b)), marks: [], open: 'BRIGA' } });
}

/** As pazes: a dupla recupera entrosamento, e a moral que a briga levou volta. */
const makePeace = (state: FmCareerState, by: number): FmCareerState => {
  const { pair } = startOf(state)!;
  return updateUserPlayers(growPairs(state, pair, by), (p) => (pair.includes(p.id) ? { ...p, morale: Math.min(100, p.morale + CLASH_TOLL.morale) } : p));
};
const duoNow = (state: FmCareerState): number => { const duo = startPair(state); return duo ? Math.round(affinityOf(state, ...duo)) : 0; };

export interface PeaceOffer { plan: OutingPlan; costK: number; fatigue: number; /** Até quanto o entrosamento da dupla chega. */ best: number }
/** A saída que cabe hoje, com os dois na lista: o boliche ou, se não der, a próxima da fila. null: hoje não dá. */
export function peaceOuting(state: FmCareerState): PeaceOffer | null {
  const start = startOf(state), duo = startPair(state);
  if (!start || !duo) return null;
  const day = getDiary(state).day as OutingDay;
  for (const what of ['boliche', 'churrasco', 'cartas'] as OutingId[]) {
    const five = suggestGuests(state, what), ids = [...new Set([...start.pair, ...five])].slice(0, 5);
    if (outingBlock(state, what, ids, day)) continue;
    const plan: OutingPlan = { absWeek: absWeek(state), day, what, ids }, { costK, fatigue } = outingToll(state, what, ids.length, day);
    return { plan, costK, fatigue, best: Math.round(affinityOf(growPairs(state, start.pair, PEACE.outing + PEACE.score), ...duo) + outingForecast(state, plan).best) };
  }
  return null;
}
/** Quanto a conversa na sala rende. */
export const talkResult = (state: FmCareerState): number => { const duo = startPair(state); return duo ? Math.round(affinityOf(growPairs(state, startOf(state)!.pair, PEACE.talk), ...duo)) : 0; };
/** Chama os dois para conversar: na hora, sem custo, e rende menos que a saída. */
export function talkItOut(state: FmCareerState): FmCareerState {
  if (startOf(state)?.open !== 'BRIGA' || startOf(state)?.off || !startPair(state)) return state;
  const was = duoNow(state), next = makePeace(state, PEACE.talk);
  return mark(next, 'BRIGA', 'CONVERSA', { was, now: duoNow(next) });
}

// ─── O que fecha cada capítulo ───────────────────────────────────────────────

type Done = { end: ChapterEnd; facts?: ChapterMark['facts'] };
const nickOf = (state: FmCareerState, id: string) => getUserClub(state).players.find((p) => p.id === id)?.nick;

/** Quem fica depois do treino: o mais novo dos dois, ou o titular que ainda tem mais a crescer. */
export function pupilOf(state: FmCareerState): RealPlayer | null {
  const room = (p: RealPlayer) => (growBlocker(state, p.id, 'MIRA') || p.loan ? -1 : p.potential - p.overall);
  const [duo] = [...(startPair(state) ?? [])].filter((p) => room(p) > 0).sort((a, b) => a.age - b.age);
  const [other] = startersOf(getUserClub(state)).filter((p) => room(p) >= 0).sort((a, b) => room(b) - room(a));
  return duo ?? other ?? null;
}
/** O nome da base com mais teto. */
export const kidOf = (state: FmCareerState) => [...state.academy].sort((a, b) => b.potential - a.potential)[0] ?? null;

/** O que já aconteceu no save que encerra o capítulo. null: ainda não. */
const DONE: Record<ChapterId, (state: FmCareerState, start: StartStory) => Done | null> = {
  BRIGA: (state, { pair, from }) => {
    const night = chemOf(state).nights.find((n) => n.absWeek >= from && pair.every((id) => n.ids.includes(id)));
    return night ? { end: night.twist?.pair?.every((id) => pair.includes(id)) ? 'DE_NOVO' : 'SAIDA', facts: { what: night.what, score: night.score ?? STAFF_SCORE } } : null;
  },
  CHAMADA: (state) => {
    const { blocks } = getWeeklySchedule(state), key = blocks.find((b) => b.callId)?.callId;
    return key ? { end: 'FEITO', facts: { key, was: Math.round(callLevel(state, key)), now: nextLesson(state, key) } } : null;
  },
  ESTREIA: (state, { pair }) => {
    const first = state.matchHistory.at(-1);
    return first ? { end: first.result === 'V' ? 'VENCEU' : 'PERDEU', facts: { score: `${first.scoreUser}–${first.scoreOpponent}`, rival: first.opponentName, trades: chemOf(state).field?.trades[pairKey(...pair)] ?? 0 } } : null;
  },
  VIDEO: (state, { from }) => {
    const { sessionsAbsWeek, sessionsUsed, revealed } = state.demoRoom;
    if (!sessionsUsed || sessionsAbsWeek < from) return null;
    const vice = [state.nextOpponentId, state.userClubId].flatMap((id) => state.clubs.find((c) => c.id === id) ?? []).flatMap((c) => getHiddenVices(c, state.season, state)).find((v) => v.id === revealed[0]);
    return { end: 'FEITO', facts: { what: vice?.title ?? '' } };
  },
  TREINO: (state) => {
    // Só o que foi combinado no grupo: o treino de terça que já vinha na agenda não conta.
    const date = getRoom(state).dates.at(-1), club = date && state.clubs.find((c) => c.id === date.clubId);
    return club ? { end: 'FEITO', facts: { club: club.name } } : null;
  },
  PLANO: (state) => {
    const [plan] = growPlans(state), nick = plan && nickOf(state, plan.playerId);
    return nick ? { end: 'FEITO', facts: { nick, weeks: plan.weeks } } : null;
  },
  BASE: (state) => {
    const { academyFocus, academyLoans } = getDepth(state), id = academyFocus?.prospectId ?? academyLoans[0]?.prospectId;
    const kid = id && state.academy.find((p) => p.id === id);
    return kid ? { end: 'FEITO', facts: { nick: kid.nick } } : null;
  },
  DUPLA: (state, { low }) => (startPair(state) ? { end: duoNow(state) >= low + DUO.up ? 'UNIDOS' : 'FRIOS', facts: { was: low, now: duoNow(state) } } : { end: 'PULOU' }),
};

/** Há o que fazer neste capítulo hoje? */
const READY: Record<ChapterId, (state: FmCareerState) => boolean> = {
  BRIGA: (state) => !!startPair(state),
  CHAMADA: () => true,
  ESTREIA: () => true,
  VIDEO: (state) => state.matchHistory.length > 0 && !!state.nextOpponentId && getDiary(state).day <= MATCH_DAY && demoSessionsLeft(state) > 0,
  TREINO: (state) => openScrimDays(state).length > 0,
  PLANO: (state) => !!pupilOf(state),
  BASE: (state) => !!kidOf(state) && !getDepth(state).academyFocus,
  DUPLA: () => true,
};

// ─── O andamento ─────────────────────────────────────────────────────────────

const mark = (state: FmCareerState, id: ChapterId, end: ChapterEnd, facts: ChapterMark['facts'] = {}, seen = false): FmCareerState =>
  put(state, { open: null, marks: [...startOf(state)!.marks, { id, end, absDay: absDay(state), facts, ...(seen && { seen: true as const }) }] });

/** O próximo capítulo com o que fazer hoje. O último só vem quando os outros acabaram. */
function nextOf(state: FmCareerState, start: StartStory): ChapterId | null {
  const left = CHAPTERS.filter((id) => !markOf(start, id)), weeks = absWeek(state) - start.from;
  return left.find((id) => weeks >= AFTER[id] && (id !== 'DUPLA' || left.length === 1) && READY[id](state)) ?? null;
}

/**
 * Põe a história em dia com o que aconteceu no save. O capítulo que estava aberto fecha com desfecho para ler; o que a pessoa
 * já descobriu sozinha fecha calado. Sem nada a mudar, devolve o mesmo estado.
 */
export function syncStart(input: FmCareerState): FmCareerState {
  // Quem montou o elenco do zero ganha a história no dia em que os cinco fecham.
  let state = input.rebuild?.done !== undefined ? openStart(input) : input;
  if (!startOf(state) || startOf(state)!.off) return state;
  if (!startPair(state) && !markOf(startOf(state)!, 'BRIGA')) state = mark(state, 'BRIGA', 'PULOU', {}, true);
  state = closeDone(state);
  const start = startOf(state)!, open = start.marks.some((m) => !m.seen) ? null : nextOf(state, start);
  if (open === start.open) return state;
  // O último capítulo é só o balanço: abre já com o desfecho.
  return open === 'DUPLA' ? closeDone(put(state, { open })) : put(state, { open });
}
/** Encerra o que já aconteceu. Só o capítulo aberto deixa desfecho para ler. */
function closeDone(input: FmCareerState): FmCareerState {
  let state = input;
  const { open } = startOf(state)!;
  for (const id of CHAPTERS) {
    const start = startOf(state)!;
    if (markOf(start, id) || (id === 'DUPLA' && open !== 'DUPLA')) continue;
    const done = DONE[id](state, start);
    if (!done) continue;
    let facts = done.facts;
    if (id === 'BRIGA') {
      state = makePeace(state, PEACE.outing + PEACE.score * Number(done.facts!.score));
      facts = { what: done.facts!.what, was: start.low, now: duoNow(state) };
    }
    if (done.end === 'UNIDOS') state = addEffect(state, { kind: 'CAMPO', code: 'DUPLA', value: DUO.pp, arcId: 'comeco' }, DUO.weeks);
    state = mark(state, id, done.end, facts, id !== open || done.end === 'PULOU');
  }
  return state;
}

export interface StartChapter {
  id: ChapterId;
  /** De 1 a total. */
  n: number;
  total: number;
  /** O desfecho por ler. Sem ele, o capítulo espera a pessoa. */
  mark?: ChapterMark;
}
/** O que a história mostra hoje. null: não há, acabou, ou o próximo capítulo ainda não chegou. */
export function startChapter(input: FmCareerState): StartChapter | null {
  const state = syncStart(input), start = startOf(state);
  if (!start || start.off) return null;
  const unread = start.marks.find((m) => !m.seen), id = unread?.id ?? start.open;
  return id && { id, n: CHAPTERS.indexOf(id) + 1, total: CHAPTERS.length, ...(unread && { mark: unread }) };
}
/** Leu o desfecho: a história anda. */
export function turnPage(input: FmCareerState): FmCareerState {
  const state = syncStart(input), start = startOf(state);
  if (!start?.marks.some((m) => !m.seen)) return state;
  const first = start.marks.findIndex((m) => !m.seen);
  return syncStart(put(state, { marks: start.marks.map((m, i) => (i === first ? { ...m, seen: true as const } : m)) }));
}
/** Passa o capítulo sem fazer. Quem deixou a briga para lá fica com o que ela tirou. */
export function skipChapter(input: FmCareerState): FmCareerState {
  const state = syncStart(input), now = startChapter(state);
  return now && !now.mark ? syncStart(mark(state, now.id, 'PULOU', {}, true)) : state;
}
/** Dispensa a história inteira. A briga que ninguém resolveu, a comissão resolve. */
export function leaveStart(input: FmCareerState): FmCareerState {
  const state = syncStart(input), start = startOf(state);
  if (!start || start.off) return state;
  return put(markOf(start, 'BRIGA') || !startPair(state) ? state : makePeace(state, PEACE.talk), { off: true });
}
