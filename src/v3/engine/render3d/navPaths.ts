// Caminhos andáveis e luz pré-calculados por scripts/bake-maps3d.ts.
// A simulação move as unidades em linha reta entre landmarks; aqui essa posição vira um ponto do corredor real,
// para a câmera em 1ª pessoa não atravessar parede. Nada disto volta para a simulação.
import type { MapId, MapMeta } from '../../types.ts';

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
}

/** Os dois arquivos são opcionais: sem eles, a cena usa linha reta e luz uniforme. */
export async function loadMapBake(mapId: MapId): Promise<MapBake> {
  const base = `${import.meta.env.BASE_URL}maps3d/${mapId}`;
  const get = async <T>(url: string, read: (r: Response) => Promise<T>): Promise<T | null> => {
    try {
      const res = await fetch(url);
      // Servidor de SPA responde index.html com 200 para arquivo que não existe.
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return null;
      return await read(res);
    } catch {
      return null;
    }
  };
  const [nav, light] = await Promise.all([
    get(`${base}_nav.json`, (r) => r.json() as Promise<MapNavData>),
    get(`${base}_light.bin`, async (r) => parseLightData(await r.arrayBuffer())),
  ]);
  return { nav, light };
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

export class NavPaths {
  private readonly meta: MapMeta;
  private readonly nodes: Record<string, NavNode>;
  private readonly lanes = new Map<string, Lane>();
  private readonly links = new Map<string, string[]>();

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
    const [a, b] = [this.node(from), this.node(to)];
    const lane = measure([[a.x, a.y, a.z, a.clearance], [b.x, b.y, b.z, b.clearance]]);
    this.lanes.set(`${from}|${to}`, lane);
    return lane;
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
    if (hint) test(hint.from, hint.to, 0.05);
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
