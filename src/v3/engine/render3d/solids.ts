// Colisão do jogador e da câmera contra as AABBs sólidas do mapa. Sem three, sem DOM: roda igual em node.
// As caixas saem da malha de colisão real (public/maps3d/<mapa>.bin) por scripts/bake-nav3d.ts.
import type { MapId } from '../../types.ts';

export interface SolidBox { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }
export interface Point3 { x: number; y: number; z: number }

/** Raio do jogador. O casco do CS2 tem 16 unidades de meia largura: 0,41 m. */
export const PLAYER_RADIUS_M = 0.42;
/** Passando de lado: portas que a malha simplificada deixou mais estreitas que o ombro. Só o centro do corredor usa. */
export const TIGHT_RADIUS_M = 0.3;
/** Abaixo disto é degrau, meio-fio ou rampa: o pé sobe, não colide. */
export const STEP_HEIGHT_M = 0.6;
/** Altura livre exigida agachado (54 unidades). A câmera baixa sozinha onde o teto é menor que isso mais a folga. */
export const CROUCH_HEIGHT_M = 1.4;

/** Medidas do corpo na escala da cena. */
export interface Body { radius: number; step: number; height: number }
export const bodyOf = (metre: number, radius = PLAYER_RADIUS_M, height = CROUCH_HEIGHT_M): Body => ({
  radius: radius * metre, step: STEP_HEIGHT_M * metre, height: height * metre,
});

/** Normal mínima, no eixo Y, para o pé parar em cima: 53 graus. */
const WALKABLE_NORMAL = 0.6;

/**
 * O chão de verdade: os triângulos pisáveis da malha que a cena desenha, mais o topo dos objetos postos nela.
 * As AABBs não servem sozinhas para isto: o arquivo guarda obstáculo, não piso, e arredonda em células de 10 cm.
 */
export class FloorSurface {
  private readonly tris: Float32Array;
  private readonly tops: readonly SolidBox[];
  private readonly grid = new Map<number, number[]>();

  /** `position` são triângulos soltos, nove números cada. */
  constructor(position: ArrayLike<number>, tops: readonly SolidBox[] = []) {
    const keep: number[] = [];
    for (let i = 0; i + 8 < position.length; i += 9) {
      const [ux, uy, uz] = [position[i + 3] - position[i], position[i + 4] - position[i + 1], position[i + 5] - position[i + 2]];
      const [vx, vy, vz] = [position[i + 6] - position[i], position[i + 7] - position[i + 1], position[i + 8] - position[i + 2]];
      const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      if (Math.abs(ny) < 1e-9 || Math.abs(ny) < WALKABLE_NORMAL * Math.hypot(nx, ny, nz)) continue;
      for (let k = 0; k < 9; k++) keep.push(position[i + k]);
    }
    this.tris = Float32Array.from(keep);
    this.tops = tops;
    const t = this.tris;
    for (let i = 0; i < t.length; i += 9) {
      this.put(i, Math.min(t[i], t[i + 3], t[i + 6]), Math.min(t[i + 2], t[i + 5], t[i + 8]), Math.max(t[i], t[i + 3], t[i + 6]), Math.max(t[i + 2], t[i + 5], t[i + 8]));
    }
    // Índice negativo é topo de objeto.
    tops.forEach((b, i) => this.put(-1 - i, b.minX, b.minZ, b.maxX, b.maxZ));
  }

  private put(id: number, x0: number, z0: number, x1: number, z1: number): void {
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      for (let z = Math.floor(z0); z <= Math.floor(z1); z++) {
        const key = (x + 4096) * 8192 + z + 4096;
        const list = this.grid.get(key);
        if (list) list.push(id);
        else this.grid.set(key, [id]);
      }
    }
  }

  /** O piso mais alto sob o ponto, entre `lo` e `hi`, ou null. */
  heightAt(x: number, z: number, lo: number, hi: number): number | null {
    const t = this.tris;
    let best = -Infinity;
    for (const i of this.grid.get((Math.floor(x) + 4096) * 8192 + Math.floor(z) + 4096) ?? []) {
      let y: number;
      if (i < 0) {
        const b = this.tops[-1 - i];
        if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        y = b.maxY;
      } else {
        const [ax, az, bx, bz, cx, cz] = [t[i], t[i + 2], t[i + 3], t[i + 5], t[i + 6], t[i + 8]];
        const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(det) < 1e-9) continue;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
        const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
        if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
        y = u * t[i + 1] + v * t[i + 4] + (1 - u - v) * t[i + 7];
      }
      if (y >= lo && y <= hi && y > best) best = y;
    }
    return best === -Infinity ? null : best;
  }
}

