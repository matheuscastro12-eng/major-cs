/**
 * Geometria tática dos 7 mapas, no sistema 0..100 do radar (y cresce para baixo).
 * Spawns e bombas seguem o posicionamento dos overviews oficiais; os demais pontos são
 * uma simplificação feita à mão. Cada mapa é um grafo: nodes são áreas, links são corredores.
 */
import type { MapGeometry, MapId, MapLink, MapNode, SiteId } from './types';

type NodeTuple = [id: string, label: string, x: number, y: number, kind: MapNode['kind'], radius?: number, level?: MapNode['level']];

interface MapDraft {
  id: MapId;
  label: string;
  nodes: NodeTuple[];
  /** "de>para" ou "de>para:largura" (padrão 6). */
  links: string[];
  tRoutes: Record<SiteId, string[]>;
  ctHolds: Record<SiteId | 'mid', string[]>;
  mid: string;
  ctBias: number;
}

const DEFAULT_RADIUS: Record<MapNode['kind'], number> = {
  spawn_ct: 6, spawn_t: 6, site: 8, mid: 5, connector: 3.5, lane: 4.5,
};

function build(draft: MapDraft): MapGeometry {
  const nodes: Record<string, MapNode> = {};
  for (const [id, label, x, y, kind, radius, level] of draft.nodes) {
    nodes[id] = { id, label, x, y, kind, radius: radius ?? DEFAULT_RADIUS[kind], level: level ?? 'upper' };
  }
  const links: MapLink[] = draft.links.map((text) => {
    const [path, width] = text.split(':');
    const [from, to] = path.split('>');
    return { from, to, width: width ? Number(width) : 6 };
  });
  const split = (routes: string[]): string[][] => routes.map((route) => route.split('>'));
  return {
    id: draft.id, label: draft.label, nodes, links,
    spawns: { CT: 'ct', T: 't' }, sites: { A: 'a', B: 'b' }, mid: draft.mid,
    tRoutes: { A: split(draft.tRoutes.A), B: split(draft.tRoutes.B) },
    ctHolds: draft.ctHolds, ctBias: draft.ctBias,
  };
}

