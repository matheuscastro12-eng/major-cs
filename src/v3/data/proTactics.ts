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
  /** Cantos que a entrada confere, em ordem, ao chegar em cada bomb. */
  clear: Record<'A' | 'B', string[]>;
  /** Por onde o CT volta para retomar: é o que o TR segura depois do plant. */
  retake: Record<'A' | 'B', string[]>;
}

const spot = (role: PlayerRole, node: string, call: string, ...watch: string[]): HoldSpot => ({ role, node, call, watch });

export const PRO_TACTICS: Record<MapId, MapTactics> = {
  de_mirage: {
    setup: '1-3-1: AWP na janela, conector, escada e ticket no A, âncora na van',
    ct: [
      spot('IGL', 'Jungle', 'Conector / Jungle', 'Connector', 'Stairs'), spot('AWP', 'SnipersNest', 'Janela', 'Ladder', 'Jungle'),
      spot('ENTRY', 'Stairs', 'Escada / Triple', 'BombsiteA', 'Connector'), spot('LURKER', 'CTSpawn', 'Ticket', 'BombsiteA', 'Jungle'),
      spot('ANCHOR', 'BombsiteB', 'Van / Bench', 'Apartments', 'Catwalk', 'Truck'),
    ],
    // Firebox fica sob o andaime; Triple, no próprio bomb.
    clear: { A: ['Scaffolding', 'BombsiteA', 'Stairs', 'Jungle', 'CTSpawn'], B: ['Truck', 'BombsiteB', 'Shop', 'Catwalk'] },
    retake: { A: ['CTSpawn', 'Jungle', 'Stairs'], B: ['Shop', 'Catwalk'] },
  },
  de_inferno: {
    setup: 'Dois na banana, arco e biblioteca no meio, moto e pit no A',
    ct: [
      spot('IGL', 'Library', 'Biblioteca', 'Arch', 'BombsiteA'), spot('AWP', 'Arch', 'Arco', 'TopofMid', 'BombsiteA'),
      spot('ENTRY', 'Pit', 'Pit / Moto', 'Balcony', 'BombsiteA'), spot('LURKER', 'Ruins', 'Caixão / CT', 'Banana', 'BombsiteB'),
      spot('ANCHOR', 'BombsiteB', 'Banana / Primeira', 'Banana', 'Ruins'),
    ],
    clear: { A: ['Quad', 'Pit', 'BombsiteA', 'Library', 'Arch'], B: ['BombsiteB', 'Ruins', 'CTSpawn'] },
    retake: { A: ['Library', 'Arch'], B: ['Ruins'] },
  },
  de_dust2: {
    setup: 'AWP na porta do meio, fundo, short e carro no B',
    ct: [
      spot('IGL', 'CTSpawn', 'Short / Varanda', 'ExtendedA', 'MidDoors'), spot('AWP', 'MidDoors', 'Meio / Portas', 'Middle', 'BDoors'),
      spot('ENTRY', 'ARamp', 'Fundo', 'LongA', 'BombsiteA'), spot('LURKER', 'UnderA', 'Rampa / Carro A', 'ARamp', 'CTSpawn'),
      spot('ANCHOR', 'BombsiteB', 'Carro / Janela B', 'UpperTunnel', 'Hole', 'BDoors'),
    ],
    clear: { A: ['ARamp', 'BombsiteA', 'ExtendedA', 'UnderA'], B: ['BombsiteB', 'Hole', 'BDoors'] },
    retake: { A: ['UnderA', 'ExtendedA'], B: ['BDoors', 'Hole'] },
  },
  de_ancient: {
    setup: 'AWP no topo do meio, casa, CT para o A e beco para o B',
    ct: [
      spot('IGL', 'CTSpawn', 'Templo / CT', 'BombsiteA', 'House'), spot('AWP', 'TopofMid', 'Meio', 'Middle', 'House'),
      spot('ENTRY', 'House', 'Casa / Donut', 'BombsiteA', 'TopofMid'), spot('LURKER', 'Alley', 'Beco', 'BombsiteB', 'House'),
      spot('ANCHOR', 'BombsiteB', 'Pilar B', 'Ramp', 'SideEntrance'),
    ],
    clear: { A: ['BombsiteA', 'SideHall', 'House', 'CTSpawn'], B: ['BombsiteB', 'SideEntrance', 'Alley'] },
    retake: { A: ['CTSpawn', 'House'], B: ['Alley'] },
  },
  de_anubis: {
    setup: 'AWP na escada do túnel, heaven no A, palácio no meio e âncora no pilar do B',
    ct: [
      spot('IGL', 'Heaven', 'Heaven', 'BombsiteA', 'TunnelStairs'), spot('AWP', 'TunnelStairs', 'Escada / Meio', 'Middle', 'BombsiteA'),
      spot('ENTRY', 'Tunnel', 'Túnel A', 'TunnelStairs', 'CTSpawn'), spot('LURKER', 'PalaceInterior', 'Palácio / Meio', 'Middle', 'Bricks'),
      spot('ANCHOR', 'BombsiteB', 'Pilar B', 'OutsideLong', 'BackofB'),
    ],
    clear: { A: ['Fountain', 'BombsiteA', 'Heaven', 'TunnelStairs'], B: ['BombsiteB', 'BackofB', 'Alley'] },
    retake: { A: ['TunnelStairs', 'Heaven'], B: ['Alley', 'BackofB'] },
  },
  de_nuke: {
    setup: 'AWP na garagem, heaven e hell no A, rampa e âncora no B',
    ct: [
      spot('IGL', 'Heaven', 'Heaven', 'Hell', 'Rafters'), spot('AWP', 'Garage', 'Garagem', 'Outside', 'Secret'),
      spot('ENTRY', 'Hell', 'Hell', 'BombsiteA', 'Admin'), spot('LURKER', 'Ramp', 'Rampa', 'Control', 'BombsiteB'),
      spot('ANCHOR', 'BombsiteB', 'Bomb B', 'Tunnels', 'Ramp', 'Decon'),
    ],
    clear: { A: ['BombsiteA', 'Hell', 'Mini', 'Hut'], B: ['BombsiteB', 'Decon', 'Observation', 'Ramp'] },
    retake: { A: ['Hell', 'Mini'], B: ['Ramp', 'Tunnels'] },
  },
  de_train: {
    setup: 'AWP no túnel para a ivy, conector entre os bombs e âncora no B',
    ct: [
      spot('IGL', 'CTSpawn', 'CT', 'Tunnels', 'Entrance'), spot('AWP', 'Tunnels', 'Ivy / Linha', 'Ivy', 'BombsiteA'),
      spot('ENTRY', 'Connector', 'Conector', 'ElectricalBox', 'BombsiteA'), spot('LURKER', 'Entrance', 'Entrada B', 'BombsiteB'),
      spot('ANCHOR', 'BombsiteB', 'Bomb B', 'BackofB', 'Connector'),
    ],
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
