// Monta public/models/characters/operators.glb: quatro corpos (dois CT, dois TR) e as peças avulsas, no esqueleto do Soldier.glb.
// Fonte: Microsoft Rocketbox (MIT), https://github.com/microsoft/Microsoft-Rocketbox
// Uso: node scripts/build-operators.mjs <pasta com Police_Male_02/, Military_Male_04/, Male_Adult_05/ e Male_Adult_20/>
//   (em cada pasta, o Export/*.fbx e os Textures/*.tga do avatar)
//
// O corpo é posto na pose de repouso do Soldier e ganha os ossos dele. Os dedos já saem fechados e sem osso:
// são 40 ossos a menos por jogador para animar.
// O tecido sai cinza na foto, só com dobras e costura. A cor vem do jogo, por jogador: a máscara diz o que é camisa,
// calça e colete (vermelho e azul da textura de rugosidade; o verde é a rugosidade).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const source = process.argv[2];
if (!source) throw new Error('Diga a pasta dos avatares.');
const BASE = 'public/models/characters/Soldier.glb';
const OUT = 'public/models/characters/operators.glb';

// Cada parte: avatar, material da fonte, o quadrado dela no atlas [x, y, lado] e o recorte da foto que tem alguma coisa.
const [SWAT, SOLDIER, VEST, HOODIE] = ['Police_Male_02', 'Military_Male_04', 'Male_Adult_05', 'Male_Adult_20'];
const ATLAS = [2048, 1024];
const HEAD = { avatar: SWAT, part: 'm158_head', at: [1024, 0, 512] };
const GEAR = [{ avatar: SWAT, part: 'm158_equipment', at: [1024, 512, 512] }, { avatar: SWAT, part: 'm158_pistol', at: [1536, 512, 512] }];
// No TR, o peito é do porta-carregadores: a pistola de lá sai.
const BELT = [GEAR[0], { ...GEAR[1], skip: (p) => p.z > 100 }];
const OPERATORS = {
  CT: [{ avatar: SWAT, part: 'm158_body', at: [0, 0, 1024] }, HEAD, { avatar: SWAT, part: 'm158_helmet', at: [1536, 0, 512] }, ...GEAR],
  CT2: [
    { avatar: SOLDIER, part: 'sm005_body', at: [0, 0, 1024] }, HEAD, { avatar: SOLDIER, part: 'sm005_helmet', at: [1536, 0, 512] },
    { avatar: SOLDIER, part: 'sm005_equipment', at: [1024, 512, 512], crop: [0.45, 0, 1, 1] },
  ],
  TR: [{ avatar: VEST, part: 'm009_body', at: [0, 0, 1024] }, HEAD, ...BELT],
  TR2: [{ avatar: HOODIE, part: 'm027_body', at: [0, 0, 1024] }, HEAD, ...BELT],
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
/** Dobra de cada falange, em graus. A direita fecha no punho com o indicador no gatilho; a esquerda abraça o guarda-mão. */
const CURL = {
  R: { 0: [12, 22, 26], 1: [16, 28, 24], 2: [62, 76, 48], 3: [66, 78, 48], 4: [68, 78, 48] },
  L: { 0: [4, 10, 14], 1: [34, 42, 26], 2: [38, 46, 28], 3: [42, 48, 30], 4: [46, 50, 30] },
};

// ─── Pintura ─────────────────────────────────────────────────────────────────

/** Máscara de cada tecido: vermelho e azul. Os dois juntos são o colete. */
const DYE = { top: [1, 0], pants: [0, 1], gear: [1, 1] };
/** Cor pronta (linear) do que não muda por jogador. */
const FIXED = {
  black: () => [0.026, 0.027, 0.03], metal: () => [0.07, 0.07, 0.072],
  glove: (side) => (side === 'CT' ? [0.022, 0.026, 0.034] : [0.06, 0.042, 0.028]),
  boot: (side) => (side === 'CT' ? [0.026, 0.028, 0.034] : [0.09, 0.063, 0.039]),
};
/** Cinza médio do tecido na foto: o jogo divide por ele. */
const CLOTH_GREY = 0.32;
/** O que é cada ponto da foto (u e v de 0 a 1, v de cima para baixo), pelas ilhas da textura. */
const REGION = {
  m158_body(u, v, r, g, b) {
    const side = Math.min(u, 1 - u);
    if (v > 0.83 && side < 0.24) return r - b > 0.14 ? 'skin' : 'glove';
    if (v > 0.74 && side > 0.2 && side < 0.36) return 'boot';
    if (side < 0.29 && v > 0.42) return 'top';
    if (u < 0.278 || u > 0.68) return 'pants';
    return 'gear';
  },
  sm005_body(u, v, r, g, b) {
    const side = Math.min(u, 1 - u);
    if (v > 0.86 && side < 0.22) return 'glove';
    if ((v > 0.7 && side > 0.2 && side < 0.33 && r - b > 0.06) || (v > 0.84 && side > 0.2 && side < 0.4) || (v > (u < 0.5 ? 0.432 : 0.408) && v < 0.487 && side < 0.26)) return 'boot';
    if (side < 0.28 && v > 0.43) return 'top';
    if ((v < 0.43 && (u < 0.28 || u > 0.69)) || v > 0.72 || (v < 0.11 && u > 0.31)) return 'pants';
    return 'gear';
  },
  m009_body(u, v, r, g, b) {
    const side = Math.min(u, 1 - u);
    if (v > 0.83 && side < 0.23) return 'glove';
    if (v > 0.7 && side > 0.2 && side < (v > 0.745 ? 0.44 : 0.272) && g < r) return 'boot';
    if (v > 0.84 && side > 0.3) return 'boot';
    if (g > r * 1.02) return 'top';
    if (v < 0.43 && side < 0.29) return 'pants';
    if (v > 0.74) return 'pants';
    return side < 0.27 ? 'top' : 'gear';
  },
  m027_body(u, v, r, g, b) {
    const side = Math.min(u, 1 - u);
    if (v > 0.695 && side < 0.265 && r - b > 0.1) return v > 0.865 ? 'glove' : 'skin';
    if (v > 0.7 && side > 0.23 && side < 0.42 && Math.abs(r - b) < 0.05) return 'boot';
    if (side > 0.31 || r - b > 0.035) return 'top';
    return v < 0.5 ? 'pants' : 'top';
  },
  m158_head: (u, v, r, g, b) => (r - b > 0.09 ? 'skin' : 'gear'),
  m158_helmet: (u, v) => (v > 0.56 && v < 0.98 ? 'gear' : 'black'),
  sm005_helmet: (u, v) => (v > 0.26 && v < 0.65 ? 'gear' : 'black'),
  sm005_equipment: (u, v) => (u > 0.86 && v > 0.8 ? 'black' : 'gear'),
  m158_equipment: () => 'black',
  m158_pistol: () => 'metal',
};
/** Letreiros e bandeiras que saem: [u0, v0, u1, v1] e, no camuflado, de onde copiar o pano. */
const PATCHES = {
  m158_body: [[0.436, 0.256, 0.562, 0.318], [0.396, 0.426, 0.48, 0.472]],
  sm005_body: [
    [0.128, 0.526, 0.204, 0.636, 0, 0.125], [0.788, 0.528, 0.868, 0.638, 0, 0.125], [0.462, 0.35, 0.54, 0.379, 0, -0.06],
    [0.55, 0.918, 0.594, 0.96, -0.1, 0], [0.606, 0.61, 0.66, 0.694, -0.06, 0],
  ],
  sm005_helmet: [[0.6, 0.525, 0.676, 0.59, 0.09, 0]],
};

// ─── Leitura ─────────────────────────────────────────────────────────────────

globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');

/** Foto da parte, recortada e no tamanho do atlas: { data, size } em RGB cru. */
async function readPart(p, kind, size) {
  const names = [`${p.part}_${kind}_acu.tga`, `${p.part}_${kind}.tga`].map((n) => path.join(source, p.avatar, n));
  const file = names.find((n) => fs.existsSync(n));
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
  const [u0, v0, u1, v1] = p.crop ?? [0, 0, 1, 1];
  const area = { left: Math.round(u0 * width), top: Math.round(v0 * height), width: Math.round((u1 - u0) * width), height: Math.round((v1 - v0) * height) };
  return sharp(out, { raw: { width, height, channels: 3 } }).extract(area).resize(size, size, { fit: 'fill' }).raw().toBuffer();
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
      const bend = (CURL[finger[1]][finger[2]][Number(finger[3] || 0)] * Math.PI) / 180;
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

/** Vértice novo na malha: posição e normal em cm do Soldier (X direita, Y frente, Z cima), uv no atlas e [osso, peso]. */
function vertex(m, { p, n, uv, pairs, part = -1 }) {
  const four = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 4);
  while (four.length < 4) four.push([0, 0]);
  const total = four.reduce((sum, x) => sum + x[1], 0) || 1;
  const key = [p.x, p.y, p.z, n.x, n.y, n.z, ...uv].map((x) => x.toFixed(3)).join() + four + part;
  if (m.seen.has(key)) return m.seen.get(key);
  m.seen.set(key, m.part.length);
  m.position.push(p.x, p.y, p.z);
  m.normal.push(n.x, n.y, n.z);
  m.uv.push(...uv);
  m.joints.push(...four.map((x) => x[0]));
  m.weights.push(...four.map((x) => x[1] / total));
  m.part.push(part);
  return m.part.length - 1;
}

function build(parts) {
  const out = { position: [], normal: [], uv: [], joints: [], weights: [], part: [], index: [], seen: new Map() };
  const [v, q] = [new THREE.Vector3(), new THREE.Matrix4()];
  parts.forEach(({ avatar: name, part, at: [ax, ay, size], crop: [u0, v0, u1, v1] = [0, 0, 1, 1], skip }, slotIndex) => {
    const mesh = avatar(name);
    const { delta, mapped } = poseOf(name);
    const { bones } = mesh.skeleton;
    const g = mesh.geometry;
    const [pos, nor, uv, si, sw] = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].map((k) => g.getAttribute(k));
    const slot = mesh.material.findIndex((x) => x.name === part);
    if (slot < 0) throw new Error(`${name} sem ${part}.`);
    for (const group of g.groups.filter((x) => x.materialIndex === slot)) {
      for (let t = group.start; t < group.start + group.count; t += 3) {
        const triangle = [];
        for (let i = t; i < t + 3; i++) {
          const [p, n] = [new THREE.Vector3(), new THREE.Vector3()];
          const owners = new Map();
          let total = 0;
          for (let k = 0; k < 4; k++) {
            const w = sw.getComponent(i, k);
            if (!w) continue;
            const b = bones[si.getComponent(i, k)];
            const d = delta.get(b);
            p.addScaledVector(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(d), w);
            n.addScaledVector(v.fromBufferAttribute(nor, i).applyMatrix4(q.extractRotation(mesh.bindMatrix)).applyMatrix4(q.extractRotation(d)), w);
            const owner = NAMES.indexOf(mapped.get(b));
            owners.set(owner, (owners.get(owner) ?? 0) + w);
            total += w;
          }
          p.divideScalar(total || 1).applyMatrix4(toSoldier);
          n.normalize().transformDirection(toSoldier);
          // A textura repete fora de 0..1: volta para dentro do quadrado dela no atlas.
          const inside = (x) => x - Math.floor(x);
          const fit = (x, a, b) => Math.min(0.998, Math.max(0.002, (inside(x) - a) / (b - a)));
          triangle.push({ p, n, uv: [(ax + fit(uv.getX(i), u0, u1) * size) / ATLAS[0], (ay + fit(1 - uv.getY(i), v0, v1) * size) / ATLAS[1]], pairs: [...owners], part: slotIndex });
        }
        if (skip?.(triangle[0].p)) continue;
        for (const x of triangle) out.index.push(vertex(out, x));
      }
    }
  });
  return out;
}

