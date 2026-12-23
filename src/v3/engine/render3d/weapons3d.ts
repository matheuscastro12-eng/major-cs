// Armas em 3D, 100% modeladas aqui por código: perfis extrudados, tubos e tornos fundidos por material.
// Medidas em centímetros no desenho e em metros na cena. Eixos: cano para -Z, cima +Y, direita +X.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { armsParts, weaponParts } from './weaponModels.ts';
import type { Side, UtilityId, WeaponId } from '../../types.ts';
import { disposeTree } from './environment.ts';
import { createStickerMaterial, stickerKey } from './stickers.ts';
import type { WeaponSticker } from './stickers.ts';
import { cosmeticsKey, paintMaterial, skinOf } from './cosmeticSkins.ts';
import type { SkinPaint, ViewmodelCosmetics } from './cosmeticSkins.ts';
import { createFlashTexture, createPuffTexture, tileNoise } from './textures.ts';

export { createStickerMaterial, createStickerTexture } from './stickers.ts';
export type { StickerTier, WeaponSticker } from './stickers.ts';
export type { ViewmodelCosmetics } from './cosmeticSkins.ts';
export { preloadWeaponModels } from './weaponModels.ts';

export type GrenadeModelId = 'GRENADE_SMOKE' | 'GRENADE_FLASH' | 'GRENADE_MOLOTOV' | 'GRENADE_HE';
export type WeaponModelId = WeaponId | 'KNIFE' | GrenadeModelId;

export const GRENADE_MODEL: Record<UtilityId, GrenadeModelId> = {
  smoke: 'GRENADE_SMOKE', flash: 'GRENADE_FLASH', molotov: 'GRENADE_MOLOTOV', he: 'GRENADE_HE',
};

// ─── Materiais ───────────────────────────────────────────────────────────────

export type MaterialKey =
  | 'steel' | 'brushed' | 'chrome' | 'polymer' | 'rubber' | 'wood' | 'olive' | 'tan' | 'glass' | 'brass' | 'blade'
  | 'smokeCan' | 'flashCan' | 'heBody' | 'bottle' | 'cloth' | 'mark' | 'gloveTR' | 'gloveCT' | 'padTR' | 'padCT' | 'sleeveTR' | 'sleeveCT'
  | 'palmTR' | 'palmCT' | 'cuffTR' | 'cuffCT' | 'trimTR' | 'trimCT' | 'parkerized' | 'scopeGlass' | 'dot';

type GrainKind = 'wood' | 'wear' | 'weave' | 'leather' | 'stipple';

/** Texturas das peças. As UVs estão em centímetros, então `repeat` diz quantos centímetros cobre um ladrilho. */
function grainTexture(kind: GrainKind): THREE.DataTexture {
  const size = 256;
  const noise = tileNoise({ wood: 5, wear: 17, weave: 29, leather: 41, stipple: 53 }[kind]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [x / size, y / size];
      const o = (x + y * size) * 4;
      if (kind === 'wood') {
        // Laminado do AK: lâminas finas coladas, cada uma de um tom, com veio ondulado e poros escuros.
        const wave = noise(u * 3, v * 5, 5) * 0.8 + noise(u * 9, v * 3, 9) * 0.3;
        const layer = (v * 14 + wave) % 1;
        const ply = Math.floor(v * 14 + wave) % 14;
        const tone = 0.84 + ((ply * 0.618) % 1) * 0.2;
        const glue = Math.max(0, 1 - Math.min(layer, 1 - layer) * 18);
        const fiber = noise(u * 7, v * 170, 170) * 0.6 + noise(u * 23, v * 90, 90) * 0.4;
        const pores = noise(u * 40, v * 200, 200) > 0.9 ? 0.86 : 1;
        const cloud = 0.88 + noise(u * 4, v * 4, 4) * 0.24;
        const k = (tone * (0.76 + fiber * 0.36) - glue * 0.14) * pores * cloud;
        data.set([Math.min(255, 178 * k), Math.min(255, 98 * k * (0.94 + fiber * 0.12)), Math.min(255, 50 * k), 255], o);
      } else if (kind === 'wear') {
        // Cinza = rugosidade: risco fino ao longo, manchas de mão e quinas mais lisas.
        const scratch = noise(u * 6, v * 128, 128) * 0.35 + noise(u * 40, v * 40, 40) * 0.35 + noise(u * 5, v * 5, 5) * 0.3;
        const k = 150 + scratch * 105;
        data.set([k, k, k, 255], o);
      } else if (kind === 'weave') {
        // Ripstop: trama fina com uma grade de reforço a cada poucos milímetros.
        const warp = Math.abs(Math.sin(u * Math.PI * 64)) * 0.5 + Math.abs(Math.sin(v * Math.PI * 64)) * 0.5;
        const grid = Math.min(Math.abs(((u * 8) % 1) - 0.5), Math.abs(((v * 8) % 1) - 0.5)) < 0.03 ? 0.78 : 1;
        const k = (190 + warp * 50 + noise(u * 9, v * 9, 9) * 15) * grid;
        data.set([k, k, k, 255], o);
      } else if (kind === 'leather') {
        const cells = noise(u * 48, v * 48, 48) * 0.6 + noise(u * 96, v * 96, 96) * 0.4;
        const crease = Math.abs(noise(u * 5, v * 7, 7) - 0.5) < 0.02 ? 0.82 : 1;
        const k = (170 + cells * 85) * crease;
        data.set([k, k, k, 255], o);
      } else {
        const dots = noise(u * 80, v * 80, 80) > 0.6 ? 0.8 : 1;
        const k = (210 + noise(u * 20, v * 20, 20) * 45) * dots;
        data.set([k, k, k, 255], o);
      }
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  const tile = { wood: [24, 9], wear: [24, 9], weave: [5, 5], leather: [6, 6], stipple: [4, 4] }[kind];
  texture.repeat.set(1 / tile[0], 1 / tile[1]);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  if (kind === 'wood') texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createMaterials(): Record<MaterialKey, THREE.MeshStandardMaterial> {
  const wood = grainTexture('wood');
  const wear = grainTexture('wear');
  const weave = grainTexture('weave');
  const leather = grainTexture('leather');
  const stipple = grainTexture('stipple');
  const pbr = (color: number, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, roughnessMap: wear, ...extra });
  const fabric = (color: number, roughness = 0.95, bumpScale = 0.6) => pbr(color, 0, roughness, { map: weave, roughnessMap: weave, bumpMap: weave, bumpScale });
  const hide = (color: number, roughness: number) => pbr(color, 0.02, roughness, { map: leather, roughnessMap: leather, bumpMap: leather, bumpScale: 0.8 });
  return {
    // Aço estampado oxidado, como a caixa do AK.
    steel: pbr(0x33363a, 0.8, 0.5),
    parkerized: pbr(0x27292d, 0.58, 0.66),
    brushed: pbr(0xa3a6ab, 0.95, 0.34),
    chrome: pbr(0xc8ccd2, 1, 0.22),
    polymer: pbr(0x25272b, 0.04, 0.78, { bumpMap: stipple, bumpScale: 0.45 }),
    rubber: pbr(0x131416, 0.02, 0.9, { bumpMap: stipple, bumpScale: 0.5 }),
    wood: pbr(0xffffff, 0.02, 0.42, { map: wood }),
    // Verde oliva fosco do chassi da AWP.
    olive: pbr(0x4f5e34, 0.06, 0.7, { bumpMap: stipple, bumpScale: 0.25 }),
    tan: pbr(0x9c8459, 0.08, 0.7),
    glass: pbr(0x0b1c24, 0.95, 0.05, { roughnessMap: null }),
    // Lente escura com leve revestimento azul: quem ilumina é o reflexo do céu.
    scopeGlass: pbr(0x1a2f3d, 1, 0.05, { roughnessMap: null, emissive: 0x081820, emissiveIntensity: 0.4 }),
    brass: pbr(0xcfa24b, 0.95, 0.32),
    blade: pbr(0xc2c8cf, 1, 0.2),
    smokeCan: pbr(0x6f7b6a, 0.45, 0.52),
    flashCan: pbr(0x7f868c, 0.75, 0.42),
    heBody: pbr(0x46552f, 0.35, 0.6),
    bottle: pbr(0x5f7a35, 0.1, 0.12, { roughnessMap: null, transparent: true, opacity: 0.86 }),
    cloth: pbr(0xcfc3a5, 0, 0.95),
    mark: pbr(0xe6e2d4, 0.1, 0.6),
    dot: pbr(0xf4f4ec, 0, 0.5, { roughnessMap: null, emissive: 0xd8f0d0, emissiveIntensity: 0.25 }),
    // Luvas esportivas: malha técnica, palma de couro, proteção rígida nos nós e vivo na cor do lado.
    gloveTR: fabric(0x57493a, 0.86, 0.9),
    gloveCT: fabric(0x33373c, 0.86, 0.9),
    padTR: pbr(0x17181a, 0.12, 0.5, { bumpMap: weave, bumpScale: 0.35 }),
    padCT: pbr(0x111418, 0.12, 0.48, { bumpMap: weave, bumpScale: 0.35 }),
    palmTR: hide(0x2f261d, 0.88),
    palmCT: hide(0x191c20, 0.88),
    cuffTR: fabric(0x25211b, 0.95),
    cuffCT: fabric(0x151a20, 0.95),
    trimTR: pbr(0xb9812f, 0, 0.7),
    trimCT: pbr(0x4a7fbd, 0, 0.7),
    // Mangas da mesma roupa do boneco: camisa verde-escura no TR, uniforme preto no CT.
    sleeveTR: fabric(0x3b4a31, 0.95, 1.1),
    sleeveCT: fabric(0x26282b, 0.95, 1.1),
  };
}

// ─── Kit de peças ────────────────────────────────────────────────────────────

type P2 = [forward: number, y: number];
/** Estação de um volume esculpido: centro no perfil, meia largura, meia altura e quão quadrada é a seção (2 = elipse). */
type Station = [forward: number, y: number, halfWidth: number, halfHeight: number, square?: number];
export type Slot = 'body' | 'mag' | 'slide';

const CM = 0.01;

export interface WeaponPart { slot: Slot; material: MaterialKey; geometry: THREE.BufferGeometry }

/** Arredonda as quinas de um perfil, para a peça não parecer recortada em chapa. */
function soften(points: P2[], r: number): P2[] {
  return points.flatMap((p, i): P2[] => {
    const a = points[(i + points.length - 1) % points.length];
    const b = points[(i + 1) % points.length];
    const cut = (q: P2): P2 => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const k = Math.min(r, l / 2.1) / l;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const [from, to] = [cut(a), cut(b)];
    return [0, 0.25, 0.5, 0.75, 1].map((t): P2 => {
      const [x, y, z] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      return [from[0] * x + p[0] * y + to[0] * z, from[1] * x + p[1] * y + to[1] * z];
    });
  });
}

/** Seção em arco: base reta e topo redondo, como a tampa do AK. */
function arch(half: number, y0: number, shoulder: number, top: number, steps = 10): [x: number, y: number][] {
  const curve = Array.from({ length: steps + 1 }, (_, i): [number, number] => {
    const a = (i / steps) * Math.PI;
    return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75 * half, shoulder + Math.sin(a) ** 0.85 * (top - shoulder)];
  });
  return [[-half, y0], [half, y0], ...curve];
}

/** Normais suaves dentro do chanfro e vivas nas quinas de verdade. */
function smooth(geometry: THREE.BufferGeometry, crease = 0.62): THREE.BufferGeometry {
  const out = toCreasedNormals(geometry, crease);
  if (out !== geometry) geometry.dispose();
  return out;
}

/** Junta peças por parte móvel e material. Tudo em centímetros, com `forward` positivo para o cano. */
class Kit {
  private readonly parts = new Map<string, THREE.BufferGeometry[]>();
  slot: Slot = 'body';

  put(source: THREE.BufferGeometry, material: MaterialKey): this {
    let geometry = source;
    if (source.index) {
      geometry = source.toNonIndexed();
      source.dispose();
    }
    const key = `${this.slot}|${material}`;
    this.parts.set(key, [...(this.parts.get(key) ?? []), geometry]);
    return this;
  }

