// Natureza e entulho: tamareira, arbusto, capim, planta em vaso, trepadeira, pedra, tijolo, tábua, papel, garrafa e areia.
import * as THREE from 'three';
import type { Kit, Rand, Vec3 } from '../kit.ts';
import { clayPot } from './crates.ts';
import { aged, boulder, grid, noise, off, pick, Quads, rect, sheet, slab, smooth, span, stud, surface, sweep, turned, vary } from './shapes.ts';
import type { Aging, P2, Tint } from './shapes.ts';

const UP = new THREE.Vector3(0, 1, 0);
const TURN = Math.PI / 2;

export interface NatureOptions {
  w?: number;
  h?: number;
  d?: number;
  tone?: Tint;
  aging?: Aging;
}

const vec = (p: Vec3) => new THREE.Vector3(...p);

/** Folhas soltas com sombra por ponta. Uma face só: o acabamento `leaf` vale dos dois lados, na tela e no traçador de luz. */
class Leaves {
  private readonly q = new Quads();

  /** Folha de 3 ou 4 pontos no espaço da peça; `lean` puxa a normal para cima, como a luz atravessando a folha. */
  blade(points: readonly THREE.Vector3[], shades: readonly number[], lean = 0.5, toward?: THREE.Vector3): void {
    const n = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
    if ((toward ? n.dot(toward) : n.y) < 0) n.negate();
    this.q.face(points.map((p) => p.toArray() as Vec3), n.lerp(toward ?? UP, lean).normalize().toArray() as Vec3, points.map((p) => [p.x + p.z * 0.3, p.y] as P2), shades);
  }

  geometry(): THREE.BufferGeometry {
    return this.q.geometry();
  }
}

/** Galho que afina: três lados, dos pontos do pé à ponta. */
function twig(points: readonly Vec3[], r0: number, r1: number): THREE.BufferGeometry {
  const p = points.map(vec);
  const last = p.length - 1;
  const ring = p.map((at, j) => {
    const way = (p[j + 1] ?? at).clone().sub(p[j - 1] ?? at).normalize();
    const x = new THREE.Vector3(0.31, 0.2, 0.93).cross(way).normalize();
    const z = x.clone().cross(way);
    const r = r0 + ((r1 - r0) * j) / last;
    return [0, 1, 2].map((i) => { const a = -(i / 3) * Math.PI * 2; return at.clone().addScaledVector(x, Math.cos(a) * r).addScaledVector(z, Math.sin(a) * r).toArray() as Vec3; });
  });
  return grid([0, 1, 2].map((i) => ring.map((r) => r[i])), { loop: true });
}

interface Frond { a: number; rise: number; droop: number; long: number; pairs: number; start?: number; from?: number; leaf?: number; stem?: number }

/** Folha de palmeira ou samambaia: nervura em arco e folíolos dos dois lados, com a base larga e a ponta para a frente. */
function frond(rand: Rand, into: Leaves, { a, rise, droop, long, pairs, start = 0, from = 0.15, leaf = 0.2, stem = 0.03 }: Frond): void {
  const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const side = new THREE.Vector3().crossVectors(out, UP).normalize();
  const twist = off(rand, 0.5);
  const n = 7;
  const spine: THREE.Vector3[] = [out.clone().multiplyScalar(stem * 3).setY(start)];
  const ways: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const pitch = rise - droop * t ** 1.35;
    ways.push(out.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch)).addScaledVector(side, twist * 0.16 * t).normalize());
    spine.push(spine[i].clone().addScaledVector(ways[i], long / n));
  }
  const spot = (t: number) => { const f = Math.min(n - 1e-4, Math.max(0, t) * n); const i = Math.floor(f); return spine[i].clone().lerp(spine[i + 1], f - i); };
  for (let i = 0; i < n; i++) {
    const [wp, wq] = [i, i + 1].map((k) => stem * (1 - k / n) ** 0.8 + stem * 0.13);
    into.blade([spine[i].clone().addScaledVector(side, -wp), spine[i].clone().addScaledVector(side, wp), spine[i + 1].clone().addScaledVector(side, wq), spine[i + 1].clone().addScaledVector(side, -wq)], [1.5, 1.5, 1.45, 1.45]);
  }
  for (let k = 0; k < pairs; k++) {
    const t = from + ((1 - from) * (k + 0.5)) / pairs;
    const size = long * leaf * Math.sin(Math.PI * Math.min(1, 0.16 + 0.8 * t)) ** 0.75 + long * 0.012;
    const way = ways[Math.min(n - 1, Math.floor(t * n))];
    const top = new THREE.Vector3().crossVectors(side, way).normalize();
    if (top.y < 0) top.negate();
    const wide = ((1 - from) * long) / pairs;
    for (const s of [-1, 1]) {
      const root = spot(t - 0.02);
      const next = root.clone().addScaledVector(way, wide * 0.72);
      const aim = way.clone().multiplyScalar(0.62 + t * 0.5).addScaledVector(side, s).addScaledVector(top, 0.42 - droop * 0.12 + off(rand, 0.16)).normalize();
      const tip = root.clone().addScaledVector(aim, size * span(rand, 0.88, 1.12)).addScaledVector(UP, (-size * size * 0.55) / Math.max(0.3, long / 2.7));
      into.blade([root, next, tip], [0.6, 0.72, 1.24]);
    }
  }
}

// ─── Tamareira ───────────────────────────────────────────────────────────────

export interface PalmOptions extends NatureOptions {
  /** Altura do tronco até a copa. */
  h?: number;
  /** Comprimento da folha. */
  reach?: number;
  fronds?: number;
  /** Folhas secas caídas junto ao tronco. */
  dead?: number;
  fruit?: boolean;
  /** Quanto o tronco entorta, em metros no topo. */
  lean?: number;
  trunk?: Tint;
}

/** Tamareira: tronco com casca em degraus, folhas em arco com folíolos, saia seca e cachos. A copa passa `reach` da base. */
export function palm(kit: Kit, rand: Rand, { h = 5.2, reach = 2.7, fronds = 21, dead = 6, fruit = rand() < 0.7, lean = off(rand, 0.5), tone = '#77824f', trunk = '#8c755a', aging }: PalmOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.4, dust: 0.16, blotch: 0.2 }));
  const face = rand() * 6;
  const middle = (y: number): P2 => { const k = (y / h) ** 1.7 * lean; return [Math.cos(face) * k, Math.sin(face) * k]; };
  // Casca: cada degrau abre para cima e termina em quina; as pontas alternam, como a base das folhas cortadas.
  const cols = 9;
  const steps = Math.max(8, Math.round(h / 0.2));
  const rows: number[] = [];
  const ring = Array.from({ length: cols }, () => [] as Vec3[]);
  const put = (y: number, r: number, zig: number, turn: number) => {
    rows.push(rows.length);
    for (let i = 0; i < cols; i++) {
      const a = -((i + turn) / cols) * Math.PI * 2;
      const tall = Math.max(0, y + zig * (i % 2 ? 1 : -1) * (h / steps) * 0.24);
      const [cx, cz] = middle(tall);
      const out = r * (1 + 0.05 * Math.sin(a * 2 + y));
      ring[i].push([cx + Math.cos(a) * out, tall, cz + Math.sin(a) * out]);
    }
  };
  const girth = (y: number) => 0.155 + 0.11 * Math.exp(-y / 0.28) + 0.03 * smooth(h * 0.75, h, y);
  for (let k = 0; k < steps; k++) {
    const y = (h * k) / steps;
    put(y, girth(y) * span(rand, 0.93, 1), k ? 1 : 0, k * 0.5);
    put(y + (h / steps) * 0.98, girth(y) * span(rand, 1.13, 1.24), 1, k * 0.5);
  }
  kit.add('carved', grid(ring, { loop: true, hardRows: rows, shade: (i, j) => (j % 2 ? 1.12 : 0.58) * (i % 2 ? 1 : 0.9) }), vary(rand, trunk, 0.08));
  const [tx, tz] = middle(h);
  kit.group([tx, h, tz], 0, () => {
    // Bases de folha cortada em volta da copa.
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4;
      const y = -0.5 + (i / 11) * 0.55;
      kit.group([Math.cos(a) * 0.17, y, Math.sin(a) * 0.17], [0, -a, 0], () => kit.box('carved', [0.07, span(rand, 0.2, 0.32), 0.1], vary(rand, '#9a8058', 0.16), [0.03, 0.05, 0], { bevel: 0.016, turn: [0, 0, -0.42], hide: '-y -x' }));
    }
    const [live, dry] = [new Leaves(), new Leaves()];
    for (let i = 0; i < fronds; i++) {
      const k = i / fronds;
      frond(rand, live, {
        a: i * 2.39996 + off(rand, 0.14), rise: 1.36 - 1.42 * k + off(rand, 0.1), droop: 1.25 + 0.55 * k + off(rand, 0.15), pairs: 22, start: 0.08 - 0.2 * k,
        long: reach * span(rand, 0.86, 1.05) * (0.8 + 0.25 * Math.sin(Math.PI * Math.min(1, k + 0.25))),
      });
    }
    for (let i = 0; i < dead; i++) frond(rand, dry, { a: i * 2.4 + 1.1 + off(rand, 0.4), rise: -0.42 + off(rand, 0.16), droop: 1.1, long: reach * span(rand, 0.5, 0.72), pairs: 12, start: -0.3 - rand() * 0.14 });
    kit.add('leaf', live.geometry(), vary(rand, tone, 0.06), [0, 0, 0], { keepUv: true });
    if (dead) kit.add('leaf', dry.geometry(), vary(rand, '#a58a5c', 0.08), [0, 0, 0], { keepUv: true });
    // Cachos de tâmara.
    if (fruit) for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + rand();
      const [x, z] = [Math.cos(a), Math.sin(a)];
      const drop = span(rand, 0.35, 0.55);
      kit.wire('leaf', [[x * 0.12, -0.02, z * 0.12], [x * 0.36, 0.02, z * 0.36], [x * 0.46, -0.14, z * 0.46]], 0.014, '#c08a35', { sides: 4, steps: 4 });
      kit.group([x * 0.46, -0.12 - drop, z * 0.46], rand() * 6, () => kit.add('carved', turned([[0.02, 0], [0.085, drop * 0.2], [0.095, drop * 0.55], [0.03, drop]], 7, (b, y) => 0.024 * Math.sin(b * 3 + y * 40) + 0.012 * Math.sin(b * 5 + y * 70)), vary(rand, '#7d5230', 0.12)));
    }
  });
}

