// Armas em 3D, 100% modeladas aqui por código: perfis extrudados, tubos e tornos fundidos por material.
// Medidas em centímetros no desenho e em metros na cena. Eixos: cano para -Z, cima +Y, direita +X.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Side, UtilityId, WeaponId } from '../../types.ts';
import { disposeTree } from './environment.ts';
import { createStickerMaterial, stickerKey } from './stickers.ts';
import type { WeaponSticker } from './stickers.ts';
import { createFlashTexture, tileNoise } from './textures.ts';

export { createStickerMaterial, createStickerTexture } from './stickers.ts';
export type { StickerTier, WeaponSticker } from './stickers.ts';

export type GrenadeModelId = 'GRENADE_SMOKE' | 'GRENADE_FLASH' | 'GRENADE_MOLOTOV' | 'GRENADE_HE';
export type WeaponModelId = WeaponId | 'KNIFE' | GrenadeModelId;

export const GRENADE_MODEL: Record<UtilityId, GrenadeModelId> = {
  smoke: 'GRENADE_SMOKE', flash: 'GRENADE_FLASH', molotov: 'GRENADE_MOLOTOV', he: 'GRENADE_HE',
};

// ─── Materiais ───────────────────────────────────────────────────────────────

type MaterialKey =
  | 'steel' | 'brushed' | 'chrome' | 'polymer' | 'rubber' | 'wood' | 'olive' | 'tan' | 'glass' | 'brass' | 'blade'
  | 'smokeCan' | 'flashCan' | 'heBody' | 'bottle' | 'cloth' | 'mark' | 'gloveTR' | 'gloveCT' | 'padTR' | 'padCT' | 'sleeveTR' | 'sleeveCT'
  | 'palmTR' | 'palmCT' | 'cuffTR' | 'cuffCT' | 'parkerized' | 'scopeGlass' | 'dot';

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
        const wave = noise(u * 4, v * 6, 6) * 0.9 + noise(u * 12, v * 3, 12) * 0.25;
        const layer = (v * 9 + wave) % 1;
        const ply = Math.floor(v * 9 + wave);
        const tone = 0.72 + ((ply * 0.618) % 1) * 0.3;
        const glue = Math.max(0, 1 - Math.min(layer, 1 - layer) * 26);
        const fiber = noise(u * 10, v * 160, 160);
        const pores = noise(u * 64, v * 64, 64) > 0.83 ? 0.72 : 1;
        const k = (tone * (0.82 + fiber * 0.26) - glue * 0.32) * pores;
        data.set([Math.min(255, 196 * k), Math.min(255, 92 * k), Math.min(255, 46 * k), 255], o);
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
  const fabric = (color: number, roughness = 0.95) => pbr(color, 0, roughness, { map: weave, roughnessMap: weave, bumpMap: weave, bumpScale: 0.6 });
  const hide = (color: number, roughness: number) => pbr(color, 0.02, roughness, { map: leather, roughnessMap: leather, bumpMap: leather, bumpScale: 0.8 });
  return {
    // Aço estampado oxidado, como a caixa do AK.
    steel: pbr(0x2f3236, 0.82, 0.46),
    parkerized: pbr(0x24262a, 0.55, 0.62),
    brushed: pbr(0xa3a6ab, 0.95, 0.34),
    chrome: pbr(0xc8ccd2, 1, 0.22),
    polymer: pbr(0x222428, 0.06, 0.72, { bumpMap: stipple, bumpScale: 0.35 }),
    rubber: pbr(0x131416, 0.02, 0.9, { bumpMap: stipple, bumpScale: 0.5 }),
    wood: pbr(0xffffff, 0.02, 0.42, { map: wood }),
    // Verde oliva fosco do chassi da AWP.
    olive: pbr(0x4f5e34, 0.06, 0.7, { bumpMap: stipple, bumpScale: 0.25 }),
    tan: pbr(0x9c8459, 0.08, 0.7),
    glass: pbr(0x0f2a33, 0.9, 0.05, { roughnessMap: null, emissive: 0x0f4a52, emissiveIntensity: 0.45 }),
    scopeGlass: pbr(0x123a4a, 1, 0.04, { roughnessMap: null, emissive: 0x1b6e7a, emissiveIntensity: 0.6 }),
    brass: pbr(0xcfa24b, 0.95, 0.32),
    blade: pbr(0xc2c8cf, 1, 0.2),
    smokeCan: pbr(0x6f7b6a, 0.45, 0.52),
    flashCan: pbr(0x7f868c, 0.75, 0.42),
    heBody: pbr(0x46552f, 0.35, 0.6),
    bottle: pbr(0x5f7a35, 0.1, 0.12, { roughnessMap: null, transparent: true, opacity: 0.86 }),
    cloth: pbr(0xcfc3a5, 0, 0.95),
    mark: pbr(0xe6e2d4, 0.1, 0.6),
    dot: pbr(0xf4f4ec, 0, 0.5, { roughnessMap: null, emissive: 0xd8f0d0, emissiveIntensity: 0.25 }),
    // Luvas: TR de couro marrom gasto, CT de tecido técnico grafite.
    gloveTR: hide(0x5b4630, 0.82),
    gloveCT: hide(0x2a2f35, 0.78),
    padTR: hide(0x2c2217, 0.6),
    padCT: pbr(0x121417, 0.3, 0.38, { bumpMap: weave, bumpScale: 0.3 }),
    palmTR: hide(0x3a2c1e, 0.9),
    palmCT: hide(0x17191c, 0.9),
    cuffTR: fabric(0x3e3527, 0.95),
    cuffCT: fabric(0x1d232b, 0.95),
    // Mangas: TR jaqueta oliva/areia, CT azul-marinho.
    sleeveTR: fabric(0x7a6d4a),
    sleeveCT: fabric(0x2b3a52),
  };
}

