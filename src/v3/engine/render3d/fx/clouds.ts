// As nuvens do round: fumaças de granada, fogos, explosões, buracos e túneis. Só estado e idade, sem placa de vídeo:
// `frames()` diz como cada uma está agora, e volume.ts desenha. Quem chega no meio do round recebe a idade pronta.
import * as THREE from 'three';
import { FIRE_R, fireRadius } from '../../cs/nades.ts';
import type { MeshRay } from '../meshRay.ts';
import { BLAST, blastFrame } from './blastShader.ts';
import type { BlastKind } from './blastShader.ts';
import { FIRE_RISE } from './fireShader.ts';
import type { GroundRows } from './ground.ts';
import { RoomFill } from './roomFill.ts';
import type { WallTest } from './roomFill.ts';
import { clearance, cloudDensity, HOLE_REACH, HOLE_SECONDS, holeRadius, SMOKE_CLOSE, SMOKE_NO_END, SMOKE_R, SMOKE_REACH, SMOKE_TAIL, smokeReach, smokeShape, TUNNEL_SECONDS, tunnelRadius } from './smokeShape.ts';
import type { Ball, Cloud, Hole, SmokeShape, Tunnel } from './smokeShape.ts';
import { emptyCloud, MAX_CLOUDS, MAX_HOLES, MAX_TUNNELS } from './volume.ts';
import type { CloudFrame } from './volume.ts';

/** Altura de onde a fumaça sai: um palmo do chão, para o primeiro raio não nascer dentro do piso. */
const SPOUT = 0.35;
/** Tempo por quadro para encher as grades de quem ainda vai abrir. */
const FILL_BUDGET_MS = 1.6;
/** Depois de um salto na fita a nuvem já está aberta: a grade dela tem pressa. */
const RUSH_BUDGET_MS = 10;
/** Grades de fumaças que já passaram, para quem volta a fita. */
const FILLS_KEPT = 24;
/** Pontos de cada nuvem conferidos por quadro, e por quanto tempo vale ter visto um deles. */
const LOOKS = 5;
const LOOK_SECONDS = 0.4;
/** Mais perto que isto, em alcances da nuvem, ela é desenhada sempre. */
const LOOK_NEAR = 1.3;

/** Cinza da fumaça: quanto da luz ela devolve. */
const SMOKE_GREY = 0.62;

/** O que decide se a nuvem é desenhada: segundos desde que algum ponto dela apareceu para a câmera. */
interface Seen { unseen: number; slot: number; readonly at: THREE.Vector3; age: number }
interface Smoke extends Seen { type: 'smoke'; id: string; left: number; listed: boolean; fill: RoomFill | null; shape: SmokeShape }
/** `drop`: metros até o chão; `seed`: sorteio do desenho, sempre o mesmo para o mesmo lugar. */
interface Blast extends Seen { type: 'blast'; kind: BlastKind; fill: RoomFill | null; drop: number; seed: number }
/** `wet` é quanto a fumaça já apagou dele. */
export interface Fire extends Seen { type: 'fire'; id: string; left: number; listed: boolean; row: number; wet: number }

/** O fogo leva isto para morrer, e a fumaça quente dele ainda sobe por mais um tempo. */
const FIRE_CLOSE = 1.3;
const FIRE_TAIL = 1.6;
/** A fumaça que cai em cima apaga o fogo neste tempo, contado de quando ela já cobre o chão. */
const DOUSE_SECONDS = 0.9;
const DOUSE_AFTER = 0.3;

/** Força do fogo, de 0 a 1: pega num instante, morre no fim e some debaixo da fumaça. */
export const firePower = (age: number, left: number, wet: number): number => Math.min(1, 0.25 + age / 0.22) * THREE.MathUtils.smoothstep(left, 0, FIRE_CLOSE) * (1 - wet);

