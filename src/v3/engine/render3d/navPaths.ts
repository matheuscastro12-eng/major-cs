// Caminhos andáveis (scripts/bake-nav3d.ts) e luz (scripts/bake-maps3d.ts) pré-calculados.
// A simulação move as unidades em linha reta entre landmarks; aqui essa posição vira um ponto do corredor real,
// para a câmera em 1ª pessoa não atravessar parede. Nada disto volta para a simulação.
import type { MapId, MapMeta } from '../../types.ts';
import { sceneSignal } from '../matchLoad.ts';
import { sightLevel } from '../sight.ts';
import { loadGi } from './gi.ts';
import type { Gi } from './gi.ts';
import type { DressData } from './dressing/format.ts';
import { loadDress } from './dressing/scene.ts';
import { registerMapSolids, SolidIndex } from './solids.ts';

/** [x, y do chão, z, folga até a parede]. */
export type NavNode = [number, number, number, number];

export interface MapNavData {
  map: string;
  nodes: Record<string, NavNode>;
  /** Chave "Origem|Destino", na ordem de MAP_LANES. */
  lanes: Record<string, NavNode[]>;
  /** Miolo dos prédios: [x0, z0, x1, z1, y]. */
  roofs: [number, number, number, number, number][];
}

export interface MapLightData {
  size: [number, number, number];
  min: [number, number, number];
  cell: [number, number, number];
  terrainN: number;
  terrain: Float32Array;
  /** Pares [céu visível, sol rebatido], índice x + nx*(y + ny*z). */
  voxels: Uint8Array<ArrayBuffer>;
}

export function parseLightData(buffer: ArrayBuffer): MapLightData {
  const [nx, ny, nz, terrainN] = new Uint32Array(buffer, 0, 4);
  const f = new Float32Array(buffer, 16, 6);
  const terrainBytes = terrainN * terrainN * 4;
  return {
    size: [nx, ny, nz],
    min: [f[0], f[1], f[2]],
    cell: [f[3], f[4], f[5]],
    terrainN,
    terrain: new Float32Array(buffer, 40, terrainN * terrainN),
    voxels: new Uint8Array(buffer, 40 + terrainBytes, nx * ny * nz * 2),
  };
}

/** Planos achados por scripts/refine-maps3d.ts: `table` tem normal e área de cada um, `of` diz o plano de cada triângulo. */
export interface MapShape {
  table: Float32Array;
  of: Uint16Array;
  /** Do triângulo `filled` em diante é remendo de scripts/fill-floors3d.ts: veste o plano dele sem mudar o que ele veste. */
  filled: number;
}
/** Triângulo que não entrou em plano nenhum. */
export const LOOSE = 65535;

export function parseMapShape(buffer: ArrayBuffer): MapShape {
  const [planes, triangles] = new Uint32Array(buffer, 0, 2);
  // A marca do primeiro remendo vem depois da tabela, alinhada em quatro bytes. Mapa sem remendo não tem.
  const mark = Math.ceil((8 + planes * 16 + triangles * 2) / 4) * 4;
  return {
    table: new Float32Array(buffer, 8, planes * 4), of: new Uint16Array(buffer, 8 + planes * 16, triangles),
    filled: mark + 4 <= buffer.byteLength ? new Uint32Array(buffer, mark, 1)[0] : triangles,
  };
}

/** [céu, rebatido] 0..1 no ponto. Sem dados, céu aberto. */
export function sampleLight(light: MapLightData | null, x: number, y: number, z: number): [number, number] {
  if (!light) return [0.8, 0.3];
  const [nx, ny, nz] = light.size;
  const i = Math.floor((x - light.min[0]) / light.cell[0]);
  const j = Math.floor((y - light.min[1]) / light.cell[1]);
  const k = Math.floor((z - light.min[2]) / light.cell[2]);
  if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return [1, 0.3];
  const o = (i + nx * (j + ny * k)) * 2;
  return [light.voxels[o] / 255, light.voxels[o + 1] / 255];
}

