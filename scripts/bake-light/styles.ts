// Como cada mapa se veste: cores de porta e janela, o que se pendura na parede, quanto cabo cruza a rua, e as peças que a
// regra automática não tem como adivinhar (carro, container, porta do meio).
import type { MapId } from '../../src/v3/types.ts';
import type { VistaStyle } from './vista.ts';

type Spot = [number, number, number];

export interface Swap {
  /** Ponto (x, z) perto do centro da peça na malha; sem `box`, usa a caixa que o buscador achou ali. */
  near: [number, number];
  /** Altura aproximada da base, para separar o que está empilhado. */
  y?: number;
  /** Caixa a trocar, em metros e giro em graus, quando o buscador não basta. */
  box?: { at: [number, number, number]; yaw: number; w: number; h: number; d: number };
  /** Vazio = só tira da malha. */
  model: string;
  options?: Record<string, unknown>;
  /** Giro extra da peça dentro da caixa, em graus. */
  turn?: number;
  /** Peça de vão ou de parede: a origem vai para a face da frente da caixa. */
  front?: boolean;
  /** Deixa a malha como está. */
  keep?: boolean;
  /** Folga a mais para tirar da malha, em metros: peça decimada que passa da caixa. */
  grow?: number;
  /** A mesma folga só para cima do tampo, quando há outra peça apoiada nele; sem isto vale `grow`. */
  up?: number;
  /** Divide a caixa em andares desta altura (metros). */
  floors?: number[];
}

export interface Style {
  /** Tinta de porta, portão e janela, e madeira sem tinta; uma de cada por quarteirão. */
  doors: string[];
  gates: string[];
  windows: string[];
  timber: string[];
  pipes: string[];
  /** Partes, 0..1: porta de madeira, porta pintada, janela com veneziana. */
  wooden: number;
  painted: number;
  shutters: number;
  /** Ruína: vão é só buraco na pedra, sem porta, janela nem moldura. */
  bare?: boolean;
  /** Pedra ou madeira da moldura dos vãos. */
  frame: string;
  coping: { model: string; color: string } | null;
  /** Janela falsa em parede cega de andar de cima, 0..1. */
  facade: number;
  /** Pedra do meio-fio e dos degraus. */
  kerb: string | null;
  /** Chão que tapa rasgo da malha. */
  soil: string;
  /** Parede que fecha a sala onde a malha não tem parede. Sem isto, reboco da cor da moldura. */
  shell?: [Finish, string];
  /** Parte das paredes com rodapé de pedra, e com pontas de viga no alto. */
  plinth: number;
  beams: number;
  /** Janelas falsas com sacada de ferro. */
  balcony: number;
  /** Por vão ou por parede, 0..1. */
  awning: number;
  /** Toldo de pano; o resto é de zinco. */
  clothAwning: number;
  sheet: string[];
  rug: number;
  sign: number;
  lamp: number;
  cooler: number;
  meter: number;
  pipe: number;
  dish: number;
  /** Cabos cruzando a rua no mapa todo. */
  cables: number;
  /** Bandeirinhas e varais, entre os cabos, e a parte deles que é gambiarra de lâmpada. */
  lines: number;
  lit: number;
  /** Peças por metro de pé de parede: mato, areia, entulho (nomes de FOOT em compose.ts). */
  foot: Record<string, number>;
  /** Trepadeira por metro de parede, e cipó por metro de topo de muro. */
  ivy: number;
  vines: number;
  palms: number;
  /** Cidade em volta do mapa; null fica com o horizonte simples. */
  vista: VistaStyle | null;
  /** Lâmpada acesa em lugar sem céu: distância entre elas, em metros, cor e força. `tube` = calha de tubo no teto, em fileira. */
  dark: { every: number; color: string; power: number; tube?: boolean } | null;
  /** Luz mínima do fundo dos corredores. */
  fill: number;
  crate: string;
  cloth: string[];
  /** A regra das caixas vale sozinha? Senão, só `swaps`. */
  autoBoxes: boolean;
  swaps: Swap[];
  put: { model: string; at: [number, number, number]; yaw: number; options?: Record<string, unknown> }[];
  /** Muretas de pedra por cima do que a malha perdeu: borda de cima da face da frente, de a até b; largura e altura em metros. */
  ledges: { a: Spot; b: Spot; w: number; h: number; side?: 1 | -1 }[];
  /** Onde a regra automática não mexe: x, z e raio, em unidades da cena. */
  skip: [number, number, number][];
  /** Buracos que não levam a lugar nenhum, a fechar com porta ou janela. */
  shut: [number, number, number][];
}

