// As jogadas de cada mapa, por lado: por onde cada um vai, em que hora ela sai, quais granadas gasta e de quem ela depende.
import type { MapId, PlayerRole, Side, UtilityId } from '../types.ts';
import { PLAY_THROWS } from './playThrows.ts';
import type { PlayThrow } from './playThrows.ts';
import { RADAR_POINTS } from './radarPoints.ts';

/**
 * TR: DEFAULT abre o mapa e escolhe o bomb depois; EXEC entra junto por um lado; SPLIT, por dois; RUSH sai correndo; FAKE
 * faz barulho num bomb e entra no outro, e quem não termina no bomb é a isca. CT: HOLD segura o mapa; PUSH avança cedo;
 * RETAKE cede o bomb e volta junto; STACK enche um bomb e abre o outro.
 */
export type PlayKind = 'DEFAULT' | 'EXEC' | 'SPLIT' | 'RUSH' | 'FAKE' | 'HOLD' | 'PUSH' | 'RETAKE' | 'STACK';
export type PlayTempo = 'fast' | 'mid' | 'late';

/** Um ponto fora dos callouts: metros no mapa da engine, e o radar em milésimos. */
export type NadeSpot = readonly [x: number, y: number, z: number, rx: number, ry: number];

export interface PlayNade {
  by: PlayerRole;
  kind: UtilityId;
  /** Callout em que ela cai. */
  at: string;
  /** O lugar exato, quando não é o meio do callout: aí `at` é só o nome do pedaço do mapa. */
  spot?: NadeSpot;
  /** Sai na largada da jogada, e não na porta do bomb. */
  early?: true;
}

export interface Play {
  id: string;
  mapId: MapId;
  side: Side;
  kind: PlayKind;
  /** O bomb que ela ataca, reforça ou retoma. null = o mapa inteiro. */
  site: 'A' | 'B' | null;
  /** A função de quem ela depende. */
  star: PlayerRole;
  tempo: PlayTempo;
  /** O nome em pt-BR. O das telas é `playName`. */
  name: string;
  /** Por função: o lugar em que ele espera e o caminho que faz a partir dali. */
  men: Record<PlayerRole, string[]>;
  nades: PlayNade[];
  /** Só na do técnico: de onde sai cada granada, na ordem da lista. A da casa está em playThrows.ts. */
  throws?: (PlayThrow | null)[];
  /** Só na do técnico: a jogada de que ela é cópia. */
  from?: string;
}

/** A ordem das posições em cada jogada. De CT, o LURKER é o homem do A e o ANCHOR o do B, em toda jogada que segura o bomb. */
export const PLAY_ROLES: readonly PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

type Row = [id: string, name: string, kind: PlayKind, site: 'A' | 'B' | null, star: PlayerRole, tempo: PlayTempo, men: string, nades: string];

/** "Lobby>Hut" é o caminho; uma vírgula entre um homem e outro, na ordem de PLAY_ROLES. "ENTRY flash BombsiteA" é a granada, com "early" quando sai na largada. */
const read = (mapId: MapId, side: Side, rows: Row[]): Play[] => rows.map(([id, name, kind, site, star, tempo, men, nades]) => {
  const ways = men.split(',').map((way) => way.trim().split('>'));
  return {
    id, mapId, side, kind, site, star, tempo, name,
    men: Object.fromEntries(PLAY_ROLES.map((role, i) => [role, ways[i]])) as Play['men'],
    nades: nades.split(',').map((text) => {
      const [by, type, at, early] = text.trim().split(' ');
      return { by: by as PlayerRole, kind: type as UtilityId, at, ...(early && { early: true as const }) };
    }),
  };
});

