import { assetBytes, assetUrl } from '../assets.ts';
import type { MapId, MapMeta, TacticalPlan } from '../types.ts';

export interface ActiveDutyMap {
  id: MapId;
  displayName: string;
  code: string;
  /** Pontos percentuais a favor do CT. Negativo favorece o TR. */
  ctBias: number;
  description: string;
}

export const ACTIVE_DUTY_MAPS: ActiveDutyMap[] = [
  { id: 'de_mirage', displayName: 'Mirage', code: 'MRG', ctBias: 1, description: 'Controle de meio decide a rotação. Execuções A com três smokes.' },
  { id: 'de_inferno', displayName: 'Inferno', code: 'INF', ctBias: 2, description: 'Disputa de banana no início e retomadas apertadas nos dois bombs.' },
  { id: 'de_dust2', displayName: 'Dust2', code: 'D2', ctBias: -1, description: 'Duelos longos de AWP no meio e no fundo. Split pelo short.' },
  { id: 'de_ancient', displayName: 'Ancient', code: 'ANC', ctBias: 3, description: 'Rotações rápidas do CT pelo meio e disputa de donut e caverna.' },
  { id: 'de_anubis', displayName: 'Anubis', code: 'ANB', ctBias: -3, description: 'Mapa de TR: ponte, canal e entradas largas nos dois bombs.' },
  { id: 'de_nuke', displayName: 'Nuke', code: 'NUK', ctBias: 6, description: 'Dois andares. O lado CT segura fora, rampa e bomb A.' },
  { id: 'de_train', displayName: 'Train', code: 'TRN', ctBias: 4, description: 'Corredores entre vagões, AWP forte e entradas por ivy e popdog.' },
];

export const MAP_IDS: MapId[] = ACTIVE_DUTY_MAPS.map((m) => m.id);

export interface MapUnitPositions {
  /** Posições de meio de round na ordem IGL, AWP, ENTRY, LURKER, ANCHOR. */
  tr: string[];
  /** Onde cada função segura no padrão, na mesma ordem: sempre um caminho de verdade, nunca a base. O LURKER é o dono do A e a ANCHOR, do B. */
  ct: string[];
  siteA: string;
  siteB: string;
  mid: string;
  smokes: string[];
  molly: string;
  /** [landmark, texto, dx, dy], deslocamento no viewBox 1000×1000 do radar. */
  calloutLabels: [string, string, number, number][];
}