// ─── Kit de peças ────────────────────────────────────────────────────────────

type P2 = [forward: number, y: number];
type Slot = 'body' | 'mag' | 'slide';

const CM = 0.01;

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
      depth: width - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 6,
    });
    return this.put(geometry.translate(0, 0, b - width / 2).rotateY(Math.PI / 2).translate(x, 0, 0), material);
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
    return this.put(geometry.translate(0, 0, -f1 + bevel), material);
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

  build(): { slot: Slot; material: MaterialKey; geometry: THREE.BufferGeometry }[] {
    return [...this.parts].map(([key, list]) => {
      const [slot, material] = key.split('|') as [Slot, MaterialKey];
      const geometry = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      return { slot, material, geometry: geometry.scale(CM, CM, CM) };
    });
  }
}

/** Arco grosso, para carregador curvo: centro à frente, desce girando. */
function arcProfile(cf: number, cy: number, r0: number, r1: number, a0: number, a1: number, steps = 9): P2[] {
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
  k.side([[0, 0], [26, 0], [26, 4.4], [0, 4.4]], 3.3, 'steel');
  k.bar(1.2, 24, [[-1.5, 4.2], [1.5, 4.2], [1.45, 5.3], [0.85, 6.1], [-0.85, 6.1], [-1.45, 5.3]], 'steel');
  // Tampa estampada: nervuras baixas e transversais, e a trava traseira saliente.
  for (let f = 5; f < 22; f += 2.4) k.bar(f, f + 0.35, [[-1.52, 4.4], [1.52, 4.4], [1.48, 5.36], [0.88, 6.2], [-0.88, 6.2], [-1.48, 5.36]], 'parkerized', 0.04);
  k.block(-0.4, 1.4, 4.3, 5.4, 1.6, 'steel', 0, 0.12);
  // Janela de ejeção, alavanca de manejo e seletor.
  k.block(13, 20, 3.4, 4.8, 0.5, 'brushed', 1.55, 0.05).pin(1.4, 4.1, 18.6, 4.3, 0.45, 'brushed').block(6, 15, 2.3, 3.1, 0.35, 'steel', 1.75, 0.08);
  for (const f of [2, 9.5, 14, 22.5]) k.pin(-1.78, 1.78, f, 1.2, 0.35, 'brushed', 8);
  k.side(gripShape(3.2, 0.2, 10.4), 2.9, furniture, { bevel: 0.7 });
  // Serrilha do punho.
  for (let i = 0; i < 7; i++) k.block(0.7 - i * 0.33, 2.9 - i * 0.33, -1.6 - i * 1.15, -1.3 - i * 1.15, 3, 'parkerized', 0, 0.04);
  k.guard(6.6, 13.4, -3.6, 0.3, 'steel').side([[9.4, 0.3], [10.2, 0.3], [10.7, -2.4], [10.1, -2.5]], 0.7, 'steel', { bevel: 0.1 });
  // Coronha.
  if (light) {
    k.tube(-22, 0.5, 3.6, 0.65, 'steel', { x: 0 }).tube(-21, 0, -0.6, 0.6, 'steel').block(-23.5, -21, -5.5, 4.6, 2.4, 'rubber', 0, 0.4);
  } else {
    k.side([[0.6, 4.1], [0.6, 0.4], [-5, -0.8], [-24, -7.6], [-25.4, -7.4], [-24.6, 3.2], [-8, 3.4]], 3.2, 'wood', { bevel: 0.75 });
    k.side([[-24.8, -7.7], [-26, -7.5], [-25.1, 3.3], [-24.2, 3.3]], 3.3, 'steel', { bevel: 0.2 });
  }
  // Guarda-mão inferior com ombros e superior com o tubo de gás.
  k.side([[26, 0.1], [29, -0.5], [38, -0.4], [44, 0.6], [44, 3.6], [26, 3.9]], 4.1, furniture, { bevel: 0.95 });
  k.bar(28.5, 42.5, [[-1.5, 4.3], [1.5, 4.3], [1.6, 5.6], [0.9, 6.9], [-0.9, 6.9], [-1.6, 5.6]], furniture, 0.45);
  for (const f of [31, 34, 37, 40]) k.block(f, f + 1.6, 4.7, 5.3, 3.35, 'steel', 0, 0.05);
  k.block(25.6, 28.6, 3.4, 7, 2.5, 'steel').side([[21.5, 6], [28, 6], [28, 7], [22, 7.9]], 1.3, 'steel', { bevel: 0.1 });
  k.tube(26, 67, 3, 0.82, 'steel').tube(42, 48, 5.7, 0.95, 'steel').block(44, 48.6, 1.9, 6.4, 2, 'steel').tube(48, 63, 1.4, 0.28, 'brushed', { seg: 8 });
  // Massa de mira, com orelhas, e freio de boca em bisel.
  k.side([[59.6, 2], [63.4, 2], [62.6, 7.6], [60.6, 7.6]], 1.6, 'steel').pin(-0.1, 0.1, 61.6, 8.4, 0.2, 'steel');
  k.block(60.9, 62.3, 7.2, 9.6, 0.35, 'steel', -0.95, 0.05).block(60.9, 62.3, 7.2, 9.6, 0.35, 'steel', 0.95, 0.05).block(61.4, 61.8, 7.2, 9, 0.3, 'steel', 0, 0.04);
  // Freio de boca em bisel: corpo cilíndrico com a ponta cortada na diagonal.
  k.lathe([[66, 0], [66, 1.15], [70, 1.2], [70, 0.5]], 3, 'steel');
  k.side([[69.8, 1.85], [70.9, 1.85], [72.3, 4.15], [69.8, 4.15]], 2.3, 'steel', { bevel: 0.3 });
  k.slot = 'mag';
  const bend = light ? 0.52 : 0.68;
  k.side(arcProfile(47.6, 1.4, 26.6, 33.6, 0, bend), 2.5, light ? 'polymer' : 'parkerized', { bevel: 0.35 });
  for (const r of [28.4, 30.1, 31.8]) k.side(arcProfile(47.6, 1.4, r - 0.28, r + 0.28, 0.14, bend - 0.05), 2.85, light ? 'polymer' : 'steel', { bevel: 0.12 });
  k.side(arcProfile(47.6, 1.4, 26.3, 33.9, bend - 0.05, bend + 0.015), 2.9, 'steel', { bevel: 0.15 });
  k.slot = 'body';
}