// ─── Mato ────────────────────────────────────────────────────────────────────

/** Tufo de capim seco ou verde: lâminas em arco, escuras no pé e claras na ponta, com umas hastes de espiga. */
export function grassTuft(kit: Kit, rand: Rand, { w = 0.6, h = 0.45, tone = '#b59c62', blades = 25 }: NatureOptions & { blades?: number } = {}): void {
  const [q, ears] = [new Quads(), new Quads()];
  const flat = (p: THREE.Vector3): P2 => [p.x + p.z * 0.3, p.y];
  for (let i = 0; i < blades; i++) {
    const a = i * 2.39996 + off(rand, 0.5);
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const k = Math.sqrt((i + 0.4) / blades);
    // A lâmina torce: a face não fica sempre virada para o meio do tufo.
    const side = new THREE.Vector3(-out.z, 0, out.x).applyAxisAngle(UP, off(rand, 0.9));
    const foot = out.clone().multiplyScalar(0.075 * k * (w / 0.5) + rand() * 0.015).setY(-0.01);
    const ear = i % 5 === 0;
    const tall = h * (ear ? span(rand, 0.95, 1.12) : span(rand, 0.55, 0.95) * (1.08 - 0.45 * k));
    const far = (w / 2) * k * span(rand, 0.7, 1.05) * (ear ? 0.7 : 1);
    const wide = (ear ? 0.0028 : span(rand, 0.0055, 0.0095)) * (h / 0.42) ** 0.5;
    const mid = foot.clone().addScaledVector(out, far * 0.36).addScaledVector(UP, tall * 0.68);
    const tip = foot.clone().addScaledVector(out, far).addScaledVector(UP, tall * (ear ? 1 : span(rand, 1 - 0.75 * k, 1)));
    const lum = span(rand, 0.86, 1.14);
    const p = [foot.clone().addScaledVector(side, -wide), foot.clone().addScaledVector(side, wide), mid.clone().addScaledVector(side, wide * 0.9), mid.clone().addScaledVector(side, -wide * 0.9), tip];
    // Uma normal só por lâmina, puxada para cima: cinco vértices em vez de sete.
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    if (n.y < 0) n.negate();
    const normal = n.lerp(UP, 0.7).normalize().toArray() as Vec3;
    const at = p.map((v) => v.toArray() as Vec3);
    q.face(at.slice(0, 4), normal, p.slice(0, 4).map(flat), [0.4, 0.4, 0.95, 0.95].map((v) => v * lum));
    q.face([at[3], at[2], at[4]], normal, [flat(p[3]), flat(p[2]), flat(p[4])], [0.95, 0.95, 1.3].map((v) => v * lum));
    if (!ear) continue;
    const way = tip.clone().sub(mid).normalize();
    const spike = [tip.clone().addScaledVector(way, -0.05), tip.clone().addScaledVector(side, 0.009), tip.clone().addScaledVector(way, 0.055), tip.clone().addScaledVector(side, -0.009)];
    ears.face(spike.map((v) => v.toArray() as Vec3), normal, spike.map(flat), [0.9, 1, 1.2, 1]);
  }
  const color = vary(rand, tone, 0.1);
  kit.add('leaf', q.geometry(), color, [0, 0, 0], { keepUv: true });
  kit.add('leaf', ears.geometry(), color.clone().lerp(new THREE.Color('#c9b27c'), 0.5), [0, 0, 0], { keepUv: true });
}

/** Arbusto seco: galhos que abrem e se dividem, com folha miúda. */
export function dryBush(kit: Kit, rand: Rand, { w = 1.1, h = 0.75, tone = '#8a7050', leaf = '#a39257', leaves = 90 }: NatureOptions & { leaf?: Tint; leaves?: number } = {}): void {
  const q = new Leaves();
  const ends: THREE.Vector3[] = [];
  const wood = vary(rand, tone, 0.08);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996 + off(rand, 0.3);
    const k = Math.sqrt((i + 0.6) / 9);
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const reach = (w / 2) * k * span(rand, 0.75, 0.95);
    const tall = h * span(rand, 0.72, 0.98) * (1.08 - 0.45 * k);
    const at = (t: number): Vec3 => [x * (0.03 + reach * t ** 1.25) + 0.05 * w * Math.sin(t * 5 + i), tall * t ** 0.85, z * (0.03 + reach * t ** 1.25) + 0.05 * w * Math.cos(t * 4 + i * 2)];
    kit.add('wood', twig([at(0), at(0.35), at(0.7), at(1)], 0.011, 0.003), wood, [0, 0, 0], { grain: 1, shade: 0.75 + 0.3 * k });
    for (let j = 0; j < 5; j++) {
      const t = 0.3 + 0.14 * j;
      const from = vec(at(t));
      const b = a + (j % 2 ? 1 : -1) * span(rand, 0.4, 1.3);
      const to = from.clone().add(new THREE.Vector3(Math.cos(b), span(rand, 0.35, 1.3), Math.sin(b)).multiplyScalar(w * span(rand, 0.09, 0.17)));
      to.y = Math.min(h, to.y);
      kit.add('wood', twig([from.toArray(), to.toArray()], 0.005, 0.0012), wood, [0, 0, 0], { grain: 1 });
      ends.push(from.clone().lerp(to, 0.55), to);
    }
  }
  for (let i = 0; i < leaves; i++) {
    const at = pick(rand, ends).clone().add(new THREE.Vector3(off(rand, 0.03), off(rand, 0.03), off(rand, 0.03)));
    const [a, size] = [rand() * 6.3, span(rand, 0.026, 0.05)];
    const way = new THREE.Vector3(Math.cos(a), span(rand, -0.3, 0.8), Math.sin(a)).multiplyScalar(size);
    const side = new THREE.Vector3(-way.z, 0, way.x).multiplyScalar(0.3);
    const mid = at.clone().addScaledVector(way, 0.5);
    q.blade([at, mid.clone().add(side), at.clone().add(way), mid.clone().sub(side)], [0.8, 1, 1.2, 1], 0.6);
  }
  kit.add('leaf', q.geometry(), vary(rand, leaf, 0.08), [0, 0, 0], { keepUv: true });
}

/** Samambaia baixa: frondes em arco que saem do mesmo pé, com folíolos rentes e quase em pé na nervura. */
export function fern(kit: Kit, rand: Rand, { w = 1.3, h = 0.6, tone = '#5a7238', n = 9 }: NatureOptions & { n?: number } = {}): void {
  const q = new Leaves();
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const a = i * 2.39996 + off(rand, 0.25);
    const [out, long] = [new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), (w / 2) * span(rand, 1.0, 1.22) * (1 - 0.22 * k)];
    const side = new THREE.Vector3(-out.z, 0, out.x);
    // Arco: sobe perto do pé e cai na ponta; a de dentro fica mais em pé.
    const tall = h * (0.72 + 0.42 * k) * span(rand, 0.85, 1.05);
    const sway = off(rand, 0.12);
    const spine = (t: number) => out.clone().multiplyScalar(0.03 + long * (0.18 + 0.72 * (1 - k * 0.45)) * t ** 1.2).addScaledVector(UP, tall * Math.sin(Math.PI * Math.min(1, t * 0.72 + 0.02)) * (1 - 0.32 * t * t)).addScaledVector(side, sway * t * t * long);
    const lum = span(rand, 0.86, 1.1) * (0.82 + 0.26 * k);
    const steps = 4;
    for (let j = 0; j < steps; j++) {
      const [p, r] = [spine(j / steps), spine((j + 1) / steps)];
      const [wp, wr] = [0.0055 * (1 - (j / steps) * 0.7), 0.0055 * (1 - ((j + 1) / steps) * 0.7)];
      q.blade([p.clone().addScaledVector(side, -wp), p.clone().addScaledVector(side, wp), r.clone().addScaledVector(side, wr), r.clone().addScaledVector(side, -wr)], [0.75, 0.75, 0.95, 0.95]);
    }
    const pairs = 18;
    for (let j = 0; j < pairs; j++) {
      const t = 0.16 + (0.84 * (j + 0.5)) / pairs;
      const [root, next] = [spine(t - 0.014), spine(t + 0.02)];
      const way = next.clone().sub(root).normalize();
      const up = side.clone().cross(way).normalize();
      if (up.y < 0) up.negate();
      const size = long * 0.34 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.77 * t)) ** 0.85 + 0.004;
      for (const s of [-1, 1]) {
        const tip = spine(t).addScaledVector(side, s * size * span(rand, 0.92, 1.06)).addScaledVector(way, size * 0.3).addScaledVector(up, size * (0.16 - 0.3 * t) + off(rand, 0.012));
        q.blade([root, next, tip], [0.55 * lum, 0.72 * lum, 1.2 * lum], 0.55);
      }
    }
  }
  kit.add('leaf', q.geometry(), vary(rand, tone, 0.06), [0, 0, 0], { keepUv: true });
}

