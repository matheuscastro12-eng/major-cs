// Lê o registro da engine no relógio da tela: corpo contínuo entre dois quadros, cada evento na sua hora, e o que vem a seguir.
// Puro: sem three e sem DOM. Não decide nada; quem viveu o round foi a engine.
import { BLIND, F_FLAGS, F_HP, F_LOW, F_PITCH, F_VX, F_VZ, F_X, F_Y, F_YAW, F_Z, FRAME, HAND_SHIFT, HANDS, HAS_C4, HIDDEN, ON_AIR, ON_BOMB, RELOADING, SCOPED } from './demo.ts';
import type { DemoEvent, DemoLog } from './demo.ts';
import { G } from './nades.ts';
import type { Hand } from './state.ts';

/** Um jogador neste instante. Posição nas unidades da cena; velocidade em m/s. */
export interface PlayedActor {
  x: number; y: number; z: number;
  vx: number; vz: number;
  yaw: number; pitch: number;
  /** 0 de pé, 1 agachado. */
  low: number;
  air: boolean;
  scoped: boolean;
  reloading: boolean;
  blind: boolean;
  c4: boolean;
  /** Mãos na bomba: plantando ou desarmando. */
  busy: boolean;
  hand: Hand;
  hp: number;
  /** Contra gente: quem assiste não sabe onde ele está. O corpo não aparece, e a posição é a última conhecida. */
  hidden: boolean;
}

export type DemoPop = Extract<DemoEvent, { k: 'pop' }>;
export type DemoArc = Extract<DemoEvent, { k: 'arc' }>;
/** Dois que vão trocar tiro. `star` é quem sai de pé, quando já se sabe. */
export interface Duel { tr: number; ct: number; in: number; star?: number }

/** Sem futuro gravado, a tela anda este tanto atrás para nunca faltar o quadro seguinte. */
const TRAIL = 0.12;
/** Salto de relógio que vira corte seco. */
const LEAP = 1.2;
/** A tela só apressa ou freia o relógio de verdade quando ele foge mais que isto. */
const SLACK = 0.14;
/** Metros entre dois quadros que nenhum corpo anda: apareceu em outro lugar. */
const TELEPORT = 1.6;
/** Contra gente, segundos de jogo em que ainda vale o lugar onde o rival foi visto. */
const LAST_SEEN_SEC = 5;

const wrap = (a: number): number => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);

export class EnginePlayback {
  readonly actors: PlayedActor[];
  /** Fumaça e fogo acesos agora, e granadas no ar com o último trecho do voo de cada uma. Em metros. */
  readonly clouds = new Map<number, DemoPop>();
  readonly flights = new Map<number, DemoArc>();
  /** A C4 fora da mão de alguém, em metros. */
  bomb: { x: number; y: number; z: number; planted: boolean; live: boolean } | null = null;
  /** Instante do round que está na tela. */
  clock = 0;
  private log: DemoLog | null = null;
  /** Próximo evento a contar, e o quadro que está na tela. */
  private next = 0;
  private shown = 0;
  private readonly metre: number;

  constructor(players: number, metre: number) {
    this.metre = metre;
    this.actors = Array.from({ length: players }, () => ({
      x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, low: 0, air: false, scoped: false, reloading: false, blind: false, c4: false, busy: false, hand: 'gun', hp: 100, hidden: false,
    }));
  }

  get guns(): DemoLog['guns'] { return this.log?.guns ?? []; }

  /**
   * Segue a partida ao vivo. `ahead` é o tempo da partida que ainda não virou passo dela, e `dt` o tempo de jogo deste quadro.
   * Devolve os eventos que aconteceram, ou null quando a tela apareceu em outro instante.
   */
  follow(sim: { t: number; log?: DemoLog | null }, ahead: number, dt: number): DemoEvent[] | null {
    const log = sim.log!;
    if (!log.frames) return null;
    const last = log.times[log.frames - 1];
    // Com o futuro já gravado a tela mostra o agora; sem ele, um tico antes.
    const target = Math.min(sim.t + ahead, last) - (last > sim.t + 0.2 ? 0 : TRAIL);
    const gap = target - this.clock - dt;
    if (!this.log || Math.abs(gap) > LEAP) return this.seek(log, Math.max(log.times[0], target));
    const turned = this.log !== log;
    this.log = log;
    // Outro futuro: o que já foi contado fica, e a lista recomeça depois do instante da tela.
    if (turned) this.next = this.after(this.clock);
    const pull = Math.abs(gap) < SLACK ? 0.4 : 4;
    return this.play(Math.max(this.clock, Math.min(last, this.clock + dt + gap * Math.min(1, pull * dt))));
  }