function drawM4(k: Kit, suppressed: boolean): void {
  k.side([[0, 2], [20, 2], [20, 6.2], [2, 6.2], [0, 5.2]], 3.3, 'parkerized', { bevel: 0.4 });
  k.side([[1, 2.3], [20, 2.3], [19.4, -3.8], [11.4, -3.8], [10.6, -0.6], [3, -0.6], [1, 0.6]], 2.9, 'polymer', { bevel: 0.3 });
  k.block(8.4, 14, 3.4, 5.2, 0.35, 'brushed', 1.62, 0.06).side([[4.4, 3.4], [7, 3.4], [6, 5]], 0.9, 'steel', { x: 1.9, bevel: 0.1 });
  k.block(-0.8, 1.6, 5.4, 6.2, 3.8, 'steel', 0, 0.1);
  for (const [f, y] of [[2.4, 1.3], [18.6, 1.3], [8.4, 0.6]]) k.pin(-1.6, 1.6, f, y, 0.42, 'steel', 10);
  k.block(12.4, 13.6, 0.9, 2, 0.4, 'steel', -1.6, 0.08);
  k.side(gripShape(1.6, -0.2, 9.8, 3), 2.8, 'polymer', { bevel: 0.7 });
  for (let i = 0; i < 6; i++) k.block(-0.9 - i * 0.36, 1.9 - i * 0.36, -3 - i * 1, -2.65 - i, 2.95, 'rubber', 0, 0.05);
  k.guard(5.2, 11.2, -3.8, -0.4, 'polymer').side([[7.6, -0.5], [8.3, -0.5], [8.8, -2.9], [8.2, -3]], 0.6, 'steel', { bevel: 0.08 });
  // Tubo e coronha retrátil.
  k.tube(-19, 0.4, 4, 1.45, 'parkerized');
  k.side([[-3, 5.7], [-22, 5.7], [-22.6, -5.6], [-19.4, -5.6], [-14, 0.6], [-4, 1.6]], 2.9, 'polymer', { bevel: 0.45, hole: [[-17.4, 0.6], [-19.6, -2.8], [-20.4, -2.8], [-20.2, 1.4], [-17, 1.6]] });
  k.block(-23.4, -22.2, -5.6, 5.8, 3, 'rubber', 0, 0.35);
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
    // Alça de transporte com a mira traseira, e massa de mira na ponta do guarda-mão.
    k.side([[1, 6.4], [18.6, 6.4], [17.4, 9.1], [14, 10.6], [2, 11], [1, 9.8]], 1.7, 'parkerized', { bevel: 0.3, hole: [[4, 7.4], [15.4, 7.4], [14.6, 8.7], [13, 9.4], [4, 9.6]] });
    k.pin(-0.95, 0.95, 3.4, 10.2, 0.75, 'steel').block(2.4, 4.6, 10.9, 12, 1.2, 'steel', 0, 0.15);
    k.side([[40.6, 6.2], [42.2, 6.2], [41.9, 8.6], [40.9, 8.6]], 1.2, 'steel', { bevel: 0.15 });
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
    k.side([[11.7, 0], [18, 0], [18.3, -12.2], [12.1, -12.6]], 2.2, 'parkerized', { bevel: 0.3 });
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
    // Chassi com furo de polegar e apoio de rosto.
    k.side([[-29, 4.6], [-30, -8.2], [-25.6, -8.6], [-16.4, -4.8], [-9.6, -3.4], [-7.2, -11], [-2, -10.8], [-0.2, -3], [18, -2.8], [31, -2.2], [46, 0.2], [46.6, 2.8], [4, 3.2], [0, 2], [-9, 2.4], [-12, 5.4]], 4.4, body, { bevel: 1, hole: [[-16, 0.6], [-17, -2.2], [-8.6, -1.6], [-4.4, -0.6], [-7, 0.9]] });
    k.side([[-14, 5.2], [-27, 5], [-27, 6.6], [-15, 6.8]], 3.4, 'rubber', { bevel: 0.6 });
    for (const f of [22, 27, 32, 37]) k.side([[f, -1], [f + 2.8, -0.8], [f + 2.6, 0.7], [f + 0.2, 0.6]], 4.5, 'rubber', { bevel: 0.1 });
  }
  k.block(-31.4, -29.4, -8.4, 4.8, scout ? 3 : 3.8, 'rubber', 0, 0.6);
  // Caixa da culatra, cano pesado e freio de boca.
  k.tube(-2, 24, 4.4, 1.85, 'steel', { seg: 24 });
  k.block(8, 16, 4.4, 6, 1.2, 'brushed', 1.25, 0.1);
  k.lathe([[24, 0], [24, 1.5], [30, 1.35], [scout ? 74 : 86, 0.95], [scout ? 74 : 86, 0]], 4.4, 'steel', 0, 20);
  if (scout) k.lathe([[73, 0], [73, 1.05], [76, 1.05], [76, 0.5]], 4.4, 'steel');
  else {
    // Freio de boca retangular com três janelas de cada lado.
    k.block(84, 95, 2.3, 6.5, 3.7, 'parkerized', 0, 0.35);
    for (const f of [85.6, 88.4, 91.2]) for (const x of [-1.86, 1.86]) k.block(f, f + 1.8, 3.2, 5.6, 0.12, 'rubber', x, 0.02);
    k.lathe([[94.9, 0.5], [95.1, 0.5], [95.1, 0]], 4.4, 'rubber', 0, 12);
  }
  k.guard(1, 8, -6, -2.4, 'steel').side([[4, -2.6], [4.8, -2.6], [5.4, -5], [4.8, -5.1]], 0.7, 'brushed', { bevel: 0.1 });
  // Luneta: ocular, tubo, torres, sino e lentes.
  const y = scout ? 9.2 : 9.8;
  k.lathe([[-6, 0], [-6, 1.9], [-5.4, 2.25], [0, 2.25], [2, 1.55], [20, 1.55], [25, 2.75], [32, 2.85], [32.6, 2.6], [32.6, 2.2], [31, 2.2], [31, 0]], y, 'steel', 0, 26);
  k.lathe([[31.1, 0], [31.4, 1.2], [31.5, 2.2]], y, 'scopeGlass', 0, 26).lathe([[-6.15, 1.75], [-6.1, 0]], y, 'scopeGlass', 0, 24);
  for (const f of [4, 16]) k.block(f, f + 2.2, 5.6, y - 0.8, 2, 'steel').tube(f, f + 2.2, y, 1.9, 'steel');
  k.put(new THREE.CylinderGeometry(1.15, 1.25, 2, 16).translate(0, y + 2.3, -10.5), 'steel').pin(1.3, 3.4, 10.5, y, 1.15, 'steel', 16).pin(-3, -1.3, 10.5, y, 0.95, 'steel', 16);
  // Bipé recolhido.
  if (!scout) {
    k.block(43.4, 46.4, -1.6, 1, 3.4, 'steel');
    for (const x of [-1.9, 1.9]) k.tube(46, 68, 0.2, 0.55, 'steel', { x, end: 0.45, seg: 10 }).tube(66.5, 69, 0.2, 0.8, 'rubber', { x, seg: 10 });
  }
  k.slot = 'slide';
  k.pin(1.4, 5.6, 2.4, 3.8, 0.42, 'brushed').put(new THREE.SphereGeometry(1.05, 14, 10).translate(6, 3.4, -2.4), 'steel').tube(-3.4, 1, 4.4, 1.35, 'brushed');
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
  k.side([[-1.4, 0.3], [length - 0.8, 0], [length - 0.4, 2.2], [-1.4, 2.4]], 2.6, 'polymer', { bevel: 0.3 });
  if (usp) k.side(gripShape(-1.8, 1, 10.6, 2.2, 5), 2.9, 'polymer', { bevel: 0.6 });
  else k.side([[-1.8, 1], [3.6, 0.6], [3.1, -2.4], [2.6, -4.2], [2.4, -6.2], [1.5, -9.6], [-4, -9.4], [-2.6, -4]], 2.9, 'polymer', { bevel: 0.7 });
  for (let i = 0; i < 5; i++) k.block(-2 - i * 0.24, 2.4 - i * 0.24, -3 - i * 1.1, -2.6 - i * 1.1, 3, 'rubber', 0, 0.06);
  k.guard(3.2, 9.6, -3.4, 0.4, 'polymer', 1.3).side([[5.6, 0.2], [6.2, 0.2], [6.8, -2.3], [6.2, -2.4]], 0.7, usp ? 'steel' : 'polymer', { bevel: 0.1 });
  k.rail(10.4, length - 1.2, 0.05, 1.7, 'polymer', Math.PI);
  if (usp) {
    k.tube(length - 0.4, length + 2.4, 4, 0.75, 'steel');
    k.lathe([[length + 1.4, 0], [length + 1.4, 1.5], [length + 2, 1.7], [length + 18, 1.7], [length + 18.8, 1.45], [length + 18.8, 0.6], [length + 17, 0.55]], 4, 'polymer', 0, 24);
    for (const f of [length + 3, length + 4, length + 5]) k.lathe([[f, 1.7], [f + 0.1, 1.8], [f + 0.5, 1.8], [f + 0.6, 1.7]], 4, 'rubber', 0, 24);
  } else k.tube(length - 0.3, length + 0.5, 4, 0.72, 'brushed').tube(length - 0.2, length + 0.54, 4, 0.48, 'rubber');
  k.slot = 'slide';
  const c = usp ? 0.55 : 0.95;
  k.bar(-2, length, [[-1.45, 2.4], [1.45, 2.4], [1.45, 5.6 - c], [1.45 - c * 0.8, 5.6], [-1.45 + c * 0.8, 5.6], [-1.45, 5.6 - c]], 'steel', 0.18);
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