export class CloudField {
  private readonly metre: number;
  private readonly wall: WallTest | null;
  private readonly ray: MeshRay | null;
  private readonly ground: GroundRows | null;
  private rush = true;
  private looks = 0;
  private readonly smokes = new Map<string, Smoke>();
  private readonly fires = new Map<string, Fire>();
  private readonly blasts: Blast[] = [];
  private readonly holes: { at: THREE.Vector3; age: number }[] = [];
  private readonly tunnels: { a: THREE.Vector3; b: THREE.Vector3; age: number; heavy: boolean }[] = [];
  /** Grades prontas ou em andamento, na ordem em que foram pedidas. */
  private readonly fills = new Map<string, RoomFill>();
  private readonly slots: (Smoke | Blast | Fire | null)[] = Array.from({ length: MAX_CLOUDS }, () => null);
  private readonly out: (CloudFrame | null)[] = Array.from({ length: MAX_CLOUDS }, () => null);
  private readonly pool = Array.from({ length: MAX_CLOUDS }, emptyCloud);

  /** `wall` em metros, para as grades; `ray` na escala da cena, para saber o que a câmera vê. */
  constructor(metre: number, wall: WallTest | null, ray: MeshRay | null = null, ground: GroundRows | null = null) {
    this.metre = metre;
    this.wall = wall;
    this.ray = ray;
    this.ground = ground;
  }

  get smokeCount(): number { return this.smokes.size; }
  get blastCount(): number { return this.blasts.length; }
  get tunnelCount(): number { return this.tunnels.length; }
  get holeCount(): number { return this.holes.length; }

  // ── Grade de paredes ──
  /** Pede a grade de uma nuvem que está para abrir em `at` (chão, na cena). Pode ser chamada todo quadro. */
  expect(id: string, at: THREE.Vector3Like, kind: 'smoke' | BlastKind = 'smoke'): RoomFill | null {
    if (!this.wall) return null;
    const known = this.fills.get(id);
    if (known) return known;
    const [reach, rise] = kind === 'smoke' ? [SMOKE_REACH, 1.4] : [BLAST[kind].reach, BLAST[kind].rise];
    const [x, y, z] = [at.x / this.metre, at.y / this.metre, at.z / this.metre];
    const fill = new RoomFill(this.wall, { x, y: y + rise, z }, { x, y: y + SPOUT, z }, reach);
    this.fills.set(id, fill);
    if (this.fills.size > FILLS_KEPT) for (const [key, old] of this.fills) {
      if (old.done && ![...this.smokes.values()].some((s) => s.fill === old)) { this.fills.delete(key); break; }
    }
    return fill;
  }

  /** Adianta as grades pendentes por no máximo `budget` ms; primeiro as de quem já está na tela. */
  private work(budget: number): void {
    const until = performance.now() + (this.rush ? Math.max(budget, RUSH_BUDGET_MS) : budget);
    const late = () => performance.now() > until;
    for (const s of this.smokes.values()) if (s.fill && !s.fill.done && !s.fill.run(late)) return;
    this.rush = false;
    for (const f of this.fills.values()) if (!f.done && !f.run(late)) return;
    this.ground?.work(late);
  }

  // ── Estado vindo da simulação ──
  setSmokes(list: readonly { id: string; at: THREE.Vector3Like; age?: number; left?: number }[]): void {
    for (const s of this.smokes.values()) s.listed = false;
    for (const { id, at, age, left } of list) {
      let s = this.smokes.get(id);
      if (!s || (!s.listed && s.left < 0 && age !== undefined && age < s.age)) {
        const slot = this.take();
        if (slot < 0) continue;
        s = { type: 'smoke', id, at: new THREE.Vector3(at.x, at.y, at.z), age: age ?? 0, left: left ?? SMOKE_NO_END, slot, listed: true, fill: this.expect(`${id}`, at), shape: smokeShape(0, SMOKE_NO_END), unseen: 0 };
        this.smokes.set(id, s);
        this.slots[slot] = s;
      }
      s.listed = true;
      if (age !== undefined) s.age = age;
      s.left = left ?? SMOKE_NO_END;
    }
    // Quem sumiu da lista sem dizer quando acabava se desfaz a partir de agora.
    for (const s of this.smokes.values()) if (!s.listed && s.left > SMOKE_CLOSE) s.left = SMOKE_CLOSE;
  }

