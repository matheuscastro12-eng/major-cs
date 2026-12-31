import { isLastChance, isMapOver, isMapPoint, isPistolRound, opensHalf, OVERTIME_HALF, OVERTIME_MONEY, PISTOL_MONEY, REGULATION_ROUNDS, roundsToWin, swapsBy } from './overtime.ts';
import { makeRng, pick, weightedIndex } from '../../engine/rng.ts';
import type { Rng } from '../../engine/rng.ts';
import { findPlan, MAP_LANES, MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS, STAGE_LANES } from '../data/maps.ts';
import { LANE_METRES } from '../data/laneLengths.ts';
import { OPPONENT_LINEUPS } from '../data/initialState.ts';
import type { Play, PlayKind } from '../data/plays.ts';
import type {
  BookCall, BuyType, CallDuty, CallRecord, CareerState, CareerTeamwork, CircuitStage, ClubInfo, CoachChoice, CoachState, CoachTimeoutSpeech, EmotionalState, GuideDuty, HighlightKind, LethalNade, LiveComm, LiveMatchState,
  LiveContact, LiveQuickCall, LiveUnit, MapId, MapMeta, NerveEvent, PlanMove, PlayerAttributes, PlayerRole, PlayMastery, PlayStyleId, PrepCard, RoundEndReason, RoundOrders, Side, TacticalPlan, TeamBoard, UnitGuide,
  TeamworkBonus, UnitMatchStats, UtilityId, VenueContext, WeaponId,
} from '../types.ts';
import {
  clamp, computeClubStrength, computeMapAdvantage, computeTeamRating, getNextOpponent, hashSeed,
} from './career.ts';
import {
  cloneCoach, COACH_CHOICES, coachAfterRound, coachIntermission, forceChance, giveOrder, planTells, resolveDecision, STYLE_TEMPO, styleOf, takeBuyOrder,
} from './coach.ts';
import type { CoachOrder } from './coach.ts';
import { blastDamage, refugeOf } from './cs/blast.ts';
import { bombMetres, bombNote, ENGINE_STEP, facesDanger, grip, inDanger, onBomb, openRound, plantAt, postedAt, stepEngine } from './cs/match.ts';
import type { MatchHooks } from './cs/match.ts';
import { atDoor, cloneSim } from './cs/state.ts';
import type { Stage } from './cs/state.ts';
import { flashArchitectBonus, headshotBonus, isEntering, playStyleEdge } from './playStyles.ts';
import {
  attributeEdge, castHolds, focusEdge, formSwing, OPENER_METRES, readSpeed, situationOf, tradeChance,
} from './roleplay.ts';
import { callInForce, callWait, isBait, noteCall, openCall } from './calls.ts';
import { bookBlocker, bookSuits, CALL_BOOK, isBookCall } from './callBook.ts';
import { heatOf, mustObey, obey } from './callObey.ts';
import { callPoints, entersByCall, isMute, isParked, isPatient, launchBook, rotationPace, runCalls } from './callPlays.ts';
import { guideBlocker, guideNow, guideOf, readGuide } from './guide.ts';
import { HABIT_ROUNDS, habitRoll, habitSite, habitWindow, hasHabit, hitSite, stackSite } from './habits.ts';
import { cutRhythm, fightTilt, freshNerves, nervesAfterRound } from './nerves.ts';
import { awaitedAt, awaitingAt } from './playMemory.ts';
import { CT_OPENINGS, postLean, TR_OPENINGS } from './openings.ts';
import { beat, carriesDoor, craftOf, drawPlay, fieldPp, keepNades, lateBy, livePlay, OPENING_SEC, slotOf, starOf, throwNades, watchPlay, wayOf } from './plays.ts';
import { benchLogit, cardLogit, closePrep, notePrep } from './prep.ts';
import { isOffBook, MOVE_SHAPE, MOVE_TEMPO, planMove } from './underdog.ts';
import { readRoundFacts } from './matchCauses.ts';
import { sightLevel } from './sight.ts';
import { classifyDemoBuy, EXECUTE_CLOCK_RANGE, ctHolds, ctRotationDelay, demoHeadshotRate, demoZoneOf, engineHeadStart, executeUtility, fillSetup, GUARDED_COST, guardedByCt, oneMoreAt, pickCtSetup, pickTrStrat, postplantHolds, rivalDefence, sampleFirstContact, sampleFirstZone, trHolds } from './tactics/demoPlaybooks.ts';
import type { DemoBuy, TrShape, TrStrat, Zone } from './tactics/demoPlaybooks.ts';
import * as exact from './exact.ts';
import { noted } from './proof.ts';

// ─── Regras ──────────────────────────────────────────────────────────────────

export const ROUND_SECONDS = 115;
export const C4_SECONDS = 40;
export const PLANT_SECONDS = 3.2;
const SMOKE_SECONDS = 18;
/** Mais perto que isto, um vê o outro mesmo dentro da smoke. */
const SMOKE_BLIND_M = 4;
const MOLOTOV_SECONDS = 7;
/** Metros que faltam ao segundo TR até o bomb quando as granadas saem: uns cinco segundos de corrida, o tempo de a smoke abrir. */
const UTILITY_M = 28;
export const INTERMISSION_SECONDS = 4;
const TRACER_SECONDS = 0.35;
/** Tempo do CT para se agrupar antes da retomada. */
const RETAKE_DELAY = 7;
/** Troca de posição no meio do round, em metros de caminho. */
const SHUFFLE_M = 40;
/** Sem plant até aqui, o TR inteiro converge para o bomb. */
export const LATE_ROUND_SECONDS = 35;
const STEP_SECONDS = 0.2;
/** Velocidade de corrida no CS2 (225 unidades), em metros por segundo. */
export const RUN_SPEED = 225 * 0.0254;
const MAX_MONEY = 16000;
const SITE_RADIUS = 5;
/** Na engine: metros a pé até a bomba em que o CT já pode ir desarmar. */
const DEFUSE_REACH_M = 14;
/** Segundos de defuse, com e sem kit. */
export const DEFUSE_SECONDS = { kit: 5, bare: 10 };
/** O clique da bomba é ouvido até esta distância de caminho, em metros, e quem ouve leva este tempo para reagir. */
const DEFUSE_HEARD_M = 45;
const DEFUSE_HEARD_SECONDS = 0.6;
/** Toque falso: solta neste ponto, se ainda sobra este tempo de bomba além do defuse inteiro. */
const TAP_SECONDS = 0.9;
const TAP_SLACK_SECONDS = 9;
const TAP_CHANCE = 0.45;
/** Falta tão pouco que o CT não solta nem tomando tiro. */
const STICK_SECONDS = 1.2;
/** Metros até o bomb em que a retomada espera o segundo CT. Na jogada de retomada, o terceiro, mais longe de quem segura o bomb. */
const REGROUP_M = 24;
const TOGETHER_M = 34;
/** A jogada de retomada já está em posição: volta assim que se junta. */
const TOGETHER_DELAY = 3;
/** Com dois a mais, o TR para de esperar a hora marcada: começa a execução depois deste tempo. */
const PRESS_SECONDS = 4;
/** Diferença de skill que vale um logit em cada duelo. Alta porque o round soma vários duelos. */
const SKILL_PER_LOGIT = 60;
/** O quanto o jogador passa da média do próprio time pesa mais: a estrela aparece no placar sem mudar a força do time. */
const STAR_PER_LOGIT = 80;
/** Dia bom ou ruim de cada um, em pontos de skill para cima ou para baixo. */
const FORM_POINTS = 5;
/** Logit de um jogador com tilt +100 contra um neutro. Pequeno: a mira pesa mais que o humor. */
const TILT_LOGIT = 0.08;
/** Logit de quem espera parado contra quem chega andando, para cada um dos dois. */
const HOLD_LOGIT = 0.15;
/** Logit a favor do TR no pistol. A Glock perde da USP no papel, e sem isto o CT levaria quase todos e a economia da metade. */
const PISTOL_LOGIT = 0.4;
/** Metros antes da linha de visão em que o jogador para. */
const PEEK_M = 1.5;
/** Fora da zona que briga primeiro, a paciência dura mais. */
const OTHER_ZONE_SECONDS = 20;
/** Quanto sobra da vontade de abrir o ângulo enquanto os dois ainda seguram posição. */
const PATIENT_PEEK = 0.01;
/** Tempo máximo da execução esperando o time se juntar perto do bomb. */
const GATHER_SECONDS = 24;
/** Quanto tempo a fila da execução espera por quem está longe, e a distância em metros que já conta como junto. */
const MARCH_SECONDS = 8;
const MARCH_GAP_M = 12;
/** Até onde quem está perto acompanha quem vai abrir. */
const TRADE_M = 25;
/** Desvio máximo, em metros, de quem entra no bomb para passar pelo parceiro caído. */
const TRADE_DETOUR_M = 8;
/** Depois de um abate no meio do mapa os dois lados se recolhem, e a próxima briga demora isto, em segundos. */
const REGROUP_SECONDS = { min: 8, spread: 14 };
const TRADE_SECONDS = 5;
/** Quem acabou de matar um companheiro está marcado: o parceiro abre o ângulo este tanto mais depressa e já chega atirando. */
const AVENGE_RATE = 3;
const AVENGE_CONTACT = 0.55;
/** Logit de quem chega para trocar: o outro acabou de atirar, está fora de posição e sem bala cheia. */
const AVENGE_LOGIT = 0.4;
/**
 * Fila da entrada, em metros atrás do entry: quem troca vem colado, o resto e a C4 em seguida. Na engine eles correm de
 * verdade e a fila é bem mais comprida: a de cada domínio está em CRAFT.
 */
const ENTRY_GAPS_M = [2.5, 5, 7.5, 10];
/** Mais atrás do que isto, o entry não segura ninguém: esperar parado na porta seria pior. */
const ENTRY_WAIT_M = 16;
const REPLAY_FRAME_SECONDS = 1;
/** O round inteiro, com plant no último segundo e um quadro a mais por abate. */
const REPLAY_MAX_FRAMES = 180;
const MAX_HIGHLIGHTS = 8;
const MAX_COMMS = 40;

interface WeaponSpec {
  price: number;
  body: number;
  head: number;
  range: number;
  /** Peso no duelo. */
  power: number;
  killReward: number;
  automatic: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  'AK-47': { price: 2700, body: 34, head: 111, range: 25, power: 1, killReward: 300, automatic: true },
  'M4A1-S': { price: 2900, body: 36, head: 92, range: 25, power: 0.98, killReward: 300, automatic: true },
  M4A4: { price: 2900, body: 31, head: 91, range: 24, power: 0.97, killReward: 300, automatic: true },
  AWP: { price: 4750, body: 112, head: 300, range: 34, power: 1.12, killReward: 100, automatic: false },
  'Desert Eagle': { price: 700, body: 50, head: 170, range: 20, power: 0.72, killReward: 300, automatic: false },
  'USP-S': { price: 0, body: 27, head: 95, range: 16, power: 0.58, killReward: 300, automatic: false },
  'Glock-18': { price: 0, body: 22, head: 78, range: 15, power: 0.54, killReward: 300, automatic: false },
  MP9: { price: 1250, body: 24, head: 72, range: 16, power: 0.76, killReward: 600, automatic: true },
  FAMAS: { price: 1950, body: 29, head: 86, range: 22, power: 0.87, killReward: 300, automatic: true },
  Galil: { price: 1800, body: 29, head: 92, range: 22, power: 0.87, killReward: 300, automatic: true },
  'SSG 08': { price: 1700, body: 74, head: 230, range: 30, power: 0.85, killReward: 300, automatic: false },
};
const UTILITY_PRICE: Record<UtilityId, number> = { smoke: 300, flash: 200, molotov: 400, he: 300 };

// ─── Movimento ───────────────────────────────────────────────────────────────

const laneGraphs = new Map<MapId, Map<string, string[]>>();

function laneGraph(mapId: MapId): Map<string, string[]> {
  let graph = laneGraphs.get(mapId);
  if (!graph) {
    graph = new Map();
    for (const [a, b] of MAP_LANES[mapId]) {
      graph.set(a, [...(graph.get(a) ?? []), b]);
      graph.set(b, [...(graph.get(b) ?? []), a]);
    }
    laneGraphs.set(mapId, graph);
  }
  return graph;
}

const pathCache = new Map<string, string[]>();

/** Menor caminho pelos corredores, em metros andados, sem incluir a origem. */
export function findPath(mapId: MapId, from: string, to: string): string[] {
  if (from === to) return [];
  const key = `${mapId}|${from}|${to}`;
  let path = pathCache.get(key);
  if (!path) {
    path = searchPath(mapId, from, to);
    pathCache.set(key, path);
  }
  return [...path];
}

/** Metros de caminho entre dois callouts vizinhos. */
export function laneMetres(mapId: MapId, from: string, to: string): number {
  const read = (lanes?: Readonly<Record<string, number>>) => lanes?.[`${from}|${to}`] ?? lanes?.[`${to}|${from}`];
  return read(LANE_METRES[mapId]) ?? read(STAGE_LANES[mapId]) ?? 20;
}

/** Caminho do TR antes da execução: prefere a volta por dentro do próprio lado a cruzar um ponto que o CT costuma segurar. */
export function quietPath(mapId: MapId, from: string, to: string): string[] {
  if (from === to) return [];
  const key = `${mapId}|${from}|${to}|quiet`;
  let path = pathCache.get(key);
  if (!path) {
    path = searchPath(mapId, from, to, guardedByCt(mapId));
    pathCache.set(key, path);
  }
  return [...path];
}

function searchPath(mapId: MapId, from: string, to: string, avoid?: ReadonlySet<string>): string[] {
  const graph = laneGraph(mapId);
  const walked = new Map<string, number>([[from, 0]]);
  const previous = new Map<string, string>();
  const open = new Set([from]);
  while (open.size) {
    const node = [...open].reduce((x, y) => (walked.get(y)! < walked.get(x)! ? y : x));
    open.delete(node);
    if (node === to) {
      const path = [to];
      for (let at = previous.get(to)!; at !== from; at = previous.get(at)!) path.unshift(at);
      return path;
    }
    for (const next of graph.get(node) ?? []) {
      const total = walked.get(node)! + laneMetres(mapId, node, next) * (avoid?.has(next) && next !== to ? GUARDED_COST : 1);
      if (total >= (walked.get(next) ?? Infinity)) continue;
      walked.set(next, total);
      previous.set(next, node);
      open.add(next);
    }
  }
  return [to];
}

export interface Position {
  x: number;
  y: number;
  z: number;
}

