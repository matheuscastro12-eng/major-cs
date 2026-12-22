// Monta public/models/characters/operators.glb: os dois operadores (TR e CT) no esqueleto do Soldier.glb.
// Fonte: Microsoft Rocketbox (MIT), https://github.com/microsoft/Microsoft-Rocketbox
// Uso: node scripts/build-operators.mjs <pasta com Police_Male_02/ e Male_Adult_05/>
//   (em cada pasta, o Export/*.fbx e os Textures/*.tga do avatar)
//
// O corpo é posto na pose de repouso do Soldier e ganha os ossos dele, então os clipes Idle, Walk e Run valem sem ajuste.
// Os dedos já saem fechados e sem osso: são 40 ossos a menos por jogador para animar.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { prune, dedup, resample } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const source = process.argv[2];
if (!source) throw new Error('Diga a pasta dos avatares.');
const BASE = 'public/models/characters/Soldier.glb';
const OUT = 'public/models/characters/operators.glb';

// Cada parte: avatar, material da fonte, prefixo da textura e o quadrado dela no atlas [x, y, lado].
const [SWAT, CIVIL] = ['Police_Male_02', 'Male_Adult_05'];
const ATLAS = [2048, 1024];
const OPERATORS = {
  CT: [
    { avatar: SWAT, part: 'm158_body', at: [0, 0, 1024] }, { avatar: SWAT, part: 'm158_head', at: [1024, 0, 512] },
    { avatar: SWAT, part: 'm158_helmet', at: [1536, 0, 512] }, { avatar: SWAT, part: 'm158_equipment', at: [1024, 512, 512] },
    { avatar: SWAT, part: 'm158_pistol', at: [1536, 512, 512] },
  ],
  TR: [
    { avatar: CIVIL, part: 'm009_body', at: [0, 0, 1024] }, { avatar: SWAT, part: 'm158_head', at: [1024, 0, 512] },
    { avatar: SWAT, part: 'm158_equipment', at: [1024, 512, 512] }, { avatar: SWAT, part: 'm158_pistol', at: [1536, 512, 512] },
  ],
};

const BONES = {
  Hips: 'Pelvis', Spine: 'Spine', Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head',
  ...Object.fromEntries([['Left', 'L'], ['Right', 'R']].flatMap(([m, r]) => [
    [`${m}Shoulder`, `${r}_Clavicle`], [`${m}Arm`, `${r}_UpperArm`], [`${m}ForeArm`, `${r}_Forearm`], [`${m}Hand`, `${r}_Hand`],
    [`${m}UpLeg`, `${r}_Thigh`], [`${m}Leg`, `${r}_Calf`], [`${m}Foot`, `${r}_Foot`], [`${m}ToeBase`, `${r}_Toe0`],
  ])),
};
/** Ossos que mudam de direção entre a pose A da fonte e a pose T do Soldier, com o filho que dá a direção. */
const AIM = { Arm: 'ForeArm', ForeArm: 'Hand', UpLeg: 'Leg', Leg: 'Foot' };
/** Dobra de cada falange, em graus: indicador mais solto, no gatilho. */
const CURL = { 0: [10, 18, 22], 1: [38, 48, 30], 2: [62, 72, 45], 3: [66, 74, 45], 4: [68, 74, 45] };

// ─── Leitura ─────────────────────────────────────────────────────────────────

globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');

function readTga(file) {
  const b = fs.readFileSync(file);
  const [idLength, , type] = b;
  const [width, height, depth, flags] = [b.readUInt16LE(12), b.readUInt16LE(14), b[16], b[17]];
  if (type !== 2 || depth < 24) throw new Error(`${file}: TGA tipo ${type}/${depth} não suportado.`);
  const n = depth / 8;
  const out = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const from = 18 + idLength + (flags & 0x20 ? y : height - 1 - y) * width * n;
    for (let x = 0; x < width; x++) {
      out[(y * width + x) * 3] = b[from + x * n + 2];
      out[(y * width + x) * 3 + 1] = b[from + x * n + 1];
      out[(y * width + x) * 3 + 2] = b[from + x * n];
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } });
}