/** Grade no plano do chão: cada consulta olha só as caixas perto. Mapas têm dezenas de milhares. */
export class SolidIndex {
  readonly boxes: readonly SolidBox[];
  /** Piso da malha. Sem ele, o chão são os topos das caixas. */
  readonly floor: FloorSurface | null;
  private readonly cell: number;
  private readonly grid = new Map<number, number[]>();
  private readonly stamp: Uint32Array;
  private tick = 0;

  constructor(boxes: readonly SolidBox[], cell = 2, floor: FloorSurface | null = null) {
    this.boxes = boxes;
    this.floor = floor;
    this.cell = cell;
    this.stamp = new Uint32Array(boxes.length);
    boxes.forEach((b, i) => {
      for (let x = Math.floor(b.minX / cell); x <= Math.floor(b.maxX / cell); x++) {
        for (let z = Math.floor(b.minZ / cell); z <= Math.floor(b.maxZ / cell); z++) {
          const key = this.key(x, z);
          const list = this.grid.get(key);
          if (list) list.push(i);
          else this.grid.set(key, [i]);
        }
      }
    });
  }

  private key(x: number, z: number): number {
    return (x + 4096) * 8192 + z + 4096;
  }

  /** Caixas que tocam o retângulo, uma vez cada. Para de percorrer quando `visit` devolve true. */
  query(minX: number, minZ: number, maxX: number, maxZ: number, visit: (box: SolidBox) => boolean | void): boolean {
    this.tick++;
    const { cell } = this;
    for (let x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x++) {
      for (let z = Math.floor(minZ / cell); z <= Math.floor(maxZ / cell); z++) {
        for (const i of this.grid.get(this.key(x, z)) ?? []) {
          if (this.stamp[i] === this.tick) continue;
          this.stamp[i] = this.tick;
          const b = this.boxes[i];
          if (b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) continue;
          if (visit(b)) return true;
        }
      }
    }
    return false;
  }
}

const EMPTY = new SolidIndex([]);
export type Solids = SolidIndex | readonly SolidBox[];
const indexOf = (solids: Solids): SolidIndex => (solids instanceof SolidIndex ? solids : solids.length ? new SolidIndex(solids) : EMPTY);

/** Quanto falta (negativo = dentro) entre o ponto e a caixa, no plano do chão. */
function gap(x: number, z: number, b: SolidBox): number {
  const dx = Math.max(b.minX - x, 0, x - b.maxX);
  const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
  if (dx || dz) return Math.hypot(dx, dz);
  return -Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
}

/** Folga numérica: encostar na parede não é atravessar. */
const SKIN = 1e-4;

/** A caixa que o corpo em pé neste ponto invade, ou null. */
export function solidAt(p: Point3, solids: Solids, body: Body): SolidBox | null {
  const { radius: r, step, height } = body;
  let hit: SolidBox | null = null;
  indexOf(solids).query(p.x - r, p.z - r, p.x + r, p.z + r, (b) => {
    if (b.maxY <= p.y + step + SKIN || b.minY >= p.y + height - SKIN || gap(p.x, p.z, b) >= r - SKIN) return false;
    hit = b;
    return true;
  });
  return hit;
}

/** Trecho [t0, t1] do segmento dentro do retângulo, ou null. */
function clip(ax: number, az: number, dx: number, dz: number, x0: number, z0: number, x1: number, z1: number): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  for (const [o, d, lo, hi] of [[ax, dx, x0, x1], [az, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-12) {
      if (o <= lo || o >= hi) return null;
      continue;
    }
    const a = (lo - o) / d;
    const b = (hi - o) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
    if (t0 >= t1) return null;
  }
  return [t0, t1];
}

