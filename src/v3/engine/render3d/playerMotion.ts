// Como cada jogador anda, olha e segura a arma na transmissão. Puro: sem three, sem DOM, testado em node.
// A simulação diz em que corredor a unidade está; daqui sai uma posição que só anda por corredor livre,
// com aceleração, counter-strafe e distância de troca, e um ponto de mira na altura da cabeça.
import { PRO_TACTICS, tradeDelay } from '../../data/proTactics.ts';
import type { LiveUnit, MapId, PlayerRole, RoundPhase } from '../../types.ts';
import type { LanePosition, NavPaths, NavPoint, RouteLeg } from './navPaths.ts';
import { bodyOf, pathClear, slideMove, SolidIndex, TIGHT_RADIUS_M } from './solids.ts';
import type { Body, Point3 } from './solids.ts';

/** Velocidades do CS2 em m/s: 250, 225 e 117 unidades. */
export const KNIFE_SPEED = 6.35;
export const RUN_SPEED = 5.72;
export const WALK_SPEED = 2.97;
/** Tirar o dedo da tecla freia; apertar a contrária (counter-strafe) freia bem mais rápido. */
const ACCELERATION = 17;
const BRAKE = 24;
const COUNTER_STRAFE = 58;
/** Altura da cabeça de quem está em pé. A mira mora aqui. */
export const HEAD_HEIGHT_M = 1.58;
/** Quanto a imagem pode ficar atrás da simulação para dar espaço de troca. */
const MAX_TRAIL_M = 13;
/** Abertura lateral de quem divide o corredor. */
const SPREAD_M = 0.85;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lengthOf = (legs: readonly RouteLeg[]) => legs.reduce((s, l) => s + l.length, 0);
export const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// ─── Arma na mão ─────────────────────────────────────────────────────────────

export interface RolloutInput {
  phase: RoundPhase;
  elapsedSec: number;
  /** Metros até o ponto que ele vai segurar. */
  toHold: number;
  /** Metros até o adversário vivo mais perto. */
  toEnemy: number;
  engaged: boolean;
}

/** Saca a arma a esta distância do ponto: 1,5 s antes de abrir o primeiro ângulo. */
export const DRAW_DISTANCE_M = 9;
const DRAW_ENEMY_M = 26;

/** Corre de faca só na saída do spawn, até chegar perto do contato. */
export function wantsKnife({ phase, elapsedSec, toHold, toEnemy, engaged }: RolloutInput): boolean {
  if (phase !== 'setup' || engaged || toEnemy < DRAW_ENEMY_M) return false;
  // No freeze, todo mundo de faca; depois, só enquanto falta chão.
  return elapsedSec < 0.8 || toHold > DRAW_DISTANCE_M;
}

// ─── Peek ────────────────────────────────────────────────────────────────────

/**
 * Deslocamento lateral de quem segura ângulo, de -1 a 1: fica parado, abre o ombro num estalo e volta (jiggle),
 * ou abre um pouco mais e segura (shoulder). Cada jogador tem ritmo próprio.
 */
export function peekOffset(time: number, seed: number): number {
  const period = 3.6 + (seed % 5) * 0.45;
  const cycle = Math.floor(time / period + seed * 0.37);
  const t = (time / period + seed * 0.37 - cycle) * period;
  const kind = (cycle * 7 + seed * 3) % 5;
  const side = (cycle + seed) % 2 ? 1 : -1;
  const pulse = (at: number, width: number) => {
    const k = (t - at) / width;
    return k <= 0 || k >= 1 ? 0 : Math.sin(k * Math.PI) ** 2;
  };
  if (kind < 2) return side * (pulse(0.5, 0.42) + pulse(0.98, 0.42)) * 0.8;
  if (kind === 2) {
    const hold = clamp((t - 0.5) / 0.3, 0, 1) * (1 - clamp((t - 1.7) / 0.28, 0, 1));
    return side * hold * hold * (3 - 2 * hold);
  }
  return 0;
}

// ─── Câmera ──────────────────────────────────────────────────────────────────

/** Mola criticamente amortecida para um ângulo: acelera e freia, sem giro linear e sem passar do alvo. */
export class AngleSpring {
  value = 0;
  velocity = 0;

  snap(value: number): void {
    this.value = value;
    this.velocity = 0;
  }