export const MAP_UNIT_POSITIONS: Record<MapId, MapUnitPositions> = {
  de_mirage: {
    tr: ['PalaceInterior', 'TopofMid', 'Scaffolding', 'Apartments', 'TRamp'],
    ct: ['Connector', 'SnipersNest', 'Catwalk', 'BombsiteA', 'BombsiteB'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Middle',
    smokes: ['Stairs', 'Jungle', 'CTSpawn'], molly: 'Scaffolding',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 0, 52], ['BombsiteB', 'SITE B', 0, -48], ['Middle', 'MID', 0, -32],
      ['PalaceInterior', 'PALACE', 24, 32], ['Stairs', 'STAIRS', 27, -48],
      ['Jungle', 'JUNGLE', -52, -44], ['CTSpawn', 'CT', 0, 50],
    ],
  },
  de_inferno: {
    tr: ['TopofMid', 'Middle', 'Balcony', 'Banana', 'Apartments'],
    ct: ['Pit', 'Arch', 'Banana', 'BombsiteA', 'BombsiteB'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Middle',
    smokes: ['Library', 'Arch', 'Pit'], molly: 'Quad',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 0, 44], ['BombsiteB', 'SITE B', -58, 0], ['Middle', 'MEIO', 0, -32],
      ['Banana', 'BANANA', -58, 0], ['Balcony', 'VARANDA', 0, 42], ['Library', 'BIBLIOTECA', -10, -44],
      ['Arch', 'ARCO', -46, 0], ['Pit', 'PIT', 0, 44],
    ],
  },
  de_dust2: {
    tr: ['LongA', 'TopofMid', 'Catwalk', 'UpperTunnel', 'Side'],
    ct: ['ShortStairs', 'MidDoors', 'LongA', 'UnderA', 'BombsiteB'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Middle',
    smokes: ['CTSpawn', 'ARamp', 'MidDoors'], molly: 'ExtendedA',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 0, -44], ['BombsiteB', 'SITE B', 0, -44], ['Middle', 'MEIO', 0, 34],
      ['LongA', 'FUNDO', 0, 42], ['Catwalk', 'SHORT', 0, 34], ['UpperTunnel', 'TÚNEL', 0, 42],
      ['CTSpawn', 'CT', 0, 42],
    ],
  },
  de_ancient: {
    tr: ['MainHall', 'Middle', 'SideHall', 'Ramp', 'MainHall'],
    ct: ['SideHall', 'TopofMid', 'SideEntrance', 'BombsiteA', 'BombsiteB'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Middle',
    smokes: ['CTSpawn', 'House', 'TopofMid'], molly: 'BombsiteA',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 0, -48], ['BombsiteB', 'SITE B', 0, -46], ['Middle', 'MEIO', 0, 34],
      ['MainHall', 'MAIN A', 0, 42], ['SideHall', 'DONUT', 0, 42], ['SideEntrance', 'CAVERNA', -10, 40],
      ['Ramp', 'RAMPA B', 0, 42], ['CTSpawn', 'CT', 0, -42],
    ],
  },
  de_anubis: {
    tr: ['Main', 'MidDoors', 'Walkway', 'OutsideLong', 'Canal'],
    ct: ['Walkway', 'Middle', 'Connector', 'BombsiteA', 'BombsiteB'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Middle',
    smokes: ['Heaven', 'TunnelStairs', 'Fountain'], molly: 'BombsiteA',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 0, -40], ['BombsiteB', 'SITE B', -50, -34], ['Middle', 'MEIO', 0, -34],
      ['Heaven', 'HEAVEN', 0, -40], ['Main', 'MAIN A', 0, 42], ['OutsideLong', 'MAIN B', -46, 34],
      ['Bridge', 'PONTE', 0, 40], ['Canal', 'CANAL', 46, 30],
    ],
  },
  de_nuke: {
    tr: ['Lobby', 'Red', 'Hut', 'Silo', 'Squeaky'],
    ct: ['Rafters', 'Garage', 'Mini', 'BombsiteA', 'Ramp'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Outside',
    smokes: ['Heaven', 'Hell', 'Garage'], molly: 'Mini',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 40, -10], ['BombsiteB', 'SITE B', 62, 14], ['Outside', 'FORA', -36, 40],
      ['Lobby', 'LOBBY', -52, 0], ['Ramp', 'RAMPA', 0, -34], ['Secret', 'SECRET', 0, 42],
      ['Heaven', 'HEAVEN', 66, -26], ['Garage', 'GARAGEM', 52, 0],
    ],
  },
  de_train: {
    tr: ['Ivy', 'TMain', 'ElectricalBox', 'BackofB', 'LongDog'],
    ct: ['Connector', 'Tunnels', 'ElectricalBox', 'BombsiteA', 'BombsiteB'],
    siteA: 'BombsiteA', siteB: 'BombsiteB', mid: 'Connector',
    smokes: ['Connector', 'Tunnels', 'Ivy'], molly: 'BombsiteA',
    calloutLabels: [
      ['BombsiteA', 'SITE A', 40, 36], ['BombsiteB', 'SITE B', 0, 44], ['Connector', 'CONECTOR', 40, 34],
      ['Ivy', 'IVY', 0, -36], ['TMain', 'MAIN A', -52, 0], ['LongDog', 'POPDOG', -52, 0],
      ['BackofB', 'FUNDO B', 0, 42], ['Tunnels', 'TÚNEL CT', 0, 42],
    ],
  },
};

/**
 * Corredores caminháveis entre landmarks. As unidades andam de vértice em vértice,
 * então as rotas dos planos podem citar só os pontos importantes.
 * Mirage: o rato não liga o beco ao L. Na malha do mapa o túnel termina embaixo de uma laje fechada, e o
 * corredor que existia aqui subia através dela.
 */
