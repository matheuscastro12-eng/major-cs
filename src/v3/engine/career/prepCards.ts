// As fichas da semana: cada coisa que o jogador preparou para um mapa, com o momento em que vale e quanto vale nele.
// A mesma lista alimenta a partida ao vivo, o jogo do assistente e as telas.
import { makeRng } from '../../../engine/rng.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, MatchTopic, PrepCard, PrepWhen, Side, TeamStyle, UpsetPath } from '../../types.ts';
import { hashSeed } from '../career.ts';
import { matchupPp } from '../coach.ts';
import { averagePp, cardLogit, MAX_BENCH_PP, MOVE_ROUNDS } from '../prep.ts';
import { readTeam } from '../teamStyle.ts';
import type { StyleRead } from '../teamStyle.ts';
import { openDemoReview, optionOnMap, readHeatmap, rehearsedOption, repeatedSite, selectAntiStrat } from './demo.ts';
import { getActiveCounter, getHiddenVices, getRevealedVices, prepareCounter } from './depthMechanics.ts';
import { getTeamworkBonus } from './depth/lockerRoom.ts';
import { playOf } from './depth/ownPlays.ts';
import { cheapValues, getMapPlaybook, hasStudied, ownerValues } from './depth/playbook.ts';
import { canRunSchedule, getStaffAttributes, getWeeklySchedule, homeCarry } from './depth/staff.ts';
import type { AntiEcoProtocol, PistolProtocol, TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import { firstDayOf, getDiary, trainedDays, withDiary } from './diary.ts';
import { mapPlays, playCards } from './playCards.ts';
import type { PlayOn, RehearsedCall } from './playCards.ts';
import { ANSWER_SHARE, isPlanReady, planFocus, TOPIC_BLOCK } from './review.ts';
import type { ScrimSetup } from './scrim/types.ts';
import { rivalRoutine } from './rivalForm.ts';
import { absWeek, drawPrefix, startersOf } from './shared.ts';
import { storyCards } from './story/effects.ts';
import { resolveFmSidePlan } from './tactics.ts';
import type { AntiStratOption, FmCareerState, FmWorkAnswer, HiddenVice, MapZone, ViceKind } from './types.ts';

/** A ficha com o dia da carreira em que a pessoa decidiu. A partida devolve a mesma lista com os rounds em que valeu. */
export interface WeekCard extends PrepCard { day?: number }

/** Nunca −0: o save vira JSON, e lá ele volta 0. */
const round1 = (n: number) => Math.round(n * 10) / 10 + 0;

/** Parte dos rounds de um mapa em que a ficha vale, 0..1. */
export const cardShare = ({ when, side, share }: Pick<PrepCard, 'when' | 'side' | 'share'>): number => averagePp({ pp: 1, when, side, share });

/**
 * Um preparo raro precisa valer mais na hora em que acontece. Todos partem do que rendem na média do mapa, em pontos
 * por round, e o momento diz quanto isso é nos rounds em que a ficha acende.
 */
const worth = (when: PrepWhen, average: number, side?: Side): number => average / cardShare({ when, side });

const card = (id: string, source: PrepCard['source'], when: PrepWhen, pp: number, label: string, more: Partial<WeekCard> = {}): WeekCard =>
  ({ id, source, when, pp: round1(pp), label, ...more });

/** O treino vai para a partida já em logit: é trabalho do time, e não entra no teto do que vem do banco. */
const trained = (c: WeekCard): WeekCard => ({ ...c, logit: Math.round(cardLogit(c) * 1e4) / 1e4 });

/** O caminho do plano contra este adversário, se há um. */
export const upsetPathOf = (state: FmCareerState, opponentId: string): UpsetPath | null => (state.upsetPlan?.rivalId === opponentId ? state.upsetPlan.path : null);

/**
 * Parte dos rounds com compra em que o time ainda chama jogada do livro, 0..1. Na correria e na jogada escondida o que se combinou
 * é outra coisa, e naquele round o livro fica fechado.
 */
export function bookShare(state: FmCareerState, opponentId: string): number {
  const path = upsetPathOf(state, opponentId);
  if (path === 'CHAOS') return 1 - MOVE_ROUNDS;
  const moment = state.upsetPlan?.moment ?? 'PISTOL';
  // No pistol ninguém chama jogada, com plano ou sem.
  return path === 'HIDDEN' && moment !== 'PISTOL' ? 1 - cardShare({ when: moment }) : 1;
}

/** Quando a pessoa decidiu aquilo, se decidiu. */
const decidedOn = (state: FmCareerState, id: string): Pick<WeekCard, 'day'> =>
  (state.prepDays?.[id] === undefined ? {} : { day: state.prepDays[id] });

// ─── Resposta ao adversário ──────────────────────────────────────────────────

// Nomes das fichas: curtos, com o ganho na frente. A partida mostra cada um embaixo do radar.
const STACK_NAME: Record<MapZone, string> = { A: 'Reforço no A', MID: 'Meio reforçado', B: 'Reforço no B' };
const HIT_NAME: Record<MapZone, string> = { A: 'Entrada pelo A', MID: 'Entrada pelo meio', B: 'Entrada pelo B' };

/** Em que momento cada resposta da leitura do mapa acontece, e o nome da ficha. */
function optionCard({ id, zone }: AntiStratOption): { when: PrepWhen; label: string } {
  const key = id.slice(id.lastIndexOf('-') + 1);
  if (key === 'economia') return { when: 'FORCE', label: 'Longe do force deles' };
  if (key === 'awp') return { when: 'AWP', label: 'AWP deles isolada' };
  if (key === 'stack') return { when: zone === 'MID' ? 'CT' : `SITE_${zone}`, label: STACK_NAME[zone] };
  return { when: zone === 'MID' ? 'TR' : `HIT_${zone}`, label: HIT_NAME[zone] };
}

/** Em que momento cada costume do rival aparece, do lado de quem pune, e o nome da ficha. O bomb repetido muda o nome. */
const HABIT_CARD: Record<ViceKind, { when: PrepWhen; side?: Side; label: string | Record<'A' | 'B', string> }> = {
  ROTACIONA_CEDO: { when: 'FAKE', label: 'Finta: eles rodam cedo' }, FORCA_ECO: { when: 'FORCE', label: 'Anti-force à distância' },
  AWP_REPETE: { when: 'AWP', label: 'Flash na janela da AWP' }, EXECUCAO_REPETIDA: { when: 'DEFEND', label: { A: 'Stack: eles repetem o A', B: 'Stack: eles repetem o B' } },
  ENTRADA_SEM_FLASH: { when: 'OPENING', side: 'CT', label: 'Crossfire na entrada' }, PAUSA_PREVISIVEL: { when: 'PAUSE', label: 'Molotov pós-pausa' },
  LURK_TARDIO: { when: 'DEFEND', label: 'Caça ao lurk' }, RETAKE_EM_FILA: { when: 'POSTPLANT', label: 'Pós-plant no corredor' },
  MEIO_ABANDONADO: { when: 'SPLIT', label: 'Split no meio vazio' },
};

export interface RivalAnswer {
  id: string;
  mapId: MapId;
  /** Da leitura do mapa ou de um hábito descoberto na demo. */
  from: 'MAP' | 'HABIT';
  label: string;
  text: string;
  habit?: HiddenVice;
  card: WeekCard;
}

/** O que o melhor analista acrescenta a qualquer resposta, em pontos por round na média do mapa. */
const ANALYST = 0.35;
export const analystEdge = (state: FmCareerState): number => (getStaffAttributes(state).analise / 100) * ANALYST;

/** Sem ter estudado este time, a resposta sai só do mapa de calor: vale esta parte. */
const BLIND = 0.4;

const mapAnswer = (state: FmCareerState, opponent: RealClub, mapId: MapId, option: AntiStratOption): RivalAnswer => {
  const { when, label } = optionCard(option);
  const value = hasStudied(state, opponent.id) ? option.bonusPct + analystEdge(state) : option.bonusPct * BLIND;
  return {
    id: option.id, mapId, from: 'MAP', label: option.label, text: option.description,
    card: card('answer', 'STUDY', when, worth(when, value), label, decidedOn(state, 'answer')),
  };
};
const habitAnswer = (state: FmCareerState, opponent: RealClub, mapId: MapId, vice: HiddenVice): RivalAnswer => {
  const { when, side, label } = HABIT_CARD[vice.kind];
  const name = typeof label === 'string' ? label : label[repeatedSite(opponent.id, mapId)];
  return {
    id: vice.id, mapId, from: 'HABIT', label: vice.counterLabel, text: vice.counterPlan, habit: vice,
    card: card('answer', 'HABIT', when, worth(when, vice.bonusPct + analystEdge(state), side), name, { ...(side && { side }), ...decidedOn(state, 'answer') }),
  };
};

const onMap = (mapId: MapId) => (v: HiddenVice): boolean => v.mapId === null || v.mapId === mapId;
const byWorth = (a: RivalAnswer, b: RivalAnswer) => averagePp(b.card) - averagePp(a.card);

/** Tudo o que dá para ensaiar contra este time neste mapa, do que mais rende ao que menos rende. */
export function rivalAnswers(state: FmCareerState, opponent: RealClub, mapId: MapId): RivalAnswer[] {
  const habits = opponent.id === state.nextOpponentId ? getRevealedVices(state, 'ADVERSARIO') : [];
  return [
    ...readHeatmap(state, opponent, mapId).options.map((o) => mapAnswer(state, opponent, mapId, o)),
    ...habits.filter(onMap(mapId)).map((v) => habitAnswer(state, opponent, mapId, v)),
  ].sort(byWorth);
}

/**
 * A resposta ensaiada para este mapa. Quem estudou já sai com a melhor que a comissão viu; escolher outra troca. A que
 * só serve a um mapa dá lugar à da comissão nos outros da série.
 */
export function chosenAnswer(state: FmCareerState, opponent: RealClub, mapId: MapId): RivalAnswer | null {
  const counter = getActiveCounter(state, opponent.id, mapId);
  if (counter) return habitAnswer(state, opponent, mapId, counter);
  const option = rehearsedOption(state, opponent.id, mapId);
  if (option) return mapAnswer(state, opponent, mapId, option);
  return hasStudied(state, opponent.id) ? rivalAnswers(state, opponent, mapId)[0] : null;
}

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
/** A resposta que o time leva para o mapa. Quando o plano é punir um costume, é a dele. */
const answerFor = (state: FmCareerState, opponent: RealClub, mapId: MapId): RivalAnswer | null =>
  (upsetPathOf(state, opponent.id) === 'VICE' ? viceAnswer : chosenAnswer)(state, opponent, mapId);

/** Ensaia uma resposta da lista, no lugar da que estava. */
export function chooseAnswer(state: FmCareerState, answerId: string, mapId: MapId = state.selectedMapId): FmCareerState {
  const rival = state.nextOpponentId;
  if (!rival || state.liveMatch) return state;
  if (getRevealedVices(state, 'ADVERSARIO').some((v) => v.id === answerId)) return prepareCounter(state, answerId);
  return optionOnMap(state, rival, answerId, mapId) ? selectAntiStrat(openDemoReview(state, mapId), answerId) : state;
}

/** Costumes do adversário que aparecem neste mapa. Existem em campo com ou sem estudo; `known` diz se a tela pode avisar. */
export function rivalHabits(state: FmCareerState, opponent: RealClub, mapId: MapId): NonNullable<LiveMatchState['rivalHabits']> {
  return getHiddenVices(opponent, state.season, state).filter(onMap(mapId)).map((v) => ({ kind: v.kind, known: state.demoRoom.revealed.includes(v.id) }));
}

// ─── Livro ───────────────────────────────────────────────────────────────────

const PISTOL_NAME: Record<PistolProtocol, string> = { EXECUCAO_RAPIDA: 'Pistol em bloco', DEFAULT_ESPACADO: 'Pistol espaçado', STACK_SURPRESA: 'Pistol em um lado só' };
const ECO_NAME: Record<AntiEcoProtocol, string> = { DISTANCIA: 'Eco deles: jogar longe', AGRESSIVO: 'Eco deles: caçar cedo', UTILITARIA_PESADA: 'Eco deles: granada' };
const OWNER_NAME: Record<'A' | 'B', string> = { A: 'Dono do bomb A', B: 'Dono do bomb B' };

/** A jogada que põe em campo a resposta ensaiada: entrar no bomb marcado, encher o deles, a finta ou o split. */
function rehearsedCall(answer: RivalAnswer | null): RehearsedCall | undefined {
  if (!answer) return undefined;
  const { when } = answer.card;
  if (when === 'FAKE' || when === 'SPLIT') return ({ kind }) => kind === when;
  if (when === 'HIT_A' || when === 'HIT_B') return ({ side, site }) => side === 'TR' && site === when[4];
  if (when === 'SITE_A' || when === 'SITE_B') return ({ kind, site }) => kind === 'STACK' && site === when[5];
  return answer.habit?.kind === 'EXECUCAO_REPETIDA' ? ({ kind, site }) => kind === 'STACK' && site === repeatedSite(answer.habit!.clubId, answer.mapId) : undefined;
}

/** As jogadas do mapa contra este adversário, já com o que a resposta ensaiada muda no livro. */
export const playsAgainst = (state: FmCareerState, opponent: RealClub | null, mapId: MapId): PlayOn[] =>
  mapPlays(state, opponent, mapId, rehearsedCall(opponent && answerFor(state, opponent, mapId)));

function bookCards(state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] {
  const book = getMapPlaybook(state, mapId);
  const { pistol, antiEco } = cheapValues(state, opponent, mapId);
  const owners = ownerValues(state, mapId);
  const on = decidedOn(state, `book-${mapId}`);
  return [
    card('pistol-tr', 'BOOK', 'PISTOL', pistol.TR, PISTOL_NAME[book.pistol.TR], { side: 'TR', ...on }),
    card('pistol-ct', 'BOOK', 'PISTOL', pistol.CT, PISTOL_NAME[book.pistol.CT], { side: 'CT', ...on }),
    card('anti-eco', 'BOOK', 'ANTI_ECO', antiEco, ECO_NAME[book.antiEco], on),
    ...(['A', 'B'] as const).map((site) => card(`owner-${site}`, 'BOOK', `SITE_${site}`, owners[site], OWNER_NAME[site], on)),
  ];
}

// ─── Treino ──────────────────────────────────────────────────────────────────

/** O que cada bloco afia para o jogo da semana: mira segura o primeiro duelo de CT, scrim cobra a troca na entrada de TR. Folga e mídia não afiam nada. */
export const BLOCK_SHARPENS: Partial<Record<TrainingBlockKind, { when: MatchTopic; share: number }[]>> = {
  RETAKE: [{ when: 'RETAKE', share: 1 }],
  UTILITARIO: [{ when: 'EXECUTE', share: 1 }],
  DEMO_REVIEW: [{ when: 'ANTI_ECO', share: 1 }],
  AIM_DM: [{ when: 'OPENING', share: 1 }],
  SCRIM: [{ when: 'TRADES', share: 1 }],
  BOOTCAMP: [{ when: 'RETAKE', share: 0.5 }, { when: 'EXECUTE', share: 0.5 }, { when: 'TRADES', share: 0.5 }],
};
/** O mesmo para um bloco marcado. O dia de jogada afia o que ela faz: a entrada de TR, a retomada ou o primeiro duelo de CT. */
export function sharpensOf(state: FmCareerState, { kind, playId, callId, scrim }: TrainingBlock): { when: MatchTopic; share: number }[] {
  // Ensaio de chamada rende quando o técnico chama, e não na média do mapa.
  if (callId) return [];
  const aim = scrim && scrimTopic(state, scrim);
  // O dia é um só: metade no que se combinou, metade nas trocas que toda scrim cobra.
  if (aim) return aim === 'PISTOL' ? [{ when: 'TRADES', share: 0.5 }] : [{ when: aim, share: 0.5 }, { when: 'TRADES', share: 0.5 }];
  const play = kind === 'UTILITARIO' ? playOf(state, playId) : undefined;
  return play?.side === 'CT' ? [{ when: play.kind === 'RETAKE' ? 'RETAKE' : 'OPENING', share: 1 }] : BLOCK_SHARPENS[kind] ?? [];
}
/** O assunto extra de uma scrim combinada. Livro, calls, dupla e reserva cobram só a troca. */
function scrimTopic(state: FmCareerState, { aim, playId }: ScrimSetup): MatchTopic | 'PISTOL' | null {
  if (aim === 'PLAY') return sharpensOf(state, { kind: 'UTILITARIO', playId })[0].when;
  return aim === 'RETAKE' ? 'RETAKE' : aim === 'ECO' ? 'ANTI_ECO' : aim === 'PISTOL' ? 'PISTOL' : null;
}
/**
 * O que os dias do mesmo assunto rendem, em pontos por round na média do mapa. Um dia já entra em campo, o segundo é o
 * que mais paga, e do terceiro em diante satura.
 */
const SHARP_DAYS = [0, 0.5, 1.4, 1.8, 2.05, 2.2];
export const sharpnessOf = (days: number): number => {
  const whole = Math.min(SHARP_DAYS.length - 1, Math.floor(days));
  return SHARP_DAYS[whole] + (days - whole) * ((SHARP_DAYS[whole + 1] ?? SHARP_DAYS[whole]) - SHARP_DAYS[whole]);
};
/** Dias de um assunto numa semana em que cada um rende mais que o anterior. */
export const SHARP_FROM = 2;
/** O assunto que responde ao treino deles vale o dobro. */
export const ASKED = 2;
/** O que um fundamento em 100 rende na média do mapa. Em 50 não ajuda nem atrapalha. */
const FUNDAMENTAL = 1;
/** Na sessão individual o resto do time treina o assunto pela metade. */
const SOLO_SHARE = 0.5;

// ─── O treino deles ──────────────────────────────────────────────────────────

type RivalTopic = 'OPENING' | 'EXECUTE' | 'RETAKE' | 'TRADES';
/** O que cada assunto deles tira de nós, em que hora, e o treino nosso que responde. */
const RIVAL_DRILLS: Record<RivalTopic, { when: PrepWhen; ask: MatchTopic; label: string }> = {
  OPENING: { when: 'OPENING', ask: 'OPENING', label: 'Mira deles afiada' },
  EXECUTE: { when: 'DEFEND', ask: 'RETAKE', label: 'Entrada deles afiada' },
  RETAKE: { when: 'POSTPLANT', ask: 'EXECUTE', label: 'Retomada deles afiada' },
  TRADES: { when: 'TRADED', ask: 'TRADES', label: 'Trocas deles afiadas' },
};
const RIVAL_TOPICS = Object.keys(RIVAL_DRILLS) as RivalTopic[];
/** Quem corre treina mira; quem espera, a entrada; quem estuda, a retomada; o resto joga scrim. */
const STYLE_TRAINS: Record<TeamStyle, RivalTopic> = { AGRESSIVO: 'OPENING', LENTO: 'EXECUTE', ANTI_STRAT: 'RETAKE', PADRAO: 'TRADES' };
/** Parte das semanas em que eles ficam no assunto do próprio estilo. */
const STYLE_WEEKS = 0.55;
/** O que o treino deles tira de nós, em pontos por round na média do mapa. É igual em todo assunto: a chance não entrega qual foi. */
const THEIR_DRILL = 2.5;
/** O que um ano de treino soma a isso, no clube de ponta: é o que o nosso fundamento também ganha. */
const THEIR_YEAR = 4;
const theirDrill = (state: FmCareerState, opponent: RealClub): number => THEIR_DRILL + THEIR_YEAR * rivalRoutine(state, opponent);

/** O que o adversário treinou nesta semana. O clube, o jeito dele de jogar e a semana decidem. */
export function rivalDrill(state: FmCareerState, opponent: RealClub): { topic: RivalTopic; when: PrepWhen; ask: MatchTopic; label: string } {
  const { style } = rivalStyle(opponent);
  const rng = makeRng(hashSeed(`${drawPrefix(state)}${opponent.id}-${style}-${absWeek(state)}-treino`));
  const own = STYLE_TRAINS[style];
  const others = RIVAL_TOPICS.filter((t) => t !== own);
  const topic = rng() < STYLE_WEEKS ? own : others[Math.floor(rng() * others.length)];
  return { topic, ...RIVAL_DRILLS[topic] };
}
/** O assunto que este adversário pede nesta semana: o que responde ao treino deles. */
export const rivalAsk = (state: FmCareerState, opponent: RealClub): MatchTopic => rivalDrill(state, opponent).ask;

/** A ficha contra. Sem estudo a tela só sabe que eles treinaram alguma coisa, e a conta é a mesma. */
function theirCard(state: FmCareerState, opponent: RealClub, known: boolean): WeekCard {
  if (!known) return card('rival', 'RIVAL', 'ALWAYS', -theirDrill(state, opponent), 'Treino deles');
  const { when, label } = rivalDrill(state, opponent);
  return trained(card('rival', 'RIVAL', when, worth(when, -theirDrill(state, opponent)), label, hasStudied(state, opponent.id) ? {} : { secret: true }));
}

// ─── Assuntos da agenda ──────────────────────────────────────────────────────

type Fundamental = 'retake' | 'utility' | 'antiEco';
/** Os assuntos que a agenda afia. Os três primeiros têm nível de fundamento, que fica de uma semana para a outra. */
const DRILLS: { when: MatchTopic; side?: Side; level?: Fundamental; sharpened: string; steady: string; weak: string }[] = [
  { when: 'RETAKE', level: 'retake', sharpened: 'Retomada treinada', steady: 'Retomada em dia', weak: 'Retomada sem treino' },
  { when: 'EXECUTE', level: 'utility', sharpened: 'Utilitária treinada', steady: 'Utilitária em dia', weak: 'Utilitária sem treino' },
  { when: 'ANTI_ECO', level: 'antiEco', sharpened: 'Anti-eco treinado', steady: 'Anti-eco em dia', weak: 'Anti-eco sem treino' },
  { when: 'OPENING', side: 'CT', sharpened: 'Mira treinada', steady: '', weak: '' },
  { when: 'TRADES', side: 'TR', sharpened: 'Trocas treinadas', steady: '', weak: '' },
];

/** Dias de cada assunto já treinados nesta semana, fora os que o trabalho de domingo tomou, com o sábado em casa da anterior, e o último deles. */
function daysOf(state: FmCareerState): (topic: MatchTopic) => { days: number; last?: number } {
  const home = homeCarry(state);
  const now = absWeek(state), monday = firstDayOf(now);
  const kept = getDiary(state).weekTraining;
  if (kept?.weekAbs !== now && !home) return () => ({ days: 0 });
  const weekTraining = kept?.weekAbs === now ? kept : { applied: [], doneMask: 0 };
  const dates = [0, 1, 2, 3, 4].filter((d) => weekTraining.doneMask & (1 << d));
  const plan = state.workPlan;
  const taken = plan?.answer === 'DRILL' && isPlanReady(state, plan) ? TOPIC_BLOCK[plan.topic] : null;
  let left = SHARP_FROM;
  const free = weekTraining.applied.map((b, i) => ({ kind: b.kind, solo: !!b.playerId, sharpens: sharpensOf(state, b), day: monday + (dates[i] ?? 0) })).filter((b) => b.kind !== taken || left-- <= 0);
  // O último dia citado é o desta semana, quando houver.
  if (home) free.unshift({ kind: home.kind, solo: false, sharpens: sharpensOf(state, home), day: monday - 2 });
  return (topic) => {
    const mine = free.flatMap((b) => b.sharpens.filter((x) => x.when === topic).map((x) => ({ day: b.day, share: x.share * (b.solo ? SOLO_SHARE : 1) })));
    return { days: mine.reduce((sum, b) => sum + b.share, 0), last: mine.at(-1)?.day };
  };
}

/** O que os treinos de pistol desta semana somam em cada round de pistol. `more`: treinos ainda por contar. */
export function pistolDrillPp(state: FmCareerState, more = 0): number {
  const kept = getDiary(state).weekTraining;
  const done = kept?.weekAbs === absWeek(state) ? kept.applied.filter((b) => b.scrim?.aim === 'PISTOL').length : 0;
  return round1(worth('PISTOL', sharpnessOf((done + more) * 0.5)));
}

/** O treino da semana e o nível dos fundamentos, por situação. `ask` é o assunto que vale em dobro, quando se sabe. */
function trainingCards(state: FmCareerState, ask: MatchTopic | null): WeekCard[] {
  const days = daysOf(state);
  const pistol = pistolDrillPp(state);
  return [...(pistol ? [trained(card('drill-PISTOL', 'TRAINING', 'PISTOL', pistol, 'Pistol treinado'))] : []), ...DRILLS.map(({ when, side, level, sharpened, steady, weak }) => {
    const done = days(when);
    const sharp = sharpnessOf(done.days) * (when === ask ? ASKED : 1);
    const base = level ? ((state.weeklyPlan.proficiency[level] - 50) / 50) * FUNDAMENTAL : 0;
    const value = base + sharp;
    return trained(card(`drill-${when}`, 'TRAINING', when, worth(when, value, side), value < 0 ? weak : sharp ? sharpened : steady, { ...(side && { side }), ...(sharp > 0 && { day: done.last }) }));
  })];
}

/** Um assunto da agenda da semana: dias que ela dá a ele e quanto ele vale no jogo, na hora dele. */
export interface WeekDrill { when: MatchTopic; side?: Side; label: string; days: number; pp: number; asked: boolean }

/** Os blocos desta semana: os já feitos e os que a agenda ainda vai rodar. */
export function weekBlocks(state: FmCareerState): { day: number; block: TrainingBlock }[] {
  const { day: today, weekTraining } = getDiary(state);
  const done = trainedDays(state);
  const ran = done ? [...weekTraining!.applied] : [];
  const { blocks } = getWeeklySchedule(state);
  return [0, 1, 2, 3, 4].flatMap((day) => {
    const block = done & (1 << day) ? ran.shift() : canRunSchedule(state) && day >= today ? blocks[day] : undefined;
    return block ? [{ day, block }] : [];
  });
}

/** O que a agenda desta semana, feita e marcada, afia para o jogo. Vazia sem adversário ou com a partida já jogada. */
export function weekDrills(state: FmCareerState): WeekDrill[] {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent || state.lastMatchAbsWeek === absWeek(state)) return [];
  const week = weekBlocks(state);
  const full = withDiary(state, {
    weekTraining: { weekAbs: absWeek(state), doneMask: week.reduce((mask, { day }) => mask | (1 << day), 0), applied: week.map(({ block }) => block) },
  });
  const days = daysOf(full);
  // Só quem estudou sabe o que o jogo deles pede.
  const ask = hasStudied(state, opponent.id) ? rivalAsk(state, opponent) : null;
  // O trabalho de domingo já ocupa os dias dele e vale por conta própria.
  const work = workCard(full, state.selectedMapId, ask).map(({ when, label, pp }): WeekDrill => ({ when: when as MatchTopic, label, days: SHARP_FROM, pp, asked: false }));
  return [...work, ...DRILLS.map(({ when, side, sharpened }): WeekDrill => {
    const total = days(when).days;
    const pp = round1(worth(when, sharpnessOf(total) * (when === ask ? ASKED : 1), side));
    return { when, ...(side && { side }), label: sharpened, days: total, pp, asked: when === ask };
  })].filter((d) => d.days > 0).sort((a, b) => b.pp - a.pp || b.days - a.days);
}

