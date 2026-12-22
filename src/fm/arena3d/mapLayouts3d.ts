/**
 * Arquitetura 3D dos 7 mapas e linha do tempo dos replays. Só dado e matemática pura, sem `three`.
 *
 * O piso, as paredes e o caminho dos operadores saem do MESMO grafo de `mapGeometry.ts`. Por isso
 * um `RadarFrame` do motor cai sempre dentro de um corredor desenhado, sem conversão especial.
 * Eixos: radar x → mundo x, radar y (para baixo) → mundo z. Nada é espelhado.
 */
import { MAP_LABELS } from '../../types';
import { MAP_GEOMETRY, distance, pointAlong, shortestPath } from '../mapGeometry';
import { roundsToWin } from '../matchEngine';
import { createRng, hashSeed } from '../rng';
import type {
  KillEvent, MapGeometry, MapId, RadarBombState, RadarFrame, RadarPlayerState, RadarUtility, RoundLog, RoundPhase, Side, SiteId,
  TeamSlot, WeaponId,
} from '../types';

// ───────────────────────── Coordenadas ─────────────────────────

export interface Point2 { x: number; y: number }
export interface WorldPoint { x: number; z: number }

/** O mapa ocupa 100 x 100 unidades de mundo, centrado na origem. */
export const WORLD_SIZE = 100;
export const normToWorld = (x: number, y: number): WorldPoint => ({ x: x - WORLD_SIZE / 2, z: y - WORLD_SIZE / 2 });
export const worldToNorm = (x: number, z: number): Point2 => ({ x: x + WORLD_SIZE / 2, y: z + WORLD_SIZE / 2 });
/** Mira do radar (graus, 0 = direita, horário) → rotação Y de um modelo que olha para +Z. */
export const angleToYaw = (degrees: number): number => Math.PI / 2 - (degrees * Math.PI) / 180;

// ───────────────────────── Tipos do layout ─────────────────────────

export type ArenaTheme = 'default' | 'rio_gold' | 'katowice_ice' | 'major_obsidian';

export type PropKind =
  | 'crate' | 'container' | 'barrel' | 'wagon' | 'rail' | 'silo' | 'arch' | 'doors' | 'palm' | 'tree' | 'column' | 'obelisk'
  | 'fountain' | 'water' | 'awning' | 'rug' | 'platform' | 'tower' | 'dome' | 'pyramid' | 'statue' | 'pipe' | 'gantry' | 'vehicle'
  | 'cart' | 'lamp' | 'planter' | 'stairs' | 'hall';

export interface Prop3D {
  kind: PropKind;
  /** Centro em coordenadas do radar. */
  x: number;
  y: number;
  /** Largura (x), profundidade (y) e altura antes da rotação. */
  w: number;
  d: number;
  h: number;
  /** Graus, sentido horário no radar. */
  rot: number;
  color: string | null;
  /** Ocupa o chão: operadores contornam. */
  solid: boolean;
}

export interface MapPalette {
  floor: string;
  floorAlt: string;
  wall: string;
  cap: string;
  buildings: string[];
  roofs: string[];
  trim: string;
  crate: string;
  accent: string;
}

export type FloorPattern = 'slabs' | 'sand' | 'cobble' | 'concrete' | 'moss' | 'ballast';
export type BuildingStyle = 'moorish' | 'desert' | 'gable' | 'industrial' | 'temple' | 'egyptian' | 'depot';

export interface Building3D { x: number; y: number; w: number; d: number; h: number; tint: number }
export interface Callout3D { nodeId: string; label: string; x: number; y: number; elevation: number }
export interface SiteZone3D { site: SiteId; x: number; y: number; radius: number; elevation: number }

export interface MapLayout3D {
  id: MapId;
  label: string;
  tagline: string;
  palette: MapPalette;
  pattern: FloorPattern;
  building: BuildingStyle;
  wallHeight: number;
  buildingHeight: [number, number];
  sun: { color: string; intensity: number; azimuth: number; altitude: number };
  sky: { top: string; horizon: string };
  /** Altura do piso em cada node: links entre alturas diferentes viram rampas. */
  elevations: Record<string, number>;
  props: Prop3D[];
  buildings: Building3D[];
  sites: Record<SiteId, SiteZone3D>;
  callouts: Callout3D[];
}

type PropTuple = [kind: PropKind, x: number, y: number, w: number, d: number, h: number, rot?: number, color?: string];

interface LayoutDraft extends Omit<MapLayout3D, 'id' | 'label' | 'props' | 'buildings' | 'sites' | 'callouts'> {
  props: PropTuple[];
  callouts: string[];
}

const SOLID: ReadonlySet<PropKind> = new Set<PropKind>([
  'crate', 'container', 'barrel', 'wagon', 'silo', 'column', 'obelisk', 'fountain', 'pyramid', 'statue', 'vehicle', 'cart', 'tree',
]);

// ───────────────────────── Os 7 mapas ─────────────────────────