// ─── Peças ───────────────────────────────────────────────────────────────────

/** Amostras de tecido no pedaço vazio do quadrado da cabeça: [x, y, largura, altura] em pixels do atlas. */
const SWATCH = {
  webbing: [1026, 278, 148, 232], harness: [1178, 278, 148, 232], cloth: [1330, 278, 96, 114], scarf: [1330, 396, 96, 114],
  knit: [1430, 278, 104, 114], hard: [1430, 396, 104, 114],
};
const onSwatch = (name, u, v) => {
  const [x, y, w, h] = SWATCH[name];
  return [(x + 2 + THREE.MathUtils.clamp(u, 0, 1) * (w - 4)) / ATLAS[0], (y + 2 + THREE.MathUtils.clamp(v, 0, 1) * (h - 4)) / ATLAS[1]];
};
const vec = (a) => new THREE.Vector3(...a);
const corner = (m, i) => ({
  p: new THREE.Vector3().fromArray(m.position, i * 3), n: new THREE.Vector3().fromArray(m.normal, i * 3),
  pairs: [0, 1, 2, 3].map((k) => [m.joints[i * 4 + k], m.weights[i * 4 + k]]).filter((x) => x[1] > 0),
});
const blend = (a, b, t) => {
  const pairs = new Map(a.pairs.map(([j, w]) => [j, w * (1 - t)]));
  for (const [j, w] of b.pairs) pairs.set(j, (pairs.get(j) ?? 0) + w * t);
  return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), pairs: [...pairs] };
};

