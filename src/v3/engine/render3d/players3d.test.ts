// Pegada do rifle no soldado de verdade: o esqueleto do operators.glb, a arma desenhada pelo mesmo código da cena.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseOpenModel } from './openModels.ts';
import { bandColor, ClubWear } from './clubKit.ts';
import { createLightUniforms } from './environment.ts';
import { MAP_THEMES } from './mapThemes.ts';
import { BANDED, bakeCharge, LOOKS, PlayerModels, PlayerRig, SOLDIER_TRIANGLES, SoldierBody, uniformMaterial, wardrobeOf } from './players3d.ts';
import type { BodyPose } from './players3d.ts';
import { drawWeapon, weaponGrip, WeaponLibrary } from './weapons3d.ts';
import type { WeaponModelId } from './weapons3d.ts';

const PUBLIC = new URL('../../../../public/', import.meta.url);
const bytes = (name: string): ArrayBuffer => {
  const file = readFileSync(new URL(name, PUBLIC));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};

/** GLB sem materiais: em node não há quem decodifique a foto embutida, e aqui só importa o esqueleto. */
function withoutMaterials(glb: ArrayBuffer): ArrayBuffer {
  const length = new DataView(glb).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length)));
  for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  const out = glb.slice(0);
  new Uint8Array(out, 20, length).set(new TextEncoder().encode(JSON.stringify(doc).padEnd(length)));
  return out;
}

const gltf = parseOpenModel(withoutMaterials(bytes('models/characters/operators.glb')));

/** Biblioteca de mentira: a malha da arma é a de verdade, sem fotos nem materiais. */
const library = {
  create(id: WeaponModelId) {
    const group = new THREE.Group();
    for (const part of drawWeapon(id)) group.add(new THREE.Mesh(part.geometry));
    const muzzle = new THREE.Object3D();
    group.add(muzzle);
    return { group, muzzle };
  },
};

async function soldierWith(id: WeaponModelId, charge: THREE.BufferGeometry | null = null) {
  const material = new THREE.MeshStandardMaterial();
  const pair = [material, material];
  const body = new SoldierBody({ gltf: await gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as never);
  const geometry = new THREE.BufferGeometry();
  const side = { torso: geometry, head: geometry, leg: geometry };
  const rig = new PlayerRig({ TR: side, CT: side } as never, material, library as never, { TR: pair, CT: pair } as never, 1, { geometry: charge, material });
  rig.setSide('TR');
  rig.adopt(body);
  rig.setWeapon(id);
  body.desync(0.37);
  const scene = new THREE.Group().add(rig.group);
  rig.group.position.set(3, 0, -2);
  rig.group.rotation.y = 0.8;
  return { body, rig, scene };
}

const RIFLES: WeaponModelId[] = ['AK-47', 'M4A1-S', 'AWP'];
const POSES = [0, 1].flatMap((crouch) => [-0.4, 0, 0.4].map((pitch) => ({ crouch, pitch })));
const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
/** Meio da palma: o osso da mão aponta para os dedos em +Y, em centímetros. */
const palmOf = (hand: THREE.Object3D) => hand.localToWorld(new THREE.Vector3(0, 8.2, 0));

describe('rifle no ombro', () => {
  for (const id of RIFLES) {
    it(`${id}: coronha no ombro, mão esquerda no guarda-mão e braços abertos`, async () => {
      const { body, rig, scene } = await soldierWith(id);
      const hand = (rig as unknown as { hand: THREE.Group }).hand;
      const butt = (rig as unknown as { butt: [number, number, number] }).butt;
      const grip = weaponGrip(id);
      for (const { crouch, pitch } of POSES) {
        for (let i = 0; i < 20; i++) rig.update(1 / 60, 0, pitch, true, 0, { crouch, strafe: 0 });
        scene.updateMatrixWorld(true);
        const label = `${id} agachado=${crouch} pitch=${pitch}`;
        const [left, right] = [at(body.left.hand), at(body.right.hand)];
        // Antes deste lote as mãos ficavam coladas no peito: 14 cm entre os pulsos na AK em pé.
        expect(left.distanceTo(right), label).toBeGreaterThanOrEqual(0.22);
        // Quem encosta no guarda-mão é a palma, 8 cm à frente do pulso.
        expect(palmOf(body.left.hand).distanceTo(hand.localToWorld(new THREE.Vector3(...grip.left!))), label).toBeLessThanOrEqual(0.1);
        expect(hand.localToWorld(new THREE.Vector3(...butt)).distanceTo(at(body.right.upper)), label).toBeLessThanOrEqual(0.12);
        for (const arm of [body.left, body.right]) {
          const [a, b, c] = [at(arm.upper), at(arm.lower), at(arm.hand)];
          expect(a.distanceTo(c), label).toBeLessThanOrEqual(body.reach + 1e-3);
          // O osso não estica: antebraço e braço mantêm o comprimento.
          expect(a.distanceTo(b) + b.distanceTo(c), label).toBeCloseTo(body.reach, 3);
        }
        // O cano aponta para onde ele olha, e sai à frente do peito.
        const barrel = new THREE.Vector3(0, 0, -1).transformDirection(hand.matrixWorld);
        const look = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).transformDirection(rig.group.matrixWorld);
        expect(barrel.angleTo(look), label).toBeLessThan(0.05);
        const front = rig.group.worldToLocal(hand.localToWorld(new THREE.Vector3(0, 0, grip.left![2])));
        expect(front.z, label).toBeGreaterThan(0.35);
      }
    });
  }
});

