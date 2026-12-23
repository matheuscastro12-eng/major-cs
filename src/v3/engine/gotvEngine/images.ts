// Imagens que a engine lê do disco dela: TGA de 24 bits montado das fotos CC0 que o GOTV já usa.
import * as THREE from 'three';
import type { MapId } from '../../types.ts';
import type { Skin } from '../render3d/mapSkins.ts';
import { PBR_INFO } from '../render3d/textures.ts';
import type { EngineFile } from './engine.ts';
import { mapPaints } from './paints.ts';

/** TGA sem compressão, de cima para baixo. `rgba` com quatro bytes por pixel. */
export function tga(width: number, height: number, rgba: ArrayLike<number>): Uint8Array {
  const file = new Uint8Array(18 + width * height * 3);
  file[2] = 2;
  file[12] = width & 255;
  file[13] = width >> 8;
  file[14] = height & 255;
  file[15] = height >> 8;
  file[16] = 24;
  file[17] = 0x20;
  for (let i = 0, o = 18; i < width * height * 4; i += 4) {
    file[o++] = rgba[i + 2];
    file[o++] = rgba[i + 1];
    file[o++] = rgba[i];
  }
  return file;
}

const toLinear = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055))));

/**
 * A mesma conta de cor do shader do GOTV (readSkin em environment.ts), feita uma vez por pixel. A engine não tem mapa de
 * normal: o relevo entra como sombra leve na própria cor.
 */
export function paintSkin(skin: Skin, photo: Uint8ClampedArray, relief: Uint8ClampedArray | null, out: Uint8ClampedArray): void {
  const info = PBR_INFO[skin.photo];
  const color = new THREE.Color(skin.color);
  const [cr, cg, cb] = [color.r, color.g, color.b];
  const own = skin.own ?? 0.4;
  const contrast = skin.contrast ?? 1;
  for (let i = 0; i < photo.length; i += 4) {
    let r = 1 + (toLinear[photo[i]] / info.mean[0] - 1) * contrast;
    let g = 1 + (toLinear[photo[i + 1]] / info.mean[1] - 1) * contrast;
    let b = 1 + (toLinear[photo[i + 2]] / info.mean[2] - 1) * contrast;
    const tone = Math.min(2.4, (r + g + b) / 3);
    r = tone + (Math.min(r, 2.6) - tone) * own;
    g = tone + (Math.min(g, 2.6) - tone) * own;
    b = tone + (Math.min(b, 2.6) - tone) * own;
    let shade = 1;
    if (relief) shade = Math.max(0.35, 1 + ((relief[i] - 128) * 0.45 + (128 - relief[i + 1]) * 0.7) / 128);
    out[i] = toByte(cr * r * shade);
    out[i + 1] = toByte(cg * g * shade);
    out[i + 2] = toByte(cb * b * shade);
    out[i + 3] = 255;
  }
}

async function pixelsOf(url: string, size: number): Promise<ImageData | null> {
  try {
    const response = await fetch(url);
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return null;
    const bitmap = await createImageBitmap(await response.blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, size, size);
  } catch {
    return null;
  }
}

/** As texturas do mapa, com o nome que build-map.ts gravou no BSP. */
export async function mapTextures(mapId: MapId, size: number): Promise<EngineFile[]> {
  const base = `${import.meta.env.BASE_URL}textures/pbr/`;
  const files = await Promise.all(mapPaints(mapId).map(async ({ file, skin }): Promise<EngineFile | null> => {
    const [photo, relief] = await Promise.all([pixelsOf(`${base}${skin.photo}/diff.webp`, size), pixelsOf(`${base}${skin.photo}/nra.webp`, size)]);
    if (!photo) return null;
    const out = new Uint8ClampedArray(photo.data.length);
    paintSkin(skin, photo.data, relief?.data ?? null, out);
    return { path: `materials/common/${file}.tga`, data: tga(size, size, out) };
  }));
  return files.filter((f): f is EngineFile => f !== null);
}

const FACES: [name: string, right: [number, number, number], up: [number, number, number]][] = [
  // Eixos da engine: [direita, cima] de quem olha cada lado do cubo, na ordem do GoldSrc.
  ['rt', [0, -1, 0], [0, 0, 1]], ['lf', [0, 1, 0], [0, 0, 1]], ['bk', [1, 0, 0], [0, 0, 1]],
  ['ft', [-1, 0, 0], [0, 0, 1]], ['up', [0, -1, 0], [-1, 0, 0]], ['dn', [0, -1, 0], [1, 0, 0]],
];

/** Fotografa a cena de `eye` em volta e entrega o céu da engine: seis lados de um cubo, com o horizonte junto. */
export function skybox(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.Vector3, name: string, size: number): EngineFile[] {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 2000);
  const scenic = ([x, y, z]: [number, number, number]) => new THREE.Vector3(x, z, -y);
  const before = renderer.getSize(new THREE.Vector2());
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  const gl = renderer.getContext();
  const raw = new Uint8Array(size * size * 4);
  const files = FACES.map(([suffix, r, u]) => {
    const [right, up] = [scenic(r), scenic(u)];
    camera.position.copy(eye);
    camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, new THREE.Vector3().crossVectors(right, up)));
    camera.updateMatrixWorld();
    renderer.clear();
    renderer.render(scene, camera);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    // A leitura vem de baixo para cima.
    const rows = new Uint8Array(raw.length);
    for (let y = 0; y < size; y++) rows.set(raw.subarray(y * size * 4, (y + 1) * size * 4), (size - 1 - y) * size * 4);
    return { path: `gfx/env/${name}${suffix}.tga`, data: tga(size, size, rows) };
  });
  renderer.setPixelRatio(ratio);
  renderer.setSize(before.x, before.y, false);
  return files;
}
