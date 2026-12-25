// Biblioteca: geometria, materiais e montagem de cada arma, com ou sem mãos.
import * as THREE from 'three';
import type { Side } from '../../../types.ts';
import { cosmeticsKey } from '../cosmeticSkins.ts';
import type { ViewmodelCosmetics } from '../cosmeticSkins.ts';
import { createStickerMaterial, stickerKey } from '../stickers.ts';
import type { WeaponSticker } from '../stickers.ts';
import { weaponParts } from '../weaponModels.ts';
import { ARSENAL } from './draws.ts';
import type { ArsenalId } from './draws.ts';
import { FlameMaterial, flamePlane } from './flame.ts';
import { GloveMaterial } from './glove.ts';
import { GRIPS, holdMatrix } from './grips.ts';
import type { Grips } from './grips.ts';
import { HandRig } from './handRig.ts';
import type { HandPose } from './hand.ts';
import { Kit, SLOTS } from './kit.ts';
import type { ArsenalPart, PartMaterial, Slot } from './kit.ts';
import { POSES } from './poses.ts';
import { SPECS } from './specs.ts';
import type { WeaponModelId } from './specs.ts';
import { ArsenalMaterial } from './surface.ts';

export type MaterialKey = PartMaterial | 'brass' | 'gloveTR' | 'gloveCT' | 'sleeveTR' | 'sleeveCT';

/** Vidro: o meio é quase transparente, a borda escurece e o brilho continua opaco. */
function createGlass(): THREE.MeshStandardMaterial {
  const glass = new THREE.MeshStandardMaterial({ color: 0x6f8458, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.2, depthWrite: false });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
      float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5);
      diffuseColor.a = saturate(diffuseColor.a + rim * 0.55 + max(shine.r, max(shine.g, shine.b)) * 1.6);
      #include <opaque_fragment>`);
  };
  return glass;
}

function createMaterials(): Record<MaterialKey, THREE.MeshStandardMaterial> {
  return {
    // Branco, 1 e 1: a paleta multiplica por cima.
    gun: new ArsenalMaterial({ color: 0xffffff, metalness: 1, roughness: 1 }),
    // Lente escura com leve revestimento azul: quem ilumina é o reflexo do céu.
    scopeGlass: new THREE.MeshStandardMaterial({ color: 0x1a2f3d, metalness: 1, roughness: 0.04, emissive: 0x081820, emissiveIntensity: 0.4 }),
    bottle: createGlass(),
    blade: new ArsenalMaterial({ color: 0x4c5056, metalness: 1, roughness: 0.34 }, { layer: 'brushed', relief: 0.35, tile: 5, wear: 0.5 }),
    handle: new ArsenalMaterial({ color: 0x232427, metalness: 0, roughness: 0.78 }, { layer: 'stipple', relief: 0.9, tile: 3, wear: 0.4 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x1a0301, metalness: 0, roughness: 0.4, emissive: 0xff1c08, emissiveIntensity: 1.5 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xcfa24b, metalness: 0.95, roughness: 0.32 }),
    // Luvas e mangas da mesma roupa do boneco: camisa verde-escura no TR, uniforme preto no CT.
    gloveTR: new GloveMaterial({ color: 0x57493a, metalness: 0, roughness: 0.86 }, { pad: 0x17181a, trim: 0xb9812f, palm: 0x2f261d, layer: 'knit', relief: 1.1, tile: 2.4 }),
    gloveCT: new GloveMaterial({ color: 0x35332f, metalness: 0, roughness: 0.86 }, { pad: 0x121315, trim: 0x74808c, palm: 0x1c1b1a, layer: 'knit', relief: 1.1, tile: 2.4 }),
    sleeveTR: new GloveMaterial({ color: 0x343a2b, metalness: 0, roughness: 0.93 }, { pad: 0x17181a, trim: 0x5b6350, palm: 0x2f261d, layer: 'ripstop', relief: 1.1, tile: 3 }),
    sleeveCT: new GloveMaterial({ color: 0x2b2b2d, metalness: 0, roughness: 0.93 }, { pad: 0x121315, trim: 0x4e5358, palm: 0x1c1b1a, layer: 'ripstop', relief: 1.1, tile: 3 }),
  };
}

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
  /** Todas as partes móveis, pelo nome. */
  slots: Record<Slot, THREE.Group>;
  leftHand: THREE.Group;
  /** Mãos com esqueleto, só em 1ª pessoa. */
  hands: { right: HandRig; left: HandRig } | null;
  /** Na ponta do cano. */
  muzzle: THREE.Object3D;
  eject: THREE.Object3D;
  /** Chama do pano do molotov. */
  flame: THREE.Object3D | null;
  sticker: THREE.Mesh | null;
}

