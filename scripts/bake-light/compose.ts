// Veste o mapa: fecha os vãos com portas e janelas, troca as caixas da malha por caixotes e carros, arremata os muros, cruza
// cabos na rua e acende os corredores sem céu. Sai só geometria e lâmpada; a luz de cada vértice quem assa é page.ts.
// Tudo é sorteado pela posição: mexer numa regra não muda o resto do mapa.
import * as THREE from 'three';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import { Kit } from '../../src/v3/engine/render3d/dressing/kit.ts';
import type { Blow, Finish, Rand, Vec3 } from '../../src/v3/engine/render3d/dressing/kit.ts';
import { MODELS } from '../../src/v3/engine/render3d/dressing/models/index.ts';
import type { PbrKind } from '../../src/v3/engine/render3d/mapThemes.ts';
import { seeded } from '../../src/v3/engine/render3d/textures.ts';
import { findBoxes, shared, tighten } from './boxes.ts';
import type { Box } from './boxes.ts';
import { drawnRay, findCracks, findFeet, findFlaps, findHoles, findRims, findScraps, lonePanes, looseScraps, onLid, quilt } from './gaps.ts';
import { closeVoids } from './ground.ts';
import type { Levels } from './ground.ts';
import { FACE, scanWalls } from './openings.ts';
import type { Opening, WallFace } from './openings.ts';
import type { Style, Swap } from './styles.ts';
import { buildVista } from './vista.ts';

export interface ComposeInput {
  /** Nove números por triângulo, só os do mapa. */
  pos: Float32Array;
  planeOf: (t: number) => number;
  table: Float32Array;
  /** Daqui em diante os triângulos são remendos da malha (scripts/fill-floors3d.ts). */
  filled?: number;
  /** De que é feita a parede deste triângulo (mapSkins.ts): a tira que fecha a fresta sai igual. */
  skinOf?: (t: number) => { photo: PbrKind; color: number };
  /** Dois por triângulo: lado no ar e lado visto do jogo. */
  open: Uint8Array;
  seen: Uint8Array;
  /** Os mesmos lados antes de olhar de onde se joga: é por eles que se reconhece uma caixa. */
  lottery?: { open: Uint8Array; seen: Uint8Array };
  metre: number;
  /** Onde se anda: x, y, z do piso, um por célula. */
  walk: ArrayLike<number>;
  /** 1 nas células a que se chega andando dos callouts. */
  played?: ArrayLike<number>;
  /** Lado de cada célula de `walk`, em unidades da cena. */
  cell: number;
  /** Quanto do céu se vê no ponto, 0..1. */
  sky: (x: number, y: number, z: number) => number;
  /** Altura do terreno em volta do mapa. */
  heightAt: (x: number, z: number) => number;
  /** Para onde está o sol, unitário. */
  sun: Vec3;
  /** Nível do terreno e onde há teto (ground.ts). */
  ground?: Levels;
  /** Pintura que a cena põe na parede (a letra do bomb): meio da borda de baixo, giro e medida em metros. Nada se pendura em cima. */
  painted?: { at: Vec3; yaw: number; w: number; h: number }[];
  style: Style;
}

export interface Composed {
  kit: Kit;
  /** Triângulos do mapa que uma peça substitui. */
  hidden: Uint8Array;
  /** Caixas da malha que viraram peça. */
  boxes: (Pick<Box, 'at' | 'yaw' | 'w' | 'h' | 'd'> & { model: string })[];
  /** Vértice com a ponta dentro da parede: onde medir a luz dele. */
  lightAt: Map<number, Vec3>;
  log: string[];
}

type Options = Record<string, unknown>;
/** Planta de chão: o pé fica, a ponta vai. */
const sprout = (): Blow => (p, finish) => (finish === 'leaf' ? 0.035 * Math.min(1, Math.max(0, p.y) / 0.7) : 0);
/** O que pende de um fio: quanto mais longe dele, mais solto. */
const pending = (loose: number): ((o: Options) => Blow) => ({ to, sag }) => {
  const [x, y, z] = to as Vec3;
  const flat = x * x + z * z;
  return (p, finish) => {
    if (finish !== 'cloth') return 0;
    const t = (p.x * x + p.z * z) / flat;
    return Math.min(0.11, Math.max(0, y * t - 4 * t * (1 - t) * (sag as number) - p.y) * loose);
  };
};
/** O que o vento mexe em cada peça. */
const BLOW: Record<string, (o: Options) => Blow> = {
  palm: () => (p, finish) => (finish === 'leaf' ? 0.012 + 0.03 * Math.min(2.8, Math.hypot(p.x, p.z)) : 0),
  clothesline: pending(0.13), bunting: pending(0.24),
  hangingCloth: ({ h = 1.7 }) => (p, finish) => (finish === 'cloth' ? 0.022 * Math.max(0, 1 - p.y / (h as number)) : 0),
  grassTuft: sprout, fern: sprout, broadleaf: sprout, dryBush: sprout, pottedPlant: sprout, planter: sprout,
  ivy: () => (_, finish) => (finish === 'leaf' ? 0.01 : 0),
  vines: ({ h = 2 }) => (p, finish) => (finish === 'leaf' ? 0.028 * Math.min(1, Math.max(0, 1 - p.y / (h as number))) : 0),
};
const DEG = Math.PI / 180;
const hash = (...values: number[]): number => {
  let h = 2166136261;
  for (const v of values) h = Math.imul(h ^ Math.round(v * 50), 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 1540483477) >>> 0;
};
const span = (rand: Rand, a: number, b: number) => a + (b - a) * rand();
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length) % list.length];

/** O que se junta ao pé da parede: distância dela, largura para não repetir em cima, céu mínimo e quanto o piso pode variar. */
const FOOT: Record<string, { out: [number, number]; wide: number; sky?: number; flat?: number; spin?: boolean; options: (rand: Rand) => Options }> = {
  grassTuft: { out: [0.06, 0.2], wide: 0.5, sky: 0.2, spin: true, options: (r) => ({ w: span(r, 0.4, 0.75), h: span(r, 0.26, 0.5) }) },
  dryBush: { out: [0.3, 0.45], wide: 1, sky: 0.35, spin: true, options: (r) => ({ w: span(r, 0.7, 1.1), h: span(r, 0.45, 0.75) }) },
  fern: { out: [0.25, 0.5], wide: 1.1, spin: true, options: (r) => ({ w: span(r, 0.8, 1.4), h: span(r, 0.4, 0.65) }) },
  broadleaf: { out: [0.35, 0.55], wide: 1.3, sky: 0.15, spin: true, options: (r) => ({ w: span(r, 0.9, 1.5), h: span(r, 0.7, 1.2) }) },
  sandDrift: { out: [0.005, 0.005], wide: 2, sky: 0.2, flat: 0.05, options: (r) => ({ w: span(r, 1.3, 2.8), d: span(r, 0.45, 0.85), h: span(r, 0.1, 0.24) }) },
  rubble: { out: [0.005, 0.02], wide: 1, flat: 0.12, options: (r) => ({ w: span(r, 0.6, 1.4), d: span(r, 0.28, 0.5) }) },
  rocks: { out: [0.2, 0.35], wide: 0.7, spin: true, options: (r) => ({ w: span(r, 0.5, 0.9), h: span(r, 0.16, 0.34), d: span(r, 0.4, 0.6), n: 4 }) },
  looseBricks: { out: [0.3, 0.45], wide: 0.9, flat: 0.06, options: (r) => ({ w: span(r, 0.6, 0.95), d: 0.5, n: 5 + Math.floor(r() * 9), pile: r() < 0.5 }) },
  loosePlanks: { out: [0.02, 0.05], wide: 1.6, flat: 0.06, options: (r) => ({ w: span(r, 0.8, 1.4), h: span(r, 1.5, 2.2), n: 3 + Math.floor(r() * 3), lean: true }) },
  litter: { out: [0.35, 0.8], wide: 0.8, flat: 0.05, spin: true, options: (r) => ({ n: 3 + Math.floor(r() * 4) }) },
  bottles: { out: [0.15, 0.28], wide: 0.5, flat: 0.04, options: (r) => ({ n: 2 + Math.floor(r() * 3) }) },
  pottedPlant: { out: [0.27, 0.3], wide: 0.6, sky: 0.12, flat: 0.04, options: (r) => ({ style: pick(r, ['geranium', 'geranium', 'agave', 'palm']), w: span(r, 0.36, 0.46) }) },
};

/** Até onde se procura quem se enxerga por um vão, de cada lado dele, em metros. */
const SIGHT = 16;

/** Caixote com até este vão embaixo desce até encostar, em metros. Mais que isso, o que faltou foi outra peça. */
const HANG = 1.3;

/** Acabamento da tira que fecha uma fresta, pela foto da parede. Tijolo vira massa da mesma cor. */
const STRIP: Partial<Record<PbrKind, Finish>> = {
  painted_plaster_wall: 'plaster', dirty_concrete: 'concrete', sandstone_blocks_05: 'stone', wood_planks: 'wood', corrugated_iron: 'sheet', rusty_metal_02: 'rust',
};