const DRAFTS: Record<MapId, LayoutDraft> = {
  mirage: {
    tagline: 'Medina marroquina', pattern: 'slabs', building: 'moorish', wallHeight: 2.7, buildingHeight: [1.4, 3.4],
    palette: {
      floor: '#cdb48c', floorAlt: '#b99b70', wall: '#dcc39a', cap: '#c8a878', buildings: ['#e6d2ad', '#d9b98a', '#c98f62', '#ead9bb'],
      roofs: ['#b8653f', '#a9552f', '#d8bd91'], trim: '#8f4a2b', crate: '#a9793f', accent: '#2f8f9d',
    },
    sun: { color: '#ffe3b3', intensity: 2.7, azimuth: 215, altitude: 48 }, sky: { top: '#16202b', horizon: '#4a3b2c' },
    elevations: { t: 1, ramp: 0.6, palace: 2.4, topmid: 0.8, connector: 0.9, jungle: 0.9, window: 1.8, cat: 1.3, house: 0.8, apps: 2.2, market: 0.6 },
    props: [
      ['crate', 59.6, 81.6, 2.6, 2.6, 2.4], ['crate', 49.2, 81.8, 2.4, 2.4, 1.7], ['crate', 60, 70.6, 2.2, 2.2, 1.5], ['crate', 57.6, 70.2, 1.6, 1.6, 1.2],
      ['vehicle', 17.4, 23, 5, 2.4, 2, 90, '#d9d4c7'], ['crate', 28.8, 22.2, 2.4, 2.4, 1.8], ['crate', 28.4, 33.6, 2, 2, 1.4], ['crate', 54.4, 43.8, 1.8, 1.8, 1.4],
      ['rug', 23, 28, 5, 3.4, 0.05, 20, '#a23b32'], ['rug', 74, 84.6, 4.4, 2.6, 0.05, 0, '#2f6f8f'], ['rug', 43, 14, 5, 2.6, 0.05, 8, '#8b3a3f'],
      ['column', 70.6, 80, 0.9, 0.9, 3.2], ['column', 77.4, 80, 0.9, 0.9, 3.2], ['column', 70.6, 86.2, 0.9, 0.9, 3.2], ['column', 77.4, 86.2, 0.9, 0.9, 3.2],
      ['arch', 65, 79.4, 8.4, 1.2, 3.6, 109], ['arch', 41, 57, 6.2, 1.1, 3.4, 60], ['arch', 57, 20.5, 8, 1.1, 3.4, 90],
      ['awning', 20, 48, 6.6, 4.6, 2.9, 0, '#2f8f9d'], ['awning', 22, 57, 6, 3.6, 2.9, 0, '#c4553a'], ['awning', 83, 28, 5, 4, 2.9, 40, '#c9a04a'],
      ['dome', 58, 60, 7, 7, 4.4, 0, '#2f8f9d'], ['tower', 36, 25, 4.2, 4.2, 10, 0, '#e6d2ad'], ['dome', 86, 71, 6, 6, 3.6, 0, '#c98f62'],
      ['palm', 91.6, 40.6, 1, 1, 5], ['palm', 83.4, 40.8, 1, 1, 4.4], ['palm', 23.8, 74.6, 1, 1, 4.8], ['planter', 33, 75.6, 3, 1.1, 0.8], ['barrel', 45, 87.4, 1.1, 1.1, 1.4],
      ['stairs', 66, 66.2, 4, 3, 0.6, 150],
    ],
    callouts: ['ramp', 'palace', 'topmid', 'mid', 'connector', 'jungle', 'window', 'cat', 'apps', 'market', 'ticket', 'ct', 't'],
  },
  dust2: {
    tagline: 'Fortaleza no deserto', pattern: 'sand', building: 'desert', wallHeight: 3, buildingHeight: [1.2, 3.2],
    palette: {
      floor: '#d3b27a', floorAlt: '#bd955b', wall: '#d9b67c', cap: '#c79e63', buildings: ['#dcb87f', '#cda168', '#e5c691', '#b98b55'],
      roofs: ['#b98b55', '#cda168', '#a87a48'], trim: '#7a5230', crate: '#9c6b34', accent: '#2f6fb0',
    },
    sun: { color: '#ffd896', intensity: 3, azimuth: 235, altitude: 44 }, sky: { top: '#1a222c', horizon: '#5a4329' },
    elevations: {
      t: 1.2, outlong: 1, doors: 0.6, pit: -1.7, cross: 0.9, a: 1.9, topmid: 1, cat: 1.5, short: 2, bdoors: 0.4, b: 0.6, lower: -0.4, upper: 1, tunnel: 0.7,
    },
    props: [
      ['doors', 69.6, 69.4, 7.4, 0.7, 3.6, 125, '#4d6f7d'], ['doors', 63.5, 75.6, 7.4, 0.7, 3.6, 130, '#4d6f7d'], ['doors', 46.4, 33, 9, 0.7, 3.8, 0, '#7b4f2a'],
      ['doors', 28.4, 15.2, 7, 0.7, 3.4, 65, '#7b4f2a'],
      ['container', 82.4, 50.4, 2.6, 4.6, 2.5, 8, '#2f6fb0'], ['container', 91.6, 60.6, 2.4, 3.8, 2.3, 0, '#2f6fb0'], ['container', 53.4, 76.4, 3.8, 2.2, 2.3, 20, '#2f6fb0'],
      ['crate', 84.6, 11.4, 2.8, 2.8, 2.6], ['crate', 81.8, 10.6, 2, 2, 1.5], ['crate', 75, 11, 2.2, 2.2, 1.6], ['crate', 85.6, 21.4, 2, 2, 1.4],
      ['crate', 15.4, 7, 3, 3, 2.7], ['crate', 18.6, 6.4, 2.2, 2.2, 1.7], ['crate', 26.6, 6.6, 2.4, 2.4, 1.9], ['vehicle', 25.6, 18, 4.8, 2.3, 1.7, 160, '#7d8a5c'],
      ['crate', 43.6, 52, 2.2, 2.2, 1.7], ['crate', 51.6, 63.4, 1.8, 1.8, 1.3], ['barrel', 91.8, 70.2, 1.1, 1.1, 1.4], ['barrel', 91.8, 71.6, 1.1, 1.1, 1.4],
      ['arch', 14, 47, 7.8, 1.2, 3.8, 0], ['arch', 22.5, 55.6, 7, 1.2, 3.6, 62], ['tower', 73, 47, 5, 5, 8.4, 0, '#dcb87f'], ['tower', 30, 33, 5, 5, 7, 0, '#cda168'],
      ['stairs', 66, 34.6, 4, 3, 0.7, 120], ['palm', 32.6, 93.4, 1, 1, 5], ['palm', 45.4, 94, 1, 1, 4.4], ['palm', 56, 17.6, 1, 1, 4.8], ['awning', 34, 88, 4, 3, 2.9, 0, '#8d3f2c'],
    ],
    callouts: ['outlong', 'long', 'pit', 'cross', 'topmid', 'mid', 'cat', 'short', 'middoors', 'lower', 'upper', 'tunnel', 'ct', 't'],
  },
  inferno: {
    tagline: 'Vila italiana', pattern: 'cobble', building: 'gable', wallHeight: 2.8, buildingHeight: [1.6, 3.2],
    palette: {
      floor: '#a99a85', floorAlt: '#8d7f6c', wall: '#e0b98a', cap: '#c79f74', buildings: ['#ecc794', '#e3a873', '#f0dbb6', '#d98f62'],
      roofs: ['#b4502f', '#a34426', '#c4633d'], trim: '#5f7a4a', crate: '#8a6237', accent: '#e07a3a',
    },
    sun: { color: '#ffdcae', intensity: 2.6, azimuth: 150, altitude: 46 }, sky: { top: '#18212b', horizon: '#51392b' },
    elevations: {
      tramp: 0.4, second: 0.6, mid: 0.8, topmid: 1.2, apps: 2.6, balcony: 2.5, pit: 0.3, a: 1.3, arch: 1.3, library: 1.7, banana: 0.8, car: 1.2, b: 1.6,
      constr: 2, bct: 1.6, ct: 1.4,
    },
    props: [
      ['fountain', 44.6, 16, 3.8, 3.8, 1.8], ['crate', 54.8, 26.8, 2.2, 2.2, 1.7], ['crate', 43, 26.2, 2, 2, 1.4], ['crate', 55.4, 16.4, 1.8, 1.8, 1.3],
      ['vehicle', 39, 36.4, 4.6, 2.2, 1.6, 100, '#8c3b34'], ['barrel', 44.4, 44, 1.1, 1.1, 1.5], ['barrel', 36.4, 50.6, 1.1, 1.1, 1.5], ['planter', 35.8, 45.6, 1.2, 3.6, 0.9, 10],
      ['crate', 86.8, 64, 2.4, 2.4, 1.9], ['crate', 76, 63.4, 2, 2, 1.4], ['cart', 77.8, 74.6, 3, 1.8, 1.5, 24, '#8a6237'], ['crate', 87, 73.4, 1.8, 1.8, 1.3],
      ['arch', 70, 51.4, 9.4, 1.6, 4, 130], ['arch', 78.4, 43.6, 9.2, 1.4, 3.8, 57], ['arch', 31.5, 53.6, 8.4, 1.2, 3.6, 133], ['arch', 45, 77.4, 7, 1.1, 3.6, 115],
      ['tower', 53, 45, 6, 6, 10.5, 0, '#ecc794'], ['platform', 70, 81, 6, 6, 0.3, 0, '#8a6237'], ['awning', 86.6, 52, 4, 4, 2.9, 0, '#5f7a4a'],
      ['planter', 63, 56, 3.2, 1.1, 0.9], ['planter', 22, 64.6, 3, 1.1, 0.9, 340], ['tree', 9.6, 60.6, 1.4, 1.4, 4], ['tree', 94, 40.4, 1.4, 1.4, 4], ['tree', 74, 58, 1.4, 1.4, 4],
      ['stairs', 88.6, 78, 3, 3, 0.7, 60], ['lamp', 58, 63.6, 0.4, 0.4, 3.4], ['lamp', 71.4, 32, 0.4, 0.4, 3.4],
    ],
    callouts: ['mid', 'topmid', 'second', 'apps', 'balcony', 'pit', 'arch', 'library', 'banana', 'car', 'constr', 'bct', 'ct', 't'],
  },
  nuke: {
    tagline: 'Usina nuclear', pattern: 'concrete', building: 'industrial', wallHeight: 2.8, buildingHeight: [1, 2.8],
    palette: {
      floor: '#8f989f', floorAlt: '#7a848c', wall: '#a9b4bc', cap: '#8a969f', buildings: ['#b7c2c9', '#93a1ab', '#6f8596', '#c6ced3'],
      roofs: ['#5f7180', '#74838f', '#4f606e'], trim: '#e0b52c', crate: '#7e6a45', accent: '#e0b52c',
    },
    sun: { color: '#eaf3ff', intensity: 2.4, azimuth: 200, altitude: 52 }, sky: { top: '#141c25', horizon: '#33424f' },
    elevations: {
      roof: 2.6, lobby: 1, hut: 1, squeaky: 1, radio: 1, a: 0.8, b: -2.8, control: -2.6, heaven: 3.2, main: 0.4, secret: -2.6, decon: -2.8, vents: -0.8, ct: 0.4,
    },
    props: [
      ['silo', 26, 82, 7, 7, 9.5, 0, '#e0b52c'], ['silo', 34.5, 86, 7, 7, 8.4, 0, '#2f6fb0'], ['silo', 36, 63.4, 5.4, 5.4, 6.4, 0, '#e0b52c'], ['silo', 58, 47.6, 3.4, 3.4, 3.6, 0, '#e0b52c'],
      ['container', 46.4, 74, 6, 2.6, 2.6, 12, '#b5452f'], ['container', 59.6, 82, 6, 2.6, 2.6, 350, '#2f6fb0'], ['container', 66, 73.4, 5.4, 2.4, 2.5, 4, '#d8dde0'], ['container', 40.4, 78.6, 2.4, 4.4, 2.4, 20, '#3f7d5b'],
      ['crate', 52.8, 41, 2, 2, 1.6], ['crate', 63.4, 40.8, 2.2, 2.2, 1.8], ['crate', 53, 51, 1.8, 1.8, 1.4], ['crate', 63.2, 68.4, 2.4, 2.4, 1.8], ['crate', 53.2, 67.8, 2, 2, 1.5],
      ['barrel', 52.6, 59.8, 1.1, 1.1, 1.5, 0, '#e0b52c'], ['barrel', 54, 59.4, 1.1, 1.1, 1.5, 0, '#e0b52c'],
      ['stairs', 60, 21.6, 6, 3, 0.8, 0], ['platform', 69, 42, 7.4, 6.6, 0.35, 0, '#e0b52c'], ['hall', 58, 46, 18, 18, 7.2, 0, '#93a1ab'], ['pipe', 50, 19, 18, 1, 5, 0, '#6f8596'],
      ['gantry', 72, 84, 12, 8, 7.6, 0, '#e0b52c'], ['vehicle', 79.6, 76, 6, 2.6, 2.4, 95, '#d8dde0'], ['doors', 75.6, 66, 8, 0.6, 3.6, 10, '#6f8596'], ['lamp', 22, 47, 0.4, 0.4, 4.4], ['lamp', 88.6, 53, 0.4, 0.4, 4.4],
    ],
    callouts: ['roof', 'lobby', 'hut', 'squeaky', 'radio', 'ramp', 'heaven', 'main', 'silo', 'outside', 'garage', 'secret', 'ct', 't'],
  },
  ancient: {
    tagline: 'Ruínas na selva', pattern: 'moss', building: 'temple', wallHeight: 2.8, buildingHeight: [1.2, 3],
    palette: {
      floor: '#8d9276', floorAlt: '#6f7c58', wall: '#9aa38a', cap: '#6d8257', buildings: ['#a5ab92', '#8c987a', '#b4b69e', '#78876a'],
      roofs: ['#5f7a4a', '#6f8a55', '#8c987a'], trim: '#3f8f78', crate: '#7d6840', accent: '#36b59a',
    },
    sun: { color: '#f1f5cf', intensity: 2.4, azimuth: 165, altitude: 50 }, sky: { top: '#121d1c', horizon: '#2c4238' },
    elevations: {
      t: 0.4, tmid: 0.2, mid: 0.4, ctmid: 0.8, donut: 0.9, aouter: 0.6, amain: 0.7, a: 1.3, temple: 2.2, ruins: 0.6, bramp: 1.3, bmain: 0.9, b: 0.6, cave: -0.5, blane: 1, ct: 1.2,
    },
    props: [
      ['pyramid', 62, 42, 11, 11, 7.4, 0, '#a5ab92'], ['pyramid', 34, 57, 9, 9, 5.4, 0, '#8c987a'], ['pyramid', 17, 13, 9, 9, 5.8, 0, '#a5ab92'],
      ['statue', 26, 19.6, 2.2, 2.2, 3.4], ['crate', 36.6, 30.6, 2.2, 2.2, 1.6], ['crate', 25.4, 31.6, 2, 2, 1.4], ['column', 37.6, 19.6, 1.2, 1.2, 2.6], ['column', 24.4, 24.6, 1.2, 1.2, 2],
      ['obelisk', 85.6, 34.8, 1.7, 1.7, 4.6], ['crate', 74.8, 45.8, 2.2, 2.2, 1.7], ['crate', 74.4, 34.4, 2, 2, 1.5], ['column', 86.6, 45.4, 1.2, 1.2, 2.8],
      ['arch', 40, 48.4, 7, 1.4, 3.6, 60], ['arch', 41, 13, 7, 1.4, 3.6, 100], ['arch', 58, 52.8, 6.6, 1.4, 3.4, 100], ['arch', 19.6, 56, 8.6, 1.4, 3.8, 160], ['arch', 73.4, 72.8, 8.6, 1.4, 3.8, 70],
      ['water', 13, 30, 7, 9, 0.2, 0, '#2f8f86'], ['water', 60, 64, 5, 5, 0.2, 0, '#2f8f86'],
      ['tree', 14, 74, 1.6, 1.6, 5], ['tree', 92.6, 66, 1.6, 1.6, 5], ['tree', 36, 80, 1.6, 1.6, 4.6], ['tree', 58, 88, 1.6, 1.6, 4.8], ['tree', 76, 14, 1.6, 1.6, 5], ['tree', 93, 28, 1.6, 1.6, 4.4], ['tree', 57, 28, 1.6, 1.6, 4.2],
      ['statue', 51.6, 47.4, 1.8, 1.8, 2.6], ['stairs', 36, 18.6, 4, 3, 0.8, 145], ['stairs', 77, 72.6, 4, 3, 0.7, 70],
    ],
    callouts: ['tmid', 'mid', 'ctmid', 'donut', 'aouter', 'amain', 'temple', 'ruins', 'bramp', 'bmain', 'cave', 'blane', 'ct', 't'],
  },
  anubis: {
    tagline: 'Templo do Nilo', pattern: 'slabs', building: 'egyptian', wallHeight: 2.9, buildingHeight: [1.2, 3.2],
    palette: {
      floor: '#d2b277', floorAlt: '#b9955a', wall: '#dcbc80', cap: '#c9a263', buildings: ['#e2c389', '#d2ab6b', '#efd9a8', '#c49554'],
      roofs: ['#c49554', '#d2ab6b', '#b5843f'], trim: '#1f8fa3', crate: '#96682f', accent: '#22b8cf',
    },
    sun: { color: '#ffdf9c', intensity: 2.9, azimuth: 140, altitude: 45 }, sky: { top: '#131f29', horizon: '#54432a' },
    elevations: {
      t: 1.2, alley: 1, bmain: 0.8, palace: 1.7, bridge: 1.7, mid: 0.9, canal: -1.3, conn: 1.1, ctmid: 0.7, a: 0.3, heaven: 2.8, aouter: 0.8, amain: 0.4, b: 0.8, ctb: 0.9, ct: 1.2,
    },
    props: [
      ['water', 67, 62, 10, 11, 0.6, 0, '#22b8cf'], ['water', 63.6, 74, 6, 12, 0.6, 30, '#22b8cf'], ['water', 45, 66, 7, 16, 0.4, 0, '#22b8cf'], ['water', 66, 47, 5, 9, 0.4, 20, '#22b8cf'],
      ['platform', 55, 70, 8.4, 7, 0.3, 0, '#b9955a'], ['obelisk', 49, 88, 2, 2, 7.4], ['obelisk', 67, 88, 2, 2, 7.4],
      ['statue', 80.8, 33, 2.2, 2.2, 4], ['crate', 69.6, 33, 2.2, 2.2, 1.7], ['crate', 80, 43.8, 2.2, 2.2, 1.6], ['column', 69.4, 43.6, 1.3, 1.3, 3], ['column', 70, 38, 1.1, 1.1, 3],
      ['statue', 25.4, 33, 2.2, 2.2, 4], ['crate', 36.6, 33.4, 2.2, 2.2, 1.8], ['crate', 27.6, 44, 2, 2, 1.4], ['column', 36.8, 44, 1.3, 1.3, 3],
      ['pyramid', 22, 15, 14, 14, 9, 0, '#e2c389'], ['pyramid', 89, 13, 10, 10, 6.4, 0, '#d2ab6b'], ['arch', 26.4, 47.6, 9, 1.4, 4, 155], ['arch', 81.6, 49.4, 9, 1.4, 4, 150],
      ['arch', 49, 48.4, 6.6, 1.3, 3.6, 48], ['arch', 51, 21.4, 9, 1.4, 4, 90], ['palm', 73.4, 82, 1, 1, 5], ['palm', 44, 82, 1, 1, 5], ['palm', 65.6, 16, 1, 1, 4.8], ['palm', 62, 57, 1, 1, 4.4],
      ['awning', 33, 56, 5, 4, 2.9, 0, '#1f8fa3'], ['stairs', 76, 29.4, 5, 3, 0.8, 0],
    ],
    callouts: ['alley', 'bmain', 'palace', 'bridge', 'mid', 'canal', 'conn', 'ctmid', 'aouter', 'amain', 'heaven', 'ctb', 'ct', 't'],
  },
  train: {
    tagline: 'Pátio ferroviário', pattern: 'ballast', building: 'depot', wallHeight: 2.8, buildingHeight: [1.2, 3],
    palette: {
      floor: '#83807a', floorAlt: '#6b6964', wall: '#9a8f82', cap: '#7f776d', buildings: ['#a5563f', '#8d9399', '#b3a48f', '#6f7b85'],
      roofs: ['#5b636b', '#6f7b85', '#4b535b'], trim: '#d98a2b', crate: '#7c6238', accent: '#d98a2b',
    },
    sun: { color: '#e6efff', intensity: 2.3, azimuth: 205, altitude: 50 }, sky: { top: '#131a22', horizon: '#39424b' },
    elevations: { t: 1, tmain: 0.3, yard: 0.4, ivy: 0.4, popdog: 1.8, tcon: 0.9, upper: 1.7, lower: -0.9, b: -1.2, ebox: 0.3, hell: 0.2, zcon: -0.4, bhall: -0.9 },
    props: [
      ['rail', 61, 41.2, 34, 2.4, 0.2, 0], ['rail', 61, 51, 34, 2.4, 0.2, 0], ['wagon', 57.6, 41.2, 7.6, 2.5, 3, 0, '#2f7d5b'], ['wagon', 65.8, 51.4, 7.6, 2.5, 3, 0, '#b5452f'],
      ['rail', 50, 71.2, 30, 2.4, 0.2, 0], ['rail', 50, 81, 30, 2.4, 0.2, 0], ['wagon', 52.4, 71, 7.4, 2.5, 3, 0, '#2f6fb0'], ['wagon', 47.4, 81, 7.4, 2.5, 3, 0, '#d8b23a'],
      ['rail', 52, 12.4, 40, 2.4, 0.2, 2], ['wagon', 51, 9, 13, 2.8, 3.2, 0, '#7a4b3a'], ['wagon', 66, 7.6, 13, 2.8, 3.2, 0, '#5f6f7d'],
      ['crate', 72.8, 40.4, 1.9, 1.9, 1.5], ['crate', 54.6, 51.6, 1.9, 1.9, 1.4], ['crate', 57, 81.2, 1.9, 1.9, 1.4], ['container', 83, 33.6, 1.7, 3, 2.4, 0, '#6f8a55'], ['barrel', 34, 82.6, 1.1, 1.1, 1.4], ['barrel', 35.2, 78.4, 1.1, 1.1, 1.4],
      ['gantry', 61, 60, 14, 7, 7.8, 0, '#d98a2b'], ['hall', 50, 76, 20, 17, 7.4, 0, '#8d9399'], ['tower', 47.6, 60.6, 5, 5, 7.4, 0, '#8d9399'], ['doors', 77, 82, 7, 0.6, 3.6, 90, '#6f7b85'], ['pipe', 38, 25, 16, 1, 4.4, 0, '#a5563f'],
      ['silo', 91, 57, 5, 5, 6.6, 0, '#8d9399'], ['vehicle', 92, 77.6, 4.8, 2.2, 1.8, 90, '#d8dde0'], ['lamp', 30, 30, 0.4, 0.4, 4.4], ['lamp', 74, 22.6, 0.4, 0.4, 4.4], ['stairs', 35.4, 69, 4, 3, 0.8, 25],
    ],
    callouts: ['tmain', 'yard', 'ivy', 'popdog', 'tcon', 'upper', 'lower', 'ebox', 'hell', 'zcon', 'bhall', 'ct', 't'],
  },
};