  setFires(list: readonly { id: string; at: THREE.Vector3Like; age?: number; left?: number }[]): void {
    for (const f of this.fires.values()) f.listed = false;
    for (const { id, at, age, left } of list) {
      let f = this.fires.get(id);
      if (!f || (!f.listed && f.left < 0 && age !== undefined && age < f.age)) {
        const slot = this.take();
        if (slot < 0) continue;
        f = { type: 'fire', id, at: new THREE.Vector3(at.x, at.y, at.z), age: age ?? 0, left: left ?? SMOKE_NO_END, slot, listed: true, row: this.ground?.ask(id, at, FIRE_R) ?? 0, wet: 0, unseen: 0 };
        this.fires.set(id, f);
        this.slots[slot] = f;
      }
      f.listed = true;
      if (age !== undefined) f.age = age;
      f.left = left ?? SMOKE_NO_END;
      f.wet = this.doused(f);
    }
    for (const f of this.fires.values()) if (!f.listed && f.left > FIRE_CLOSE) f.left = FIRE_CLOSE;
  }

  /** Quanto a fumaça por cima já apagou, 0..1. Sai das idades: vale também para quem chega no meio. */
  private doused(f: Fire): number {
    let wet = 0;
    for (const s of this.smokes.values()) {
      if (Math.hypot(s.at.x - f.at.x, s.at.z - f.at.z) >= SMOKE_R * this.metre || Math.abs(s.at.y - f.at.y) > 2.5 * this.metre) continue;
      wet = Math.max(wet, THREE.MathUtils.smoothstep(Math.min(f.age, s.age - DOUSE_AFTER), 0, DOUSE_SECONDS));
    }
    return wet;
  }

  /** Os fogos acesos agora. */
  get burning(): Iterable<Fire> { return this.fires.values(); }

  /** Vaga livre; sem nenhuma, a explosão mais velha cede a dela. */
  private take(): number {
    const free = this.slots.indexOf(null);
    if (free >= 0) return free;
    const old = this.blasts.shift();
    if (!old) return -1;
    this.slots[old.slot] = null;
    return old.slot;
  }

  /** Explosão em `at`, a `drop` metros do chão. Devolve quantas fumaças ela rasgou. */
  burst(kind: BlastKind, at: THREE.Vector3Like, age = 0, id?: string, drop = 0): number {
    if (age < BLAST[kind].seconds) {
      const slot = this.take();
      if (slot >= 0) {
        const fill = id ? this.expect(id, at, kind) : null;
        const seed = Math.abs(Math.sin(at.x * 12.9898 + at.z * 78.233) * 43758.5453) % 1;
        const blast: Blast = { type: 'blast', kind, at: new THREE.Vector3(at.x, at.y, at.z), age, slot, fill, unseen: 0, drop, seed };
        this.blasts.push(blast);
        this.slots[slot] = blast;
      }
    }
    if (age >= HOLE_SECONDS) return 0;
    const torn = [...this.smokes.values()].filter((s) => Math.hypot(s.at.x - at.x, s.at.y + 1.4 * this.metre - at.y, s.at.z - at.z) < HOLE_REACH * this.metre).length;
    if (torn) {
      this.holes.push({ at: new THREE.Vector3(at.x, at.y + 0.3 * this.metre, at.z), age });
      if (this.holes.length > MAX_HOLES) this.holes.shift();
    }
    return torn;
  }

  /** Bala de `a` a `b`: fura as fumaças no caminho. */
  pierce(a: THREE.Vector3Like, b: THREE.Vector3Like, heavy = false, age = 0): boolean {
    if (age >= TUNNEL_SECONDS || !this.smokes.size) return false;
    const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    const reach = SMOKE_REACH * this.metre;
    for (const s of this.smokes.values()) {
      const [ox, oy, oz] = [s.at.x - a.x, s.at.y + 1.4 * this.metre - a.y, s.at.z - a.z];
      const t = THREE.MathUtils.clamp((ox * dx + oy * dy + oz * dz) / l2, 0, 1);
      if (Math.hypot(ox - dx * t, oy - dy * t, oz - dz * t) > reach) continue;
      this.tunnels.push({ a: new THREE.Vector3(a.x, a.y, a.z), b: new THREE.Vector3(b.x, b.y, b.z), age, heavy });
      if (this.tunnels.length > MAX_TUNNELS) this.tunnels.shift();
      return true;
    }
    return false;
  }

