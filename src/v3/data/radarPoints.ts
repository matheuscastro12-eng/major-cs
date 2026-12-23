// Gerado dos public/maps3d/*_meta.json: posição [rx, ry] de cada landmark no radar, 0..1.
// O teste do módulo de carreira confere estes valores com os metadados originais.
import type { MapId } from '../types.ts';

export const RADAR_POINTS: Record<MapId, Record<string, [rx: number, ry: number]>> = {
  de_mirage: {
    Scaffolding: [0.641, 0.731], Apartments: [0.328, 0.212], House: [0.691, 0.19], SideAlley: [0.751, 0.27],
    Ladder: [0.418, 0.379], BackAlley: [0.526, 0.213], Jungle: [0.428, 0.607], CTSpawn: [0.329, 0.648],
    TRamp: [0.704, 0.642], TSpawn: [0.875, 0.405], TopofMid: [0.682, 0.426], Catwalk: [0.522, 0.355],
    Middle: [0.533, 0.478], BombsiteA: [0.572, 0.71], SnipersNest: [0.391, 0.494], Truck: [0.19, 0.192],
    BombsiteB: [0.247, 0.299], PalaceInterior: [0.767, 0.692], PalaceAlley: [0.808, 0.571], Stairs: [0.54, 0.621],
    Connector: [0.5, 0.54], Underpass: [0.491, 0.336], Shop: [0.247, 0.433],
  },
  de_inferno: {
    Bridge: [0.342, 0.797], SecondMid: [0.516, 0.762], Middle: [0.504, 0.637], Balcony: [0.753, 0.814],
    Quad: [0.701, 0.783], CTSpawn: [0.838, 0.32], Deck: [0.429, 0.759], Upstairs: [0.327, 0.727],
    Apartments: [0.597, 0.835], TSpawn: [0.16, 0.727], LowerMid: [0.269, 0.724], TRamp: [0.35, 0.6],
    Arch: [0.78, 0.52], Library: [0.921, 0.499], Pit: [0.904, 0.814], BombsiteA: [0.864, 0.671],
    BackAlley: [0.556, 0.88], BombsiteB: [0.516, 0.144], Ruins: [0.641, 0.167], Banana: [0.499, 0.429],
    Kitchen: [0.39, 0.72], Underpass: [0.469, 0.694], TopofMid: [0.7, 0.646],
  },
  de_dust2: {
    TSpawn: [0.333, 0.866], TRamp: [0.101, 0.849], OutsideTunnel: [0.187, 0.655], UpperTunnel: [0.216, 0.45],
    TunnelStairs: [0.296, 0.47], LowerTunnel: [0.356, 0.406], Middle: [0.464, 0.467], TopofMid: [0.472, 0.702],
    OutsideLong: [0.626, 0.699], LongDoors: [0.77, 0.613], LongA: [0.897, 0.343], ARamp: [0.874, 0.12],
    BombsiteA: [0.793, 0.152], UnderA: [0.735, 0.219], ExtendedA: [0.652, 0.189], ShortStairs: [0.635, 0.354],
    Catwalk: [0.531, 0.441], MidDoors: [0.437, 0.257], BDoors: [0.307, 0.167], CTSpawn: [0.581, 0.214],
    Hole: [0.258, 0.129], BombsiteB: [0.16, 0.143], Pit: [0.868, 0.618], Side: [0.929, 0.569],
  },
  de_ancient: {
    BombsiteA: [0.282, 0.27], CTSpawn: [0.485, 0.149], MainHall: [0.192, 0.459], TSpawn: [0.477, 0.82],
    Middle: [0.46, 0.509], TopofMid: [0.477, 0.398], House: [0.502, 0.302], Alley: [0.707, 0.287],
    Ramp: [0.826, 0.531], BombsiteB: [0.776, 0.384], SideEntrance: [0.636, 0.456], TSideUpper: [0.611, 0.577],
    TSideLower: [0.75, 0.555], Ruins: [0.748, 0.684], Water: [0.7, 0.798], Tunnel: [0.603, 0.784],
    SideHall: [0.322, 0.414],
  },
  de_anubis: {
    TSpawn: [0.517, 0.889], TSideUpper: [0.786, 0.588], Street: [0.657, 0.729], TStairs: [0.676, 0.654],
    Canal: [0.627, 0.56], Main: [0.84, 0.4], Fountain: [0.842, 0.268], BombsiteA: [0.722, 0.291],
    Walkway: [0.689, 0.34], Heaven: [0.697, 0.217], TunnelStairs: [0.608, 0.269], Tunnel: [0.584, 0.205],
    CTSpawn: [0.43, 0.149], CTSideUpper: [0.453, 0.209], Water: [0.492, 0.06], SnipersNest: [0.311, 0.272],
    PalaceInterior: [0.469, 0.367], Bricks: [0.348, 0.416], BackofB: [0.394, 0.486], BombsiteB: [0.279, 0.531],
    Alley: [0.293, 0.382], LowerTunnel: [0.371, 0.313], OutsideLong: [0.245, 0.621], Ruins: [0.327, 0.745],
    Bridge: [0.494, 0.623], MidDoors: [0.567, 0.518], Middle: [0.538, 0.437], Connector: [0.393, 0.578],
  },
  de_nuke: {
    Vending: [0.464, 0.473], Secret: [0.684, 0.713], Catwalk: [0.667, 0.463], Crane: [0.571, 0.521],
    Lobby: [0.472, 0.532], Hut: [0.532, 0.538], Trophy: [0.499, 0.468], Control: [0.505, 0.41],
    Squeaky: [0.481, 0.582], CTSpawn: [0.869, 0.497], Garage: [0.711, 0.674], Heaven: [0.64, 0.459],
    Rafters: [0.572, 0.472], HutRoof: [0.539, 0.549], Vents: [0.582, 0.602], Mini: [0.575, 0.635],
    Silo: [0.496, 0.702], TSpawn: [0.208, 0.539], Ramp: [0.571, 0.38], Decon: [0.51, 0.598],
    Observation: [0.654, 0.474], Hell: [0.65, 0.462], BombsiteA: [0.554, 0.53], BombsiteB: [0.594, 0.489],
    Tunnels: [0.622, 0.606], Admin: [0.639, 0.411], LockerRoom: [0.649, 0.499],
    Outside: [0.614, 0.676], Yard: [0.43, 0.625], Red: [0.543, 0.706],
    Cross: [0.643, 0.726], Main: [0.672, 0.556],
  },
  de_train: {
    BombsiteB: [0.621, 0.809], Dumpster: [0.445, 0.153], ElectricalBox: [0.51, 0.491], Entrance: [0.876, 0.809],
    TSpawn: [0.257, 0.176], Alley: [0.587, 0.137], Ivy: [0.792, 0.21], BombsiteA: [0.544, 0.488],
    LongDog: [0.355, 0.585], TSideUpper: [0.363, 0.441], BackofB: [0.347, 0.771], Tunnels: [0.853, 0.483],
    Connector: [0.635, 0.624], TMain: [0.379, 0.314], TStairs: [0.328, 0.249], CTSpawn: [0.934, 0.745],
  },
};