/**
 * Casca do corpo entre os planos [nx, ny, nz, d], afastada `out` cm e com a borda fechada: cinto, alça, touca.
 * Assenta no corpo e dobra com ele porque é feita dos triângulos dele.
 */
function shell(m, { on = [0], planes, out, swatch, puff = () => 0, span = 44 }) {
  const cuts = planes.map(([x, y, z, d]) => { const n = new THREE.Vector3(x, y, z); const l = n.length(); return { n: n.divideScalar(l), d: d / l }; });
  const shapes = [];
  const [min, max] = [new THREE.Vector3(1e9, 1e9, 1e9), new THREE.Vector3(-1e9, -1e9, -1e9)];
  for (let t = 0; t < m.skin; t += 3) {
    const ids = [m.index[t], m.index[t + 1], m.index[t + 2]];
    if (!ids.every((i) => on.includes(m.part[i]))) continue;
    let shape = ids.map((i) => corner(m, i));
    for (const { n, d } of cuts) {
      const next = [];
      shape.forEach((a, i) => {
        const b = shape[(i + 1) % shape.length];
        const [da, db] = [n.dot(a.p) - d, n.dot(b.p) - d];
        if (da >= 0) next.push(a);
        if (da * db < 0) next.push(blend(a, b, da / (da - db)));
      });
      shape = next;
      if (shape.length < 3) break;
    }
    if (shape.length < 3) continue;
    shapes.push(shape);
    for (const { p } of shape) { min.min(p); max.max(p); }
  }
  const index = [];
  const scale = 1 / Math.max(span, max.x - min.x, max.y - min.y, max.z - min.z);
  const put = (c, n, inner, face) => {
    const p = c.p.clone().addScaledVector(c.n, inner ? -0.3 : out + puff(c.p));
    const [a, b] = Math.abs(face.x) > Math.max(Math.abs(face.y), Math.abs(face.z)) ? ['y', 'z'] : Math.abs(face.y) > Math.abs(face.z) ? ['x', 'z'] : ['x', 'y'];
    return vertex(m, { p, n, uv: onSwatch(swatch, (c.p[a] - min[a]) * scale, 1 - (c.p[b] - min[b]) * scale), pairs: c.pairs });
  };
  for (const shape of shapes) {
    const face = new THREE.Vector3().crossVectors(shape[1].p.clone().sub(shape[0].p), shape[2].p.clone().sub(shape[0].p)).normalize();
    const ring = shape.map((c) => put(c, c.n, false, face));
    for (let i = 1; i + 1 < ring.length; i++) index.push(ring[0], ring[i], ring[i + 1]);
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length];
      const cut = cuts.find(({ n, d }) => Math.abs(n.dot(a.p) - d) < 1e-3 && Math.abs(n.dot(b.p) - d) < 1e-3);
      if (!cut) return;
      const n = cut.n.clone().negate();
      const [ao, ai, bi, bo] = [put(a, n, false, face), put(a, n, true, face), put(b, n, true, face), put(b, n, false, face)];
      index.push(ao, ai, bi, ao, bi, bo);
    });
  }
  return index;
}

