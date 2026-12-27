// Texturas procedurais em DataTexture, que funcionam no navegador e no Vitest em node, sem canvas,
// e as fotos PBR CC0 da Poly Haven, que entram por cima quando baixam.
import * as THREE from 'three';
import { assetUrl } from '../../assets.ts';
import { offThread, publicUrl } from '../offThread.ts';
import type { GroundKind, PbrKind, SurfaceKind } from './mapThemes.ts';

export type Rand = () => number;

export function seeded(seed: number): Rand {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 7), 61 | s) ^ s;
    t = (t ^ (t >>> 14)) >>> 0;
    return t / 4294967296;
  };
}

/** Ruído de valor que se repete a cada `period` células, 0..1. */
export function tileNoise(seed: number): (x: number, y: number, period: number) => number {
  const rand = seeded(seed);
  const table = Float32Array.from({ length: 4096 }, rand);
  const at = (x: number, y: number, p: number) => {
    const i = ((x % p) + p) % p;
    const j = ((y % p) + p) % p;
    return table[(i * 73 + j * 1259 + p * 31) & 4095];
  };
  return (x, y, period) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = (x - i) ** 2 * (3 - 2 * (x - i));
    const v = (y - j) ** 2 * (3 - 2 * (y - j));
    const a = at(i, j, period) * (1 - u) + at(i + 1, j, period) * u;
    const b = at(i, j + 1, period) * (1 - u) + at(i + 1, j + 1, period) * u;
    return a * (1 - v) + b * v;
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** luz = brilho relativo, accent = quanto usa a segunda cor, rough = rugosidade, height = relevo. */
interface Texel { light: number; accent: number; rough: number; height: number }

type Painter = (u: number, v: number, fbm: (scale: number, octaves?: number) => number) => Texel;

/** Fiada de tijolos ou blocos, com junta. Devolve a altura e um sorteio por peça. */
function courses(u: number, v: number, cols: number, rows: number, joint: number, wobble: number) {
  const row = Math.floor(v * rows);
  const x = u * cols + (row % 2) * 0.5;
  const col = Math.floor(x);
  const fx = x - col;
  const fy = v * rows - row;
  const jx = joint * (cols / rows);
  const edge = Math.min(Math.min(fx, 1 - fx) / jx, Math.min(fy, 1 - fy) / joint) + wobble;
  const id = Math.abs(Math.sin(((col + cols) % cols) * 127.1 + row * 311.7) * 43758.5453) % 1;
  return { height: smooth(0.35, 1.1, edge), id };
}

const PAINTERS: Record<SurfaceKind | GroundKind, Painter> = {
  plaster: (u, v, fbm) => {
    const patch = smooth(0.6, 0.68, fbm(4, 4));
    const brick = courses(u, v, 14, 32, 0.12, 0);
    const stain = fbm(3, 5);
    const pits = fbm(48, 2);
    return {
      light: (0.86 + stain * 0.22 + pits * 0.06) * (1 - patch) + patch * (0.62 + brick.id * 0.3) * (0.62 + brick.height * 0.38),
      accent: patch * 0.9 + smooth(0.55, 0.85, stain) * 0.18,
      rough: 0.9,
      height: (1 - patch) * (0.75 + pits * 0.1 + stain * 0.08) + patch * brick.height * 0.55,
    };
  },
  // Tijolo à vista, cada peça um pouco diferente da outra; o reboco por cima vem do shader.
  // Variação curta de propósito: peça muito escura ao lado de clara vira mancha na parede.
  brick: (u, v, fbm) => {
    const brick = courses(u, v, 12, 28, 0.1, (fbm(32, 2) - 0.5) * 0.45);
    const grain = fbm(64, 2);
    const soot = smooth(0.55, 0.85, fbm(4, 4));
    return {
      light: (0.86 + brick.id * 0.12 + grain * 0.08 - soot * 0.04) * (0.68 + brick.height * 0.32),
      accent: 0.2 + brick.id * 0.25 + (1 - brick.height) * 0.15,
      rough: 0.86,
      height: brick.height * (0.75 + grain * 0.2),
    };
  },
  // Arenito em blocos grandes com quinas gastas: Mirage, Dust2 e Anubis.
  sandstone: (u, v, fbm) => {
    const block = courses(u, v, 3, 7, 0.035, (fbm(16, 3) - 0.5) * 1.1);
    const erosion = fbm(10, 5);
    const chips = smooth(0.7, 0.86, fbm(40, 2));
    const streak = smooth(0.5, 0.9, fbm(2, 3)) * smooth(0.3, 1, Math.abs(Math.sin(u * 40 + fbm(6, 2) * 6)));
    return {
      light: (0.82 + block.id * 0.16 + erosion * 0.18 - chips * 0.16 - streak * 0.05) * (0.74 + block.height * 0.26),
      accent: smooth(0.45, 0.8, erosion) * 0.45 + (1 - block.height) * 0.35,
      rough: 0.93,
      height: block.height * (0.78 + erosion * 0.2) - chips * 0.15,
    };
  },
  // Pedra maia com musgo nas juntas e no topo dos blocos.
  mossStone: (u, v, fbm) => {
    const block = courses(u, v, 4, 6, 0.05, (fbm(20, 3) - 0.5) * 1.2);
    const wear = fbm(9, 5);
    const moss = Math.max(1 - block.height, smooth(0.52, 0.7, fbm(5, 5) + (1 - v) * 0.05) * 0.85);
    return {
      light: (0.74 + block.id * 0.26 + wear * 0.18) * (0.66 + block.height * 0.34),
      accent: Math.min(1, moss),
      rough: 0.94,
      height: block.height * (0.7 + wear * 0.3) + moss * 0.08,
    };
  },
  // Painel industrial do Nuke: chapas com junta, rebites e faixa pintada embaixo.
  panel: (u, v, fbm) => {
    const pu = (u * 3) % 1;
    const pv = (v * 2) % 1;
    const seam = Math.min(Math.min(pu, 1 - pu), Math.min(pv, 1 - pv));
    const joint = smooth(0.004, 0.012, seam);
    const rivet = [0.035, 0.965].some((a) => [0.035, 0.5, 0.965].some((b) => Math.hypot(pu - a, (pv - b) * 0.66) < 0.012)) ? 1 : 0;
    const band = v < 0.22 ? 1 : 0;
    const dirt = fbm(5, 5);
    const drip = fbm(24, 2) * smooth(0.4, 0.95, fbm(2, 2)) * (1 - pv);
    return {
      light: (0.86 + dirt * 0.18 - drip * 0.2) * (0.55 + joint * 0.45) + rivet * 0.15,
      accent: band * (0.85 + dirt * 0.15) + smooth(0.68, 0.84, dirt) * 0.15,
      rough: 0.6 + dirt * 0.25,
      height: 0.5 + joint * 0.3 + rivet * 0.25 + (v > 0.215 && v < 0.225 ? 0.15 : 0),
    };
  },
  stone: (_u, _v, fbm) => {
    const block = courses(_u, _v, 5, 10, 0.05, (fbm(24, 3) - 0.5) * 0.9);
    const wear = fbm(12, 4);
    return {
      light: (0.76 + block.id * 0.24 + wear * 0.2) * (0.68 + block.height * 0.32),
      accent: smooth(0.5, 0.8, fbm(3, 4)) * 0.5 + (1 - block.height) * 0.4,
      rough: 0.92,
      height: block.height * (0.72 + wear * 0.28),
    };
  },
  concrete: (u, v, fbm) => {
    const seam = Math.min(...[u * 2, v * 2].map((x) => Math.abs(x - Math.round(x)))) / 2;
    const line = smooth(0.001, 0.006, seam);
    const stain = fbm(4, 5);
    const drip = fbm(16, 2) * smooth(0.4, 0.9, fbm(2, 2));
    return {
      light: (0.8 + stain * 0.32 - drip * 0.16) * (0.6 + line * 0.4),
      accent: smooth(0.62, 0.82, stain) * 0.25,
      rough: 0.82 + stain * 0.12,
      height: 0.5 + line * 0.35 + fbm(64, 2) * 0.12,
    };
  },
  metal: (u, _v, fbm) => {
    const wave = Math.abs(Math.sin(u * Math.PI * 24));
    const rust = smooth(0.58, 0.75, fbm(5, 5));
    return { light: 0.7 + wave * 0.3 - rust * 0.2, accent: rust, rough: 0.5 + rust * 0.4, height: wave * 0.8 };
  },
  sand: (_u, v, fbm) => {
    const drift = fbm(5, 5);
    const ripple = Math.sin((v * 22 + fbm(4, 3) * 5) * Math.PI * 2) * 0.5 + 0.5;
    const pebble = smooth(0.78, 0.9, fbm(56, 1));
    return {
      light: 0.8 + drift * 0.28 + ripple * 0.05 - pebble * 0.2, accent: smooth(0.55, 0.85, drift) * 0.4, rough: 0.97,
      height: 0.3 + drift * 0.35 + ripple * 0.14 + pebble * 0.3,
    };
  },
  cobble: (u, v, fbm) => {
    const slab = courses(u, v, 8, 12, 0.07, (fbm(20, 3) - 0.5) * 0.8);
    const wear = fbm(6, 4);
    return {
      light: (0.7 + slab.id * 0.26 + wear * 0.24) * (0.62 + slab.height * 0.38), accent: (1 - slab.height) * 0.5 + wear * 0.15,
      rough: 0.86 - slab.height * 0.12, height: slab.height * (0.8 + wear * 0.2),
    };
  },
  // Lajotas grandes e irregulares, com areia nas juntas.
  flagstone: (u, v, fbm) => {
    const slab = courses(u, v, 4, 5, 0.04, (fbm(10, 3) - 0.5) * 1.4);
    const wear = fbm(8, 4);
    return {
      light: (0.76 + slab.id * 0.24 + wear * 0.18) * (0.66 + slab.height * 0.34), accent: (1 - slab.height) * 0.7 + wear * 0.1,
      rough: 0.9, height: slab.height * (0.82 + wear * 0.18),
    };
  },
  // Asfalto escuro com trincas e mancha de óleo.
  asphalt: (u, v, fbm) => {
    const grain = fbm(96, 2);
    const crack = 1 - smooth(0.0, 0.025, Math.abs(fbm(6, 4) - 0.5));
    const stain = smooth(0.55, 0.8, fbm(3, 4));
    const seam = Math.min(Math.abs(((u * 2) % 1) - 0.5), Math.abs(((v * 2) % 1) - 0.5)) > 0.49 ? 1 : 0;
    return {
      light: 0.7 + grain * 0.22 - crack * 0.25 - stain * 0.15 - seam * 0.2, accent: stain * 0.4, rough: 0.9 - stain * 0.3,
      height: 0.55 + grain * 0.15 - crack * 0.35 - seam * 0.2,
    };
  },
  earth: (_u, _v, fbm) => {
    const soil = fbm(6, 5);
    const moss = smooth(0.48, 0.66, fbm(4, 5));
    const stones = smooth(0.7, 0.82, fbm(22, 2));
    return {
      light: 0.68 + soil * 0.4 + stones * 0.22, accent: moss, rough: 0.96 - stones * 0.2, height: soil * 0.55 + stones * 0.4 + moss * 0.1,
    };
  },
};

export interface SurfaceTextures {
  /** R brilho, G segunda cor, B rugosidade, A relevo. */
  detail: THREE.DataTexture;
  normal: THREE.DataTexture;
}

function finish(texture: THREE.DataTexture): THREE.DataTexture {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Os pontos das duas texturas de uma superfície. Só conta: um worker faz (offThread.jobs.ts). */
export interface SurfacePixels { detail: Uint8Array<ArrayBuffer>; normal: Uint8Array<ArrayBuffer> }

export function surfacePixels(kind: SurfaceKind | GroundKind, size = 512, seed = 7): SurfacePixels {
  const paint = PAINTERS[kind];
  const noise = tileNoise(seed);
  const detail = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  let u = 0;
  let v = 0;
  const fbm = (scale: number, octaves = 3) => {
    let sum = 0;
    let total = 0;
    let amplitude = 1;
    let period = scale;
    for (let o = 0; o < octaves; o++) {
      sum += noise(u * period, v * period, period) * amplitude;
      total += amplitude;
      amplitude *= 0.55;
      period *= 2;
    }
    return sum / total;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      u = x / size;
      v = y / size;
      const t = paint(u, v, fbm);
      const o = (x + y * size) * 4;
      // 0,5 no canal de brilho = cor do tema sem mudança.
      detail[o] = clamp01(t.light * 0.5) * 255;
      detail[o + 1] = clamp01(t.accent) * 255;
      detail[o + 2] = clamp01(t.rough) * 255;
      detail[o + 3] = clamp01(t.height) * 255;
      height[x + y * size] = t.height;
    }
  }
  const normal = new Uint8Array(size * size * 4);
  const h = (x: number, y: number) => height[((x + size) % size) + ((y + size) % size) * size];
  const strength = size / 110;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (h(x - 1, y) - h(x + 1, y)) * strength;
      const ny = (h(x, y - 1) - h(x, y + 1)) * strength;
      const l = Math.hypot(nx, ny, 1);
      const o = (x + y * size) * 4;
      normal[o] = (nx / l * 0.5 + 0.5) * 255;
      normal[o + 1] = (ny / l * 0.5 + 0.5) * 255;
      normal[o + 2] = (1 / l * 0.5 + 0.5) * 255;
      normal[o + 3] = 255;
    }
  }
  return { detail, normal };
}