  /** Perfil lateral extrudado na largura. O chanfro fica dentro da medida pedida. */
  side(points: P2[], width: number, material: MaterialKey, { x = 0, bevel = 0.22, hole }: { x?: number; bevel?: number; hole?: P2[] } = {}): this {
    const shape = new THREE.Shape(points.map(([f, y]) => new THREE.Vector2(f, y)));
    if (hole) shape.holes.push(new THREE.Path(hole.map(([f, y]) => new THREE.Vector2(f, y))));
    const b = Math.min(bevel, width / 2.2);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: b > 0.4 ? 4 : 2, curveSegments: 6,
    });
    return this.put(smooth(geometry.translate(0, 0, b - width / 2).rotateY(Math.PI / 2).translate(x, 0, 0)), material);
  }

  block(f0: number, f1: number, y0: number, y1: number, width: number, material: MaterialKey, x = 0, bevel = 0.18): this {
    return this.side([[f0, y0], [f1, y0], [f1, y1], [f0, y1]], width, material, { x, bevel });
  }

  /** Seção transversal (x, y) extrudada ao longo do cano. */
  bar(f0: number, f1: number, section: [x: number, y: number][], material: MaterialKey, bevel = 0.15): this {
    const shape = new THREE.Shape(section.map(([x, y]) => new THREE.Vector2(x, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: f1 - f0 - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2,
    });
    return this.put(smooth(geometry.translate(0, 0, -f1 + bevel)), material);
  }

  /** Volume esculpido por estações ao longo de uma curva: coronha, guarda-mão e punho sem face plana. */
  loft(stations: Station[], material: MaterialKey, { x = 0, seg = 28, steps = 5, cap = 0.35 }: { x?: number; seg?: number; steps?: number; cap?: number } = {}): this {
    const path = new THREE.CatmullRomCurve3(stations.map(([f, y]) => new THREE.Vector3(f, y, 0)), false, 'centripetal');
    const size = new THREE.CatmullRomCurve3(stations.map(([, , w, h, n = 3]) => new THREE.Vector3(w, h, n)), false, 'centripetal');
    const count = (stations.length - 1) * steps;
    const rings: { c: THREE.Vector3; t: THREE.Vector3; w: number; h: number; n: number }[] = [];
    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const s = size.getPoint(u);
      rings.push({ c: path.getPoint(u), t: path.getTangent(u), w: s.x, h: s.y, n: Math.max(2, s.z) });
    }
    // Pontas abauladas.
    const close = (r: (typeof rings)[number], way: number) => [[0.45, 0.94], [0.85, 0.78], [1, 0]].map(([d, k]) => (
      { ...r, c: r.c.clone().addScaledVector(r.t, way * d * cap * Math.min(r.w, r.h)), w: r.w * k, h: r.h * k }
    ));
    rings.unshift(...close(rings[0], -1).reverse());
    rings.push(...close(rings[rings.length - 1], 1));
    const position: number[] = [];
    const uv: number[] = [];
    let travelled = 0;
    rings.forEach((r, j) => {
      if (j) travelled += r.c.distanceTo(rings[j - 1].c);
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2;
        const at = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / r.n);
        const [sx, sy] = [at(Math.cos(a)) * r.w, at(Math.sin(a)) * r.h];
        // A normal do perfil é a tangente girada 90° no plano da arma.
        position.push(x + sx, r.c.y + r.t.x * sy, -(r.c.x - r.t.y * sy));
        uv.push(travelled, (s / seg) * 3 * (r.w + r.h));
      }
    });
    const index: number[] = [];
    for (let j = 0; j < rings.length - 1; j++) {
      for (let s = 0; s < seg; s++) {
        const a = j * (seg + 1) + s;
        index.push(a, a + seg + 1, a + 1, a + 1, a + seg + 1, a + seg + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return this.put(smooth(geometry, 1), material);
  }

  tube(f0: number, f1: number, y: number, r: number, material: MaterialKey, { x = 0, end = r, seg = 18, open = false }: { x?: number; end?: number; seg?: number; open?: boolean } = {}): this {
    const geometry = new THREE.CylinderGeometry(end, r, f1 - f0, seg, 1, open);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6.28 * r, uv.getY(i) * (f1 - f0));
    return this.put(geometry.rotateX(-Math.PI / 2).translate(x, y, -(f0 + f1) / 2), material);
  }

  /** Torno ao longo do cano: pares [forward, raio]. */
  lathe(profile: P2[], y: number, material: MaterialKey, x = 0, seg = 20): this {
    const geometry = new THREE.LatheGeometry(profile.map(([f, r]) => new THREE.Vector2(r, f)), seg);
    return this.put(geometry.rotateX(-Math.PI / 2).translate(x, y, 0), material);
  }

  /** Torno em pé, para granadas: pares [altura, raio]. */
  spin(profile: P2[], material: MaterialKey, seg = 24): this {
    return this.put(new THREE.LatheGeometry(profile.map(([y, r]) => new THREE.Vector2(r, y)), seg), material);
  }

  pin(x0: number, x1: number, f: number, y: number, r: number, material: MaterialKey, seg = 12): this {
    return this.put(new THREE.CylinderGeometry(r, r, Math.abs(x1 - x0), seg).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, -f), material);
  }

  /** Dentes de trilho Picatinny sobre uma base. */
  rail(f0: number, f1: number, y: number, width = 2.1, material: MaterialKey = 'polymer', rotate = 0, x = 0): this {
    const teeth: THREE.BufferGeometry[] = [new THREE.BoxGeometry(width * 0.72, 0.5, f1 - f0).translate(0, 0.1, -(f0 + f1) / 2)];
    for (let f = f0 + 0.4; f < f1 - 0.3; f += 1) teeth.push(new THREE.BoxGeometry(width, 0.42, 0.55).translate(0, 0.46, -f));
    for (const t of teeth) this.put(t.rotateZ(rotate).translate(x, y, 0), material);
    return this;
  }

  /** Guarda-mato: anel retangular fino. */
  guard(f0: number, f1: number, y0: number, y1: number, material: MaterialKey, width = 1.1): this {
    return this.side(
      [[f0, y1], [f0 + 0.3, y0 + 0.8], [f0 + 1.2, y0], [f1 - 1, y0], [f1, y0 + 1], [f1, y1]], width, material,
      { bevel: 0.1, hole: [[f0 + 0.55, y1 - 0.1], [f1 - 0.45, y1 - 0.1], [f1 - 0.45, y0 + 1.2], [f1 - 1.2, y0 + 0.45], [f0 + 1.3, y0 + 0.45], [f0 + 0.75, y0 + 1]] },
    );
  }

  build(): WeaponPart[] {
    return [...this.parts].map(([key, list]) => {
      const [slot, material] = key.split('|') as [Slot, MaterialKey];
      const geometry = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      return { slot, material, geometry: geometry.scale(CM, CM, CM) };
    });
  }
}

/** Arco grosso, para carregador curvo: centro à frente, desce girando. */
function arcProfile(cf: number, cy: number, r0: number, r1: number, a0: number, a1: number, steps = 20): P2[] {
  const at = (r: number, a: number): P2 => [cf - Math.cos(a) * r, cy - Math.sin(a) * r];
  const angles = Array.from({ length: steps + 1 }, (_, i) => a0 + ((a1 - a0) * i) / steps);
  return [...angles.map((a) => at(r1, a)), ...angles.reverse().map((a) => at(r0, a))];
}

// ─── Modelos ─────────────────────────────────────────────────────────────────

interface Grip {
  /** Centro do eixo do que é segurado, na altura do meio da palma, em centímetros [x, y, forward]. */
  at: [number, number, number];
  /**
   * 'grip' fecha em volta do punho com o indicador no gatilho; 'fore' apoia por baixo do guarda-mão com o polegar ao longo do cano;
   * 'support' é a mão de apoio da pistola, fechando por cima da mão do gatilho; 'fist' fecha num cabo deitado.
   */
  hold: 'grip' | 'fore' | 'support' | 'fist';
  radius: number;
  /** Inclinação do punho para trás, em radianos. */
  tilt?: number;
  /** Indicador no gatilho. Padrão: sim, no 'grip'. */
  trigger?: boolean;
  /** Direção do antebraço saindo do pulso, quando a pose padrão não serve. */
  arm?: [number, number, number];
}

interface Spec {
  draw: (k: Kit) => void;
  muzzle: [y: number, forward: number];
  eject?: [y: number, forward: number];
  right: Grip;
  left?: Grip;
  sticker?: { y: number; f: number; x: number; width: number; tilt?: number };
  /** Posição no colo da câmera, em metros: [x, y, z do ponto 0 da arma]. */
  view: [number, number, number];
  /** Giro no colo: [pitch, yaw, roll]. */
  turn?: [number, number, number];
  kick: number;
  flash: number;
  cadence: number;
  /** Disparos mostrados por duelo ganho. */
  burst: number;
  scope?: boolean;
  bolt?: boolean;
}

const gripShape = (f: number, y: number, h: number, lean = 2.6, w = 4.4): P2[] =>
  [[f, y], [f + w, y], [f + w - lean * 0.75, y - h * 0.55], [f + w - lean * 1.1, y - h], [f - lean * 1.15, y - h * 0.94], [f - lean * 0.35, y - h * 0.4]];

function drawAk(k: Kit, light = false): void {
  const furniture: MaterialKey = light ? 'polymer' : 'wood';
  // Caixa estampada com o rebaixo do carregador e a canaleta superior.
  k.side(soften([[0, 0], [26, 0], [26, 4.4], [0, 4.4]], 0.5), 3.2, 'steel', { bevel: 0.28 });
  k.block(0.4, 25.6, 3.9, 4.35, 3.5, 'parkerized', 0, 0.12);
  for (const x of [-1.62, 1.62]) k.side(soften([[14.2, 0.8], [20.4, 0.8], [20.4, 2], [14.2, 2]], 0.5), 0.12, 'parkerized', { x, bevel: 0.04 });
  // Tampa em arco com estrias transversais e a trava traseira.
  k.bar(0.9, 23.6, arch(1.5, 4.2, 4.9, 6.3), 'steel', 0.18);
  for (let f = 3; f < 21.5; f += 2.1) k.bar(f, f + 0.55, arch(1.54, 4.5, 4.95, 6.46), 'parkerized', 0.1);
  k.block(-0.5, 1.2, 4.2, 5.5, 1.5, 'steel', 0, 0.2);
  // Janela de ejeção com o ferrolho, alavanca de manejo e seletor de tiro comprido.
  k.block(12.6, 20.4, 3.6, 5, 0.4, 'brushed', 1.42, 0.08).pin(1.4, 3.4, 18.8, 4.5, 0.42, 'brushed').put(new THREE.SphereGeometry(0.62, 12, 8).translate(3.7, 4.5, -18.8), 'brushed');
  k.pin(1.5, 2.1, 4.6, 3, 0.62, 'steel', 16).side(soften([[4.2, 2.5], [13.6, 2.75], [14.6, 2.2], [14.6, 3.2], [13.4, 3.4], [4.2, 3.5]], 0.3), 0.3, 'steel', { x: 1.92, bevel: 0.08 });
  for (const [f, y] of [[1.6, 1.1], [9.4, 0.9], [11.4, 2.9], [22.6, 1.1], [24.4, 3], [24.4, 1.1]]) k.pin(-1.74, 1.74, f, y, 0.3, 'brushed', 12);
  // Punho anatômico, com base alargada.
  k.loft([[4.9, 0.6, 1.25, 2, 2.6], [4.4, -2.2, 1.3, 1.7, 2.4], [3.6, -5.6, 1.45, 1.75, 2.4], [2.5, -9.4, 1.5, 2.05, 2.6]], furniture);
  k.guard(6.8, 13.2, -3.5, 0.3, 'steel').side(soften([[9.4, 0.3], [10.3, 0.3], [10.5, -1.2], [11, -2.5], [10.4, -2.6], [9.8, -1.2]], 0.3), 0.7, 'steel', { bevel: 0.14 });
  // Retém do carregador.
  k.side(soften([[12.8, 0.2], [13.8, 0.2], [13.5, -2.2], [12.9, -2.2]], 0.3), 0.9, 'steel', { bevel: 0.12 });
  if (light) {
    k.tube(-22, 0.5, 3.6, 0.65, 'steel', { x: 0 }).tube(-21, 0, -0.6, 0.6, 'steel').block(-23.5, -21, -5.5, 4.6, 2.4, 'rubber', 0, 0.4);
  } else {
    // Coronha laminada: fina no punho, cheia na soleira, com chapa de aço no fim.
    k.loft([[0.9, 2.3, 1.45, 1.75, 3.4], [-3.4, 1.9, 1.42, 1.85, 2.8], [-9, 0.9, 1.5, 2.55, 2.6], [-16, -0.5, 1.68, 3.65, 2.7], [-24.6, -2.1, 1.8, 4.95, 3]], 'wood', { cap: 0.05 });
    k.loft([[-24.6, -2.1, 1.84, 5.05, 3], [-25.6, -2.3, 1.8, 5, 3]], 'steel', { cap: 0.2 });
    k.pin(-1.7, 1.7, -19, -2.6, 0.45, 'steel', 14);
  }
  // Guarda-mão inferior com barriga e superior com o tubo de gás e janelas.
  k.loft([[26, 1.7, 1.75, 1.75, 3], [29, 1.45, 2.1, 2, 2.7], [35, 1.45, 2.2, 2.05, 2.5], [41, 1.75, 1.95, 1.8, 2.6], [44, 1.95, 1.7, 1.55, 3]], furniture, { cap: 0.1 });
  k.loft([[28.4, 5.2, 1.35, 1.35, 2.8], [32, 5.3, 1.5, 1.45, 2.5], [39, 5.25, 1.45, 1.4, 2.5], [42.6, 5.1, 1.25, 1.2, 2.8]], furniture, { cap: 0.1 });
  for (const f of [31, 34, 37]) for (const x of [-1.46, 1.46]) k.side(soften([[f, 4.9], [f + 1.9, 4.9], [f + 1.9, 5.5], [f, 5.5]], 0.28), 0.16, 'rubber', { x, bevel: 0.03 });
  k.block(25.6, 28.4, 1, 6.6, 3, 'steel', 0, 0.35).block(43.6, 44.8, 0.2, 4, 3.3, 'steel', 0, 0.3);
  // Alça de mira com cursor.
  k.block(22.6, 28.2, 6, 6.8, 1.9, 'steel', 0, 0.2).side(soften([[21.4, 6.6], [27.8, 6.6], [27.8, 7.2], [22, 7.9], [21.4, 7.7]], 0.3), 1.2, 'steel', { bevel: 0.12 });
  k.block(21.4, 21.9, 7.4, 8.2, 0.35, 'steel', -0.42, 0.05).block(21.4, 21.9, 7.4, 8.2, 0.35, 'steel', 0.42, 0.05);
  // Cano torneado, bloco de gás inclinado e vareta.
  k.lathe([[26, 0], [26, 0.95], [43, 0.95], [44.5, 0.86], [58, 0.78], [66, 0.76], [66, 0]], 3, 'steel', 0, 24);
  k.tube(42, 45.4, 5.4, 0.85, 'steel').side(soften([[44.4, 2], [48.4, 2], [48.4, 3.8], [46.4, 6.5], [44.4, 6.5]], 0.5), 1.9, 'steel', { bevel: 0.35 });
  k.tube(44.8, 64, 1.5, 0.24, 'brushed', { seg: 10 }).tube(63.4, 65, 1.5, 0.36, 'steel', { seg: 12 });
  // Massa de mira: torre inclinada, poste e orelhas.
  k.side(soften([[59, 1.9], [64, 1.9], [63.2, 5.6], [62.6, 7.4], [60.6, 7.4], [60.2, 5]], 0.5), 1.5, 'steel', { bevel: 0.3 }).tube(59, 64, 3, 1.12, 'steel', { seg: 20 });
  for (const x of [-0.78, 0.78]) k.side(soften([[60.6, 7], [62.6, 7], [62.4, 9], [61.6, 9.5], [60.8, 9]], 0.4), 0.3, 'steel', { x, bevel: 0.08 });
  k.put(new THREE.CylinderGeometry(0.13, 0.17, 1.9, 10).translate(0, 8.1, -61.6), 'steel');
  // Compensador em bisel: o lábio de baixo avança e desvia o gás para cima.
  k.lathe([[65.6, 0], [65.6, 1], [66, 1.15], [70, 1.15]], 3, 'steel', 0, 24);
  const lip = new THREE.CylinderGeometry(1.15, 1.15, 2, 24, 1).rotateX(-Math.PI / 2);
  const bore = new THREE.CircleGeometry(0.72, 20).rotateY(Math.PI);
  const cutAt = (y: number) => 72 - (y / 1.15) * 1.25;
  for (const [g, lift] of [[lip, 0], [bore, 0.03]] as const) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, g === bore || p.getZ(i) < 0 ? -(cutAt(p.getY(i)) + lift) : -70);
    g.computeVertexNormals();
  }
  k.put(lip.translate(0, 3, 0), 'steel').put(bore.translate(0, 3, 0), 'rubber');
  k.slot = 'mag';
  // Carregador banana: chapa curva com três nervuras, reforço nas costas e tampa.
  const bend = light ? 0.52 : 0.7;
  const shell: MaterialKey = light ? 'polymer' : 'parkerized';
  k.side(arcProfile(47.6, 1.6, 26.8, 33.4, 0, bend), 2.4, shell, { bevel: 0.45 });
  for (const r of [28.5, 30.1, 31.7]) k.side(soften(arcProfile(47.6, 1.6, r - 0.34, r + 0.34, 0.17, bend - 0.06), 0.2), 2.72, shell, { bevel: 0.2 });
  k.side(arcProfile(47.6, 1.6, 33.1, 33.75, 0.12, bend), 1.3, 'steel', { bevel: 0.2 });
  k.side(arcProfile(47.6, 1.6, 26.5, 33.8, bend - 0.035, bend + 0.012, 4), 2.8, 'steel', { bevel: 0.2 });
  k.slot = 'body';
}