const avatars = new Map();
function avatar(name) {
  if (!avatars.has(name)) {
    const b = fs.readFileSync(path.join(source, name, `${name}.fbx`));
    const scene = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
    scene.updateMatrixWorld(true);
    let mesh;
    scene.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
    avatars.set(name, mesh);
  }
  return avatars.get(name);
}

// ─── Esqueleto de destino ────────────────────────────────────────────────────

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(BASE);
const root = doc.getRoot();
const skin = root.listSkins()[0];
const nodes = new Map(skin.listJoints().map((j) => [j.getName().replace('mixamorig:', ''), j]));
const bind = new Map(skin.listJoints().map((j, i) => [j.getName().replace('mixamorig:', ''), new THREE.Matrix4().fromArray(skin.getInverseBindMatrices().getElement(i, [])).invert()]));
const posOf = (m) => new THREE.Vector3().setFromMatrixPosition(m);

// Eixos do Soldier vistos da fonte (Y para cima, frente em +Z).
const up = posOf(bind.get('Head')).sub(posOf(bind.get('Hips'))).normalize();
const left = posOf(bind.get('LeftArm')).sub(posOf(bind.get('RightArm'))).normalize();
const front = new THREE.Vector3().crossVectors(left, up).normalize();
up.crossVectors(front, left).normalize();
const toSoldier = new THREE.Matrix4().makeBasis(left, up, front);
const toSource = toSoldier.clone().invert();

/** Pose T da fonte: para cada osso dela, a matriz que leva um vértice da pose original para a nova. */
function repose(mesh) {
  // O esqueleto da malha só lista os ossos com peso: o mapa sai da hierarquia inteira.
  const bone = new Map();
  let scene = mesh;
  while (scene.parent) scene = scene.parent;
  scene.traverse((b) => { if (b.isBone) bone.set(b.name.replace('Bip01_', ''), b); });
  const target = Object.fromEntries(Object.entries(BONES).map(([m, r]) => [r, m]));
  const joint = (b) => b.getWorldPosition(new THREE.Vector3());
  const delta = new Map();
  const mapped = new Map();
  const visit = (b, parentDelta, parentMapped) => {
    const name = b.name.replace('Bip01_', '');
    const m = target[name];
    const at = joint(b);
    const now = at.clone().applyMatrix4(parentDelta);
    const turn = new THREE.Quaternion().setFromRotationMatrix(parentDelta);
    const [, side, rest] = /^(Left|Right)(.+)$/.exec(m ?? '') ?? [];
    const finger = /^([LR])_Finger(\d)(\d?)$/.exec(name);
    if (rest && AIM[rest]) {
      const child = bone.get(BONES[side + AIM[rest]]);
      const dir = joint(child).sub(at).applyQuaternion(turn).normalize();
      const goal = posOf(bind.get(side + AIM[rest])).sub(posOf(bind.get(m))).transformDirection(toSource);
      turn.premultiply(new THREE.Quaternion().setFromUnitVectors(dir, goal));
    } else if (rest === 'Hand') {
      const dir = joint(bone.get(`${name[0]}_Finger2`)).sub(at).applyQuaternion(turn).normalize();
      turn.premultiply(new THREE.Quaternion().setFromUnitVectors(dir, new THREE.Vector3(side === 'Left' ? 1 : -1, 0, 0)));
    } else if (m) turn.identity();
    else if (finger) {
      const s = finger[1] === 'L' ? 1 : -1;
      const bend = (CURL[finger[2]][Number(finger[3] || 0)] * Math.PI) / 180;
      // Mão em T: dedos para fora, palma para baixo. O polegar fecha por baixo da palma.
      const axis = finger[2] === '0' ? new THREE.Vector3(0.35, -s * 0.8, -s * 0.5).normalize() : new THREE.Vector3(0, 0, -s);
      turn.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, finger[2] === '0' ? -bend : bend));
    }
    const d = new THREE.Matrix4().makeTranslation(now).multiply(new THREE.Matrix4().makeRotationFromQuaternion(turn)).multiply(new THREE.Matrix4().makeTranslation(at.negate()));
    delta.set(b, d);
    const owner = m ?? parentMapped;
    mapped.set(b, owner);
    if (m && !joints.has(m)) joints.set(m, now);
    b.children.filter((c) => c.isBone).forEach((c) => visit(c, d, owner));
  };
  let top = mesh.skeleton.bones[0];
  while (top.parent?.isBone) top = top.parent;
  visit(top, new THREE.Matrix4(), 'Hips');
  return { delta, mapped };
}
/** Juntas na pose T, em centímetros da fonte. */
const joints = new Map();
const poses = new Map();
const poseOf = (name) => {
  if (!poses.has(name)) poses.set(name, repose(avatar(name)));
  return poses.get(name);
};
Object.values(OPERATORS).flat().forEach((p) => poseOf(p.avatar));