export function createSurfaceTextures(kind: SurfaceKind | GroundKind, size = 512, seed = 7, { detail, normal } = surfacePixels(kind, size, seed)): SurfaceTextures {
  return {
    detail: finish(new THREE.DataTexture(detail, size, size, THREE.RGBAFormat)),
    normal: finish(new THREE.DataTexture(normal, size, size, THREE.RGBAFormat)),
  };
}

/** Disco macio com ruído, para fumaça, fogo, clarão e poeira. */
export function createPuffTexture(size = 128, seed = 11, hard = 0.0): THREE.DataTexture {
  const noise = tileNoise(seed);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [(x + 0.5) / size, (y + 0.5) / size];
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const n = noise(u * 5, v * 5, 5) * 0.6 + noise(u * 11, v * 11, 11) * 0.4;
      const alpha = smooth(1, hard, r + (n - 0.5) * 0.55 * smooth(0, 0.6, r)) * smooth(1, 0.86, r);
      const o = (x + y * size) * 4;
      data[o] = data[o + 1] = data[o + 2] = 205 + n * 50;
      data[o + 3] = clamp01(alpha) * 255;
    }
  }
  const texture = finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** Estrela de clarão da boca do cano. */
export function createFlashTexture(size = 128, points = 6): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1];
      const r = Math.hypot(u, v);
      const a = Math.atan2(v, u);
      const ray = Math.abs(Math.cos((a * points) / 2)) ** 9 * (0.75 + 0.25 * Math.cos(a * 2 + 1));
      const alpha = clamp01(smooth(0.42, 0, r) + smooth(1, 0.05, r) * ray);
      const core = smooth(0.5, 0, r);
      const o = (x + y * size) * 4;
      data[o] = 255;
      data[o + 1] = 170 + core * 85;
      data[o + 2] = 70 + core * 170;
      data[o + 3] = alpha * 255;
    }
  }
  const texture = finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export interface CanvasSurface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