function drawM4(k: Kit, suppressed: boolean): void {
  // Receptor superior e inferior em alumínio anodizado, com o poço do carregador alargado na boca.
  k.side(soften([[0, 2.2], [20.2, 2.2], [20.2, 6.2], [2, 6.2], [0, 5.2]], 0.7), 3.2, 'parkerized', { bevel: 0.5 });
  k.side(soften([[0.6, 2.3], [20, 2.3], [19.4, -3.6], [11.4, -3.6], [10.6, -0.6], [3, -0.6], [0.6, 0.8]], 0.7), 2.8, 'steel', { bevel: 0.4 });
  k.side(soften([[10.9, -2.6], [19.6, -2.6], [19.5, -3.9], [11.1, -3.9]], 0.3), 3.1, 'steel', { bevel: 0.3 });
  k.loft([[4.2, 3.6, 0.5, 0.75, 2], [7.4, 4.2, 0.6, 0.7, 2]], 'parkerized', { x: 1.6, seg: 16 }).pin(1.5, 2.3, 7, 1.2, 0.5, 'steel', 14).side(soften([[6.6, 1], [9, 1.05], [9, 1.5], [6.6, 1.5]], 0.2), 0.3, 'steel', { x: -1.6, bevel: 0.08 });
  k.block(8.4, 14, 3.4, 5.2, 0.35, 'brushed', 1.62, 0.06).side([[4.4, 3.4], [7, 3.4], [6, 5]], 0.9, 'steel', { x: 1.9, bevel: 0.1 });
  k.block(-0.8, 1.6, 5.4, 6.2, 3.8, 'steel', 0, 0.1);
  for (const [f, y] of [[2.4, 1.3], [18.6, 1.3], [8.4, 0.6]]) k.pin(-1.6, 1.6, f, y, 0.42, 'steel', 10);
  k.block(12.4, 13.6, 0.9, 2, 0.4, 'steel', -1.6, 0.08);
  k.loft([[3.6, 0.2, 1.25, 2.1, 2.6], [2.9, -2.6, 1.32, 1.75, 2.4], [1.8, -6, 1.42, 1.85, 2.4], [0.6, -9.4, 1.4, 2.1, 2.7]], 'polymer');
  k.guard(5.2, 11.2, -3.8, -0.4, 'polymer').side([[7.6, -0.5], [8.3, -0.5], [8.8, -2.9], [8.2, -3]], 0.6, 'steel', { bevel: 0.08 });
  // Tubo e coronha retrátil.
  k.tube(-19, 0.4, 4, 1.45, 'parkerized', { seg: 24 });
  for (const f of [-3.4, -5.4]) k.lathe([[f, 1.45], [f + 0.1, 1.62], [f + 0.9, 1.62], [f + 1, 1.45]], 4, 'steel', 0, 24);
  // Coronha telescópica: corpo sobre o tubo, espinha oca, alavanca e soleira de borracha.
  k.loft([[-6.4, 3.9, 1.75, 1.75, 2.6], [-13, 3.9, 1.85, 1.9, 2.8], [-22, 3.9, 1.8, 1.95, 3]], 'polymer', { cap: 0.1 });
  k.side(soften([[-7.4, 2.8], [-22.2, 3.4], [-22.8, -5.8], [-19.6, -5.8], [-14.4, 0.2], [-9, 1.4]], 1), 2.6, 'polymer', { bevel: 0.55, hole: soften([[-16.6, 1.3], [-20.4, 1.5], [-20.8, -3.2], [-19.8, -3.2]], 0.6) });
  k.side(soften([[-8, 1.8], [-13, 0.8], [-12.6, 0], [-8, 0.9]], 0.4), 1.2, 'steel', { bevel: 0.2 });
  k.loft([[-22.6, -0.1, 1.55, 5.9, 3.4], [-23.6, -0.1, 1.5, 5.8, 3.4]], 'rubber', { cap: 0.2 });
  if (suppressed) {
    // A1-S: guarda-mão fino e redondo com fendas de refrigeração e o silenciador longo.
    k.lathe([[20, 0], [20, 2.2], [20.8, 2.45], [42.8, 2.45], [43.6, 2.2], [43.6, 0]], 4, 'parkerized', 0, 20);
    for (let a = 0; a < 8; a++) {
      for (let f = 23; f < 41; f += 3.4) {
        k.put(new THREE.BoxGeometry(0.5, 0.2, 2.2).translate(0, 2.42, 0).rotateZ((a / 8) * Math.PI * 2 + 0.39).translate(0, 4, -f), 'rubber');
      }
    }
    k.lathe([[20.6, 2.45], [20.6, 2.75], [21.6, 2.75], [21.6, 2.45]], 4, 'steel', 0, 20);
    k.tube(43.6, 51, 4, 0.85, 'steel');
    k.lathe([[49.5, 0], [49.5, 1.7], [50.5, 2.05], [76.5, 2.05], [77.4, 1.75], [77.4, 0.6], [75.5, 0.55]], 4, 'parkerized', 0, 28);
    for (const f of [51.2, 52.1, 53]) k.lathe([[f, 2.05], [f + 0.15, 2.17], [f + 0.55, 2.17], [f + 0.7, 2.05]], 4, 'steel', 0, 28);
    k.lathe([[75.6, 2.05], [75.8, 2.12], [76.4, 2.12], [76.5, 2.05]], 4, 'steel', 0, 28);
    // Trilho Picatinny no topo com alça curta de mira, e massa triangular sobre o bloco de gás.
    k.rail(0.6, 20, 6.2, 2.1, 'parkerized');
    k.side(soften([[1.2, 6.9], [12.6, 6.9], [11.6, 9], [9.4, 10], [2.2, 10.4], [1.2, 9.6]], 0.7), 1.6, 'parkerized', { bevel: 0.35, hole: soften([[3.6, 7.7], [10.6, 7.7], [9.8, 8.8], [8.6, 9.2], [3.6, 9.4]], 0.5) });
    k.pin(0.6, 1.5, 3, 9.6, 0.62, 'steel', 16).block(1.8, 3.6, 10.1, 11, 0.32, 'steel', -0.5, 0.08).block(1.8, 3.6, 10.1, 11, 0.32, 'steel', 0.5, 0.08);
    k.side(soften([[38.4, 6], [43.2, 6], [41.9, 9.4], [40.9, 9.4]], 0.4), 1.3, 'steel', { bevel: 0.25, hole: soften([[39.8, 6.5], [42, 6.5], [41.5, 8.2], [41.1, 8.2]], 0.2) });
    for (const x of [-0.6, 0.6]) k.block(40.7, 42, 9.1, 10.4, 0.28, 'steel', x, 0.06);
    k.put(new THREE.CylinderGeometry(0.12, 0.15, 1.2, 8).translate(0, 9.8, -41.4), 'steel');
  } else {
    // A4: topo plano com trilho contínuo e mira traseira dobrável.
    k.rail(0.6, 41, 6.2);
    k.block(1.2, 4.2, 6.9, 7.6, 2.2, 'steel', 0, 0.15).side([[1.6, 7.5], [3.8, 7.5], [3.4, 10.2], [2, 10.2]], 1.6, 'steel', { bevel: 0.2, hole: [[2.3, 8.6], [3.1, 8.6], [3, 9.5], [2.4, 9.5]] });
    // Guarda-mão quadrilho ventilado: trilhos nos quatro lados e janelas de ventilação.
    k.block(20, 41, 1.6, 6.2, 4.4, 'parkerized', 0, 0.5);
    for (let f = 22; f < 39.5; f += 3.2) for (const x of [-2.22, 2.22]) k.block(f, f + 2, 2.6, 3.7, 0.1, 'rubber', x, 0.02);
    k.rail(21, 40, 1.6, 2.1, 'parkerized', Math.PI).rail(21, 40, 3.9, 2.1, 'parkerized', Math.PI / 2, -2.2).rail(21, 40, 3.9, 2.1, 'parkerized', -Math.PI / 2, 2.2);
    k.tube(41, 60, 4, 0.85, 'steel').side([[43, 3], [47, 3], [46.2, 7.4], [45.4, 9.6], [44.4, 9.6], [43.8, 7.4]], 1.5, 'steel', { bevel: 0.2 });
    k.block(44.3, 45.5, 9.2, 10.4, 0.35, 'steel', -0.7, 0.05).block(44.3, 45.5, 9.2, 10.4, 0.35, 'steel', 0.7, 0.05).pin(-0.12, 0.12, 44.9, 10.1, 0.18, 'steel');
    // Quebra-chamas gaiola: anel com fendas.
    k.lathe([[59, 0], [59, 1.05], [59.6, 1.2], [64, 1.2], [64, 0.6], [62, 0.55]], 4, 'steel', 0, 16);
    for (let a = 0; a < 5; a++) k.put(new THREE.BoxGeometry(0.34, 0.25, 2.8).translate(0, 1.16, 0).rotateZ((a / 5) * Math.PI * 2 + 0.3).translate(0, 4, -62.1), 'rubber');
  }
  k.slot = 'mag';
  if (suppressed) {
    // Carregador reto e curto de 20.
    k.side(soften([[11.7, 0], [18, 0], [18.3, -12.2], [12.1, -12.6]], 0.4), 2.2, 'parkerized', { bevel: 0.4 });
    for (const f of [13.2, 14.8, 16.4]) k.side(soften([[f, -4.4], [f + 0.7, -4.4], [f + 0.85, -11.2], [f + 0.15, -11.2]], 0.25), 2.42, 'steel', { bevel: 0.12 });
    k.block(11.8, 18.6, -13.4, -12.2, 2.5, 'steel', 0, 0.2);
  } else {
    // STANAG de 30, levemente curvo, com nervuras.
    k.side([[11.7, 0], [18, 0], [18.2, -7], [19.4, -18.4], [13.3, -19.4], [12, -8]], 2.2, 'parkerized', { bevel: 0.3 });
    for (const f of [13.4, 15, 16.6]) k.side([[f, -4], [f + 0.5, -4], [f + 0.7, -9], [f + 1.7, -17.4], [f + 1.2, -17.4], [f + 0.2, -9]], 2.45, 'steel', { bevel: 0.08 });
    k.side([[13, -19.1], [19.6, -18.2], [19.8, -19.4], [13.1, -20.3]], 2.6, 'steel', { bevel: 0.2 });
  }
  k.slot = 'body';
}