const NAMES = Object.keys(BONES);
const world = new Map(NAMES.map((n) => {
  const m = bind.get(n).clone().setPosition(joints.get(n).clone().applyMatrix4(toSoldier));
  return [n, m];
}));

// ─── Malhas ──────────────────────────────────────────────────────────────────

function build(parts) {
  const out = { position: [], normal: [], uv: [], joints: [], weights: [], index: [] };
  const seen = new Map();
  const [p, n, v, q] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4()];
  for (const { avatar: name, part, at: [ax, ay, size] } of parts) {
    const mesh = avatar(name);
    const { delta, mapped } = poseOf(name);
    const { bones } = mesh.skeleton;
    const g = mesh.geometry;
    const [pos, nor, uv, si, sw] = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].map((k) => g.getAttribute(k));
    const slot = mesh.material.findIndex((m) => m.name === part);
    if (slot < 0) throw new Error(`${name} sem ${part}.`);
    for (const group of g.groups.filter((x) => x.materialIndex === slot)) {
      for (let i = group.start; i < group.start + group.count; i++) {
        p.set(0, 0, 0);
        n.set(0, 0, 0);
        const owners = new Map();
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (!w) continue;
          const b = bones[si.getComponent(i, k)];
          const d = delta.get(b);
          p.addScaledVector(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(d), w);
          n.addScaledVector(v.fromBufferAttribute(nor, i).applyMatrix4(q.extractRotation(mesh.bindMatrix)).applyMatrix4(q.extractRotation(d)), w);
          const owner = NAMES.indexOf(mapped.get(b));
          owners.set(owner, (owners.get(owner) ?? 0) + w);
        }
        const total = [...owners.values()].reduce((a, b) => a + b, 0) || 1;
        p.divideScalar(total).applyMatrix4(toSoldier);
        n.normalize().transformDirection(toSoldier);
        const pairs = [...owners].sort((a, b) => b[1] - a[1]).slice(0, 4);
        while (pairs.length < 4) pairs.push([0, 0]);
        // A textura repete fora de 0..1: volta para dentro do quadrado dela no atlas.
        const inside = (x) => Math.min(0.998, Math.max(0.002, x - Math.floor(x)));
        const uvw = [(ax + inside(uv.getX(i)) * size) / ATLAS[0], (ay + inside(1 - uv.getY(i)) * size) / ATLAS[1]];
        const row = [...p.toArray(), ...n.toArray(), ...uvw];
        const key = row.map((x) => x.toFixed(3)).join() + pairs;
        if (!seen.has(key)) {
          seen.set(key, seen.size);
          out.position.push(...p.toArray());
          out.normal.push(...n.toArray());
          out.uv.push(...uvw);
          out.joints.push(...pairs.map((x) => x[0]));
          out.weights.push(...pairs.map((x) => x[1] / total));
        }
        out.index.push(seen.get(key));
      }
    }
  }
  return out;
}

async function atlas(parts, kind) {
  const layers = await Promise.all(parts.map(async ({ avatar: name, part, at: [left_, top, size] }) => ({
    input: await readTga(path.join(source, name, `${part}_${kind}.tga`)).resize(size, size).png().toBuffer(), left: left_, top,
  })));
  const base = sharp({ create: { width: ATLAS[0], height: ATLAS[1], channels: 3, background: kind === 'normal' ? '#8080ff' : '#222' } }).composite(layers);
  return base.webp({ quality: kind === 'normal' ? 82 : 84 }).toBuffer();
}