/** Moita tropical de folha larga, como taioba: talos em arco e folha em coração, com a nervura funda e a ponta caída. */
export function broadleaf(kit: Kit, rand: Rand, { w = 1.5, h = 1.2, tone = '#4c6b35', n = 12, aging }: NatureOptions & { n?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.08, blotch: 0.14 }));
  const veins = new Leaves();
  const stalks = new Quads();
  const color = vary(rand, tone, 0.06);
  for (let i = 0; i < n; i++) {
    const k = Math.sqrt((i + 0.4) / n);
    const a = i * 2.39996 + off(rand, 0.3);
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-out.z, 0, out.x);
    const size = Math.min(w, h * 1.25) * span(rand, 0.28, 0.4) * (1.08 - 0.2 * k);
    const tall = h * (1.0 - 0.62 * k * k) * span(rand, 0.86, 1) - size * 0.12;
    const reach = Math.max(0.05, (w / 2 - size * 0.62) * k);
    const neck = out.clone().multiplyScalar(reach).setY(tall);
    // Talo de três lados, grosso no pé.
    const mid = out.clone().multiplyScalar(reach * 0.36).setY(tall * 0.6);
    const foot = out.clone().multiplyScalar(0.05 * k).setY(-0.01);
    const line = [foot, mid, neck];
    for (let j = 0; j < 2; j++) for (let e = 0; e < 3; e++) {
      const at = (p: THREE.Vector3, turn: number, r: number) => p.clone().addScaledVector(side, Math.cos(turn) * r).addScaledVector(out, Math.sin(turn) * r);
      const [t0, t1] = [(e / 3) * Math.PI * 2, ((e + 1) / 3) * Math.PI * 2];
      const [r0, r1] = [0.012 - j * 0.004, 0.008 - j * 0.004];
      const [m0, m1] = [t0, t1].map((t) => side.clone().multiplyScalar(Math.cos(t)).addScaledVector(out, Math.sin(t)).toArray() as Vec3);
      stalks.face([at(line[j], t0, r0), at(line[j], t1, r0), at(line[j + 1], t1, r1), at(line[j + 1], t0, r1)].map((p) => p.toArray() as Vec3), [m0, m1, m1, m0], [[0, 0], [0.02, 0], [0.02, 0.2], [0, 0.2]], j ? [0.8, 0.8, 1, 1] : [0.45, 0.45, 0.8, 0.8]);
    }
    // Folha em coração: três fileiras de pontos (borda, nervura, borda), caída para fora, em V aberto e de borda ondulada.
    const pitch = 0.05 - 0.6 * k + off(rand, 0.25);
    const way = out.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch)).addScaledVector(side, off(rand, 0.35)).normalize();
    const flat = side.clone().addScaledVector(way, -side.dot(way)).normalize();
    const up = flat.clone().cross(way).normalize();
    if (up.y < 0) up.negate();
    const lum = span(rand, 0.85, 1.1) * (0.74 + 0.34 * (tall / h));
    const cuts = [[-0.22, 0.17], [-0.08, 0.35], [0.16, 0.43], [0.44, 0.38], [0.74, 0.2], [1, 0]];
    const rib = (t: number) => neck.clone().addScaledVector(way, size * t).addScaledVector(UP, -size * 0.42 * Math.max(0, t) ** 2);
    const land = (p: THREE.Vector3) => p.setY(Math.max(0.015, p.y)).toArray() as Vec3;
    const rows = [-1, 0, 1].map((s) => cuts.map(([t, half], j) => land(rib(s ? t : Math.max(0, t)).addScaledVector(flat, s * half * size).addScaledVector(up, s ? size * (0.1 * (half / 0.42) + 0.03 * Math.sin(j * 2.4 + i * 1.7 + s)) : 0))));
    const turnUp = flat.clone().cross(way).dot(UP) < 0;
    kit.add('leaf', grid(rows, { flip: turnUp, shade: (c, j) => lum * (c === 1 ? 0.78 : 1.02) * (j === 5 ? 1.15 : 1) }), color, [0, 0, 0], { keepUv: true });
    const thin = size * 0.011;
    for (let j = 1; j < 4; j++) {
      const [b0, b1] = [j === 1 ? rib(0) : rib(cuts[j][0]), rib(cuts[j + 1][0])].map((p) => p.addScaledVector(up, 0.0025));
      const [w0, w1] = [thin * (1.3 - j * 0.25), thin * (1.05 - j * 0.25)];
      veins.blade([b0.clone().addScaledVector(flat, -w0), b0.clone().addScaledVector(flat, w0), b1.clone().addScaledVector(flat, w1), b1.clone().addScaledVector(flat, -w1)], [lum, lum, lum, lum], 0.5);
    }
  }
  kit.add('leaf', stalks.geometry(), color.clone().lerp(new THREE.Color('#8a8f55'), 0.45), [0, 0, 0], { keepUv: true });
  kit.add('leaf', veins.geometry(), color.clone().lerp(new THREE.Color('#b9c07c'), 0.5), [0, 0, 0], { keepUv: true });
}

export interface PottedOptions extends NatureOptions {
  style?: 'agave' | 'geranium' | 'palm';
  /** Cor do vaso. */
  pot?: Tint;
  flower?: Tint;
}

/** Planta em vaso de barro. `w` é a largura do vaso e `h` a altura dele; a planta passa por cima. */
export function pottedPlant(kit: Kit, rand: Rand, { w = 0.42, h = 0.36, style = 'geranium', tone, pot = '#a8643f', flower = '#b3423a', aging }: PottedOptions = {}): void {
  clayPot(kit, rand, { w, h, shape: 'planter', tone: pot, aging });
  kit.add('sand', turned([[w * 0.41, h * 0.87], [w * 0.25, h * 0.9], [0.0001, h * 0.91]], 10), '#5a4632', [0, 0, 0], { keepUv: true });
  kit.weather(null);
  const q = new Leaves();
  kit.group([0, h * 0.89, 0], rand() * 6, () => {
    if (style === 'palm') {
      for (let i = 0; i < 9; i++) frond(rand, q, { a: i * 2.39996, rise: 1.35 - 0.7 * (i / 9), droop: 1.4, long: w * span(rand, 1.5, 1.9), pairs: 13, from: 0.3, leaf: 0.25, stem: 0.008 });
      kit.add('leaf', q.geometry(), vary(rand, tone ?? '#5f7a42', 0.08), [0, 0, 0], { keepUv: true });
    }
    if (style === 'agave') {
      // Folha carnuda em V: duas faixas por lado, de base larga e ponta em espinho.
      const g = new Quads();
      for (let i = 0; i < 17; i++) {
        const [a, k] = [i * 2.39996, i / 17];
        const long = w * span(rand, 0.95, 1.15) * (1.05 - 0.25 * k);
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const side = new THREE.Vector3(-out.z, 0, out.x);
        const row = (t: number) => {
          const pitch = 0.35 + 1.05 * k + 0.35 * t;
          const mid = out.clone().multiplyScalar(0.02 + long * t * Math.cos(pitch)).addScaledVector(UP, 0.01 + long * t * Math.sin(pitch));
          const wide = w * 0.115 * Math.sin(Math.PI * Math.min(1, 0.3 + 0.7 * t)) ** 0.8;
          const lift = UP.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(out, -Math.sin(pitch));
          return [mid.clone().addScaledVector(side, -wide).addScaledVector(lift, wide * 0.55), mid, mid.clone().addScaledVector(side, wide).addScaledVector(lift, wide * 0.55), lift] as const;
        };
        const rows = [0, 0.3, 0.65, 1].map(row);
        for (let j = 0; j < 3; j++) for (const s of [0, 1]) for (const under of [1, -1]) {
          const [p, r] = [rows[j], rows[j + 1]];
          const normal = p[3].clone().addScaledVector(side, s ? -0.45 : 0.45).multiplyScalar(under).normalize().toArray() as Vec3;
          const drop = (v: THREE.Vector3, up: THREE.Vector3, middle: boolean) => v.clone().addScaledVector(up, under > 0 ? 0 : middle ? -0.014 : -0.002).toArray() as Vec3;
          g.face([drop(p[s], p[3], s === 1), drop(p[s + 1], p[3], s === 0), drop(r[s + 1], r[3], s === 0), drop(r[s], r[3], s === 1)], normal, [[0, 0], [0.03, 0], [0.03, 0.1], [0, 0.1]], (j ? [1, 1, 1.12, 1.12] : [0.55, 0.55, 1, 1]).map((v) => v * (under > 0 ? 1 : 0.85)));
        }
      }
      kit.add('leaf', g.geometry(), vary(rand, tone ?? '#7f9478', 0.06), [0, 0, 0], { keepUv: true });
    }
    if (style === 'geranium') {
      const blooms: THREE.Vector3[] = [];
      for (let i = 0; i < 12; i++) {
        const [a, k] = [i * 2.39996, Math.sqrt((i + 0.4) / 12)];
        const top = new THREE.Vector3(Math.cos(a) * w * 0.62 * k, w * span(rand, 0.5, 0.95) * (1.1 - 0.5 * k), Math.sin(a) * w * 0.62 * k);
        kit.add('leaf', twig([[top.x * 0.15, 0, top.z * 0.15], [top.x * 0.5, top.y * 0.6, top.z * 0.5], top.toArray()], 0.007, 0.003), '#6f6a45');
        if (i % 2 === 0) blooms.push(top.clone().add(new THREE.Vector3(0, w * 0.16, 0)));
        for (let j = 0; j < 9; j++) {
          const t = span(rand, 0.35, 1);
          const at = new THREE.Vector3(top.x * (0.15 + 0.85 * t), top.y * t, top.z * (0.15 + 0.85 * t)).add(new THREE.Vector3(off(rand, 0.05), off(rand, 0.03), off(rand, 0.05)));
          const b = a + off(rand, 1.8);
          const size = span(rand, 0.032, 0.056);
          const way = new THREE.Vector3(Math.cos(b), span(rand, -0.5, 0.35), Math.sin(b)).normalize().multiplyScalar(size);
          const side = new THREE.Vector3(-way.z, 0, way.x).normalize().multiplyScalar(size * 0.62);
          const mid = at.clone().addScaledVector(way, 0.55);
          const lum = 0.55 + 0.6 * t + off(rand, 0.1);
          q.blade([at, mid.clone().add(side), at.clone().add(way).add(new THREE.Vector3(0, -size * 0.2, 0)), mid.clone().sub(side)], [lum * 0.8, lum * 1.1, lum * 1.15, lum * 1.1], 0.55);
        }
      }
      kit.add('leaf', q.geometry(), vary(rand, tone ?? '#5e7a3f', 0.08), [0, 0, 0], { keepUv: true });
      const petals = new Leaves();
      for (const at of blooms) {
        kit.add('leaf', twig([[at.x * 0.7, at.y - w * 0.24, at.z * 0.7], at.toArray()], 0.004, 0.003), '#6f7a45');
        for (let j = 0; j < 11; j++) {
          const n = new THREE.Vector3(off(rand, 1), rand() * 1.1 - 0.1, off(rand, 1)).normalize();
          const c = at.clone().addScaledVector(n, 0.03);
          const u = n.clone().cross(new THREE.Vector3(0.3, 0.8, 0.5)).normalize().multiplyScalar(0.016);
          const v = n.clone().cross(u).normalize().multiplyScalar(0.016);
          petals.blade([c.clone().add(u), c.clone().add(v), c.clone().sub(u), c.clone().sub(v)], [1.15, 1, 0.8, 1], 0.3, n);
        }
      }
      kit.add('leaf', petals.geometry(), vary(rand, flower, 0.08), [0, 0, 0], { keepUv: true, clean: true });
    }
  });
}