/** Onde a unidade está: o pé dela, com a engine; sem ela, o ponto do corredor, em que o y é o centro do callout. */
export function getUnitPosition(unit: LiveUnit, meta: MapMeta): Position {
  if (unit.pos) return unit.pos;
  const a = meta.landmarks[unit.originLandmark];
  const b = meta.landmarks[unit.targetLandmark];
  const t = unit.progress;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

/** Altura pesa mais, para separar os andares da Nuke. */
function distance(a: Position, b: Position): number {
  return exact.hypot(a.x - b.x, (a.y - b.y) * 2.5, a.z - b.z);
}

/** Onde a unidade está, ou para onde já está indo. */
export const nodeOf = (unit: LiveUnit) => unit.targetLandmark;

/** Troca o destino da unidade sem teleporte: ela termina o trecho atual ou dá meia-volta. */
export function setRoute(unit: LiveUnit, mapId: MapId, waypoints: string[]): void {
  const hops: string[] = [];
  let from = unit.targetLandmark;
  for (const waypoint of waypoints) {
    hops.push(...findPath(mapId, from, waypoint));
    from = waypoint;
  }
  if (unit.progress < 1) {
    if (hops[0] === unit.originLandmark) {
      hops.shift();
      [unit.originLandmark, unit.targetLandmark] = [unit.targetLandmark, unit.originLandmark];
      unit.progress = 1 - unit.progress;
    }
  } else {
    unit.originLandmark = unit.targetLandmark;
    const next = hops.shift();
    if (next) {
      unit.targetLandmark = next;
      unit.progress = 0;
    }
  }
  unit.route = hops;
}

function placeAt(unit: LiveUnit, landmark: string): void {
  unit.originLandmark = landmark;
  unit.targetLandmark = landmark;
  unit.progress = 1;
  unit.route = [];
}

/** `travel` em metros. O corredor tem o comprimento do caminho de verdade, com escada e curva, que é o que o boneco anda na tela. */
function advanceUnit(unit: LiveUnit, travel: number, mapId: MapId): void {
  let left = travel;
  while (left > 0 && unit.progress < 1) {
    const length = Math.max(0.5, laneMetres(mapId, unit.originLandmark, unit.targetLandmark));
    const need = (1 - unit.progress) * length;
    if (left < need) {
      unit.progress += left / length;
      return;
    }
    left -= need;
    const next = unit.route.shift();
    if (next) {
      unit.originLandmark = unit.targetLandmark;
      unit.targetLandmark = next;
      unit.progress = 0;
    } else {
      unit.progress = 1;
    }
  }
}

// ─── Comunicação ─────────────────────────────────────────────────────────────

const formatClock = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const matchClock = (m: LiveMatchState) => formatClock(m.c4State === 'planted' ? m.c4TimerSec : m.roundClockSec);

/** Escolhe uma frase sem gastar o rng da partida: narração não muda resultado. */
function say(m: LiveMatchState, speaker: LiveComm['speaker'], lines: string[]): void {
  const text = lines[hashSeed(`${m.id}-${m.round}-${m.commSeq}`) % lines.length];
  m.liveComms.unshift({ id: `${m.id}-c${m.commSeq++}`, round: m.round, clock: matchClock(m), at: m.roundElapsedSec, speaker, text });
  m.liveComms.length = Math.min(m.liveComms.length, MAX_COMMS);
}

/** O IGL chama um colega pelo nome. Quando o colega é ele mesmo, sai o que ele diria de si, ou nada: o rádio não conversa sozinho. */
function callOut(m: LiveMatchState, mate: LiveUnit, text: string, own?: string): void {
  const line = mate.role === 'IGL' ? own : text;
  if (line) say(m, 'IGL', [line]);
}

/** Arena vazia não canta. */
function crowd(m: LiveMatchState, lines: string[]): void {
  if (m.venueContext && m.venueContext.crowdSize >= 1000) say(m, 'TORCIDA', lines);
}

/** O nome da posição como está escrito no radar. */
const callout = (mapId: MapId, landmark: string) => MAP_UNIT_POSITIONS[mapId].calloutLabels.find(([name]) => name === landmark)?.[1] ?? 'BOMB';

// ─── Psicologia ──────────────────────────────────────────────────────────────

export function emotionalStateOf(tilt: number): EmotionalState {
  if (tilt >= 40) return 'ON_FIRE';
  if (tilt > -20) return 'FOCO';
  return tilt > -55 ? 'TENSO' : 'TILTADO';
}

/**
 * Quanto a arena amplia um golpe ruim. Até 20 anos sente mais a casa cheia; a partir de 25, sente menos.
 * Sem arena, sem idade ou com pressão baixa e média, vale 1.
 */
export function arenaTiltFactor(age: number | undefined, venue: VenueContext | undefined): number {
  if (age === undefined || !venue) return 1;
  const max = venue.pressure === 'MAXIMA';
  if (!max && venue.pressure !== 'ALTA') return 1;
  if (age <= 20) return max ? 1.7 : 1.4;
  if (age >= 25) return max ? 0.6 : 0.75;
  return 1;
}

function shiftTilt(m: LiveMatchState, unit: LiveUnit, delta: number): void {
  let change = delta;
  if (delta < 0) {
    change *= arenaTiltFactor(unit.age, m.venueContext);
    if (isUserUnit(m, unit)) change *= 1 - 0.06 * m.psychologistLevel;
    change *= unit.tiltFactor ?? 1;
  }
  setTilt(unit, unit.tilt + change);
}

function setTilt(unit: LiveUnit, tilt: number): void {
  unit.tilt = Math.round(clamp(tilt, -100, 100) * 10) / 10;
  unit.emotionalState = emotionalStateOf(unit.tilt);
}

/** Moral, pontos percentuais por round e por quantos rounds. */
export const SPEECH_EFFECT: Record<CoachTimeoutSpeech, readonly [morale: number, pp: number, rounds: number]> = {
  ACALMAR: [3, 1, 2], COBRAR: [-3, 3, 2], MOTIVAR: [5, 1.5, 2], AJUSTE_FRIO: [0, 3, 3],
};
const SPEECH_LINES: Record<CoachTimeoutSpeech, string> = {
  ACALMAR: 'Respira. O round passado acabou, joga o próximo.',
  COBRAR: 'Isso não é o nosso jogo. Quero todo mundo no protocolo agora.',
  MOTIVAR: 'Esse mapa é nosso! Fala alto e vai junto!',
  AJUSTE_FRIO: 'Sem emoção: troca a posição da AWP e fecha o espaçamento.',
};

/**
 * Fala do coach no timeout, uma por round. Mexe no tilt dos cinco, na moral e na mira dos próximos rounds:
 * ACALMAR puxa quem está mal para perto de zero; COBRAR acorda os experientes e pesa nos novatos;
 * MOTIVAR sobe todo mundo; AJUSTE_FRIO neutraliza os extremos e dá o maior ganho de precisão.
 */
export function applyCoachSpeech(
  match: LiveMatchState, speech: CoachTimeoutSpeech, psychologistLevel?: number,
): LiveMatchState {
  if (match.finished || match.lastSpeechRound === match.round) return match;
  const m = cloneMatch(match);
  const level = clamp(psychologistLevel ?? m.psychologistLevel, 0, 5);
  const boost = 1 + level * 0.1;
  m.lastSpeechRound = m.round;
  for (const u of m.units.filter((x) => isUserUnit(m, x))) {
    if (speech === 'ACALMAR') setTilt(u, u.tilt < 0 ? u.tilt * (1 - Math.min(0.95, 0.6 * boost)) : u.tilt * 0.9);
    else if (speech === 'MOTIVAR') setTilt(u, u.tilt + 16 * boost);
    else if (speech === 'AJUSTE_FRIO') setTilt(u, u.tilt * 0.5);
    else setTilt(u, u.tilt + ((u.age ?? 23) <= 20 ? -12 / boost : 18 * boost));
  }
  const [morale, bonus, rounds] = SPEECH_EFFECT[speech];
  m.userMorale = clamp(m.userMorale + morale, 0, 100);
  m.coachSpeechBonus = bonus * boost;
  m.coachSpeechRounds = rounds;
  m.lastSpeech = speech;
  takePause(m);
  say(m, 'IGL', [`Coach: “${SPEECH_LINES[speech]}”`]);
  return m;
}

/** Ordem do banco: forma de jogar, postura econômica ou compra do próximo round. Sem técnico na partida, não muda nada. */
export function applyCoachOrder(match: LiveMatchState, order: CoachOrder): LiveMatchState {
  if (!match.coach || match.finished) return match;
  const m = cloneMatch(match);
  giveOrder(m, order);
  return noted(match, m, 'order', order);
}

/** Responde a decisão pendente. Escolha que não é dela, ou sem decisão aberta, devolve a mesma partida. */
export function answerCoachDecision(match: LiveMatchState, choice: CoachChoice, by: 'TECNICO' | 'ASSISTENTE' = 'TECNICO'): LiveMatchState {
  if (!match.coach?.pending) return match;
  const m = cloneMatch(match);
  return resolveDecision(m, choice, by, setTilt) ? noted(match, m, 'bench', choice, by) : match;
}

// ─── Execuções ───────────────────────────────────────────────────────────────

export const siteLandmark = (mapId: MapId, site: 'A' | 'B') =>
  site === 'A' ? MAP_UNIT_POSITIONS[mapId].siteA : MAP_UNIT_POSITIONS[mapId].siteB;

/** Bomb em que o plano termina, ou null para um default. */
export function getPlanSite(plan: TacticalPlan): 'A' | 'B' | null {
  const { siteA, siteB } = MAP_UNIT_POSITIONS[plan.mapId];
  const ends = plan.routes.map((r) => r[r.length - 1]);
  return ends.includes(siteA) ? 'A' : ends.includes(siteB) ? 'B' : null;
}

/** Quantos metros a mais o segundo aceita andar para entrar com o parceiro em vez de abrir outra porta sozinho. */
const PAIR_METRES = 15;

/** Divide as unidades entre as rotas do plano, cada uma na entrada mais próxima com vaga. */
export function assignPlanRoutes(m: LiveMatchState, plan: TacticalPlan, units: LiveUnit[]): void {
  const capacity = Math.ceil(units.length / plan.routes.length);
  const load = plan.routes.map(() => 0);
  const site = siteLandmark(m.mapId, m.targetSite);
  const routeEndsOnSite = plan.routes.map((r) => r[r.length - 1] === site);
  // O portador do C4 escolhe primeiro, para cair numa rota que chega ao bomb.
  for (const unit of [...units].sort((a, b) => Number(b.hasC4) - Number(a.hasC4))) {
    const free = plan.routes.map((_, i) => i).filter((i) => load[i] < capacity);
    const onSite = unit.hasC4 ? free.filter((i) => routeEndsOnSite[i]) : [];
    // Entra na rota pelo ponto dela mais perto de onde já está: ninguém volta para trás só para começar do começo.
    const joins = plan.routes.map((r) => {
      const metres = r.map((node) => metresTo(m, unit, node));
      const index = metres.indexOf(Math.min(...metres));
      return { index, metres: metres[index] };
    });
    // Ninguém entra sozinho numa porta: a rota que já tem um chama o segundo.
    const cost = (i: number) => joins[i].metres + (load[i] === 1 ? -PAIR_METRES : load[i] * 12);
    const chosen = (onSite.length ? onSite : free).reduce((best, i) => (cost(i) < cost(best) ? i : best));
    load[chosen]++;
    const route = plan.routes[chosen].slice(joins[chosen].index);
    // Até entrar na rota, contorna os pontos do CT em vez de atravessar o outro bomb.
    const lead = unit.side === 'TR' ? quietPath(m.mapId, nodeOf(unit), route[0]) : [route[0]];
    setRoute(unit, m.mapId, [...lead, ...route.slice(1)]);
  }
}

/**
 * Granadas do execute. Quando a strat veio das demos (sem plano escolhido), usa as smokes e a molotov que o TR mais
 * jogou naquele bomb nas demos reais; com plano escolhido, valem as granadas do plano.
 */
function deployUtility(m: LiveMatchState, plan: TacticalPlan, fromDemos = !!m.trStratLabel): void {
  const play = livePlay(m, 'TR');
  if (play?.site === m.targetSite) {
    // Na jogada, cada um joga a sua.
    m.utilityPending = false;
    if (m.sim) throwNades(m, 'DOOR', true);
    else {
      m.activeSmokes = play.nades.filter((n) => n.kind === 'smoke').map((n) => n.at);
      m.smokeTimerSec = SMOKE_SECONDS;
      m.activeMolotov = play.nades.find((n) => n.kind === 'molotov')?.at ?? null;
      m.molotovTimerSec = MOLOTOV_SECONDS;
    }
    return;
  }
  const demo = fromDemos ? executeUtility(m.mapId, m.targetSite) : [];
  // O callout do bomb cobre o bomb inteiro nas demos. Aqui ele é o ponto do plant: smoke ali cegaria quem entra.
  const site = siteLandmark(m.mapId, m.targetSite);
  const smokes = [...new Set([...demo.filter((u) => u.type === 'smoke').map((u) => u.target), ...(demo.length ? plan.smokes : [])])]
    .filter((name) => name !== site).slice(0, 3);
  const molly = demo.find((u) => u.type === 'molotov')?.target;
  if (m.sim) {
    askUtility(m, 'TR', smokes.length ? smokes : plan.smokes, molly ?? plan.molly, site);
    return;
  }
  // A smoke do fake, se ainda está no ar, continua lá.
  m.activeSmokes = [...new Set([...m.activeSmokes, ...(smokes.length ? smokes : plan.smokes)])];
  m.smokeTimerSec = SMOKE_SECONDS;
  m.activeMolotov = molly ?? plan.molly;
  m.molotovTimerSec = MOLOTOV_SECONDS;
  m.utilityPending = false;
}

/** Quantos segundos a fumaça pedida espera alguém chegar aonde dá para jogá-la. */
const ASK_SEC = 9;

/** Com a engine, a granada precisa de alguém que a tenha e a jogue: o pedido fica na fila dela. */
function askUtility(m: LiveMatchState, side: Side, smokes: string[], molly: string | null, flashAt: string | null): void {
  m.utilityPending = false;
  m.sim!.asks.push(
    ...smokes.map((landmark) => ({ side, kind: 'smoke' as const, landmark, until: m.sim!.t + ASK_SEC })),
    ...(molly ? [{ side, kind: 'molotov' as const, landmark: molly }] : []),
    ...(flashAt ? [flashAt, smokes[0] ?? flashAt, flashAt].map((landmark) => ({ side, kind: 'flash' as const, landmark })) : []),
  );
}

/** Metros que faltam até o landmark, pelo caminho mais curto: até um bomb, os do corpo no mapa de verdade; no resto, os de corredor. */
export function metresTo(m: LiveMatchState, unit: LiveUnit, landmark: string): number {
  const site = unit.siteM && (['A', 'B'] as const).find((s) => siteLandmark(m.mapId, s) === landmark);
  if (site) return unit.siteM![site];
  let [from, left] = [unit.targetLandmark, (1 - unit.progress) * laneMetres(m.mapId, unit.originLandmark, unit.targetLandmark)];
  for (const hop of findPath(m.mapId, from, landmark)) {
    left += laneMetres(m.mapId, from, hop);
    from = hop;
  }
  return left;
}

/**
 * A caminho da execução ninguém atravessa o mapa sozinho: quem está na frente e sem parceiro por perto espera, onde
 * está, o próximo da fila chegar. O último da fila sempre anda, então a espera acaba. Devolve quem espera.
 */
function marchTogether(m: LiveMatchState): LiveUnit[] {
  if (m.executeAtClockSec - m.roundClockSec > MARCH_SECONDS || m.roundClockSec < LATE_ROUND_SECONDS || outnumbers(m)) return [];
  const site = siteLandmark(m.mapId, m.targetSite);
  const line = alive(m, 'TR').filter((u) => !isLurking(m, u)).map((u) => ({ u, left: metresTo(m, u, site) })).sort((a, b) => a.left - b.left);
  return line.filter(({ u, left }, i) => {
    const behind = line.slice(i + 1);
    return behind.length > 0 && !inContact(m, u) && !line.some((o) => o.u !== u && Math.abs(o.left - left) < MARCH_GAP_M && metresTo(m, o.u, nodeOf(u)) < MARCH_GAP_M * 2);
  }).map(({ u }) => u);
}

/**
 * Granada que sai com o time no meio do mapa apaga antes da entrada. Ela espera a dupla da frente chegar, e quem chega
 * primeiro espera junto, a não ser que o relógio já não deixe. Devolve quem fica parado esperando.
 */
function releaseUtility(m: LiveMatchState): LiveUnit[] {
  const site = siteLandmark(m.mapId, m.targetSite);
  const near = alive(m, 'TR').filter((u) => metresTo(m, u, site) <= UTILITY_M || (m.sim && atDoor(m.sim.bots[m.units.indexOf(u)])));
  if (!near.length) return [];
  // O pacote é o time menos o lurker e um atrasado. Passado o tempo de se juntar, vai em dupla.
  const team = alive(m, 'TR').filter((u) => !isLurking(m, u)).length;
  const patient = m.executeAtClockSec - m.roundClockSec < GATHER_SECONDS && !outnumbers(m);
  const pack = patient ? Math.ceil(team * craftOf(m, 'TR').pack) : Math.min(2, team);
  // Na jogada, a porta também espera quem tem granada para ela, e esse não para antes do lugar dele.
  const late = alive(m, 'TR').filter((u) => carriesDoor(m, u));
  if ((near.length < pack || (patient && late.length > 0)) && m.roundClockSec > LATE_ROUND_SECONDS) return near.filter((u) => !late.includes(u));
  const plan = planOf(m);
  const planned = getPlanSite(plan);
  // Depois de um rotate, as granadas do plano são do outro bomb: valem as que as demos jogam neste.
  deployUtility(m, plan, !!m.trStratLabel || (planned !== null && planned !== m.targetSite));
  return [];
}

/**
 * O plano diz para onde vai quem está nas posições clássicas. Os setups das demos usam outros callouts: quem não está na
 * tabela e segura o lado oposto vai para o bomb atacado. Sem bomb (default), só a tabela vale.
 */
function rotateDefenders(m: LiveMatchState, plan: TacticalPlan, units: LiveUnit[], site: 'A' | 'B' | null): void {
  const rotations = new Map(plan.ctRotations ?? []);
  for (const unit of units) {
    const to = rotations.get(nodeOf(unit)) ?? (site && nearestSite(m, unit) !== site ? siteLandmark(m.mapId, site) : undefined);
    if (to) setRoute(unit, m.mapId, [to]);
  }
}

export const alive = (m: LiveMatchState, side: Side) => m.units.filter((u) => u.alive && u.side === side);
const opposite = (side: Side): Side => (side === 'TR' ? 'CT' : 'TR');
const isUserUnit = (m: LiveMatchState, u: LiveUnit) => u.side === m.userSide;

/** Mesma lista de planos para os dois lados: a sugestão do round vem daqui. */
function planOf(m: LiveMatchState): TacticalPlan {
  return findPlan(m.mapId, m.roundPlanId) ?? MAP_TACTICAL_PLANS[m.mapId][0];
}

/** TR com pelo menos dois a mais, ou contra o último CT. */
function outnumbers(m: LiveMatchState): boolean {
  const [tr, ct] = [alive(m, 'TR').length, alive(m, 'CT').length];
  return tr >= ct + 2 || (ct === 1 && tr > 1);
}

/**
 * Vantagem não espera a hora marcada: o time fecha logo no bomb mais perto da C4, ou no da jogada, antes de o CT se arrumar.
 * Uma chamada do usuário, ou o plano que ele escolheu, continua mandando.
 */
function pressAdvantage(m: LiveMatchState, rng: Rng): void {
  if (callInForce(m, 'TR') || !outnumbers(m) || m.executeAtClockSec >= m.roundClockSec - PRESS_SECONDS) return;
  m.executeAtClockSec = m.roundClockSec - PRESS_SECONDS;
  const carrier = m.units.find((u) => u.alive && u.hasC4);
  if (!carrier || !m.trStratLabel || livePlay(m, 'TR')?.site) return;
  const far = (site: 'A' | 'B') => metresTo(m, carrier, siteLandmark(m.mapId, site));
  const site = far('A') <= far('B') ? 'A' : 'B';
  const plans = MAP_TACTICAL_PLANS[m.mapId].filter((p) => getPlanSite(p) === site);
  if (site === m.targetSite || !plans.length) return;
  m.targetSite = site;
  m.roundPlanId = pick(rng, plans).id;
  m.trStratLabel = m.trStratLabel.replace(/^[AB]/, site);
}

const exposure = new Map<string, boolean>();

/** Este ponto do corredor fica na mira de uma posição comum do outro lado? É o que o time sabe de cor, sem ver ninguém. */
function exposed(m: LiveMatchState, side: Side, from: string, to: string, progress: number, meta: MapMeta): boolean {
  const step = Math.round(progress * 12);
  const key = `${m.mapId}|${side}|${from}|${to}|${step}`;
  let seen = exposure.get(key);
  if (seen === undefined) {
    const zones: Zone[] = ['A', 'M', 'B'];
    const spot = { originLandmark: from, targetLandmark: to, progress: step / 12 };
    const angles = zones.flatMap((zone) => (side === 'TR' ? ctHolds(m.mapId, zone) : trSpots(m.mapId, zone)).filter((h) => h.share >= 0.08));
    seen = angles.some(({ k }) => sightLevel(meta, spot, { originLandmark: k, targetLandmark: k, progress: 1 }) === 2);
    exposure.set(key, seen);
  }
  return seen;
}

const zoneCache = new Map<string, Zone>();

/** Zona do callout pela régua das demos; o que o minerador não lista vai para o lado que mais o usa nas demos. */
export function zoneOf(mapId: MapId, landmark: string): Zone {
  const key = `${mapId}|${landmark}`;
  let zone = zoneCache.get(key) ?? demoZoneOf(mapId, landmark);
  if (!zone) {
    const zones: Zone[] = ['A', 'M', 'B'];
    const uses = (z: Zone) => [...ctHolds(mapId, z), ...trHolds(mapId, z)].reduce((sum, h) => sum + (h.k === landmark ? h.share : 0), 0);
    zone = zones.reduce((a, b) => (uses(b) > uses(a) ? b : a));
    if (!uses(zone)) zone = 'M';
    zoneCache.set(key, zone);
  }
  return zone;
}

/** Da decisão ao contato há uma corrida, por isso saem antes da hora medida. No terra da Nuke já se está de frente. */
const peekLead = (mapId: MapId): number => (mapId === 'de_nuke' ? 0 : 5);

/** Este jogador já procura briga, ou ainda segura a posição? Na execução, na retomada e com ordem do usuário, sempre procura. */
function opensAngles(m: LiveMatchState, unit: LiveUnit): boolean {
  if (m.roundPhase !== 'setup' || !m.braveAtSec || m.openerId === unit.id) return true;
  const order = callInForce(m, unit.side);
  if (order && !isPatient(order)) return order !== 'SEGURAR_BOMB';
  const own = ((m.units.indexOf(unit) * 7 + m.round * 3) % 10) * 0.8 - peekLead(m.mapId);
  const wait = m.firstZone && zoneOf(m.mapId, unit.targetLandmark) !== m.firstZone ? OTHER_ZONE_SECONDS : 0;
  return m.roundElapsedSec >= m.braveAtSec[unit.side] + own + wait;
}

/**
 * Antes da hora de brigar, ninguém corre para dentro da mira do outro: para na quina e segura o ângulo. O CT só se cuida
 * do lado de lá do mapa. Quem espera vai um pouco depois do outro, cada um no seu tempo.
 */
function respectAngles(m: LiveMatchState, meta: MapMeta): LiveUnit[] {
  const { sim } = m;
  if (sim) return m.units.filter((u, i) => u.alive && u.progress < 1 && !opensAngles(m, u) && facesDanger(meta.stage!, sim, i));
  if (!meta.sight || !m.braveAtSec) return [];
  return m.units.filter((u) => {
    if (!u.alive || u.progress >= 1 || opensAngles(m, u)) return false;
    const { originLandmark: from, targetLandmark: to } = u;
    const ahead = Math.min(1, u.progress + PEEK_M / Math.max(1, laneMetres(m.mapId, from, to)));
    // Passo do outro do lado de lá da quina: não sai de peito aberto.
    const next = { originLandmark: from, targetLandmark: to, progress: ahead };
    const heard = alive(m, opposite(u.side)).some((e) => sightLevel(meta, next, e) === 2 && sightLevel(meta, u, e) !== 2);
    if (heard) return true;
    if (u.side === 'CT' && pathMetres(m.mapId, 'TSpawn', to) > pathMetres(m.mapId, 'CTSpawn', to)) return false;
    return exposed(m, u.side, from, to, ahead, meta) && !exposed(m, u.side, from, to, u.progress, meta);
  });
}

const duoKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Pontos de troca entre estes dois. Sem conta própria da dupla, a média do time. */
const duoBonus = (teamwork: CareerTeamwork, a: string, b: string): number => teamwork.duos?.[duoKey(a, b)] ?? teamwork.tradeKillBonus;
/** O que a dupla soma à chance de ir buscar a troca: um quinto para mais ou para menos nas pontas. */
const chaseBonus = (m: LiveMatchState, mate: LiveUnit, fallen: LiveUnit): number =>
  (m.teamwork?.duos && isUserUnit(m, mate) ? duoBonus(m.teamwork, mate.id, fallen.id) * 0.025 : 0);

/** Companheiro caiu ali perto: quem está livre vai buscar a troca. Na execução e na retomada, passa por ali a caminho do bomb. */
function seekTrade(m: LiveMatchState, victim: LiveUnit, rng: Rng): void {
  const spot = nodeOf(victim);
  const reach = craftOf(m, victim.side).trade;
  const mate = alive(m, victim.side).filter((u) => !inContact(m, u) && metresTo(m, u, spot) < reach)
    .sort((a, b) => metresTo(m, a, spot) - metresTo(m, b, spot))[0];
  // Quem retoma não espera mais ninguém depois da primeira morte.
  if (m.c4State === 'planted' && victim.side === 'CT') m.retakeGo = true;
  if (!mate || isSaving(m, mate.side) || rng() > tradeChance(mate.attributes, m.roundPhase === 'setup' ? 0.7 : 0.6) + chaseBonus(m, mate, victim)) return;
  if (m.roundPhase === 'setup') {
    // Quem vai trocar não para na quina.
    m.openerId = mate.id;
    return setRoute(mate, m.mapId, [spot]);
  }
  // Quem segura o bomb, ou a bomba plantada, não larga a posição para correr longe.
  const attacking = (mate.side === 'TR') === (m.c4State === 'carried');
  if (!attacking && metresTo(m, mate, spot) > reach / 2) return;
  const goal = attacking ? siteLandmark(m.mapId, m.c4Site ?? m.targetSite) : null;
  // Quem já está na porta não volta para trás por causa do corpo.
  if (goal && metresTo(m, mate, spot) + pathMetres(m.mapId, spot, goal) > metresTo(m, mate, goal) + TRADE_DETOUR_M) return;
  setRoute(mate, m.mapId, goal && goal !== spot ? [spot, goal] : [spot]);
}

/** O outro acabou de matar um companheiro deste jogador? */
const isAvenging = (m: LiveMatchState, unit: LiveUnit, enemy: LiveUnit): boolean =>
  m.roundKills.some((k) => k.killerId === enemy.id && k.victimId !== unit.id && m.roundElapsedSec - k.t <= TRADE_SECONDS);

/**
 * Entrada em fila: o entry vai na frente, um parceiro colado para trocar, a C4 por último. Quem está adiantado espera ele
 * passar, menos em cima da hora ou se ele ficou longe demais. Devolve quem espera.
 */
function entryFirst(m: LiveMatchState): LiveUnit[] {
  if (m.utilityPending || m.roundClockSec < LATE_ROUND_SECONDS || outnumbers(m)) return [];
  const team = alive(m, 'TR');
  const entry = team.find((u) => slotOf(m, u) === 'ENTRY' && !u.hasC4);
  if (!entry || inContact(m, entry) || (entry.progress >= 1 && !entry.route.length)) return [];
  const site = siteLandmark(m.mapId, m.targetSite);
  const lead = metresTo(m, entry, site);
  if (lead > UTILITY_M + ENTRY_WAIT_M || m.roundKills.some((k) => m.roundElapsedSec - k.t <= TRADE_SECONDS)) return [];
  const rank = (u: LiveUnit) => Number(u.hasC4) * 100 + metresTo(m, u, site);
  const gaps = m.sim ? craftOf(m, 'TR').gaps : ENTRY_GAPS_M;
  return team.filter((u) => u !== entry && !isLurking(m, u)).sort((a, b) => rank(a) - rank(b)).filter((u, i) => {
    const ahead = lead - metresTo(m, u, site);
    return ahead > -(gaps[i] ?? 10) && ahead < ENTRY_WAIT_M;
  });
}

/** Quem já esperou e saiu não para de novo na mesma fila: anda e para a cada passo seria um soluço na tela. */
function waitOnce(m: LiveMatchState, line: 'MARCH' | 'ENTRY', wanted: LiveUnit[]): LiveUnit[] {
  const queue = m.queue?.line === line ? m.queue : { line, waiting: [], gone: [] };
  const gone = new Set([...queue.gone, ...queue.waiting.filter((id) => !wanted.some((u) => u.id === id))]);
  const waiting = wanted.filter((u) => !gone.has(u.id));
  m.queue = { line, waiting: waiting.map((u) => u.id), gone: [...gone] };
  return waiting;
}

/**
 * O lurker não entra com o pacote: segura do outro lado até a briga começar e chega pelas costas de quem rodou. Na jogada,
 * vale para quem tem o caminho terminando fora do bomb: cobre de lá e só fecha com alguém já dentro.
 */
function isLurking(m: LiveMatchState, unit: LiveUnit): boolean {
  if (unit.side !== 'TR' || unit.hasC4 || m.roundPhase !== 'execute' || !m.trStratLabel) return false;
  const play = livePlay(m, 'TR');
  if (play?.site === m.targetSite ? wayOf(m, play, unit).at(-1) === siteLandmark(m.mapId, play.site) : slotOf(m, unit) !== 'LURKER') return false;
  if (m.roundClockSec < LATE_ROUND_SECONDS || outnumbers(m) || alive(m, 'TR').length < 4) return false;
  if (hasHabit(m, 'LURK_TARDIO', 'TR')) return true;
  const site = siteLandmark(m.mapId, m.targetSite);
  return m.utilityPending || !alive(m, 'TR').some((u) => u !== unit && metresTo(m, u, site) < SITE_RADIUS * 1.5);
}

/**
 * O abate de abertura não vira uma fila de duelos: quem ficou no aberto volta para a última cobertura, e os dois times
 * esperam antes de abrir outro ângulo. Quem foi buscar a troca e quem já está atirando seguem.
 */
function regroupAfterKill(m: LiveMatchState, meta: MapMeta, rng: Rng): void {
  if (m.roundPhase !== 'setup' || !m.braveAtSec || !meta.sight || outnumbers(m)) return;
  const wait = m.roundElapsedSec + REGROUP_SECONDS.min + rng() * REGROUP_SECONDS.spread;
  m.braveAtSec = { TR: wait, CT: wait * 1.1 };
  if (!m.units.some((u) => u.alive && u.id === m.openerId && u.progress < 1)) m.openerId = null;
  const fallen = new Set(m.roundKills.slice(-1).map((k) => nodeOf(m.units.find((u) => u.id === k.victimId)!)));
  for (const u of m.units) {
    const { originLandmark: from, targetLandmark: to, progress } = u;
    if (!u.alive || progress >= 1 || inContact(m, u) || callInForce(m, u.side) || [to, ...u.route].some((n) => fallen.has(n))) continue;
    if (m.sim) {
      if (inDanger(meta.stage!, m.sim, m.units.indexOf(u))) setRoute(u, m.mapId, [from]);
      continue;
    }
    if (exposed(m, u.side, from, to, progress, meta) && !exposed(m, u.side, from, to, 0, meta)) setRoute(u, m.mapId, [from]);
  }
}

/** Não há round seguinte para levar a arma: ninguém deste lado guarda. */
export const allIn = (m: LiveMatchState, side: Side): boolean => isLastChance(m.round, ...(side === 'TR' ? [m.scoreTR, m.scoreCT] as const : [m.scoreCT, m.scoreTR] as const));

/** Um ou dois TRs contra três a mais, sem estar em cima do bomb: guarda a arma em vez de entrar para morrer. */
function saveLostRound(m: LiveMatchState): void {
  const team = alive(m, 'TR');
  if (m.trSaving || callInForce(m, 'TR') || allIn(m, 'TR') || !team.length || team.length + 3 > alive(m, 'CT').length) return;
  const site = siteLandmark(m.mapId, m.targetSite);
  const worth = team.some((u) => WEAPONS[u.weapon].price >= 1700);
  if (!worth || team.some((u) => metresTo(m, u, site) < UTILITY_M || inContact(m, u))) return;
  m.trSaving = true;
  for (const u of team) setRoute(u, m.mapId, ['TSpawn']);
}

/** Relógio mínimo, em segundos, para o CT sair caçando quem guardou a arma. */
const HUNT_CLOCK_SEC = 25;

/**
 * Três ou mais a mais e o TR escondido para salvar: dois CTs vão varrer até o spawn dele. Sem isso o round morria no
 * relógio com o TR intacto, e a arma que o CT deixou de tirar volta no round seguinte.
 */
function huntSavers(m: LiveMatchState): void {
  if (!m.trSaving || m.ctHunting || callInForce(m, 'CT') || m.roundClockSec < HUNT_CLOCK_SEC) return;
  const [tr, ct] = [alive(m, 'TR').length, alive(m, 'CT')];
  if (!tr || ct.length < tr + 3) return;
  m.ctHunting = true;
  const hunters = ct.filter((u) => !inContact(m, u)).sort((a, b) => metresTo(m, a, 'TSpawn') - metresTo(m, b, 'TSpawn')).slice(0, 2);
  for (const u of hunters) setRoute(u, m.mapId, ['TSpawn']);
}

/** Chance de quem busca a primeira briga ser o CT, avançando atrás de informação. Na engine ele paga por sair da posição. */
const CT_PUSH = 0.35;
const CT_PUSH_ENGINE = 0.2;

/**
 * Chegou a hora da primeira briga: um jogador da zona sorteada vai buscar o outro lado, e o parceiro mais perto segue
 * atrás para trocar. Sem isso cada um espera na sua quina e a briga acaba saindo em outro canto do mapa.
 */
function seekFirstFight(m: LiveMatchState, rng: Rng): void {
  if (m.firstFightSought || !m.braveAtSec || !m.firstZone || m.roundElapsedSec < m.braveAtSec.TR - peekLead(m.mapId)) return;
  m.firstFightSought = true;
  if (m.roundKills.length) return;
  const zone = m.firstZone;
  const order: Side[] = rng() < (m.sim ? CT_PUSH_ENGINE : CT_PUSH) ? ['CT', 'TR'] : ['TR', 'CT'];
  // No default a briga de abertura é de quem a jogada escolheu.
  const play = livePlay(m, 'TR');
  const star = play?.kind === 'DEFAULT' ? starOf(m, play) : undefined;
  for (const side of order) {
    if (callInForce(m, side) || isSaving(m, side)) continue;
    const foes = alive(m, opposite(side)).filter((u) => zoneOf(m.mapId, nodeOf(u)) === zone);
    const free = alive(m, side).filter((u) => !inContact(m, u));
    let mates = free.filter((u) => zoneOf(m.mapId, nodeOf(u)) === zone);
    // Ninguém do time ali (o TR da Train não fica no B antes da hora): vai quem estiver mais perto de lá.
    const near = (u: LiveUnit) => Math.min(...foes.map((foe) => metresTo(m, u, nodeOf(foe))));
    if (!mates.length && foes.length) {
      mates = free.filter((u) => !u.hasC4).sort((a, b) => near(a) - near(b)).slice(0, 1);
    }
    if (!foes.length || !mates.length) continue;
    const pairs = mates.flatMap((mate) => foes.map((foe) => ({ mate, foe, far: metresTo(m, mate, nodeOf(foe)) + OPENER_METRES[mate.role] }))).sort((a, b) => a.far - b.far);
    // Abre quem tem função de abrir, se estiver por perto. Quem leva a C4 não puxa a fila.
    const { mate, foe } = pairs.find((p) => p.mate === star) ?? pairs.find((p) => !p.mate.hasC4) ?? pairs[0];
    // O caminho mais curto às vezes corta por outra zona, e a briga sai lá: o TR entra pela porta do bomb.
    const door = side === 'TR' && zone !== 'M' ? doorTo(m.mapId, zone) : undefined;
    const detour = door && door !== nodeOf(mate) && findPath(m.mapId, nodeOf(mate), nodeOf(foe))
      .some((n) => ![zoneOf(m.mapId, nodeOf(mate)), zone].includes(zoneOf(m.mapId, n)));
    const start = nodeOf(mate);
    // Na engine o CT que avança ganha um ponto e segura de lá: ir até a cara do TR parado é morrer.
    const short = m.sim && side === 'CT' ? findPath(m.mapId, start, nodeOf(foe)).at(-2) : undefined;
    if (!m.sim || side === 'TR' || short) setRoute(mate, m.mapId, short ? [short] : detour ? [door, nodeOf(foe)] : [nodeOf(foe)]);
    m.openerId = mate.id;
    // Alguém vem colado para trocar, mesmo que saia de outra zona.
    const back = free.filter((u) => u !== mate && !u.hasC4 && (mates.includes(u) || metresTo(m, u, start) < TRADE_M)).sort((a, b) => metresTo(m, a, start) - metresTo(m, b, start))[0];
    if (back) setRoute(back, m.mapId, short ? [start] : start === nodeOf(back) ? [nodeOf(foe)] : [start, nodeOf(foe)]);
    return;
  }
}

/** Round parado não é todo mundo de estátua: de tempos em tempos alguém troca de posição, perto de onde está. */
function shufflePositions(m: LiveMatchState, dt: number, rng: Rng): void {
  m.shuffleInSec = (m.shuffleInSec ?? 20) - dt;
  if (m.shuffleInSec > 0) return;
  m.shuffleInSec = 3 + rng() * 4;
  const side: Side = rng() < 0.6 ? 'TR' : 'CT';
  // Na jogada ensaiada cada um segura o seu lugar.
  if (isSaving(m, side) || callInForce(m, side) || (livePlay(m, side) && m.play!.mastery !== 'RAW')) return;
  const idle = alive(m, side).filter((u) => u.progress >= 1 && !u.route.length && !inContact(m, u));
  if (!idle.length) return;
  const unit = pick(rng, idle);
  const taken = new Set(alive(m, side).map(nodeOf));
  const zones: Zone[] = ['A', 'M', 'B'];
  const spots = zones.flatMap((zone) => (side === 'TR' ? trSpots(m.mapId, zone) : ctHolds(m.mapId, zone)))
    .filter((h) => !taken.has(h.k) && metresTo(m, unit, h.k) < SHUFFLE_M);
  if (!spots.length) return;
  const to = spots[weightedIndex(rng, spots.map((h) => h.share))].k;
  setRoute(unit, m.mapId, side === 'TR' ? quietPath(m.mapId, nodeOf(unit), to) : [to]);
}

/** Depois disto, em segundos, quem abandona o meio já saiu dele. */
const MID_LEFT_AT = 20;
/** O CT que larga o meio: quem estava lá recua para o bomb mais perto, e o caminho fica aberto. */
function leaveMid(m: LiveMatchState): void {
  if (m.roundElapsedSec < MID_LEFT_AT || !hasHabit(m, 'MEIO_ABANDONADO', 'CT')) return;
  for (const u of alive(m, 'CT')) {
    if (u.progress < 1 || u.route.length || inContact(m, u) || zoneOf(m.mapId, u.targetLandmark) !== 'M') continue;
    setRoute(u, m.mapId, [siteLandmark(m.mapId, nearestSite(m, u))]);
  }
}

export const inContact = (m: LiveMatchState, unit: LiveUnit): boolean => {
  const i = m.units.indexOf(unit);
  return (m.contacts ?? []).some((c) => c.tr === i || c.ct === i);
};

export const pathMetres = (mapId: MapId, from: string, to: string): number =>
  findPath(mapId, from, to).reduce((sum, hop, i, path) => sum + laneMetres(mapId, i ? path[i - 1] : from, hop), 0);

const spotCache = new Map<string, { k: string; share: number }[]>();

/** Onde o TR para antes da execução, pelas demos. O bomb e o lado de lá do mapa ficam de fora: isso já é a entrada. */
export function trSpots(mapId: MapId, zone: Zone): { k: string; share: number }[] {
  const key = `${mapId}|${zone}`;
  let spots = spotCache.get(key);
  if (!spots) {
    const { siteA, siteB } = MAP_UNIT_POSITIONS[mapId];
    spots = trHolds(mapId, zone).filter(({ k }) => k !== siteA && k !== siteB
      && pathMetres(mapId, 'CTSpawn', k) > pathMetres(mapId, 'TSpawn', k) * (zone === 'M' ? 0.85 : 0.7));
    // Zona com um ponto só amontoa o time nele: parte fica nos pontos do caminho até lá.
    if (spots.length === 1) {
      const [{ k, share }] = spots;
      spots.push(...quietPath(mapId, 'TSpawn', k).slice(1, -1).map((name) => ({ k: name, share: share * 0.4 })));
    }
    spotCache.set(key, spots);
  }
  return spots;
}

/**
 * Formação de saída do TR, na ordem IGL, AWP, ENTRY, LURKER, ANCHOR: agrupado põe quatro ou cinco do mesmo lado, o split
 * divide três e dois, o default abre o mapa. Às vezes o grupo aparece longe do bomb que vai atacar.
 */
/** `ordered`: o técnico disse o bomb, e o time se junta do lado dele. */
function trFormation(m: LiveMatchState, strat: TrStrat, rng: Rng, ordered = false): string[] {
  const roll = ordered ? 0 : rng();
  const other = otherSite(strat.site);
  const main: Zone = strat.shape === 'default' || roll < 0.72 ? strat.site : roll < 0.92 ? 'M' : other;
  const side: Zone = main === 'M' ? strat.site : 'M';
  const zones: Zone[] = {
    grouped: [main, main, main, rng() < 0.3 ? main : rng() < 0.5 ? side : other, main],
    split: [main, side, main, side, main],
    default: ['M', 'M', main, other, main] as Zone[],
    late: ['M', 'M', main, 'M', 'M'] as Zone[],
  }[strat.shape];
  // A primeira briga sai onde as demos dizem, e para isso alguém precisa estar lá: vai o entry e, um pouco menos, o lurker.
  if (m.firstZone && !zones.includes(m.firstZone) && trSpots(m.mapId, m.firstZone).length) zones[rng() < 0.6 ? 2 : 3] = m.firstZone;
  const free = new Map<Zone, { k: string; share: number }[]>();
  return zones.map((zone, i) => {
    let spots = free.get(zone);
    if (!spots?.length) spots = [...trSpots(m.mapId, zone)];
    // O meio de alguns mapas é do CT: quem iria para lá espera do lado do bomb.
    if (!spots.length) spots = [...trSpots(m.mapId, strat.site)];
    if (!spots.length) return MAP_UNIT_POSITIONS[m.mapId].tr[i];
    // A raiz aproxima as chances: o ponto preferido das demos continua na frente, mas os outros aparecem.
    const [spot] = spots.splice(weightedIndex(rng, spots.map((h) => Math.sqrt(h.share))), 1);
    free.set(zone, spots);
    return spot.k;
  });
}

/** Ponto de TR mais perto do bomb, entre os que chegam nele sem passar por outra zona. */
export function doorTo(mapId: MapId, site: 'A' | 'B'): string | undefined {
  const bomb = siteLandmark(mapId, site);
  return (['A', 'M', 'B'] as Zone[]).flatMap((z) => trSpots(mapId, z))
    .filter(({ k }) => findPath(mapId, k, bomb).every((n) => [zoneOf(mapId, k), site].includes(zoneOf(mapId, n))))
    .sort((a, b) => pathMetres(mapId, a.k, bomb) - pathMetres(mapId, b.k, bomb))[0]?.k;
}

/**
 * O default abre o mapa, e as rotas dele não chegam ao bomb. Na hora de entrar o time fecha pelo plano daquele bomb que
 * pede menos caminhada a quem está vivo: os cinco vão para as mesmas portas, em vez de um de cada vez por onde estiver.
 * Só no mapa de verdade: os lados do duelo sorteado foram medidos com cada um entrando por onde estava.
 */
function closingPlan(m: LiveMatchState): TacticalPlan {
  const plan = planOf(m);
  return !m.sim || getPlanSite(plan) ? plan : nearestPlan(m, m.targetSite) ?? plan;
}

/** Metros que a C4 anda neste plano: até a rota mais perto que termina no bomb, e dali até o fim dela. */
function carryMetres(m: LiveMatchState, plan: TacticalPlan, bomb: string): number {
  const carrier = m.units.find((u) => u.alive && u.hasC4);
  if (!carrier) return 0;
  const trips = plan.routes.filter((r) => r.at(-1) === bomb).map((r) => {
    const metres = r.map((node) => metresTo(m, carrier, node));
    const join = metres.indexOf(Math.min(...metres));
    return { lead: metres[join], rest: r.slice(join + 1).reduce((sum, node, i) => sum + pathMetres(m.mapId, r[join + i], node), 0) };
  });
  if (!trips.length) return Infinity;
  const { lead, rest } = trips.reduce((a, b) => (b.lead < a.lead ? b : a));
  return lead + rest;
}

/** O plano deste bomb que pede menos caminhada a quem está vivo. Na troca de bomb conta também a viagem da C4. */
export function nearestPlan(m: LiveMatchState, site: 'A' | 'B', withC4 = false): TacticalPlan | undefined {
  const team = alive(m, 'TR');
  const bomb = siteLandmark(m.mapId, site);
  const walk = (p: TacticalPlan) => team.reduce((sum, u) => sum + Math.min(...p.routes.flat().map((node) => metresTo(m, u, node))), withC4 ? carryMetres(m, p, bomb) : 0);
  const onSite = MAP_TACTICAL_PLANS[m.mapId].filter((p) => getPlanSite(p) === site);
  return onSite.length ? onSite.reduce((a, b) => (walk(b) < walk(a) ? b : a)) : undefined;
}

function beginExecute(m: LiveMatchState): void {
  m.roundPhase = 'execute';
  // Quem chamou save fica no spawn: a execução programada não puxa ninguém de volta.
  if (isSaving(m, 'TR') || entersByCall(m)) return;
  // A jogada com caminho próprio manda. O default dela, e o round sem jogada, fecham pelo plano mais perto.
  const play = livePlay(m, 'TR');
  if (play && launchPlay(m, play)) return;
  const plan = closingPlan(m);
  m.roundPlanId = plan.id;
  m.utilityPending = true;
  // A jogada guardada vai calada: a defesa só roda quando enxerga o time chegando.
  if (m.userSide === 'TR' && m.plan?.move?.kind === 'HIDDEN') m.hushed = true;
  assignPlanRoutes(m, plan, alive(m, 'TR').filter((u) => !isLurking(m, u) && !isParked(m, u)));
  if (outnumbers(m)) sendCarrierToSite(m);
}

/**
 * Parte da demora de sempre até a outra metade da defesa rodar. Na jogada o time já está em cima do bomb quando ela sai, e o
 * barulho entrega antes. Sem isto, quem está longe só ficaria sabendo com a C4 no chão.
 */
const TOLD: Partial<Record<PlayKind, number>> = { EXEC: 0.5, SPLIT: 0.5, RUSH: 0.25 };
const toldBy = (m: LiveMatchState): number => {
  const play = livePlay(m, 'TR');
  return (play?.site === m.targetSite && TOLD[play.kind]) || 1;
};

/** Quantos homens a menos o outro bomb precisa ter para o default trocar de lado na hora de sair. Cru, ele não lê a defesa. */
const READS: Record<PlayMastery, number> = { RAW: 9, DRILLED: 2, SHARP: 1 };

/**
 * A hora da jogada: cada um vai pelo seu caminho. O default olha a defesa, troca de bomb se o outro estiver mais leve, e
 * segue como uma execução das demos. Devolve false quando o time já não joga o que estava combinado.
 */
function launchPlay(m: LiveMatchState, play: Play): boolean {
  if (play.kind === 'DEFAULT') {
    const other = otherSite(m.targetSite);
    if (foesNear(m, 'TR', m.targetSite) - foesNear(m, 'TR', other) >= READS[m.play!.mastery]) aimAt(m, other);
    return false;
  }
  if (play.kind === 'FAKE') {
    // Com poucos vivos não sobra isca: o time vai direto para o bomb da jogada.
    if (alive(m, 'TR').length < 4) aimAt(m, play.site!);
    if (m.targetSite === play.site) return false;
    makeCall(m, 'TR', 'FAKE', undefined, true);
    return true;
  }
  if (m.targetSite !== play.site) return false;
  m.utilityPending = true;
  throwNades(m, 'EARLY');
  for (const u of alive(m, 'TR')) followWay(m, play, u);
  if (outnumbers(m) || !m.units.some((u) => u.alive && u.hasC4 && u.route.at(-1) === siteLandmark(m.mapId, play.site!))) sendCarrierToSite(m);
  return true;
}

/** Sai do ponto de espera pelo caminho da jogada, sem cruzar os pontos do CT até entrar nele. */
function followWay(m: LiveMatchState, play: Play, u: LiveUnit): void {
  const [, ...way] = wayOf(m, play, u);
  if (way.length) setRoute(u, m.mapId, [...quietPath(m.mapId, nodeOf(u), way[0]), ...way.slice(1)]);
}

/** O bomb mais perto de onde a jogada deixa a C4. */
function bombSide(m: LiveMatchState, play: Play): 'A' | 'B' {
  const [spot] = wayOf(m, play, m.units.find((u) => m.play!.men[u.id] === 'ANCHOR')!);
  return pathMetres(m.mapId, spot, siteLandmark(m.mapId, 'A')) <= pathMetres(m.mapId, spot, siteLandmark(m.mapId, 'B')) ? 'A' : 'B';
}

/** Troca o bomb da execução, com um plano da casa que termine nele. No mapa de verdade, o que pede menos caminhada. */
export function aimAt(m: LiveMatchState, site: 'A' | 'B'): void {
  if (site === m.targetSite) return;
  const plans = MAP_TACTICAL_PLANS[m.mapId].filter((p) => getPlanSite(p) === site);
  const plan = m.sim ? nearestPlan(m, site, true) : plans[Math.floor(habitRoll(m, 'plan') * plans.length)];
  if (!plan) return;
  m.targetSite = site;
  m.roundPlanId = plan.id;
  m.trStratLabel = m.trStratLabel?.replace(/^[AB]/, site);
}

/** Quanto depois da flash o CT que avança sai do bomb, e quanto ele fica lá. */
const PUSH_FLASH_SEC = 1.4;
const PUSH_STAY_SEC = 16;
/** Metros até onde a granada do bomb reforçado cai em que o primeiro TR faz ela sair: abre na frente dele, e cada porta tem a sua hora. */
const STACK_NADES_M = 22;

/** Quem recuou depois de um abate retoma o lugar dele antes da hora. Cru, cada um segue de onde parou. */
function backToPost(m: LiveMatchState, play: Play): void {
  const { side } = play;
  if (isSaving(m, side) || m.roundElapsedSec < (m.braveAtSec?.[side] ?? 0)) return;
  for (const u of alive(m, side)) {
    const [spot] = wayOf(m, play, u);
    if (u.progress < 1 || u.route.length || u.id === m.openerId || nodeOf(u) === spot || inContact(m, u)) continue;
    if (play.kind !== 'DEFAULT' || u !== starOf(m, play)) setRoute(u, m.mapId, side === 'TR' ? quietPath(m.mapId, nodeOf(u), spot) : [spot]);
  }
}

/** O que a jogada faz fora da execução: as granadas de abertura, o avanço do CT e a volta dele, o bomb cheio que recebe a entrada. */
function runPlay(m: LiveMatchState): void {
  const { play: call } = m;
  const play = call && livePlay(m, call.side);
  if (!play || callInForce(m, play.side)) return;
  const setup = m.roundPhase === 'setup';
  if (setup && call.mastery !== 'RAW') backToPost(m, play);
  const open = OPENING_SEC[play.kind] ?? Infinity;
  if (setup && play.kind !== 'PUSH' && m.roundElapsedSec >= open) throwNades(m, play.side === 'TR' ? 'EARLY' : 'DOOR');
  if (play.kind === 'STACK' && m.roundPhase === 'execute' && m.targetSite === play.site) {
    const tr = alive(m, 'TR');
    throwNades(m, 'DOOR', false, ({ at }) => tr.some((u) => metresTo(m, u, at) < STACK_NADES_M));
  }
  if (play.kind !== 'PUSH' || !setup) return;
  const star = starOf(m, play);
  if (!star?.alive) return;
  // Cru, ele sai antes da flash.
  const out = open + PUSH_FLASH_SEC;
  if (m.roundElapsedSec >= (call.mastery === 'RAW' ? out + 1 : open)) throwNades(m, 'EARLY');
  if (m.roundElapsedSec >= out && beat(m, 'OUT')) {
    followWay(m, play, star);
    m.openerId = star.id;
  }
  if (m.roundElapsedSec >= out + PUSH_STAY_SEC && !inContact(m, star) && beat(m, 'BACK')) {
    setRoute(star, m.mapId, [wayOf(m, play, star)[0]]);
    if (m.openerId === star.id) m.openerId = null;
  }
}

/** Metros que fazem um posto do pós-plant perder dois terços do interesse de quem está longe dele, e até onde alguém anda por um. */
const HOLD_REACH_M = 90;
const HOLD_WALK_M = 60;

/** Depois do plant, metade do TR fica no bomb e o resto cruza a mira das entradas. `turn` muda quem fica onde. */
function holdSite(m: LiveMatchState, site: 'A' | 'B', turn = 0): void {
  const center = siteLandmark(m.mapId, site);
  const fromSpawn = (name: string) => findPath(m.mapId, 'TSpawn', name).length;
  // Entradas mais longe do TSpawn que o próprio bomb são o caminho do CT.
  const entries = (laneGraph(m.mapId).get(center) ?? []).filter((name) => fromSpawn(name) <= fromSpawn(center));
  const team = alive(m, 'TR');
  const holds = m.sim ? postplantHolds(m.mapId, site) : null;
  if (holds) {
    // Pelas demos: primeiro os lugares que faltam cobrir, depois quem está mais perto de cada um. Escolhendo cada um o seu, os do bomb ficavam todos nele.
    const count = new Map<string, number>();
    const free = [...team];
    for (let i = 0; free.length; i++) {
      const walk = (name: string) => Math.min(...free.map((u) => metresTo(m, u, name)));
      const worth = ([name, share]: readonly [string, number], k: number) =>
        (share / (1 + 1.8 * (count.get(name) ?? 0))) * (walk(name) > HOLD_WALK_M ? 0.01 : 1) * exact.exp(-walk(name) / HOLD_REACH_M) * (0.7 + 0.12 * ((i * 3 + k * 2 + turn) % 6));
      const [to] = holds.reduce((a, b) => (worth(b, holds.indexOf(b)) > worth(a, holds.indexOf(a)) ? b : a));
      count.set(to, (count.get(to) ?? 0) + 1);
      const u = free.reduce((a, b) => (metresTo(m, b, to) < metresTo(m, a, to) ? b : a));
      free.splice(free.indexOf(u), 1);
      if ((u.route.at(-1) ?? nodeOf(u)) !== to) setRoute(u, m.mapId, [to]);
    }
    return;
  }
  // Quem já está perto da bomba é quem fica nela.
  const inside = [...team].sort((a, b) => metresTo(m, a, center) - metresTo(m, b, center)).slice(0, Math.ceil(team.length / 2));
  for (const u of inside) if (nodeOf(u) !== center) setRoute(u, m.mapId, [center]);
  team.filter((u) => !inside.includes(u)).forEach((u, i) => {
    if (!entries.includes(nodeOf(u))) setRoute(u, m.mapId, [entries[(i + turn) % entries.length]]);
  });
}

/** Spawn a menos que isto do bomb plantado não esconde ninguém: o TR que guarda a entrada está ali (o A da Ancient). */
const HIDE_CLEAR_M = 40;
/** Folga mínima no relógio, em segundos, para quem ia salvar voltar e desarmar. */
const RESUME_SPARE_SEC = 1.5;
/** Para onde vai o CT que guarda a arma: o spawn, ou o outro bomb se o spawn estiver colado na bomba. */
function hideout(m: LiveMatchState): string {
  const site = m.c4Site;
  if (!site || pathMetres(m.mapId, siteLandmark(m.mapId, site), 'CTSpawn') >= HIDE_CLEAR_M) return 'CTSpawn';
  return siteLandmark(m.mapId, site === 'A' ? 'B' : 'A');
}

/** Retomada que não vale: dois a menos, ou o último sem kit contra mais de um. Com arma cara na mão, ele leva para o round seguinte. */
function hopelessRetake(m: LiveMatchState): boolean {
  if (allIn(m, 'CT')) return false;
  const [ct, tr] = [alive(m, 'CT'), alive(m, 'TR').length];
  if (ct.length + 2 <= tr) return true;
  return ct.length === 1 && tr === 2 && !ct[0].hasKit && WEAPONS[ct[0].weapon].price >= 1700;
}

/**
 * Metros que faltam até a C4 plantada. Na engine vale o chão, porque o corredor engana nos dois sentidos: dá zero a quem
 * segura um posto do bomb a 30 m dela, e 170 m a quem cortou caminho e já está do lado.
 */
const metresToBomb = (m: LiveMatchState, u: LiveUnit, site: string, meta: MapMeta): number =>
  (m.sim?.bomb ? bombMetres(m.sim, meta.stage!, m.units.indexOf(u)) : metresTo(m, u, site));

/**
 * A conta virou no meio do caminho: quem ainda está longe do bomb e fora de briga volta e guarda a arma. Quem já está
 * trocando tiro ou em cima da bomba segue sozinho, sem prender os outros na retomada.
 */
function abandonRetake(m: LiveMatchState, site: string, meta: MapMeta): void {
  if (callInForce(m, 'CT') || !hopelessRetake(m)) return;
  for (const u of alive(m, 'CT')) {
    if (inContact(m, u) || metresToBomb(m, u, site, meta) < REGROUP_M || (u.route.at(-1) ?? nodeOf(u)) === hideout(m)) continue;
    setRoute(u, m.mapId, [hideout(m)]);
  }
}

/**
 * A conta virou a favor de quem ia salvar (abateu no caminho, o TR caiu para a bomba): volta para desarmar se o
 * relógio ainda deixa. Ir embora com a bomba de graça no chão entrega o round.
 */
function resumeRetake(m: LiveMatchState, site: string, meta: MapMeta): void {
  if (callInForce(m, 'CT') || hopelessRetake(m)) return;
  const hide = hideout(m);
  for (const u of alive(m, 'CT')) {
    const leaving = (u.route.at(-1) ?? nodeOf(u)) === hide;
    if (leaving && !inContact(m, u) && defuseSpare(m, u, site, meta) >= RESUME_SPARE_SEC) setRoute(u, m.mapId, [site]);
  }
}

/** Com dois jogadores a menos, o CT guarda as armas em vez de retomar. */
function decideRetake(m: LiveMatchState, site: 'A' | 'B'): void {
  m.retakeAtC4Sec = null;
  m.retakeGo = false;
  const defenders = alive(m, 'CT');
  const save = hopelessRetake(m);
  for (const u of defenders) setRoute(u, m.mapId, [save ? hideout(m) : siteLandmark(m.mapId, site)]);
}

function sendCarrierToSite(m: LiveMatchState): void {
  const carrier = m.units.find((u) => u.alive && u.hasC4);
  if (carrier) setRoute(carrier, m.mapId, [siteLandmark(m.mapId, m.targetSite)]);
}

/**
 * Aplica o plano da prancheta: granadas, destinos, bônus e moral, e retoma a partida.
 * Com o usuário de CT, o plano é lido como antídoto: movem-se as rotações de CT.
 * A moral sobe uma vez por round. Plano de outro mapa ou partida encerrada não muda nada.
 */
export function applyTacticalTimeout(match: LiveMatchState, planId: string): LiveMatchState {
  const plan = findPlan(match.mapId, planId);
  if (!plan || match.finished || (match.proof && !pausesLeft(match))) return match;
  return noted(match, planTimeout(match, plan), 'plan', planId);
}

function planTimeout(match: LiveMatchState, plan: TacticalPlan): LiveMatchState {
  const m = cloneMatch(match);
  if (m.lastTimeoutRound !== m.round) {
    say(m, 'CASTER', [
      `Timeout tático! A prancheta está na mão do IGL: ${plan.name}.`,
      `Pausa pedida. Vem ajuste por aí: ${plan.name}.`,
    ]);
  }
  m.paused = false;
  takePause(m);
  // O plano da prancheta substitui a jogada e a chamada de quem parou, e o que ela deixou em segredo ou de isca. A do outro lado segue.
  dropPlay(m, m.userSide);
  const called = openCall(m, m.userSide);
  if (called && called.won === null) noteCall(m, called.id, { dropped: true });
  if (m.quickCall?.side === m.userSide) m.quickCall = null;
  if (m.userSide === 'TR') {
    m.hushed = false;
    m.noticedClockSec = null;
    if (m.coach?.play) m.coach.play = null;
  }
  m.activePlanId = plan.id;
  m.activeCalloutLabel = plan.name;
  m.tacticalBonus = plan.winProbBonus;
  if (m.lastTimeoutRound !== m.round) {
    m.userMorale = clamp(m.userMorale + plan.moraleBonus, 0, 100);
    m.lastTimeoutRound = m.round;
  }
  // Entre rounds só fica a escolha; a execução entra no próximo.
  if (m.roundPhase === 'ended') return m;
  // O combinado do plano contra o favorito acaba aqui: agora é o que está na prancheta.
  if (m.plan?.move) m.plan = { ...m.plan, move: null };
  // O plano acabou de ser escolhido: a strat das demos, que ainda está no estado, não manda nas granadas.
  // Com a engine, as do TR saem na entrada, e o CT joga as próprias.
  if (!m.sim) deployUtility(m, plan, false);
  // Pausa longe do bomb: as primeiras apagam no caminho, e o time joga outras na entrada.
  if (m.userSide === 'TR' && m.c4State === 'carried') m.utilityPending = true;
  const team = alive(m, m.userSide);
  if (m.userSide === 'CT') {
    rotateDefenders(m, plan, team, getPlanSite(plan));
    return m;
  }
  m.roundPlanId = plan.id;
  m.trStratLabel = null;
  if (m.c4State === 'carried') {
    m.targetSite = getPlanSite(plan) ?? m.targetSite;
    m.roundPhase = 'execute';
    m.executeAtClockSec = m.roundClockSec;
    m.ctRotated = false;
    m.plantProgressSec = 0;
  }
  if (team.length) assignPlanRoutes(m, plan, team);
  if (m.c4State === 'planted' && m.c4Site) {
    // Com a bomba no chão, quem segue o plano volta para protegê-la.
    const site = siteLandmark(m.mapId, m.c4Site);
    for (const unit of team) {
      const last = unit.route[unit.route.length - 1] ?? unit.targetLandmark;
      unit.route.push(...findPath(m.mapId, last, site));
    }
  }
  return m;
}

/** Lados do mapa em ordem de passos: em qual bomb a unidade está mais perto. */
export function nearestSite(m: LiveMatchState, unit: LiveUnit): 'A' | 'B' {
  const steps = (site: 'A' | 'B') => findPath(m.mapId, nodeOf(unit), siteLandmark(m.mapId, site)).length;
  return steps('A') <= steps('B') ? 'A' : 'B';
}

const otherSite = (site: 'A' | 'B') => (site === 'A' ? 'B' : 'A');

/** Pausas táticas do regulamento, e mais uma a cada prorrogação. */
const TIMEOUTS = 3;
export const timeoutsOf = (m: Pick<LiveMatchState, 'round'>): number => TIMEOUTS + Math.max(0, Math.ceil((m.round - REGULATION_ROUNDS) / (OVERTIME_HALF * 2)));

/** O round que a pausa vai pegar: o que está em jogo ou, no intervalo, o próximo. */
const pauseFor = (m: LiveMatchState): number => m.round + (m.roundPhase === 'ended' ? 1 : 0);

/** Quantas pausas o time ainda tem. A deste round, já pedida, continua valendo e não gasta outra. */
export const pausesLeft = (m: LiveMatchState): number => Math.max(m.pauseRound === pauseFor(m) ? 1 : 0, timeoutsOf(m) - (m.pauses ?? 0));

/** Uma pausa por round. Rival que volta da pausa com pressa sai correndo. */
function takePause(m: LiveMatchState): void {
  const round = pauseFor(m);
  if (m.pauseRound === round || !pausesLeft(m)) return;
  m.pauseRound = round;
  m.pauses = (m.pauses ?? 0) + 1;
  cutRhythm(m);
  const rival = opposite(m.userSide);
  if (m.roundPhase !== 'setup' || !hasHabit(m, 'PAUSA_PREVISIVEL', rival)) return;
  if (rival === 'TR') m.executeAtClockSec = Math.max(m.executeAtClockSec, m.roundClockSec - 2);
  else if (m.braveAtSec) m.braveAtSec = { ...m.braveAtSec, CT: Math.min(m.braveAtSec.CT, m.roundElapsedSec + 2) };
}

// ─── Chamadas no meio do round ───────────────────────────────────────────────

/** Quanto o TR segura a execução a mais, em segundos, e quando o CT que cansa de esperar sai atrás de informação. */
export const HOLD_SECONDS = 18;
const LURE_SECONDS = { min: 4, spread: 4 };
const LURE_CHANCE = 0.65;
/** Chance de cada CT livre comprar o barulho do fake, e de o TR comprar o bomb aberto. */
export const FAKE_CHANCE = 0.62;
/** O mesmo contra quem roda no primeiro barulho, e quanto antes ele roda. */
export const FAKE_CHANCE_EARLY = 0.92;
const EARLY_ROTATION = 0.5;
/** A rotação de quem já esperava o ataque num bomb: antes quando acerta, depois quando era no outro. */
const EXPECTED_ROTATION = { right: 0.7, wrong: 1.3 };
export const TRAP_CHANCE = 0.6;
/** Arma que vale levar para o próximo round. */
export const KEEP_PRICE = 1250;
/** Metros até o bomb novo em que o TR que chega calado é notado. */
const NOTICE_M = 24;

/** Bomb que a chamada visa agora, e o da isca. O botão mostra isto antes do clique. `wanted` escolhe o bomb nas do CT. */
export function callTarget(m: LiveMatchState, side: Side, call: LiveQuickCall, wanted?: 'A' | 'B'): Pick<CallRecord, 'site' | 'decoy'> {
  if (call === 'SAVE') return { site: null, decoy: null };
  if (isBookCall(call)) return { site: (m.c4State === 'planted' ? m.c4Site : wanted) ?? null, decoy: null };
  if (m.c4State === 'planted' && m.c4Site) return { site: m.c4Site, decoy: null };
  if (side === 'TR') return call === 'SEGURAR_BOMB' ? { site: m.targetSite, decoy: null } : { site: otherSite(m.targetSite), decoy: call === 'FAKE' ? m.targetSite : null };
  if (call === 'SEGURAR_BOMB') return { site: null, decoy: null };
  const team = alive(m, 'CT');
  const [thin, full] = team.filter((u) => nearestSite(m, u) === 'A').length * 2 < team.length ? (['A', 'B'] as const) : (['B', 'A'] as const);
  if (call === 'ROTACIONAR') return { site: wanted ?? thin, decoy: null };
  return { site: wanted ?? full, decoy: otherSite(wanted ?? full) };
}

/**
 * Chamada rápida no meio do round, para qualquer lado. Muda destinos na hora, e o outro lado reage ao que vê e ouve:
 * ROTACIONAR leva o TR calado ao outro bomb, ou junta CTs num deles;
 * FAKE faz barulho num bomb e joga no outro (de CT, um aparece num lado e o resto espera escondido no outro);
 * SEGURAR_BOMB trava posição e deixa o outro errar; SAVE recua e guarda as armas.
 * Entre rounds ou com a partida encerrada não muda nada.
 */
export function applyLiveQuickCall(match: LiveMatchState, side: Side, call: LiveQuickCall, wanted?: 'A' | 'B'): LiveMatchState {
  if (match.finished || match.roundPhase === 'ended' || !alive(match, side).length) return match;
  if (call === 'SAVE' && allIn(match, side)) return match;
  if (isBookCall(call) && (bookBlocker(match, side, call, wanted) || (CALL_BOOK[call].sites && !wanted))) return match;
  // Partida conferida: vale o que o painel deixaria chamar, só do lado da pessoa e com o intervalo entre as chamadas.
  if (match.proof && (side !== match.userSide || (call !== 'SAVE' && callWait(match, side)))) return match;
  const m = cloneMatch(match);
  makeCall(m, side, call, wanted);
  return noted(match, m, 'call', call, wanted ?? null);
}

/** Onde o jogador está indo, para desfazer a ordem de quem ainda não a ouviu. */
const wayNow = ({ originLandmark, targetLandmark, progress, route }: LiveUnit) => ({ originLandmark, targetLandmark, progress, route: [...route] });

function makeCall(m: LiveMatchState, side: Side, call: LiveQuickCall, wanted?: 'A' | 'B', own = false): void {
  const team = alive(m, side);
  const before = !own && mustObey(m, call) ? new Map(team.map((u) => [u.id, wayNow(u)])) : null;
  const suits = isBookCall(call) ? bookSuits(m, side, call, wanted) : 'flat', fit = suits === 'good' ? 1 : suits === 'bad' ? -1 : 0;
  const heat = before ? heatOf(m, side, call, callTarget(m, side, call, wanted).site) : 0;
  const { site, decoy } = callTarget(m, side, call, wanted);
  const planted = m.c4State === 'planted' && m.c4Site ? m.c4Site : null;
  const record: CallRecord = {
    id: `${m.round}-${m.calls?.length ?? 0}`, round: m.round, at: m.roundElapsedSec, side, call, site, decoy, planted: planted !== null, orders: [], testedAt: null, fooled: [],
    foesThen: site ? foesNear(m, side, site) : 0, foesThere: null, arrivedAt: null, noticedAt: null, won: null, saved: null, ...(own && { rehearsed: true }), ...(heat > 0 && { heat }), ...(fit && { fit }),
  };
  m.quickCall = { side, call };
  // A chamada é para o time inteiro: ninguém fica cumprindo o que era só dele.
  if (!own && side === m.userSide && m.guides) m.guides = m.guides.map((g) => (g.over ? g : { ...g, over: 'KEPT' }));
  // Quem saía para brigar pela chamada anterior já não é quem abre o round.
  const last = openCall(m, side);
  if (last?.star && last.star === m.openerId) m.openerId = null;
  m.calls = [...(m.calls ?? []), record];
  // Trocar de bomb ou salvar é largar a jogada. Segurar só adia.
  if (!own && call !== 'SEGURAR_BOMB') dropPlay(m, side);
  const tell = (units: LiveUnit[], duty: CallDuty) => units.forEach((u) => record.orders.push({ unitId: u.id, duty, to: u.route.at(-1) ?? nodeOf(u) }));
  const send = (units: LiveUnit[], duty: CallDuty, landmark: string, quiet = false) => {
    for (const u of units) setRoute(u, m.mapId, quiet ? quietPath(m.mapId, nodeOf(u), landmark) : [landmark]);
    tell(units, duty);
  };
  const closest = (units: LiveUnit[], landmark: string) => [...units].sort((a, b) => metresTo(m, a, landmark) - metresTo(m, b, landmark));

  if (isBookCall(call)) {
    launchBook(m, record, team, (units, duty, way, quiet) => {
      if (way.length) return units.forEach((u) => { setRoute(u, m.mapId, quiet ? quietPath(m.mapId, nodeOf(u), way[0]).concat(way.slice(1)) : way); tell([u], duty); });
      tell(units, duty);
    });
  } else if (call === 'SAVE') {
    send(team, 'SAVE', side === 'TR' ? 'TSpawn' : hideout(m));
    if (side === 'CT') m.retakeAtC4Sec = null;
  } else if (side === 'TR') {
    m.hushed = false;
    m.noticedClockSec = null;
    if (planted) {
      // Bomba no chão: qualquer chamada vira proteção do bomb.
      holdSite(m, planted);
      tell(team, 'HOLD');
    } else if (call === 'SEGURAR_BOMB') {
      // Ganha tempo: todos param onde estão, a execução espera, e o CT que não aguenta vem buscar.
      for (const u of team) setRoute(u, m.mapId, []);
      tell(team, 'HOLD');
      m.roundPhase = 'setup';
      m.utilityPending = false;
      m.ctRotated = false;
      m.executeAtClockSec = Math.max(LATE_ROUND_SECONDS, m.roundClockSec - HOLD_SECONDS);
      record.baitAt = m.roundElapsedSec + LURE_SECONDS.min + (hashSeed(`${m.id}-${record.id}`) % 100) / 100 * LURE_SECONDS.spread;
    } else {
      const old = siteLandmark(m.mapId, m.targetSite);
      // Na jogada ensaiada a isca é quem tem o caminho terminando no outro bomb, e o barulho são as granadas dela.
      const play = own ? livePlay(m, 'TR') : undefined;
      const baits = play ? team.filter((u) => !u.hasC4 && wayOf(m, play, u).at(-1) !== siteLandmark(m.mapId, site!))
        : decoy ? closest(team.filter((u) => !u.hasC4), old).slice(0, team.length > 3 ? 2 : 1) : [];
      m.targetSite = site!;
      m.trStratLabel = null;
      m.roundPhase = 'execute';
      m.executeAtClockSec = m.roundClockSec;
      m.plantProgressSec = 0;
      // O CT só roda quando descobre, e não porque a chamada saiu.
      m.ctRotated = false;
      m.hushed = true;
      send(team.filter((u) => !baits.includes(u)), 'GO', siteLandmark(m.mapId, site!), true);
      if (baits.length) {
        // Barulho da porta: quem entra para fazer fake morre e entrega que era fake.
        const door = doorTo(m.mapId, decoy!) ?? old;
        if (play) for (const u of baits) send([u], 'BAIT', wayOf(m, play, u).at(-1)!);
        else send(baits, 'BAIT', door);
        if (m.sim && play) throwNades(m, 'EARLY');
        else if (m.sim) askUtility(m, 'TR', [old], null, old);
        else {
          m.activeSmokes = [old];
          m.smokeTimerSec = SMOKE_SECONDS;
        }
        record.baitAt = m.roundElapsedSec + clamp(Math.min(...baits.map((u) => metresTo(m, u, door))) / RUN_SPEED, 2.5, 8);
      }
      // As do bomb de verdade saem quando o time chegar nele.
      m.utilityPending = true;
    }
  } else if (planted) {
    // Retomada: já, ou esperando juntar. O fake é o toque no kit, que chama o TR para a mira de quem cobre.
    m.retakeAtC4Sec = null;
    m.retakeGo = call === 'ROTACIONAR';
    send(team, 'GO', siteLandmark(m.mapId, planted));
  } else if (call === 'SEGURAR_BOMB') {
    tell(team, 'HOLD');
  } else {
    const there = siteLandmark(m.mapId, site!);
    const away = closest(team.filter((u) => nearestSite(m, u) !== site), there);
    if (call === 'ROTACIONAR') {
      reinforce(m, site!, away.slice(0, away.length > 1 ? Math.min(3, away.length - 1) : 1), (u, to) => send([u], 'GO', to));
    } else {
      const [seen] = closest(team, siteLandmark(m.mapId, decoy!));
      send([seen], 'BAIT', siteLandmark(m.mapId, decoy!));
      reinforce(m, site!, closest(team.filter((u) => u !== seen), there), (u, to) => send([u], 'GO', to));
      record.baitAt = m.roundElapsedSec + 5;
    }
    m.ctRotated = false;
  }
  if (before) {
    // O plano muda na hora. Cada um só muda de caminho quando ouve.
    for (const o of record.orders) {
      const u = team.find((x) => x.id === o.unitId)!, was = before.get(u.id)!, now = wayNow(u);
      Object.assign(o, obey(m, u, call, record.id, inContact(m, u)));
      // Sem caminho novo não há o que ouvir nem o que teimar.
      if (JSON.stringify(was) === JSON.stringify(now)) { o.mood = 'NOW'; continue; }
      Object.assign(u, was);
      if (o.mood === 'STUBBORN') continue;
      o.way = [now.targetLandmark, ...now.route];
    }
  }
  const at = planted ?? m.targetSite;
  if (isBookCall(call)) return say(m, 'IGL', BOOK_LINES[call].map((line) => line.replaceAll('{site}', site ?? at)));
  say(m, 'IGL', {
    ROTACIONAR: [side === 'TR' ? `Roda, roda! Vamos ${at}, sem fazer barulho.` : planted ? `Retoma o ${planted} agora, todo mundo junto!` : `Reforça o ${site}. Rápido, antes deles.`],
    FAKE: [side === 'TR' ? `Fake no ${decoy}! Barulho lá, C4 no ${site}.` : planted ? 'Toca no kit e solta. Eles vão aparecer.' : `Some do ${site} e aparece no ${decoy}. Deixa eles acharem que abriu.`],
    SEGURAR_BOMB: ['Segura! Ninguém dá a cara, joga pelo tempo.', 'Trava posição e espera o erro deles.'],
    SAVE: ['Save, save! Guarda a arma e vai para o próximo.'],
  }[call]);
}

const BOOK_LINES: Record<BookCall, string[]> = {
  EXECUTAR: ['Agora! Executa {site}, granada e entra!'], SPLIT: ['Split no {site}. Três por um lado, dois pelo outro, entra junto.'],
  CONTATO: ['Contato no {site}. Sem barulho e sem granada até eles verem a gente.'], MEIO: ['Toma o meio, três comigo. Flash e fecha a linha.'],
  PICK: ['Busca um pick e volta. Só com a flash.'], LURK: ['Segura aí. Espera o lurk chegar e a gente entra.'],
  POS_CRUZADO: ['Crossfire! Cada um num canto, um cobre o outro.'], JOGAR_BOMBA: ['Sai do bomb e joga pela bomba. Só aparece no clique.'],
  AVANCO: ['Avança com flash, pega a informação e volta.'], CEDER: ['Entrega o {site}. Todo mundo vivo e a gente retoma junto.'],
  INFO: ['Joga por informação. Vê, fala e sai.'], ROTACAO_CEDO: ['No primeiro barulho, roda. Não espera confirmar.'],
  CRUZADO: ['Cruza a mira no {site}. Um aparece, o outro mata.'], DOBRAR_AWP: ['Dobra com a AWP. Matou, troca de posição.'],
  CACAR_ECO: ['Eles estão sem dinheiro. Vamos para cima, em grupo.'],
};

/** Orienta um jogador do usuário. Vale a última, e a chamada do time derruba todas. */
export function applyGuide(match: LiveMatchState, unitId: string, duty: GuideDuty): LiveMatchState {
  const unit = match.units.find((u) => u.id === unitId);
  if (!unit || guideBlocker(match, unit, duty)) return match;
  const m = cloneMatch(match);
  const u = m.units.find((x) => x.id === unitId)!;
  const old = guideOf(m, unitId);
  if (old && !old.over) goBack(m, u, old);
  const { react, lasts } = readGuide(m, u, duty);
  const starts = m.roundElapsedSec + react;
  m.guides = [...(m.guides ?? []).filter((g) => g.unitId !== unitId), { unitId, duty, round: m.round, starts, until: starts + lasts, kills: u.kills }];
  return noted(match, m, 'guide', unitId, duty);
}

/** Volta ao lugar de antes, se nada mais mudou o destino dele. */
function goBack(m: LiveMatchState, u: LiveUnit, { to, back }: UnitGuide): void {
  if (to && back && u.alive && (u.route.at(-1) ?? nodeOf(u)) === to) setRoute(u, m.mapId, [back]);
}

/** Passos que ele adianta por conta da orientação. */
const PUSH_STEPS = 2;
/** Cada orientação em vigor: põe o jogador no caminho dela, e fecha quando ele mata, cai ou cumpre o tempo. */
function runGuides(m: LiveMatchState): void {
  if (!m.guides?.length) return;
  m.guides = m.guides.filter((g) => g.round === m.round).map((g) => {
    if (g.over) return g;
    const u = m.units.find((x) => x.id === g.unitId)!;
    if (!u.alive) return { ...g, over: 'DEAD' };
    const end = u.route.at(-1) ?? nodeOf(u);
    if (u.kills > g.kills && m.roundElapsedSec >= g.starts) { goBack(m, u, g); return { ...g, over: 'KILL' }; }
    if (m.roundElapsedSec >= g.until || u.fleeing || m.defuserId === u.id || (g.duty === 'SEGURA' && u.hasC4)) { goBack(m, u, g); return { ...g, over: 'KEPT' }; }
    if (m.roundElapsedSec < g.starts || g.duty === 'SEGURA') return g;
    if (g.duty === 'APOIA') {
      const [mate] = alive(m, u.side).filter((o) => o !== u).sort((a, b) => metresTo(m, u, nodeOf(a)) - metresTo(m, u, nodeOf(b)));
      if (!mate) return { ...g, over: 'KEPT' };
      if (g.to) return g;
      setRoute(u, m.mapId, [nodeOf(mate)]);
      return { ...g, to: nodeOf(mate), back: end };
    }
    // Quem já está a caminho só para de esperar. Quem está no posto avança e depois volta.
    if (g.to || u.progress < 1 || u.route.length || u.hasC4) return g;
    const aim = m.c4State === 'planted' && u.side === 'CT' ? siteLandmark(m.mapId, m.c4Site!) : u.side === 'CT' ? 'TSpawn' : m.c4State === 'planted' ? 'CTSpawn' : siteLandmark(m.mapId, m.targetSite);
    const to = findPath(m.mapId, nodeOf(u), aim).filter((x) => x !== nodeOf(u)).slice(0, PUSH_STEPS).at(-1);
    if (!to) return g;
    setRoute(u, m.mapId, [to]);
    return { ...g, to, back: end };
  });
}

/** O banco mandou outra coisa: a jogada do round acaba aqui, e o que ela guardava fica livre. */
function dropPlay(m: LiveMatchState, side: Side): void {
  if (!livePlay(m, side)) return;
  m.play = { ...m.play!, dropped: true };
  if (m.sim) m.sim.asks = m.sim.asks.filter((ask) => ask.side !== side || ask.at === undefined || ask.at <= m.sim!.t);
}

/** Cada CT que chega para fechar o bomb pega um callout que as demos seguram e ninguém cobre: juntos no mesmo canto caem na mesma granada. */
export function reinforce(m: LiveMatchState, site: 'A' | 'B', units: LiveUnit[], send: (u: LiveUnit, to: string) => void): void {
  const center = siteLandmark(m.mapId, site);
  const posts = m.sim ? ctHolds(m.mapId, site).filter((h) => h.share >= 0.08).sort((a, b) => b.share - a.share).map((h) => h.k) : [];
  const held = new Set(alive(m, 'CT').filter((u) => !units.includes(u)).map((u) => u.route.at(-1) ?? nodeOf(u)));
  for (const u of units) {
    const to = posts.find((k) => !held.has(k)) ?? center;
    held.add(to);
    send(u, to);
  }
}

/** Adversários de `side` mais perto deste bomb do que do outro. */
const foesNear = (m: LiveMatchState, side: Side, site: 'A' | 'B'): number => alive(m, opposite(side)).filter((u) => nearestSite(m, u) === site).length;

/** O CT percebe a troca de bomb: viu ou ouviu alguém perto do bomb novo, dois já a caminho dele, ou as granadas caindo. */
function noticesMove(m: LiveMatchState): boolean {
  if (!m.utilityPending) return true;
  const site = siteLandmark(m.mapId, m.targetSite);
  const old = siteLandmark(m.mapId, otherSite(m.targetSite));
  const pack = m.units.filter((u) => u.alive && u.side === 'TR' && !isBait(m, u));
  const { sim } = m;
  if (!sim) return pack.some((u) => metresTo(m, u, site) < NOTICE_M);
  const known = pack.filter((u) => {
    const k = sim.know.CT[m.units.indexOf(u)];
    return k !== null && sim.t - k.t < 1.5;
  });
  return known.some((u) => metresTo(m, u, site) < NOTICE_M) || known.filter((u) => metresTo(m, u, site) < metresTo(m, u, old)).length > 1;
}

/** A hora da verdade da isca: quem do outro lado acredita larga o que estava fazendo. */
function testBait(m: LiveMatchState, call: CallRecord | undefined, dt: number, rng: Rng): void {
  if (call?.baitAt === undefined || call.dropped || call.testedAt !== null || m.c4State !== 'carried' || m.roundElapsedSec + dt < call.baitAt - 1e-6) return;
  const foes = alive(m, opposite(call.side)).filter((u) => !inContact(m, u));
  let fooled: LiveUnit[] = [];
  if (call.side === 'CT') {
    // O TR vê um lado cheio e o outro vazio. Quem já está na porta não volta.
    const old = siteLandmark(m.mapId, m.targetSite);
    const late = m.roundPhase === 'execute' && foes.some((u) => metresTo(m, u, old) < UTILITY_M);
    if (m.targetSite !== call.site && !late && !callInForce(m, 'TR') && rng() < TRAP_CHANCE * (1 - 0.7 * (call.heat ?? 0))) {
      m.targetSite = call.site!;
      m.trStratLabel = null;
      m.roundPhase = 'execute';
      m.executeAtClockSec = m.roundClockSec;
      m.utilityPending = true;
      fooled = foes;
      for (const u of foes) setRoute(u, m.mapId, quietPath(m.mapId, nodeOf(u), siteLandmark(m.mapId, call.site!)));
    }
  } else if (call.call === 'FAKE') {
    const [real, fake] = [siteLandmark(m.mapId, call.site!), siteLandmark(m.mapId, call.decoy!)];
    const free = foes.filter((u) => nearestSite(m, u) !== call.decoy).sort((a, b) => metresTo(m, a, fake) - metresTo(m, b, fake));
    // A âncora do bomb de verdade não sai do lugar.
    const anchor = free.length > 1 ? [...free].sort((a, b) => metresTo(m, a, real) - metresTo(m, b, real))[0] : undefined;
    const chance = (hasHabit(m, 'ROTACIONA_CEDO', 'CT') || callInForce(m, 'CT') === 'ROTACAO_CEDO' ? FAKE_CHANCE_EARLY : FAKE_CHANCE) * (1 - 0.7 * (call.heat ?? 0));
    fooled = free.filter((u) => u !== anchor && rng() < chance);
    for (const u of fooled) setRoute(u, m.mapId, [fake]);
  } else if (rng() < LURE_CHANCE) {
    const reach = foes.flatMap((u) => alive(m, 'TR').map((o) => ({ u, to: nodeOf(o), far: metresTo(m, u, nodeOf(o)) }))).sort((a, b) => a.far - b.far)[0];
    const step = reach && findPath(m.mapId, nodeOf(reach.u), reach.to).at(-2);
    if (step) {
      fooled = [reach.u];
      m.openerId = reach.u.id;
      setRoute(reach.u, m.mapId, [step]);
    }
  }
  noteCall(m, call.id, { testedAt: m.roundElapsedSec, fooled: fooled.map((u) => u.id) });
}

/** Anota quando o time chegou onde a chamada mandou, e quantos esperavam por ele. */
function followCall(m: LiveMatchState, call: CallRecord | undefined): void {
  if (!call?.site || call.arrivedAt !== null || call.planted) return;
  const site = siteLandmark(m.mapId, call.site);
  const there = (u: LiveUnit, to: string) => metresTo(m, u, site) < SITE_RADIUS * 2 || (to !== site && metresTo(m, u, to) < SITE_RADIUS);
  if (!call.orders.some((o) => o.duty === 'GO' && m.units.some((u) => u.id === o.unitId && u.alive && there(u, o.to)))) return;
  noteCall(m, call.id, { arrivedAt: m.roundElapsedSec, foesThere: alive(m, opposite(call.side)).filter((u) => metresTo(m, u, site) < NOTICE_M).length });
}

/** Fecha as chamadas do round com o desfecho e o que o save guardou. */
function closeCalls(m: LiveMatchState, winnerSide: Side): void {
  for (const call of m.calls ?? []) {
    if (call.round !== m.round) continue;
    const guns = alive(m, call.side).map((u) => WEAPONS[u.weapon].price).filter((price) => price >= KEEP_PRICE);
    const since = m.roundKills.filter((k) => k.t >= call.at);
    const deaths = since.filter((k) => m.units.some((u) => u.id === k.victimId && u.side === call.side)).length;
    noteCall(m, call.id, { won: winnerSide === call.side, swing: { kills: since.length - deaths, deaths }, ...(call.call === 'SAVE' && { saved: { guns: guns.length, value: guns.reduce((a, b) => a + b, 0) } }) });
  }
}

// ─── Economia e compra ───────────────────────────────────────────────────────

const defaultPistol = (side: Side): WeaponId => (side === 'TR' ? 'Glock-18' : 'USP-S');

function stripGear(u: LiveUnit): void {
  u.weapon = defaultPistol(u.side);
  u.armor = 'none';
  u.hasKit = false;
  u.utilities = [];
}

/** Quanto a arma vale na mão de quem joga desta função: a AWP é da AWP, e os outros só ficam com ela se não têm rifle. */
function gunTier(weapon: WeaponId, role: LiveUnit['role']): number {
  const { price } = WEAPONS[weapon];
  if (weapon === 'AWP') return role === 'AWP' ? 5 : 2.5;
  return price >= 2700 ? 4 : price >= 1700 ? 3 : price >= 1000 ? 2 : price > 0 ? 1 : 0;
}

/** Com quem já tem arma boa a troca é de folga: sobra isto para o resto da compra. */
const UPGRADE_SPARE = 1300;
/** Abaixo disto o TR fica com a Galil e as granadas em vez da AK pelada. Nas demos é um em cada cinco. */
const TIGHT_AK = { money: 4600, chance: 0.5 };
/** O TR com dinheiro nem sempre vai de AWP. Nas demos ela está em 46% das compras cheias do TR e em 80% das do CT. */
const TR_AWP_CHANCE = 0.75;

/** Compra do jogador com o próprio dinheiro. A arma boa que ele deixa vai para quem do time está pior. */
function buyLoadout(u: LiveUnit, rng: Rng, team: LiveUnit[] = []): void {
  const spend = (cost: number) => {
    if (u.money < cost) return false;
    u.money -= cost;
    return true;
  };
  const had = u.weapon;
  const tier = gunTier(had, u.role);
  const budget = u.money - (tier >= 3 ? UPGRADE_SPARE : 650);
  const tight = u.money < TIGHT_AK.money && rng() < TIGHT_AK.chance;
  const rifles: WeaponId[] = u.side === 'TR'
    ? [...(tight ? [] : ['AK-47' as const]), 'Galil', 'Desert Eagle']
    : [u.id.length % 2 ? 'M4A1-S' : 'M4A4', 'FAMAS', 'MP9', 'Desert Eagle'];
  const sniper = u.role === 'AWP' && had !== 'AWP' && (u.side === 'CT' || rng() < TR_AWP_CHANCE);
  const weapon = (sniper ? ['AWP' as const, ...rifles] : rifles).find((w) => WEAPONS[w].price <= budget && gunTier(w, u.role) > tier);
  if (weapon && spend(WEAPONS[weapon].price)) {
    u.weapon = weapon;
    const needy = team.filter((x) => x !== u && gunTier(x.weapon, x.role) < tier).sort((a, b) => a.money - b.money)[0];
    if (needy && tier >= 2) needy.weapon = had;
  }
  if (u.armor !== 'helmet') {
    if (u.armor === 'none' && u.money >= 1000 && spend(1000)) u.armor = 'helmet';
    else if (u.armor === 'kevlar' && u.money >= 350 && spend(350)) u.armor = 'helmet';
    else if (u.armor === 'none' && spend(650)) u.armor = 'kevlar';
  }
  if (u.side === 'CT' && !u.hasKit && rng() < 0.6 && spend(400)) u.hasKit = true;
  for (const item of ['smoke', 'flash', 'molotov', 'he'] as const) {
    if (!u.utilities.includes(item) && spend(UTILITY_PRICE[item])) u.utilities.push(item);
  }
}

/** CT que já tem M4 e passa por cima de uma AK fica com ela metade das vezes. */
const AK_SWAP_CHANCE = 0.5;

/** Quem ganhou e está vivo troca a arma pela melhor que ficou no chão. Roda antes da compra, com os mortos ainda armados. */
function pickUpGuns(m: LiveMatchState, rng: Rng): void {
  const last = m.roundLog[m.roundLog.length - 1];
  if (!last || last.round !== m.round - 1 || opensHalf(m.round)) return;
  const floor = m.units.filter((u) => !u.alive && WEAPONS[u.weapon].price >= 1000).map((u) => u.weapon);
  const alive = m.units.filter((u) => u.alive && u.side === last.winnerSide).sort((a, b) => gunTier(a.weapon, a.role) - gunTier(b.weapon, b.role));
  for (const u of alive) {
    const tier = gunTier(u.weapon, u.role);
    let best = -1;
    floor.forEach((w, i) => { if (gunTier(w, u.role) > (best < 0 ? tier : gunTier(floor[best], u.role))) best = i; });
    if (best < 0 && u.side === 'CT' && WEAPONS[u.weapon].price === WEAPONS.M4A4.price && floor.includes('AK-47') && rng() < AK_SWAP_CHANCE) best = floor.indexOf('AK-47');
    if (best < 0) continue;
    const left = u.weapon;
    [u.weapon] = floor.splice(best, 1);
    if (WEAPONS[left].price >= 1000) floor.push(left);
  }
}

/** Dinheiro que paga rifle e colete com capacete, e o que paga AWP com colete e alguma granada. */
const FULL_BUY_MONEY = 3700;
const AWP_MONEY = 6100;

const lossStreak = (m: LiveMatchState, side: Side) => (side === m.userSide ? m.userLossStreak : m.opponentLossStreak);

/** Quem ganhou o round anterior compra o que der: depois do pistol, Galil ou FAMAS com colete já atropela o eco do outro lado. */
const justWon = (m: LiveMatchState, side: Side) => m.round > 1 && lossStreak(m, side) === 0;

function buyByOrder(m: LiveMatchState, u: LiveUnit, order: BuyType, rng: Rng): void {
  if (order === 'ECO') return;
  if (isPistolRound(m.round)) {
    if (order === 'HALF') {
      // Round pistol com foco em utilitários (e kit de defuse no CT) usando os $800 iniciais.
      if (u.side === 'CT' && !u.hasKit && u.money >= 400) {
        u.money -= 400;
        u.hasKit = true;
      }
      for (const item of ['smoke', 'flash', 'he', 'molotov'] as const) {
        if (!u.utilities.includes(item) && u.money >= UTILITY_PRICE[item]) {
          u.money -= UTILITY_PRICE[item];
          u.utilities.push(item);
        }
      }
      return;
    }
    // Compra padrão de pistol (FORCE = Colete $650); nunca compra rifle em pistol.
    buyLoadout(u, rng);
    return;
  }
  if (order === 'HALF' && !isArmed(u)) {
    // Metade do bolso, ou o que sobra depois de guardar a compra cheia do próximo: o que for maior.
    const spare = u.money + nextLossBonus(lossStreak(m, u.side)) - FULL_BUY_MONEY - 300;
    return buySpare(u, Math.max(spare, Math.floor(u.money / 2)), true);
  }
  // Quem guardou o rifle completa o resto; quem não alcança a compra cheia economiza.
  const canFull = justWon(m, u.side) || isArmed(u) || u.money >= FULL_BUY_MONEY;
  if (order === 'FULL' && !canFull) return;
  buyLoadout(u, rng);
}

const isArmed = (u: LiveUnit) => WEAPONS[u.weapon].price >= 1700;

/** Compra curta, sem passar de `spare`: pistola boa, colete e uma flash. `gun`: o CT troca a pistola pela MP9 quando dá. */
function buySpare(u: LiveUnit, spare: number, gun = false): void {
  const side: [number, () => void][] = [[WEAPONS['Desert Eagle'].price, () => { u.weapon = 'Desert Eagle'; }]];
  if (gun && u.side === 'CT' && spare >= WEAPONS.MP9.price + 650) side[0] = [WEAPONS.MP9.price, () => { u.weapon = 'MP9'; }];
  for (const [cost, take] of [
    ...side,
    [650, () => { if (u.armor === 'none') u.armor = 'kevlar'; }],
    [UTILITY_PRICE.flash, () => { if (!u.utilities.includes('flash')) u.utilities.push('flash'); }],
  ] as [number, () => void][]) {
    if (spare < cost || u.money < cost) continue;
    u.money -= cost;
    spare -= cost;
    take();
  }
}

/** O que cada um recebe se perder este round também. */
const nextLossBonus = (streak: number) => 1400 + 500 * Math.min(4, streak);

/**
 * Sem ordem de compra, o time decide junto como um time de verdade: todo mundo de rifle, ou todo mundo de pistola para
 * comprar no próximo. Compra também quem acabou de ganhar e quem não tem amanhã (fim de metade, match point); às vezes
 * força só para surpreender. Devolve se o time forçou.
 */
function buyAsTeam(m: LiveMatchState, side: Side, rng: Rng): boolean {
  const team = m.units.filter((u) => u.side === side);
  const everyone = () => [...team].sort((a, b) => Number(b.role === 'AWP') - Number(a.role === 'AWP')).forEach((u) => buyLoadout(u, rng, team));
  const buyAll = (forced: boolean) => { everyone(); return forced; };
  if (isPistolRound(m.round)) return buyAll(false);
  // Quem está rico dropa rifle para quem está sem.
  for (const poor of team.filter((u) => !isArmed(u) && u.money < FULL_BUY_MONEY).sort((a, b) => b.money - a.money)) {
    const missing = FULL_BUY_MONEY - poor.money;
    const rich = team.find((u) => u.money - missing >= FULL_BUY_MONEY + (isArmed(u) ? 0 : 1000));
    if (!rich) continue;
    pay(rich, -missing);
    pay(poor, missing);
  }
  // No CT o time banca a AWP: cada um dá o que não vai fazer falta na própria compra.
  const awper = side === 'CT' ? team.find((u) => u.role === 'AWP' && u.weapon !== 'AWP') : undefined;
  if (awper) {
    const spare = (u: LiveUnit) => Math.max(0, u.money - (isArmed(u) ? UPGRADE_SPARE : FULL_BUY_MONEY));
    const mates = team.filter((u) => u !== awper).sort((a, b) => spare(b) - spare(a));
    const missing = AWP_MONEY - awper.money;
    if (missing > 0 && mates.reduce((sum, u) => sum + spare(u), 0) >= missing) {
      let left = missing;
      for (const u of mates) {
        const gift = Math.min(left, spare(u));
        pay(u, -gift);
        left -= gift;
      }
      pay(awper, missing);
    }
  }
  const ready = team.filter((u) => isArmed(u) || u.money >= FULL_BUY_MONEY).length;
  const bonus = nextLossBonus(lossStreak(m, side));
  const [mine, theirs] = side === 'TR' ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  const noTomorrow = opensHalf(m.round + 1) || theirs === roundsToWin(mine, theirs) - 1 || (mine === roundsToWin(mine, theirs) - 1 && ready > 2);
  const lostPistol = isPistolRound(m.round - 1);
  const force = lostPistol && side !== m.userSide && m.rivalLean ? m.rivalLean.force : forceChance(m, side);
  const surprise = rng() < force || (lostPistol && hasHabit(m, 'FORCA_ECO', side));
  if (ready >= 4 || justWon(m, side)) return buyAll(false);
  if (noTomorrow || surprise) return buyAll(true);
  for (const u of team) {
    if (isArmed(u)) {
      buyLoadout(u, rng);
      continue;
    }
    // Eco: só sai o que não atrapalha a compra cheia do próximo round.
    buySpare(u, u.money + bonus - FULL_BUY_MONEY - 300);
  }
  return false;
}

function pay(u: LiveUnit, amount: number): void {
  u.money = clamp(u.money + amount, 0, MAX_MONEY);
}

// ─── Rounds ──────────────────────────────────────────────────────────────────

export const getUserScore = (m: LiveMatchState) => (m.userSide === 'TR' ? m.scoreTR : m.scoreCT);
export const getOpponentScore = (m: LiveMatchState) => (m.userSide === 'TR' ? m.scoreCT : m.scoreTR);

/** Valor médio de equipamento do lado, como nas demos: a pistola inicial vale 200. */
function averageEquipment(m: LiveMatchState, side: Side): number {
  const team = alive(m, side);
  const value = (u: LiveUnit) => (WEAPONS[u.weapon].price || 200) + { none: 0, kevlar: 650, helmet: 1000 }[u.armor]
    + (u.hasKit ? 400 : 0) + u.utilities.reduce((s, item) => s + UTILITY_PRICE[item], 0);
  return team.reduce((s, u) => s + value(u), 0) / Math.max(1, team.length);
}

const demoBuyOf = (m: LiveMatchState, side: Side): DemoBuy => classifyDemoBuy(isPistolRound(m.round), averageEquipment(m, side));

/** Plano da casa que mais parece com a strat real: default para default; no bomb, um que passe pela entrada sorteada. */
function planForStrat(m: LiveMatchState, strat: TrStrat, rng: Rng): TacticalPlan {
  const plans = MAP_TACTICAL_PLANS[m.mapId];
  const defaults = plans.filter((p) => getPlanSite(p) === null);
  const onSite = plans.filter((p) => getPlanSite(p) === strat.site);
  if (defaults.length && (strat.shape === 'default' || !onSite.length)) return pick(rng, defaults);
  const site = siteLandmark(m.mapId, strat.site);
  const entry = strat.entry?.nodes.filter((n) => n !== site) ?? [];
  const matching = onSite.filter((p) => p.routes.some((route) => entry.some((n) => route.includes(n))));
  return pick(rng, matching.length ? matching : onSite.length ? onSite : plans);
}

/** Reforço ensaiado: três no bomb marcado, quando as demos têm um setup assim. */
const stackWeight = (there: number) => (there >= 3 ? 6 : there === 2 ? 1 : 0.3);

/** A forma da jogada na régua das demos. A que não está aqui vai junta. */
const PLAY_SHAPE: Partial<Record<PlayKind, TrShape>> = { DEFAULT: 'default', SPLIT: 'split', FAKE: 'default' };
/** Relógio em que o rush larga: sem parar no ponto de espera. */
const RUSH_CLOCK = 104;
/** Relógio mais baixo em que uma jogada ensaiada larga: sobra tempo de todos chegarem à porta. */
const DOOR_CLOCK = 52;
/** Quanto o ataque deles se desvia do bomb que o nosso CT encheu duas vezes seguidas. */
const AVOID = 0.24;

/** "2A-1M-2B", como nos setups das demos. */
function zoneLabel(m: LiveMatchState, side: Side, spotOf: (u: LiveUnit) => string): string {
  const zones = m.units.filter((u) => u.side === side).map((u) => zoneOf(m.mapId, spotOf(u)));
  return (['A', 'M', 'B'] as const).map((z) => `${zones.filter((x) => x === z).length}${z}`).join('-');
}

function startRound(m: LiveMatchState, rng: Rng, orders: RoundOrders = {}): void {
  // Um sorteio só da partida alimenta a parte tática. A semente não pode sair do id e do round, que o rival conhece no PvP.
  const tacticsRng = makeRng(Math.floor(rng() * 4294967296));
  m.roundPhase = 'setup';
  m.roundClockSec = ROUND_SECONDS;
  m.c4State = 'carried';
  m.c4Site = undefined;
  m.c4TimerSec = C4_SECONDS;
  m.plantProgressSec = 0;
  m.defuseProgressSec = 0;
  m.defuserId = null;
  m.defuseHoldSec = 0;
  m.defuseTaps = 0;
  m.retakeGo = false;
  m.trSaving = false;
  m.ctHunting = false;
  m.play = null;
  m.shuffleInSec = 16 + tacticsRng() * 8;
  // O CT que avança escolhe a própria hora, em geral depois.
  m.braveAtSec = { TR: sampleFirstContact(m.mapId, tacticsRng), CT: sampleFirstContact(m.mapId, tacticsRng) * 1.3 };
  m.firstZone = sampleFirstZone(m.mapId, tacticsRng);
  m.firstFightSought = false;
  m.openerId = null;
  m.queue = undefined;
  m.ctRotated = false;
  m.retakeAtC4Sec = null;
  m.activeSmokes = [];
  m.activeMolotov = null;
  m.activeTracers = [];
  m.smokeTimerSec = m.molotovTimerSec = m.tracerTimerSec = 0;
  m.quickCall = null;
  m.hushed = false;
  m.noticedClockSec = null;
  m.roundBonus = 0;
  m.prepSeen = [];
  m.clutch = null;
  m.roundKills = [];
  m.roundElapsedSec = 0;
  m.replayBuffer = [];
  m.contacts = [];
  leaveEngine(m);
  m.coachSpeechRounds = Math.max(0, m.coachSpeechRounds - (m.lastSpeechRound === m.round ? 0 : 1));
  if (m.coachSpeechRounds === 0) m.coachSpeechBonus = 0;

  // Ninguém respondeu a decisão a tempo: vale a do assistente.
  if (m.coach?.pending) resolveDecision(m, COACH_CHOICES[m.coach.pending.kind].assistant, 'ASSISTENTE', setTilt);
  const coachBuy = takeBuyOrder(m);
  const buys: RoundOrders['buy'] = coachBuy && !isPistolRound(m.round) ? { [m.userSide]: coachBuy, ...orders.buy } : orders.buy;

  const slot: Record<Side, number> = { TR: 0, CT: 0 };
  pickUpGuns(m, rng);
  for (const u of m.units) {
    if (!u.alive) stripGear(u);
    u.alive = true;
    u.hp = 100;
    u.hasC4 = false;
    delete u.fleeing;
    const order = buys?.[u.side];
    if (order) buyByOrder(m, u, order, rng);
  }
  const forced = { TR: buys?.TR === 'FORCE', CT: buys?.CT === 'FORCE' };
  for (const side of ['TR', 'CT'] as const) if (!buys?.[side]) forced[side] = buyAsTeam(m, side, rng);
  // Quem forçou de Desert Eagle e colete está no force, mesmo com o equipamento valendo o de uma eco.
  const buyOf = (side: Side) => { const buy = demoBuyOf(m, side); return buy === 'eco' && forced[side] ? 'force' : buy; };
  m.roundBuy = { TR: buyOf('TR'), CT: buyOf('CT') };

  // Depois da compra: jogada, setup, ritmo e forma dependem dela. Plano escolhido na pausa passa na frente da jogada do IGL e do
  // que se combinou contra o favorito. A que o banco escolheu depois dele passa na frente do plano, só neste round.
  const asked = drawPlay(m);
  const opening = orders.openings?.TR && TR_OPENINGS[orders.openings.TR], guard = orders.openings?.CT && CT_OPENINGS[orders.openings.CT];
  const userPlan = asked?.picked || opening ? undefined
    : findPlan(m.mapId, orders.trPlanId ?? null) ?? (m.userSide === 'TR' ? findPlan(m.mapId, m.activePlanId) : undefined);
  const drawn = userPlan || opening ? null : asked;
  const move = userPlan ? null : planMove(m, drawn);
  if (m.plan) m.plan = { ...m.plan, move };
  m.play = isOffBook(m) ? null : drawn;
  // A do banco vale uma vez. No pistol, na eco e no round da jogada escondida ela espera o próximo.
  if (m.play?.picked) m.coach!.play = null;
  const [trPlay, ctPlay] = [livePlay(m, 'TR'), livePlay(m, 'CT')];
  // O combinado que não sai do livro mexe no round do jeito dele.
  const own = m.play ? null : move;
  const [attack, defence] = m.userSide === 'TR' ? [own, null] : [null, own];
  const stack = defence?.site ?? (m.userSide === 'CT' ? stackSite(m) : null);
  const light = m.userSide === 'TR' ? rivalDefence(m) : () => 1;
  const lean = guard?.lean && postLean(m.mapId, guard.lean);
  const usualSetup = guard?.counts ? fillSetup(m.mapId, guard.counts, tacticsRng, lean)
    : pickCtSetup(m.mapId, m.roundBuy.CT, tacticsRng, (counts) => (stack ? stackWeight(counts[stack]) : 1) * light(counts), lean);
  // Quem entra sempre no mesmo bomb é esperado: a defesa põe um a mais lá. De CT, com jogada no round, cada um fica no lugar da prancheta.
  const awaited = !m.board?.plays ? null : m.userSide === 'TR' ? awaitedAt(m, 'TR') : awaitingAt(m);
  const loaded = awaited && !stack && !ctPlay ? oneMoreAt(m.mapId, m.roundBuy.CT, usualSetup, awaited) : null;
  const setup = loaded ?? usualSetup;
  m.expected = awaited && { site: awaited, ...(loaded && { men: loaded.counts[awaited] }) };
  const rush = (side: Side) => m.pauseRound === m.round && hasHabit(m, 'PAUSA_PREVISIVEL', side);
  const pace = (side: Side) => (own && side === m.userSide ? MOVE_TEMPO[own.kind] : STYLE_TEMPO[rush(side) ? 'AGRESSIVO' : orders.styles?.[side] ?? styleOf(m, side)]);
  const tempo = { TR: pace('TR'), CT: pace('CT') };
  m.braveAtSec.TR *= tempo.TR.brave;
  m.braveAtSec.CT *= tempo.CT.brave * (ctPlay?.kind === 'RETAKE' ? 1.25 : 1) * (guard?.brave ?? 1);
  const fixedSite = userPlan && (getPlanSite(userPlan) ?? (rng() < 0.5 ? 'A' : 'B'));
  // O bomb que se ensaiou atacar, o que o rival repete sem perceber ou o lado para onde ele pende no mapa de calor.
  const roll = habitRoll(m, 'bomb');
  const favorite = m.userSide === 'TR' ? hitSite(m) : hasHabit(m, 'EXECUCAO_REPETIDA', 'TR') ? habitSite(m) : null;
  // Bomb que o time encheu duas vezes seguidas: eles passam a ir mais no outro.
  const full = m.userSide === 'CT' ? awaitedAt(m, 'CT') : null;
  const away = full ? (full === 'A' ? -AVOID : AVOID) : 0;
  const usual = favorite ? (roll < HABIT_ROUNDS ? favorite : null) : m.userSide === 'CT' && m.rivalLean ? (roll < m.rivalLean.attackA + away ? 'A' : 'B') : null;
  // O fake começa apontado para a isca, e troca na hora. O default vai para o lado em que a C4 espera.
  const called = trPlay?.kind === 'FAKE' ? otherSite(trPlay.site!) : trPlay && (trPlay.site ?? bombSide(m, trPlay));
  const wanted = opening ? { shape: opening.shape, tempo: opening.tempo } : trPlay ? { shape: PLAY_SHAPE[trPlay.kind] ?? 'grouped', tempo: trPlay.tempo } : attack ? { shape: MOVE_SHAPE[attack.kind] } : undefined;
  const strat = pickTrStrat(m.mapId, m.roundBuy.TR, tacticsRng, opening?.site ?? (fixedSite || called || attack?.site || usual || undefined), wanted, m.userSide === 'CT' ? m.rivalLean?.rush : undefined);
  m.trShape = userPlan ? null : strat.shape;
  const plan = userPlan ?? planForStrat(m, strat, tacticsRng);
  m.roundPlanId = plan.id;
  m.targetSite = strat.site;
  const hurry = tempo.TR.execute;
  m.executeAtClockSec = trPlay?.kind === 'RUSH' || opening?.rush ? RUSH_CLOCK
    : hurry ? clamp(strat.executeAtClockSec + hurry, EXECUTE_CLOCK_RANGE.min, EXECUTE_CLOCK_RANGE.max) : strat.executeAtClockSec;
  if (trPlay && trPlay.kind !== 'DEFAULT' && m.play!.mastery !== 'RAW') m.executeAtClockSec = Math.max(m.executeAtClockSec, DOOR_CLOCK);
  m.utilityPending = false;
  // Com plano escolhido, quem dá nome à execução é ele.
  m.trStratLabel = userPlan ? null : strat.label;
  // Meio pedido: a primeira briga é lá, e três começam nos pontos dele. A C4 fica com quem não vai.
  if (opening?.mid) m.firstZone = 'M';
  const formation = trFormation(m, strat, tacticsRng, opening?.site !== undefined);
  if (opening?.mid) {
    const mid = trSpots(m.mapId, 'M');
    for (let i = 0; mid.length && i < opening.mid; i++) formation[i] = mid[i % mid.length].k;
  }
  // Lurk tardio: ele começa do lado oposto ao bomb atacado.
  if (hasHabit(m, 'LURK_TARDIO', 'TR')) formation[3] = trSpots(m.mapId, otherSite(strat.site))[0]?.k ?? formation[3];
  const toBomb = (h: { zone: Zone; landmark: string }) =>
    Math.min(...(h.zone === 'M' ? (['A', 'B'] as const) : [h.zone]).map((site) => pathMetres(m.mapId, h.landmark, siteLandmark(m.mapId, site))));
  const cast = castHolds(m.units.filter((u) => u.side === 'CT'), setup.holds,
    { bomb: toBomb, enemy: (h) => pathMetres(m.mapId, 'TSpawn', h.landmark) }, m.userSide === 'CT' ? m.board?.anchors : undefined);
  if (hasHabit(m, 'AWP_REPETE', 'CT')) {
    // A AWP deles volta sempre para a mesma janela; quem estava lá troca com ela.
    const [awper, spot] = [m.units.find((u) => u.side === 'CT' && u.weapon === 'AWP'), habitWindow(m)];
    const there = [...cast].find(([, landmark]) => landmark === spot)?.[0];
    if (awper && there) cast.set(there, cast.get(awper.id)!);
    if (awper) cast.set(awper.id, spot);
  }
  if (hasHabit(m, 'ENTRADA_SEM_FLASH', 'TR')) {
    // O entry deles abre o round antes de a utilitária sair, e sem flash na mão.
    for (const u of m.units) if (u.side === 'TR' && u.role === 'ENTRY') u.utilities = u.utilities.filter((item) => item !== 'flash');
    m.braveAtSec.TR *= 0.7;
  }
  const place = new Map(m.units.map((u) => [u.id, slot[u.side]++]));
  shadowStar(m, strat.site, formation, cast, place);
  const spotOf = (u: LiveUnit) => {
    const play = u.side === 'TR' ? trPlay : ctPlay;
    if (play) return wayOf(m, play, u)[0];
    return u.side === 'TR' ? formation[place.get(u.id)!] : cast.get(u.id) ?? setup.holds[place.get(u.id)!].landmark;
  };
  for (const u of m.units) {
    placeAt(u, u.side === 'TR' ? 'TSpawn' : 'CTSpawn');
    setRoute(u, m.mapId, u.side === 'TR' ? quietPath(m.mapId, 'TSpawn', spotOf(u)) : [spotOf(u)]);
  }
  if (guard?.lean === 'AHEAD') pushOut(m, spotOf);
  m.ctSetupLabel = ctPlay ? zoneLabel(m, 'CT', spotOf) : setup.label;
  // A primeira briga sai onde a jogada pôs gente. No default, onde está quem vai abrir.
  if (trPlay && (trPlay.kind === 'DEFAULT' || !m.units.some((u) => u.side === 'TR' && zoneOf(m.mapId, spotOf(u)) === m.firstZone))) {
    m.firstZone = zoneOf(m.mapId, spotOf(starOf(m, trPlay)!));
  }
  const attackers = alive(m, 'TR');
  (attackers.find((u) => slotOf(m, u) === 'ANCHOR') ?? attackers[0]).hasC4 = true;

  const buy = (side: Side) => alive(m, side).reduce((s, u) => s + WEAPONS[u.weapon].price, 0) / 5;
  const [tr, ct] = [buy('TR'), buy('CT')];
  m.ecoSide = tr < 1200 && ct > 2200 ? 'TR' : ct < 1200 && tr > 2200 ? 'CT' : null;
  announcePistol(m);
  announceMapPoint(m);
  announceMove(m);
}

/** Metros que a defesa agressiva sai do posto antes de voltar para ele, e quantos vão. */
const PUSH_OUT_M = 40;
const PUSH_OUT_MEN = 2;
/** Dois saem do posto na direção deles, brigam ou olham, e voltam. A AWP fica. */
function pushOut(m: LiveMatchState, spotOf: (u: LiveUnit) => string): void {
  const team = alive(m, 'CT').filter((u) => u.role !== 'AWP').sort((a, b) => pathMetres(m.mapId, spotOf(a), 'TSpawn') - pathMetres(m.mapId, spotOf(b), 'TSpawn'));
  for (const u of team.slice(0, PUSH_OUT_MEN)) {
    const spot = spotOf(u), out: string[] = [];
    let [far, from] = [0, spot];
    for (const hop of findPath(m.mapId, spot, 'TSpawn').slice(0, -1)) {
      far += laneMetres(m.mapId, from, hop);
      if (far > PUSH_OUT_M && out.length) break;
      out.push(hop);
      from = hop;
    }
    if (out.length) setRoute(u, m.mapId, [spot, ...out, spot]);
  }
}

/** A marcação: quem marca o craque deles começa na zona em que ele está, quando o time também vai para lá. */
function shadowStar(m: LiveMatchState, site: 'A' | 'B', formation: string[], cast: Map<string, string>, place: Map<string, number>): void {
  const [star, marker] = [m.plan?.starId, m.plan?.markerId].map((id) => m.units.find((u) => u.id === id));
  if (!star || !marker) return;
  const hold = star.side === 'CT' ? cast.get(star.id) : formation[place.get(star.id)!];
  if (!hold) return;
  const zone = zoneOf(m.mapId, hold);
  const play = livePlay(m, marker.side);
  if (play) return markInPlay(m, play, marker, zone);
  if (star.side === 'CT') {
    const near = zone === 'M' || zone === site ? trSpots(m.mapId, zone)[0]?.k : undefined;
    if (near) formation[place.get(marker.id)!] = near;
    return;
  }
  const [mate, there] = [...cast].find(([id, landmark]) => id !== marker.id && zoneOf(m.mapId, landmark) === zone) ?? [];
  if (!mate || !there || zoneOf(m.mapId, cast.get(marker.id)!) === zone) return;
  cast.set(mate, cast.get(marker.id)!);
  cast.set(marker.id, there);
}

/** Dentro de uma jogada, quem marca troca de posição com quem ela põe na zona do craque. A AWP e o homem da jogada não saem do lugar. */
function markInPlay(m: LiveMatchState, play: Play, marker: LiveUnit, zone: Zone): void {
  const { men } = m.play!;
  const fixed = (u: LiveUnit) => men[u.id] === play.star || men[u.id] === 'AWP';
  const there = (u: LiveUnit) => zoneOf(m.mapId, wayOf(m, play, u)[0]) === zone;
  if (fixed(marker) || there(marker)) return;
  const mate = m.units.find((u) => u.side === play.side && !fixed(u) && there(u));
  if (mate) m.play = { ...m.play!, men: { ...men, [marker.id]: men[mate.id], [mate.id]: men[marker.id] } };
}

const MOVE_LINES: Record<PlanMove['kind'], (site: string, attack: boolean) => string> = {
  RUSH: (s) => `Correria no ${s}! Os cinco, sem parar.`,
  SLOW: (s) => `Ninguém aparece. A gente entra no ${s} no fim do relógio.`,
  SET: (s) => `Jogada da casa no ${s}. Todo mundo sabe o tempo.`,
  STACK: (s) => `Aposta no ${s}: quase todo mundo lá.`,
  PUSH: () => 'Avança cedo e pega eles no caminho.',
  HIDDEN: (s, attack) => (attack ? `É agora: a jogada escondida. Quietos até o ${s}.` : `É agora: a jogada escondida. Deixa eles entrarem no ${s}.`),
};
/** O IGL fala cada combinado na primeira vez em que ele sai. Depois a abertura do round basta. */
function announceMove(m: LiveMatchState): void {
  const { plan } = m;
  // A jogada do livro sem bomb marcado já tem nome na abertura do round: a fala espera a próxima.
  if (!plan?.move || plan.shown?.includes(plan.move.kind) || (plan.move.kind === 'SET' && !plan.move.site)) return;
  m.plan = { ...plan, shown: [...(plan.shown ?? []), plan.move.kind] };
  say(m, 'IGL', [MOVE_LINES[plan.move.kind](plan.move.site ?? '', m.userSide === 'TR')]);
}

/** A aposta se mostra depois de alguns rounds; a jogada guardada, no fim do round dela. */
function tellPlan(m: LiveMatchState, won: boolean): void {
  if (!m.plan) return;
  if (planTells(m)) {
    m.plan = { ...m.plan, told: m.round };
    if (m.plan.hit) crowd(m, ['A arena começa a acreditar na zebra.']);
    say(m, 'IGL', [m.plan.hit ? 'Pegou! Eles não sabem de onde vem.' : 'Não pegou. Eles já esperavam a correria.']);
  } else if (m.plan.move?.kind === 'HIDDEN' && m.plan.told === undefined) {
    m.plan = { ...m.plan, told: m.round };
    say(m, 'IGL', [won ? 'Eles nunca viram essa jogada!' : 'Eles seguraram a jogada. Agora é no braço.']);
  }
}

const NERVE_LINES: Record<NerveEvent['kind'], (nicks: string[]) => string> = {
  SHAKEN: () => 'Olha a cara deles. Estão sentindo o placar.',
  PAUSE: () => 'Eles pediram tempo. Quem está mandando é a gente.',
  FIGHT: ([a, b]) => `${a} e ${b} estão brigando. Aperta agora!`,
  CALM: () => 'Eles se acharam de novo. Volta a jogar sério.',
};
/** Quanto o jogo fica parado a mais quando o favorito pede tempo, em segundos. */
const FOE_PAUSE_SECONDS = 3;
/** O favorito sente, e todo mundo vê. */
function tellNerves(m: LiveMatchState): void {
  const event = nervesAfterRound(m);
  if (!event) return;
  const pair = m.units.filter((u) => event.ids?.includes(u.id));
  for (const u of pair) setTilt(u, fightTilt(u.tilt));
  if (event.kind === 'PAUSE') m.intermissionSec += FOE_PAUSE_SECONDS;
  if (event.kind !== 'CALM') crowd(m, ['A arena virou: canta para o azarão!', 'A torcida escolheu um lado, e é o da zebra.']);
  say(m, 'IGL', [NERVE_LINES[event.kind](pair.map((u) => u.nick))]);
}

/** Round 1 e o primeiro depois da troca de lado. */
export { isPistolRound, PISTOL_MONEY };

function announcePistol(m: LiveMatchState): void {
  if (isPistolRound(m.round)) crowd(m, [`${m.venueContext?.crowdSize.toLocaleString('pt-BR')} pessoas fazem a contagem do pistol.`]);
}

/** Quanto tempo uma fala fica na legenda, em segundos de round. */
const COMM_SEC = 9;

/** Última fala do IGL ou da torcida neste round, enquanto é notícia. Fala de round passado não volta para a legenda. */
export const currentComm = (m: LiveMatchState): LiveComm | undefined => {
  const last = m.liveComms.find((c) => c.speaker !== 'CASTER' && c.round === m.round);
  return last?.at !== undefined && m.roundElapsedSec - last.at <= COMM_SEC ? last : undefined;
};

function announceMapPoint(m: LiveMatchState): void {
  const [user, opponent] = [getUserScore(m), getOpponentScore(m)];
  if (user === opponent && m.round > REGULATION_ROUNDS && (m.round - REGULATION_ROUNDS - 1) % (OVERTIME_HALF * 2) === 0) {
    say(m, 'CASTER', [`${user} a ${opponent}! O mapa vai para a prorrogação.`]);
    crowd(m, ['A arena inteira está de pé!']);
    return;
  }
  if (!isMapPoint(user, opponent)) return;
  if (user > opponent) {
    say(m, 'CASTER', [`Map point! ${user}–${opponent}, falta um round.`]);
    say(m, 'IGL', ['Um round, só mais um. Joga simples.']);
  } else {
    say(m, 'CASTER', [`${m.opponent.name} tem o map point: ${opponent}–${user}.`]);
    say(m, 'IGL', ['Sem desespero. Round a round, compra junto.']);
  }
}

function swapSides(m: LiveMatchState): void {
  m.userSide = opposite(m.userSide);
  [m.scoreTR, m.scoreCT] = [m.scoreCT, m.scoreTR];
  for (const u of m.units) u.side = opposite(u.side);
  // O plano era do outro lado do mapa.
  m.activePlanId = null;
  m.activeCalloutLabel = null;
  m.tacticalBonus = 0;
}

/** Metade nova: dinheiro e equipamento do zero, com troca de lado quando é a hora dela. */
function openHalf(m: LiveMatchState): void {
  if (!opensHalf(m.round)) return;
  if (swapsBy(m.round) > swapsBy(m.round - 1)) {
    swapSides(m);
    if (m.coach?.play) m.coach.play = null;
  }
  for (const u of m.units) {
    u.money = m.round > REGULATION_ROUNDS ? OVERTIME_MONEY : 800;
    stripGear(u);
  }
  m.userLossStreak = 0;
  m.opponentLossStreak = 0;
}

function endRound(m: LiveMatchState, winnerSide: Side, reason: RoundEndReason): void {
  const userWon = winnerSide === m.userSide;
  if (winnerSide === 'TR') m.scoreTR++;
  else m.scoreCT++;
  m.roundLog.push({ round: m.round, winner: userWon ? 'USER' : 'OPPONENT', winnerSide, reason, facts: readRoundFacts(m) });
  closePrep(m, userWon);
  m.roundPhase = 'ended';
  closeRoundStats(m, winnerSide);
  closeCalls(m, winnerSide);
  m.intermissionSec = INTERMISSION_SECONDS;
  m.activeTracers = [];
  m.contacts = [];

  if (userWon) {
    m.userLossStreak = 0;
    m.opponentLossStreak++;
  } else {
    m.opponentLossStreak = 0;
    m.userLossStreak++;
  }
  const winReward = reason === 'BOMBA' || reason === 'DEFUSE' ? 3500 : 3250;
  const planted = m.c4State !== 'carried';
  for (const u of m.units) {
    if (u.side === winnerSide) {
      pay(u, winReward);
      continue;
    }
    // TR vivo quando o tempo acaba sem plant não recebe.
    if (reason === 'TEMPO' && u.alive) continue;
    const streak = isUserUnit(m, u) ? m.userLossStreak : m.opponentLossStreak;
    pay(u, 1400 + 500 * Math.min(4, streak - 1) + (u.side === 'TR' && planted ? 800 : 0));
  }
  if (isMapOver(m.scoreTR, m.scoreCT)) {
    m.finished = true;
    m.winner = getUserScore(m) > getOpponentScore(m) ? 'USER' : 'OPPONENT';
  }
  tellPlan(m, userWon);
  tellNerves(m);
  if (coachAfterRound(m)) say(m, 'IGL', ['Eles mudaram alguma coisa. Fica de olho no ritmo deles.', 'O banco deles mexeu. Não é o mesmo time de antes.']);
}

const HIGHLIGHT_LABEL: Record<HighlightKind, string> = {
  '3K': 'Triple kill', '4K': 'Quadra kill', ACE: 'ACE', CLUTCH: 'Clutch',
};

/** Quanto o lance vale na hora de escolher o que guardar e mostrar. */
export const HIGHLIGHT_WEIGHT: Record<HighlightKind, number> = { '3K': 1, '4K': 2, CLUTCH: 3, ACE: 4 };

function recordHighlight(m: LiveMatchState, unit: LiveUnit, kind: HighlightKind, against?: number): void {
  const kills = m.roundKills.filter((k) => k.killerId === unit.id);
  // Começa três segundos antes do primeiro abate, ou nos últimos 15 s de um clutch sem abates.
  const from = kills.length ? kills[0].t - 3 : m.roundElapsedSec - 15;
  const to = kind === 'CLUTCH' || !kills.length ? Infinity : kills[kills.length - 1].t + 3;
  m.highlights.unshift({
    id: `${m.id}-h${m.round}-${unit.id}`, round: m.round, mapId: m.mapId, kind,
    label: `${HIGHLIGHT_LABEL[kind]}${against ? ` 1v${against}` : ''} de ${unit.nick}`,
    playerId: unit.id, nick: unit.nick, side: unit.side,
    unitSides: m.units.map((u) => u.side),
    kills: kills.map((k) => ({ ...k })),
    frames: m.replayBuffer.filter((f) => f.t >= from && f.t <= to),
    demo: m.sim?.log,
  });
  // Sobrou: sai o lance mais comum, e entre iguais o mais antigo. O ACE do round 2 fica até o fim.
  if (m.highlights.length > MAX_HIGHLIGHTS) {
    const weakest = Math.min(...m.highlights.slice(1).map((h) => HIGHLIGHT_WEIGHT[h.kind]));
    m.highlights.splice(m.highlights.findLastIndex((h) => HIGHLIGHT_WEIGHT[h.kind] === weakest), 1);
  }
}

/** O round na engine acabou, ou o mundo dela não está aqui: a posição volta a ser a do corredor. */
function leaveEngine(m: LiveMatchState): void {
  if (!m.sim) return;
  m.sim = null;
  for (const u of m.units) {
    delete u.pos;
    delete u.siteM;
  }
}

/** Fecha KAST, tilt, clutch e melhores momentos. Roda com o placar do round já somado. */
function closeRoundStats(m: LiveMatchState, winnerSide: Side): void {
  const opening = m.roundKills[0];
  const clutch = m.clutch;
  for (const u of m.units) {
    const kills = m.roundKills.filter((k) => k.killerId === u.id).length;
    const death = m.roundKills.find((k) => k.victimId === u.id);
    const won = u.side === winnerSide;
    const wonClutch = won && clutch?.unitId === u.id;
    const { stats } = u;
    if (kills || u.alive || death?.traded || m.roundKills.some((k) => k.assistId === u.id)) stats.kastRounds++;
    if (opening?.killerId === u.id) stats.openingKills++;
    if (opening?.victimId === u.id) stats.openingDeaths++;
    if (kills >= 2) stats.multiKillRounds++;
    stats.deathStreak = death && !kills ? stats.deathStreak + 1 : 0;
    // O humor volta aos poucos ao normal; a sequência de mortes puxa de novo para baixo.
    setTilt(u, u.tilt * 0.88);
    shiftTilt(m, u, won ? 3 : -3);
    if (stats.deathStreak >= 2) shiftTilt(m, u, -5 * Math.min(4, stats.deathStreak - 1));
    if (wonClutch) {
      stats.clutchesWon++;
      shiftTilt(m, u, 25);
    }
    const kind: HighlightKind | null = kills >= 5 ? 'ACE' : wonClutch ? 'CLUTCH' : kills === 4 ? '4K' : kills === 3 ? '3K' : null;
    if (kind) recordHighlight(m, u, kind, kind === 'CLUTCH' ? clutch?.against : undefined);
    if (wonClutch) {
      say(m, 'CASTER', [
        `INACREDITÁVEL! ${u.nick} fecha o 1v${clutch.against}!`,
        `${u.nick} resolve sozinho o 1v${clutch.against}! Que frieza!`,
      ]);
      crowd(m, [`“${u.nick.toUpperCase()}! ${u.nick.toUpperCase()}!”`, 'A arena vem abaixo com o clutch!']);
    }
  }
  if (m.ecoSide === winnerSide) {
    say(m, 'CASTER', ['Eco vencida! De pistola na mão contra compra cheia.', 'Eles roubaram o round na eco. A economia do outro lado sangra.']);
    crowd(m, ['Ninguém acredita: eco vencida!']);
  }
}

// ─── Combate ─────────────────────────────────────────────────────────────────

function crossesSmoke(m: LiveMatchState, a: Position, b: Position, meta: MapMeta): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  // Colado no outro, a fumaça não esconde ninguém.
  if (distance(a, b) < SMOKE_BLIND_M) return false;
  const len2 = dx * dx + dz * dz || 1;
  return m.activeSmokes.some((name) => {
    const s = meta.landmarks[name];
    const t = clamp(((s.x - a.x) * dx + (s.z - a.z) * dz) / len2, 0, 1);
    return exact.hypot(a.x + dx * t - s.x, a.z + dz * t - s.z) < 3.2 && Math.abs(a.y - s.y) < 4;
  });
}

