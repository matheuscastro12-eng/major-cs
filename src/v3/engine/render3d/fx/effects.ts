// Efeitos de combate da qualidade alta: fumaça, fogo e explosão em volume dentro do pós (post.ts), partículas, pedaços soltos e
// marcas no mapa. Mesma API de `CombatEffects`, que segue sendo a versão simples de quem não tem alvo em ponto flutuante.
// Tudo sai de (o quê, onde, há quanto tempo): quem chega no meio do round encontra a cena como ela estaria.
import * as THREE from 'three';
import type { MapId, UtilityId, WeaponId } from '../../../types.ts';
import type { DemoEvent } from '../../cs/demo.ts';
import { FIRE_R, fireRadius } from '../../cs/nades.ts';
import { SPECS } from '../arsenal/specs.ts';
import { BulletTrails } from '../bulletTrails.ts';
import type { EffectsOptions, ShotOptions } from '../cs2Effects.ts';
import type { LightUniforms } from '../environment.ts';
import type { MeshRay } from '../meshRay.ts';
import type { PostPipeline } from '../post.ts';
import { seeded } from '../textures.ts';
import { barrelSmoke, bounceDust, breakBottle, burstC4, burstFlash, burstHe, ejectCasing, ember, fume, hiss, impact, muzzleBlast, ragFire, steam } from './bursts.ts';
import type { Kit } from './bursts.ts';
import { CloudField, firePower } from './clouds.ts';
import type { Fire } from './clouds.ts';
import { Debris } from './debris.ts';
import type { FloorTest } from './floorPatch.ts';
import { GroundRows } from './ground.ts';
import { EffectsLayer } from './layer.ts';
import { Marks } from './marks.ts';
import type { ScarKind } from './marks.ts';
import { Particles } from './particles.ts';
import { Pieces } from './pieces.ts';
import type { WallTest } from './roomFill.ts';
import { SMOKE_REACH, SMOKE_RISE } from './smokeShape.ts';
import { MapSurfaces } from './surfaces.ts';
import type { Lamp } from './volume.ts';

/** Granada no ar. `leg` muda a cada quique. */
export interface FlyingNade { id: number; at: THREE.Vector3; hot: boolean; kind?: UtilityId; leg?: number }

/** O que a cena da partida usa. As opcionais só existem na versão em volume. */
export interface MatchEffects {
  readonly group: THREE.Group;
  smokeAt(p: THREE.Vector3): number;
  veilAt(p: THREE.Vector3): number;
  setSmokes(list: { id: string; at: THREE.Vector3; age?: number; left?: number }[]): void;
  setFire(at: THREE.Vector3 | null): void;
  setFires(list: { id: string; at: THREE.Vector3; age?: number; left?: number }[]): void;
  setFlying(list: FlyingNade[]): void;
  reset(): void;
  shoot(from: THREE.Vector3, to: THREE.Vector3, options?: ShotOptions): void;
  toss(from: THREE.Vector3, to: THREE.Vector3, land: () => void, span?: number): void;
  flashbang(at: THREE.Vector3): void;
  /** `id` é o da granada, para as paredes em volta já terem sido medidas por `expect`. */
  explode(at: THREE.Vector3, scale?: number, id?: string): number;
  /** `dt` em segundos da partida. */
  update(dt: number, camera: THREE.Vector3): void;
  dispose(): void;
  /** Uma granada vai abrir ali daqui a `left` segundos, ou a C4: dá tempo de medir as paredes e o piso em volta. */
  expect?(id: string, at: THREE.Vector3, kind: 'smoke' | 'molotov' | 'he' | 'c4', left?: number): void;
  /** Quem monta o modelo de cada granada, para as que voam. */
  arm?(make: (kind: UtilityId) => THREE.Object3D): void;
  /** Depois de um salto na fita: refaz as marcas e os restos do que já tinha acontecido. */
  recall?(past: Iterable<DemoEvent>, clock: number): void;
  /** Tremor da explosão, por cima da câmera já posta. */
  shake?(camera: THREE.Camera): void;
}

/** Paredes da simulação, em metros. */
export interface SolidWorld {
  hit: WallTest;
  normal(x: number, y: number, z: number): { x: number; y: number; z: number };
}