/** Primeiro ponto do corpo no caminho do raio. */
function cast(m, from, dir, on = [0]) {
  let best = null;
  const [e1, e2, h, s, q, a, b, c] = Array.from({ length: 8 }, () => new THREE.Vector3());
  for (let t = 0; t < m.skin; t += 3) {
    if (!on.includes(m.part[m.index[t]])) continue;
    [a, b, c].forEach((p, k) => p.fromArray(m.position, m.index[t + k] * 3));
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    h.crossVectors(dir, e2);
    const det = e1.dot(h);
    if (det < 1e-6) continue;
    s.subVectors(from, a);
    const u = s.dot(h) / det;
    q.crossVectors(s, e1);
    const v = dir.dot(q) / det;
    const far = e2.dot(q) / det;
    if (u < 0 || v < 0 || u + v > 1 || far < 0 || (best && far >= best.far)) continue;
    const [ca, cb, cc] = [0, 1, 2].map((k) => corner(m, m.index[t + k]));
    best = { far, ...blend(blend(ca, cb, u + v > 1e-6 ? v * 0 + u / (1 - v || 1) : 0), cc, v), p: from.clone().addScaledVector(dir, far) };
  }
  if (!best) throw new Error(`Nada no caminho de ${from.toArray()}.`);
  return best;
}

/** Junta uma forma do three à malha, com a pele inteira num ponto só: peça rígida. */
function solid(m, geometry, matrix, swatch, pairs) {
  const g = geometry.index ? geometry : geometry;
  const [pos, nor, uv] = ['position', 'normal', 'uv'].map((k) => g.getAttribute(k));
  const turn = new THREE.Matrix3().getNormalMatrix(matrix);
  const ids = Array.from({ length: pos.count }, (_, i) => vertex(m, {
    p: new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrix), n: new THREE.Vector3().fromBufferAttribute(nor, i).applyMatrix3(turn).normalize(),
    uv: onSwatch(swatch, uv.getX(i), 1 - uv.getY(i)), pairs,
  }));
  return g.index ? Array.from(g.index.array, (i) => ids[i]) : ids;
}

const SIDES = { front: [0, -1, 0], back: [0, 1, 0], right: [-1, 0, 0], left: [1, 0, 0] };
/**
 * Encosta uma forma no corpo: raio de fora na direção de `face`, passando por `x` (ou `y`) e `z`. A forma tem X para o lado,
 * Y para cima e Z para fora, com o fundo em zero. `lean` diz o quanto ela segue a inclinação do pano.
 */
function stick(m, geometry, { face, x = 0, y = -12, z, swatch, sink = 0.5, lean = 0.7, up = 0, on }) {
  const dir = vec(SIDES[face]);
  const from = new THREE.Vector3(x, y, z).addScaledVector(dir, -dir.dot(new THREE.Vector3(x, y, z)) - 90);
  const hit = cast(m, from, dir, on);
  const out = dir.clone().negate().lerp(hit.n, lean).normalize();
  const high = new THREE.Vector3(0, 0, 1).addScaledVector(out, -out.z).normalize();
  const side = new THREE.Vector3().crossVectors(high, out);
  const at = hit.p.clone().addScaledVector(out, -sink).addScaledVector(high, up);
  return solid(m, geometry, new THREE.Matrix4().makeBasis(side, high, out).setPosition(at), swatch, hit.pairs);
}
/** Caixa de cantos arredondados com o fundo em zero. */
const pouch = (w, h, d, r = 1, segments = 1) => new RoundedBoxGeometry(w, h, d, segments, r).translate(0, 0, d / 2);
const bone = (name) => [[NAMES.indexOf(name), 1]];
const rest = (name) => joints.get(name).clone().applyMatrix4(toSoldier);
/** Centro do crânio e a linha da testa, inclinada para a nuca. */
const SKULL = [0, -18, 167];
const brow = (front, back) => { const k = (front - back) / 24; return [0, -k, 1, front + 6 * k]; };
const strap = (m, s, from, width, out, low, swatch) => shell(m, { planes: [[s, 0, 0, from], [-s, 0, 0, -from - width], [0, 0, 1, low]], out, swatch });

/** Quanto o corpo foge para trás da linha do meio, `half` cm para cada lado: diz se a mochila encosta no meio e sobra nas bordas. */
const hollow = (m, z, half) => {
  const y = (x) => cast(m, new THREE.Vector3(x, -120, z), new THREE.Vector3(0, 1, 0)).p.y;
  return Math.max(0, (y(half) + y(-half)) / 2 - y(0));
};

