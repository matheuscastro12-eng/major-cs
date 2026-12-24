// De que é feito cada pedaço do mapa. A malha não traz material: aqui cada plano dela (parede, mureta, laje, piso) ganha
// uma pele, pela posição, pelo tamanho e por ficar ou não debaixo de teto. Só dados e conta; quem desenha é environment.ts.
import type { MapId } from '../../types.ts';
import type { PbrKind } from './mapThemes.ts';
import type { MapLightData, MapNavData } from './navPaths.ts';
import { sampleLight } from './navPaths.ts';

export interface Skin {
  photo: PbrKind;
  /** Cor média da superfície pronta. A foto entra só com o desenho, mais a parte `own` da cor dela. */
  color: number;
  /** 0..1: quanto da variação de cor da própria foto fica. */
  own?: number;
  /** Ladrilho maior ou menor que o tamanho real da foto. */
  scale?: number;
  /** Pele que aparece onde esta descascou (no piso: onde a areia não cobre), e quanto dela sumiu (0..1). */
  under?: string;
  peel?: number;
  /** Barra pintada no pé da parede: cor e altura em metros. */
  band?: { color: number; height: number };
  /** 1 = foto como é; menor apaga mancha e junta. */
  contrast?: number;
  /** Rugosidade média. Sem ela, vale a da foto. */
  rough?: number;
}

/** Vestimenta: nomes de `skins`. As listas têm peso, e prédios vizinhos sorteiam peles diferentes. */
export interface Dress {
  skins: Record<string, Skin>;
  outside: [string, number][];
  inside: [string, number][];
  /** Parede que começa bem acima do chão: andar de cima, beiral, passarela. */
  upper?: [string, number][];
  low: string;
  trim: string;
  ceiling: string;
  ground: string;
  floor: string;
  /** Topo de prédio e laje aberta no alto. */
  roof: string;
  /** Poeira do chão assentada em cima das peças, 0..1. */
  dusty?: number;
  /** Onde a regra geral não serve. Caixa em unidades da cena: x0, z0, x1, z1. */
  zones?: { at: [number, number, number, number]; walls?: string; ground?: string; floor?: string; ceiling?: string }[];
}

export const MAX_SKINS = 12;

const plaster = (color: number, over: Partial<Skin> = {}): Skin => ({ photo: 'painted_plaster_wall', color, own: 0.5, ...over });
const wood = (color = 0x7a5636): Skin => ({ photo: 'wood_planks', color, own: 0.25 });