/** Desenho de quem está na mão: a faca comprada é a karambit. */
export const drawingOf = (id: WeaponModelId, cosmetics?: ViewmodelCosmetics | null): ArsenalId => (id === 'KNIFE' && cosmetics?.knife ? 'KARAMBIT' : id);

function draw(id: ArsenalId, fine: boolean): ArsenalPart[] {
  const kit = new Kit(fine);
  ARSENAL[id](kit);
  return kit.build();
}

/** Geometria de uma arma, sem mãos, na versão que os outros jogadores carregam. */
export const drawWeapon = (id: WeaponModelId): ArsenalPart[] => draw(id, false);

/** Lugar e dedos de cada pegada: matriz da mão na arma, em metros. */
export function gripOf(id: ArsenalId, name: keyof Grips, left: boolean): { matrix: THREE.Matrix4; pose: HandPose } | null {
  const hold = (GRIPS as Record<string, Grips | undefined>)[id]?.[name];
  const pose = POSES[id]?.[name];
  if (!hold || !pose) return null;
  const matrix = holdMatrix(hold, left);
  matrix.elements[12] *= 0.01;
  matrix.elements[13] *= 0.01;
  matrix.elements[14] *= 0.01;
  // Tira o espelho da esquerda: ele mora dentro do HandRig.
  if (left) for (let i = 0; i < 3; i++) matrix.elements[i] *= -1;
  return { matrix, pose };
}

/** Guarda geometrias e materiais compartilhados entre a arma na mão e as dos outros jogadores. */
export class WeaponLibrary {
  readonly materials = createMaterials();
  private readonly geometry = new Map<string, ArsenalPart[]>();
  /** Geometria síncrona trocada pelo .glb que chegou depois: ainda pode estar em cena. */
  private readonly retired: ArsenalPart[][] = [];
  private readonly stickers = new Map<string, THREE.MeshStandardMaterial>();
  /** Luvas e faca pintadas: clones, para a tinta nunca passar para a arma dos outros. */
  private readonly skins = new Map<string, THREE.MeshStandardMaterial>();
  private readonly stickerPlane = new THREE.PlaneGeometry(1, 448 / 768).rotateY(-Math.PI / 2);
  private readonly flameMaterial = new FlameMaterial();
  private readonly flamePlane = flamePlane();

  /** O .glb quando já baixou; antes disso, a mesma peça desenhada na hora. */
  private parts(id: ArsenalId, fine: boolean): ArsenalPart[] {
    const key = `${id}|${fine}`;
    const model = weaponParts(id, fine);
    const old = this.geometry.get(key);
    if (old && (!model || old === model)) return old;
    if (old) this.retired.push(old);
    const parts = model ?? draw(id, fine);
    this.geometry.set(key, parts);
    return parts;
  }

  /** Tudo que recebe reflexo e luz da cena de 1ª pessoa. */
  surfaces(): THREE.MeshStandardMaterial[] {
    return [...Object.values(this.materials), ...this.skins.values()];
  }

  private painted(key: MaterialKey, id: string, paint: (m: THREE.MeshStandardMaterial) => void): THREE.MeshStandardMaterial {
    const name = `${key}|${id}`;
    let material = this.skins.get(name);
    if (!material) {
      material = this.materials[key].clone();
      paint(material);
      this.skins.set(name, material);
    }
    return material;
  }