function drawAwp(k: Kit, scout: boolean): void {
  const body: MaterialKey = scout ? 'polymer' : 'olive';
  if (scout) {
    k.side([[-27, 2.4], [-27.6, -8.4], [-24.4, -8.6], [-15, -2.4], [-6, -1.6], [-4.4, -9.4], [0, -9.2], [1.4, -1.6], [20, -1.4], [40, 0.4], [41, 2.6], [0, 3], [-8, 2.6]], 3, body, { bevel: 0.7, hole: [[-22, -1.4], [-23, -4.8], [-16.6, -0.9]] });
  } else {
    // Chassi esculpido com furo de polegar passante, e almofada de rosto regulável.
    k.side(soften([[-29, 4.4], [-30, -8.2], [-25.6, -8.6], [-16.4, -5], [-10.6, -4], [-8.4, -10.8], [-3.2, -10.8], [-0.4, -3.2], [18, -2.8], [31, -2.3], [46, -0.2], [46.6, 2.6], [4, 3.2], [-1, 2.2], [-9, 2.2], [-13, 4.6]], 2), 4.5, body, {
      bevel: 1.25, hole: soften([[-15.6, 0.8], [-17.6, -2.4], [-10.4, -2.3], [-5, -1.6], [-4.2, 0.2], [-8, 1]], 1.3),
    });
    // Barriga do guarda-mão, mais larga que o chassi, para a mão de apoio.
    k.loft([[17, -0.2, 2.2, 2.2, 3], [26, -0.3, 2.45, 2.3, 2.8], [38, 0.2, 2.3, 2, 2.8], [46.4, 1.1, 1.95, 1.4, 3]], body, { cap: 0.3 });
    k.loft([[-13.6, 5.3, 1.5, 0.9, 2.6], [-20, 5.6, 1.75, 1.15, 2.6], [-27, 5.4, 1.6, 1, 2.8]], 'rubber');
    for (const f of [-16, -24]) k.pin(-1.9, 1.9, f, 4.4, 0.4, 'steel', 12);
    for (const f of [22, 27, 32, 37]) for (const x of [-2.4, 2.4]) k.side(soften([[f, -0.7], [f + 3, -0.6], [f + 2.8, 0.5], [f + 0.2, 0.4]], 0.5), 0.2, 'rubber', { x, bevel: 0.05 });
    for (const f of [2, 12, 20]) k.pin(-2.32, 2.32, f, 0.6, 0.42, 'steel', 14);
  }
  k.loft([[-29.4, -1.8, scout ? 1.45 : 1.9, 6.5, 3.2], [-31, -1.8, scout ? 1.4 : 1.8, 6.4, 3.2]], 'rubber', { cap: 0.25 });
  // Caixa da culatra, cano pesado e freio de boca.
  k.tube(-2, 24, 4.4, 1.85, 'steel', { seg: 32 });
  k.block(-1, 23, 5.7, 6.5, 1.8, 'parkerized', 0, 0.2);
  k.block(8, 16, 4.4, 6, 1.2, 'brushed', 1.25, 0.1);
  k.lathe([[24, 0], [24, 1.5], [30, 1.35], [scout ? 74 : 86, 0.95], [scout ? 74 : 86, 0]], 4.4, 'steel', 0, 20);
  if (scout) k.lathe([[73, 0], [73, 1.05], [76, 1.05], [76, 0.5]], 4.4, 'steel');
  else {
    // Cano canelado e freio de boca torneado, com anéis e janelas laterais.
    for (let a = 0; a < 6; a++) k.put(new THREE.BoxGeometry(0.34, 0.1, 40).translate(0, 1.26, 0).rotateZ((a / 6) * Math.PI * 2 + 0.52).translate(0, 4.4, -52), 'rubber');
    k.lathe([[84, 0.95], [84.4, 1.5], [85, 1.75], [86.4, 1.75], [86.7, 1.5], [87.3, 1.5], [87.6, 1.75], [89.6, 1.75], [89.9, 1.5], [90.5, 1.5], [90.8, 1.75], [92.8, 1.75], [93.1, 1.5], [93.7, 1.5], [94, 1.75], [95.2, 1.75], [95.8, 1.4], [95.8, 0.6], [94, 0.55]], 4.4, 'parkerized', 0, 28);
    for (const f of [87.8, 91]) for (const x of [-1.72, 1.72]) k.side(soften([[f, 3.7], [f + 1.6, 3.7], [f + 1.6, 5.1], [f, 5.1]], 0.4), 0.14, 'rubber', { x, bevel: 0.03 });
  }
  k.guard(1, 8, -6, -2.4, 'steel').side([[4, -2.6], [4.8, -2.6], [5.4, -5], [4.8, -5.1]], 0.7, 'brushed', { bevel: 0.1 });
  // Luneta: ocular, tubo, torres, sino e lentes.
  const y = scout ? 9.2 : 9.8;
  k.lathe([[-6, 1.7], [-6, 2], [-5.5, 2.3], [-3.2, 2.3], [-3, 2.18], [-0.4, 2.18], [0, 2.3], [0.8, 2.2], [2.4, 1.55], [20, 1.55], [24.6, 2.7], [31.6, 2.85], [32.4, 2.75], [32.6, 2.5], [32.4, 2.3], [31, 2.25]], y, 'steel', 0, 36);
  // Estrias do anel de zoom e lentes escuras recuadas.
  for (let a = 0; a < 18; a++) k.put(new THREE.BoxGeometry(0.22, 0.16, 2.2).translate(0, 2.25, 0).rotateZ((a / 18) * Math.PI * 2).translate(0, y, 1.8), 'rubber');
  k.lathe([[31, 2.3], [31.5, 1.3], [31.7, 0]], y, 'scopeGlass', 0, 32).lathe([[-5.95, 0], [-5.8, 1], [-5.4, 1.85]], y, 'scopeGlass', 0, 28);
  for (const f of [4, 16]) k.block(f, f + 2.2, 5.6, y - 0.8, 2, 'steel', 0, 0.3).tube(f, f + 2.2, y, 1.95, 'steel', { seg: 28 }).pin(-2.3, 2.3, f + 1.1, y - 0.2, 0.35, 'brushed', 12);
  // Torres de ajuste com tampa estriada.
  const turret = (g: THREE.BufferGeometry) => g.translate(0, y, -10.5);
  for (const [turn, reach] of [[0, 1.3], [-Math.PI / 2, 1.3], [Math.PI / 2, 1]]) {
    k.put(turret(new THREE.CylinderGeometry(1.05, 1.25, 1.2, 20).translate(0, reach + 0.6, 0).rotateZ(turn)), 'steel');
    k.put(turret(new THREE.CylinderGeometry(1.15, 1.15, 0.9, 14).translate(0, reach + 1.6, 0).rotateZ(turn)), 'parkerized');
  }
  // Bipé recolhido.
  if (!scout) {
    k.block(43.4, 46.4, -1.6, 1, 3.4, 'steel');
    for (const x of [-1.9, 1.9]) k.tube(46, 68, 0.2, 0.55, 'steel', { x, end: 0.45, seg: 10 }).tube(66.5, 69, 0.2, 0.8, 'rubber', { x, seg: 10 });
  }
  k.slot = 'slide';
  k.pin(1.4, 5.6, 2.4, 3.8, 0.42, 'brushed').put(new THREE.SphereGeometry(1.05, 20, 14).translate(6, 3.4, -2.4), 'parkerized').tube(-3.4, 1, 4.4, 1.35, 'brushed');
  k.slot = 'mag';
  k.side([[10.4, -2], [19, -2], [19.4, -7], [10.8, -7.4]], scout ? 2.2 : 2.9, 'polymer', { bevel: 0.35 });
  k.slot = 'body';
}

function drawDeagle(k: Kit): void {
  k.side([[-1, 0], [20, 0], [21.4, 1], [21.4, 2.4], [-1.4, 2.4]], 3, 'parkerized', { bevel: 0.3 });
  k.side([[-2.2, 1.6], [4.4, 1], [3.6, -4], [1.6, -10.4], [-4.4, -10], [-2, -3.6]], 3.3, 'rubber', { bevel: 0.75 });
  for (let i = 0; i < 6; i++) k.block(-2.4 - i * 0.28, 2.6 - i * 0.28, -3.4 - i, -3.05 - i, 3.42, 'polymer', 0, 0.05);
  k.guard(3.6, 10.6, -3.7, 0.3, 'parkerized', 1.4).side([[6, 0], [6.8, 0], [7.5, -2.6], [6.8, -2.7]], 0.8, 'steel', { bevel: 0.1 });
  // Cano fixo de seção triangular: a assinatura da Deagle.
  k.bar(9.4, 22, [[-1.6, 2.2], [1.6, 2.2], [1.6, 3.6], [0.75, 6.1], [-0.75, 6.1], [-1.6, 3.6]], 'brushed', 0.2);
  k.tube(21.5, 22.3, 4, 0.95, 'steel').tube(21.6, 22.34, 4, 0.62, 'rubber');
  // Trilho sobre o cano.
  k.block(10.6, 20.4, 6, 6.3, 1.5, 'parkerized', 0, 0.05);
  for (let f = 11; f < 20; f += 1.1) k.block(f, f + 0.55, 6.25, 6.6, 1.9, 'parkerized', 0, 0.04);
  k.block(20, 21, 6.1, 7.1, 0.45, 'steel', 0, 0.06);
  k.slot = 'slide';
  k.bar(-2.6, 9.6, [[-1.72, 2.3], [1.72, 2.3], [1.72, 4.3], [1, 6], [-1, 6], [-1.72, 4.3]], 'brushed', 0.2);
  for (let f = -2; f < 1.8; f += 0.75) k.block(f, f + 0.32, 2.7, 4.5, 3.56, 'steel', 0, 0.03);
  k.block(-2.4, -1.4, 6, 6.9, 1.8, 'steel', 0, 0.08).side([[-3.6, 3.4], [-2.2, 3.2], [-2.2, 4.8], [-3.4, 5.2]], 0.9, 'steel', { bevel: 0.12 });
  k.slot = 'mag';
  k.block(-4.6, 1.8, -11, -10, 2.9, 'steel');
  k.slot = 'body';
}

function drawPistol(k: Kit, kind: 'usp' | 'glock'): void {
  const usp = kind === 'usp';
  const length = usp ? 16.8 : 16;
  k.side(soften([[-1.4, 0.3], [length - 0.8, 0], [length - 0.4, 2.2], [-1.4, 2.4]], 0.6), 2.6, 'polymer', { bevel: 0.45 });
  if (usp) k.loft([[0.9, 1, 1.3, 2.4, 2.8], [0.4, -2.2, 1.4, 2.1, 2.5], [-0.5, -5.8, 1.48, 2.2, 2.5], [-1.4, -9.4, 1.5, 2.5, 2.8]], 'polymer');
  else k.loft([[0.9, 1, 1.3, 2.5, 2.8], [0.5, -2, 1.38, 2.15, 2.5], [-0.1, -4.4, 1.46, 2.35, 2.5], [-0.7, -6.6, 1.46, 2.2, 2.5], [-1.3, -9.2, 1.5, 2.6, 2.8]], 'polymer');
  // Painel texturizado do punho e rabo de castor sobre a mão.
  for (const x of [-1.4, 1.4]) k.side(soften([[1.6, -2], [-1.2, -2], [-2.6, -8.4], [0.6, -8.4]], 0.7), 0.26, 'rubber', { x, bevel: 0.1 });
  k.side(soften([[-3.4, 1.7], [-1, 2.3], [-0.6, 0.2], [-2, 0.4]], 0.4), 1.8, 'polymer', { bevel: 0.4 });
  k.block(8, 10, 1.4, 1.9, 0.25, 'steel', -1.32, 0.08).block(1.4, 5, 1.7, 2.2, 0.25, 'steel', -1.32, 0.08);
  k.guard(3.2, 9.6, -3.4, 0.4, 'polymer', 1.3).side([[5.6, 0.2], [6.2, 0.2], [6.8, -2.3], [6.2, -2.4]], 0.7, usp ? 'steel' : 'polymer', { bevel: 0.1 });
  k.rail(10.4, length - 1.2, 0.05, 1.7, 'polymer', Math.PI);
  if (usp) {
    k.tube(length - 0.4, length + 2.4, 4, 0.75, 'steel');
    k.lathe([[length + 1.4, 0], [length + 1.4, 1.5], [length + 2, 1.7], [length + 18, 1.7], [length + 18.8, 1.45], [length + 18.8, 0.6], [length + 17, 0.55]], 4, 'polymer', 0, 24);
    for (const f of [length + 3, length + 4, length + 5]) k.lathe([[f, 1.7], [f + 0.1, 1.8], [f + 0.5, 1.8], [f + 0.6, 1.7]], 4, 'rubber', 0, 24);
  } else k.tube(length - 0.3, length + 0.5, 4, 0.72, 'brushed').tube(length - 0.2, length + 0.54, 4, 0.48, 'rubber');
  k.slot = 'slide';
  const c = usp ? 0.55 : 0.95;
  k.bar(-2, length, [[-1.45, 2.4], [1.45, 2.4], [1.45, 5.6 - c], [1.45 - c * 0.8, 5.6], [-1.45 + c * 0.8, 5.6], [-1.45, 5.6 - c]], 'steel', 0.34);
  for (let f = -1.4; f < 2.4; f += 0.72) k.block(f, f + 0.3, 2.8, 5, 3, 'rubber', 0, 0.03);
  // Janela de ejeção prateada.
  k.block(5.6, 9, 4.4, 5.7, 1.1, usp ? 'chrome' : 'brushed', 0.75, 0.08);
  // Alça em U com dois pontos brancos e massa com ponto.
  k.block(-1.6, -0.8, 5.5, 6.0, 1.7, 'steel', 0, 0.06).block(-1.6, -0.8, 5.9, 6.6, 0.5, 'steel', -0.6, 0.05).block(-1.6, -0.8, 5.9, 6.6, 0.5, 'steel', 0.6, 0.05);
  k.block(-0.85, -0.75, 6.05, 6.4, 0.3, 'dot', -0.6, 0.02).block(-0.85, -0.75, 6.05, 6.4, 0.3, 'dot', 0.6, 0.02);
  k.block(length - 1.5, length - 1, 5.5, 6.4, 0.45, 'steel', 0, 0.04).block(length - 1.02, length - 0.95, 5.95, 6.3, 0.3, 'dot', 0, 0.02);
  if (usp) k.side([[-3, 3.2], [-1.8, 3], [-1.8, 4.6], [-2.8, 5]], 0.7, 'steel', { bevel: 0.1 });
  k.slot = 'mag';
  k.block(-4.3, 1.6, -10.4, -9.4, 2.7, 'polymer');
  k.slot = 'body';
}

/** Karambit autoral: lâmina em garra, cabo com três dedos e argola. */
function drawKnife(k: Kit): void {
  k.side([[-9, 1.4], [-5, 2], [0, 1.6], [4.4, 1.9], [4.6, -1.7], [2.6, -1.2], [0.8, -2], [-1.4, -1.1], [-3.4, -1.8], [-5.8, -0.8], [-8.6, -1.4]], 1.9, 'polymer', { bevel: 0.5 });
  for (const f of [-6.4, -2, 2.6]) k.pin(-1.02, 1.02, f, 0.5, 0.42, 'brass', 10);
  k.put(new THREE.TorusGeometry(1.75, 0.46, 10, 24).rotateY(Math.PI / 2).translate(0, 0.1, 10.8), 'brushed');
  k.side([[4.2, 2.1], [8.4, 2.6], [12.4, 1.8], [15.6, -0.8], [17.4, -4.6], [17.6, -7.4], [15.4, -4.6], [12.6, -2.1], [9, -1.3], [5.4, -1.9], [4.2, -1.7]], 0.5, 'blade', { bevel: 0.22 });
  k.side([[5, 1.2], [8.4, 1.6], [11.6, 1], [13.8, -0.8], [11, 0.2], [8, 0.5], [5, 0.3]], 0.62, 'steel', { bevel: 0.05 });
}

function drawGrenade(k: Kit, id: GrenadeModelId): void {
  if (id === 'GRENADE_MOLOTOV') {
    k.spin([[-9, 0], [-9, 3], [-8.4, 3.4], [2, 3.4], [4.4, 2.4], [6, 1.3], [9.6, 1.2], [10, 1.4], [10.6, 1.4], [10.6, 0]], 'bottle');
    k.spin([[-8.4, 0], [-8.4, 2.9], [0.4, 2.9], [0.4, 0]], 'brass').spin([[-5.6, 3.44], [-5.4, 3.5], [-1, 3.5], [-0.8, 3.44]], 'mark');
    k.spin([[9.4, 0], [9.4, 1.55], [11, 1.75], [12.6, 1.25], [14.6, 0.9], [15.4, 0]], 'cloth', 9);
    k.side([[-0.6, 10.4], [-2, 9.6], [-3.4, 5.6], [-2.4, 5.4], [-1, 8.6], [0.4, 9.6]], 1.7, 'cloth', { bevel: 0.25 });
    return;
  }
  if (id === 'GRENADE_HE') {
    k.spin([[-5, 0], [-4.7, 1.8], [-3.2, 3], [-0.6, 3.6], [2, 3.2], [3.6, 2], [4.2, 1.2], [4.2, 0]], 'heBody').spin([[-0.9, 3.58], [-0.8, 3.7], [0.2, 3.7], [0.3, 3.55]], 'mark');
  } else {
    const flash = id === 'GRENADE_FLASH';
    const r = flash ? 2.5 : 3.1;
    const can: MaterialKey = flash ? 'flashCan' : 'smokeCan';
    k.spin([[-6.6, 0], [-6.6, r * 0.9], [-6, r], [4.6, r], [5.2, r * 0.85], [5.2, 0]], can, flash ? 12 : 26);
    k.spin([[-6.8, 0], [-6.8, r * 1.04], [-5.6, r * 1.06], [-5.4, r]], 'steel', flash ? 12 : 26).spin([[1.4, r + 0.01], [1.5, r + 0.08], [2.9, r + 0.08], [3, r + 0.01]], flash ? 'mark' : 'mark', 26);
    if (flash) {
      for (let a = 0; a < 6; a++) for (const y of [-3.6, -0.8]) k.put(new THREE.CylinderGeometry(0.75, 0.75, 0.2, 12).rotateX(Math.PI / 2).translate(0, y, r - 0.05).rotateY((a / 6) * Math.PI * 2), 'rubber');
    }
  }
  const top = id === 'GRENADE_HE' ? 4 : 5;
  k.spin([[top, 0], [top, 1.15], [top + 2.2, 1.05], [top + 2.6, 0.6], [top + 2.6, 0]], 'steel', 14);
  k.side([[-1, top + 2.6], [1.6, top + 2.7], [3.2, top + 1], [3.7, -2.4], [3.2, -2.4], [2.6, top + 0.4], [1.2, top + 1.8], [-1, top + 1.8]], 1.1, 'brushed', { bevel: 0.1 });
  k.put(new THREE.TorusGeometry(1.15, 0.15, 8, 20).rotateY(0.5).translate(-1.9, top + 1.4, 0.2), 'brushed');
}

