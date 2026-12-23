// Medidas da maquete do mapa, iguais no bake (scripts/bake-mini3d.ts) e na cena (vetoScene.ts).
import type { MapId } from '../../types.ts';
import { MAP_SUN_DIRECTION } from './mapThemes.ts';

/** Lado do mapa de alturas em pixels, teto de triângulos e quanto a base desce abaixo do ponto mais baixo, em unidades do mapa. */
export const MINI = { texture: 768, triangles: 38_000, base: 3.2 } as const;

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
