// Vegetação em volta dos mapas: árvore de mata com sapopema, oliveira, cipreste, pinheiro, arbusto e capim. O tronco é malha
// cheia; a copa é feita de cartas com folha recortada (dressing/foliage.ts), com a normal para fora da copa.
import * as THREE from 'three';
import type { Kit, Rand } from '../../src/v3/engine/render3d/dressing/kit.ts';
import { SPRAYS } from '../../src/v3/engine/render3d/dressing/foliage.ts';
import type { Spray } from '../../src/v3/engine/render3d/dressing/foliage.ts';

const span = (rand: Rand, a: number, b: number) => a + (b - a) * rand();
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Junta cartas numa geometria só. */
class Cards {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly sway: number[] = [];
  private readonly index: number[] = [];
  private readonly loose: number;

  /** `loose`: quanto a folha balança, em metros. */
  constructor(loose: number) {
    this.loose = loose;
  }

  /** Carta de `w` x `h` metros. `foot`: `at` é o meio do lado de baixo, e não o centro. */
  add(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, w: number, h: number, spray: Spray, out: (p: THREE.Vector3) => THREE.Vector3, tone: number, foot = false): void {
    const start = this.position.length / 3;
    const [u0, v0] = SPRAYS[spray];
    const flip = this.index.length % 12 ? 1 : 0;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = at.clone().addScaledVector(right, (u - 0.5) * w).addScaledVector(up, (foot ? v : v - 0.5) * h);
      const n = out(p);
      this.position.push(p.x, p.y, p.z);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(u0 + 0.004 + (flip ? 1 - u : u) * 0.992, v0 + 0.004 + v * 0.992);
      const k = tone * (foot ? 0.72 + 0.36 * v : 1);
      this.color.push(k, k, k);
      // Planta de pé no chão: só a ponta mexe.
      this.sway.push(foot && spray === 'grass' ? this.loose * v : this.loose);
    }
    this.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setIndex(this.index);
    return g;
  }
}

const put = (kit: Kit, cards: Cards, tone: string) => kit.add('spray', cards.geometry(), tone, [0, 0, 0], { keepUv: true, clean: true });

/** Galho ou tronco: tubo pelos pontos com raio por ponto; `ridge` marca sulcos de casca. */
function limb(points: THREE.Vector3[], radius: number[], sides: number, ridge = 0, flare: (angle: number, i: number) => number = () => 1): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  let long = 0;
  const side = V(1, 0, 0);
  points.forEach((p, i) => {
    const way = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
    if (Math.abs(way.x) > 0.9) side.set(0, 0, 1);
    const a = side.clone().addScaledVector(way, -side.dot(way)).normalize();
    const b = way.clone().cross(a);
    if (i) long += p.distanceTo(points[i - 1]);
    for (let k = 0; k <= sides; k++) {
      const t = ((k % sides) / sides) * Math.PI * 2;
      const r = radius[i] * flare(t, i) * (1 + ridge * (k % 2 ? -1 : 1));
      const d = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
      const q = p.clone().addScaledVector(d, r);
      position.push(q.x, q.y, q.z);
      normal.push(d.x, d.y, d.z);
      uv.push((k / sides) * Math.max(0.6, radius[0] * 4), long * 0.35);
      const shade = ridge && k % 2 ? 0.72 : 1;
      color.push(shade, shade, shade);
    }
  });
  const row = sides + 1;
  for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < sides; k++) index.push(i * row + k, i * row + k + 1, (i + 1) * row + k, i * row + k + 1, (i + 1) * row + k + 1, (i + 1) * row + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}
const bark = (kit: Kit, g: THREE.BufferGeometry, tone: string) => kit.add('carved', g, tone, [0, 0, 0], { keepUv: true, clean: true });

/** Direção sorteada na esfera, puxada para cima por `lift` (0 = igual para todo lado). */
function around(rand: Rand, lift = 0): THREE.Vector3 {
  const y = Math.min(0.98, Math.max(-0.98, rand() * 2 - 1 + lift));
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - y * y);
  return V(Math.cos(a) * r, y, Math.sin(a) * r);
}