export const MAP_LANES: Record<MapId, [string, string][]> = {
  de_mirage: [
    ['TSpawn', 'TopofMid'], ['TSpawn', 'PalaceAlley'], ['TSpawn', 'SideAlley'], ['SideAlley', 'TopofMid'],
    ['SideAlley', 'House'], ['House', 'BackAlley'], ['BackAlley', 'Apartments'],
    ['Apartments', 'BombsiteB'], ['Apartments', 'Truck'], ['Truck', 'BombsiteB'],
    ['PalaceAlley', 'TRamp'], ['PalaceAlley', 'PalaceInterior'], ['PalaceInterior', 'Scaffolding'],
    ['Scaffolding', 'BombsiteA'], ['TRamp', 'Scaffolding'], ['TRamp', 'BombsiteA'],
    ['TopofMid', 'Middle'], ['Middle', 'Catwalk'], ['Middle', 'Underpass'], ['Middle', 'Connector'],
    ['Catwalk', 'BombsiteB'], ['Catwalk', 'Ladder'], ['Ladder', 'SnipersNest'],
    ['Connector', 'Stairs'], ['Connector', 'Jungle'], ['Stairs', 'BombsiteA'], ['Stairs', 'Jungle'],
    ['Jungle', 'BombsiteA'], ['Jungle', 'CTSpawn'], ['Jungle', 'SnipersNest'],
    ['CTSpawn', 'BombsiteA'], ['CTSpawn', 'Shop'], ['SnipersNest', 'Shop'], ['Shop', 'BombsiteB'],
  ],
  de_inferno: [
    ['TSpawn', 'LowerMid'], ['LowerMid', 'TRamp'], ['LowerMid', 'Upstairs'], ['LowerMid', 'Bridge'],
    ['TRamp', 'Middle'], ['TRamp', 'Banana'], ['Middle', 'TopofMid'], ['Middle', 'Underpass'],
    ['Bridge', 'Deck'], ['Upstairs', 'Kitchen'], ['Kitchen', 'Deck'], ['Kitchen', 'Underpass'],
    ['Deck', 'SecondMid'], ['Underpass', 'SecondMid'], ['SecondMid', 'BackAlley'], ['SecondMid', 'Apartments'],
    ['SecondMid', 'TopofMid'], ['BackAlley', 'Apartments'], ['Apartments', 'Balcony'], ['Apartments', 'Quad'],
    ['Balcony', 'Quad'], ['Balcony', 'Pit'], ['Pit', 'BombsiteA'], ['Quad', 'BombsiteA'],
    ['TopofMid', 'Quad'], ['TopofMid', 'BombsiteA'], ['TopofMid', 'Arch'], ['Arch', 'Library'],
    ['Arch', 'BombsiteA'], ['Arch', 'CTSpawn'], ['Library', 'BombsiteA'], ['Library', 'CTSpawn'],
    ['Banana', 'BombsiteB'], ['BombsiteB', 'Ruins'], ['Banana', 'Ruins'], ['Ruins', 'CTSpawn'],
  ],
  de_dust2: [
    ['TSpawn', 'TRamp'], ['TSpawn', 'TopofMid'], ['TSpawn', 'OutsideLong'], ['TRamp', 'OutsideTunnel'],
    ['OutsideTunnel', 'TopofMid'], ['OutsideTunnel', 'UpperTunnel'], ['UpperTunnel', 'BombsiteB'],
    ['UpperTunnel', 'TunnelStairs'], ['TunnelStairs', 'LowerTunnel'], ['LowerTunnel', 'Middle'],
    ['TopofMid', 'Middle'], ['TopofMid', 'Catwalk'], ['TopofMid', 'OutsideLong'], ['Middle', 'Catwalk'],
    ['Middle', 'MidDoors'], ['MidDoors', 'CTSpawn'], ['MidDoors', 'BDoors'], ['BDoors', 'BombsiteB'],
    ['BDoors', 'Hole'], ['Hole', 'BombsiteB'], ['Catwalk', 'ShortStairs'], ['ShortStairs', 'ExtendedA'],
    ['ExtendedA', 'BombsiteA'], ['ExtendedA', 'CTSpawn'], ['OutsideLong', 'LongDoors'], ['LongDoors', 'Side'],
    ['LongDoors', 'Pit'], ['Side', 'Pit'], ['Side', 'LongA'], ['Pit', 'LongA'], ['LongA', 'ARamp'],
    ['ARamp', 'BombsiteA'], ['ARamp', 'UnderA'], ['UnderA', 'CTSpawn'], ['UnderA', 'BombsiteA'],
  ],
  de_ancient: [
    ['TSpawn', 'MainHall'], ['TSpawn', 'Middle'], ['TSpawn', 'Tunnel'], ['Tunnel', 'Water'], ['Water', 'Ruins'],
    ['Ruins', 'Ramp'], ['Ruins', 'TSideLower'], ['TSideLower', 'Ramp'], ['TSideLower', 'TSideUpper'],
    ['TSideUpper', 'Middle'], ['TSideUpper', 'SideEntrance'], ['SideEntrance', 'BombsiteB'],
    ['Ramp', 'BombsiteB'], ['Middle', 'TopofMid'], ['Middle', 'SideHall'], ['SideHall', 'BombsiteA'],
    ['MainHall', 'BombsiteA'], ['TopofMid', 'House'], ['House', 'CTSpawn'], ['House', 'BombsiteA'],
    ['House', 'Alley'], ['Alley', 'BombsiteB'], ['Alley', 'CTSpawn'], ['CTSpawn', 'BombsiteA'],
  ],
  de_anubis: [
    ['TSpawn', 'Street'], ['TSpawn', 'Ruins'], ['TSpawn', 'Bridge'], ['Street', 'TStairs'],
    ['Street', 'TSideUpper'], ['TStairs', 'TSideUpper'], ['TStairs', 'Canal'], ['TSideUpper', 'Main'],
    ['Main', 'Fountain'], ['Main', 'Walkway'], ['Canal', 'Walkway'], ['Canal', 'MidDoors'],
    ['Canal', 'Connector'], ['Fountain', 'BombsiteA'], ['Walkway', 'BombsiteA'], ['BombsiteA', 'Heaven'],
    ['BombsiteA', 'TunnelStairs'], ['Heaven', 'TunnelStairs'], ['TunnelStairs', 'Tunnel'],
    ['TunnelStairs', 'Middle'], ['Tunnel', 'CTSpawn'], ['CTSpawn', 'Water'], ['CTSpawn', 'CTSideUpper'],
    ['CTSideUpper', 'PalaceInterior'], ['CTSideUpper', 'SnipersNest'], ['PalaceInterior', 'Middle'],
    ['PalaceInterior', 'Bricks'], ['PalaceInterior', 'LowerTunnel'], ['LowerTunnel', 'SnipersNest'],
    ['LowerTunnel', 'Alley'], ['SnipersNest', 'Alley'], ['Alley', 'Bricks'], ['Alley', 'BombsiteB'],
    ['Bricks', 'BackofB'], ['BackofB', 'BombsiteB'], ['BackofB', 'Connector'], ['Connector', 'Bridge'],
    ['BombsiteB', 'OutsideLong'], ['OutsideLong', 'Ruins'], ['Bridge', 'MidDoors'], ['MidDoors', 'Middle'],
  ],
  de_nuke: [
    ['TSpawn', 'Yard'], ['TSpawn', 'Lobby'], ['Yard', 'Silo'], ['Silo', 'Red'], ['Silo', 'Outside'], ['Red', 'Outside'],
    ['Red', 'Cross'], ['Outside', 'Cross'], ['Outside', 'Mini'], ['Outside', 'Garage'], ['Outside', 'Main'],
    ['Cross', 'Secret'], ['Cross', 'Garage'], ['Main', 'Garage'], ['Main', 'CTSpawn'], ['Garage', 'CTSpawn'],
    ['Lobby', 'Hut'], ['Lobby', 'Squeaky'], ['Lobby', 'Vending'], ['Lobby', 'Trophy'], ['Vending', 'Trophy'],
    ['Trophy', 'Control'], ['Control', 'Ramp'], ['Ramp', 'BombsiteB'], ['Ramp', 'Admin'], ['Hut', 'BombsiteA'],
    ['Hut', 'HutRoof'], ['Squeaky', 'BombsiteA'], ['HutRoof', 'Rafters'],
    ['Rafters', 'Crane'], ['Crane', 'BombsiteA'], ['Rafters', 'BombsiteA'], ['Heaven', 'Catwalk'], ['Heaven', 'Hell'],
    ['Hell', 'BombsiteA'], ['Hell', 'Rafters'], ['Hell', 'LockerRoom'], ['Hell', 'Admin'], ['LockerRoom', 'CTSpawn'],
    ['Catwalk', 'CTSpawn'], ['Mini', 'BombsiteA'], ['Secret', 'Tunnels'],
    ['Tunnels', 'BombsiteB'], ['Tunnels', 'Decon'], ['Tunnels', 'Observation'], ['Decon', 'BombsiteB'],
    ['Observation', 'BombsiteB'], ['Vents', 'BombsiteB'],
  ],
  de_train: [
    ['TSpawn', 'TStairs'], ['TSpawn', 'Dumpster'], ['Dumpster', 'Alley'], ['Dumpster', 'TMain'],
    ['Alley', 'Ivy'], ['Ivy', 'Tunnels'], ['TStairs', 'TMain'], ['TMain', 'ElectricalBox'],
    ['TMain', 'TSideUpper'], ['TSideUpper', 'LongDog'], ['TSideUpper', 'ElectricalBox'],
    ['LongDog', 'ElectricalBox'], ['LongDog', 'BackofB'], ['BackofB', 'BombsiteB'],
    ['ElectricalBox', 'BombsiteA'], ['ElectricalBox', 'Connector'], ['Connector', 'BombsiteA'],
    ['Connector', 'BombsiteB'], ['Connector', 'Tunnels'], ['Tunnels', 'BombsiteA'], ['Tunnels', 'CTSpawn'],
    ['BombsiteB', 'Entrance'], ['Entrance', 'CTSpawn'],
  ],
};