export interface PlanterOptions extends NatureOptions {
  /** Vaso redondo no lugar da jardineira. */
  round?: boolean;
  /** Cor da pedra. */
  stone?: Tint;
  flower?: Tint;
}

/** Jardineira ou vaso de pedra lavrada com flor. `h` é a altura da pedra; as flores sobem mais uns 35 cm. */
export function planter(kit: Kit, rand: Rand, { w = 1, d, h = 0.42, round = false, stone = '#b9a888', tone = '#5a7540', flower, aging }: PlanterOptions = {}): void {
  const deep = d ?? (round ? w : 0.42);
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.1, footColor: '#6f6a4e', dust: 0.12, blotch: 0.26 }));
  const rock = vary(rand, stone, 0.06);
  const seed = rand() * 50;
  // Limo que escorre da borda.
  const moss = new THREE.Color('#5c5b3f');
  const stain = (at: THREE.Vector3, _: THREE.Vector3, c: THREE.Color) => { c.lerp(moss, 0.55 * smooth(0.5, 0.85, noise(at.x * 7 + seed, at.y * 1.6, at.z * 7) + 0.16 * smooth(h * 0.4, h, at.y))); };
  if (round) {
    const r = w / 2;
    kit.add('carved', turned([[r * 0.62, 0], [r * 0.64, h * 0.1], [r * 0.52, h * 0.17], [r * 0.7, h * 0.38], [r * 0.88, h * 0.68], [r * 0.9, h * 0.82], [r, h * 0.86], [r, h * 0.97], [r * 0.96, h], [r * 0.82, h], [r * 0.8, h * 0.9]], 14), rock, [0, 0, 0], { keepUv: true, paint: stain });
  } else {
    kit.box('carved', [w - 0.03, 0.055, deep - 0.03], rock, [0, 0.0275, 0], { bevel: 0.01, hide: '-y', cuts: [3, 1, 1], edge: 1.1, paint: stain });
    kit.box('carved', [w - 0.08, h - 0.12, deep - 0.08], rock, [0, h / 2 - 0.005, 0], { bevel: 0.008, hide: '-y +y', cuts: [4, 2, 2], edge: 1.12, paint: stain });
    for (const [long, z, yaw] of [[w, deep / 2, 0], [w, deep / 2, Math.PI], [deep, w / 2, TURN], [deep, w / 2, -TURN]]) kit.group([0, 0, 0], yaw, () => kit.add('carved', slab(rect(long * 0.94 - 0.18, h * 0.42), 0.012, 0.008, { edge: 0.86 }), rock, [0, h * 0.47, z - 0.0405], { paint: stain }));
    kit.group([0, h - 0.075, 0], [-TURN, 0, 0], () => kit.add('carved', sweep([[-0.055, -0.03], [-0.055, 0.067], [-0.047, 0.075], [-0.006, 0.075], [0.002, 0.066], [0.002, 0.024], [-0.03, 0]], [[-w / 2, -deep / 2], [-w / 2, deep / 2], [w / 2, deep / 2], [w / 2, -deep / 2]], { closed: true, step: 0.5 }), rock, [0, 0, 0], { keepUv: true, paint: stain }));
  }
  const [ix, iz] = [w / 2 - (round ? w * 0.1 : 0.05), deep / 2 - (round ? w * 0.1 : 0.05)];
  if (round) kit.add('sand', turned([[ix, h * 0.91], [0.0001, h * 0.95]], 10), '#54412e', [0, 0, 0], { keepUv: true });
  else kit.add('sand', sheet([[-ix, h - 0.05, iz], [ix, h - 0.05, iz], [ix, h - 0.05, -iz], [-ix, h - 0.05, -iz]], 3, 1), '#54412e');
  // Folhagem: monte de folha redonda, funda e escura no meio; as flores em bola por cima e umas caindo da borda.
  kit.weather(null);
  const [q, petals] = [new Leaves(), new Leaves()];
  const area = round ? Math.PI * ix * iz : 4 * ix * iz;
  const spot = (k: number): P2 => { const [a, r] = [rand() * 6.3, Math.sqrt(rand()) * k]; return round ? [Math.cos(a) * ix * r, Math.sin(a) * iz * r] : [off(rand, ix * k), off(rand, iz * k)]; };
  const mound = (x: number, z: number) => 0.27 * Math.max(0.1, 1 - 0.8 * Math.max(Math.abs(x) / ix, Math.abs(z) / iz) ** 3) * (0.62 + 0.75 * noise(x * 4 + seed, z * 4));
  // Copa escura por baixo: folha grande deitada, que esconde a terra.
  const under = Math.round(16 + area * 42);
  for (let i = 0; i < under + Math.round(64 + area * 150); i++) {
    const low = i < under;
    const [x, z] = spot(low ? 0.96 : 1.1);
    const k = low ? 0.3 : 0.45 + 0.55 * rand() ** 0.7;
    const at = new THREE.Vector3(x, h - 0.04 + mound(x, z) * k, z);
    const b = Math.atan2(z / iz, x / ix) + off(rand, 1.3);
    const size = low ? span(rand, 0.13, 0.18) : span(rand, 0.065, 0.115);
    const way = new THREE.Vector3(Math.cos(b), low ? off(rand, 0.15) : span(rand, -0.4, 0.5), Math.sin(b)).normalize().multiplyScalar(size);
    const side = new THREE.Vector3(-way.z, 0, way.x).normalize().multiplyScalar(size * 0.56);
    const mid = at.clone().addScaledVector(way, 0.55).add(new THREE.Vector3(0, size * 0.12, 0));
    const lum = low ? 0.42 : 0.42 + 0.68 * k + off(rand, 0.1);
    q.blade([at, mid.clone().add(side), at.clone().add(way), mid.clone().sub(side)], [lum * 0.75, lum * 1.08, lum * 1.18, lum * 1.08], 0.55);
  }
  // Flor em bola de pétalas, pousada na folhagem.
  const blooms = Math.round(8 + area * 14);
  for (let i = 0; i < blooms; i++) {
    const [x, z] = spot(0.95);
    const r = span(rand, 0.026, 0.042);
    const c = new THREE.Vector3(x, h - 0.04 + mound(x, z) + r * span(rand, 0.4, 1.3), z);
    for (let j = 0; j < 8; j++) {
      const n = new THREE.Vector3(Math.cos(j * 2.4), 0.05 + (j / 8) * 0.95, Math.sin(j * 2.4)).add(new THREE.Vector3(off(rand, 0.2), off(rand, 0.1), off(rand, 0.2))).normalize();
      const u = n.clone().cross(new THREE.Vector3(0.3, 0.8, 0.5)).normalize().multiplyScalar(r * 0.8);
      const v = n.clone().cross(u).normalize().multiplyScalar(r * 0.8);
      const at = c.clone().addScaledVector(n, r * 0.9);
      petals.blade([at.clone().add(u), at.clone().add(v), at.clone().sub(u), at.clone().sub(v)], [1.12, 1, 0.74, 0.92], 0.3, n);
    }
  }
  kit.add('leaf', q.geometry(), vary(rand, tone, 0.06), [0, 0, 0], { keepUv: true });
  kit.add('leaf', petals.geometry(), vary(rand, flower ?? pick(rand, ['#b3382f', '#c25a78', '#c99a3c', '#cfc5b4']), 0.06), [0, 0, 0], { keepUv: true });
}