export interface FieldOptions extends EffectsOptions {
  metre: number;
  mapId: MapId;
  sunLight: THREE.DirectionalLight;
  light: LightUniforms;
  fog: THREE.Fog;
  /** Sem ele vale a malha do mapa. */
  world: SolidWorld | null;
  /** Malha do mapa, na escala da cena: o que a câmera vê e onde a marca gruda. */
  ray: MeshRay;
  /** Pele de cada vértice do mapa, dois números (mapSkins.ts). */
  skin: ArrayLike<number>;
  /** Grupo das peças de cenário (dressing/scene.ts), se houver: bala e marca pegam nelas também. */
  dressing?: THREE.Object3D | null;
  /** O piso desenhado, na escala da cena. Sem ele vale a malha do mapa. */
  floor: { heightAt(x: number, z: number, lo: number, hi: number): number | null } | null;
}

/** Quanto além da nuvem a câmera ainda perde a vista, em metros. */
const VEIL_M: readonly [number, number] = [0.2, 1.3];
/** Pó de reboco e areia seca. */
const DUST = new THREE.Color(0.48, 0.4, 0.29);
const PARTICLES = 1800;
/** Por quadro, para marcas e restos que ainda faltam pôr. Depois de um salto na fita a tela já mudou de uma vez. */
const JOBS_MS = 2;
const JOBS_RUSH_MS = 14;
/** Alcance da mancha de cada estouro, em metros. */
const SCAR_R: Record<ScarKind, number> = { fire: FIRE_R, he: 2.4, c4: 7 };
/** Raio do furo de cada calibre, contando a lasca em volta, em metros. */
const HOLE_R = 0.085;
const HOLE_HEAVY_R = 0.135;
const holeRadius = (gun: WeaponId): number => (SPECS[gun].bolt ? HOLE_HEAVY_R : HOLE_R);
/** Brasas e bolas de fumaça quente por segundo, com o fogo cheio. */
const EMBERS = 26;
const FUMES = 8;
const STEAMS = 22;
/** Poça de luz em volta do fogo. */
const FIRE_LIGHT_M = 9;
const FIRE_LIGHT = 26;
const MUZZLE_LIGHTS = 2;
const MUZZLE_LIGHT_SECONDS = 0.085;

/** Cápsula de ferrolho só sai quando a mão puxa, este tempo depois do tiro. */
const BOLT_SECONDS = 0.55;
/** Em 1ª pessoa a arma na mão já mostra a cápsula saindo: a do mapa entra daqui para a frente, já caindo. */
const OWN_SHELL_SECONDS = 0.24;
/** Rajada: tiros do mesmo cano com menos que isto entre eles, até esta distância em metros. */
const BURST_GAP = 0.32;
const BURST_REACH_M = 1.4;
/** Granada em voo aparece um pouco maior que a de verdade, para dar para seguir. */
const NADE_SCALE = 1.45;
/** Segundos antes de abrir em que a fumaça já chia. */
const HISS_SECONDS = 0.55;
/** Bolas de fumaça por segundo do chiado, e labaredas por segundo do pano. */
const HISSES = 34;
const RAGS = 42;

/** Cano que atirou agora há pouco. */
interface Barrel { at: THREE.Vector3; last: number; shots: number }
interface Nade { body: THREE.Object3D; kind: UtilityId; leg: number; spin: THREE.Vector3; due: number }
interface Burst { at: THREE.Vector3; age: number; kind: 'he' | 'c4' | 'flash' }
/** Força da luz, alcance em metros e, na câmera, até onde treme e quanto. */
const BURSTS: Record<Burst['kind'], { power: number; range: number; hot: THREE.Color; cool: THREE.Color; fast: number; slow: number; shake: number; feel: number; settle: number }> = {
  he: { power: 420, range: 17, hot: new THREE.Color(1, 0.78, 0.5), cool: new THREE.Color(1, 0.36, 0.08), fast: 24, slow: 7, shake: 17, feel: 0.02, settle: 5.2 },
  c4: { power: 4200, range: 75, hot: new THREE.Color(1, 0.7, 0.4), cool: new THREE.Color(1, 0.38, 0.1), fast: 7, slow: 2.1, shake: 70, feel: 0.045, settle: 1.7 },
  flash: { power: 520, range: 20, hot: new THREE.Color(1, 1, 1), cool: new THREE.Color(0.8, 0.86, 1), fast: 26, slow: 14, shake: 0, feel: 0, settle: 9 },
};