  /** Toca um registro parado (replay) até o instante `t`. */
  show(log: DemoLog, t: number): DemoEvent[] | null {
    if (this.log !== log || t < this.clock || t - this.clock > LEAP) return this.seek(log, t);
    return this.play(t);
  }

  /** Aparece direto em `t`, sem contar o que houve no meio. */
  private seek(log: DemoLog, t: number): null {
    this.log = log;
    this.clock = t;
    this.next = this.after(t);
    this.clouds.clear();
    this.flights.clear();
    this.bomb = null;
    for (let n = 0; n < this.next; n++) this.settle(log.events[n]);
    this.pose();
    return null;
  }

  private play(t: number): DemoEvent[] {
    this.clock = t;
    const { events } = this.log!;
    const from = this.next;
    while (this.next < events.length && events[this.next].t <= t) this.settle(events[this.next++]);
    this.pose();
    return from === this.next ? NONE : events.slice(from, this.next);
  }

  /** O que o evento deixa no mapa. */
  private settle(e: DemoEvent): void {
    if (e.k === 'arc') this.flights.set(e.id, e);
    else if (e.k === 'pop') {
      this.flights.delete(e.id);
      if (e.ends > e.t) this.clouds.set(e.id, e);
    } else if (e.k === 'drop' || e.k === 'planted') this.bomb = { x: e.x, y: e.y, z: e.z, planted: e.k === 'planted', live: true };
    else if (e.k === 'pickup' || e.k === 'explode') this.bomb = null;
    else if (e.k === 'defused' && this.bomb) this.bomb.live = false;
  }

  /** Índice do primeiro evento depois de `t`. */
  private after(t: number): number {
    const { events } = this.log!;
    let n = 0;
    while (n < events.length && events[n].t <= t) n++;
    return n;
  }

  /** O que já aconteceu no round até o instante da tela. */
  *past(): Generator<DemoEvent> {
    for (let n = 0; n < this.next; n++) yield this.log!.events[n];
  }

  /** O que já se sabe que vai acontecer nos próximos `seconds`. */
  *upcoming(seconds: number): Generator<DemoEvent> {
    if (!this.log) return;
    const { events } = this.log;
    for (let n = this.next; n < events.length && events[n].t <= this.clock + seconds; n++) yield events[n];
  }

  /** Quem vai trocar tiro com quem nos próximos `seconds`. */
  duels(seconds: number): Duel[] {
    const found: Duel[] = [];
    for (const e of this.upcoming(seconds)) {
      if ((e.k !== 'shot' && e.k !== 'hurt' && e.k !== 'kill') || e.by < 0 || e.to < 0) continue;
      const { sides } = this.log!;
      if (sides[e.by] === sides[e.to]) continue;
      const [tr, ct] = sides[e.by] === 'TR' ? [e.by, e.to] : [e.to, e.by];
      let duel = found.find((d) => d.tr === tr && d.ct === ct);
      if (!duel) found.push((duel = { tr, ct, in: e.t - this.clock }));
      if (e.k === 'kill') duel.star = e.by;
    }
    return found;
  }

  /** Balas que `i` gastou desde a última recarga. */
  fired(i: number): number {
    const events = this.log?.events ?? NONE;
    let count = 0;
    for (let n = this.next - 1; n >= 0; n--) {
      const e = events[n];
      if (e.k === 'shot' && e.by === i) count++;
      else if (e.k === 'reload' && e.by === i) break;
    }
    return count;
  }

  /** Quanto ainda vale o lugar de `i` para quem assiste: 1 à vista, e cai a 0 em LAST_SEEN_SEC depois que ele some. */
  seen(i: number): number {
    const log = this.log;
    if (!log?.frames || !this.actors[i].hidden) return 1;
    for (let n = this.shown; n >= 0; n--) {
      const left = 1 - (this.clock - log.times[n]) / LAST_SEEN_SEC;
      if (left <= 0) break;
      if (!(log.data[(n * log.players + i) * FRAME + F_FLAGS] & HIDDEN)) return left;
    }
    return 0;
  }

  /** Onde está agora a granada deste trecho, na cena. */
  flightAt(arc: DemoArc, out: { x: number; y: number; z: number }): void {
    const t = this.clock - arc.t;
    // Já parou no chão, à espera do pavio: sem isto ela afundava no piso.
    const fall = arc.vx || arc.vy || arc.vz ? (G * t * t) / 2 : 0;
    out.x = (arc.x + arc.vx * t) * this.metre;
    out.y = (arc.y + arc.vy * t - fall) * this.metre;
    out.z = (arc.z + arc.vz * t) * this.metre;
  }