/** Rifle no canto inferior direito, cano convergindo para a mira, coronha fora do quadro. */
const RIFLE_VIEW: Pick<Spec, 'cadence' | 'burst' | 'turn'> = { cadence: 0.1, burst: 4, turn: [0.035, 0.1, 0] };
/** Pistola com os braços estendidos: os antebraços descem para os cantos e não tampam a arma. */
const PISTOL: Pick<Spec, 'right' | 'left' | 'cadence' | 'burst' | 'turn'> = {
  right: { at: [0, -5, -0.4], hold: 'grip', radius: 2.1, tilt: 0.28, arm: [0.3, -0.78, 0.56] },
  left: { at: [-0.4, -6.2, 0.2], hold: 'support', radius: 3.2, tilt: 0.28, arm: [-0.5, -0.74, 0.5] },
  cadence: 0.17, burst: 2, turn: [0.02, 0.02, 0],
};

const SPECS: Record<WeaponModelId, Spec> = {
  'AK-47': {
    draw: (k) => drawAk(k), muzzle: [3, 72], eject: [4.4, 16],
    right: { at: [0, -5.2, 3.6], hold: 'grip', radius: 2.1, tilt: 0.3 }, left: { at: [0, 1.6, 35], hold: 'fore', radius: 2.7 },
    sticker: { y: 2.2, f: 8.6, x: -1.72, width: 6.4 }, view: [0.14, -0.13, -0.34], kick: 1, flash: 1, ...RIFLE_VIEW,
  },
  'M4A1-S': {
    draw: (k) => drawM4(k, true), muzzle: [4, 75], eject: [4.4, 11],
    right: { at: [0, -5, 1.4], hold: 'grip', radius: 2, tilt: 0.3 }, left: { at: [0, 4, 33], hold: 'fore', radius: 2.9 },
    sticker: { y: 4.1, f: 9, x: -1.68, width: 6 }, view: [0.14, -0.136, -0.34], kick: 0.75, flash: 0.35, ...RIFLE_VIEW, cadence: 0.1,
  },
  M4A4: {
    draw: (k) => drawM4(k, false), muzzle: [4, 65], eject: [4.4, 11],
    right: { at: [0, -5, 1.4], hold: 'grip', radius: 2, tilt: 0.3 }, left: { at: [0, 4, 32], hold: 'fore', radius: 3.1 },
    sticker: { y: 4.1, f: 9, x: -1.68, width: 6 }, view: [0.14, -0.136, -0.34], kick: 0.85, flash: 0.95, ...RIFLE_VIEW, cadence: 0.09,
  },
  AWP: {
    draw: (k) => drawAwp(k, false), muzzle: [4.4, 96], eject: [5, 12],
    right: { at: [0, -5.6, -5], hold: 'grip', radius: 2.4, tilt: 0.22 }, left: { at: [0, -0.4, 34], hold: 'fore', radius: 3 },
    sticker: { y: 0.4, f: 13.4, x: -2.24, width: 8.4 }, view: [0.145, -0.146, -0.37], turn: [0.035, 0.1, 0], kick: 2.6, flash: 1.5, cadence: 1.4, burst: 1, scope: true, bolt: true,
  },
  'SSG 08': {
    draw: (k) => drawAwp(k, true), muzzle: [4.4, 77], eject: [5, 12],
    right: { at: [0, -5.6, -2.4], hold: 'grip', radius: 2.1, tilt: 0.1 }, left: { at: [0, 0.4, 32], hold: 'fore', radius: 2.4 },
    view: [0.145, -0.144, -0.36], turn: [0.035, 0.1, 0], kick: 1.8, flash: 1.1, cadence: 1.2, burst: 1, scope: true, bolt: true,
  },
  Galil: {
    draw: (k) => drawAk(k, true), muzzle: [3, 72], eject: [4.4, 16],
    right: { at: [0, -5.2, 3.6], hold: 'grip', radius: 2.1, tilt: 0.3 }, left: { at: [0, 1.6, 35], hold: 'fore', radius: 2.7 },
    view: [0.14, -0.13, -0.34], kick: 0.85, flash: 0.95, ...RIFLE_VIEW,
  },
  FAMAS: {
    draw: drawFamas, muzzle: [2.6, 45], eject: [3, -19],
    right: { at: [0, -5.4, 0], hold: 'grip', radius: 2.1, tilt: 0.25 }, left: { at: [0, 1.2, 16], hold: 'fore', radius: 2.9 },
    view: [0.11, -0.128, -0.36], kick: 0.8, flash: 0.95, ...RIFLE_VIEW,
  },
  MP9: {
    draw: drawMp9, muzzle: [3.4, 26], eject: [4, 6],
    right: { at: [0, -4.4, 2.6], hold: 'grip', radius: 2.1, tilt: 0.15 }, left: { at: [0, -2.6, 15], hold: 'grip', radius: 2, tilt: 0.05 },
    view: [0.1, -0.12, -0.34], turn: [0.03, 0.05, 0], kick: 0.5, flash: 0.8, cadence: 0.07, burst: 5,
  },
  'Desert Eagle': {
    draw: drawDeagle, muzzle: [4, 23], eject: [5, 5], ...PISTOL,
    sticker: { y: 1.2, f: 10.2, x: -1.54, width: 4 }, view: [0.068, -0.08, -0.26], kick: 2, flash: 1.25, cadence: 0.24,
  },
  'USP-S': { draw: (k) => drawPistol(k, 'usp'), muzzle: [4, 36], eject: [5, 6], ...PISTOL, view: [0.068, -0.078, -0.25], kick: 0.7, flash: 0.25 },
  'Glock-18': { draw: (k) => drawPistol(k, 'glock'), muzzle: [4, 17], eject: [5, 6], ...PISTOL, view: [0.068, -0.078, -0.25], kick: 0.6, flash: 0.8, cadence: 0.12, burst: 3 },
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
function sweep(points: THREE.Vector3[], radii: number[], { seg = 12, flat = 1, up = new THREE.Vector3(0, 1, 0), steps = 0, caps = true } = {}): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const n = steps || Math.max(8, points.length * 7);
  const radiusAt = (t: number) => {
    const x = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(x));
    return radii.length === 1 ? radii[0] : THREE.MathUtils.lerp(radii[i], radii[i + 1], x - i);
  };
  // Anéis: [centro, tangente, raio, quanto do anel já virou tampa].
  const rings: { c: THREE.Vector3; t: THREE.Vector3; r: number; cap: number }[] = [];
  const capSteps = caps ? 4 : 0;
  const start = curve.getPointAt(0);
  const startT = curve.getTangentAt(0);
  const end = curve.getPointAt(1);
  const endT = curve.getTangentAt(1);
  for (let k = capSteps; k >= 1; k--) {
    const phi = (k / capSteps) * (Math.PI / 2);
    const r0 = radiusAt(0);
    rings.push({ c: start.clone().addScaledVector(startT, -Math.sin(phi) * r0 * 0.85), t: startT, r: Math.cos(phi) * r0, cap: -Math.sin(phi) });
  }
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    rings.push({ c: curve.getPointAt(u), t: curve.getTangentAt(u), r: radiusAt(u), cap: 0 });
  }
  for (let k = 1; k <= capSteps; k++) {
    const phi = (k / capSteps) * (Math.PI / 2);
    const r1 = radiusAt(1);
    rings.push({ c: end.clone().addScaledVector(endT, Math.sin(phi) * r1 * 0.85), t: endT, r: Math.max(1e-3, Math.cos(phi) * r1), cap: Math.sin(phi) });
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
      radial.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(lift, Math.sin(a) * flat);
      position.push(ring.c.x + radial.x * ring.r, ring.c.y + radial.y * ring.r, ring.c.z + radial.z * ring.r);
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
  return geometry;
}