/** Um fogo que já foi visto: o que falta de cada coisa que ele solta. */
interface Tended { ember: number; fume: number; steam: number }
interface Job { ready: () => boolean; run: () => void }

export class FieldEffects implements MatchEffects {
  readonly group = new THREE.Group();
  readonly layer: EffectsLayer;
  private readonly field: CloudField;
  private readonly ground: GroundRows;
  private readonly metre: number;
  private readonly surfaces: MapSurfaces;
  private readonly marks: Marks;
  private readonly trails: BulletTrails;
  private readonly kit: Kit;
  private readonly floorUnder: (x: number, y: number, z: number, drop: number) => number | null;
  private readonly rand = seeded(99);
  private readonly smokes: { x: number; y: number; z: number }[] = [];
  private readonly tended = new WeakMap<Fire, Tended>();
  private readonly bursts: Burst[] = [];
  private readonly jobs: Job[] = [];
  private rush = false;
  /** Força dos clarões para a exposição do momento (layer.ts). */
  private gain = 1;
  /** Impactos à espera da bala chegar. */
  private readonly arrivals: { wait: number; land: () => void }[] = [];
  private readonly thrown: { mesh: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number; span: number; arc: number; land: () => void }[] = [];
  private readonly flying = new Map<number, Nade>();
  /** Modelos já montados e parados, por tipo. */
  private readonly rack: Record<UtilityId, THREE.Object3D[]> = { smoke: [], flash: [], molotov: [], he: [] };
  private make: ((kind: UtilityId) => THREE.Object3D) | null = null;
  /** Segundos que faltam para cada fumaça em voo abrir. */
  private readonly opening = new Map<number, number>();
  private readonly barrels: Barrel[] = [];
  private readonly canGeometry = new THREE.CapsuleGeometry(0.035, 0.06, 4, 8);
  private readonly canMaterial = new THREE.MeshStandardMaterial({ color: 0x4d5a48, roughness: 0.6, metalness: 0.4 });
  private readonly bottleMaterial = new THREE.MeshStandardMaterial({ color: 0x7a3a12, roughness: 0.2, metalness: 0.1, emissive: 0xff7a1f, emissiveIntensity: 0.6 });
  // Luzes sempre na cena, com intensidade 0: ligar e desligar recompilaria os materiais.
  private readonly burstLight = new THREE.PointLight(0xffffff, 0, 30, 1.8);
  private readonly fireLight = new THREE.PointLight(0xffa45c, 0, 1, 1.7);
  private readonly muzzles: { light: THREE.PointLight; life: number; power: number }[];
  /** Os mesmos clarões, vistos de dentro da fumaça. */
  private readonly lamps: Lamp[] = [];

  constructor(renderer: THREE.WebGLRenderer, post: PostPipeline, options: FieldOptions) {
    const { metre, mapId, sunLight, light, fog, world, ray, skin, floor } = options;
    this.metre = metre;
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    const solid: WallTest = world ? (...line) => world.hit(...line) : (ax, ay, az, bx, by, bz) => ray.hit(a.set(ax, ay, az).multiplyScalar(metre), b.set(bx, by, bz).multiplyScalar(metre));
    const normal = world ? (x: number, y: number, z: number) => world.normal(x, y, z) : (x: number, y: number, z: number) => ray.normalTo(a.set(x, y, z).multiplyScalar(metre));
    const under: FloorTest = (x, z, lo, hi) => {
      if (floor) {
        const y = floor.heightAt(x * metre, z * metre, lo * metre, hi * metre);
        return y === null ? null : y / metre;
      }
      const t = ray.hit(a.set(x, hi, z).multiplyScalar(metre), b.set(x, lo, z).multiplyScalar(metre));
      return t === null ? null : hi + (lo - hi) * t;
    };
    this.floorUnder = (x, y, z, drop) => {
      const h = under(x / metre, z / metre, y / metre - drop, y / metre + 0.15);
      return h === null ? null : h * metre;
    };
    this.ground = new GroundRows(metre, under, solid);
    this.field = new CloudField(metre, solid, ray, this.ground);
    const dust = new THREE.Color(options.dust ?? DUST);
    this.layer = new EffectsLayer(renderer, { metre, sun: sunLight, light, fog, dust, ground: this.ground.texture }, this.field);
    post.attach(this.layer);
    const { particle } = this.layer;
    const pieces = new Pieces(options.dressing);
    this.surfaces = new MapSurfaces(ray, pieces, skin, mapId, metre);
    this.marks = new Marks(ray, pieces, metre, this.ground, particle);
    const chips = new Debris(solid, normal, metre, particle, this.rand);
    const dots = new Particles(PARTICLES, particle);
    this.layer.scene.add(dots.mesh);
    this.kit = { dots, chips, metre, rand: this.rand, now: 0, dust };
    this.trails = new BulletTrails(metre, 'high');
    this.fireLight.distance = FIRE_LIGHT_M * metre;
    this.muzzles = Array.from({ length: MUZZLE_LIGHTS }, () => ({ light: new THREE.PointLight(0xffb765, 0, 8 * metre, 1.6), life: 0, power: 0 }));
    this.group.name = 'combat';
    this.group.add(this.marks.group, chips.group, this.trails.group, this.burstLight, this.fireLight, ...this.muzzles.map((m) => m.light));
  }