describe('pistola e submetralhadora na mão', () => {
  for (const id of ['Glock-18', 'USP-S', 'Desert Eagle', 'MP9'] as const) {
    it(`${id}: as mãos fecham no punho com o cotovelo dobrado, e o tiro empurra a arma`, async () => {
      const { body, rig, scene } = await soldierWith(id);
      const hand = (rig as unknown as { hand: THREE.Group }).hand;
      const step = (frames: number, pitch = 0, crouch = 0) => {
        for (let i = 0; i < frames; i++) rig.update(1 / 60, 0, pitch, true, 0, { crouch, strafe: 0 });
        scene.updateMatrixWorld(true);
      };
      const grip = weaponGrip(id);
      const gap = (arm: { hand: THREE.Object3D }, spot: readonly number[]) => hand.worldToLocal(palmOf(arm.hand)).distanceTo(new THREE.Vector3(...spot));
      for (const { crouch, pitch } of POSES) {
        step(20, pitch, crouch);
        const label = `${id} agachado=${crouch} pitch=${pitch}`;
        // A arma ficava onde o braço não chegava: até 8 cm à frente do punho fechado, com os dois cotovelos travados.
        expect(gap(body.right, grip.right), label).toBeLessThan(0.045);
        expect(gap(body.left, id === 'MP9' ? grip.left! : grip.right), label).toBeLessThan(0.065);
        for (const arm of [body.left, body.right]) expect(at(arm.upper).distanceTo(at(arm.hand)) / body.reach, label).toBeLessThan(0.98);
      }
      step(30);
      const still = at(hand);
      rig.shoot();
      let pushed = 0;
      for (let i = 0; i < 12; i++) {
        step(1);
        pushed = Math.max(pushed, at(hand).distanceTo(still));
      }
      expect(pushed).toBeGreaterThan(0.012);
      step(60);
      expect(at(hand).distanceTo(still)).toBeLessThan(0.01);
    });
  }
});

describe('armas da cena', () => {
  const light = createLightUniforms(null, MAP_THEMES.de_dust2);

  it('o metal é mais escuro na mão dos outros do que na primeira pessoa', () => {
    const [theirs, mine] = [new WeaponLibrary(), new WeaponLibrary()];
    expect(new PlayerModels(light, theirs)).toBeDefined();
    const shine = ({ materials }: WeaponLibrary) => {
      const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
      const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader, fragmentShader };
      materials.gun.onBeforeCompile(shader as never, null as never);
      return shader.uniforms.uMetal.value;
    };
    expect(shine(theirs)).toBeLessThan(shine(mine) * 0.6);
  });

  it('a manga em primeira pessoa é a camisa do boneco com a faixa do clube que está naquele lado', () => {
    const library = new WeaponLibrary();
    const models = new PlayerModels(light, library);
    const club = (tag: string, primaryColor: string) => ({ tag, primaryColor, secondaryColor: primaryColor, accentColor: primaryColor });
    const [home, rival] = [club('EU', '#ff2a2a'), club('ELE', '#22c55e')];
    const { sleeveTR, sleeveCT } = library.materials as unknown as Record<string, { color: THREE.Color; pad: THREE.Color }>;
    models.clubs.dress({ home, rival }, 'TR');
    library.dressSleeve('TR', ...models.sleeveOf('TR', 3));
    library.dressSleeve('CT', ...models.sleeveOf('CT', 6));
    expect([sleeveTR.color, sleeveCT.color].map((c) => c.getHex())).toEqual([LOOKS.TR[3].top, LOOKS.CT[1].top]);
    expect([sleeveTR.pad, sleeveCT.pad]).toEqual([bandColor(home, BANDED), bandColor(rival, BANDED)]);
    // Depois do intervalo, o mesmo jogador está de CT e leva a cor com ele.
    models.clubs.dress({ home, rival }, 'CT');
    library.dressSleeve('CT', ...models.sleeveOf('CT', 3));
    expect(sleeveCT.color.getHex()).toBe(LOOKS.CT[3].top);
    expect(sleeveCT.pad).toEqual(bandColor(home, BANDED));
  });
});

