// A partida alimenta a semana: o que custou rounds vira treino, prancheta ou conversa, e o jogo seguinte diz se funcionou.
import type { LiveMatchState, MapId, MatchTopic, TopicTallies, TopicTally } from '../../types.ts';
import { imagineFacts, matchCauses, mergeTallies, tallyRounds } from '../matchCauses.ts';
import type { MatchCause } from '../matchCauses.ts';
import { rivalLean } from './demo.ts';
import { growPairs } from './depth/lockerRoom.ts';
import { getMapPlaybook, setMapPlaybook } from './depth/playbook.ts';
import { withDepth } from './depth/state.ts';
import { getWeeklySchedule } from './depth/staff.ts';
import type { MapPlaybookChange, TrainingBlockKind, WeekBlocks } from './depth/types.ts';
import { addNote, getDiary, MATCH_DAY, trainedDays } from './diary.ts';
import { quickRounds } from './quickMatch.ts';
import { absWeek, getUserClub, rngFor, startersOf, updateUserPlayers } from './shared.ts';
import type { FmCareerState, FmMapResult, FmMatchRecord, FmWorkAnswer, FmWorkPlan, FmWorkResult } from './types.ts';

/** Bloco da agenda que ataca cada situação. */
export const TOPIC_BLOCK: Record<MatchTopic, TrainingBlockKind> = {
  RETAKE: 'RETAKE', POSTPLANT: 'RETAKE', EXECUTE: 'UTILITARIO', SITE_A: 'SCRIM', SITE_B: 'SCRIM', OPENING: 'AIM_DM', TRADES: 'SCRIM', ANTI_ECO: 'DEMO_REVIEW',
};
/** Parte do trabalho cheio que cada resposta entrega. A prancheta também muda onde o time joga, e a conversa mexe na moral. */
const ANSWER_SHARE: Record<FmWorkAnswer, number> = { DRILL: 1, BOARD: 0.6, TALK: 0.5 };
/** Terça e quinta, quando a semana inteira está livre. */
const DRILL_DAYS = [1, 3];
const TALK_MORALE = 6;
/** Sem a situação voltar a aparecer, o plano caduca. */
const PLAN_WEEKS = 6;
/** Casos com o trabalho valendo para dar um veredito. Menos que isso soma com o próximo jogo. */
export const MIN_TEST = 5;
/** Diferença de aproveitamento que conta como mudança. */
const CHANGED = 0.08;

// ─── Leitura ─────────────────────────────────────────────────────────────────

const weekRecords = (state: FmCareerState) => state.matchHistory.filter((m) => m.season === state.season && m.week === state.week);

/** Causas da semana, da pior à menos ruim, somando os jogos que ela teve. */
export const weekCauses = (state: FmCareerState): MatchCause[] => matchCauses(mergeTallies(weekRecords(state).map((m) => m.tallies ?? {})));

/** O assunto que a comissão leva para o domingo. null quando nada saiu do normal. */
export function reviewTopic(state: FmCareerState): { matchId: string; cause: MatchCause } | null {
  const [last] = weekRecords(state);
  const [cause] = weekCauses(state);
  return last && cause ? { matchId: last.id, cause } : null;
}

/** O jogo da semana em que o assunto mais pesou: é o mapa dele que o trabalho ataca. */
export const topicMatch = (state: FmCareerState, topic: MatchTopic): FmMatchRecord | undefined => weekRecords(state).filter((m) => m.tallies?.[topic])
  .sort((a, b) => rate(a.tallies![topic]!) - rate(b.tallies![topic]!))[0] ?? state.matchHistory[0];

/** Quem mais precisa da conversa: o menor rating do time na última partida, ou o titular de moral mais baixa. */
export function reviewPlayerId(state: FmCareerState): string {
  const starters = startersOf(getUserClub(state));
  const report = state.quickMatch?.matchId === state.matchHistory[0]?.id ? state.quickMatch : null;
  const lines = (report?.lines ?? []).filter((l) => starters.some((p) => p.id === l.playerId));
  return lines.length ? lines.reduce((a, b) => (b.rating < a.rating ? b : a)).playerId : starters.reduce((a, b) => (b.morale < a.morale ? b : a)).id;
}