// ─── Trabalho de domingo, duplas e ritmo ─────────────────────────────────────

/** O assunto que a última partida cobrou rende mais que um treino comum, e menos que o que responde ao rival. */
const REVIEWED = 1.5;
const WORK = SHARP_DAYS[SHARP_FROM] * REVIEWED;
const FOCUS_NAME: Record<MatchTopic, string> = {
  RETAKE: 'Foco: retomada', POSTPLANT: 'Foco: pós-plant', EXECUTE: 'Foco: entrada no bomb', SITE_A: 'Foco: defesa do A', SITE_B: 'Foco: defesa do B',
  OPENING: 'Foco: primeiro duelo', TRADES: 'Foco: troca de abates', ANTI_ECO: 'Foco: jogo contra eco',
};

/** O que cada resposta de domingo leva para o próximo jogo, em pontos nos rounds daquele assunto. */
export const workPp = (topic: MatchTopic, answer: FmWorkAnswer): number => round1(worth(topic, WORK * ANSWER_SHARE[answer]));

function workCard(state: FmCareerState, mapId: MapId, ask: MatchTopic | null): WeekCard[] {
  const focus = planFocus(state, mapId);
  const plan = state.workPlan;
  if (!focus || !plan) return [];
  // Os dois dias marcados no domingo caem no assunto que o rival da vez também pede: valem o pedido inteiro.
  const lift = plan.answer === 'DRILL' && focus.topic === ask ? ASKED / REVIEWED : 1;
  return [trained(card('focus', 'TRAINING', focus.topic, worth(focus.topic, WORK * focus.share * lift), FOCUS_NAME[focus.topic], { day: firstDayOf(plan.openedAbsWeek) + 6 }))];
}

