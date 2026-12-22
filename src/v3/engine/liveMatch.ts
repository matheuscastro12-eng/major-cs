import { makeRng, pick } from '../../engine/rng.ts';
import type { Rng } from '../../engine/rng.ts';
import { findPlan, MAP_LANES, MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { OPPONENT_LINEUPS } from '../data/initialState.ts';
import type {
  CareerState, CircuitStage, LiveMatchState, LiveUnit, MapId, MapMeta, PlayerRole, RoundEndReason, Side,
  TacticalPlan, UtilityId, WeaponId,
} from '../types.ts';
import {
  clamp, computeClubStrength, computeMapAdvantage, computeTeamRating, getNextOpponent, hashSeed,
} from './career.ts';

// ─── Regras ──────────────────────────────────────────────────────────────────

export const ROUND_SECONDS = 115;
export const C4_SECONDS = 40;
export const PLANT_SECONDS = 3.2;
export const ROUNDS_TO_WIN = 13;
export const HALFTIME_AFTER_ROUND = 12;
const SMOKE_SECONDS = 18;
const MOLOTOV_SECONDS = 7;
const INTERMISSION_SECONDS = 4;
const TRACER_SECONDS = 0.35;
const ROTATION_DELAY = 6;
/** Tempo do CT para se agrupar antes da retomada. */
const RETAKE_DELAY = 7;
/** Sem plant até aqui, o TR inteiro converge para o bomb. */
const LATE_ROUND_SECONDS = 35;
const STEP_SECONDS = 0.2;
/** Velocidade de corrida no CS2, em unidades do jogo por segundo. */
const RUN_SPEED = 225;
const MAX_MONEY = 16000;
const SITE_RADIUS = 5;
/** TR vivo a esta distância ainda bate no bomb e impede o defuse. */
const DEFUSE_DANGER_RADIUS = 22;
/** Diferença de skill que vale um logit em cada duelo. Alta porque o round soma vários duelos. */
const SKILL_PER_LOGIT = 60;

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

/** Menor caminho pelos corredores, sem incluir a origem. */
export function findPath(mapId: MapId, from: string, to: string): string[] {
  if (from === to) return [];
  const graph = laneGraph(mapId);
  const previous = new Map<string, string>([[from, from]]);
  const queue = [from];
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    for (const next of graph.get(node) ?? []) {
      if (previous.has(next)) continue;
      previous.set(next, node);
      if (next !== to) {
        queue.push(next);
        continue;
      }
      const path = [to];
      for (let at = node; at !== from; at = previous.get(at)!) path.unshift(at);
      return path;
    }
  }
  return [to];
}

export interface Position {
  x: number;
  y: number;
  z: number;
}