export const MAP_DRESS: Record<MapId, Dress> = {
  de_train: {
    skins: {
      brick: { photo: 'factory_brick', color: 0x7a6256, own: 0.55, band: { color: 0x59615f, height: 1.25 } },
      concrete: { photo: 'dirty_concrete', color: 0x8d8b84, own: 0.5, contrast: 0.6 },
      sheet: { photo: 'corrugated_iron', color: 0x6f7f80, own: 0.7, rough: 0.55 },
      rust: { photo: 'corrugated_iron', color: 0x745246, own: 0.9, rough: 0.7 },
      paint: { photo: 'painted_plaster_wall', color: 0xa3a095, own: 0.5, under: 'brick', peel: 0.2, band: { color: 0x5c6e6c, height: 1.3 } },
      slab: { photo: 'concrete_floor_02', color: 0x74726c, own: 0.4, contrast: 0.6 },
      asphalt: { photo: 'asphalt_02', color: 0x4e4f50, own: 0.6 },
    },
    outside: [['brick', 5], ['concrete', 2], ['paint', 1]],
    inside: [['paint', 4], ['brick', 3], ['concrete', 2]],
    upper: [['sheet', 3], ['rust', 2], ['brick', 2]],
    low: 'concrete', trim: 'concrete', ceiling: 'sheet', ground: 'asphalt', floor: 'slab', roof: 'sheet',
  },
  de_inferno: {
    skins: {
      ochre: plaster(0xd7bf97, { under: 'brick', peel: 0.26 }),
      rose: plaster(0xceb1a2, { under: 'brick', peel: 0.2 }),
      cream: plaster(0xe2d7bf, { under: 'brick', peel: 0.12, band: { color: 0xa9937f, height: 0.9 } }),
      brick: { photo: 'brick_4', color: 0xa88a75, own: 0.4, contrast: 0.8 },
      stone: { photo: 'sandstone_blocks_05', color: 0xb5a995, own: 0.6 },
      wood: wood(0x7a6048),
      cobble: { photo: 'cobblestone_pavement', color: 0x8f8678, own: 0.8 },
      tile: { photo: 'terracotta_floor_tiles', color: 0xa99078, own: 0.3 },
      roof: { photo: 'clay_roof_tiles_02', color: 0xa87a63, own: 0.6 },
    },
    outside: [['ochre', 4], ['cream', 3], ['rose', 2], ['brick', 1], ['stone', 2]],
    inside: [['cream', 4], ['ochre', 2], ['brick', 1]],
    low: 'stone', trim: 'stone', ceiling: 'wood', ground: 'cobble', floor: 'tile', roof: 'roof',
  },
  de_mirage: {
    skins: {
      sand: plaster(0xd8c09a, { under: 'blocks', peel: 0.2 }),
      pale: plaster(0xe6dbc3, { under: 'blocks', peel: 0.1, band: { color: 0xb59d82, height: 1.1 } }),
      clay: plaster(0xc9a88f, { under: 'blocks', peel: 0.14 }),
      blue: plaster(0xdcd4c0, { under: 'blocks', peel: 0.08, band: { color: 0x6d8f98, height: 1.2 } }),
      blocks: { photo: 'sandstone_blocks_05', color: 0xc6b18f, own: 0.7 },
      wood: wood(0x8a7359),
      paving: { photo: 'pavement_02', color: 0xb1a084, own: 0.5 },
      tile: { photo: 'interior_tiles', color: 0xc8b697, own: 0.5 },
    },
    outside: [['sand', 4], ['pale', 3], ['clay', 2], ['blocks', 2], ['blue', 1]],
    inside: [['pale', 4], ['blue', 2], ['sand', 2]],
    low: 'blocks', trim: 'wood', ceiling: 'wood', ground: 'paving', floor: 'tile', roof: 'sand',
  },
  de_dust2: {
    skins: {
      tan: plaster(0xc9b592, { under: 'blocks', peel: 0.2 }),
      pale: plaster(0xd9ccb4, { under: 'blocks', peel: 0.14, band: { color: 0x9d8b74, height: 1 } }),
      rose: plaster(0xc8ad98, { under: 'blocks', peel: 0.2 }),
      ash: plaster(0xcec4b1, { under: 'blocks', peel: 0.12, band: { color: 0x71888a, height: 1.15 } }),
      blocks: { photo: 'white_sandstone_blocks_02', color: 0xbfae91, own: 0.6 },
      big: { photo: 'sandstone_blocks_08', color: 0xb8a686, own: 0.6, contrast: 1.2 },
      wood: wood(0x7f6b54),
      sand: { photo: 'gravelly_sand', color: 0xbda886, own: 0.4, under: 'floor', peel: 0.5 },
      floor: { photo: 'pavement_02', color: 0xa39679, own: 0.45 },
      tiles: { photo: 'pavement_02', color: 0x9c8e74, own: 0.45 },
    },
    outside: [['tan', 4], ['pale', 3], ['rose', 2], ['ash', 2], ['blocks', 2]],
    inside: [['pale', 3], ['blocks', 3], ['tan', 1]],
    low: 'blocks', trim: 'blocks', ceiling: 'wood', ground: 'sand', floor: 'tiles', roof: 'tan', dusty: 0.55,
  },
  de_anubis: {
    skins: {
      big: { photo: 'sandstone_blocks_08', color: 0xccb594, own: 0.7, contrast: 1.4 },
      rough: { photo: 'sandstone_blocks_05', color: 0xc4ad89, own: 0.7 },
      tan: plaster(0xd9c29c, { under: 'rough', peel: 0.24, band: { color: 0x648e92, height: 0.9 } }),
      pale: plaster(0xe6dac0, { under: 'rough', peel: 0.16, band: { color: 0xa67f6c, height: 0.8 } }),
      wood: wood(0x75583a),
      sand: { photo: 'gravelly_sand', color: 0xbea279, own: 0.45 },
      floor: { photo: 'pavement_02', color: 0xbba788, own: 0.5 },
    },
    outside: [['big', 2], ['rough', 3], ['tan', 4], ['pale', 3]],
    inside: [['rough', 3], ['tan', 3], ['pale', 3], ['big', 1]],
    low: 'big', trim: 'big', ceiling: 'wood', ground: 'floor', floor: 'floor', roof: 'tan',
  },
  de_ancient: {
    skins: {
      ruin: { photo: 'mossy_stone_wall', color: 0x7d8068, own: 0.9 },
      carved: { photo: 'mossy_sandstone', color: 0x949274, own: 0.8 },
      pale: { photo: 'sandstone_blocks_05', color: 0x9a9a80, own: 0.7 },
      wood: wood(0x6a5236),
      earth: { photo: 'forest_ground_04', color: 0x6b6044, own: 0.7 },
      paving: { photo: 'pavement_02', color: 0x7f8068, own: 0.4 },
    },
    outside: [['carved', 4], ['pale', 3], ['ruin', 3]],
    inside: [['carved', 3], ['pale', 3]],
    low: 'ruin', trim: 'pale', ceiling: 'carved', ground: 'earth', floor: 'paving', roof: 'ruin',
  },
  de_nuke: {
    skins: {
      panel: { photo: 'painted_plaster_wall', color: 0xc3c8c6, own: 0.4, band: { color: 0x5f7f97, height: 1.4 } },
      yellow: { photo: 'painted_plaster_wall', color: 0xc9cbc2, own: 0.4, band: { color: 0xb39a58, height: 1.1 } },
      concrete: { photo: 'dirty_concrete', color: 0x9b9c96, own: 0.4, contrast: 0.55 },
      sheet: { photo: 'box_profile_metal_sheet', color: 0x95a3a8, own: 0.1, rough: 0.5 },
      red: { photo: 'box_profile_metal_sheet', color: 0x8c6258, own: 0.2, rough: 0.5 },
      slab: { photo: 'concrete_floor_02', color: 0x858681, own: 0.4, contrast: 0.55 },
      asphalt: { photo: 'asphalt_02', color: 0x5d6061, own: 0.5 },
      steel: { photo: 'metal_plate', color: 0x6a7072, own: 0.4, rough: 0.5 },
    },
    outside: [['sheet', 3], ['concrete', 4], ['red', 2]],
    inside: [['panel', 5], ['yellow', 3], ['concrete', 2], ['sheet', 1]],
    upper: [['sheet', 3], ['concrete', 2], ['red', 1]],
    low: 'concrete', trim: 'steel', ceiling: 'concrete', ground: 'asphalt', floor: 'slab', roof: 'concrete',
  },
};