  /** `time` é quanto ela leva para quase chegar, em segundos. */
  step(target: number, time: number, dt: number): number {
    const omega = 2 / Math.max(1e-3, time);
    const change = -angleDelta(this.value, target);
    const e = Math.exp(-omega * dt);
    const temp = (this.velocity + omega * change) * dt;
    this.velocity = (this.velocity - omega * temp) * e;
    this.value += -change + (change + temp) * e;
    return this.value;
  }
}

// ─── Olhar ───────────────────────────────────────────────────────────────────

/** Fatia do corpo na linha dos olhos: o que ela atravessa, a mira enxerga. */
export const sightBody = (metre: number): Body => ({ radius: 0.12 * metre, step: 1.45 * metre, height: 1.72 * metre });

export const canSee = (a: Point3, b: Point3, solids: SolidIndex, metre: number): boolean => pathClear(a, b, solids, sightBody(metre));

/**
 * Mira de quem anda: o ponto mais longe do caminho que já dá para ver. Perto da esquina ele corre pela
 * quina e varre o corredor seguinte aos poucos (slice the pie), sem nunca apontar para a parede.
 */
export function pathLook(from: Point3, ahead: readonly Point3[], solids: SolidIndex, metre: number): Point3 | null {
  let best: Point3 | null = null;
  for (const p of ahead) {
    const d = Math.hypot(p.x - from.x, p.z - from.z) / metre;
    if (d < 1) continue;
    if (!canSee(from, p, solids, metre)) {
      if (best) break;
      continue;
    }
    best = p;
  }
  return best && { x: best.x, y: best.y + HEAD_HEIGHT_M * metre, z: best.z };
}

// ─── Movimento ───────────────────────────────────────────────────────────────

export interface MotionGoal {
  lane: LanePosition;
  /** Já parou no destino. */
  arrived: boolean;
  /** Nós que faltam depois do corredor atual. */
  route: readonly string[];
  /** Atraso atrás do primeiro homem, em segundos. */
  trailSec: number;
  knife: boolean;
  /** Atirando ou levando tiro: para com counter-strafe. */
  engaged: boolean;
  /** Metros até o inimigo mais perto. */
  toEnemy: number;
  /** Correndo para o bomb: nada de andar em silêncio. */
  rush: boolean;
  /** Segundos entre dois estados da partida. No online eles chegam espaçados, e o passo se espalha entre um e outro. */
  every?: number;
}

export type Segment = readonly [Point3, Point3];

export class ActorMotion {
  /** Onde ele está no grafo. */
  lane: LanePosition | null = null;
  /** Pés, já com a abertura lateral. */
  readonly at: Point3 = { x: 0, y: 0, z: 0 };
  /** Ponto do corredor sob ele. */
  base: NavPoint = { x: 0, y: 0, z: 0, clearance: 0 };
  /** m/s ao longo do caminho. */
  speed = 0;
  /** Metros de caminho até onde a simulação está. */
  lag = 0;
  /** O que ele percorreu no último passo: sempre trechos livres. */
  readonly swept: Segment[] = [];
  private legs: RouteLeg[] = [];
  private offset = { x: 0, z: 0 };
  private peek = 0;
  private readonly seed: number;
  private readonly nav: NavPaths;
  private readonly solids: SolidIndex;
  private readonly metre: number;
  private readonly body: Body;
  private readonly thin: Body;

  constructor(seed: number, nav: NavPaths, solids: SolidIndex, metre: number) {
    this.seed = seed;
    this.nav = nav;
    this.solids = solids;
    this.metre = metre;
    this.body = bodyOf(metre);
    this.thin = bodyOf(metre, TIGHT_RADIUS_M);
  }

  /** Metros que faltam até a posição da simulação. */
  get remaining(): number {
    return lengthOf(this.legs) / this.metre;
  }

  /** Aparece direto no lugar: começo de round, replay ou primeira vez em cena. */
  place(lane: LanePosition): void {
    this.lane = { ...lane };
    this.legs = [];
    this.speed = this.lag = this.peek = 0;
    this.swept.length = 0;
    this.base = this.nav.at(lane.from, lane.to, lane.t);
    this.offset = { x: 0, z: 0 };
    Object.assign(this.at, { x: this.base.x, y: this.base.y, z: this.base.z });
    // Sem espalhar aqui, dois jogadores nasceriam um dentro do outro.
    const spot = slideMove(this.at, this.spot(this.wantedOffset(0)), this.solids, this.body);
    this.offset = { x: spot.x - this.base.x, z: spot.z - this.base.z };
    Object.assign(this.at, spot);
  }