/** Bloco de cantos arredondados, orientado por uma base [largura, comprimento, espessura] e afinando na ponta de trás. */
function slab(center: THREE.Vector3, basis: [THREE.Vector3, THREE.Vector3, THREE.Vector3], size: [number, number, number], round: number, taper = 1): THREE.BufferGeometry {
  const geometry = new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.min(round, Math.min(...size) / 2.05));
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
function handGeometry(pose: HandPose, side: Side): ReturnType<Kit['build']> {
  const k = new Kit();
  const glove: MaterialKey = side === 'TR' ? 'gloveTR' : 'gloveCT';
  const pad: MaterialKey = side === 'TR' ? 'padTR' : 'padCT';
  const palmSkin: MaterialKey = side === 'TR' ? 'palmTR' : 'palmCT';
  const sleeve: MaterialKey = side === 'TR' ? 'sleeveTR' : 'sleeveCT';
  const cuff: MaterialKey = side === 'TR' ? 'cuffTR' : 'cuffCT';
  const { center, axis, palm, spin, radius, arm } = pose;
  const front = new THREE.Vector3().crossVectors(axis, palm).multiplyScalar(spin);
  const finger = 0.92;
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
    put(sweep(path, [r * 1.12, r * 1.08, r, r * 0.95, r * 0.86], { seg: 10, up: axis }), glove);
    // Placa de proteção no primeiro segmento, como as luvas do CS2.
    const a0 = path[1];
    const a1 = path[2];
    const along = a1.clone().sub(a0).normalize();
    const out = a0.clone().add(a1).multiplyScalar(0.5).sub(center).addScaledVector(axis, -s).normalize();
    const plate = a0.clone().add(a1).multiplyScalar(0.5).addScaledVector(out, r * 0.95);
    put(slab(plate, [axis.clone(), along, out], [1.45, Math.max(1, a0.distanceTo(a1) * 0.8), 0.42], 0.18), pad);
  });

  // Dorso e palma: um bloco que afina até o pulso.
  const backDir = front.clone().negate();
  const thick = palm.clone();
  const handCenter = local(ring + 0.95, -2.7, 0.05);
  put(slab(handCenter, [axis.clone(), backDir.clone().negate(), thick], [8.4, 8.2, 2.7], 1.1, 0.72), glove);
  // Palma reforçada por dentro e placa rígida de nós por fora.
  put(slab(local(ring - 0.25, -2.4, 0.05), [axis.clone(), backDir.clone().negate(), thick], [7.6, 6.6, 0.5], 0.24, 0.8), palmSkin);
  put(slab(local(ring + 2.25, -0.7, 0.05), [axis.clone(), backDir.clone().negate(), thick], [7.4, 2.9, 0.75], 0.34, 0.92), pad);
  put(slab(local(ring + 2.2, -3.6, 0.1), [axis.clone(), backDir.clone().negate(), thick], [5.4, 3.0, 0.55], 0.26, 0.85), pad);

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
  put(sweep(thumb, [1.55, 1.22, 1.05, 0.98, 0.88], { seg: 12, up: axis }), glove);

  // Pulso, punho da luva com velcro e manga tática até sair do quadro.
  const wrist = local(ring + 1.0, -6.6, -0.5);
  const elbow = wrist.clone().addScaledVector(arm, 44);
  const forearmUp = palm.clone().negate().addScaledVector(arm, palm.dot(arm)).normalize();
  const along = (d: number) => wrist.clone().addScaledVector(arm, d);
  put(sweep([wrist.clone().addScaledVector(arm, -2.5), along(1.5), along(5)], [2.55, 2.75, 3.0], { seg: 16, flat: 0.82, up: forearmUp }), glove);
  put(sweep([along(3.2), along(6.4)], [3.25, 3.3], { seg: 18, flat: 0.84, up: forearmUp, caps: false }), cuff);
  const strapCenter = along(4.8).addScaledVector(palm, 3.0 * 0.84 * 0.95);
  put(slab(strapCenter, [arm.clone().cross(palm).normalize(), arm.clone(), palm.clone()], [4.2, 2.6, 0.4], 0.16), pad);
  put(sweep([along(6.6), along(14), along(26), elbow], [3.55, 3.95, 4.6, 5.2], { seg: 20, flat: 0.86, up: forearmUp }), sleeve);
  // Bainha da manga e duas dobras do tecido.
  put(sweep([along(6.2), along(8)], [3.85, 3.9], { seg: 20, flat: 0.86, up: forearmUp, caps: false }), sleeve);
  for (const d of [15, 21]) put(sweep([along(d), along(d + 1.2)], [4.12 + (d - 15) * 0.05, 4.2 + (d - 15) * 0.05], { seg: 20, flat: 0.86, up: forearmUp, steps: 4 }), sleeve);
  return k.build();
}

