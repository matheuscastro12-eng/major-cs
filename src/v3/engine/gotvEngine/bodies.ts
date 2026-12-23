// Transforma os corpos do GOTV (malha com esqueleto do three) em modelos da engine.
import * as THREE from 'three';
import type { EngineFile } from './engine.ts';
import { tga } from './images.ts';
import { writeMdl } from './mdl.ts';

/** Cor por vértice vira uma textura de um pixel por cor, e o UV aponta para ela. */
export function paletteOf(color: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): { uv: Float32Array; rgba: Uint8ClampedArray; size: number } {
  const known = new Map<string, number>();
  const at = new Uint16Array(color.count);
  const list: THREE.Color[] = [];
  for (let i = 0; i < color.count; i++) {
    const c = new THREE.Color(color.getX(i), color.getY(i), color.getZ(i));
    const key = c.getHexString();
    let k = known.get(key);
    if (k === undefined) { known.set(key, k = list.length); list.push(c); }
    at[i] = k;
  }
  // Bloco de 4 pixels por cor: o mipmap não mistura uma com a outra de perto.
  const cells = Math.max(1, 2 ** Math.ceil(Math.log2(Math.sqrt(list.length))));
  const size = cells * 4;
  const rgba = new Uint8ClampedArray(size * size * 4).fill(255);
  list.forEach((c, k) => {
    const [r, g, b] = c.getHexString().match(/../g)!.map((h) => parseInt(h, 16));
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) rgba.set([r, g, b, 255], (((k / cells) | 0) * 4 + y) * size * 4 + ((k % cells) * 4 + x) * 4);
  });
  const uv = new Float32Array(color.count * 2);
  for (let i = 0; i < color.count; i++) {
    uv[i * 2] = ((at[i] % cells) + 0.5) / cells;
    uv[i * 2 + 1] = (((at[i] / cells) | 0) + 0.5) / cells;
  }
  return { uv, rgba, size };
}

/** A cor do material entra na foto: a engine só multiplica textura por luz. */
function photoOf(material: THREE.MeshStandardMaterial, gain: number): { data: Uint8ClampedArray; width: number; height: number } | null {
  const image = material.map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image?.width) return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const tint = [material.color.r, material.color.g, material.color.b].map((v) => (v * gain) ** (1 / 2.2));
  // O que passaria do branco é comprimido: fivela e cano claros continuam com forma.
  const soft = (v: number) => (v < 0.6 ? v : 0.6 + 0.4 * (1 - Math.exp((0.6 - v) / 0.4)));
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] = 255 * soft((data[i] / 255) * tint[i % 4]);
  return { data, width: canvas.width, height: canvas.height };
}

export function bodyFiles(name: string, mesh: THREE.SkinnedMesh, modelScale: number, gain = 1): EngineFile[] {
  const g = mesh.geometry;
  const material = mesh.material as THREE.MeshStandardMaterial;
  const color = material.vertexColors ? g.getAttribute('color') : undefined;
  let uv: ArrayLike<number>;
  let skin: Uint8Array;
  if (color) {
    const palette = paletteOf(color as THREE.BufferAttribute);
    uv = palette.uv;
    skin = tga(palette.size, palette.size, palette.rgba);
  } else {
    const photo = photoOf(material, gain);
    if (!photo) throw new Error(`${name}: corpo sem textura`);
    const map = g.getAttribute('uv');
    uv = Float32Array.from({ length: map.count * 2 }, (_, i) => (i % 2 ? map.getY(i >> 1) : map.getX(i >> 1)));
    skin = tga(photo.width, photo.height, photo.data);
  }
  const read = (key: string, size: number) => {
    const a = g.getAttribute(key);
    return Float32Array.from({ length: a.count * size }, (_, i) => a.getComponent((i / size) | 0, i % size));
  };
  const position = read('position', 3);
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: position.length / 3 }, (_, i) => i);
  // Só os vértices que os triângulos usam: a malha leve divide o arquivo com a cheia.
  const used = [...new Set(index)];
  const place = new Map(used.map((v, i) => [v, i]));
  const pick = (list: ArrayLike<number>, size: number) => Float32Array.from({ length: used.length * size }, (_, i) => list[used[(i / size) | 0] * size + (i % size)]);
  const double = material.side === THREE.DoubleSide;
  const triangles = index.map((v) => place.get(v)!);
  if (double) for (let t = 0; t < index.length; t += 3) triangles.push(triangles[t], triangles[t + 2], triangles[t + 1]);
  const mdl = writeMdl(name, mesh.skeleton.bones.length, [{
    texture: 'corpo', position: pick(position, 3), normal: pick(read('normal', 3), 3), uv: pick(uv, 2), index: triangles,
    skinIndex: pick(read('skinIndex', 4), 4), skinWeight: pick(read('skinWeight', 4), 4),
  }], modelScale);
  return [{ path: `models/${name}.mdl`, data: mdl }, { path: `materials/models/${name}/corpo.tga`, data: skin }];
}

const probe = new THREE.Matrix4();
/** O motor quer matriz só com giro e posição. A escala do esqueleto e a da cena para a engine (`scale`) vão na malha. */
export function bodyScale(mesh: THREE.SkinnedMesh, scale: number): number {
  return scale * Math.cbrt(Math.abs(skinMatrix(mesh, 0, probe).determinant()));
}

/** Do espaço da malha para a cena, para um osso: a conta que o shader de skinning do three faz. */
export function skinMatrix(mesh: THREE.SkinnedMesh, bone: number, out: THREE.Matrix4): THREE.Matrix4 {
  return out.multiplyMatrices(mesh.skeleton.bones[bone].matrixWorld, mesh.skeleton.boneInverses[bone]).multiply(mesh.bindMatrix);
}