/** O coldre e as bolsas vieram do corpo do policial: cada peça sai para fora o tanto que este corpo é mais largo que o dele. */
function seat(m, model, slots) {
  const at = (i) => new THREE.Vector3().fromArray(m.position, i * 3);
  const root = new Map();
  const find = (k) => { while (root.get(k) !== k) k = root.get(k); return k; };
  const key = (i) => at(i).toArray().map((x) => x.toFixed(2)).join();
  const used = [...new Set(m.index.filter((i) => slots.includes(m.part[i])))];
  for (const i of used) root.set(key(i), key(i));
  for (let t = 0; t < m.skin; t += 3) if (slots.includes(m.part[m.index[t]])) for (const k of [1, 2]) root.set(find(key(m.index[t])), find(key(m.index[t + k])));
  const islands = new Map();
  for (const i of used) {
    const r = find(key(i));
    if (!islands.has(r)) islands.set(r, { ids: [], box: new THREE.Box3() });
    islands.get(r).ids.push(i);
    islands.get(r).box.expandByPoint(at(i));
  }
  // Botão, fivela e pistola andam com a peça que os contém.
  const pieces = [];
  for (const one of [...islands.values()].sort((a, b) => b.box.getSize(new THREE.Vector3()).length() - a.box.getSize(new THREE.Vector3()).length())) {
    const home = pieces.find((p) => p.box.containsPoint(one.box.getCenter(new THREE.Vector3())));
    if (home) home.ids.push(...one.ids); else pieces.push(one);
  }
  for (const { ids, box } of pieces) {
    const middle = box.getCenter(new THREE.Vector3());
    if (middle.z < 80 || middle.z > 106) continue;
    const push = new THREE.Vector3();
    const every = Math.max(1, Math.floor(ids.length / 24));
    const some = ids.filter((_, i) => i % every === 0);
    for (const i of some) {
      const p = at(i);
      const dir = new THREE.Vector3(-p.x, -12 - p.y, 0).normalize();
      const from = p.clone().addScaledVector(dir, -60);
      push.addScaledVector(dir, -Math.max(0, cast(model, from, dir).far - cast(m, from, dir).far) / some.length);
    }
    for (const i of ids) at(i).add(push).toArray(m.position, i * 3);
  }
}