  private wantedOffset(peek: number): { x: number; z: number } {
    const r = SPREAD_M * this.metre * (0.55 + (this.seed % 3) * 0.22);
    const a = this.seed * 2.4;
    const side = this.peekAxis();
    return { x: Math.cos(a) * r + side.x * peek * 0.55 * this.metre, z: Math.sin(a) * r + side.z * peek * 0.55 * this.metre };
  }

  private facing = 0;
  /** Direção do olhar, para o peek abrir de lado. */
  face(yaw: number): void {
    this.facing = yaw;
  }

  private peekAxis(): { x: number; z: number } {
    return { x: Math.cos(this.facing), z: -Math.sin(this.facing) };
  }

  private spot(offset: { x: number; z: number }): Point3 {
    return { x: this.base.x + offset.x, y: this.base.y, z: this.base.z + offset.z };
  }

  /** Avança `distance` (cena) pelos trechos, consumindo-os. */
  private walk(distance: number): void {
    let left = distance;
    while (this.legs.length) {
      const leg = this.legs[0];
      if (leg.length > left) {
        const t = leg.t0 + (leg.t1 - leg.t0) * (left / leg.length);
        this.legs[0] = { ...leg, t0: t, length: leg.length - left };
        this.lane = { from: leg.from, to: leg.to, t };
        return;
      }
      left -= leg.length;
      this.lane = { from: leg.from, to: leg.to, t: leg.t1 };
      this.legs.shift();
    }
  }

  step(goal: MotionGoal, time: number, dt: number): void {
    if (!this.lane) return this.place(goal.lane);
    this.swept.length = 0;
    if (dt <= 0) return;
    const { metre } = this;
    this.legs = this.nav.route(this.lane, goal.lane);
    this.lag = this.remaining;
    const trail = goal.arrived ? 0 : Math.min(MAX_TRAIL_M, goal.trailSec * RUN_SPEED);
    const left = Math.max(0, this.lag - trail);

    const top = goal.knife ? KNIFE_SPEED : RUN_SPEED;
    // Perto do inimigo e sem pressa, anda sem fazer barulho. Muito atrás da simulação, aperta o passo.
    const sneak = !goal.rush && !goal.knife && goal.toEnemy < 17 && left < 5;
    const hurry = left > 6 ? Math.min(2.6, 1 + (left - 6) / 14) : 1;
    let wanted = Math.min((sneak ? WALK_SPEED : top) * hurry, Math.sqrt(2 * BRAKE * left));
    if (goal.every && goal.every > 0.25) wanted = Math.min(wanted, Math.max(0.8, (left / goal.every) * 1.3));
    const stop = goal.engaged && left < 14;
    if (stop) wanted = 0;
    const rate = wanted > this.speed ? ACCELERATION * hurry : stop ? COUNTER_STRAFE : BRAKE;
    this.speed += clamp(wanted - this.speed, -rate * dt, rate * dt);
    // Trechos longos num passo grande (aba lenta) ainda passam por todas as curvas.
    let distance = Math.min(left, this.speed * dt) * metre;
    const hop = 0.35 * metre;
    const hops = Math.max(1, Math.min(40, Math.ceil(distance / hop)));
    distance /= hops;
    const holding = goal.arrived && left < 0.4 && !goal.engaged;
    const peek = holding ? peekOffset(time, this.seed) : 0;
    this.peek += clamp(peek - this.peek, -7 * dt, 7 * dt);
    for (let i = 0; i < hops; i++) {
      this.walk(distance);
      this.shift(dt / hops);
    }
  }