export function compose({ pos, planeOf, table, filled = Infinity, skinOf, open, seen, lottery = { open, seen }, metre, walk, played: onFoot, cell, sky, heightAt, sun, ground, painted = [], style }: ComposeInput): Composed {
  const kit = new Kit();
  const lightAt: Composed['lightAt'] = new Map();
  const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const hidden = new Uint8Array(pos.length / 9);
  const scraps = looseScraps({ pos, open, metre, walk }, findScraps(pos, metre, 0.4), cell, filled);
  for (const t of scraps) hidden[t] = 1;
  const flaps = findFlaps({ pos, open, hidden, metre, walk }, cell);
  for (const t of flaps) hidden[t] = 1;
  const ray = new MeshRay(pos);
  const panes = lonePanes({ pos, metre, walk }, ray);
  for (const t of panes) hidden[t] = 1;
  const log: string[] = [`${scraps.length} triângulos de lasca solta fora, ${flaps.length} aparas em cima do chão, ${panes.length} de chapa solta no alto`];
  const placed = new Map<string, number>();
  const heavy = new Map<string, number>();
  const missing = new Map<string, number>();
  const down = (x: number, y: number, z: number, reach: number): number | null => {
    const t = ray.hit({ x, y, z }, { x, y: y - reach, z });
    return t === null ? null : y - reach * t;
  };
  const clear = (a: Vec3, b: Vec3) => ray.hit({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] }) === null;

  // ── Piso por onde se anda, em casas de 25 cm ──
  const side = 0.25 * metre;
  const floors = new Map<number, number[]>();
  const spot = (x: number, z: number, i = 0, k = 0) => (Math.round(x / side) + i + 4096) * 8192 + Math.round(z / side) + k + 4096;
  for (let c = 0; c < walk.length; c += 3) {
    const key = spot(walk[c], walk[c + 2]);
    const list = floors.get(key);
    if (list) list.push(walk[c + 1]); else floors.set(key, [walk[c + 1]]);
  }
  /** Piso mais alto até `y` a no máximo `reach` casas dali. */
  const floorAt = (x: number, y: number, z: number, reach = 2): number | null => {
    let best: number | null = null;
    for (let i = -reach; i <= reach; i++) for (let k = -reach; k <= reach; k++) {
      for (const h of floors.get(spot(x, z, i, k)) ?? []) if (h <= y && (best === null || h > best)) best = h;
    }
    return best;
  };
  /** Metros quadrados de chão jogado dentro desta caixa, em pé sobre `at`. A colisão não conhece a peça: quem anda ali a atravessa. */
  const trodden = ({ at, yaw, w, h, d }: Pick<Box, 'at' | 'yaw' | 'w' | 'h' | 'd'>): number => {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    let inside = 0;
    for (let i = 0; i < walk.length; i += 3) {
      const [dx, dy, dz] = [walk[i] - at[0], walk[i + 1] - at[1], walk[i + 2] - at[2]];
      if (dy < -0.4 * metre || dy > (h - 0.5) * metre || (onFoot && !onFoot[i / 3])) continue;
      if (Math.abs(dx * c - dz * s) < (w / 2) * metre && Math.abs(dx * s + dz * c) < (d / 2) * metre) inside++;
    }
    return (inside * cell * cell) / (metre * metre);
  };

  /** Céu médio de onde se anda num raio de uns 4 m: lâmpada acesa só onde falta luz de verdade. */
  const gloom = (() => {
    const casa = new Map<string, [number, number]>();
    const id = (x: number, y: number, z: number) => `${Math.round(x / metre / 1.5)},${Math.round(y / metre / 2)},${Math.round(z / metre / 1.5)}`;
    for (let c = 0; c < walk.length; c += 3 * 7) {
      const name = id(walk[c], walk[c + 1], walk[c + 2]);
      const q = casa.get(name) ?? [0, 0];
      q[0] += sky(walk[c], walk[c + 1] + 1.5 * metre, walk[c + 2]);
      q[1]++;
      casa.set(name, q);
    }
    return (x: number, y: number, z: number): number => {
      let [sum, n] = [0, 0];
      for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) for (let j = -1; j <= 1; j++) {
        if (i * i + k * k > 9) continue;
        const q = casa.get(id(x + i * 1.5 * metre, y + j * 2 * metre, z + k * 1.5 * metre));
        if (q) { sum += q[0]; n += q[1]; }
      }
      return n ? sum / n : 1;
    };
  })();
  const DARK_SKY = 0.12;

  // ── Colocar peças ──
  const put = (name: string, at: Vec3, yaw: number, options: Options = {}): boolean => {
    const model = (MODELS as unknown as Record<string, { make: (kit: Kit, rand: Rand, options: Options) => void }>)[name];
    if (!model) {
      missing.set(name, (missing.get(name) ?? 0) + 1);
      return false;
    }
    kit.at(at[0], at[1], at[2], yaw, metre).blow(BLOW[name]?.(options) ?? null);
    const before = kit.triangles;
    model.make(kit, seeded(hash(at[0], at[1], at[2], yaw)), options);
    heavy.set(name, (heavy.get(name) ?? 0) + kit.triangles - before);
    placed.set(name, (placed.get(name) ?? 0) + 1);
    return true;
  };
  /** Mesma cor no mesmo quarteirão de 15 m. */
  const block = (x: number, z: number, salt = 0) => hash(Math.floor(x / 15 / metre), Math.floor(z / 15 / metre), salt);
  const toneOf = (list: readonly string[], x: number, z: number, salt = 0) => list[block(x, z, salt) % list.length];

  /** O que já está pendurado: centro, giro e meia medida, em unidades da cena. */
  const hung: { x: number; y: number; z: number; yaw: number; w: number; h: number }[] = [];
  const claim = (at: Vec3, yaw: number, w: number, h: number, margin = 0.1) => {
    hung.push({ x: at[0], y: at[1] + (h / 2) * metre, z: at[2], yaw, w: (w / 2 + margin) * metre, h: (h / 2 + margin) * metre });
  };
  for (const { at, yaw, w, h } of painted) claim(at, yaw, w, h);
  const busy = (at: Vec3, yaw: number, w: number, h: number) => {
    const [s, c, y] = [Math.sin(yaw), Math.cos(yaw), at[1] + (h / 2) * metre];
    return hung.some((t) => {
      const [dx, dz] = [at[0] - t.x, at[2] - t.z];
      return Math.cos(t.yaw - yaw) > 0.9 && Math.abs(dx * s + dz * c) < 0.5 * metre && Math.abs(dx * c - dz * s) < t.w + (w / 2) * metre && Math.abs(y - t.y) < t.h + (h / 2) * metre;
    });
  };
  const onFace = (f: WallFace, u: number, v: number, out = 0): Vec3 => [u * f.r[0] + (f.base + out * metre) * f.n[0], v, u * f.r[1] + (f.base + out * metre) * f.n[1]];
  /** Meio da borda de baixo de um retângulo livre na parede, ou null. `u` é o meio, `v` a base; medida em metros. */
  const fits = (f: WallFace, u: number, v: number, w: number, h: number): Vec3 | null => {
    const s = FACE * metre;
    const [i0, i1] = [Math.floor((u - (w / 2) * metre - f.u0) / s), Math.ceil((u + (w / 2) * metre - f.u0) / s)];
    const [j0, j1] = [Math.floor((v - f.v0) / s), Math.ceil((v + h * metre - f.v0) / s)];
    if (i0 < 0 || j0 < 0 || i1 > f.cols || j1 > f.rows) return null;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (!f.free[i + j * f.cols]) return null;
    const at = onFace(f, u, v);
    return busy(at, f.yaw, w, h) ? null : at;
  };
  const ahead = (at: Vec3, yaw: number, up: number, reach: number): Vec3 => [at[0] + Math.sin(yaw) * reach * metre, at[1] + up * metre, at[2] + Math.cos(yaw) * reach * metre];

  /** Fileira de blocos de `a` a `b`, com a face da frente virada para `n`. Alturas em metros, contadas de cada ponta. */
  const row = (a: Vec3, b: Vec3, n: [number, number], up: number, low: [number, number], front: number, deep: number, stone: number, color: string, bevel = 0.013) => {
    const long = Math.hypot(b[0] - a[0], b[2] - a[2]) / metre;
    const yaw = Math.atan2(n[0], n[1]);
    // +X da peça é (cos, 0, -sen): a subida ao longo dela inclina o bloco.
    const way = (b[0] - a[0]) * Math.cos(yaw) - (b[2] - a[2]) * Math.sin(yaw) > 0 ? 1 : -1;
    const tilt = Math.atan2(((b[1] - a[1]) / metre) * way, long);
    const count = Math.max(1, Math.round(long / stone));
    const rand = seeded(hash(...a, long));
    for (let i = 0; i < count; i++) {
      const k = (i + 0.5) / count;
      const h = up + low[0] + (low[1] - low[0]) * k;
      kit.at(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, yaw, metre);
      kit.box('carved', [long / count / Math.cos(tilt) - 0.008, h, deep + front], color, [0, up - h / 2 + span(rand, -0.004, 0.004), (front - deep) / 2 + span(rand, -0.004, 0.004)], {
        bevel, hide: '-y -z', shade: span(rand, 0.86, 1.08), turn: [0, 0, tilt], shift: rand() * 3, edge: 1.07,
      });
    }
    return long;
  };

  /** Os triângulos do que se desenhou no lugar da malha, muretas e caixotes: quem procura fresta conta com eles como com ela. */
  const stood: number[] = [];
  const stand = (from: number) => { for (const v of kit.since(from)) stood.push(v); };

  // ── Muretas: onde a malha virou caco, um muro baixo de pedra ──
  {
    let [gone, long] = [0, 0];
    const first = kit.triangles;
    const lines = style.ledges.map(({ a, b, w, h, side = 1 }) => {
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
      const l = Math.hypot(dx, dz);
      return { a, b, w, h, l, dx, dz, n: [(dz / l) * side, (-dx / l) * side] as [number, number] };
    });
    // O caco pode atravessar a emenda de duas muretas: cada canto dele cabe numa das duas.
    for (let t = 0; t < hidden.length; t++) {
      if (hidden[t]) continue;
      let all = true;
      for (let v = 0; v < 3 && all; v++) {
        all = lines.some(({ a, b, w, h, l, dx, dz, n }) => {
          const [x, y, z] = [pos[t * 9 + v * 3] - a[0], pos[t * 9 + v * 3 + 1], pos[t * 9 + v * 3 + 2] - a[2]];
          const along = (x * dx + z * dz) / l;
          const out = x * n[0] + z * n[1];
          const top = a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, along / l));
          return along > -0.25 * metre && along < l + 0.25 * metre && out < 0.18 * metre && out > -(w + 0.03) * metre && y < top + 0.42 * metre && y > top - (h + 0.1) * metre;
        });
      }
      if (all) { hidden[t] = 1; gone++; }
    }
    for (const { a, b, w, h, n } of lines) {
      long += row(a, b, n, 0, [h, h], 0, w, 1.05, style.kerb ?? style.frame, 0.02);
      // Capa por cima, com aba para a frente.
      row([a[0], a[1] + 0.05 * metre, a[2]], [b[0], b[1] + 0.05 * metre, b[2]], n, 0.02, [0.05, 0.05], 0.045, w, 0.8, style.frame, 0.016);
    }
    stand(first);
    if (style.ledges.length) log.push(`muretas: ${long.toFixed(0)} m, ${gone} triângulos a menos`);
  }

  // ── Vãos ──
  const { openings, faces } = scanWalls({ pos, planeOf, table, open, seen, metre, floorAt: (x, y, z) => floorAt(x, y, z) });
  const kinds = { porta: 0, portão: 0, janela: 0, passagem: 0, fechado: 0, pulado: 0 };
  /** Alguém anda do outro lado do vão? */
  const played = (o: Opening) => [0.8, 1.6, 2.6].some((k) => {
    const y = floorAt(o.at[0] - Math.sin(o.yaw) * k * metre, o.at[1] + 2.2 * metre, o.at[2] - Math.cos(o.yaw) * k * metre, 3);
    return y !== null && o.at[1] - y < 3.2 * metre;
  });
  /** De um destes olhos se enxerga alguém por um destes pontos? */
  const sees = (eyes: Vec3[], points: Vec3[]): boolean => eyes.some((eye) => points.some((gap) => {
    const k = metre / dist(eye, gap);
    for (let far = 1; far <= SIGHT; far++) {
      const q: Vec3 = [gap[0] + (gap[0] - eye[0]) * k * far, gap[1] + (gap[1] - eye[1]) * k * far, gap[2] + (gap[2] - eye[2]) * k * far];
      const floor = floorAt(q[0], q[1], q[2], 1);
      if (floor !== null && q[1] - floor > 0.6 * metre && q[1] - floor < 1.7 * metre && clear(eye, q)) return true;
    }
    return false;
  }));
  /** Os olhos de quem joga que passam em `test`, no máximo uns `most`, espalhados. */
  const eyesWhere = (up: number, most: number, test: (dx: number, dy: number, dz: number) => boolean, [x, y, z]: Vec3): Vec3[] => {
    const all: Vec3[] = [];
    for (let i = 0; i < walk.length; i += 3) {
      if (onFoot && !onFoot[i / 3]) continue;
      if (test((walk[i] - x) / metre, (walk[i + 1] - y) / metre, (walk[i + 2] - z) / metre)) all.push([walk[i], walk[i + 1] + up * metre, walk[i + 2]]);
    }
    const every = Math.max(1, Math.floor(all.length / most));
    return all.filter((_, i) => i % every === 0);
  };
  /**
   * Dois jogadores se enxergam por este vão? A folha só existe no desenho: o tiro sai por dentro da madeira. Vale para o vão
   * alto, que não tem chão perto dos dois lados e passaria por porta morta.
   */
  const aimed = (o: Opening): boolean => {
    const [s, c] = [Math.sin(o.yaw), Math.cos(o.yaw)];
    const behind = eyesWhere(1.4, 300, (dx, dy, dz) => -(dx * s + dz * c) > 0.6 && Math.hypot(dx, dz) < SIGHT && Math.abs(dy) < 8, o.at);
    return sees(behind, [-0.3, 0, 0.3].flatMap((u) => [0.25, 0.5, 0.75].map((v): Vec3 => [o.at[0] + c * u * o.w * metre, o.at[1] + v * o.h * metre, o.at[2] - s * u * o.w * metre])));
  };
  /** A grade da sacada, meio metro para fora da fachada, fica na mira de quem atira rente à parede da janela ao lado? */
  const barred = (slab: Vec3, yaw: number, w: number): boolean => {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const level = eyesWhere(1.6, 300, (dx, dy, dz) => Math.hypot(dx, dz) < 8 && Math.abs(dy + 1.1) < 1, slab);
    return sees(level, [-0.35, 0, 0.35].flatMap((u) => [0.3, 0.8].map((up): Vec3 => { const p = ahead(slab, yaw, up, 0.25); return [p[0] + c * u * w * metre, p[1], p[2] - s * u * w * metre]; })));
  };
  const twinOf = (o: Opening) => openings.find((q) => q !== o && Math.cos(q.yaw - o.yaw) < -0.97 && Math.hypot(q.at[0] - o.at[0], q.at[2] - o.at[2]) < 1.3 * metre && Math.abs(q.at[1] - o.at[1]) < 0.4 * metre);
  /** Há parede dos dois lados do vão para encostar uma moldura desta largura? */
  const framed = (o: Opening, wide: number) => [-1, 1].every((s) => [0.25, 0.7].every((k) => {
    const u = s * (o.w / 2 + wide * 0.8) * metre;
    const p: Vec3 = [o.at[0] + Math.cos(o.yaw) * u, o.at[1] + o.h * k * metre, o.at[2] - Math.sin(o.yaw) * u];
    const from = ahead(p, o.yaw, 0, 0.35);
    const t = ray.hit({ x: from[0], y: from[1], z: from[2] }, { x: p[0] - (from[0] - p[0]), y: p[1], z: p[2] - (from[2] - p[2]) });
    return t !== null && Math.abs(t * 0.7 - 0.35) < 0.05;
  }));
  const skipped = (x: number, z: number) => style.skip.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);
  for (const o of openings) {
    const [x, , z] = o.at;
    if (style.bare || !o.seen || o.depth < 0.075 || skipped(x, z)) { kinds.pulado++; continue; }
    const rand = seeded(hash(...o.at, o.yaw));
    const arch = Math.min(o.arch, o.w / 2);
    const twin = twinOf(o);
    const sill = Math.min(o.sill ?? 99, twin?.sill ?? 99);
    const at: Vec3 = [...o.at];
    const trimTone = style.frame;
    // Dá para um lugar onde ninguém pisa: em vez de mostrar o avesso do mapa, ganha folha.
    const shut = o.kind === 'hole' && style.shut.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);
    const shot = o.kind === 'hole' && !shut && aimed(o);
    const dead = shut || (o.kind === 'hole' && !shot && o.w < 3.6 && !played(o) && o.sill !== null);
    if (dead) kinds.fechado++;
    if (o.kind === 'hole' && !dead && (shot || sill < 2.6 || o.w > 2.3 || o.h > 2.8)) {
      // Por aqui se passa ou se atira: só o contorno, sem tapar nada.
      const wide = Math.min(0.32, Math.max(0.16, o.w * 0.085));
      if (sill > 5 || o.w > 4.6 || o.w < 0.6 || !framed(o, wide)) { kinds.pulado++; continue; }
      put('stoneSurround', at, o.yaw, { w: o.w - 0.03, h: o.h - 0.015, arch, wide, tone: trimTone, style: rand() < 0.75 ? 'stone' : 'plaster', keystone: arch > 0 || o.w > 1.6 });
      claim(at, o.yaw, o.w + wide * 2, o.h + wide * 1.5);
      kinds.passagem++;
      continue;
    }
    // Buraco alto vira janela dos dois lados, cada uma na sua metade da parede.
    const thick = twin ? Math.abs((twin.at[0] - o.at[0]) * Math.sin(o.yaw) + (twin.at[2] - o.at[2]) * Math.cos(o.yaw)) / metre : 0.3;
    let depth = o.kind === 'hole' ? Math.min(0.16, Math.max(0.04, thick / 2 - 0.02)) : o.depth;
    const trim = framed(o, 0.15);
    // Vão fundo: a folha vai no fundo e o contorno fica na boca.
    const inset = depth > 0.34 ? depth - 0.16 : 0;
    if (inset) {
      if (trim) put('stoneSurround', at, o.yaw, { w: o.w - 0.02, h: o.h - 0.01, arch, wide: o.h > 1.9 ? 0.19 : 0.13, tone: trimTone, style: rand() < 0.6 ? 'stone' : 'plaster', lite: (o.sill ?? 9) > 2.8 });
      at[0] -= Math.sin(o.yaw) * inset * metre;
      at[2] -= Math.cos(o.yaw) * inset * metre;
      depth = 0.16;
    }
    // Longe do chão ninguém chega perto: versão com um terço dos triângulos.
    const size = { w: o.w, h: o.h, depth, arch, trimTone, ...((o.sill ?? 9) > 2.8 ? { lite: true } : {}) };
    const isDoor = o.lip < 0.6 && (o.sill ?? 9) < 0.5 && o.h >= 1.9 && o.w >= 0.7;
    if (isDoor || (o.h >= 2.2 && (o.sill ?? 9) < 0.6)) {
      const edge = inset || !trim ? 'none' : rand() < 0.8 ? 'stone' : 'plaster';
      if (o.w > 2.7) {
        const tone = toneOf(style.gates, x, z);
        if (rand() < style.wooden) put('doubleDoor', at, o.yaw, { ...size, trim: edge, tone: toneOf(style.timber, x, z), style: pick(rand, ['straps', 'studded', 'ledged']) });
        else put('rollerGate', at, o.yaw, { ...size, trim: edge, tone });
        kinds.portão++;
      } else {
        const wood = rand() < style.wooden;
        const painted = rand() < style.painted;
        const tone = toneOf(painted || !wood ? style.doors : style.timber, x, z);
        if (o.w > 1.45) put(wood ? 'doubleDoor' : 'metalDoor', at, o.yaw, { ...size, trim: edge, tone, painted, style: painted ? 'panel' : pick(rand, ['straps', 'studded', 'ledged']) });
        else put(wood ? 'woodDoor' : rand() < 0.5 ? 'metalDoor' : 'sheetDoor', at, o.yaw, wood ? { ...size, trim: edge, tone, painted, style: painted ? 'panel' : pick(rand, ['straps', 'ledged']) } : { ...size, trim: edge, tone });
        kinds.porta++;
      }
      claim(o.at, o.yaw, o.w + 0.4, o.h + 0.35, 0);
      overDoor(o, rand);
      continue;
    }
    const tone = toneOf(style.windows, x, z, 3);
    const edge = inset || !trim ? 'none' : 'plaster';
    if (o.w < 0.6 || o.h < 0.6) put('ventWindow', at, o.yaw, { ...size, trim: edge });
    else if (o.h < 0.95 && rand() < 0.5) put('ventWindow', at, o.yaw, { ...size, trim: edge });
    else window(at, o.yaw, { ...size, trim: edge }, tone, rand, (o.sill ?? 9) > 2.4);
    claim(o.at, o.yaw, o.w + 0.35, o.h + 0.35, 0);
    kinds.janela++;
  }
  log.push(`vãos: ${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', ')}`);

  function window(at: Vec3, yaw: number, size: Options, tone: string, rand: Rand, high: boolean): void {
    const kind = rand();
    if (kind < style.shutters) {
      // A folha aberta varre meia largura do vão: numa janela de 5 m ela ia até o meio do corredor.
      const [w, h] = [size.w as number, size.h as number];
      const [x, y, z] = ahead(at, yaw, -1.4, w / 4);
      const state = !high || trodden({ at: [x, y, z], yaw, w, h: h + 1.9, d: w / 2 }) > 0 ? 'closed' : rand() < 0.62 ? 'closed' : rand() < 0.6 ? 'ajar' : rand() < 0.85 ? 'open' : 'broken';
      put('shutterWindow', at, yaw, { ...size, tone, state });
    } else if (kind < style.shutters + (1 - style.shutters) * 0.45) put('glassWindow', at, yaw, { ...size, steel: !style.shutters });
    else if (kind < style.shutters + (1 - style.shutters) * 0.85) put('barredWindow', at, yaw, { ...size, style: pick(rand, ['plain', 'scroll', 'belly']), behind: rand() < 0.5 ? 'shutter' : 'glass', frameTone: tone });
    else put('boardedWindow', at, yaw, size);
  }

  /** Em cima da porta: toldo ou lâmpada, se a parede deixar. */
  function overDoor(o: Opening, rand: Rand): void {
    const f = faces.find((q) => Math.cos(q.yaw - o.yaw) > 0.99 && Math.abs(o.at[0] * q.n[0] + o.at[2] * q.n[1] - q.base) < 0.1 * metre && inside(q, o.at));
    if (!f) return;
    const u = o.at[0] * f.r[0] + o.at[2] * f.r[1];
    const top = o.at[1] + (o.h + 0.42) * metre;
    const light = sky(...ahead(o.at, o.yaw, 2, 1));
    if (light > 0.25 && rand() < style.awning && clear(ahead(o.at, o.yaw, o.h + 0.5, 0.1), ahead(o.at, o.yaw, o.h + 0.2, 1.6))) {
      const w = o.w + span(rand, 0.5, 0.9);
      const at = fits(f, u, top, w, 0.7);
      const cloth = rand() < style.clothAwning;
      if (at && put(cloth ? 'awning' : 'sheetAwning', at, f.yaw, cloth ? { w, tones: [toneOf(style.cloth, at[0], at[2], 5), '#d3c8ac'] } : { w, tone: toneOf(style.sheet, at[0], at[2], 5) })) return claim(at, f.yaw, w, 0.8);
    }
    if (rand() < style.lamp) {
      const at = fits(f, u, top, 0.3, 0.5);
      const lit = light < 0.05 && gloom(...o.at) < DARK_SKY;
      if (at && put('wallLamp', at, f.yaw, { lit, style: rand() < 0.5 ? 'lantern' : 'gooseneck', ...(lit && style.dark ? { light: style.dark.color, power: style.dark.power * 0.35 } : {}) })) return claim(at, f.yaw, 0.4, 0.6);
    }
    if (rand() < style.meter) {
      for (const s of [1, -1]) {
        const at = fits(f, u + s * (o.w / 2 + 0.75) * metre, o.at[1] + 1.35 * metre, 0.5, 0.6);
        if (at && put('meterBox', at, f.yaw)) return claim(at, f.yaw, 0.5, 0.7);
      }
    }
  }
  function inside(f: WallFace, p: Vec3): boolean {
    const u = p[0] * f.r[0] + p[2] * f.r[1];
    return u > f.u0 && u < f.u0 + f.cols * FACE * metre && p[1] > f.v0 - metre && p[1] < f.v0 + f.rows * FACE * metre;
  }

  // ── Caixas ──
  const boxes = findBoxes({ pos, ...lottery, metre, down }).filter((b) => b.seen);
  const lift = (b: Box) => b.at[1] + b.h * metre;
  /** Tira da malha o que está todo dentro da caixa; `up` é a folga por cima do tampo. */
  const erase = (b: Pick<Box, 'at' | 'yaw' | 'w' | 'h' | 'd'>, grow = 0.035, up = grow): number => {
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    let gone = 0;
    const loose = Math.max(grow, 0.3);
    for (let t = 0; t < hidden.length; t++) {
      if (hidden[t]) continue;
      // Miolo dentro da caixa e pontas pouco para fora: é dela também, menos o piso.
      const mid = [0, 1, 2].map((k) => (pos[t * 9 + k] + pos[t * 9 + 3 + k] + pos[t * 9 + 6 + k]) / 3 - b.at[k]);
      const core = Math.abs(mid[0] * c - mid[2] * s) < (b.w / 2 - 0.02) * metre && Math.abs(mid[0] * s + mid[2] * c) < (b.d / 2 - 0.02) * metre && mid[1] > 0.05 * metre && mid[1] < (b.h - 0.02) * metre;
      const wide = core ? loose : grow;
      let all = true;
      for (let v = 0; v < 3 && all; v++) {
        const [dx, dy, dz] = [pos[t * 9 + v * 3] - b.at[0], pos[t * 9 + v * 3 + 1] - b.at[1], pos[t * 9 + v * 3 + 2] - b.at[2]];
        // A malha da caixa costuma afundar no piso.
        all = Math.abs(dx * c - dz * s) < (b.w / 2 + wide) * metre && Math.abs(dx * s + dz * c) < (b.d / 2 + wide) * metre && dy > -0.8 * metre && dy < (b.h + (core ? 0.15 : up)) * metre;
      }
      if (all) { hidden[t] = 1; gone++; }
    }
    return gone;
  };
  const near = (x: number, z: number, y?: number): Box | null => {
    let best: Box | null = null;
    let far = 0.9 * metre;
    for (const b of boxes) {
      const d = Math.hypot(b.at[0] - x, b.at[2] - z) + (y === undefined ? 0 : Math.abs(b.at[1] - y) * 0.5);
      if (d < far) [best, far] = [b, d];
    }
    return best;
  };
  /** Caixa de cima numa pilha: a base sobe até o tampo da de baixo. */
  const seat = (b: Box): Box => {
    let base = b.at[1];
    for (const q of boxes) {
      if (q === b || lift(q) > lift(b) - 0.25 * metre || lift(q) < base + 0.25 * metre) continue;
      const [dx, dz] = [b.at[0] - q.at[0], b.at[2] - q.at[2]];
      const [c, s] = [Math.cos(q.yaw), Math.sin(q.yaw)];
      if (Math.abs(dx * c - dz * s) < (q.w / 2 + 0.05) * metre && Math.abs(dx * s + dz * c) < (q.d / 2 + 0.05) * metre) base = Math.max(base, lift(q));
    }
    return { ...b, at: [b.at[0], base, b.at[2]], h: (lift(b) - base) / metre };
  };
  /** O tampo costuma ser menor que o corpo: leva cada lado até a face de verdade, se não for a parede de trás. */
  const fit = (b: Box): Box => {
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const half = [b.w / 2, b.w / 2, b.d / 2, b.d / 2];
    const area: Map<number, number>[] = half.map(() => new Map());
    const L = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const far = (Math.hypot(b.w, b.d) + 1.5) * metre;
    for (let t = 0; t < hidden.length; t++) {
      if (hidden[t] || Math.abs(pos[t * 9] - b.at[0]) > far || Math.abs(pos[t * 9 + 2] - b.at[2]) > far) continue;
      for (let v = 0; v < 3; v++) {
        const [dx, dy, dz] = [pos[t * 9 + v * 3] - b.at[0], pos[t * 9 + v * 3 + 1] - b.at[1], pos[t * 9 + v * 3 + 2] - b.at[2]];
        L[v] = [(dx * c - dz * s) / metre, dy / metre, (dx * s + dz * c) / metre];
      }
      const [u, v] = [1, 2].map((q) => L[q].map((a, k) => a - L[0][k]));
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n);
      if (l < 1e-6) continue;
      const mid = [0, 1, 2].map((k) => (L[0][k] + L[1][k] + L[2][k]) / 3);
      if (mid[1] < 0.02 || mid[1] > b.h - 0.02) continue;
      for (let q = 0; q < 4; q++) {
        const k = q < 2 ? 0 : 2;
        const across = half[k ? 0 : 2];
        const o = mid[k] * (q % 2 ? -1 : 1);
        if (Math.abs(n[k]) / l < 0.97 || o < half[q] - 0.05 || o > half[q] + 0.38 || Math.abs(mid[2 - k]) > across) continue;
        // Face virada para cá é da caixa vizinha.
        if (!open[t * 2 + (n[k] * (q % 2 ? -1 : 1) > 0 ? 0 : 1)]) continue;
        const key = Math.round(o / 0.03);
        area[q].set(key, (area[q].get(key) ?? 0) + Math.min(l / 2, across * b.h));
      }
    }
    const out = half.map((h, q) => {
      const way = q < 2 ? [c, -s] : [s, c];
      const k = q % 2 ? -1 : 1;
      const y = b.at[1] + (b.h + 0.22) * metre;
      const reach = (h + 0.5) * metre * k;
      if (ray.hit({ x: b.at[0], y, z: b.at[2] }, { x: b.at[0] + way[0] * reach, y, z: b.at[2] + way[1] * reach }) !== null) return h;
      let best = h;
      for (const [key, a] of area[q]) if (a > half[q < 2 ? 2 : 0] * b.h * 0.5) best = Math.max(best, key * 0.03);
      return best;
    });
    const [mx, mz] = [(out[0] - out[1]) / 2, (out[2] - out[3]) / 2];
    return { ...b, w: out[0] + out[1], d: out[2] + out[3], at: [b.at[0] + (mx * c + mz * s) * metre, b.at[1], b.at[2] + (mz * c - mx * s) * metre] };
  };
  /**
   * Anda-se por dentro desta caixa? Então o tampo era a verga de um portal ou uma ponta solta do teto: a colisão não tem o
   * corpo dela, e o caixote desenhado ali engole quem passa. Uma casa ou outra na beirada é só arredondamento.
   */
  const hollow = (b: Pick<Box, 'at' | 'yaw' | 'w' | 'h' | 'd'>): boolean => trodden(b) > 0.1 * b.w * b.d;
  const auto: Swap[] = style.autoBoxes ? boxes.filter((b) => {
    if (b.free < 3 && (b.free < 2 || b.shut < 1)) return false;
    if (b.fill < 0.9 || b.fill > 2.2 || Math.min(b.w, b.d) < 0.55 || Math.max(b.w, b.d) > 2.8 || Math.max(b.w, b.d) / Math.min(b.w, b.d) > 1.5) return false;
    const s = seat(b);
    return s.h > 0.45 && s.h < 3.6 && !skipped(b.at[0], b.at[2]) && !style.swaps.some((q) => Math.hypot(q.near[0] - b.at[0], q.near[1] - b.at[2]) < 0.9 * metre);
  }).map((b) => ({ near: [b.at[0], b.at[2]] as [number, number], y: b.at[1], model: 'woodCrate' })) : [];
  let lost = 0;
  let gone = 0;
  let spared = 0;
  let twins = 0;
  const swapped: Composed['boxes'] = [];
  const chosen: { swap: Swap; b: Box }[] = [];
  for (const swap of [...style.swaps, ...auto]) {
    const found = swap.box ? { ...swap.box, yaw: swap.box.yaw * DEG } : near(...swap.near, swap.y);
    if (!found) { lost++; continue; }
    // Sem a peça, a caixa da malha fica: melhor tosca que um buraco.
    if (swap.model && !(swap.model in MODELS)) { missing.set(swap.model, (missing.get(swap.model) ?? 0) + 1); continue; }
    const whole = (swap.box ? found : fit(seat(found as Box))) as Box;
    if (auto.includes(swap) && hollow(whole)) { spared++; continue; }
    // A malha some até a borda da tampa; a madeira só vai até a face que para a bala.
    if (!swap.keep) {
      const slack = swap.model === 'woodCrate' ? 0.13 : 0.06;
      gone += erase(whole, slack + (swap.grow ?? 0), slack + (swap.up ?? swap.grow ?? 0));
    }
    const b = swap.box || swap.model !== 'woodCrate' ? whole : tighten(whole, ray, metre);
    // Um caixote de dois tampos é achado duas vezes, e as faces dos dois piscavam uma na outra.
    if (auto.includes(swap) && chosen.some((q) => q.swap.model && shared(b, q.b, metre) > 0.6 && lift(b) < lift(q.b) + 0.25 * metre)) { twins++; continue; }
    chosen.push({ swap, b });
  }
  const rest = drawnRay({ pos, open, hidden });
  /** Dentro do lugar de um carro estacionado, com folga: o resto de malha dali fica atrás da lataria. */
  const parked = (x: number, z: number): boolean => chosen.some(({ swap, b }) => {
    if (!/^(sedan|pickup)$/.test(swap.model ?? '')) return false;
    const [dx, dz, c, s] = [(x - b.at[0]) / metre, (z - b.at[2]) / metre, Math.cos(b.yaw), Math.sin(b.yaw)];
    return Math.abs(dx * c - dz * s) < b.w / 2 + 0.35 && Math.abs(dx * s + dz * c) < b.d / 2 + 0.35;
  });
  /** Quanto falta, em metros, para o pé da caixa encostar em algo: o piso, a malha ou a caixa de baixo. */
  const hang = (b: Box): number => {
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const from = Math.min(0.5, b.h / 2);
    const gaps = [[0, 0], [-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]].map(([u, v]) => {
      const [p, q] = [u * b.w * metre, v * b.d * metre];
      const at = { x: b.at[0] + p * c + q * s, y: b.at[1] + from * metre, z: b.at[2] - p * s + q * c };
      const t = rest.hit(at, { ...at, y: at.y - (from + 2) * metre });
      return t === null ? Infinity : t * (from + 2) - from;
    });
    for (const { b: q } of chosen) {
      const [dx, dz] = [b.at[0] - q.at[0], b.at[2] - q.at[2]];
      const [e, f] = [Math.cos(q.yaw), Math.sin(q.yaw)];
      const gap = (b.at[1] - lift(q)) / metre;
      if (q !== b && gap > -0.1 && Math.abs(dx * e - dz * f) < (q.w / 2) * metre && Math.abs(dx * f + dz * e) < (q.d / 2) * metre) gaps.push(gap);
    }
    return Math.min(...gaps);
  };
  let sunk = 0;
  for (const { swap, b: raw } of chosen) {
    const first = kit.triangles;
    // A decimação come o pé do caixote e ele ficava no ar: desce até onde encosta.
    const gap = swap.model === 'woodCrate' && !swap.box ? hang(raw) : 0;
    const short = gap > 0.05 && gap < HANG;
    const b = short ? { ...raw, at: [raw.at[0], raw.at[1] - gap * metre, raw.at[2]] as Box['at'], h: raw.h + gap } : raw;
    if (short) sunk++;
    swapped.push({ ...b, model: swap.model });
    if (!swap.model) continue;
    const turn = (swap.turn ?? 0) * DEG;
    const quarter = Math.abs(Math.sin(turn)) > 0.7;
    let y = b.at[1];
    const levels = swap.floors ?? [b.h];
    const sum = levels.reduce((a, v) => a + v, 0);
    for (const level of levels) {
      const h = (b.h * level) / sum;
      const rand = seeded(hash(b.at[0], y, b.at[2]));
      const [w, d] = quarter ? [b.d, b.w] : [b.w, b.d];
      // Origem de vão e de parede é a face da frente.
      const face = swap.front ? d / 2 : 0;
      const yaw = b.yaw + turn;
      put(swap.model, [b.at[0] + Math.sin(yaw) * face * metre, y, b.at[2] + Math.cos(yaw) * face * metre], yaw, {
        w, h, ...(swap.front ? { depth: 0, tone: toneOf(style.timber, b.at[0], b.at[2]) } : { d }),
        ...(swap.model === 'woodCrate' ? { tone: style.crate, brace: pick(rand, ['x', 'x', 'diagonal', 'none']), irons: rand() < 0.6, stencil: rand() < 0.25 ? '#3a3026' : false } : {}), ...swap.options,
      });
      y += h * metre;
    }
    // Por baixo do carro passa o chão: ele não conta como parede, senão ganha meio-fio na frente da roda.
    if (swap.model === 'woodCrate') stand(first);
  }
  for (const p of style.put) put(p.model, p.at, p.yaw * DEG, p.options);
  log.push(`caixas: ${boxes.length} na malha, ${chosen.length} trocadas, ${lost} não achadas, ${twins} repetidas, ${spared} em cima de passagem deixadas, ${sunk} no ar assentadas, ${gone} triângulos a menos`);

  // ── Janelas nas fachadas cegas ──
  const wide = faces.filter((f) => f.seen && f.cols * f.rows > 40).sort((a, b) => b.cols * b.rows - a.cols * a.rows);
  const groundOf = (f: WallFace): number | null => {
    const list = Array.from(f.floor).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
    return list.length ? list[list.length >> 1] : null;
  };
  let fake = 0;
  for (const f of wide) {
    const ground = groundOf(f);
    if (ground === null) continue;
    for (let row = 0; row < 3; row++) {
      const seed = seeded(hash(f.base, f.u0, f.yaw, row, 11));
      const mid = onFace(f, f.u0 + f.cols * FACE * metre * 0.5, 0);
      const shape = [[0.95, 1.4, 0], [0.9, 1.3, 0.3], [1.05, 1.5, 0], [0.8, 1.15, 0]][block(mid[0], mid[2], 7) % 4];
      const v = ground + (3.45 + row * 3.1) * metre;
      const j = Math.round((v - f.v0) / metre / FACE);
      if (j < 0) continue;
      // Trechos em que a faixa inteira da janela está livre.
      let from = -1;
      for (let i = 0; i <= f.cols; i++) {
        let ok = i < f.cols && j + 8 <= f.rows;
        for (let k = j - 1; ok && k < j + 8; k++) ok = k >= 0 && !!f.free[i + k * f.cols];
        if (ok && from < 0) from = i;
        if (ok || from < 0) continue;
        const long = (i - from) * FACE;
        const start = f.u0 + from * FACE * metre;
        from = -1;
        if (long < 1.9 || seed() > style.facade) continue;
        const n = Math.max(1, Math.round(long / 3.3));
        for (let q = 0; q < n; q++) {
          const at = fits(f, start + ((q + 0.5) / n) * long * metre, v, shape[0] + 0.4, shape[1] + 0.25);
          if (!at || sky(...ahead(at, f.yaw, 0.7, 0.8)) < 0.22 || !clear(ahead(at, f.yaw, 0.6, 0.08), ahead(at, f.yaw, 0.6, 1.6))) continue;
          const rand = seeded(hash(...at));
          if (rand() < 0.12) continue;
          window(at, f.yaw, { w: shape[0], h: shape[1], arch: shape[2], depth: 0, trim: 'plaster', trimTone: style.frame, lite: true }, toneOf(style.windows, at[0], at[2], 3), rand, true);
          claim(at, f.yaw, shape[0] + 0.4, shape[1] + 0.4);
          fake++;
          if (rand() < style.balcony) {
            const slab = onFace(f, start + ((q + 0.5) / n) * long * metre, v - 0.16 * metre);
            const w = shape[0] + 0.75;
            const free = fits(f, start + ((q + 0.5) / n) * long * metre, v - 0.55 * metre, w, 0.35);
            if (free && clear(ahead(slab, f.yaw, 0.5, 0.1), ahead(slab, f.yaw, 0.5, 1.2)) && !barred(slab, f.yaw, w) && put('balcony', slab, f.yaw, { w, tone: style.frame, lite: true })) { claim(slab, f.yaw, w, 0.5); continue; }
          }
          if (rand() < style.cooler) {
            const under = fits(f, start + ((q + 0.5) / n) * long * metre + span(rand, -0.2, 0.2) * metre, v - 0.95 * metre, 0.9, 0.65);
            if (under && put('airConditioner', under, f.yaw, { lite: true })) claim(under, f.yaw, 0.95, 0.7);
          }
        }
      }
    }
  }
  log.push(`fachadas: ${fake} janelas em parede cega`);

  // ── Arremate no topo dos muros ──
  if (style.coping) {
    const caps: { x: number; y: number; z: number; yaw: number; half: number; depth: number }[] = [];
    let [stones, metres] = [0, 0];
    for (const f of faces) {
      if (!f.seen) continue;
      for (const top of f.tops) {
        const long = (top.u1 - top.u0) / metre;
        if (long < 1) continue;
        const middle = onFace(f, (top.u0 + top.u1) / 2, top.v);
        const ground = floorAt(...ahead(middle, f.yaw, 0, 0.6), 4);
        const tall = ground === null ? 9 : (top.v - ground) / metre;
        if (tall < 1.5) continue;
        // Até onde o topo continua para dentro.
        let depth = 9;
        for (const k of [0.15, 0.5, 0.85]) {
          const p = onFace(f, top.u0 + (top.u1 - top.u0) * k, top.v);
          let t = 0.05;
          while (t < 1) {
            const y = down(p[0] - f.n[0] * t * metre, top.v + 0.2 * metre, p[2] - f.n[1] * t * metre, 0.32 * metre);
            if (y === null || Math.abs(y - top.v) > 0.07 * metre) break;
            t += 0.06;
          }
          depth = Math.min(depth, t);
        }
        const whole = depth < 0.95;
        const body = depth < 0.09 ? 0.18 : whole ? depth : 0.34;
        const mid: Vec3 = [middle[0] - f.n[0] * (body / 2) * metre, top.v, middle[2] - f.n[1] * (body / 2) * metre];
        // Alguém anda em cima: fica como está.
        const walked = floorAt(mid[0], top.v + 0.3 * metre, mid[2], 1);
        if (walked !== null && Math.abs(walked - top.v) < 0.35 * metre) continue;
        const twin = caps.some((c) => Math.abs(Math.cos(c.yaw - f.yaw)) > 0.98 && Math.abs(c.y - top.v) < 0.15 * metre
          && Math.abs((c.x - mid[0]) * f.n[0] + (c.z - mid[2]) * f.n[1]) < (c.depth + body) * 0.5 * metre && Math.abs((c.x - mid[0]) * f.r[0] + (c.z - mid[2]) * f.r[1]) < c.half + (long / 2 - 0.4) * metre);
        if (twin) continue;
        caps.push({ x: mid[0], y: top.v, z: mid[2], yaw: f.yaw, half: (long / 2) * metre, depth: body });
        const rand = seeded(hash(...middle, 5));
        const close = tall < 4;
        const stone = close ? 0.85 : 1.9;
        const n = Math.max(1, Math.round(long / stone));
        // A pedra afunda no muro: para fora do topo dele só o que não se nota, porque o tiro de raspão passa por ali.
        const [over, high, rise] = [0.05, close ? 0.075 : 0.09, 0.014];
        for (let q = 0; q < n; q++) {
          const u = top.u0 + ((q + 0.5) / n) * (top.u1 - top.u0);
          const at = onFace(f, u, top.v);
          kit.at(at[0], at[1], at[2], f.yaw, metre);
          const lean = span(rand, -0.006, 0.006);
          kit.box('carved', [long / n - 0.012 + (n === 1 ? over : 0), high, body + over * 2], style.coping.color, [0, rise + lean - high / 2, -body / 2], {
            bevel: close ? 0.014 : 0, hide: whole ? '-y' : '-y -z', shade: span(rand, 0.88, 1.08), turn: [0, close ? span(rand, -0.008, 0.008) : 0, 0], shift: rand() * 3, edge: 1.08,
          });
          // A parte de baixo da aba, que se vê da rua.
          stones++;
        }
        metres += long;
      }
    }
    log.push(`arremate: ${stones} pedras em ${metres.toFixed(0)} m de muro`);
  }

  // ── Coisas na parede: calha, medidor, ar-condicionado, antena ──
  for (const f of wide) {
    const ground = groundOf(f);
    if (ground === null) continue;
    const mid = onFace(f, f.u0 + f.cols * FACE * metre * 0.5, ground + 2 * metre, 0.6);
    if (sky(...mid) < 0.2) continue;
    const rand = seeded(hash(f.base, f.u0, f.yaw, 21));
    const s = FACE * metre;
    // Calha: numa ponta da parede, do topo até perto do chão.
    if (rand() < style.pipe) {
      const ends = rand() < 0.5 ? [1, f.cols - 2] : [f.cols - 2, 1];
      for (const i of ends) {
        const u = f.u0 + (i + 0.5) * s;
        const low = Number.isNaN(f.floor[i]) ? NaN : f.floor[i];
        if (Number.isNaN(low)) continue;
        let j = Math.max(0, Math.ceil((low - f.v0) / s));
        const first = j;
        while (j < f.rows && f.free[i + j * f.cols]) j++;
        const h = (j - first) * FACE - 0.1;
        if (h < 2.8) continue;
        const at = fits(f, u, f.v0 + first * s, 0.25, h);
        if (at && put('pipes', at, f.yaw, { length: h, n: rand() < 0.7 ? 1 : 2, r: 0.045, tone: toneOf(style.pipes, at[0], at[2], 9), valve: false })) { claim(at, f.yaw, 0.3, h); break; }
      }
    }
    for (let i = 3; i < f.cols - 3; i++) {
      const u = f.u0 + (i + 0.5) * s;
      if (Number.isNaN(f.floor[i])) continue;
      const roll = rand() * 60;
      if (roll < style.cooler) {
        const at = fits(f, u, f.floor[i] + span(rand, 3, 4.4) * metre, 1, 0.75);
        if (at && put('airConditioner', at, f.yaw, { lite: true })) claim(at, f.yaw, 1, 0.8);
      } else if (roll < style.cooler + style.meter) {
        const at = fits(f, u, f.floor[i] + 1.3 * metre, 0.7, 0.8);
        if (at && put('meterBox', at, f.yaw, { meters: 1 + Math.floor(rand() * 2) })) claim(at, f.yaw, 0.7, 0.9, 0.4);
      } else if (roll < style.cooler + style.meter + style.rug) {
        const [w, h] = [span(rand, 1, 1.35), span(rand, 1.5, 1.9)];
        const at = fits(f, u, f.floor[i] + span(rand, 1.5, 2) * metre, w + 0.3, h + 0.2);
        if (at && put('hangingCloth', at, f.yaw, { w, h, style: rand() < 0.6 ? 'rug' : rand() < 0.6 ? 'stripes' : 'plain' })) claim(at, f.yaw, w + 0.3, h + 0.3, 1.5);
      } else if (roll < style.cooler + style.meter + style.rug + style.sign) {
        const at = fits(f, u, f.floor[i] + span(rand, 2.3, 2.9) * metre, 0.9, 0.6);
        if (at && put('sign', at, f.yaw, { w: span(rand, 0.55, 0.8), h: span(rand, 0.35, 0.5), tone: toneOf(['#c9c1ab', '#b9b39c', '#4f7f86', '#c0a35e'], at[0], at[2], 13), mark: pick(rand, ['#7a3a2c', '#3a3f3a', '#2f5560']), pattern: pick(rand, ['border', 'lines', 'plain']) })) claim(at, f.yaw, 0.9, 0.6, 2);
      } else if (roll < style.cooler + style.meter + style.rug + style.sign + style.dish) {
        const at = fits(f, u, f.floor[i] + span(rand, 4, 5.5) * metre, 1.1, 1.1);
        if (at && put('satelliteDish', at, f.yaw, { yaw: span(rand, -0.6, 0.6) })) claim(at, f.yaw, 1.1, 1.1, 1);
      }
    }
    // Pontas das vigas do telhado, em fila perto do topo.
    for (const top of f.tops) {
      const long = (top.u1 - top.u0) / metre;
      if (long < 2.4 || (top.v - ground) / metre < 3.4 || seeded(hash(...mid, top.u0, 41))() > style.beams) continue;
      const w = Math.min(long - 0.5, 9);
      const at = fits(f, (top.u0 + top.u1) / 2, top.v - 0.62 * metre, w, 0.3);
      if (at && put('wallBeams', at, f.yaw, { w, n: Math.max(3, Math.round(w / 0.85)), r: 0.075, d: 0.32, square: rand() < 0.35, tone: toneOf(style.timber, at[0], at[2], 17) })) claim(at, f.yaw, w, 0.4);
    }
  }

  // ── Cabos de um lado a outro da rua ──
  const cells = walk.length / 3;
  const strung: { x: number; z: number; way: number }[] = [];
  const rope = seeded(977);
  let [cables, lines] = [0, 0];
  for (let turn = 0; turn < 9000 && cables + lines < style.cables + style.lines; turn++) {
    const c = Math.floor(rope() * cells) * 3;
    const cloth = lines < style.lines && rope() < 0.35;
    const [x, z] = [walk[c], walk[c + 2]];
    const y = walk[c + 1] + (cloth ? span(rope, 3.9, 5) : span(rope, 4.2, 7)) * metre;
    const way = rope() * Math.PI;
    if (sky(x, y, z) < 0.3 || skipped(x, z) || strung.some((q) => Math.hypot(q.x - x, q.z - z) < (Math.abs(Math.sin(q.way - way)) < 0.35 ? 3.2 : 2.2) * metre)) continue;
    const reach = 13 * metre;
    /** Onde a reta bate, só se for uma parede mais ou menos de frente. */
    const wallAt = (a: number): Vec3 | null => {
      const [dx, dz] = [Math.sin(a), Math.cos(a)];
      const far = [-0.25, 0, 0.25].map((o) => {
        const p = { x: x - dz * o * metre, y, z: z + dx * o * metre };
        return ray.hit(p, { x: p.x + dx * reach, y: y + 0.4 * metre, z: p.z + dz * reach });
      });
      if (far.some((v) => v === null) || Math.abs(far[0]! - far[2]!) * 13 > 0.3) return null;
      return [x + dx * far[1]! * reach, y + 0.4 * metre * far[1]!, z + dz * far[1]! * reach];
    };
    const [a, b] = [wallAt(way), wallAt(way + Math.PI)];
    if (!a || !b) continue;
    const long = Math.hypot(b[0] - a[0], b[2] - a[2]) / metre;
    if (long < (cloth ? 4 : 5) || long > (cloth ? 9.5 : 19)) continue;
    const sag = long * span(rope, 0.022, 0.05);
    const at = (t: number, drop: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * t * (1 - t) * drop * metre, a[2] + (b[2] - a[2]) * t];
    const steps = [0.03, 0.2, 0.4, 0.6, 0.8, 0.97];
    if (steps.some((t, i) => i > 0 && !clear(at(steps[i - 1], sag + 0.15), at(t, sag + 0.15)))) continue;
    if (steps.some((t) => { const p = at(t, sag); const f = floorAt(p[0], p[1], p[2], 3); return f !== null && p[1] - f < (cloth ? 3.1 : 3.5) * metre; })) continue;
    if (cloth) {
      const to = [0, 1, 2].map((k) => (b[k] - a[k]) / metre) as Vec3;
      const kind = rope();
      if (kind < style.lit) put('stringLights', a, 0, { to, sag: sag * 1.5, every: 0.62, lit: false });
      else put(kind < style.lit + (1 - style.lit) * 0.55 ? 'clothesline' : 'bunting', a, 0, { to, sag, ...(kind < 0.5 ? {} : { tones: style.cloth }) });
      lines++;
    } else {
      kit.at(0, 0, 0, 0, metre);
      const strands = rope() < 0.45 ? 1 : rope() < 0.6 ? 2 : 3;
      for (let k = 0; k < strands; k++) {
        const drop = sag * span(rope, 0.75, 1.35);
        const aside = (k - (strands - 1) / 2) * 0.09;
        const points = Array.from({ length: 9 }, (_, i) => {
          const p = at(i / 8, drop);
          return [p[0] / metre - Math.cos(way) * aside, p[1] / metre - aside * 0.6, p[2] / metre + Math.sin(way) * aside] as Vec3;
        });
        kit.wire('rubber', points, span(rope, 0.009, 0.016), '#1d1b19', { sides: 4, steps: 14 });
      }
      for (const [p, yaw] of [[a, way + Math.PI], [b, way]] as const) {
        kit.at(p[0], p[1], p[2], yaw, metre);
        kit.box('rust', [0.09, 0.2, 0.1], '#4c4540', [0, 0, 0.04], { bevel: 0.008 });
      }
      cables++;
    }
    strung.push({ x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2, way });
  }
  log.push(`rua: ${cables} cabos, ${lines} varais e bandeirinhas`);

  // ── Corredor sem céu: lâmpada acesa a cada tantos metros ──
  if (style.dark) {
    const { every, color, power, tube = false } = style.dark;
    const lamps: Vec3[] = [];
    const ceiling = (x: number, y: number, z: number): number | null => {
      const t = ray.hit({ x, y: y + 1.9 * metre, z }, { x, y: y + 12 * metre, z });
      return t === null ? null : y + (1.9 + t * 10.1) * metre;
    };
    /** Tubo de luz no teto, na malha de 1,25 m do mapa para sair em fileira; no meio das vigas, um prato pendurado. */
    const overhead = (p: Vec3): boolean => {
      const step = 1.25 * metre;
      const [x, z] = [Math.round(p[0] / step) * step, Math.round(p[2] / step) * step];
      const y = ceiling(x, p[1], z);
      if (y === null || y - p[1] < 2.3 * metre) return false;
      const way = hash(Math.floor(p[0] / metre / 14), Math.floor(p[2] / metre / 14), 7) % 2;
      for (const k of [way, 1 - way]) {
        const [dx, dz] = k ? [0, 0.72 * metre] : [0.72 * metre, 0];
        if (![-1, 1].every((s) => Math.abs((ceiling(x + s * dx, p[1], z + s * dz) ?? 1e9) - y) < 0.03 * metre)) continue;
        return put('tunnelLamp', [x, y - 0.004 * metre, z], k ? Math.PI / 2 : 0, { mount: 'ceiling', w: 1.3, lit: true, light: color, power: power * Math.min(1.5, Math.max(1, ((y - p[1]) / metre / 3.6) ** 1.2)) });
      }
      const drop = Math.min(1.4, (y - p[1]) / metre - 2.7);
      return drop > 0.15 && put('hangingLamp', [x, y, z], 0, { lit: true, drop, light: color, power, style: 'shade' });
    };
    const order = Array.from({ length: cells }, (_, i) => i).filter((i) => i % 3 === 0);
    const mix = seeded(53);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(mix() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    let [onWall, onRoof] = [0, 0];
    for (const i of order) {
      const p: Vec3 = [walk[i * 3], walk[i * 3 + 1], walk[i * 3 + 2]];
      if (sky(p[0], p[1] + 1.5 * metre, p[2]) > 0.07 || skipped(p[0], p[2]) || gloom(...p) > DARK_SKY) continue;
      if (lamps.some((l) => Math.hypot(l[0] - p[0], (l[1] - p[1]) * 1.4, l[2] - p[2]) < every * metre)) continue;
      if (tube && overhead(p)) {
        lamps.push(p);
        onRoof++;
        continue;
      }
      let best: { f: WallFace; at: Vec3; far: number } | null = null;
      for (const f of faces) {
        const far = p[0] * f.n[0] + p[2] * f.n[1] - f.base;
        if (far < 0.2 * metre || far > (best ? best.far : 3.6 * metre)) continue;
        const u = p[0] * f.r[0] + p[2] * f.r[1];
        if (u < f.u0 || u > f.u0 + f.cols * FACE * metre) continue;
        const at = fits(f, u, p[1] + 2.35 * metre, 0.75, 0.5);
        if (at && sky(...ahead(at, f.yaw, 0.2, 0.7)) < 0.1 && clear([p[0], p[1] + 1.6 * metre, p[2]], ahead(at, f.yaw, 0.2, 0.12))) best = { f, at, far };
      }
      if (best) {
        const kind = hash(...best.at, 3) % 10;
        if (kind < 5) put('tunnelLamp', best.at, best.f.yaw, { lit: true, light: color, power });
        else put('wallLamp', best.at, best.f.yaw, { lit: true, light: color, power, style: kind < 8 ? 'bulkhead' : 'lantern' });
        claim(best.at, best.f.yaw, 0.8, 0.6);
        lamps.push(p);
        onWall++;
        continue;
      }
      const roof = ray.hit({ x: p[0], y: p[1] + 1.9 * metre, z: p[2] }, { x: p[0], y: p[1] + 6 * metre, z: p[2] });
      if (roof === null) continue;
      const y = p[1] + (1.9 + roof * 4.1) * metre;
      const drop = Math.min(1.2, (y - p[1]) / metre - 2.5);
      if (drop < 0.1 || !put('hangingLamp', [p[0], y, p[2]], 0, { lit: true, drop, light: color, power, style: hash(...p) % 2 ? 'bulb' : 'shade' })) continue;
      lamps.push(p);
      onRoof++;
    }
    log.push(`escuro: ${onWall} lâmpadas na parede, ${onRoof} no teto`);
  }

  // ── Frestas da malha: meio-fio, degrau e pé de parede de pedra ──
  {
    let [kerbs, feet, base] = [0, 0, 0];
    // Rasgo no piso: um lençol de chão um dedo abaixo do nível, que só aparece onde falta malha.
    const { holes, bare } = findHoles({ metre, walk, played: onFoot }, drawnRay({ pos, open, hidden }, stood), cell);
    const sheet = new Map<string, { x: number; z: number; y: number }>();
    for (const h of holes) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const [x, z] = [h.x + a * cell, h.z + b * cell];
      const id = `${Math.round(x / cell)},${Math.round(z / cell)},${Math.round(h.y / metre)}`;
      const known = sheet.get(id);
      if (!known || h.y < known.y) sheet.set(id, { x, z, y: h.y });
    }
    for (const h of bare) {
      const id = `${Math.round(h.x / cell)},${Math.round(h.z / cell)},${Math.round(h.y / metre)}`;
      if (!sheet.has(id)) sheet.set(id, h);
    }
    const lids = new MeshRay(stood);
    for (const [id, q] of sheet) if (onLid(q, lids, metre)) sheet.delete(id);
    const corners = new Map<string, { x: number; z: number; sum: number; n: number }>();
    const cornerOf = (q: { x: number; z: number; y: number }, a: number, b: number) => `${Math.round(q.x / cell) * 2 + a},${Math.round(q.z / cell) * 2 + b},${Math.round(q.y / metre / 0.6)}`;
    const AROUND = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
    for (const q of sheet.values()) for (const [a, b] of AROUND) {
      const id = cornerOf(q, a, b);
      const c = corners.get(id) ?? { x: q.x + (a * cell) / 2, z: q.z + (b * cell) / 2, sum: 0, n: 0 };
      c.sum += q.y;
      c.n++;
      corners.set(id, c);
    }
    // Vão que dá no nada: piso no buraco, e nicho com parede no fundo onde faltou a parede da sala.
    const flat: number[] = [];
    const shut = ground ? closeVoids({ walk, metre, ray: drawnRay({ pos, open, hidden }, stood, true) }, ground, 0.25 * metre) : { slabs: [], panels: [] };
    const walls: number[] = [];
    let patched = 0;
    for (const { x0, z0, x1, z1, y, up } of shut.slabs) {
      const [a, b, c, d, h] = [x0 / metre, z0 / metre, x1 / metre, z1 / metre, y / metre - (up ? 0.03 : 0)];
      const p = [[a, h, b], [a, h, d], [c, h, d], [c, h, b]];
      for (const i of up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) (up ? flat : walls).push(...p[i]);
      if (up) patched += (c - a) * (d - b);
    }
    for (const { x0, z0, x1, z1, low, high, nx, nz } of shut.panels) {
      const rows = Math.max(1, Math.round((high - low) / metre / 1.5));
      // Da esquerda para a direita de quem olha a parede de dentro da sala.
      const turned = (x1 - x0) * nz - (z1 - z0) * nx < 0;
      const [a, b, c, d] = (turned ? [x1, z1, x0, z0] : [x0, z0, x1, z1]).map((v) => v / metre);
      for (let r = 0; r < rows; r++) {
        const [lo, hi] = [r, r + 1].map((v) => (low + ((high - low) * v) / rows) / metre);
        const p = [[a, lo, b], [c, lo, d], [c, hi, d], [a, hi, b]];
        for (const i of [0, 1, 2, 0, 2, 3]) walls.push(...p[i]);
      }
    }
    if (walls.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(walls, 3));
      g.computeVertexNormals();
      kit.at(0, 0, 0, 0, metre);
      kit.add(style.shell?.[0] ?? 'plaster', g, style.shell?.[1] ?? style.frame);
    }
    if (sheet.size || flat.length) {
      const level: { x: number; z: number; y: number }[] = [];
      for (const q of sheet.values()) {
        const p = AROUND.map(([a, b]) => { const c = corners.get(cornerOf(q, a, b))!; return [c.x / metre, c.sum / c.n / metre - 0.014, c.z / metre]; });
        const highs = p.map((v) => v[1]);
        const [lo, hi] = [Math.min(...highs), Math.max(...highs)];
        if (hi - lo > 0.16) continue;
        if (hi - lo < 0.008) level.push({ x: q.x / metre, z: q.z / metre, y: lo });
        else for (const i of [0, 1, 2, 0, 2, 3]) flat.push(...p[i]);
      }
      // No plano as casas viram placas: o lençol só aparece pelo rasgo, e um vértice a cada 20 cm pesa à toa.
      for (const [a, b, c, d, y] of quilt(level, cell / metre, 6)) flat.push(a, y, b, a, y, d, c, y, d, a, y, b, c, y, d, c, y, b);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
      g.computeVertexNormals();
      kit.at(0, 0, 0, 0, metre);
      kit.add('carved', g, style.soil);
    }
    log.push(`rasgos: ${holes.length} casas, ${(sheet.size * (cell / metre) ** 2).toFixed(0)} m² de lençol; ${patched.toFixed(0)} m² de piso e ${shut.panels.length} paredes sobre o nada`);
    let drawn = drawnRay({ pos, open, hidden }, [...stood, ...[...flat, ...walls].map((v) => v * metre)]);
    // Fresta entre paredes: uma tira do mesmo material de lado a lado.
    const strips: number[] = [];
    let slit = 0;
    for (const { t, n, strip } of findCracks({ pos, open, seen, hidden, metre }, drawn)) {
      const { photo, color } = skinOf?.(t) ?? { photo: 'painted_plaster_wall', color: 0xb0a58f };
      const tris: number[] = [];
      for (let i = 0; i + 1 < strip.length; i++) {
        const [a, b, c, d] = [strip[i][0], strip[i][1], strip[i + 1][1], strip[i + 1][0]].map((p) => p.map((v) => v / metre));
        const [u, v] = [b, d].map((p) => p.map((w, k) => w - a[k]));
        const out = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
        tris.push(...(out > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat());
        slit += d[1] - a[1];
      }
      strips.push(...tris);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
      g.computeVertexNormals();
      const from = kit.vertices;
      kit.at(0, 0, 0, 0, metre);
      kit.add(STRIP[photo] ?? 'carved', g, color);
      // A luz é a do meio da fresta, um dedo para fora: na ponta da tira só há o escuro de dentro da parede.
      for (let v = from; v < kit.vertices; v++) {
        const at = kit.spot(v);
        const row = strip.reduce((best, ends) => (Math.min(...ends.map((e) => dist(e, at))) < Math.min(...best.map((e) => dist(e, at))) ? ends : best));
        lightAt.set(v, [0, 1, 2].map((k) => (row[0][k] + row[1][k]) / 2 + n[k] * 0.03 * metre) as unknown as Vec3);
      }
    }
    log.push(`frestas de parede: ${slit.toFixed(0)} m de altura`);
    drawn = drawnRay({ pos, open, hidden }, [...stood, ...[...flat, ...walls, ...strips].map((v) => v * metre)]);
    for (const r of findRims({ pos, open, seen, hidden, metre, walk, played: onFoot }, drawn)) {
      const [mx, mz] = [(r.a[0] + r.b[0]) / 2, (r.a[2] + r.b[2]) / 2];
      if (skipped(mx, mz) || parked(mx, mz)) continue;
      const low = Math.max(...r.drop);
      const nice = !!style.kerb && r.back >= 0.5 && r.long >= 1.5 && low < 0.34;
      if (r.bare < 0.2 && !nice) continue;
      kerbs += row(r.a, r.b, r.n, 0.014, [r.drop[0] + 0.07, r.drop[1] + 0.07], 0.022, Math.min(0.22, Math.max(0.08, r.back - 0.02)), r.back < 0.5 ? 1.2 : 0.85, style.kerb ?? style.frame);
    }
    for (const t of findFeet(faces, drawn, metre)) {
      const f = t.face;
      const cells = t.floor.length;
      // Um lance a cada 1,5 m no máximo, para acompanhar a rampa.
      const parts = Math.max(1, Math.ceil((cells * FACE) / 1.5));
      for (let i = 0; i < parts; i++) {
        const [i0, i1] = [Math.floor((i / parts) * cells), Math.max(Math.floor((i / parts) * cells) + 1, Math.floor(((i + 1) / parts) * cells))];
        const [y0, y1] = [t.floor[i0], t.floor[Math.min(cells, i1) - 1]];
        const [u0, u1] = [t.u0 + i0 * FACE * metre, t.u0 + i1 * FACE * metre];
        const up = Math.max(0.2, t.high + 0.06);
        const a = onFace(f, u0 - 0.03 * metre, y0);
        const b = onFace(f, u1 + 0.03 * metre, y1);
        if (parked((a[0] + b[0]) / 2, (a[2] + b[2]) / 2)) continue;
        feet += row(a, b, f.n, up, [0.1, 0.1], 0.05, 0.12, 0.75, style.frame);
      }
    }
    // Rodapé de pedra em parte das paredes, onde o piso é plano.
    for (const f of faces) {
      if (!f.seen || seeded(hash(f.base, f.u0, f.yaw, 61))() > style.plinth) continue;
      let from = -1;
      for (let i = 0; i <= f.cols; i++) {
        const y = i < f.cols ? f.floor[i] : NaN;
        const j = Math.ceil((y - f.v0) / metre / FACE + 0.2);
        const ok = !Number.isNaN(y) && j >= 0 && j < f.rows && f.free[i + j * f.cols] > 0 && (from < 0 || Math.abs(y - f.floor[from]) < 0.03 * metre);
        if (ok && from < 0) { from = i; continue; }
        if (ok || from < 0) continue;
        const long = (i - from) * FACE;
        if (long >= 1.25) {
          const at = onFace(f, f.u0 + ((from + i) / 2) * FACE * metre, f.floor[from]);
          if (!busy(at, f.yaw, long, 0.3)) base += row(onFace(f, f.u0 + from * FACE * metre, f.floor[from]), onFace(f, f.u0 + i * FACE * metre, f.floor[from]), f.n, 0.36, [0.04, 0.04], 0.045, 0.02, 0.95, style.frame, 0.01);
        }
        from = -1;
      }
    }
    log.push(`frestas: ${kerbs.toFixed(0)} m de meio-fio, ${feet.toFixed(0)} m de pé de parede, ${base.toFixed(0)} m de rodapé`);
  }

  // ── Pé da parede: mato, areia, pedra solta ──
  const solid = drawnRay({ pos, open, hidden }, stood);
  const used = new Map<WallFace, [number, number][]>();
  const count = new Map<string, number>();
  for (const f of faces) {
    if (!f.seen) continue;
    const rand = seeded(hash(f.base, f.u0, f.yaw, 31));
    const taken: [number, number][] = [];
    used.set(f, taken);
    for (let i = 0; i < f.cols; i++) {
      const y = f.floor[i];
      if (Number.isNaN(y) || Math.abs(y - f.v0) > 1.2 * metre) continue;
      let roll = rand() / FACE;
      const name = Object.keys(style.foot).find((k) => (roll -= style.foot[k]) < 0);
      if (!name) continue;
      const kind = FOOT[name];
      const options = kind.options(rand);
      const w = ((options.w as number | undefined) ?? kind.wide) * (kind.spin ? 0.7 : 1);
      const u = f.u0 + (i + rand()) * FACE * metre;
      const [lo, hi] = [u - (w / 2) * metre, u + (w / 2) * metre];
      if (taken.some(([p, q]) => lo < q && hi > p)) continue;
      // Peça alta quer parede atrás dela inteira: na frente de uma janela ela tapava o vão por onde se atira.
      const tall = (options.h as number | undefined) ?? 0;
      const backed = (k: number, q: number) => !clear(onFace(f, u + q * w * metre, y + tall * k * metre, 0.4), onFace(f, u + q * w * metre, y + tall * k * metre, -0.2));
      if (tall > 1.4 && !kind.spin && ![0.5, 0.75, 0.95].every((k) => [-0.35, 0, 0.35].every((q) => backed(k, q)))) continue;
      const at = onFace(f, u, y + 0.4 * metre, span(rand, ...kind.out));
      const t = solid.hit({ x: at[0], y: at[1], z: at[2] }, { x: at[0], y: at[1] - 0.9 * metre, z: at[2] });
      if (t === null) continue;
      const ground = at[1] - t * 0.9 * metre;
      if (kind.sky && sky(at[0], at[1] + 0.5 * metre, at[2]) < kind.sky) continue;
      if (kind.flat && [lo, hi].some((v) => { const h = f.floor[Math.floor((v - f.u0) / FACE / metre)]; return h === undefined || Number.isNaN(h) || Math.abs(h - ground) > kind.flat! * metre; })) continue;
      if (!put(name, [at[0], ground, at[2]], kind.spin ? rand() * 6.28 : f.yaw, options)) continue;
      taken.push([lo, hi]);
      count.set(name, (count.get(name) ?? 0) + 1);
    }
  }
  // Trepadeira que sobe do chão e cipó que desce do alto do muro.
  for (const f of faces) {
    if (!f.seen || !(style.ivy || style.vines)) continue;
    const rand = seeded(hash(f.base, f.u0, f.yaw, 47));
    for (let i = 4; i < f.cols - 4; i++) {
      const y = f.floor[i];
      if (Number.isNaN(y) || rand() / FACE > style.ivy) continue;
      // Parede que só começa lá no alto não segura trepadeira que nasce no chão: ela ficava solta no ar, tapando a letra do bomb.
      if (f.v0 > y + 0.6 * metre) continue;
      const [w, h] = [span(rand, 1.2, 2.8), span(rand, 1.6, 3.4)];
      const u = f.u0 + (i + 0.5) * FACE * metre;
      const at = fits(f, u, Math.max(y, f.v0) + 0.3 * metre, w * 0.7, h * 0.6);
      if (!at || !put('ivy', onFace(f, u, y), f.yaw, { w, h })) continue;
      claim(at, f.yaw, w, h);
      count.set('ivy', (count.get('ivy') ?? 0) + 1);
    }
    for (const top of f.tops) for (let u = top.u0 + metre; u < top.u1 - metre; u += metre) {
      if (rand() > style.vines) continue;
      const [w, h] = [span(rand, 1.3, 2.6), span(rand, 1, 2.6)];
      const at = fits(f, u, top.v - (h * 0.8) * metre, w * 0.7, h * 0.6);
      if (!at || !put('vines', onFace(f, u, top.v - h * metre), f.yaw, { w, h })) continue;
      claim(at, f.yaw, w, h);
      count.set('vines', (count.get('vines') ?? 0) + 1);
    }
  }
  log.push(`pé de parede: ${[...count].map(([k, n]) => `${n} ${k}`).join(', ')}`);

  if (style.vista) log.push(buildVista({ kit, pos, metre, heightAt, sun, style: style.vista, seed: 7919, put, palms: style.palms, trodden }));

  log.push(`peças: ${[...placed].sort((a, b) => heavy.get(b[0])! - heavy.get(a[0])!).map(([k, v]) => `${v} ${k} (${(heavy.get(k)! / 1000).toFixed(1)} mil)`).join(', ')}`);
  if (missing.size) log.push(`sem modelo ainda: ${[...missing].map(([k, v]) => `${k} (${v})`).join(', ')}`);
  log.push(`${kit.triangles} triângulos, ${kit.vertices} vértices, ${kit.lamps.length} lâmpadas`);
  return { kit, hidden, boxes: swapped, lightAt, log };
}