const WEAR = {
  /** Cinto no peito e no quadril, alças por cima do ombro e três porta-carregadores com o carregador de fora. */
  rig(m) {
    const out = [[106, 111], [96.5, 100.5]].flatMap(([low, high]) => shell(m, { planes: [[0, 0, 1, low], [0, 0, -1, -high]], out: 0.9, swatch: 'harness' }));
    for (const s of [-1, 1]) out.push(...strap(m, s, 8.2, 4, 0.8, 110, 'harness'));
    for (const x of [-9.6, 0, 9.6]) {
      const at = { face: 'front', x, z: 112, lean: 0.55 };
      out.push(...stick(m, pouch(8.2, 14, 4.2, 1.1), { ...at, swatch: 'harness' }));
      out.push(...stick(m, new RoundedBoxGeometry(5.6, 9, 2.1, 1, 0.6).rotateX(-0.12).translate(0, 8.2, 2.3), { ...at, swatch: 'hard' }));
    }
    return out;
  },
  knees(m) {
    return ['Left', 'Right'].flatMap((name) => {
      const knee = rest(`${name}Leg`);
      const s = Math.sign(knee.x);
      // Só a metade da frente: atrás, com o joelho dobrado, a correia descolaria da calça.
      const legs = (z, h) => shell(m, { planes: [[s, 0, 0, 1], [0, 1, 0, knee.y - 1], [0, 0, 1, z], [0, 0, -1, -z - h]], out: 0.5, swatch: 'harness' });
      // Almofada e casco abraçam o joelho: a borda recua com a curva da perna e entra no pano.
      const cup = (w, h, d, round) => {
        const g = new THREE.SphereGeometry(1, 12, round, 0, Math.PI * 2, 0, Math.PI * 0.58).rotateX(Math.PI / 2).scale(w, h, d);
        const pos = g.getAttribute('position');
        for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) - pos.getX(i) ** 2 / 8.5 - pos.getY(i) ** 2 / 70);
        g.computeVertexNormals();
        return g;
      };
      const at = { face: 'front', x: knee.x, z: knee.z + 1, lean: 0.3 };
      return [
        ...stick(m, cup(7, 9.6, 2, 4), { ...at, swatch: 'harness', sink: 0.4 }), ...stick(m, cup(5.3, 7, 2.5, 4), { ...at, swatch: 'hard', sink: -0.7 }),
        ...legs(knee.z + 4, 2.6), ...legs(knee.z - 7.5, 2.6),
      ];
    });
  },
  /** Mochila de pano com bolso, tampa e dois bolsos de lado. */
  pack(m) {
    const at = { face: 'back', z: 127, lean: 0.35 };
    const out = [
      ...stick(m, pouch(30, 40, 15, 4.5, 2), { ...at, swatch: 'cloth', sink: 1.5 }),
      ...stick(m, pouch(22, 17, 6, 2.2), { ...at, up: -9, swatch: 'webbing', sink: -12 }),
      ...stick(m, pouch(31, 9, 17, 3.6), { ...at, up: 17, swatch: 'cloth', sink: 1.6 }),
    ];
    for (const x of [-15.5, 15.5]) out.push(...stick(m, pouch(6, 18, 9, 2).translate(x, 0, 0), { ...at, up: -8, swatch: 'webbing', sink: -1.5 }));
    for (const s of [-1, 1]) out.push(...strap(m, s, 7.6, 5.4, 1.5, 112, 'cloth'));
    return out;
  },
  /** Mochila de rádio, estreita, com antena. */
  radio(m) {
    const at = { face: 'back', z: 128, lean: 0.35 };
    // O colete camuflado já tem um volume no meio das costas: ali a mochila entra e ganha fundo, para não ficar solta dos lados.
    const deep = hollow(m, at.z, 9);
    return [
      ...stick(m, pouch(24, 33, 10 + deep * 0.65, 2.6, 2), { ...at, swatch: 'webbing', sink: 1 + deep * 0.9 }),
      ...stick(m, pouch(17, 13, 4.5, 1.5), { ...at, up: -7, swatch: 'webbing', sink: deep * 0.25 - 8 }),
      ...stick(m, pouch(5, 14, 6, 1).translate(9, 0, 0), { ...at, up: 14, swatch: 'hard', sink: deep * 0.6 - 1 }),
      ...stick(m, new THREE.CylinderGeometry(0.28, 0.45, 40, 5).translate(9, 34, 3), { ...at, swatch: 'hard', sink: deep * 0.6 - 1 }),
    ];
  },
  beanie: (m) => [
    ...shell(m, { on: [1], planes: [brow(172.4, 164)], out: 1.1, swatch: 'knit', puff: (p) => Math.max(0, p.z - 172) * 0.16, span: 30 }),
    ...shell(m, { on: [1], planes: [brow(171.6, 163), brow(176.4, 168).map((x) => -x)], out: 1.9, swatch: 'knit', span: 30 }),
  ],
  cap(m) {
    const out = shell(m, { on: [1], planes: [brow(172.8, 166)], out: 1, swatch: 'cloth', puff: (p) => Math.max(0, p.z - 174) * 0.12 });
    const visor = new THREE.BufferGeometry();
    const [position, uv, index] = [[], [], []];
    const N = 10;
    for (let i = 0; i <= N; i++) {
      const a = (i / N - 0.5) * 2.3;
      const reach = 7.6 * Math.cos(a * 0.62) ** 0.7;
      const drop = -2.6 * Math.sin(a) ** 2;
      for (const [k, lift] of [[0, 0.35], [1, 0.35], [1, -0.35], [0, -0.35]]) {
        position.push(Math.sin(a) * (9.4 + reach * k * 0.5), Math.cos(a) * 11.8 + reach * k, drop - k * 1.5 + lift);
        uv.push(i / N, k);
      }
      if (i < N) for (let k = 0; k < 4; k++) { const [q, r] = [i * 4 + k, i * 4 + ((k + 1) % 4)]; index.push(q, r, r + 4, q, r + 4, q + 4); }
    }
    visor.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setIndex(index);
    const flat = visor.toNonIndexed();
    flat.computeVertexNormals();
    return [...out, ...solid(m, flat, new THREE.Matrix4().makeTranslation(0, SKULL[1], 173.6), 'cloth', bone('Head'))];
  },
  headset(m) {
    const at = (x) => new THREE.Matrix4().makeTranslation(x, SKULL[1] + 0.5, SKULL[2] - 1);
    const cup = () => new THREE.CylinderGeometry(3.7, 4.5, 3.4, 14).rotateZ(-Math.PI / 2);
    return [
      ...solid(m, cup(), at(10.4), 'hard', bone('Head')), ...solid(m, cup().rotateZ(Math.PI), at(-10.4), 'hard', bone('Head')),
      ...solid(m, new THREE.TorusGeometry(11.4, 0.95, 5, 16, Math.PI).rotateX(Math.PI / 2).scale(1, 1.6, 1.22), at(0), 'hard', bone('Head')),
      ...solid(m, new THREE.CapsuleGeometry(0.42, 10, 2, 5).rotateX(0.18).translate(-9.6, 6, -5), at(0), 'hard', bone('Head')),
    ];
  },
  /** Lenço enrolado no pescoço, com dobras. */
  scarf(m) {
    const g = new THREE.TorusGeometry(1, 0.36, 9, 22);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const a = Math.atan2(y, x);
      const fold = 1 + 0.07 * Math.sin(a * 5 + z * 9) + 0.05 * Math.sin(a * 11 - z * 14);
      const chin = Math.max(0, Math.sin(a));
      pos.setXYZ(i, x * 10.2 * fold, y * 10.4 * fold + chin * 1.2, z * 12.5 * (1 + 0.1 * Math.sin(a * 3)) - chin * 2.4);
    }
    g.computeVertexNormals();
    return solid(m, g, new THREE.Matrix4().makeTranslation(0, -18.6, 152.6), 'scarf', [[NAMES.indexOf('Neck'), 0.5], [NAMES.indexOf('Spine2'), 0.5]]);
  },
};
/** O que vai colado em cada corpo e o que o jogo põe e tira por jogador. */
const PIECES = {
  CT: { always: [], loose: ['knees', 'radio'] }, CT2: { always: [], loose: ['radio'] },
  TR: { always: ['rig'], loose: ['knees', 'pack', 'beanie', 'cap', 'headset', 'scarf'] }, TR2: { always: ['rig'], loose: ['knees', 'pack', 'beanie', 'cap', 'headset', 'scarf'] },
};

// ─── Fotos ───────────────────────────────────────────────────────────────────

const toLinear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
const toByte = (x) => { const c = THREE.MathUtils.clamp(x, 0, 1); return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)); };
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const noise = (() => {
  const hash = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
  return (x, y) => {
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - ix, y - iy].map((t) => t * t * (3 - 2 * t));
    const mix = (a, b, t) => a + (b - a) * t;
    return mix(mix(hash(ix, iy), hash(ix + 1, iy), fx), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy);
  };
})();