/** O que a engine viu num abate: quem ajudou, se foi com flash, e a granada que matou. */
interface KillFacts { assist: LiveUnit | null; flash: boolean; nade?: LethalNade }
const NADE_REWARD = 300;

function kill(
  m: LiveMatchState, killer: LiveUnit, victim: LiveUnit, headshot: boolean, throughSmoke: boolean, rng: Rng, facts?: KillFacts,
): void {
  victim.hp = 0;
  victim.alive = false;
  victim.deaths++;
  victim.route = [];
  killer.kills++;
  const nade = facts?.nade;
  pay(killer, nade ? NADE_REWARD : WEAPONS[killer.weapon].killReward);
  const helpers = alive(m, killer.side).filter((u) => u !== killer);
  let assistId: string | null = null;
  if (killer.weapon === 'AWP' && !nade) killer.stats.awpKills = (killer.stats.awpKills ?? 0) + 1;
  const assistRoll = helpers.length && !facts ? rng() : 1;
  if (facts?.assist) {
    facts.assist.assists++;
    if (facts.flash) facts.assist.stats.flashAssists = (facts.assist.stats.flashAssists ?? 0) + 1;
    assistId = facts.assist.id;
  } else if (assistRoll < 0.3 + flashAssistChance(m, killer)) {
    const helper = pick(rng, helpers);
    helper.assists++;
    // Metade das assistências comuns é de dano; o resto, e tudo que vem do entrosamento, é flash.
    if (assistRoll >= 0.15 && helper.utilities.includes('flash')) helper.stats.flashAssists = (helper.stats.flashAssists ?? 0) + 1;
    assistId = helper.id;
  }
  m.killFeed.unshift({
    id: `${m.id}-r${m.round}-${victim.id}`,
    round: m.round,
    clock: matchClock(m),
    killer: killer.nick, killerSide: killer.side, victim: victim.nick, victimSide: victim.side,
    weapon: killer.weapon, ...(nade && { nade }), headshot, throughSmoke,
    wallbang: !facts && WEAPONS[killer.weapon].power > 0.8 && rng() < 0.05,
  });
  m.killFeed.length = Math.min(m.killFeed.length, 30);
  registerKill(m, killer, victim, headshot, assistId);
  seekTrade(m, victim, rng);
  if (victim.hasC4) {
    victim.hasC4 = false;
    m.plantProgressSec = 0;
    // Na engine a C4 fica no chão até alguém buscar.
    const next = m.sim ? undefined : alive(m, 'TR')
      .sort((a, b) => findPath(m.mapId, nodeOf(a), nodeOf(victim)).length - findPath(m.mapId, nodeOf(b), nodeOf(victim)).length)[0];
    if (next) {
      next.hasC4 = true;
      if (m.roundPhase === 'execute' && !isSaving(m, 'TR')) sendCarrierToSite(m);
    }
  }
}