describe('roupa dos dez', () => {
  const material = new THREE.MeshStandardMaterial();
  const pair = [material, material];
  const dressed = async (look: number) => new SoldierBody({ gltf: await gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as never, 0.5, look);
  const meshOf = (body: SoldierBody) => body.root.getObjectByName('corpo') as THREE.SkinnedMesh;
  const triangles = (g: THREE.BufferGeometry) => g.index!.count / 3;

  it(`cada soldado cabe em ${SOLDIER_TRIANGLES} triângulos de perto e num terço disso de longe`, async () => {
    const { near, far } = wardrobeOf(await gltf);
    for (const side of ['TR', 'CT'] as const) {
      near[side].forEach((g, i) => {
        expect(triangles(g), `${side} ${i}`).toBeLessThanOrEqual(SOLDIER_TRIANGLES);
        expect(triangles(far[side][i]), `${side} ${i} de longe`).toBeLessThan(triangles(g) * 0.36);
      });
    }
  });

  it('cada um tem uma peça que nenhum companheiro usa, e só o TR anda sem capacete', () => {
    for (const looks of Object.values(LOOKS)) for (const l of looks) {
      const others = looks.filter((x) => x !== l).flatMap((x) => x.wear);
      expect(l.wear.some((piece) => !others.includes(piece)), JSON.stringify(l)).toBe(true);
    }
    expect(LOOKS.CT.every((l) => l.body.startsWith('CT'))).toBe(true);
    expect(LOOKS.TR.every((l) => l.body.startsWith('TR'))).toBe(true);
  });

  it('de longe a cor separa os times: camisa, calça e colete quentes no TR, frios no CT', () => {
    const warmth = (hex: number) => { const c = new THREE.Color(hex); return Math.log(c.r / c.b); };
    for (const l of LOOKS.TR) for (const hex of [l.top, l.pants, l.gear]) expect(warmth(hex)).toBeGreaterThan(0.35);
    for (const l of LOOKS.CT) for (const hex of [l.top, l.pants, l.gear]) expect(warmth(hex)).toBeLessThan(-0.35);
  });

  it('em cada roupa a camisa é clara e o colete escuro, e a calça não se confunde com a camisa', () => {
    const light = (hex: number) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
    const times = (a: number, b: number) => Math.max(light(a) / light(b), light(b) / light(a));
    for (const l of Object.values(LOOKS).flat()) {
      expect(times(l.top, l.pants), JSON.stringify(l)).toBeGreaterThan(1.8);
      // O moletom (TR2) não tem colete: por cima dele vai só a armação de fitas, quase preta em todos.
      if (l.body !== 'TR2') expect(light(l.top) / light(l.gear), JSON.stringify(l)).toBeGreaterThan(2.5);
      if (l.body.startsWith('CT')) expect(light(l.helmet) / light(l.hood), JSON.stringify(l)).toBeGreaterThan(1.6);
    }
  });

  // O encaixe é por trecho de texto do three: numa versão nova dele, um trecho que muda de nome tira a tinta sem avisar.
  it('a faixa, o escudo, o contorno e o piso de luz entram no shader', () => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    uniformMaterial(new THREE.MeshStandardMaterial(), LOOKS.CT[0], 'CT', createLightUniforms(null, MAP_THEMES.de_dust2), new ClubWear().sides.CT[0])
      .onBeforeCompile(shader as never, null as never);
    for (const line of ['*= uDye[0]', 'uClub / CLOTH_GREY', 'texture2D(uCrest, sewn)', 'totalEmissiveRadiance += uRim', 'reflectedLight.indirectDiffuse += diffuseColor.rgb']) expect(shader.fragmentShader).toContain(line);
    expect(shader.uniforms).toMatchObject({ uClub: {}, uCrest: {}, uDye: {} });
  });

  it('é um desenho só por jogador, e longe troca pela malha leve', async () => {
    const body = await dressed(2);
    const { near, far } = wardrobeOf(await gltf);
    body.setSide('CT');
    const visible: THREE.Object3D[] = [];
    body.root.traverse((o) => { if (o instanceof THREE.Mesh && o.visible) visible.push(o); });
    expect(visible).toEqual([meshOf(body)]);
    expect(meshOf(body).geometry).toBe(near.CT[2]);
    body.setFar(true);
    expect(meshOf(body).geometry).toBe(far.CT[2]);
    body.setSide('TR');
    expect(meshOf(body).geometry).toBe(far.TR[2]);
    body.setFar(false);
    expect(meshOf(body).geometry).toBe(near.TR[2]);
  });

  it('a mochila segue as costas quando ele agacha e olha para baixo', async () => {
    const body = await dressed(1);
    new THREE.Group().add(body.root);
    const mesh = meshOf(body);
    const bare = (await gltf).scene.getObjectByName('TR2') as THREE.SkinnedMesh;
    const chest = body.root.getObjectByName('mixamorigSpine2')!;
    // Primeiro vértice das peças: os índices delas vêm depois dos do corpo.
    const vertex = mesh.geometry.index!.getX(bare.geometry.index!.count);
    const gap = () => {
      body.root.updateMatrixWorld(true);
      mesh.skeleton.update();
      const p = mesh.localToWorld(mesh.applyBoneTransform(vertex, new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), vertex)));
      return p.distanceTo(at(chest));
    };
    body.update(1 / 60, 0, 0, true);
    const standing = gap();
    for (let i = 0; i < 10; i++) body.update(1 / 60, 0, -0.5, true, { crouch: 1, strafe: 0 });
    expect(Math.abs(gap() - standing)).toBeLessThan(0.03);
  });
});

