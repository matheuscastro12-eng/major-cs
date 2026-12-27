// Luz global assada (scripts/bake-light) no lado do jogo: carrega, monta a malha com o atlas de luz e entrega os uniformes.
import * as THREE from 'three';
import { assetUrl } from '../../assets.ts';
import type { MapId } from '../../types.ts';
import { sceneSignal } from '../matchLoad.ts';
import { GI_GAMMA, meshHash, unpackGi } from './giFormat.ts';
import type { GiData } from './giFormat.ts';
import type { MapShape } from './navPaths.ts';

/** Triângulo que não entrou em plano nenhum (o mesmo valor de navPaths.ts, que importa este arquivo). */
const LOOSE = 65535;

export interface Gi {
  data: GiData;
  atlas: THREE.Texture;
  /** Curvatura no mesmo atlas: 0,5 = plano, escuro = canto que junta sujeira, claro = quina que gasta. */
  wear: THREE.Texture | null;
}

/** Imagem de dado (luz, curvatura): byte cru, sem perfil de cor nem mipmap. */
const dataTexture = async (response: Response): Promise<THREE.Texture> => {
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'none' });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
};
const FLAT = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
FLAT.needsUpdate = true;

/** Confere se a luz foi assada para esta malha. */
export function giFits(gi: Gi, mesh: ArrayBuffer): boolean {
  return meshHash(mesh) === gi.data.hash;
}

/** null sem os arquivos ou com versão velha: a cena cai na luz antiga, por volume. */
export async function loadGi(mapId: MapId): Promise<Gi | null> {
  const signal = sceneSignal();
  try {
    const [packed, image, bend] = await Promise.all(['_gi.bin', '_gi.webp', '_wear.webp'].map((file) => fetch(assetUrl(`maps3d/${mapId}${file}`), { signal })));
    const missing = (r: Response) => !r.ok || !r.body || r.headers.get('content-type')?.includes('text/html');
    if (missing(packed) || missing(image)) return null;
    const [raw, atlas, wear] = await Promise.all([
      new Response(packed.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
      dataTexture(image),
      missing(bend) ? null : dataTexture(bend),
    ]);
    return { data: unpackGi(raw), atlas, wear };
  } catch (error) {
    if (!signal.aborted) console.warn(`Sem a luz assada de ${mapId}:`, error);
    return null;
  }
}

export interface GiUniforms {
  /** 0 = sem luz assada: vale a antiga. */
  uGi: { value: number };
  uGiAtlas: { value: THREE.Texture | null };
  uGiAtlasScale: { value: number };
  uGiWear: { value: THREE.Texture };
  uGiLight: { value: THREE.Data3DTexture | null };
  uGiWay: { value: THREE.Data3DTexture | null };
  uGiMin: { value: THREE.Vector3 };
  uGiSpan: { value: THREE.Vector3 };
  uGiScale: { value: number };
  /** Luz do céu aberto, para o que fica fora da grade. */
  uGiOpen: { value: THREE.Vector3 };
}

const volume = (data: Uint8Array, [x, y, z]: readonly [number, number, number]): THREE.Data3DTexture => {
  const texture = new THREE.Data3DTexture(data as Uint8Array<ArrayBuffer>, x, y, z);
  texture.format = THREE.RGBAFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
};

export function createGiUniforms(gi: Gi | null | undefined): GiUniforms {
  const grid = gi?.data.grid;
  const open = new THREE.Vector3(0.2, 0.28, 0.4);
  if (gi && grid) {
    // Média da camada mais alta: lá em cima só há céu e o que o chão devolve.
    const [nx, ny, nz] = grid.size;
    open.set(0, 0, 0);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const o = (i + nx * (ny - 1 + ny * k)) * 4;
      const at = (f: number) => (gi.data.light[o + f] / 255) ** GI_GAMMA * grid.scale;
      open.add(new THREE.Vector3(at(0), at(1), at(2)));
    }
    open.divideScalar(nx * nz);
  }
  return {
    uGi: { value: gi ? 1 : 0 },
    uGiAtlas: { value: gi?.atlas ?? null },
    uGiAtlasScale: { value: gi?.data.atlas.scale ?? 1 },
    uGiWear: { value: gi?.wear ?? FLAT },
    uGiLight: { value: gi ? volume(gi.data.light, gi.data.grid.size) : null },
    uGiWay: { value: gi ? volume(gi.data.way, gi.data.grid.size) : null },
    uGiMin: { value: new THREE.Vector3(...(grid?.min ?? [0, 0, 0])) },
    uGiSpan: { value: new THREE.Vector3(...(grid ? grid.size.map((n) => n * grid.cell) as [number, number, number] : [1, 1, 1])) },
    uGiScale: { value: grid?.scale ?? 1 },
    uGiOpen: { value: open },
  };
}