export interface IvyOptions extends NatureOptions {
  /** Desce do alto em vez de subir do chão. A origem fica na borda de baixo de qualquer jeito. */
  hang?: boolean;
  /** Folhas por metro quadrado. */
  dense?: number;
}

/** Camada de trás da trepadeira: folha grande e escura, rente à parede, que fecha o vão entre as da frente. */
function underLeaves(rand: Rand, q: Leaves, n: number, spot: () => P2, h: number): void {
  const front = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < n; i++) {
    const [x, y] = spot();
    const [a, size, z] = [-Math.PI / 2 + off(rand, 0.8), span(rand, 0.15, 0.24), span(rand, 0.008, 0.02)];
    const way = new THREE.Vector3(Math.cos(a), Math.sin(a), 0.04);
    const side = way.clone().cross(front).normalize();
    const root = new THREE.Vector3(x, Math.min(h, Math.max(size * 0.95, y + size * 0.4)), z);
    const mid = root.clone().addScaledVector(way, size * 0.4);
    const lum = span(rand, 0.4, 0.58);
    q.blade([root, mid.clone().addScaledVector(side, size * 0.42), root.clone().addScaledVector(way, size), mid.clone().addScaledVector(side, -size * 0.42)], [lum, lum, lum * 1.1, lum], 0.2, front);
  }
}

/** Trepadeira na parede: ramos que se espalham e folhas em camada, com as de baixo na sombra. */
export function ivy(kit: Kit, rand: Rand, { w = 1.7, h = 2.3, hang = false, tone = '#5d7340', dense = 33, aging }: IvyOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.1, blotch: 0.3 }));
  const spots: THREE.Vector3[] = [];
  const stems = Math.max(3, Math.round(w * 3));
  for (let i = 0; i < stems; i++) {
    let x = (w / 2) * (hang ? -0.95 + (1.9 * (i + 0.5)) / stems : off(rand, 0.35));
    let way = off(rand, 0.5) + (hang ? 0 : ((i + 0.5) / stems - 0.5) * 1.5);
    const tall = h * span(rand, hang ? 0.35 : 0.6, 1);
    const line: Vec3[] = [];
    for (let j = 0; j <= 5; j++) {
      const y = (tall * j) / 5;
      line.push([x, hang ? h - y : y, 0.008 + rand() * 0.014]);
      way = way * 0.75 + off(rand, 0.42);
      x = Math.max(-w / 2, Math.min(w / 2, x + (way * tall) / 5));
      if (j) for (let k = 0; k < 5; k++) spots.push(vec(line[j - 1]).lerp(vec(line[j]), rand()));
    }
    kit.add('wood', twig(line, 0.009, 0.003), '#6d5a44', [0, 0, 0], { grain: 1 });
  }
  const q = new Leaves();
  const front = new THREE.Vector3(0, 0, 1);
  underLeaves(rand, q, Math.round(w * h * dense * 0.36), () => { const s = pick(rand, spots); return [s.x + off(rand, 0.12), s.y + off(rand, 0.1)]; }, h);
  for (let i = 0; i < w * h * dense; i++) {
    const s = pick(rand, spots);
    const near = rand();
    const at = new THREE.Vector3(s.x + off(rand, 0.16), Math.min(h, Math.max(0.02, s.y + off(rand, 0.13))), 0.014 + near * 0.075);
    const size = span(rand, 0.09, 0.165);
    const a = -Math.PI / 2 + off(rand, 1);
    const way = new THREE.Vector3(Math.cos(a), Math.sin(a), span(rand, -0.1, 0.5) * (0.4 + near)).normalize();
    const side = way.clone().cross(front).normalize();
    const tip = at.clone().addScaledVector(way, size);
    const lum = 0.52 + 0.62 * near + off(rand, 0.1);
    // Três pontas: lóbulo do lado, cintura e ponta; as metades dobram na nervura.
    for (const m of [-1, 1]) {
      const spot = (t: number, wide: number) => at.clone().addScaledVector(way, size * t).addScaledVector(side, m * size * wide).add(new THREE.Vector3(0, 0, size * wide * 0.26));
      const waist = spot(0.48, 0.23);
      q.blade([at, spot(0.06, 0.52), waist], [lum * 0.82, lum * 1.12, lum], 0.35, front);
      q.blade([at, waist, tip], [lum * 0.82, lum, lum * 1.2], 0.35, front);
    }
  }
  kit.add('leaf', q.geometry(), vary(rand, tone, 0.06), [0, 0, 0], { keepUv: true });
}

/** Cortina de cipó pendurada na parede: fios que caem de `h` em alturas diferentes, com folha comprida virada para baixo. */
export function vines(kit: Kit, rand: Rand, { w = 2, h = 2, tone = '#55703a', dense = 1, aging }: IvyOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0, dust: 0.06, blotch: 0.3 }));
  const [q, cords] = [new Leaves(), new Quads()];
  const front = new THREE.Vector3(0, 0, 1);
  const strands = Math.max(4, Math.round(w * 9 * dense));
  const seed = rand() * 50;
  const strand: P2[] = [];
  for (let i = 0; i < strands; i++) {
    const x0 = -w / 2 + (w * (i + 0.5 + off(rand, 0.35))) / strands;
    // Comprimento em ondas: tufos compridos ao lado de falhas.
    const long = Math.min(h, h * Math.max(0.22, Math.min(1, 0.2 + 1.05 * noise(x0 * 2.1 + seed, 3) + off(rand, 0.18))));
    const [depth, phase, swing] = [span(rand, 0.02, 0.11), rand() * 6, span(rand, 0.01, 0.045)];
    const at = (t: number) => new THREE.Vector3(x0 + swing * Math.sin(t * 4 + phase) * t, h - long * t, 0.015 + depth * Math.min(1, t * 5) + 0.02 * Math.sin(t * 5 + phase * 2) * t);
    const parts = Math.max(2, Math.round(long / 0.6));
    for (let j = 0; j < parts; j++) {
      const [p, r] = [at(j / parts), at((j + 1) / parts)];
      cords.face([[p.x - 0.0035, p.y, p.z], [p.x + 0.0035, p.y, p.z], [r.x + 0.0025, r.y, r.z], [r.x - 0.0025, r.y, r.z]], [0, 0.2, 0.98], [[0, 0], [0.01, 0], [0.01, 0.5], [0, 0.5]], 0.8);
    }
    strand.push([x0, long]);
    const leaves = Math.max(3, Math.round(long * 7.2));
    for (let j = 0; j < leaves; j++) {
      const t = (j + 0.4 + off(rand, 0.3)) / leaves;
      const s = j % 2 ? 1 : -1;
      const root = at(Math.max(0, t));
      const size = span(rand, 0.105, 0.18) * (1.1 - 0.35 * t);
      const a = -Math.PI / 2 + s * span(rand, 0.25, 0.95);
      const way = new THREE.Vector3(Math.cos(a), Math.sin(a), span(rand, 0.05, 0.6)).normalize();
      const side = way.clone().cross(front).normalize();
      const mid = root.clone().addScaledVector(way, size * 0.42);
      const tip = root.clone().addScaledVector(way, size).add(new THREE.Vector3(0, -size * 0.16, -size * 0.1));
      const lum = (0.62 + 3.4 * depth) * span(rand, 0.84, 1.14) * (t < 0.12 ? 0.85 : 1);
      const crease = off(rand, 0.1) * size;
      q.blade([root, mid.clone().addScaledVector(side, size * 0.3).addScaledVector(front, crease), tip, mid.clone().addScaledVector(side, -size * 0.3).addScaledVector(front, -crease)], [0.75 * lum, lum, 1.18 * lum, lum], 0.35, front);
    }
  }
  underLeaves(rand, q, Math.round(w * h * 13 * dense), () => { const [x, long] = pick(rand, strand); return [x + off(rand, 0.07), h - long * rand() * 0.86]; }, h);
  // Emaranhado na borda de cima, que esconde de onde os fios nascem.
  for (let i = 0; i < w * 13 * dense; i++) {
    const at = new THREE.Vector3(off(rand, w / 2), h - rand() * 0.2, span(rand, 0.02, 0.15));
    const a = -Math.PI / 2 + off(rand, 1.25);
    const size = span(rand, 0.12, 0.2);
    const way = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.8, span(rand, 0.1, 0.8)).normalize();
    const side = way.clone().cross(front).normalize();
    const mid = at.clone().addScaledVector(way, size * 0.42);
    const lum = 0.7 + 2.2 * at.z + off(rand, 0.1);
    q.blade([at, mid.clone().addScaledVector(side, size * 0.32), at.clone().addScaledVector(way, size), mid.clone().addScaledVector(side, -size * 0.32)], [0.7 * lum, lum, 1.15 * lum, lum], 0.45, front);
  }
  const color = vary(rand, tone, 0.06);
  kit.add('leaf', cords.geometry(), color.clone().lerp(new THREE.Color('#6a5a3a'), 0.55), [0, 0, 0], { keepUv: true });
  kit.add('leaf', q.geometry(), color, [0, 0, 0], { keepUv: true });
}

// ─── Pedra, tijolo e entulho ─────────────────────────────────────────────────