// ───────────────────────── Área caminhável ─────────────────────────

/** Retângulo orientado: centro, meia-extensão ao longo do eixo (cos, sin) e meia-largura. */
interface Slab { cx: number; cy: number; hu: number; hv: number; cos: number; sin: number; e0: number; e1: number }

/** Folga além da largura tática: o motor espalha os jogadores até ~3 unidades do centro do corredor. */
const CORRIDOR_PAD = 1.6;
const NODE_PAD = 0.6;
/** Espessura da massa construída em volta do mapa. */
export const OUTER_BAND = 6.5;

function slabsOf(geometry: MapGeometry, elevations: Record<string, number>): Slab[] {
  const height = (id: string): number => elevations[id] ?? 0;
  const corridors = geometry.links.map((link): Slab => {
    const a = geometry.nodes[link.from];
    const b = geometry.nodes[link.to];
    const length = Math.max(0.001, distance(a, b));
    return {
      cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, hu: length / 2, hv: link.width / 2 + CORRIDOR_PAD,
      cos: (b.x - a.x) / length, sin: (b.y - a.y) / length, e0: height(link.from), e1: height(link.to),
    };
  });
  const rooms = Object.values(geometry.nodes).map((n): Slab => ({
    cx: n.x, cy: n.y, hu: n.radius + NODE_PAD, hv: n.radius + NODE_PAD, cos: 1, sin: 0, e0: height(n.id), e1: height(n.id),
  }));
  return [...corridors, ...rooms];
}