export const skinNames = (dress: Dress): string[] => Object.keys(dress.skins);

const hash = (a: number, b: number, c: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
const draw = (list: [string, number][], r: number): string => {
  let left = r * list.reduce((sum, [, w]) => sum + w, 0);
  for (const [name, w] of list) if ((left -= w) <= 0) return name;
  return list[0][0];
};

interface Patch { min: [number, number, number]; max: [number, number, number]; area: number; sum: [number, number, number]; n: [number, number, number]; name: string; open: number }

/**
 * Pele e pé de cada triângulo, dois números por vértice: [índice em skinNames, y de onde a parede começa].
 * `of` diz a que plano o triângulo pertence; sem ele, cada triângulo responde por si.
 */
export function dressMesh(mapId: MapId, position: ArrayLike<number>, of: ArrayLike<number> | null, loose: number, light: MapLightData | null, nav: MapNavData | null, metre: number, filled = Infinity): Float32Array {
  const dress = MAP_DRESS[mapId];
  const names = skinNames(dress);
  const sky = (x: number, y: number, z: number) => sampleLight(light, x, y, z)[0];
  const count = position.length / 9;
  // O remendo de piso herda o material do plano, mas não vota nele.
  const own = Math.min(count, filled);
  const patches = new Map<number, Patch>();
  const key = (t: number) => (of && of[t] !== loose ? of[t] : loose + 1 + t);
  for (let t = 0; t < own; t++) {
    const p = (v: number, k: number) => position[t * 9 + v * 3 + k];
    const [ux, uy, uz, vx, vy, vz] = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2), p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
    const cross: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const area = Math.hypot(...cross) / 2;
    let patch = patches.get(key(t));
    if (!patch) patches.set(key(t), patch = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], area: 0, sum: [0, 0, 0], n: [0, 0, 0], name: '', open: 0 });
    patch.area += area;
    patch.open += sky((p(0, 0) + p(1, 0) + p(2, 0)) / 3, (p(0, 1) + p(1, 1) + p(2, 1)) / 3 + 0.9 * metre, (p(0, 2) + p(1, 2) + p(2, 2)) / 3) * area;
    for (let k = 0; k < 3; k++) {
      patch.n[k] += cross[k];
      patch.sum[k] += (p(0, k) + p(1, k) + p(2, k)) / 3 * area;
      for (let v = 0; v < 3; v++) {
        patch.min[k] = Math.min(patch.min[k], p(v, k));
        patch.max[k] = Math.max(patch.max[k], p(v, k));
      }
    }
  }
  // Pé da parede: o piso logo abaixo dela, achado numa grade. Verga de porta e andar de cima medem a partir do mesmo chão.
  const cell = 1.2 * metre;
  const floors = new Map<string, number[]>();
  for (let t = 0; t < own; t++) {
    const patch = patches.get(key(t))!;
    if (patch.n[1] / (Math.hypot(...patch.n) || 1) < 0.6 || patch.area < 4 * metre ** 2) continue;
    const xs = [position[t * 9], position[t * 9 + 3], position[t * 9 + 6]];
    const zs = [position[t * 9 + 2], position[t * 9 + 5], position[t * 9 + 8]];
    const y = Math.min(position[t * 9 + 1], position[t * 9 + 4], position[t * 9 + 7]);
    for (let i = Math.floor(Math.min(...xs) / cell); i <= Math.floor(Math.max(...xs) / cell); i++) {
      for (let k = Math.floor(Math.min(...zs) / cell); k <= Math.floor(Math.max(...zs) / cell); k++) {
        const at = `${i},${k}`;
        const list = floors.get(at);
        if (!list) floors.set(at, [y]); else if (!list.some((v) => Math.abs(v - y) < 0.05)) list.push(y);
      }
    }
  }
  const footOf = (patch: Patch): number => {
    const [x, , z] = patch.sum.map((v) => v / (patch.area || 1));
    let best = -Infinity;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      for (const y of floors.get(`${Math.floor(x / cell) + i},${Math.floor(z / cell) + k}`) ?? []) {
        if (y < patch.min[1] + 0.7 * metre && y > best) best = y;
      }
    }
    // Sem piso por perto, conta como alto: sem barra e sem sujeira de pé de parede.
    return best > -Infinity ? best : patch.min[1] - 4 * metre;
  };
  const lanes = Object.values(nav?.lanes ?? {}).flat();
  const open = (patch: Patch) => patch.open / (patch.area || 1);
  /** Passa corredor em cima dele, no mesmo nível. */
  const walked = (patch: Patch) => lanes.some(([x, y, z]) => Math.abs(y - patch.max[1]) < 0.5 * metre
    && x > patch.min[0] - 2 * metre && x < patch.max[0] + 2 * metre && z > patch.min[2] - 2 * metre && z < patch.max[2] + 2 * metre);
  /** Laje onde ninguém anda: nenhum corredor passa nela, e o mais perto fica bem abaixo. */
  const aloft = (patch: Patch): boolean => {
    let [near, below] = [Infinity, 0];
    for (const [x, y, z] of lanes) {
      const away = Math.hypot(Math.max(patch.min[0] - x, 0, x - patch.max[0]), Math.max(patch.min[2] - z, 0, z - patch.max[2]));
      if (away < near) [near, below] = [away, patch.max[1] - y];
      if (away < 7 * metre && y > patch.min[1] - 1.2 * metre && y < patch.max[1] + 1.2 * metre) return false;
    }
    return below > 2.4 * metre;
  };
  for (const patch of patches.values()) {
    const l = Math.hypot(...patch.n) || 1;
    const [nx, ny, nz] = patch.n.map((v) => v / l);
    const area = patch.area / metre ** 2;
    const [x, y, z] = patch.sum.map((v) => v / (patch.area || 1));
    const height = (patch.max[1] - patch.min[1]) / metre;
    const zone = dress.zones?.find(({ at: [x0, z0, x1, z1] }) => x > x0 && x < x1 && z > z0 && z < z1);
    // Prédio é uma célula de 15 m: as paredes de uma mesma quina costumam cair na mesma.
    const block = [Math.floor(x / (15 * metre)), Math.floor(z / (15 * metre))];
    if (ny > 0.6) {
      const lit = open(patch);
      if (area < 9) patch.name = dress.low;
      else if (lit > 0.6 && aloft(patch)) patch.name = dress.roof;
      else patch.name = lit > 0.2 ? zone?.ground ?? dress.ground : zone?.floor ?? dress.floor;
    } else if (ny < -0.6 && walked(patch)) {
      // Piso com a face virada para baixo: é por cima dele que se anda.
      patch.name = open(patch) > 0.2 ? dress.ground : dress.floor;
    } else if (ny < -0.6) {
      patch.name = area < 4 ? dress.trim : zone?.ceiling ?? dress.ceiling;
    } else if (area < 0.9 || (height > 2 && area / height < 0.45)) {
      patch.name = dress.trim;
    } else if (height < 1.5 || (height < 2.4 && area < 8)) {
      patch.name = dress.low;
    } else {
      const lit = Math.max(sky(x + nx * 0.9, y, z + nz * 0.9), sky(x - nx * 0.9, y, z - nz * 0.9));
      const upper = dress.upper && patch.min[1] - footOf(patch) > 2.6 * metre;
      const list = upper ? dress.upper! : lit > 0.3 ? dress.outside : dress.inside;
      patch.name = (!upper && zone?.walls) || draw(list, hash(block[0], block[1], upper ? 5 : lit > 0.3 ? 1 : 3));
    }
  }
  // Remendo no mesmo plano de uma superfície grande veste o que ela veste: moldura funda, parede e piso partidos pela redução.
  const lying = (p: Patch) => Math.abs(p.n[1]) > 0.6 * Math.hypot(...p.n);
  const wide = [...patches.values()].filter((p) => p.area > 14 * metre ** 2);
  for (const patch of patches.values()) {
    const l = Math.hypot(...patch.n) || 1;
    const c = patch.sum.map((v) => v / (patch.area || 1));
    // Duas faces grandes no mesmo plano brigariam pela tela com peles diferentes: a menor cede.
    const deep = (patch.area > 14 * metre ** 2 ? 0.04 : lying(patch) ? 0.2 : 0.35) * metre;
    let best: Patch | null = null;
    for (const w of wide) {
      if (w.area <= (best ?? patch).area) continue;
      if ([0, 1, 2].some((k) => c[k] < w.min[k] - 0.35 * metre || c[k] > w.max[k] + 0.35 * metre)) continue;
      const m = Math.hypot(...w.n);
      const turn = (patch.n[0] * w.n[0] + patch.n[1] * w.n[1] + patch.n[2] * w.n[2]) / (l * m);
      const off = [0, 1, 2].reduce((sum, k) => sum + (c[k] - w.sum[k] / w.area) * w.n[k] / m, 0);
      if (Math.abs(turn) > 0.95 && Math.abs(off) < deep) best = w;
    }
    if (best) patch.name = best.name;
  }
  // Degrau baixo e retalho deitado entre dois pisos vestem o piso: com pele de parede, pareciam rachadura no chão.
  const ground = wide.filter((w) => w.n[1] > 0.8 * Math.hypot(...w.n) && walked(w));
  for (const patch of patches.values()) {
    const flat = lying(patch);
    if (flat ? patch.n[1] <= 0 || patch.area > 9 * metre ** 2 : patch.max[1] - patch.min[1] > 0.55 * metre) continue;
    const c = patch.sum.map((v) => v / (patch.area || 1));
    let least = 0.4 * metre;
    for (const w of ground) {
      if ([0, 2].some((k) => c[k] < w.min[k] - 0.35 * metre || c[k] > w.max[k] + 0.35 * metre)) continue;
      const level = w.sum[1] / w.area - ((c[0] - w.sum[0] / w.area) * w.n[0] + (c[2] - w.sum[2] / w.area) * w.n[2]) / w.n[1];
      const off = Math.abs(level - c[1]);
      if (off < least) [least, patch.name] = [off, w.name];
    }
  }
  const out = new Float32Array(count * 6);
  const feet = new Map<Patch, number>();
  for (let t = 0; t < count; t++) {
    const patch = patches.get(key(t))!;
    let foot = feet.get(patch);
    if (foot === undefined) feet.set(patch, foot = footOf(patch));
    const id = names.indexOf(patch.name);
    for (let v = 0; v < 3; v++) out.set([id, foot], t * 6 + v * 2);
  }
  return out;
}