function drawMp9(k: Kit): void {
  k.side([[-6, 0.4], [18, 0.2], [18.6, 3], [16, 5.6], [-5.4, 5.6], [-6.6, 4]], 3.6, 'polymer', { bevel: 0.6 });
  k.rail(-3, 15, 5.6).block(3, 8, 3, 4.6, 0.4, 'brushed', 1.75, 0.06);
  k.side(gripShape(1, 0.6, 9, 1.4, 4.6), 3, 'polymer', { bevel: 0.7 }).guard(5.6, 11.6, -3.4, 0.5, 'polymer', 1.4);
  k.side([[13.6, 0.4], [16.6, 0.4], [15.8, -6], [13.8, -6]], 2.6, 'polymer', { bevel: 0.6 });
  k.tube(18, 22.6, 3.4, 0.8, 'steel').lathe([[21.6, 0], [21.6, 1.15], [25, 1.15], [25, 0.5]], 3.4, 'steel');
  k.side([[-6, 4.6], [-20, 4.2], [-20.6, -3.4], [-19.4, -3.4], [-18.6, 3], [-6, 3.2]], 1.5, 'steel', { bevel: 0.2 });
  k.slot = 'mag';
  k.side([[1.8, -7], [4.6, -7], [3.6, -19], [0.8, -18.6]], 2, 'polymer', { bevel: 0.3 });
  k.slot = 'body';
}

function drawFamas(k: Kit): void {
  k.side([[-30, 5.4], [-31, -4.6], [-28, -5.2], [-13, -3.2], [-5, -1.4], [20, -0.8], [23, 1.4], [23, 3.4], [2, 4.6], [-6, 6.2]], 4.2, 'polymer', { bevel: 0.9 });
  // Alça longa sobre o corpo: a silhueta que identifica a arma.
  k.side([[-8, 5.8], [21, 3.8], [20, 8.4], [17, 11.6], [-4, 12.2], [-7.4, 10.4]], 2.3, 'polymer', { bevel: 0.5, hole: [[-3.4, 7], [16.6, 6], [16, 8.2], [14.8, 9.4], [-2, 10]] });
  k.side(gripShape(-0.6, -0.8, 9, 2.2), 2.9, 'polymer', { bevel: 0.7 }).guard(3, 9.4, -4.6, -0.9, 'polymer', 1.4);
  k.tube(22, 40, 2.6, 0.85, 'steel').lathe([[38, 0], [38, 1.15], [44, 1.15], [44, 0.5]], 2.6, 'steel').tube(23, 27, 2.6, 1.3, 'steel');
  k.side([[23, 3.4], [25, 3.4], [24.6, 8.6], [23.6, 8.6]], 1, 'steel', { bevel: 0.1 }).block(-22, -16, 2, 4, 0.4, 'brushed', 2, 0.06);
  k.block(-31.8, -30.4, -4.8, 5.4, 3.6, 'rubber', 0, 0.5);
  k.slot = 'mag';
  k.side([[-20, -3], [-14, -2.4], [-13.4, -16.4], [-19, -17.2]], 2.3, 'brushed', { bevel: 0.3 });
  k.slot = 'body';
}

/**
 * `view` e `turn` são por arma: põem a boca do cano perto de (60%, 63%) da tela, como no CS2 (`viewmodelFrame.test.ts`),, em 16:9 com 68°.
 * A mira fica livre e a coronha sai pelo canto inferior direito. Pistola e submetralhadora ficam mais longe da lente: arma curta
 * perto do olho cresce e invade o centro.
 */
const RIFLE: Pick<Spec, 'cadence' | 'burst'> = { cadence: 0.1, burst: 4 };
/** Pistola com os braços estendidos: os antebraços descem para os cantos e não tampam a arma. */
const PISTOL: Pick<Spec, 'right' | 'left' | 'cadence' | 'burst' | 'turn'> = {
  right: { at: [0, -3.5, 0], hold: 'grip', radius: 2, tilt: 0.28, arm: [0.42, -0.5, 0.76] },
  left: { at: [-0.4, -4.9, 0.6], hold: 'support', radius: 3, tilt: 0.28, arm: [-0.62, -0.5, 0.6] },
  cadence: 0.17, burst: 2, turn: [-0.04, -0.02, 0],
};

const SPECS: Record<WeaponModelId, Spec> = {
  'AK-47': {
    draw: (k) => drawAk(k), muzzle: [3, 72], eject: [4.4, 16],
    right: { at: [0, -5.2, 3.6], hold: 'grip', radius: 2.1, tilt: 0.3 }, left: { at: [0, 1.6, 35], hold: 'fore', radius: 2.7 },
    sticker: { y: 2.2, f: 8.6, x: -1.72, width: 6.4 }, view: [0.253, -0.204, -0.34], turn: [-0.016, 0.007, 0], kick: 1, flash: 1, ...RIFLE,
  },
  'M4A1-S': {
    draw: (k) => drawM4(k, true), muzzle: [4, 75], eject: [4.4, 11],
    right: { at: [0, -5, 1.4], hold: 'grip', radius: 2, tilt: 0.3 }, left: { at: [0, 4, 33], hold: 'fore', radius: 2.9 },
    sticker: { y: 3.9, f: 10.5, x: -1.68, width: 3.6 }, view: [0.231, -0.199, -0.34], turn: [-0.043, -0.033, 0], kick: 0.75, flash: 0.35, ...RIFLE,
  },
  M4A4: {
    draw: (k) => drawM4(k, false), muzzle: [4, 65], eject: [4.4, 11],
    right: { at: [0, -5, 1.4], hold: 'grip', radius: 2, tilt: 0.3 }, left: { at: [0, 4, 32], hold: 'fore', radius: 3.1 },
    sticker: { y: 3.9, f: 10.5, x: -1.68, width: 3.6 }, view: [0.231, -0.199, -0.34], turn: [-0.043, -0.033, 0], kick: 0.85, flash: 0.95, ...RIFLE, cadence: 0.09,
  },
  AWP: {
    draw: (k) => drawAwp(k, false), muzzle: [4.4, 96], eject: [5, 12],
    right: { at: [0, -5.6, -5], hold: 'grip', radius: 2.4, tilt: 0.22 }, left: { at: [0, -0.4, 34], hold: 'fore', radius: 3 },
    sticker: { y: 0.6, f: 15, x: -2.24, width: 5 }, view: [0.233, -0.201, -0.34], turn: [-0.079, -0.085, 0], kick: 2.6, flash: 1.5, cadence: 1.4, burst: 1, scope: true, bolt: true,
  },
  'SSG 08': {
    draw: (k) => drawAwp(k, true), muzzle: [4.4, 77], eject: [5, 12],
    right: { at: [0, -5.6, -2.4], hold: 'grip', radius: 2.1, tilt: 0.1 }, left: { at: [0, 0.4, 32], hold: 'fore', radius: 2.4 },
    view: [0.233, -0.201, -0.34], turn: [-0.079, -0.085, 0], kick: 1.8, flash: 1.1, cadence: 1.2, burst: 1, scope: true, bolt: true,
  },
  Galil: {
    draw: (k) => drawAk(k, true), muzzle: [3, 72], eject: [4.4, 16],
    right: { at: [0, -5.2, 3.6], hold: 'grip', radius: 2.1, tilt: 0.3 }, left: { at: [0, 1.6, 35], hold: 'fore', radius: 2.7 },
    view: [0.253, -0.204, -0.34], turn: [-0.016, 0.007, 0], kick: 0.85, flash: 0.95, ...RIFLE,
  },
  FAMAS: {
    draw: drawFamas, muzzle: [2.6, 45], eject: [3, -19],
    right: { at: [0, -5.4, 0], hold: 'grip', radius: 2.1, tilt: 0.25 }, left: { at: [0, 1.2, 16], hold: 'fore', radius: 2.9 },
    view: [0.17, -0.18, -0.36], turn: [0.06, 0.12, 0], kick: 0.8, flash: 0.95, ...RIFLE,
  },
  MP9: {
    draw: drawMp9, muzzle: [3.4, 26], eject: [4, 6],
    right: { at: [0, -4.4, 2.6], hold: 'grip', radius: 2.1, tilt: 0.15 }, left: { at: [0, -2.6, 15], hold: 'grip', radius: 2, tilt: 0.05 },
    view: [0.15, -0.156, -0.42], turn: [0.04, 0.09, 0], kick: 0.5, flash: 0.8, cadence: 0.07, burst: 5,
  },
  'Desert Eagle': {
    draw: drawDeagle, muzzle: [4, 23], eject: [5, 5], ...PISTOL,
    sticker: { y: 1.2, f: 10.2, x: -1.54, width: 4 }, view: [0.152, -0.142, -0.43], kick: 2, flash: 1.25, cadence: 0.24,
  },
  'USP-S': { draw: (k) => drawPistol(k, 'usp'), muzzle: [4, 36], eject: [5, 6], ...PISTOL, view: [0.152, -0.142, -0.43], kick: 0.7, flash: 0.25 },
  'Glock-18': { draw: (k) => drawPistol(k, 'glock'), muzzle: [4, 17], eject: [5, 6], ...PISTOL, view: [0.152, -0.142, -0.43], kick: 0.6, flash: 0.8, cadence: 0.12, burst: 3 },
  KNIFE: {
    draw: drawKnife, muzzle: [0, 16], right: { at: [0, 0.2, -2], hold: 'fist', radius: 1.5 },
    view: [0.13, -0.12, -0.36], turn: [0.5, 0.75, 0.25], kick: 0, flash: 0, cadence: 0.5, burst: 1,
  },
  GRENADE_SMOKE: { draw: (k) => drawGrenade(k, 'GRENADE_SMOKE'), muzzle: [0, 0], right: { at: [0, -1.6, 0], hold: 'grip', radius: 3.1, trigger: false }, view: [0.12, -0.13, -0.36], kick: 0, flash: 0, cadence: 1, burst: 1 },
  GRENADE_FLASH: { draw: (k) => drawGrenade(k, 'GRENADE_FLASH'), muzzle: [0, 0], right: { at: [0, -1.6, 0], hold: 'grip', radius: 2.6, trigger: false }, view: [0.12, -0.13, -0.36], kick: 0, flash: 0, cadence: 1, burst: 1 },
  GRENADE_MOLOTOV: { draw: (k) => drawGrenade(k, 'GRENADE_MOLOTOV'), muzzle: [0, 0], right: { at: [0, -3.4, 0], hold: 'grip', radius: 3.4, trigger: false }, view: [0.12, -0.14, -0.38], kick: 0, flash: 0, cadence: 1, burst: 1 },
  GRENADE_HE: { draw: (k) => drawGrenade(k, 'GRENADE_HE'), muzzle: [0, 0], right: { at: [0, -1.4, 0], hold: 'grip', radius: 3.4, trigger: false }, view: [0.12, -0.13, -0.36], kick: 0, flash: 0, cadence: 1, burst: 1 },
};

export const WEAPON_MODEL_IDS = Object.keys(SPECS) as WeaponModelId[];
export const STICKER_WEAPONS = WEAPON_MODEL_IDS.filter((id) => SPECS[id].sticker);

export interface WeaponFeel {
  cadence: number;
  burst: number;
  scope: boolean;
  bolt: boolean;
  kick: number;
  flash: number;
}

export function weaponFeel(id: WeaponModelId): WeaponFeel {
  const { cadence, burst, scope = false, bolt = false, kick, flash } = SPECS[id];
  return { cadence, burst, scope, bolt, kick, flash };
}

// ─── Mãos ────────────────────────────────────────────────────────────────────

/**
 * Tubo contínuo e afunilado por uma curva suave, com pontas arredondadas. É o que forma dedos, polegar, punho e manga:
 * um único volume da raiz à ponta, sem esferas soltas nas juntas.
 */