const local = (s: Slab, x: number, y: number): { u: number; v: number } => {
  const dx = x - s.cx;
  const dy = y - s.cy;
  return { u: dx * s.cos + dy * s.sin, v: -dx * s.sin + dy * s.cos };
};

function slabDistance(s: Slab, x: number, y: number): number {
  const { u, v } = local(s, x, y);
  const du = Math.abs(u) - s.hu;
  const dv = Math.abs(v) - s.hv;
  return Math.hypot(Math.max(du, 0), Math.max(dv, 0)) + Math.min(Math.max(du, dv), 0);
}

const SLABS = Object.fromEntries(
  Object.values(MAP_GEOMETRY).map((g) => [g.id, slabsOf(g, DRAFTS[g.id].elevations)]),
) as Record<MapId, Slab[]>;

/** Distância até a parede mais próxima: negativa dentro da área caminhável, positiva dentro da construção. */
export function wallDistance(mapId: MapId, x: number, y: number): number {
  let best = Infinity;
  for (const slab of SLABS[mapId]) best = Math.min(best, slabDistance(slab, x, y));
  return best;
}

export const isWalkable = (mapId: MapId, x: number, y: number, margin = 0): boolean => wallDistance(mapId, x, y) <= -margin;

/** Altura do piso em qualquer ponto. Contínua: corredores entre alturas diferentes viram rampas. */
export function elevationAt(mapId: MapId, x: number, y: number): number {
  let total = 0;
  let weights = 0;
  for (const s of SLABS[mapId]) {
    const gap = Math.max(0, slabDistance(s, x, y) + 2.4);
    const weight = 1 / (gap ** 4 + 0.02);
    const { u } = local(s, x, y);
    const t = Math.max(0, Math.min(1, (u + s.hu) / (2 * s.hu)));
    total += weight * (s.e0 + (s.e1 - s.e0) * t);
    weights += weight;
  }
  return total / weights;
}

/** Topo da parede: acompanha o piso, para plataformas altas não ficarem sem parapeito. */
export function wallTopAt(mapId: MapId, x: number, y: number): number {
  const floor = elevationAt(mapId, x, y);
  return (floor < 0 ? floor * 0.45 : floor * 0.8) + DRAFTS[mapId].wallHeight;
}

// ───────────────────────── Montagem do layout ─────────────────────────

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

function toProp([kind, x, y, w, d, h, rot, color]: PropTuple): Prop3D {
  return { kind, x, y, w, d, h, rot: rot ?? 0, color: color ?? null, solid: SOLID.has(kind) };
}

/** Raio que cobre a base do objeto, girado ou não. */
const propRadius = (prop: Prop3D): number => Math.hypot(prop.w, prop.d) / 2;

/** Preenche os vazios entre corredores com quarteirões, sem encostar na área de jogo nem nos marcos do mapa. */
function raiseBuildings(id: MapId, props: readonly Prop3D[], heights: [number, number]): Building3D[] {
  const rng = createRng(hashSeed('arena3d', id));
  const CELL = 2;
  const FROM = -6;
  const SIZE = 56;
  const landmarks = props.filter((p) => !isWalkable(id, p.x, p.y) && p.kind !== 'rail' && p.kind !== 'pipe' && p.kind !== 'gantry');
  const free: boolean[][] = [];
  for (let row = 0; row < SIZE; row++) {
    free.push([]);
    for (let col = 0; col < SIZE; col++) {
      const x = FROM + (col + 0.5) * CELL;
      const y = FROM + (row + 0.5) * CELL;
      const gap = wallDistance(id, x, y);
      const blocked = landmarks.some((p) => distance(p, { x, y }) < propRadius(p) + 1);
      free[row].push(gap > 1.9 && gap < OUTER_BAND - 1.2 && !blocked);
    }
  }
  const buildings: Building3D[] = [];
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (!free[row][col]) continue;
      const limitW = rng.int(2, 5);
      const limitD = rng.int(2, 5);
      let w = 1;
      while (w < limitW && free[row][col + w]) w++;
      let d = 1;
      while (d < limitD && row + d < SIZE && free[row + d].slice(col, col + w).every(Boolean)) d++;
      for (let r = row; r < row + d; r++) for (let c = col; c < col + w; c++) free[r][c] = false;
      const scale = Math.min(w, d) === 1 ? 0.55 : 1;
      buildings.push({
        x: FROM + (col + w / 2) * CELL, y: FROM + (row + d / 2) * CELL, w: w * CELL - 0.3, d: d * CELL - 0.3,
        h: rng.float(heights[0], heights[1]) * scale, tint: rng.int(0, 11),
      });
    }
  }
  return buildings;
}

function buildLayout(id: MapId): MapLayout3D {
  const { props: tuples, callouts, ...draft } = DRAFTS[id];
  const geometry = MAP_GEOMETRY[id];
  const props = tuples.map(toProp);
  const zone = (site: SiteId): SiteZone3D => {
    const node = geometry.nodes[geometry.sites[site]];
    return { site, x: node.x, y: node.y, radius: node.radius, elevation: elevationAt(id, node.x, node.y) };
  };
  return {
    ...draft, id, label: MAP_LABELS[id], props, buildings: raiseBuildings(id, props, draft.buildingHeight),
    sites: { A: zone('A'), B: zone('B') },
    callouts: callouts.map((nodeId) => {
      const node = geometry.nodes[nodeId];
      return { nodeId, label: node.label, x: node.x, y: node.y, elevation: elevationAt(id, node.x, node.y) };
    }),
  };
}