/** Entorno sem casa nenhuma: só o que `trees`, `yard` e os marcos puserem. */
const NO_TOWN: VistaStyle = { walls: ['#b5a88c'], trims: ['#c4b89c'], accents: ['#6a5a44'], roof: 'flat', near: 0, far: 0, domes: 0, towers: 0, low: 4, high: 6 };

const DESERT: Style = {
  doors: ['#4f7f86', '#6d8f8a', '#7a5a3c', '#8a6a48', '#5f7d92', '#6f5136'],
  gates: ['#7f9199', '#8b7a62', '#6f8488', '#8a5c44'],
  windows: ['#4f7f86', '#7a5a3c', '#6d8f8a', '#8a6a48'],
  timber: ['#8a6a48', '#7a5a3c', '#9a7a55'], pipes: ['#8f8a7c', '#7f6a55', '#6f7f80'],
  wooden: 0.65, painted: 0.4, shutters: 0.62,
  frame: '#c9bca2', coping: { model: 'coping', color: '#b9aa8e' },
  kerb: '#b3a487', soil: '#a39477', plinth: 0.3, beams: 0.3, balcony: 0.12, clothAwning: 0.55, sheet: ['#7d8783', '#8a6a52', '#6f7f80'], rug: 0.14, sign: 0.12,
  facade: 0.5, awning: 0.4, lamp: 0.4, cooler: 0.3, meter: 0.3, pipe: 0.35, dish: 0.12,
  cables: 26, lines: 7, lit: 0.12, ivy: 0, vines: 0, palms: 18,
  foot: { grassTuft: 0.11, sandDrift: 0.09, rubble: 0.05, litter: 0.025, dryBush: 0.012, rocks: 0.012, looseBricks: 0.008, bottles: 0.006, pottedPlant: 0.012, loosePlanks: 0.006 },
  vista: {
    walls: ['#c9b48f', '#d3c4a6', '#bfa27c', '#c4a58c', '#cfc3ad', '#b89b78'], trims: ['#ddd0b4', '#b9a27f', '#d8ccb6'], accents: ['#4f7f86', '#6d8f8a', '#7a5a3c', '#8a6a48', '#3f6f8f'],
    roof: 'flat', near: 70, far: 110, domes: 3, towers: 3, low: 6, high: 10.5,
    bushes: { count: 80, spray: 'small', tones: ['#9a9462', '#a89a6a', '#8c8a5a'], w: 1.2, h: 0.8 }, grass: { count: 260, tones: ['#c0aa74', '#b39f6a', '#cbb888'], h: 0.4 },
  },
  dark: { every: 6, color: '#ffd4a2', power: 8 }, fill: 0.05,
  crate: '#b39a74', cloth: ['#b5563f', '#d8c7a4', '#4f7f86', '#c79a4b'],
  autoBoxes: true, swaps: [], put: [], ledges: [], skip: [], shut: [],
};

/** Folha de portão aberta; `rise` = quanto o topo desce até a dobradiça, `hinge` = de que lado ela fica. */
const leaf = (at: Spot, yaw: number, w: number, h: number, rise: number, hinge: 1 | -1): Swap => ({ near: [at[0], at[2]], box: { at, yaw, w, h, d: 0.13 }, model: 'doorLeaf', options: { rise, hinge }, grow: 0.17 });

/** Pilha de caixotes: centro da base (cena), giro em graus, largura, altura de cada andar e fundo em metros. */
const crate = (at: Spot, yaw: number, w: number, floors: number[], d: number): Swap => ({ near: [at[0], at[2]], box: { at, yaw, w, h: floors.reduce((a, b) => a + b, 0), d }, model: 'woodCrate', floors });