function sweep(points: THREE.Vector3[], radii: number[], { seg = 12, flat = 1, up = new THREE.Vector3(0, 1, 0), steps = 0, caps = true, folds = 0 }: {
  seg?: number; /** Achatamento da seção, fixo ou por trecho. */ flat?: number | number[]; up?: THREE.Vector3; steps?: number; caps?: boolean; /** Altura das dobras do tecido. */ folds?: number;
} = {}): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const n = steps || Math.max(8, points.length * 7);
  const along = (list: number[], t: number) => {
    const x = t * (list.length - 1);
    const i = Math.min(list.length - 2, Math.floor(x));
    // Transição suave entre os trechos: sem quina de cone no antebraço.
    return list.length === 1 ? list[0] : THREE.MathUtils.lerp(list[i], list[i + 1], THREE.MathUtils.smoothstep(x - i, 0, 1) * 0.5 + (x - i) * 0.5);
  };
  const radiusAt = (t: number) => along(radii, t);
  const flatAt = (t: number) => (typeof flat === 'number' ? flat : along(flat, t));
  // Anéis: [centro, tangente, raio, quanto do anel já virou tampa].
  const rings: { c: THREE.Vector3; t: THREE.Vector3; r: number; cap: number; u: number }[] = [];
  const capSteps = caps ? 4 : 0;
  const start = curve.getPointAt(0);
  const startT = curve.getTangentAt(0);
  const end = curve.getPointAt(1);
  const endT = curve.getTangentAt(1);
  for (let k = capSteps; k >= 1; k--) {
    const phi = (k / capSteps) * (Math.PI / 2);
    const r0 = radiusAt(0);
    rings.push({ c: start.clone().addScaledVector(startT, -Math.sin(phi) * r0 * 0.85), t: startT, r: Math.cos(phi) * r0, cap: -Math.sin(phi), u: 0 });
  }
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    rings.push({ c: curve.getPointAt(u), t: curve.getTangentAt(u), r: radiusAt(u), cap: 0, u });
  }
  for (let k = 1; k <= capSteps; k++) {
    const phi = (k / capSteps) * (Math.PI / 2);
    const r1 = radiusAt(1);
    rings.push({ c: end.clone().addScaledVector(endT, Math.sin(phi) * r1 * 0.85), t: endT, r: Math.max(1e-3, Math.cos(phi) * r1), cap: Math.sin(phi), u: 1 });
  }
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const side = new THREE.Vector3();
  const lift = new THREE.Vector3();
  const radial = new THREE.Vector3();
  let travelled = 0;
  rings.forEach((ring, j) => {
    if (j > 0) travelled += ring.c.distanceTo(rings[j - 1].c);
    // Moldura estável: "lift" segue o `up` pedido, para a seção achatada ficar sempre do mesmo lado.
    lift.copy(Math.abs(up.dot(ring.t)) > 0.97 ? new THREE.Vector3(1, 0, 0) : up).addScaledVector(ring.t, -up.dot(ring.t)).normalize();
    side.crossVectors(ring.t, lift).normalize();
    lift.crossVectors(side, ring.t).normalize();
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      radial.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(lift, Math.sin(a) * flatAt(ring.u));
      // Dobras: anéis tortos, mais fundos perto do punho e do cotovelo, que somem no meio do antebraço.
      const crease = Math.sin(travelled * 1.15 + Math.sin(a + travelled * 0.2) * 1.5) * 0.6 + Math.sin(travelled * 2.3 - Math.cos(a * 2) * 1.2) * 0.4;
      const r = ring.r + (folds ? folds * crease * (0.35 + 0.65 * Math.abs(ring.u * 2 - 1)) * (1 - Math.abs(ring.cap)) : 0);
      position.push(ring.c.x + radial.x * r, ring.c.y + radial.y * r, ring.c.z + radial.z * r);
      const nrm = radial.clone().normalize().multiplyScalar(Math.sqrt(1 - ring.cap * ring.cap)).addScaledVector(ring.t, ring.cap).normalize();
      normal.push(nrm.x, nrm.y, nrm.z);
      uv.push((s / seg) * Math.PI * 2 * ring.r, travelled);
    }
  });
  const index: number[] = [];
  for (let j = 0; j < rings.length - 1; j++) {
    for (let s = 0; s < seg; s++) {
      const a = j * (seg + 1) + s;
      const b = a + seg + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return folds ? smooth(geometry, 1.2) : geometry;
}

/** Bloco de cantos arredondados, orientado por uma base [largura, comprimento, espessura] e afinando na ponta de trás. */
function slab(center: THREE.Vector3, basis: [THREE.Vector3, THREE.Vector3, THREE.Vector3], size: [number, number, number], round: number, taper = 1): THREE.BufferGeometry {
  const geometry = new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(round, Math.min(...size) / 2.05));
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // y negativo é o lado do punho: estreita a mão até a largura do pulso.
    const k = THREE.MathUtils.lerp(taper, 1, THREE.MathUtils.clamp(p.getY(i) / size[1] + 0.5, 0, 1));
    p.setX(i, p.getX(i) * k);
  }
  // Base ortonormal com a mesma mão do pedido, para o giro não espelhar a malha.
  const y = basis[1].clone().normalize();
  const x = basis[0].clone().addScaledVector(y, -basis[0].dot(y)).normalize();
  let z = new THREE.Vector3().crossVectors(x, y);
  if (z.dot(basis[2]) < 0) {
    x.negate();
    z = new THREE.Vector3().crossVectors(x, y);
  }
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(center);
  return geometry.applyMatrix4(m);
}

/** Como a mão pega a peça. Medidas em centímetros, no espaço da arma (cano para -Z). */
interface HandPose {
  /** Centro do eixo do que é segurado, na altura do meio da palma. */
  center: THREE.Vector3;
  /** Eixo do punho ou guarda-mão, apontando do mindinho para o indicador. */
  axis: THREE.Vector3;
  /** Do eixo para o meio da palma. */
  palm: THREE.Vector3;
  /** Lado para onde os dedos fecham: +1 ou -1. */
  spin: number;
  /** Raio do que é segurado. */
  radius: number;
  /** Direção do antebraço, saindo do pulso. */
  arm: THREE.Vector3;
  /** Indicador estendido até o gatilho. */
  trigger: boolean;
  thumb: 'wrap' | 'along' | 'forward';
}

function handPose(grip: Grip, mirror: boolean): HandPose {
  const pose = basePose(grip, mirror);
  if (grip.arm) pose.arm = new THREE.Vector3(...grip.arm).normalize();
  return pose;
}

function basePose(grip: Grip, mirror: boolean): HandPose {
  const [x, y, f] = grip.at;
  const center = new THREE.Vector3(x, y, -f);
  const perp = (v: THREE.Vector3, axis: THREE.Vector3) => v.addScaledVector(axis, -v.dot(axis)).normalize();
  const tilt = grip.tilt ?? 0;
  const gripUp = new THREE.Vector3(0, Math.cos(tilt), -Math.sin(tilt));
  switch (grip.hold) {
    case 'fore': {
      const axis = new THREE.Vector3(0, 0, -1);
      return { center, axis, palm: perp(new THREE.Vector3(-0.45, -1, 0), axis), spin: -1, radius: grip.radius, arm: new THREE.Vector3(-0.55, -0.5, 0.68).normalize(), trigger: false, thumb: 'along' };
    }
    case 'fist': {
      const axis = new THREE.Vector3(0, 0, -1);
      return { center, axis, palm: new THREE.Vector3(1, 0, 0), spin: 1, radius: grip.radius, arm: new THREE.Vector3(0.25, -0.6, 0.76).normalize(), trigger: false, thumb: 'along' };
    }
    case 'support':
      return { center, axis: gripUp, palm: perp(new THREE.Vector3(-1, 0, 0.35), gripUp), spin: -1, radius: grip.radius, arm: new THREE.Vector3(-0.5, -0.55, 0.67).normalize(), trigger: false, thumb: 'forward' };
    default:
      return {
        center, axis: gripUp, palm: perp(new THREE.Vector3(mirror ? -1 : 1, 0, 0.3), gripUp), spin: mirror ? -1 : 1, radius: grip.radius,
        arm: new THREE.Vector3(mirror ? -0.4 : 0.3, -0.5, 0.82).normalize(), trigger: grip.trigger ?? true, thumb: 'wrap',
      };
  }
}

/** Mão enluvada de CS2: dedos contínuos em volta da peça, placa nos nós, punho com velcro e manga tática até sair do quadro. */
function handGeometry(pose: HandPose, side: Side): WeaponPart[] {
  const k = new Kit();
  const glove: MaterialKey = side === 'TR' ? 'gloveTR' : 'gloveCT';
  const pad: MaterialKey = side === 'TR' ? 'padTR' : 'padCT';
  const palmSkin: MaterialKey = side === 'TR' ? 'palmTR' : 'palmCT';
  const sleeve: MaterialKey = side === 'TR' ? 'sleeveTR' : 'sleeveCT';
  const cuff: MaterialKey = side === 'TR' ? 'cuffTR' : 'cuffCT';
  const trim: MaterialKey = side === 'TR' ? 'trimTR' : 'trimCT';
  const { center, axis, palm, spin, radius, arm } = pose;
  const front = new THREE.Vector3().crossVectors(axis, palm).multiplyScalar(spin);
  const finger = 0.8;
  const ring = radius + finger;
  /** Ponto ao redor do eixo: ângulo a partir da palma, distância do eixo e altura ao longo dele. */
  const around = (angle: number, r: number, s: number) =>
    center.clone().addScaledVector(palm, Math.cos(angle) * r).addScaledVector(front, Math.sin(angle) * r).addScaledVector(axis, s);
  /** Ponto na base local: a = rumo à palma, b = rumo à frente (para onde os dedos fecham), s = ao longo do eixo. */
  const local = (a: number, b: number, s: number) => center.clone().addScaledVector(palm, a).addScaledVector(front, b).addScaledVector(axis, s);
  const put = (geometry: THREE.BufferGeometry, material: MaterialKey) => k.put(geometry, material);

  // Quatro dedos, do indicador ao mindinho, cada um um só tubo da raiz na palma até a ponta.
  const rows = [2.55, 0.85, -0.85, -2.5];
  const reach = [2.45, 2.6, 2.5, 2.15];
  rows.forEach((s, i) => {
    const r = finger * (i === 3 ? 0.86 : 1);
    let path: THREE.Vector3[];
    if (i === 0 && pose.trigger) {
      // Indicador reto ao longo da arma, com a ponta dobrando no gatilho.
      path = [around(-0.2, ring + 1.1, s - 0.2), around(0.35, ring + 0.45, s), around(0.95, ring + 0.9, s + 0.25), local(ring * 0.45, ring + 2.6, s + 0.2), local(ring * 0.1, ring + 4.4, s - 0.6)];
    } else {
      const end = reach[i];
      path = [around(-0.2, ring + 1.1, s), around(0.3, ring + 0.5, s), around(end * 0.42, ring + 0.05, s - 0.1), around(end * 0.72, ring - 0.05, s - 0.2), around(end, ring - 0.2, s - 0.3)];
    }
    // Engrossa nas juntas e afina na ponta, como um dedo.
    put(sweep(path, [r * 1.08, r * 1.14, r * 0.92, r * 1.06, r * 0.86, r * 0.98, r * 0.76], { seg: 12, up: axis, steps: 16 }), glove);
    // Ponta do dedo em couro, por cima da malha.
    const tip = path[path.length - 1];
    put(sweep([tip.clone().lerp(path[path.length - 2], 0.42), tip.clone().lerp(path[path.length - 2], 0.05)], [r * 0.99, r * 0.86], { seg: 14, up: axis, steps: 6 }), palmSkin);
    // Placa de proteção no primeiro segmento, como as luvas do CS2.
    const a0 = path[1];
    const a1 = path[2];
    const along = a1.clone().sub(a0).normalize();
    const out = a0.clone().add(a1).multiplyScalar(0.5).sub(center).addScaledVector(axis, -s).normalize();
    const plate = a0.clone().add(a1).multiplyScalar(0.5).addScaledVector(out, r * 0.95);
    put(slab(plate, [axis.clone(), along, out], [1.3, Math.max(1, a0.distanceTo(a1) * 0.72), 0.5], 0.24), pad);
  });

  // Dorso e palma: um volume só, redondo no pulso e largo e achatado nos nós.
  const backDir = front.clone().negate();
  const thick = palm.clone();
  put(sweep(
    [local(ring + 1.0, -7.2, -0.5), local(ring + 1.05, -5, -0.3), local(ring + 1.05, -2.4, 0), local(ring + 0.85, 0.2, 0.05)],
    [2.3, 2.75, 3.35, 3.7, 3.75, 3.5], { seg: 26, flat: [0.74, 0.56, 0.4, 0.33, 0.3, 0.27], up: thick, steps: 18 },
  ), glove);
  // Palma reforçada, com o volume da base do polegar.
  put(slab(local(ring - 0.3, -2.4, 0.05), [axis.clone(), backDir.clone().negate(), thick], [6.8, 6, 0.6], 0.28, 0.78), palmSkin);
  // Proteção rígida: uma cúpula por nó, ligada por uma barra, e placa central no dorso.
  rows.forEach((s, i) => {
    const dome = new THREE.SphereGeometry(1, 12, 7).scale(0.86, 1.15, 0.62);
    const m = new THREE.Matrix4().makeBasis(axis.clone(), front.clone(), axis.clone().cross(front)).setPosition(local(ring + 2.0 - i * 0.03, 0.05, s * 1.02));
    put(dome.applyMatrix4(m), pad);
  });
  put(sweep([local(ring + 2.15, -1.25, -3), local(ring + 2.42, -1.35, 0), local(ring + 2.15, -1.25, 3)], [0.5, 0.62, 0.5], { seg: 12, flat: 0.55, up: thick }), pad);
  put(sweep([local(ring + 2.35, -2.3, 0), local(ring + 2.3, -4.6, -0.15)], [2.1, 1.9, 1.35], { seg: 18, flat: 0.2, up: thick, steps: 8 }), pad);
  // Vivo na cor do lado, dos dois lados da placa.
  for (const s of [-2.75, 2.75]) put(sweep([local(ring + 2.02, -1.9, s), local(ring + 1.95, -3.6, s * 0.9), local(ring + 1.75, -5.4, s * 0.62)], [0.2, 0.22, 0.16], { seg: 8, flat: 0.6, up: thick }), trim);

  // Polegar: sai da base da palma, sem junta solta.
  const top = rows[0];
  let thumb: THREE.Vector3[];
  if (pose.thumb === 'wrap') {
    thumb = [local(ring + 0.7, -4.6, top - 2.4), local(ring - 0.2, -(ring + 0.7), top - 0.4), local(0, -(ring + 0.85), top + 0.15), local(-(ring * 0.75), -(ring * 0.55), top - 0.25), local(-(ring + 0.15), 0.9, top - 1.1)];
  } else if (pose.thumb === 'along') {
    thumb = [local(ring + 0.5, -4.4, -1.5), around(-0.75, ring + 0.6, top - 1.6), around(-1.15, ring + 0.35, top + 0.4), around(-1.3, ring + 0.15, top + 2.2), around(-1.32, ring + 0.1, top + 3.4)];
  } else {
    thumb = [local(ring + 0.6, -4.6, top - 2), local(ring + 0.2, -2.2, top + 0.6), local(ring - 0.1, 0.6, top + 1.25), local(ring - 0.3, 2.8, top + 1.2), local(ring - 0.35, 4.1, top + 0.95)];
  }
  put(sweep(thumb, [1.75, 1.6, 1.22, 1.14, 1.18, 1.02, 0.82], { seg: 14, up: axis, steps: 18 }), glove);
  // Reforço de couro na base do polegar e costura na cor do lado: é o que a câmera mais vê na pistola.
  const web = new THREE.CatmullRomCurve3(thumb, false, 'centripetal');
  put(sweep([web.getPointAt(0.3), web.getPointAt(0.42), web.getPointAt(0.56)], [1.44, 1.3, 1.24], { seg: 14, up: axis, steps: 6, caps: false }), palmSkin);
  for (const t of [0.285, 0.57]) put(sweep([web.getPointAt(t), web.getPointAt(t + 0.025)], t < 0.4 ? [1.5, 1.48] : [1.27, 1.26], { seg: 14, up: axis, steps: 2, caps: false }), trim);
  const nail = thumb[thumb.length - 1];
  put(sweep([nail.clone().lerp(thumb[thumb.length - 2], 0.5), nail.clone().lerp(thumb[thumb.length - 2], 0.05)], [1.12, 0.9], { seg: 14, up: axis, steps: 6 }), palmSkin);

  // Pulso, punho elástico com velcro e manga: antebraço cheio perto do cotovelo, fino no pulso.
  const wrist = local(ring + 1.0, -6.6, -0.5);
  const forearmUp = palm.clone().negate().addScaledVector(arm, palm.dot(arm)).normalize();
  const along = (d: number) => wrist.clone().addScaledVector(arm, d);
  put(sweep([wrist.clone().addScaledVector(arm, -2.2), along(1.5), along(5)], [2.2, 2.25, 2.5], { seg: 22, flat: 0.74, up: forearmUp }), glove);
  put(sweep([along(2.6), along(3.4), along(6)], [2.6, 2.72, 2.8], { seg: 22, flat: 0.76, up: forearmUp }), cuff);
  const strap = arm.clone().cross(palm).normalize();
  put(slab(along(4.2).addScaledVector(palm, 2.72 * 0.76), [strap, arm.clone(), palm.clone()], [3.6, 1.7, 0.45], 0.2), pad);
  put(slab(along(4.2).addScaledVector(palm, 2.8 * 0.76).addScaledVector(strap, 1.1), [strap, arm.clone(), palm.clone()], [0.9, 1.5, 0.5], 0.2), trim);
  // O cotovelo dobra para baixo e para fora: o braço não é um cano reto até a borda da tela.
  const outward = new THREE.Vector3(Math.sign(arm.x) * 0.55, -0.75, 0.2);
  const elbow = along(27).addScaledVector(outward, 1.6);
  const shoulder = along(46).addScaledVector(outward, 9);
  put(sweep(
    [along(5.8), along(12).addScaledVector(outward, -0.35), along(19).addScaledVector(outward, -0.1), elbow, shoulder],
    [3.05, 3.3, 3.85, 4.15, 4.05, 3.85, 3.95, 4.5, 4.9, 5.1], { seg: 24, flat: [0.74, 0.76, 0.8, 0.86, 0.95], up: forearmUp, steps: 46, folds: 0.34 },
  ), sleeve);
  // Bainha dobrada da manga e a costura.
  put(sweep([along(5.4), along(6.1), along(7.6)], [3.15, 3.4, 3.45, 3.3], { seg: 28, flat: 0.75, up: forearmUp, steps: 10 }), sleeve);
  put(sweep([along(7.75), along(8.05)], [3.38, 3.38], { seg: 28, flat: 0.75, up: forearmUp, steps: 3 }), cuff);
  return k.build();
}

