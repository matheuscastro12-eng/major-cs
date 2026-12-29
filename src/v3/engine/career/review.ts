// A partida alimenta a semana: o que custou rounds vira treino, prancheta ou conversa, e o jogo seguinte diz se funcionou.
import { weightedIndex } from '../../../engine/rng.ts';
import type { PlayKind } from '../../data/plays.ts';
import type { LiveMatchState, MapId, MatchTopic, PlayMastery, PlayRun, Side, TopicTallies, TopicTally } from '../../types.ts';
import { TELLS_AFTER } from '../coach.ts';
import { imagineFacts, matchCauses, mergeTallies, tallyRounds } from '../matchCauses.ts';
import type { MatchCause } from '../matchCauses.ts';
import { rivalLean } from './demo.ts';
import { growPairs } from './depth/lockerRoom.ts';
import { callOdds } from '../playMemory.ts';
import { CRAFT } from '../plays.ts';
import { playOf } from './depth/ownPlays.ts';
import { ANTI_ECO_PROTOCOLS, BOOK_SIZE, cheapValues, getMapPlaybook, learnPlay, levelOf, setMapPlaybook, togglePlay } from './depth/playbook.ts';
import { round1, withDepth } from './depth/state.ts';
import { getWeeklySchedule } from './depth/staff.ts';
import type { AntiEcoProtocol, TrainingBlockKind, WeekBlocks } from './depth/types.ts';
import { addNote, freeDays, getDiary, MATCH_DAY, stampPrep, trainedDays } from './diary.ts';
import { LEVEL_PP } from './playCards.ts';
import type { PlayOn } from './playCards.ts';
import { bookShare, playsAgainst } from './prepCards.ts';
import { quickRounds } from './quickMatch.ts';
import { returnDays } from './scrim/room.ts';
import { absWeek, getUserClub, mean, rngFor, startersOf, updateUserPlayers } from './shared.ts';
import type { FmCareerState, FmMapResult, FmMatchRecord, FmWorkAnswer, FmWorkPlan, FmWorkResult } from './types.ts';

/** Bloco da agenda que ataca cada situação. */
export const TOPIC_BLOCK: Record<MatchTopic, TrainingBlockKind> = {
  RETAKE: 'RETAKE', POSTPLANT: 'RETAKE', EXECUTE: 'UTILITARIO', SITE_A: 'SCRIM', SITE_B: 'SCRIM', OPENING: 'AIM_DM', TRADES: 'SCRIM', ANTI_ECO: 'DEMO_REVIEW',
};
/** Parte do trabalho cheio que cada resposta entrega. A prancheta também muda onde o time joga, e a conversa mexe na moral. */
export const ANSWER_SHARE: Record<FmWorkAnswer, number> = { DRILL: 1, BOARD: 0.4, TALK: 0.3 };
/** Terça e quinta, quando a semana inteira está livre. */
const DRILL_DAYS = [1, 3];
const TALK_MORALE = 6;
/** Relação que a conversa dá às duplas titulares. */
export const TALK_BOND = 2;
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

/** As jogadas que atacam cada problema, da que mais resolve à que menos resolve. */
const TOPIC_PLAYS: Record<Exclude<MatchTopic, 'ANTI_ECO'>, { side: Side; kinds: PlayKind[]; site?: 'A' | 'B' }> = {
  RETAKE: { side: 'CT', kinds: ['RETAKE'] }, SITE_A: { side: 'CT', kinds: ['STACK'], site: 'A' }, SITE_B: { side: 'CT', kinds: ['STACK'], site: 'B' },
  OPENING: { side: 'CT', kinds: ['HOLD', 'PUSH'] }, TRADES: { side: 'TR', kinds: ['EXEC', 'RUSH'] }, EXECUTE: { side: 'TR', kinds: ['SPLIT', 'EXEC'] }, POSTPLANT: { side: 'TR', kinds: ['DEFAULT', 'FAKE'] },
};
/** Quanto a reunião de domingo ensina da jogada que ela escolhe. */
const REVIEW_LESSON = 18;
/** Clubes perto no ranking: são eles que vêm pela frente. */
const FIELD_RANKS = 10;

