// O que quem joga enxerga: de cada metro de chão a que se chega andando, fotografa a malha com o número do triângulo no lugar
// da cor. O sorteio de raios (page.ts, "lados") mede quatro pontos por triângulo e deixava parede inteira de fora.
import * as THREE from 'three';
import { DIRS } from '../../src/v3/engine/cs/world.ts';
import type { WorldData } from '../../src/v3/engine/cs/worldFormat.ts';

/** Degrau que se sobe andando, em meios centímetros: o mesmo de scripts/bake-engine.ts. */
const STEP_UP = 94;
/** Pulo agachado do CS, em centímetros. */
const JUMP = 160;
/** Menor pedaço de chão que conta como lugar de jogo quando só o pulo leva até ele, em metros quadrados. */
const ROOM = 3;

/**
 * Casas em que se joga: aonde se chega andando dos callouts e, a um pulo dali, os pedaços grandes de chão, como a plataforma
 * do bomb A da Inferno. O resto são bolsões embaixo de piso e dentro de parede.
 */
export function playedCells({ anchors, col, gx, height, flags, links, cell, metre }: Pick<WorldData, 'anchors' | 'col' | 'gx' | 'height' | 'flags' | 'links' | 'cell' | 'metre'>): Uint8Array {
  const at = new Map<number, number[]>();
  col.forEach((v, c) => { const list = at.get(v); if (list) list.push(c); else at.set(v, [c]); });
  const played = new Uint8Array(col.length);
  /** Tudo a que se chega andando de `from`, fora o que `known` já tem. */
  const walkFrom = (from: Iterable<number>, known: Uint8Array): number[] => {
    const list = [...from];
    for (const c of list) known[c] = 1;
    for (let q = 0; q < list.length; q++) {
      // Só os quatro lados: pela quina se atravessaria a parede.
      for (const [a, b] of DIRS.slice(0, 4)) for (const o of at.get(col[list[q]] + a + b * gx) ?? []) {
        if (known[o] || Math.abs(height[o] - height[list[q]]) > STEP_UP) continue;
        known[o] = 1;
        list.push(o);
      }
    }
    return list;
  };
  walkFrom(anchors, played);
  // `tried` guarda também o que não serviu, para cada pedaço ser medido uma vez só.
  const tried = played.slice();
  for (let more = true; more;) {
    more = false;
    for (let k = 0; k < links.length; k += 3) {
      const [a, b] = [links[k], links[k + 1]];
      if (links[k + 2] > JUMP || played[a] === played[b] || (tried[a] && tried[b])) continue;
      const list = walkFrom([played[a] ? b : a], tried);
      const area = list.length * (cell / metre) ** 2;
      const low = list.filter((c) => flags[c]).length;
      const buried = list.filter((c) => at.get(col[c])!.some((o) => played[o] && height[o] > height[c])).length;
      if (area < ROOM || low > list.length / 2 || (buried > list.length / 2 && area < 10 * ROOM)) continue;
      for (const c of list) played[c] = 1;
      more = true;
    }
  }
  return played;
}

const FACES: [number, number, number, number, number, number][] = [
  [1, 0, 0, 0, 1, 0], [-1, 0, 0, 0, 1, 0], [0, 0, 1, 0, 1, 0], [0, 0, -1, 0, 1, 0], [0, 1, 0, 0, 0, 1], [0, -1, 0, 0, 0, 1],
];
/** Lado de cada foto e quantos olhos vão numa leitura da placa. */
const SIDE = 160;
const BATCH = 8;

/** O maior número de pixels que um olho só viu de cada lado de cada triângulo: dois por triângulo, frente e verso. `eyes` são x, y, z em fila. */
export function lookAround(renderer: THREE.WebGLRenderer, pos: Float32Array, hidden: ArrayLike<number>, eyes: number[]): Uint16Array {
  const kept: number[] = [];
  for (let t = 0; t < hidden.length; t++) if (!hidden[t]) kept.push(t);
  const position = new Float32Array(kept.length * 9);
  const id = new Float32Array(kept.length * 3);
  kept.forEach((t, i) => {
    position.set(pos.subarray(t * 9, t * 9 + 9), i * 9);
    id.fill(t + 1, i * 3, i * 3 + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aId', new THREE.BufferAttribute(id, 1));
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'attribute float aId; flat varying float vId; void main() { vId = aId; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    // Número em três bytes; o alfa diz de que lado: 1 frente, meio verso.
    fragmentShader: 'flat varying float vId; void main() { float n = floor(vId + 0.5); gl_FragColor = vec4(mod(n, 256.0), mod(floor(n / 256.0), 256.0), floor(n / 65536.0), gl_FrontFacing ? 255.0 : 128.0) / 255.0; }',
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene().add(mesh);

  const [w, h] = [SIDE * FACES.length, SIDE * BATCH];
  const target = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  const camera = new THREE.PerspectiveCamera(90, 1, 0.04, 600);
  const pixels = new Uint8Array(w * h * 4);
  const best = new Uint16Array((pos.length / 9) * 2);
  const count = new Uint16Array(best.length);
  const stamp = new Int32Array(best.length).fill(-1);
  const auto = renderer.autoClear;
  renderer.autoClear = false;
  const total = eyes.length / 3;
  for (let from = 0; from < total; from += BATCH) {
    target.viewport.set(0, 0, w, h);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    const many = Math.min(BATCH, total - from);
    for (let e = 0; e < many; e++) FACES.forEach(([fx, fy, fz, ux, uy, uz], f) => {
      const [x, y, z] = [0, 1, 2].map((k) => eyes[(from + e) * 3 + k]);
      target.viewport.set(f * SIDE, e * SIDE, SIDE, SIDE);
      renderer.setRenderTarget(target);
      camera.position.set(x, y, z);
      camera.up.set(ux, uy, uz);
      camera.lookAt(x + fx, y + fy, z + fz);
      camera.updateMatrixWorld();
      renderer.render(scene, camera);
    });
    renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    for (let e = 0; e < many; e++) for (let o = e * SIDE * w * 4; o < (e + 1) * SIDE * w * 4; o += 4) {
      const n = pixels[o] + pixels[o + 1] * 256 + pixels[o + 2] * 65536;
      if (!n) continue;
      const side = (n - 1) * 2 + (pixels[o + 3] > 200 ? 0 : 1);
      if (stamp[side] !== from + e) {
        stamp[side] = from + e;
        count[side] = 0;
      }
      if (++count[side] > best[side]) best[side] = count[side];
    }
  }
  renderer.setRenderTarget(null);
  renderer.autoClear = auto;
  for (const thing of [target, geometry, material]) thing.dispose();
  return best;
}
