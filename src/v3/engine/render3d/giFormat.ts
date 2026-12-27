// Formato de <mapa>_gi.bin: luz global assada por scripts/bake-light. Cabeçalho em JSON e vetores em sequência, tudo em gzip.
// O atlas de luz vai à parte, em <mapa>_gi.webp.

export const GI_VERSION = 1;

export interface GiData {
  /** Assinatura da malha que foi assada: outra malha não usa esta luz. */
  hash: number;
  atlas: { width: number; height: number; scale: number };
  /** Grade de luz para quem se move e para os objetos soltos. */
  grid: { size: [number, number, number]; min: [number, number, number]; cell: number; scale: number };
  /** Oito números por retalho: u = dot(p, A) + a, v = dot(p, B) + b, em texels do atlas. */
  frame: Float32Array;
  /** Retalho da frente e do verso de cada triângulo da malha, mais 1; 0 = lado que nunca aparece. */
  of: Uint32Array;
  /** rgb = luz média que chega no ponto; a = quanto do céu se vê dali. */
  light: Uint8Array;
  /** xyz = de onde ela vem (0,5 = nenhum lado); a = 1 se o sol bate ali. */
  way: Uint8Array;
  /** Luz por vértice das peças modeladas, rgb de um byte, na ordem em que a cena as cria. */
  parts: Uint8Array;
}

/** A luz é guardada na raiz de 2,2: o olho percebe melhor o escuro, e o byte também. */
export const GI_GAMMA = 2.2;

const ARRAYS = [['frame', Float32Array], ['of', Uint32Array], ['light', Uint8Array], ['way', Uint8Array], ['parts', Uint8Array]] as const;
type Key = (typeof ARRAYS)[number][0];

export function packGi(data: GiData): Uint8Array {
  const { hash, atlas, grid } = data;
  const sizes = Object.fromEntries(ARRAYS.map(([key]) => [key, data[key].length]));
  const head = new TextEncoder().encode(JSON.stringify({ version: GI_VERSION, hash, atlas, grid, sizes }));
  const lead = 4 + Math.ceil(head.length / 4) * 4;
  const out = new Uint8Array(lead + ARRAYS.reduce((sum, [key]) => sum + data[key].byteLength, 0));
  out.fill(32, 4, lead);
  new DataView(out.buffer).setUint32(0, lead - 4, true);
  out.set(head, 4);
  let at = lead;
  for (const [key] of ARRAYS) {
    const a = data[key];
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    at += a.byteLength;
  }
  return out;
}

export function unpackGi(buffer: ArrayBuffer): GiData {
  const lead = new DataView(buffer).getUint32(0, true);
  const { version, sizes, ...head } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, lead))) as Omit<GiData, Key> & { version: number; sizes: Record<Key, number> };
  if (version !== GI_VERSION) throw new Error(`Luz assada na versão ${version}, esperada ${GI_VERSION}.`);
  let at = 4 + lead;
  const arrays = Object.fromEntries(ARRAYS.map(([key, Type]) => {
    const a = new Type(buffer, at, sizes[key]);
    at += a.byteLength;
    return [key, a];
  })) as Pick<GiData, Key>;
  return { ...head, ...arrays };
}

/** Assinatura curta de um arquivo de malha. */
export function meshHash(buffer: ArrayBuffer): number {
  const words = new Uint32Array(buffer, 0, buffer.byteLength >> 2);
  let h = 2166136261;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 16777619);
  return h >>> 0;
}
