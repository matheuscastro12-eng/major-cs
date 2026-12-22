// Direção de arte de cada mapa: céu, sol, neblina, materiais e horizonte. Só dados; quem desenha é cs2Effects.ts.
import type { MapId } from '../../types.ts';

export type SurfaceKind = 'plaster' | 'brick' | 'stone' | 'concrete' | 'metal' | 'sandstone' | 'mossStone' | 'panel';
export type GroundKind = 'sand' | 'cobble' | 'earth' | 'concrete' | 'flagstone' | 'asphalt';
/** Pastas de public/textures/pbr. */
export type PbrKind = 'beige_wall_001' | 'brick_4' | 'concrete_wall_001' | 'cobblestone_04' | 'wood_planks'
  | 'seaworn_sandstone_brick' | 'rusty_metal_02';
export type HorizonKind = 'desert-town' | 'hill-town' | 'jungle' | 'river-ruins' | 'industrial' | 'rail-yard';

/** Céu fotografado, em public/textures. `sunYaw` é a direção (x, z) do sol dentro da foto, em radianos. */
export interface SkyPhoto { hdr: string; view: string | null; sunYaw: number }
/** Os mapas sem foto própria. O sol dela está quase no horizonte: serve só para o reflexo. */
export const DEFAULT_SKY: SkyPhoto = { hdr: 'pbr/sky_puresky_1k.hdr', view: null, sunYaw: 0.706 };

export interface MapTheme {
  mood: string;
  skyPhoto?: SkyPhoto;
  sky: { zenith: number; middle: number; horizon: number; glow: number; cloudColor: number; clouds: number };
  sun: { color: number; intensity: number };
  ambient: { sky: number; ground: number; intensity: number; bounce: number };
  /** Luz própria dos lugares cobertos e da sombra funda, onde o céu não chega. */
  lamp: { color: number; intensity: number };
  /** Distâncias da neblina em 1ª pessoa; a visão aérea usa um alcance maior. */
  fog: { color: number; near: number; far: number };
  exposure: number;
  /**
   * Alvenaria (`kind`, `color`, `accent`) e o reboco por cima: `plaster` 0..1 é quanto da parede ele cobre,
   * desenhado no shader por ruído do mundo para não quebrar nas quinas da malha.
   */
  wall: { kind: SurfaceKind; color: number; accent: number; plaster: number; plasterColor: number };
  ground: { kind: GroundKind; color: number };
  /**
   * Fotos por camada: alvenaria à vista, massa por cima, piso e laje dos prédios. A cor do tema tinge a foto.
   * `paint` 0..1 mantém a faixa pintada da textura procedural (Nuke).
   * `calm` 0..1 apaga as peças queimadas e vermelhas da foto de alvenaria (Inferno). Sem ele, a foto entra como é.
   */
  pbr: { wall: PbrKind; plaster: PbrKind; ground: PbrKind; roof: PbrKind; paint?: number; calm?: number };
  terrain: { color: number; relief: number };
  horizon: { kind: HorizonKind; color: number; accent: number };
}

/** Direção de onde vem o sol. O bake de luz usa a mesma, então mudar aqui exige rodar scripts/bake-maps3d.ts. */
export const MAP_SUN_DIRECTION: Record<MapId, [number, number, number]> = {
  de_mirage: [0.72, 0.62, 0.42],
  de_inferno: [-0.55, 0.78, 0.5],
  de_dust2: [0.6, 0.82, -0.4],
  de_ancient: [0.35, 0.95, 0.4],
  de_anubis: [-0.75, 0.55, 0.35],
  de_nuke: [0.5, 0.85, 0.45],
  de_train: [-0.5, 0.75, -0.5],
};

