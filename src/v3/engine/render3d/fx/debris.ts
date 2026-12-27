// Pedaços soltos: terra, lasca, farpa, vidro e cápsula. Voam, quicam, param e ficam no chão até o fim do round.
// Um voo por vez: a CPU acha onde a peça bate (um raio por trecho) e a placa faz a parábola e o giro até lá. Parada, a peça
// não custa conta nenhuma. Tudo no relógio dos efeitos: quem chega no meio já encontra cada uma no lugar.
import * as THREE from 'three';
import { GI_HEAD } from '../gi.ts';
import type { ParticleUniforms } from './layer.ts';
import type { WallTest } from './roomFill.ts';

/** Normal da última parede achada, virada para o ponto dado. Em metros. */
export type NormalTest = (x: number, y: number, z: number) => { x: number; y: number; z: number };
export type PieceKind = 'rock' | 'casing';

export interface Piece {
  /** De onde sai, na cena. */
  x: number; y: number; z: number;
  /** Velocidade em m/s. */
  vx: number; vy: number; vz: number;
  /** Lados em metros. O do meio é a espessura da lasca, ou o comprimento da cápsula. */
  size: readonly [number, number, number];
  r: number; g: number; b: number;
  /** 0 fosco, 1 latão ou vidro. */
  shine?: number;
  /** Voltas por segundo. */
  spin?: number;
  /** Quanto devolve em cada batida, de 0 a 1. */
  bounce?: number;
  /** Some depois disto. Sem ele, fica até o fim do round. */
  seconds?: number;
}

const GRAVITY = 9.81;
/** Batidas até parar de vez. */
const BOUNCES = 4;
/** Mais lenta que isto depois de bater no chão, a peça descansa (m/s). */
const TIRED = 0.75;
/** Voo sem achar nada: caiu para fora do mapa. */
const LOST_SECONDS = 3.2;
const STRIDE = 24;
const FOREVER = 1e9;