/** Onde as mãos pegam a arma, em metros no espaço dela (cano para -Z). O boneco em 3ª pessoa fecha os braços aqui. */
export function weaponGrip(id: WeaponModelId): { right: [number, number, number]; left: [number, number, number] | null; stock: boolean } {
  const { right, left } = SPECS[id];
  const at = (g: Grip): [number, number, number] => [g.at[0] * CM, g.at[1] * CM, -g.at[2] * CM];
  return { right: at(right), left: left ? at(left) : null, stock: left?.hold === 'fore' };
}

/** Geometria de uma arma, sem mãos. */
export function drawWeapon(id: WeaponModelId): WeaponPart[] {
  const kit = new Kit();
  SPECS[id].draw(kit);
  return kit.build();
}

/** As duas mãos na empunhadura da arma. Usada pelo script que gera os .glb. */
export function drawHands(id: WeaponModelId, side: Side): { right: WeaponPart[]; left: WeaponPart[] | null } {
  const { right, left } = SPECS[id];
  return { right: handGeometry(handPose(right, false), side), left: left ? handGeometry(handPose(left, true), side) : null };
}

// ─── Biblioteca ──────────────────────────────────────────────────────────────

export interface WeaponModelOptions {
  /** Lado das luvas em 1ª pessoa. Sem isso, só a arma. */
  hands?: Side;
  sticker?: WeaponSticker | null;
  cosmetics?: ViewmodelCosmetics | null;
}

export interface Weapon3D {
  id: WeaponModelId;
  group: THREE.Group;
  body: THREE.Group;
  mag: THREE.Group;
  slide: THREE.Group;
  leftHand: THREE.Group;
  /** Na ponta do cano. */
  muzzle: THREE.Object3D;
  eject: THREE.Object3D;
  /** Chama do pano do molotov. */
  flame: THREE.Object3D | null;
  sticker: THREE.Mesh | null;
}

/** Guarda geometrias e materiais compartilhados entre a arma na mão e as dos outros jogadores. */
export class WeaponLibrary {
  readonly materials = createMaterials();
  private readonly geometry = new Map<WeaponModelId, WeaponPart[]>();
  private readonly hands = new Map<string, WeaponPart[]>();
  /** Geometria síncrona trocada pelo .glb que chegou depois: ainda pode estar em cena. */
  private readonly retired: WeaponPart[][] = [];
  private readonly stickers = new Map<string, THREE.MeshStandardMaterial>();
  /** Luvas e faca pintadas: clones, para a tinta nunca passar para a arma dos outros. */
  private readonly skins = new Map<string, THREE.MeshStandardMaterial>();
  private readonly stickerPlane = new THREE.PlaneGeometry(1, 448 / 768).rotateY(-Math.PI / 2);
  private readonly flameMaterial = new THREE.SpriteMaterial({ map: createFlashTexture(64, 3), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: 0xffa040 });

  /** O .glb quando já baixou; antes disso, a mesma peça desenhada na hora. */
  private pick<K>(cache: Map<K, WeaponPart[]>, key: K, model: WeaponPart[] | undefined, draw: () => WeaponPart[]): WeaponPart[] {
    const old = cache.get(key);
    if (old && (!model || old === model)) return old;
    if (old) this.retired.push(old);
    const parts = model ?? draw();
    cache.set(key, parts);
    return parts;
  }

  private parts(id: WeaponModelId, cosmetics?: ViewmodelCosmetics | null): WeaponPart[] {
    // A faca comprada tem o desenho dela; a de série é o modelo aberto.
    if (id === 'KNIFE' && cosmetics?.knife) return this.pick(this.hands, 'KNIFE|skin', undefined, () => drawWeapon(id));
    return this.pick(this.geometry, id, weaponParts(id), () => drawWeapon(id));
  }

  /** Tudo que recebe reflexo e luz da cena de 1ª pessoa. */
  surfaces(): THREE.MeshStandardMaterial[] {
    return [...Object.values(this.materials), ...this.skins.values()];
  }

  private surface(key: MaterialKey, paint: SkinPaint | null): THREE.MeshStandardMaterial {
    if (!paint) return this.materials[key];
    const id = [key, paint.color, paint.metalness, paint.roughness].join('|');
    let material = this.skins.get(id);
    if (!material) {
      material = paintMaterial(this.materials[key], paint);
      this.skins.set(id, material);
    }
    return material;
  }

  private hand(id: WeaponModelId, grip: Grip, side: Side, mirror: boolean, cosmetics?: ViewmodelCosmetics | null): THREE.Group {
    const hand = mirror ? 'left' : 'right';
    const own = id === 'KNIFE' && cosmetics?.knife;
    const parts = this.pick(this.hands, [id, hand, side, own ? 'skin' : ''].join('|'), own ? undefined : armsParts(id, hand, side), () => handGeometry(handPose(grip, mirror), side));
    const group = new THREE.Group();
    group.name = mirror ? 'left-hand' : 'right-hand';
    for (const p of parts) group.add(new THREE.Mesh(p.geometry, this.surface(p.material, skinOf(p.material, cosmetics, false))));
    return group;
  }

  /** Um decalque solto por adesivo, para a cena subir textura e shader antes do primeiro uso. */
  stickerDecals(stickers: readonly WeaponSticker[]): THREE.Mesh[] {
    return stickers.map((s) => new THREE.Mesh(this.stickerPlane, this.stickerMaterial(s)));
  }

  private stickerMaterial(sticker: WeaponSticker): THREE.MeshStandardMaterial {
    const key = stickerKey(sticker);
    let material = this.stickers.get(key);
    if (!material) {
      material = createStickerMaterial(sticker);
      this.stickers.set(key, material);
    }
    return material;
  }

  create(id: WeaponModelId, { hands, sticker, cosmetics }: WeaponModelOptions = {}): Weapon3D {
    const spec = SPECS[id];
    const group = new THREE.Group();
    group.name = `weapon-${id}`;
    const slots = { body: new THREE.Group(), mag: new THREE.Group(), slide: new THREE.Group() };
    group.add(slots.body, slots.mag, slots.slide);
    for (const p of this.parts(id, cosmetics)) slots[p.slot].add(new THREE.Mesh(p.geometry, this.surface(p.material, skinOf(p.material, cosmetics, id === 'KNIFE'))));

    const leftHand = new THREE.Group();
    if (hands) {
      group.add(this.hand(id, spec.right, hands, false, cosmetics));
      if (spec.left) leftHand.add(this.hand(id, spec.left, hands, true, cosmetics));
    }
    group.add(leftHand);

    let decal: THREE.Mesh | null = null;
    if (sticker && spec.sticker) {
      const { x, y, f, width, tilt = 0 } = spec.sticker;
      decal = new THREE.Mesh(this.stickerPlane, this.stickerMaterial(sticker));
      decal.name = 'sticker';
      decal.position.set((x - 0.04) * CM, y * CM, -f * CM);
      decal.scale.setScalar(width * CM);
      decal.rotation.x = tilt;
      decal.renderOrder = 1;
      slots.body.add(decal);
    }

    const anchor = ([y, f]: [number, number], x = 0) => {
      const object = new THREE.Object3D();
      object.position.set(x * CM, y * CM, -f * CM);
      group.add(object);
      return object;
    };
    let flame: THREE.Sprite | null = null;
    if (id === 'GRENADE_MOLOTOV') {
      flame = new THREE.Sprite(this.flameMaterial);
      flame.position.set(0, 0.165, 0);
      flame.scale.setScalar(0.1);
      group.add(flame);
    }
    return { id, group, ...slots, leftHand, muzzle: anchor(spec.muzzle), eject: anchor(spec.eject ?? [0, 0], 1.8), flame, sticker: decal };
  }

  dispose(): void {
    for (const parts of [...this.geometry.values(), ...this.hands.values(), ...this.retired]) parts.forEach((p) => p.geometry.dispose());
    this.geometry.clear();
    this.hands.clear();
    this.retired.length = 0;
    this.stickerPlane.dispose();
    const textures = new Set<THREE.Texture>();
    for (const m of [...this.surfaces(), ...this.stickers.values(), this.flameMaterial]) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value);
      m.dispose();
    }
    textures.forEach((t) => t.dispose());
    this.stickers.clear();
    this.skins.clear();
  }
}

// ─── Animação em 1ª pessoa ───────────────────────────────────────────────────

export interface ViewmodelInput {
  /** 0 parado, 1 correndo. */
  speed: number;
  /** Giro da câmera em radianos por segundo. */
  yawRate: number;
  pitchRate: number;
  /** Mirando pela luneta. Só tem efeito em arma com scope. */
  aiming?: boolean;
  /** -1 a 1: passo de lado. A arma tomba para o lado do passo. */
  strafe?: number;
  /** 0 em pé, 1 agachado: a arma sobe e chega mais perto do rosto. */
  crouch?: number;
}

/** Coice da câmera em radianos por tiro: [subida, desvio lateral]. */
export function cameraPunch(id: WeaponModelId): [number, number] {
  const { kick } = SPECS[id];
  if (kick <= 0) return [0, 0];
  const k = THREE.MathUtils.clamp((kick - 0.5) / 2.1, 0, 1) ** 0.7;
  return [0.022 + 0.013 * k, 0.008 + 0.006 * k];
}

interface Puff { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; velocity: THREE.Vector3; life: number; spin: number }

interface Shell {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const bell = (t: number) => Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
const DRAW_SECONDS = 0.52;
const RELOAD_SECONDS = 2;
const INSPECT_SECONDS = 3.4;
const THROW_SECONDS = 0.75;
const RECOIL_RATE = 26;
/** Amortecimento abaixo do crítico: a arma passa um fio do repouso e volta, como mola. */
const RECOIL_DAMPING = 0.72;
/** A câmera sobe em 25 ms e assenta em 0,25 s, sem passar do ponto. */
const PUNCH_RATE = 19;
const PUFF_SECONDS = 0.55;
const RECOIL_STEP = 1 / 240;

/** Arma na mão da câmera: respiração, passada, atraso da mira, coice, clarão, cápsula, recarga e inspeção. */
export class ViewmodelRig {
  readonly group = new THREE.Group();
  /** Coice da câmera em radianos, já amortecido. */
  readonly punch = { pitch: 0, yaw: 0 };
  /** 0 a 1: quanto a luneta cobre a tela. */
  scope = 0;
  weapon: Weapon3D | null = null;

  private readonly library: WeaponLibrary;
  private readonly holder = new THREE.Group();
  private readonly flash: THREE.Group;
  private readonly flashMaterial: THREE.MeshBasicMaterial;
  private readonly flashPlane = new THREE.PlaneGeometry(1, 1);
  private readonly flashLight = new THREE.PointLight(0xffb45e, 0, 4, 1.4);
  private readonly shellGeometry = new THREE.CylinderGeometry(0.0052, 0.0062, 0.036, 8);
  private readonly puffTexture = createPuffTexture();
  private readonly puffs: Puff[];
  private nextPuff = 0;
  private readonly shells: Shell[];
  private key = '';
  private time = 0;
  private stride = 0;
  private kick = 0;
  private kickVelocity = 0;
  private climb = 0;
  private slideBack = 0;
  private readonly punchSpeed = { pitch: 0, yaw: 0 };
  private lean = 0;
  private hunch = 0;
  private pace = 0;
  private roll = 0;
  private sway = new THREE.Vector2();
  private flashLife = 0;
  private drawn = 1;
  private reloading = 0;
  private inspecting = 0;
  private throwing = 0;
  private bolt = 0;
  private shots = 0;

