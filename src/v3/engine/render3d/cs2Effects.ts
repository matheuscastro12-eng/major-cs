// Atmosfera e combate: smoke, flash, molotov, HE, tracers, grafites e a lente de tela.
// O cenário (céu, luz, terreno, arena) fica em environment.ts e sai por aqui também.
import * as THREE from 'three';
import type { MapId, WeaponId } from '../../types.ts';
import { SMOKE_R } from '../cs/combat.ts';
import { FIRE_R } from '../cs/nades.ts';
import { BulletTrails } from './bulletTrails.ts';
import { disposeTree, patchMaterial } from './environment.ts';
import type { LightUniforms } from './environment.ts';
import { createPatternTexture, createPuffTexture, seeded, tryCanvas } from './textures.ts';

export {
  applyRendererSettings, ArenaLights, createMapEnvironment, createSkyDome, createSkyReflection, disposeTree, parseMapMesh,
} from './environment.ts';
export type { EnvironmentOptions, MapEnvironment, RendererSettings } from './environment.ts';
export { MAP_SUN_DIRECTION, MAP_THEMES } from './mapThemes.ts';

// ─── Lote de sprites ─────────────────────────────────────────────────────────

interface Sprite {
  x: number;
  y: number;
  z: number;
  size: number;
  spin: number;
  alpha: number;
  r: number;
  g: number;
  b: number;
  /** 0 cobre o fundo (fumaça), 1 soma luz (fogo). */
  glow: number;
}

