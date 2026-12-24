// Catálogo das peças de cenário, para colocar por nome.
import type { Kit, Rand, Vec3 } from '../kit.ts';
import * as crates from './crates.ts';
import * as nature from './nature.ts';
import * as openings from './openings.ts';
import * as street from './street.ts';
import * as vehicles from './vehicles.ts';
import * as wall from './wall.ts';

export interface ModelInfo<O> {
  make: (kit: Kit, rand: Rand, options?: O) => void;
  /** Tamanho padrão em metros: largura, altura e profundidade. Em vão, a profundidade é `depth`. */
  size: Vec3;
  /** Triângulos no tamanho padrão. */
  triangles: number;
  /**
   * opening = meio da borda de baixo do vão; wall = meio da borda de baixo, no plano da parede; floor = centro da base;
   * top = meio do comprimento, no topo da parede e no plano da frente dela; ceiling = ponto do teto, a peça desce;
   * span = primeiro ponto de amarra, com a opção `to` dizendo onde fica o segundo.
   */
  anchor: 'opening' | 'wall' | 'floor' | 'top' | 'ceiling' | 'span';
}

const model = <O>(anchor: ModelInfo<O>['anchor'], make: ModelInfo<O>['make'], size: Vec3, triangles: number): ModelInfo<O> => ({ anchor, make, size, triangles });

