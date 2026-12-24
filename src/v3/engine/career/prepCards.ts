// As fichas da semana: cada coisa que o jogador preparou para um mapa, com o momento em que vale e quanto vale nele.
// A mesma lista alimenta a partida ao vivo, o jogo do assistente e as telas.
import type { RealClub } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, MatchTopic, PrepCard, PrepWhen, Side, TeamStyle } from '../../types.ts';
import { matchupPp, readLineupStyle } from '../coach.ts';
import type { StyleRead } from '../coach.ts';
import { averagePp, cardLogit, MAX_BENCH_PP } from '../prep.ts';
import { boardCards } from './boardCards.ts';
import { openDemoReview, optionOnMap, readHeatmap, rehearsedOption, repeatedSite, selectAntiStrat } from './demo.ts';
import { getActiveCounter, getHiddenVices, getRevealedVices, prepareCounter } from './depthMechanics.ts';
import { getTeamworkBonus } from './depth/lockerRoom.ts';
import { bookValues, getMapPlaybook, hasStudied } from './depth/playbook.ts';
import { canRunSchedule, getStaffAttributes, getWeeklySchedule } from './depth/staff.ts';
import type { AntiEcoProtocol, CtSetup, PistolProtocol, TrainingBlock, TrainingBlockKind, TrSetup } from './depth/types.ts';
import { firstDayOf, getDiary, trainedDays, withDiary } from './diary.ts';
import { ANSWER_SHARE, isPlanReady, planFocus, TOPIC_BLOCK } from './review.ts';
import { absWeek, startersOf } from './shared.ts';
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

const mapAnswer = (state: FmCareerState, opponent: RealClub, option: AntiStratOption): RivalAnswer => {
  const { when, label } = optionCard(option);
  const value = hasStudied(state, opponent.id) ? option.bonusPct + analystEdge(state) : option.bonusPct * BLIND;
  return {
    id: option.id, from: 'MAP', label: option.label, text: option.description,
    card: card('answer', 'STUDY', when, worth(when, value), label, decidedOn(state, 'answer')),
  };
};
const habitAnswer = (state: FmCareerState, opponent: RealClub, mapId: MapId, vice: HiddenVice): RivalAnswer => {
  const { when, side, label } = HABIT_CARD[vice.kind];
  const name = typeof label === 'string' ? label : label[repeatedSite(opponent.id, mapId)];
  return {
    id: vice.id, from: 'HABIT', label: vice.counterLabel, text: vice.counterPlan, habit: vice,
    card: card('answer', 'HABIT', when, worth(when, vice.bonusPct + analystEdge(state), side), name, { ...(side && { side }), ...decidedOn(state, 'answer') }),
  };
};

const onMap = (mapId: MapId) => (v: HiddenVice): boolean => v.mapId === null || v.mapId === mapId;
const byWorth = (a: RivalAnswer, b: RivalAnswer) => averagePp(b.card) - averagePp(a.card);