export interface MapBake {
  nav: MapNavData | null;
  light: MapLightData | null;
  /** AABBs sólidas do mapa. Sem elas não há colisão, só os corredores. */
  solids?: SolidIndex | null;
  /** Planos da malha: parede com uma normal só e material por fachada. */
  shape?: MapShape | null;
  /** Luz global assada; sem ela vale o volume de `light`. */
  gi?: Gi | null;
  /** Portas, caixas, cabos e o resto do cenário modelado; só com `gi`. */
  dress?: DressData | null;
}

/** Abre o que vai comprimido. O arquivo antigo, cru, que ficou guardado no navegador de alguém também abre. */
export async function unpack(res: Response): Promise<ArrayBuffer> {
  const file = await res.arrayBuffer();
  const [a, b] = new Uint8Array(file, 0, 2);
  return a === 0x1f && b === 0x8b ? new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : file;
}

/** Os arquivos são opcionais: sem eles, a cena usa linha reta, luz uniforme e a malha triângulo a triângulo. */
export async function loadMapBake(mapId: MapId): Promise<MapBake> {
  const base = `${import.meta.env.BASE_URL}maps3d/${mapId}`;
  const get = async <T>(url: string, read: (r: Response) => Promise<T>): Promise<T | null> => {
    try {
      const res = await fetch(url, { signal: sceneSignal() });
      // Servidor de SPA responde index.html com 200 para arquivo que não existe.
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return null;
      return await read(res);
    } catch {
      return null;
    }
  };
  const [nav, light, solids, shape, gi, dress] = await Promise.all([
    get(`${base}_nav.json`, (r) => r.json() as Promise<MapNavData>),
    get(`${base}_light.bin`, async (r) => parseLightData(await r.arrayBuffer())),
    get(`${base}_solids.bin`, async (r) => new SolidIndex(registerMapSolids(mapId, await r.arrayBuffer()))),
    get(`${base}_shape.bin`, async (r) => parseMapShape(await unpack(r))),
    loadGi(mapId),
    loadDress(mapId),
  ]);
  return { nav, light, solids, shape, gi, dress };
}

export interface NavPoint {
  x: number;
  y: number;
  z: number;
  clearance: number;
}

export interface LanePosition {
  from: string;
  to: string;
  t: number;
}

/** Trecho de um corredor, de t0 a t1. */
export interface RouteLeg { from: string; to: string; t0: number; t1: number; length: number }

interface Lane {
  points: NavNode[];
  /** Distância acumulada até cada ponto. */
  at: number[];
  length: number;
}

const measure = (points: NavNode[]): Lane => {
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    at.push(at[i - 1] + Math.max(1e-4, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])));
  }
  return { points, at, length: at[at.length - 1] };
};

/** Onde a linha do radar toca o corredor entre dois lugares: basta para acompanhar a curva. */
const LINE_STEPS = [0.25, 0.5, 0.75, 1];

export class NavPaths {
  private readonly meta: MapMeta;
  private readonly nodes: Record<string, NavNode>;
  private readonly lanes = new Map<string, Lane>();
  private readonly links = new Map<string, string[]>();
  private readonly drawn = new Map<string, readonly (readonly [number, number])[]>();
  /** Dijkstra a partir de cada nó já consultado: distância e nó anterior. */
  private readonly trees = new Map<string, Map<string, { distance: number; previous: string | null }>>();

  constructor(meta: MapMeta, nav: MapNavData | null) {
    this.meta = meta;
    // Sem dados, o chão fica logo abaixo do centro do callout.
    this.nodes = nav?.nodes
      ?? Object.fromEntries(Object.entries(meta.landmarks).map(([name, p]): [string, NavNode] => [name, [p.x, p.y - 2, p.z, 1]]));
    for (const [key, points] of Object.entries(nav?.lanes ?? {})) {
      const [a, b] = key.split('|');
      this.lanes.set(key, measure(points));
      this.lanes.set(`${b}|${a}`, measure([...points].reverse()));
      this.links.set(a, [...(this.links.get(a) ?? []), b]);
      this.links.set(b, [...(this.links.get(b) ?? []), a]);
    }
  }