/** Trecho do segmento a menos de `r` da caixa: ela engordada nos dois eixos, mais um círculo em cada quina. */
function overlap(a: Point3, b: Point3, box: SolidBox, r: number): [number, number] | null {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  let t0 = Infinity;
  let t1 = -Infinity;
  const add = (range: [number, number] | null) => {
    if (!range) return;
    t0 = Math.min(t0, range[0]);
    t1 = Math.max(t1, range[1]);
  };
  add(clip(a.x, a.z, dx, dz, box.minX - r, box.minZ, box.maxX + r, box.maxZ));
  add(clip(a.x, a.z, dx, dz, box.minX, box.minZ - r, box.maxX, box.maxZ + r));
  const len2 = dx * dx + dz * dz;
  for (const cx of [box.minX, box.maxX]) {
    for (const cz of [box.minZ, box.maxZ]) {
      const [ox, oz] = [a.x - cx, a.z - cz];
      if (len2 < 1e-12) {
        if (ox * ox + oz * oz < r * r) add([0, 1]);
        continue;
      }
      const h = (ox * dx + oz * dz) / len2;
      const q = h * h - (ox * ox + oz * oz - r * r) / len2;
      if (q <= 0) continue;
      const s = Math.sqrt(q);
      const [u, v] = [Math.max(0, -h - s), Math.min(1, -h + s)];
      if (u < v) add([u, v]);
    }
  }
  return t0 < t1 ? [t0, t1] : null;
}

/** Primeira caixa que o corpo varre andando de `a` até `b` (pés), ou null. */
export function solidBetween(a: Point3, b: Point3, solids: Solids, body: Body): SolidBox | null {
  const r = body.radius - SKIN;
  let hit: SolidBox | null = null;
  indexOf(solids).query(Math.min(a.x, b.x) - r, Math.min(a.z, b.z) - r, Math.max(a.x, b.x) + r, Math.max(a.z, b.z) + r, (box) => {
    if (box.maxY <= Math.min(a.y, b.y) + body.step + SKIN || box.minY >= Math.max(a.y, b.y) + body.height - SKIN) return false;
    const range = overlap(a, b, box, r);
    if (!range) return false;
    const [y0, y1] = range.map((t) => a.y + (b.y - a.y) * t);
    if (box.maxY <= Math.min(y0, y1) + body.step + SKIN || box.minY >= Math.max(y0, y1) + body.height - SKIN) return false;
    hit = box;
    return true;
  });
  return hit;
}

export const pathClear = (a: Point3, b: Point3, solids: Solids, body: Body): boolean => solidBetween(a, b, solids, body) === null;

/**
 * Empurra o ponto para fora de toda caixa que ele invade. Só mexe em x e z: quem anda contra a parede
 * desliza por ela. Devolve um ponto novo.
 */
export function resolvePlayerCollision(pos: Point3, boxes: Solids, radius: number, step = STEP_HEIGHT_M, height = CROUCH_HEIGHT_M): Point3 {
  const index = indexOf(boxes);
  const out = { x: pos.x, y: pos.y, z: pos.z };
  for (let pass = 0; pass < 8; pass++) {
    let worst: SolidBox | null = null;
    let depth = SKIN;
    index.query(out.x - radius, out.z - radius, out.x + radius, out.z + radius, (b) => {
      if (b.maxY <= out.y + step + SKIN || b.minY >= out.y + height - SKIN) return;
      const d = radius - gap(out.x, out.z, b);
      if (d > depth) [depth, worst] = [d, b];
    });
    if (!worst) return out;
    const b: SolidBox = worst;
    const nx = Math.min(b.maxX, Math.max(b.minX, out.x));
    const nz = Math.min(b.maxZ, Math.max(b.minZ, out.z));
    const d = Math.hypot(out.x - nx, out.z - nz);
    if (d > 1e-9) {
      out.x = nx + ((out.x - nx) / d) * radius;
      out.z = nz + ((out.z - nz) / d) * radius;
      continue;
    }
    // Centro dentro da caixa: sai pela face mais próxima.
    const faces = [out.x - b.minX, b.maxX - out.x, out.z - b.minZ, b.maxZ - out.z];
    const face = faces.indexOf(Math.min(...faces));
    if (face === 0) out.x = b.minX - radius;
    else if (face === 1) out.x = b.maxX + radius;
    else if (face === 2) out.z = b.minZ - radius;
    else out.z = b.maxZ + radius;
  }
  return out;
}

/** Anda de `from` (livre) na direção de `to`; na parede desliza e, sem saída, para. O resultado é sempre alcançável em linha reta livre. */
export function slideMove(from: Point3, to: Point3, solids: Solids, body: Body): Point3 {
  const index = indexOf(solids);
  if (pathClear(from, to, index, body)) return { x: to.x, y: to.y, z: to.z };
  const slid = resolvePlayerCollision(to, index, body.radius, body.step, body.height);
  if (!solidAt(slid, index, body) && pathClear(from, slid, index, body)) return slid;
  let lo = 0;
  let hi = 1;
  const at = (t: number) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t });
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    if (pathClear(from, at(mid), index, body)) lo = mid;
    else hi = mid;
  }
  return at(lo);
}