/** Dupla entrosada dá mais assistência de flash. */
const flashAssistChance = (m: LiveMatchState, unit: LiveUnit): number =>
  ((isUserUnit(m, unit) ? m.teamwork : m.rivalTeamwork)?.flashAssistBonus ?? 0) / 100 + flashArchitectBonus(m, unit.side);

const MULTI_KILL_LINES: Record<number, (nick: string) => string[]> = {
  3: (n) => [`Três na conta de ${n}!`, `Triple de ${n}, abriu o round!`],
  4: (n) => [`QUATRO! ${n} está impossível!`, `Quadra de ${n}, falta um para o ace!`],
  5: (n) => [`ACE! ACE DE ${n.toUpperCase()}!`, `Os cinco! ${n} apaga o time inteiro!`],
};

/** A dupla entrosada o suficiente para a narração notar. */
const TIGHT_DUO = 3;
/** Guarda quem trocou quem. Na primeira troca de uma dupla entrosada, a narração conta de onde ela vem. */
function noteDuoTrade(m: LiveMatchState, killer: LiveUnit, fallenId: string): void {
  if (!m.teamwork?.duos || !isUserUnit(m, killer) || killer.id === fallenId) return;
  const key = duoKey(killer.id, fallenId), { trades = {} } = m.teamwork;
  m.teamwork = { ...m.teamwork, trades: { ...trades, [key]: (trades[key] ?? 0) + 1 } };
  const fallen = m.units.find((u) => u.id === fallenId);
  if (!trades[key] && fallen && duoBonus(m.teamwork, killer.id, fallenId) >= TIGHT_DUO) say(m, 'CASTER', [`${killer.nick} troca ${fallen.nick} na hora. Esses dois se conhecem.`]);
}