export const MODELS = {
  // Vãos
  doubleDoor: model('opening', openings.doubleDoor, [1.9, 2.6, 0.22], 1370),
  woodDoor: model('opening', openings.woodDoor, [0.95, 2.1, 0.16], 690),
  metalDoor: model('opening', openings.metalDoor, [0.95, 2.1, 0.14], 440),
  sheetDoor: model('opening', openings.sheetDoor, [1.1, 2.15, 0.12], 730),
  rollerGate: model('opening', openings.rollerGate, [2.6, 2.6, 0.2], 1440),
  shutterWindow: model('opening', openings.shutterWindow, [0.95, 1.25, 0.18], 640),
  glassWindow: model('opening', openings.glassWindow, [1, 1.25, 0.16], 250),
  barredWindow: model('opening', openings.barredWindow, [0.95, 1.2, 0.18], 460),
  boardedWindow: model('opening', openings.boardedWindow, [1, 1.2, 0.16], 340),
  ventWindow: model('opening', openings.ventWindow, [0.45, 0.35, 0.14], 120),
  stoneSurround: model('opening', openings.stoneSurround, [1, 2.2, 0], 270),
  stoneSill: model('opening', openings.stoneSill, [1, 0.09, 0], 60),
  doorLeaf: model('floor', openings.doorLeaf, [2.44, 5.2, 0.12], 2490),
  // Caixas, tonéis e sacos
  woodCrate: model('floor', crates.woodCrate, [1, 1, 1], 670),
  militaryCrate: model('floor', crates.militaryCrate, [1, 0.45, 0.55], 1290),
  metalCrate: model('floor', crates.metalCrate, [0.9, 0.6, 0.6], 1120),
  drum: model('floor', crates.drum, [0.6, 0.9, 0.6], 660),
  woodBarrel: model('floor', crates.woodBarrel, [0.62, 0.88, 0.62], 670),
  jerrycan: model('floor', crates.jerrycan, [0.35, 0.47, 0.17], 580),
  gasBottle: model('floor', crates.gasBottle, [0.37, 0.5, 0.37], 530),
  pallet: model('floor', crates.pallet, [1.2, 0.145, 0.8], 560),
  sandbags: model('floor', crates.sandbags, [1.6, 0.75, 0.55], 2590),
  cardboardBox: model('floor', crates.cardboardBox, [0.5, 0.4, 0.4], 220),
  slatCrate: model('floor', crates.slatCrate, [0.5, 0.3, 0.35], 270),
  tires: model('floor', crates.tires, [0.64, 0.2, 0.64], 970),
  juteSack: model('floor', crates.juteSack, [0.46, 0.62, 0.36], 430),
  clayPot: model('floor', crates.clayPot, [0.46, 0.62, 0.46], 380),
  looseSheet: model('floor', crates.looseSheet, [0.9, 1.6, 0.3], 770),
  // Parede e teto
  airConditioner: model('wall', wall.airConditioner, [0.84, 0.62, 0.37], 760),
  wallLamp: model('wall', wall.wallLamp, [0.2, 0.48, 0.3], 550),
  tunnelLamp: model('wall', wall.tunnelLamp, [0.66, 0.13, 0.12], 350),
  hangingLamp: model('ceiling', wall.hangingLamp, [0.07, 0.87, 0.07], 220),
  meterBox: model('wall', wall.meterBox, [0.42, 0.6, 0.17], 740),
  pipes: model('wall', wall.pipes, [0.2, 2.6, 0.12], 790),
  satelliteDish: model('wall', wall.satelliteDish, [0.82, 0.9, 0.75], 670),
  exhaustFan: model('wall', wall.exhaustFan, [0.6, 0.6, 0.13], 460),
  sign: model('wall', wall.sign, [0.7, 0.45, 0.02], 140),
  awning: model('wall', wall.awning, [2.2, 0.7, 1.15], 520),
  sheetAwning: model('wall', wall.sheetAwning, [2, 0.7, 0.95], 1150),
  wallBeams: model('wall', wall.wallBeams, [2.4, 0.14, 0.38], 340),
  hangingCloth: model('wall', wall.hangingCloth, [1.1, 1.7, 0.08], 530),
  balcony: model('wall', wall.balcony, [1.7, 1.25, 0.5], 1270),
  bracket: model('wall', wall.bracket, [0.03, 0.3, 0.3], 220),
  ladder: model('wall', wall.ladder, [0.44, 3, 0.17], 410),
  plinth: model('wall', wall.plinth, [3, 0.32, 0.05], 120),
  wallCap: model('top', wall.wallCap, [3, 0.09, 0.41], 250),
  // Rua
  cable: model('span', street.cable, [4, 0.3, 0.02], 70),
  clothesline: model('span', street.clothesline, [4, 1.3, 0.1], 930),
  stringLights: model('span', street.stringLights, [5, 0.55, 0.06], 830),
  bunting: model('span', street.bunting, [5, 0.6, 0.1], 190),
  pole: model('floor', street.pole, [1.8, 6.2, 0.34], 1250),
  marketStall: model('floor', street.marketStall, [2.4, 2.35, 1.5], 4130),
  bench: model('floor', street.bench, [1.6, 0.82, 0.6], 1260),
  wheelbarrow: model('floor', street.wheelbarrow, [0.74, 0.7, 1.9], 1500),
  woodCart: model('floor', street.woodCart, [1.62, 1.32, 3.3], 1740),
  cone: model('floor', street.cone, [0.38, 0.7, 0.38], 270),
  concreteBarrier: model('floor', street.concreteBarrier, [2, 0.82, 0.6], 310),
  fence: model('floor', street.fence, [2.4, 1.4, 0.1], 740),
  openSkip: model('floor', street.openSkip, [4.35, 3, 2.9], 4370),
  container: model('floor', street.container, [6.06, 2.6, 2.44], 1840),
  // Natureza e entulho
  palm: model('floor', nature.palm, [5.2, 7, 5.2], 2810),
  dryBush: model('floor', nature.dryBush, [1.1, 0.75, 1.1], 610),
  grassTuft: model('floor', nature.grassTuft, [0.55, 0.42, 0.55], 90),
  fern: model('floor', nature.fern, [1.3, 0.6, 1.3], 400),
  broadleaf: model('floor', nature.broadleaf, [1.5, 1.2, 1.5], 430),
  pottedPlant: model('floor', nature.pottedPlant, [0.42, 0.36, 0.42], 860),
  pricklyPear: model('floor', nature.pricklyPear, [1.3, 1.2, 1.3], 1350),
  planter: model('floor', nature.planter, [1, 0.42, 0.42], 730),
  ivy: model('wall', nature.ivy, [1.7, 2.3, 0.1], 760),
  vines: model('wall', nature.vines, [2, 2, 0.25], 630),
  firewood: model('floor', nature.firewood, [1.7, 0.95, 0.42], 1130),
  rocks: model('floor', nature.rocks, [1, 0.45, 0.8], 320),
  looseBricks: model('floor', nature.looseBricks, [0.95, 0.19, 0.7], 810),
  loosePlanks: model('floor', nature.loosePlanks, [2, 0.15, 0.8], 500),
  rubble: model('wall', nature.rubble, [1.3, 0.2, 0.55], 150),
  debris: model('floor', nature.debris, [1.8, 0.5, 1.3], 1050),
  sandDrift: model('wall', nature.sandDrift, [2.4, 0.34, 0.95], 140),
  litter: model('floor', nature.litter, [1, 0.07, 0.8], 240),
  bottles: model('floor', nature.bottles, [0.5, 0.27, 0.4], 840),
  // Veículos, com a frente para +Z
  sedan: model('floor', vehicles.sedan, [1.87, 1.4, 4.6], 6160),
  pickup: model('floor', vehicles.pickup, [1.89, 1.91, 4.91], 6890),
  van: model('floor', vehicles.van, [2.07, 2.06, 4.99], 6320),
  truck: model('floor', vehicles.truck, [2.2, 2.45, 5.5], 4580),
} as const;
export type ModelName = keyof typeof MODELS;
