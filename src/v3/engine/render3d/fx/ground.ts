// As manchas de chão do round: cada fogo ou explosão ganha uma linha de textura com o piso em volta (floorPatch.ts).
// O fogo lê dali por onde se espalha, e a marca de queimado, onde pode aparecer.
import * as THREE from 'three';
import { FloorPatch, PATCH_FAR, PATCH_RANGE, PATCH_SIDE } from './floorPatch.ts';
import type { FloorTest } from './floorPatch.ts';
import type { WallTest } from './roomFill.ts';

/** Pedaços de piso guardados: mais que as manchas (marks.ts), para o de uma mancha em uso não ser trocado por um pedido novo. */
export const MAX_ROWS = 28;

/** Leitura da textura no shader: altura do piso, relativa ao ponto, e metros andados até ali. */
export const GROUND_HEAD = /* glsl */ `
uniform sampler2D uGround;
vec2 groundAt(vec2 xz, float row, float halfSide) {
  vec2 uv = clamp(xz / (2.0 * halfSide) + 0.5, ${(0.5 / PATCH_SIDE).toFixed(5)}, ${(1 - 0.5 / PATCH_SIDE).toFixed(5)});
  vec2 g = textureLod(uGround, vec2(uv.x, (uv.y + row) / ${MAX_ROWS.toFixed(1)}), 0.0).rg;
  return vec2(g.r * ${(PATCH_RANGE[1] - PATCH_RANGE[0]).toFixed(2)} + ${PATCH_RANGE[0].toFixed(2)}, g.g * halfSide * ${((PATCH_FAR * (PATCH_SIDE - 2)) / PATCH_SIDE).toFixed(5)});
}
`;

interface Row { id: string; patch: FloorPatch | null; sent: boolean }

export class GroundRows {
  readonly texture: THREE.DataTexture;
  private readonly metre: number;
  private readonly floor: FloorTest;
  private readonly wall: WallTest;
  private readonly rows: Row[] = Array.from({ length: MAX_ROWS }, () => ({ id: '', patch: null, sent: true }));
  private next = 0;

  /** `floor` e `wall` em metros. */
  constructor(metre: number, floor: FloorTest, wall: WallTest) {
    this.metre = metre;
    this.floor = floor;
    this.wall = wall;
    this.texture = new THREE.DataTexture(new Uint8Array(PATCH_SIDE * PATCH_SIDE * MAX_ROWS * 4), PATCH_SIDE, PATCH_SIDE * MAX_ROWS);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Linha da mancha `id`, pedida pela primeira vez se preciso. `at` é o chão, na cena; `reach` em metros. */
  ask(id: string, at: THREE.Vector3Like, reach: number): number {
    const known = this.rows.findIndex((r) => r.id === id);
    if (known >= 0) return known;
    const slot = this.next;
    this.next = (this.next + 1) % MAX_ROWS;
    const k = 1 / this.metre;
    this.rows[slot] = { id, patch: new FloorPatch(this.floor, this.wall, { x: at.x * k, y: at.y * k, z: at.z * k }, reach), sent: false };
    return slot;
  }

  /** A conta da linha já terminou? */
  done(slot: number): boolean { return this.rows[slot].patch?.done === true; }

  /** O piso da linha, com a conta terminada. */
  ready(slot: number): FloorPatch {
    const row = this.rows[slot];
    const patch = row.patch!;
    if (!patch.done) patch.run();
    if (!row.sent) {
      (this.texture.image.data as Uint8Array).set(patch.bytes, slot * PATCH_SIDE * PATCH_SIDE * 4);
      this.texture.needsUpdate = true;
      row.sent = true;
    }
    return patch;
  }

  /** Adianta as contas pedidas com antecedência. */
  work(late: () => boolean): void {
    for (const r of this.rows) if (r.patch && !r.patch.done && !r.patch.run(late)) return;
  }

  reset(): void {
    for (const r of this.rows) { r.id = ''; r.patch = null; r.sent = true; }
    this.next = 0;
  }

  dispose(): void { this.texture.dispose(); }
}