  node(name: string): NavPoint {
    const p = this.nodes[name];
    if (p) return { x: p[0], y: p[1], z: p[2], clearance: p[3] };
    const l = this.meta.landmarks[name];
    return l ? { x: l.x, y: l.y - 2, z: l.z, clearance: 0.5 } : { x: 0, y: 0, z: 0, clearance: 0 };
  }

  private lane(from: string, to: string): Lane {
    const known = this.lanes.get(`${from}|${to}`);
    if (known) return known;
    // Sem corredor direto, vai pelo grafo. Linha reta só quando o mapa não tem corredor nenhum.
    const path = this.path(from, to);
    const [a, b] = [this.node(from), this.node(to)];
    const lane = measure(path.length > 2
      ? path.slice(1).flatMap((name, i) => this.lane(path[i], name).points.slice(i ? 1 : 0))
      : [[a.x, a.y, a.z, a.clearance], [b.x, b.y, b.z, b.clearance]]);
    this.lanes.set(`${from}|${to}`, lane);
    return lane;
  }

  /** Pela tabela do mapa, sem raio: dois pontos dos corredores se veem? Sem tabela, talvez. */
  likelySight(a: LanePosition, b: LanePosition): boolean {
    const spot = ({ from, to, t }: LanePosition) => ({ originLandmark: from, targetLandmark: to, progress: t });
    return !this.meta.sight || sightLevel(this.meta, spot(a), spot(b)) === 2;
  }

  neighbours(node: string): readonly string[] {
    return this.links.get(node) ?? [];
  }

  private tree(source: string) {
    const known = this.trees.get(source);
    if (known) return known;
    const tree = new Map<string, { distance: number; previous: string | null }>([[source, { distance: 0, previous: null }]]);
    const open = new Set([source]);
    while (open.size) {
      let node = '';
      let best = Infinity;
      for (const name of open) if (tree.get(name)!.distance < best) [node, best] = [name, tree.get(name)!.distance];
      open.delete(node);
      for (const next of this.neighbours(node)) {
        const distance = best + this.lane(node, next).length;
        if (distance >= (tree.get(next)?.distance ?? Infinity)) continue;
        tree.set(next, { distance, previous: node });
        open.add(next);
      }
    }
    this.trees.set(source, tree);
    return tree;
  }

  /** Metragem do menor caminho entre dois nós. Infinity se não houver. */
  graphDistance(from: string, to: string): number {
    return from === to ? 0 : this.tree(from).get(to)?.distance ?? Infinity;
  }

  /** Nós do menor caminho, com as duas pontas. Vazio se não houver. */
  path(from: string, to: string): string[] {
    if (from === to) return [from];
    const tree = this.tree(from);
    if (!tree.has(to)) return [];
    const out = [to];
    for (let node = tree.get(to)!.previous; node !== null; node = tree.get(node)!.previous) out.unshift(node);
    return out;
  }

  /** O caminho entre dois lugares por dentro dos corredores, em 0..1 da imagem do radar. Sem o ponto de partida. */
  line(from: string, to: string): readonly (readonly [number, number])[] {
    const key = `${from}>${to}`;
    let line = this.drawn.get(key);
    if (!line) {
      const stops = this.path(from, to);
      line = stops.slice(1).flatMap((next, i) => LINE_STEPS.map((t) => {
        const p = this.at(stops[i], next, t);
        return [0.5 + p.x / 100, 0.5 + p.z / 100] as const;
      }));
      this.drawn.set(key, line);
    }
    return line;
  }

