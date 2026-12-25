// De que é feito o ponto que a bala acertou: a pele do triângulo do mapa (mapSkins.ts) ou o acabamento da peça de cenário que
// está na frente dele. Isso dita o furo, o pó e a lasca.
import * as THREE from 'three';
import type { MapId } from '../../../types.ts';
import type { Finish } from '../dressing/finishes.ts';
import { MAP_DRESS, skinNames } from '../mapSkins.ts';
import type { PbrKind } from '../mapThemes.ts';
import type { MeshRay } from '../meshRay.ts';
import type { Pieces } from './pieces.ts';

/** A ordem é a do shader dos furos (marks.ts). */
export const SURFACES = ['stone', 'plaster', 'brick', 'metal', 'wood', 'tile', 'sand', 'glass', 'soft'] as const;
export type Surface = (typeof SURFACES)[number];
export interface Struck { kind: Surface; /** Cor média da superfície, em luz linear. */ color: THREE.Color }
/** O que aparece onde a bala bateu, que pode ser uma peça na frente da parede. */
export interface Strike extends Struck {
  at: THREE.Vector3;
  normal: THREE.Vector3;
  /** Numa peça de cenário, e não na malha do mapa. */
  piece: boolean;
  /** Folhagem que ela atravessou antes. */
  leaves: { at: THREE.Vector3; color: THREE.Color } | null;
}

const OF_PHOTO: Record<PbrKind, Surface> = {
  factory_brick: 'brick', brick_4: 'brick',
  corrugated_iron: 'metal', box_profile_metal_sheet: 'metal', metal_plate: 'metal', rusty_metal_02: 'metal',
  painted_plaster_wall: 'plaster', wood_planks: 'wood',
  dirty_concrete: 'stone', concrete_floor_02: 'stone', asphalt_02: 'stone', mossy_stone_wall: 'stone', mossy_sandstone: 'stone', sandstone_blocks_08: 'stone',
  sandstone_blocks_05: 'stone', white_sandstone_blocks_02: 'stone', cobblestone_pavement: 'stone', pavement_02: 'stone',
  gravel_floor_02: 'sand', forest_ground_04: 'sand', gravelly_sand: 'sand',
  clay_roof_tiles_02: 'tile', terracotta_floor_tiles: 'tile', interior_tiles: 'tile',
};
const OF_FINISH: Record<Finish, Surface> = {
  wood: 'wood', woodpaint: 'wood', paint: 'metal', plaster: 'plaster', stone: 'stone', concrete: 'stone', carved: 'stone', steel: 'metal', rust: 'metal', sheet: 'metal',
  enamel: 'metal', cloth: 'soft', leaf: 'soft', spray: 'soft', rubber: 'soft', glass: 'glass', glow: 'glass', sand: 'sand',
};
/** Bala passa por folha e pano como se não houvesse nada. */
const THROUGH: ReadonlySet<Finish> = new Set(['leaf', 'spray', 'cloth']);
const SOLID: ReadonlySet<Finish> = new Set((Object.keys(OF_FINISH) as Finish[]).filter((f) => f !== 'leaf' && f !== 'spray'));
/** Quanto antes e quanto depois da parede da simulação procurar a peça, em metros no caminho da bala. */
const BEFORE_M = 0.7;
const AFTER_M = 0.1;

export class MapSurfaces {
  private readonly ray: MeshRay;
  private readonly pieces: Pieces;
  private readonly skin: ArrayLike<number>;
  private readonly known: Struck[];
  private readonly metre: number;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  /** `skin` são dois números por vértice, com o índice da pele no primeiro. */
  constructor(ray: MeshRay, pieces: Pieces, skin: ArrayLike<number>, mapId: MapId, metre: number) {
    this.ray = ray;
    this.pieces = pieces;
    this.skin = skin;
    this.metre = metre;
    const { skins } = MAP_DRESS[mapId];
    this.known = skinNames(MAP_DRESS[mapId]).map((name) => ({ kind: OF_PHOTO[skins[name].photo], color: new THREE.Color(skins[name].color) }));
  }

  /** O que a bala vinda por `way` encontra perto de `at`, a parede da simulação. `normal` é a dela, virada para fora. */
  strike(at: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3): Strike {
    const { a, b, metre } = this;
    a.copy(at).addScaledVector(way, -BEFORE_M * metre);
    b.copy(at).addScaledVector(way, AFTER_M * metre);
    const hit = this.pieces.hit(a, b, THROUGH);
    const end = hit ? new THREE.Vector3().lerpVectors(a, b, hit.t) : at.clone();
    const leaf = this.pieces.hit(a, end, SOLID);
    const leaves = leaf && { at: new THREE.Vector3().lerpVectors(a, end, leaf.t), color: leaf.color };
    if (hit) return { at: end, normal: hit.normal, piece: true, leaves, kind: OF_FINISH[hit.finish], color: hit.color };
    return { at: end, normal: normal.clone(), piece: false, leaves, ...this.wall(at, normal) };
  }

  /** A pele do mapa em `at`, com a normal virada para fora. */
  wall(at: THREE.Vector3, normal: THREE.Vector3): Struck {
    const reach = 0.12 * this.metre;
    const t = this.ray.hit(this.a.copy(at).addScaledVector(normal, reach), this.b.copy(at).addScaledVector(normal, -reach));
    return (t === null ? undefined : this.known[this.skin[this.ray.last * 6]]) ?? this.known[0];
  }
}
