// Grava uma malha com esqueleto no formato MDL v10 (GoldSrc), com até quatro pesos por vértice, extensão que o Xash3D lê.
// O arquivo não leva animação: a pose chega pronta, osso a osso, a cada quadro (protocol.ts).

export interface MdlMesh {
  /** Nome da textura, sem extensão. A imagem de verdade vai em materials/<modelo>/<nome>.tga. */
  texture: string;
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  /** v de cima para baixo, como no glTF. */
  uv: ArrayLike<number>;
  index: ArrayLike<number>;
  /** Quatro por vértice. */
  skinIndex: ArrayLike<number>;
  skinWeight: ArrayLike<number>;
}

const HEADER = 244;
const BONE = 112;
const TEXTURE = 80;
const BODYPART = 76;
const MODEL = 112;
const MESH = 20;
const SEQUENCE = 176;
const GROUP = 104;
/** Tem peso por vértice, e a matriz extra por osso que o motor exige junto. */
const HAS_WEIGHTS = 0xc0000000;
const BONE_INFO = 128;
const UV_HALF_FLOAT = 0x80000000;
const SKIN_SIZE = 8;

const scratch = new Float32Array(1);
const bits = new Uint32Array(scratch.buffer);
/** Meio float: é assim que o motor lê UV quando a textura tem a marca. */
export function halfFloat(value: number): number {
  scratch[0] = value;
  const x = bits[0];
  const sign = (x >>> 16) & 0x8000;
  const exponent = ((x >>> 23) & 0xff) - 112;
  if (exponent <= 0) return sign;
  if (exponent >= 31) return sign | 0x7bff;
  return sign | (exponent << 10) | ((x >>> 13) & 0x3ff);
}

/** O motor junta cada peça num vetor de 16384 vértices, três por triângulo, sem conferir se coube: passar disso derruba a aba. */
export const MAX_TRIANGLES = 5000;

/** Uma peça grande vira várias, cada uma só com os vértices que usa. */
export function splitMesh(mesh: MdlMesh): MdlMesh[] {
  const parts: MdlMesh[] = [];
  for (let from = 0; from < mesh.index.length; from += MAX_TRIANGLES * 3) {
    const slice = Array.from({ length: Math.min(MAX_TRIANGLES * 3, mesh.index.length - from) }, (_, i) => mesh.index[from + i]);
    const used = [...new Set(slice)];
    const place = new Map(used.map((v, i) => [v, i]));
    const pick = (list: ArrayLike<number>, size: number) => Float32Array.from({ length: used.length * size }, (_, i) => list[used[(i / size) | 0] * size + (i % size)]);
    parts.push({
      texture: mesh.texture, position: pick(mesh.position, 3), normal: pick(mesh.normal, 3), uv: pick(mesh.uv, 2),
      skinIndex: pick(mesh.skinIndex, 4), skinWeight: pick(mesh.skinWeight, 4), index: slice.map((v) => place.get(v)!),
    });
  }
  return parts;
}