/** Parte dos rounds em que a dupla conta: metade nas trocas, metade na entrada. */
const DUO_PART = 0.3;
/** O que as duplas do quinteto rendem, em pontos por round na média do mapa. */
export function duoAverage(state: FmCareerState): number {
  const { tradeKillBonus, flashAssistBonus } = getTeamworkBonus(state);
  return (tradeKillBonus + flashAssistBonus) * DUO_PART;
}
/** As duplas pesam direto no duelo: a ficha só diz quanto. */
function duoCard(state: FmCareerState): WeekCard[] {
  const value = duoAverage(state);
  return [card('duo', 'DUO', 'TRADES', worth('TRADES', value), value < 0 ? 'Duplas sem entrosamento' : 'Duplas entrosadas', { logit: 0 })];
}

const STYLE_NAME: Record<TeamStyle, string> = { PADRAO: 'Padrão', AGRESSIVO: 'Agressivo', LENTO: 'Lento', ANTI_STRAT: 'Anti-Strat' };

/** Como o adversário joga, pelo quinteto que ele põe em campo. */
export const rivalStyle = (opponent: RealClub): StyleRead => readTeam(startersOf(opponent));

/** Parte dos rounds em que o rival ainda está no estilo que o time preparou: apanhando, ele muda. */
export const STYLE_HOLD = 0.6;