export interface BoardFix {
  /** A jogada que o time ensaia no domingo, e a que sai do livro para ela entrar. */
  play?: string;
  out?: string;
  /** Contra eco, o protocolo que rende mais contra os times que vêm pela frente. */
  antiEco?: AntiEcoProtocol;
  /** Pontos a mais no round em que ela sai, ou nos rounds contra eco. */
  pp: number;
  /** Domínio da jogada antes e depois. */
  from: number;
  to: number;
}

/** O livro com a jogada ensaiada no domingo. A que menos rende daquele lado dá o lugar quando ele já está cheio. */
function rehearse(state: FmCareerState, playId: string): { state: FmCareerState; out?: string } {
  const play = playOf(state, playId)!;
  const learned = learnPlay(state, playId, REVIEW_LESSON);
  const book = getMapPlaybook(learned, play.mapId).plays[play.side];
  if (book.includes(playId)) return { state: learned };
  if (book.length < BOOK_SIZE[play.side].usual) return { state: togglePlay(learned, playId) };
  const out = playsAgainst(learned, null, play.mapId).filter((p) => book.includes(p.play.id)).reduce((x, y) => (y.pp < x.pp ? y : x)).play.id;
  return { state: togglePlay(togglePlay(learned, playId), out), out };
}

/** O que mexer no livro daquele mapa contra o problema. null quando o time já domina a jogada que o resolve. */
export function boardFix(state: FmCareerState, topic: MatchTopic, mapId: MapId): BoardFix | null {
  if (topic === 'ANTI_ECO') {
    const { vrsRank } = getUserClub(state);
    // O melhor protocolo depende de quem ataca do outro lado.
    const field = state.clubs.filter((c) => c.id !== state.userClubId && Math.abs(c.vrsRank - vrsRank) <= FIELD_RANKS);
    const read = (s: FmCareerState) => mean(field.map((c) => cheapValues(s, c, mapId).antiEco));
    const [best] = (Object.keys(ANTI_ECO_PROTOCOLS) as AntiEcoProtocol[]).map((antiEco) => ({ antiEco, pp: round1(read(setMapPlaybook(state, mapId, { antiEco })) - read(state)) })).sort((a, b) => b.pp - a.pp);
    return best.pp > 0 ? { ...best, from: 0, to: 0 } : null;
  }
  const { side, kinds, site } = TOPIC_PLAYS[topic];
  const now = playsAgainst(state, null, mapId);
  const [best] = now.filter(({ play, mastery }) => play.side === side && kinds.includes(play.kind) && (!site || play.site === site) && mastery !== 'SHARP').map((p) => {
    const next = rehearse(state, p.play.id);
    const level = levelOf(getMapPlaybook(next.state, mapId), p.play.id);
    return { play: p.play.id, ...(next.out && { out: next.out }), pp: round1((level - p.level) * LEVEL_PP), from: Math.round(p.level), to: Math.round(level), rank: kinds.indexOf(p.play.kind) * 10 - level / 10 };
  }).sort((a, b) => a.rank - b.rank);
  if (!best || best.pp <= 0) return null;
  const { play, out, pp, from, to } = best;
  return { play, ...(out && { out }), pp, from, to };
}