const VERTEX = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler3D;
#define varying out
${GI_HEAD}
#undef varying
in vec3 position;
in vec3 normal;
in vec4 aFrom;
in vec4 aFly;
in vec4 aTurn;
in vec4 aSpin;
in vec4 aSize;
in vec4 aTint;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uNow;
uniform float uMetre;
uniform vec3 uEye;
uniform vec3 uHaze;
out vec3 vAt;
out vec3 vNormal;
flat out vec4 vTint;
flat out vec3 vAround;
flat out vec3 vWay;
vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (uNow < aFrom.w || uNow >= aSize.w) return;
  float t = min(uNow, aFly.w) - aFrom.w;
  vec3 c = aFrom.xyz + (aFly.xyz * t - vec3(0.0, ${(GRAVITY / 2).toFixed(4)} * t * t, 0.0)) * uMetre;
  // Menor que um ponto da tela: nem entra.
  if (max(aSize.x, max(aSize.y, aSize.z)) * uMetre < 0.0011 * distance(c, uEye)) return;
  float a = aSpin.w * t * 0.5;
  vec4 s = vec4(aSpin.xyz * sin(a), cos(a));
  vec4 q = vec4(s.w * aTurn.xyz + aTurn.w * s.xyz + cross(s.xyz, aTurn.xyz), s.w * aTurn.w - dot(s.xyz, aTurn.xyz));
  vAt = c + turned(q, position * aSize.xyz) * uMetre;
  vNormal = turned(q, normal / aSize.xyz);
  // Um pouco para fora, como o pó (particles.ts): colada na parede a grade mistura o escuro de dentro dela.
  vec3 near = c + normalize(uEye - c) * 0.45;
  vAround = uGi > 0.5 ? giLight(near).rgb : uHaze * 0.35;
  vWay = uGi > 0.5 ? giWay(near).xyz : vec3(0.0, 1.0, 0.0);
  vTint = aTint;
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DShadow;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uEye;
uniform vec3 uFog;
uniform vec2 uFogRange;
in vec3 vAt;
in vec3 vNormal;
flat in vec4 vTint;
flat in vec3 vAround;
flat in vec3 vWay;
layout(location = 0) out vec4 outColor;
const vec3 WEIGHTS = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec3 n = normalize(vNormal), look = vAt - uEye;
  float far = length(look);
  vec4 m = uShadowMatrix * vec4(vAt, 1.0);
  m.xyz /= m.w;
  float open = any(lessThan(m.xyz, vec3(0.0))) || any(greaterThan(m.xyz, vec3(1.0))) ? 1.0 : textureLod(uShadow, vec3(m.xy, m.z - 0.0008), 0.0);
  float shine = vTint.a;
  vec3 r = reflect(look / far, n);
  vec3 direct = vTint.rgb * uSun * open * (max(dot(n, uSunDir), 0.0) * (1.0 - 0.6 * shine) * 0.31831 + shine * 1.4 * pow(max(dot(r, uSunDir), 0.0), 36.0));
  // Fosco recebe como o chão e a parede em volta (giFacing, em gi.ts); polido devolve o céu que está na direção do reflexo.
  float side = mix(max(0.12, 1.0 + 2.0 * dot(n, vWay)), 0.3 + 2.1 * smoothstep(-0.2, 0.9, dot(r, vWay)), shine);
  vec3 around = vTint.rgb * vAround * side;
  float f = smoothstep(uFogRange.x, uFogRange.y, far);
  float own = dot(direct, WEIGHTS);
  // O alfa da cena guarda a parte de luz direta (post.ts).
  outColor = vec4(mix(direct + around, uFog, f), own / max(1e-4, own + dot(around, WEIGHTS)));
}`;

/** Pedra irregular de lado 1: um icosaedro com os cantos fora do lugar e as faces retas. */
function rockShape(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(0.58, 0);
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // O mesmo canto aparece em cinco faces: o desvio sai da posição, para ele não rasgar.
    const jolt = (n: number) => { const s = Math.sin(x * 127.1 * n + y * 311.7 + z * 74.7 * n) * 43758.5453; return s - Math.floor(s); };
    p.setXYZ(i, x * (0.72 + 0.5 * jolt(1)), y * (0.72 + 0.5 * jolt(2)), z * (0.72 + 0.5 * jolt(3)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Cápsula deitada no eixo Y, de comprimento 1 e raio 0,5: a escala dá a medida de cada calibre. */
function casingShape(): THREE.BufferGeometry {
  const profile = [[0, -0.5], [0.44, -0.5], [0.5, -0.47], [0.5, -0.43], [0.42, -0.41], [0.42, -0.38], [0.5, -0.35], [0.47, 0.2], [0.36, 0.32], [0.36, 0.5], [0.29, 0.5], [0.29, 0.1]];
  const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 9);
  geometry.deleteAttribute('uv');
  return geometry;
}

/** Uma peça que ainda se mexe, ou que já parou. Posição em metros. */
interface Flight {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Quando este voo termina, no relógio dos efeitos, e se depois dele a peça descansa. */
  end: number;
  rest: boolean;
  left: number;
  bounce: number;
  spin: number;
  thick: number;
  gone: number;
  lying: boolean;
  /** Como ela está virada no fim deste voo. */
  readonly turn: THREE.Quaternion;
}

/** Um desenho e as vagas dele: a peça nova toma o lugar da mais velha. */
class Lot {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  readonly flights: Flight[];
  /** Vagas de quem ainda voa. */
  readonly moving = new Set<number>();
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private next = 0;
  private used = 0;

  constructor(shape: THREE.BufferGeometry, capacity: number, material: THREE.RawShaderMaterial) {
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.flights = Array.from({ length: capacity }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, end: 0, rest: false, left: 0, bounce: 0, spin: 0, thick: 0, gone: 0, lying: false, turn: new THREE.Quaternion() }));
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = shape.index;
    geometry.setAttribute('position', shape.getAttribute('position'));
    geometry.setAttribute('normal', shape.getAttribute('normal'));
    ['aFrom', 'aFly', 'aTurn', 'aSpin', 'aSize', 'aTint'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  take(): number {
    const i = this.next;
    this.next = (this.next + 1) % this.flights.length;
    this.used = Math.max(this.used, i + 1);
    this.mesh.geometry.instanceCount = this.used;
    this.mesh.visible = true;
    return i;
  }

  get count(): number { return this.used; }

  /** Escreve `values` a partir da casa `at` da vaga `i`. */
  write(i: number, at: number, values: readonly number[]): void {
    this.data.set(values, i * STRIDE + at);
    this.buffer.addUpdateRange(i * STRIDE + at, values.length);
    this.buffer.needsUpdate = true;
  }

  reset(): void {
    this.moving.clear();
    this.next = this.used = 0;
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }
}

export const MAX_ROCKS = 640;
export const MAX_CASINGS = 220;

export class Debris {
  readonly group = new THREE.Group();
  private readonly wall: WallTest;
  private readonly normal: NormalTest;
  private readonly metre: number;
  private readonly lots: Record<PieceKind, Lot>;
  private readonly material: THREE.RawShaderMaterial;
  private readonly rand: () => number;

  /** `wall` e `normal` em metros. */
  constructor(wall: WallTest, normal: NormalTest, metre: number, uniforms: ParticleUniforms & Record<string, THREE.IUniform>, rand: () => number) {
    this.wall = wall;
    this.normal = normal;
    this.metre = metre;
    this.rand = rand;
    this.material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, toneMapped: false });
    this.lots = { rock: new Lot(rockShape(), MAX_ROCKS, this.material), casing: new Lot(casingShape(), MAX_CASINGS, this.material) };
    this.group.add(this.lots.rock.mesh, this.lots.casing.mesh);
  }

  count(kind: PieceKind): number { return this.lots[kind].count; }
  get moving(): number { return this.lots.rock.moving.size + this.lots.casing.moving.size; }

  /** Lança uma peça no instante `born` do relógio dos efeitos; no passado, ela já aparece onde estaria em `now`. */
  add(kind: PieceKind, p: Piece, born: number, now: number): void {
    const lot = this.lots[kind];
    const i = lot.take();
    const f = lot.flights[i];
    const k = 1 / this.metre;
    [f.x, f.y, f.z, f.vx, f.vy, f.vz] = [p.x * k, p.y * k, p.z * k, p.vx, p.vy, p.vz];
    f.left = BOUNCES;
    f.bounce = p.bounce ?? 0.32;
    f.spin = (p.spin ?? 3) * 6.283;
    f.lying = kind === 'casing';
    f.thick = f.lying ? p.size[0] : p.size[1];
    f.gone = p.seconds ? born + p.seconds : FOREVER;
    f.rest = false;
    const { rand } = this;
    f.turn.set(rand() - 0.5, rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    lot.write(i, 16, [p.size[0], p.size[1], p.size[2], f.gone, p.r, p.g, p.b, p.shine ?? 0]);
    this.fly(lot, i, born);
    lot.moving.add(i);
    this.follow(lot, i, now);
  }

  /** Um voo a partir de `start`: acha a batida e escolhe o giro que leva até ela. */
  private fly(lot: Lot, i: number, start: number): void {
    const f = lot.flights[i];
    const { wall, rand, metre } = this;
    const speed = Math.hypot(f.vx, f.vy, f.vz);
    // Trechos retos curtos o bastante para a parábola não atravessar uma quina.
    const step = THREE.MathUtils.clamp(0.8 / Math.max(0.1, speed), 0.05, 0.14);
    let [x, y, z] = [f.x, f.y, f.z];
    let t = 0;
    let hit: number | null = null;
    while (t < LOST_SECONDS) {
      const n = t + step;
      const [nx, ny, nz] = [f.x + f.vx * n, f.y + f.vy * n - (GRAVITY / 2) * n * n, f.z + f.vz * n];
      hit = wall(x, y, z, nx, ny, nz);
      if (hit !== null) {
        const m = this.normal(x, y, z);
        NORMAL.set(m.x, m.y, m.z);
        t += step * hit;
        [x, y, z] = [x + (nx - x) * hit, y + (ny - y) * hit, z + (nz - z) * hit];
        break;
      }
      [x, y, z, t] = [nx, ny, nz, n];
    }
    const from = [f.x * metre, f.y * metre, f.z * metre, start, f.vx, f.vy, f.vz, start + t];
    FROM.copy(f.turn);
    if (hit === null) {
      // Caiu para fora: some no fim do voo.
      f.gone = Math.min(f.gone, start + t);
      f.rest = true;
      lot.write(i, 19, [f.gone]);
    } else {
      const down = f.vy - GRAVITY * t;
      const into = f.vx * NORMAL.x + down * NORMAL.y + f.vz * NORMAL.z;
      const keep = 0.62;
      const back = (1 + f.bounce / keep) * into;
      [f.vx, f.vy, f.vz] = [(f.vx - back * NORMAL.x) * keep, (down - back * NORMAL.y) * keep, (f.vz - back * NORMAL.z) * keep];
      f.left--;
      const floor = NORMAL.y > 0.45;
      f.rest = floor && (f.left <= 0 || Math.hypot(f.vx, f.vy, f.vz) < TIRED);
      if (!floor && f.left <= -BOUNCES) {
        // Presa entre duas paredes: some em vez de quicar para sempre.
        f.gone = Math.min(f.gone, start + t);
        f.rest = true;
        lot.write(i, 19, [f.gone]);
      }
      const off = f.rest ? f.thick * 0.42 : 0.012;
      [f.x, f.y, f.z] = [x + NORMAL.x * off, y + NORMAL.y * off, z + NORMAL.z * off];
    }
    f.end = start + t;
    let rate = f.spin * (0.5 + rand());
    if (f.rest && hit !== null) {
      this.lie(f);
      // O giro que falta para deitar, mais umas voltas inteiras: ela chega já na posição de descanso.
      TURN.copy(f.turn).multiply(BACK.copy(FROM).invert());
      if (TURN.w < 0) TURN.set(-TURN.x, -TURN.y, -TURN.z, -TURN.w);
      const angle = 2 * Math.acos(Math.min(1, TURN.w));
      const s = Math.sqrt(Math.max(0, 1 - TURN.w * TURN.w));
      if (s > 1e-4) AXIS.set(TURN.x / s, TURN.y / s, TURN.z / s); else AXIS.set(1, 0, 0);
      const span = Math.max(0.02, t);
      rate = (angle + Math.round((rate * span - angle) / 6.2832) * 6.2832) / span;
    } else {
      AXIS.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      f.turn.premultiply(TURN.setFromAxisAngle(AXIS, rate * t));
    }
    lot.write(i, 0, [...from, FROM.x, FROM.y, FROM.z, FROM.w, AXIS.x, AXIS.y, AXIS.z, rate]);
  }

  /** Como a peça fica no chão: lasca deitada na face larga, cápsula deitada no comprimento. */
  private lie(f: Flight): void {
    if (f.lying) {
      SIDE.set(0, 1, 0).applyQuaternion(f.turn).addScaledVector(NORMAL, -SIDE.dot(NORMAL));
      if (SIDE.lengthSq() < 0.01) SIDE.set(1, 0, 0).addScaledVector(NORMAL, -NORMAL.x);
      f.turn.setFromUnitVectors(UP, SIDE.normalize());
    } else f.turn.setFromUnitVectors(UP, NORMAL).multiply(TURN.setFromAxisAngle(UP, this.rand() * 6.283));
  }

  /** Emenda os voos da vaga até `now`. */
  private follow(lot: Lot, i: number, now: number): void {
    const f = lot.flights[i];
    while (f.end <= now) {
      if (f.rest) {
        lot.write(i, 0, [f.x * this.metre, f.y * this.metre, f.z * this.metre, f.end, 0, 0, 0, f.end, f.turn.x, f.turn.y, f.turn.z, f.turn.w, 1, 0, 0, 0]);
        lot.moving.delete(i);
        return;
      }
      this.fly(lot, i, f.end);
    }
  }

  update(now: number): void {
    for (const lot of [this.lots.rock, this.lots.casing]) for (const i of lot.moving) this.follow(lot, i, now);
  }

  reset(): void {
    this.lots.rock.reset();
    this.lots.casing.reset();
  }

  dispose(): void {
    this.lots.rock.mesh.geometry.dispose();
    this.lots.casing.mesh.geometry.dispose();
    this.material.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const NORMAL = new THREE.Vector3();
const AXIS = new THREE.Vector3();
const SIDE = new THREE.Vector3();
const TURN = new THREE.Quaternion();
const BACK = new THREE.Quaternion();
const FROM = new THREE.Quaternion();