/** Relevo dos tecidos desenhados aqui, em pixels da amostra. */
const RELIEF = {
  cloth: (x, y) => 0.8 * noise(x / 22, y / 13) + 0.35 * noise(x / 7, y / 6) + 0.12 * noise(x / 1.6, y / 1.6),
  scarf: (x, y) => 0.9 * noise(x / 30, y / 5) + 0.3 * noise(x / 6, y / 3) + 0.14 * noise(x / 1.5, y / 1.5),
  knit: (x, y) => 0.75 * Math.abs(Math.sin((x * Math.PI) / 5)) + 0.2 * noise(x / 1.5, y / 2.4) + 0.3 * noise(x / 25, y / 25),
  hard: (x, y) => 0.12 * noise(x / 14, y / 14) + 0.05 * noise(x / 1.3, y / 5),
};
const DARK = { harness: (side) => (side === 'CT' ? [0.026, 0.028, 0.034] : [0.045, 0.039, 0.027]), hard: () => [0.032, 0.032, 0.033] };

/** Cor, relevo e máscara do atlas de um corpo. */
async function paint(parts, side) {
  const [W, H] = ATLAS;
  const color = Buffer.alloc(W * H * 3, 34);
  const bump = Buffer.alloc(W * H * 3);
  const cover = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) { bump.set([128, 128, 255], i * 3); cover[i * 3 + 1] = 215; }
  const put = (to, rgb, n, dye, rough) => {
    for (let k = 0; k < 3; k++) color[to * 3 + k] = toByte(rgb[k]);
    bump.set(n, to * 3);
    cover.set([dye[0] * 255, Math.round(rough * 255), dye[1] * 255], to * 3);
  };
  const ROUGH = { top: [0.94, 0.5, 0.8], pants: [0.94, 0.5, 0.78], gear: [0.88, 0.8, 0.62], black: [0.72, 1.2, 0.34], metal: [0.5, 1, 0.32], glove: [0.78, 0.5, 0.55], boot: [0.76, 0.5, 0.55], skin: [0.62, 0.2, 0.5] };
  for (const p of parts) {
    const { part, at: [ax, ay, size], crop: [u0, v0, u1, v1] = [0, 0, 1, 1] } = p;
    const [rgb, nor, spec] = await Promise.all(['color', 'normal', 'specular'].map((k) => readPart(p, k, size)));
    const flat = new Uint8Array(size * size);
    for (const [x0, y0, x1, y1, dx, dy] of PATCHES[part] ?? []) {
      for (let y = Math.floor(y0 * size); y < y1 * size; y++) for (let x = Math.floor(x0 * size); x < x1 * size; x++) {
        const i = y * size + x;
        if (dx === undefined) { flat[i] = 1; nor.set([128, 128, 255], i * 3); continue; }
        const j = (y + Math.round(dy * size)) * size + x + Math.round(dx * size);
        for (const b of [rgb, nor, spec]) b.copy(b, i * 3, j * 3, j * 3 + 3);
      }
    }
    const region = new Array(size * size);
    const sums = new Map();
    for (let i = 0; i < size * size; i++) {
      const [r, g, b] = [rgb[i * 3] / 255, rgb[i * 3 + 1] / 255, rgb[i * 3 + 2] / 255];
      const name = (region[i] = REGION[part](u0 + ((i % size) + 0.5) / size * (u1 - u0), v0 + (Math.floor(i / size) + 0.5) / size * (v1 - v0), r, g, b));
      const l = luma(LINEAR[rgb[i * 3]], LINEAR[rgb[i * 3 + 1]], LINEAR[rgb[i * 3 + 2]]);
      if (r + g + b < 0.03) continue;
      const sum = sums.get(name) ?? [0, 0];
      sums.set(name, [sum[0] + l, sum[1] + 1]);
    }
    for (let i = 0; i < size * size; i++) {
      const name = region[i];
      const [r, g, b] = [LINEAR[rgb[i * 3]], LINEAR[rgb[i * 3 + 1]], LINEAR[rgb[i * 3 + 2]]];
      const [total, n] = sums.get(name) ?? [1, 1];
      const detail = flat[i] ? 0.95 : THREE.MathUtils.clamp((luma(r, g, b) / (total / n)) ** 0.8, 0.16, 2.3);
      const dye = DYE[name] ?? [0, 0];
      const base = name === 'skin' ? [r * 0.62, g * 0.8, b * 0.78] : DYE[name] ? [0, 0, 0].fill(CLOTH_GREY * detail) : FIXED[name](side).map((x) => x * detail);
      const [dull, shine, least] = ROUGH[name];
      const to = (ay + Math.floor(i / size)) * W + ax + (i % size);
      put(to, base, nor.subarray(i * 3, i * 3 + 3), dye, Math.max(least, dull - shine * (spec[i * 3] / 255)));
    }
  }
  for (const [name, [x0, y0, w, h]] of Object.entries(SWATCH)) {
    const relief = RELIEF[name];
    const dye = { webbing: DYE.gear, cloth: DYE.gear, scarf: DYE.top, knit: DYE.pants }[name] ?? [0, 0];
    const tint = (d) => (DARK[name] ? DARK[name](side).map((x) => x * d) : [0, 0, 0].fill(CLOTH_GREY * d));
    if (relief) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const here = relief(x, y);
        const n = new THREE.Vector3((here - relief(x + 1, y)) * 2.4, (relief(x, y + 1) - here) * 2.4, 1).normalize();
        const rough = name === 'hard' ? 0.5 + 0.15 * noise(x / 9, y / 9) : 0.92;
        put((y0 + y) * W + x0 + x, tint(0.62 + 0.55 * here), n.toArray().map((v) => Math.round(127.5 + 127.5 * v)), dye, rough);
      }
      continue;
    }
    // Fitas do colete do soldado, com a costura de verdade.
    const p = { avatar: SOLDIER, part: 'sm005_body', crop: [0.35, 0.575, 0.46, 0.7] };
    const side_ = Math.max(w, h);
    const [rgb, nor] = await Promise.all(['color', 'normal'].map((k) => readPart(p, k, side_)));
    const l = (i) => luma(LINEAR[rgb[i * 3]], LINEAR[rgb[i * 3 + 1]], LINEAR[rgb[i * 3 + 2]]);
    let mean = 0;
    for (let i = 0; i < side_ * side_; i++) mean += l(i) / side_ ** 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = Math.floor((y / h) * side_) * side_ + Math.floor((x / w) * side_);
      put((y0 + y) * W + x0 + x, tint(THREE.MathUtils.clamp((l(i) / mean) ** 0.8, 0.2, 2)), nor.subarray(i * 3, i * 3 + 3), dye, 0.86);
    }
  }
  const image = (data, w, h) => sharp(data, { raw: { width: W, height: H, channels: 3 } }).resize(w, h);
  return {
    color: await image(color, W, H).webp({ quality: 84 }).toBuffer(),
    normal: await image(bump, W * 0.75, H * 0.75).webp({ quality: 80, smartSubsample: true }).toBuffer(),
    cover: await image(cover, W / 2, H / 2).webp({ quality: 88, smartSubsample: true }).toBuffer(),
  };
}