/** Troca, tilt, narração e situação de clutch. Não usa o rng da partida. */
function registerKill(
  m: LiveMatchState, killer: LiveUnit, victim: LiveUnit, headshot: boolean, assistId: string | null,
): void {
  const t = m.roundElapsedSec;
  for (const k of m.roundKills) {
    if (k.killerId !== victim.id || t - k.t > TRADE_SECONDS) continue;
    k.traded = true;
    noteDuoTrade(m, killer, k.victimId);
  }
  m.roundKills.push({ t, killerId: killer.id, victimId: victim.id, assistId, weapon: killer.weapon, headshot, traded: false });
  if (headshot) killer.stats.headshots++;
  if (m.plan?.told === undefined && killer.id === m.plan?.markerId && victim.id === m.plan.starId) {
    m.plan = { ...m.plan, told: m.round };
    callOut(m, killer, `Boa, ${killer.nick}! Sem o ${victim.nick} eles são outro time.`, `Caiu o ${victim.nick}! Agora eles são outro time.`);
  }
  const streak = m.roundKills.filter((k) => k.killerId === killer.id).length;
  shiftTilt(m, killer, 5 + (streak - 1) * 5);
  shiftTilt(m, victim, -6);

  if (streak >= 3) {
    say(m, 'CASTER', MULTI_KILL_LINES[Math.min(5, streak)](killer.nick));
    if (streak >= 4) crowd(m, ['A torcida explode!', `O nome de ${killer.nick} ecoa na arena.`]);
  }
  const left = alive(m, victim.side);
  const against = alive(m, killer.side).length;
  if (!m.clutch && left.length === 1 && against >= 2) {
    const [last] = left;
    m.clutch = { unitId: last.id, against };
    say(m, 'CASTER', [`Sobrou só ${last.nick}: 1v${against}.`, `1v${against} para ${last.nick}. Prende a respiração.`]);
    if (isUserUnit(m, last)) callOut(m, last, `Calma, ${last.nick}. Joga com o som, é seu.`);
    crowd(m, ['Silêncio na arena.', 'A arquibancada se levanta.']);
  }
}