/** As primeiras de cada lado são o livro que o assistente monta. */
export const MAP_PLAYS: Record<MapId, Play[]> = {
  de_mirage: [
    ...read('de_mirage', 'TR', [
      ['mirage-default', 'Default com pick no meio', 'DEFAULT', null, 'AWP', 'mid',
        'TopofMid, TopofMid, TRamp, BackAlley, PalaceAlley', 'IGL smoke SnipersNest early, AWP flash Middle early, ENTRY molotov Scaffolding early'],
      ['mirage-a-palace', 'Execução A pela Palace', 'EXEC', 'A', 'ENTRY', 'mid',
        'TRamp>BombsiteA, TopofMid>Middle>Connector, PalaceInterior>Scaffolding>BombsiteA, PalaceInterior>Scaffolding>BombsiteA, PalaceAlley>TRamp>BombsiteA',
        'IGL smoke Jungle, LURKER smoke Stairs, AWP smoke Connector early, ENTRY flash BombsiteA, ANCHOR flash BombsiteA'],
      ['mirage-b-apps', 'Execução B pelo tapete', 'EXEC', 'B', 'ENTRY', 'mid',
        'BackAlley>Apartments>BombsiteB, BackAlley>Apartments, Apartments>BombsiteB, TopofMid>Middle>Catwalk, BackAlley>Apartments>BombsiteB',
        'IGL smoke Shop, LURKER smoke SnipersNest early, ENTRY flash BombsiteB, ANCHOR molotov Truck'],
      ['mirage-b-split', 'Split B pelo meio', 'SPLIT', 'B', 'LURKER', 'late',
        'TopofMid>Middle>Catwalk>BombsiteB, TopofMid>Middle>Catwalk, BackAlley>Apartments>BombsiteB, Underpass>Middle>Catwalk>BombsiteB, BackAlley>Apartments>BombsiteB',
        'IGL smoke SnipersNest early, AWP smoke Connector early, ANCHOR smoke Shop, ENTRY flash BombsiteB, ANCHOR molotov Truck'],
      ['mirage-a-split', 'Split A pelo meio', 'SPLIT', 'A', 'AWP', 'late',
        'TopofMid>Middle>Connector>Stairs>BombsiteA, TopofMid>Middle>Connector, Underpass>Middle>Connector>Stairs>BombsiteA, PalaceInterior>Scaffolding>BombsiteA, PalaceAlley>TRamp>BombsiteA',
        'AWP smoke SnipersNest early, ANCHOR smoke Jungle, IGL smoke CTSpawn, ENTRY flash Stairs, LURKER flash BombsiteA'],
      ['mirage-b-rush', 'Rush B', 'RUSH', 'B', 'ENTRY', 'fast',
        'BackAlley>Apartments>BombsiteB, BackAlley>Apartments>BombsiteB, Apartments>BombsiteB, BackAlley>Apartments>Truck>BombsiteB, BackAlley>Apartments>BombsiteB',
        'ANCHOR smoke Shop, IGL flash BombsiteB, ENTRY flash Truck'],
      ['mirage-a-fake', 'Fake B, final A', 'FAKE', 'A', 'IGL', 'late',
        'TRamp>BombsiteA, TopofMid>Middle>Catwalk, PalaceInterior>Scaffolding>BombsiteA, BackAlley>Apartments, PalaceAlley>TRamp>BombsiteA',
        'AWP smoke SnipersNest early, LURKER smoke Shop early, IGL smoke Jungle, ENTRY smoke Stairs, ENTRY flash BombsiteA'],
    ]),
    ...read('de_mirage', 'CT', [
      ['mirage-ct-mid', 'Meio com AWP na janela', 'HOLD', null, 'AWP', 'mid',
        'Connector, SnipersNest, Catwalk, BombsiteA, BombsiteB', 'ENTRY smoke Middle, IGL molotov Underpass'],
      ['mirage-ct-apps', 'Avanço no tapete', 'PUSH', 'B', 'ENTRY', 'fast',
        'Connector, SnipersNest, BombsiteB>Apartments, BombsiteA, BombsiteB', 'ANCHOR flash Apartments early, ENTRY flash Apartments early'],
      ['mirage-ct-retake', 'Retomada do A com flash dupla', 'RETAKE', 'A', 'IGL', 'late',
        'Connector, SnipersNest, Jungle, Shop, BombsiteB', 'IGL flash BombsiteA, ENTRY flash BombsiteA, LURKER smoke TRamp'],
      ['mirage-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'Connector, Jungle, Stairs, BombsiteA, BombsiteB', 'ENTRY molotov TRamp, LURKER smoke Scaffolding'],
      ['mirage-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'Shop, SnipersNest, Truck, BombsiteA, BombsiteB', 'ENTRY molotov Apartments, AWP smoke Catwalk'],
    ]),
  ],
  de_inferno: [
    ...read('de_inferno', 'TR', [
      ['inferno-default', 'Default com controle de banana', 'DEFAULT', null, 'IGL', 'mid',
        'Banana, Middle, Banana, Apartments, TRamp', 'IGL molotov Banana early, ENTRY flash Banana early, AWP smoke TopofMid early'],
      ['inferno-a-short', 'Execução A pelo meio', 'EXEC', 'A', 'ENTRY', 'mid',
        'Middle>TopofMid>BombsiteA, Middle>TopofMid, Middle>TopofMid>BombsiteA, Banana, SecondMid>TopofMid>BombsiteA',
        'AWP smoke Arch, IGL smoke Pit, ENTRY flash BombsiteA, ANCHOR molotov Quad'],
      ['inferno-b-banana', 'Execução B pela banana', 'EXEC', 'B', 'ENTRY', 'mid',
        'Banana>BombsiteB, TRamp>Banana, Banana>BombsiteB, Middle>TopofMid, TRamp>Banana>BombsiteB',
        'IGL smoke CTSpawn, ANCHOR smoke Ruins, ENTRY flash BombsiteB, AWP flash BombsiteB'],
      ['inferno-a-split', 'Split A por apê e meio', 'SPLIT', 'A', 'LURKER', 'late',
        'Middle>TopofMid>BombsiteA, Middle>TopofMid>Arch, Apartments>Balcony>Pit>BombsiteA, Apartments>Balcony>BombsiteA, SecondMid>TopofMid>BombsiteA',
        'AWP smoke Arch, IGL molotov Quad, LURKER flash Pit, ENTRY flash BombsiteA'],
      ['inferno-b-fake', 'Fake A, final B', 'FAKE', 'B', 'IGL', 'late',
        'TRamp>Banana>BombsiteB, Middle>TopofMid, TRamp>Banana>BombsiteB, Apartments>Balcony, TRamp>Banana>BombsiteB',
        'AWP smoke Arch early, AWP flash TopofMid early, IGL smoke CTSpawn, ENTRY flash BombsiteB, ANCHOR smoke Ruins'],
      ['inferno-b-rush', 'Rush banana', 'RUSH', 'B', 'ENTRY', 'fast',
        'TRamp>Banana>BombsiteB, TRamp>Banana>BombsiteB, TRamp>Banana>BombsiteB, TRamp>Banana>BombsiteB, TRamp>Banana>BombsiteB',
        'IGL smoke CTSpawn, ENTRY flash Banana early, AWP flash BombsiteB'],
    ]),
    ...read('de_inferno', 'CT', [
      ['inferno-ct-hold', 'AWP no arco, dupla na B', 'HOLD', null, 'AWP', 'mid',
        'Pit, Arch, Banana, BombsiteA, BombsiteB', 'ENTRY smoke TRamp, AWP smoke TopofMid'],
      ['inferno-ct-banana', 'Avanço na banana', 'PUSH', 'B', 'ENTRY', 'fast',
        'Arch, BombsiteB, BombsiteB>Banana, BombsiteA, BombsiteB', 'ANCHOR flash Banana early, AWP smoke TRamp early'],
      ['inferno-ct-retake', 'Retomada do A com flash dupla', 'RETAKE', 'A', 'IGL', 'late',
        'Arch, Ruins, Library, Banana, BombsiteB', 'IGL flash BombsiteA, ENTRY flash BombsiteA, LURKER smoke TopofMid'],
      ['inferno-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'Arch, Library, Pit, BombsiteA, BombsiteB', 'ENTRY molotov Balcony, IGL smoke TopofMid'],
      ['inferno-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'Banana, Ruins, Banana, BombsiteA, BombsiteB', 'LURKER smoke TRamp, ANCHOR flash Banana'],
    ]),
  ],
  de_dust2: [
    ...read('de_dust2', 'TR', [
      ['dust2-default', 'Default com pick no meio', 'DEFAULT', null, 'AWP', 'mid',
        'TopofMid, TopofMid, LongDoors, UpperTunnel, OutsideLong', 'IGL smoke CTSpawn early, ENTRY flash LongDoors early, AWP flash Middle early'],
      ['dust2-a-long', 'Execução A pelo fundo', 'EXEC', 'A', 'ENTRY', 'mid',
        'LongDoors>LongA>ARamp>BombsiteA, OutsideLong>LongDoors>Pit, LongDoors>LongA>ARamp>BombsiteA, TopofMid>Catwalk>ShortStairs, OutsideLong>LongDoors>LongA>ARamp>BombsiteA',
        'IGL smoke CTSpawn, ANCHOR smoke UnderA, ENTRY flash ARamp, LURKER molotov ExtendedA'],
      ['dust2-b-tunnel', 'Execução B pelo túnel', 'EXEC', 'B', 'ENTRY', 'mid',
        'UpperTunnel>BombsiteB, TopofMid>Middle, UpperTunnel>BombsiteB, LowerTunnel>Middle>MidDoors, OutsideTunnel>UpperTunnel>BombsiteB',
        'AWP smoke BDoors, LURKER smoke CTSpawn, ENTRY flash BombsiteB, ANCHOR molotov Hole'],
      ['dust2-a-split', 'Split A por short e fundo', 'SPLIT', 'A', 'LURKER', 'late',
        'TopofMid>Catwalk>ShortStairs>ExtendedA>BombsiteA, LongDoors>LongA, TopofMid>Catwalk>ShortStairs>ExtendedA>BombsiteA, LongDoors>LongA>ARamp>BombsiteA, TopofMid>Catwalk>ShortStairs>ExtendedA>BombsiteA',
        'IGL smoke CTSpawn early, ANCHOR smoke UnderA, ENTRY flash ExtendedA, LURKER flash ARamp'],
      ['dust2-b-split', 'Split B pelo meio', 'SPLIT', 'B', 'AWP', 'late',
        'TopofMid>Middle>MidDoors>BDoors>BombsiteB, TopofMid>Middle>MidDoors, UpperTunnel>BombsiteB, LowerTunnel>Middle>MidDoors>BDoors>BombsiteB, OutsideTunnel>UpperTunnel>BombsiteB',
        'IGL smoke CTSpawn early, AWP flash MidDoors early, ENTRY flash BombsiteB, ANCHOR molotov Hole'],
      ['dust2-b-rush', 'Rush B', 'RUSH', 'B', 'ENTRY', 'fast',
        'OutsideTunnel>UpperTunnel>BombsiteB, OutsideTunnel>UpperTunnel>BombsiteB, OutsideTunnel>UpperTunnel>BombsiteB, OutsideTunnel>UpperTunnel>BombsiteB, OutsideTunnel>UpperTunnel>BombsiteB',
        'IGL smoke BDoors early, ENTRY flash BombsiteB, AWP flash UpperTunnel early'],
      ['dust2-b-fake', 'Fake A, final B', 'FAKE', 'B', 'IGL', 'late',
        'OutsideTunnel>UpperTunnel>BombsiteB, TopofMid>Catwalk, UpperTunnel>BombsiteB, LongDoors>LongA, OutsideTunnel>UpperTunnel>BombsiteB',
        'LURKER smoke UnderA early, LURKER flash ARamp early, AWP smoke BDoors, ENTRY flash BombsiteB, ANCHOR molotov Hole'],
    ]),
    ...read('de_dust2', 'CT', [
      ['dust2-ct-mid', 'AWP na porta do meio', 'HOLD', null, 'AWP', 'mid',
        'ShortStairs, MidDoors, LongA, UnderA, BombsiteB', 'ENTRY molotov LongDoors, IGL smoke Catwalk'],
      ['dust2-ct-long', 'Avanço no fundo', 'PUSH', 'A', 'ENTRY', 'fast',
        'ShortStairs, LongA, ARamp>LongA>Side, UnderA, BombsiteB', 'LURKER flash LongDoors early, ENTRY molotov LongDoors early'],
      ['dust2-ct-retake', 'Retomada do B com flash dupla', 'RETAKE', 'B', 'ANCHOR', 'late',
        'ShortStairs, MidDoors, BDoors, ARamp, Hole', 'ANCHOR flash BombsiteB, ENTRY flash BombsiteB, AWP smoke UpperTunnel'],
      ['dust2-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'UnderA, LongA, ShortStairs, ARamp, BombsiteB', 'AWP molotov LongDoors, ENTRY smoke Catwalk'],
      ['dust2-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'BDoors, MidDoors, Hole, UnderA, BombsiteB', 'AWP molotov Middle, ENTRY flash BombsiteB'],
    ]),
  ],
  de_ancient: [
    ...read('de_ancient', 'TR', [
      ['ancient-default', 'Default com controle de meio', 'DEFAULT', null, 'AWP', 'mid',
        'Middle, Middle, TSideUpper, MainHall, Ruins', 'IGL smoke TopofMid early, AWP flash TopofMid early, ENTRY flash SideEntrance early'],
      ['ancient-a-main', 'Execução A pela main', 'EXEC', 'A', 'ENTRY', 'mid',
        'MainHall>BombsiteA, Middle, MainHall>BombsiteA, Middle>SideHall>BombsiteA, MainHall>BombsiteA',
        'IGL smoke TopofMid, LURKER smoke House, ENTRY flash BombsiteA, LURKER molotov SideHall early'],
      ['ancient-b-ramp', 'Execução B pela rampa', 'EXEC', 'B', 'ENTRY', 'mid',
        'Ruins>Ramp>BombsiteB, TSideLower>Ramp, TSideLower>Ramp>BombsiteB, Middle>TopofMid, Ruins>Ramp>BombsiteB',
        'IGL smoke Alley, AWP molotov SideEntrance, ENTRY flash BombsiteB, ANCHOR flash BombsiteB'],
      ['ancient-b-split', 'Split B por rampa e caverna', 'SPLIT', 'B', 'LURKER', 'late',
        'TSideUpper>SideEntrance>BombsiteB, TSideLower>Ramp, TSideLower>Ramp>BombsiteB, TSideUpper>SideEntrance>BombsiteB, Ruins>Ramp>BombsiteB',
        'ANCHOR smoke Alley, AWP smoke TopofMid early, LURKER flash SideEntrance, ENTRY flash BombsiteB'],
      ['ancient-a-split', 'Split A por main e donut', 'SPLIT', 'A', 'AWP', 'late',
        'Middle>SideHall>BombsiteA, Middle>TopofMid, MainHall>BombsiteA, Middle>SideHall>BombsiteA, MainHall>BombsiteA',
        'AWP smoke TopofMid early, IGL smoke House, ENTRY flash BombsiteA, LURKER flash SideHall'],
      ['ancient-a-fake', 'Fake B, final A', 'FAKE', 'A', 'IGL', 'late',
        'TSideUpper>SideEntrance, Middle>SideHall>BombsiteA, MainHall>BombsiteA, Ruins>Ramp, MainHall>BombsiteA',
        'IGL smoke Alley early, LURKER flash BombsiteB early, AWP smoke House, ANCHOR smoke TopofMid, ENTRY flash BombsiteA'],
    ]),
    ...read('de_ancient', 'CT', [
      ['ancient-ct-mid', 'Meio com AWP no topo', 'HOLD', null, 'AWP', 'mid',
        'SideHall, TopofMid, SideEntrance, BombsiteA, BombsiteB', 'IGL smoke Middle, ENTRY molotov TSideUpper'],
      ['ancient-ct-cave', 'Avanço na caverna', 'PUSH', 'B', 'ENTRY', 'fast',
        'House, TopofMid, SideEntrance>TSideUpper, BombsiteA, BombsiteB', 'ENTRY flash TSideUpper early, ANCHOR smoke TSideLower early'],
      ['ancient-ct-retake', 'Retomada do A com flash dupla', 'RETAKE', 'A', 'IGL', 'late',
        'House, TopofMid, House, Alley, BombsiteB', 'IGL flash BombsiteA, ENTRY flash BombsiteA, AWP smoke SideHall'],
      ['ancient-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'BombsiteA, House, SideHall, BombsiteA, BombsiteB', 'LURKER molotov MainHall, ENTRY smoke Middle'],
      ['ancient-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'Alley, SideEntrance, Ramp, BombsiteA, BombsiteB', 'IGL flash TSideLower, AWP smoke TSideUpper'],
    ]),
  ],
  de_anubis: [
    ...read('de_anubis', 'TR', [
      ['anubis-default', 'Default com pick no meio', 'DEFAULT', null, 'AWP', 'mid',
        'Canal, Bridge, TSideUpper, OutsideLong, TSideUpper', 'IGL smoke Middle early, AWP flash MidDoors early, ENTRY molotov Walkway early'],
      ['anubis-a-main', 'Execução A pela main', 'EXEC', 'A', 'ENTRY', 'mid',
        'Main>Walkway>BombsiteA, Canal>Walkway, Main>Fountain>BombsiteA, Bridge>MidDoors>Middle, TSideUpper>Main>Walkway>BombsiteA',
        'IGL smoke Heaven, ANCHOR smoke TunnelStairs, LURKER smoke Middle early, ENTRY flash BombsiteA, AWP flash BombsiteA'],
      ['anubis-b-main', 'Execução B pela main', 'EXEC', 'B', 'ENTRY', 'mid',
        'OutsideLong>BombsiteB, Ruins>OutsideLong, OutsideLong>BombsiteB, Bridge>Connector, Ruins>OutsideLong>BombsiteB',
        'IGL smoke Bricks, ANCHOR smoke Alley, ENTRY flash BombsiteB, AWP molotov BackofB'],
      ['anubis-b-split', 'Split B por main e conector', 'SPLIT', 'B', 'LURKER', 'late',
        'Bridge>Connector>BackofB>BombsiteB, Bridge>MidDoors, OutsideLong>BombsiteB, Bridge>Connector>BackofB>BombsiteB, Ruins>OutsideLong>BombsiteB',
        'AWP smoke Middle early, ANCHOR smoke Alley, IGL smoke Bricks, ENTRY flash BombsiteB, LURKER flash BackofB'],
      ['anubis-a-split', 'Split A por main e canal', 'SPLIT', 'A', 'AWP', 'late',
        'Canal>Walkway>BombsiteA, Canal>MidDoors>Middle, Main>Fountain>BombsiteA, Canal>Walkway>BombsiteA, TSideUpper>Main>Fountain>BombsiteA',
        'AWP smoke Middle early, IGL smoke TunnelStairs, ANCHOR smoke Heaven, ENTRY flash BombsiteA, LURKER flash Walkway'],
      ['anubis-b-rush', 'Rush B', 'RUSH', 'B', 'ENTRY', 'fast',
        'Ruins>OutsideLong>BombsiteB, Ruins>OutsideLong>BombsiteB, Ruins>OutsideLong>BombsiteB, Ruins>OutsideLong>BombsiteB, Ruins>OutsideLong>BombsiteB',
        'IGL smoke Bricks, ENTRY flash BombsiteB, AWP flash BackofB'],
      ['anubis-a-fake', 'Fake B, final A', 'FAKE', 'A', 'IGL', 'late',
        'Main>Walkway>BombsiteA, Bridge>MidDoors, Main>Fountain>BombsiteA, Ruins>OutsideLong, TSideUpper>Main>Walkway>BombsiteA',
        'AWP smoke Middle early, LURKER flash BombsiteB early, IGL smoke Heaven, ANCHOR smoke TunnelStairs, ENTRY flash BombsiteA'],
    ]),
    ...read('de_anubis', 'CT', [
      ['anubis-ct-mid', 'AWP no meio, dupla em cada bomb', 'HOLD', null, 'AWP', 'mid',
        'Walkway, Middle, Connector, BombsiteA, BombsiteB', 'AWP smoke MidDoors, IGL molotov Main'],
      ['anubis-ct-main', 'Avanço na main A', 'PUSH', 'A', 'ENTRY', 'fast',
        'Connector, Middle, BombsiteA>Fountain>Main, BombsiteA, BombsiteB', 'LURKER flash Main early, ENTRY molotov TSideUpper early'],
      ['anubis-ct-retake', 'Retomada do A com flash dupla', 'RETAKE', 'A', 'IGL', 'late',
        'Heaven, TunnelStairs, Tunnel, PalaceInterior, BombsiteB', 'IGL flash BombsiteA, ENTRY flash BombsiteA, AWP smoke Main'],
      ['anubis-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'Heaven, Walkway, Fountain, BombsiteA, BombsiteB', 'ENTRY molotov Main, AWP smoke TStairs'],
      ['anubis-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'Alley, Bricks, BackofB, BombsiteA, BombsiteB', 'ENTRY molotov Connector, ANCHOR smoke OutsideLong'],
    ]),
  ],
  de_nuke: [
    ...read('de_nuke', 'TR', [
      ['nuke-default', 'Default com controle de fora', 'DEFAULT', null, 'IGL', 'mid',
        'Lobby, Silo, Red, Trophy, Lobby', 'ENTRY smoke Cross early, AWP flash Garage early, LURKER molotov Control early'],
      ['nuke-a-hut', 'Execução A por hut e squeaky', 'EXEC', 'A', 'ENTRY', 'mid',
        'Lobby>Squeaky>BombsiteA, Lobby>Hut, Lobby>Hut>BombsiteA, Red>Outside>Mini>BombsiteA, Lobby>Squeaky>BombsiteA',
        'IGL smoke Rafters, LURKER smoke Cross early, ENTRY flash BombsiteA, AWP flash HutRoof'],
      ['nuke-b-ramp', 'Execução B pela rampa', 'EXEC', 'B', 'ENTRY', 'mid',
        'Trophy>Control>Ramp>BombsiteB, Vending>Trophy>Control, Trophy>Control>Ramp>BombsiteB, Silo>Outside, Vending>Trophy>Control>Ramp>BombsiteB',
        'AWP smoke Admin, IGL molotov Vents, ENTRY flash Ramp, ANCHOR flash BombsiteB'],
      ['nuke-a-main', 'Split A por fora e hut', 'SPLIT', 'A', 'LURKER', 'late',
        'Red>Outside>Mini>BombsiteA, Silo>Outside, Lobby>Hut>BombsiteA, Red>Outside>Mini>BombsiteA, Lobby>Squeaky>BombsiteA',
        'IGL smoke Cross early, ANCHOR smoke Rafters, AWP smoke Garage, ENTRY flash BombsiteA, LURKER flash Mini'],
      ['nuke-b-secret', 'B pelo secret', 'SPLIT', 'B', 'IGL', 'mid',
        'Red>Cross>Secret>Tunnels>BombsiteB, Silo>Outside, Red>Cross>Secret>Tunnels>BombsiteB, Trophy>Control>Ramp>BombsiteB, Red>Cross>Secret>Tunnels>BombsiteB',
        'IGL smoke Cross early, AWP smoke Garage, LURKER smoke Admin, ENTRY flash BombsiteB, LURKER flash Ramp'],
      ['nuke-a-rush', 'Rush A', 'RUSH', 'A', 'ENTRY', 'fast',
        'Lobby>Squeaky>BombsiteA, Lobby>Hut>BombsiteA, Lobby>Hut>BombsiteA, Lobby>Hut>BombsiteA, Lobby>Squeaky>BombsiteA',
        'IGL smoke Rafters, ENTRY flash BombsiteA, LURKER flash Mini'],
      ['nuke-b-fake', 'Fake A, final B', 'FAKE', 'B', 'IGL', 'late',
        'Vending>Trophy>Control>Ramp>BombsiteB, Silo>Outside, Trophy>Control>Ramp>BombsiteB, Lobby>Hut, Vending>Trophy>Control>Ramp>BombsiteB',
        'AWP smoke Cross early, LURKER flash BombsiteA early, IGL smoke Admin, ENTRY flash Ramp, ANCHOR flash BombsiteB'],
    ]),
    ...read('de_nuke', 'CT', [
      ['nuke-ct-hold', 'AWP na garagem', 'HOLD', null, 'AWP', 'mid',
        'Rafters, Garage, Mini, BombsiteA, Ramp', 'AWP smoke Outside, ENTRY molotov Red'],
      ['nuke-ct-out', 'Avanço fora', 'PUSH', 'A', 'AWP', 'fast',
        'Rafters, Garage, Main>Cross, BombsiteA, Ramp', 'AWP flash Red early, ENTRY molotov Red early'],
      ['nuke-ct-retake', 'Retomada do A pelo heaven', 'RETAKE', 'A', 'IGL', 'late',
        'Heaven, Garage, Hell, Catwalk, Ramp', 'ANCHOR flash BombsiteA, AWP flash BombsiteA, LURKER smoke Main'],
      ['nuke-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'Rafters, Heaven, Mini, BombsiteA, Ramp', 'LURKER molotov Hut, ENTRY smoke Squeaky'],
      ['nuke-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'Admin, Garage, Ramp, BombsiteA, BombsiteB', 'IGL molotov Control, AWP molotov Cross'],
    ]),
  ],
  de_train: [
    ...read('de_train', 'TR', [
      ['train-default', 'Default com AWP no ivy', 'DEFAULT', null, 'AWP', 'mid',
        'TMain, Ivy, LongDog, BackofB, TMain', 'IGL smoke Connector early, AWP flash ElectricalBox early, ENTRY flash Connector early'],
      ['train-a-ivy', 'Execução A por ivy e main', 'EXEC', 'A', 'ENTRY', 'mid',
        'TMain>ElectricalBox>BombsiteA, Alley>Ivy, TMain>ElectricalBox>BombsiteA, Alley>Ivy>Tunnels>BombsiteA, TMain>ElectricalBox>BombsiteA',
        'IGL smoke Connector, LURKER smoke Tunnels, ENTRY flash ElectricalBox, AWP flash BombsiteA'],
      ['train-b-back', 'Execução B pelo fundo', 'EXEC', 'B', 'ENTRY', 'mid',
        'LongDog>BackofB>BombsiteB, TSideUpper>LongDog>BackofB, BackofB>BombsiteB, TMain>ElectricalBox, LongDog>BackofB>BombsiteB',
        'LURKER smoke Connector, ENTRY flash BombsiteB, ANCHOR flash BombsiteB'],
      ['train-a-pop', 'Split A por popdog e main', 'SPLIT', 'A', 'LURKER', 'late',
        'TMain>ElectricalBox>BombsiteA, Dumpster>TMain, LongDog>ElectricalBox>BombsiteA, LongDog>ElectricalBox>BombsiteA, TMain>ElectricalBox>BombsiteA',
        'IGL smoke Connector, ANCHOR smoke Ivy, ENTRY flash ElectricalBox, LURKER flash BombsiteA'],
      ['train-b-split', 'Split B pelo conector', 'SPLIT', 'B', 'AWP', 'late',
        'TMain>ElectricalBox>Connector>BombsiteB, TMain>ElectricalBox, BackofB>BombsiteB, TMain>ElectricalBox>Connector>BombsiteB, LongDog>BackofB>BombsiteB',
        'IGL smoke CTSpawn, LURKER flash Connector early, ENTRY flash BombsiteB, ANCHOR flash BombsiteB'],
      ['train-b-fake', 'Fake A, final B', 'FAKE', 'B', 'IGL', 'late',
        'LongDog>BackofB>BombsiteB, TMain>ElectricalBox, LongDog>BackofB>BombsiteB, TMain>ElectricalBox, LongDog>BackofB>BombsiteB',
        'AWP smoke Ivy early, LURKER flash BombsiteA early, IGL smoke Connector, ENTRY flash BombsiteB'],
    ]),
    ...read('de_train', 'CT', [
      ['train-ct-hold', 'AWP no túnel', 'HOLD', null, 'AWP', 'mid',
        'Connector, Tunnels, ElectricalBox, BombsiteA, BombsiteB', 'AWP smoke Ivy, ENTRY smoke Alley'],
      ['train-ct-ivy', 'Avanço no ivy', 'PUSH', 'A', 'ENTRY', 'fast',
        'Connector, Tunnels, Tunnels>Ivy, BombsiteA, BombsiteB', 'AWP flash Ivy early, ENTRY he Ivy early'],
      ['train-ct-retake', 'Retomada do A com flash dupla', 'RETAKE', 'A', 'IGL', 'late',
        'Connector, Tunnels, Connector, Tunnels, BombsiteB', 'IGL flash BombsiteA, ENTRY flash BombsiteA, AWP smoke Ivy'],
      ['train-ct-stack-a', 'Stack no A', 'STACK', 'A', 'ANCHOR', 'mid',
        'Tunnels, BombsiteA, ElectricalBox, BombsiteA, BombsiteB', 'LURKER flash Ivy, IGL flash ElectricalBox'],
      ['train-ct-stack-b', 'Stack no B', 'STACK', 'B', 'ANCHOR', 'mid',
        'BombsiteB, Connector, BackofB, BombsiteA, BombsiteB', 'LURKER smoke ElectricalBox, ENTRY flash BackofB'],
    ]),
  ],
};

const byId = new Map(Object.values(MAP_PLAYS).flat().map((p) => [p.id, p]));

/** A jogada que o técnico desenhou: `own-<mapa>-<n>`. Ela mora no save, e nunca aqui. */
export const isOwnPlay = (id: string | null | undefined): boolean => !!id && id.startsWith('own-');
/** A busca de todo mundo: o catálogo da casa e, por parâmetro, as jogadas do técnico. Nada de guardar a lista dele neste módulo. */
export const findPlay = (id: string | null | undefined, own?: readonly Play[] | null): Play | undefined => (isOwnPlay(id) ? own?.find((p) => p.id === id) : playById(id));
/** De onde sai cada granada dela. */
export const throwsOfPlay = (play: Pick<Play, 'id' | 'throws'>): readonly (PlayThrow | null)[] => play.throws ?? PLAY_THROWS[play.id] ?? [];

export const playById = (id: string | null | undefined): Play | undefined => (id ? byId.get(id) : undefined);
export const playsOf = (mapId: MapId, side: Side): Play[] => MAP_PLAYS[mapId].filter((p) => p.side === side);
/** Onde um homem pode esperar neste mapa: os pontos do radar. */
export const playSpots = (mapId: MapId): string[] => Object.keys(RADAR_POINTS[mapId]);