  update(dt: number, budget = FILL_BUDGET_MS): void {
    for (const s of this.smokes.values()) {
      s.age += dt;
      s.left -= dt;
      if (s.listed || s.left > -SMOKE_TAIL) continue;
      this.smokes.delete(s.id);
      this.slots[s.slot] = null;
    }
    for (const f of this.fires.values()) {
      f.age += dt;
      f.left -= dt;
      if (f.listed || f.left > -FIRE_TAIL) continue;
      this.fires.delete(f.id);
      this.slots[f.slot] = null;
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.age += dt;
      if (b.age < BLAST[b.kind].seconds) continue;
      this.blasts.splice(i, 1);
      this.slots[b.slot] = null;
    }
    for (const list of [this.holes, this.tunnels]) for (const h of list) h.age += dt;
    while (this.holes.length && this.holes[0].age >= HOLE_SECONDS) this.holes.shift();
    while (this.tunnels.length && this.tunnels[0].age >= TUNNEL_SECONDS) this.tunnels.shift();
    if (this.wall || this.ground) this.work(budget);
  }

  /** Quem está inteiro atrás de parede não gasta placa. Sorteia uns pontos de cada nuvem por quadro e guarda a resposta um instante. */
  look(eye: THREE.Vector3, dt: number): void {
    const { ray, metre } = this;
    if (!ray) return;
    for (const own of this.slots) {
      if (!own) continue;
      const reach = own.type === 'blast' ? BLAST[own.kind].reach : own.type === 'fire' ? FIRE_R : SMOKE_REACH;
      const rise = own.type === 'smoke' ? 1.4 : reach * 0.25;
      own.unseen += dt;
      const [dx, dy, dz] = [eye.x - own.at.x, eye.y - own.at.y - rise * metre, eye.z - own.at.z];
      if (Math.hypot(dx, dy, dz) < reach * LOOK_NEAR * metre) { own.unseen = 0; continue; }
      for (let i = 0; i < LOOKS && own.unseen > 0; i++) {
        // Sequência que cobre a esfera por igual, com mais pontos na beirada: é ela que aparece primeiro numa quina.
        const n = ++this.looks;
        const h = ((n * 0.7548776662) % 1) * 1.6 - 0.6;
        const a = n * 2.3999632;
        const r = reach * (0.45 + 0.5 * Math.sqrt((n * 0.5698402909) % 1)) * metre;
        const flat = Math.sqrt(Math.max(0, 1 - h * h)) * r;
        PROBE.set(own.at.x + Math.cos(a) * flat, own.at.y + rise * metre + h * r, own.at.z + Math.sin(a) * flat);
        if (ray.hit(eye, PROBE) === null) own.unseen = 0;
      }
    }
  }