  // ── Consulta ──
  smokeAt(p: THREE.Vector3): number { return this.field.densityAt(p); }

  veilAt(p: THREE.Vector3): number {
    let veil = 0;
    for (const s of this.smokes) {
      const d = Math.hypot(p.x - s.x, p.y - s.y - SMOKE_RISE * this.metre, p.z - s.z) / this.metre - SMOKE_REACH;
      veil = Math.max(veil, 1 - THREE.MathUtils.smoothstep(d, ...VEIL_M));
    }
    return veil;
  }

  // ── Estado contínuo ──
  expect(id: string, at: THREE.Vector3, kind: 'smoke' | 'molotov' | 'he' | 'c4', left = Infinity): void {
    if (kind === 'smoke') {
      this.field.expect(id, at);
      if (left < HISS_SECONDS) this.opening.set(Number(id), left);
    }
    else if (kind === 'molotov') this.ground.ask(id, at, FIRE_R);
    else {
      this.field.expect(id, at, kind);
      const floor = this.floorUnder(at.x, at.y, at.z, SCAR_R[kind]);
      if (floor !== null) this.ground.ask(id, FLOOR.set(at.x, floor, at.z), SCAR_R[kind]);
    }
  }

  setSmokes(list: { id: string; at: THREE.Vector3; age?: number; left?: number }[]): void {
    this.smokes.length = 0;
    for (const s of list) this.smokes.push(s.at);
    this.field.setSmokes(list);
  }

  setFire(at: THREE.Vector3 | null): void { this.setFires(at ? [{ id: 'fire', at }] : []); }
  setFires(list: { id: string; at: THREE.Vector3; age?: number; left?: number }[]): void { this.field.setFires(list); }

  arm(make: (kind: UtilityId) => THREE.Object3D): void { this.make = make; }

  /** Granada parada na prateleira, ou uma nova. Antes de os modelos chegarem vale uma cápsula lisa. */
  private takeNade(kind: UtilityId): THREE.Object3D {
    const kept = this.rack[kind].pop();
    if (kept) return kept;
    const body = this.make?.(kind) ?? new THREE.Mesh(this.canGeometry, kind === 'molotov' ? this.bottleMaterial : this.canMaterial);
    body.scale.setScalar(this.metre * NADE_SCALE);
    return body;
  }

  setFlying(list: FlyingNade[]): void {
    for (const [id, nade] of this.flying) {
      if (list.some((g) => g.id === id)) continue;
      nade.body.removeFromParent();
      this.rack[nade.kind].push(nade.body);
      this.flying.delete(id);
      this.opening.delete(id);
    }
    for (const { id, at, hot, kind = hot ? 'molotov' : 'smoke', leg = 0 } of list) {
      let nade = this.flying.get(id);
      if (!nade) {
        const body = this.takeNade(kind);
        body.rotation.set(id * 2.1, id * 0.7, id * 1.7);
        this.group.add(body);
        // A garrafa vai girando de ponta-cabeça; a lata, meio de lado.
        nade = { body, kind, leg, spin: kind === 'molotov' ? new THREE.Vector3(11, 0.6, 1.2) : new THREE.Vector3(9.5, 2.4, 5), due: 0 };
        this.flying.set(id, nade);
      } else if (nade.leg !== leg) {
        nade.leg = leg;
        // Bateu: levanta pó e sai girando para outro lado, mais devagar.
        nade.spin.set(nade.spin.y * 1.6 + 2, -nade.spin.z * 0.6, nade.spin.x * 0.55);
        bounceDust(this.kit, at);
      }
      nade.body.position.copy(at);
    }
  }

