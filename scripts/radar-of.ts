// A conta que leva um ponto do chão da engine para o radar, para os roteiros que assam desenho.
import type { MapMeta } from '../src/v3/types.ts';

type Point = [x: number, y: number];

/** De metros da engine para o radar, 0..1: a mesma escala nos dois eixos, tirada dos callouts do mapa. */
export function radarOf({ landmarks }: MapMeta, metre: number) {
  const list = Object.values(landmarks);
  const fit = (world: (l: (typeof list)[number]) => number, radar: (l: (typeof list)[number]) => number) => {
    const n = list.length;
    const [mx, my] = [list.reduce((s, l) => s + world(l), 0) / n, list.reduce((s, l) => s + radar(l), 0) / n];
    const slope = list.reduce((s, l) => s + (world(l) - mx) * (radar(l) - my), 0) / list.reduce((s, l) => s + (world(l) - mx) ** 2, 0);
    return (v: number) => my + slope * (v * metre - mx);
  };
  const [x, y] = [fit((l) => l.x, (l) => l.rx), fit((l) => l.z, (l) => l.ry)];
  return (p: { x: number; z: number }): Point => [x(p.x), y(p.z)];
}
