// Formato de <mapa>_dress.bin: as peças modeladas do cenário, já com a luz assada por vértice, em blocos para o corte de câmera.
// Escreve scripts/bake-light, lê dressing/scene.ts. Cabeçalho em JSON e vetores em sequência, tudo em gzip. Antes do gzip cada
// número vira a diferença para o do vértice anterior e os bytes se separam por componente: sai com metade do tamanho.
import { FINISH_NAMES } from './finishes.ts';
import type { KitMesh } from './kit.ts';

export const DRESS_VERSION = 2;
/** UV vai até ±64 m, em passos de 2 mm. */
export const UV_SPAN = 64;
/** Balanço ao vento que o número cheio vale, em metros. */
export const SWAY_SPAN = 0.25;
/** Acabamento das cartas de folha: elas ficam em blocos só delas, porque o recorte pede outro material. */
export const SPRAY_ID = FINISH_NAMES.indexOf('spray');

export interface DressChunk {
  /** Canto de menor coordenada e lado do cubo que contém o bloco: a posição é guardada em 16 bits dentro dele. */
  min: [number, number, number];
  span: number;
  /** Primeiro vértice e quantos; primeiro índice, quantos, e quantos desses bastam de longe (as partes grandes vêm antes). */
  vertex: number;
  vertices: number;
  index: number;
  indices: number;
  far: number;
}

/** Nível do terreno: grade de alturas que continua o piso de fora do mapa sem furar o que se desenha. */
export interface GroundGrid {
  /** Canto (x, z), lado da casa e quantas casas em x e z. */
  min: [number, number];
  cell: number;
  size: [number, number];
  y: number[];
  /** '1' onde há teto, '2' em salão com o piso bem abaixo do pátio: ali quem faz o chão é o mapa e os remendos dele. */
  covered: string;
}

export interface DressData {
  /** Assinatura da malha do mapa para a qual isto foi montado. */
  hash: number;
  /** Luz: o byte 255 vale isto. */
  scale: number;
  /** A cidade em volta já vem aqui: a cena não monta o horizonte simples. */
  vista?: boolean;
  ground?: GroundGrid;
  chunks: DressChunk[];
  /** x, y, z no cubo do bloco e balanço ao vento, 16 bits cada. */
  position: Uint16Array;
  /** Normal em três bytes; o quarto está livre. */
  normal: Int8Array;
  uv: Int16Array;
  /** Cor na raiz de 2,2 e o acabamento (ordem de FINISHES) no quarto byte. */
  color: Uint8Array;
  /** Luz que chega, na raiz de 2,2, e quanto do céu se vê. */
  light: Uint8Array;
  /** Índices dentro do bloco. */
  index: Uint32Array;
}

/** Vetor, tipo e quantos números por vértice. */
const ARRAYS = [['position', Uint16Array, 4], ['uv', Int16Array, 2], ['normal', Int8Array, 4], ['color', Uint8Array, 4], ['light', Uint8Array, 4]] as const;
type Key = (typeof ARRAYS)[number][0];

/** Diferença com sinal em número pequeno: 0, -1, 1, -2, 2... */
const zig = (d: number, bits: 8 | 16) => { const s = bits === 8 ? (d << 24) >> 24 : (d << 16) >> 16; return s < 0 ? -s * 2 - 1 : s * 2; };
const zag = (z: number) => (z & 1 ? -((z + 1) >> 1) : z >> 1);

function weave(a: Uint16Array | Int16Array | Int8Array | Uint8Array, size: number): Uint8Array {
  const wide = a.BYTES_PER_ELEMENT;
  const n = a.length / size;
  const out = new Uint8Array(a.length * wide);
  for (let c = 0; c < size; c++) {
    let last = 0;
    const at = c * n * wide;
    for (let i = 0; i < n; i++) {
      const v = a[i * size + c];
      const z = zig(v - last, wide === 1 ? 8 : 16);
      out[at + i] = z & 255;
      if (wide === 2) out[at + n + i] = z >> 8;
      last = v;
    }
  }
  return out;
}

