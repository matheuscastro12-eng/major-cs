// Como cada jogador anda, olha e segura a arma na transmissão. Puro: sem three, sem DOM, testado em node.
// A simulação diz em que corredor a unidade está; daqui sai uma posição que só anda por corredor livre,
// com aceleração, counter-strafe e distância de troca, e um ponto de mira na altura da cabeça.
import { PRO_TACTICS, tradeDelay } from '../../data/proTactics.ts';
import { AimHand, aimLead } from './aimHand.ts';
import { GoalTrack } from './goalTrack.ts';
import type { AimMode } from './aimHand.ts';
import { angleDelta, AngleSpring } from './angles.ts';
import type { LiveContact, LiveUnit, MapId, PlayerRole, RoundPhase } from '../../types.ts';
import type { LanePosition, NavPaths, NavPoint, RouteLeg } from './navPaths.ts';
import { bodyOf, floorUnder, groundYAt, pathClear, resolvePlayerCollision, slideMove, solidAt, SolidIndex, TIGHT_RADIUS_M } from './solids.ts';
import type { Body, Point3 } from './solids.ts';

/** Velocidades do CS2 em m/s: 250, 225 e 117 unidades. */
export const KNIFE_SPEED = 6.35;
export const RUN_SPEED = 5.72;
export const WALK_SPEED = 2.97;
/**
 * Arrancada côncava das demos (NAVI x FURIA 2026): v += (topo - v)(1 - e^(-5 dt)), metade do topo em 0,14 s.
 * Tirar o dedo da tecla freia; apertar a contrária (counter-strafe) freia mais rápido: de 75% a 34% do topo em 0,06 s.
 */
const LAUNCH = 5;
/** Empurrão de quem ficou para trás da simulação, em m/s². */
const ACCELERATION = 17;
/** A cauda da curva não fica pendurada: a menos disto do topo, chega nele. */
const LAUNCH_SNAP = 0.15;
const BRAKE = 24;
const COUNTER_STRAFE = 39;
/** Teto do passo de lado no tiro, em m/s: 0,34 do topo (83,5% dos tiros de rifle nas demos saem abaixo disto). */
const SHOT_SIDE_SPEED = 1.94;
/** Chance de agachar no spray pela ordem do tiro: 1º, 2º, do 3º em diante (demos: 15%, 19%, 34%). */
const SPRAY_CROUCH = [0, 0.12, 0.35] as const;
/** Parte do tempo de espera parado agachado. */
const IDLE_CROUCH = 0.18;
/** Ritmo de shift (andar em silêncio) até esta distância do inimigo, em metros. */
const SNEAK_M = { T: 30, CT: 25 } as const;

/** Sorteio visual estável em [0, 1): mesma seed, mesmo resultado. */
export function motionHash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const laneKey = (name: string) => [...name].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0), 7);
/** Altura da cabeça de quem está em pé. A mira mora aqui. */
export const HEAD_HEIGHT_M = 1.58;
/** Quanto a imagem pode ficar atrás da simulação para dar espaço de troca. */
const MAX_TRAIL_M = 13;
/** Lugar de cada um dos cinco na formação, em metros: ninguém a menos de 1,2 m do outro, nem no spawn nem no bomb. */
const FORMATION_M = [[0, 0], [1.2, 0.5], [-1.15, 0.65], [0.7, -1.15], [-0.75, -1.1]] as const satisfies readonly (readonly [number, number])[];
/** Fora do spawn a formação fecha: corredor é estreito e beirada não segura ninguém. */
const CLOSE_FORMATION = 0.62;
/** Dois corpos nunca ficam mais perto que isto por muito tempo, em metros. */
const ELBOW_M = 0.95;
/** Folga além do cotovelo em que o empurrão não some, em metros. */
const ELBOW_SLACK_M = 0.4;
/** Atrasado, aperta o passo até aqui: mais que isso parece câmera acelerada. Só quem ficou a mais de 15 m passa disso. */
const HURRY = 1.5;
/** Folga por cima da velocidade do corredor para abrir de lado, em m/s. O que passar disso é salto, não passo. */
const SIDE_SPEED = 3.6;
/** Trocar de sentido começa por um passo curto, em m/s: a parede alterna entre duas saídas e o corpo pulava de uma para a outra. */
const TURN_STEP = 0.5;
/** Passo lateral cheio de um peek, em metros. */
const PEEK_M = 0.75;
/** Quanto o olho e a cabeça descem agachado. */
export const CROUCH_DROP_M = 0.42;
/** Trocação: planta o pé e atira, depois troca de lado, e de novo. Segundos. */
const PLANT_SECONDS = 0.62;
const DANCE_SECONDS = 1.1;
/** A partir daqui já se anda abrindo ângulo, não em linha reta. */
const WARY_M = 21;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lengthOf = (legs: readonly RouteLeg[]) => legs.reduce((s, l) => s + l.length, 0);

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


// ─── Olhar ───────────────────────────────────────────────────────────────────

/** Fatia do corpo na linha dos olhos: o que ela atravessa, a mira enxerga. */
export const sightBody = (metre: number): Body => ({ radius: 0.12 * metre, step: 1.45 * metre, height: 1.72 * metre });

/** Alcance em que um inimigo à vista puxa a mira antes do primeiro tiro, e o meio ângulo do que ele enxerga. */
const SPOT_M = 34;
const SPOT_ANGLE = 1.05;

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
  /** Plantando ou defusando: agachado e quieto. */
  hands?: boolean;
  /** Encontro marcado: sai da formação e fica na linha em que um vê o outro. */
  tight?: boolean;
  /** Segundos entre dois estados da partida. No online eles chegam espaçados, e o passo se espalha entre um e outro. */
  every?: number;
  /** Fora da tela: só aí ele pode correr além da faca para alcançar a simulação. */
  unseen?: boolean;
  /** Lado: o TR anda em shift de mais longe. */
  side?: 'T' | 'CT';
}

/** Fora da tela, quem fica tanto atrás da simulação por tanto tempo reaparece no lugar. */
const CATCH_UP_M = 20;
const CATCH_UP_SECONDS = 2;
/** Quem dá meia-volta planta o pé este tanto antes de sair para o outro lado. */
const TURN_SECONDS = 0.1;
/** No encontro marcado, à vista, o passo apertado tem teto. */
const TIGHT_HURRY = 1.2;
/** Zona morta da abertura lateral para quem está parado, em metros. */
const STILL_M = 0.015;
/** Parado, o pé só se mexe para ganhar ao menos isto rumo à abertura. */
const PROGRESS_M = 0.002;
/** Segurando o lugar com o corredor andando, o pé não fica mais longe que isto do meio. */
const HOLD_M = 2;
/** Quanto o pé carregado pelo corredor se aproxima do meio quando a parede tapa o passo, em fração do afastamento. */
const CARRY_PULL = [0, 0.05, 0.1, 0.2, 0.35];
/** Frações da abertura tentadas pelo `settle`, da inteira para o meio. */
const SETTLE_K = [1, 0.7, 0.4, 0.15];
/** Só com a borda da bota apoiada nas de cima: as do meio podem cair em cheio num degrau. */
const SETTLE_FINE_K = [0.85, 0.55, 0.28, 0.07];

export type Segment = readonly [Point3, Point3];

/** O que o corpo e a câmera precisam saber do pé, além da posição. */
export interface ActorState {
  /** Agachado: no spray de perto e médio alcance, ou segurando ângulo parado. */
  crouching: boolean;
  /** 0 em pé, 1 agachado, já suavizado. */
  crouch: number;
  /** Passo de lado em relação ao olhar: -1 todo para a esquerda, 1 todo para a direita. */
  strafeRate: number;
}

export class ActorMotion implements ActorState {
  /** Onde ele está no grafo. */
  lane: LanePosition | null = null;
  /** Pés, já com a abertura lateral, no chão da malha. */
  readonly at: Point3 = { x: 0, y: 0, z: 0 };
  crouching = false;
  crouch = 0;
  strafeRate = 0;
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
  /** Pés na altura do corredor gravado: é nela que as paredes são testadas. */
  private foot: Point3 = { x: 0, y: 0, z: 0 };
  private peek = 0;
  private peekSpeed = 0;
  /** Rajada atual: número dela e tiros já dados. O agachar do spray é sorteado por rajada. */
  burst = 0;
  shots = 0;
  /** Lado em que ele está plantado na trocação. */
  private stance = 0;
  /** Segundos desde que plantou o pé para atirar. */
  private combat = 0;
  private dance = 0;
  private readonly seed: number;
  private readonly nav: NavPaths;
  private readonly solids: SolidIndex;
  private readonly metre: number;
  private readonly body: Body;
  private readonly thin: Body;