/** Pilha de lenha: toras e metades rachadas, com a ponta clara, a casca escura e dois mourões em cada lado. */
export function firewood(kit: Kit, rand: Rand, { w = 1.7, h = 0.95, d = 0.42, tone = '#c39f70', bark = '#5b4937', aging }: NatureOptions & { bark?: Tint } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.12, dust: 0.16, blotch: 0.16 }));
  const inner = w - 0.14;
  const cols = Math.max(3, Math.round(inner / 0.17));
  const step = inner / cols;
  const rise = step * 0.87;
  const rows = Math.max(1, Math.round((h - 0.02) / rise));
  const tall = (h - 0.02) / rows;
  const [skin, ends] = [new Quads(), new Quads()];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const shift = (j % 2 ? 0.25 : -0.25) * step;
    const [cx, cy] = [-inner / 2 + (i + 0.5) * step + shift + off(rand, 0.006), (j + 0.5) * tall + 0.004];
    if (j === rows - 1 && rand() < 0.3) continue;
    // Tora inteira de seis lados ou metade rachada de quatro.
    const split = rand() < 0.42;
    const n = split ? 4 : 6;
    const [a0, r] = [rand() * 6.3, step * (split ? 0.6 : 0.52) * span(rand, 0.9, 1.06)];
    const rim = Array.from({ length: n }, (_, k) => {
      const a = split ? a0 + [-1.35, -0.45, 0.45, 1.35][k] : a0 + (k / 6) * Math.PI * 2;
      const k2 = r * span(rand, 0.9, 1.06);
      return [cx + Math.cos(a) * k2 - (split ? Math.cos(a0) * r * 0.42 : 0), Math.max(0, cy + Math.sin(a) * k2 - (split ? Math.sin(a0) * r * 0.42 : 0))] as P2;
    });
    const [front, back, lum, grey] = [d / 2 - rand() * 0.045, -d / 2 + rand() * 0.045, span(rand, 0.74, 1.12), rand()];
    for (let k = 0; k < n; k++) {
      const [p, q] = [rim[k], rim[(k + 1) % n]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const face: Vec3 = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l, 0];
      // A face rachada da metade é madeira clara; o resto é casca.
      (split && k === 3 ? ends : skin).face([[p[0], p[1], front], [q[0], q[1], front], [q[0], q[1], back], [p[0], p[1], back]], face, [[0, 0], [l, 0], [l, d], [0, d]], lum * (split && k === 3 ? 0.8 : 1));
    }
    const heart: P2 = [rim.reduce((t, p) => t + p[0], 0) / n + off(rand, 0.008), rim.reduce((t, p) => t + p[1], 0) / n + off(rand, 0.008)];
    const [dark, light] = [(0.72 + 0.14 * grey) * lum, (0.98 + 0.1 * grey) * lum];
    for (let k = 0; k < n; k++) {
      const [p, q] = [rim[k], rim[(k + 1) % n]];
      ends.face([[heart[0], heart[1], front + 0.002], [p[0], p[1], front], [q[0], q[1], front]], [0, 0, 1], [heart, p, q], [dark, light, light]);
    }
    for (let k = 1; k < n - 1; k++) ends.face([rim[0], rim[k], rim[k + 1]].map((p) => [p[0], p[1], back] as Vec3), [0, 0, -1], [rim[0], rim[k], rim[k + 1]], light);
  }
  kit.add('wood', skin.geometry(), vary(rand, bark, 0.06), [0, 0, 0], { keepUv: true, wide: true });
  kit.add('wood', ends.geometry(), vary(rand, tone, 0.05), [0, 0, 0], { keepUv: true, wide: true });
  kit.add('cloth', sheet([[-inner / 2, 0.01, 0], [inner / 2, 0.01, 0], [inner / 2, h - tall, 0], [-inner / 2, h - tall, 0]]), '#1a1510', [0, 0, 0], { clean: true });
  for (const m of [-1, 1]) for (const z of [-1, 1]) kit.box('wood', [0.07, h + 0.06, 0.07], vary(rand, '#7d6850', 0.1), [m * (w / 2 - 0.035), (h + 0.06) / 2, z * (d / 2 - 0.09)], { bevel: 0.008, edge: 1.15, hide: '-y', cuts: [1, 2, 1], turn: [0, off(rand, 0.1), -m * 0.02] });
}

/** Grupo de pedras: uma grande e as menores em volta. */
export function rocks(kit: Kit, rand: Rand, { w = 1, h = 0.45, d = 0.8, tone = '#a98f6c', n = 6, aging }: NatureOptions & { n?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.08, dust: 0.35, blotch: 0.22 }));
  for (let i = 0; i < n; i++) {
    const k = i === 0 ? 0.66 : span(rand, 0.12, 0.36) * (i < 3 ? 1.2 : 0.8);
    const a = i * 2.39996 + 0.6;
    const far = i === 0 ? 0 : 1;
    const [rw, rd] = [w * k * span(rand, 0.85, 1.1), d * k * span(rand, 0.85, 1.1)];
    kit.group([far * Math.cos(a) * (w - rw) * 0.5, -0.015, far * Math.sin(a) * (d - rd) * 0.5], [off(rand, 0.1), rand() * 6, off(rand, 0.1)], () =>
      kit.add('carved', boulder(rand, rw, i === 0 ? h : h * k * 1.5, rd, i === 0 ? { cols: 11, rows: 6, rough: 0.34 } : { cols: 7, rows: 4, rough: 0.3 }), vary(rand, tone, 0.12, 0.01), [0, 0, 0], { keepUv: true }));
  }
}

const BRICK: Vec3 = [0.22, 0.062, 0.106];

/** Um tijolo, inteiro ou quebrado, às vezes com massa grudada. Origem no centro da base. */
function brick(kit: Kit, rand: Rand, tone: Tint, broken = rand() < 0.25): void {
  const long = BRICK[0] * (broken ? span(rand, 0.4, 0.7) : 1);
  const color = vary(rand, tone, 0.2, 0.014);
  const [seed, cut] = [rand() * 40, off(rand, 0.35)];
  kit.box('carved', [long, BRICK[1], BRICK[2]], color, [0, BRICK[1] / 2, 0], {
    bevel: 0.006, edge: 1.12, cuts: [broken ? 2 : 1, 1, 1],
    // Ponta quebrada na diagonal.
    bend: broken ? (at) => { if (at.x > long * 0.3) at.x -= Math.abs(at.z) * cut + 0.02 * noise(at.y * 30 + seed, at.z * 30); } : undefined,
  });
  if (rand() < 0.25) kit.add('concrete', boulder(rand, long * 0.86, 0.011, BRICK[2] * 0.9, { cols: 8, rows: 2, cut: 0, rough: 0.5 }), color.clone().lerp(new THREE.Color('#ab9f8b'), 0.7), [0, BRICK[1] - 0.004, 0]);
}

/** Tijolos soltos: pilha arrumada com uns caídos, ou espalhados. */
export function looseBricks(kit: Kit, rand: Rand, { w = 0.95, d = 0.7, tone = '#9a6146', n = 16, pile = true, aging }: NatureOptions & { n?: number; pile?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.4, footHeight: 0.05, dust: 0.35, blotch: 0.24 }));
  const stacked = pile ? Math.floor(n * 0.66) : 0;
  for (let i = 0; i < stacked; i++) {
    const [row, col] = [Math.floor(i / 4), i % 4];
    const across = row % 2 === 1;
    const [x, z] = across ? [(col % 2 ? 1 : -1) * 0.055, (col < 2 ? -1 : 1) * 0.112] : [(col < 2 ? -1 : 1) * 0.112, (col % 2 ? 1 : -1) * 0.055];
    kit.group([-w * 0.2 + x + off(rand, 0.006), row * 0.063, z + off(rand, 0.006)], (across ? Math.PI / 2 : 0) + off(rand, 0.06), () => brick(kit, rand, tone, false));
  }
  for (let i = stacked; i < n; i++) {
    const [x, z] = [pile ? w * span(rand, 0.08, 0.42) : off(rand, w * 0.42), off(rand, d * 0.42)];
    const stand = rand();
    kit.group([x, stand < 0.25 ? 0.052 : 0, z], [stand < 0.25 ? Math.PI / 2 : off(rand, 0.05), rand() * 6, stand > 0.75 ? 0.16 : 0], () => brick(kit, rand, tone));
  }
}

/** Tábuas soltas no chão, umas por cima das outras, ou encostadas na parede de trás (`lean`). */
export function loosePlanks(kit: Kit, rand: Rand, { w = 2, h = 1.9, d = 0.8, tone = '#8d7353', n = 6, lean = false, aging }: NatureOptions & { n?: number; lean?: boolean } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.06, dust: 0.4, blotch: 0.2 }));
  for (let i = 0; i < n; i++) {
    const [long, wide, thick] = [(lean ? h : w) * span(rand, 0.6, 1), span(rand, 0.1, 0.19), span(rand, 0.018, 0.03)];
    const sag = off(rand, 0.012);
    const board = () => {
      kit.box('wood', [long, thick, wide], vary(rand, tone, 0.2, 0.014), [0, thick / 2, 0], { bevel: 0.004, cuts: [3, 1, 1], edge: 1.1, bend: (at) => { at.y += sag * (1 - (at.x / (long / 2)) ** 2); } });
      for (const s of [-1, 1]) if (rand() < 0.7) kit.add('rust', stud(0.006, 0.004, 5), '#5a4232', [s * (long / 2 - 0.05), thick, off(rand, wide * 0.3)], { turn: [-Math.PI / 2, 0, 0] });
    };
    if (lean) {
      // Pé afastado da parede (z = -d/2) e topo encostado nela.
      const foot = span(rand, 0.55, 0.95) * d;
      const pitch = Math.acos(Math.min(0.95, foot / long));
      kit.group([-w / 4 + (w / 2) * ((i + 0.5) / n) + off(rand, 0.05), Math.sin(pitch) * long * 0.5, -d / 2 + foot / 2 + i * 0.004], [0, Math.PI / 2, 0], () => kit.group([0, 0, 0], [off(rand, 0.06), 0, pitch], board));
    } else kit.group([off(rand, w * 0.09), i * 0.021, off(rand, d * 0.3)], [0, off(rand, i < 2 ? 0.2 : 0.7), i < 2 ? 0 : off(rand, 0.03)], board);
  }
}