export const STYLES: Record<MapId, Style> = {
  de_dust2: {
    ...DESERT,
    autoBoxes: false,
    shut: [[-35.9, 6.3, 1.5]],
    // Borda de cima da rampa do A: sobe com ela e deita no alto, sem degrau na emenda
    ledges: [{ a: [34.35, 3.42, -29.5], b: [34.35, 5.03, -35], w: 1.12, h: 0.95, side: -1 }, { a: [34.35, 5.03, -35], b: [34.35, 5.85, -40.5], w: 1.12, h: 0.62, side: -1 }],
    swaps: [
      // Folhas abertas das portas do meio, do B e da longa
      leaf([-5.38, 0.285, -13.68], 153, 2.26, 4.66, 0.52, 1),
      // A ponta livre desta é torta na malha: a tábua acaba onde ela acaba na altura dos olhos, e a sobra de cima só some.
      { ...leaf([-3.15, 0.285, -14.64], 152, 2.3, 4.63, 0.5, -1), model: '' },
      { ...leaf([-3.077, 0.285, -14.601], 152, 2.11, 4.63, 0.5, -1), keep: true },
      leaf([-24.77, 2.94, -28.2], 65, 2.28, 4.88, 0.52, 1),
      leaf([-23.9, 2.96, -25.92], 63, 2.3, 4.85, 0.5, -1),
      leaf([18.21, 3.196, 4.85], 31, 1.98, 4.79, 0, 1),
      leaf([20.13, 3.196, 5.75], 32, 2.08, 4.79, 0, -1),
      leaf([18.24, 3.196, 14.82], 33, 1.98, 4.9, 0, 1),
      leaf([20.14, 3.196, 15.73], 31, 2, 4.9, 0, -1),
      // Portas fechadas que na malha são só um relevo
      { near: [2.39, -4.24], box: { at: [2.39, 3.196, -4.24], yaw: -90, w: 2.2, h: 3.3, d: 0.3 }, model: 'doubleDoor', front: true, keep: true },
      { near: [7.85, 10.77], box: { at: [7.85, 3.196, 10.77], yaw: 0, w: 2.2, h: 3.3, d: 0.18 }, model: 'doubleDoor', front: true, keep: true },
      // Boca do túnel da direita: o que há atrás é o avesso do mapa
      { near: [-28.1, 6.3], box: { at: [-28.1, 4.25, 6.27], yaw: 0, w: 2.34, h: 4.9, d: 0.1 }, model: 'doubleDoor', front: true, keep: true },
      // Bomb B
      { near: [-35.2, -30.8], model: 'woodCrate' },
      { near: [-31.3, -34.6], model: 'woodCrate', floors: [1.65, 1.65] },
      crate([-25.585, 3.3, -37.76], 0, 1.61, [1.55, 1.5], 1.62),
      crate([-25.585, 3.3, -36.255], 0, 1.61, [1.45, 1.38], 1.8),
      crate([-26.855, 3.27, -36.13], 0, 1.29, [1.36, 1.2], 1.53),
      crate([-27.7, 3.27, -36.72], 0, 0.63, [1.36], 0.74),
      crate([-27.7, 3.27, -35.92], 0, 0.63, [1.05], 1.02),
      { near: [-30.2, -39.2], model: 'woodCrate' },
      { near: [-40.8, -41.5], model: 'woodCrate' },
      // Túnel de cima
      { near: [-22.6, -5.6], model: 'woodCrate' },
      { near: [-25.0, -5.7], model: 'woodCrate' },
      crate([-24.055, 3.95, -5.17], 0, 0.81, [1.04], 1.9),
      { near: [-30.7, -16.0], model: 'woodCrate' },
      // Bomb A
      { near: [28.0, -32.8], model: 'woodCrate' },
      crate([28.148, 5.26, -34.361], -13.6, 1.57, [1.47], 1.62),
      { near: [32.1, -33.8], model: 'woodCrate' },
      { near: [20.8, -39.1], model: 'woodCrate' },
      { near: [12.14, -38.88], box: { at: [12.14, 5.264, -38.88], yaw: 0, w: 3.5, h: 1.2, d: 2.4 }, model: '' },
      { near: [16.94, -35.21], box: { at: [16.94, 5.264, -35.21], yaw: 0, w: 1.5, h: 1.2, d: 1.6 }, model: '' },
      { near: [23.96, -38.9], box: { at: [23.96, 5.264, -38.9], yaw: 0, w: 1.9, h: 1.2, d: 2.5 }, model: '' },
      // Embaixo do A
      { near: [20.0, -30.7], model: 'woodCrate', floors: [1.7, 1.65] },
      crate([18.245, 1.09, -30.66], 0, 1.8, [1.83, 1.27], 1.79),
      crate([18.02, 3.8, -30.77], 0, 1.74, [1], 0.87),
      { near: [21.2, -31.0], model: 'woodCrate' },
      crate([1.17, 1.97, -28.36], 0, 1.76, [1.72], 1.8),
      crate([0.825, 0.33, -27.965], 0, 1.83, [1.87], 1.775),
      crate([2.085, 0.3, -28.45], 0, 0.99, [1.13, 0.76], 2.02),
      // Escada de caixas da janela do B, do lado CT
      crate([-19.29, 2.9, -24.38], 0, 1.83, [2], 1.79),
      crate([-19.305, 2.5, -25.555], 0, 0.93, [0.95, 0.95], 0.93),
      crate([-20.645, 3.18, -24.46], 0, 0.88, [0.96], 1.81),
      // Caminhão da base e a caixa atrás dele
      { near: [-5.86, -33.6], box: { at: [-5.86, 1.2, -33.7], yaw: -90, w: 2.24, h: 2.65, d: 5.6 }, model: 'truck', grow: 0.2 },
      { near: [-2.8, -33.2], box: { at: [-2.77, 1.2, -33.2], yaw: 4, w: 1.5, h: 2.4, d: 1.3 }, model: '', grow: 0.15 },
      // Longa e varanda
      { near: [8.6, 22.9], model: 'woodCrate' },
      { near: [8.6, 24.7], model: 'woodCrate' },
      { near: [25.7, -4.3], model: 'woodCrate' },
      { near: [15.3, -22.5], model: 'woodCrate' },
      { near: [22.9, -3.7], box: { at: [22.91, 3.19, -3.66], yaw: 0, w: 4.35, h: 3.02, d: 2.92 }, model: 'openSkip', options: { tone: '#4f6f86' } },
      // Meio
      crate([-1.82, 0.4, -9.79], 0, 2.5, [2.36], 2.55),
      { near: [-1.6, -8.56], box: { at: [-1.6, 0.4, -8.56], yaw: 0, w: 2, h: 1.6, d: 0.3 }, model: '' },
      // Carros: saída da longa, longa, B, base TR (dois)
      { near: [19.66, 23.17], box: { at: [19.66, 3.2, 23.17], yaw: 7, w: 2.1, h: 1.56, d: 5.04 }, model: 'sedan', turn: 180, grow: 0.16 },
      { near: [42.5, -23.3], box: { at: [42.54, 3.19, -23.28], yaw: 11, w: 2.21, h: 1.53, d: 5.09 }, model: 'sedan', turn: 180, grow: 0.12 },
      { near: [-30.3, -19.6], box: { at: [-30.33, 3.19, -19.61], yaw: 30, w: 4.42, h: 1.33, d: 1.62 }, model: 'sedan', turn: 90, grow: 0.12 },
      { near: [-17.5, 33.3], box: { at: [-17.5, 6, 33.35], yaw: 90, w: 5.12, h: 1.59, d: 1.82 }, model: 'sedan', turn: 90, grow: 0.12 },
      { near: [-38.2, 41.9], box: { at: [-38.2, 5.83, 41.94], yaw: 0, w: 4.22, h: 1.57, d: 1.85 }, model: 'pickup', turn: -90, grow: 0.12 },
    ],
    put: [
      // Atrás do caminhão da base e no pé da caixa do meio
      { model: 'woodCrate', at: [-2.85, 1.2, -33.3], yaw: 4, options: { w: 1.25, h: 1.05, d: 0.78 } },
      { model: 'cardboardBox', at: [-2.6, 1.2 + 1.05 * 0.8738, -33.3], yaw: 14, options: { w: 0.55, h: 0.4, d: 0.42 } },
      { model: 'looseSheet', at: [-1.9, 0.42, -8.62], yaw: 0, options: { w: 1.1, h: 1.5 } },
      // Tonéis e caixas do fundo do A
      ...[[11.2, -39.4], [11.9, -39.55], [12.55, -39.45], [13.2, -39.5], [11.5, -38.75], [13.38, -38.78], [12.75, -38.35]].map(([x, z], i) => ({ model: 'drum', at: [x, 5.264, z] as Spot, yaw: i * 77, options: { w: 0.66, h: 1.1 } })),
      { model: 'woodCrate', at: [12.3, 5.264, -38.2], yaw: 8, options: { w: 0.8, h: 0.75, d: 0.7 } },
      { model: 'drum', at: [17.21, 5.264, -34.91], yaw: 40, options: { w: 0.7, h: 1.12 } },
      { model: 'drum', at: [16.6, 5.264, -35.7], yaw: 160, options: { w: 0.7, h: 1.12 } },
      { model: 'woodCrate', at: [24.02, 5.264, -39.3], yaw: 9, options: { w: 1, h: 1.14, d: 1.1 } },
      { model: 'woodCrate', at: [23.6, 5.264, -38.36], yaw: 45, options: { w: 0.85, h: 0.66, d: 0.62 } },
      { model: 'drum', at: [24.45, 5.264, -38.2], yaw: 10, options: { w: 0.68, h: 1.12 } },
    ],
  },
  de_mirage: { ...DESERT, doors: ['#3f6f8f', '#4f8a86', '#7a5a3c', '#8c4f3a'], windows: ['#3f6f8f', '#4f8a86', '#7a5a3c'], cloth: ['#a8433a', '#3f6f8f', '#d9b25a', '#e2d6bd'], lines: 9, frame: '#cdb891', kerb: '#b9a27c', soil: '#a88f6a', palms: 22, balcony: 0.18, rug: 0.18,
    // O caixote baixo do A assenta em dois calços que a malha perdeu: sem isto ele ficava a dois palmos do chão. A tábua em cima dele é piso e fica
    swaps: [{ ...crate([6.747, 2.376, 24.339], 14.6, 1.92, [1.56], 2.07), grow: 0.4, up: 0 }],
    vista: { walls: ['#cdb48c', '#dccdae', '#bfa283', '#d2b996', '#e0d6bf', '#c2a57e'], trims: ['#e6dabf', '#b39a78', '#d8c8a8'], accents: ['#3f6f8f', '#4f8a86', '#7a5a3c', '#8c4f3a', '#2f7f7a'], roof: 'flat', near: 70, far: 105, domes: 3, towers: 3, low: 5.5, high: 10.5,
      trees: [{ kind: 'olive', near: 8, far: 20, low: 4, high: 6.5, tones: ['#8a9268', '#7f8a5e', '#969a74'] }], bushes: { count: 90, spray: 'small', tones: ['#94905c', '#8a8a58', '#a39a68'], w: 1.3, h: 0.9 }, grass: { count: 260, tones: ['#b8a56e', '#a99a62', '#c2b07c'], h: 0.42 } } },
  de_inferno: {
    ...DESERT, doors: ['#5b3f2a', '#6b4a30', '#3f5a45', '#7a5a3c'], gates: ['#5b3f2a', '#6b4a30'], windows: ['#4d6b52', '#5b7a5c', '#6b4a30', '#7a5a3c'],
    frame: '#b9a98e', kerb: '#a89a82', soil: '#94897a', coping: { model: 'coping', color: '#a67a5e' }, balcony: 0.3, beams: 0.12, rug: 0.03, facade: 0.7, awning: 0.2, cooler: 0.06, dish: 0.1, cables: 14, lines: 6, palms: 0,
    foot: { grassTuft: 0.18, rubble: 0.03, pottedPlant: 0.05, rocks: 0.01, litter: 0.012, bottles: 0.01, looseBricks: 0.01, loosePlanks: 0.006 }, ivy: 0.035, vines: 0.02,
    cloth: ['#e6ddc9', '#a8433a', '#5b7a5c'],
    // Pilha comprida e baixa no caminho da Library ao bomb A
    swaps: [{ near: [41.57, -3.39], box: { at: [41.57, 4.22, -3.39], yaw: 13.4, w: 2.36, h: 1.25, d: 0.42 }, model: 'firewood', grow: 0.15 }],
    vista: { walls: ['#cbb084', '#d8caab', '#c0a392', '#c8ae8a', '#d3c1a2', '#b0997d'], trims: ['#e2d8c0', '#b3a086', '#d2c6ac'], accents: ['#4d6b52', '#5b7a5c', '#6b4a30', '#7a5a3c'], roof: 'tile', tile: '#9d6145', near: 70, far: 100, domes: 0, towers: 3, low: 6, high: 11,
      trees: [{ kind: 'cypress', near: 34, far: 56, low: 7, high: 12.5, tones: ['#46583a', '#50623f', '#3f5236'] }, { kind: 'olive', near: 26, far: 44, low: 4, high: 6.5, tones: ['#8a9470', '#7d8a62', '#969c78'] }],
      bushes: { count: 170, spray: 'small', tones: ['#6d7d48', '#7b8650', '#5f7142'], w: 1.7, h: 1.1 }, grass: { count: 760, tones: ['#8a8f54', '#9a9a5c', '#7a864a'], h: 0.42 } },
  },
  de_nuke: {
    ...DESERT, vista: { ...NO_TOWN,
      yard: { walls: ['#aab2b1', '#8fa0a4', '#9aa39a', '#b8b7ab'], roofs: ['#7d8688', '#6f7b7d', '#8a6a5c'], masonry: ['#a3907c', '#9b8d80'], accents: ['#3f6f8f', '#a9803f', '#8c4c3e', '#5f7f77'], concrete: '#b3b4ad', sheds: 9, far: 12, tanks: 7, lights: 7, pylons: 4, containers: 9 },
      landmarks: { tone: '#b3b4ad', list: [['coolingTower', 158, 96, 74], ['coolingTower', 196, 118, 74], ['chimney', 120, 60, 46], ['silos', 250, 30], ['waterTower', 60, 22], ['coolingTower', 20, 150, 74]] },
      trees: [{ kind: 'pine', near: 40, far: 90, low: 8, high: 15, tones: ['#4f6445', '#5a6d49', '#465a3f'] }], backdrop: { spray: 'needle', rows: 2, high: 15, tones: ['#4f6445', '#566a4a'] },
      bushes: { count: 130, spray: 'small', tones: ['#76804f', '#68774a'], w: 1.5, h: 1 }, grass: { count: 900, tones: ['#8f9360', '#7f8a55', '#a09c68'], h: 0.42 } }, doors: ['#5f7f97', '#8a8f8c', '#b39a58', '#7a4a3e'], gates: ['#8a9496', '#5f7f97'], wooden: 0.05, painted: 0.9, shutters: 0, windows: ['#6a7072'], frame: '#8d9290', kerb: '#9a9e9c', soil: '#85898a', shell: ['concrete', '#8f9593'], plinth: 0.1, beams: 0, balcony: 0, rug: 0, sign: 0.3, coping: { model: 'coping', color: '#8d9290' },
    facade: 0.25, awning: 0, cooler: 0.25, meter: 0.4, pipe: 0.6, dish: 0.03, cables: 8, lines: 0, palms: 0,
    foot: { grassTuft: 0.05, rubble: 0.03, litter: 0.03, bottles: 0.008, loosePlanks: 0.006 }, dark: { every: 5, color: '#eef2ff', power: 24, tube: true }, fill: 0.07,
  },
  de_ancient: {
    ...DESERT, vista: { ...NO_TOWN,
      trees: [{ kind: 'jungle', near: 48, far: 100, low: 10, high: 18, tones: ['#5f7a3a', '#6f8a42', '#4f6b34', '#7a8f4c', '#587a44'] }], backdrop: { spray: 'broad', rows: 3, high: 17, tones: ['#4f6b38', '#5c7a40', '#476236'] },
      bushes: { count: 260, spray: 'broad', tones: ['#5f7f3c', '#4f7038', '#76904a'], w: 2.1, h: 1.4 }, grass: { count: 1500, tones: ['#6f8042', '#7f8a4c', '#5f7439'], h: 0.5 },
      landmarks: { tone: '#918d76', moss: '#55673a', list: [['steppedPyramid', 205, 30, 34], ['steppedPyramid', 35, 52, 44]] } },
    bare: true, doors: ['#6a5236'], gates: ['#6a5236'], windows: ['#6a5236'], frame: '#8b8e76', kerb: '#83866f', soil: '#74745c', shell: ['stone', '#85876f'], plinth: 0.35, beams: 0.05, balcony: 0, rug: 0, sign: 0, coping: null, facade: 0, awning: 0.05, lamp: 0.1, cooler: 0, meter: 0, pipe: 0, dish: 0, cables: 4, lines: 0, palms: 0, foot: { grassTuft: 0.22, fern: 0.16, broadleaf: 0.05, rubble: 0.08, rocks: 0.05 }, ivy: 0.06, vines: 0.09 },
  de_anubis: { ...DESERT,
    // Degrau da rua, do canto do prédio até o fundo
    ledges: [{ a: [16.5, 3.44, 21.66], b: [18.92, 3.44, 24.62], w: 0.56, h: 0.66 }],
    doors: ['#8a6a48', '#5f8a8a', '#a0703f'], windows: ['#8a6a48', '#5f8a8a'], cooler: 0.08, dish: 0.08, cloth: ['#c9833f', '#e2d6bd', '#5f8a8a'], frame: '#c8ad84', kerb: '#b99b70', soil: '#ab8f66', palms: 26, balcony: 0.08, cables: 14,
    vista: { walls: ['#cbb187', '#d8c6a0', '#b89a74', '#c6aa82', '#ddd0b2', '#b89a78'], trims: ['#e0d2b0', '#a88f6c', '#d1bf9a'], accents: ['#5f8a8a', '#8a6a48', '#a0703f', '#4f7a86'], roof: 'flat', near: 60, far: 95, domes: 4, towers: 3, low: 5, high: 9.5,
      bushes: { count: 130, spray: 'small', tones: ['#7f8a52', '#8c9058'], w: 1.4, h: 1 }, grass: { count: 700, tones: ['#8a9254', '#a39c5e', '#7c8a4c'], h: 0.75 },
      landmarks: { tone: '#cdb48a', list: [['pyramid', 215, 150, 58], ['pyramid', 238, 210, 44], ['obelisk', 80, 10, 17], ['obelisk', 330, 12, 15]] } } },
  de_train: {
    ...DESERT, vista: { ...NO_TOWN,
      yard: { walls: ['#8f9694', '#7f8c8a', '#96705f', '#a39c8c'], roofs: ['#6d7273', '#7b6355', '#5f6768'], masonry: ['#8d6755', '#977763'], accents: ['#5a6f6a', '#99744a', '#7a4c40'], concrete: '#a5a299', sheds: 11, far: 14, tanks: 3, lights: 8, pylons: 4, containers: 13 },
      landmarks: { tone: '#a5a299', list: [['silos', 30, 24], ['silos', 205, 34], ['waterTower', 95, 12], ['waterTower', 285, 20], ['gantry', 150, 18], ['gantry', 335, 24], ['chimney', 60, 52, 44], ['chimney', 240, 66, 50]] },
      trees: [{ kind: 'pine', near: 24, far: 60, low: 7, high: 13, tones: ['#4f5f44', '#5a6848', '#48573f'] }], backdrop: { spray: 'needle', rows: 2, high: 14, tones: ['#4f5f46', '#58664c'] },
      bushes: { count: 140, spray: 'small', tones: ['#7d8355', '#6e774d'], w: 1.4, h: 0.95 }, grass: { count: 900, tones: ['#8d8a5a', '#7e824f', '#9c9464'], h: 0.42 } }, doors: ['#59615f', '#6f5a4a', '#7a4b38'], gates: ['#6f7f80', '#745246'], wooden: 0.12, painted: 0.9, shutters: 0.05, windows: ['#6a7072'], frame: '#7d7a72', kerb: '#8a877e', soil: '#77736a', shell: ['concrete', '#85827a'], plinth: 0.15, beams: 0, balcony: 0, rug: 0, sign: 0.3, coping: { model: 'coping', color: '#7d7a72' },
    facade: 0.2, awning: 0, cooler: 0.12, meter: 0.4, pipe: 0.6, dish: 0.03, cables: 14, lines: 0, palms: 0,
    foot: { grassTuft: 0.16, rubble: 0.07, litter: 0.03, looseBricks: 0.012, bottles: 0.01, loosePlanks: 0.012, rocks: 0.02 }, ivy: 0.012, vines: 0, dark: { every: 5.5, color: '#ffe6bd', power: 20, tube: true }, fill: 0.06,
    // Mureta do bomb A: na malha sobrou só uma pirâmide de quatro lados
    swaps: [{ near: [2.145, -3.86], box: { at: [2.145, 3.26, -3.86], yaw: 0, w: 1.52, h: 0.78, d: 0.42 }, model: 'concreteBarrier', grow: 0.1 }],
  },
};