export const MAP_LAYOUTS_3D: Record<MapId, MapLayout3D> = {
  mirage: buildLayout('mirage'), inferno: buildLayout('inferno'), nuke: buildLayout('nuke'), ancient: buildLayout('ancient'),
  anubis: buildLayout('anubis'), dust2: buildLayout('dust2'), train: buildLayout('train'),
};

// ───────────────────────── Malha de piso e paredes ─────────────────────────

/** Triângulos soltos (3 vértices cada), prontos para um BufferGeometry sem índice. */
export interface RawMesh {
  positions: Float32Array;
  normals: Float32Array;
  /** 0 = topo da parede, 1 = face vertical. Vazio no piso. */
  faces: Float32Array;
}

const GRID_FROM = -9;
const GRID_CELLS = 118;

/** Amostra a distância de parede em grade e marca o que fica fora da maquete. */
function sampleField(mapId: MapId): Float32Array {
  const n = GRID_CELLS + 1;
  const raw = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) raw[j * n + i] = wallDistance(mapId, GRID_FROM + i, GRID_FROM + j);
  const outside = new Uint8Array(n * n);
  const queue = [0];
  outside[0] = 1;
  while (queue.length > 0) {
    const at = queue.pop() as number;
    const i = at % n;
    const j = (at - i) / n;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + di;
      const y = j + dj;
      const next = y * n + x;
      if (x < 0 || y < 0 || x >= n || y >= n || outside[next] || raw[next] <= OUTER_BAND) continue;
      outside[next] = 1;
      queue.push(next);
    }
  }
  // Positivo = construção. Miolos fechados entre corredores continuam sólidos, por mais largos que sejam.
  return raw.map((gap, at) => (outside[at] ? OUTER_BAND - gap : gap <= 0 ? gap : Math.max(0.05, Math.min(gap, OUTER_BAND - gap > 0 ? OUTER_BAND - gap : 1))));
}

/** Massa das paredes por marching squares: contorno liso, sem degrau nos corredores diagonais. */
export function buildWallMesh(mapId: MapId): RawMesh {
  const field = sampleField(mapId);
  const n = GRID_CELLS + 1;
  const positions: number[] = [];
  const normals: number[] = [];
  const faces: number[] = [];
  const push = (x: number, h: number, y: number, nx: number, ny: number, nz: number, face: number): void => {
    const world = normToWorld(x, y);
    positions.push(world.x, h, world.z);
    normals.push(nx, ny, nz);
    faces.push(face);
  };
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  for (let j = 0; j < GRID_CELLS; j++) {
    for (let i = 0; i < GRID_CELLS; i++) {
      const values = corners.map(([di, dj]) => field[(j + dj) * n + i + di]);
      if (values.every((v) => v <= 0)) continue;
      const outline: { x: number; y: number; cut: boolean }[] = [];
      for (let k = 0; k < 4; k++) {
        const next = (k + 1) % 4;
        const [ax, ay] = corners[k];
        const [bx, by] = corners[next];
        const x = GRID_FROM + i + ax;
        const y = GRID_FROM + j + ay;
        if (values[k] > 0) outline.push({ x, y, cut: false });
        if (values[k] > 0 !== values[next] > 0) {
          const t = values[k] / (values[k] - values[next]);
          outline.push({ x: x + (bx - ax) * t, y: y + (by - ay) * t, cut: true });
        }
      }
      const tops = outline.map((p) => wallTopAt(mapId, p.x, p.y));
      for (let k = 1; k < outline.length - 1; k++) {
        // O contorno gira no sentido horário visto de cima (y para baixo): invertido, a face olha para o céu.
        for (const index of [0, k + 1, k]) push(outline[index].x, tops[index], outline[index].y, 0, 1, 0, 0);
      }
      for (let k = 0; k < outline.length; k++) {
        const a = outline[k];
        const b = outline[(k + 1) % outline.length];
        if (!a.cut || !b.cut) continue;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < 1e-4) continue;
        const nx = (b.y - a.y) / length;
        const nz = -(b.x - a.x) / length;
        const ta = tops[k];
        const tb = tops[(k + 1) % outline.length];
        const quad: [number, number, number][] = [[a.x, ta, a.y], [b.x, tb, b.y], [b.x, WALL_BOTTOM, b.y], [a.x, ta, a.y], [b.x, WALL_BOTTOM, b.y], [a.x, WALL_BOTTOM, a.y]];
        for (const [x, h, y] of quad) push(x, h, y, nx, 0, nz, 1);
      }
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), faces: new Float32Array(faces) };
}

/** Até onde as paredes descem: dá espessura à maquete vista de lado. */
export const WALL_BOTTOM = -5;

/** Piso com relevo. Entra um pouco embaixo das paredes para não abrir fresta. */
export function buildFloorMesh(mapId: MapId): RawMesh {
  const n = GRID_CELLS + 1;
  const heights = new Float32Array(n * n);
  const inside = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = GRID_FROM + i;
      const y = GRID_FROM + j;
      inside[j * n + i] = wallDistance(mapId, x, y) < 1.6 ? 1 : 0;
      if (inside[j * n + i]) heights[j * n + i] = elevationAt(mapId, x, y);
    }
  }
  const slope = (x: number, y: number): [number, number, number] => {
    const dx = elevationAt(mapId, x + 0.5, y) - elevationAt(mapId, x - 0.5, y);
    const dz = elevationAt(mapId, x, y + 0.5) - elevationAt(mapId, x, y - 0.5);
    const length = Math.hypot(dx, 1, dz);
    return [-dx / length, 1 / length, -dz / length];
  };
  const positions: number[] = [];
  const normals: number[] = [];
  for (let j = 0; j < GRID_CELLS; j++) {
    for (let i = 0; i < GRID_CELLS; i++) {
      const quad = [[i, j], [i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i + 1, j]];
      if (!quad.every(([a, b]) => inside[b * n + a])) continue;
      for (const [a, b] of quad) {
        const world = normToWorld(GRID_FROM + a, GRID_FROM + b);
        positions.push(world.x, heights[b * n + a], world.z);
        normals.push(...slope(GRID_FROM + a, GRID_FROM + b));
      }
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), faces: new Float32Array(0) };
}

// ───────────────────────── Movimento sem atravessar parede ─────────────────────────

const SOLID_PROPS = Object.fromEntries(
  Object.values(MAP_LAYOUTS_3D).map((layout) => [layout.id, layout.props.filter((p) => p.solid && isWalkable(layout.id, p.x, p.y))]),
) as Record<MapId, Prop3D[]>;

const BODY = 0.75;

/** Puxa um ponto para dentro da área caminhável e para fora das caixas. Pontos já livres voltam intactos. */
export function constrainToWalkable(mapId: MapId, x: number, y: number): Point2 {
  let point: Point2 = { x, y };
  if (wallDistance(mapId, x, y) > -BODY) {
    let best = Infinity;
    for (const s of SLABS[mapId]) {
      const { u, v } = local(s, x, y);
      const cu = Math.max(-s.hu + BODY, Math.min(s.hu - BODY, u));
      const cv = Math.max(-s.hv + BODY, Math.min(s.hv - BODY, v));
      const gap = Math.hypot(u - cu, v - cv);
      if (gap >= best) continue;
      best = gap;
      point = { x: s.cx + cu * s.cos - cv * s.sin, y: s.cy + cu * s.sin + cv * s.cos };
    }
  }
  for (const prop of SOLID_PROPS[mapId]) {
    const cos = Math.cos(rad(prop.rot));
    const sin = Math.sin(rad(prop.rot));
    const dx = point.x - prop.x;
    const dy = point.y - prop.y;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    const hu = prop.w / 2 + BODY;
    const hv = prop.d / 2 + BODY;
    if (Math.abs(u) >= hu || Math.abs(v) >= hv) continue;
    const exits = [
      { u: hu, v, cost: hu - u }, { u: -hu, v, cost: hu + u }, { u, v: hv, cost: hv - v }, { u, v: -hv, cost: hv + v },
    ].map((e) => ({ x: prop.x + e.u * cos - e.v * sin, y: prop.y + e.u * sin + e.v * cos, cost: e.cost }))
      .sort((a, b) => a.cost - b.cost);
    point = exits.find((e) => isWalkable(mapId, e.x, e.y, 0.2)) ?? exits[0];
  }
  return { x: point.x, y: point.y };
}

function isClear(mapId: MapId, a: Point2, b: Point2): boolean {
  const steps = Math.ceil(distance(a, b) / 0.7);
  for (let i = 1; i < steps; i++) {
    if (!isWalkable(mapId, a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps, 0.35)) return false;
  }
  return true;
}

