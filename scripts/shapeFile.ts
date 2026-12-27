/**
 * <mapa>_shape.bin, o plano de cada triângulo da malha: uint32 planos, triângulos · float32[planos * 4] normal e área ·
 * uint16[triângulos] plano de cada · uint32 primeiro triângulo de remendo, alinhado em quatro bytes.
 * Vai comprimido, como o cenário e a luz: cru, os sete mapas pesavam o triplo.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseMapShape } from '../src/v3/engine/render3d/navPaths.ts';
import type { MapShape } from '../src/v3/engine/render3d/navPaths.ts';

const bytes = (view: ArrayBufferView) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);

export function readShape(file: string): MapShape {
  const b = gunzipSync(readFileSync(file));
  return parseMapShape(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}

/** Sem `filled`, o mapa ainda não tem remendo. */
export function writeShape(file: string, { table, of, filled }: Omit<MapShape, 'filled'> & { filled?: number }): void {
  writeFileSync(file, gzipSync(Buffer.concat([
    bytes(Uint32Array.of(table.length / 4, of.length)), bytes(table), bytes(of),
    ...(filled === undefined ? [] : [Buffer.alloc(of.length % 2 ? 2 : 0), bytes(Uint32Array.of(filled))]),
  ]), { level: 9 }));
}