  constructor(library: WeaponLibrary) {
    this.library = library;
    this.flashMaterial = new THREE.MeshBasicMaterial({
      map: createFlashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    this.flash = new THREE.Group();
    // Estrela de frente e duas lâminas cruzadas ao longo do cano: lê como volume de qualquer ângulo.
    const front = new THREE.Mesh(this.flashPlane, this.flashMaterial);
    const long = [0, Math.PI / 2].map((angle) => {
      const mesh = new THREE.Mesh(this.flashPlane, this.flashMaterial);
      mesh.rotation.set(-Math.PI / 2, 0, angle, 'ZXY');
      mesh.scale.set(0.5, 1.5, 1);
      mesh.position.z = -0.35;
      return mesh;
    });
    this.flash.add(front, ...long);
    this.flash.visible = false;
    this.puffs = Array.from({ length: 5 }, () => {
      const mesh = new THREE.Mesh(this.flashPlane, new THREE.MeshBasicMaterial({ map: this.puffTexture, color: 0xb9b4aa, transparent: true, opacity: 0, depthWrite: false }));
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      return { mesh, velocity: new THREE.Vector3(), life: 0, spin: 0 };
    });
    this.shells = Array.from({ length: 8 }, () => {
      const mesh = new THREE.Mesh(this.shellGeometry, library.materials.brass);
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
    });
    this.group.add(this.holder, this.flashLight);
  }

  /** Troca de arma com animação de saque. Repetir a mesma arma não faz nada. */
  equip(id: WeaponModelId, side: Side, sticker?: WeaponSticker | null, cosmetics?: ViewmodelCosmetics | null): void {
    const key = `${id}|${side}|${sticker ? stickerKey(sticker) : ''}|${cosmeticsKey(cosmetics)}`;
    if (key === this.key) return;
    const sameWeapon = this.weapon?.id === id;
    this.key = key;
    this.holder.clear();
    this.weapon = this.library.create(id, { hands: side, sticker, cosmetics });
    this.weapon.muzzle.add(this.flash);
    this.holder.add(this.weapon.group);
    if (sameWeapon) return;
    this.drawn = 0;
    this.reloading = this.inspecting = this.throwing = this.bolt = 0;
  }

  /** Corte de câmera: a arma do novo jogador já está na mão, sem saque nem recarga herdados. */
  settle(): void {
    this.drawn = 1;
    this.reloading = this.inspecting = this.throwing = this.bolt = 0;
    this.kick = this.kickVelocity = this.climb = this.roll = this.slideBack = this.flashLife = this.scope = 0;
    this.sway.set(0, 0);
    this.punch.pitch = this.punch.yaw = this.punchSpeed.pitch = this.punchSpeed.yaw = 0;
    for (const item of [...this.puffs, ...this.shells]) {
      item.life = 0;
      item.mesh.visible = false;
    }
  }

  fire(): void {
    if (!this.weapon) return;
    const { kick, flash, bolt } = weaponFeel(this.weapon.id);
    this.shots++;
    const side = Math.sin(this.shots * 2.3);
    this.kickVelocity += 30 * Math.min(1.7, 0.7 + kick * 0.45);
    // Rajada empilha: cada bala levanta o cano um pouco mais, até o teto.
    this.climb = Math.min(1.6, this.climb + (kick > 0 ? 0.34 + kick * 0.16 : 0));
    this.slideBack = kick > 0 ? 1 : 0;
    this.roll += side * 0.034 * Math.min(1.6, kick);
    const [pitch, yaw] = cameraPunch(this.weapon.id);
    // Impulso que leva a mola criticamente amortecida até `pitch` no pico: v = pico · ω · e.
    this.punchSpeed.pitch += pitch * PUNCH_RATE * Math.E;
    this.punchSpeed.yaw += Math.sign(side) * (0.6 + 0.4 * Math.abs(side)) * yaw * PUNCH_RATE * Math.E;
    this.reloading = this.inspecting = 0;
    // O tiro termina o saque: a arma já está apontada.
    this.drawn = Math.max(this.drawn, 0.85);
    this.flashLife = flash > 0 ? 1 : 0;
    this.flash.rotation.z = this.shots * 1.9;
    this.flash.scale.setScalar(0.13 + flash * 0.15);
    if (flash > 0) this.smoke(flash);
    if (bolt) this.bolt = 1;
    else if (kick > 0) this.ejectShell();
  }

  /** Fiapo de fumaça na boca do cano. */
  private smoke(flash: number): void {
    const puff = this.puffs[this.nextPuff++ % this.puffs.length];
    this.group.updateWorldMatrix(true, true);
    this.group.worldToLocal(this.weapon!.muzzle.getWorldPosition(puff.mesh.position));
    puff.life = 1;
    puff.spin = this.shots * 1.3;
    puff.velocity.set(0.05 + (this.shots % 3) * 0.03, 0.12 + (this.shots % 4) * 0.02, -0.35);
    puff.mesh.scale.setScalar(0.035 + 0.03 * flash);
    puff.mesh.visible = true;
  }

  private ejectShell(): void {
    const shell = this.shells[this.shots % this.shells.length];
    this.group.updateWorldMatrix(true, true);
    this.group.worldToLocal(this.weapon!.eject.getWorldPosition(shell.mesh.position));
    shell.mesh.visible = true;
    shell.life = 0.8;
    // Para a direita e para cima, cruzando o quadro antes de cair.
    shell.velocity.set(0.62 + (this.shots % 3) * 0.16, 1.35 + (this.shots % 4) * 0.14, -0.22 - (this.shots % 2) * 0.12);
    shell.spin.set(19, 9 + (this.shots % 5), 26);
  }

  reload(): void {
    if (this.weapon && this.reloading <= 0 && this.throwing <= 0) this.reloading = 1;
  }

  /** Gira a arma para mostrar o sticker. */
  inspect(): void {
    if (this.reloading <= 0) this.inspecting = 1;
  }

  /** Arremesso da granada equipada. */
  throwGrenade(): void {
    this.throwing = 1;
  }

  get busy(): boolean {
    return this.reloading > 0 || this.throwing > 0 || this.drawn < 1;
  }

  get inspectingNow(): boolean {
    return this.inspecting > 0;
  }

  update(dt: number, input: ViewmodelInput): void {
    const { weapon } = this;
    if (!weapon) return;
    const spec = SPECS[weapon.id];
    this.time += dt;
    // Correndo a arma balança com o passo; andando em silêncio ela desliza.
    this.pace = damp(this.pace, THREE.MathUtils.smoothstep(input.speed, 0.4, 0.85), 8, dt);
    this.lean = damp(this.lean, THREE.MathUtils.clamp(input.strafe ?? 0, -1, 1), 9, dt);
    this.hunch = damp(this.hunch, input.crouch ?? 0, 10, dt);
    this.stride += dt * (2 + input.speed * 9.5);
    this.drawn = Math.min(1, this.drawn + dt / DRAW_SECONDS);
    this.reloading = Math.max(0, this.reloading - dt / RELOAD_SECONDS);
    this.inspecting = Math.max(0, this.inspecting - dt / INSPECT_SECONDS);
    this.throwing = Math.max(0, this.throwing - dt / THROW_SECONDS);
    this.bolt = Math.max(0, this.bolt - dt / 1.15);

    // Duas molas em passo fixo, iguais em qualquer taxa de quadros: a da arma, elástica, e a da câmera, sem sobra.
    for (let left = Math.min(dt, 0.25); left > 0; left -= RECOIL_STEP) {
      const step = Math.min(left, RECOIL_STEP);
      this.kickVelocity += (-this.kick * RECOIL_RATE ** 2 - this.kickVelocity * 2 * RECOIL_DAMPING * RECOIL_RATE) * step;
      this.kick += this.kickVelocity * step;
      for (const axis of ['pitch', 'yaw'] as const) {
        this.punchSpeed[axis] += (-this.punch[axis] * PUNCH_RATE ** 2 - this.punchSpeed[axis] * 2 * PUNCH_RATE) * step;
        this.punch[axis] += this.punchSpeed[axis] * step;
      }
    }
    this.climb = damp(this.climb, 0, 6.5, dt);
    this.slideBack = Math.max(0, this.slideBack - dt / 0.075);
    this.roll = damp(this.roll, 0, 11, dt);
    this.sway.x = damp(this.sway.x, THREE.MathUtils.clamp(input.yawRate * 0.034, -0.085, 0.085), 8, dt);
    this.sway.y = damp(this.sway.y, THREE.MathUtils.clamp(input.pitchRate * 0.03, -0.05, 0.05), 8, dt);
    const wantsScope = Boolean(input.aiming && spec.scope && this.bolt < 0.15 && this.reloading <= 0);
    this.scope = damp(this.scope, wantsScope ? 1 : 0, wantsScope ? 14 : 18, dt);

    const breath = Math.sin(this.time * 1.7);
    const bob = 0.16 * input.speed + 0.84 * this.pace;
    const [vx, vy, vz] = spec.view;
    const [tx, ty, tz] = spec.turn ?? [0, 0, 0];
    // Saque: sobe do canto inferior direito, o cano levanta por último e o pulso assenta com um fio de sobra.
    const rise = 1 - (1 - Math.min(1, this.drawn / 0.9)) ** 2.4;
    const drop = 1 - rise;
    const wrist = Math.sin(THREE.MathUtils.clamp((this.drawn - 0.42) / 0.58, 0, 1) * Math.PI) * (1 - this.drawn * 0.35);
    const swing = this.throwing > 0 ? 1 - this.throwing : 0;
    const windup = bell(swing * 2.2) * (swing < 0.46 ? 1 : 0);
    const release = swing >= 0.46 ? (swing - 0.46) / 0.54 : 0;
    const load = this.reloading > 0 ? bell(1 - this.reloading) ** 0.5 : 0;
    const look = this.inspecting > 0 ? THREE.MathUtils.smoothstep(bell(1 - this.inspecting), 0, 0.55) : 0;

    const heavy = Math.max(0.7, Math.min(1.7, spec.kick * 0.7));
    this.holder.position.set(
      vx + Math.sin(this.stride) * 0.0105 * bob - this.sway.x * 0.42 - this.scope * vx + look * 0.035 + drop * 0.13 + this.lean * 0.009,
      vy + breath * 0.0018 - Math.abs(Math.cos(this.stride)) * 0.0125 * bob - drop * 0.2 + this.sway.y * 0.34 + this.scope * 0.045
        - load * 0.012 + windup * 0.07 - release * 0.3 - look * 0.02 + this.climb * 0.005 + this.hunch * 0.007,
      vz + this.kick * 0.075 * heavy + drop * 0.07 + windup * 0.12 - release * 0.35 - look * 0.05 + this.hunch * 0.012,
    );
    this.holder.rotation.set(
      tx + this.kick * 0.075 * heavy + this.climb * 0.036 - drop * 0.72 + wrist * 0.075 + breath * 0.0032 + load * 0.2 + this.sway.y * 0.75 + windup * 0.7 - release * 1.1 + look * 0.12,
      ty + this.sway.x * 1.15 + Math.sin(this.stride) * 0.014 * bob + look * 0.2 + load * 0.16 - drop * 0.35,
      tz + this.roll + Math.sin(this.stride + 0.6) * 0.017 * bob - this.sway.x * 0.9 + load * 0.38 - look * 0.34 - drop * 0.5 + wrist * 0.085 - this.lean * 0.055,
    );

    // Recarga: a mão esquerda desce com o carregador e volta com um cheio.
    const phase = this.reloading > 0 ? 1 - this.reloading : 0;
    const out = THREE.MathUtils.smoothstep(phase, 0.14, 0.34) * (1 - THREE.MathUtils.smoothstep(phase, 0.46, 0.68));
    weapon.mag.position.set(0, -0.24 * out, 0.05 * out);
    weapon.mag.rotation.x = -0.35 * out;
    const reach = THREE.MathUtils.smoothstep(phase, 0.02, 0.14) * (1 - THREE.MathUtils.smoothstep(phase, 0.7, 0.92));
    const toMag = spec.left?.hold === 'fore' ? 0.17 : 0.02;
    weapon.leftHand.position.set(0, -0.07 * reach - 0.2 * out, toMag * reach);
    // Ferrolho: pistola recua a cada tiro; rifle de precisão puxa a alavanca.
    const pull = this.bolt > 0 ? bell((0.75 - this.bolt) / 0.6) : 0;
    weapon.slide.position.z = spec.bolt ? pull * 0.075 : Math.sin(this.slideBack ** 0.6 * Math.PI * 0.5) * 0.038;
    weapon.slide.rotation.z = spec.bolt ? Math.min(1, pull * 2.5) * 0.6 : 0;
    if (weapon.flame) weapon.flame.scale.set(0.085 + Math.sin(this.time * 31) * 0.012, 0.13 + Math.sin(this.time * 23) * 0.025, 1);
    // Atrás da luneta a arma sai de cena; granada solta também.
    this.holder.visible = this.scope < 0.82 && release < 0.35;

    this.flashLife = Math.max(0, this.flashLife - dt / 0.07);
    this.flash.visible = this.flashLife > 0;
    this.flashMaterial.opacity = this.flashLife;
    this.flashLight.intensity = this.flashLife * 5.5 * spec.flash;
    if (this.flashLife > 0) {
      this.group.updateWorldMatrix(true, true);
      this.group.worldToLocal(weapon.muzzle.getWorldPosition(this.flashLight.position));
    }
    for (const puff of this.puffs) {
      if (puff.life <= 0) continue;
      puff.life -= dt / PUFF_SECONDS;
      puff.mesh.position.addScaledVector(puff.velocity, dt);
      puff.velocity.multiplyScalar(Math.exp(-3 * dt));
      puff.mesh.scale.addScalar(dt * 0.24);
      puff.mesh.rotation.z = puff.spin + (1 - puff.life) * 0.9;
      puff.mesh.material.opacity = Math.max(0, puff.life) ** 1.5 * 0.3;
      puff.mesh.visible = puff.life > 0 && this.scope < 0.5;
    }
    for (const shell of this.shells) {
      if (shell.life <= 0) continue;
      shell.life -= dt;
      shell.velocity.y -= 6.4 * dt;
      shell.mesh.position.addScaledVector(shell.velocity, dt);
      shell.mesh.rotation.x += shell.spin.x * dt;
      shell.mesh.rotation.z += shell.spin.z * dt;
      shell.mesh.visible = shell.life > 0;
    }
  }

  /** Solta o que é da rig. Armas e materiais são da WeaponLibrary. */
  dispose(): void {
    this.holder.clear();
    this.flash.removeFromParent();
    this.flashPlane.dispose();
    for (const puff of this.puffs) puff.mesh.material.dispose();
    this.puffTexture.dispose();
    this.flashMaterial.map?.dispose();
    this.flashMaterial.dispose();
    this.shellGeometry.dispose();
    this.flashLight.dispose();
    this.group.clear();
    this.weapon = null;
  }
}

/** Arma avulsa com recursos próprios, para vitrine ou teste. */
export function createStandaloneWeapon(id: WeaponModelId, options?: WeaponModelOptions): Weapon3D & { dispose: () => void } {
  const library = new WeaponLibrary();
  const weapon = library.create(id, options);
  return {
    ...weapon,
    dispose() {
      disposeTree(weapon.group);
      library.dispose();
    },
  };
}