  /** Corta tudo na virada de round ou na troca de clipe. */
  reset(): void {
    this.layer.time = this.kit.now = 0;
    this.smokes.length = this.bursts.length = this.jobs.length = this.arrivals.length = 0;
    this.field.reset();
    this.marks.reset();
    this.trails.reset();
    this.kit.dots.reset();
    this.kit.chips.reset();
    this.setFlying([]);
    this.opening.clear();
    this.barrels.length = 0;
    this.thrown.forEach((t) => t.mesh.removeFromParent());
    this.thrown.length = 0;
    this.muzzles.forEach((m) => { m.life = m.light.intensity = 0; });
    this.burstLight.intensity = this.fireLight.intensity = 0;
    this.rush = true;
  }

  recall(past: Iterable<DemoEvent>, clock: number): void {
    const k = this.metre;
    for (const e of past) {
      const age = clock - e.t;
      if (e.k === 'shot') {
        if (e.to >= 0 || !(e.nx || e.ny || e.nz)) continue;
        const at = new THREE.Vector3(e.x + e.dx * e.d, e.y + e.dy * e.d, e.z + e.dz * e.d).multiplyScalar(k);
        const [normal, way] = [new THREE.Vector3(e.nx, e.ny, e.nz), new THREE.Vector3(e.dx, e.dy, e.dz)];
        const born = this.layer.time - age;
        this.jobs.push({ ready: READY, run: () => this.marks.hole(this.surfaces.strike(at, normal, way), holeRadius(e.gun), born) });
      } else if (e.k === 'explode') this.burst('c4', new THREE.Vector3(e.x, e.y, e.z).multiplyScalar(k), 'c4', age);
      else if (e.k === 'pop' && e.kind === 'he') this.burst('he', new THREE.Vector3(e.x, e.y, e.z).multiplyScalar(k), String(e.id), age);
      else if (e.k === 'pop' && e.kind === 'molotov' && e.ends > e.t && e.ends <= clock) {
        // O fogo já apagou; ficou a mancha.
        const at = new THREE.Vector3(e.x, e.y, e.z).multiplyScalar(k);
        this.scorch('fire', String(e.id), at, age);
      }
    }
  }

  /** Põe a mancha quando o piso em volta estiver medido. `at` é o chão. */
  private scorch(kind: ScarKind, id: string, at: THREE.Vector3, age: number): void {
    const row = this.ground.ask(id, at, SCAR_R[kind]);
    const born = this.layer.time - age;
    const spot = at.clone();
    this.jobs.push({ ready: () => this.ground.done(row), run: () => this.marks.scar(kind, spot, SCAR_R[kind], row, this.ground.ready(row), born) });
  }

  private work(): void {
    if (!this.jobs.length) { this.rush = false; return; }
    const until = performance.now() + (this.rush ? JOBS_RUSH_MS : JOBS_MS);
    for (let i = 0; i < this.jobs.length;) {
      if (!this.jobs[i].ready()) { i++; continue; }
      this.jobs.splice(i, 1)[0].run();
      if (performance.now() > until) return;
    }
  }