/**
 * Correção em logit a favor do CT. As distâncias entre landmarks favorecem um lado em cada mapa;
 * estes valores foram medidos em simulação com times iguais para o TR vencer perto de 50 − ctBias %.
 */
const SIDE_CORRECTION: Record<MapId, number> = {
  de_mirage: -.02, de_inferno: .14, de_dust2: 0, de_ancient: .135, de_anubis: .05, de_nuke: .185, de_train: .145,
};

/**
 * Quem segura leva vantagem: o CT na entrada, o TR depois do plant. Em logit, por mapa, medido em simulação até a parte
 * dos rounds que termina em TR morto, bomba e defuse bater com a das demos.
 */
const HOLDER_LOGIT: Record<MapId, number> = {
  de_mirage: .35, de_inferno: .05, de_dust2: .25, de_ancient: .32, de_anubis: .42, de_nuke: .15, de_train: 0,
};
const holderEdge = (m: LiveMatchState): number =>
  (m.c4State === 'planted' ? 1 : m.roundPhase === 'execute' ? -1 : 0) * HOLDER_LOGIT[m.mapId];

/**
 * O caminho até cada bomb não pesa igual: em vários mapas uma execução plantava quase o dobro da outra.
 * O alvo já sai da divisão de plants das demos, então as duas precisam plantar na mesma proporção.
 * Em logit a favor do TR na execução de cada bomb, medido em simulação até as duas plantarem como as demos.
 */
const SITE_LOGIT: Record<MapId, Record<'A' | 'B', number>> = {
  de_mirage: { A: -.1, B: .1 }, de_inferno: { A: -1.1, B: 1.1 }, de_dust2: { A: .48, B: -.48 }, de_ancient: { A: -.75, B: .75 },
  de_anubis: { A: -.24, B: .24 }, de_nuke: { A: -.4, B: .4 }, de_train: { A: -.52, B: .52 },
};
const siteEdge = (m: LiveMatchState): number =>
  m.roundPhase === 'execute' && m.c4State === 'carried' ? SITE_LOGIT[m.mapId][m.targetSite] : 0;

/** Vantagem do usuário em logit, por duelo: o que a semana e o banco deixaram valendo, mais a moral. */
const userEdge = (m: LiveMatchState, foe?: LiveUnit | null): number => benchLogit(m, foe) + ((m.userMorale - 70) / 100) * 0.25;

/**
 * Pontos percentuais do entrosamento das duplas neste duelo: a troca vale contra quem acabou de matar um companheiro;
 * a flash, quando o time entra no bomb (execução de TR ou retomada de CT); o clutch, para o último vivo.
 */
function teamworkEdge(m: LiveMatchState, teamwork: CareerTeamwork | undefined, unit: LiveUnit, enemy: LiveUnit): number {
  if (!teamwork) return 0;
  const fallen = m.roundKills.findLast((k) => k.killerId === enemy.id && m.roundElapsedSec - k.t <= TRADE_SECONDS);
  return (fallen ? duoBonus(teamwork, unit.id, fallen.victimId) : 0) + (isEntering(m, unit.side) ? teamwork.flashAssistBonus : 0)
    + (m.clutch?.unitId === unit.id ? teamwork.clutchBonus ?? 0 : 0);
}

/** PlayStyles dos dois e entrosamento do adversário, em logit a favor do usuário. Zero fora do Ultimate Team. */
function ultimateEdge(m: LiveMatchState, mine: LiveUnit, enemy: LiveUnit, throughSmoke: boolean): number {
  if (!m.rivalTeamwork && !m.units.some((u) => u.playStyles)) return 0;
  return ((playStyleEdge(m, mine, throughSmoke) - playStyleEdge(m, enemy, throughSmoke) - teamworkEdge(m, m.rivalTeamwork, enemy, mine)) / 100) * 1.6;
}

/**
 * O dado das demos é a parcela de abates na cabeça; aqui sorteia-se cada acerto, e tiro na cabeça mata mais. O fator em
 * chances (p/(1−p)) desconta isso e foi medido em simulação com skill 85, para o HS% do placar bater com o das demos.
 */
const HEADSHOT_ODDS: Record<Side, number> = { TR: 0.465, CT: 0.65 };

function headshotBase(m: LiveMatchState, side: Side): number {
  const rate = demoHeadshotRate(m.mapId, side);
  const odds = (rate / (1 - rate)) * HEADSHOT_ODDS[side];
  return odds / (1 + odds);
}

/** A AWP mata com um tiro, mas errar custa um segundo e meio de ferrolho. Com isto ela faz 11% dos abates, como nas demos. */
const BOLT_ACCURACY = 0.42;
/** Chance de a rajada pegar: de perto quase sempre, no limite da arma menos da metade, além dele é tiro de sorte. */
const accuracy = (weapon: WeaponId, d: number): number => clamp(1.02 - 0.6 * (d / WEAPONS[weapon].range), 0.1, 0.92) * (weapon === 'AWP' ? BOLT_ACCURACY : 1);

/** Quanto o jogador está acima da média do próprio time hoje: overall e forma do dia. */
function starEdge(m: LiveMatchState, unit: LiveUnit): number {
  const team = m.units.filter((u) => u.side === unit.side);
  return unit.skill + (unit.form ?? 0) - team.reduce((sum, u) => sum + u.skill, 0) / team.length;
}

function duel(m: LiveMatchState, tr: LiveUnit, ct: LiveUnit, d: number, throughSmoke: boolean, rng: Rng): void {
  const [mine, enemy] = m.userSide === 'TR' ? [tr, ct] : [ct, tr];
  const personal = (unit: LiveUnit, other: LiveUnit) => {
    const avenging = isAvenging(m, unit, other);
    return attributeEdge(unit.attributes, situationOf(m, unit, avenging)) + (avenging ? AVENGE_LOGIT : 0);
  };
  const logit = personal(tr, ct) - personal(ct, tr) + (tr.skill - ct.skill) / SKILL_PER_LOGIT + (starEdge(m, tr) - starEdge(m, ct)) / STAR_PER_LOGIT
    + (WEAPONS[tr.weapon].power - WEAPONS[ct.weapon].power) * 1.8
    // Quem espera parado acerta primeiro.
    + (tr.progress < 1 ? -HOLD_LOGIT : HOLD_LOGIT) - (ct.progress < 1 ? -HOLD_LOGIT : HOLD_LOGIT)
    - SIDE_CORRECTION[m.mapId] + holderEdge(m) + siteEdge(m) + (isPistolRound(m.round) ? PISTOL_LOGIT : 0)
    + ((tr.tilt - ct.tilt) / 100) * TILT_LOGIT
    + (m.userSide === 'TR' ? 1 : -1) * (userEdge(m, enemy) + focusEdge(m) + (teamworkEdge(m, m.teamwork, mine, enemy) / 100) * 1.6 + ultimateEdge(m, mine, enemy, throughSmoke));
  // Quem está com as mãos na bomba não atira de volta.
  const hands = handsOnBomb(m);
  const first = rng() < 1 / (1 + exact.exp(-logit));
  const [shooter, target] = hands === ct || (first && hands !== tr) ? [tr, ct] : [ct, tr];
  // O tiro errado também sai: a cena mostra a bala passando.
  m.activeTracers = [...m.activeTracers.slice(-3), [m.units.indexOf(shooter), m.units.indexOf(target)]];
  m.tracerTimerSec = TRACER_SECONDS;
  if (rng() > accuracy(shooter.weapon, d)) return;
  const spec = WEAPONS[shooter.weapon];
  const headshot = rng() < ((shooter.weapon === 'AWP' ? 0.08 : headshotBase(m, shooter.side) + (shooter.skill - 85) * 0.006) + headshotBonus(shooter)) * (throughSmoke ? 0.6 : 1);
  const bullets = headshot || !spec.automatic ? 1 : 1 + Math.floor(rng() * 3);
  const armorFactor = target.armor === 'none' ? 1.2 : headshot && target.armor === 'kevlar' ? 1.2 : 1;
  const hpBefore = target.hp;
  target.hp = Math.round(target.hp - (headshot ? spec.head : spec.body * bullets) * armorFactor * (0.85 + rng() * 0.2));
  shooter.stats.damage += hpBefore - Math.max(0, target.hp);
  if (target.hp <= 0) kill(m, shooter, target, headshot, throughSmoke, rng);
}

/** Segundos entre o contato e o primeiro tiro: quem já se vê atira logo; quem não se vê precisa abrir o ângulo. */
const CONTACT_SECONDS: Record<1 | 2, number> = { 1: 1.6, 2: 0.95 };
/** Inícios de contato por segundo com o outro à vista: ninguém fica se encarando. */
const SEEN_RATE = 4;
/** Smoke no meio: quase ninguém atira sem ver. */
const SMOKE_RATE = 0.03;
/** Quem precisa abrir o ângulo escolhe a hora: a pressa cai com a distância. */
const peekRate = (d: number, range: number): number => Math.max(0.35, 0.6 - 0.3 * (d / range));

/** Leva adiante os contatos abertos: cada troca é um duelo, e o contato acaba na morte, na distância ou quando um recua. */
function fightContacts(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  const open: LiveContact[] = [];
  for (const c of m.contacts ?? []) {
    const [tr, ct] = [m.units[c.tr], m.units[c.ct]];
    if (!tr.alive || !ct.alive) continue;
    c.in -= dt;
    if (c.in <= 0) {
      if (sightLevel(meta, tr, ct) === 0) continue;
      const [a, b] = [getUnitPosition(tr, meta), getUnitPosition(ct, meta)];
      const smoke = crossesSmoke(m, a, b, meta);
      // A smoke caiu no meio da briga: os dois param de se ver e ela acaba.
      if (smoke && !c.smoked) continue;
      duel(m, tr, ct, distance(a, b), smoke, rng);
      c.left--;
      c.in = 0.4 + rng() * 0.45;
    }
    if (c.left > 0 && tr.alive && ct.alive) open.push(c);
  }
  m.contacts = open;
}