function unweave<T extends Uint16Array | Int16Array | Int8Array | Uint8Array>(bytes: Uint8Array, out: T, size: number): T {
  const wide = out.BYTES_PER_ELEMENT;
  const n = out.length / size;
  for (let c = 0; c < size; c++) {
    let last = 0;
    const at = c * n * wide;
    for (let i = 0; i < n; i++) {
      out[i * size + c] = last + zag(wide === 2 ? bytes[at + i] | (bytes[at + n + i] << 8) : bytes[at + i]);
      // Lê de volta: o vetor já deu a volta no limite do tipo.
      last = out[i * size + c];
    }
  }
  return out;
}

/** Índice contado para trás do próximo vértice novo: quase tudo vira 0, 1, 2. Três planos de bytes. */
function codeIndex(index: Uint32Array, chunks: DressChunk[]): Uint8Array {
  const out = new Uint8Array(index.length * 3);
  for (const c of chunks) {
    let next = 0;
    for (let i = c.index; i < c.index + c.indices; i++) {
      const back = next - index[i];
      if (!back) next++;
      for (let k = 0; k < 3; k++) out[i + index.length * k] = (back >> (8 * k)) & 255;
    }
  }
  return out;
}

function readIndex(bytes: Uint8Array, chunks: DressChunk[]): Uint32Array {
  const n = bytes.length / 3;
  const out = new Uint32Array(n);
  for (const c of chunks) {
    let next = 0;
    for (let i = c.index; i < c.index + c.indices; i++) {
      const back = bytes[i] | (bytes[i + n] << 8) | (bytes[i + n * 2] << 16);
      out[i] = next - back;
      if (!back) next++;
    }
  }
  return out;
}

export function packDress(data: DressData): Uint8Array {
  const { hash, scale, vista, ground, chunks } = data;
  const sizes = { ...Object.fromEntries(ARRAYS.map(([key]) => [key, data[key].length])), index: data.index.length };
  const head = new TextEncoder().encode(JSON.stringify({ version: DRESS_VERSION, hash, scale, vista, ground, chunks, sizes }));
  const parts = [codeIndex(data.index, chunks), ...ARRAYS.map(([key, , size]) => weave(data[key], size))];
  const out = new Uint8Array(4 + head.length + parts.reduce((sum, p) => sum + p.length, 0));
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function unpackDress(buffer: ArrayBuffer): DressData {
  const lead = new DataView(buffer).getUint32(0, true);
  const { version, sizes, ...head } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, lead))) as Omit<DressData, Key | 'index'> & { version: number; sizes: Record<Key | 'index', number> };
  if (version !== DRESS_VERSION) throw new Error(`Cenário na versão ${version}, esperada ${DRESS_VERSION}.`);
  let at = 4 + lead;
  const take = (length: number) => new Uint8Array(buffer, (at += length) - length, length);
  const index = readIndex(take(sizes.index * 3), head.chunks);
  const arrays = Object.fromEntries(ARRAYS.map(([key, Type, size]) => {
    const out = new Type(sizes[key]);
    return [key, unweave(take(out.byteLength), out, size)];
  })) as Pick<DressData, Key>;
  return { ...head, ...arrays, index };
}

/** Partes maiores que isto (metros) aparecem de longe; o resto (prego, maçaneta) só de perto. */
const FAR_PART = 0.45;

/**
 * Funde os vértices iguais, separa em blocos de `side` unidades e põe as partes grandes na frente.
 * `light` é linear, três por vértice de `mesh`; `scale` é a luz que vira 255. Fora do mapa (`outside`) o bloco é quatro
 * vezes maior: ali tudo está longe e o que pesa é a quantidade de chamadas.
 */