// ─── Documento ───────────────────────────────────────────────────────────────

for (const node of root.listNodes()) if (node.getMesh()) node.dispose();
root.listMeshes().forEach((m) => m.dispose());
root.listMaterials().forEach((m) => m.dispose());
root.listTextures().forEach((t) => t.dispose());

const ratio = joints.get('Hips').y / posOf(bind.get('Hips')).applyMatrix4(toSource).y;
for (const animation of root.listAnimations()) {
  if (animation.getName() === 'TPose') { animation.dispose(); continue; }
  for (const channel of animation.listChannels()) {
    const name = channel.getTargetNode()?.getName().replace('mixamorig:', '');
    const move = channel.getTargetPath() === 'translation';
    if (!NAMES.includes(name) || channel.getTargetPath() === 'scale' || (move && name !== 'Hips')) { channel.dispose(); continue; }
    if (move) {
      const values = channel.getSampler().getOutput();
      values.setArray(values.getArray().map((x) => x * ratio));
    }
  }
}
for (const [name, node] of nodes) if (!NAMES.includes(name)) node.dispose();
const local = new THREE.Matrix4();
for (const name of NAMES) {
  const node = nodes.get(name);
  const parent = node.getParentNode()?.getName().replace('mixamorig:', '');
  local.copy(world.get(name));
  if (world.has(parent)) local.premultiply(world.get(parent).clone().invert());
  const [t, r, s] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  local.decompose(t, r, s);
  node.setTranslation(t.toArray()).setRotation(r.toArray()).setScale([1, 1, 1]);
}
const buffer = root.listBuffers()[0];
const ibm = doc.createAccessor().setType('MAT4').setBuffer(buffer).setArray(new Float32Array(NAMES.flatMap((n) => world.get(n).clone().invert().toArray())));
const rig = doc.createSkin('operators').setInverseBindMatrices(ibm).setSkeleton(nodes.get('Hips'));
NAMES.forEach((n) => rig.addJoint(nodes.get(n)));
skin.dispose();
const holder = nodes.get('Hips').getParentNode();
doc.createExtension(EXTTextureWebP).setRequired(true);

await MeshoptSimplifier.ready;
for (const [side, parts] of Object.entries(OPERATORS)) {
  const m = build(parts);
  const texture = async (kind) => doc.createTexture(`${side}_${kind}`).setImage(await atlas(parts, kind)).setMimeType('image/webp');
  const material = doc.createMaterial(side).setRoughnessFactor(0.85).setMetallicFactor(0)
    .setBaseColorTexture(await texture('color')).setNormalTexture(await texture('normal'));
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const attributes = {
    POSITION: acc('VEC3', new Float32Array(m.position)), NORMAL: acc('VEC3', new Float32Array(m.normal)), TEXCOORD_0: acc('VEC2', new Float32Array(m.uv)),
    JOINTS_0: acc('VEC4', new Uint8Array(m.joints)), WEIGHTS_0: acc('VEC4', new Float32Array(m.weights)),
  };
  const full = new Uint32Array(m.index);
  const [low] = MeshoptSimplifier.simplifySloppy
    ? MeshoptSimplifier.simplify(full, new Float32Array(m.position), 3, Math.floor((full.length * 0.3) / 3) * 3, 0.03, ['Permissive'])
    : [full];
  for (const [suffix, index] of [['', full], ['_low', low]]) {
    const prim = doc.createPrimitive().setIndices(acc('SCALAR', index)).setMaterial(material);
    for (const [k, a] of Object.entries(attributes)) prim.setAttribute(k, a);
    holder.addChild(doc.createNode(side + suffix).setMesh(doc.createMesh(side + suffix).addPrimitive(prim)).setSkin(rig));
    console.log(side + suffix, index.length / 3, 'triângulos', m.position.length / 3, 'vértices');
  }
}
await doc.transform(resample(), dedup(), prune());
await io.write(OUT, doc);
console.log(OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB; quadril', joints.get('Hips').y.toFixed(1), 'cm; razão', ratio.toFixed(3));