// ─── Biblioteca ──────────────────────────────────────────────────────────────

export interface WeaponModelOptions {
  /** Lado das luvas em 1ª pessoa. Sem isso, só a arma. */
  hands?: Side;
  sticker?: WeaponSticker | null;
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
  private readonly geometry = new Map<WeaponModelId, ReturnType<Kit['build']>>();
  private readonly hands = new Map<string, ReturnType<typeof handGeometry>>();
  private readonly stickers = new Map<string, THREE.MeshStandardMaterial>();
  private readonly stickerPlane = new THREE.PlaneGeometry(1, 448 / 768).rotateY(-Math.PI / 2);
  private readonly flameMaterial = new THREE.SpriteMaterial({ map: createFlashTexture(64, 3), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: 0xffa040 });

  private parts(id: WeaponModelId) {
    let parts = this.geometry.get(id);
    if (!parts) {
      const kit = new Kit();
      SPECS[id].draw(kit);
      parts = kit.build();
      this.geometry.set(id, parts);
    }
    return parts;
  }

  private hand(id: WeaponModelId, grip: Grip, side: Side, mirror: boolean): THREE.Group {
    const key = [id, mirror ? 'left' : 'right', side].join('|');
    let parts = this.hands.get(key);
    if (!parts) {
      parts = handGeometry(handPose(grip, mirror), side);
      this.hands.set(key, parts);
    }
    const group = new THREE.Group();
    group.name = mirror ? 'left-hand' : 'right-hand';
    for (const p of parts) group.add(new THREE.Mesh(p.geometry, this.materials[p.material]));
    return group;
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

  create(id: WeaponModelId, { hands, sticker }: WeaponModelOptions = {}): Weapon3D {
    const spec = SPECS[id];
    const group = new THREE.Group();
    group.name = `weapon-${id}`;
    const slots = { body: new THREE.Group(), mag: new THREE.Group(), slide: new THREE.Group() };
    group.add(slots.body, slots.mag, slots.slide);
    for (const p of this.parts(id)) slots[p.slot].add(new THREE.Mesh(p.geometry, this.materials[p.material]));

    const leftHand = new THREE.Group();
    if (hands) {
      group.add(this.hand(id, spec.right, hands, false));
      if (spec.left) leftHand.add(this.hand(id, spec.left, hands, true));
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
    for (const parts of [...this.geometry.values(), ...this.hands.values()]) parts.forEach((p) => p.geometry.dispose());
    this.geometry.clear();
    this.hands.clear();
    this.stickerPlane.dispose();
    const textures = new Set<THREE.Texture>();
    for (const m of [...Object.values(this.materials), ...this.stickers.values(), this.flameMaterial]) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value);
      m.dispose();
    }
    textures.forEach((t) => t.dispose());
    this.stickers.clear();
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
}

interface Shell {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const bell = (t: number) => Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
const DRAW_SECONDS = 0.45;
const RELOAD_SECONDS = 2;
const INSPECT_SECONDS = 3.4;
const THROW_SECONDS = 0.75;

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
  private readonly flashLight = new THREE.PointLight(0xffb45e, 0, 3, 1.6);
  private readonly shellGeometry = new THREE.CylinderGeometry(0.0045, 0.0052, 0.034, 8);
  private readonly shells: Shell[];
  private key = '';
  private time = 0;
  private stride = 0;
  private kick = 0;
  private kickVelocity = 0;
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
    this.shells = Array.from({ length: 6 }, () => {
      const mesh = new THREE.Mesh(this.shellGeometry, library.materials.brass);
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
    });
    this.group.add(this.holder, this.flashLight);
  }