export function buildDress(mesh: KitMesh, light: Float32Array, sky: Float32Array, hash: number, scale: number, side: number, metre: number, outside?: (x: number, z: number) => boolean): DressData {
  const n = mesh.position.length / 3;
  const encode = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2));
  // Partes: vértices ligados por triângulo.
  const parent = Uint32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // O mesmo lugar é a mesma parte, mesmo com normal diferente.
  const spot = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(mesh.position[i * 3] * 2000)},${Math.round(mesh.position[i * 3 + 1] * 2000)},${Math.round(mesh.position[i * 3 + 2] * 2000)}`;
    const other = spot.get(key);
    if (other === undefined) spot.set(key, i); else parent[find(i)] = find(other);
  }
  for (let t = 0; t < mesh.index.length; t += 3) {
    parent[find(mesh.index[t + 1])] = find(mesh.index[t]);
    parent[find(mesh.index[t + 2])] = find(mesh.index[t]);
  }
  const box = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let b = box.get(root);
    if (!b) box.set(root, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let k = 0; k < 3; k++) {
      b[k] = Math.min(b[k], mesh.position[i * 3 + k]);
      b[k + 3] = Math.max(b[k + 3], mesh.position[i * 3 + k]);
    }
  }
  const big = (i: number) => { const b = box.get(find(i))!; return Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > FAR_PART * metre; };
  // Cada parte vai inteira para o bloco do seu centro.
  const cells = new Map<string, number[][]>();
  for (let t = 0; t < mesh.index.length; t += 3) {
    const b = box.get(find(mesh.index[t]))!;
    const [x, z] = [(b[0] + b[3]) / 2, (b[2] + b[5]) / 2];
    const wide = outside?.(x, z) ? 4 : 1;
    const key = `${mesh.finish[mesh.index[t]] === SPRAY_ID ? 'folha' : ''}${wide},${Math.floor(x / side / wide)},${Math.floor(z / side / wide)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, c = [[], []]);
    c[big(mesh.index[t]) ? 0 : 1].push(mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]);
  }
  const chunks: DressChunk[] = [];
  const out = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], light: [] as number[], index: [] as number[] };
  for (const [large, small] of cells.values()) {
    const all = [...large, ...small];
    const lo = [0, 1, 2].map((k) => all.reduce((m, i) => Math.min(m, mesh.position[i * 3 + k]), Infinity)) as [number, number, number];
    const hi = [0, 1, 2].map((k) => all.reduce((m, i) => Math.max(m, mesh.position[i * 3 + k]), -Infinity));
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-3);
    const chunk: DressChunk = { min: lo, span, vertex: out.position.length / 4, vertices: 0, index: out.index.length, indices: all.length, far: large.length };
    const known = new Map<string, number>();
    for (const i of all) {
      const row = [
        ...[0, 1, 2].map((k) => Math.round(((mesh.position[i * 3 + k] - lo[k]) / span) * 65535)), Math.round(Math.min(1, (mesh.sway?.[i] ?? 0) / SWAY_SPAN) * 65535),
        ...[0, 1, 2].map((k) => Math.round(mesh.normal[i * 3 + k] * 127)), 0,
        ...[0, 1].map((k) => { const v = mesh.uv[i * 2 + k]; return Math.round((v - Math.round(v / UV_SPAN / 2) * UV_SPAN * 2) / UV_SPAN * 32767); }),
        ...[0, 1, 2].map((k) => encode(mesh.color[i * 3 + k])), mesh.finish[i],
        ...[0, 1, 2].map((k) => encode(light[i * 3 + k] / scale)), Math.round(255 * Math.min(1, sky[i])),
      ];
      const key = row.slice(0, 14).join();
      let v = known.get(key);
      if (v === undefined) {
        known.set(key, v = known.size);
        out.position.push(...row.slice(0, 4));
        out.normal.push(...row.slice(4, 8));
        out.uv.push(...row.slice(8, 10));
        out.color.push(...row.slice(10, 14));
        out.light.push(...row.slice(14, 18));
      }
      out.index.push(v);
    }
    chunk.vertices = known.size;
    chunks.push(chunk);
  }
  return {
    hash, scale, chunks, position: Uint16Array.from(out.position), normal: Int8Array.from(out.normal), uv: Int16Array.from(out.uv),
    color: Uint8Array.from(out.color), light: Uint8Array.from(out.light), index: Uint32Array.from(out.index),
  };
}