  /** Lugar de um jogador daqui a `seconds`, na cena, se já estiver gravado. */
  later(i: number, seconds: number, out: { x: number; y: number; z: number }): boolean {
    const log = this.log;
    if (!log?.frames) return false;
    const n = Math.round((this.clock + seconds - log.times[0]) * 30);
    if (n < 0 || n >= log.frames) return false;
    const at = (n * log.players + i) * FRAME;
    out.x = log.data[at + F_X] * this.metre;
    out.y = log.data[at + F_Y] * this.metre;
    out.z = log.data[at + F_Z] * this.metre;
    return log.data[at + F_HP] > 0 && !(log.data[at + F_FLAGS] & HIDDEN);
  }

  private pose(): void {
    const { times, data, players, frames } = this.log!;
    const { metre: k } = this;
    for (const [id, cloud] of this.clouds) if (cloud.ends <= this.clock) this.clouds.delete(id);
    // Os quadros são regulares: a conta acha o índice e o laço corrige o arredondamento.
    let n = Math.max(0, Math.min(frames - 1, Math.floor((this.clock - times[0]) * 30)));
    while (n < frames - 1 && times[n + 1] <= this.clock) n++;
    while (n > 0 && times[n] > this.clock) n--;
    this.shown = n;
    const m = Math.min(n + 1, frames - 1);
    const span = times[m] - times[n];
    const s = span > 0 ? Math.min(1, (this.clock - times[n]) / span) : 0;
    const [s2, s3] = [s * s, s * s * s];
    // Hermite: passa pelos dois quadros com a velocidade que o corpo tinha em cada um.
    const [h00, h10, h01, h11] = [2 * s3 - 3 * s2 + 1, s3 - 2 * s2 + s, 3 * s2 - 2 * s3, s3 - s2];
    const before = Math.max(0, n - 1);
    const beyond = Math.min(frames - 1, m + 1);
    for (let i = 0; i < players; i++) {
      const a = (n * players + i) * FRAME;
      const b = (m * players + i) * FRAME;
      const p = (before * players + i) * FRAME;
      const q = (beyond * players + i) * FRAME;
      const o = this.actors[i];
      const far = Math.abs(data[b + F_X] - data[a + F_X]) + Math.abs(data[b + F_Z] - data[a + F_Z]) > TELEPORT;
      const [t, u] = far ? [0, 0] : [span, s];
      const hermite = far ? [1, 0, 0, 0] : [h00, h10, h01, h11];
      o.x = (hermite[0] * data[a + F_X] + hermite[1] * t * data[a + F_VX] + hermite[2] * data[b + F_X] + hermite[3] * t * data[b + F_VX]) * k;
      o.z = (hermite[0] * data[a + F_Z] + hermite[1] * t * data[a + F_VZ] + hermite[2] * data[b + F_Z] + hermite[3] * t * data[b + F_VZ]) * k;
      o.y = (data[a + F_Y] + (data[b + F_Y] - data[a + F_Y]) * u) * k;
      o.vx = data[a + F_VX] + (data[b + F_VX] - data[a + F_VX]) * u;
      o.vz = data[a + F_VZ] + (data[b + F_VZ] - data[a + F_VZ]) * u;
      // A mira faz a mesma curva, com o giro tirado dos vizinhos: um flick não vira uma sequência de retas.
      const yaw = data[a + F_YAW];
      const turn = wrap(data[b + F_YAW] - yaw);
      const [r0, r1] = [(wrap(yaw - data[p + F_YAW]) + turn) / 2, (turn + wrap(data[q + F_YAW] - data[b + F_YAW])) / 2];
      o.yaw = wrap(yaw + (far ? 0 : h10 * r0 + h01 * turn + h11 * r1));
      const [pa, pb] = [data[a + F_PITCH], data[b + F_PITCH]];
      const [g0, g1] = [(pb - data[p + F_PITCH]) / 2, (data[q + F_PITCH] - pa) / 2];
      o.pitch = far ? pa : h00 * pa + h10 * g0 + h01 * pb + h11 * g1;
      o.low = data[a + F_LOW] + (data[b + F_LOW] - data[a + F_LOW]) * u;
      const flags = data[a + F_FLAGS];
      o.air = (flags & ON_AIR) !== 0;
      o.scoped = (flags & SCOPED) !== 0;
      o.reloading = (flags & RELOADING) !== 0;
      o.blind = (flags & BLIND) !== 0;
      o.c4 = (flags & HAS_C4) !== 0;
      o.busy = (flags & ON_BOMB) !== 0;
      o.hand = HANDS[flags >> HAND_SHIFT];
      o.hp = data[a + F_HP];
      o.hidden = (flags & HIDDEN) !== 0;
    }
  }
}

const NONE: DemoEvent[] = [];