  /** Troca de arma com animação de saque. Repetir a mesma arma não faz nada. */
  equip(id: WeaponModelId, side: Side, sticker?: WeaponSticker | null): void {
    const key = `${id}|${side}|${sticker ? stickerKey(sticker) : ''}`;
    if (key === this.key) return;
    const sameWeapon = this.weapon?.id === id;
    this.key = key;
    this.holder.clear();
    this.weapon = this.library.create(id, { hands: side, sticker });
    this.weapon.muzzle.add(this.flash);
    this.holder.add(this.weapon.group);
    if (sameWeapon) return;
    this.drawn = 0;
    this.reloading = this.inspecting = this.throwing = this.bolt = 0;
  }

  fire(): void {
    if (!this.weapon) return;
    const { kick, flash, bolt } = weaponFeel(this.weapon.id);
    this.shots++;
    const side = Math.sin(this.shots * 2.3);
    this.kickVelocity += 9 * Math.min(1.8, 0.6 + kick * 0.5);
    this.roll += side * 0.03 * kick;
    this.punch.pitch += 0.0085 * kick;
    this.punch.yaw += side * 0.0032 * kick;
    this.reloading = this.inspecting = 0;
    this.flashLife = flash > 0 ? 1 : 0;
    this.flash.rotation.z = this.shots * 1.9;
    this.flash.scale.setScalar(0.1 + flash * 0.12);
    if (bolt) this.bolt = 1;
    else if (kick > 0) this.ejectShell();
  }