/** O ritmo de cada lado: o da prancheta, ou a correria, quando o plano é tirar o jogo do controle. */
export const matchPace = (state: FmCareerState, opponentId: string, mapId: MapId, side: Side): TeamStyle =>
  (upsetPathOf(state, opponentId) === 'CHAOS' ? 'AGRESSIVO' : resolveFmSidePlan(state, mapId, side).pace);

/** O ritmo escolhido para cada lado contra o jeito deles. A partida soma o ritmo por conta própria, round a round. */
export function styleCards(state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] {
  const { style } = rivalStyle(opponent);
  return (['TR', 'CT'] as const).flatMap((side) => {
    const pace = matchPace(state, opponent.id, mapId, side);
    const pp = matchupPp(pace, style);
    return pp ? [card(`style-${side.toLowerCase()}`, 'STYLE', side, pp, STYLE_NAME[pace], decidedOn(state, `style-${mapId}-${side}`))] : [];
  });
}

// ─── A lista ─────────────────────────────────────────────────────────────────

/** Menos que isto na média do mapa não muda round nenhum: a ficha não entra na lista nem na conta. */
const MIN_AVERAGE = 0.1;

const weighs = (c: WeekCard): boolean => Math.abs(averagePp(c)) >= MIN_AVERAGE;

/** Só o que a agenda e o trabalho de domingo deixaram afiado. */
export const drillPrep = (state: FmCareerState, opponent: RealClub, mapId: MapId, known = true): WeekCard[] => {
  const ask = known ? rivalAsk(state, opponent) : null;
  return [...workCard(state, mapId, ask), ...trainingCards(state, ask)].filter(weighs);
};