export const MAP_THEMES: Record<MapId, MapTheme> = {
  de_mirage: {
    mood: 'Fim de tarde quente no Marrocos',
    sky: { zenith: 0x3f78b8, middle: 0x9dc0d8, horizon: 0xf4d3a2, glow: 0xffc47a, cloudColor: 0xffe9cf, clouds: 0.38 },
    sun: { color: 0xffdba6, intensity: 4.4 },
    ambient: { sky: 0xa9c8ec, ground: 0xc79a66, intensity: 1.55, bounce: 1.5 },
    lamp: { color: 0xffe2bd, intensity: 1.0 },
    fog: { color: 0xe6cfae, near: 45, far: 260 },
    exposure: 1.04,
    wall: { kind: 'sandstone', color: 0xc29a6c, accent: 0x9a6c44, plaster: 0.62, plasterColor: 0xd9bd92 },
    ground: { kind: 'cobble', color: 0xae946e },
    pbr: { wall: 'seaworn_sandstone_brick', plaster: 'beige_wall_001', ground: 'cobblestone_04', roof: 'beige_wall_001' },
    terrain: { color: 0xc9a673, relief: 9 },
    horizon: { kind: 'desert-town', color: 0xcaa679, accent: 0x8d6a48 },
  },
  de_inferno: {
    mood: 'Manhã mediterrânea na Itália',
    sky: { zenith: 0x2467b5, middle: 0x74b2e2, horizon: 0xdcecf2, glow: 0xfff0c9, cloudColor: 0xffffff, clouds: 0.46 },
    sun: { color: 0xffeec9, intensity: 4.5 },
    ambient: { sky: 0x9cc6f4, ground: 0xb98d62, intensity: 1.6, bounce: 1.4 },
    lamp: { color: 0xffe6c8, intensity: 1.0 },
    fog: { color: 0xc9dce6, near: 60, far: 320 },
    exposure: 0.9,
    wall: { kind: 'brick', color: 0xba7b57, accent: 0xa86d4c, plaster: 0.58, plasterColor: 0xd6a96c },
    ground: { kind: 'cobble', color: 0x8f8577 },
    pbr: { wall: 'brick_4', plaster: 'beige_wall_001', ground: 'cobblestone_04', roof: 'beige_wall_001', calm: 0.75 },
    terrain: { color: 0x8a934f, relief: 24 },
    horizon: { kind: 'hill-town', color: 0xc58c62, accent: 0x4d6634 },
  },
  de_dust2: {
    mood: 'Meio-dia no deserto',
    // Sol a 48 graus na foto e a 48,7 no mapa: nuvem, sombra e reflexo contam a mesma hora.
    skyPhoto: { hdr: 'sky/dust2_1k.hdr', view: 'sky/dust2.webp', sunYaw: 0.598 },
    sky: { zenith: 0x2d74bd, middle: 0x8fc0e2, horizon: 0xf0dfb9, glow: 0xffe2a8, cloudColor: 0xfff6e2, clouds: 0.24 },
    sun: { color: 0xfff0cd, intensity: 4.7 },
    ambient: { sky: 0xa4c8f0, ground: 0xd3a866, intensity: 1.6, bounce: 1.7 },
    lamp: { color: 0xe9dcc6, intensity: 1.35 },
    fog: { color: 0xeadbb8, near: 55, far: 300 },
    exposure: 0.77,
    wall: { kind: 'sandstone', color: 0xc9a671, accent: 0x9f7a4a, plaster: 0.4, plasterColor: 0xd7bb88 },
    ground: { kind: 'sand', color: 0xc1a06c },
    pbr: { wall: 'seaworn_sandstone_brick', plaster: 'beige_wall_001', ground: 'cobblestone_04', roof: 'beige_wall_001' },
    terrain: { color: 0xd8b67c, relief: 14 },
    horizon: { kind: 'desert-town', color: 0xd2b07a, accent: 0x94703f },
  },
  de_ancient: {
    mood: 'Selva úmida com sol filtrado',
    sky: { zenith: 0x5c8f9c, middle: 0xa3c6bd, horizon: 0xdbe6c8, glow: 0xf6f3c4, cloudColor: 0xf1f7ea, clouds: 0.66 },
    sun: { color: 0xfff2c4, intensity: 3.6 },
    ambient: { sky: 0xacd0bd, ground: 0x6f7a4c, intensity: 1.75, bounce: 1.2 },
    lamp: { color: 0xdcebd2, intensity: 0.9 },
    fog: { color: 0xb5cbb0, near: 22, far: 170 },
    exposure: 0.95,
    wall: { kind: 'mossStone', color: 0x8e9179, accent: 0x4a6a34, plaster: 0, plasterColor: 0x9a9a86 },
    ground: { kind: 'earth', color: 0x6f6a4a },
    pbr: { wall: 'cobblestone_04', plaster: 'beige_wall_001', ground: 'cobblestone_04', roof: 'cobblestone_04' },
    terrain: { color: 0x4d6536, relief: 18 },
    horizon: { kind: 'jungle', color: 0x3f6131, accent: 0x6d8a45 },
  },
  de_anubis: {
    mood: 'Pôr do sol dourado no Nilo',
    sky: { zenith: 0x4a6fa8, middle: 0xc4b3b0, horizon: 0xf9bb78, glow: 0xff9d4d, cloudColor: 0xffd2a4, clouds: 0.42 },
    sun: { color: 0xffd9aa, intensity: 4.3 },
    ambient: { sky: 0xb7bfe0, ground: 0xc08a58, intensity: 1.5, bounce: 1.6 },
    lamp: { color: 0xffdfb8, intensity: 1.0 },
    fog: { color: 0xe9bd8e, near: 40, far: 240 },
    exposure: 0.95,
    wall: { kind: 'sandstone', color: 0xc8ab80, accent: 0xa07e56, plaster: 0.42, plasterColor: 0xd9c39a },
    ground: { kind: 'flagstone', color: 0xb0956c },
    pbr: { wall: 'seaworn_sandstone_brick', plaster: 'beige_wall_001', ground: 'cobblestone_04', roof: 'beige_wall_001' },
    terrain: { color: 0xc99a62, relief: 11 },
    horizon: { kind: 'river-ruins', color: 0xc6986a, accent: 0x5b7a45 },
  },
  de_nuke: {
    mood: 'Usina sob céu nublado',
    sky: { zenith: 0x4f7898, middle: 0x9db4c4, horizon: 0xd3dcdf, glow: 0xf7ecd2, cloudColor: 0xeef1f2, clouds: 0.62 },
    sun: { color: 0xffeacc, intensity: 3.4 },
    ambient: { sky: 0xb6c9d8, ground: 0x7a7b72, intensity: 1.45, bounce: 1.0 },
    lamp: { color: 0xeef0ea, intensity: 2.0 },
    fog: { color: 0xb3c0c6, near: 45, far: 240 },
    exposure: 0.84,
    wall: { kind: 'panel', color: 0x9aa3a6, accent: 0x355f80, plaster: 0, plasterColor: 0xa9afae },
    ground: { kind: 'concrete', color: 0x737672 },
    pbr: { wall: 'concrete_wall_001', plaster: 'concrete_wall_001', ground: 'concrete_wall_001', roof: 'concrete_wall_001', paint: 0.85 },
    terrain: { color: 0x74815f, relief: 13 },
    horizon: { kind: 'industrial', color: 0x9aa5a8, accent: 0x4c6146 },
  },
  de_train: {
    mood: 'Pátio ferroviário depois da chuva',
    sky: { zenith: 0x5d7689, middle: 0x98a9b3, horizon: 0xcdd2cf, glow: 0xefe2c6, cloudColor: 0xdfe5e7, clouds: 0.92 },
    sun: { color: 0xffe6c2, intensity: 3.2 },
    ambient: { sky: 0xadc0d0, ground: 0x6e675c, intensity: 1.5, bounce: 1.0 },
    lamp: { color: 0xf6e6cc, intensity: 1.8 },
    fog: { color: 0xb4bfc2, near: 26, far: 190 },
    exposure: 0.95,
    wall: { kind: 'concrete', color: 0x8d8a82, accent: 0x7d5a48, plaster: 0.22, plasterColor: 0x9a978c },
    ground: { kind: 'asphalt', color: 0x67655f },
    pbr: { wall: 'concrete_wall_001', plaster: 'concrete_wall_001', ground: 'concrete_wall_001', roof: 'concrete_wall_001' },
    terrain: { color: 0x6c7258, relief: 9 },
    horizon: { kind: 'rail-yard', color: 0x858b8a, accent: 0x7a4b38 },
  },
};