describe('mãos na bomba', () => {
  it('plantando, as duas mãos descem até o chão à frente e a arma some da mão', async () => {
    const material = new THREE.MeshStandardMaterial();
    const pair = [material, material];
    const body = new SoldierBody({ gltf: await gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as never);
    const geometry = new THREE.BufferGeometry();
    const side = { torso: geometry, head: geometry, leg: geometry };
    const rig = new PlayerRig({ TR: side, CT: side } as never, material, library as never, { TR: pair, CT: pair } as never);
    rig.setSide('TR');
    rig.adopt(body);
    rig.setWeapon('AK-47');
    const scene = new THREE.Group().add(rig.group);
    for (let i = 0; i < 30; i++) rig.update(1 / 60, 0, 0, true, 0, { crouch: 1, strafe: 0, hands: true });
    scene.updateMatrixWorld(true);
    for (const arm of [body.left, body.right]) {
      const wrist = rig.group.worldToLocal(at(arm.hand));
      expect(wrist.y).toBeLessThan(0.2);
      expect(wrist.z).toBeGreaterThan(0.25);
    }
    expect(rig.muzzle(new THREE.Vector3())).toBeNull();
    // Levantou: a arma volta quando ele já está quase de pé.
    for (let i = 0; i < 15; i++) rig.update(1 / 60, 0, 0, true, 0, { crouch: 0, strafe: 0 });
    expect((rig as unknown as { hand: THREE.Group }).hand.visible).toBe(true);
  });

  it('quem leva a C4 a mostra nas costas; plantando, ela vai para o chão embaixo das mãos', async () => {
    const charge = bakeCharge((await parseOpenModel(bytes('models/props/c4.glb'))).scene);
    expect(charge.getAttribute('color').count).toBe(charge.getAttribute('position').count);
    expect(charge.getAttribute('position').count / 3).toBeLessThan(2000);
    const { rig, body, scene } = await soldierWith('AK-47', charge);
    const step = (seconds: number, pose: Partial<BodyPose>) => {
      for (let t = 0; t < seconds; t += 1 / 60) rig.update(1 / 60, 0, 0, true, 0, { crouch: 0, strafe: 0, ...pose });
      scene.updateMatrixWorld(true);
      return (rig as unknown as { worn: THREE.Mesh }).worn;
    };
    const local = (o: THREE.Object3D) => rig.group.worldToLocal(at(o));
    const worn = step(0.3, { c4: true });
    expect(worn.visible).toBe(true);
    expect(local(worn).z).toBeLessThan(-0.08);
    expect(local(worn).y).toBeGreaterThan(0.8);
    step(0.7, { c4: true, hands: true, crouch: 1 });
    const laid = local(worn);
    expect(laid.y).toBeCloseTo(0, 2);
    expect(laid.z).toBeCloseTo(0.45, 2);
    for (const arm of [body.left, body.right]) {
      const palm = rig.group.worldToLocal(palmOf(arm.hand));
      expect(Math.hypot(palm.x - laid.x, palm.z - laid.z)).toBeLessThan(0.2);
      expect(palm.y).toBeLessThan(0.25);
    }
    // Plantou, soltou ou morreu: sai do corpo.
    expect(step(0.1, {}).visible).toBe(false);
  });
});