/** O que muda no livro daquele mapa para atacar o problema. null quando o livro já está assim. */
export function boardFix(state: FmCareerState, topic: MatchTopic, mapId: MapId): MapPlaybookChange | null {
  const book = getMapPlaybook(state, mapId);
  const attack = (first: typeof book.trSetup, second: typeof book.trSetup): MapPlaybookChange => ({ trSetup: book.trSetup === first ? second : first });
  switch (topic) {
    case 'RETAKE': return book.ctSetup === 'RETAKE_HEAVY' ? null : { ctSetup: 'RETAKE_HEAVY' };
    case 'SITE_A': case 'SITE_B': {
      const [site, other] = topic === 'SITE_A' ? ['A', 'B'] as const : ['B', 'A'] as const;
      const holder = startersOf(getUserClub(state)).find((p) => p.role === 'ANCHOR')?.id;
      // Quem segura melhor vai para o bomb que caiu. Se já está lá, falta saber antes por onde eles vêm.
      if (holder && book.ctAnchors[site] !== holder) {
        const left = book.ctAnchors[other] === holder ? book.ctAnchors[site] : book.ctAnchors[other];
        return { ctAnchors: { ...book.ctAnchors, [site]: holder, [other]: left }, ...(book.ctSetup === 'RETAKE_HEAVY' && { ctSetup: '2-1-2' as const }) };
      }
      return book.ctSetup === 'AGGRESSIVE_INFO' ? null : { ctSetup: 'AGGRESSIVE_INFO' };
    }
    case 'OPENING': return book.ctSetup === '1-3-1' ? null : { ctSetup: '1-3-1' };
    case 'TRADES': return book.trSetup === 'FAST_EXEC' ? null : { trSetup: 'FAST_EXEC' };
    case 'EXECUTE': return attack('SPLIT_MID', 'FAST_EXEC');
    case 'POSTPLANT': return attack('DEFAULT_CONTROL', 'LURK_PRESSURE');
    case 'ANTI_ECO': return { antiEco: book.antiEco === 'DISTANCIA' ? 'UTILITARIA_PESADA' : 'DISTANCIA' };
  }
}

/** Dias da agenda que o treino do assunto ocupa: os próximos dois livres, ou terça e quinta da semana que vem. */
export function drillDays(state: FmCareerState): number[] {
  const { day } = getDiary(state);
  if (day >= MATCH_DAY || state.lastMatchAbsWeek === absWeek(state)) return DRILL_DAYS;
  const free = [0, 1, 2, 3, 4].filter((d) => d >= day && !(trainedDays(state) & (1 << d)));
  return DRILL_DAYS.every((d) => free.includes(d)) ? DRILL_DAYS : free.slice(0, 2);
}

// ─── Resposta ────────────────────────────────────────────────────────────────

/** Devolve à agenda os dias que o plano tinha tomado, se ninguém mexeu neles depois. */
function releaseSchedule(state: FmCareerState): FmCareerState {
  const plan = state.workPlan;
  if (!plan?.schedule) return state;
  const now = getWeeklySchedule(state);
  const { blocks, days } = plan.schedule;
  const kind = TOPIC_BLOCK[plan.topic];
  return withDepth({ ...state, workPlan: { ...plan, schedule: undefined } }, {
    schedule: { ...now, blocks: now.blocks.map((b, i) => (days.includes(i) && b.kind === kind ? blocks[i] : b)) as WeekBlocks },
  });
}

/** Marca o trabalho da semana. Um por vez: o novo toma o lugar do que ainda esperava teste. */
export function openWorkPlan(input: FmCareerState, topic: MatchTopic, answer: FmWorkAnswer): FmCareerState {
  const last = topicMatch(input, topic);
  const before = mergeTallies(weekRecords(input).map((m) => m.tallies ?? {}))[topic] ?? last?.tallies?.[topic];
  if (!last || !before) return input;
  const state = releaseSchedule(input);
  const plan: FmWorkPlan = { topic, answer, before, opponentId: last.opponentId, mapId: last.mapId, openedAbsWeek: absWeek(state) };
  if (answer === 'BOARD') {
    const fix = boardFix(state, topic, last.mapId);
    const next = fix ? setMapPlaybook(state, last.mapId, fix) : state;
    return next === state ? input : { ...next, workPlan: plan };
  }
  if (answer === 'TALK') {
    const playerId = reviewPlayerId(state);
    const talked = updateUserPlayers(state, (p) => (p.id === playerId ? { ...p, morale: Math.min(100, p.morale + TALK_MORALE) } : p));
    return { ...growPairs(talked, startersOf(getUserClub(talked)).map((p) => p.id), 2), workPlan: { ...plan, playerId } };
  }
  const now = getWeeklySchedule(state);
  const days = drillDays(state);
  const kind = TOPIC_BLOCK[topic];
  if (!days.length) return input;
  const block = { kind, ...(kind === 'SCRIM' || kind === 'UTILITARIO' ? { mapId: last.mapId } : {}) };
  return withDepth({ ...state, workPlan: { ...plan, schedule: { days, blocks: now.blocks } } }, {
    schedule: { ...now, active: true, blocks: now.blocks.map((b, i) => (days.includes(i) ? { ...block } : b)) as WeekBlocks },
  });
}