/** Caminho entre dois keyframes pelos corredores, já sem os nodes que dá para cortar em linha reta. */
export function routeBetween(mapId: MapId, from: Point2, to: Point2): Point2[] {
  if (isClear(mapId, from, to)) return [from, to];
  const geometry = MAP_GEOMETRY[mapId];
  const nearest = (p: Point2): string => {
    const byDistance = Object.values(geometry.nodes).sort((a, b) => distance(a, p) - distance(b, p));
    return (byDistance.find((node) => isClear(mapId, p, node)) ?? byDistance[0]).id;
  };
  const points = [from, ...shortestPath(geometry, nearest(from), nearest(to)).map((id) => geometry.nodes[id]), to];
  const route: Point2[] = [from];
  let at = 0;
  while (at < points.length - 1) {
    let next = points.length - 1;
    while (next > at + 1 && !isClear(mapId, points[at], points[next])) next--;
    route.push({ x: points[next].x, y: points[next].y });
    at = next;
  }
  return route;
}

// ───────────────────────── Linha do tempo do replay ─────────────────────────

export interface TimedKill { event: KillEvent; at: number; from: Point2; to: Point2 }
export interface TimedUtility { id: number; type: RadarUtility['type']; side: Side; x: number; y: number; radius: number; origin: Point2; at: number; end: number }

interface OperatorTrack {
  playerId: string;
  nick: string;
  slot: TeamSlot;
  side: Side;
  /** Caminho de cada intervalo entre keyframes. */
  paths: Point2[][];
  states: RadarPlayerState[];
  deathAt: number | null;
}

/** Round pronto para tocar. Tempos em segundos na velocidade 1x. */
export interface RoundTimeline {
  mapId: MapId;
  round: RoundLog;
  frameTimes: number[];
  /** Até quando cada intervalo é deslocamento; o resto é tiroteio. */
  moveEnds: number[];
  tracks: OperatorTrack[];
  kills: TimedKill[];
  utility: TimedUtility[];
  plantAt: number | null;
  bombSpot: Point2 | null;
  /** Instante em que o round termina (explosão, defuse, última kill ou relógio). */
  endAt: number;
  duration: number;
  heroId: string;
}

export interface OperatorSample {
  playerId: string;
  nick: string;
  slot: TeamSlot;
  side: Side;
  x: number;
  y: number;
  angle: number;
  moving: number;
  alive: boolean;
  hp: number;
  weapon: WeaponId;
  hasBomb: boolean;
  deathAt: number | null;
}

const MOVE_SECONDS = 2.1;
const KILL_SECONDS = 0.8;
const TAIL_SECONDS = 3.2;
const UTILITY_LIFE: Record<RadarUtility['type'], number> = { smoke: 9, molotov: 5.5, flash: 0.55, he: 0.7 };
/** Tempo de voo da granada antes de estourar. */
export const THROW_SECONDS = 0.75;

const topFragger = (round: RoundLog): string | null => {
  const counts = new Map<string, number>();
  for (const kill of round.kills) counts.set(kill.killerId, (counts.get(kill.killerId) ?? 0) + 1);
  let best: string | null = null;
  for (const [id, count] of counts) if (best === null || count > (counts.get(best) ?? 0)) best = id;
  return best;
};

/** Protagonista: quem venceu o clutch, senão quem mais matou, senão o primeiro sobrevivente. */
export function heroOf(round: RoundLog): string {
  const last = round.frames[round.frames.length - 1];
  return round.clutch?.playerId ?? topFragger(round) ?? (last?.players.find((p) => p.alive) ?? last?.players[0])?.playerId ?? '';
}

export function buildRoundTimeline(mapId: MapId, round: RoundLog): RoundTimeline {
  const { frames } = round;
  if (frames.length < 2) throw new Error('O replay precisa de pelo menos 2 keyframes.');
  const frameTimes = [0];
  const moveEnds: number[] = [];
  for (let k = 1; k < frames.length; k++) {
    moveEnds.push(frameTimes[k - 1] + MOVE_SECONDS);
    frameTimes.push(moveEnds[k - 1] + frames[k].kills.length * KILL_SECONDS);
  }
  const endAt = frameTimes[frames.length - 1];
  const spots = frames.map((frame) => new Map(frame.players.map((p) => [p.playerId, constrainToWalkable(mapId, p.x, p.y)])));
  const spotOf = (frame: number, id: string): Point2 => spots[frame].get(id) ?? { x: 50, y: 50 };

  const kills = frames.flatMap((frame, k): TimedKill[] => frame.kills.map((event, i) => ({
    event, at: (k === 0 ? 0 : moveEnds[k - 1]) + (i + 0.5) * KILL_SECONDS, from: spotOf(k, event.killerId), to: spotOf(k, event.victimId),
  })));

  const tracks = frames[0].players.map((first): OperatorTrack => {
    const states = frames.map((frame) => frame.players.find((p) => p.playerId === first.playerId) ?? first);
    return {
      playerId: first.playerId, nick: first.nick, slot: first.slot, side: first.side, states,
      paths: frames.slice(1).map((_, k) => routeBetween(mapId, spotOf(k, first.playerId), spotOf(k + 1, first.playerId))),
      deathAt: kills.find((kill) => kill.event.victimId === first.playerId)?.at ?? null,
    };
  });

  const utility = frames.flatMap((frame, k) => frame.utility.map((u, i): Omit<TimedUtility, 'id'> => {
    const at = Math.max(THROW_SECONDS, frameTimes[k] - 0.7 + i * 0.22);
    const thrower = frame.players.filter((p) => p.side === u.side && p.alive).sort((a, b) => distance(a, u) - distance(b, u))[0];
    return {
      type: u.type, side: u.side, x: u.x, y: u.y, radius: u.radius, at, end: at + UTILITY_LIFE[u.type],
      origin: thrower ? spotOf(k, thrower.playerId) : { x: u.x, y: u.y },
    };
  })).map((u, id) => ({ ...u, id }));

  const plantFrame = frames.findIndex((frame) => frame.bomb.site !== null);
  const bomb = plantFrame >= 0 ? frames[plantFrame].bomb : null;
  return {
    mapId, round, frameTimes, moveEnds, tracks, kills, utility, endAt, duration: endAt + TAIL_SECONDS, heroId: heroOf(round),
    plantAt: plantFrame >= 0 ? frameTimes[plantFrame] : null,
    bombSpot: bomb ? constrainToWalkable(mapId, bomb.x, bomb.y) : null,
  };
}

/** Intervalo em curso e quanto do deslocamento dele já aconteceu (0 a 1, com saída e chegada suaves). */
function intervalAt(timeline: RoundTimeline, time: number): { k: number; moved: number } {
  const { frameTimes, moveEnds } = timeline;
  let k = 0;
  while (k < moveEnds.length - 1 && time >= frameTimes[k + 1]) k++;
  const raw = Math.max(0, Math.min(1, (time - frameTimes[k]) / (moveEnds[k] - frameTimes[k])));
  return { k, moved: raw * 0.55 + raw * raw * (3 - 2 * raw) * 0.45 };
}

const headingOf = (a: Point2, b: Point2): number => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
/** Interpola ângulos pelo lado mais curto. */
export const lerpAngle = (a: number, b: number, t: number): number => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

/** Estado dos 10 operadores em um instante qualquer: função pura do tempo, então dá para arrastar a timeline. */
export function sampleOperators(timeline: RoundTimeline, time: number): OperatorSample[] {
  const { k, moved } = intervalAt(timeline, time);
  return timeline.tracks.map((track): OperatorSample => {
    const alive = track.deathAt === null || time < track.deathAt;
    const before = track.states[k];
    const after = track.states[k + 1];
    const path = track.paths[k];
    const at = pointAlong(path, moved);
    const spot = constrainToWalkable(timeline.mapId, at.x, at.y);
    const length = path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);
    const moving = moved > 0 && moved < 1 ? Math.min(1, length / 8) * Math.min(1, moved * 8, (1 - moved) * 5) : 0;

    let angle = lerpAngle(before.angle, after.alive ? after.angle : before.angle, moved);
    if (moving > 0) angle = lerpAngle(angle, headingOf(at, pointAlong(path, Math.min(1, moved + 0.06))), moving * 0.85);
    for (const kill of timeline.kills) {
      const focus = 1 - Math.abs(time - kill.at) / 0.45;
      if (focus <= 0) continue;
      if (kill.event.killerId === track.playerId) angle = lerpAngle(angle, headingOf(spot, kill.to), Math.min(1, focus * 2));
    }
    const hp = !alive ? 0 : after.alive ? before.hp + (after.hp - before.hp) * (moved >= 1 ? 1 : 0) : before.hp;
    return {
      playerId: track.playerId, nick: track.nick, slot: track.slot, side: track.side, x: spot.x, y: spot.y, angle, moving, alive,
      hp: Math.round(hp), weapon: before.weapon, hasBomb: alive && before.hasBomb && (timeline.plantAt === null || time < timeline.plantAt),
      deathAt: track.deathAt,
    };
  });
}

export interface RoundMoment { phase: RoundPhase; clock: string; bombTimer: boolean; bomb: RadarBombState['status'] }

const toSeconds = (clock: string): number => {
  const [minutes, seconds] = clock.split(':').map(Number);
  return minutes * 60 + seconds;
};

