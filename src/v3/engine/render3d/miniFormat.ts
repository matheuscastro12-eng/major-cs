// Medidas da maquete do mapa, iguais no bake (scripts/bake-mini3d.ts) e na cena (vetoScene.ts).
import type { MapId } from '../../types.ts';
import { MAP_SUN_DIRECTION } from './mapThemes.ts';

/** Lado do mapa de alturas em pixels, teto de triângulos, quanto a base desce abaixo do ponto mais baixo (em unidades do mapa) e passos da posição por raio. */
export const MINI = { texture: 640, triangles: 26_000, base: 3.2, grid: 2000 } as const;

/** Centro, meia largura, piso e altura total, em unidades do mapa. A maquete cabe num círculo de raio 1. */
export interface MiniFrame { cx: number; cz: number; half: number; floor: number; tall: number }

/** Sol da maquete: o do mapa, mais baixo, para a sombra desenhar o relevo. */
export function miniSun(id: MapId): [number, number, number] {
  const [x, , z] = MAP_SUN_DIRECTION[id];
  const flat = Math.hypot(x, z);
  const up = 0.78;
  const l = Math.hypot(1, up);
  return [x / flat / l, up / l, z / flat / l];
}

/** Malha da maquete: posição em passos de MINI.grid, cor com a lateral marcada no alfa e o pedaço que cai junto. */
export interface MiniMesh {
  at: Int16Array;
  tone: Uint8Array;
  lump: Uint8Array;
  index: Uint32Array;
}

/** Cada coluna separada e gravada como diferença do anterior: assim o gzip acha repetição. */
export function packMini({ at, tone, lump, index }: MiniMesh): Uint8Array {
  const n = lump.length;
  const out = new Uint8Array(8 + n * 11 + index.length * 4);
  const head = new DataView(out.buffer);
  head.setUint32(0, n, true);
  head.setUint32(4, index.length, true);
  let o = 8;
  for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++, o++) {
    const d = zig(at[i * 3 + k] - (i ? at[i * 3 + k - 3] : 0));
    out[o] = d & 255;
    out[o + n] = d >> 8;
    if (i === n - 1) o += n;
  }
  for (let k = 0; k < 4; k++) for (let i = 0; i < n; i++) out[o++] = tone[i * 4 + k];
  out.set(lump, o);
  o += n;
  const m = index.length;
  for (let i = 0; i < m; i++) {
    const d = zig(index[i] - (i ? index[i - 1] : 0));
    for (let b = 0; b < 4; b++) out[o + i + b * m] = (d >>> (b * 8)) & 255;
  }
  return out;
}

export function unpackMini(bytes: Uint8Array): MiniMesh {
  const head = new DataView(bytes.buffer, bytes.byteOffset);
  const [n, m] = [head.getUint32(0, true), head.getUint32(4, true)];
  const at = new Int16Array(n * 3);
  const tone = new Uint8Array(n * 4);
  const index = new Uint32Array(m);
  let o = 8;
  for (let k = 0; k < 3; k++, o += n * 2) for (let i = 0, last = 0; i < n; i++) at[i * 3 + k] = last += zag(bytes[o + i] | bytes[o + n + i] << 8);
  for (let k = 0; k < 4; k++, o += n) for (let i = 0; i < n; i++) tone[i * 4 + k] = bytes[o + i];
  const lump = bytes.slice(o, o + n);
  o += n;
  for (let i = 0, last = 0; i < m; i++) index[i] = last += zag(bytes[o + i] | bytes[o + m + i] << 8 | bytes[o + m * 2 + i] << 16 | bytes[o + m * 3 + i] << 24);
  return { at, tone, lump, index };
}

const zig = (v: number) => (v << 1) ^ (v >> 31);
const zag = (v: number) => (v >>> 1) ^ -(v & 1);