export const MAP_GEOMETRY: Record<MapId, MapGeometry> = {
  mirage: build({
    id: 'mirage', label: 'Mirage', mid: 'mid', ctBias: 1,
    nodes: [
      ['t', 'Base T', 87, 36, 'spawn_t'], ['ct', 'Base CT', 28, 70, 'spawn_ct'],
      ['a', 'Bomb A', 54, 76, 'site'], ['b', 'Bomb B', 23, 28, 'site'],
      ['ramp', 'Rampa', 74, 61, 'lane'], ['palace', 'Palácio', 74, 83, 'lane'],
      ['topmid', 'Topo do meio', 66, 46, 'mid'], ['mid', 'Meio', 50, 47, 'mid'],
      ['connector', 'Conector', 46, 60, 'connector'], ['jungle', 'Jungle', 40, 68, 'connector'],
      ['window', 'Janela', 34, 51, 'connector'], ['cat', 'Passarela', 37, 39, 'connector'],
      ['house', 'Casinha', 71, 18, 'lane'], ['apps', 'Apartamentos', 43, 14, 'lane'],
      ['market', 'Mercado', 20, 48, 'connector'], ['ticket', 'Ticket', 39, 84, 'lane'],
    ],
    links: [
      't>ramp', 't>topmid:8', 't>house', 'ramp>a:8', 'ramp>palace:4', 'palace>a', 'topmid>mid:9', 'mid>connector:4',
      'connector>a:4', 'connector>jungle:4', 'jungle>a', 'jungle>ct', 'mid>window:4', 'window>market:4', 'window>ct:5',
      'mid>cat:4', 'cat>b:5', 'house>apps', 'apps>b', 'b>market:5', 'market>ct', 'ct>ticket:8', 'ticket>a:7',
    ],
    tRoutes: { A: ['t>ramp>a', 't>ramp>palace>a', 't>topmid>mid>connector>a'], B: ['t>house>apps>b', 't>topmid>mid>cat>b'] },
    ctHolds: { A: ['a', 'ticket', 'jungle'], B: ['b', 'market', 'cat'], mid: ['window', 'connector'] },
  }),
  inferno: build({
    id: 'inferno', label: 'Inferno', mid: 'mid', ctBias: 1,
    nodes: [
      ['t', 'Base T', 10, 67, 'spawn_t'], ['ct', 'Base CT', 90, 35, 'spawn_ct'],
      ['a', 'Bomb A', 81, 69, 'site'], ['b', 'Bomb B', 49, 21, 'site'],
      ['tramp', 'Rampa T', 25, 60, 'lane'], ['second', 'Segundo meio', 38, 74, 'connector'],
      ['mid', 'Meio', 46, 61, 'mid'], ['topmid', 'Topo do meio', 63, 60, 'mid'],
      ['apps', 'Apartamentos', 55, 82, 'lane'], ['balcony', 'Sacada', 70, 81, 'connector'], ['pit', 'Pit', 86, 84, 'connector'],
      ['arch', 'Arco', 73, 48, 'lane'], ['library', 'Biblioteca', 83, 53, 'connector'],
      ['banana', 'Banana', 40, 46, 'lane'], ['car', 'Carro', 43, 33, 'lane'],
      ['constr', 'Construção', 61, 15, 'connector'], ['bct', 'CT da B', 67, 28, 'lane'],
    ],
    links: [
      't>tramp:8', 'tramp>mid:7', 'tramp>second:5', 'tramp>banana', 'second>apps:5', 'second>mid:4', 'apps>balcony:5', 'balcony>a:5',
      'balcony>pit:4', 'pit>a', 'mid>topmid:8', 'topmid>a:7', 'topmid>arch', 'arch>library:5', 'library>a', 'library>ct',
      'arch>ct:7', 'arch>bct', 'banana>car:7', 'car>b:7', 'b>constr:5', 'constr>bct:5', 'b>bct', 'bct>ct:7',
    ],
    tRoutes: {
      A: ['t>tramp>mid>topmid>a', 't>tramp>second>apps>balcony>a', 't>tramp>second>apps>balcony>pit>a'],
      B: ['t>tramp>banana>car>b'],
    },
    ctHolds: { A: ['a', 'pit', 'library'], B: ['b', 'constr', 'car'], mid: ['arch', 'topmid'] },
  }),
  dust2: build({
    id: 'dust2', label: 'Dust2', mid: 'mid', ctBias: -1.5,
    nodes: [
      ['t', 'Base T', 39, 91, 'spawn_t'], ['ct', 'Base CT', 62, 21, 'spawn_ct'],
      ['a', 'Bomb A', 80, 16, 'site'], ['b', 'Bomb B', 21, 12, 'site'],
      ['outlong', 'Fora do fundo', 58, 81, 'lane'], ['doors', 'Portas do fundo', 69, 70, 'connector'],
      ['long', 'Fundo', 87, 57, 'lane'], ['pit', 'Buraco', 90, 73, 'connector'], ['cross', 'Rampa A', 88, 32, 'lane'],
      ['topmid', 'Topo do meio', 48, 67, 'mid'], ['mid', 'Meio', 47, 48, 'mid'],
      ['cat', 'Passarela', 60, 43, 'connector'], ['short', 'Varanda', 70, 28, 'connector'],
      ['middoors', 'Portas do meio', 46, 28, 'connector'], ['bdoors', 'Portas da B', 34, 18, 'connector'],
      ['lower', 'Túnel baixo', 31, 51, 'connector'], ['upper', 'Túnel alto', 14, 60, 'lane'], ['tunnel', 'Saída do túnel', 14, 34, 'lane'],
    ],
    links: [
      't>outlong:8', 't>topmid:7', 't>upper', 'outlong>doors:5', 'outlong>topmid', 'doors>long:5', 'long>pit:5', 'long>cross:8', 'cross>a:7',
      'topmid>mid:8', 'mid>cat:5', 'cat>short:5', 'short>a:5', 'mid>middoors:6', 'middoors>ct', 'middoors>bdoors:5', 'ct>short',
      'ct>a:7', 'ct>bdoors:5', 'bdoors>b:5', 'mid>lower:4', 'lower>upper:4', 'upper>tunnel:5', 'tunnel>b:6',
    ],
    tRoutes: { A: ['t>outlong>doors>long>cross>a', 't>topmid>mid>cat>short>a'], B: ['t>upper>tunnel>b', 't>topmid>mid>middoors>bdoors>b'] },
    ctHolds: { A: ['a', 'cross', 'short'], B: ['b', 'bdoors', 'tunnel'], mid: ['middoors', 'cat'] },
  }),
  nuke: build({
    id: 'nuke', label: 'Nuke', mid: 'outside', ctBias: 3.5,
    nodes: [
      ['t', 'Base T', 17, 54, 'spawn_t'], ['ct', 'Base CT', 84, 46, 'spawn_ct'],
      ['a', 'Bomb A', 58, 46, 'site'], ['b', 'Bomb B', 58, 64, 'site', 7, 'lower'],
      ['roof', 'Telhado', 31, 51, 'lane'], ['lobby', 'Lobby', 42, 47, 'lane'],
      ['hut', 'Cabana', 50, 39, 'connector'], ['squeaky', 'Porta rangente', 49, 54, 'connector'],
      ['radio', 'Rádio', 44, 31, 'connector'], ['ramp', 'Rampa', 60, 26, 'lane'], ['control', 'Sala de controle', 74, 58, 'connector', 3.5, 'lower'],
      ['heaven', 'Céu', 69, 42, 'connector'], ['main', 'Main', 67, 55, 'connector'],
      ['silo', 'Silo', 33, 72, 'lane'], ['outside', 'Pátio', 53, 78, 'mid', 7], ['garage', 'Garagem', 75, 72, 'lane'],
      ['secret', 'Secreta', 47, 90, 'connector', 3.5, 'lower'], ['decon', 'Descontaminação', 61, 85, 'connector', 3.5, 'lower'],
      ['vents', 'Dutos', 55, 55, 'connector', 2.5],
    ],
    links: [
      't>roof:7', 'roof>lobby', 't>silo:7', 'lobby>hut:4', 'lobby>squeaky:4', 'hut>a:4', 'squeaky>a:4', 'lobby>radio:4', 'radio>ramp:5',
      'ramp>control:5', 'control>b:5', 'ramp>ct:5', 'heaven>a:5', 'heaven>ct', 'main>a:5', 'main>garage:5', 'silo>outside:9',
      'outside>garage:9', 'garage>ct:7', 'outside>secret:4', 'secret>decon:4', 'decon>b:4', 'a>vents:3', 'vents>b:3',
    ],
    tRoutes: {
      A: ['t>roof>lobby>hut>a', 't>roof>lobby>squeaky>a', 't>silo>outside>garage>main>a'],
      B: ['t>roof>lobby>radio>ramp>control>b', 't>silo>outside>secret>decon>b'],
    },
    ctHolds: { A: ['a', 'heaven', 'main'], B: ['b', 'ramp', 'control'], mid: ['garage', 'outside'] },
  }),
  ancient: build({
    id: 'ancient', label: 'Ancient', mid: 'mid', ctBias: 1,
    nodes: [
      ['t', 'Base T', 48, 88, 'spawn_t'], ['ct', 'Base CT', 51, 16, 'spawn_ct'],
      ['a', 'Bomb A', 31, 25, 'site'], ['b', 'Bomb B', 80, 40, 'site'],
      ['tmid', 'Fundo do meio', 48, 70, 'mid'], ['mid', 'Meio', 47, 51, 'mid'], ['ctmid', 'Meio CT', 51, 33, 'connector'],
      ['donut', 'Donut', 35, 44, 'connector'], ['aouter', 'Entrada A', 25, 70, 'lane'], ['amain', 'A main', 16, 47, 'lane'],
      ['temple', 'Templo', 40, 12, 'connector'], ['ruins', 'Ruínas', 64, 76, 'lane'],
      ['bramp', 'Rampa B', 82, 70, 'lane'], ['bmain', 'B main', 86, 55, 'lane'], ['cave', 'Caverna', 64, 54, 'connector'],
      ['blane', 'CT da B', 69, 24, 'lane'],
    ],
    links: [
      't>tmid:7', 't>aouter', 't>ruins', 'tmid>mid:7', 'mid>ctmid:6', 'ctmid>ct', 'mid>donut:4', 'donut>a:5', 'aouter>amain', 'amain>a:7',
      'a>temple:5', 'temple>ct:5', 'ct>a:7', 'ruins>bramp', 'bramp>bmain', 'bmain>b:7', 'ruins>cave:4', 'mid>cave:4', 'cave>b:5',
      'ct>blane:7', 'blane>b:7',
    ],
    tRoutes: { A: ['t>aouter>amain>a', 't>tmid>mid>donut>a'], B: ['t>ruins>bramp>bmain>b', 't>ruins>cave>b', 't>tmid>mid>cave>b'] },
    ctHolds: { A: ['a', 'temple', 'donut'], B: ['b', 'blane', 'cave'], mid: ['ctmid', 'mid'] },
  }),
  anubis: build({
    id: 'anubis', label: 'Anubis', mid: 'mid', ctBias: -3,
    nodes: [
      ['t', 'Base T', 58, 92, 'spawn_t'], ['ct', 'Base CT', 60, 20, 'spawn_ct'],
      ['a', 'Bomb A', 75, 38, 'site'], ['b', 'Bomb B', 31, 38, 'site'],
      ['alley', 'Beco', 38, 78, 'lane'], ['bmain', 'B main', 20, 60, 'lane'], ['palace', 'Palácio', 33, 56, 'connector'],
      ['bridge', 'Ponte', 55, 70, 'mid'], ['mid', 'Meio', 53, 54, 'mid'], ['canal', 'Canal', 67, 62, 'connector'],
      ['conn', 'Conector', 43, 43, 'connector'], ['ctmid', 'Meio CT', 56, 37, 'connector'],
      ['aouter', 'Entrada A', 78, 78, 'lane'], ['amain', 'A main', 86, 58, 'lane'],
      ['heaven', 'Céu', 76, 23, 'connector'], ['ctb', 'CT da B', 42, 23, 'lane'],
    ],
    links: [
      't>alley:7', 't>bridge:7', 't>aouter:7', 'alley>bmain', 'alley>palace:4', 'bmain>b:7', 'palace>b:4', 'bridge>mid:7', 'bridge>canal:5',
      'canal>a:5', 'mid>conn:4', 'conn>b:5', 'mid>ctmid:5', 'ctmid>ct', 'ctmid>a:4', 'aouter>amain', 'amain>a:7', 'a>heaven:5',
      'heaven>ct:6', 'ct>ctb:7', 'ctb>b:6',
    ],
    tRoutes: { A: ['t>aouter>amain>a', 't>bridge>canal>a'], B: ['t>alley>bmain>b', 't>alley>palace>b', 't>bridge>mid>conn>b'] },
    ctHolds: { A: ['a', 'heaven', 'canal'], B: ['b', 'ctb', 'conn'], mid: ['ctmid', 'mid'] },
  }),
  train: build({
    id: 'train', label: 'Train', mid: 'popdog', ctBias: 3,
    nodes: [
      ['t', 'Base T', 12, 30, 'spawn_t'], ['ct', 'Base CT', 88, 72, 'spawn_ct'],
      ['a', 'Bomb A', 61, 46, 'site'], ['b', 'Bomb B', 50, 76, 'site'],
      ['tmain', 'T main', 36, 36, 'lane'], ['yard', 'Fora da ivy', 38, 16, 'lane'], ['ivy', 'Ivy', 66, 18, 'lane'],
      ['popdog', 'Popdog', 41, 53, 'mid', 4], ['tcon', 'Conector T', 23, 48, 'connector'],
      ['upper', 'Rampa alta B', 29, 65, 'lane'], ['lower', 'Rampa baixa B', 26, 82, 'lane'],
      ['ebox', 'Caixa elétrica', 79, 34, 'connector'], ['hell', 'Inferninho', 79, 53, 'connector'],
      ['zcon', 'Conector Z', 67, 63, 'connector'], ['bhall', 'Corredor B', 71, 82, 'lane'],
    ],
    links: [
      't>tmain:7', 't>yard', 't>tcon', 'yard>ivy', 'ivy>ebox:5', 'ivy>a', 'ebox>a:6', 'ebox>hell:5', 'tmain>a:7', 'tmain>popdog:4',
      'popdog>a:4', 'tcon>popdog:4', 'tcon>upper', 'upper>b:6', 'upper>lower:4', 'lower>b:7', 'hell>a:6', 'hell>ct:7', 'a>zcon:4',
      'zcon>b:4', 'zcon>ct:5', 'bhall>b:7', 'bhall>ct:7',
    ],
    tRoutes: { A: ['t>tmain>a', 't>yard>ivy>a', 't>tcon>popdog>a'], B: ['t>tcon>upper>b', 't>tcon>upper>lower>b'] },
    ctHolds: { A: ['a', 'hell', 'ebox'], B: ['b', 'bhall', 'zcon'], mid: ['zcon', 'popdog'] },
  }),
};

