// A cor que cada pedaço de parede e piso ganha no lightmap: a mesma conta do shader do GOTV atual (LIGHT_BODY, SURFACE_BODY e
// CONTACT_BODY em environment.ts), com a sombra do sol e o canto escuro vindos dos raios de tools/bake.c.
import * as THREE from 'three';
import { mapPaints } from '../../src/v3/engine/gotvEngine/paints.ts';
import { MAP_SUN_DIRECTION, MAP_THEMES } from '../../src/v3/engine/render3d/mapThemes.ts';
import type { MapLightData } from '../../src/v3/engine/render3d/navPaths.ts';
import type { MapId } from '../../src/v3/types.ts';

export type V3 = [number, number, number];
export const lin = (hex: number): V3 => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const unit = (a: readonly number[]): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const step = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Quanto a foto HDR do céu ilumina uma parede branca virada para +x, -x, +y, -y, +z, -z. Medido no renderizador do GOTV: um
 * plano branco fosco na frente da câmera, só com `createSkyReflection` do mapa, sem curva de filme.
 */
const SKY_FILL: Record<MapId, readonly V3[]> = {
  de_mirage: [[1.145, 1.151, 1.182], [0.436, 0.59, 0.825], [0.665, 0.829, 1.101], [0.312, 0.375, 0.478], [0.708, 0.793, 0.943], [0.494, 0.618, 0.809]],
  de_inferno: [[0.461, 0.603, 0.818], [0.88, 0.94, 1.053], [0.664, 0.829, 1.101], [0.312, 0.375, 0.478], [1.044, 1.06, 1.104], [0.43, 0.577, 0.803]],
  de_dust2: [[0.608, 0.532, 0.549], [0.442, 0.333, 0.277], [0.414, 0.477, 0.688], [0.649, 0.392, 0.137], [0.436, 0.33, 0.275], [0.552, 0.472, 0.478]],
  de_ancient: [[1.036, 1.053, 1.098], [0.43, 0.576, 0.802], [0.664, 0.829, 1.101], [0.312, 0.375, 0.478], [0.891, 0.949, 1.06], [0.46, 0.603, 0.819]],
  de_anubis: [[0.452, 0.605, 0.835], [1.033, 1.069, 1.149], [0.665, 0.829, 1.102], [0.312, 0.375, 0.478], [0.901, 0.938, 1.008], [0.439, 0.576, 0.791]],
  de_nuke: [[1.083, 1.094, 1.132], [0.431, 0.58, 0.81], [0.664, 0.828, 1.101], [0.312, 0.375, 0.478], [0.823, 0.891, 1.017], [0.468, 0.605, 0.813]],
  de_train: [[0.431, 0.578, 0.806], [1.063, 1.077, 1.117], [0.664, 0.828, 1.101], [0.312, 0.375, 0.478], [0.464, 0.603, 0.815], [0.853, 0.917, 1.036]],
};
/** matchScene.ts, quando a foto do céu chega: peso do reflexo e quanto a semiesfera cede para ele. */
const SKY_PHOTO = 0.42;
const HEMISPHERE_LEFT = 0.72;
const RIM = 0.35;
/** Reflexo do céu na superfície fosca, sem a cor dela. No GOTV depende do ângulo da câmera; aqui é a média. */
const SHEEN = 0.05;

/** A curva de filme do three (ACESFilmicToneMapping), na cor linear. */
function film([r, g, b]: V3): V3 {
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const x = fit(0.59719 * r + 0.35458 * g + 0.04823 * b); const y = fit(0.076 * r + 0.90834 * g + 0.01566 * b); const z = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  return [1.60475 * x - 0.53108 * y - 0.07367 * z, -0.10208 * x + 1.10813 * y - 0.00605 * z, -0.00327 * x - 0.07276 * y + 1.07602 * z].map((v) => Math.min(1, Math.max(0, v))) as V3;
}
const srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Com luz 255 o motor mostra a textura 1,37 vez mais clara: estilo de luz 264/256, escala 171/256 do modo VBO, dobro do overbright. */
const ENGINE_GAIN = 1.375;

