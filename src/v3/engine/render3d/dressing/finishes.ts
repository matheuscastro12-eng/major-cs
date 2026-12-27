// Acabamentos das peças de cenário: que foto e que brilho cada uma tem. Separado da oficina (kit.ts) para o jogo carregar
// só a tabela, sem o código que constrói as peças.
import type { PbrKind } from '../mapThemes.ts';

export interface FinishInfo {
  photo: PbrKind;
  /** Lado do ladrilho em relação ao tamanho real da foto. */
  scale?: number;
  /** Quanto da variação de cor da foto fica (0..1). */
  own?: number;
  /** 1 = foto como é; menor apaga mancha e junta. */
  contrast?: number;
  rough: number;
  metal?: number;
}

/** Acabamentos. A ordem é o número gravado em cada vértice: só acrescente no fim. */
export const FINISHES = {
  /** Madeira com veio; o v da UV corre no comprimento da tábua. */
  wood: { photo: 'wood_planks', own: 0.3, rough: 0.82 },
  /** Tinta velha sobre madeira ou metal: quase lisa, com mancha. */
  paint: { photo: 'painted_plaster_wall', scale: 0.7, own: 0.25, contrast: 0.7, rough: 0.55 },
  plaster: { photo: 'painted_plaster_wall', own: 0.4, rough: 0.92 },
  stone: { photo: 'sandstone_blocks_05', scale: 0.6, own: 0.5, contrast: 0.6, rough: 0.88 },
  concrete: { photo: 'dirty_concrete', own: 0.4, contrast: 0.6, rough: 0.88 },
  steel: { photo: 'dirty_concrete', scale: 0.4, own: 0.15, contrast: 0.45, rough: 0.42, metal: 0.8 },
  rust: { photo: 'rusty_metal_02', scale: 0.7, own: 0.6, contrast: 0.9, rough: 0.7, metal: 0.35 },
  sheet: { photo: 'corrugated_iron', own: 0.35, rough: 0.55, metal: 0.4 },
  cloth: { photo: 'dirty_concrete', scale: 0.25, own: 0.1, contrast: 0.35, rough: 0.96 },
  leaf: { photo: 'dirty_concrete', scale: 0.3, own: 0.1, contrast: 0.4, rough: 0.7 },
  rubber: { photo: 'asphalt_02', scale: 0.3, own: 0.1, contrast: 0.5, rough: 0.8 },
  glass: { photo: 'dirty_concrete', scale: 0.8, own: 0.05, contrast: 0.12, rough: 0.08, metal: 0 },
  /** Pintura de carro: lisa, com poeira. */
  enamel: { photo: 'dirty_concrete', scale: 0.7, own: 0.1, contrast: 0.22, rough: 0.28, metal: 0.1 },
  /** Lâmpada acesa: a cor é a luz que ela emite. */
  glow: { photo: 'dirty_concrete', contrast: 0, rough: 1 },
  /** Madeira pintada: a cor é do vértice; da foto ficam o veio e o relevo. */
  woodpaint: { photo: 'wood_planks', own: 0.08, contrast: 0.5, rough: 0.62 },
  /** Pedra lavrada, barro e cerâmica: grão sem junta, para bloco solto, moldura, telha e vaso. */
  carved: { photo: 'concrete_floor_02', scale: 0.8, own: 0.12, contrast: 0.42, rough: 0.9 },
  /** Areia e terra solta: a mesma foto do terreno, para o monte sumir no chão. */
  sand: { photo: 'gravelly_sand', own: 0.35, contrast: 0.75, rough: 0.96 },
  /** Carta de folhagem: a UV cai numa das quatro imagens de foliage.ts e o que não é folha some. */
  spray: { photo: 'dirty_concrete', scale: 0.3, own: 0.05, contrast: 0.3, rough: 0.72 },
} as const satisfies Record<string, FinishInfo>;
export type Finish = keyof typeof FINISHES;
export const FINISH_NAMES = Object.keys(FINISHES) as Finish[];
