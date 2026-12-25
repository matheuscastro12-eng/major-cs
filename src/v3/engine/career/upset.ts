// O plano para ganhar de um time melhor: cinco caminhos, quanto cada um tira da distância, o que pede e o que arrisca.
// A mesma conta serve para a chance da tela, para a partida 3D e para o jogo do assistente.
import { MAP_IDS } from '../../data/maps.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { LivePlan, MapId, PlayerRole, PlayerStats, PrepWhen, TeamStyle, UpsetPath, VetoState } from '../../types.ts';
import { ATTR, clamp } from '../career.ts';
import { TELLS_AFTER } from '../coach.ts';
import { adviseVeto, answerVeto } from '../mapVeto.ts';
import type { VetoSide } from '../mapVeto.ts';
import { planFacts } from '../planRead.ts';
import type { PlanFacts } from '../planRead.ts';
import { averagePp, cardLogit, STALE } from '../prep.ts';
import { getActiveCounter } from './depthMechanics.ts';
import { hasStudied } from './depth/playbook.ts';
import { canRunSchedule, getWeeklySchedule, restDuty, setTrainingBlock } from './depth/staff.ts';
import type { TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import { absDay, firstDayOf, freeDays, getDiary, MATCH_DAY, trainedDays } from './diary.ts';
import { metaStrengthGap } from './living.ts';
import { careerPrep, cardShare, PP_STRENGTH, rivalAnswers, rivalAsk, rivalStyle, upsetPathOf } from './prepCards.ts';
import type { RivalAnswer, WeekCard } from './prepCards.ts';
import { TOPIC_BLOCK } from './review.ts';
import { absWeek, getUserClub, lineupStrength, mean, raceChance, rngFor, startersOf, teamRatingParts, winProbability } from './shared.ts';
import type { FmCareerState, FmMapResult, FmUpsetPlan, HiddenMoment } from './types.ts';

export const UPSET_PATHS: readonly UpsetPath[] = ['CHAOS', 'STAR', 'HOME', 'VICE', 'HIDDEN'];
/** Abaixo desta chance no confronto, o jogo é de zebra: a tela muda de assunto. */
export const UNDERDOG = 0.42;

// ─── A distância ─────────────────────────────────────────────────────────────

/** O que se vê no papel, a nosso favor: os dois quintetos com o patch, e o domínio do mapa. */
export const paperParts = (state: FmCareerState, opponent: RealClub, mapId: MapId): Record<'SQUAD' | 'MAP', number> => {
  const { squad, roles } = teamRatingParts(state);
  return {
    SQUAD: squad + roles - lineupStrength(opponent) + metaStrengthGap(state, opponent),
    MAP: (getUserClub(state).mapWinrates[mapId] - opponent.mapWinrates[mapId]) / 10,
  };
};
/** Quanto eles são melhores no papel, em pontos de força. Negativo: o favorito somos nós. */
export const paperGap = (state: FmCareerState, opponent: RealClub, mapId: MapId): number => {
  const { SQUAD, MAP } = paperParts(state, opponent, mapId);
  return -(SQUAD + MAP);
};

/**
 * Quem é muito melhor não se prepara para você, e é daí que o plano tira força: quanto maior a distância, mais ele rende.
 * Entre iguais não rende nada. Daqui para cima a surpresa não cresce mais.
 */
const FULL_GAP = 10;
/** Parte da distância que o plano certo, ensaiado a semana toda, tira. */
const CLOSES = 0.6;
const reach = (gap: number): number => clamp(gap, 0, FULL_GAP) * CLOSES;

// ─── Ensaio ──────────────────────────────────────────────────────────────────

/** Um plano novo pede três dias. A jogada escondida, dois. */
const PROGRAM: Record<UpsetPath, readonly TrainingBlockKind[]> = {
  CHAOS: ['SCRIM', 'AIM_DM', 'SCRIM'], STAR: ['DEMO_REVIEW', 'UTILITARIO', 'SCRIM'], HOME: ['SCRIM', 'UTILITARIO', 'SCRIM'],
  VICE: ['DEMO_REVIEW', 'UTILITARIO', 'SCRIM'], HIDDEN: ['UTILITARIO', 'SCRIM'],
};
/** O treino que ensaia a resposta a um costume, pela hora em que ele aparece. */
const VICE_BLOCK: Partial<Record<PrepWhen, TrainingBlockKind>> = {
  DEFEND: 'RETAKE', SITE_A: 'RETAKE', SITE_B: 'RETAKE', POSTPLANT: 'RETAKE', OPENING: 'AIM_DM', FORCE: 'AIM_DM',
};
/** O que vale um plano escolhido e nunca ensaiado. */
const RAW: Record<UpsetPath, number> = { CHAOS: 0.55, STAR: 0.25, HOME: 0.25, VICE: 0.25, HIDDEN: 0.35 };

/** O plano escolhido contra este adversário, se há um. */
export const upsetPlanFor = (state: FmCareerState, opponentId: string): FmUpsetPlan | null => (upsetPathOf(state, opponentId) ? state.upsetPlan! : null);

/** O que o plano pede da agenda, na ordem. */
export function programOf(state: FmCareerState, opponent: RealClub, path: UpsetPath, mapId: MapId = state.selectedMapId): TrainingBlockKind[] {
  const kinds = [...PROGRAM[path]];
  const block = path === 'VICE' ? VICE_BLOCK[viceAnswer(state, opponent, mapId)?.card.when ?? 'ALWAYS'] : undefined;
  if (block) kinds[1] = block;
  return kinds;
}

type DayBlock = { day: number; kind: TrainingBlockKind };
/** Os dias que ensaiam um programa: um para cada treino que ele pede. */
function fulfil(program: readonly TrainingBlockKind[], days: readonly DayBlock[]): DayBlock[] {
  const missing = [...program];
  return days.filter(({ kind }) => {
    const at = missing.indexOf(kind);
    if (at >= 0) missing.splice(at, 1);
    return at >= 0;
  });
}

/** Os treinos do plano já feitos. O de antes da escolha ninguém fez pensando nele. */
export function rehearsedDays(state: FmCareerState, opponent: RealClub, plan: FmUpsetPlan): DayBlock[] {
  const week = getDiary(state).weekTraining;
  if (week?.weekAbs !== absWeek(state)) return [];
  const monday = firstDayOf(week.weekAbs);
  const days = [0, 1, 2, 3, 4].filter((d) => week.doneMask & (1 << d));
  return fulfil(programOf(state, opponent, plan.path), week.applied.map(({ kind }, i) => ({ day: days[i] ?? 0, kind })).filter(({ day }) => monday + day >= plan.day));
}
/** Quanto o plano está ensaiado, 0..1: o cru e a parte dos dias feitos. */
const readiness = (state: FmCareerState, opponent: RealClub, plan: FmUpsetPlan): number =>
  RAW[plan.path] + (1 - RAW[plan.path]) * (rehearsedDays(state, opponent, plan).length / PROGRAM[plan.path].length);

// ─── Tirar o jogo do controle ────────────────────────────────────────────────

/**
 * Em quantos jogos a correria pega, pelo jeito deles: o time que espera se perde, o que estudou você já espera por isso.
 * Quando pega, a distância quase some, para os dois lados. Quando não pega, é goleada.
 */
const CHAOS_HIT: Record<TeamStyle, number> = { LENTO: 0.56, PADRAO: 0.52, AGRESSIVO: 0.42, ANTI_STRAT: 0.24 };
/** Sem ter estudado, a média do circuito. */
const CHAOS_BLIND = 0.42;
const CHAOS_ERASES = 0.85;
const CHAOS_EDGE = 1.5;
/** A que não pega dói inteira até o time perceber. Largada ali, custa a metade no resto do mapa: a média dos dois é esta. */
const CHAOS_MISS = -5;
/** Rounds de um mapa, em média. */
const MAP_ROUNDS = 22;
const MISS_PART = (TELLS_AFTER + STALE * (MAP_ROUNDS - TELLS_AFTER)) / MAP_ROUNDS;

/** Chance de a aposta pegar num mapa. `known`: a tela já sabe como eles jogam. */
export const chaosHit = (state: FmCareerState, opponent: RealClub, plan: FmUpsetPlan, known: boolean): number =>
  (known ? CHAOS_HIT[rivalStyle(opponent).style] : CHAOS_BLIND) * readiness(state, opponent, plan);

/** É o mesmo sorteio ao vivo e com o assistente. */
const drawChaos = (state: FmCareerState, opponent: RealClub, plan: FmUpsetPlan, matchId: string): boolean =>
  rngFor(state, `aposta-${matchId}`)() < chaosHit(state, opponent, plan, true);

const chaosStrength = (state: FmCareerState, opponent: RealClub, mapId: MapId, plan: FmUpsetPlan, hit: boolean): number =>
  (hit ? clamp(paperGap(state, opponent, mapId), -FULL_GAP, FULL_GAP) * CHAOS_ERASES + CHAOS_EDGE * readiness(state, opponent, plan) : CHAOS_MISS);

// ─── Travar a estrela ────────────────────────────────────────────────────────

/** Quanto o craque passa dos quatro companheiros: no circuito, de 2 a 9 pontos. Time sem craque não tem quem travar. */
const STAR_FROM = 2.5, STAR_FULL = 5;
export const starOf = (club: RealClub): RealPlayer => startersOf(club).reduce((a, b) => (b.overall > a.overall ? b : a));
export const starStands = (club: RealClub): number => {
  const star = starOf(club);
  return star.overall - mean(startersOf(club).filter((p) => p !== star).map((p) => p.overall));
};
const starFit = (club: RealClub): number => clamp((starStands(club) - STAR_FROM) / STAR_FULL, -0.15, 1);

/** Quem marca: o de melhor posicionamento do quinteto, para não gastar o craque da casa. */
export const markerOf = (state: FmCareerState): RealPlayer => {
  const five = startersOf(getUserClub(state));
  const best = starOf(getUserClub(state));
  return five.filter((p) => p !== best).reduce((a, b) => (b.attributes[ATTR.POSICIONAMENTO] > a.attributes[ATTR.POSICIONAMENTO] ? b : a));
};
/** A granada que tira cada função do lugar. */
export const STAR_NADE: Record<PlayerRole, 'flash' | 'molotov' | 'smoke' | 'he'> = { AWP: 'flash', ANCHOR: 'molotov', ENTRY: 'he', LURKER: 'smoke', IGL: 'flash' };

// ─── Levar para o nosso chão ─────────────────────────────────────────────────

/** Domínio do mapa em que o ensaio já rende bastante, e quantos pontos de aproveitamento o levam ao teto. */
const HOME_EVEN = 0.75, HOME_SPAN = 20;
const homeFit = (us: Pick<VetoSide, 'mapWinrates'>, them: Pick<VetoSide, 'mapWinrates'>, mapId: MapId): number =>
  clamp(HOME_EVEN + (us.mapWinrates[mapId] - them.mapWinrates[mapId]) / HOME_SPAN, 0.15, 1);

const shownRates = (state: FmCareerState): Pick<VetoSide, 'mapWinrates'> => ({ mapWinrates: state.shownRates ?? getUserClub(state).mapWinrates });

/** Os mapas que o plano ensaia: num mapa só, o que sobra; em série, a nossa escolha e o do desempate. */
function ownMaps(veto: VetoState): MapId[] {
  if (!veto.completed) return [];
  const [mine] = veto.steps.filter((s) => s.action === 'PICK' && s.by === 'TR');
  const decider = veto.pickedMaps[veto.pickedMaps.length - 1];
  return mine ? [mine.mapId, decider] : [decider];
}

interface HomeRoute { next: MapId | null; veto: VetoState }
const routes = new WeakMap<FmCareerState, HomeRoute>();
/** O veto daqui em diante para quem quer o mapa em que a distância encolhe mais. O rival responde sempre igual, então dá para ver o fim. */
export function homeRoute(state: FmCareerState, opponent: RealClub): HomeRoute {
  const seen = routes.get(state);
  if (seen) return seen;
  const us = shownRates(state);
  const now = getUserClub(state);
  const chance = Object.fromEntries(MAP_IDS.map((id) => {
    const gap = paperGap(state, opponent, id);
    return [id, { usual: winProbability(-gap), home: winProbability(-gap + reach(gap) * homeFit(now, opponent, id)) }];
  })) as Record<MapId, { usual: number; home: number }>;
  const best = (veto: VetoState): HomeRoute & { worth: number } => {
    if (veto.completed) {
      const own = ownMaps(veto);
      return { next: null, veto, worth: raceChance(veto.pickedMaps.map((id) => chance[id][own.includes(id) ? 'home' : 'usual']), Math.ceil(veto.pickedMaps.length / 2)) };
    }
    // Entre caminhos iguais vale o do assistente.
    const usual = adviseVeto(veto, us, opponent);
    return [...veto.available].sort((a, b) => Number(b === usual) - Number(a === usual))
      .map((next) => ({ ...best(answerVeto(veto, next, us, opponent)), next })).reduce((a, b) => (b.worth > a.worth + 1e-9 ? b : a));
  };
  const { next, veto } = best(state.veto);
  const route = { next, veto };
  routes.set(state, route);
  return route;
}
/** Os mapas do plano de casa contra este adversário, com o veto como está. */
export const homeMaps = (state: FmCareerState, opponent: RealClub): MapId[] => ownMaps(homeRoute(state, opponent).veto);

/** O veto como ele termina se ninguém mexer: pelo plano de casa ou pelo assistente. */
export function expectedVeto(state: FmCareerState, opponent: RealClub): VetoState {
  if (state.veto.completed) return state.veto;
  if (upsetPathOf(state, opponent.id) === 'HOME') return homeRoute(state, opponent).veto;
  const us = shownRates(state);
  let { veto } = state;
  for (let id = adviseVeto(veto, us, opponent); id; id = adviseVeto(veto, us, opponent)) veto = answerVeto(veto, id, us, opponent);
  return veto;
}

// ─── Punir o vício ───────────────────────────────────────────────────────────

/** Nem o melhor ensaio passa disto na hora em que o costume aparece, em pontos por round. */
const VICE_CAP = 30;
/** Sem um costume que sirva a este mapa, o plano mira na leitura do mapa de calor, que rende menos. É também o palpite de quem não estudou. */
const VICE_READ = 0.6;

/** O que o plano pune neste mapa: o costume que a pessoa escolheu, o que mais aparece, ou a melhor leitura do mapa. */
export function viceAnswer(state: FmCareerState, opponent: RealClub, mapId: MapId): RivalAnswer | null {
  if (!hasStudied(state, opponent.id)) return null;
  const answers = rivalAnswers(state, opponent, mapId);
  const mine = getActiveCounter(state, opponent.id, mapId);
  const chosen = mine && answers.find((a) => a.id === mine.id);
  if (chosen) return chosen;
  const often = (a: RivalAnswer) => Math.min(0.4, cardShare(a.card));
  return [...answers].sort((a, b) => Number(b.from === 'HABIT') - Number(a.from === 'HABIT') || often(b) - often(a) || averagePp(b.card) - averagePp(a.card))[0] ?? null;
}
function viceStrength(state: FmCareerState, opponent: RealClub, mapId: MapId, full: number): number {
  const answer = viceAnswer(state, opponent, mapId);
  if (!answer) return full * VICE_READ;
  return Math.min(full * (answer.from === 'HABIT' ? 1 : VICE_READ), VICE_CAP * cardShare(answer.card) * PP_STRENGTH);
}

// ─── A jogada escondida ──────────────────────────────────────────────────────

const HIDDEN_PP = 30;
/** Distância em que ninguém do outro lado se deu ao trabalho de procurar a jogada. */
const HIDDEN_GAP = 8;
/** Ganhar o pistol rende os rounds seguintes, e o do mapa decide tudo: valem mais que a parte deles nos rounds. */
const HIDDEN_SHARE: Record<HiddenMoment, number> = { PISTOL: 0.15, LAST: 0.07, POINT: 0.14 };
const hiddenPp = (gap: number, ready: number): number => HIDDEN_PP * clamp(gap / HIDDEN_GAP, 0, 1) * ready;

// ─── A conta ─────────────────────────────────────────────────────────────────

const gapOf = (chance: number): number => {
  const p = clamp(chance, 1e-6, 1 - 1e-6);
  return 6 * Math.log(p / (1 - p));
};

/** Pontos de força do plano neste mapa, fora o jogo sem controle, que é uma aposta. */
function steadyStrength(state: FmCareerState, opponent: RealClub, mapId: MapId, plan: FmUpsetPlan): number {
  const gap = paperGap(state, opponent, mapId);
  const ready = readiness(state, opponent, plan);
  const full = reach(gap) * ready;
  switch (plan.path) {
    case 'STAR': return full * starFit(opponent);
    case 'HOME': return homeMaps(state, opponent).includes(mapId) ? full * homeFit(getUserClub(state), opponent, mapId) : 0;
    case 'VICE': return viceStrength(state, opponent, mapId, full);
    case 'HIDDEN': return hiddenPp(gap, ready) * HIDDEN_SHARE[plan.moment ?? 'PISTOL'] * PP_STRENGTH;
    case 'CHAOS': return 0;
  }
}

/**
 * O que o plano muda na partida, em pontos de força. `rest` é a diferença de tudo o que não é plano: a aposta vira a média
 * das duas partidas que podem acontecer.
 */
export function planStrength(state: FmCareerState, opponent: RealClub, mapId: MapId, known: boolean, rest: number): number {
  const plan = upsetPlanFor(state, opponent.id);
  if (!plan) return 0;
  if (plan.path !== 'CHAOS') return steadyStrength(state, opponent, mapId, plan);
  const hit = chaosHit(state, opponent, plan, known);
  const chance = (on: boolean) => winProbability(rest + chaosStrength(state, opponent, mapId, plan, on));
  return gapOf(hit * chance(true) + (1 - hit) * chance(false)) - rest;
}
/** O sorteio da aposta neste jogo, quando o plano é tirar o jogo do controle. */
export function drawPlan(state: FmCareerState, opponent: RealClub, matchId: string): boolean | undefined {
  const plan = upsetPlanFor(state, opponent.id);
  return plan?.path === 'CHAOS' ? drawChaos(state, opponent, plan, matchId) : undefined;
}
/** A partida que a aposta sorteou, em pontos de força. */
export const drawnStrength = (state: FmCareerState, opponent: RealClub, mapId: MapId, hit: boolean): number => {
  const plan = upsetPlanFor(state, opponent.id);
  return plan?.path === 'CHAOS' ? chaosStrength(state, opponent, mapId, plan, hit) : 0;
};

// ─── A ficha ─────────────────────────────────────────────────────────────────

/** Nome de cada caminho na ficha da partida. */
const PLAN_NAME: Record<UpsetPath, string> = {
  CHAOS: 'Jogo bagunçado', STAR: 'Estrela deles marcada', HOME: 'Mapa ensaiado', VICE: 'Vício punido', HIDDEN: 'Jogada escondida',
};

/**
 * O plano como ficha da partida. `hit` é a aposta já sorteada; sem ele, a ficha do jogo sem controle conta a média.
 * O valor vai em logit: é trabalho do time, e não entra no teto do que vem do banco.
 */
export function planCard(state: FmCareerState, opponent: RealClub, mapId: MapId, hit?: boolean): WeekCard | null {
  const plan = upsetPlanFor(state, opponent.id);
  if (!plan) return null;
  const answer = plan.path === 'VICE' ? viceAnswer(state, opponent, mapId)?.card : undefined;
  const when: PrepWhen = plan.path === 'STAR' ? 'STAR' : plan.path === 'HIDDEN' ? plan.moment ?? 'PISTOL' : answer?.when ?? 'MOVE';
  const side = answer?.side;
  const share = cardShare({ when, side }) * (hit === false ? MISS_PART : 1);
  const pp = plan.path === 'HIDDEN' ? hiddenPp(paperGap(state, opponent, mapId), readiness(state, opponent, plan))
    : (plan.path !== 'CHAOS' ? steadyStrength(state, opponent, mapId, plan) : hit === undefined ? meanChaos(state, opponent, mapId, plan) : chaosStrength(state, opponent, mapId, plan, hit)) / PP_STRENGTH / share;
  const card: WeekCard = { id: 'plan', source: 'PLAN', when, ...(side && { side }), pp: round1(pp), label: answer?.label ?? PLAN_NAME[plan.path], day: plan.day };
  return card.pp ? { ...card, logit: Math.round(cardLogit(card) * 1e4) / 1e4 } : null;
}
const round1 = (n: number): number => Math.round(n * 10) / 10 + 0;
const meanChaos = (state: FmCareerState, opponent: RealClub, mapId: MapId, plan: FmUpsetPlan): number => {
  const hit = chaosHit(state, opponent, plan, hasStudied(state, opponent.id));
  return hit * chaosStrength(state, opponent, mapId, plan, true) + (1 - hit) * CHAOS_MISS;
};

/** Tudo o que o time leva para este mapa: o plano na frente e as fichas da semana. */
export function matchPrep(state: FmCareerState, opponent: RealClub, mapId: MapId, hit?: boolean): WeekCard[] {
  const plan = planCard(state, opponent, mapId, hit);
  return [...(plan ? [plan] : []), ...careerPrep(state, opponent, mapId)];
}

/** O plano como a partida 3D o joga. */
export function livePlan(state: FmCareerState, opponent: RealClub, mapId: MapId, hit?: boolean): LivePlan | undefined {
  const plan = upsetPlanFor(state, opponent.id);
  if (!plan) return undefined;
  const star = starOf(opponent);
  return {
    path: plan.path, rehearsed: { done: rehearsedDays(state, opponent, plan).length, of: PROGRAM[plan.path].length },
    ...(plan.path === 'STAR' && { starId: star.id, markerId: markerOf(state).id, usual: star.stats.rating }),
    ...(hit !== undefined && { hit, gain: round1(chaosStrength(state, opponent, mapId, plan, true) / PP_STRENGTH / cardShare({ when: 'MOVE' })) }),
  };
}

/** No que o plano deu no confronto, pelos mapas já jogados. null sem plano, ou se ele não valia em nenhum deles. */
export function seriesPlan(state: FmCareerState, opponent: RealClub, maps: readonly FmMapResult[]): PlanFacts | null {
  const plan = livePlan(state, opponent, maps[0].mapId);
  return plan ? planFacts(plan, maps.flatMap(({ prep, rounds, lines, hit }) => {
    const card = prep?.find((r) => r.source === 'PLAN');
    const line = lines?.find((l) => l.playerId === plan.starId);
    return card ? [{ card, rounds: { won: [...rounds].filter((r) => r === 'U').length, total: rounds.length }, hit, ...(line && { star: { id: line.playerId, nick: starOf(opponent).nick, rating: line.rating } }) }] : [];
  })) : null;
}

/** Quanto o rating do craque cai por ponto da marcação. Medido na partida 3D. */
const MARKED_RATING = 0.03;
/** Os números de uma noite do craque marcado, para o jogo que ninguém assiste. */
export function markedStats(stats: PlayerStats, pp: number): PlayerStats {
  const rating = Math.max(0.5, stats.rating - pp * MARKED_RATING);
  const part = rating / stats.rating;
  return { ...stats, rating, adr: stats.adr * part, impact: stats.impact * part };
}

// ─── A escolha ───────────────────────────────────────────────────────────────

/** Dias em que o plano ensaia o que pede. O que a agenda já tem fica onde está; o resto entra no lugar do que menos faz falta. */
export function planDays(state: FmCareerState, opponent: RealClub, path: UpsetPath): (DayBlock & { booked: boolean })[] {
  const today = getDiary(state).day;
  if (today >= MATCH_DAY || !canRunSchedule(state) || state.lastMatchAbsWeek === absWeek(state)) return [];
  const { blocks } = getWeeklySchedule(state);
  const ahead = [0, 1, 2, 3, 4].filter((d) => d >= today && !(trainedDays(state) & (1 << d)) && !blocks[d].playerId);
  const program = programOf(state, opponent, path);
  const booked = fulfil(program, ahead.map((day) => ({ day, kind: blocks[day].kind }))).map(({ day, kind }) => {
    program.splice(program.indexOf(kind), 1);
    return day;
  });
  // O trabalho de domingo e a folga prometida não saem da agenda. O treino que o jogo pede e a folga comum são os últimos a sair.
  const duty = restDuty(state);
  const asked = hasStudied(state, opponent.id) ? TOPIC_BLOCK[rivalAsk(state, opponent)] : null;
  const free = ahead.filter((d) => !booked.includes(d) && !state.workPlan?.schedule?.days.includes(d));
  const cost = ({ kind }: TrainingBlock) => (kind === 'DESCANSO' ? 2 : Number(kind === asked));
  const rests = free.filter((d) => blocks[d].kind === 'DESCANSO').slice(duty ? Math.max(0, duty.have - duty.promise.target) : 5);
  const open = free.filter((d) => !rests.includes(d)).sort((a, b) => cost(blocks[a]) - cost(blocks[b]) || a - b).slice(0, program.length).sort((a, b) => a - b);
  return [...booked.map((day) => ({ day, kind: blocks[day].kind, booked: true })), ...open.map((day, i) => ({ day, kind: program[i], booked: false }))].sort((a, b) => a.day - b.day);
}

/** Sem plano, com a agenda de antes nos dias pedidos. O treino que a pessoa mudou depois fica como ela deixou. */
function withoutPlan(state: FmCareerState, days: (day: number) => boolean): FmCareerState {
  if (!state.upsetPlan) return state;
  const { blocks } = getWeeklySchedule(state);
  return state.upsetPlan.swaps.filter(({ day, kind }) => days(day) && blocks[day].kind === kind)
    .reduce<FmCareerState>((s, { day, before }) => setTrainingBlock(s, day, before), { ...state, upsetPlan: null });
}
/** Desiste do plano e devolve a agenda dos dias que faltam. */
export const dropUpsetPath = (state: FmCareerState): FmCareerState => withoutPlan(state, (day) => !(trainedDays(state) & (1 << day)));
/** O jogo acabou, e o plano com ele: a semana que vem começa da agenda de antes. */
export const closeUpsetPlan = (state: FmCareerState): FmCareerState => withoutPlan(state, () => true);

/**
 * Escolhe um caminho e põe na agenda o que ele pede. Trocar devolve a semana antes de montar a nova; escolher de novo o
 * mesmo não mexe em nada. A escolha conta do dia em que foi feita.
 */
export function takeUpsetPath(state: FmCareerState, opponent: RealClub, path: UpsetPath, moment?: HiddenMoment): FmCareerState {
  const current = upsetPlanFor(state, opponent.id);
  if (current?.path === path) return moment && moment !== current.moment ? { ...state, upsetPlan: { ...current, moment } } : state;
  const clean = dropUpsetPath(state);
  const plan: FmUpsetPlan = { rivalId: opponent.id, path, day: absDay(state), swaps: [], ...(path === 'HIDDEN' && { moment: moment ?? 'PISTOL' }) };
  const chosen: FmCareerState = { ...clean, upsetPlan: plan };
  const mapId = path === 'HOME' ? homeMaps(chosen, opponent)[0] ?? chosen.selectedMapId : chosen.selectedMapId;
  const days = planDays(chosen, opponent, path).filter((d) => !d.booked || path === 'HOME');
  const { blocks } = getWeeklySchedule(clean);
  return days.reduce<FmCareerState>(
    (s, { day, kind }) => setTrainingBlock(s, day, { kind, ...((kind === 'SCRIM' || kind === 'UTILITARIO') && { mapId }) }),
    { ...chosen, upsetPlan: { ...plan, swaps: days.map(({ day, kind }) => ({ day, kind, before: blocks[day] })) } },
  );
}

/** Dias que ainda vão ensaiar o plano: nenhum outro conselho mexe neles. */
export function plannedDays(state: FmCareerState): DayBlock[] {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  const plan = opponent && upsetPlanFor(state, opponent.id);
  if (!plan || !canRunSchedule(state)) return [];
  const { blocks } = getWeeklySchedule(state);
  const missing = programOf(state, opponent, plan.path);
  for (const { kind } of rehearsedDays(state, opponent, plan)) missing.splice(missing.indexOf(kind), 1);
  return fulfil(missing, freeDays(state).map((day) => ({ day, kind: blocks[day].kind })));
}