/** Dias da agenda que o treino do assunto ocupa: os próximos dois livres, ou terça e quinta da semana que vem. */
export function drillDays(state: FmCareerState): number[] {
  const { day } = getDiary(state);
  if (day >= MATCH_DAY || state.lastMatchAbsWeek === absWeek(state)) return DRILL_DAYS;
  const free = [0, 1, 2, 3, 4].filter((d) => d >= day && !(trainedDays(state) & (1 << d)) && !getWeeklySchedule(state).blocks[d].scrim);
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
  const state = releaseSchedule(freeDays(input).length ? input : returnDays(input));
  const plan: FmWorkPlan = { topic, answer, before, opponentId: last.opponentId, mapId: last.mapId, openedAbsWeek: absWeek(state) };
  if (answer === 'BOARD') {
    const fix = boardFix(state, topic, last.mapId);
    const next = fix?.play ? stampPrep(rehearse(state, fix.play).state, `book-${last.mapId}`) : fix?.antiEco ? setMapPlaybook(state, last.mapId, { antiEco: fix.antiEco }) : state;
    return next === state ? input : { ...next, workPlan: plan };
  }
  if (answer === 'TALK') {
    const playerId = reviewPlayerId(state);
    const talked = updateUserPlayers(state, (p) => (p.id === playerId ? { ...p, morale: Math.min(100, p.morale + TALK_MORALE) } : p));
    return { ...growPairs(talked, startersOf(getUserClub(talked)).map((p) => p.id), TALK_BOND), workPlan: { ...plan, playerId } };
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
export const imaginedRounds = (state: FmCareerState, mapId: MapId, map: Pick<FmMapResult, 'rounds' | 'start' | 'reasons' | 'hit'>, id: string) => {
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId);
  const rounds = quickRounds(map);
  const log = imagineFacts(rounds, rngFor(state, `causas-${id}`), planFocus(state, mapId)?.topic, rival && rivalLean(state, rival, mapId).attackA);
  if (!rival) return log;
  // A aposta que não pegou é largada assim que o time percebe, e o livro volta a abrir.
  const open = (round: number) => (map.hit === false && round > TELLS_AFTER ? 1 : bookShare(state, rival.id));
  return callPlays(log, rounds, playsAgainst(state, rival, mapId), open, rngFor(state, `jogadas-${id}`), rngFor(state, `granadas-${id}`));
};

/** Quanto a jogada que rende mais pende para os rounds ganhos: a mesma vantagem que já entrou na chance da partida. */
const LEAN_PP = 50;
/** Parte das granadas da jogada que vai para o lugar, por domínio e lado. Medido no 3D, em ENGINE/tools/runs.ts. */
const NADES_OUT: Record<PlayMastery, Record<Side, number>> = { RAW: { TR: 0.44, CT: 0.43 }, DRILLED: { TR: 0.85, CT: 0.89 }, SHARP: { TR: 0.85, CT: 0.91 } };
/** Como ela saiu num round que ninguém viu. Só conta: quem decide o round é a chance da partida, que já tem o domínio. */
function imagineRun({ play, mastery }: PlayOn, rng: () => number): PlayRun {
  const { late } = CRAFT[mastery];
  const out = play.nades.filter(() => rng() < NADES_OUT[mastery][play.side]).length;
  // O último dos cinco costuma gastar quase o atraso inteiro.
  return { mastery, asked: play.nades.length, out, ...(play.side === 'TR' && { late: Math.round(late * (0.6 + 0.4 * rng())) }) };
}
/** Põe em cada round com compra a jogada que o time teria chamado, variando como no 3D. `open`: a chance de o plano deixar o livro aberto naquele round. */
function callPlays(log: ReturnType<typeof imagineFacts>, rounds: ReturnType<typeof quickRounds>, plays: readonly PlayOn[], open: (round: number) => number, rng: () => number, hands: () => number): ReturnType<typeof imagineFacts> {
  const done: ReturnType<typeof imagineFacts> = [];
  for (const [i, r] of log.entries()) {
    const facts = r.facts!;
    const book = plays.filter((p) => p.inBook && p.play.side === facts.side);
    if (rounds[i].pistol || facts.eco === facts.side || !book.length || (open(i + 1) < 1 && rng() >= open(i + 1))) {
      done.push(r);
      continue;
    }
    const odds = book.map((p) => callOdds({ roundLog: done }, { id: p.play.id, weight: p.weight }) * (1 + (rounds[i].mine ? p.pp : -p.pp) / LEAN_PP));
    const on = book[weightedIndex(rng, odds)], { play } = on;
    done.push({ ...r, facts: { ...facts, play: play.id, run: imagineRun(on, hands), ...(play.side === 'TR' && play.site && { site: play.site }) } });
  }
  return done;
}

/** As situações de um mapa: as que aconteceram no 3D ou, sem ele, as que cabem naquela sequência de rounds. */
export const tallyMap = (state: FmCareerState, mapId: MapId, map: Pick<FmMapResult, 'rounds' | 'start' | 'reasons' | 'hit'>, id: string, log?: LiveMatchState['roundLog']): TopicTallies | undefined =>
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