function resolveCombat(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  fightContacts(m, dt, meta, rng);
  const contacts = m.contacts ?? [];
  const busy = (i: number) => contacts.filter((c) => c.tr === i || c.ct === i).length;
  const positions = new Map(m.units.map((u) => [u, getUnitPosition(u, meta)]));
  for (const tr of alive(m, 'TR')) {
    for (const ct of alive(m, 'CT')) {
      if (!tr.alive || !ct.alive) continue;
      const a = positions.get(tr)!;
      const b = positions.get(ct)!;
      const range = Math.max(WEAPONS[tr.weapon].range, WEAPONS[ct.weapon].range);
      const d = distance(a, b);
      const [i, j] = [m.units.indexOf(tr), m.units.indexOf(ct)];
      // Um contra dois existe; mais que isso a tela não acompanha.
      if (contacts.some((c) => c.tr === i && c.ct === j) || busy(i) > 1 || busy(j) > 1) continue;
      const sight = sightLevel(meta, tr, ct);
      // Entra na briga de outro só quem já está vendo.
      if (sight === 0 || (sight === 1 && (d > range * 2 || busy(i) + busy(j) > 0))) continue;
      const smoke = crossesSmoke(m, a, b, meta);
      const avenging = isAvenging(m, tr, ct) || isAvenging(m, ct, tr);
      const brave = avenging ? AVENGE_RATE : opensAngles(m, tr) || opensAngles(m, ct) ? 1 : PATIENT_PEEK;
      const rate = (sight === 2 ? SEEN_RATE : peekRate(d, range) * brave) * (smoke ? SMOKE_RATE : 1);
      if (rng() < 1 - exact.exp(-rate * dt)) contacts.push({ tr: i, ct: j, in: CONTACT_SECONDS[sight] * (avenging ? AVENGE_CONTACT : 1), left: 1 + Math.floor(rng() * 4), ...(smoke && { smoked: true }) });
    }
  }
}

// ─── Engine ──────────────────────────────────────────────────────────────────

/** Pontos de habilidade da engine que valem um logit num duelo, medido em ENGINE/tools/duel.ts. */
const ENGINE_POINTS_PER_LOGIT = 43.6;

/**
 * O que a engine ainda não vive entre os dois lados, em logit por duelo a favor do CT: antes do plant e na retomada.
 * Ajustado até o CT vencer os rounds que vence nas demos de cada mapa, com a retomada perto da delas. Com zero nos dois,
 * quem decide é só o terreno, a arma e a mão.
 */
export const ENGINE_SIDE: Record<MapId, { hold: number; retake: number }> = {
  de_mirage: { hold: 0.51, retake: -1.17 }, de_inferno: { hold: 0.18, retake: -0.38 }, de_dust2: { hold: 0.24, retake: -0.75 }, de_ancient: { hold: 0.3, retake: -0.72 },
  de_anubis: { hold: 0.29, retake: -0.7 }, de_nuke: { hold: 0.38, retake: -1.26 }, de_train: { hold: 0.16, retake: -0.15 },
};

/** O que a jogada do round já entrega em campo com os cinco no lugar certo, em logit por duelo. Não depende do treino dela. */
function playLogit(m: LiveMatchState): number {
  const play = livePlay(m, m.userSide);
  return play ? cardLogit({ pp: fieldPp(play), when: 'PLAY' }) : 0;
}

/**
 * A mesma conta do duelo sorteado, virada em habilidade: carta, forma, humor, atributos na situação, plano, livro, treino,
 * técnico, entrosamento e PlayStyles. Arma, distância, quem segura, quem entra e quem chega para trocar não estão aqui
 * porque a engine os vive.
 */
function sharpness(m: LiveMatchState, unit: LiveUnit, foe: LiveUnit | null): number {
  const user = isUserUnit(m, unit);
  const side = ENGINE_SIDE[m.mapId][m.c4State === 'planted' ? 'retake' : 'hold'];
  const logit = (unit.skill - 85) / SKILL_PER_LOGIT + starEdge(m, unit) / STAR_PER_LOGIT + (unit.tilt / 100) * TILT_LOGIT
    + (unit.side === 'CT' ? side : -side) / 2
    + attributeEdge(unit.attributes, situationOf(m, unit, foe !== null && isAvenging(m, unit, foe)))
    + (user ? userEdge(m, foe) + focusEdge(m) - playLogit(m) : 0)
    + ((teamworkEdge(m, user ? m.teamwork : m.rivalTeamwork, unit, foe ?? unit) + playStyleEdge(m, unit, false)) / 100) * 1.6;
  return 85 + logit * ENGINE_POINTS_PER_LOGIT + callPoints(m, unit);
}

/** Um passo com a engine no comando: ela anda, mira, atira e devolve o que aconteceu. */
function runEngine(m: LiveMatchState, meta: MapMeta, waiting: LiveUnit[], rng: Rng): void {
  const hooks: MatchHooks = {
    sharpness: (unit, foe) => sharpness(m, unit, foe),
    kill: (killer, victim, headshot, smoke, assist, flash, nade) => kill(m, killer, victim, headshot, smoke, rng, { assist, flash, nade }),
    // Ordem do banco, save e caminho ensaiado mandam mais que a companhia.
    packs: (unit) => !callInForce(m, 'TR') && !isSaving(m, 'TR') && (livePlay(m, 'TR')?.kind ?? 'DEFAULT') === 'DEFAULT' && !isLurking(m, unit),
    bold: (unit) => guideNow(m, unit) === 'AVANCA' || opensAngles(m, unit),
    pickup: () => { if (m.roundPhase === 'execute' && !isSaving(m, 'TR')) sendCarrierToSite(m); },
  };
  for (const side of ['TR', 'CT'] as const) m.sim!.flash[side] = 1 + flashAssistChance(m, alive(m, side)[0] ?? m.units.find((u) => u.side === side)!);
  stepEngine(m, m.sim!, meta.stage!, new Set(waiting), hooks);
}

// ─── C4 ──────────────────────────────────────────────────────────────────────

/** Segundos que cada um guarda, além do caminho, para sair do alcance da C4. Um sai antes, outro confia mais. */
const FLEE_SPARE = { min: 3, spread: 4 };
/** Correndo de costas para uma briga ninguém faz o caminho na velocidade do cronômetro. */
const FLEE_PACE = 1.15;

/** Ainda dá para alguém do CT desarmar? Então o TR segura a bomba, e o CT não vai embora. */
function defuseAlive(m: LiveMatchState, meta: MapMeta): boolean {
  const site = siteLandmark(m.mapId, m.c4Site!);
  if (m.defuserId && m.defuseProgressSec > 0) {
    const on = m.units.find((u) => u.id === m.defuserId && u.alive);
    if (on && defuseTime(on) - m.defuseProgressSec <= m.c4TimerSec) return true;
  }
  if (isSaving(m, 'CT')) return false;
  const hide = hideout(m);
  return alive(m, 'CT').some((u) => (u.route.at(-1) ?? nodeOf(u)) !== hide && defuseSpare(m, u, site, meta) > 0);
}

/** A bomba vai explodir e nada mais muda isso: cada um larga o posto a tempo de sair do alcance dela, como nas demos. */
function fleeBlast(m: LiveMatchState, meta: MapMeta): void {
  if (!m.sim?.bomb || m.c4State !== 'planted') return;
  if (defuseAlive(m, meta)) {
    for (const u of m.units) delete u.fleeing;
    return;
  }
  m.units.forEach((u, i) => {
    if (!u.alive) return;
    if (u.fleeing) {
      // Outra ordem do round não tira ninguém da corrida.
      if ((u.route.at(-1) ?? nodeOf(u)) !== u.fleeing) setRoute(u, m.mapId, [u.fleeing]);
      return;
    }
    const spare = FLEE_SPARE.min + (hashSeed(`${m.id}-${m.round}-${u.id}-c4`) % 100) / 100 * FLEE_SPARE.spread;
    // Do canto mais longe do bomb até lá fora são uns 12 s: antes disso a conta nem precisa ser feita.
    if (m.c4TimerSec > 16) return;
    const refuge = refugeOf(meta.stage!, m.sim!, meta, m.sim!.bots[i]);
    if (!refuge || m.c4TimerSec > (refuge.metres / RUN_SPEED) * FLEE_PACE + spare) return;
    u.fleeing = refuge.name;
    setRoute(u, m.mapId, [refuge.name]);
  });
}

/** A C4 explode: tira vida de quem está perto, dos dois lados, e ninguém leva o abate. Arma de quem cai fica para trás. */
function explode(m: LiveMatchState, meta: MapMeta): void {
  const { sim } = m;
  if (!sim?.bomb || !meta.stage) return;
  bombNote(sim, 'explode', -1);
  for (const [i, u] of m.units.entries()) {
    if (!u.alive) continue;
    const b = sim.bots[i];
    u.hp = Math.max(0, u.hp - blastDamage(meta.stage, sim.bomb, b));
    if (u.hp > 0) {
      b.hp = u.hp;
      continue;
    }
    u.alive = false;
    u.deaths++;
    u.route = [];
    m.killFeed.unshift({
      id: `${m.id}-r${m.round}-${u.id}`, round: m.round, clock: matchClock(m), killer: 'C4', killerSide: 'TR', victim: u.nick, victimSide: u.side,
      weapon: u.weapon, bomb: true, headshot: false, wallbang: false, throughSmoke: false,
    });
  }
  m.killFeed.length = Math.min(m.killFeed.length, 30);
}

/** Quem está plantando ou defusando agora. */
function handsOnBomb(m: LiveMatchState): LiveUnit | undefined {
  if (m.c4State === 'carried') return m.plantProgressSec > 0 ? m.units.find((u) => u.alive && u.hasC4) : undefined;
  return m.c4State === 'planted' && m.defuseProgressSec > 0 ? m.units.find((u) => u.alive && u.id === m.defuserId) : undefined;
}

const defuseTime = (u: LiveUnit) => (u.hasKit ? DEFUSE_SECONDS.kit : DEFUSE_SECONDS.bare);
/** Segundos que sobram se ele correr agora para a bomba e desarmar sem parar. Negativo = não dá. */
const defuseSpare = (m: LiveMatchState, u: LiveUnit, site: string, meta: MapMeta) =>
  m.c4TimerSec - metresToBomb(m, u, site, meta) / RUN_SPEED - defuseTime(u) + (u.id === m.defuserId ? m.defuseProgressSec : 0);

/** O time chamou a retomada para o bomb que eles plantaram, e já a ensaiou. */
function retakesTogether(m: LiveMatchState): boolean {
  const play = livePlay(m, 'CT');
  return play?.kind === 'RETAKE' && play.site === m.c4Site && m.play!.mastery !== 'RAW';
}

/** Quem chega primeiro na retomada espera o segundo do lado de fora, enquanto a bomba deixar. Devolve quem fica parado. */
function regroupRetake(m: LiveMatchState, meta: MapMeta): LiveUnit[] {
  if (m.retakeGo || m.retakeAtC4Sec !== null || !m.c4Site || isSaving(m, 'CT') || hasHabit(m, 'RETAKE_EM_FILA', 'CT')) return [];
  const site = siteLandmark(m.mapId, m.c4Site);
  const drilled = retakesTogether(m), together = drilled || callInForce(m, 'CT') === 'CEDER';
  const going = alive(m, 'CT').filter((u) => nodeOf(u) === site || u.route.includes(site));
  const near = going.filter((u) => metresToBomb(m, u, site, meta) <= (together ? TOGETHER_M : REGROUP_M));
  // A fumaça da retomada sai assim que quem a guarda chega perto: ela fecha a porta enquanto os outros se juntam. As flashes esperam por todos.
  if (drilled) throwNades(m, 'DOOR', false, ({ kind, by }) => kind === 'smoke' && near.some((u) => slotOf(m, u) === by));
  const patience = DEFUSE_SECONDS.bare + REGROUP_M / RUN_SPEED + TAP_SLACK_SECONDS;
  if (near.length >= (together ? 3 : 2) || near.length === going.length || m.c4TimerSec < patience) {
    if (near.length) m.retakeGo = true;
    if (near.length && drilled) throwNades(m, 'DOOR', true);
    return [];
  }
  return near;
}

/** O clique da bomba chama quem está escondido. Sem tempo para o defuse acabar, o TR não precisa se arriscar. */
function hearDefuse(m: LiveMatchState, site: string): void {
  if (m.c4TimerSec < DEFUSE_SECONDS.kit - m.defuseProgressSec) return;
  const awake = alive(m, 'TR').map((u) => ({ u, d: metresTo(m, u, site) })).filter(({ d }) => d <= DEFUSE_HEARD_M).sort((a, b) => a.d - b.d);
  for (const { u } of awake.slice(0, 3)) if (nodeOf(u) !== site) setRoute(u, m.mapId, [site]);
}

function updateDefuse(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  const site = siteLandmark(m.mapId, m.c4Site!);
  const bomb = meta.landmarks[site];
  const { sim } = m;
  const team = alive(m, 'CT');
  const drop = () => {
    m.defuseProgressSec = 0;
    m.defuserId = null;
  };
  m.defuseHoldSec = Math.max(0, (m.defuseHoldSec ?? 0) - dt);
  // Sem tempo nem para o mais adiantado: larga a bomba e salva a arma.
  const spare = (u: LiveUnit) => defuseSpare(m, u, site, meta);
  if (m.retakeAtC4Sec === null && team.every((u) => spare(u) < -0.3)) {
    drop();
    // Sem round seguinte ele não vai embora: segue para cima de quem sobrou, até ter de fugir da explosão.
    if (allIn(m, 'CT')) return;
    const hide = hideout(m);
    for (const u of team) if (nodeOf(u) !== hide && !u.route.includes(hide)) setRoute(u, m.mapId, [hide]);
    return;
  }
  const metres = (u: LiveUnit) => metresToBomb(m, u, site, meta);
  let close = team.filter((u) => (sim ? metres(u) < DEFUSE_REACH_M : distance(getUnitPosition(u, meta), bomb) < SITE_RADIUS));
  // Com a retomada decidida e ninguém perto da C4, vai quem já segura um posto do bomb, começando pelo menos longe.
  if (sim && !close.length && m.retakeAtC4Sec === null && !isSaving(m, 'CT')) {
    // Quem já foi escolhido saiu do posto para isso: segue até ela, em vez de voltar e ser escolhido de novo.
    close = team.filter((u) => u.id === m.defuserId || postedAt(sim, m.units.indexOf(u), site)).sort((a, b) => metres(a) - metres(b));
  }
  const current = close.find((u) => u.id === m.defuserId);
  if (current && inContact(m, current)) {
    // No meio da briga ele só continua se faltar um triz, ou se soltar já for perder o round.
    const left = defuseTime(current) - m.defuseProgressSec;
    if (left > STICK_SECONDS && m.c4TimerSec > defuseTime(current) + 3) return drop();
  } else if (!current) {
    drop();
    const free = close.filter((u) => !inContact(m, u) && spare(u) >= -0.3);
    if (!free.length || m.defuseHoldSec > 0) return;
    const best = free.reduce((a, b) => (Number(b.hasKit) > Number(a.hasKit) ? b : a));
    m.defuserId = best.id;
    // Quem não defusa cobre a entrada por onde o TR mais perto viria.
    const threat = alive(m, 'TR').sort((a, b) => metresTo(m, a, site) - metresTo(m, b, site))[0];
    const cover = threat && findPath(m.mapId, site, nodeOf(threat))[0];
    if (cover) for (const u of close) if (u !== best && !inContact(m, u)) setRoute(u, m.mapId, [cover]);
  }
  const defuser = m.units.find((u) => u.id === m.defuserId)!;
  if (sim) {
    const at = m.units.indexOf(defuser);
    grip(sim, at, defuseTime(defuser) - m.defuseProgressSec <= STICK_SECONDS || m.c4TimerSec <= defuseTime(defuser) + 3);
    if (!onBomb(sim, at)) {
      m.defuseProgressSec = 0;
      return;
    }
  }
  const before = m.defuseProgressSec;
  m.defuseProgressSec += dt;
  const passed = (sec: number) => before < sec && m.defuseProgressSec >= sec;
  if (passed(DEFUSE_HEARD_SECONDS)) hearDefuse(m, site);
  if (passed(TAP_SECONDS) && !m.defuseTaps && alive(m, 'TR').length && !inContact(m, defuser)
    && m.c4TimerSec - defuseTime(defuser) > TAP_SLACK_SECONDS && (rng() < TAP_CHANCE || callInForce(m, 'CT') === 'FAKE')) {
    m.defuseTaps = 1;
    m.defuseHoldSec = 2 + rng() * 2;
    return drop();
  }
  if (m.defuseProgressSec >= defuseTime(defuser)) m.c4State = 'defused';
}

/** Bomb em que a C4 ficou de verdade: uma chamada de última hora troca o alvo com o plant já começado. */
function plantedSite(m: LiveMatchState, meta: MapMeta): 'A' | 'B' {
  const w = meta.stage?.world;
  const bomb = m.sim?.bomb;
  if (!w || !bomb) return m.targetSite;
  const walk = (site: 'A' | 'B') => w.field(w.anchor(siteLandmark(m.mapId, site)))[w.nodeOf[bomb.cell]];
  return walk('A') <= walk('B') ? 'A' : 'B';
}

function updateObjective(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  if (m.c4State === 'carried') {
    const carrier = m.units.find((u) => u.alive && u.hasC4);
    const site = meta.landmarks[siteLandmark(m.mapId, m.targetSite)];
    // Com alguém na mira, larga a bomba e briga, a não ser que falte pouco de plant ou de relógio.
    const pinned = carrier && inContact(m, carrier) && PLANT_SECONDS - m.plantProgressSec > STICK_SECONDS && m.roundClockSec > 10;
    const planting = m.roundPhase === 'execute' && carrier
      && (m.sim ? onBomb(m.sim, m.units.indexOf(carrier)) : !pinned && distance(getUnitPosition(carrier, meta), site) < 1);
    m.plantProgressSec = planting ? m.plantProgressSec + dt : 0;
    if (m.sim && carrier) grip(m.sim, m.units.indexOf(carrier), PLANT_SECONDS - m.plantProgressSec <= STICK_SECONDS || m.roundClockSec <= 10);
    if (!carrier || m.plantProgressSec < PLANT_SECONDS) return;
    if (m.sim) plantAt(m.sim, m.units.indexOf(carrier));
    m.targetSite = plantedSite(m, meta);
    carrier.hasC4 = false;
    pay(carrier, 300);
    m.c4State = 'planted';
    m.c4Site = m.targetSite;
    m.c4TimerSec = C4_SECONDS;
    m.roundPhase = 'postplant';
    // Quem chamou save não volta para retomar.
    m.retakeAtC4Sec = isSaving(m, 'CT') ? null : C4_SECONDS - (retakesTogether(m) ? TOGETHER_DELAY : RETAKE_DELAY);
    holdSite(m, m.c4Site, Math.floor(rng() * 5));
    say(m, 'CASTER', [
      `C4 plantada no ${m.c4Site}! Quarenta segundos no relógio.`,
      `${carrier.nick} planta no ${m.c4Site}. Agora é a retomada.`,
    ]);
    const spot = callout(m.mapId, nodeOf(alive(m, 'TR').find((u) => u !== carrier) ?? carrier));
    // Quem sobrou sozinho não tem com quem cruzar nem quem esperar. O último pode ter caído neste mesmo passo: aí ninguém fala.
    const [last, ...rest] = alive(m, m.userSide);
    const ours = isUserUnit(m, carrier);
    if (rest.length) say(m, 'IGL', ours
      ? [`Plantou! Crossfire no ${m.c4Site}, ninguém entrega o corpo.`, `Bomba no chão. Olho em: ${spot}.`]
      : [`Bomba no ${m.c4Site}. Junta para retomar, guarda as flashes.`, 'Espera todo mundo chegar. Ninguém entra sozinho.']);
    else if (last) callOut(m, last, ours ? 'Plantou! Fica vivo e deixa eles virem.' : `Só você, ${last.nick}. Escolhe a hora e confia no som.`);
    return;
  }
  if (m.c4State !== 'planted' || !m.c4Site) return;
  if (m.retakeAtC4Sec !== null && m.c4TimerSec <= m.retakeAtC4Sec) decideRetake(m, m.c4Site);
  // O parceiro que cobria volta para a bomba quando não sobra ninguém nela.
  if (m.retakeAtC4Sec === null && !isSaving(m, 'CT')) {
    const site = siteLandmark(m.mapId, m.c4Site);
    abandonRetake(m, site, meta);
    resumeRetake(m, site, meta);
    const onIt = alive(m, 'CT').some((u) => nodeOf(u) === site || u.route.includes(site));
    const idle = alive(m, 'CT').filter((u) => u.progress >= 1 && !u.route.length && nodeOf(u) !== hideout(m) && !inContact(m, u));
    if (!onIt) for (const u of idle) setRoute(u, m.mapId, [site]);
  }
  updateDefuse(m, dt, meta, rng);
}

const isSaving = (m: LiveMatchState, side: Side) => {
  const order = callInForce(m, side);
  return order === 'SAVE' || (side === 'TR' && m.trSaving === true && !order);
};

function captureFrame(m: LiveMatchState, meta: MapMeta): void {
  const round2 = (v: number) => Math.round(v * 100) / 100;
  m.replayBuffer.push({
    t: round2(m.roundElapsedSec),
    units: m.units.map((u) => {
      const p = getUnitPosition(u, meta);
      return [round2(p.x), round2(p.y), round2(p.z), u.hp];
    }),
  });
  if (m.replayBuffer.length > REPLAY_MAX_FRAMES) m.replayBuffer.shift();
}

/** Vencedor do round, ou null se ele segue. */
function roundOutcome(m: LiveMatchState): [Side, RoundEndReason] | null {
  if (m.c4State === 'defused') return ['CT', 'DEFUSE'];
  if (m.c4State === 'planted') {
    if (m.c4TimerSec <= 0) {
      m.c4State = 'exploded';
      return ['TR', 'BOMBA'];
    }
    return alive(m, 'CT').length ? null : ['TR', 'ELIMINACAO'];
  }
  if (!alive(m, 'TR').length) return ['CT', 'ELIMINACAO'];
  if (!alive(m, 'CT').length) return ['TR', 'ELIMINACAO'];
  return m.roundClockSec <= 0 ? ['CT', 'TEMPO'] : null;
}

// ─── Tick ────────────────────────────────────────────────────────────────────

const emptyStats = (): UnitMatchStats => ({
  damage: 0, headshots: 0, kastRounds: 0, openingKills: 0, openingDeaths: 0, multiKillRounds: 0, clutchesWon: 0, deathStreak: 0,
});

function cloneMatch(m: LiveMatchState): LiveMatchState {
  return {
    ...m,
    units: m.units.map((u) => ({
      ...u, utilities: [...u.utilities], route: [...u.route],
      // Partida salva antes destes campos existirem.
      tilt: u.tilt ?? 0, emotionalState: u.emotionalState ?? 'FOCO', stats: { ...(u.stats ?? emptyStats()) },
    })),
    liveComms: [...(m.liveComms ?? [])],
    antiStratBonus: m.antiStratBonus ?? 0,
    antiStratLabel: m.antiStratLabel ?? null,
    psychologistLevel: m.psychologistLevel ?? 0,
    coachSpeechBonus: m.coachSpeechBonus ?? 0,
    coachSpeechRounds: m.coachSpeechRounds ?? 0,
    lastSpeechRound: m.lastSpeechRound ?? null,
    quickCall: m.quickCall ?? null,
    clutch: m.clutch ?? null,
    ecoSide: m.ecoSide ?? null,
    roundKills: (m.roundKills ?? []).map((k) => ({ ...k })),
    roundElapsedSec: m.roundElapsedSec ?? 0,
    replayBuffer: [...(m.replayBuffer ?? [])],
    highlights: [...(m.highlights ?? [])],
    commSeq: m.commSeq ?? 0,
    killFeed: [...m.killFeed],
    activeSmokes: [...m.activeSmokes],
    activeTracers: [...m.activeTracers],
    contacts: (m.contacts ?? []).map((c) => ({ ...c })),
    roundLog: [...m.roundLog],
    ...(m.coach && { coach: cloneCoach(m.coach) }),
    ...(m.sim && { sim: cloneSim(m.sim) }),
  };
}

/** A partida traça a largada do TR no grafo do radar. No mapa de verdade há corredor que ele não tem, e a rota passa a usar. A que o jogador mandou fica como está. */
function takeStageLanes(m: LiveMatchState, { ground }: Stage): void {
  if (!STAGE_LANES[m.mapId]) return;
  for (const u of alive(m, 'TR')) {
    const way = [u.targetLandmark, ...u.route];
    const end = way[way.length - 1];
    if (way.join() === quietPath(m.mapId, 'TSpawn', end).join()) [u.targetLandmark, ...u.route] = ground.way('TSpawn', end, true);
  }
}