  /** As nuvens deste quadro, uma por vaga, prontas para volume.ts. */
  frames(holes: THREE.Vector4[], tunnelA: THREE.Vector4[], tunnelB: THREE.Vector4[]): readonly (CloudFrame | null)[] {
    const { metre } = this;
    this.holes.forEach((h, i) => holes[i].set(h.at.x, h.at.y, h.at.z, holeRadius(h.age)));
    this.tunnels.forEach((t, i) => {
      tunnelA[i].set(t.a.x, t.a.y, t.a.z, tunnelRadius(t.age, t.heavy));
      tunnelB[i].set(t.b.x, t.b.y, t.b.z, 0);
    });
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const own = this.slots[i];
      if (!own) { this.out[i] = null; continue; }
      const frame = this.pool[i];
      frame.fill = own.type === 'fire' ? null : own.fill;
      frame.hidden = own.unseen > LOOK_SECONDS;
      frame.kind = own.type;
      if (own.type === 'fire') {
        frame.at.copy(own.at);
        frame.at.y += FIRE_RISE * metre;
        // Fogo não faz sombra, e a bola que o contém passa da chama mais alta.
        frame.shade = 0;
        frame.reach = 4.1;
        const patch = this.ground!.ready(own.row);
        const power = firePower(own.age, own.left, own.wet);
        frame.shape.set(fireRadius(0, own.age), power, own.age, own.slot);
        frame.more.set(own.row, patch.half, Math.min(1, own.age / 0.8) * THREE.MathUtils.clamp(1 + own.left / FIRE_TAIL, 0, 1), Math.exp(-own.age * 4.5));
        frame.plume.set(patch.low, patch.high, 0, 0);
      } else if (own.type === 'blast') {
        frame.at.copy(own.at);
        frame.look.set(own.age, BLAST[own.kind].size, own.seed);
        blastFrame(own.kind, own.age, own.drop, frame);
      } else {
        const s = smokeShape(own.age, own.left, own.shape);
        frame.at.copy(own.at);
        frame.at.y += s.rise * metre;
        frame.reach = Math.max(0.3, smokeReach(s));
        frame.shade = s.core;
        frame.look.setScalar(SMOKE_GREY);
        frame.shape.set(s.core, s.edge, s.wisp, own.age);
        const torn = this.holes.some((h) => h.at.distanceTo(frame.at) < HOLE_REACH * metre);
        frame.more.set(torn ? this.holes.length : 0, this.tunnels.length, 0, THREE.MathUtils.clamp((SMOKE_CLOSE - own.left) / (SMOKE_CLOSE + SMOKE_TAIL), 0, 1));
      }
      this.out[i] = frame;
    }
    return this.out;
  }

  // ── Consulta, com a mesma forma que a tela desenha ──
  private clouds(): Cloud[] {
    return [...this.smokes.values()].map((s) => {
      smokeShape(s.age, s.left, s.shape);
      return { x: s.at.x / this.metre, y: s.at.y / this.metre + s.shape.rise, z: s.at.z / this.metre, shape: s.shape, open: s.fill?.done ? (x: number, y: number, z: number) => s.fill!.open(x, y, z) : undefined };
    });
  }

  private live(): [Hole[], Tunnel[]] {
    const at = (p: THREE.Vector3): Ball => ({ x: p.x / this.metre, y: p.y / this.metre, z: p.z / this.metre });
    return [this.holes.map((h) => ({ ...at(h.at), r: holeRadius(h.age) })), this.tunnels.map((t) => ({ a: at(t.a), b: at(t.b), r: tunnelRadius(t.age, t.heavy) }))];
  }

  /** 0..1: densidade em volta do ponto. */
  densityAt(p: THREE.Vector3Like): number {
    if (!this.smokes.size) return 0;
    const at = { x: p.x / this.metre, y: p.y / this.metre, z: p.z / this.metre };
    const [holes] = this.live();
    return this.clouds().reduce((most, c) => Math.max(most, cloudDensity(c, at, 0.45, holes)), 0);
  }

  /** Quanto passa de luz entre dois pontos da cena, 1 = livre. */
  clearance(a: THREE.Vector3Like, b: THREE.Vector3Like): number {
    if (!this.smokes.size) return 1;
    const k = 1 / this.metre;
    return clearance(this.clouds(), { x: a.x * k, y: a.y * k, z: a.z * k }, { x: b.x * k, y: b.y * k, z: b.z * k }, 0.45, this.live()[0]);
  }

  reset(): void {
    this.rush = true;
    this.smokes.clear();
    this.fires.clear();
    // O id das granadas recomeça a cada round: a grade antiga é de outro lugar do mapa.
    this.fills.clear();
    this.ground?.reset();
    this.blasts.length = this.holes.length = this.tunnels.length = 0;
    this.slots.fill(null);
  }
}

const PROBE = new THREE.Vector3();
