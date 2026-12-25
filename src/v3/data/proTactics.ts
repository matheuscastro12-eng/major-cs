// Leitura de Tier 1 de cada mapa, só para a transmissão: apelido de cada posição de CT, ângulos que ela segura,
// ordem em que o TR limpa o bomb e o tempo de cada granada. Os nós são landmarks reais; o apelido é só texto.
// A simulação não lê nada daqui.
import type { MapId, PlayerRole, TacticalPlan } from '../types.ts';

export interface HoldSpot {
  role: PlayerRole;
  /** Landmark de MAP_UNIT_POSITIONS.ct na mesma função. */
  node: string;
  /** Como o time chama. */
  call: string;
  /** De onde o TR pode vir, na ordem em que a mira visita. */
  watch: string[];
}

export interface MapTactics {
  setup: string;
  ct: HoldSpot[];
  /** Ângulos de outras posições de CT que o técnico ou o IGL usam. */
  posts: Record<string, string[]>;
  /** Cantos que a entrada confere, em ordem, ao chegar em cada bomb. */
  clear: Record<'A' | 'B', string[]>;
  /** Por onde o CT volta para retomar: é o que o TR segura depois do plant. */
  retake: Record<'A' | 'B', string[]>;
}

const spot = (role: PlayerRole, node: string, call: string, ...watch: string[]): HoldSpot => ({ role, node, call, watch });