  constructor(seed: number, nav: NavPaths, solids: SolidIndex, metre: number) {
    this.seed = seed;
    this.slot = FORMATION_M[seed % 5];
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

  /** Lugar na formação, em metros. */
  private slot: readonly [number, number];
  /** Empurrão de quem está encostado nele, em metros. */
  private readonly nudge = { x: 0, z: 0 };

  /** Abre espaço para os vizinhos: cresce enquanto houver aperto e some devagar. */
  makeRoom(others: readonly Point3[], dt: number): void {
    const { nudge, metre } = this;
    let near = false;
    for (const o of others) {
      if (Math.abs(o.y - this.at.y) > metre) continue;
      const [dx, dz] = [(this.at.x - o.x) / metre, (this.at.z - o.z) / metre];
      const d = Math.hypot(dx, dz);
      near ||= d < ELBOW_M + ELBOW_SLACK_M;
      if (d >= ELBOW_M) continue;
      // Um em cima do outro: cada um sai para o lado da sua formação.
      const [ux, uz] = d > 0.02 ? [dx / d, dz / d] : [Math.cos(this.seed * 2.4), Math.sin(this.seed * 2.4)];
      nudge.x += ux * (ELBOW_M - d) * 5 * dt;
      nudge.z += uz * (ELBOW_M - d) * 5 * dt;
    }
    // Com o vizinho logo ali, o empurrão fica: sumir e voltar a cada passo fazia os dois vibrarem no lugar.
    if (!near) {
      const fade = Math.exp(-0.6 * dt);
      nudge.x *= fade;
      nudge.z *= fade;
    }
    const size = Math.hypot(nudge.x, nudge.z);
    if (size > 1.3) {
      nudge.x *= 1.3 / size;
      nudge.z *= 1.3 / size;
    }
  }

  /** Aparece direto no lugar: começo de round, replay ou primeira vez em cena. `taken` são os que já estão lá. */
  place(lane: LanePosition, taken: readonly Point3[] = []): void {
    const room = () => Math.min(9, ...taken.filter((o) => Math.abs(o.y - this.at.y) < this.metre).map((o) => Math.hypot(o.x - this.at.x, o.z - this.at.z) / this.metre));
    let best: { slot: readonly [number, number]; room: number } | null = null;
    // Parede de um lado do spawn empurra dois para o mesmo ponto: tenta os outros lugares e giros da formação.
    for (let i = 0; i < 20; i++) {
      const [x, z] = FORMATION_M[(this.seed + i) % 5];
      const slot = i < 5 ? [x, z] as const : i < 10 ? [-z, x] as const : i < 15 ? [z * 1.4, -x * 1.4] as const : [x * 1.8, z * 1.8] as const;
      this.slot = slot;
      this.appear(lane);
      const free = room();
      if (!best || free > best.room) best = { slot, room: free };
      if (free >= ELBOW_M) return;
    }
    this.slot = best!.slot;
    this.appear(lane);
  }

  private appear(lane: LanePosition): void {
    this.lane = { ...lane };
    this.legs = [];
    this.speed = this.lag = this.peek = this.peekSpeed = this.stance = this.combat = this.dance = this.crouch = this.strafeRate = this.travelled = this.behindFor = this.turning = 0;
    this.nudge.x = this.nudge.z = 0;
    this.going = { x: 0, z: 0 };
    this.crouching = false;
    this.swept.length = 0;
    this.base = this.nav.at(lane.from, lane.to, lane.t);
    this.offset = { x: 0, z: 0 };
    this.foot = { x: this.base.x, y: this.base.y, z: this.base.z };
    // Sem espalhar aqui, dois jogadores nasceriam um dentro do outro.
    this.land(this.settle(this.wantedOffset(0)));
  }

  /** Quem vai atirar planta o pé onde está: o tiro nunca sai no meio do passo. */
  plant(): void {
    this.burst++;
    this.shots = 0;
    this.combat = 0;
    this.stance = this.peek;
  }

  /** Piso estável sob este ponto do plano do corredor, ou null se não há nenhum. */
  private floorAt(p: Point3): number | null {
    const step = this.body.step;
    let y = floorUnder(p, this.solids, step, step);
    if (y === null) return null;
    // Na escada a primeira busca pode parar na quina do degrau: desce até o piso que fica bem embaixo do pé.
    for (let i = 0; i < 4; i++) {
      const next = groundYAt({ x: p.x, y, z: p.z }, this.solids, step, step);
      if (Math.abs(next - y) < 1e-6) break;
      y = next;
    }
    return y;
  }

  /** Altura do pé, ou null se ali é beirada, buraco ou parede. */
  private standing(p: Point3): number | null {
    // Sem a malha, a altura gravada do corredor é o chão mais fiel: o topo das caixas arredonda para cima e faria flutuar.
    if (!this.solids.floor) return p.y;
    const y = this.floorAt(p);
    return y === null || solidAt({ x: p.x, y, z: p.z }, this.solids, this.thin) ? null : y;
  }

  /** No meio do corredor. Descendo de um ressalto, o corpo ainda encosta nele: afasta um pouco até caber no piso de baixo. */
  private middle(centre: Point3): Point3 & { ground: number } {
    const { solids, thin } = this;
    const ground = this.standing(centre);
    if (ground !== null) return { ...centre, ground };
    const low = this.floorAt(centre);
    // Nada embaixo: está no ar, no meio de uma queda ou de uma escada de mão.
    if (low === null) return { ...centre, ground: centre.y };
    const pushed = { ...resolvePlayerCollision({ ...centre, y: low }, solids, thin.radius, thin.step, thin.height), y: centre.y };
    const around = [0.2, 0.4, 0.6].flatMap((r) => Array.from({ length: 8 }, (_, i) => ({
      x: centre.x + Math.cos((i * Math.PI) / 4) * r * this.metre, y: centre.y, z: centre.z + Math.sin((i * Math.PI) / 4) * r * this.metre,
    })));
    for (const p of [pushed, ...around]) {
      if (!pathClear(centre, p, solids, thin)) continue;
      const y = this.standing(p);
      if (y !== null) return { ...p, ground: y };
    }
    // Bota ainda no ressalto de cima: fica na altura do corredor até passar por ele.
    return { ...centre, ground: solidAt(centre, solids, thin) ? low : centre.y };
  }

  /** Aplica a abertura lateral até onde há chão: na beirada, fecha de volta para o meio do corredor. */
  private settle(offset: { x: number; z: number }): Point3 & { ground: number } {
    const centre = { x: this.base.x, y: this.base.y, z: this.base.z };
    if (pathClear(centre, centre, this.solids, this.body)) {
      const { floor } = this.solids;
      const { step } = this.body;
      let edge: (Point3 & { ground: number }) | null = null;
      // Histerese: parado, tenta antes a fração que serviu no quadro anterior, senão o ponto alterna entre duas.
      const order = this.held && this.lastK < 1 ? [this.lastK, ...SETTLE_K.filter((k) => k !== this.lastK)] : SETTLE_K;
      for (const k of [...order, ...SETTLE_FINE_K]) {
        const to = this.spot({ x: offset.x * k, z: offset.z * k });
        // Consulta barata antes da varredura: sem piso no ponto exato, tenta mais para dentro.
        if (floor && k > 0.15 && floor.heightAt(to.x, to.z, to.y - step, to.y + step) === null) continue;
        const p = slideMove(centre, to, this.solids, this.body);
        // Deslizou para trás de uma quina: dali o corredor não se vê, e o passo seguinte cortaria a parede.
        if (!pathClear(centre, p, this.solids, this.thin)) continue;
        const ground = this.standing(p);
        if (ground === null) continue;
        // Com o centro do pé no piso, fica. Só a borda da bota apoiada: vale se não houver nada melhor.
        if (!floor || floor.heightAt(p.x, p.z, ground - 0.05, ground + 0.05) !== null) {
          this.lastK = k;
          return { ...p, ground };
        }
        edge ??= { ...p, ground };
      }
      if (edge) return edge;
    }
    return this.middle(centre);
  }

  /** Fração da abertura que coube no último `settle`, e se o corredor está parado neste passo. */
  private lastK = 1;
  private held = false;

  private land({ ground, ...foot }: Point3 & { ground: number }): void {
    this.foot = foot;
    this.offset = { x: foot.x - this.base.x, z: foot.z - this.base.z };
    this.at.x = foot.x;
    this.at.y = ground;
    this.at.z = foot.z;
  }

  private wantedOffset(peek: number): { x: number; z: number } {
    const open = 1 - (1 - CLOSE_FORMATION) * clamp((this.travelled - 6) / 8, 0, 1);
    const loose = 1 - this.tight;
    // No duelo marcado a formação some, o cotovelo não: sem ele o time inteiro cabe num ponto só.
    const x = this.slot[0] * open * loose + this.nudge.x;
    const z = this.slot[1] * open * loose + this.nudge.z;
    const side = this.peekAxis();
    const reach = peek * PEEK_M * (1 - 0.55 * this.tight);
    return { x: (x + side.x * reach) * this.metre, z: (z + side.z * reach) * this.metre };
  }

  /** Metros andados desde que apareceu em cena. */
  private travelled = 0;
  /** Pé plantado antes de voltar, em segundos que faltam. */
  private turning = 0;
  /** Segundos fora da tela e longe demais da simulação. */
  private behindFor = 0;
  /** Na tela neste passo: aí o pé tem teto de velocidade. */
  private seen = true;
  /** 0 na formação, 1 no meio do corredor para o duelo. */
  private tight = 0;
  private facing = 0;
  /** Direção do olhar, para o peek abrir de lado. */
  face(yaw: number): void {
    this.facing = yaw;
  }

  /** Direita de quem olha. */
  private peekAxis(): { x: number; z: number } {
    return { x: -Math.cos(this.facing), z: Math.sin(this.facing) };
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
    this.tight += (Number(goal.tight ?? false) - this.tight) * (1 - Math.exp(-9 * dt));
    const { metre } = this;
    this.legs = this.nav.route(this.lane, goal.lane);
    this.lag = this.remaining;
    // A simulação virou o alvo para trás: ninguém dá meia-volta correndo, o pé para antes de voltar.
    if (this.speed > 0 && this.legs.length && this.heading(this.legs[0]) < 0) {
      this.speed = 0;
      this.turning = TURN_SECONDS;
    }
    this.turning = Math.max(0, this.turning - dt);
    const trail = goal.arrived ? 0 : Math.min(MAX_TRAIL_M, goal.trailSec * RUN_SPEED);
    const left = Math.max(0, this.lag - trail);

    const top = goal.knife ? KNIFE_SPEED : RUN_SPEED;
    // Perto do inimigo e sem pressa, anda sem fazer barulho. Muito atrás da simulação, aperta o passo.
    // Colado no inimigo sempre em shift; mais longe, metade dos trechos; a simulação anda sempre a 225 u/s, então só com pouco atraso.
    const sneak = !goal.rush && !goal.knife && goal.toEnemy < SNEAK_M[goal.side ?? 'CT'] && left < 5
      && (goal.toEnemy < 17 || left < 2.5 && motionHash(this.seed, laneKey(goal.lane.from + goal.lane.to)) < 0.5);
    this.seen = !goal.unseen;
    let hurry = goal.tight ? 1.25 + clamp((left - 5) / 10, 0, 1) : left > 6 ? Math.min(HURRY, 1 + (left - 6) / 14) + clamp((left - 15) / 14, 0, 1.1) : 1;
    if (goal.tight && !goal.unseen) hurry = Math.min(hurry, TIGHT_HURRY);
    // Fica muito para trás fora da tela: reaparece no lugar em vez de cruzar o mapa correndo.
    this.behindFor = goal.unseen && left > CATCH_UP_M ? this.behindFor + dt : 0;
    if (this.behindFor > CATCH_UP_SECONDS) {
      this.place(goal.lane);
      return;
    }
    // A curva de freio tem folga para o limite de BRAKE conseguir segui-la quadro a quadro.
    let wanted = Math.min((sneak ? WALK_SPEED : top) * hurry, Math.sqrt(2 * 0.8 * BRAKE * left));
    // À vista ninguém patina: o máximo é o da faca.
    if (!goal.unseen) wanted = Math.min(wanted, KNIFE_SPEED);
    if (goal.every && goal.every > 0.25) wanted = Math.min(wanted, Math.max(0.8, (left / goal.every) * 1.3));
    const stop = goal.engaged && left < 14;
    if (stop || this.turning > 0) wanted = 0;
    // Arrancada forte no começo e suave perto do topo. Frear tem força constante.
    if (wanted > this.speed) {
      // Atrasado atrás da simulação, a cauda da curva não pode segurar o corpo: vale o empurrão que for maior.
      const behind = hurry > 1 ? ACCELERATION * (0.6 + 0.9 * Math.sin(Math.PI * clamp(this.speed / Math.max(1, wanted), 0, 1))) * hurry * dt : 0;
      const gain = Math.max((wanted - this.speed) * (1 - Math.exp(-LAUNCH * hurry * dt)), behind);
      this.speed = wanted - this.speed < LAUNCH_SNAP ? wanted : Math.min(wanted, this.speed + gain);
    }
    else {
      const rate = stop ? COUNTER_STRAFE : BRAKE;
      this.speed += clamp(wanted - this.speed, -rate * dt, rate * dt);
    }
    // Entrou na tela correndo para alcançar a simulação (corte de câmera): já aparece na velocidade da faca.
    if (!goal.unseen) this.speed = Math.min(this.speed, KNIFE_SPEED);
    // Trechos longos num passo grande (aba lenta) ainda passam por todas as curvas.
    // O passo que não cabe anda o que falta, e a velocidade passa a ser essa: nada de corte seco no quadro seguinte.
    if (this.speed * dt > left) this.speed = left / dt;
    let distance = this.speed * dt * metre;
    const hop = 0.35 * metre;
    const hops = Math.max(1, Math.min(40, Math.ceil(distance / hop)));
    this.travelled += distance / metre;
    distance /= hops;
    const before = { x: this.at.x, z: this.at.z };
    const baseBefore = { x: this.base.x, z: this.base.z };
    const slide = this.sidestep(goal, stop, left, time, dt) / hops;
    for (let i = 0; i < hops; i++) {
      this.walk(distance);
      this.shift(dt / hops, slide);
    }
    const moved = Math.hypot(this.base.x - baseBefore.x, this.base.z - baseBefore.z);
    if (moved > 1e-6) this.going = { x: (this.base.x - baseBefore.x) / moved, z: (this.base.z - baseBefore.z) / moved };
    const side = this.peekAxis();
    const across = ((this.at.x - before.x) * side.x + (this.at.z - before.z) * side.z) / metre / dt;
    this.strafeRate += (clamp(across / RUN_SPEED, -1, 1) - this.strafeRate) * (1 - Math.exp(-14 * dt));
    this.crouching = this.wantsCrouch(goal, stop, left, time);
    this.crouch += (Number(this.crouching) - this.crouch) * (1 - Math.exp(-11 * dt));
  }

  /** Pé antes do último passo, para perceber o vaivém. */
  private last = { x: 0, z: 0 };

  /** Direção do último passo pelo corredor, para perceber a meia-volta. */
  private going = { x: 0, z: 0 };

  /** Cosseno entre o trecho que começa agora e o sentido em que ele vinha andando (0 sem sentido anterior). */
  private heading(leg: RouteLeg): number {
    const a = this.nav.at(leg.from, leg.to, leg.t0);
    const b = this.nav.at(leg.from, leg.to, leg.t0 + (leg.t1 - leg.t0) * Math.min(1, (0.05 * this.metre) / Math.max(leg.length, 1e-9)));
    const [x, z] = [b.x - a.x, b.z - a.z];
    const size = Math.hypot(x, z);
    return size > 0 ? (x * this.going.x + z * this.going.z) / size : 0;
  }

  /** Passo lateral deste quadro, de -1 a 1 do peek cheio. Acelera, planta e troca de lado como quem aperta A e D. */
  private sidestep(goal: MotionGoal, stop: boolean, left: number, time: number, dt: number): number {
    let target = 0;
    let planted = false;
    if (stop) {
      this.combat += dt;
      const turn = Math.floor(this.combat / DANCE_SECONDS);
      planted = this.combat % DANCE_SECONDS < PLANT_SECONDS;
      if (!planted && this.dance !== turn + 1) {
        this.dance = turn + 1;
        const side = this.peek > 0.1 ? -1 : this.peek < -0.1 ? 1 : this.seed % 2 ? 1 : -1;
        // Um strafe curto, às vezes uma abertura inteira.
        this.stance = side * ((this.seed + turn) % 3 === 0 ? 1 : 0.6);
      }
      if (planted) this.dance = 0;
      target = this.stance;
    } else {
      this.combat = this.dance = 0;
      this.stance = this.peek;
      // Abrindo o ângulo: vai reto ao ponto de onde se vê, sem vaivém.
      if (goal.tight) target = 0;
      else if (goal.hands) target = this.peek;
      else if (goal.arrived && left < 0.4) target = peekOffset(time, this.seed);
      else if (!goal.knife && goal.toEnemy < WARY_M) target = Math.sin(time * 3.4 + this.seed * 1.9) * 0.55 * clamp((WARY_M - goal.toEnemy) / 6, 0, 1);
    }
    // No tiro o passo de lado não passa de 0,34 do topo: ninguém acerta correndo.
    const fast = stop ? SHOT_SIDE_SPEED / PEEK_M : 4.6;
    const wanted = clamp((target - this.peek) * 9, -fast, fast);
    const grip = planted ? 70 : 34;
    this.peekSpeed += clamp(wanted - this.peekSpeed, -grip * dt, grip * dt);
    const slide = clamp(this.peekSpeed * dt, -Math.abs(target - this.peek), Math.abs(target - this.peek));
    if (slide === 0) this.peekSpeed = 0;
    this.peek += slide;
    return slide;
  }

  private wantsCrouch(goal: MotionGoal, stop: boolean, left: number, time: number): boolean {
    if (goal.hands) return this.speed < 1.5;
    // Andar agachado vai até 1,94 m/s; acima disso o corpo levanta.
    if (goal.knife || this.speed > SHOT_SIDE_SPEED || Math.abs(this.strafeRate) > SHOT_SIDE_SPEED / RUN_SPEED) return false;
    // No spray, o primeiro tiro sai em pé e o corpo desce em seguida. Nem todos agacham sempre.
    // Desce depois que o spray começa: sorteio por rajada, mais provável a cada tiro.
    if (stop) return motionHash(this.seed, this.burst) < SPRAY_CROUCH[Math.min(2, this.shots)];
    return goal.arrived && left < 0.4 && goal.toEnemy < 34 && motionHash(this.seed + 101, Math.floor(time / 5.2)) < IDLE_CROUCH;
  }

  /** Morto: o corpo para onde está. */
  halt(): void {
    this.speed = this.strafeRate = this.peekSpeed = this.crouch = 0;
    this.crouching = false;
    this.swept.length = 0;
  }

  /**
   * O que cabe num passo deste quadro ao longo do caminho, ou null se ele inteiro cabe. Só para onde há piso e de onde
   * o corredor continua ao alcance em linha reta, senão o próximo passo ficaria preso atrás de uma quina.
   */
  private stride(path: readonly Point3[], dt: number, back: boolean): { path: Point3[]; to: Point3 & { ground: number } } | null {
    const gap = (a: Point3, b: Point3) => Math.hypot(b.x - a.x, b.z - a.z);
    const total = path.slice(1).reduce((sum, p, i) => sum + gap(path[i], p), 0);
    const most = (back ? TURN_STEP : this.speed * 1.1 + SIDE_SPEED) * dt * this.metre;
    const end = path[path.length - 1];
    if (total <= most) return null;
    const centre = { x: this.base.x, y: this.base.y, z: this.base.z };
    for (const reach of [1, 1.6, 2.4]) {
      let left = most * reach;
      if (left >= total) return null;
      const walked: Point3[] = [];
      for (let i = 1; i < path.length; i++) {
        const length = gap(path[i - 1], path[i]);
        if (length < left) {
          left -= length;
          walked.push({ x: path[i].x, y: path[i].y, z: path[i].z });
          continue;
        }
        const k = length > 0 ? left / length : 1;
        const p = { x: path[i - 1].x + (path[i].x - path[i - 1].x) * k, y: path[i - 1].y + (path[i].y - path[i - 1].y) * k, z: path[i - 1].z + (path[i].z - path[i - 1].z) * k };
        const ground = this.standing(p);
        if (ground === null || Math.abs(ground - this.at.y) > this.body.step) break;
        // Na troca de sentido basta alcançar o destino: ele já enxerga o corredor, e o passo seguinte chega lá.
        if (!pathClear(p, centre, this.solids, this.thin) && !(back && pathClear(p, end, this.solids, this.thin))) break;
        return { path: [...walked, p], to: { ...p, ground } };
      }
    }
    return null;
  }

  /** O pé atual ainda serve com o corredor onde está agora: perto, à vista do meio e no mesmo piso. */
  private holds(foot: Point3): boolean {
    const centre = { x: this.base.x, y: this.base.y, z: this.base.z };
    if (Math.hypot(foot.x - centre.x, foot.z - centre.z) > HOLD_M * this.metre || !pathClear(centre, foot, this.solids, this.thin)) return false;
    const ground = this.standing(foot);
    return ground !== null && Math.abs(ground - this.at.y) < 1e-6;
  }

  /** Leva o corpo para o corredor mais a abertura lateral, por um caminho que não toca em parede, e pisa no chão. */
  private shift(dt: number, slide: number): void {
    const { solids, thin, nav, foot: from } = this;
    const lane = this.lane!;
    const before = this.base;
    this.base = nav.at(lane.from, lane.to, lane.t);
    const open = this.wantedOffset(this.peek);
    const side = this.peekAxis();
    const k = 1 - Math.exp(-dt * 5);
    // O peek vai na hora; a abertura entre companheiros segue uma curva suave.
    const now = { x: this.offset.x + side.x * slide * PEEK_M * this.metre, z: this.offset.z + side.z * slide * PEEK_M * this.metre };
    // Abertura e peek não somam uma corrida de lado à corrida pelo corredor: à vista, o pé não passa da faca.
    let [dx, dz] = [now.x + (open.x - now.x) * k - this.offset.x, now.z + (open.z - now.z) * k - this.offset.z];
    if (this.seen) {
      const [bx, bz] = [this.base.x - before.x, this.base.z - before.z];
      const limit = Math.max(Math.hypot(bx, bz), KNIFE_SPEED * dt * this.metre);
      const a = dx * dx + dz * dz;
      if (a > 0 && Math.hypot(bx + dx, bz + dz) > limit) {
        const half = bx * dx + bz * dz;
        const s = Math.max(0, Math.min(1, (-half + Math.sqrt(Math.max(0, half * half - a * (bx * bx + bz * bz - limit * limit)))) / a));
        [dx, dz] = [dx * s, dz * s];
      }
    }
    this.held = this.base.x === before.x && this.base.z === before.z && this.base.y === before.y;
    const spot = this.settle({ x: this.offset.x + dx, z: this.offset.z + dz });
    this.held = false;
    // Só sai do lugar se chegar mais perto de onde quer estar (corredor mais abertura, já com o peek). Contra a parede ou a
    // beirada o ponto possível alterna entre duas respostas do `settle` e do deslize; ficar onde está, enquanto ainda é
    // um lugar válido, é o que deixa o pé imóvel em vez de vibrar.
    const gap = (p: Point3) => Math.hypot(this.base.x + open.x - p.x, this.base.z + open.z - p.z);
    const still = this.base.x === before.x && this.base.z === before.z && this.base.y === before.y;
    const near = gap(from);
    if (near < STILL_M * this.metre && still) return;
    // Voltar no sentido contrário ao último passo pede um ganho maior: sem isso, duas saídas da parede se alternam.
    const back = (spot.x - from.x) * (from.x - this.last.x) + (spot.z - from.z) * (from.z - this.last.z) < 0;
    const step = { x: from.x - this.last.x, z: from.z - this.last.z };
    this.last = { x: from.x, z: from.z };
    // Segurar com o corredor andando é segurar a abertura, não o pé: o lugar de ficar anda o passo do corredor. Pé
    // cravado aqui deixava o corpo parado num quadro e com o passo dobrado no seguinte, aos degraus de 30 Hz. Só corrida
    // (acima de 2,5 m/s, ou freando dela com o pé já em movimento) no sentido do passo anterior: o vaivém miúdo do
    // corredor continua segurando o pé onde está.
    const [wx, wz] = [this.base.x - before.x, this.base.z - before.z];
    const pace = Math.hypot(wx, wz);
    const rolling = pace > 0.6 * dt * this.metre && step.x * wx + step.z * wz > 0.5 * pace * pace;
    const running = (pace > 2.5 * dt * this.metre || rolling) && wx * this.going.x + wz * this.going.z > 0;
    let carried: (Point3 & { ground: number }) | null = null;
    if (running) {
      // Se a parede tapa o passo, o pé chega mais para o meio do corredor só o quanto precisa para caber.
      for (const pull of CARRY_PULL) {
        const p = {
          x: from.x + wx + (before.x - from.x) * pull, y: from.y + this.base.y - before.y + (before.y - from.y) * pull,
          z: from.z + wz + (before.z - from.z) * pull,
        };
        if (pull && Math.hypot(p.x - from.x, p.z - from.z) > (this.speed * 1.1 + SIDE_SPEED) * dt * this.metre) break;
        const ground = this.standing(p);
        // O pé carregado continua ao alcance do meio do corredor, como o que sai do `settle`: o desvio pela quina depende disso.
        if (ground === null || Math.abs(ground - this.at.y) > this.body.step || !pathClear(from, p, solids, thin) || !pathClear(this.base, p, solids, thin)) continue;
        carried = { ...p, ground };
        break;
      }
    }
    if (carried && gap(carried) - gap(spot) < PROGRESS_M * this.metre) {
      this.swept.push([from, carried]);
      return this.land(carried);
    }
    if (!carried && near - gap(spot) < (back ? STILL_M : PROGRESS_M) * this.metre && (still || this.holds(from))) {
      // O passo do peek passou do ponto: anda só até a projeção do alvo no mesmo rumo. Recusar o passo inteiro deixava
      // o pé parado num quadro e andando no seguinte, a cada dois quadros, segurando o ângulo.
      const [sx, sz] = [spot.x - from.x, spot.z - from.z];
      const span = sx * sx + sz * sz;
      const t = span > 0 ? ((this.base.x + open.x - from.x) * sx + (this.base.z + open.z - from.z) * sz) / span : 0;
      if (still && !back && t > 0 && t < 1) {
        const c = { x: from.x + sx * t, y: from.y, z: from.z + sz * t };
        const ground = this.standing(c);
        if (near - gap(c) >= PROGRESS_M * this.metre && ground !== null && Math.abs(ground - this.at.y) <= this.body.step
          && pathClear(from, c, solids, thin) && pathClear(this.base, c, solids, thin)) {
          this.swept.push([from, c]);
          return this.land({ ...c, ground });
        }
      }
      this.offset = { x: from.x - this.base.x, z: from.z - this.base.z };
      return;
    }
    const move = (to: Point3 & { ground: number }, ...via: Point3[]) => {
      let a: Point3 = from;
      const short = this.stride([from, ...via, to], dt, back);
      if (short) {
        for (const p of short.path) {
          this.swept.push([a, p]);
          a = p;
        }
        this.land(short.to);
        return;
      }
      for (const p of [...via, to]) {
        this.swept.push([a, { x: p.x, y: p.y, z: p.z }]);
        a = p;
      }
      this.land(to);
    };
    if (pathClear(from, spot, solids, thin)) return move(spot);
    // Uma quina entrou no meio: contorna pelo corredor.
    const centre = { x: this.base.x, y: this.base.y, z: this.base.z };
    const middle = this.middle(centre);
    if (pathClear(from, middle, solids, thin)) return move(middle);
    move(middle, { x: before.x, y: before.y, z: before.z }, centre);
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
    const watch = tactics.ct.find((s) => s.node === node)?.watch ?? tactics.posts[node];
    if (watch) return watch;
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

/** Segundos em cada ponto da espera, e até onde ela sai da posição marcada, em metros. */
const PATROL_SECONDS = 6.5;
const PATROL_M = 5.5;
/** Com inimigo mais perto que isto ninguém passeia: fica no ângulo. */
const PATROL_CLEAR_M = 14;
/** Quem acabou de ver o inimigo espera isto sem vê-lo antes de voltar a passear, em segundos. */
const PATROL_RESUME_SECONDS = 2.5;

/** Subida de caixa ou de balcão é passagem: quem para no meio dela fica no ar. */
function canStand(nav: NavPaths, { from, to, t }: LanePosition, metre: number): boolean {
  const e = (0.45 * metre) / (nav.laneLength(from, to) || 1);
  const [p, q] = [nav.at(from, to, Math.max(0, t - e)), nav.at(from, to, Math.min(1, t + e))];
  return Math.abs(q.y - p.y) <= Math.hypot(q.x - p.x, q.z - p.z);
}

/**
 * Espera viva: antes da execução ninguém fica plantado. Avança um pouco num corredor de onde pode vir gente, tenta outro
 * e volta à posição. É só da cena: a simulação continua com ele no nó. null = na posição marcada.
 */
export function patrolLane(node: string, angles: readonly string[], nav: NavPaths, metre: number, time: number, seed: number): LanePosition | null {
  const exits = [...new Set(angles.map((angle) => nav.path(node, angle)[1]).filter(Boolean))];
  const turn = Math.floor(time / PATROL_SECONDS + seed * 0.37);
  if (!exits.length || (turn + seed) % 3 === 2) return null;
  const to = exits[turn % exits.length];
  const length = nav.laneLength(node, to) / metre;
  const reach = Math.min(PATROL_M * ((turn + seed) % 3 ? 0.55 : 1), length * 0.4);
  const lane = { from: node, to, t: reach / length };
  return reach > 1 && canStand(nav, lane, metre) ? lane : null;
}

/** Posições a até `reach` de caminho (unidades de cena), com o quanto se anda até cada uma. */
export function lanesWithin(nav: NavPaths, from: LanePosition, reach: number, step: number): { lane: LanePosition; walk: number }[] {
  const out = [{ lane: from, walk: 0 }];
  const left = new Map<string, number>();
  const spread = (node: string, walked: number, skip: string | null) => {
    if (walked > reach || walked >= (left.get(node) ?? Infinity)) return;
    left.set(node, walked);
    for (const next of nav.neighbours(node)) {
      if (next === skip) continue;
      const length = nav.laneLength(node, next);
      for (let d = 0; d < length && walked + d <= reach; d += step) out.push({ lane: { from: node, to: next, t: d / length }, walk: walked + d });
      spread(next, walked + length, node);
    }
  };
  if (from.from === from.to) {
    spread(from.to, 0, null);
    return out;
  }
  const length = nav.laneLength(from.from, from.to);
  const done = from.t * length;
  for (let d = step; d <= reach; d += step) {
    if (done - d > 0) out.push({ lane: { ...from, t: (done - d) / length }, walk: d });
    if (done + d < length) out.push({ lane: { ...from, t: (done + d) / length }, walk: d });
  }
  spread(from.from, done, from.to);
  spread(from.to, length - done, from.from);
  return out;
}

/** Cada um abre no máximo isto para achar o outro, em metros. */
const OPEN_REACH_LIMIT_M = 9;
/** Sem linha por perto, procura mais longe e com menos detalhe. */
const FAR_REACH_M = 17;
/** Pares conferidos com raio por busca. Mais que isto apareceria como engasgo na tela. */
const PLAN_CHECKS = 24;
/** Perto disto de um encontro que não deu certo, é o mesmo encontro. */
const FAILED_M = 1.2;
/** Os dois no lugar e ainda sem se ver por este tempo: o corpo não coube no ponto combinado. */
const BLIND_SECONDS = 0.3;
/** Raio da smoke que tapa a visão. A borda, mais rala, deixa ver a silhueta. */
const SMOKE_BLOCK_M = 3.2;
/** Folga da linha de visão: um passo para o lado não pode esconder o outro. */
const OPEN_MARGIN_M = 0.4;

/** Distância de um ponto ao trecho entre dois pés. */
function segmentGap(p: Point3, q: Point3, c: Point3): number {
  const [dx, dy, dz] = [q.x - p.x, q.y - p.y, q.z - p.z];
  const t = clamp(((c.x - p.x) * dx + (c.y - p.y) * dy + (c.z - p.z) * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1);
  return Math.hypot(p.x + dx * t - c.x, p.y + dy * t - c.y, p.z + dz * t - c.z);
}

/**
 * Onde os dois se encontram: o par de posições com visão limpa que menos faz andar. Quem estava parado cede menos,
 * então quem chega é quem abre o ângulo. null = não há visão ao alcance.
 */
export function planContact(
  a: { lane: LanePosition; fixed: boolean; holding: boolean }, b: { lane: LanePosition; fixed: boolean; holding: boolean },
  nav: NavPaths, metre: number, sees: (a: Point3, b: Point3) => boolean, reach = OPEN_REACH_LIMIT_M, failed: readonly (readonly [Point3, Point3])[] = [],
): [LanePosition, LanePosition] | null {
  const firm = (p: Point3, q: Point3) => {
    const d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const [x, z] = [(-(q.z - p.z) / d) * OPEN_MARGIN_M * metre, ((q.x - p.x) / d) * OPEN_MARGIN_M * metre];
    return [1, -1].every((k) => sees({ x: p.x + x * k, y: p.y, z: p.z + z * k }, { x: q.x + x * k, y: q.y, z: q.z + z * k }));
  };
  // Já se veem de onde estão: ninguém precisa andar.
  const [p0, q0] = [a, b].map(({ lane }) => nav.at(lane.from, lane.to, lane.t));
  const again = (p: Point3, q: Point3) => failed.some(([x, y]) => Math.hypot(p.x - x.x, p.z - x.z) < FAILED_M * metre && Math.hypot(q.x - y.x, q.z - y.z) < FAILED_M * metre);
  if ([a, b].every((k) => k.fixed || canStand(nav, k.lane, metre)) && !again(p0, q0) && sees(p0, q0) && firm(p0, q0)) return [a.lane, b.lane];
  const options = ({ lane, fixed, holding }: typeof a) => (fixed ? [{ lane, walk: 0 }] : lanesWithin(nav, lane, reach * metre, (reach / 12) * metre).filter((o) => canStand(nav, o.lane, metre)))
    .map((o) => ({ ...o, at: nav.at(o.lane.from, o.lane.to, o.lane.t), cost: (o.walk / metre) * (holding ? 1.6 : 1) }));
  const [from, to] = [options(a), options(b)];
  // A tabela do mapa descarta de graça quase todos os pares; o raio confirma os que sobram.
  const pairs = from.flatMap((p) => to.filter((q) => nav.likelySight(p.lane, q.lane)).map((q) => ({ p, q, cost: Math.max(p.cost, q.cost) + 0.3 * (p.cost + q.cost) }))).sort((x, y) => x.cost - y.cost);
  let found: (typeof pairs)[number] | undefined;
  let checks = 0;
  for (const pair of pairs) {
    if (failed.length && again(pair.p.at, pair.q.at)) continue;
    if (++checks > PLAN_CHECKS) break;
    if (!sees(pair.p.at, pair.q.at)) continue;
    found ??= pair;
    if (!firm(pair.p.at, pair.q.at)) continue;
    found = pair;
    break;
  }
  return found ? [found.p.lane, found.q.lane] : null;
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
export function engageLook(
  shooter: ActorMotion, target: ActorMotion, nav: NavPaths, solids: SolidIndex, metre: number, inView = canSee(shooter.at, target.at, solids, metre),
): Point3 {
  const head = { x: target.at.x, y: target.at.y + (HEAD_HEIGHT_M - target.crouch * CROUCH_DROP_M) * metre, z: target.at.z };
  if (inView || !shooter.lane || !target.lane) return head;
  return pathLook(shooter.at, pointsAhead(nav, shooter.lane, { lane: { ...target.lane }, route: [] }, metre), solids, metre) ?? head;
}

// ─── Os dez em cena ──────────────────────────────────────────────────────────

export interface SquadActor extends ActorState {
  motion: ActorMotion;
  /** Posição da simulação no grafo. */
  goal: LanePosition | null;
  /** Direção do olhar, radianos. 0 = +Z. */
  yaw: AngleSpring;
  pitch: AngleSpring;
  hand: AimHand;
  /** Segundos com o adversário do encontro na tela. */
  sawFor: number;
  look: Point3 | null;
  /** Está com a faca na mão. Depois de sacar, não volta para ela no round. */
  knife: boolean;
  aim: { index: number; until: number } | null;
  /** Inimigo à vista que ele acompanha com a mira, ou -1. */
  spot: number;
  /** Último instante (relógio da cena) com inimigo à vista. */
  spottedAt: number;
  /** Encontro marcado: onde ele abre o ângulo, contra quem e até quando. */
  stage: { lane: LanePosition; foe: number; until: number } | null;
  /** Segundos parado no ponto combinado sem ver o adversário. */
  blindFor: number;
  /** Alvo contínuo entre os estados da partida. */
  track: GoalTrack;
  /** Corredor lateral escolhido para o trecho atual: só é recalculado quando o trecho ou o corredor muda. */
  check: { window: number; from: string; to: string; point: Point3 | null };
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
  /** Quem está fora da tela neste quadro. */
  unseen?: (index: number) => boolean;
}

const LOOK_EVERY = 4;
/** Trechos de quem anda em que a mira confere um corredor lateral, e o tamanho de cada trecho em segundos. */
const CHECK_SHARE = 0.6;
const CHECK_SECONDS = 2.2;
/** A menos disto da próxima curva, a mira volta para o caminho. Em metros. */
const CHECK_CURVE_M = 3;
/** Ângulo que já fica a menos disto do caminho não conta como conferir. Radianos. */
const CHECK_MIN_TURN = 0.45;
/** Conferir as costas andando é raro (demos: 11%): mais que isto para trás fica para quem vem atrás. */
const CHECK_MAX_TURN = 2;
/** Quanto ele fica no ângulo depois da última troca. */
const STAGE_HOLD_SECONDS = 0.9;
const PLAN_RETRY_SECONDS = 0.2;
/** Do outro aparecer na tela até a mão se mexer. */
const REACTION_SECONDS = 0.13;
/** Quanto a mira espera fora da quina, em radianos. */
const HOLD_WIDE = 0.085;
const STILL: ActorState = { crouching: false, crouch: 0, strafeRate: 0 };

/** Junta tudo para uma partida. A cena e os testes usam este mesmo código. */
export class SquadMotion {
  readonly actors: SquadActor[];
  private readonly nav: NavPaths;
  private readonly solids: SolidIndex;
  private readonly metre: number;
  private readonly clear: ((a: Point3, b: Point3) => boolean) | null;
  private tick = 0;
  /** Quando cada par pode procurar linha de novo. */
  private readonly retryAt = new Map<number, number>();
  /** Encontros marcados onde, na prática, um não vê o outro. */
  private readonly failed = new Map<number, [Point3, Point3][]>();

  /** `clear`: segunda testemunha da visão, contra a malha desenhada. */
  constructor(count: number, nav: NavPaths, solids: SolidIndex | null | undefined, metre: number, clear: ((a: Point3, b: Point3) => boolean) | null = null) {
    this.clear = clear;
    this.nav = nav;
    this.solids = solids ?? new SolidIndex([]);
    this.metre = metre;
    this.actors = Array.from({ length: count }, (_, i) => {
      const hand = new AimHand(i);
      return {
      motion: new ActorMotion(i, nav, this.solids, metre), goal: null, hand, yaw: hand.yaw, pitch: hand.pitch, sawFor: 0, look: null, knife: false, aim: null, spot: -1, spottedAt: -Infinity, stage: null, blindFor: 0, track: new GoalTrack(nav), check: { window: -1, from: '', to: '', point: null },
      crouching: false, crouch: 0, strafeRate: 0,
      };
    });
  }

  /** Round novo, troca de clipe: todos aparecem direto no lugar. */
  reset(): void {
    this.retryAt.clear();
    this.failed.clear();
    for (const a of this.actors) {
      a.motion.lane = null;
      a.goal = a.look = a.aim = a.stage = null;
      a.spot = -1;
      a.spottedAt = -Infinity;
      a.sawFor = a.blindFor = 0;
      a.knife = false;
      a.track.reset();
      a.check.window = -1;
    }
  }

  engage(shooter: number, target: number, until: number): void {
    const [a, b] = [this.actors[shooter], this.actors[target]];
    if (!a || !b) return;
    // Quem já está no meio do spray não para o passo a cada bala.
    if (!a.aim) a.motion.plant();
    a.motion.shots++;
    a.aim = { index: target, until };
    // Quem leva o tiro vira para quem atirou.
    b.aim ??= { index: shooter, until };
    a.knife = b.knife = false;
  }

  /** Marca onde cada contato acontece, assim que ele é anunciado: a tela tem um segundo para abrir o ângulo antes do tiro. */
  private stageContacts(m: { units: readonly LiveUnit[]; contacts?: readonly LiveContact[]; activeSmokes?: readonly string[] }, time: number, dt: number): void {
    const { actors, nav, metre, solids } = this;
    const contacts = m.contacts ?? [];
    const smokes = (m.activeSmokes ?? []).map((name) => nav.node(name));
    const outOfSmoke = (p: Point3, q: Point3) => smokes.every((c) => segmentGap(p, q, c) > SMOKE_BLOCK_M * metre);
    // Vale enquanto o contato existe. Depois ele segura o ângulo um instante, mas um contato novo passa na frente.
    const live = (i: number) => contacts.some((c) => (c.tr === i && c.ct === actors[i].stage?.foe) || (c.ct === i && c.tr === actors[i].stage?.foe));
    for (const a of actors) if (a.stage && a.stage.until < time) a.stage = null;
    for (const c of [...contacts].sort((x, y) => x.in - y.in)) {
      const [a, b] = [actors[c.tr], actors[c.ct]];
      if (!a?.motion.lane || !b?.motion.lane) continue;
      const until = time + STAGE_HOLD_SECONDS;
      if (!live(c.tr)) a.stage = null;
      if (!live(c.ct)) b.stage = null;
      const key = c.tr * 16 + c.ct;
      if (a.stage?.foe === c.ct && b.stage?.foe === c.tr) {
        const waiting = a.motion.remaining < 0.3 && b.motion.remaining < 0.3 && !(this.inView(a.motion.at, b.motion.at) && outOfSmoke(a.motion.at, b.motion.at));
        a.blindFor = waiting ? a.blindFor + dt : 0;
        if (a.blindFor > BLIND_SECONDS) {
          const spot = ({ from, to, t }: LanePosition): Point3 => nav.at(from, to, t);
          this.failed.set(key, [...(this.failed.get(key) ?? []), [spot(a.stage.lane), spot(b.stage.lane)]]);
          this.retryAt.delete(key);
          a.stage = b.stage = null;
          a.blindFor = 0;
        }
      }
      if (a.stage && b.stage) {
        a.stage.until = b.stage.until = until;
        continue;
      }
      const side = (actor: SquadActor, i: number) => ({
        lane: actor.stage?.lane ?? { ...actor.motion.lane! }, fixed: actor.stage !== null, holding: m.units[i].progress >= 1,
      });
      const sees = (p: Point3, q: Point3) => canSee(p, q, solids, metre) && (this.clear?.(p, q) ?? true);
      const clean = (p: Point3, q: Point3) => outOfSmoke(p, q) && sees(p, q);
      const from = [side(a, c.tr), side(b, c.ct)] as const;
      // O corpo ainda vem atrás da simulação e não acha linha: marca o encontro onde a simulação já está.
      // Sem linha agora, tenta de novo daqui a pouco: os corpos ainda andam, e a busca inteira por quadro travaria a tela.
      if ((this.retryAt.get(key) ?? 0) > time) continue;
      this.retryAt.set(key, time + PLAN_RETRY_SECONDS);
      const failed = this.failed.get(key);
      const behind = [{ ...from[0], lane: a.stage?.lane ?? a.goal ?? from[0].lane }, { ...from[1], lane: b.stage?.lane ?? b.goal ?? from[1].lane }] as const;
      const search = (view: typeof sees) => planContact(...from, nav, metre, view, OPEN_REACH_LIMIT_M, failed)
        ?? planContact(...from, nav, metre, view, FAR_REACH_M, failed) ?? planContact(...behind, nav, metre, view, OPEN_REACH_LIMIT_M, failed);
      // Com smoke no caminho, abre por fora dela. Sem outro jeito, a briga é através dela mesmo.
      const plan = search(clean) ?? (smokes.length ? search(sees) : null);
      if (!plan) continue;
      a.stage ??= { lane: plan[0], foe: c.ct, until };
      b.stage ??= { lane: plan[1], foe: c.tr, until };
      a.stage.until = b.stage.until = until;
      a.knife = b.knife = false;
    }
  }

  /** Segundos até a mira de `shooter` chegar em `target`. */
  leadOf(shooter: number, target: number): number {
    const [a, b] = [this.actors[shooter], this.actors[target]];
    const look = engageLook(a.motion, b.motion, this.nav, this.solids, this.metre);
    return aimLead(angleDelta(a.yaw.value, Math.atan2(look.x - a.motion.at.x, look.z - a.motion.at.z)));
  }

  /** A mira de `shooter` já está no corpo de `target`? Antes disso o dedo não aperta. */
  onTarget(shooter: number, target: number): boolean {
    const [a, b] = [this.actors[shooter], this.actors[target]];
    const [dx, dz] = [b.motion.at.x - a.motion.at.x, b.motion.at.z - a.motion.at.z];
    return Math.abs(angleDelta(a.yaw.value, Math.atan2(dx, dz))) < Math.max(0.03, (0.4 * this.metre) / Math.hypot(dx, dz));
  }

  /** Um aparece na tela do outro. As caixas arredondam para mais e negam visão que a parede desenhada deixa passar: ela decide. */
  private inView(a: Point3, b: Point3): boolean {
    return this.clear ? this.clear(a, b) : canSee(a, b, this.solids, this.metre);
  }

  /** Inimigo que ele já está vendo, para a mira esperar na cabeça dele antes do tiro. -1 se nenhum. */
  private spotted(units: readonly LiveUnit[], i: number): number {
    const a = this.actors[i];
    const { at } = a.motion;
    let best = -1;
    let least = SPOT_M * this.metre;
    units.forEach((u, j) => {
      const b = this.actors[j];
      if (!b?.motion.lane || !u.alive || u.side === units[i].side) return;
      const p = b.motion.at;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d >= least || Math.abs(angleDelta(a.yaw.value, Math.atan2(p.x - at.x, p.z - at.z))) > SPOT_ANGLE) return;
      if (this.inView(at, p)) [best, least] = [j, d];
    });
    return best;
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

  /**
   * Andando, a mira não fica presa no caminho: em boa parte dos trechos ela confere o corredor lateral visível mais perto
   * (demos: 40% olhando para onde anda, 31% de lado ou de costas). Perto da curva ela volta para o caminho. null = olha o caminho.
   */
  private sideCheck(a: SquadActor, i: number, goal: MotionGoal, path: Point3, time: number): Point3 | null {
    const { nav, solids, metre } = this;
    const lane = a.motion.lane!;
    const window = Math.floor(time / CHECK_SECONDS + i * 0.29);
    if (motionHash(i * 131 + 17, window) >= CHECK_SHARE) return null;
    const { at } = a.motion;
    const corner = nav.node(lane.to);
    // Curva logo ali: olho no caminho.
    if (Math.hypot(corner.x - at.x, corner.z - at.z) < CHECK_CURVE_M * metre) return null;
    const cache = a.check;
    if (cache.window === window && cache.from === lane.from && cache.to === lane.to) return cache.point;
    cache.window = window;
    cache.from = lane.from;
    cache.to = lane.to;
    cache.point = null;
    const route = new Set([lane.from, lane.to, goal.lane.from, goal.lane.to, ...goal.route.slice(0, 2)]);
    const along = Math.atan2(path.x - at.x, path.z - at.z);
    let best: Point3 | null = null;
    let least = Infinity;
    for (const node of [lane.to, lane.from]) {
      for (const next of nav.neighbours(node)) {
        if (route.has(next)) continue;
        const look = pathLook(at, trace(nav, [node, next], metre), solids, metre);
        if (!look) continue;
        const d = Math.hypot(look.x - at.x, look.z - at.z);
        // Parede na cara não é ângulo; o que fica no próprio caminho já está sendo olhado.
        const turn = Math.abs(angleDelta(along, Math.atan2(look.x - at.x, look.z - at.z)));
        if (d < OPEN_ENOUGH_M * metre || d >= least || turn < CHECK_MIN_TURN || turn > CHECK_MAX_TURN) continue;
        best = look;
        least = d;
      }
    }
    cache.point = best;
    return best;
  }

  update(m: { mapId: MapId; round?: number; units: readonly LiveUnit[]; roundPhase: RoundPhase; roundElapsedSec: number; targetSite: 'A' | 'B'; c4State: string; c4Site?: 'A' | 'B'; contacts?: readonly LiveContact[]; activeSmokes?: readonly string[]; defuserId?: string | null; plantProgressSec?: number }, step: SquadStep): void {
    const { nav, solids, metre, actors } = this;
    const { dt, time, clock, frame } = step;
    const trail = frame ? null : tradeSpacing(m.units);
    this.tick++;
    this.stageContacts(m, time, dt);
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      if (a.aim && a.aim.until <= clock) {
        a.aim = null;
        // Rajada acabou: ele levanta antes da próxima.
        a.motion.shots = 0;
      }
      if (!unit.alive && a.motion.lane) {
        a.motion.halt();
        Object.assign(a, STILL);
        return;
      }
      const raw = frame?.[i];
      const before = a.goal;
      a.goal = raw ? nav.locate(raw[0], raw[1], raw[2], a.goal) : { from: unit.originLandmark, to: unit.targetLandmark, t: unit.progress };
      const first = !a.motion.lane;
      const goal = a.goal;
      if (first) a.track.reset();
      // Sem replay, o corpo segue o alvo contínuo; o resto continua lendo o estado mais novo.
      const shown = raw ? goal : a.track.follow(goal, m.roundElapsedSec, dt, m.round);
      const arrived = raw ? before !== null && before.from === goal.from && before.to === goal.to && Math.abs(before.t - goal.t) < 1e-3 : unit.progress >= 1 && !unit.route.length;
      if (first) {
        a.motion.place(goal, actors.filter((o, j) => o !== a && o.motion.lane && m.units[j]?.alive).map((o) => o.motion.at));
        a.knife = !frame && m.roundPhase === 'setup' && m.roundElapsedSec < 1;
      }
      const toEnemy = this.nearest(m.units, i);
      const route = raw ? [] : unit.route;
      if (a.knife) {
        const ahead = (1 - goal.t) * (goal.from === goal.to ? 0 : nav.laneLength(goal.from, goal.to))
          + route.reduce((s, name, k) => s + nav.laneLength(k ? route[k - 1] : goal.to, name), 0);
        a.knife = wantsKnife({ phase: m.roundPhase, elapsedSec: m.roundElapsedSec, toHold: a.motion.remaining + ahead / metre, toEnemy, engaged: a.aim !== null });
      }
      const stage = a.stage && actors[a.stage.foe]?.motion.lane ? a.stage : null;
      // Viu o outro, planta o pé. Perdeu de vista, volta a abrir.
      const facing = stage !== null && this.inView(a.motion.at, actors[stage.foe].motion.at);
      const hands = !frame && !a.aim && (unit.id === m.defuserId || (m.c4State === 'carried' && unit.hasC4 && (m.plantProgressSec ?? 0) > 0));
      // Passear tira o inimigo da vista e perder a vista manda passear: sem a espera os dois se alternavam e o pé ia e voltava.
      if (a.spot >= 0) a.spottedAt = time;
      const waiting = !hands && !frame && !stage && arrived && !a.aim && a.spot < 0 && time - a.spottedAt > PATROL_RESUME_SECONDS && toEnemy > PATROL_CLEAR_M && (m.roundPhase === 'setup' || (m.roundPhase === 'execute' && unit.side === 'CT'));
      const patrol = waiting ? patrolLane(goal.to, anglesOf(m.mapId, unit, nav, m.targetSite, false), nav, metre, time, i) : null;
      const motionGoal: MotionGoal = {
        lane: stage?.lane ?? patrol ?? shown, arrived: arrived || stage !== null, route: stage ? [] : route, trailSec: trail?.[i] ?? 0, knife: a.knife,
        engaged: stage ? facing || (a.aim !== null && a.motion.remaining < 0.4) : a.aim !== null, toEnemy, every: step.every, tight: stage !== null, hands, unseen: step.unseen?.(i) ?? false,
        side: unit.side === 'CT' ? 'CT' : 'T',
        rush: Boolean(frame) || stage !== null || (m.roundPhase === 'execute' && unit.role !== 'LURKER') || m.roundPhase === 'postplant',
      };
      if (!first) a.motion.makeRoom(actors.filter((o, j) => o !== a && o.motion.lane && m.units[j]?.alive).map((o) => o.motion.at), dt);
      a.motion.step(motionGoal, time, dt);
      a.crouching = a.motion.crouching;
      a.crouch = a.motion.crouch;
      a.strafeRate = a.motion.strafeRate;

      // ── Olhar ──
      const { at } = a.motion;
      const target = step.prefire && step.prefire(i) >= 0 ? step.prefire(i) : a.aim?.index ?? -1;
      if ((this.tick + i) % LOOK_EVERY === 0) a.spot = a.knife ? -1 : this.spotted(m.units, i);
      const eyed = target >= 0 ? target : stage && m.units[stage.foe]?.alive ? stage.foe : a.spot >= 0 && m.units[a.spot]?.alive ? a.spot : -1;
      if (eyed >= 0 && actors[eyed]?.motion.lane) {
        a.look = engageLook(a.motion, actors[eyed].motion, nav, solids, metre, eyed === stage?.foe ? facing : this.inView(at, actors[eyed].motion.at));
      } else if (first || !a.look || (this.tick + i) % LOOK_EVERY === 0) {
        // Na espera ele se desloca de lado ou de costas, sem tirar a mira do ângulo.
        const moving = !arrived || (!waiting && a.motion.remaining > 0.8);
        const path = moving ? pathLook(at, pointsAhead(nav, a.motion.lane!, motionGoal, metre), solids, metre) : null;
        const ahead = path && !a.knife ? this.sideCheck(a, i, motionGoal, path, time) ?? path : path;
        const planted = m.c4State === 'planted';
        // Chegando: a mira já vai para o ângulo antes de o pé parar.
        const close = !ahead || Math.hypot(ahead.x - at.x, ahead.z - at.z) < 2.2 * metre;
        const node = goal.t > 0.5 ? goal.to : goal.from;
        const angles = close ? anglesOf(m.mapId, { side: unit.side, targetLandmark: node }, nav, m.c4Site ?? m.targetSite, planted) : [];
        const hold = close ? holdLook(angles, node, at, nav, solids, metre, time, i) : null;
        a.look = (close ? hold : ahead) ?? this.fallback(a, angles[0]);
      }
      if (hands && eyed < 0) {
        // Olho na bomba, no chão logo à frente.
        a.hand.step(a.yaw.value, -HANDS_TILT, 'roam', dt);
        return;
      }
      if (!a.look) return;
      const flat = Math.hypot(a.look.x - at.x, a.look.z - at.z);
      if (flat < 0.35 * metre) return;
      // Quem espera segura a mira um pouco fora da quina: quando o outro aparece, reage e dá o flick.
      a.sawFor = facing ? a.sawFor + dt : 0;
      const reacted = target >= 0 || a.sawFor > REACTION_SECONDS;
      const wide = stage && !reacted ? HOLD_WIDE * (((i * 7 + stage.foe * 3) % 5) / 2 - 1 || 0.6) : 0;
      const yaw = Math.atan2(a.look.x - at.x, a.look.z - at.z) + wide;
      // Sem alvo, a mira fica na linha da cabeça: na escada ninguém encara o próprio pé.
      // Andando sem alvo, a mira fica mais perto do horizonte e um pouco abaixo dele (demos: ±0,26 rad, viés -0,05).
      const roaming = eyed < 0 && a.motion.speed > 0.6;
      const tilt = eyed >= 0 ? 0.55 : roaming ? 0.26 : 0.38;
      const pitch = clamp(Math.atan2(a.look.y - (at.y + (EYE_M - a.crouch * CROUCH_DROP_M) * metre), flat) - (roaming ? 0.05 : 0), -tilt, tilt);
      const mode: AimMode = eyed < 0 ? 'roam' : reacted && (target >= 0 || facing) ? 'duel' : 'spot';
      if (first) a.hand.snap(yaw, pitch);
      else a.hand.step(yaw, pitch, mode, dt);
      a.motion.face(a.yaw.value);
    });
  }
}

/** Altura do olho em pé. */
export const EYE_M = 1.63;
/** Inclinação da cabeça de quem está com as mãos na bomba, em radianos. */
const HANDS_TILT = 0.75;