  /** Leva o corpo para o corredor mais a abertura lateral, por um caminho que não toca em parede. */
  private shift(dt: number): void {
    const { solids, body, thin, nav, at } = this;
    const lane = this.lane!;
    const before = this.base;
    this.base = nav.at(lane.from, lane.to, lane.t);
    const open = this.wantedOffset(this.peek);
    const k = 1 - Math.exp(-dt * 5);
    // O peek segue o tempo dele; a abertura, uma curva suave.
    const target = this.spot({ x: this.offset.x + (open.x - this.offset.x) * k, z: this.offset.z + (open.z - this.offset.z) * k });
    const from = { ...at };
    const move = (to: Point3, ...via: Point3[]) => {
      let a: Point3 = from;
      for (const p of [...via, to]) {
        this.swept.push([a, { x: p.x, y: p.y, z: p.z }]);
        a = p;
      }
      at.x = to.x;
      at.y = to.y;
      at.z = to.z;
      this.offset = { x: to.x - this.base.x, z: to.z - this.base.z };
    };
    const centre = { x: this.base.x, y: this.base.y, z: this.base.z };
    if (!pathClear(centre, centre, solids, body)) {
      // Porta estreita: passa pelo meio dela.
      if (pathClear(from, centre, solids, thin)) return move(centre);
      return move(centre, before);
    }
    const spot = slideMove(centre, target, solids, body);
    if (pathClear(from, spot, solids, thin)) return move(spot);
    // Uma quina entrou no meio: contorna pelo corredor.
    if (pathClear(from, centre, solids, thin)) return move(centre);
    move(centre, before);
  }
}

// ─── Time ────────────────────────────────────────────────────────────────────

const ORDER: Record<PlayerRole, number> = { ENTRY: 0, IGL: 1, AWP: 2, ANCHOR: 3, LURKER: 4 };

/**
 * Atraso de cada unidade atrás de quem abre o mesmo corredor. O primeiro da fila vai na frente e o segundo
 * chega 1,9 s depois: perto o bastante para trocar o abate. Devolve segundos, na ordem de `units`.
 */
export function tradeSpacing(units: readonly LiveUnit[]): number[] {
  const goal = (u: LiveUnit) => `${u.side}|${u.route[u.route.length - 1] ?? u.targetLandmark}`;
  const out = units.map(() => 0);
  const groups = new Map<string, number[]>();
  units.forEach((u, i) => {
    if (!u.alive || (u.progress >= 1 && !u.route.length)) return;
    groups.set(goal(u), [...(groups.get(goal(u)) ?? []), i]);
  });
  for (const group of groups.values()) {
    group.sort((a, b) => ORDER[units[a].role] - ORDER[units[b].role] || a - b);
    // Quem sobrou na frente é a entrada, seja qual for a função.
    group.forEach((i, n) => { out[i] = n === 0 ? 0 : clamp(tradeDelay(units[i].role), 1.8, 2.5); });
  }
  return out;
}

const WATCH_SECONDS = 2.6;
/** Ângulo que abre menos que isto é parede na cara, não posição. Em metros. */
const OPEN_ENOUGH_M = 3.5;

/** Ângulos que a unidade confere parada, em ordem. Sempre vizinhos por onde alguém pode chegar. */
export function anglesOf(mapId: MapId, unit: Pick<LiveUnit, 'side' | 'targetLandmark'>, nav: NavPaths, site: 'A' | 'B', planted: boolean): string[] {
  const tactics = PRO_TACTICS[mapId];
  const node = unit.targetLandmark;
  if (unit.side === 'CT' && !planted) {
    const spot = tactics.ct.find((s) => s.node === node);
    if (spot) return spot.watch;
  }
  if (unit.side === 'TR') {
    const list = (planted ? tactics.retake : tactics.clear)[site].filter((n) => n !== node);
    // Só faz sentido limpar canto de quem já está no bomb ou ao lado.
    if (list.length && nav.graphDistance(node, list[0]) < Infinity && (planted || nav.neighbours(node).some((n) => list.includes(n)))) return list;
  }
  // Sem posição marcada: os corredores que levam ao spawn do outro lado.
  const enemy = unit.side === 'CT' ? 'TSpawn' : 'CTSpawn';
  return [...nav.neighbours(node)].sort((a, b) => nav.graphDistance(a, enemy) - nav.graphDistance(b, enemy)).slice(0, 2);
}