  /** Trechos a percorrer entre duas posições quaisquer, sempre por corredores. */
  route(a: LanePosition, b: LanePosition): RouteLeg[] {
    const leg = (from: string, to: string, t0: number, t1: number): RouteLeg =>
      ({ from, to, t0, t1, length: from === to ? 0 : Math.abs(t1 - t0) * this.laneLength(from, to) });
    if (a.from !== a.to && a.from === b.from && a.to === b.to) return [leg(a.from, a.to, a.t, b.t)];
    if (a.from !== a.to && a.from === b.to && a.to === b.from) return [leg(a.from, a.to, a.t, 1 - b.t)];
    let best: RouteLeg[] | null = null;
    let shortest = Infinity;
    for (const [exit, t] of a.from === a.to ? [[a.to, 1]] as const : [[a.to, 1], [a.from, 0]] as const) {
      for (const [entry, u] of b.from === b.to ? [[b.to, 1]] as const : [[b.from, 0], [b.to, 1]] as const) {
        const [first, last] = [leg(a.from, a.to, a.t, t), leg(b.from, b.to, u, b.t)];
        const total = first.length + last.length + this.graphDistance(exit, entry);
        if (total >= shortest) continue;
        shortest = total;
        const path = this.path(exit, entry);
        best = [first, ...path.slice(1).map((name, i) => leg(path[i], name, 0, 1)), last];
      }
    }
    return best ?? [leg(b.from, b.to, b.t, b.t)];
  }

  laneLength(from: string, to: string): number {
    return this.lane(from, to).length;
  }

  /** Ponto a `t` (0..1) do corredor, mais `ahead` unidades de cena adiante. */
  at(from: string, to: string, t: number, ahead = 0): NavPoint {
    if (from === to) return this.node(to);
    const { points, at, length } = this.lane(from, to);
    const d = Math.min(length, Math.max(0, t * length + ahead));
    let i = 1;
    while (i < at.length - 1 && at[i] < d) i++;
    const a = points[i - 1];
    const b = points[i];
    const k = Math.min(1, Math.max(0, (d - at[i - 1]) / (at[i] - at[i - 1])));
    return {
      x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, z: a[2] + (b[2] - a[2]) * k, clearance: a[3] + (b[3] - a[3]) * k,
    };
  }

  /** Corredor em que está uma posição gravada pela simulação (quadros de replay só guardam x, y, z). */
  locate(x: number, y: number, z: number, hint?: LanePosition | null): LanePosition {
    const { landmarks } = this.meta;
    let best: LanePosition = { from: '', to: '', t: 0 };
    let bestDistance = Infinity;
    const test = (from: string, to: string, bias: number) => {
      const a = landmarks[from];
      const b = landmarks[to];
      if (!a || !b) return;
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
      const len2 = dx * dx + dy * dy + dz * dz || 1;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / len2));
      const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y, a.z + dz * t - z) - bias;
      if (d < bestDistance) {
        bestDistance = d;
        best = { from, to, t };
      }
    };
    // Os corredores se cruzam no plano (rato embaixo do meio): quem estava num deles só passa para um vizinho,
    // a não ser que outro esteja claramente mais perto.
    if (hint) {
      test(hint.from, hint.to, 2);
      for (const node of new Set([hint.from, hint.to])) for (const next of this.neighbours(node)) test(node, next, 1.6);
    }
    for (const [from, tos] of this.links) for (const to of tos) if (from < to) test(from, to, 0);
    if (bestDistance === Infinity) {
      // Sem corredores: usa o landmark mais próximo.
      for (const name of Object.keys(landmarks)) test(name, name, 0);
    }
    return best;
  }

  /** Para onde olha quem segura posição: o corredor que abre na direção do alvo. Olhar pelo corredor nunca é olhar para a parede. */
  watchPoint(node: string, tx: number, tz: number): NavPoint {
    const here = this.node(node);
    const [dx, dz] = [tx - here.x, tz - here.z];
    const far = Math.hypot(dx, dz) || 1;
    let best: NavPoint | null = null;
    let bestScore = -Infinity;
    for (const to of this.links.get(node) ?? []) {
      const p = this.at(node, to, 0, 6);
      const d = Math.hypot(p.x - here.x, p.z - here.z);
      if (d < 0.8) continue;
      const score = ((p.x - here.x) * dx + (p.z - here.z) * dz) / (d * far) + Math.min(d, 6) * 0.05;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best ?? { x: tx, y: here.y, z: tz, clearance: 0 };
  }
}