/** Caco de poucas faces e quina viva: pé de 4 ou 5 lados no chão, topo menor e torto. */
function shard(q: Quads, rand: Rand, [x, y, z]: Vec3, wide: number, tall: number): void {
  const n = rand() < 0.5 ? 4 : 5;
  const [a0, squash, lum] = [rand() * 6, span(rand, 0.62, 1), span(rand, 0.84, 1.14)];
  const [lx, lz, tilt, way] = [off(rand, wide * 0.12), off(rand, wide * 0.12), span(rand, 0, 0.5), rand() * 6];
  const spot = (i: number, k: number, up: number): THREE.Vector3 => {
    const a = a0 - (i / n) * Math.PI * 2;
    const r = (wide / 2) * k * (1 + 0.22 * Math.sin(i * 2.7 + a0));
    return new THREE.Vector3(Math.cos(a) * r, up, Math.sin(a) * r * squash);
  };
  const low = Array.from({ length: n }, (_, i) => spot(i, 1, -0.01).add(new THREE.Vector3(x, y, z)));
  const top = Array.from({ length: n }, (_, i) => { const p = spot(i, 0.66, 0); p.y = tall * (1 + tilt * Math.cos(a0 - (i / n) * Math.PI * 2 - way)) * 0.8; return p.add(new THREE.Vector3(x + lx, y, z + lz)); });
  const face = (points: THREE.Vector3[], shades: number[]) => {
    const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
    if (normal.dot(points[0].clone().sub(new THREE.Vector3(x, y - 0.02, z))) < 0) normal.negate();
    q.face(points.map((p) => p.toArray() as Vec3), normal.toArray() as Vec3, points.map((p) => [p.x + p.z, p.y] as P2), shades.map((s) => s * lum));
  };
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; face([low[i], low[j], top[j], top[i]], [0.55, 0.55, 1, 1]); }
  face(top.slice(0, 4), [1.12, 1.12, 1.12, 1.12]);
  if (n === 5) face([top[0], top[3], top[4]], [1.12, 1.12, 1.12]);
}

/** Monte baixo de pedra e reboco caído ao pé da parede (z = 0), para repetir muito: uns 150 triângulos. */
export function rubble(kit: Kit, rand: Rand, { w = 1.3, h = 0.2, d = 0.55, tone = '#b39a72', n, aging }: NatureOptions & { n?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.25, footHeight: 0.04, dust: 0.3, blotch: 0.24 }));
  const seed = rand() * 60;
  const pile = (u: number, k: number) => h * 0.62 * (1 - k) ** 1.15 * (0.55 + 0.8 * noise(u * 2.2 + seed, k * 2));
  // Caliça: leque que nasce na parede e some no chão.
  const cols = 7;
  const fan = Array.from({ length: cols }, (_, i) => {
    const a = (Math.PI * i) / (cols - 1);
    const rim = 0.86 + 0.28 * (noise(i * 0.9 + seed, 5) - 0.5);
    return [1, 0.52, 0].map((k) => [Math.cos(a) * k * rim * w * 0.5, k === 1 ? -0.008 : pile(Math.cos(a) * k, k), Math.max(-0.01, Math.sin(a) * k * rim * d - 0.01)] as Vec3);
  });
  kit.add('sand', grid(fan, { flip: true }), vary(rand, tone, 0.05));
  const [stone, plaster] = [new Quads(), new Quads()];
  const count = n ?? Math.max(5, Math.round(6 + w * d * 5));
  for (let i = 0; i < count; i++) {
    const k = ((i + 0.5) / count) ** 0.8;
    const a = Math.PI * (0.08 + 0.84 * ((i * 0.618 + rand() * 0.25) % 1));
    const big = Math.min(0.3, d * 0.42) * (1.02 - 0.72 * k) * span(rand, 0.8, 1.15);
    const [x, z] = [Math.cos(a) * k * (w / 2 - big * 0.4), Math.max(big * 0.42, Math.sin(a) * k * (d - big * 0.4))];
    const flat = i % 3 === 1;
    shard(flat ? plaster : stone, rand, [x, Math.max(0, pile(x / (w / 2), Math.min(1, Math.hypot(x / (w / 2), z / d)))) * 0.8, z], big * (flat ? 1.15 : 1), big * (flat ? 0.24 : span(rand, 0.5, 0.75)));
  }
  kit.add('carved', stone.geometry(), vary(rand, '#a8916c', 0.08));
  kit.add('plaster', plaster.geometry(), vary(rand, '#cdb891', 0.08));
  // Um tijolo ou dois no meio.
  for (let i = 0; i < 2; i++) if (rand() < 0.7) kit.box('carved', [0.2 * span(rand, 0.5, 1), 0.06, 0.1], vary(rand, '#9c6a4d', 0.16), [off(rand, w * 0.3), 0.035 + h * 0.14, d * span(rand, 0.3, 0.62)], { bevel: 0, hide: '-y', turn: [off(rand, 0.35), rand() * 6, off(rand, 0.4)] });
}

/** Monte grande de entulho no meio do chão: terra, cacos de concreto e reboco, tijolo, tábua e vergalhão. */
export function debris(kit: Kit, rand: Rand, { w = 1.8, h = 0.5, d = 1.3, tone = '#a8977a', n = 18, aging }: NatureOptions & { n?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.06, dust: 0.35, blotch: 0.2 }));
  const seed = rand() * 60;
  const rim = (a: number) => 0.84 + 0.16 * Math.sin(a * 3 + seed) * noise(a + seed, 2) + 0.12 * (noise(Math.cos(a) * 2 + seed, Math.sin(a) * 2) - 0.5);
  const heap = (x: number, z: number) => {
    const [u, v] = [x / (w / 2), z / (d / 2)];
    const k = Math.hypot(u, v) / rim(Math.atan2(v, u));
    return h * 0.74 * Math.max(0, 1 - k) ** 0.95 * (0.72 + 0.5 * noise(x * 3 + seed, z * 3)) - 0.012 + 0.02 * smooth(1, 0.7, k);
  };
  const cols = 16;
  kit.add('sand', grid(Array.from({ length: cols }, (_, i) => Array.from({ length: 6 }, (__, j) => {
    const a = -(i / cols) * Math.PI * 2;
    const k = (1 - j / 5) * rim(a);
    const [x, z] = [(Math.cos(a) * k * w) / 2, (Math.sin(a) * k * d) / 2];
    return [x, j === 0 ? -0.015 : heap(x, z), z] as Vec3;
  })), { loop: true }), vary(rand, tone, 0.05));
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const k = Math.sqrt((i + 0.3) / n) * 0.9;
    const [x, z] = [(Math.cos(a) * k * w) / 2, (Math.sin(a) * k * d) / 2];
    const y = Math.max(0, heap(x, z));
    const kind = rand();
    const s = span(rand, 0.1, 0.27) * (1.15 - 0.5 * k);
    if (kind < 0.36) kit.group([x, y, z], [off(rand, 0.5), rand() * 6, off(rand, 0.5)], () => brick(kit, rand, '#9a6146'));
    else kit.group([x, y - s * 0.12, z], [off(rand, 0.3), rand() * 6, off(rand, 0.3)], () => {
      // Laje quebrada: chata, com quina viva; o reboco vem mais claro.
      const flat = kind > 0.72;
      kit.add(flat ? 'plaster' : 'concrete', boulder(rand, s * 1.3, flat ? s * 0.3 : s * 0.75, s, { cols: 7, rows: flat ? 3 : 4, edges: true, rough: 0.36 }), vary(rand, flat ? '#cbbb9d' : '#a39b8c', 0.12));
    });
  }
  if (n > 10) {
    kit.group([w * 0.1, heap(w * 0.1, 0) + 0.02, 0], [0.12, rand() * 3, 0.24], () => kit.box('wood', [w * 0.55, 0.025, 0.13], '#8b7252', [0, 0, 0], { bevel: 0.004, cuts: [2, 1, 1] }));
    for (let i = 0; i < 3; i++) { const [x, z, a] = [off(rand, w * 0.25), off(rand, d * 0.25), rand() * 6]; const y = heap(x, z); kit.wire('rust', [[x, y - 0.04, z], [x + Math.cos(a) * 0.12, y + 0.14, z + Math.sin(a) * 0.12], [x + Math.cos(a) * 0.36, Math.min(h, y + 0.2), z + Math.sin(a + 0.4) * 0.36]], 0.006, '#5d3a24', { sides: 4, steps: 5 }); }
  }
}