function step(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  // Save aberto sem o mundo carregado: a simulação de corredor leva o round até o fim.
  if (!meta.stage) leaveEngine(m);
  if (m.roundPhase === 'ended') {
    m.intermissionSec -= dt;
    coachIntermission(m);
    if (m.intermissionSec > 0) {
      if (m.sim) runEngine(m, meta, [], rng);
      return;
    }
    m.round++;
    openHalf(m);
    startRound(m, rng);
    return;
  }

  if (meta.stage && !m.sim && m.roundElapsedSec === 0) {
    takeStageLanes(m, meta.stage);
    m.sim = openRound(m, meta.stage, Math.floor(rng() * 4294967296), headshotBonus);
    keepNades(m, meta.stage);
    // A hora marcada foi contada nos corredores de linha reta. A pé o time demora mais, e sai antes para plantar na hora das demos.
    // A jogada com caminho próprio sai na hora dela: quando chega, o time já espera na porta.
    if ((livePlay(m, 'TR')?.kind ?? 'DEFAULT') === 'DEFAULT') m.executeAtClockSec = Math.min(Math.max(EXECUTE_CLOCK_RANGE.max, m.executeAtClockSec), m.executeAtClockSec + engineHeadStart(m.mapId, m.targetSite));
  }

  m.smokeTimerSec = Math.max(0, m.smokeTimerSec - dt);
  if (m.smokeTimerSec === 0) m.activeSmokes = [];
  m.molotovTimerSec = Math.max(0, m.molotovTimerSec - dt);
  if (m.molotovTimerSec === 0) m.activeMolotov = null;
  m.tracerTimerSec = Math.max(0, m.tracerTimerSec - dt);
  if (m.tracerTimerSec === 0) m.activeTracers = [];

  if (m.c4State === 'planted') m.c4TimerSec = Math.max(0, m.c4TimerSec - dt);
  else m.roundClockSec = Math.max(0, m.roundClockSec - dt);

  if (m.roundPhase === 'setup') {
    pressAdvantage(m, rng);
    seekFirstFight(m, rng);
    shufflePositions(m, dt, rng);
    leaveMid(m);
    if (m.roundClockSec <= m.executeAtClockSec) beginExecute(m);
  }
  runPlay(m);
  const careful = m.roundPhase === 'setup' ? respectAngles(m, meta) : [];
  if (m.roundPhase === 'execute') {
    saveLostRound(m);
    huntSavers(m);
  }
  let waiting: LiveUnit[] = m.roundPhase === 'postplant' ? regroupRetake(m, meta) : [];
  if (m.roundPhase === 'execute') {
    // No mapa de verdade a hora marcada é segredo do TR: o CT descobre o ataque vendo, ouvindo ou levando as granadas.
    if ((m.hushed || (m.sim && (m.noticedClockSec ?? null) === null)) && noticesMove(m)) {
      const call = m.hushed ? openCall(m, 'TR') : undefined;
      m.hushed = false;
      m.noticedClockSec = m.roundClockSec;
      if (call) noteCall(m, call.id, { noticedAt: m.roundElapsedSec });
    }
    const knownAt = m.noticedClockSec ?? (m.sim ? -Infinity : m.executeAtClockSec);
    if (!m.ctRotated && !m.hushed && m.roundClockSec <= knownAt - ctRotationDelay(m.mapId, m.targetSite) * toldBy(m) * readSpeed(m.units, 'CT') * craftOf(m, 'CT').read * rotationPace(m) * (hasHabit(m, 'ROTACIONA_CEDO', 'CT') ? EARLY_ROTATION : 1) * (m.expected ? EXPECTED_ROTATION[m.expected.site === m.targetSite ? 'right' : 'wrong'] : 1)) {
      m.ctRotated = true;
      // O plano pode ser do bomb antigo: a tabela dele mandaria a defesa para o lado errado.
      const plan = planOf(m);
      const planned = getPlanSite(plan);
      rotateDefenders(m, planned && planned !== m.targetSite ? { ...plan, ctRotations: [] } : plan, alive(m, 'CT'), m.targetSite);
    }
    if (!m.trSaving) waiting = isMute(m) ? [] : m.utilityPending ? [...waitOnce(m, 'MARCH', marchTogether(m)), ...releaseUtility(m)] : waitOnce(m, 'ENTRY', entryFirst(m));
    // Jogada crua: cada um sai numa hora.
    const since = m.executeAtClockSec - m.roundClockSec;
    if (since < craftOf(m, 'TR').late) waiting.push(...alive(m, 'TR').filter((u) => since < lateBy(m, u)));
    const site = siteLandmark(m.mapId, m.targetSite);
    for (const u of alive(m, 'TR')) {
      // Um default não termina no bomb: o time fecha nele, e quem faz o lurk só vai no fim do round.
      const idle = u.progress >= 1 && u.targetLandmark !== site && !isSaving(m, 'TR');
      if (idle && !isLurking(m, u) && !isBait(m, u) && !isParked(m, u)) setRoute(u, m.mapId, [site]);
    }
  }

  runCalls(m);
  runGuides(m);
  const duty = new Map(m.units.map((u) => [u, guideNow(m, u)]));
  const stopped = [...waiting, ...careful].filter((u) => duty.get(u) !== 'AVANCA' && duty.get(u) !== 'APOIA');
  stopped.push(...m.units.filter((u) => duty.get(u) === 'SEGURA' && !stopped.includes(u)));
  for (const side of ['TR', 'CT'] as const) testBait(m, openCall(m, side), dt, rng);
  const killsBefore = m.roundKills.length;
  if (m.sim) {
    m.roundElapsedSec += dt;
    runEngine(m, meta, stopped, rng);
    if (m.play) watchPlay(m, meta.stage!);
  } else {
    // Em contato ninguém segue correndo pela rota: briga primeiro.
    const fighting = new Set((m.contacts ?? []).flatMap((c) => [c.tr, c.ct]));
    m.units.forEach((u, i) => { if (u.alive && !fighting.has(i) && !stopped.includes(u)) advanceUnit(u, RUN_SPEED * dt, m.mapId); });
    m.roundElapsedSec += dt;
    resolveCombat(m, dt, meta, rng);
  }
  if (m.roundKills.length > killsBefore) regroupAfterKill(m, meta, rng);
  const lastFrame = m.replayBuffer[m.replayBuffer.length - 1];
  if (!lastFrame || m.roundKills.length > killsBefore || m.roundElapsedSec - lastFrame.t >= REPLAY_FRAME_SECONDS) {
    captureFrame(m, meta);
  }
  updateObjective(m, dt, meta, rng);
  for (const side of ['TR', 'CT'] as const) followCall(m, openCall(m, side));
  fleeBlast(m, meta);
  notePrep(m);
  const outcome = roundOutcome(m);
  if (!outcome) return;
  if (outcome[1] === 'BOMBA') explode(m, meta);
  if (m.sim && outcome[1] === 'DEFUSE') bombNote(m.sim, 'defused', m.units.findIndex((u) => u.id === m.defuserId));
  endRound(m, ...outcome);
}

/**
 * Com a engine o passo é fixo e o que sobra do tempo fica guardado: a partida é a mesma em qualquer fatia de quadro.
 */
function tickOnStage(match: LiveMatchState, seconds: number, meta: MapMeta): LiveMatchState {
  const lagSec = (match.lagSec ?? 0) + seconds;
  if (lagSec < ENGINE_STEP - 1e-6) return { ...match, lagSec };
  const m = cloneMatch(match);
  m.lagSec = lagSec;
  let steps = 0;
  while (m.lagSec >= ENGINE_STEP - 1e-6 && !m.finished) {
    m.lagSec -= ENGINE_STEP;
    fixedStep(m, meta);
    steps++;
  }
  m.lagSec = Math.max(0, m.lagSec);
  if (m.proof) m.proof = { ...m.proof, steps: m.proof.steps + steps };
  return m;
}

function fixedStep(m: LiveMatchState, meta: MapMeta): void {
  const rng = makeRng(m.rngState);
  step(m, ENGINE_STEP, meta, rng);
  m.rngState = Math.floor(rng() * 4294967296);
}

/** Anda até `most` passos da engine com uma cópia só, e para antes na virada do round e no fim do mapa. Quem confere a partida usa. */
export function walkSteps(match: LiveMatchState, most: number, meta: MapMeta): LiveMatchState {
  if (match.finished || most <= 0) return match;
  const m = cloneMatch(match);
  let steps = 0;
  while (steps < most && !m.finished && m.round === match.round) {
    fixedStep(m, meta);
    steps++;
  }
  if (m.proof) m.proof = { ...m.proof, steps: m.proof.steps + steps };
  return m;
}

/** O mundo 3D chegou ou faltou desde o último passo: a troca de modo entra no registro. */
function stageNoted(match: LiveMatchState, meta: MapMeta): LiveMatchState {
  const stage = meta.stage ? 1 : 0, { proof } = match;
  return !proof || proof.stage === stage ? match : noted(match, { ...match, proof: { ...proof, stage } }, 'stage', stage);
}

/**
 * Avança a partida em dtSec segundos reais (match.speed é aplicado aqui dentro).
 * Pausada, encerrada ou com metadados de outro mapa, devolve a mesma referência.
 */
export function tickLiveMatch(match: LiveMatchState, dtSec: number, meta: MapMeta): LiveMatchState {
  if (match.paused || match.finished || meta.map !== match.mapId || !Number.isFinite(dtSec) || dtSec <= 0) {
    return match;
  }
  // A partida conferida anda em passo fixo mesmo sem o mundo 3D: o quadro de cada navegador não pode entrar na conta.
  if (meta.stage || match.proof) return tickOnStage(stageNoted(match, meta), dtSec * match.speed, meta);
  const m = cloneMatch(match);
  const rng = makeRng(m.rngState);
  for (let left = dtSec * m.speed; left > 1e-9 && !m.finished; left -= STEP_SECONDS) {
    step(m, Math.min(STEP_SECONDS, left), meta, rng);
  }
  m.rngState = Math.floor(rng() * 4294967296);
  return m;
}

/**
 * O mapa acabou, mas o último corpo ainda está no ar. O mundo da engine anda mais um pouco só no registro que a tela toca;
 * a partida devolvida não muda.
 */
export function playEpilogue(match: LiveMatchState, meta: MapMeta, seconds = 3): LiveMatchState {
  if (!match.finished || !match.sim?.log || !meta.stage) return match;
  const m = cloneMatch(match);
  const rng = makeRng(m.rngState);
  for (let left = seconds; left > 0; left -= ENGINE_STEP) runEngine(m, meta, [], rng);
  return match;
}

/**
 * Pula o intervalo e começa o próximo round com as ordens dos dois lados. É o caminho do PvP: o servidor
 * só chama depois do freeze-time. Fora do intervalo, ou com a partida encerrada, devolve a mesma referência.
 */
export function startNextRound(match: LiveMatchState, orders: RoundOrders = {}): LiveMatchState {
  if (match.finished || match.roundPhase !== 'ended') return match;
  const m = cloneMatch(match);
  const rng = makeRng(m.rngState);
  m.round++;
  openHalf(m);
  startRound(m, rng, orders);
  m.rngState = Math.floor(rng() * 4294967296);
  return m;
}

export interface ScriptedKill {
  killerId: string;
  victimId: string;
  headshot?: boolean;
}

/**
 * Abates decididos fora do duelo (momentos-chave da carreira solo). Passam pelo mesmo registro dos outros:
 * killfeed, economia, tilt, clutch, C4 e melhores momentos. Quem já caiu, ou é do mesmo lado, é ignorado.
 * O round fecha sozinho no próximo tick, se for o caso.
 */
export function applyScriptedKills(match: LiveMatchState, kills: ScriptedKill[]): LiveMatchState {
  if (match.finished || match.roundPhase === 'ended') return match;
  const m = cloneMatch(match);
  const rng = makeRng(m.rngState);
  for (const { killerId, victimId, headshot = false } of kills) {
    const killer = m.units.find((u) => u.id === killerId && u.alive);
    const victim = m.units.find((u) => u.id === victimId && u.alive);
    if (!killer || !victim || killer.side === victim.side) continue;
    killer.stats.damage += victim.hp;
    kill(m, killer, victim, headshot, false, rng);
  }
  m.rngState = Math.floor(rng() * 4294967296);
  return m;
}

/** Empurra o tilt de uma unidade, com o mesmo efeito de idade e arena dos lances normais. */
export function nudgeTilt(match: LiveMatchState, unitId: string, delta: number): LiveMatchState {
  const m = cloneMatch(match);
  const unit = m.units.find((u) => u.id === unitId);
  if (unit) shiftTilt(m, unit, delta);
  return m;
}

/** Põe uma fala na transmissão. */
export function addLiveComm(match: LiveMatchState, speaker: LiveComm['speaker'], text: string): LiveMatchState {
  const m = cloneMatch(match);
  say(m, speaker, [text]);
  return m;
}

/** Chance do usuário no round atual, 1..99. Inclui o bônus do plano. */
export function estimateRoundWinProbability(m: LiveMatchState): number {
  const strength = (side: Side) => alive(m, side)
    .reduce((s, u) => s + (u.skill / 85) * WEAPONS[u.weapon].power * (0.5 + u.hp / 200), 0);
  const user = strength(m.userSide);
  const opponent = strength(opposite(m.userSide));
  const bomb = m.c4State === 'planted' ? (m.userSide === 'TR' ? 0.7 : -0.7) : 0;
  const logit = 2.4 * exact.log((user + 0.05) / (opponent + 0.05)) + bomb + userEdge(m) * 2.5;
  return Math.round(clamp(100 / (1 + exact.exp(-logit)), 1, 99));
}

// ─── Criação ─────────────────────────────────────────────────────────────────

export const STAGE_LABEL: Record<CircuitStage, string> = {
  VRS: 'SELETIVA VRS', RMR: 'RMR AMÉRICAS', MAJOR: 'MAJOR',
};

const ROLE_ORDER: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

/** HP, arma e dinheiro do instante aprovado no protótipo: 0..4 TR, 5..9 CT. */
const MID_ROUND_GEAR: [hp: number, weapon: WeaponId, money: number, kills: number, deaths: number][] = [
  [100, 'AK-47', 4300, 9, 8], [84, 'AWP', 2100, 14, 7], [62, 'AK-47', 3750, 13, 10],
  [100, 'AK-47', 4850, 10, 8], [93, 'Galil', 5200, 8, 9],
  [89, 'M4A1-S', 800, 10, 10], [32, 'MP9', 150, 7, 12], [74, 'FAMAS', 650, 8, 11],
  [100, 'SSG 08', 400, 11, 10], [95, 'M4A4', 900, 6, 11],
];

export interface CreateLiveMatchOptions {
  /** 14 abre no meio do round, com 7–6 e C4 plantada no A. 1 começa do zero. */
  startRound?: 1 | 14;
  seed?: number;
}

export interface LineupUnit {
  id: string;
  nick: string;
  role: PlayerRole;
  /** 1..100, já com química, moral e vantagem de mapa. */
  skill: number;
  age?: number;
  /** Quanto um golpe ruim pesa no humor. 1 = normal, menor = mais frio. */
  tiltFactor?: number;
  playStyles?: PlayStyleId[];
  attributes?: PlayerAttributes;
}

export interface LineupMatchSetup {
  id: string;
  mapId: MapId;
  opponent: ClubInfo;
  stageLabel: string;
  /** Cinco de cada lado. */
  user: LineupUnit[];
  rival: LineupUnit[];
  userMorale: number;
  startRound?: 1 | 14;
  /** O usuário começa de CT. Sem ele, de TR. Só vale do round 1. */
  start?: 'CT';
  seed?: number;
  venueContext?: VenueContext;
  antiStrat?: { label: string; bonus: number };
  psychologistLevel?: number;
  teamwork?: CareerTeamwork;
  rivalTeamwork?: TeamworkBonus;
  playbook?: LiveMatchState['playbook'];
  board?: TeamBoard;
  /** Fichas da semana. Com elas, antiStrat, playbook e board.focus ficam de fora, senão contam duas vezes. */
  prep?: PrepCard[];
  /** O plano contra o favorito, com a ficha dele na frente de `prep`. */
  plan?: LiveMatchState['plan'];
  odds?: LiveMatchState['odds'];
  /** O rival entra favorito, e o placar pode mexer com a cabeça dele. */
  underdog?: boolean;
  rivalHabits?: LiveMatchState['rivalHabits'];
  rivalLean?: LiveMatchState['rivalLean'];
  /** O banco do usuário. Sem ele a partida corre sem estilo nem decisões. */
  coach?: CoachState;
  /** Decisões do primeiro round. */
  orders?: RoundOrders;
}

const byRole = (a: LineupUnit, b: LineupUnit) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role);

/** Sem mapId, usa o primeiro mapa do veto concluído ou o mapa selecionado (Mirage de início). */
export function createLiveMatch(
  state: CareerState, mapId?: MapId, options: CreateLiveMatchOptions = {},
): LiveMatchState {
  const map = mapId ?? (state.veto.completed ? state.veto.pickedMaps[0] : state.selectedMapId);
  const opponent = getNextOpponent(state);
  const teamBonus = computeTeamRating(state.roster) - state.roster.reduce((s, p) => s + p.overall, 0) / state.roster.length;
  // O mapa entra na força: 10 pontos de winrate a mais valem 1 de skill.
  const mapEdge = computeMapAdvantage(state.userClub, opponent, map).delta / 10;
  const strength = computeClubStrength(opponent);
  return createLiveMatchFromLineups({
    id: `m-${state.week}-${state.history.length}-${opponent.id}-${map}`,
    mapId: map,
    opponent,
    stageLabel: STAGE_LABEL[state.stage],
    user: state.roster.map((p) => ({ id: p.id, nick: p.nick, role: p.role, skill: p.overall + teamBonus + mapEdge })),
    rival: OPPONENT_LINEUPS[opponent.id].map((nick, i) => ({
      id: `${opponent.id}-${nick}`, nick, role: ROLE_ORDER[i], skill: strength + [1, 3, 0, -1, -2][i],
    })),
    userMorale: state.roster.reduce((s, p) => s + p.morale, 0) / state.roster.length,
    startRound: options.startRound ?? 14,
    seed: options.seed,
  });
}

/** O plano na boca do IGL, antes do primeiro round. */
function planOpening({ plan, prep, units }: LiveMatchState): string {
  const [marker, star] = [plan!.markerId, plan!.starId].map((id) => units.find((u) => u.id === id));
  switch (plan!.path) {
    case 'CHAOS': return 'Hoje ninguém joga certinho. Quebra o ritmo o jogo inteiro.';
    case 'STAR': return marker?.role === 'IGL' ? `O ${star?.nick} é meu o jogo inteiro.` : `${marker?.nick ?? ''}, o ${star?.nick ?? ''} é seu o jogo inteiro.`;
    case 'HOME': return 'Esse mapa a gente ensaiou a semana toda. Confia.';
    case 'VICE': return `Está ensaiado: ${prep?.find((c) => c.source === 'PLAN')?.label}. Eles não sabem que a gente sabe.`;
    case 'HIDDEN': return 'Tem uma jogada guardada. Ninguém mostra antes da hora.';
  }
}

/** Monta a partida a partir das duas escalações. */
export function createLiveMatchFromLineups(setup: LineupMatchSetup): LiveMatchState {
  const { id, mapId: map, opponent, venueContext, antiStrat } = setup;
  const seed = setup.seed ?? hashSeed(id);
  const rng = makeRng(seed);
  const midRound = setup.startRound === 14;
  const positions = MAP_UNIT_POSITIONS[map];

  const unit = (u: LineupUnit, side: Side): LiveUnit => ({
    side, hp: 100, alive: true, weapon: defaultPistol(side), armor: 'none', hasKit: false, hasC4: false,
    money: 800, utilities: [], kills: 0, deaths: 0, assists: 0,
    originLandmark: side === 'TR' ? 'TSpawn' : 'CTSpawn', targetLandmark: side === 'TR' ? 'TSpawn' : 'CTSpawn',
    progress: 1, route: [], tilt: 0, emotionalState: 'FOCO', stats: emptyStats(),
    id: u.id, nick: u.nick, role: u.role, skill: clamp(u.skill, 1, 100),
    ...(u.age === undefined ? {} : { age: u.age }),
    ...(u.tiltFactor === undefined ? {} : { tiltFactor: u.tiltFactor }),
    ...(u.playStyles?.length ? { playStyles: u.playStyles } : {}),
    ...(u.attributes ? { attributes: u.attributes } : {}),
  });
  const start = midRound ? undefined : setup.start;
  const [ourSide, theirSide]: Side[] = start ? ['CT', 'TR'] : ['TR', 'CT'];
  const units: LiveUnit[] = [
    ...[...setup.user].sort(byRole).map((u) => unit(u, ourSide)),
    ...[...setup.rival].sort(byRole).map((u) => unit(u, theirSide)),
  ];

  // Forma do dia num sorteio à parte. A soma do time é zero: quem está mal é compensado por quem está bem.
  const formRng = makeRng(seed ^ 0x5f0a);
  for (const side of [ourSide, theirSide]) {
    const team = units.filter((u) => u.side === side);
    const rolls = team.map((u) => (formRng() + formRng() - 1) * formSwing(u.attributes));
    const mean = rolls.reduce((a, b) => a + b, 0) / team.length;
    team.forEach((u, i) => { u.form = Math.round((rolls[i] - mean) * FORM_POINTS * 10) / 10 || 0; });
  }

  const plan = MAP_TACTICAL_PLANS[map][0];
  const m: LiveMatchState = {
    id, mapId: map, opponent, stageLabel: setup.stageLabel,
    round: midRound ? 14 : 1, scoreTR: midRound ? 7 : 0, scoreCT: midRound ? 6 : 0, userSide: ourSide, ...(start && { start }),
    roundClockSec: ROUND_SECONDS, c4State: 'carried', c4TimerSec: C4_SECONDS,
    paused: false, speed: 1, cameraMode: 'tactical',
    activePlanId: null, activeCalloutLabel: null, tacticalBonus: 0,
    units, killFeed: [], activeSmokes: [], activeMolotov: null, activeTracers: [], finished: false,
    roundPhase: 'setup', executeAtClockSec: 0, roundPlanId: plan.id, targetSite: 'A', ctRotated: false, retakeAtC4Sec: null,
    plantProgressSec: 0, defuseProgressSec: 0, smokeTimerSec: 0, molotovTimerSec: 0, tracerTimerSec: 0,
    intermissionSec: 0, userLossStreak: 0, opponentLossStreak: 0, userMorale: Math.round(setup.userMorale),
    lastTimeoutRound: null, roundLog: [], rngState: 0,
    ...(venueContext ? { venueContext } : {}),
    ...(setup.teamwork ? { teamwork: setup.teamwork } : {}),
    ...(setup.rivalTeamwork ? { rivalTeamwork: setup.rivalTeamwork } : {}),
    ...(setup.playbook ? { playbook: setup.playbook } : {}),
    ...(setup.board ? { board: setup.board } : {}),
    ...(setup.prep ? { prep: setup.prep } : {}),
    ...(setup.plan ? { plan: setup.plan } : {}),
    ...(setup.odds ? { odds: setup.odds } : {}),
    ...(setup.underdog ? { nerves: freshNerves() } : {}),
    ...(setup.rivalHabits?.length ? { rivalHabits: setup.rivalHabits } : {}),
    ...(setup.rivalLean ? { rivalLean: setup.rivalLean } : {}),
    ...(setup.coach ? { coach: setup.coach } : {}),
    liveComms: [], antiStratBonus: antiStrat?.bonus ?? 0, antiStratLabel: antiStrat?.label ?? null,
    psychologistLevel: setup.psychologistLevel ?? 0, coachSpeechBonus: 0, coachSpeechRounds: 0, lastSpeechRound: null,
    quickCall: null, clutch: null, ecoSide: null, roundKills: [], roundElapsedSec: 0, replayBuffer: [], highlights: [],
    commSeq: 0,
  };
  if (venueContext && venueContext.crowdSize >= 1000) {
    say(m, 'CASTER', [`Direto da ${venueContext.arenaLabel}, ${venueContext.city}: a partida vai começar!`]);
  }
  const answer = setup.prep?.find((c) => c.source === 'HABIT' || (c.source === 'STUDY' && c.id === 'answer'));
  const opening = setup.plan && planOpening(m);
  if (opening) say(m, 'IGL', [opening]);
  else if (answer) say(m, 'IGL', [`Está ensaiado: ${answer.label}. Eles não sabem que a gente sabe.`]);
  else if (antiStrat) say(m, 'IGL', [`Anti-strat valendo: ${antiStrat.label}. Eles não sabem que a gente sabe.`]);

  if (!midRound) {
    startRound(m, rng, setup.orders);
  } else {
    m.roundPhase = 'postplant';
    m.roundClockSec = 41;
    m.c4State = 'planted';
    m.c4Site = 'A';
    m.c4TimerSec = 29;
    m.ctRotated = true;
    m.opponentLossStreak = 1;
    m.activeSmokes = [...positions.smokes];
    m.smokeTimerSec = 14;
    m.activeMolotov = positions.molly;
    m.molotovTimerSec = MOLOTOV_SECONDS;
    m.activeTracers = [[0, 5], [6, 4], [2, 7]];
    m.tracerTimerSec = 1.5;
    m.units.forEach((u, i) => {
      const [hp, weapon, money, kills, deaths] = MID_ROUND_GEAR[i];
      Object.assign(u, { hp, weapon, money, kills, deaths, assists: 2 + (i % 4), armor: i === 6 ? 'kevlar' : 'helmet' });
      // Treze rounds já jogados: sem isso o resumo HLTV sairia zerado.
      u.stats = {
        ...u.stats, damage: kills * 100 + 60, headshots: Math.round(kills * 0.45), kastRounds: 8 + (i % 3),
        openingKills: Math.floor(kills / 6), openingDeaths: Math.floor(deaths / 6), multiKillRounds: Math.floor(kills / 5),
      };
      u.hasKit = i === 5 || i === 9;
      u.utilities = i % 2 ? ['flash'] : ['flash', 'he'];
      placeAt(u, (i < 5 ? positions.tr[i] : positions.ct[i - 5]));
    });
    holdSite(m, 'A');
    decideRetake(m, 'A');
    // Abate do round 13, quando os lados já eram os atuais.
    const [killer, victim] = [m.units[2], m.units[6]];
    m.killFeed = [{
      id: `${id}-r13-${victim.id}`, round: 13, clock: '0:52', killer: killer.nick, killerSide: killer.side,
      victim: victim.nick, victimSide: victim.side, weapon: 'AK-47', headshot: true, wallbang: false, throughSmoke: false,
    }];
  }
  m.rngState = Math.floor(rng() * 4294967296);
  return m;
}

// ─── Resumo pós-partida ──────────────────────────────────────────────────────

export interface HltvPlayerLine {
  id: string;
  nick: string;
  team: 'USER' | 'OPPONENT';
  role: PlayerRole;
  kills: number;
  deaths: number;
  assists: number;
  /** Saldo de abates. */
  kdDiff: number;
  adr: number;
  /** Percentual. */
  kast: number;
  impact: number;
  /** Aproximação do Rating 2.1 da HLTV. */
  rating: number;
  /** Percentual dos abates. */
  hsPercent: number;
  openingKills: number;
  clutchesWon: number;
  /** Ausentes no resumo de servidor antigo. */
  headshots?: number;
  flashAssists?: number;
  awpKills?: number;
}

export interface HltvMatchSummary {
  mapId: MapId;
  rounds: number;
  scoreUser: number;
  scoreOpponent: number;
  winner: 'USER' | 'OPPONENT' | null;
  mvp: HltvPlayerLine;
  /** Dez jogadores, do maior rating para o menor. */
  players: HltvPlayerLine[];
}

/** Funciona também com a partida em andamento: só os rounds encerrados entram na conta. */
export function computeHltvPostMatchSummary(match: LiveMatchState): HltvMatchSummary {
  const m = cloneMatch(match);
  const rounds = Math.max(1, m.scoreTR + m.scoreCT);
  const round = (v: number, digits: number) => Math.round(v * exact.pow(10, digits)) / exact.pow(10, digits);
  const players = m.units.map((u): HltvPlayerLine => {
    const { stats } = u;
    const kpr = u.kills / rounds;
    const dpr = u.deaths / rounds;
    const adr = stats.damage / rounds;
    const kast = clamp((100 * stats.kastRounds) / rounds, 0, 100);
    // Fórmula pública que a comunidade derivou por regressão do Rating 2.0.
    const impact = Math.max(0, 2.13 * kpr + 0.42 * (u.assists / rounds) - 0.41);
    const rating = Math.max(0, 0.0073 * kast + 0.3591 * kpr - 0.5329 * dpr + 0.2372 * impact + 0.0032 * adr + 0.1587);
    return {
      id: u.id, nick: u.nick, team: isUserUnit(m, u) ? 'USER' : 'OPPONENT', role: u.role,
      kills: u.kills, deaths: u.deaths, assists: u.assists, kdDiff: u.kills - u.deaths,
      adr: round(adr, 1), kast: round(kast, 1), impact: round(impact, 2), rating: round(rating, 2),
      hsPercent: u.kills ? Math.round((100 * stats.headshots) / u.kills) : 0,
      openingKills: stats.openingKills, clutchesWon: stats.clutchesWon,
      headshots: stats.headshots, flashAssists: stats.flashAssists ?? 0, awpKills: stats.awpKills ?? 0,
    };
  }).sort((a, b) => b.rating - a.rating || b.kills - a.kills);
  const winner = m.winner ?? null;
  return {
    mapId: m.mapId, rounds, scoreUser: getUserScore(m), scoreOpponent: getOpponentScore(m), winner,
    // Como na HLTV, o MVP sai do time vencedor.
    mvp: players.find((p) => !winner || p.team === winner) ?? players[0],
    players,
  };
}