/** Tudo o que dá para ensaiar contra este time neste mapa, do que mais rende ao que menos rende. */
export function rivalAnswers(state: FmCareerState, opponent: RealClub, mapId: MapId): RivalAnswer[] {
  const habits = opponent.id === state.nextOpponentId ? getRevealedVices(state, 'ADVERSARIO') : [];
  return [
    ...readHeatmap(state, opponent, mapId).options.map((o) => mapAnswer(state, opponent, o)),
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
  if (option) return mapAnswer(state, opponent, option);
  return hasStudied(state, opponent.id) ? rivalAnswers(state, opponent, mapId)[0] : null;
}

/** Ensaia uma resposta da lista, no lugar da que estava. */
export function chooseAnswer(state: FmCareerState, answerId: string, mapId: MapId = state.selectedMapId): FmCareerState {
  const rival = state.nextOpponentId;
  if (!rival || state.liveMatch) return state;
  if (getRevealedVices(state, 'ADVERSARIO').some((v) => v.id === answerId)) return prepareCounter(state, answerId);
  return optionOnMap(state, rival, answerId, mapId) ? selectAntiStrat(openDemoReview(state, mapId), answerId) : state;
}

/** Costumes do adversário que aparecem neste mapa. Existem em campo com ou sem estudo; `known` diz se a tela pode avisar. */
export function rivalHabits(state: FmCareerState, opponent: RealClub, mapId: MapId): NonNullable<LiveMatchState['rivalHabits']> {
  return getHiddenVices(opponent, state.season).filter(onMap(mapId)).map((v) => ({ kind: v.kind, known: state.demoRoom.revealed.includes(v.id) }));
}

// ─── Livro ───────────────────────────────────────────────────────────────────

const CT_NAME: Record<CtSetup, string> = { '2-1-2': 'Defesa 2-1-2', '1-3-1': 'Defesa 1-3-1', AGGRESSIVE_INFO: 'Informação agressiva', RETAKE_HEAVY: 'Defesa de retomada' };
const TR_NAME: Record<TrSetup, string> = { DEFAULT_CONTROL: 'Default e controle', FAST_EXEC: 'Execução rápida', SPLIT_MID: 'Split pelo meio', LURK_PRESSURE: 'Pressão com lurk' };
const PISTOL_NAME: Record<PistolProtocol, string> = { EXECUCAO_RAPIDA: 'Pistol em bloco', DEFAULT_ESPACADO: 'Pistol espaçado', STACK_SURPRESA: 'Pistol em um lado só' };
const ECO_NAME: Record<AntiEcoProtocol, string> = { DISTANCIA: 'Eco deles: jogar longe', AGRESSIVO: 'Eco deles: caçar cedo', UTILITARIA_PESADA: 'Eco deles: granada' };

function bookCards(state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] {
  const book = getMapPlaybook(state, mapId);
  const { side, pistol, antiEco } = bookValues(state, opponent, mapId);
  const on = decidedOn(state, `book-${mapId}`);
  return [
    card('book-tr', 'BOOK', 'TR', side.TR, TR_NAME[book.trSetup], on),
    card('book-ct', 'BOOK', 'CT', side.CT, CT_NAME[book.ctSetup], on),
    card('pistol-tr', 'BOOK', 'PISTOL', pistol.TR, PISTOL_NAME[book.pistol.TR], { side: 'TR', ...on }),
    card('pistol-ct', 'BOOK', 'PISTOL', pistol.CT, PISTOL_NAME[book.pistol.CT], { side: 'CT', ...on }),
    card('anti-eco', 'BOOK', 'ANTI_ECO', antiEco, ECO_NAME[book.antiEco], on),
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
/** Um dia só não muda jogo: o assunto fica afiado no segundo dia da semana, e do quarto em diante quase não rende. */
const SHARP_DAYS = [0, 0, 0.5, 0.65, 0.72, 0.75];
export const sharpnessOf = (days: number): number => {
  const whole = Math.min(SHARP_DAYS.length - 1, Math.floor(days));
  return SHARP_DAYS[whole] + (days - whole) * ((SHARP_DAYS[whole + 1] ?? SHARP_DAYS[whole]) - SHARP_DAYS[whole]);
};
/** Dias de um assunto numa semana para ele virar ficha. */
export const SHARP_FROM = 2;
/** O assunto que o jogo pede rende mais que os outros. */
export const ASKED = 1.5;
/** O que um fundamento em 100 rende na média do mapa. Em 50 não ajuda nem atrapalha. */
const FUNDAMENTAL = 0.6;

/** O que cada jeito de jogar pede do outro lado: quem corre se ganha no primeiro duelo; quem espera, na retomada. */
const STYLE_ASKS: Record<TeamStyle, MatchTopic> = { AGRESSIVO: 'OPENING', LENTO: 'RETAKE', ANTI_STRAT: 'EXECUTE', PADRAO: 'TRADES' };
/** O assunto que este adversário pede. Treinado na semana, vale mais contra ele. */
export const rivalAsk = (opponent: RealClub): MatchTopic => STYLE_ASKS[rivalStyle(opponent).style];

type Fundamental = 'retake' | 'utility' | 'antiEco';
/** Os assuntos que a agenda afia. Os três primeiros têm nível de fundamento, que fica de uma semana para a outra. */
const DRILLS: { when: MatchTopic; side?: Side; level?: Fundamental; sharpened: string; steady: string; weak: string }[] = [
  { when: 'RETAKE', level: 'retake', sharpened: 'Retomada treinada', steady: 'Retomada em dia', weak: 'Retomada sem treino' },
  { when: 'EXECUTE', level: 'utility', sharpened: 'Utilitária treinada', steady: 'Utilitária em dia', weak: 'Utilitária sem treino' },
  { when: 'ANTI_ECO', level: 'antiEco', sharpened: 'Anti-eco treinado', steady: 'Anti-eco em dia', weak: 'Anti-eco sem treino' },
  { when: 'OPENING', side: 'CT', sharpened: 'Mira treinada', steady: '', weak: '' },
  { when: 'TRADES', side: 'TR', sharpened: 'Trocas treinadas', steady: '', weak: '' },
];

/** Dias de cada assunto já treinados nesta semana, fora os que o trabalho de domingo tomou, e o último deles. */
function daysOf(state: FmCareerState): (topic: MatchTopic) => { days: number; last?: number } {
  const { weekTraining } = getDiary(state);
  if (weekTraining?.weekAbs !== absWeek(state)) return () => ({ days: 0 });
  const monday = firstDayOf(weekTraining.weekAbs);
  const dates = [0, 1, 2, 3, 4].filter((d) => weekTraining.doneMask & (1 << d));
  const plan = state.workPlan;
  const taken = plan?.answer === 'DRILL' && isPlanReady(state, plan) ? TOPIC_BLOCK[plan.topic] : null;
  let left = SHARP_FROM;
  const free = weekTraining.applied.map((b, i) => ({ kind: b.kind, day: monday + (dates[i] ?? 0) })).filter((b) => b.kind !== taken || left-- <= 0);
  return (topic) => {
    const mine = free.flatMap((b) => (BLOCK_SHARPENS[b.kind] ?? []).filter((x) => x.when === topic).map((x) => ({ day: b.day, share: x.share })));
    return { days: mine.reduce((sum, b) => sum + b.share, 0), last: mine.at(-1)?.day };
  };
}

/** O treino da semana e o nível dos fundamentos, por situação. */
function trainingCards(state: FmCareerState, opponent: RealClub): WeekCard[] {
  const days = daysOf(state);
  const ask = rivalAsk(opponent);
  return DRILLS.map(({ when, side, level, sharpened, steady, weak }) => {
    const done = days(when);
    const sharp = sharpnessOf(done.days) * (when === ask ? ASKED : 1);
    const base = level ? ((state.weeklyPlan.proficiency[level] - 50) / 50) * FUNDAMENTAL : 0;
    const value = base + sharp;
    return trained(card(`drill-${when}`, 'TRAINING', when, worth(when, value, side), value < 0 ? weak : sharp ? sharpened : steady, { ...(side && { side }), ...(sharp > 0 && { day: done.last }) }));
  });
}

/** Um assunto da agenda da semana: dias que ela dá a ele e quanto ele vale no jogo, na hora dele. */
export interface WeekDrill { when: MatchTopic; side?: Side; label: string; days: number; pp: number; asked: boolean }

/** O que a agenda desta semana, feita e marcada, afia para o jogo. Vazia sem adversário ou com a partida já jogada. */
export function weekDrills(state: FmCareerState): WeekDrill[] {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent || state.lastMatchAbsWeek === absWeek(state)) return [];
  const { day, weekTraining } = getDiary(state);
  const done = trainedDays(state);
  const ran = done ? [...weekTraining!.applied] : [];
  const { blocks } = getWeeklySchedule(state);
  let doneMask = 0;
  const applied: TrainingBlock[] = [];
  for (const d of [0, 1, 2, 3, 4]) {
    const block = done & (1 << d) ? ran.shift() : canRunSchedule(state) && d >= day ? blocks[d] : undefined;
    if (!block) continue;
    applied.push(block);
    doneMask |= 1 << d;
  }
  const full = withDiary(state, { weekTraining: { weekAbs: absWeek(state), doneMask, applied } });
  const days = daysOf(full);
  const ask = rivalAsk(opponent);
  // O trabalho de domingo já ocupa os dias dele e vale por conta própria.
  const work = workCard(full, state.selectedMapId).map(({ when, label, pp }): WeekDrill => ({ when: when as MatchTopic, label, days: SHARP_FROM, pp, asked: false }));
  return [...work, ...DRILLS.map(({ when, side, sharpened }): WeekDrill => {
    const total = days(when).days;
    const pp = round1(worth(when, sharpnessOf(total) * (when === ask ? ASKED : 1), side));
    // Só quem estudou sabe o que o jogo deles pede.
    return { when, ...(side && { side }), label: sharpened, days: total, pp, asked: when === ask && hasStudied(state, opponent.id) };
  })].filter((d) => d.days > 0).sort((a, b) => b.pp - a.pp || b.days - a.days);
}

// ─── Trabalho de domingo, duplas e ritmo ─────────────────────────────────────

/** O assunto que a comissão levou para a semana vale um treino marcado de dois dias que o jogo pediu. */
const WORK = SHARP_DAYS[SHARP_FROM] * ASKED;
const FOCUS_NAME: Record<MatchTopic, string> = {
  RETAKE: 'Foco: retomada', POSTPLANT: 'Foco: pós-plant', EXECUTE: 'Foco: entrada no bomb', SITE_A: 'Foco: defesa do A', SITE_B: 'Foco: defesa do B',
  OPENING: 'Foco: primeiro duelo', TRADES: 'Foco: troca de abates', ANTI_ECO: 'Foco: jogo contra eco',
};

/** O que cada resposta de domingo leva para o próximo jogo, em pontos nos rounds daquele assunto. */
export const workPp = (topic: MatchTopic, answer: FmWorkAnswer): number => round1(worth(topic, WORK * ANSWER_SHARE[answer]));

function workCard(state: FmCareerState, mapId: MapId): WeekCard[] {
  const focus = planFocus(state, mapId);
  const plan = state.workPlan;
  if (!focus || !plan) return [];
  return [trained(card('focus', 'TRAINING', focus.topic, worth(focus.topic, WORK * focus.share), FOCUS_NAME[focus.topic], { day: firstDayOf(plan.openedAbsWeek) + 6 }))];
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
export const rivalStyle = (opponent: RealClub): StyleRead =>
  readLineupStyle(startersOf(opponent).map((p) => ({ nick: p.nick, role: p.role, skill: p.overall, age: p.age })));

/** Parte dos rounds em que o rival ainda está no estilo que o time preparou: apanhando, ele muda. */
export const STYLE_HOLD = 0.6;

/** O ritmo escolhido para cada lado contra o jeito deles. A partida soma o ritmo por conta própria, round a round. */
export function styleCards(state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] {
  const { style } = rivalStyle(opponent);
  return (['TR', 'CT'] as const).flatMap((side) => {
    const { pace } = resolveFmSidePlan(state, mapId, side);
    const pp = matchupPp(pace, style);
    return pp ? [card(`style-${side.toLowerCase()}`, 'STYLE', side, pp, STYLE_NAME[pace], decidedOn(state, `style-${mapId}-${side}`))] : [];
  });
}

// ─── A lista ─────────────────────────────────────────────────────────────────

/** Menos que isto na média do mapa não muda round nenhum: a ficha não entra na lista nem na conta. */
const MIN_AVERAGE = 0.1;

/** Uma ficha por coisa que o jogador preparou contra este adversário neste mapa, e o que o vestiário leva para o servidor. O ritmo fica de fora: a partida soma. */
export function careerPrep(state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] {
  const answer = chosenAnswer(state, opponent, mapId);
  return [
    ...(answer ? [answer.card] : []), ...workCard(state, mapId), ...trainingCards(state, opponent), ...bookCards(state, opponent, mapId), ...boardCards(state, opponent, mapId), ...duoCard(state), ...storyCards(state),
  ].filter((c) => Math.abs(averagePp(c)) >= MIN_AVERAGE);
}

/** Um ponto por round, na média do mapa, em pontos de força. Medido na partida: 8 pontos por round dão perto de 19% de mapas a mais. */
export const PP_STRENGTH = 0.6;

const capBench = (pp: number): number => Math.min(MAX_BENCH_PP, Math.max(-MAX_BENCH_PP, pp));

/** O preparo inteiro em pontos por round, na média do mapa. Sem ter estudado, o ritmo fica fora: contaria o segredo. */
export const prepAverage = (state: FmCareerState, opponent: RealClub, mapId: MapId, withStyle: boolean): number => capBench(
  careerPrep(state, opponent, mapId).reduce((sum, c) => sum + averagePp(c), 0)
  + (withStyle ? styleCards(state, opponent, mapId).reduce((sum, c) => sum + averagePp(c) * STYLE_HOLD, 0) : 0),
);

/** O mesmo, em pontos de força, para a partida que o assistente joga. */
export const prepStrength = (state: FmCareerState, opponent: RealClub, mapId: MapId, withStyle: boolean): number =>
  prepAverage(state, opponent, mapId, withStyle) * PP_STRENGTH;
