// Formato de <mapa>_engine.bin: cabeçalho em JSON e vetores em sequência, tudo em gzip. Escreve scripts/bake-engine.ts, lê world.ts.

export const WORLD_VERSION = 1;
/** Lado da célula de visão, em células da grade: 1,2 m. */
export const VIS_CELLS = 6;

/** Um ponto de guarda já escolhido: célula, peso e o que se vigia dali, em pares de célula e peso. */
export type BakedSpot = [cell: number, weight: number, watch: [cell: number, weight: number][], low?: number];

/** Granadas na ordem em que BakedThrow as numera. */
export const THROW_KINDS = ['smoke', 'flash', 'molotov', 'he'] as const;

/**
 * Um arremesso de verdade, tirado das demos do Major: o que é, de que lado (0 TR, 1 CT), quantas vezes por round, em que
 * segundos (quartis), se foi depois do plant, o pé, a corrida e o rumo dela, se foi no pulo, a mira, de onde a granada sai,
 * com que velocidade, quanto voa e onde abre.
 */
export type BakedThrow = [
  kind: number, side: number, share: number, t25: number, t75: number, after: number, x: number, y: number, z: number, run: number, dir: number, air: number,
  yaw: number, pitch: number, hx: number, hy: number, hz: number, vx: number, vy: number, vz: number, fly: number, px: number, py: number, pz: number,
];

export interface WorldData {
  /** Colunas da grade. */
  gx: number;
  gz: number;
  /** Quantas células de visão. */
  vis: number;
  /** Lado da célula, em unidades da cena. */
  cell: number;
  /** Unidades da cena por metro. */
  metre: number;
  /** Centro da célula 0,0 em x e z; em y, o zero das alturas. */
  origin: [number, number, number];
  /** Landmarks, na ordem de `zone` e `anchors`. */
  names: string[];
  /** Célula de cada landmark. */
  anchors: Uint32Array;
  /** Coluna de cada célula, em ordem crescente: x + gx * z. */
  col: Uint32Array;
  /** Altura do piso em meios centímetros. */
  height: Uint16Array;
  /** Folga até a parede, em centímetros. */
  room: Uint8Array;
  /** 1 = teto baixo, só agachado. */
  flags: Uint8Array;
  /** Um bit por vizinho (world.ts, DIRS): ali não há piso, mas também não há parede. */
  ledge: Uint8Array;
  /** Landmark mais perto a pé. */
  zone: Uint8Array;
  /** Célula de visão de cada célula. */
  visOf: Uint16Array;
  /** Quedas: [de cima, de baixo, altura em cm]. */
  links: Uint32Array;
  /** Metade de baixo da matriz de visão, um bit por par (a <= b): b(b+1)/2 + a. */
  sight: Uint8Array;
  /** Pontos de guarda por "callout|lado" (ground.ts). Escolher na hora custa segundos. */
  spots?: Record<string, BakedSpot[]>;
  /** Arremessos das demos, nos mapas que têm demo (scripts/bake-pro.ts). */
  throws?: BakedThrow[];
  /** Onde a C4 é plantada de verdade, por callout do bomb: cada célula aparece tantas vezes quanto foi usada. */
  plants?: Record<string, number[]>;
}

const ARRAYS = [
  ['anchors', Uint32Array], ['col', Uint32Array], ['links', Uint32Array], ['height', Uint16Array], ['visOf', Uint16Array],
  ['room', Uint8Array], ['flags', Uint8Array], ['ledge', Uint8Array], ['zone', Uint8Array], ['sight', Uint8Array],
] as const;
type ArrayKey = (typeof ARRAYS)[number][0];

export function packWorld(data: WorldData): Uint8Array {
  const { gx, gz, vis, cell, metre, origin, names, spots, throws, plants } = data;
  const sizes = Object.fromEntries(ARRAYS.map(([key]) => [key, data[key].length]));
  const head = new TextEncoder().encode(JSON.stringify({ version: WORLD_VERSION, gx, gz, vis, cell, metre, origin, names, sizes, spots, throws, plants }));
  // Cabeçalho completado até múltiplo de quatro: os vetores são lidos sem cópia.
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

export function unpackWorld(raw: Uint8Array): WorldData {
  // Cópia alinhada: quem chega do gzip pode começar em endereço ímpar.
  const buffer = raw.slice().buffer;
  const lead = new DataView(buffer).getUint32(0, true);
  const { version, sizes, ...head } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, lead))) as Omit<WorldData, ArrayKey> & { version: number; sizes: Record<ArrayKey, number> };
  if (version !== WORLD_VERSION) throw new Error(`Mundo da engine na versão ${version}, esperada ${WORLD_VERSION}.`);
  let at = 4 + lead;
  const arrays = Object.fromEntries(ARRAYS.map(([key, Type]) => {
    const a = new Type(buffer, at, sizes[key]);
    at += a.byteLength;
    return [key, a];
  }));
  return { ...head, ...arrays } as WorldData;
}

/** Triângulos soltos de <mapa>.bin, nove números cada, nas unidades da cena. */
export function trianglesOf(buffer: ArrayBuffer): Float32Array {
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const pos = new Float32Array(buffer, 8, nv * 3);
  const idx = new Uint32Array(buffer, 8 + nv * 20, nt * 3);
  const tris = new Float32Array(nt * 9);
  for (let i = 0; i < idx.length; i++) {
    const from = idx[i] * 3;
    tris[i * 3] = pos[from];
    tris[i * 3 + 1] = pos[from + 1];
    tris[i * 3 + 2] = pos[from + 2];
  }
  return tris;
}