  private ejectShell(): void {
    const shell = this.shells[this.shots % this.shells.length];
    this.group.updateWorldMatrix(true, true);
    this.group.worldToLocal(this.weapon!.eject.getWorldPosition(shell.mesh.position));
    shell.mesh.visible = true;
    shell.life = 0.7;
    shell.velocity.set(0.9 + (this.shots % 3) * 0.2, 1.1 + (this.shots % 4) * 0.12, 0.15);
    shell.spin.set(14, 9 + (this.shots % 5), 21);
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
    this.stride += dt * (2 + input.speed * 9.5);
    this.drawn = Math.min(1, this.drawn + dt / DRAW_SECONDS);
    this.reloading = Math.max(0, this.reloading - dt / RELOAD_SECONDS);
    this.inspecting = Math.max(0, this.inspecting - dt / INSPECT_SECONDS);
    this.throwing = Math.max(0, this.throwing - dt / THROW_SECONDS);
    this.bolt = Math.max(0, this.bolt - dt / 1.15);

    // Mola do coice: sobe de uma vez e volta com leve passada do ponto.
    const step = Math.min(dt, 1 / 30);
    this.kickVelocity += (-this.kick * 260 - this.kickVelocity * 24) * step;
    this.kick += this.kickVelocity * step;
    this.roll = damp(this.roll, 0, 11, dt);
    this.punch.pitch = damp(this.punch.pitch, 0, 7, dt);
    this.punch.yaw = damp(this.punch.yaw, 0, 7, dt);
    this.sway.x = damp(this.sway.x, THREE.MathUtils.clamp(input.yawRate * 0.022, -0.05, 0.05), 9, dt);
    this.sway.y = damp(this.sway.y, THREE.MathUtils.clamp(input.pitchRate * 0.02, -0.03, 0.03), 9, dt);
    const wantsScope = Boolean(input.aiming && spec.scope && this.bolt < 0.15 && this.reloading <= 0);
    this.scope = damp(this.scope, wantsScope ? 1 : 0, wantsScope ? 14 : 18, dt);

    const breath = Math.sin(this.time * 1.7);
    const bob = input.speed;
    const [vx, vy, vz] = spec.view;
    const [tx, ty, tz] = spec.turn ?? [0, 0, 0];
    const drop = 1 - (1 - (1 - this.drawn) ** 3);
    const swing = this.throwing > 0 ? 1 - this.throwing : 0;
    const windup = bell(swing * 2.2) * (swing < 0.46 ? 1 : 0);
    const release = swing >= 0.46 ? (swing - 0.46) / 0.54 : 0;
    const load = this.reloading > 0 ? bell(1 - this.reloading) ** 0.5 : 0;
    const look = this.inspecting > 0 ? THREE.MathUtils.smoothstep(bell(1 - this.inspecting), 0, 0.55) : 0;

    this.holder.position.set(
      vx + Math.sin(this.stride) * 0.007 * bob - this.sway.x * 0.35 - this.scope * vx - look * 0.02,
      vy + breath * 0.0016 - Math.abs(Math.cos(this.stride)) * 0.009 * bob - drop * 0.2 + this.sway.y * 0.3 + this.scope * 0.045
        - load * 0.012 + windup * 0.07 - release * 0.3 + look * 0.012,
      vz + this.kick * 0.055 * Math.max(0.6, spec.kick * 0.55) + windup * 0.12 - release * 0.35 - look * 0.05,
    );
    this.holder.rotation.set(
      tx + this.kick * 0.06 * Math.max(0.6, spec.kick * 0.6) - drop * 0.7 + breath * 0.003 + load * 0.2 + this.sway.y * 0.7 + windup * 0.7 - release * 1.1 + look * 0.12,
      ty + 0.06 + this.sway.x * 1.1 + Math.sin(this.stride) * 0.01 * bob + look * 0.36 + load * 0.16,
      tz + this.roll + Math.sin(this.stride + 0.6) * 0.012 * bob - this.sway.x * 0.8 + load * 0.38 - look * 0.3,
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
    weapon.slide.position.z = spec.bolt ? pull * 0.075 : Math.max(0, Math.min(1, this.kick * 2.4)) * 0.032;
    weapon.slide.rotation.z = spec.bolt ? Math.min(1, pull * 2.5) * 0.6 : 0;
    if (weapon.flame) weapon.flame.scale.set(0.085 + Math.sin(this.time * 31) * 0.012, 0.13 + Math.sin(this.time * 23) * 0.025, 1);
    // Atrás da luneta a arma sai de cena; granada solta também.
    this.holder.visible = this.scope < 0.82 && release < 0.35;

    this.flashLife = Math.max(0, this.flashLife - dt / 0.055);
    this.flash.visible = this.flashLife > 0;
    this.flashMaterial.opacity = this.flashLife;
    this.flashLight.intensity = this.flashLife * 2.2 * spec.flash;
    if (this.flashLife > 0) {
      this.group.updateWorldMatrix(true, true);
      this.group.worldToLocal(weapon.muzzle.getWorldPosition(this.flashLight.position));
    }
    for (const shell of this.shells) {
      if (shell.life <= 0) continue;
      shell.life -= dt;
      shell.velocity.y -= 7 * dt;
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