/** Tufo de folhas em volta de `c`: cartas na casca de um elipsoide, viradas para fora com folga. */
function blob(cards: Cards, rand: Rand, c: THREE.Vector3, rx: number, ry: number, count: number, size: number, spray: Spray, heart: THREE.Vector3, tone: number): void {
  const out = (p: THREE.Vector3) => p.clone().sub(c).multiply(V(1 / rx, 1.2 / ry, 1 / rx)).normalize().multiplyScalar(0.7).add(p.clone().sub(heart).normalize().multiplyScalar(0.5)).add(V(0, 0.22, 0)).normalize();
  for (let i = 0; i < count; i++) {
    const d = around(rand, 0.28);
    const deep = span(rand, 0.62, 0.95);
    const at = c.clone().add(V(d.x * rx * deep, d.y * ry * deep, d.z * rx * deep));
    const face = d.clone().add(around(rand).multiplyScalar(0.75)).normalize();
    const right = around(rand).cross(face).normalize();
    const up = face.clone().cross(right);
    const s = size * span(rand, 0.8, 1.2);
    cards.add(at, right, up, s, s, spray, out, tone * span(rand, 0.84, 1.14) * (0.8 + 0.24 * d.y) * (0.72 + 0.32 * deep));
  }
}

export interface TreeOptions { h?: number; /** 1 = perto; menos usa menos cartas, maiores. */ detail?: number; tone?: string; bark?: string }

/** Árvore de mata: tronco reto com sapopemas, galhos altos e copa em vários andares. */
export function jungleTree(kit: Kit, rand: Rand, { h = 15, detail = 1, tone = '#5f7a3a', bark: wood = '#6f6350' }: TreeOptions = {}): void {
  const r = 0.11 + h * 0.018;
  const top = h * span(rand, 0.62, 0.72);
  const lean = [span(rand, -0.05, 0.05) * h, span(rand, -0.05, 0.05) * h];
  const at = (y: number) => { const k = y / h; return V(lean[0] * k * k + Math.sin(k * 5) * 0.12, y, lean[1] * k * k + Math.cos(k * 4) * 0.12); };
  const near = detail > 0.6;
  const levels = near ? [-0.4, 0, 0.35, 0.8, 1.6, 3.2, top * 0.6, top] : [-0.4, 0.6, top * 0.5, top];
  const fins = 3 + Math.floor(rand() * 3);
  const turn = rand() * 6;
  bark(kit, limb(levels.map(at), levels.map((y) => r * (1 - 0.45 * Math.max(0, y) / h)), near ? 14 : 6, near ? 0.05 : 0, (a, i) => {
    const y = Math.max(0, levels[i]);
    return 1 + 1.9 * Math.exp(-y / 0.75) * Math.max(0, Math.cos((a - turn) * fins)) ** 3 + 0.25 * Math.exp(-y / 0.5);
  }), wood);
  const cards = new Cards(0.075);
  const heart = at(h * 0.72);
  const arms = near ? 6 : 3;
  const spread = h * span(rand, 0.2, 0.27);
  const size = near ? h * 0.125 : h * 0.23;
  const each = near ? 34 : 7;
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + rand();
    const from = at(top * span(rand, 0.72, 0.98));
    const out = spread * span(rand, 0.65, 1.05);
    const to = V(from.x + Math.cos(a) * out, h * span(rand, 0.68, 0.84), from.z + Math.sin(a) * out);
    if (near) bark(kit, limb([from, from.clone().lerp(to, 0.5).add(V(0, h * 0.02, 0)), to], [r * 0.42, r * 0.27, r * 0.1], 6), wood);
    blob(cards, rand, to, spread * 0.72, h * 0.13, each, size, 'broad', heart, 1);
  }
  blob(cards, rand, at(h * 0.88), spread * 0.8, h * 0.12, Math.round(each * 1.3), size, 'broad', heart, 1.08);
  put(kit, cards, tone);
}