  // ── Eventos ──
  shoot(from: THREE.Vector3, to: THREE.Vector3, options: ShotOptions = {}): void {
    const { muzzle = true, light = true, flash = 1, heavy = false, hit = false, normal, gun } = options;
    const m = this.metre;
    this.field.pierce(from, to, heavy);
    const wait = this.trails.fire(from, to, heavy, !muzzle);
    const way = to.clone().sub(from).normalize();
    if (muzzle) {
      muzzleBlast(this.kit, from, way, flash);
      this.heat(from);
    }
    const window = gun && SPECS[gun].eject;
    if (window) {
      const spec = SPECS[gun];
      // Da boca do cano para trás até a janela por onde a cápsula sai.
      const back = ((spec.muzzle[1] - window[1]) / 100) * m;
      ejectCasing(this.kit, SPOT.copy(from).addScaledVector(way, -back), way, spec.bolt ? 'sniper' : spec.hands.stock ? 'rifle' : 'pistol', (spec.bolt ? BOLT_SECONDS : 0) - (muzzle ? 0 : OWN_SHELL_SECONDS));
    }
    if (light) {
      const slot = this.muzzles.reduce((a, b) => (b.life < a.life ? b : a));
      // Um palmo à frente e acima do cano, para a luz pegar na parede e não dentro da arma.
      slot.light.position.set(from.x + way.x * 0.4 * m, from.y + 0.25 * m, from.z + way.z * 0.4 * m);
      slot.life = 1;
      slot.power = (muzzle ? 9 : 2.2) * (0.25 + 0.75 * Math.min(1.4, flash));
    }
    const end = to.clone();
    this.arrivals.push({ wait, land: () => {
      // Bala em corpo é de bodyHit.ts.
      if (normal && !hit) {
        const strike = this.surfaces.strike(end, normal, way);
        this.marks.hole(strike, heavy ? HOLE_HEAVY_R : HOLE_R, this.layer.time);
        impact(this.kit, strike, way, heavy ? 2 : 1, 0);
      }
      options.landed?.();
    } });
  }

  /** Conta os tiros de cada cano: quando ele para, a fumaça sobe. */
  private heat(at: THREE.Vector3): void {
    const { now } = this.kit;
    let barrel = this.barrels.find((b) => now - b.last < BURST_GAP && b.at.distanceTo(at) < BURST_REACH_M * this.metre);
    if (!barrel) this.barrels.push((barrel = { at: new THREE.Vector3(), last: now, shots: 0 }));
    barrel.at.copy(at);
    barrel.last = now;
    barrel.shots++;
  }

  private cool(now: number): void {
    for (let i = this.barrels.length - 1; i >= 0; i--) {
      const b = this.barrels[i];
      if (now - b.last < BURST_GAP) continue;
      this.barrels.splice(i, 1);
      if (b.shots > 1) barrelSmoke(this.kit, b.at, Math.min(1, 0.35 + b.shots * 0.13));
    }
  }

  /** Giro, chiado da fumaça que vai abrir e pano aceso do molotov. */
  private fly(dt: number): void {
    for (const [id, nade] of this.flying) {
      const { body, spin } = nade;
      body.rotation.x += dt * spin.x;
      body.rotation.y += dt * spin.y;
      body.rotation.z += dt * spin.z;
      const left = this.opening.get(id);
      const rate = nade.kind === 'molotov' ? RAGS : left !== undefined ? HISSES : 0;
      if (!rate) continue;
      nade.due = Math.min(6, nade.due + dt * rate);
      for (; nade.due >= 1; nade.due--) {
        if (nade.kind !== 'molotov') { hiss(this.kit, body.position, 1 - left! / HISS_SECONDS); continue; }
        // O pano fica na boca da garrafa, que roda com ela.
        ragFire(this.kit, SPOT.set(0, 0.12, 0).applyEuler(body.rotation).multiplyScalar(body.scale.x).add(body.position));
      }
    }
  }

  toss(from: THREE.Vector3, to: THREE.Vector3, land: () => void, span = 0.9): void {
    const mesh = new THREE.Mesh(this.canGeometry, this.canMaterial);
    mesh.scale.setScalar(this.metre * 1.6);
    this.group.add(mesh);
    this.thrown.push({ mesh, from: from.clone(), to: to.clone(), t: 0, span, arc: Math.min(5, 1.2 + from.distanceTo(to) * 0.12), land });
  }

  flashbang(at: THREE.Vector3): void {
    this.bursts.push({ at: at.clone(), age: 0, kind: 'flash' });
    burstFlash(this.kit, at, 0);
  }

  explode(at: THREE.Vector3, scale = 1, id?: string): number { return this.burst(scale > 2 ? 'c4' : 'he', at, id, 0); }

  private burst(kind: 'he' | 'c4', at: THREE.Vector3, id: string | undefined, age: number): number {
    const floor = this.floorUnder(at.x, at.y, at.z, SCAR_R[kind]);
    if (age < 6) this.bursts.push({ at: at.clone(), age, kind });
    (kind === 'he' ? burstHe : burstC4)(this.kit, at, floor ?? at.y - 9 * this.metre, age);
    if (floor !== null) this.scorch(kind, id ?? `${kind}${at.x.toFixed(2)},${at.z.toFixed(2)}`, FLOOR.set(at.x, floor, at.z), age);
    return this.field.burst(kind, at, age, id, floor === null ? 99 : (at.y - floor) / this.metre);
  }