// ─── Documento ───────────────────────────────────────────────────────────────

for (const node of root.listNodes()) if (node.getMesh()) node.dispose();
root.listMeshes().forEach((m) => m.dispose());
root.listMaterials().forEach((m) => m.dispose());
root.listTextures().forEach((t) => t.dispose());
// O movimento é todo feito em código (src/v3/engine/render3d/soldier): os clipes não vão.
root.listAnimations().forEach((a) => a.dispose());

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
doc.createExtension(KHRMeshQuantization).setRequired(true);

await MeshoptSimplifier.ready;
const police = build(OPERATORS.CT);
police.skin = police.index.length;
for (const [name, parts] of Object.entries(OPERATORS)) {
  const m = build(parts);
  // As peças saem só da pele do corpo, nunca uma da outra.
  m.skin = m.index.length;
  if (name.startsWith('TR')) seat(m, police, [2, 3]);
  const { always, loose } = PIECES[name];
  const meshes = new Map([[name, [...m.index, ...always.flatMap((k) => WEAR[k](m))]], ...loose.map((k) => [`${name}-${k}`, WEAR[k](m)])]);
  const look = await paint(parts, name.slice(0, 2));
  const texture = (kind) => doc.createTexture(`${name}_${kind}`).setImage(look[kind]).setMimeType('image/webp');
  const material = doc.createMaterial(name).setRoughnessFactor(1).setMetallicFactor(0)
    .setBaseColorTexture(texture('color')).setNormalTexture(texture('normal')).setMetallicRoughnessTexture(texture('cover'));
  const acc = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const pack = (Type, list, top) => Type.from(list, (x) => Math.round(x * top));
  const position = new Float32Array(m.position);
  const attributes = {
    POSITION: acc('VEC3', position), NORMAL: acc('VEC3', pack(Int8Array, m.normal, 127), true), TEXCOORD_0: acc('VEC2', pack(Uint16Array, m.uv, 65535), true),
    JOINTS_0: acc('VEC4', new Uint8Array(m.joints)), WEIGHTS_0: acc('VEC4', pack(Uint8Array, m.weights, 255), true),
  };
  for (const [key, list] of meshes) {
    const full = new Uint32Array(list);
    const [low] = MeshoptSimplifier.simplify(full, position, 3, Math.floor((full.length * 0.3) / 3) * 3, key === name ? 0.03 : 0.12, ['Permissive']);
    for (const [suffix, index] of [['', full], ['_low', low]]) {
      const prim = doc.createPrimitive().setIndices(acc('SCALAR', position.length / 3 > 65535 ? index : new Uint16Array(index))).setMaterial(material);
      for (const [k, a] of Object.entries(attributes)) prim.setAttribute(k, a);
      holder.addChild(doc.createNode(key + suffix).setMesh(doc.createMesh(key + suffix).addPrimitive(prim)).setSkin(rig));
      console.log(key + suffix, index.length / 3, 'triângulos');
    }
  }
  console.log(name, m.part.length, 'vértices;', Object.entries(look).map(([k, b]) => `${k} ${(b.length / 1024).toFixed(0)} KB`).join(', '));
}
// Sem `quantize`: ele separa os vértices de cada malha, e as peças precisam dos mesmos vértices do corpo.
await doc.transform(dedup(), prune());
await io.write(OUT, doc);
console.log(OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB; quadril', joints.get('Hips').y.toFixed(1), 'cm');
