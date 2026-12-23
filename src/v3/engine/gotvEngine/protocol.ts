// Memória compartilhada com o cliente da engine. O outro lado é gotv-engine/src/shared.h: mudou aqui, muda lá.

/** Unidades da engine por metro. */
export const UNITS_PER_METRE = 40;
export const VERSION = 3;
export const ITEMS = 24;
export const LIGHTS = 8;
export const BONES = 1280;

const ITEM_FLOATS = 8;
const HEAD = 20;
const LIGHT_FLOATS = 7;
/** Posição de cada campo, em floats. */
export const AT = {
  version: 0, camera: 1, angles: 4, fov: 7, fogColor: 8, fogDensity: 11, sun: 12, sunColor: 15, itemCount: 18, lightCount: 19,
  items: HEAD, lights: HEAD + ITEMS * ITEM_FLOATS, bones: HEAD + ITEMS * ITEM_FLOATS + LIGHTS * LIGHT_FLOATS,
} as const;
export const STATE_FLOATS = AT.bones + BONES * 12;

export interface Point { x: number; y: number; z: number }

/** Da cena (Y para cima) para a engine (Z para cima). `scale` = unidades da engine por unidade da cena. */
export function toEngine(p: Point, scale: number, out: Float32Array, at: number): void {
  out[at] = p.x * scale;
  out[at + 1] = -p.z * scale;
  out[at + 2] = p.y * scale;
}

/** Os eixos da câmera em [pitch, yaw, roll] da engine, em graus. Pitch positivo olha para baixo; o roll é a cabeça tombada de quem morre. */
export function anglesOf(forward: Point, right: Point, up: Point): [pitch: number, yaw: number, roll: number] {
  return [-Math.atan2(forward.y, Math.hypot(forward.x, forward.z)), Math.atan2(-forward.z, forward.x), Math.atan2(-right.y, up.y)].map((v) => v * 180 / Math.PI) as [number, number, number];
}

/** O three mede o campo de visão na vertical; a engine, na horizontal. Em graus. */
export function engineFov(vertical: number, aspect: number): number {
  return 2 * Math.atan(Math.tan(vertical * Math.PI / 360) * aspect) * 180 / Math.PI;
}

/** Escreve um quadro: `reset`, depois `bone`/`item`/`light` na ordem que quiser. */
export class FrameWriter {
  readonly state: Float32Array;
  private bones = 0;

  constructor(state: Float32Array) {
    this.state = state;
  }

  reset(): void {
    this.bones = 0;
    this.state[AT.itemCount] = this.state[AT.lightCount] = 0;
  }

  /**
   * Um corpo com a pose. `matrices` vem do three (coluna a coluna), do espaço da malha para a cena. A malha foi gravada
   * `modelScale` vezes maior, então a matriz sai só com giro e posição: o motor usa o mesmo giro na luz.
   */
  item(model: number, matrices: readonly ArrayLike<number>[], origin: Point, scale: number, modelScale: number, light: readonly [ambient: number, shade: number]): boolean {
    const { state } = this;
    const at = state[AT.itemCount];
    if (at >= ITEMS || this.bones + matrices.length > BONES) return false;
    const o = AT.items + at * ITEM_FLOATS;
    state[o] = model;
    state[o + 1] = this.bones;
    state[o + 2] = matrices.length;
    toEngine(origin, scale, state, o + 3);
    state.set(light, o + 6);
    const k = scale / modelScale;
    let b = AT.bones + this.bones * 12;
    for (const m of matrices) {
      for (let c = 0; c < 3; c++) {
        state[b + c] = m[c * 4] * k;
        state[b + 4 + c] = -m[c * 4 + 2] * k;
        state[b + 8 + c] = m[c * 4 + 1] * k;
      }
      state[b + 3] = m[12] * scale;
      state[b + 7] = -m[14] * scale;
      state[b + 11] = m[13] * scale;
      b += 12;
    }
    this.bones += matrices.length;
    state[AT.itemCount]++;
    return true;
  }

  light(origin: Point, scale: number, radius: number, color: readonly [number, number, number]): void {
    const { state } = this;
    const at = state[AT.lightCount];
    if (at >= LIGHTS) return;
    const o = AT.lights + at * LIGHT_FLOATS;
    toEngine(origin, scale, state, o);
    state[o + 3] = radius;
    state.set(color, o + 4);
    state[AT.lightCount]++;
  }
}