/** Ponto de mira de quem segura posição: o fundo visível do corredor que leva ao ângulo da vez. */
export function holdLook(angles: readonly string[], node: string, from: Point3, nav: NavPaths, solids: SolidIndex, metre: number, time: number, seed: number): Point3 | null {
  if (!angles.length) return null;
  const turn = Math.floor(time / WATCH_SECONDS + seed * 0.61);
  for (let i = 0; i < angles.length; i++) {
    const path = nav.path(node, angles[(turn + i) % angles.length]);
    if (path.length < 2) continue;
    const look = pathLook(from, trace(nav, path, metre), solids, metre);
    if (look && Math.hypot(look.x - from.x, look.z - from.z) > OPEN_ENOUGH_M * metre) return look;
  }
  // Canto fechado para todos eles: o corredor mais aberto que sai daqui.
  let best: Point3 | null = null;
  let far = 0;
  for (const next of nav.neighbours(node)) {
    const look = pathLook(from, trace(nav, [node, next], metre), solids, metre);
    const d = look ? Math.hypot(look.x - from.x, look.z - from.z) : 0;
    if (look && d > far && d > OPEN_ENOUGH_M * metre) [best, far] = [look, d];
  }
  return best;
}

const OPEN_REACH_M = [2, 4, 7, 11, 16];

/**
 * Último recurso de quem não vê corredor nenhum de onde está: a direção com mais espaço livre em volta,
 * de preferência para o lado de `toward` (radianos). null só dentro de um armário.
 */
export function openLook(from: Point3, toward: number, solids: SolidIndex, metre: number): Point3 | null {
  let best: Point3 | null = null;
  let score = 0;
  for (let i = 0; i < 20; i++) {
    const yaw = toward + (i / 20) * Math.PI * 2;
    let reach = 0;
    for (const d of OPEN_REACH_M) {
      if (!canSee(from, { x: from.x + Math.sin(yaw) * d * metre, y: from.y, z: from.z + Math.cos(yaw) * d * metre }, solids, metre)) break;
      reach = d;
    }
    const value = reach * (1.25 + 0.75 * Math.cos(yaw - toward));
    if (value <= score) continue;
    score = value;
    best = { x: from.x + Math.sin(yaw) * reach * metre, y: from.y + HEAD_HEIGHT_M * metre, z: from.z + Math.cos(yaw) * reach * metre };
  }
  return best;
}

const LOOK_STEP_M = 1.2;
const LOOK_FAR_M = 26;

/** Pontos ao longo de uma sequência de nós, até o limite do olhar. */
function trace(nav: NavPaths, path: readonly string[], metre: number): Point3[] {
  const out: Point3[] = [];
  let left = LOOK_FAR_M * metre;
  for (let i = 1; i < path.length && left > 0; i++) {
    const length = nav.laneLength(path[i - 1], path[i]);
    for (let d = LOOK_STEP_M * metre; d < Math.min(length, left); d += LOOK_STEP_M * metre) out.push(nav.at(path[i - 1], path[i], d / length));
    left -= length;
    if (left > 0) out.push(nav.node(path[i]));
  }
  return out;
}

/** O caminho à frente de quem anda: o que falta até a simulação e a rota dela depois disso. */
export function pointsAhead(nav: NavPaths, from: LanePosition, goal: Pick<MotionGoal, 'lane' | 'route'>, metre: number): Point3[] {
  const out: Point3[] = [];
  let left = LOOK_FAR_M * metre;
  const end: LanePosition = { from: goal.lane.from, to: goal.lane.to, t: 1 };
  // Só vale ir até o fim do corredor se ele está adiante.
  const legs = nav.route(from, goal.lane.from === goal.lane.to ? goal.lane : end);
  for (const leg of legs) {
    for (let d = LOOK_STEP_M * metre; d < leg.length && d < left; d += LOOK_STEP_M * metre) {
      out.push(nav.at(leg.from, leg.to, leg.t0 + (leg.t1 - leg.t0) * (d / leg.length)));
    }
    left -= leg.length;
    if (left <= 0) return out;
  }
  if (goal.route.length) out.push(nav.node(goal.lane.to), ...trace(nav, [goal.lane.to, ...goal.route], metre).filter((_, i) => i * LOOK_STEP_M * metre < left));
  return out;
}