/** Oliveira: tronco torto e grosso, copa redonda de folha miúda prateada. */
export function olive(kit: Kit, rand: Rand, { h = 5, detail = 1, tone = '#8a9470', bark: wood = '#7d7362' }: TreeOptions = {}): void {
  const near = detail > 0.6;
  const fork = h * span(rand, 0.28, 0.38);
  const bend = span(rand, -0.3, 0.3);
  bark(kit, limb([V(0, -0.3, 0), V(0, 0.1, 0), V(bend * 0.6, fork * 0.6, 0.1), V(bend, fork, 0)], [0.3, 0.26, 0.19, 0.2], near ? 9 : 5, near ? 0.07 : 0, (a, i) => (i < 2 ? 1 + 0.3 * Math.cos(a * 3) : 1)), wood);
  const cards = new Cards(0.04);
  const heart = V(bend, h * 0.62, 0);
  const arms = near ? 4 : 2;
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + rand();
    const to = V(bend + Math.cos(a) * h * 0.22, h * span(rand, 0.55, 0.72), Math.sin(a) * h * 0.22);
    if (near) bark(kit, limb([V(bend, fork * 0.95, 0), V(bend, fork, 0).lerp(to, 0.6).add(V(0, 0.15, 0)), to], [0.13, 0.08, 0.03], 5), wood);
    blob(cards, rand, to, h * 0.21, h * 0.17, near ? 22 : 9, near ? h * 0.17 : h * 0.3, 'small', heart, 1);
  }
  blob(cards, rand, V(bend, h * 0.82, 0), h * 0.22, h * 0.15, near ? 20 : 8, near ? h * 0.17 : h * 0.3, 'small', heart, 1.06);
  put(kit, cards, tone);
}

/** Cipreste: chama verde-escura, em ramos em pé colados ao tronco. */
export function cypress(kit: Kit, rand: Rand, { h = 9, detail = 1, tone = '#4c5f3c', bark: wood = '#6b5d4a' }: TreeOptions = {}): void {
  const near = detail > 0.6;
  bark(kit, limb([V(0, -0.3, 0), V(0, h * 0.25, 0)], [0.17, 0.13], 6), wood);
  const cards = new Cards(0.05);
  const wide = h * span(rand, 0.085, 0.115);
  const count = near ? 58 : 20;
  for (let i = 0; i < count; i++) {
    const k = (i + rand()) / count;
    const y = h * (0.05 + k * 0.86);
    const r = wide * Math.sin(Math.PI * Math.min(1, 0.2 + k * 0.78)) ** 0.75;
    const a = i * 2.39996 + rand() * 0.5;
    const d = V(Math.cos(a), 0, Math.sin(a));
    const right = V(-d.z, 0, d.x).applyAxisAngle(V(0, 1, 0), span(rand, -0.7, 0.7));
    const up = V(0, 1, 0).addScaledVector(d, span(rand, -0.12, 0.16)).normalize();
    const s = near ? 1 : 1.7;
    cards.add(V(d.x * r * 0.62, y, d.z * r * 0.62), right, up, r * 1.35 * s ** 0.5 + 0.12, h * 0.17 * s, 'needle', (p) => V(p.x, 0.12 * h * 0.1, p.z).normalize().add(V(0, 0.2, 0)).normalize(), span(rand, 0.82, 1.14), true);
  }
  put(kit, cards, tone);
}

/** Pinheiro: tronco reto e galhos em andares que caem para fora. */
export function pine(kit: Kit, rand: Rand, { h = 11, detail = 1, tone = '#4f6445', bark: wood = '#6a5847' }: TreeOptions = {}): void {
  const near = detail > 0.6;
  bark(kit, limb([V(0, -0.4, 0), V(0, h * 0.5, 0), V(0, h * 0.96, 0)], [0.1 + h * 0.012, 0.06 + h * 0.007, 0.03], near ? 8 : 5, near ? 0.04 : 0), wood);
  const cards = new Cards(0.055);
  const floors = near ? 16 : 8;
  const reach = h * span(rand, 0.19, 0.24);
  for (let f = 0; f < floors; f++) {
    const k = f / floors;
    const y = h * (0.14 + 0.78 * k);
    const long = reach * (1 - k) ** 0.85 + 0.35;
    const boughs = near ? Math.max(5, Math.round(9 - k * 4)) : 5;
    for (let i = 0; i < boughs; i++) {
      const a = (i / boughs) * Math.PI * 2 + f * 0.9 + span(rand, -0.25, 0.25);
      const d = V(Math.cos(a), 0, Math.sin(a));
      const droop = -0.32 + 0.4 * k + span(rand, -0.1, 0.1);
      const up = d.clone().add(V(0, droop, 0)).normalize();
      const right = V(-d.z, 0, d.x).addScaledVector(V(0, 1, 0), span(rand, -0.3, 0.3)).normalize();
      cards.add(V(d.x * 0.08, y, d.z * 0.08), right, up, long * 0.82, long * 1.12, 'needle', () => d.clone().multiplyScalar(0.55).add(V(0, 0.8, 0)).normalize(), span(rand, 0.8, 1.14) * (0.8 + 0.3 * k), true);
    }
  }
  for (const a of [0, Math.PI / 2]) cards.add(V(0, h * 0.88, 0), V(Math.cos(a), 0, Math.sin(a)), V(0, 1, 0), h * 0.05, h * 0.14, 'needle', () => V(0, 1, 0), 1.1, true);
  put(kit, cards, tone);
}