export const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Menor caminho andando pelos corredores (Dijkstra simples: os grafos têm ~18 nodes). */
export function shortestPath(geometry: MapGeometry, from: string, to: string): string[] {
  const cost: Record<string, number> = { [from]: 0 };
  const previous: Record<string, string> = {};
  const open = new Set(Object.keys(geometry.nodes));
  while (open.size > 0) {
    let current: string | null = null;
    for (const id of open) if (cost[id] !== undefined && (current === null || cost[id] < cost[current])) current = id;
    if (current === null || current === to) break;
    open.delete(current);
    for (const link of geometry.links) {
      const next = link.from === current ? link.to : link.to === current ? link.from : null;
      if (next === null || !open.has(next)) continue;
      const candidate = cost[current] + distance(geometry.nodes[current], geometry.nodes[next]);
      if (cost[next] === undefined || candidate < cost[next]) {
        cost[next] = candidate;
        previous[next] = current;
      }
    }
  }
  const path = [to];
  while (path[0] !== from) {
    const step = previous[path[0]];
    if (step === undefined) return [from, to];
    path.unshift(step);
  }
  return path;
}

/** Ponto a uma fração (0 a 1) do comprimento de um caminho. */
export function pointAlong(points: readonly { x: number; y: number }[], fraction: number): { x: number; y: number } {
  const lengths = points.slice(1).map((point, i) => distance(points[i], point));
  let left = lengths.reduce((sum, l) => sum + l, 0) * Math.max(0, Math.min(1, fraction));
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] && lengths[i] > 0) {
      const t = left / lengths[i];
      return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
    }
    left -= lengths[i];
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}