/** Lado do pé, como fração do degrau: 24 cm. */
const FOOT = 0.4;

/**
 * Piso sob o pé, entre `maxDrop` abaixo e `maxStep` acima de `p`, ou null quando não há nenhum. Com a malha, vale o ponto
 * exato e só depois a volta do pé, para quem está na beirada; sem ela, o topo de caixa mais alto sob o pé.
 */
export function floorUnder(p: Point3, solids: Solids, maxStep = STEP_HEIGHT_M, maxDrop = STEP_HEIGHT_M): number | null {
  const index = indexOf(solids);
  const [lo, hi] = [p.y - maxDrop - SKIN, p.y + maxStep + SKIN];
  const r = FOOT * maxStep;
  if (index.floor) {
    const centre = index.floor.heightAt(p.x, p.z, lo, hi);
    if (centre !== null) return centre;
    let best: number | null = null;
    for (let i = 0; i < 8; i++) {
      const y = index.floor.heightAt(p.x + Math.cos((i * Math.PI) / 4) * r, p.z + Math.sin((i * Math.PI) / 4) * r, lo, hi);
      if (y !== null && (best === null || y > best)) best = y;
    }
    return best;
  }
  let top = -Infinity;
  index.query(p.x - r, p.z - r, p.x + r, p.z + r, (b) => {
    if (b.maxY >= lo && b.maxY <= hi && b.maxY > top && gap(p.x, p.z, b) < r) top = b.maxY;
  });
  return top === -Infinity ? null : top;
}

/** Altura em que o pé pisa. `maxStep` e `maxDrop` vêm na escala da cena; sem piso no alcance, fica em `p.y`. */
export const groundYAt = (p: Point3, solids: Solids, maxStep = STEP_HEIGHT_M, maxDrop = STEP_HEIGHT_M): number => floorUnder(p, solids, maxStep, maxDrop) ?? p.y;

/** Altura do olho neste ponto: a pedida, ou menos onde o teto é baixo (duto da Nuke, vão da escada). */
export function eyeClearance(p: Point3, wanted: number, solids: Solids, metre: number): number {
  const r = 0.22 * metre;
  let top = Infinity;
  indexOf(solids).query(p.x - r, p.z - r, p.x + r, p.z + r, (b) => {
    // A lente é redonda: uma quina no canto do quadrado da consulta não abaixa a cabeça.
    if (b.minY > p.y + STEP_HEIGHT_M * metre && gap(p.x, p.z, b) < r) top = Math.min(top, b.minY);
  });
  return Math.min(wanted, Math.max(STEP_HEIGHT_M * metre, top - p.y - 0.14 * metre));
}

// ─── Arquivo ─────────────────────────────────────────────────────────────────

/** Magia, quantidade, float32 origem[3] e célula[2], e seis uint16 por caixa, em células. */
export const SOLIDS_MAGIC = 0x534f4c31;

export function parseSolidBoxes(buffer: ArrayBuffer): SolidBox[] {
  const [magic, count] = new Uint32Array(buffer, 0, 2);
  if (magic !== SOLIDS_MAGIC) throw new Error('Arquivo de sólidos inválido.');
  const [x, y, z, cell, cellY] = new Float32Array(buffer, 8, 5);
  const q = new Uint16Array(buffer, 28, count * 6);
  return Array.from({ length: count }, (_, i) => {
    const o = i * 6;
    return {
      minX: x + q[o] * cell, minY: y + q[o + 1] * cellY, minZ: z + q[o + 2] * cell,
      maxX: x + q[o + 3] * cell, maxY: y + q[o + 4] * cellY, maxZ: z + q[o + 5] * cell,
    };
  });
}

const loaded = new Map<MapId, readonly SolidBox[]>();

export function registerMapSolids(mapId: MapId, buffer: ArrayBuffer): readonly SolidBox[] {
  const boxes = parseSolidBoxes(buffer);
  loaded.set(mapId, boxes);
  return boxes;
}

/** Todas as AABBs sólidas do mapa: paredes, pilares, caixotes e estruturas da malha. Vazio até o arquivo do mapa ser lido. */
export const getMapSolidBoxes = (mapId: MapId): readonly SolidBox[] => loaded.get(mapId) ?? [];