/** Mira de tiro: a cabeça do alvo se dá para vê-la; senão o ponto visível mais perto dele, para a bala não sair contra a parede da cara. */
export function engageLook(shooter: ActorMotion, target: ActorMotion, nav: NavPaths, solids: SolidIndex, metre: number): Point3 {
  const head = { x: target.at.x, y: target.at.y + HEAD_HEIGHT_M * metre, z: target.at.z };
  if (canSee(shooter.at, target.at, solids, metre) || !shooter.lane || !target.lane) return head;
  return pathLook(shooter.at, pointsAhead(nav, shooter.lane, { lane: { ...target.lane }, route: [] }, metre), solids, metre) ?? head;
}

// ─── Os dez em cena ──────────────────────────────────────────────────────────

export interface SquadActor {
  motion: ActorMotion;
  /** Posição da simulação no grafo. */
  goal: LanePosition | null;
  /** Direção do olhar, radianos. 0 = +Z. */
  yaw: AngleSpring;
  pitch: AngleSpring;
  look: Point3 | null;
  /** Está com a faca na mão. Depois de sacar, não volta para ela no round. */
  knife: boolean;
  aim: { index: number; until: number } | null;
}

export interface SquadStep {
  dt: number;
  /** Segundos corridos da cena: ritmo de peek e de troca de ângulo. */
  time: number;
  /** Relógio em que `aim.until` é medido. */
  clock: number;
  /** Posições gravadas, no replay. */
  frame?: readonly (readonly number[])[] | null;
  /** Segundos entre dois estados da partida. */
  every?: number;
  /** No replay a mira chega antes do tiro: índice do alvo de cada um, ou -1. */
  prefire?: (index: number) => number;
}

const LOOK_EVERY = 4;

/** Junta tudo para uma partida. A cena e os testes usam este mesmo código. */
export class SquadMotion {
  readonly actors: SquadActor[];
  private readonly nav: NavPaths;
  private readonly solids: SolidIndex;
  private readonly metre: number;
  private tick = 0;

  constructor(count: number, nav: NavPaths, solids: SolidIndex | null | undefined, metre: number) {
    this.nav = nav;
    this.solids = solids ?? new SolidIndex([]);
    this.metre = metre;
    this.actors = Array.from({ length: count }, (_, i) => ({
      motion: new ActorMotion(i, nav, this.solids, metre), goal: null, yaw: new AngleSpring(), pitch: new AngleSpring(), look: null, knife: false, aim: null,
    }));
  }

  /** Round novo, troca de clipe: todos aparecem direto no lugar. */
  reset(): void {
    for (const a of this.actors) {
      a.motion.lane = null;
      a.goal = a.look = a.aim = null;
      a.knife = false;
    }
  }

  engage(shooter: number, target: number, until: number): void {
    const [a, b] = [this.actors[shooter], this.actors[target]];
    if (!a || !b) return;
    a.aim = { index: target, until };
    // Quem leva o tiro vira para quem atirou.
    b.aim ??= { index: shooter, until };
    a.knife = b.knife = false;
  }

  /** Metros em linha reta até o adversário vivo mais perto. */
  private nearest(units: readonly LiveUnit[], i: number): number {
    const p = this.actors[i].motion.at;
    let best = Infinity;
    units.forEach((u, j) => {
      const a = this.actors[j];
      if (!a?.motion.lane || !u.alive || u.side === units[i].side) return;
      const q = a.motion.at;
      best = Math.min(best, Math.hypot(q.x - p.x, (q.y - p.y) * 2, q.z - p.z));
    });
    return best / this.metre;
  }

  /** Sem corredor à vista: mantém a mira se ela ainda enxerga longe; senão, o lado mais aberto rumo ao ângulo. */
  private fallback(a: SquadActor, angle: string | undefined): Point3 | null {
    const { at } = a.motion;
    const { nav, solids, metre } = this;
    if (a.look && Math.hypot(a.look.x - at.x, a.look.z - at.z) > OPEN_ENOUGH_M * metre && canSee(at, { ...a.look, y: at.y }, solids, metre)) return a.look;
    const p = angle ? nav.node(angle) : null;
    return openLook(at, p ? Math.atan2(p.x - at.x, p.z - at.z) : a.yaw.value, solids, metre) ?? a.look;
  }