/** Posição interpolada da unidade. O y é o centro do callout, não o chão. */
export function getUnitPosition(unit: LiveUnit, meta: MapMeta): Position {
  const a = meta.landmarks[unit.originLandmark];
  const b = meta.landmarks[unit.targetLandmark];
  const t = unit.progress;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

/** Altura pesa mais, para separar os andares da Nuke. */
function distance(a: Position, b: Position): number {
  return Math.hypot(a.x - b.x, (a.y - b.y) * 2.5, a.z - b.z);
}

/** Onde a unidade está, ou para onde já está indo. */
const nodeOf = (unit: LiveUnit) => unit.targetLandmark;

/** Troca o destino da unidade sem teleporte: ela termina o trecho atual ou dá meia-volta. */
function setRoute(unit: LiveUnit, mapId: MapId, waypoints: string[]): void {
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

function advanceUnit(unit: LiveUnit, travel: number, meta: MapMeta): void {
  let left = travel;
  while (left > 0 && unit.progress < 1) {
    const a = meta.landmarks[unit.originLandmark];
    const b = meta.landmarks[unit.targetLandmark];
    const length = Math.max(0.5, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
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

// ─── Execuções ───────────────────────────────────────────────────────────────

const siteLandmark = (mapId: MapId, site: 'A' | 'B') =>
  site === 'A' ? MAP_UNIT_POSITIONS[mapId].siteA : MAP_UNIT_POSITIONS[mapId].siteB;

/** Bomb em que o plano termina, ou null para um default. */
export function getPlanSite(plan: TacticalPlan): 'A' | 'B' | null {
  const { siteA, siteB } = MAP_UNIT_POSITIONS[plan.mapId];
  const ends = plan.routes.map((r) => r[r.length - 1]);
  return ends.includes(siteA) ? 'A' : ends.includes(siteB) ? 'B' : null;
}

/** Divide as unidades entre as rotas do plano, cada uma na entrada mais próxima com vaga. */
function assignPlanRoutes(m: LiveMatchState, plan: TacticalPlan, units: LiveUnit[]): void {
  const capacity = Math.ceil(units.length / plan.routes.length);
  const load = plan.routes.map(() => 0);
  const site = siteLandmark(m.mapId, m.targetSite);
  const routeEndsOnSite = plan.routes.map((r) => r[r.length - 1] === site);
  // O portador do C4 escolhe primeiro, para cair numa rota que chega ao bomb.
  for (const unit of [...units].sort((a, b) => Number(b.hasC4) - Number(a.hasC4))) {
    const free = plan.routes.map((_, i) => i).filter((i) => load[i] < capacity);
    const onSite = unit.hasC4 ? free.filter((i) => routeEndsOnSite[i]) : [];
    const cost = (i: number) => findPath(m.mapId, nodeOf(unit), plan.routes[i][0]).length + load[i] * 0.5;
    const chosen = (onSite.length ? onSite : free).reduce((best, i) => (cost(i) < cost(best) ? i : best));
    load[chosen]++;
    const route = plan.routes[chosen];
    // Quem já está no meio da rota não volta para o começo dela.
    const at = route.indexOf(nodeOf(unit));
    setRoute(unit, m.mapId, at >= 0 ? route.slice(at + 1) : route);
  }
}

function deployUtility(m: LiveMatchState, plan: TacticalPlan): void {
  m.activeSmokes = [...plan.smokes];
  m.smokeTimerSec = SMOKE_SECONDS;
  m.activeMolotov = plan.molly;
  m.molotovTimerSec = MOLOTOV_SECONDS;
}

function rotateDefenders(m: LiveMatchState, plan: TacticalPlan, units: LiveUnit[]): void {
  const rotations = new Map(plan.ctRotations ?? []);
  for (const unit of units) {
    const to = rotations.get(nodeOf(unit));
    if (to) setRoute(unit, m.mapId, [to]);
  }
}

const alive = (m: LiveMatchState, side: Side) => m.units.filter((u) => u.alive && u.side === side);
const opposite = (side: Side): Side => (side === 'TR' ? 'CT' : 'TR');
const isUserUnit = (m: LiveMatchState, u: LiveUnit) => u.side === m.userSide;

/** Mesma lista de planos para os dois lados: a sugestão do round vem daqui. */
function planOf(m: LiveMatchState): TacticalPlan {
  return findPlan(m.mapId, m.roundPlanId) ?? MAP_TACTICAL_PLANS[m.mapId][0];
}

function beginExecute(m: LiveMatchState): void {
  m.roundPhase = 'execute';
  const plan = planOf(m);
  deployUtility(m, plan);
  assignPlanRoutes(m, plan, alive(m, 'TR'));
}

/** Depois do plant, o TR se espalha pelas entradas do bomb. */
function holdSite(m: LiveMatchState, site: 'A' | 'B'): void {
  const center = siteLandmark(m.mapId, site);
  const fromSpawn = (name: string) => findPath(m.mapId, 'TSpawn', name).length;
  // Entradas mais longe do TSpawn que o próprio bomb são o caminho do CT.
  const entries = (laneGraph(m.mapId).get(center) ?? []).filter((name) => fromSpawn(name) <= fromSpawn(center));
  alive(m, 'TR').forEach((u, i) => {
    if (!entries.includes(nodeOf(u))) setRoute(u, m.mapId, [entries[i % entries.length]]);
  });
}

/** Com dois jogadores a menos, o CT guarda as armas em vez de retomar. */
function decideRetake(m: LiveMatchState, site: 'A' | 'B'): void {
  m.retakeAtC4Sec = null;
  const defenders = alive(m, 'CT');
  const save = defenders.length + 2 <= alive(m, 'TR').length;
  for (const u of defenders) setRoute(u, m.mapId, [save ? 'CTSpawn' : siteLandmark(m.mapId, site)]);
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
  if (!plan || match.finished) return match;
  const m = cloneMatch(match);
  m.paused = false;
  m.activePlanId = plan.id;
  m.activeCalloutLabel = plan.name;
  m.tacticalBonus = plan.winProbBonus;
  if (m.lastTimeoutRound !== m.round) {
    m.userMorale = clamp(m.userMorale + plan.moraleBonus, 0, 100);
    m.lastTimeoutRound = m.round;
  }
  // Entre rounds só fica a escolha; a execução entra no próximo.
  if (m.roundPhase === 'ended') return m;
  deployUtility(m, plan);
  const team = alive(m, m.userSide);
  if (m.userSide === 'CT') {
    rotateDefenders(m, plan, team);
    return m;
  }
  m.roundPlanId = plan.id;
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

// ─── Economia e compra ───────────────────────────────────────────────────────

const defaultPistol = (side: Side): WeaponId => (side === 'TR' ? 'Glock-18' : 'USP-S');

function stripGear(u: LiveUnit): void {
  u.weapon = defaultPistol(u.side);
  u.armor = 'none';
  u.hasKit = false;
  u.utilities = [];
}

function buyLoadout(u: LiveUnit, rng: Rng): void {
  const spend = (cost: number) => {
    if (u.money < cost) return false;
    u.money -= cost;
    return true;
  };
  if (WEAPONS[u.weapon].price < 1700) {
    const budget = u.money - 650;
    const rifles: WeaponId[] = u.side === 'TR'
      ? ['AK-47', 'Galil', 'Desert Eagle']
      : [u.id.length % 2 ? 'M4A1-S' : 'M4A4', 'FAMAS', 'MP9', 'Desert Eagle'];
    const wishlist: WeaponId[] = u.role === 'AWP' ? ['AWP', ...rifles] : rifles;
    const weapon = wishlist.find((w) => WEAPONS[w].price <= budget && WEAPONS[w].price > WEAPONS[u.weapon].price);
    if (weapon && spend(WEAPONS[weapon].price)) u.weapon = weapon;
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

function pay(u: LiveUnit, amount: number): void {
  u.money = clamp(u.money + amount, 0, MAX_MONEY);
}

// ─── Rounds ──────────────────────────────────────────────────────────────────

export const getUserScore = (m: LiveMatchState) => (m.userSide === 'TR' ? m.scoreTR : m.scoreCT);
export const getOpponentScore = (m: LiveMatchState) => (m.userSide === 'TR' ? m.scoreCT : m.scoreTR);

function startRound(m: LiveMatchState, rng: Rng): void {
  const positions = MAP_UNIT_POSITIONS[m.mapId];
  m.roundPhase = 'setup';
  m.roundClockSec = ROUND_SECONDS;
  m.executeAtClockSec = 60 + rng() * 25;
  m.c4State = 'carried';
  m.c4Site = undefined;
  m.c4TimerSec = C4_SECONDS;
  m.plantProgressSec = 0;
  m.defuseProgressSec = 0;
  m.ctRotated = false;
  m.retakeAtC4Sec = null;
  m.activeSmokes = [];
  m.activeMolotov = null;
  m.activeTracers = [];
  m.smokeTimerSec = m.molotovTimerSec = m.tracerTimerSec = 0;
  const userPlan = m.userSide === 'TR' ? findPlan(m.mapId, m.activePlanId) : undefined;
  const plan = userPlan ?? pick(rng, MAP_TACTICAL_PLANS[m.mapId]);
  m.roundPlanId = plan.id;
  m.targetSite = getPlanSite(plan) ?? (rng() < 0.5 ? 'A' : 'B');

  const slot: Record<Side, number> = { TR: 0, CT: 0 };
  for (const u of m.units) {
    if (!u.alive) stripGear(u);
    u.alive = true;
    u.hp = 100;
    u.hasC4 = false;
    buyLoadout(u, rng);
    const index = slot[u.side]++;
    placeAt(u, u.side === 'TR' ? 'TSpawn' : 'CTSpawn');
    setRoute(u, m.mapId, [(u.side === 'TR' ? positions.tr : positions.ct)[index]]);
  }
  const attackers = alive(m, 'TR');
  (attackers.find((u) => u.role === 'ANCHOR') ?? attackers[0]).hasC4 = true;
}

function swapSides(m: LiveMatchState): void {
  m.userSide = opposite(m.userSide);
  [m.scoreTR, m.scoreCT] = [m.scoreCT, m.scoreTR];
  for (const u of m.units) {
    u.side = opposite(u.side);
    u.money = 800;
    stripGear(u);
  }
  m.userLossStreak = 0;
  m.opponentLossStreak = 0;
  // O plano era do outro lado do mapa.
  m.activePlanId = null;
  m.activeCalloutLabel = null;
  m.tacticalBonus = 0;
}

function endRound(m: LiveMatchState, winnerSide: Side, reason: RoundEndReason): void {
  const userWon = winnerSide === m.userSide;
  if (winnerSide === 'TR') m.scoreTR++;
  else m.scoreCT++;
  m.roundLog.push({ round: m.round, winner: userWon ? 'USER' : 'OPPONENT', winnerSide, reason });
  m.roundPhase = 'ended';
  m.intermissionSec = INTERMISSION_SECONDS;
  m.activeTracers = [];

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
  if (Math.max(m.scoreTR, m.scoreCT) >= ROUNDS_TO_WIN) {
    m.finished = true;
    m.winner = getUserScore(m) >= ROUNDS_TO_WIN ? 'USER' : 'OPPONENT';
  }
}

// ─── Combate ─────────────────────────────────────────────────────────────────

const formatClock = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function crossesSmoke(m: LiveMatchState, a: Position, b: Position, meta: MapMeta): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  return m.activeSmokes.some((name) => {
    const s = meta.landmarks[name];
    const t = clamp(((s.x - a.x) * dx + (s.z - a.z) * dz) / len2, 0, 1);
    return Math.hypot(a.x + dx * t - s.x, a.z + dz * t - s.z) < 3.2 && Math.abs(a.y - s.y) < 4;
  });
}

function kill(
  m: LiveMatchState, killer: LiveUnit, victim: LiveUnit, headshot: boolean, throughSmoke: boolean, rng: Rng,
): void {
  victim.hp = 0;
  victim.alive = false;
  victim.deaths++;
  victim.route = [];
  killer.kills++;
  pay(killer, WEAPONS[killer.weapon].killReward);
  const helpers = alive(m, killer.side).filter((u) => u !== killer);
  if (helpers.length && rng() < 0.3) pick(rng, helpers).assists++;
  m.killFeed.unshift({
    id: `${m.id}-r${m.round}-${victim.id}`,
    round: m.round,
    clock: formatClock(m.c4State === 'planted' ? m.c4TimerSec : m.roundClockSec),
    killer: killer.nick, killerSide: killer.side, victim: victim.nick, victimSide: victim.side,
    weapon: killer.weapon, headshot, throughSmoke,
    wallbang: WEAPONS[killer.weapon].power > 0.8 && rng() < 0.05,
  });
  m.killFeed.length = Math.min(m.killFeed.length, 30);
  if (victim.hasC4) {
    victim.hasC4 = false;
    m.plantProgressSec = 0;
    const next = alive(m, 'TR')
      .sort((a, b) => findPath(m.mapId, nodeOf(a), nodeOf(victim)).length - findPath(m.mapId, nodeOf(b), nodeOf(victim)).length)[0];
    if (next) {
      next.hasC4 = true;
      if (m.roundPhase === 'execute') sendCarrierToSite(m);
    }
  }
}

/**
 * Correção em logit a favor do CT. As distâncias entre landmarks favorecem um lado em cada mapa;
 * estes valores foram medidos em simulação com times iguais para o TR vencer perto de 50 − ctBias %.
 */
const SIDE_CORRECTION: Record<MapId, number> = {
  de_mirage: 0.23, de_inferno: 0.25, de_dust2: 0.08, de_ancient: 0.31, de_anubis: 0.15, de_nuke: 0.14, de_train: 0.29,
};

/**
 * Vantagem do usuário em logit, por duelo. Os fatores foram medidos em simulação: um plano de +8%
 * entrega perto de 8 pontos percentuais a mais de rounds vencidos.
 */
function userEdge(m: LiveMatchState): number {
  return (m.tacticalBonus / 100) * 1.6 + ((m.userMorale - 70) / 100) * 0.25;
}

function duel(m: LiveMatchState, tr: LiveUnit, ct: LiveUnit, throughSmoke: boolean, rng: Rng): void {
  const logit = (tr.skill - ct.skill) / SKILL_PER_LOGIT
    + (WEAPONS[tr.weapon].power - WEAPONS[ct.weapon].power) * 1.8
    // Quem espera parado acerta primeiro.
    + (tr.progress < 1 ? -0.08 : 0.08) - (ct.progress < 1 ? -0.08 : 0.08)
    - SIDE_CORRECTION[m.mapId]
    + (m.userSide === 'TR' ? 1 : -1) * userEdge(m);
  const [shooter, target] = rng() < 1 / (1 + Math.exp(-logit)) ? [tr, ct] : [ct, tr];
  const spec = WEAPONS[shooter.weapon];
  const headshot = rng() < (shooter.weapon === 'AWP' ? 0.08 : 0.2 + (shooter.skill - 75) * 0.006) * (throughSmoke ? 0.6 : 1);
  const bullets = headshot || !spec.automatic ? 1 : 1 + Math.floor(rng() * 3);
  const armorFactor = target.armor === 'none' ? 1.2 : headshot && target.armor === 'kevlar' ? 1.2 : 1;
  target.hp = Math.round(target.hp - (headshot ? spec.head : spec.body * bullets) * armorFactor * (0.85 + rng() * 0.2));
  m.activeTracers = [
    ...m.activeTracers.slice(-3),
    [m.units.indexOf(shooter), m.units.indexOf(target)],
  ];
  m.tracerTimerSec = TRACER_SECONDS;
  if (target.hp <= 0) kill(m, shooter, target, headshot, throughSmoke, rng);
}

function resolveCombat(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  const positions = new Map(m.units.map((u) => [u, getUnitPosition(u, meta)]));
  for (const tr of alive(m, 'TR')) {
    for (const ct of alive(m, 'CT')) {
      if (!tr.alive || !ct.alive) continue;
      const a = positions.get(tr)!;
      const b = positions.get(ct)!;
      const range = Math.max(WEAPONS[tr.weapon].range, WEAPONS[ct.weapon].range);
      const d = distance(a, b);
      if (d > range) continue;
      const smoke = crossesSmoke(m, a, b, meta);
      const rate = (0.04 + 0.45 * (1 - d / range)) * (smoke ? 0.25 : 1);
      if (rng() < 1 - Math.exp(-rate * dt)) duel(m, tr, ct, smoke, rng);
    }
  }
}

// ─── C4 ──────────────────────────────────────────────────────────────────────

function updateObjective(m: LiveMatchState, dt: number, meta: MapMeta): void {
  if (m.c4State === 'carried') {
    const carrier = m.units.find((u) => u.alive && u.hasC4);
    const site = meta.landmarks[siteLandmark(m.mapId, m.targetSite)];
    const planting = m.roundPhase === 'execute' && carrier && distance(getUnitPosition(carrier, meta), site) < 1;
    m.plantProgressSec = planting ? m.plantProgressSec + dt : 0;
    if (!carrier || m.plantProgressSec < PLANT_SECONDS) return;
    carrier.hasC4 = false;
    pay(carrier, 300);
    m.c4State = 'planted';
    m.c4Site = m.targetSite;
    m.c4TimerSec = C4_SECONDS;
    m.roundPhase = 'postplant';
    m.retakeAtC4Sec = C4_SECONDS - RETAKE_DELAY;
    holdSite(m, m.c4Site);
    return;
  }
  if (m.c4State !== 'planted' || !m.c4Site) return;
  if (m.retakeAtC4Sec !== null && m.c4TimerSec <= m.retakeAtC4Sec) decideRetake(m, m.c4Site);
  const bomb = meta.landmarks[siteLandmark(m.mapId, m.c4Site)];
  const near = (u: LiveUnit, radius: number) => distance(getUnitPosition(u, meta), bomb) < radius;
  const defusers = alive(m, 'CT').filter((u) => near(u, SITE_RADIUS));
  const contested = alive(m, 'TR').some((u) => near(u, DEFUSE_DANGER_RADIUS));
  if (!defusers.length || contested) {
    m.defuseProgressSec = 0;
    return;
  }
  m.defuseProgressSec += dt;
  if (m.defuseProgressSec >= (defusers.some((u) => u.hasKit) ? 5 : 10)) m.c4State = 'defused';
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

function cloneMatch(m: LiveMatchState): LiveMatchState {
  return {
    ...m,
    units: m.units.map((u) => ({ ...u, utilities: [...u.utilities], route: [...u.route] })),
    killFeed: [...m.killFeed],
    activeSmokes: [...m.activeSmokes],
    activeTracers: [...m.activeTracers],
    roundLog: [...m.roundLog],
  };
}

function step(m: LiveMatchState, dt: number, meta: MapMeta, rng: Rng): void {
  if (m.roundPhase === 'ended') {
    m.intermissionSec -= dt;
    if (m.intermissionSec > 0) return;
    m.round++;
    if (m.round === HALFTIME_AFTER_ROUND + 1) swapSides(m);
    startRound(m, rng);
    return;
  }

  m.smokeTimerSec = Math.max(0, m.smokeTimerSec - dt);
  if (m.smokeTimerSec === 0) m.activeSmokes = [];
  m.molotovTimerSec = Math.max(0, m.molotovTimerSec - dt);
  if (m.molotovTimerSec === 0) m.activeMolotov = null;
  m.tracerTimerSec = Math.max(0, m.tracerTimerSec - dt);
  if (m.tracerTimerSec === 0) m.activeTracers = [];

  if (m.c4State === 'planted') m.c4TimerSec = Math.max(0, m.c4TimerSec - dt);
  else m.roundClockSec = Math.max(0, m.roundClockSec - dt);

  if (m.roundPhase === 'setup' && m.roundClockSec <= m.executeAtClockSec) beginExecute(m);
  if (m.roundPhase === 'execute') {
    if (!m.ctRotated && m.roundClockSec <= m.executeAtClockSec - ROTATION_DELAY) {
      m.ctRotated = true;
      rotateDefenders(m, planOf(m), alive(m, 'CT'));
    }
    const site = siteLandmark(m.mapId, m.targetSite);
    for (const u of alive(m, 'TR')) {
      // Um default não termina no bomb: o portador segue sozinho, os outros vão no fim do round.
      const idle = u.progress >= 1 && u.targetLandmark !== site;
      if (idle && (u.hasC4 || m.roundClockSec < LATE_ROUND_SECONDS)) setRoute(u, m.mapId, [site]);
    }
  }

  const travel = ((RUN_SPEED * 100) / (meta.radarTransform.scale * 1024)) * dt;
  for (const u of m.units) if (u.alive) advanceUnit(u, travel, meta);
  resolveCombat(m, dt, meta, rng);
  updateObjective(m, dt, meta);
  const outcome = roundOutcome(m);
  if (outcome) endRound(m, ...outcome);
}

/**
 * Avança a partida em dtSec segundos reais (match.speed é aplicado aqui dentro).
 * Pausada, encerrada ou com metadados de outro mapa, devolve a mesma referência.
 */
export function tickLiveMatch(match: LiveMatchState, dtSec: number, meta: MapMeta): LiveMatchState {
  if (match.paused || match.finished || meta.map !== match.mapId || !Number.isFinite(dtSec) || dtSec <= 0) {
    return match;
  }
  const m = cloneMatch(match);
  const rng = makeRng(m.rngState);
  for (let left = dtSec * m.speed; left > 1e-9 && !m.finished; left -= STEP_SECONDS) {
    step(m, Math.min(STEP_SECONDS, left), meta, rng);
  }
  m.rngState = Math.floor(rng() * 4294967296);
  return m;
}

/** Chance do usuário no round atual, 1..99. Inclui o bônus do plano. */
export function estimateRoundWinProbability(m: LiveMatchState): number {
  const strength = (side: Side) => alive(m, side)
    .reduce((s, u) => s + (u.skill / 85) * WEAPONS[u.weapon].power * (0.5 + u.hp / 200), 0);
  const user = strength(m.userSide);
  const opponent = strength(opposite(m.userSide));
  const bomb = m.c4State === 'planted' ? (m.userSide === 'TR' ? 0.7 : -0.7) : 0;
  const logit = 2.4 * Math.log((user + 0.05) / (opponent + 0.05)) + bomb + userEdge(m) * 2.5;
  return Math.round(clamp(100 / (1 + Math.exp(-logit)), 1, 99));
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

/** Sem mapId, usa o primeiro mapa do veto concluído ou o mapa selecionado (Mirage de início). */
export function createLiveMatch(
  state: CareerState, mapId?: MapId, options: CreateLiveMatchOptions = {},
): LiveMatchState {
  const map = mapId ?? (state.veto.completed ? state.veto.pickedMaps[0] : state.selectedMapId);
  const opponent = getNextOpponent(state);
  const id = `m-${state.week}-${state.history.length}-${opponent.id}-${map}`;
  const seed = options.seed ?? hashSeed(id);
  const rng = makeRng(seed);
  const midRound = (options.startRound ?? 14) === 14;
  const positions = MAP_UNIT_POSITIONS[map];
  const teamBonus = computeTeamRating(state.roster) - state.roster.reduce((s, p) => s + p.overall, 0) / state.roster.length;
  // O mapa entra na força: 10 pontos de winrate a mais valem 1 de skill.
  const mapEdge = computeMapAdvantage(state.userClub, opponent, map).delta / 10;
  const strength = computeClubStrength(opponent);

  const base = (side: Side): Omit<LiveUnit, 'id' | 'nick' | 'role' | 'skill'> => ({
    side, hp: 100, alive: true, weapon: defaultPistol(side), armor: 'none', hasKit: false, hasC4: false,
    money: 800, utilities: [], kills: 0, deaths: 0, assists: 0,
    originLandmark: side === 'TR' ? 'TSpawn' : 'CTSpawn', targetLandmark: side === 'TR' ? 'TSpawn' : 'CTSpawn',
    progress: 1, route: [],
  });
  const units: LiveUnit[] = [
    ...[...state.roster]
      .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
      .map((p) => ({ ...base('TR'), id: p.id, nick: p.nick, role: p.role, skill: clamp(p.overall + teamBonus + mapEdge, 1, 100) })),
    ...OPPONENT_LINEUPS[opponent.id].map((nick, i) => ({
      ...base('CT'), id: `${opponent.id}-${nick}`, nick, role: ROLE_ORDER[i],
      skill: clamp(strength + [1, 3, 0, -1, -2][i], 1, 100),
    })),
  ];

  const plan = MAP_TACTICAL_PLANS[map][0];
  const morale = state.roster.reduce((s, p) => s + p.morale, 0) / state.roster.length;
  const m: LiveMatchState = {
    id, mapId: map, opponent, stageLabel: STAGE_LABEL[state.stage],
    round: midRound ? 14 : 1, scoreTR: midRound ? 7 : 0, scoreCT: midRound ? 6 : 0, userSide: 'TR',
    roundClockSec: ROUND_SECONDS, c4State: 'carried', c4TimerSec: C4_SECONDS,
    paused: false, speed: 1, cameraMode: 'tactical',
    activePlanId: null, activeCalloutLabel: null, tacticalBonus: 0,
    units, killFeed: [], activeSmokes: [], activeMolotov: null, activeTracers: [], finished: false,
    roundPhase: 'setup', executeAtClockSec: 0, roundPlanId: plan.id, targetSite: 'A', ctRotated: false, retakeAtC4Sec: null,
    plantProgressSec: 0, defuseProgressSec: 0, smokeTimerSec: 0, molotovTimerSec: 0, tracerTimerSec: 0,
    intermissionSec: 0, userLossStreak: 0, opponentLossStreak: 0, userMorale: Math.round(morale),
    lastTimeoutRound: null, roundLog: [], rngState: 0,
  };

  if (!midRound) {
    startRound(m, rng);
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