/**
 * Corredores que só o mapa de verdade usa, com os metros a pé. O simulador de corredor não os conhece e continua dando os
 * mesmos rounds. Train: do respawn do TR a escada sobe direto para o popdog, e de lá se cai no fundo B.
 */
export const STAGE_LANES: Partial<Record<MapId, Readonly<Record<string, number>>>> = {
  de_train: { 'TStairs|TSideUpper': 36.7, 'TSideUpper|BackofB': 53 },
};

type PlanInput = Omit<TacticalPlan, 'mapId' | 'impactLabel'>;

function plans(mapId: MapId, list: PlanInput[]): TacticalPlan[] {
  return list.map((p) => ({
    ...p,
    mapId,
    impactLabel: `+${p.winProbBonus}% Prob. Round • +${p.moraleBonus} Moral`,
  }));
}

export const MAP_TACTICAL_PLANS: Record<MapId, TacticalPlan[]> = {
  de_mirage: plans('de_mirage', [
    {
      id: 'mirage-exec-a', name: 'Execução A pela Palace',
      routes: [['PalaceInterior', 'BombsiteA'], ['TRamp', 'Scaffolding', 'BombsiteA'], ['Middle', 'Connector']],
      smokes: ['Stairs', 'Jungle', 'CTSpawn'], flash: 'BombsiteA', molly: 'Scaffolding',
      note: 'Fechem escada, jungle e CT. Flash alta antes da saída do Palace.',
      winProbBonus: 8, moraleBonus: 6,
      ctRotations: [['SnipersNest', 'Jungle'], ['BombsiteB', 'Shop'], ['CTSpawn', 'BombsiteA']],
    },
    {
      id: 'mirage-split-b', name: 'Split B pelo meio',
      routes: [['Middle', 'Catwalk', 'BombsiteB'], ['Apartments', 'BombsiteB']],
      smokes: ['SnipersNest', 'Connector'], flash: 'Apartments', molly: 'Truck',
      note: 'Cortem a janela e o conector. Sincronizem a entrada do tapete com o avanço pelo short.',
      winProbBonus: 6, moraleBonus: 4,
      ctRotations: [['CTSpawn', 'Shop'], ['Jungle', 'SnipersNest'], ['SnipersNest', 'Shop']],
    },
    {
      id: 'mirage-default', name: 'Default com pick no meio',
      routes: [['TSpawn', 'Middle'], ['TRamp', 'Scaffolding'], ['Apartments', 'Truck']],
      smokes: ['SnipersNest'], flash: 'Middle', molly: 'Connector',
      note: 'Duplas nas pontas. Ganhem espaço no meio e queimem o conector.',
      winProbBonus: 4, moraleBonus: 5,
      ctRotations: [['Jungle', 'Connector'], ['Stairs', 'BombsiteA']],
    },
    {
      id: 'mirage-exec-b', name: 'Execução B pelo tapete',
      routes: [['Apartments', 'Truck', 'BombsiteB'], ['Apartments', 'BombsiteB'], ['Middle', 'Catwalk']],
      smokes: ['Shop', 'SnipersNest'], flash: 'BombsiteB', molly: 'Truck',
      note: 'Mercado fechado na porta e na janela, molotov na van. O par do meio segura a rotação pelo short.',
      winProbBonus: 7, moraleBonus: 4,
      ctRotations: [['Jungle', 'SnipersNest'], ['CTSpawn', 'Shop'], ['SnipersNest', 'Shop']],
    },
  ]),
  de_inferno: plans('de_inferno', [
    {
      id: 'inferno-exec-a', name: 'Split A por apê e meio',
      routes: [['Apartments', 'Balcony', 'BombsiteA'], ['Middle', 'TopofMid', 'BombsiteA'], ['SecondMid', 'TopofMid', 'Arch']],
      smokes: ['Library', 'Arch', 'CTSpawn'], flash: 'BombsiteA', molly: 'Pit',
      note: 'Biblioteca e arco fechados. Varanda salta junto com o topo do meio.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['Ruins', 'CTSpawn'], ['Arch', 'BombsiteA'], ['BombsiteB', 'Ruins']],
    },
    {
      id: 'inferno-exec-b', name: 'Execução B pela banana',
      routes: [['Banana', 'BombsiteB'], ['TRamp', 'Banana', 'BombsiteB'], ['Middle', 'TopofMid']],
      smokes: ['Ruins', 'CTSpawn'], flash: 'BombsiteB', molly: 'Ruins',
      note: 'Banana dominada antes de sair. CT e caixão com smoke, um segura o meio contra o flanco.',
      winProbBonus: 8, moraleBonus: 5,
      ctRotations: [['Arch', 'CTSpawn'], ['Library', 'CTSpawn'], ['Ruins', 'BombsiteB']],
    },
    {
      id: 'inferno-default', name: 'Default com controle de banana',
      routes: [['TRamp', 'Banana'], ['Kitchen', 'Deck', 'SecondMid'], ['Middle']],
      smokes: ['TopofMid'], flash: 'Banana', molly: 'Banana',
      note: 'Molotov no primeiro contato da banana. Segundo meio trava a rotação sem dar a cara.',
      winProbBonus: 4, moraleBonus: 5,
      ctRotations: [['BombsiteB', 'Banana'], ['Pit', 'BombsiteA']],
    },
    {
      id: 'inferno-pit-a', name: 'Split A por pit e arco',
      routes: [['BackAlley', 'Apartments', 'Balcony', 'Pit', 'BombsiteA'], ['TopofMid', 'Arch', 'Library']],
      smokes: ['CTSpawn', 'Quad'], flash: 'Pit', molly: 'Library',
      note: 'Xuxa limpa o pit primeiro. O par do meio corta a chegada pela biblioteca.',
      winProbBonus: 6, moraleBonus: 4,
      ctRotations: [['Ruins', 'CTSpawn'], ['Library', 'Arch']],
    },
  ]),
  de_dust2: plans('de_dust2', [
    {
      id: 'dust2-exec-long', name: 'Execução A pelo fundo',
      routes: [['OutsideLong', 'LongDoors', 'LongA', 'ARamp', 'BombsiteA'], ['LongDoors', 'Side', 'LongA', 'ARamp'], ['Catwalk', 'ShortStairs']],
      smokes: ['CTSpawn', 'UnderA'], flash: 'LongDoors', molly: 'ARamp',
      note: 'Duas flashes na porta do fundo. Cruzem só com o CT fechado.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['UnderA', 'BombsiteA'], ['CTSpawn', 'UnderA'], ['MidDoors', 'CTSpawn'], ['BombsiteB', 'BDoors']],
    },
    {
      id: 'dust2-split-a', name: 'Split A por short e fundo',
      routes: [['TopofMid', 'Catwalk', 'ShortStairs', 'ExtendedA', 'BombsiteA'], ['LongDoors', 'LongA', 'ARamp', 'BombsiteA']],
      smokes: ['MidDoors', 'CTSpawn'], flash: 'ExtendedA', molly: 'BombsiteA',
      note: 'Xbox fechado para subir o short. Fundo espera o contato do short para cruzar.',
      winProbBonus: 8, moraleBonus: 6,
      ctRotations: [['CTSpawn', 'ExtendedA'], ['MidDoors', 'CTSpawn'], ['BombsiteB', 'BDoors']],
    },
    {
      id: 'dust2-exec-b', name: 'Split B pelo meio',
      routes: [['OutsideTunnel', 'UpperTunnel', 'BombsiteB'], ['LowerTunnel', 'Middle', 'MidDoors', 'BDoors', 'BombsiteB']],
      smokes: ['BDoors', 'CTSpawn'], flash: 'BombsiteB', molly: 'Hole',
      note: 'Três no túnel, dois pelo meio. A porta abre quando a flash do túnel estourar.',
      winProbBonus: 7, moraleBonus: 4,
      ctRotations: [['MidDoors', 'BDoors'], ['CTSpawn', 'BDoors'], ['ARamp', 'CTSpawn']],
    },
    {
      id: 'dust2-default', name: 'Default com pick no meio',
      routes: [['LongDoors', 'Pit'], ['TopofMid', 'Middle'], ['OutsideTunnel', 'UpperTunnel']],
      smokes: ['MidDoors'], flash: 'Middle', molly: 'ShortStairs',
      note: 'AWP no meio, pressão nas pontas. Leiam a rotação antes de escolher o bomb.',
      winProbBonus: 4, moraleBonus: 5,
      ctRotations: [['CTSpawn', 'ExtendedA']],
    },
  ]),
  de_ancient: plans('de_ancient', [
    {
      id: 'ancient-exec-a', name: 'Split A por main e donut',
      routes: [['MainHall', 'BombsiteA'], ['Middle', 'SideHall', 'BombsiteA'], ['Middle', 'TopofMid']],
      smokes: ['CTSpawn', 'House'], flash: 'BombsiteA', molly: 'SideHall',
      note: 'CT e casa fechados. Donut entra um tempo depois da main.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['TopofMid', 'House'], ['Alley', 'CTSpawn'], ['House', 'BombsiteA']],
    },
    {
      id: 'ancient-exec-b', name: 'Split B por rampa e caverna',
      routes: [['Ruins', 'Ramp', 'BombsiteB'], ['TSideUpper', 'SideEntrance', 'BombsiteB'], ['Middle']],
      smokes: ['Alley', 'SideEntrance'], flash: 'BombsiteB', molly: 'BombsiteB',
      note: 'Smoke longa no beco. Rampa puxa a mira e a caverna fecha o crossfire.',
      winProbBonus: 8, moraleBonus: 5,
      ctRotations: [['House', 'Alley'], ['CTSpawn', 'Alley'], ['Alley', 'BombsiteB']],
    },
    {
      id: 'ancient-mid', name: 'Default com controle de meio',
      routes: [['Middle', 'TopofMid', 'House'], ['TSideUpper', 'SideEntrance'], ['TSpawn', 'MainHall']],
      smokes: ['TopofMid', 'SideHall'], flash: 'TopofMid', molly: 'House',
      note: 'Ganhem o topo do meio e cortem o mapa. Bomb se decide pela rotação deles.',
      winProbBonus: 5, moraleBonus: 6,
      ctRotations: [['House', 'TopofMid']],
    },
  ]),
  de_anubis: plans('de_anubis', [
    {
      id: 'anubis-exec-a', name: 'Split A por main e canal',
      routes: [['TSideUpper', 'Main', 'BombsiteA'], ['Canal', 'Walkway', 'BombsiteA'], ['MidDoors', 'Middle']],
      smokes: ['Heaven', 'TunnelStairs'], flash: 'BombsiteA', molly: 'Fountain',
      note: 'Heaven e escada do túnel fechados. Canal sai junto com a main.',
      winProbBonus: 8, moraleBonus: 5,
      ctRotations: [['PalaceInterior', 'TunnelStairs'], ['BombsiteB', 'Alley'], ['TunnelStairs', 'BombsiteA']],
    },
    {
      id: 'anubis-exec-b', name: 'Split B por main e conector',
      routes: [['Ruins', 'OutsideLong', 'BombsiteB'], ['Bridge', 'Connector', 'BackofB', 'BombsiteB']],
      smokes: ['Alley', 'Bricks'], flash: 'BombsiteB', molly: 'BackofB',
      note: 'Fechem beco e tijolos. O conector isola o fundo do bomb antes da entrada.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['PalaceInterior', 'Bricks'], ['Heaven', 'TunnelStairs'], ['TunnelStairs', 'Middle']],
    },
    {
      id: 'anubis-mid-b', name: 'Split B pela ponte',
      routes: [['Bridge', 'MidDoors', 'Middle', 'PalaceInterior', 'Bricks'], ['OutsideLong', 'BombsiteB'], ['Connector', 'BackofB']],
      smokes: ['CTSideUpper', 'TunnelStairs'], flash: 'Middle', molly: 'Bricks',
      note: 'Dois atravessam a ponte e o palácio. A main só entra quando os tijolos caírem.',
      winProbBonus: 6, moraleBonus: 6,
      ctRotations: [['PalaceInterior', 'LowerTunnel'], ['Heaven', 'TunnelStairs']],
    },
    {
      id: 'anubis-default', name: 'Default com pick no meio',
      routes: [['Ruins', 'OutsideLong'], ['Bridge', 'MidDoors'], ['TSideUpper', 'Main']],
      smokes: ['Middle'], flash: 'MidDoors', molly: 'Walkway',
      note: 'Espaço nas duas mains e um no meio. Guardem as utilitárias da execução.',
      winProbBonus: 4, moraleBonus: 5,
      ctRotations: [['Heaven', 'BombsiteA'], ['TunnelStairs', 'Middle']],
    },
  ]),
  de_nuke: plans('de_nuke', [
    {
      id: 'nuke-exec-a', name: 'Execução A por hut e squeaky',
      routes: [['Lobby', 'Hut', 'BombsiteA'], ['Lobby', 'Squeaky', 'BombsiteA'], ['Silo', 'Outside', 'Mini']],
      smokes: ['Heaven', 'Hell'], flash: 'BombsiteA', molly: 'Rafters',
      note: 'Heaven e hell fechados. Hut e squeaky abrem no mesmo tempo, mini corta a saída.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['Garage', 'Mini'], ['Ramp', 'Hell'], ['Heaven', 'Rafters']],
    },
    {
      id: 'nuke-secret-b', name: 'B pelo secret',
      routes: [['Red', 'Cross', 'Secret', 'Tunnels', 'BombsiteB'], ['Silo', 'Red', 'Cross', 'Secret'], ['Lobby', 'Trophy']],
      smokes: ['Garage', 'Mini', 'Outside'], flash: 'Garage', molly: 'Garage',
      note: 'Parede de smokes fora. Passem os três para o secret e segurem lobby com ruído.',
      winProbBonus: 8, moraleBonus: 6,
      ctRotations: [['Heaven', 'Ramp'], ['Garage', 'CTSpawn'], ['Hell', 'Ramp']],
    },
    {
      id: 'nuke-ramp-b', name: 'Execução B pela rampa',
      routes: [['Lobby', 'Trophy', 'Control', 'Ramp', 'BombsiteB'], ['Vending', 'Trophy', 'Control', 'Ramp'], ['Outside']],
      smokes: ['Admin', 'Ramp'], flash: 'Ramp', molly: 'Control',
      note: 'Flash alta pelo controle. Desçam em bloco antes da rotação do heaven.',
      winProbBonus: 6, moraleBonus: 5,
      ctRotations: [['Hell', 'Admin'], ['Heaven', 'Hell'], ['BombsiteB', 'Observation']],
    },
    {
      id: 'nuke-main-a', name: 'Split A por fora e hut',
      routes: [['Red', 'Outside', 'Mini', 'BombsiteA'], ['Silo', 'Outside', 'Main'], ['Lobby', 'Hut', 'BombsiteA']],
      smokes: ['Garage', 'Cross'], flash: 'Mini', molly: 'Rafters',
      note: 'Garagem fechada. Três ganham o pátio e entram pela main, a dupla do lobby abre pelo hut.',
      winProbBonus: 6, moraleBonus: 5,
      ctRotations: [['Garage', 'Outside'], ['Hell', 'BombsiteA'], ['Ramp', 'Hell']],
    },
    {
      id: 'nuke-hell-a', name: 'A pelo hell, subindo da rampa',
      routes: [['Lobby', 'Trophy', 'Control', 'Ramp', 'Admin', 'Hell', 'BombsiteA'], ['Trophy', 'Control', 'Ramp'], ['Lobby', 'Hut', 'BombsiteA']],
      smokes: ['Ramp', 'Heaven'], flash: 'Admin', molly: 'Hell',
      note: 'Rampa tomada, o grupo sobe pelo hell e pega o bomb pelas costas. O hut só entra no contato.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['Heaven', 'Hell'], ['BombsiteA', 'Rafters'], ['Garage', 'LockerRoom']],
    },
    {
      id: 'nuke-split-b', name: 'Split B por rampa e secret',
      routes: [['Lobby', 'Trophy', 'Control', 'Ramp', 'BombsiteB'], ['Red', 'Cross', 'Secret', 'Tunnels', 'BombsiteB']],
      smokes: ['Admin', 'Garage'], flash: 'Ramp', molly: 'Decon',
      note: 'Dois times, uma hora só: a rampa espera o secret chegar no túnel para descer.',
      winProbBonus: 7, moraleBonus: 6,
      ctRotations: [['Hell', 'Admin'], ['Garage', 'Secret'], ['BombsiteB', 'Observation']],
    },
    {
      id: 'nuke-default', name: 'Default com controle de fora',
      routes: [['Yard', 'Silo', 'Red'], ['Yard', 'Silo', 'Outside'], ['Lobby', 'Hut']],
      smokes: ['Garage'], flash: 'Outside', molly: 'Mini',
      note: 'Silo dá cobertura para ganhar o vermelho. Lobby segura a agressão da rampa.',
      winProbBonus: 4, moraleBonus: 4,
      ctRotations: [['Garage', 'Outside']],
    },
  ]),
  de_train: plans('de_train', [
    {
      id: 'train-exec-a', name: 'Execução A por ivy e main',
      routes: [['Alley', 'Ivy', 'Tunnels', 'BombsiteA'], ['TMain', 'ElectricalBox', 'BombsiteA'], ['TSideUpper', 'LongDog']],
      smokes: ['Connector', 'Tunnels'], flash: 'BombsiteA', molly: 'ElectricalBox',
      note: 'Conector e túnel fechados. Ivy sai no som da main.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['BombsiteB', 'Connector'], ['Entrance', 'CTSpawn'], ['Tunnels', 'BombsiteA']],
    },
    {
      id: 'train-exec-b', name: 'Execução B pelo fundo',
      routes: [['TSideUpper', 'LongDog', 'BackofB', 'BombsiteB'], ['LongDog', 'BackofB', 'BombsiteB'], ['TMain', 'ElectricalBox', 'Connector']],
      smokes: ['Entrance', 'Connector'], flash: 'BombsiteB', molly: 'BombsiteB',
      note: 'Fechem a entrada CT e o conector. O par do conector trava a rotação do A.',
      winProbBonus: 7, moraleBonus: 5,
      ctRotations: [['Connector', 'BombsiteB'], ['Tunnels', 'CTSpawn'], ['CTSpawn', 'Entrance']],
    },
    {
      id: 'train-pop-a', name: 'Split A por popdog e main',
      routes: [['TSideUpper', 'ElectricalBox', 'BombsiteA'], ['Dumpster', 'TMain', 'ElectricalBox'], ['Alley', 'Ivy']],
      smokes: ['Tunnels', 'Ivy'], flash: 'ElectricalBox', molly: 'Connector',
      note: 'Popdog cai entre os vagões com a main avançando. Ivy só segura quem recua.',
      winProbBonus: 6, moraleBonus: 6,
      ctRotations: [['Connector', 'BombsiteA'], ['BombsiteB', 'Connector']],
    },
    {
      id: 'train-default', name: 'Default com AWP no ivy',
      routes: [['Alley', 'Ivy'], ['TMain'], ['LongDog', 'BackofB']],
      smokes: ['Connector'], flash: 'TMain', molly: 'Tunnels',
      note: 'Informação de ivy e fundo B. Esperem a primeira smoke deles para bater.',
      winProbBonus: 4, moraleBonus: 5,
      ctRotations: [['Tunnels', 'Ivy']],
    },
  ]),
};