const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 12.99 + y * 78.23 + z * 37.72) * 43758.55; return s - Math.floor(s); };
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map((f) => f * f * (3 - 2 * f));
  const row = (b: number, c: number) => mix(hash(i, j + b, k + c), hash(i + 1, j + b, k + c), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

export interface Lit {
  /** Do raio: céu e rebatimento em RGB, fração do sol e quanto do entorno está livre (0..1). */
  sky: ArrayLike<number>; at: number;
}

export class MapPaint {
  private readonly sunFrom: V3;
  private readonly rimFrom: V3;
  private readonly sun: V3;
  private readonly rim: V3;
  private readonly up: V3;
  private readonly down: V3;
  private readonly bounce: V3;
  private readonly lamp: V3;
  private readonly fill: readonly V3[];
  private readonly exposure: number;
  private readonly colors: V3[];
  private readonly light: MapLightData;
  private readonly metre: number;

  constructor(mapId: MapId, light: MapLightData, metre: number) {
    const theme = MAP_THEMES[mapId];
    const times = (c: V3, by: number) => c.map((v) => v * by) as V3;
    this.light = light;
    this.metre = metre;
    this.sunFrom = unit(MAP_SUN_DIRECTION[mapId]);
    this.rimFrom = unit([-this.sunFrom[0] * 60, 26, -this.sunFrom[2] * 60]);
    this.sun = times(lin(theme.sun.color), theme.sun.intensity);
    this.rim = times(lin(theme.sky.middle), RIM);
    this.up = times(lin(theme.ambient.sky), theme.ambient.intensity * HEMISPHERE_LEFT);
    this.down = times(lin(theme.ambient.ground), theme.ambient.intensity * HEMISPHERE_LEFT);
    const wall = lin(theme.wall.color);
    this.bounce = times(lin(theme.sun.color).map((v, k) => v * wall[k]) as V3, theme.ambient.bounce * 3.2);
    this.lamp = times(lin(theme.lamp.color), theme.lamp.intensity);
    this.fill = SKY_FILL[mapId].map((c) => times(c, SKY_PHOTO * Math.PI));
    this.exposure = theme.exposure / 0.6 / Math.PI;
    this.colors = mapPaints(mapId).map(({ skin }) => lin(skin.color));
  }

  /** A grade de luz lida como o shader lê, com mistura entre as células. */
  private probe(x: number, y: number, z: number, out: [number, number]): void {
    const { size, min, cell, voxels } = this.light;
    const g = [(x - min[0]) / cell[0], (y - min[1]) / cell[1], (z - min[2]) / cell[2]];
    if (g.some((v, k) => v < 0 || v > size[k])) { out[0] = 1; out[1] = 0.25; return; }
    const lo = g.map((v) => Math.floor(v - 0.5)); const f = g.map((v, k) => v - 0.5 - lo[k]);
    out[0] = out[1] = 0;
    for (let c = 0; c < 8; c++) {
      const at = [0, 1, 2].map((k) => Math.min(size[k] - 1, Math.max(0, lo[k] + ((c >> k) & 1))));
      const w = [0, 1, 2].reduce((m, k) => m * ((c >> k) & 1 ? f[k] : 1 - f[k]), 1) / 255;
      const o = (at[0] + size[0] * (at[1] + size[1] * at[2])) * 2;
      out[0] += voxels[o] * w;
      out[1] += voxels[o + 1] * w;
    }
  }

  /** Luz indireta do GOTV neste ponto, sem o canto escuro. */
  private around(p: V3, n: V3, out: V3): void {
    const q: [number, number] = [0, 0];
    this.probe(p[0] + n[0] * 0.7, p[1] + n[1] * 0.7, p[2] + n[2] * 0.7, q);
    const sky = mix(0.09, 1, step(0, 0.95, q[0]));
    const lamp = (1 - step(0.05, 0.75, q[0])) * (0.62 + 0.3 * n[1] + 0.14 * n[0] - 0.08 * n[2]);
    for (let c = 0; c < 3; c++) {
      let fill = 0;
      for (let k = 0; k < 3; k++) fill += this.fill[k * 2 + (n[k] < 0 ? 1 : 0)][c] * n[k] * n[k];
      out[c] = (mix(this.down[c], this.up[c], n[1] * 0.5 + 0.5) + fill) * sky + this.bounce[c] * q[1] + this.lamp[c] * lamp;
    }
  }

  /**
   * O motor só multiplica textura por luz, em sRGB e sem curva de filme. Então o lightmap já sai descontado: é o valor que, vezes a
   * cor média da pele, dá a cor que o GOTV atual mostra ali. Leva junto o que muda devagar: tom da fachada e sujeira.
   */
  luxel(p: V3, n: V3, skinId: number, foot: number, lit: Lit, out: Uint8Array, at: number): void {
    const { metre } = this;
    const own = this.colors[skinId];
    const flat = Math.abs(n[1]) >= 0.6;
    const above = Math.max(0, p[1] - foot) / metre;
    const blotch = noise(p[0] * 0.42 / metre, p[1] * 0.42 / metre, p[2] * 0.42 / metre);
    let tone = mix(0.9, 1.1, blotch);
    if (!flat) {
      const side = Math.floor((p[0] * n[0] + p[1] * n[1] + p[2] * n[2]) * 0.4);
      tone *= 0.92 + 0.16 * hash(Math.floor(n[0] * 4 + 0.5) + side, Math.floor(n[1] * 4 + 0.5) + side, Math.floor(n[2] * 4 + 0.5) + side);
      tone *= 1 - 0.42 * Math.exp(-above * 3.2) * (0.55 + 0.45 * blotch);
    }
    const soft: V3 = [0, 0, 0];
    this.around(p, n, soft);
    const [near, far]: [number, number][] = [[0, 0], [0, 0]];
    this.probe(p[0] + n[0] * 0.35, p[1] + n[1] * 0.35, p[2] + n[2] * 0.35, near);
    this.probe(p[0] + n[0] * 2, p[1] + n[1] * 2, p[2] + n[2] * 2, far);
    const grime = step(0.03, 0.42, far[0] - near[0]) * (0.7 + 0.3 * noise(p[0] * 1.7, p[1] * 1.7, p[2] * 1.7));
    const free = mix(0.8, 1, lit.sky[lit.at + 4]);
    // A força do indireto é a do GOTV; dos raios vem a cor da parede vizinha.
    const bright = (r: number, g: number, b: number) => 0.3 * r + 0.6 * g + 0.1 * b;
    const traced = bright(lit.sky[lit.at], lit.sky[lit.at + 1], lit.sky[lit.at + 2]);
    const tint = traced > 1e-4 ? bright(...soft) / traced : 0;
    const facing = n[0] * this.rimFrom[0] + n[1] * this.rimFrom[1] + n[2] * this.rimFrom[2];
    const shown = film([0, 1, 2].map((c) => {
      const indirect = (tint ? soft[c] * 0.85 + lit.sky[lit.at + c] * tint * 0.15 : soft[c]) * free * (1 - 0.42 * grime);
      const direct = (this.sun[c] * lit.sky[lit.at + 3] + this.rim[c] * Math.max(0, facing)) * (1 - 0.2 * grime);
      return ((indirect + direct) * own[c] * tone + indirect * SHEEN) * this.exposure;
    }) as V3);
    for (let c = 0; c < 3; c++) out[at + c] = Math.max(0, Math.min(255, Math.round((srgb(shown[c]) / srgb(own[c]) / ENGINE_GAIN) * 255)));
  }
}
