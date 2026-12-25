// Acabamentos das armas: cada vértice guarda o número do seu, e o material lê a linha dele na tabela.
// Uma malha só pode ter aço, madeira e polímero e ainda assim sair num desenho.

/** Camadas de `public/textures/arsenal/detail.webp`, de cima para baixo. */
export const DETAIL_LAYERS = ['grunge', 'parkerized', 'stamped', 'brushed', 'polymer', 'stipple', 'wood', 'ripstop', 'leather', 'knit', 'knurl', 'enamel'] as const;
export type DetailLayer = (typeof DETAIL_LAYERS)[number];

export interface Finish {
  /** Cor onde a textura é clara e onde é escura, em sRGB. */
  light: number;
  dark: number;
  metal: number;
  rough: number;
  layer: DetailLayer;
  /** Força do relevo fino e centímetros cobertos por um ladrilho. */
  relief: number;
  tile: number;
  /** O que aparece na quina gasta: cor, quanto gasta (0 a 1), metal e rugosidade. */
  worn?: number;
  wear?: number;
  wornMetal?: number;
  wornRough?: number;
}

const steel = { worn: 0x9a9da1, wornMetal: 1, wornRough: 0.36 };

export const FINISHES = {
  // ── Metais ──
  /** Oxidação negra acetinada da AK: brilho quente, quinas na chapa. */
  blued: { light: 0x6e6d6c, dark: 0x4c4b4b, metal: 1, rough: 0.38, layer: 'stamped', relief: 0.55, tile: 9, ...steel, wear: 0.95 },
  /** Fosfato fosco: cano, bloco de gás e peças forjadas. */
  parkerized: { light: 0x565452, dark: 0x3d3c3a, metal: 0.92, rough: 0.55, layer: 'parkerized', relief: 0.8, tile: 5, ...steel, wear: 0.75 },
  /** Alumínio anodizado do M4. */
  anodized: { light: 0x686b6f, dark: 0x515459, metal: 0.8, rough: 0.46, layer: 'parkerized', relief: 0.6, tile: 4, worn: 0x9ea1a5, wornMetal: 1, wornRough: 0.4, wear: 0.7 },
  /** Aço nu: ferrolho, transportador, câmara. */
  bare: { light: 0x9c9ea1, dark: 0x85888c, metal: 1, rough: 0.34, layer: 'brushed', relief: 0.35, tile: 3, worn: 0xd6d8da, wornMetal: 1, wornRough: 0.2, wear: 0.4 },
  satin: { light: 0x85888b, dark: 0x74777b, metal: 1, rough: 0.36, layer: 'brushed', relief: 0.35, tile: 3, worn: 0xd2d4d6, wornMetal: 1, wornRough: 0.22, wear: 0.6 },
  chrome: { light: 0xd4d6d9, dark: 0xb9bcc0, metal: 1, rough: 0.16, layer: 'brushed', relief: 0.2, tile: 8 },
  /** Ferrolho da pistola: nitretado, cinza azulado. */
  nitride: { light: 0x646567, dark: 0x4a4b4d, metal: 0.95, rough: 0.4, layer: 'parkerized', relief: 0.45, tile: 4, ...steel, wear: 0.8 },
  brass: { light: 0xd8ab52, dark: 0xa87a30, metal: 1, rough: 0.3, layer: 'brushed', relief: 0.35, tile: 4 },
  copper: { light: 0xb87448, dark: 0x8a4f2c, metal: 1, rough: 0.34, layer: 'brushed', relief: 0.35, tile: 4 },
  // ── Plásticos, borracha e pintura ──
  polymer: { light: 0x2c2d2f, dark: 0x1c1d1f, metal: 0, rough: 0.66, layer: 'polymer', relief: 0.7, tile: 3.2, worn: 0x55585c, wornMetal: 0, wornRough: 0.42, wear: 0.4 },
  /** Punho com textura de aderência. */
  grip: { light: 0x292b2e, dark: 0x141517, metal: 0, rough: 0.72, layer: 'stipple', relief: 1.5, tile: 2.6, worn: 0x4a4c50, wornMetal: 0, wornRough: 0.5, wear: 0.4 },
  rubber: { light: 0x1c1d1f, dark: 0x111213, metal: 0, rough: 0.84, layer: 'stipple', relief: 0.8, tile: 3.4 },
  /** Verde do chassi da AWP: tinta grossa com quina descascada. */
  olive: { light: 0x454d32, dark: 0x303822, metal: 0, rough: 0.58, layer: 'polymer', relief: 0.8, tile: 5, worn: 0x8b8f78, wornMetal: 0, wornRough: 0.5, wear: 0.5 },
  tan: { light: 0xa48b62, dark: 0x7c6745, metal: 0, rough: 0.62, layer: 'polymer', relief: 0.7, tile: 4, worn: 0xc9b68f, wornMetal: 0, wornRough: 0.5, wear: 0.4 },
  grey: { light: 0x6f7377, dark: 0x54585c, metal: 0.1, rough: 0.6, layer: 'polymer', relief: 0.6, tile: 4, worn: 0x9b9ea2, wornMetal: 0.6, wornRough: 0.45, wear: 0.5 },
  /** Alumínio do carregador da M4, com a tinta gasta. */
  magazine: { light: 0x5e5f61, dark: 0x444547, metal: 0.85, rough: 0.46, layer: 'stamped', relief: 0.5, tile: 7, worn: 0xa4a7ab, wornMetal: 1, wornRough: 0.38, wear: 0.75 },
  /** Laminado envernizado da AK. */
  wood: { light: 0x8c5d36, dark: 0x40240f, metal: 0, rough: 0.4, layer: 'wood', relief: 0.28, tile: 16, worn: 0xc98f5c, wornMetal: 0, wornRough: 0.6, wear: 0.4 },
  /** Fundo de furo, boca de cano e vão: preto que não reflete. */
  void: { light: 0x070707, dark: 0x040404, metal: 0, rough: 1, layer: 'polymer', relief: 0, tile: 4 },
  // ── Tinta e marcação ──
  /** Gravação a laser no metal. */
  etch: { light: 0x8f9296, dark: 0x6f7276, metal: 0.4, rough: 0.66, layer: 'enamel', relief: 0, tile: 6 },
  white: { light: 0xe4e0d4, dark: 0xc9c4b6, metal: 0, rough: 0.6, layer: 'enamel', relief: 0.3, tile: 6 },
  red: { light: 0xb5271d, dark: 0x8b1a13, metal: 0, rough: 0.5, layer: 'enamel', relief: 0.3, tile: 6 },
  yellow: { light: 0xd7a52a, dark: 0xa87c18, metal: 0, rough: 0.5, layer: 'enamel', relief: 0.3, tile: 6 },
  blue: { light: 0x3b6ea8, dark: 0x284f7d, metal: 0, rough: 0.5, layer: 'enamel', relief: 0.3, tile: 6 },
  // ── Granadas e C4 ──
  canGrey: { light: 0x7c857a, dark: 0x5b6459, metal: 0.15, rough: 0.5, layer: 'enamel', relief: 0.6, tile: 7, worn: 0xb9bcbd, wornMetal: 1, wornRough: 0.34, wear: 0.8 },
  canSteel: { light: 0x8f9498, dark: 0x7a7f83, metal: 0.95, rough: 0.4, layer: 'brushed', relief: 0.35, tile: 3, worn: 0xd8dadc, wornMetal: 1, wornRough: 0.24, wear: 0.6 },
  canGreen: { light: 0x4d5b36, dark: 0x35401f, metal: 0.15, rough: 0.5, layer: 'enamel', relief: 0.8, tile: 6, worn: 0xa9aca8, wornMetal: 1, wornRough: 0.36, wear: 0.85 },
  /** Combustível dentro da garrafa. */
  fuel: { light: 0x8f4c12, dark: 0x642e08, metal: 0, rough: 0.12, layer: 'enamel', relief: 0.05, tile: 9 },
  cloth: { light: 0xb3a482, dark: 0x7c6e51, metal: 0, rough: 0.94, layer: 'ripstop', relief: 1.3, tile: 3 },
  webbing: { light: 0x3b3a2f, dark: 0x25241c, metal: 0, rough: 0.9, layer: 'knit', relief: 1.4, tile: 3 },
  plastique: { light: 0x8f7b57, dark: 0x6d5d40, metal: 0, rough: 0.72, layer: 'leather', relief: 0.5, tile: 7 },
  board: { light: 0x2c5a3a, dark: 0x1d4128, metal: 0.1, rough: 0.45, layer: 'enamel', relief: 0.3, tile: 5 },
  tape: { light: 0x24262a, dark: 0x17181b, metal: 0, rough: 0.5, layer: 'leather', relief: 0.5, tile: 5 },
  // Acabamento novo entra no fim: os .glb guardam o número da linha.
  /** Preto acetinado da luneta: liso, para o brilho correr pelo tubo inteiro. */
  optic: { light: 0x303133, dark: 0x242527, metal: 0.45, rough: 0.4, layer: 'parkerized', relief: 0.22, tile: 5, ...steel, wear: 0.45 },
} satisfies Record<string, Finish>;

export type FinishName = keyof typeof FINISHES;
export const FINISH_NAMES = Object.keys(FINISHES) as FinishName[];
export const finishIndex = (name: FinishName): number => FINISH_NAMES.indexOf(name);