  // ── Quadro a quadro ──
  update(dt: number, camera: THREE.Vector3): void {
    const now = (this.layer.time += dt);
    this.kit.now = now;
    this.field.update(dt);
    this.field.look(camera, dt);
    for (let i = this.arrivals.length - 1; i >= 0; i--) {
      const a = this.arrivals[i];
      a.wait -= dt;
      if (a.wait > 0) continue;
      this.arrivals.splice(i, 1);
      a.land();
    }
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i];
      g.t = Math.min(1, g.t + dt / g.span);
      g.mesh.position.lerpVectors(g.from, g.to, g.t);
      g.mesh.position.y += Math.sin(g.t * Math.PI) * g.arc;
      g.mesh.rotation.x += dt * 13;
      g.mesh.rotation.z += dt * 7;
      if (g.t < 1) continue;
      g.mesh.removeFromParent();
      this.thrown.splice(i, 1);
      g.land();
    }
    this.fly(dt);
    this.cool(now);
    this.work();
    this.lamps.length = 0;
    this.gain = this.layer.gain;
    this.lightBursts(dt);
    this.tendFires(dt, camera);
    for (const slot of this.muzzles) {
      slot.light.intensity = slot.power * this.gain * slot.life ** 1.5;
      if (slot.life > 0) this.lamps.push({ at: slot.light.position, color: LAMPS[this.lamps.length % LAMPS.length].copy(slot.light.color).multiplyScalar(slot.light.intensity * 0.55), fall: 0.5 });
      slot.life = Math.max(0, slot.life - dt / MUZZLE_LIGHT_SECONDS);
    }
    this.trails.update(dt);
    this.kit.chips.update(now);
    this.kit.dots.update(now);
    this.layer.light(this.lamps);
    this.layer.tick(camera);
  }

  /** Uma luz para o estouro mais forte do momento; de dentro da fumaça, todos aparecem. */
  private lightBursts(dt: number): void {
    const { burstLight, metre: m } = this;
    burstLight.intensity = 0;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      const { power, range, hot, cool, fast, slow, settle } = BURSTS[b.kind];
      const quick = Math.exp(-b.age * fast);
      const now = power * this.gain * (quick + 0.3 * Math.exp(-b.age * slow));
      if (now > burstLight.intensity) {
        burstLight.intensity = now;
        burstLight.distance = range * m;
        burstLight.color.lerpColors(cool, hot, quick);
        burstLight.position.copy(b.at);
        burstLight.position.y += (b.kind === 'c4' ? 3 : 0.45) * m;
      }
      if (now > power * 0.01) this.lamps.push({ at: b.at, color: LAMPS[this.lamps.length % LAMPS.length].lerpColors(cool, hot, quick).multiplyScalar(now * 0.16), fall: 0.38 });
      b.age += dt;
      if (b.age * settle > 7) this.bursts.splice(i, 1);
    }
  }

  /** Brasa, fumaça quente, vapor e luz de cada fogo aceso. */
  private tendFires(dt: number, camera: THREE.Vector3): void {
    const { kit, metre: m } = this;
    const { now } = kit;
    let lit: Fire | null = null;
    let nearest = Infinity;
    for (const f of this.field.burning) {
      const power = firePower(f.age, f.left, f.wet);
      let t = this.tended.get(f);
      if (!t) {
        this.tended.set(f, (t = { ember: 0, fume: 0, steam: 0 }));
        breakBottle(kit, f.at, f.age);
        this.scorch('fire', f.id, f.at, f.age);
        // Quem chega no meio já encontra brasa e fumaça no ar.
        t.ember = EMBERS * Math.min(1.4, f.age) * power;
        t.fume = FUMES * Math.min(2.6, f.age) * power;
        this.shed(f, t, power, true);
      }
      t.ember += dt * EMBERS * power;
      t.fume += dt * FUMES * power;
      // Vapor só enquanto a água, aqui a fumaça, vence o fogo.
      if (f.wet > 0.02 && f.wet < 0.98 && f.left > 0) t.steam += dt * STEAMS;
      this.shed(f, t, power, false);
      const d = f.at.distanceToSquared(camera);
      if (power > 0.02 && d < nearest) [lit, nearest] = [f, d];
      if (power > 0.02 && this.lamps.length < 4) this.lamps.push({ at: LAMP_AT[this.lamps.length].copy(f.at).setY(f.at.y + 0.6 * m), color: LAMPS[this.lamps.length % LAMPS.length].setRGB(1, 0.3, 0.05).multiplyScalar(3.4 * this.gain * power * (0.85 + 0.15 * Math.sin(now * 19 + f.slot))), fall: 0.42 });
    }
    // Uma luz só para todos os fogos, no mais perto da câmera: cada luz a mais pesa em todo material da cena.
    if (!lit) { this.fireLight.intensity = 0; return; }
    const beat = (rate: number, shift = 0) => Math.sin(now * rate + lit.slot * 2.1 + shift);
    this.fireLight.position.set(lit.at.x + 0.3 * beat(9.7) * m, lit.at.y + (0.95 + 0.14 * beat(13, 1)) * m, lit.at.z + 0.3 * beat(8.3, 2) * m);
    this.fireLight.intensity = FIRE_LIGHT * this.gain * firePower(lit.age, lit.left, lit.wet) * (1 + 0.14 * beat(17) + 0.1 * beat(29, 1) + 0.09 * beat(47, 2)) * m ** 1.7 * (1 + 1.6 * Math.exp(-lit.age * 5));
  }

  /** Solta o que está em conta. `spread`: com idades sorteadas, como se já viesse soltando antes. */
  private shed(f: Fire, t: Tended, power: number, spread: boolean): void {
    if (t.ember < 1 && t.fume < 1 && t.steam < 1) return;
    const { kit, rand, metre: m } = this;
    const patch = this.ground.ready(f.row);
    const reach = fireRadius(0, f.age);
    const spot = (): THREE.Vector3 | null => {
      const a = rand() * 6.283;
      const r = Math.sqrt(rand()) * reach * 0.92;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      return patch.wayAt(x, z) > reach ? null : SPOT.set(f.at.x + x * m, f.at.y + patch.heightAt(x, z) * m, f.at.z + z * m);
    };
    for (; t.ember >= 1; t.ember--) { const p = spot(); if (p) ember(kit, p.x, p.y + (0.15 + rand() * 0.5) * m, p.z, power, spread ? rand() * 1.4 : 0); }
    for (; t.fume >= 1; t.fume--) { const p = spot(); if (p) fume(kit, p.x, p.y + (1.1 + rand() * 0.5) * m, p.z, power, spread ? rand() * 2.6 : 0); }
    for (; t.steam >= 1; t.steam--) { const p = spot(); if (p) steam(kit, p.x, p.y + 0.15 * m, p.z, 0); }
  }

  shake(camera: THREE.Camera): void {
    for (const b of this.bursts) {
      const { shake, feel, settle } = BURSTS[b.kind];
      if (!shake) continue;
      const near = Math.max(0, 1 - b.at.distanceTo(camera.position) / (shake * this.metre));
      // A onda chega na velocidade do som.
      const t = b.age - (b.at.distanceTo(camera.position) / this.metre) / 340;
      if (near <= 0 || t < 0) continue;
      const k = feel * near * near * Math.exp(-t * settle);
      if (k < 1e-4) continue;
      const wave = (rate: number, shift: number) => Math.sin(t * rate + shift) * 0.65 + Math.sin(t * rate * 1.73 + shift * 2.3) * 0.35;
      camera.rotateX(k * wave(41, 0.4));
      camera.rotateY(k * 0.7 * wave(33, 2.1));
      camera.rotateZ(k * 0.9 * wave(27, 4));
      camera.position.y += k * 0.9 * this.metre * wave(37, 1.2);
    }
    camera.updateMatrixWorld();
  }

  dispose(): void {
    this.reset();
    this.layer.dispose();
    this.ground.dispose();
    this.marks.dispose();
    this.trails.dispose();
    this.kit.dots.dispose();
    this.kit.chips.dispose();
    [this.canGeometry, this.canMaterial, this.bottleMaterial].forEach((x) => x.dispose());
  }
}

const READY = () => true;
const FLOOR = new THREE.Vector3();
const SPOT = new THREE.Vector3();
const LAMPS = Array.from({ length: 8 }, () => new THREE.Color());
const LAMP_AT = Array.from({ length: 8 }, () => new THREE.Vector3());