export const GI_HEAD = /* glsl */ `
uniform float uGi;
uniform sampler2D uGiAtlas;
uniform float uGiAtlasScale;
uniform sampler2D uGiWear;
uniform highp sampler3D uGiLight;
uniform highp sampler3D uGiWay;
uniform vec3 uGiMin;
uniform vec3 uGiSpan;
uniform float uGiScale;
uniform vec3 uGiOpen;
#ifdef LIGHTMAP
varying vec2 vLm;
#endif
/** De onde vem a luz neste ponto (xyz) e o quanto o sol bate ali (w). */
vec4 giWay(vec3 p) {
  vec3 cell = (p - uGiMin) / uGiSpan;
  vec3 out3 = max(-cell, cell - 1.0);
  float away = clamp(max(out3.x, max(out3.y, out3.z)) * 12.0, 0.0, 1.0);
  vec4 way = texture(uGiWay, cell);
  return mix(vec4(way.xyz * 2.0 - 1.0, way.w), vec4(0.0, 0.3, 0.0, 1.0), away);
}
/** Luz que chega no ponto vinda de todos os lados (rgb) e quanto do céu se vê (a). */
vec4 giLight(vec3 p) {
  vec3 cell = (p - uGiMin) / uGiSpan;
  vec3 out3 = max(-cell, cell - 1.0);
  float away = clamp(max(out3.x, max(out3.y, out3.z)) * 12.0, 0.0, 1.0);
  vec4 l = texture(uGiLight, cell);
  return mix(vec4(pow(l.rgb, vec3(${GI_GAMMA.toFixed(1)})) * uGiScale, l.a), vec4(uGiOpen, 1.0), away);
}
/** Quanto uma face virada para n recebe, em relação à média. */
float giFacing(vec3 way, vec3 n) { return max(0.12, 1.0 + 2.0 * dot(way, n)); }
`;

/** Malha para a tela: só os lados que aparecem, cada um com a normal do plano e o endereço dele no atlas de luz. */
export function giGeometry(position: ArrayLike<number>, skin: ArrayLike<number>, shape: MapShape | null, data: Pick<GiData, 'of' | 'frame' | 'atlas'>, hidden?: (t: number) => boolean): THREE.BufferGeometry {
  const { of, frame, atlas } = data;
  const triangles = of.length / 2;
  let sides = 0;
  for (let i = 0; i < of.length; i++) if (of[i] && !hidden?.(i >> 1)) sides++;
  const p = new Float32Array(sides * 9);
  const n = new Int8Array(sides * 12);
  const s = new Float32Array(sides * 6);
  const uv = new Uint16Array(sides * 6);
  let at = 0;
  for (let t = 0; t < triangles; t++) {
    if (hidden?.(t)) continue;
    const o = t * 9;
    const [ux, uy, uz] = [position[o + 3] - position[o], position[o + 4] - position[o + 1], position[o + 5] - position[o + 2]];
    const [vx, vy, vz] = [position[o + 6] - position[o], position[o + 7] - position[o + 1], position[o + 8] - position[o + 2]];
    let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const plane = shape ? shape.of[t] : LOOSE;
    if (shape && plane !== LOOSE) {
      // Todo o plano usa a mesma normal, virada para o lado deste triângulo.
      const [a, b, c] = [shape.table[plane * 4], shape.table[plane * 4 + 1], shape.table[plane * 4 + 2]];
      const k = a * nx + b * ny + c * nz < 0 ? -1 : 1;
      [nx, ny, nz] = [a * k, b * k, c * k];
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    for (let side = 0; side < 2; side++) {
      const chart = of[t * 2 + side];
      if (!chart) continue;
      const f = (chart - 1) * 8;
      const k = (side ? -127 : 127) / l;
      for (let v = 0; v < 3; v++) {
        // O verso troca a ordem dos vértices: a face fica de frente para quem está daquele lado.
        const from = side && v ? 3 - v : v;
        const q = o + from * 3;
        const [x, y, z] = [position[q], position[q + 1], position[q + 2]];
        p.set([x, y, z], (at + v) * 3);
        n.set([nx * k, ny * k, nz * k], (at + v) * 4);
        s.set([skin[(t * 3 + from) * 2], skin[(t * 3 + from) * 2 + 1]], (at + v) * 2);
        uv[(at + v) * 2] = Math.round(((x * frame[f] + y * frame[f + 1] + z * frame[f + 2] + frame[f + 3]) / atlas.width) * 65535);
        uv[(at + v) * 2 + 1] = Math.round(((x * frame[f + 4] + y * frame[f + 5] + z * frame[f + 6] + frame[f + 7]) / atlas.height) * 65535);
      }
      at += 3;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(p, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(n, 4, true));
  geometry.setAttribute('aSkin', new THREE.BufferAttribute(s, 2));
  geometry.setAttribute('aLm', new THREE.BufferAttribute(uv, 2, true));
  return geometry;
}