  private surface(key: MaterialKey, cosmetics?: ViewmodelCosmetics | null): THREE.MeshStandardMaterial {
    const { knife, glove } = cosmetics ?? {};
    const id = cosmeticsKey(cosmetics);
    if (knife && (key === 'blade' || key === 'handle')) {
      return this.painted(key, id, (m) => {
        m.color.set(knife[key]);
        if (key === 'blade') { m.metalness = knife.metalness; m.roughness = knife.roughness; }
      });
    }
    if (glove && (key === 'gloveTR' || key === 'gloveCT')) {
      return this.painted(key, id, (m) => {
        m.color.set(glove.main);
        if (m instanceof GloveMaterial) { m.pad.set(glove.pad); m.trim.set(glove.trim); m.palm.set(glove.pad); }
      });
    }
    return this.materials[key];
  }

  /** Na mão dos outros a arma é silhueta: com o metal claro da primeira pessoa ela some na frente do concreto. */
  darken(): void {
    (this.materials.gun as ArsenalMaterial).metal.value = 0.45;
  }

  /** A manga de quem está na câmera: o pano da camisa dele e a faixa na cor do clube. */
  dressSleeve(side: Side, shirt: number, club: THREE.Color): void {
    const sleeve = this.materials[`sleeve${side}`] as GloveMaterial;
    sleeve.color.set(shirt);
    sleeve.pad.copy(club);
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
    const drawing = drawingOf(id, cosmetics);
    const group = new THREE.Group();
    group.name = `weapon-${id}`;
    const slots = Object.fromEntries(SLOTS.map((slot) => [slot, new THREE.Group()])) as Record<Slot, THREE.Group>;
    group.add(...Object.values(slots));
    for (const p of this.parts(drawing, Boolean(hands))) {
      const mesh = new THREE.Mesh(p.geometry, this.surface(p.material, cosmetics));
      if (p.material === 'bottle') mesh.renderOrder = 2;
      slots[p.slot].add(mesh);
    }

    const leftHand = new THREE.Group();
    let pair: Weapon3D['hands'] = null;
    if (hands) {
      const [glove, sleeve] = [this.surface(`glove${hands}`, cosmetics), this.surface(`sleeve${hands}`)];
      pair = { right: new HandRig(glove, sleeve, false), left: new HandRig(glove, sleeve, true) };
      for (const [name, rig] of [['right', pair.right], ['left', pair.left]] as const) {
        const grip = gripOf(drawing, name, rig.left);
        if (!grip) { rig.group.visible = false; continue; }
        rig.group.position.setFromMatrixPosition(grip.matrix);
        rig.group.quaternion.setFromRotationMatrix(grip.matrix);
        rig.pose(grip.pose);
      }
      group.add(pair.right.group);
      leftHand.add(pair.left.group);
    }
    group.add(leftHand);

    let decal: THREE.Mesh | null = null;
    if (sticker && spec.sticker) {
      const { x, y, f, width, tilt = 0 } = spec.sticker;
      decal = new THREE.Mesh(this.stickerPlane, this.stickerMaterial(sticker));
      decal.name = 'sticker';
      decal.position.set((x - 0.04) / 100, y / 100, -f / 100);
      decal.scale.setScalar(width / 100);
      decal.rotation.x = tilt;
      decal.renderOrder = 1;
      slots.body.add(decal);
    }

    const anchor = ([y, f]: [number, number], x = 0) => {
      const object = new THREE.Object3D();
      object.position.set(x / 100, y / 100, -f / 100);
      group.add(object);
      return object;
    };
    let flame: THREE.Mesh | null = null;
    if (id === 'GRENADE_MOLOTOV') {
      flame = new THREE.Mesh(this.flamePlane, this.flameMaterial);
      flame.position.set(0, 0.113, 0.014);
      flame.renderOrder = 3;
      flame.onBeforeRender = () => { this.flameMaterial.uniforms.time.value = performance.now() / 1000; };
      group.add(flame);
    }
    return { id, group, body: slots.body, mag: slots.mag, slide: slots.slide, slots, leftHand, hands: pair, muzzle: anchor(spec.muzzle), eject: anchor(spec.eject ?? [0, 0], 1.8), flame, sticker: decal };
  }

  dispose(): void {
    for (const parts of [...this.geometry.values(), ...this.retired]) parts.forEach((p) => p.geometry.dispose());
    this.geometry.clear();
    this.retired.length = 0;
    this.stickerPlane.dispose();
    this.flamePlane.dispose();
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