/**
 * null em node ou navegador sem canvas 2D. Quem chama usa createPatternTexture. read: quem vai ler os pixels de volta pinta
 * na memória; na placa, a leitura esperava a fila inteira de shaders da cena.
 */
export function tryCanvas(width: number, height: number, read = false): CanvasSurface | null {
  try {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: read });
    return ctx ? { canvas, ctx } : null;
  } catch {
    return null;
  }
}

/** Reserva sem canvas: retângulo da cor pedida com moldura clara. */
export function createPatternTexture(color: THREE.ColorRepresentation, width = 32, height = 16): THREE.DataTexture {
  const c = new THREE.Color(color).convertLinearToSRGB();
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const border = x < 2 || y < 2 || x >= width - 2 || y >= height - 2;
      const o = (x + y * width) * 4;
      data[o] = border ? 245 : c.r * 255;
      data[o + 1] = border ? 245 : c.g * 255;
      data[o + 2] = border ? 245 : c.b * 255;
      data[o + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// ─── Fotos PBR (Poly Haven, CC0) ─────────────────────────────────────────────

/** Média de cada foto em luz linear e da rugosidade, e quantos metros reais cobre um ladrilho. */
export const PBR_INFO: Record<PbrKind, { mean: [r: number, g: number, b: number]; rough: number; metres: number }> = {
  factory_brick: { mean: [0.253, 0.161, 0.102], rough: 0.82, metres: 1.5 },
  corrugated_iron: { mean: [0.374, 0.418, 0.396], rough: 0.71, metres: 1.12 },
  box_profile_metal_sheet: { mean: [0.124, 0.017, 0.008], rough: 0.45, metres: 2 },
  painted_plaster_wall: { mean: [0.386, 0.347, 0.333], rough: 0.92, metres: 2 },
  dirty_concrete: { mean: [0.193, 0.177, 0.147], rough: 0.86, metres: 3 },
  concrete_floor_02: { mean: [0.163, 0.137, 0.094], rough: 0.52, metres: 2 },
  asphalt_02: { mean: [0.08, 0.079, 0.071], rough: 0.77, metres: 3 },
  gravel_floor_02: { mean: [0.293, 0.279, 0.242], rough: 0.47, metres: 2 },
  forest_ground_04: { mean: [0.13, 0.093, 0.055], rough: 0.91, metres: 3.15 },
  mossy_stone_wall: { mean: [0.083, 0.063, 0.036], rough: 0.91, metres: 2 },
  mossy_sandstone: { mean: [0.147, 0.109, 0.055], rough: 0.81, metres: 1.89 },
  gravelly_sand: { mean: [0.256, 0.142, 0.067], rough: 0.79, metres: 2.48 },
  sandstone_blocks_08: { mean: [0.365, 0.279, 0.171], rough: 0.51, metres: 3 },
  sandstone_blocks_05: { mean: [0.391, 0.305, 0.216], rough: 0.83, metres: 3 },
  white_sandstone_blocks_02: { mean: [0.45, 0.374, 0.285], rough: 0.69, metres: 2 },
  clay_roof_tiles_02: { mean: [0.253, 0.071, 0.023], rough: 0.92, metres: 2.5 },
  cobblestone_pavement: { mean: [0.144, 0.12, 0.095], rough: 0.94, metres: 2.5 },
  terracotta_floor_tiles: { mean: [0.072, 0.019, 0.01], rough: 0.75, metres: 2.08 },
  interior_tiles: { mean: [0.41, 0.319, 0.237], rough: 0.7, metres: 1.9 },
  metal_plate: { mean: [0.043, 0.03, 0.011], rough: 0.59, metres: 0.5 },
  pavement_02: { mean: [0.214, 0.154, 0.106], rough: 0.74, metres: 2.12 },
  brick_4: { mean: [0.319, 0.176, 0.096], rough: 0.78, metres: 1.35 },
  wood_planks: { mean: [0.192, 0.1, 0.041], rough: 0.86, metres: 1.3 },
  rusty_metal_02: { mean: [0.413, 0.289, 0.137], rough: 0.42, metres: 1.6 },
};

/** Conjuntos que trazem oclusão própria (ao.webp). Nos outros ela sai do vão escuro da foto. */
export const PBR_WITH_AO: readonly PbrKind[] = ['rusty_metal_02'];

export interface PbrTextures { diff: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture; ao?: THREE.Texture }
export const texturesOf = (set: PbrTextures): THREE.Texture[] => Object.values(set) as THREE.Texture[];
export const disposeTextures = (set: PbrTextures | null): void => { if (set) texturesOf(set).forEach((t) => t.dispose()); };

/** Base das fotos e do céu. Só é lida no navegador: em node não existe `import.meta.env`. */
const pbrUrl = (file: string) => assetUrl(`textures/pbr/${file}`);

/** Há imagem de verdade para baixar? Em node, jsdom e Vitest não há, e vale a textura procedural. */
export function canLoadImages(): boolean {
  return typeof window !== 'undefined' && typeof createImageBitmap === 'function' && /^https?:$/.test(window.location?.protocol ?? '');
}

/** null sem rede, sem navegador ou com arquivo ausente: quem chama fica com a textura procedural. */
export async function loadPbrTextures(kind: PbrKind, anisotropy = 8): Promise<PbrTextures | null> {
  if (!canLoadImages()) return null;
  // Do R2, outro site: sem CORS a placa de vídeo recusa a imagem. O three já usa 'anonymous'; aqui fica escrito.
  const loader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  const results = await Promise.allSettled(([...(['diff', 'nor', 'rough'] as const), ...(PBR_WITH_AO.includes(kind) ? ['ao' as const] : [])]).map((map) => loader.loadAsync(pbrUrl(`${kind}/${map}.webp`))));
  const loaded = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (loaded.length < results.length) {
    loaded.forEach((t) => t.dispose());
    return null;
  }
  const [diff, nor, rough, ao] = loaded;
  diff.colorSpace = THREE.SRGBColorSpace;
  for (const t of loaded) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
  }
  return ao ? { diff, nor, rough, ao } : { diff, nor, rough };
}

export interface PhotoAtlas { photos: THREE.DataArrayTexture; reliefs: THREE.DataArrayTexture }

/**
 * Fotos de várias superfícies em duas texturas em camadas, na ordem de `kinds`: um só amostrador para todas elas.
 * null nas mesmas condições de loadPbrTextures.
 */
export async function loadPhotoAtlas(kinds: readonly PbrKind[], size: number, anisotropy = 8): Promise<PhotoAtlas | null> {
  if (!canLoadImages() || !kinds.length) return null;
  const pack = (file: string) => offThread('photos', kinds.map((kind) => publicUrl(`textures/pbr/${kind}/${file}.webp`)), size);
  try {
    const [photos, reliefs] = (await Promise.all([pack('diff'), pack('nra')])).map((data) => {
      const texture = new THREE.DataArrayTexture(data, size, size, kinds.length);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
      return texture;
    });
    photos.colorSpace = THREE.SRGBColorSpace;
    return { photos, reliefs };
  } catch {
    return null;
  }
}

/** Baixa as fotos, põe cada uma num quadrado de `size` e empilha os pontos, na ordem dos endereços. */
export async function packPhotos(urls: string[], size: number): Promise<Uint8Array<ArrayBuffer>> {
  const sheet = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : new OffscreenCanvas(size, size);
  const brush = sheet.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!brush) throw new Error('Sem canvas 2D');
  const images = await Promise.all(urls.map(async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  }));
  const layer = size * size * 4;
  const data = new Uint8Array(layer * urls.length);
  images.forEach((image, i) => {
    brush.drawImage(image, 0, 0, size, size);
    image.close();
    data.set(brush.getImageData(0, 0, size, size).data, i * layer);
  });
  return data;
}

/** Céu HDR (equiretangular) para os reflexos. null nas mesmas condições das fotos. */
export async function loadSkyHdr(file = 'pbr/sky_puresky_1k.hdr'): Promise<THREE.DataTexture | null> {
  if (!canLoadImages()) return null;
  try {
    const { data, width, height } = await offThread('sky', publicUrl(`textures/${file}`));
    const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.colorSpace = THREE.LinearSRGBColorSpace;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.flipY = true;
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
}

/** Foto do céu visível: metade de cima de uma equiretangular. null nas mesmas condições das fotos. */
export async function loadSkyPhoto(file: string): Promise<THREE.Texture | null> {
  if (!canLoadImages()) return null;
  const texture = await new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(assetUrl(`textures/${file}`)).catch(() => null);
  if (!texture) return null;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  // Sem mipmap: na emenda dos 360 graus a derivada salta e o menor nível viraria um risco vertical.
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}