/** Desiste do plano e devolve a agenda. */
export const dropWorkPlan = (state: FmCareerState): FmCareerState => (state.workPlan ? { ...releaseSchedule(state), workPlan: null } : state);

// ─── Na partida ──────────────────────────────────────────────────────────────

/** O treino marcado já aconteceu? Conversa e prancheta valem na hora. */
export function isPlanReady(state: FmCareerState, plan: FmWorkPlan): boolean {
  if (plan.answer !== 'DRILL') return true;
  const kind = TOPIC_BLOCK[plan.topic];
  return absWeek(state) > plan.openedAbsWeek + 1 || (getDiary(state).weekTraining?.weekAbs === absWeek(state) && getDiary(state).weekTraining!.applied.some((b) => b.kind === kind));
}

/** O assunto que o trabalho da semana leva para este mapa, e que parte do trabalho cheio ele entrega. */
export function planFocus(state: FmCareerState, mapId: MapId): { topic: MatchTopic; share: number } | null {
  const plan = state.workPlan;
  if (!plan || !isPlanReady(state, plan) || (plan.answer === 'BOARD' && plan.mapId !== mapId)) return null;
  return { topic: plan.topic, share: ANSWER_SHARE[plan.answer] };
}

const rate = ({ won, total }: TopicTally) => won / total;

/** Os rounds de um mapa sem 3D, coerentes com o placar, o treino da semana e o lado para onde o rival pende. */
export const imaginedRounds = (state: FmCareerState, mapId: MapId, map: Pick<FmMapResult, 'rounds' | 'reasons'>, id: string) => {
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId);
  return imagineFacts(quickRounds(map), rngFor(state, `causas-${id}`), planFocus(state, mapId)?.topic, rival && rivalLean(state, rival, mapId).attackA);
};

/** As situações de um mapa: as que aconteceram no 3D ou, sem ele, as que cabem naquela sequência de rounds. */
export const tallyMap = (state: FmCareerState, mapId: MapId, map: Pick<FmMapResult, 'rounds' | 'reasons'>, id: string, log?: LiveMatchState['roundLog']): TopicTallies | undefined =>
  tallyRounds(log ?? imaginedRounds(state, mapId, map, id)) ?? undefined;

/**
 * Conta a série recém-gravada: guarda as situações no registro e, se havia um trabalho em teste, dá o veredito pelos
 * mapas em que ele valia. before é o save na hora do jogo.
 */
export function reviewMatch(before: FmCareerState, state: FmCareerState, maps: FmMapResult[]): FmCareerState {
  const [record] = state.matchHistory;
  const known = maps.filter((m) => m.tallies);
  if (!record || state.quickMatch?.matchId !== record.id || !known.length) return state;
  const tallies = mergeTallies(known.map((m) => m.tallies!));
  const save = (change: Partial<FmMatchRecord>) => [{ ...record, tallies, ...change }, ...state.matchHistory.slice(1)];
  const plan = state.workPlan;
  const tested = plan ? known.filter((m) => planFocus(before, m.mapId)?.topic === plan.topic).map((m) => m.tallies!) : [];
  const after = plan && mergeTallies([...tested, ...(plan.after ? [{ [plan.topic]: plan.after }] : [])])[plan.topic];
  if (!plan || !tested.length || !after) return { ...state, matchHistory: save({}) };
  if (after.total < MIN_TEST) return { ...state, workPlan: { ...plan, after }, matchHistory: save({}) };
  const gain = rate(after) - rate(plan.before);
  const verdict: FmWorkResult['verdict'] = gain > CHANGED ? 'BETTER' : gain < -CHANGED ? 'WORSE' : 'SAME';
  const { topic, answer, opponentId } = plan;
  const settled = dropWorkPlan({ ...state, matchHistory: save({ work: { topic, answer, opponentId, before: plan.before, after, verdict } }) });
  // Ver o treino render dá confiança ao vestiário.
  const next = verdict === 'BETTER' ? updateUserPlayers(settled, (p) => ({ ...p, morale: Math.min(100, p.morale + 2) })) : settled;
  return addNote(next, { code: `WORK_${verdict}`, refId: topic });
}

/** Fim da semana: plano que nunca encontrou a situação sai da frente. */
export const expireWorkPlan = (state: FmCareerState): FmCareerState =>
  (state.workPlan && absWeek(state) - state.workPlan.openedAbsWeek >= PLAN_WEEKS ? dropWorkPlan(state) : state);