export function writeMdl(name: string, bones: number, meshes: readonly MdlMesh[], scale: number): Uint8Array {
  if (bones > 128) throw new Error(`${name}: ${bones} ossos, o motor aceita 128`);
  const parts = meshes.flatMap(splitMesh);
  if (parts.length > 32) throw new Error(`${name}: ${parts.length} peças, o motor aceita 32`);
  const skins = [...new Set(parts.map((p) => p.texture))];
  const align = (n: number) => (n + 3) & ~3;
  // A informação extra vem colada nos ossos.
  let size = HEADER + bones * (BONE + BONE_INFO);
  const take = (n: number) => { const o = size; size = align(size + n); return o; };
  const sequence = take(SEQUENCE);
  const group = take(GROUP);
  const textures = take(skins.length * TEXTURE);
  const refs = take(skins.length * 2);
  const bodies = take(parts.length * BODYPART);
  const at = parts.map((p) => {
    const count = p.position.length / 3;
    return { count, model: take(MODEL), mesh: take(MESH), info: take(count), weights: take(count * 8), verts: take(count * 12), norms: take(count * 12), commands: take((p.index.length / 3) * 26 + 2) };
  });
  const anim = take(bones * 12);
  const pixels = take(skins.length * (SKIN_SIZE * SKIN_SIZE + 768));
  const file = new Uint8Array(size);
  const view = new DataView(file.buffer);
  const i32 = (o: number, ...values: number[]) => values.forEach((v, k) => view.setInt32(o + k * 4, v | 0, true));
  const f32 = (o: number, ...values: number[]) => values.forEach((v, k) => view.setFloat32(o + k * 4, v, true));
  const text = (o: number, value: string, room: number) => { for (let k = 0; k < Math.min(room - 1, value.length); k++) file[o + k] = value.charCodeAt(k); };

  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  parts.forEach((m, part) => {
    const to = at[part];
    for (let v = 0; v < to.count; v++) {
      // Os ossos usados vêm primeiro, do mais forte ao mais fraco; o motor conta até achar -1.
      const used = [0, 1, 2, 3].filter((w) => m.skinWeight[v * 4 + w] > 0.004).sort((a, b) => m.skinWeight[v * 4 + b] - m.skinWeight[v * 4 + a]);
      const total = used.reduce((sum, w) => sum + m.skinWeight[v * 4 + w], 0) || 1;
      // A soma fecha em 255 exato: os ossos vêm em posição de mundo, e 1/255 a mais joga o vértice vários palmos longe.
      const share = used.map((w) => Math.floor((m.skinWeight[v * 4 + w] / total) * 255));
      if (share.length) share[0] += 255 - share.reduce((sum, n) => sum + n, 0);
      for (let w = 0; w < 4; w++) {
        file[to.weights + v * 8 + w] = share[w] ?? 0;
        view.setInt8(to.weights + v * 8 + 4 + w, used[w] === undefined ? -1 : m.skinIndex[v * 4 + used[w]]);
      }
      if (!used.length) { file[to.weights + v * 8] = 255; view.setInt8(to.weights + v * 8 + 4, 0); }
      file[to.info + v] = used.length ? m.skinIndex[v * 4 + used[0]] : 0;
      for (let a = 0; a < 3; a++) {
        const p = m.position[v * 3 + a] * scale;
        lo[a] = Math.min(lo[a], p);
        hi[a] = Math.max(hi[a], p);
        view.setFloat32(to.verts + v * 12 + a * 4, p, true);
        view.setFloat32(to.norms + v * 12 + a * 4, m.normal[v * 3 + a], true);
      }
    }
    let o = to.commands;
    for (let t = 0; t < m.index.length; t += 3) {
      view.setInt16(o, 3, true);
      o += 2;
      // O motor lê o triângulo em sentido horário.
      for (const corner of [0, 2, 1]) {
        const v = m.index[t + corner];
        view.setInt16(o, v, true);
        view.setInt16(o + 2, v, true);
        view.setUint16(o + 4, halfFloat(m.uv[v * 2]), true);
        view.setUint16(o + 6, halfFloat(m.uv[v * 2 + 1]), true);
        o += 8;
      }
    }
    i32(to.mesh, m.index.length / 3, to.commands, skins.indexOf(m.texture), to.count, 0);
    text(to.model, `peca${part}`, 64);
    i32(to.model + 72, 1, to.mesh, to.count, to.info, to.verts, to.count, to.info, to.norms, to.weights, to.weights);
    text(bodies + part * BODYPART, `peca${part}`, 64);
    i32(bodies + part * BODYPART + 64, 1, 1, to.model);
  });
  skins.forEach((skin, k) => {
    const image = pixels + k * (SKIN_SIZE * SKIN_SIZE + 768);
    text(textures + k * TEXTURE, `${skin}.bmp`, 64);
    i32(textures + k * TEXTURE + 64, UV_HALF_FLOAT, SKIN_SIZE, SKIN_SIZE, image);
    file.fill(128, image + SKIN_SIZE * SKIN_SIZE, image + SKIN_SIZE * SKIN_SIZE + 768);
    view.setInt16(refs + k * 2, k, true);
  });

  view.setUint32(0, 0x54534449, true);
  i32(4, 10);
  text(8, name, 64);
  i32(72, size);
  f32(88, ...lo, ...hi, ...lo, ...hi);
  view.setUint32(136, HAS_WEIGHTS, true);
  i32(140, bones, HEADER, 0, HEADER, 0, HEADER, 1, sequence, 1, group, skins.length, textures, pixels, skins.length, 1, refs, parts.length, bodies, 0, HEADER);
  for (let b = 0; b < bones; b++) {
    const o = HEADER + b * BONE;
    text(o, `b${b}`, 32);
    i32(o + 32, -1, 0, -1, -1, -1, -1, -1, -1);
    f32(o + 88, 1, 1, 1, 1, 1, 1);
    // Pose de repouso neutra: a matriz que a página manda já é a completa.
    f32(HEADER + bones * BONE + b * BONE_INFO, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0);
  }
  text(sequence, 'pose', 32);
  f32(sequence + 32, 30);
  i32(sequence + 56, 1);
  f32(sequence + 96, ...lo, ...hi);
  i32(sequence + 120, 1, anim);
  text(group, 'default', 32);
  return file;
}