export const PRO_TACTICS: Record<MapId, MapTactics> = {
  de_mirage: {
    setup: '1-3-1: AWP na janela, conector e short no meio, um dono no A e a âncora na van',
    ct: [
      spot('IGL', 'Connector', 'Conector', 'Middle', 'Jungle'), spot('AWP', 'SnipersNest', 'Janela', 'Ladder', 'Jungle'),
      spot('ENTRY', 'Catwalk', 'Short', 'Middle', 'Ladder'), spot('LURKER', 'BombsiteA', 'Triple / Ticket', 'Scaffolding', 'TRamp', 'Stairs'),
      spot('ANCHOR', 'BombsiteB', 'Van / Bench', 'Apartments', 'Catwalk', 'Truck'),
    ],
    posts: { Jungle: ['Connector', 'Stairs'], Stairs: ['BombsiteA', 'Connector'], CTSpawn: ['BombsiteA', 'Jungle'] },
    // Firebox fica sob o andaime; Triple, no próprio bomb.
    clear: { A: ['Scaffolding', 'BombsiteA', 'Stairs', 'Jungle', 'CTSpawn'], B: ['Truck', 'BombsiteB', 'Shop', 'Catwalk'] },
    retake: { A: ['CTSpawn', 'Jungle', 'Stairs'], B: ['Shop', 'Catwalk'] },
  },
  de_inferno: {
    setup: 'Banana avançada com a âncora atrás, AWP no arco, pit e um dono no A',
    ct: [
      spot('IGL', 'Pit', 'Pit / Moto', 'Balcony', 'BombsiteA'), spot('AWP', 'Arch', 'Arco', 'TopofMid', 'BombsiteA'),
      spot('ENTRY', 'Banana', 'Banana', 'TRamp', 'BombsiteB'), spot('LURKER', 'BombsiteA', 'Bomb A / Biblioteca', 'TopofMid', 'Quad', 'Pit'),
      spot('ANCHOR', 'BombsiteB', 'Caixão / Primeira', 'Banana', 'Ruins'),
    ],
    posts: { Library: ['Arch', 'BombsiteA'], Ruins: ['Banana', 'BombsiteB'] },
    clear: { A: ['Quad', 'Pit', 'BombsiteA', 'Library', 'Arch'], B: ['BombsiteB', 'Ruins', 'CTSpawn'] },
    retake: { A: ['Library', 'Arch'], B: ['Ruins'] },
  },
  de_dust2: {
    setup: 'AWP na porta do meio, short, fundo, um dono no A e o carro no B',
    ct: [
      spot('IGL', 'ShortStairs', 'Short / Varanda', 'Catwalk', 'ExtendedA'), spot('AWP', 'MidDoors', 'Meio / Portas', 'Middle', 'BDoors'),
      spot('ENTRY', 'LongA', 'Fundo', 'Side', 'Pit'), spot('LURKER', 'UnderA', 'Rampa / Carro A', 'ARamp', 'CTSpawn'),
      spot('ANCHOR', 'BombsiteB', 'Carro / Janela B', 'UpperTunnel', 'Hole', 'BDoors'),
    ],
    posts: { CTSpawn: ['ExtendedA', 'MidDoors'], ARamp: ['LongA', 'BombsiteA'] },
    clear: { A: ['ARamp', 'BombsiteA', 'ExtendedA', 'UnderA'], B: ['BombsiteB', 'Hole', 'BDoors'] },
    retake: { A: ['UnderA', 'ExtendedA'], B: ['BDoors', 'Hole'] },
  },
  de_ancient: {
    setup: 'AWP no topo do meio, donut e caverna, e um dono em cada bomb',
    ct: [
      spot('IGL', 'SideHall', 'Donut', 'Middle', 'BombsiteA'), spot('AWP', 'TopofMid', 'Meio', 'Middle', 'House'),
      spot('ENTRY', 'SideEntrance', 'Caverna', 'TSideUpper', 'BombsiteB'), spot('LURKER', 'BombsiteA', 'Templo', 'MainHall', 'SideHall'),
      spot('ANCHOR', 'BombsiteB', 'Pilar B', 'Ramp', 'SideEntrance'),
    ],
    posts: { CTSpawn: ['BombsiteA', 'House'], House: ['BombsiteA', 'TopofMid'], Alley: ['BombsiteB', 'House'] },
    clear: { A: ['BombsiteA', 'SideHall', 'House', 'CTSpawn'], B: ['BombsiteB', 'SideEntrance', 'Alley'] },
    retake: { A: ['CTSpawn', 'House'], B: ['Alley'] },
  },
  de_anubis: {
    setup: 'AWP no meio, passarela do A, conector do B e um dono em cada bomb',
    ct: [
      spot('IGL', 'Walkway', 'Passarela A', 'Main', 'Canal'), spot('AWP', 'Middle', 'Meio', 'MidDoors', 'PalaceInterior'),
      spot('ENTRY', 'Connector', 'Conector B', 'Canal', 'Bridge'), spot('LURKER', 'BombsiteA', 'Bomb A / Heaven', 'Fountain', 'Walkway'),
      spot('ANCHOR', 'BombsiteB', 'Pilar B', 'OutsideLong', 'BackofB'),
    ],
    posts: {
      Heaven: ['BombsiteA', 'TunnelStairs'], TunnelStairs: ['Middle', 'BombsiteA'], Tunnel: ['TunnelStairs', 'CTSpawn'],
      PalaceInterior: ['Middle', 'Bricks'],
    },
    clear: { A: ['Fountain', 'BombsiteA', 'Heaven', 'TunnelStairs'], B: ['BombsiteB', 'BackofB', 'Alley'] },
    retake: { A: ['TunnelStairs', 'Heaven'], B: ['Alley', 'BackofB'] },
  },
  de_nuke: {
    setup: 'AWP na garagem, rafters e mini no A com um dono no bomb, e a rampa segurando o B',
    ct: [
      spot('IGL', 'Rafters', 'Heaven / Rafters', 'HutRoof', 'BombsiteA'), spot('AWP', 'Garage', 'Garagem', 'Outside', 'Secret'),
      spot('ENTRY', 'Mini', 'Mini', 'Outside', 'BombsiteA'), spot('LURKER', 'BombsiteA', 'Bomb A', 'Hut', 'Squeaky'),
      spot('ANCHOR', 'Ramp', 'Rampa', 'Control', 'BombsiteB'),
    ],
    posts: { Heaven: ['Hell', 'Rafters'], Hell: ['BombsiteA', 'Admin'], BombsiteB: ['Tunnels', 'Ramp', 'Decon'] },
    clear: { A: ['BombsiteA', 'Hell', 'Mini', 'Hut'], B: ['BombsiteB', 'Decon', 'Observation', 'Ramp'] },
    retake: { A: ['Hell', 'Mini'], B: ['Ramp', 'Tunnels'] },
  },
  de_train: {
    setup: 'AWP no túnel para a ivy, caixa elétrica, conector entre os bombs e um dono em cada bomb',
    ct: [
      spot('IGL', 'Connector', 'Conector', 'ElectricalBox', 'BombsiteA'), spot('AWP', 'Tunnels', 'Ivy / Linha', 'Ivy', 'BombsiteA'),
      spot('ENTRY', 'ElectricalBox', 'Caixa / Popdog', 'TMain', 'LongDog'), spot('LURKER', 'BombsiteA', 'Bomb A', 'ElectricalBox', 'Tunnels'),
      spot('ANCHOR', 'BombsiteB', 'Bomb B', 'BackofB', 'Connector'),
    ],
    posts: { CTSpawn: ['Tunnels', 'Entrance'], Entrance: ['BombsiteB'] },
    clear: { A: ['ElectricalBox', 'BombsiteA', 'Connector', 'Tunnels'], B: ['BombsiteB', 'Connector', 'Entrance'] },
    retake: { A: ['Tunnels', 'Connector'], B: ['Entrance', 'Connector'] },
  },
};

export type UtilityThrow = { kind: 'smoke' | 'molotov' | 'flash'; node: string; at: number };

/** Granadas da execução em segundos desde o "vai": smokes em sequência, molotov junto da última e a flash por cima da entrada. */
export function utilityTimeline(plan: Pick<TacticalPlan, 'smokes' | 'flash' | 'molly'>): UtilityThrow[] {
  const smokes = plan.smokes.map((node, i): UtilityThrow => ({ kind: 'smoke', node, at: i * 0.35 }));
  const last = Math.max(0, plan.smokes.length - 1) * 0.35;
  return [...smokes, { kind: 'molotov', node: plan.molly, at: last + 0.3 }, { kind: 'flash', node: plan.flash, at: last + 1.4 }];
}

/** Atraso de cada função atrás da entrada, em segundos: o segundo homem chega a tempo do trade. */
const TRADE_DELAY: Record<PlayerRole, number> = { ENTRY: 0, IGL: 1.9, AWP: 2.2, ANCHOR: 2.4, LURKER: 2.5 };
export const tradeDelay = (role: PlayerRole): number => TRADE_DELAY[role];