/** Arbusto: folha larga na mata, miúda no resto. */
export function bush(kit: Kit, rand: Rand, { w = 1.6, h = 1.1, spray = 'small', tone = '#6d7d48', detail = 1 }: { w?: number; h?: number; spray?: Spray; tone?: string; detail?: number } = {}): void {
  const cards = new Cards(0.03);
  const heart = V(0, 0.05, 0);
  const lumps = detail > 0.6 ? 3 : 1;
  for (let i = 0; i < lumps; i++) {
    const a = rand() * 6.28;
    const c = V(Math.cos(a) * w * 0.2, h * span(rand, 0.38, 0.52), Math.sin(a) * w * 0.2);
    blob(cards, rand, c, w * 0.38, h * 0.45, detail > 0.6 ? 7 : 8, Math.max(w, h) * (detail > 0.6 ? 0.55 : 0.8), spray, heart, 1);
  }
  put(kit, cards, tone);
}

/** Moita de capim: duas ou três cartas cruzadas, com a normal do chão para pegar a mesma luz que ele. */
export function grass(kit: Kit, rand: Rand, { w = 0.9, h = 0.45, tone = '#7f8a4c', cards: count = 2 }: { w?: number; h?: number; tone?: string; cards?: number } = {}): void {
  const cards = new Cards(0.07);
  const turn = rand() * Math.PI;
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * Math.PI + span(rand, -0.2, 0.2);
    const right = V(Math.cos(a), 0, Math.sin(a));
    const lean = V(-right.z, 0, right.x).multiplyScalar(span(rand, -0.25, 0.25));
    cards.add(V(span(rand, -0.1, 0.1), -0.04, span(rand, -0.1, 0.1)), right, V(0, 1, 0).add(lean).normalize(), w * span(rand, 0.85, 1.15), h * span(rand, 0.8, 1.2), 'grass', () => V(0, 1, 0), span(rand, 0.86, 1.12), true);
  }
  put(kit, cards, tone);
}

/** Copa de fundo, vista de um lado só (+z): poucas cartas grandes que juntas viram paredão de mata. */
export function backdrop(kit: Kit, rand: Rand, { spray, high, tone }: { spray: Spray; high: number; tone: string }): void {
  const cards = new Cards(0.06);
  const h = high * span(rand, 0.78, 1.25);
  const heart = V(0, h * 0.45, -h * 0.4);
  const out = (p: THREE.Vector3) => p.clone().sub(heart).normalize().add(V(0, 0.25, 0.1)).normalize();
  if (spray === 'needle') {
    for (const [x, k] of [[-0.2, 0.82], [0.18, 1]]) for (const [y, w, tall] of [[0, 0.44, 0.46], [0.24, 0.34, 0.42], [0.5, 0.22, 0.5]]) cards.add(V(x * h, (y * k * h) - 0.4, (x + y * 0.1) * h * 0.2), V(1, 0, 0), V(0, 1, 0), h * w * k, h * tall * k, 'needle', out, (0.7 + 0.5 * y) * span(rand, 0.86, 1.1), true);
  } else for (const [x, y, s, k] of [[0, 0.2, 0.62, 0.62], [-0.24, 0.42, 0.6, 0.82], [0.25, 0.48, 0.58, 0.86], [0.02, 0.72, 0.6, 1.08]]) {
    const right = V(1, span(rand, -0.4, 0.4), span(rand, -0.3, 0.3)).normalize();
    cards.add(V(x * h, y * h, (y - 0.4) * -h * 0.2), right, V(-right.y, right.x, 0).normalize(), h * s, h * s, spray, out, k * span(rand, 0.85, 1.12));
  }
  put(kit, cards, tone);
}