/** Areia acumulada contra a parede: linear em x, alta na parede e some no chão. */
export function sandDrift(kit: Kit, rand: Rand, { w = 2.4, h = 0.34, d = 0.95, tone = '#c3a272' }: NatureOptions = {}): void {
  const seed = rand() * 80;
  const [cols, rows] = [Math.max(6, Math.round(w / 0.2)), 6];
  kit.add('sand', grid(Array.from({ length: cols + 1 }, (_, i) => Array.from({ length: rows + 1 }, (__, j) => {
    const u = i / cols;
    const x = -w / 2 + w * u;
    const end = Math.min(1, 3.4 * Math.min(u, 1 - u)) ** 0.7;
    const far = d * end * (0.66 + 0.5 * noise(x * 1.3 + seed, 1));
    // De fora para a parede: pé raso, barriga e encosto.
    const t = 1 - j / rows;
    const y = h * end * (0.62 + 0.55 * noise(x * 1.1 + seed, 7)) * (1 - t) ** 1.45 + 0.012 * Math.sin(t * 17 + x * 3 + seed) * end * (t < 0.95 ? 1 - t : 0);
    return [x, j === 0 ? -0.012 : Math.max(-0.006, y), Math.max(-0.015, far * t - (j === rows ? 0.015 : 0))] as Vec3;
  }))), vary(rand, tone, 0.04));
}

// ─── Miudeza ─────────────────────────────────────────────────────────────────

/** Papel no chão: folha solta, jornal aberto e bola amassada. */
export function litter(kit: Kit, rand: Rand, { w = 1, d = 0.8, tone = '#cfc6b0', n = 6 }: NatureOptions & { n?: number } = {}): void {
  kit.weather(aged(rand, { foot: 0.3, footHeight: 0.02, dust: 0.2, blotch: 0.2 }));
  for (let i = 0; i < n; i++) {
    const at: Vec3 = [off(rand, w * 0.45), 0.004 + i * 0.0006, off(rand, d * 0.45)];
    const color = vary(rand, tone, 0.12);
    kit.group(at, rand() * 6, () => {
      if (i % 3 === 2) { const s = span(rand, 0.06, 0.09); kit.add('cloth', boulder(rand, s, s * 0.8, s, { cols: 6, rows: 4, rough: 0.6, edges: true }), color); return; }
      const news = i % 3 === 0;
      const [pw, pd] = news ? [0.38, 0.29] : [0.21, 0.29];
      const [wave, curl] = [rand() * 6, span(rand, 0.02, 0.07)];
      const at2 = (u: number, v: number, up = 0): Vec3 => [(u - 0.5) * pw, up + curl * Math.max(0, u - 0.6) ** 2 * 5 * (0.5 + v) + 0.007 * (1 + Math.sin(u * 6 + v * 3 + wave)) + (news ? -0.012 * Math.exp(-(((u - 0.5) / 0.08) ** 2)) + 0.012 : 0), (0.5 - v) * pd];
      kit.add('cloth', surface(6, 2, (u, v) => at2(u, v)), color, [0, 0, 0], { keepUv: true });
      // Colunas de texto e foto borrada: manchas cinza, sem letra.
      if (news) for (const [u0, u1, v0, v1, k] of [[0.05, 0.22, 0.08, 0.7, 0.72], [0.27, 0.45, 0.08, 0.7, 0.74], [0.05, 0.45, 0.78, 0.92, 0.4], [0.55, 0.95, 0.5, 0.92, 0.5], [0.55, 0.73, 0.08, 0.44, 0.74], [0.78, 0.95, 0.08, 0.44, 0.72]]) kit.add('cloth', surface(2, 1, (u, v) => at2(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v, 0.0028)), color, [0, 0, 0], { keepUv: true, shade: k });
      else if (rand() < 0.6) for (let k = 0; k < 5; k++) kit.add('cloth', surface(2, 1, (u, v) => at2(0.12 + 0.7 * u, 0.2 + k * 0.13 + 0.035 * v, 0.0028)), color, [0, 0, 0], { keepUv: true, shade: 0.7 });
    });
  }
}

/** Garrafas e lata: de pé ou caídas. */
export function bottles(kit: Kit, rand: Rand, { w = 0.5, d = 0.4, n = 4, aging }: NatureOptions & { n?: number } = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.35, footHeight: 0.04, dust: 0.3, blotch: 0.1 }));
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const k = Math.sqrt((i + 0.3) / n) * 0.45;
    const lying = i % 2 === 1;
    const can = i % 4 === 3;
    const r = can ? 0.033 : 0.034;
    kit.group([Math.cos(a) * k * w, lying ? r : 0, Math.sin(a) * k * d], [0, rand() * 6, lying ? Math.PI / 2 : 0], () => {
      if (can) {
        kit.add('enamel', turned([[0.0001, 0.003], [0.026, 0], [0.033, 0.008], [0.033, 0.055], [0.0325 - rand() * 0.004, 0.06], [0.033, 0.112], [0.027, 0.121], [0.024, 0.119], [0.0001, 0.118]], 10), vary(rand, pick(rand, ['#9c3b30', '#3d6a78', '#b99a45']), 0.08), [0, 0, 0], { keepUv: true });
        return;
      }
      const glass = pick(rand, ['#33502f', '#4d3018', '#5c7a72']);
      kit.add('glass', turned([[0.0001, 0.012], [0.029, 0], [0.034, 0.008], [0.034, 0.14], [0.028, 0.17], [0.0135, 0.205], [0.0125, 0.25], [0.0155, 0.253], [0.0155, 0.266], [0.0105, 0.268], [0.0095, 0.25]], 10, undefined, { shade: (_, v) => (v > 0.92 ? 0.5 : 0.8 + 0.4 * v) }), vary(rand, glass, 0.1), [0, 0, 0], { keepUv: true });
      kit.add('cloth', surface(7, 1, (u, v) => { const b = -u * 1.4 * Math.PI; return [Math.cos(b) * 0.0346, 0.045 + v * 0.07, Math.sin(b) * 0.0346]; }), vary(rand, '#c8bb9a', 0.12), [0, 0, 0], { keepUv: true });
      kit.add('cloth', surface(7, 1, (u, v) => { const b = -u * 1.4 * Math.PI; return [Math.cos(b) * 0.035, 0.066 + v * 0.028, Math.sin(b) * 0.035]; }), pick(rand, ['#7c3a2e', '#36566a', '#6a6a3a']), [0, 0, 0], { keepUv: true });
    });
  }
}

/** Figueira-da-índia: palmas chatas que brotam umas das outras, com espinho e fruto. */
export function pricklyPear(kit: Kit, rand: Rand, { w = 1.3, h = 1.2, tone = '#74865a', aging }: NatureOptions = {}): void {
  kit.weather(aged(rand, aging ?? { foot: 0.5, footHeight: 0.14, dust: 0.25, blotch: 0.2 }));
  const pad = (long: number, level: number, left: number) => {
    const [wide, thick] = [long * span(rand, 0.62, 0.74), long * 0.1];
    const cols = 10;
    kit.add('leaf', grid(Array.from({ length: cols }, (_, i) => Array.from({ length: 6 }, (__, j) => {
      const a = -(i / cols) * Math.PI * 2;
      const t = j / 5;
      const out = Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94) ** 0.8) ** 0.62;
      return [(Math.cos(a) * wide * out) / 2, long * t, (Math.sin(a) * thick * (0.35 + 0.65 * out)) / 2 * (j === 5 ? 0.1 : 1)] as Vec3;
    })), { loop: true, shade: (_, j) => 0.7 + j * 0.075 }), vary(rand, tone, 0.12), [0, 0, 0], { shade: 1 + level * 0.05 });
    const fleckAt = new Leaves();
    for (let i = 0; i < 9; i++) {
      const s = i % 2 ? 1 : -1;
      const [x, y] = [off(rand, wide * 0.3), long * span(rand, 0.25, 0.85)];
      const c = new THREE.Vector3(x, y, s * thick * 0.47);
      fleckAt.blade([c.clone().add(new THREE.Vector3(-0.004, 0, 0)), c.clone().add(new THREE.Vector3(0.004, 0, 0)), c.clone().add(new THREE.Vector3(off(rand, 0.012), 0.008, s * 0.026))], [1, 1, 1.2], 0.6);
    }
    kit.add('leaf', fleckAt.geometry(), '#d8cda4', [0, 0, 0], { keepUv: true });
    if (left <= 0) {
      if (rand() < 0.75) for (let i = 0; i < 2; i++) { const a = (i - 0.5) * 0.8 + off(rand, 0.2); kit.add('leaf', turned([[0.008, 0], [0.02, 0.03], [0.014, 0.056], [0.0001, 0.054]], 5), vary(rand, '#a5483a', 0.14), [Math.sin(a) * wide * 0.48, long * (0.61 + 0.345 * Math.cos(a)), 0], { turn: [0, 0, -a], keepUv: true }); }
      return;
    }
    const kids = left > 1 ? 2 : 1 + Math.floor(rand() * 2);
    for (let i = 0; i < kids; i++) {
      const a = (kids === 1 ? off(rand, 0.4) : i ? 0.6 : -0.6) + off(rand, 0.2);
      kit.group([Math.sin(a) * wide * 0.44, long * (0.6 + 0.35 * Math.cos(a)), 0], [off(rand, 0.3), off(rand, 0.9), -a * 0.9], () => pad(long * span(rand, 0.72, 0.9), level + 1, left - 1));
    }
  };
  const size = h * 0.42;
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + rand();
    kit.group([Math.cos(a) * w * 0.14, -0.03, Math.sin(a) * w * 0.14], [Math.sin(a) * 0.32, rand() * 3, -Math.cos(a) * 0.32], () => pad(size * span(rand, 0.85, 1.05), 0, i === 0 ? 2 : 1));
  }
}