export function findPlan(mapId: MapId, planId: string | null): TacticalPlan | undefined {
  return MAP_TACTICAL_PLANS[mapId].find((p) => p.id === planId);
}

export interface MapAssets {
  meta: MapMeta;
  buffer: ArrayBuffer;
  radarUrl: string;
  /** Andar de baixo (Nuke e Train). */
  radarLowerUrl?: string;
}

// Guarda a Promise para que pedidos simultâneos dividam o mesmo download.
const assetCache = new Map<MapId, Promise<MapAssets>>();

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao carregar ${url} (HTTP ${res.status})`);
  return res;
}

async function fetchMapAssets(mapId: MapId): Promise<MapAssets> {
  const file = (part: string) => assetUrl(`maps3d/${mapId}${part}`);
  const [meta, buffer] = await Promise.all([
    fetchOk(file('_meta.json')).then((r) => r.json() as Promise<MapMeta>),
    fetchOk(file('.bin')).then(assetBytes),
  ]);
  return {
    meta,
    buffer,
    radarUrl: file('_radar.png'),
    ...(meta.hasLowerRadar ? { radarLowerUrl: file('_radar_lower.png') } : {}),
  };
}

/** Baixa malha e metadados sob demanda. Uma falha não fica em cache. */
export function loadMapAssets(mapId: MapId): Promise<MapAssets> {
  const cached = assetCache.get(mapId);
  if (cached) return cached;
  const pending = fetchMapAssets(mapId);
  assetCache.set(mapId, pending);
  pending.catch(() => assetCache.delete(mapId));
  return pending;
}