/** Relógio, fase e situação da C4 em um instante. */
export function momentAt(timeline: RoundTimeline, time: number): RoundMoment {
  const { frames } = timeline.round;
  const { k } = intervalAt(timeline, time);
  const planted = timeline.plantAt !== null && time >= timeline.plantAt;
  const ended = time >= timeline.endAt;
  const span = timeline.frameTimes[k + 1] - timeline.frameTimes[k];
  const progress = Math.max(0, Math.min(1, (time - timeline.frameTimes[k]) / span));
  // Ao plantar, o relógio do round dá lugar aos 40 segundos da bomba.
  const start = planted && timeline.plantAt === timeline.frameTimes[k] ? 40 : toSeconds(frames[k].clock);
  const seconds = Math.max(0, Math.round(start + (toSeconds(frames[k + 1].clock) - start) * progress));
  const last = frames[frames.length - 1].bomb.status;
  return {
    phase: ended ? 'end' : frames[progress > 0.75 ? k + 1 : k].phase === 'end' ? frames[k].phase : frames[progress > 0.75 ? k + 1 : k].phase,
    clock: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`, bombTimer: planted,
    bomb: ended ? last : planted ? 'planted' : frames[k].bomb.status,
  };
}

/** Onde a câmera de transmissão deve olhar: o próximo confronto, a bomba e quem ainda está vivo por perto. */
export function focusAt(timeline: RoundTimeline, time: number, operators: readonly OperatorSample[]): Point2 & { spread: number } {
  const points: (Point2 & { weight: number })[] = [];
  for (const kill of timeline.kills) {
    const lead = kill.at - time;
    if (lead < -0.9 || lead > 1.8) continue;
    points.push({ ...kill.from, weight: 5 }, { ...kill.to, weight: 5 });
  }
  if (timeline.bombSpot && timeline.plantAt !== null && time > timeline.plantAt - 1.5) points.push({ ...timeline.bombSpot, weight: 4 });
  const alive = operators.filter((o) => o.alive);
  for (const o of alive) points.push({ x: o.x, y: o.y, weight: o.playerId === timeline.heroId ? 1.6 : alive.length <= 3 ? 1.4 : 0.6 });
  if (points.length === 0) return { x: 50, y: 50, spread: 30 };
  const total = points.reduce((sum, p) => sum + p.weight, 0);
  const x = points.reduce((sum, p) => sum + p.x * p.weight, 0) / total;
  const y = points.reduce((sum, p) => sum + p.y * p.weight, 0) / total;
  const spread = Math.sqrt(points.reduce((sum, p) => sum + p.weight * distance(p, { x, y }) ** 2, 0) / total);
  return { x, y, spread };
}

// ───────────────────────── Melhores rounds ─────────────────────────

export type KeyRoundKind = 'clutch' | 'ace' | 'multi_kill' | 'eco_steal' | 'match_point' | 'overtime' | 'pistol';

export interface KeyRound {
  number: number;
  kinds: KeyRoundKind[];
  /** Selo curto do botão "Assistir em 3D". */
  badge: string;
  title: string;
  subtitle: string;
  heroId: string;
  heroNick: string;
  heroKills: number;
  /** 0 a 100: quanto o round merece ser assistido. */
  importance: number;
  round: RoundLog;
}

const PISTOL_ROUNDS: ReadonlySet<number> = new Set([1, 13]);
const REGULATION_ROUNDS = 24;
const KIND_SCORE: Record<KeyRoundKind, number> = {
  ace: 58, clutch: 40, match_point: 34, eco_steal: 30, multi_kill: 24, overtime: 16, pistol: 12,
};

const nickIn = (round: RoundLog, id: string): string => round.frames[0]?.players.find((p) => p.playerId === id)?.nick ?? '';

/** Quem estava a um round de fechar o mapa antes deste round começar. */
function matchPointHolders(round: RoundLog): TeamSlot[] {
  const before: [number, number] = [round.score[0] - (round.winner === 0 ? 1 : 0), round.score[1] - (round.winner === 1 ? 1 : 0)];
  const overtimes = round.number <= REGULATION_ROUNDS ? 0 : Math.floor((round.number - REGULATION_ROUNDS - 1) / 6) + 1;
  const needed = roundsToWin(overtimes) - 1;
  return ([0, 1] as const).filter((slot) => before[slot] === needed);
}

function describeKeyRound(round: RoundLog): KeyRound | null {
  const kinds: KeyRoundKind[] = [];
  const tally = new Map<string, number>();
  for (const kill of round.kills) tally.set(kill.killerId, (tally.get(kill.killerId) ?? 0) + 1);
  const fragger = topFragger(round);
  const best = fragger ? (tally.get(fragger) ?? 0) : 0;
  const versus = round.clutch?.versus ?? 0;
  const loser: TeamSlot = round.winner === 0 ? 1 : 0;
  const holders = matchPointHolders(round);

  if (best >= 5) kinds.push('ace');
  if (versus >= 2) kinds.push('clutch');
  if (holders.length > 0) kinds.push('match_point');
  if (round.buys[round.winner] === 'eco' && (round.buys[loser] === 'full' || round.buys[loser] === 'force')) kinds.push('eco_steal');
  if (best >= 3 && best < 5) kinds.push('multi_kill');
  if (round.number > REGULATION_ROUNDS) kinds.push('overtime');
  if (PISTOL_ROUNDS.has(round.number)) kinds.push('pistol');
  if (kinds.length === 0) return null;

  kinds.sort((a, b) => KIND_SCORE[b] - KIND_SCORE[a]);
  const heroId = kinds[0] === 'ace' && fragger ? fragger : heroOf(round);
  const heroNick = nickIn(round, heroId);
  const closed = holders.includes(round.winner);
  const copy: Record<KeyRoundKind, { badge: string; title: string }> = {
    ace: { badge: 'Ace', title: `${heroNick} apaga o time inteiro` },
    clutch: { badge: `Clutch 1v${versus}`, title: `${heroNick} sozinho contra ${versus}` },
    match_point: closed ? { badge: 'Match point', title: `${heroNick} fecha o mapa` } : { badge: 'Match point salvo', title: `${heroNick} mantém o time vivo` },
    eco_steal: { badge: 'Eco roubado', title: `${heroNick} vence com a arma barata` },
    multi_kill: { badge: `${best}K`, title: `${heroNick} abre o round no braço` },
    overtime: { badge: 'Prorrogação', title: `${heroNick} decide na prorrogação` },
    pistol: { badge: 'Pistol', title: `${heroNick} leva o pistol` },
  };
  const score = kinds.reduce((sum, kind) => sum + KIND_SCORE[kind], 0) + Math.max(0, versus - 2) * 14 + (best === 4 ? 14 : 0);
  return {
    number: round.number, kinds, ...copy[kinds[0]], subtitle: `Round ${round.number} · ${round.score[0]}-${round.score[1]}`,
    heroId, heroNick, heroKills: tally.get(heroId) ?? 0, importance: Math.min(100, score), round,
  };
}

/** Os melhores rounds da partida, do mais imperdível ao menos. Rounds comuns ficam de fora. */
export function selectKeyRounds(rounds: readonly RoundLog[], limit = Infinity): KeyRound[] {
  return rounds.map(describeKeyRound).filter((k): k is KeyRound => k !== null)
    .sort((a, b) => b.importance - a.importance || a.number - b.number)
    .slice(0, limit);
}

// ───────────────────────── Round de demonstração ─────────────────────────

interface DemoPlayer { id: string; nick: string; weapon: WeaponId }

/** Elencos reais de 2026 (#1 x #2). O round é encenado: a UI sempre o apresenta como demonstração. */
const DEMO_CT: DemoPlayer[] = [
  { id: 'bo3_53465', nick: 'molodoy', weapon: 'awp' }, { id: 'bo3_19667', nick: 'KSCERATO', weapon: 'm4a1s' },
  { id: 'bo3_18732', nick: 'YEKINDAR', weapon: 'm4a1s' }, { id: 'bo3_19664', nick: 'yuurih', weapon: 'm4a1s' },
  { id: 'bo3_17497', nick: 'FalleN', weapon: 'famas' },
];
const DEMO_T: DemoPlayer[] = [
  { id: 'bo3_26391', nick: 'torzsi', weapon: 'awp' }, { id: 'bo3_59472', nick: 'xelex', weapon: 'ak47' },
  { id: 'bo3_25519', nick: 'Spinx', weapon: 'ak47' }, { id: 'bo3_29530', nick: 'xertioN', weapon: 'ak47' },
  { id: 'bo3_17853', nick: 'Brollan', weapon: 'ak47' },
];

export interface DemoTeam { name: string; tag: string; logoUrl: string }
export const DEMO_TEAMS: [DemoTeam, DemoTeam] = [
  { name: 'FURIA', tag: 'FURIA', logoUrl: '/logos/furia.png' }, { name: 'MOUZ', tag: 'MOUZ', logoUrl: '/logos/mouz.png' },
];

/** Cada mapa tem o seu herói, para a vitrine não repetir o mesmo nome sete vezes. */
const DEMO_HERO: Record<MapId, number> = { mirage: 1, inferno: 4, nuke: 3, ancient: 2, anubis: 1, dust2: 4, train: 3 };
const DEMO_CLOCKS = ['1:55', '1:38', '1:19', '0:58', '0:41', '0:24', '0:27', '0:06'];
const DEMO_PHASES: RoundPhase[] = ['freeze', 'default', 'contact', 'default', 'execute', 'plant', 'clutch', 'end'];
const PLANT_FRAME = 5;

const along = (geometry: MapGeometry, ids: readonly string[], fraction: number): Point2 =>
  pointAlong(ids.map((id) => geometry.nodes[id]), fraction);

/**
 * Round de vitrine: execução com smoke e flash, plant, e um CT que sobra no 1v2, vira as duas e desarma.
 * Usa as rotas e as posições de defesa do próprio mapa, então funciona nos sete.
 */
export function createDemoHighlightRound(mapId: MapId, site: SiteId = 'A'): RoundLog {
  const geometry = MAP_GEOMETRY[mapId];
  const other: SiteId = site === 'A' ? 'B' : 'A';
  const siteId = geometry.sites[site];
  const holds = geometry.ctHolds[site];
  const routes = geometry.tRoutes[site];
  // O herói ocupa a posição 0 do CT: segura a outra bomba, gira e chega atrasado no retake.
  const heroIndex = DEMO_HERO[mapId];
  const ct = [DEMO_CT[heroIndex], ...DEMO_CT.filter((_, i) => i !== heroIndex)];
  const [torzsi, entry, second, planter, lurker] = DEMO_T;
  const [hero, anchor, mid, support, awper] = ct;

  const midNode = geometry.ctHolds.mid[0];
  const toMid = shortestPath(geometry, geometry.spawns.T, geometry.mid);
  const midToSite = shortestPath(geometry, geometry.mid, siteId);
  const heroIn = shortestPath(geometry, geometry.spawns.CT, geometry.sites[other]);
  const heroRotate = shortestPath(geometry, geometry.sites[other], siteId);
  const lurkRoute = geometry.tRoutes[other][0];
  const settle = (ids: readonly string[], frame: number, arrive: number): Point2 => along(geometry, ids, frame / arrive);
  const toHold = (node: string): string[] => shortestPath(geometry, geometry.spawns.CT, node);

  const spotFor = (id: string, frame: number): Point2 => {
    switch (id) {
      case torzsi.id: return frame <= 2 ? settle(toMid, frame, 2.3) : along(geometry, midToSite, Math.min(0.9, (frame - 2) * 0.3));
      case entry.id: return settle(routes[0], frame, 4.2);
      case second.id: return settle(routes[1 % routes.length], frame, 4.6);
      case planter.id: return settle(routes[0], frame, 5);
      case lurker.id: return settle(lurkRoute, frame, 3.5);
      case hero.id: return frame <= 3 ? settle(heroIn, frame, 2) : along(geometry, heroRotate, [0.3, 0.62, 0.86, 1][frame - 4]);
      case anchor.id: return settle(toHold(holds[0]), frame, 2);
      case mid.id: return settle(toHold(midNode), frame, 2);
      case support.id: return settle(toHold(holds[1]), frame, 2);
      default: return settle(toHold(holds[2]), frame, 2);
    }
  };
  const roster = [
    ...ct.map((p, i) => ({ ...p, slot: 0 as TeamSlot, side: 'CT' as Side, spread: i })),
    ...DEMO_T.map((p, i) => ({ ...p, slot: 1 as TeamSlot, side: 'T' as Side, spread: i + 5 })),
  ];
  const round1 = (value: number): number => Math.round(Math.max(1, Math.min(99, value)) * 10) / 10;
  const positions = DEMO_PHASES.map((_, frame) => new Map(roster.map((p) => {
    const base = spotFor(p.id, frame);
    // Espalha cada um em volta do ponto, para ninguém ocupar o mesmo lugar.
    const turn = (p.spread * 2 * Math.PI) / 5 + (p.side === 'T' ? 0.6 : 0);
    const radius = frame === 0 ? 3 : 1.9;
    const free = constrainToWalkable(mapId, base.x + Math.cos(turn) * radius, base.y + Math.sin(turn) * radius);
    return [p.id, { x: round1(free.x), y: round1(free.y) }] as const;
  })));
  const at = (frame: number, id: string): Point2 => positions[frame].get(id) ?? { x: 50, y: 50 };

  const script: [frame: number, killer: DemoPlayer, victim: DemoPlayer, assister: DemoPlayer | null, headshot: boolean, trade: boolean][] = [
    [2, torzsi, mid, null, false, false],
    [3, hero, lurker, null, true, false],
    [4, entry, anchor, second, true, false], [4, support, entry, null, true, true], [4, torzsi, support, planter, false, true], [4, awper, second, null, false, false],
    [5, torzsi, awper, null, false, true],
    [6, hero, planter, null, true, false],
    [7, hero, torzsi, null, true, false],
  ];
  const kills = script.map(([frame, killer, victim, assister, headshot, isTrade], i): KillEvent => ({
    frame, killerId: killer.id, victimId: victim.id, assisterId: assister?.id ?? null, weapon: killer.weapon, headshot, isOpening: i === 0, isTrade,
    killerX: at(frame, killer.id).x, killerY: at(frame, killer.id).y, victimX: at(frame, victim.id).x, victimY: at(frame, victim.id).y,
  }));
  const deathFrame = (id: string): number => kills.find((k) => k.victimId === id)?.frame ?? Infinity;

  const siteNode = geometry.nodes[siteId];
  const holdNode = (i: number): Point2 => geometry.nodes[holds[i % holds.length]];
  const utilityAt = (frame: number): RadarUtility[] => {
    if (frame === 2) return [{ type: 'smoke', side: 'CT', ...pick(geometry.nodes[geometry.mid]), radius: 5.5 }];
    if (frame === 3) return [{ type: 'smoke', side: 'T', ...pick(holdNode(1)), radius: 5.5 }, { type: 'smoke', side: 'T', ...pick(holdNode(2)), radius: 5.5 }];
    if (frame === 4) return [{ type: 'flash', side: 'T', ...pick(siteNode), radius: 4 }, { type: 'molotov', side: 'T', x: siteNode.x + 4, y: siteNode.y - 4, radius: 4.5 }];
    if (frame === 6) return [{ type: 'flash', side: 'CT', ...pick(siteNode), radius: 4 }, { type: 'smoke', side: 'CT', x: siteNode.x - 3, y: siteNode.y + 3, radius: 5 }];
    return [];
  };

  const bombSpot = at(PLANT_FRAME, planter.id);
  const frames = DEMO_PHASES.map((phase, frame): RadarFrame => {
    const alive = (id: string): boolean => frame < deathFrame(id);
    const planted = frame >= PLANT_FRAME;
    const carrierAt = at(frame, planter.id);
    return {
      index: frame, phase, clock: DEMO_CLOCKS[frame],
      players: roster.map((p): RadarPlayerState => {
        const spot = at(Math.min(frame, deathFrame(p.id)), p.id);
        const foes = roster.filter((o) => o.side !== p.side && frame <= deathFrame(o.id)).map((o) => at(frame, o.id))
          .sort((a, b) => distance(a, spot) - distance(b, spot));
        const hp = !alive(p.id) ? 0 : p.id === hero.id ? (frame >= 7 ? 17 : frame === 6 ? 58 : 100) : p.id === torzsi.id && frame >= 4 ? 71 : 100;
        return {
          playerId: p.id, nick: p.nick, slot: p.slot, side: p.side, x: spot.x, y: spot.y, alive: alive(p.id), hp,
          angle: foes[0] ? Math.round((headingOf(spot, foes[0]) + 360) % 360) : 0,
          weapon: alive(p.id) ? p.weapon : p.side === 'CT' ? 'usp' : 'glock', hasBomb: p.id === planter.id && !planted,
        };
      }),
      utility: utilityAt(frame),
      bomb: {
        status: frame === 7 ? 'defused' : planted ? 'planted' : 'carried', x: planted ? bombSpot.x : carrierAt.x, y: planted ? bombSpot.y : carrierAt.y,
        site: planted ? site : null,
      },
      kills: kills.filter((k) => k.frame === frame),
    };
  });

  return {
    number: 24, userSide: 'CT', winner: 0, winnerSide: 'CT', reason: 'bomb_defused', score: [13, 11], buys: ['full', 'full'], equipment: [24_300, 25_150],
    site, planted: true, kills, clutch: { playerId: hero.id, versus: 2 }, frames,
    narration: `${hero.nick} sobra no 1v2, vira as duas e desarma a C4 na ${site}.`,
  };
}

const pick = ({ x, y }: Point2): Point2 => ({ x, y });