/** Todas as partículas em um único draw call, ordenadas de trás para a frente. */
class SpriteBatch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly capacity: number;
  private readonly list: Sprite[] = [];
  private count = 0;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly depth: { sprite: Sprite; d: number }[] = [];

  /** Direção do sol no mundo. */
  readonly sun = new THREE.Vector3(0.4, 0.8, 0.4).normalize();

  constructor(capacity: number) {
    this.capacity = capacity;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.place = attribute('place', 4);
    this.look = attribute('look', 3);
    this.tint = attribute('tint', 3);
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      // Alfa pré-multiplicado: o mesmo lote mistura fumaça opaca e fogo aditivo.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: createPuffTexture() }, sunView: { value: new THREE.Vector3(0.4, 0.8, 0.4) } },
      vertexShader: /* glsl */ `
        attribute vec4 place; attribute vec3 look; attribute vec3 tint;
        varying vec2 vUv; varying vec2 vDisc; varying vec3 vTint; varying vec2 vLook; varying float vNear;
        #include <fog_pars_vertex>
        void main() {
          vUv = position.xy + 0.5; vTint = tint; vLook = look.yz;
          vec4 mvPosition = modelViewMatrix * vec4(place.xyz, 1.0);
          float c = cos(look.x), s = sin(look.x);
          vDisc = mat2(c, s, -s, c) * position.xy * 2.0;
          mvPosition.xy += vDisc * 0.5 * place.w;
          // Some antes de cortar no plano próximo, para a câmera atravessar a fumaça sem estalo.
          vNear = smoothstep(0.1, 0.9, -mvPosition.z);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec3 sunView;
        varying vec2 vUv; varying vec2 vDisc; varying vec3 vTint; varying vec2 vLook; varying float vNear;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec4 t = texture2D(map, vUv);
          float a = t.a * vLook.x * vNear;
          if (a < 0.004) discard;
          // Cada tufo é tratado como uma bola: o lado do sol clareia, o oposto fica na sombra. Fogo e faísca não têm sombra.
          vec3 n = normalize(vec3(vDisc + (t.rg - 0.9) * 1.6, sqrt(max(0.05, 1.0 - dot(vDisc, vDisc)))));
          float lit = mix(0.55, 1.0, smoothstep(-0.7, 0.9, dot(n, sunView)));
          // Ruído em outra escala desfaz a borda redonda e dá camada ao miolo.
          float wisp = texture2D(map, vUv * 0.55 + 0.22 + vTint.xy * 0.05).r;
          a *= mix(smoothstep(0.0, 0.45, a * wisp * 1.25), 1.0, vLook.y);
          gl_FragColor = vec4(vTint * t.rgb * mix(lit * (0.8 + 0.25 * wisp), 0.86 + 0.28 * vUv.y, vLook.y), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vLook.y));
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.name = 'particles';
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      (material.uniforms.sunView.value as THREE.Vector3).copy(this.sun).transformDirection(camera.matrixWorldInverse);
    };
  }

  begin(): void {
    this.count = 0;
  }

  push(x: number, y: number, z: number, size: number, spin: number, alpha: number, r: number, g: number, b: number, glow = 0): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    const s = this.list[this.count] ??= { x, y, z, size, spin, alpha, r, g, b, glow };
    s.x = x; s.y = y; s.z = z; s.size = size; s.spin = spin; s.alpha = alpha; s.r = r; s.g = g; s.b = b; s.glow = glow;
    this.count++;
  }

  get size(): number {
    return this.count;
  }

  flush(camera: THREE.Vector3): void {
    this.depth.length = this.count;
    for (let i = 0; i < this.count; i++) {
      const sprite = this.list[i];
      const d = (sprite.x - camera.x) ** 2 + (sprite.y - camera.y) ** 2 + (sprite.z - camera.z) ** 2;
      const entry = this.depth[i];
      if (entry) { entry.sprite = sprite; entry.d = d; } else this.depth[i] = { sprite, d };
    }
    this.depth.sort((a, b) => b.d - a.d);
    this.depth.forEach(({ sprite: s }, i) => {
      this.place.setXYZW(i, s.x, s.y, s.z, s.size);
      this.look.setXYZ(i, s.spin, s.alpha, s.glow);
      this.tint.setXYZ(i, s.r, s.g, s.b);
    });
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.place.needsUpdate = this.look.needsUpdate = this.tint.needsUpdate = true;
  }
}

// ─── Smoke ───────────────────────────────────────────────────────────────────

interface Puff { dir: THREE.Vector3; reach: number; size: number; spin: number; turn: number; shade: number }

/** Brilho e alcance da luz do molotov: forte no chão em volta, sem tingir a rua. */
const FIRE_LIGHT = 16;
const FIRE_LIGHT_M = 9;
const SMOKE_BLOOM_SECONDS = 0.9;
/** Tempo até o buraco da HE fechar de novo. */
const SMOKE_HOLE_SECONDS = 3.2;
/** A simulação mede a fumaça numa esfera com o centro nesta altura do piso, em metros. */
const SMOKE_RISE_M = 1.4;

export class SmokeVolume {
  readonly center: THREE.Vector3;
  readonly radius: number;
  /** 1 enquanto ativa; cai a 0 quando a simulação a remove. */
  life = 1;
  ending = false;
  private age = 0;
  private readonly puffs: Puff[];
  private hole: { at: THREE.Vector3; age: number; power: number } | null = null;

  constructor(center: THREE.Vector3, radius: number, count: number, seed = 1) {
    this.center = center.clone();
    this.radius = radius;
    const rand = seeded(seed * 7907 + 13);
    this.puffs = Array.from({ length: count }, (_, i) => {
      // Espiral de Fibonacci na esfera cortada pelo piso, com camadas para encher o miolo.
      const y = -0.34 + (1.34 * (i + 0.5)) / count;
      const r = Math.sqrt(1 - y * y);
      const layer = [1, 0.78, 0.5][i % 3];
      return {
        dir: new THREE.Vector3(Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r),
        reach: layer * (0.78 + rand() * 0.16), size: 0.95 + rand() * 0.35, spin: rand() * 6.28, turn: (rand() - 0.5) * 0.24, shade: 0.9 + rand() * 0.16,
      };
    });
  }

  /** HE dentro ou perto: abre um buraco que se fecha aos poucos. */
  disperse(at: THREE.Vector3, power = 1): boolean {
    if (this.center.distanceTo(at) > this.radius * 2.2) return false;
    this.hole = { at: at.clone(), age: 0, power };
    return true;
  }

  get dispersion(): number {
    if (!this.hole) return 0;
    const open = Math.min(1, this.hole.age / 0.12);
    return this.hole.power * open * (1 - THREE.MathUtils.smoothstep(this.hole.age, SMOKE_HOLE_SECONDS * 0.45, SMOKE_HOLE_SECONDS));
  }

  /** 0..1: quanto o ponto está dentro da fumaça. */
  coverAt(p: THREE.Vector3): number {
    const d = Math.hypot(p.x - this.center.x, (p.y - this.center.y) * 1.1, p.z - this.center.z) / this.radius;
    return (1 - THREE.MathUtils.smoothstep(d, 0.6, 1.05)) * this.life * this.growth * (1 - this.dispersion * 0.8);
  }

  /**
   * 0..1: quanto a tela fica branca com a linha de visão passando por `p`.
   * Os tufos de borda passam do raio: medido no desenho, a nuvem ainda tapa 80% da vista a 1,1 raio do centro, onde `coverAt` já é zero.
   */
  veilAt(p: THREE.Vector3): number {
    const d = Math.hypot(p.x - this.center.x, (p.y - this.center.y) * 1.1, p.z - this.center.z) / this.radius;
    return (1 - THREE.MathUtils.smoothstep(d, 1, 1.4)) * this.life * this.growth * (1 - this.dispersion * 0.8);
  }

  private get growth(): number {
    return 1 - (1 - Math.min(1, this.age / SMOKE_BLOOM_SECONDS)) ** 3;
  }

  update(dt: number): boolean {
    this.age += dt;
    if (this.ending) this.life = Math.max(0, this.life - dt / 2.2);
    if (this.hole) {
      this.hole.age += dt;
      if (this.hole.age > SMOKE_HOLE_SECONDS) this.hole = null;
    }
    return this.life > 0;
  }

  draw(batch: SpriteBatch, light: THREE.Color): void {
    const { center, radius, growth, dispersion } = this;
    for (const p of this.puffs) {
      const reach = radius * p.reach * growth * (1 + (1 - this.life) * 0.35);
      let x = center.x + p.dir.x * reach;
      let y = center.y + p.dir.y * reach * 0.92 + Math.sin(this.age * 0.6 + p.spin) * 0.03;
      let z = center.z + p.dir.z * reach;
      let alpha = 0.92 * this.life * Math.min(1, this.age * 5);
      if (this.hole && dispersion > 0) {
        const [dx, dy, dz] = [x - this.hole.at.x, y - this.hole.at.y, z - this.hole.at.z];
        const d = Math.hypot(dx, dy, dz) || 1;
        const push = dispersion * radius * 0.8 * Math.max(0, 1 - d / (radius * 2));
        x += (dx / d) * push;
        y += (dy / d) * push;
        z += (dz / d) * push;
        alpha *= 1 - dispersion * Math.max(0, 1 - d / (radius * 1.5)) * 0.95;
      }
      // Base mais escura e topo no sol: dá volume sem calcular luz por pixel.
      const shade = p.shade * (0.62 + p.dir.y * 0.42);
      batch.push(x, y, z, radius * p.size * (0.55 + growth * 0.45), p.spin + this.age * p.turn, alpha, light.r * shade, light.g * shade, light.b * shade);
    }
  }
}

// ─── Combate ─────────────────────────────────────────────────────────────────

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; span: number;
  size: number; grow: number;
  gravity: number; drag: number;
  color: THREE.Color; alpha: number; glow: number;
  spin: number;
}

interface Fire { at: THREE.Vector3; radius: number; heat: number; on: boolean; budget: number }
interface Thrown { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; span: number; arc: number; land: () => void }

export interface ShotOptions {
  /** Pegou em alguém: a bala para ali, e quem desenha o acerto é fx/bodyHit.ts. */
  hit?: boolean;
  /** Clarão no cano. Em 1ª pessoa quem desenha é a arma na mão. */
  muzzle?: boolean;
  light?: boolean;
  flash?: number;
  /** Fuzil de precisão. */
  heavy?: boolean;
  /** Arma do tiro: diz de onde a cápsula sai. Só a versão em volume (fx/) usa. */
  gun?: WeaponId;
  /** Normal da parede atingida: com ela a bala deixa furo. */
  normal?: THREE.Vector3;
  /** Chamado quando a bala chega. */
  landed?: () => void;
}

export interface EffectsOptions {
  quality?: 'low' | 'high';
  /** Unidades de cena por metro: os mapas têm escalas diferentes. */
  metre?: number;
  /** Direção do sol: ilumina um lado da fumaça. */
  sun?: THREE.Vector3Like;
  /** Cor da fumaça iluminada pelo ambiente do mapa. */
  ambient?: THREE.ColorRepresentation;
  /** Pó que a parede solta quando leva tiro. */
  dust?: THREE.ColorRepresentation;
}

const MUZZLE_LIGHTS = 2;
const MUZZLE_LIGHT_SECONDS = 0.085;

export class CombatEffects {
  readonly group = new THREE.Group();
  private readonly metre: number;
  private readonly puffs: number;
  private readonly batch: SpriteBatch;
  private readonly smokeLight: THREE.Color;
  private readonly smokes = new Map<string, SmokeVolume>();
  private readonly particles: Particle[] = [];
  private readonly trails: BulletTrails;
  private readonly dust: THREE.Color;
  private readonly thrown: Thrown[] = [];
  /** Granadas cujo arco vem de fora (engine), pelo número de cada uma. */
  private readonly flying = new Map<number, THREE.Mesh>();
  /** Impactos à espera da bala chegar. */
  private readonly arrivals: { wait: number; land: () => void }[] = [];
  /** Clarões de cano no mundo: iluminam a parede e o pilar ao lado de quem atira. */
  private readonly muzzles: { light: THREE.PointLight; life: number; power: number }[];
  private readonly canGeometry = new THREE.CapsuleGeometry(0.035, 0.06, 4, 8);
  private readonly canMaterial = new THREE.MeshStandardMaterial({ color: 0x4d5a48, roughness: 0.6, metalness: 0.4 });
  private readonly bottleMaterial = new THREE.MeshStandardMaterial({ color: 0x7a3a12, roughness: 0.2, metalness: 0.1, emissive: 0xff7a1f, emissiveIntensity: 0.6 });
  private readonly ringGeometry = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
  private readonly rings: { mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; t: number; span: number; reach: number }[];
  private readonly burst = new THREE.PointLight(0xffc27a, 0, 30, 1.8);
  /** Poça de luz em volta do fogo. Alcance em metros, dado no construtor. */
  private readonly fireLight = new THREE.PointLight(0xff7a1f, 0, 1, 1.7);
  private burstLife = 0;
  private burstPower = 0;
  private readonly fires = new Map<string, Fire>();
  private time = 0;
  private readonly rand = seeded(99);

  constructor({ quality = 'high', metre = 0.77, ambient = 0xdfe3e6, sun, dust }: EffectsOptions = {}) {
    this.metre = metre;
    this.puffs = quality === 'high' ? 78 : 36;
    this.batch = new SpriteBatch(quality === 'high' ? 760 : 380);
    if (sun) this.batch.sun.copy(sun).normalize();
    this.smokeLight = new THREE.Color(ambient);
    this.group.name = 'combat';
    this.trails = new BulletTrails(metre, quality);
    this.dust = dust ? new THREE.Color(dust) : SANDSTONE;
    this.rings = Array.from({ length: 3 }, () => {
      const mesh = new THREE.Mesh(this.ringGeometry, new THREE.MeshBasicMaterial({ color: 0xffe2b4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, t: 1, span: 0.5, reach: 1 };
    });
    // Luzes sempre na cena, com intensidade 0: ligar e desligar recompilaria os materiais.
    // 52 com 16 unidades de alcance pintava de laranja tudo a 7 m do molotov, mais forte que o céu na sombra.
    this.fireLight.distance = FIRE_LIGHT_M * metre;
    this.muzzles = Array.from({ length: MUZZLE_LIGHTS }, () => ({ light: new THREE.PointLight(0xffb765, 0, 8 * metre, 1.6), life: 0, power: 0 }));
    this.group.add(this.trails.group, this.batch.mesh, this.burst, this.fireLight, ...this.muzzles.map((m) => m.light));
  }

  // ── Consulta ──
  get smokeCount(): number { return this.smokes.size; }
  get liveTracers(): number { return this.trails.live; }
  get spriteCount(): number { return this.batch.size; }
  get burning(): boolean { return [...this.fires.values()].some((f) => f.on); }
  smoke(id: string): SmokeVolume | undefined { return this.smokes.get(id); }

  /** 0..1: fumaça em volta da câmera. */
  smokeAt(p: THREE.Vector3): number {
    let cover = 0;
    for (const s of this.smokes.values()) cover = Math.max(cover, s.coverAt(p));
    return cover;
  }

  /** O véu que a fumaça desenha na tela com a linha de visão passando por `p`. Mais largo que `smokeAt`. */
  veilAt(p: THREE.Vector3): number {
    let veil = 0;
    for (const s of this.smokes.values()) veil = Math.max(veil, s.veilAt(p));
    return veil;
  }

  // ── Estado contínuo, vindo da simulação ──
  /** `age` é há quanto tempo ela abriu: quem chega no meio encontra a nuvem já formada. */
  setSmokes(list: { id: string; at: THREE.Vector3; age?: number }[]): void {
    const wanted = new Set(list.map((s) => s.id));
    for (const [id, smoke] of this.smokes) if (!wanted.has(id)) smoke.ending = true;
    for (const { id, at, age = 0 } of list) {
      const old = this.smokes.get(id);
      if (old && !old.ending) continue;
      const smoke = new SmokeVolume(at.clone().setY(at.y + SMOKE_RISE_M * this.metre), SMOKE_R * this.metre, this.puffs, id.length + id.charCodeAt(0));
      smoke.update(age);
      this.smokes.set(id, smoke);
    }
  }

  setFire(at: THREE.Vector3 | null): void {
    this.setFires(at ? [{ id: 'fire', at }] : []);
  }

  setFires(list: { id: string; at: THREE.Vector3; age?: number }[]): void {
    const wanted = new Set(list.map((f) => f.id));
    for (const [id, fire] of this.fires) if (!wanted.has(id)) fire.on = false;
    for (const { id, at, age = 0 } of list) {
      if (!this.fires.get(id)?.on) this.fires.set(id, { at: at.clone(), radius: FIRE_R * this.metre, heat: Math.min(1, age * 2), on: true, budget: 0 });
    }
  }

  /** Granadas no ar, cada uma no ponto do arco em que está agora. */
  setFlying(list: { id: number; at: THREE.Vector3; hot: boolean }[]): void {
    for (const [id, mesh] of this.flying) {
      if (list.some((g) => g.id === id)) continue;
      mesh.removeFromParent();
      this.flying.delete(id);
    }
    for (const { id, at, hot } of list) {
      let mesh = this.flying.get(id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.canGeometry, hot ? this.bottleMaterial : this.canMaterial);
        mesh.scale.setScalar(this.metre * 1.6);
        mesh.rotation.set(id, 0, id * 1.7);
        this.group.add(mesh);
        this.flying.set(id, mesh);
      }
      mesh.position.copy(at);
      // O pano aceso deixa um fio de chama no ar.
      if (hot) this.emit({ x: at.x, y: at.y + 0.08 * this.metre, z: at.z, life: 0.22, size: 0.2 * this.metre, grow: -0.5 * this.metre, color: FIRE_CORE, glow: 0.9 });
    }
  }

  /** Corta tudo na virada de round ou na troca de clipe. */
  reset(): void {
    this.smokes.clear();
    this.particles.length = 0;
    this.fires.clear();
    this.setFlying([]);
    this.trails.reset();
    this.arrivals.length = 0;
    this.thrown.forEach((t) => t.mesh.removeFromParent());
    this.thrown.length = 0;
    this.rings.forEach((r) => { r.t = 1; r.mesh.visible = false; });
    this.burst.intensity = this.burstLife = 0;
    this.muzzles.forEach((m) => { m.life = m.light.intensity = 0; });
  }

  // ── Eventos ──
  private emit(p: Partial<Particle> & { x: number; y: number; z: number; life: number; size: number; color: THREE.Color }): void {
    if (this.particles.length > 260) return;
    this.particles.push({ vx: 0, vy: 0, vz: 0, grow: 0, gravity: 0, drag: 1.5, alpha: 1, glow: 0, spin: this.rand() * 6.28, span: p.life, ...p });
  }

  private spray(at: THREE.Vector3, count: number, speed: number, make: () => Omit<Parameters<CombatEffects['emit']>[0], 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>, bias?: THREE.Vector3): void {
    for (let i = 0; i < count; i++) {
      const a = this.rand() * 6.28;
      const y = this.rand() * 2 - 0.6;
      const r = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
      const s = speed * (0.35 + this.rand() * 0.65);
      this.emit({
        x: at.x, y: at.y, z: at.z,
        vx: (Math.cos(a) * r + (bias?.x ?? 0)) * s, vy: (y + (bias?.y ?? 0)) * s, vz: (Math.sin(a) * r + (bias?.z ?? 0)) * s, ...make(),
      });
    }
  }

  private flashAt(at: THREE.Vector3, power: number, color: number): void {
    this.burst.position.copy(at);
    this.burst.color.setHex(color);
    this.burstPower = power;
    this.burstLife = 1;
  }

  /** Acende a luz de cano mais apagada das que já estão na cena. */
  private muzzleLight(at: THREE.Vector3, power: number): void {
    const slot = this.muzzles.reduce((a, b) => (b.life < a.life ? b : a));
    slot.light.position.copy(at);
    slot.life = 1;
    slot.power = power;
  }

  /** Quantas luzes de cano estão acesas. */
  get liveMuzzles(): number { return this.muzzles.filter((m) => m.light.intensity > 0).length; }

  /** Um projétil: rastro, clarão no cano e impacto. `flash` é o clarão da arma: 1 num rifle, 0,3 com silenciador. */
  shoot(from: THREE.Vector3, to: THREE.Vector3, options: ShotOptions = {}): void {
    const { muzzle = true, light = true, flash = 1, heavy = false } = options;
    const wait = this.trails.fire(from, to, heavy, !muzzle);
    const m = this.metre;
    const direction = to.clone().sub(from).normalize();
    if (muzzle) {
      const s = 0.55 + 0.45 * flash;
      this.trails.star(from, direction, s);
      this.emit({ x: from.x, y: from.y, z: from.z, life: 0.05, size: 0.62 * s * m, color: MUZZLE, glow: 1, alpha: 0.8 });
      this.emit({ x: from.x, y: from.y, z: from.z, vx: direction.x * 1.6 * m, vy: 0.3 * m, vz: direction.z * 1.6 * m, life: 0.6, size: 0.16 * m, grow: 0.9 * m, color: GUN_SMOKE, alpha: 0.2 });
    }
    // Um palmo à frente e acima do cano, para a luz pegar na parede e não dentro da arma.
    if (light) this.muzzleLight(new THREE.Vector3(from.x + direction.x * 0.4 * m, from.y + 0.25 * m, from.z + direction.z * 0.4 * m), (muzzle ? 9 : 2.2) * (0.25 + 0.75 * Math.min(1.4, flash)));
    const end = to.clone();
    this.arrivals.push({ wait, land: () => { this.impact(end, direction, options); options.landed?.(); } });
  }

  private impact(to: THREE.Vector3, direction: THREE.Vector3, { hit = false, heavy = false, normal }: ShotOptions): void {
    const m = this.metre;
    if (hit) return;
    const face = normal ?? direction.clone().negate();
    if (normal) this.trails.hole(to, normal, heavy ? 1.9 : 1);
    // A faísca ricocheteia; o pó sai reto da parede. Recuado dela: metade de um sprite lá dentro some no teste de profundidade.
    const bounce = direction.clone().addScaledVector(face, -2 * direction.dot(face)).multiplyScalar(0.8);
    const at = to.clone().addScaledVector(face, 0.07 * m);
    this.emit({ x: at.x, y: at.y, z: at.z, life: 0.055, size: (heavy ? 0.6 : 0.36) * m, color: SPARK, glow: 1 });
    this.spray(at, 7, 5.4 * m, () => ({ life: 0.14 + this.rand() * 0.16, size: 0.032 * m, gravity: 11 * m, color: SPARK, glow: 1, drag: 0.8 }), bounce);
    const { dust } = this;
    for (let i = 0; i < 4; i++) {
      const v = (0.7 + i * 0.75) * m;
      this.emit({
        x: at.x, y: at.y, z: at.z, vx: face.x * v + (this.rand() - 0.5) * 0.5 * m, vy: face.y * v + this.rand() * 0.35 * m, vz: face.z * v + (this.rand() - 0.5) * 0.5 * m,
        life: 0.55 + this.rand() * 0.55, size: (0.14 + i * 0.04) * (heavy ? 1.6 : 1) * m, grow: (heavy ? 1.1 : 0.75) * m, gravity: 0.35 * m, color: dust, alpha: 0.5, drag: 3.4,
      });
    }
    this.spray(at, 5, 2.4 * m, () => ({ life: 0.6, size: (0.025 + this.rand() * 0.03) * m, gravity: 10 * m, color: DUST, drag: 0.5 }), face);
  }

  /** Arremesso visual: a granada voa e chama `land` ao chegar. */
  toss(from: THREE.Vector3, to: THREE.Vector3, land: () => void, span = 0.9): void {
    const mesh = new THREE.Mesh(this.canGeometry, this.canMaterial);
    mesh.scale.setScalar(this.metre * 1.6);
    this.group.add(mesh);
    this.thrown.push({ mesh, from: from.clone(), to: to.clone(), t: 0, span, arc: Math.min(5, 1.2 + from.distanceTo(to) * 0.12), land });
  }

  flashbang(at: THREE.Vector3): void {
    this.flashAt(at, 420, 0xffffff);
    this.emit({ x: at.x, y: at.y, z: at.z, life: 0.16, size: 5 * this.metre, color: WHITE, glow: 1 });
    this.spray(at, 14, 9 * this.metre, () => ({ life: 0.3, size: 0.08 * this.metre, gravity: 6, color: WHITE, glow: 1 }));
    this.spray(at, 5, 1.2 * this.metre, () => ({ life: 1.4, size: 0.5 * this.metre, grow: 1.1 * this.metre, color: GUN_SMOKE, alpha: 0.4 }));
  }

  /** Granada HE: clarão, onda de choque, detritos, fumaça escura e buraco nas smokes próximas. */
  explode(at: THREE.Vector3, scale = 1): number {
    const m = this.metre * scale;
    this.flashAt(at, 240 * scale, 0xffa552);
    this.emit({ x: at.x, y: at.y + 0.2, z: at.z, life: 0.14, size: 4.4 * m, color: MUZZLE, glow: 1 });
    this.spray(at, 9, 3.6 * m, () => ({ life: 0.35, size: 1.1 * m, grow: 2.6 * m, color: FIRE_CORE, glow: 0.85, alpha: 0.9, drag: 4 }));
    this.spray(at, 15, 2.3 * m, () => ({ life: 1.9 + this.rand(), size: 0.8 * m, grow: 1.4 * m, gravity: -0.5, color: BLACK_SMOKE, alpha: 0.7, drag: 2.4 }));
    this.spray(at, 20, 9 * m, () => ({ life: 0.8, size: 0.07 * m, gravity: 11, color: DEBRIS, drag: 0.6 }));
    this.spray(at, 14, 11 * m, () => ({ life: 0.45, size: 0.06 * m, gravity: 9, color: SPARK, glow: 1, drag: 0.8 }));
    const ring = this.rings.find((r) => r.t >= 1) ?? this.rings[0];
    ring.mesh.position.copy(at).setY(at.y + 0.08);
    ring.mesh.visible = true;
    ring.t = 0;
    ring.span = 0.42 * Math.sqrt(scale);
    ring.reach = 6 * m;
    let opened = 0;
    for (const smoke of this.smokes.values()) if (smoke.disperse(at)) opened++;
    return opened;
  }

  update(dt: number, camera: THREE.Vector3): void {
    this.time += dt;
    const { batch } = this;
    batch.begin();
    for (const [id, smoke] of this.smokes) {
      if (smoke.update(dt)) smoke.draw(batch, this.smokeLight);
      else this.smokes.delete(id);
    }
    this.updateFires(dt, camera);
    for (let i = this.arrivals.length - 1; i >= 0; i--) {
      const a = this.arrivals[i];
      a.wait -= dt;
      if (a.wait > 0) continue;
      this.arrivals.splice(i, 1);
      a.land();
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles[i] = this.particles[this.particles.length - 1];
        this.particles.pop();
        continue;
      }
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow;
      p.vz *= slow;
      p.vy = p.vy * slow - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      const k = p.life / p.span;
      batch.push(p.x, p.y, p.z, p.size, p.spin, p.alpha * Math.min(1, k * 1.6), p.color.r, p.color.g, p.color.b, p.glow);
    }

    this.trails.update(dt);

    for (const mesh of this.flying.values()) {
      mesh.rotation.x += dt * 13;
      mesh.rotation.z += dt * 7;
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

    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / r.span);
      r.mesh.scale.setScalar(Math.max(0.01, r.reach * (1 - (1 - r.t) ** 2)));
      r.mesh.material.opacity = 0.75 * (1 - r.t);
      r.mesh.visible = r.t < 1;
    }
    this.burstLife = Math.max(0, this.burstLife - dt / 0.13);
    this.burst.intensity = this.burstPower * this.burstLife ** 2;
    for (const slot of this.muzzles) {
      slot.light.intensity = slot.power * slot.life ** 1.5;
      slot.life = Math.max(0, slot.life - dt / MUZZLE_LIGHT_SECONDS);
    }
    batch.flush(camera);
  }

  private updateFires(dt: number, camera: THREE.Vector3): void {
    // Uma luz só para todos os fogos, no mais perto da câmera: cada luz a mais pesa em todo material da cena.
    let lit: Fire | null = null;
    for (const [id, fire] of this.fires) {
      fire.heat = THREE.MathUtils.clamp(fire.heat + (fire.on ? dt / 0.5 : -dt / 0.9), 0, 1);
      if (!fire.on && fire.heat === 0) {
        this.fires.delete(id);
        continue;
      }
      this.burn(fire, dt);
      if (!lit || fire.at.distanceToSquared(camera) < lit.at.distanceToSquared(camera)) lit = fire;
    }
    if (!lit) {
      this.fireLight.intensity = 0;
      return;
    }
    const m = this.metre;
    this.fireLight.position.set(lit.at.x, lit.at.y + 1.1 * m, lit.at.z);
    this.fireLight.intensity = lit.heat * FIRE_LIGHT * (1 + Math.sin(this.time * 17) * 0.19 + Math.sin(this.time * 29) * 0.13) * m ** 1.7;
  }

  private burn(fire: Fire, dt: number): void {
    const m = this.metre;
    const spread = fire.radius * fire.heat;
    // Línguas de fogo fixas que tremem, e brasas e fumaça quente que sobem.
    for (let i = 0; i < 34; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.5) / 34) * spread;
      const beat = 0.5 + 0.5 * Math.sin(this.time * (8 + (i % 5) * 1.7) + i * 1.9);
      const x = fire.at.x + Math.cos(a) * r;
      const z = fire.at.z + Math.sin(a) * r;
      const h = (0.35 + beat * 0.5) * m * (1.15 - r / fire.radius * 0.5);
      this.batch.push(x, fire.at.y + h * 0.45, z, (0.75 + beat * 0.45) * m, a + this.time * 0.8, 0.5 * fire.heat, 2.2, 0.62 + beat * 0.3, 0.08, 0.92);
      if (i % 2 === 0) this.batch.push(x, fire.at.y + h * 0.95, z, (0.36 + beat * 0.3) * m, a - this.time, 0.6 * fire.heat, 2.6, 1.5, 0.4, 1);
    }
    fire.budget += dt * 22 * fire.heat;
    while (fire.budget > 1) {
      fire.budget--;
      const a = this.rand() * 6.28;
      const r = Math.sqrt(this.rand()) * spread;
      const at = { x: fire.at.x + Math.cos(a) * r, y: fire.at.y + 0.3 * m, z: fire.at.z + Math.sin(a) * r };
      if (this.rand() < 0.45) this.emit({ ...at, vy: 1.7 * m, life: 0.9, size: 0.05 * m, gravity: -0.6, color: SPARK, glow: 1, drag: 0.5 });
      else this.emit({ ...at, y: at.y + 0.6 * m, vy: 1.3 * m, life: 1.7, size: 0.6 * m, grow: 0.9 * m, color: BLACK_SMOKE, alpha: 0.3, drag: 0.6 });
    }
  }

  dispose(): void {
    this.reset();
    this.batch.mesh.material.uniforms.map.value.dispose();
    this.ringGeometry.dispose();
    this.canGeometry.dispose();
    this.canMaterial.dispose();
    this.bottleMaterial.dispose();
    this.trails.dispose();
    disposeTree(this.group);
  }
}

const MUZZLE = new THREE.Color(3.2, 2, 0.9);
const SANDSTONE = new THREE.Color(0.86, 0.7, 0.48);
const FIRE_CORE = new THREE.Color(2.8, 1.1, 0.25);
const WHITE = new THREE.Color(4, 4, 4);
const SPARK = new THREE.Color(3.4, 2, 0.7);
const DUST = new THREE.Color(0.62, 0.54, 0.42);
const GUN_SMOKE = new THREE.Color(0.6, 0.6, 0.6);
const BLACK_SMOKE = new THREE.Color(0.05, 0.048, 0.046);
const DEBRIS = new THREE.Color(0.12, 0.1, 0.08);

/** Quanto a flash cega: cheia olhando para ela, quase nada de costas, menor com a distância. */
export function flashExposure(eye: THREE.Vector3, forward: THREE.Vector3, flash: THREE.Vector3, metre = 0.77): number {
  const to = flash.clone().sub(eye);
  const metres = to.length() / metre;
  if (metres > 32) return 0;
  const facing = to.normalize().dot(forward);
  const angle = THREE.MathUtils.smoothstep(facing, -0.25, 0.75);
  return THREE.MathUtils.clamp((0.12 + angle * 1.1) * (1 - (metres / 32) ** 2), 0, 1);
}

// ─── Grafites eternizados ────────────────────────────────────────────────────

export type GraffitiIcon = 'ACE' | 'CLUTCH' | 'AWP' | 'KNIFE' | 'DEFUSE' | 'TROPHY' | 'HEADSHOT';

export interface MapGraffiti {
  id: string;
  mapId: MapId;
  x: number;
  y: number;
  z: number;
  /** Normal horizontal da parede. Os dois em 0 = pintado no chão. */
  normalX: number;
  normalZ: number;
  title: string;
  playerNick: string;
  majorName: string;
  /** Ícone desconhecido vira o troféu, para um save futuro não quebrar a cena. */
  iconKind: GraffitiIcon | (string & {});
  color: string;
}

const GRAFFITI_WIDTH = 1024;
const GRAFFITI_HEIGHT = 640;

/** Ícones em estêncil, numa caixa de -1 a 1. */
const ICONS: Record<GraffitiIcon, (c: CanvasRenderingContext2D) => void> = {
  ACE: (c) => {
    // Espadas do baralho.
    c.moveTo(0, -1);
    c.bezierCurveTo(0.3, -0.5, 0.95, -0.2, 0.9, 0.3);
    c.bezierCurveTo(0.85, 0.72, 0.3, 0.72, 0.1, 0.38);
    c.lineTo(0.3, 0.98);
    c.lineTo(-0.3, 0.98);
    c.lineTo(-0.1, 0.38);
    c.bezierCurveTo(-0.3, 0.72, -0.85, 0.72, -0.9, 0.3);
    c.bezierCurveTo(-0.95, -0.2, -0.3, -0.5, 0, -1);
  },
  CLUTCH: (c) => {
    // Punho fechado.
    c.roundRect(-0.72, -0.72, 1.36, 0.9, 0.18);
    c.roundRect(-0.9, -0.1, 0.62, 0.52, 0.2);
    c.rect(-0.42, 0.18, 0.86, 0.8);
  },
  AWP: (c) => {
    c.rect(-1, -0.12, 1.3, 0.24);
    c.rect(0.3, -0.05, 0.7, 0.1);
    c.rect(-0.5, -0.46, 0.8, 0.2);
    c.rect(-0.3, -0.28, 0.1, 0.18);
    c.rect(0.05, -0.28, 0.1, 0.18);
    c.rect(-0.36, 0.1, 0.18, 0.46);
    c.rect(-1, -0.1, 0.26, 0.5);
  },
  KNIFE: (c) => {
    c.moveTo(-0.95, 0.55);
    c.lineTo(-0.35, 0.05);
    c.lineTo(-0.15, 0.28);
    c.lineTo(-0.72, 0.8);
    c.closePath();
    c.moveTo(-0.3, 0);
    c.quadraticCurveTo(0.5, -0.75, 0.98, -0.8);
    c.quadraticCurveTo(0.75, -0.05, -0.08, 0.26);
    c.closePath();
  },
  DEFUSE: (c) => {
    // Alicate.
    c.moveTo(-0.5, -0.95);
    c.lineTo(-0.2, -0.95);
    c.lineTo(0.12, -0.1);
    c.lineTo(0.6, 0.95);
    c.lineTo(0.28, 0.95);
    c.lineTo(-0.16, 0.05);
    c.closePath();
    c.moveTo(0.5, -0.95);
    c.lineTo(0.2, -0.95);
    c.lineTo(0.05, -0.55);
    c.lineTo(0.2, -0.16);
    c.closePath();
    c.moveTo(-0.6, 0.95);
    c.lineTo(-0.28, 0.95);
    c.lineTo(-0.06, 0.42);
    c.lineTo(-0.2, 0.08);
    c.closePath();
  },
  TROPHY: (c) => {
    c.moveTo(-0.55, -0.9);
    c.lineTo(0.55, -0.9);
    c.bezierCurveTo(0.55, 0, 0.3, 0.25, 0.1, 0.3);
    c.lineTo(0.1, 0.62);
    c.lineTo(0.42, 0.92);
    c.lineTo(-0.42, 0.92);
    c.lineTo(-0.1, 0.62);
    c.lineTo(-0.1, 0.3);
    c.bezierCurveTo(-0.3, 0.25, -0.55, 0, -0.55, -0.9);
    c.rect(-0.95, -0.7, 0.3, 0.14);
    c.rect(-0.95, -0.7, 0.14, 0.5);
    c.rect(0.65, -0.7, 0.3, 0.14);
    c.rect(0.81, -0.7, 0.14, 0.5);
  },
  HEADSHOT: (c) => {
    for (const [a, b] of [[0, 0.62], [0, 0.98]] as const) {
      c.moveTo(b, a);
      c.arc(0, 0, b, 0, Math.PI * 2, b < 0.9);
    }
    c.rect(-0.07, -1.15, 0.14, 0.75);
    c.rect(-0.07, 0.4, 0.14, 0.75);
    c.rect(-1.15, -0.07, 0.75, 0.14);
    c.rect(0.4, -0.07, 0.75, 0.14);
  },
};

export function createGraffitiTexture(g: MapGraffiti): THREE.Texture {
  const surface = tryCanvas(GRAFFITI_WIDTH, GRAFFITI_HEIGHT);
  if (!surface) {
    const texture = createPatternTexture(g.color, 32, 20);
    texture.name = g.id;
    return texture;
  }
  const { canvas, ctx } = surface;
  const rand = seeded([...g.id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261));
  const base = new THREE.Color(g.color);
  const css = (k: number, alpha = 1) => {
    const c = base.clone().multiplyScalar(k).convertLinearToSRGB();
    return `rgba(${[c.r, c.g, c.b].map((v) => Math.round(Math.min(1, v) * 255)).join()},${alpha})`;
  };
  const [w, h] = [GRAFFITI_WIDTH, GRAFFITI_HEIGHT];
  // Névoa do spray em volta.
  for (let i = 0; i < 26; i++) {
    const [x, y, r] = [w * (0.14 + rand() * 0.72), h * (0.22 + rand() * 0.52), 80 + rand() * 130];
    const mist = ctx.createRadialGradient(x, y, 0, x, y, r);
    mist.addColorStop(0, css(0.55, 0.3));
    mist.addColorStop(1, css(0.55, 0));
    ctx.fillStyle = mist;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const drip = (x: number, y: number, length: number, width: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, width, length, width / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + width / 2, y + length, width * 0.85, 0, 7);
    ctx.fill();
  };
  // Ícone em estêncil.
  ctx.save();
  ctx.translate(178, 250);
  ctx.rotate(-0.08);
  ctx.scale(122, 122);
  ctx.beginPath();
  (ICONS[g.iconKind as GraffitiIcon] ?? ICONS.TROPHY)(ctx);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.2;
  ctx.strokeStyle = '#0c0e12';
  ctx.stroke();
  ctx.fillStyle = '#f4f1e8';
  ctx.fill();
  ctx.restore();
  // Título em letra cheia, com contorno duplo e sombra deslocada.
  const title = g.title.toUpperCase();
  let size = 250;
  const font = () => `${size}px "Bebas Neue", Impact, sans-serif`;
  ctx.font = font();
  while (size > 70 && ctx.measureText(title).width > w - 390) {
    size -= 8;
    ctx.font = font();
  }
  ctx.save();
  ctx.translate(330, 330);
  ctx.transform(1, -0.07, -0.14, 1, 0, 0);
  ctx.lineJoin = 'round';
  ctx.fillStyle = css(0.22);
  ctx.fillText(title, 16, 16);
  ctx.strokeStyle = '#f4f1e8';
  ctx.lineWidth = 36;
  ctx.strokeText(title, 0, 0);
  ctx.strokeStyle = '#0c0e12';
  ctx.lineWidth = 20;
  ctx.strokeText(title, 0, 0);
  const fill = ctx.createLinearGradient(0, -size * 0.75, 0, 10);
  fill.addColorStop(0, css(2.1));
  fill.addColorStop(0.55, css(1));
  fill.addColorStop(1, css(0.5));
  ctx.fillStyle = fill;
  ctx.fillText(title, 0, 0);
  const wide = ctx.measureText(title).width;
  ctx.restore();
  for (let i = 0; i < 7; i++) drip(340 + rand() * wide * 0.92, 315 - rand() * 20, 40 + rand() * 120, 6 + rand() * 7, css(0.55 + rand() * 0.6, 0.95));
  // Assinatura e Major.
  ctx.save();
  ctx.translate(350, 452);
  ctx.rotate(-0.045);
  ctx.font = 'italic 700 86px "Segoe Script", "Brush Script MT", "URW Chancery L", cursive';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#0c0e12';
  ctx.strokeText(g.playerNick, 0, 0);
  ctx.fillStyle = '#f4f1e8';
  ctx.fillText(g.playerNick, 0, 0);
  ctx.restore();
  ctx.font = '46px "Bebas Neue", Impact, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#0c0e12';
  ctx.strokeText(g.majorName.toUpperCase(), 330, 540);
  ctx.fillStyle = css(1.7);
  ctx.fillText(g.majorName.toUpperCase(), 330, 540);
  // Respingos, e falhas da parede comendo a tinta.
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rand() < 0.5 ? css(0.9, 0.8) : 'rgba(244,241,232,.7)';
    ctx.beginPath();
    ctx.arc(w * (0.05 + rand() * 0.9), h * (0.1 + rand() * 0.8), rand() ** 3 * 7 + 0.8, 0, 7);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.15 + rand() * 0.5})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 9, 1 + rand() * 3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.name = g.id;
  return texture;
}

/** Decalque pintado na superfície. */
export function createGraffitiMesh(g: MapGraffiti, light: LightUniforms, metre = 0.77): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> {
  const width = 3.6 * metre;
  const material = patchMaterial(new THREE.MeshStandardMaterial({
    map: createGraffitiTexture(g), transparent: true, depthWrite: false, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }), light);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, (width * GRAFFITI_HEIGHT) / GRAFFITI_WIDTH), material);
  mesh.name = `graffiti-${g.id}`;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  const length = Math.hypot(g.normalX, g.normalZ);
  if (length < 0.01) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(g.x, g.y + 0.02, g.z);
  } else {
    const [nx, nz] = [g.normalX / length, g.normalZ / length];
    mesh.rotation.y = Math.atan2(nx, nz);
    mesh.position.set(g.x + nx * 0.02, g.y, g.z + nz * 0.02);
  }
  return mesh;
}

/** Sincroniza os grafites do save com a cena, só os do mapa atual e sem repetir id. */
export class GraffitiWall {
  readonly group = new THREE.Group();
  private readonly mapId: MapId;
  private readonly light: LightUniforms;
  private readonly metre: number;
  private readonly snap?: (mesh: THREE.Mesh, g: MapGraffiti) => void;
  private readonly meshes = new Map<string, { key: string; mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> }>();

  constructor(mapId: MapId, light: LightUniforms, metre = 0.77, snap?: (mesh: THREE.Mesh, g: MapGraffiti) => void) {
    this.mapId = mapId;
    this.light = light;
    this.metre = metre;
    this.snap = snap;
    this.group.name = 'graffiti';
  }

  get count(): number {
    return this.meshes.size;
  }

  sync(list: readonly MapGraffiti[]): void {
    const mine = new Map(list.filter((g) => g.mapId === this.mapId).map((g) => [g.id, g]));
    for (const [id, entry] of this.meshes) {
      const g = mine.get(id);
      if (g && JSON.stringify(g) === entry.key) continue;
      this.remove(id);
    }
    for (const [id, g] of mine) {
      if (this.meshes.has(id)) continue;
      const mesh = createGraffitiMesh(g, this.light, this.metre);
      this.snap?.(mesh, g);
      this.group.add(mesh);
      this.meshes.set(id, { key: JSON.stringify(g), mesh });
    }
  }

  private remove(id: string): void {
    const entry = this.meshes.get(id);
    if (!entry) return;
    entry.mesh.removeFromParent();
    entry.mesh.geometry.dispose();
    entry.mesh.material.map?.dispose();
    entry.mesh.material.dispose();
    this.meshes.delete(id);
  }

  dispose(): void {
    for (const id of [...this.meshes.keys()]) this.remove(id);
  }
}

// ─── Lente: mira, luneta, clarão, vinheta e batimento ────────────────────────

export interface LensState {
  /** Altura da tela em pixels CSS, para a mira ter tamanho fixo. */
  height: number;
  aspect: number;
  crosshair: number;
  /** Abertura da mira em pixels. */
  spread: number;
  scope: number;
  flash: number;
  smoke: number;
  heartbeat: number;
  time: number;
  hurt: number;
}

/** Um quad de tela cheia desenhado por último no WebGL. Por estar no canvas, sai também no clipe gravado. */
export class LensOverlay {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly material: THREE.ShaderMaterial;
  private readonly geometry = new THREE.PlaneGeometry(2, 2);

  constructor() {
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        height: { value: 900 }, aspect: { value: 1.6 }, crosshair: { value: 0 }, spread: { value: 4 }, scope: { value: 0 }, flash: { value: 0 },
        smoke: { value: 0 }, heartbeat: { value: 0 }, time: { value: 0 }, hurt: { value: 0 }, smokeColor: { value: new THREE.Color(0.72, 0.74, 0.75) },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float height, aspect, crosshair, spread, scope, flash, smoke, heartbeat, time, hurt;
        uniform vec3 smokeColor;
        void over(inout vec4 dst, vec3 c, float a) { dst.rgb = mix(dst.rgb, c, a / max(1e-4, a + dst.a * (1.0 - a))); dst.a = a + dst.a * (1.0 - a); }
        void main() {
          vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
          vec2 px = p * height;
          vec4 o = vec4(0.0);
          float edge = length((vUv - 0.5) * vec2(1.15, 1.0));
          over(o, vec3(0.0), smoothstep(0.42, 0.95, edge) * 0.55);
          over(o, smokeColor, smoke * 0.94);
          // Duas batidas por ciclo, como um coração.
          float t = fract(time * (1.05 + heartbeat * 0.75));
          float beat = exp(-pow((t - 0.12) * 13.0, 2.0)) + 0.65 * exp(-pow((t - 0.36) * 12.0, 2.0));
          over(o, vec3(0.42, 0.015, 0.01), smoothstep(0.62 - 0.22 * heartbeat - 0.05 * beat, 1.02, edge * 1.25) * heartbeat * (0.38 + 0.5 * beat));
          over(o, vec3(0.55, 0.02, 0.01), hurt * smoothstep(0.2, 0.75, edge));
          if (scope > 0.01) {
            float r = length(p);
            float ring = smoothstep(0.455, 0.462, r);
            float hair = max(step(abs(px.x), 0.6), step(abs(px.y), 0.6));
            float post = max(step(abs(px.x), 1.6) * step(0.2, abs(p.y)), step(abs(px.y), 1.6) * step(0.2, abs(p.x)));
            over(o, vec3(0.0), max(ring, max(hair, post) * 0.96) * scope);
            over(o, vec3(0.0), smoothstep(0.34, 0.46, r) * 0.6 * scope);
          }
          if (crosshair > 0.01) {
            vec2 a = abs(px);
            float inner = spread, outer = spread + 9.0;
            float arm = max(step(a.y, 1.5) * step(inner, a.x) * step(a.x, outer), step(a.x, 1.5) * step(inner, a.y) * step(a.y, outer));
            float line = max(step(a.y, 2.6) * step(inner - 1.0, a.x) * step(a.x, outer + 1.0), step(a.x, 2.6) * step(inner - 1.0, a.y) * step(a.y, outer + 1.0));
            over(o, vec3(0.0), line * 0.85 * crosshair);
            over(o, vec3(0.1, 1.0, 0.3), arm * crosshair);
          }
          over(o, vec3(1.0), flash);
          gl_FragColor = o;
        }`,
    });
    const quad = new THREE.Mesh(this.geometry, this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  set(state: Partial<LensState>): void {
    for (const [key, value] of Object.entries(state)) this.material.uniforms[key].value = value;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