/**
 * Uma ficha por coisa que o jogador preparou contra este adversário neste mapa, o que o vestiário leva para o servidor e
 * o que eles treinaram. O ritmo fica de fora: a partida soma. O plano contra o favorito também: vem de upset.ts, e o que
 * pune um costume já leva a resposta ao adversário. `known` = falso é a conta de quem ainda não estudou.
 */
export function careerPrep(state: FmCareerState, opponent: RealClub, mapId: MapId, known = true): WeekCard[] {
  const answer = answerFor(state, opponent, mapId);
  return [
    ...[
      ...(answer && upsetPathOf(state, opponent.id) !== 'VICE' ? [answer.card] : []), ...drillPrep(state, opponent, mapId, known), theirCard(state, opponent, known), ...bookCards(state, opponent, mapId), ...duoCard(state), ...storyCards(state),
    ].filter(weighs),
    // Cada jogada sai em poucos rounds: sozinha ela pesa pouco, e é o livro inteiro que conta.
    ...playCards(state, mapPlays(state, opponent, mapId, rehearsedCall(answer)), mapId),
  ];
}
/** A mesma lista com o que a tela pode contar: o que eles treinaram e o que isso pede só aparecem depois do estudo. */
export const seenPrep = (state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] => careerPrep(state, opponent, mapId, hasStudied(state, opponent.id));

/** Um ponto por round, na média do mapa, em pontos de força. Medido na partida: 8 pontos por round dão perto de 19% de mapas a mais. */
export const PP_STRENGTH = 0.6;

const capBench = (pp: number): number => Math.min(MAX_BENCH_PP, Math.max(-MAX_BENCH_PP, pp));

/** O preparo inteiro em pontos por round, na média do mapa. Sem ter estudado, o ritmo e o que o jogo deles pede ficam fora: contariam o segredo. */
export const prepAverage = (state: FmCareerState, opponent: RealClub, mapId: MapId, withStyle: boolean, known = true): number => capBench(
  careerPrep(state, opponent, mapId, known).reduce((sum, c) => sum + averagePp(c), 0)
  + (withStyle ? styleCards(state, opponent, mapId).reduce((sum, c) => sum + averagePp(c) * STYLE_HOLD, 0) : 0),
);

/** O mesmo, em pontos de força, para a partida que o assistente joga. */
export const prepStrength = (state: FmCareerState, opponent: RealClub, mapId: MapId, withStyle: boolean, known = true): number =>
  prepAverage(state, opponent, mapId, withStyle, known) * PP_STRENGTH;