  update(m: { mapId: MapId; units: readonly LiveUnit[]; roundPhase: RoundPhase; roundElapsedSec: number; targetSite: 'A' | 'B'; c4State: string; c4Site?: 'A' | 'B' }, step: SquadStep): void {
    const { nav, solids, metre, actors } = this;
    const { dt, time, clock, frame } = step;
    const trail = frame ? null : tradeSpacing(m.units);
    this.tick++;
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      if (a.aim && a.aim.until <= clock) a.aim = null;
      if (!unit.alive && a.motion.lane) {
        a.motion.speed = 0;
        a.motion.swept.length = 0;
        return;
      }
      const raw = frame?.[i];
      const before = a.goal;
      a.goal = raw ? nav.locate(raw[0], raw[1], raw[2], a.goal) : { from: unit.originLandmark, to: unit.targetLandmark, t: unit.progress };
      const first = !a.motion.lane;
      const goal = a.goal;
      const arrived = raw ? before !== null && before.from === goal.from && before.to === goal.to && Math.abs(before.t - goal.t) < 1e-3 : unit.progress >= 1 && !unit.route.length;
      if (first) {
        a.motion.place(goal);
        a.knife = !frame && m.roundPhase === 'setup' && m.roundElapsedSec < 1;
      }
      const toEnemy = this.nearest(m.units, i);
      const route = raw ? [] : unit.route;
      if (a.knife) {
        const ahead = (1 - goal.t) * (goal.from === goal.to ? 0 : nav.laneLength(goal.from, goal.to))
          + route.reduce((s, name, k) => s + nav.laneLength(k ? route[k - 1] : goal.to, name), 0);
        a.knife = wantsKnife({ phase: m.roundPhase, elapsedSec: m.roundElapsedSec, toHold: a.motion.remaining + ahead / metre, toEnemy, engaged: a.aim !== null });
      }
      const motionGoal: MotionGoal = {
        lane: goal, arrived, route, trailSec: trail?.[i] ?? 0, knife: a.knife, engaged: a.aim !== null, toEnemy, every: step.every,
        rush: Boolean(frame) || (m.roundPhase === 'execute' && unit.role !== 'LURKER') || m.roundPhase === 'postplant',
      };
      a.motion.step(motionGoal, time, dt);

      // ── Olhar ──
      const { at } = a.motion;
      const target = step.prefire && step.prefire(i) >= 0 ? step.prefire(i) : a.aim?.index ?? -1;
      if (target >= 0 && actors[target]?.motion.lane) {
        a.look = engageLook(a.motion, actors[target].motion, nav, solids, metre);
      } else if (first || !a.look || (this.tick + i) % LOOK_EVERY === 0) {
        const moving = !arrived || a.motion.remaining > 0.8;
        const ahead = moving ? pathLook(at, pointsAhead(nav, a.motion.lane!, motionGoal, metre), solids, metre) : null;
        const planted = m.c4State === 'planted';
        // Chegando: a mira já vai para o ângulo antes de o pé parar.
        const close = !ahead || Math.hypot(ahead.x - at.x, ahead.z - at.z) < 2.2 * metre;
        const node = goal.t > 0.5 ? goal.to : goal.from;
        const angles = close ? anglesOf(m.mapId, { side: unit.side, targetLandmark: node }, nav, m.c4Site ?? m.targetSite, planted) : [];
        const hold = close ? holdLook(angles, node, at, nav, solids, metre, time, i) : null;
        a.look = (close ? hold : ahead) ?? this.fallback(a, angles[0]);
      }
      if (!a.look) return;
      const flat = Math.hypot(a.look.x - at.x, a.look.z - at.z);
      if (flat < 0.35 * metre) return;
      const yaw = Math.atan2(a.look.x - at.x, a.look.z - at.z);
      const pitch = clamp(Math.atan2(a.look.y - (at.y + EYE_M * metre), flat), -0.55, 0.55);
      if (first) {
        a.yaw.snap(yaw);
        a.pitch.snap(pitch);
      } else if (dt > 0) {
        const slow = target >= 0 ? 0.13 : arrived ? 0.42 : 0.3;
        a.yaw.step(yaw, slow, dt);
        a.pitch.step(pitch, slow * 1.15, dt);
      }
      a.motion.face(a.yaw.value);
    });
  }
}

/** Altura do olho em pé. */
export const EYE_M = 1.63;
