// Monta public/models/characters/operators.glb: quatro corpos (dois CT, dois TR) e as peças avulsas, no esqueleto do Soldier.glb.
// Fonte: Microsoft Rocketbox (MIT), https://github.com/microsoft/Microsoft-Rocketbox
// Uso: node scripts/build-operators.mjs <pasta com Police_Male_02/, Military_Male_04/, Male_Adult_05/ e Male_Adult_20/> [saída.glb]
//   (em cada pasta, o Export/*.fbx e os Textures/*.tga do avatar)
//
// O corpo é posto na pose de repouso do Soldier e ganha os ossos dele. Os dedos já saem fechados e sem osso:
// são 40 ossos a menos por jogador para animar.
// O tecido sai cinza na foto, só com dobras e costura. A cor vem do jogo, por jogador: a máscara diz o que é camisa,
// calça e colete (vermelho e azul da textura de rugosidade; o verde é a rugosidade). O que é do clube (braçadeira, fita do
// capacete e do ombro) vai marcado no alfa da cor, e o escudo tem o seu quadrado no atlas: a imagem dele é o jogo que põe.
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
const OUT = process.argv[3] ?? 'public/models/characters/operators.glb';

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
    { avatar: SOLDIER, part: 'sm005_body', at: [0, 0, 1024] }, HEAD, { avatar: SOLDIER, part: 'sm005_helmet', at: [1536, 0, 512], drop: (box) => box.max.y > -6.35 },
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

/** Máscara de cada tecido: vermelho e azul. Os dois juntos são o colete; no casco, o jogo troca pela cor do capacete. */
const DYE = { top: [1, 0], pants: [0, 1], gear: [1, 1], shell: [1, 1], club: [0, 0] };
/** Cor pronta (linear) do que não muda por jogador. */
const FIXED = {
  black: () => [0.031, 0.032, 0.036], metal: () => [0.105, 0.105, 0.11],
  glove: (side) => (side === 'CT' ? [0.03, 0.034, 0.043] : [0.088, 0.056, 0.032]),
  boot: (side) => (side === 'CT' ? [0.03, 0.031, 0.036] : [0.068, 0.045, 0.028]),
};
/** Aspereza de cada material: [seco, quanto o brilho da foto tira, mínimo]. Algodão e couro têm de responder diferente ao mesmo sol. */
const ROUGH = {
  top: [0.98, 0.2, 0.88], pants: [0.94, 0.3, 0.76], gear: [0.8, 0.5, 0.52], shell: [0.52, 0.5, 0.34],
  black: [0.62, 1, 0.3], metal: [0.42, 0.9, 0.22], glove: [0.62, 0.5, 0.36], boot: [0.55, 0.6, 0.27], skin: [0.6, 0.3, 0.42],
  club: [0.9, 0.2, 0.74],
};
/** Quem veste por cima de quem: o de baixo ganha a sombra de quem o cobre. */
const LAYER = { skin: 0, top: 1, pants: 1, glove: 2, boot: 2, gear: 3, shell: 4, black: 4, club: 4, metal: 5 };
const KINDS = Object.keys(LAYER);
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
  // A íris é cinza como o pano: sem o círculo, ela sairia tingida da cor da balaclava.
  m158_head: (u, v, r, g, b) => (r - b > 0.09 || Math.hypot(u - 0.501, v - 0.062) < 0.045 ? 'skin' : 'gear'),
  // A tira dos óculos dá a volta no capacete: é a fita do clube.
  m158_helmet(u, v) {
    // A queixeira e as presilhas ficam na mesma faixa da foto que o casco.
    if (v < 0.566 || v > 0.98 || (v < 0.6 && (u < 0.06 || (u > 0.28 && u < 0.38)))) return v > 0.236 && v < 0.362 && u < 0.84 ? 'club' : 'black';
    return 'shell';
  },
  sm005_helmet: (u, v) => (v > 0.26 && v < 0.65 ? 'shell' : 'black'),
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
  webbing: [1026, 278, 148, 114], harness: [1178, 278, 148, 114], cloth: [1330, 278, 96, 114], scarf: [1330, 396, 96, 114],
  knit: [1430, 278, 104, 114], hard: [1430, 396, 104, 80], glass: [1430, 480, 104, 30], club: [1026, 396, 148, 114], crest: [1178, 396, 72, 114], hood: [1254, 396, 72, 114],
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
    return vertex(m, { p, n, uv: onSwatch(swatch, 0.1 + 0.8 * (c.p[a] - min[a]) * scale, 0.9 - 0.8 * (c.p[b] - min[b]) * scale), pairs: c.pairs });
  };
  for (const shape of shapes) {
    const face = new THREE.Vector3().crossVectors(shape[1].p.clone().sub(shape[0].p), shape[2].p.clone().sub(shape[0].p)).normalize();
    const ring = shape.map((c) => put(c, c.n, false, face));
    for (let i = 1; i + 1 < ring.length; i++) index.push(ring[0], ring[i], ring[i + 1]);
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length];
      const cut = cuts.find(({ n, d }) => Math.abs(n.dot(a.p) - d) < 1e-3 && Math.abs(n.dot(b.p) - d) < 1e-3);
      if (!cut) return;
      // Quina arredondada: a parede olha para fora junto com o pano. Reta, a luz de contorno a risca de claro.
      const n = cut.n.clone().multiplyScalar(-0.75).add(a.n).normalize();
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
/** Daqui para cima, a alça do colete é a fita do clube: é o que se vê de cima e de frente. */
const SHOULDER = 139.5;
/** Centro do crânio e a linha da testa, inclinada para a nuca. */
const SKULL = [0, -18, 167];
const brow = (front, back) => { const k = (front - back) / 24; return [0, -k, 1, front + 6 * k]; };
/** Daqui para trás, fora da fresta dos olhos: ali a pele e a costura da balaclava rasgam o pano que passa por cima. */
const TEMPLE = [0, -1, 0.2, 48];
const strap = (m, s, from, width, out, low, swatch) => shell(m, { planes: [[s, 0, 0, from], [-s, 0, 0, -from - width], [0, 0, 1, low]], out, swatch });

/** Quanto o corpo foge para trás da linha do meio, `half` cm para cada lado: diz se a mochila encosta no meio e sobra nas bordas. */
const hollow = (m, z, half) => {
  const y = (x) => cast(m, new THREE.Vector3(x, -120, z), new THREE.Vector3(0, 1, 0)).p.y;
  return Math.max(0, (y(half) + y(-half)) / 2 - y(0));
};

/** Peças soltas dentro de uma parte: os vértices ligados por triângulo, com a caixa de cada uma. */
function islandsOf(m, slots) {
  const at = (i) => new THREE.Vector3().fromArray(m.position, i * 3);
  const root = new Map();
  const find = (k) => { while (root.get(k) !== k) k = root.get(k); return k; };
  const key = (i) => at(i).toArray().map((x) => x.toFixed(2)).join();
  const used = [...new Set(m.index.filter((i) => slots.includes(m.part[i])))];
  for (const i of used) root.set(key(i), key(i));
  for (let t = 0; t < m.index.length; t += 3) if (slots.includes(m.part[m.index[t]])) for (const k of [1, 2]) root.set(find(key(m.index[t])), find(key(m.index[t + k])));
  const islands = new Map();
  for (const i of used) {
    const r = find(key(i));
    if (!islands.has(r)) islands.set(r, { ids: [], box: new THREE.Box3() });
    islands.get(r).ids.push(i);
    islands.get(r).box.expandByPoint(at(i));
  }
  return [...islands.values()];
}

/** Tira as peças soltas que a parte manda tirar. */
function shed(m, parts) {
  const gone = new Set(parts.flatMap(({ drop }, slot) => (drop ? islandsOf(m, [slot]).filter(({ box }) => drop(box)).flatMap(({ ids }) => ids) : [])));
  if (gone.size) m.index = m.index.filter((_, i) => !gone.has(m.index[i - (i % 3)]));
}

/** O coldre e as bolsas vieram do corpo do policial: cada peça sai para fora o tanto que este corpo é mais largo que o dele. */
function seat(m, model, slots) {
  const at = (i) => new THREE.Vector3().fromArray(m.position, i * 3);
  // Botão, fivela e pistola andam com a peça que os contém.
  const pieces = [];
  for (const one of islandsOf(m, slots).sort((a, b) => b.box.getSize(new THREE.Vector3()).length() - a.box.getSize(new THREE.Vector3()).length())) {
    const home = pieces.find((p) => p.box.containsPoint(one.box.getCenter(new THREE.Vector3())));
    if (home) home.ids.push(...one.ids); else pieces.push(one);
  }
  for (const { ids, box } of pieces) {
    const middle = box.getCenter(new THREE.Vector3());
    if (middle.z < 50 || middle.z > 106) continue;
    if (middle.z < 80) {
      // A bolsa da coxa vai para dentro até a face de trás encostar na calça: a perna deste corpo é bem mais fina.
      const dir = new THREE.Vector3(-Math.sign(middle.x), 0, 0);
      const inner = Math.min(...ids.map((i) => Math.abs(at(i).x)));
      const leg = cast(m, middle.clone().addScaledVector(dir, -40), dir).p;
      for (const i of ids) at(i).addScaledVector(dir, inner - Math.abs(leg.x) + 0.7).toArray(m.position, i * 3);
      continue;
    }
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

/**
 * Remendo do escudo: uma grade fina que assenta no pano, com a imagem inteira nela. `ray` dá de onde sai o raio de cada ponto
 * (u para a direita de quem olha, v para baixo) e `dir` para onde ele vai.
 */
function badge(m, { ray, dir, out = 0.35, stiff = 0.6, taut = stiff * 0.5, grid = 4, on }) {
  const hits = Array.from({ length: (grid + 1) ** 2 }, (_, i) => cast(m, ray((i % (grid + 1)) / grid, Math.floor(i / (grid + 1)) / grid), dir, on));
  // O remendo é duro: não desce em cada costura, fica esticado por cima delas.
  const depth = hits.map(({ p }) => dir.dot(p));
  const top = Math.min(...depth);
  const face = hits.reduce((sum, { n }) => sum.add(n), new THREE.Vector3()).normalize();
  const ids = hits.map(({ p, n, pairs }, i) => vertex(m, {
    p: p.clone().addScaledVector(dir, (top - depth[i]) * taut - out), n: n.clone().lerp(face, stiff).normalize(), pairs,
    uv: onSwatch('crest', (i % (grid + 1)) / grid, Math.floor(i / (grid + 1)) / grid),
  }));
  return Array.from({ length: grid * grid }, (_, k) => {
    const a = Math.floor(k / grid) * (grid + 1) + (k % grid);
    return [a, a + grid + 1, a + grid + 2, a, a + grid + 2, a + 1].map((i) => ids[i]);
  }).flat();
}
/** O mesmo remendo numa peça dura: um quadrado de `size` cm, um fio acima da face que está a `high` cm do corpo. */
const plate = (m, size, at, high, x = 0) => stick(m, new THREE.PlaneGeometry(size, size).translate(x, 0, 0), { ...at, swatch: 'crest', sink: -high - 0.15 });

/** Chapa curva em volta do eixo Z, `arc` radianos para cada lado da frente: [raio de lado, raio de frente], altura e espessura. */
function bent([rx, ry], height, arc, thick, segments, flare = 0) {
  const [position, uv, index] = [[], [], []];
  for (let i = 0; i <= segments; i++) {
    const a = (1 - (i / segments) * 2) * arc;
    for (const [k, r] of [[0, thick], [1, thick + flare], [1, flare], [0, 0]]) {
      position.push(Math.sin(a) * (rx + r), Math.cos(a) * (ry + r), (k - 0.5) * height);
      uv.push(i / segments, k);
    }
    if (i < segments) for (let k = 0; k < 4; k++) { const [q, r] = [i * 4 + k, i * 4 + ((k + 1) % 4)]; index.push(q, q + 4, r + 4, q, r + 4, r); }
  }
  index.push(0, 1, 2, 0, 2, 3);
  const last = segments * 4;
  index.push(last, last + 2, last + 1, last, last + 3, last + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setIndex(index);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Tubo deitado para a frente: raio de trás, raio da frente e comprimento. */
const barrel = (back, front, length, around = 10) => new THREE.CylinderGeometry(front, back, length, around);
const on = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);

const WEAR = {
  /** Escudo do clube nos dois braços, logo acima da braçadeira, e nas costas. */
  crest(m) {
    const [shoulder, elbow, near, far] = [25.6, 33, -25.2, -17.2];
    // O colete camuflado tem alças e fivelas soltas nas costas: o remendo passa por cima delas, senão elas furam o nick.
    const high = m.name === 'CT2' ? { on: [0, 3], taut: 1, out: 0.5, grid: 8 } : {};
    const arm = (s) => badge(m, { dir: new THREE.Vector3(0, 0, -1), ray: (u, v) => new THREE.Vector3(s * (shoulder + v * (elbow - shoulder)), s < 0 ? far + u * (near - far) : near + u * (far - near), 220) });
    return [...arm(-1), ...arm(1), ...badge(m, { dir: new THREE.Vector3(0, 1, 0), ray: (u, v) => new THREE.Vector3((u - 0.5) * 13.4, -120, 137.4 - v * 13.4), stiff: 0.9, ...high })];
  },
  /** Cinto no peito e no quadril, alças por cima do ombro e três porta-carregadores com o carregador de fora. */
  rig(m) {
    const out = [[106, 111], [96.5, 100.5]].flatMap(([low, high]) => shell(m, { planes: [[0, 0, 1, low], [0, 0, -1, -high]], out: 0.9, swatch: 'harness' }));
    for (const s of [-1, 1]) out.push(...strap(m, s, 8.2, 4, 0.8, 110, 'harness'), ...strap(m, s, 8, 4.4, 1.15, SHOULDER, 'club'));
    for (const x of [-9.6, 0, 9.6]) {
      const at = { face: 'front', x, z: 112, lean: 0.55 };
      out.push(...stick(m, pouch(8.2, 14, 4.2, 1.1), { ...at, swatch: 'harness' }));
      out.push(...stick(m, new RoundedBoxGeometry(5.6, 9, 2.1, 1, 0.6).rotateX(-0.12).translate(0, 8.2, 2.3), { ...at, swatch: 'hard' }));
    }
    return out;
  },
  /** As duas correias que prendem a bolsa na coxa: no policial elas já vêm na calça. */
  thigh(m) {
    const s = Math.sign(rest('LeftLeg').x);
    return [[60.5, 63], [68, 70.5]].flatMap(([low, high]) => shell(m, { planes: [[s, 0, 0, 1], [0, 0, 1, low], [0, 0, -1, -high]], out: 0.45, swatch: 'harness' }));
  },
  /** Gola justa por dentro da camisa: sem ela a cabeça boiava, com o céu aparecendo entre a balaclava e a roupa. */
  neck: (m) => solid(m, new THREE.CylinderGeometry(6.4, 8.4, 15, 12, 3, true).rotateX(Math.PI / 2).scale(1, 1.08, 1), on(0, -18.6, 150.2, 0.1), 'scarf', [[NAMES.indexOf('Neck'), 0.55], [NAMES.indexOf('Spine2'), 0.45]]),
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
    out.push(...plate(m, 11.5, { ...at, up: 6.2 }, 13.5));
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
      ...plate(m, 11.5, { ...at, up: 7.6 }, 9 - deep * 0.25, -3.4),
    ];
  },
  beanie: (m) => [
    ...shell(m, { on: [1], planes: [brow(173.8, 165.6)], out: 1.1, swatch: 'knit', puff: (p) => Math.max(0, p.z - 172) * 0.16, span: 30 }),
    ...shell(m, { on: [1], planes: [brow(173.2, 165), brow(177.8, 169.6).map((x) => -x)], out: 1.9, swatch: 'knit', span: 30 }),
    ...shell(m, { on: [1], planes: [brow(174.5, 166.3), brow(176.5, 168.3).map((x) => -x)], out: 2.15, swatch: 'club', span: 30 }),
  ],
  cap(m) {
    const out = shell(m, { on: [1], planes: [brow(173.6, 166.8)], out: 1, swatch: 'cloth', puff: (p) => Math.max(0, p.z - 174) * 0.12 });
    out.push(...shell(m, { on: [1], planes: [brow(173.8, 167), brow(176, 169.2).map((x) => -x)], out: 1.25, swatch: 'club', span: 30 }));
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
      if (i < N) for (let k = 0; k < 4; k++) { const [q, r] = [i * 4 + k, i * 4 + ((k + 1) % 4)]; index.push(q, r + 4, r, q, q + 4, r + 4); }
    }
    visor.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setIndex(index);
    const flat = visor.toNonIndexed();
    flat.computeVertexNormals();
    return [...out, ...solid(m, flat, new THREE.Matrix4().makeTranslation(0, SKULL[1], 174.4), 'cloth', bone('Head'))];
  },
  headset(m) {
    const at = (x) => new THREE.Matrix4().makeTranslation(x, SKULL[1] + 0.5, SKULL[2] - 1);
    const cup = () => new THREE.CylinderGeometry(3.7, 4.5, 3.4, 14).rotateZ(-Math.PI / 2);
    return [
      ...solid(m, cup(), at(10.4), 'hard', bone('Head')), ...solid(m, cup().rotateZ(Math.PI), at(-10.4), 'hard', bone('Head')),
      ...solid(m, new THREE.TorusGeometry(11.4, 0.95, 5, 16, Math.PI).rotateX(Math.PI / 2).scale(1, 1.6, 1.22), at(0), 'hard', bone('Head')),
      // A haste sai da concha e contorna o rosto até a boca.
      ...solid(m, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-11, 0.5, -3], [-10.4, 6, -6.4], [-7.6, 10.6, -8], [-4, 12.6, -8.2]].map(vec)), 8, 0.36, 5), at(0), 'hard', bone('Head')),
      ...solid(m, new THREE.SphereGeometry(0.95, 7, 5).translate(-3.6, 12.6, -8.2), at(0), 'hard', bone('Head')),
    ];
  },
  /** Viseira balística levantada, com as duas dobradiças: a aba grossa por cima da testa. */
  visor(m) {
    const head = bone('Head');
    const hinge = (s) => solid(m, barrel(2.7, 2.3, 2.6, 10).rotateZ(-s * Math.PI / 2), on(s * 12.2, -17.5, 172.2), 'hard', head);
    const plate = bent([13.2, 15.2], 11.5, 1.36, 0.7, 12).translate(0, 0, -5.4);
    return [...solid(m, plate, on(0, -18.2, 171.8, 0.98), 'hard', head), ...hinge(1), ...hinge(-1)];
  },
  /** Visão noturna virada para cima, com o braço na frente do capacete e a bateria atrás. */
  nvg(m) {
    const head = bone('Head');
    const tilt = 0.42;
    const tube = (x) => [
      ...solid(m, barrel(2, 2.5, 7.8).rotateX(Math.PI / 2 + tilt), on(x, -4.9, 184.2), 'hard', head),
      ...solid(m, barrel(1.5, 1.7, 2.2, 8).rotateX(Math.PI / 2 + tilt), on(x, -7.2, 179.5), 'hard', head),
    ];
    return [
      ...tube(3.3), ...tube(-3.3), ...solid(m, box(8.4, 2.4, 3), on(0, -5.7, 181.9, tilt), 'hard', head),
      ...solid(m, box(3.2, 3, 8.4), on(0, -7.3, 177.4, 0.24), 'hard', head), ...solid(m, pouch(8.4, 5, 3.6, 0.8), on(0, -32.4, 171.4, Math.PI / 2, Math.PI, 0), 'harness', head),
    ];
  },
  /** Máscara de gás: focinho, filtro de lado e as duas lentes. */
  mask(m) {
    const head = bone('Head');
    const shape = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(8.4, 8.6, 9.6);
    const lens = (s) => solid(m, new THREE.CylinderGeometry(2.9, 3.4, 1.5, 12), on(s * 3.9, -5.4, 167.4, 0.06, 0, -s * 0.36), 'glass', head);
    return [
      ...solid(m, shape, on(0, -13.4, 162), 'hood', head), ...lens(1), ...lens(-1),
      ...solid(m, barrel(3, 2.7, 4.6), on(0, -3.4, 157.6, -0.42), 'harness', head),
      ...solid(m, barrel(3.7, 3.7, 5.6, 12), on(-7.4, -5.6, 156.6, -0.3, 0, 0.86), 'hard', head),
    ];
  },
  /** Ombreiras duras: o contorno fica largo e quadrado. O escudo do braço sobe para cima delas. */
  guards(m) {
    return ['Left', 'Right'].flatMap((name) => {
      const arm = bone(`${name}Arm`);
      const s = Math.sign(rest(`${name}Arm`).x);
      // O tubo corre ao longo do braço, com a chapa virada para fora: para cima, na pose em T.
      const turn = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -s, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-s, 0, 0));
      const at = (x) => turn.clone().setPosition(s * x, -20, 137.4);
      return [
        ...solid(m, bent([9.6, 9.8], 12.4, 1.32, 0.9, 8, 0.5), at(25.4), 'webbing', arm), ...solid(m, bent([9, 9], 6.4, 1.12, 0.8, 8), at(33.2), 'webbing', arm),
        ...solid(m, new THREE.PlaneGeometry(8, 8), new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -s, 0), new THREE.Vector3(-s, 0, 0), new THREE.Vector3(0, 0, 1)).setPosition(s * 25.6, -20, 148.6), 'crest', arm),
      ];
    });
  },
  /** Gola balística: abre para cima em volta do pescoço e fecha o vão entre o capacete e o colete. */
  collar: (m) => solid(m, bent([10.4, 10.8], 8.6, 2.35, 1.2, 14, 2.2), on(0, -19.4, 151.4, -0.12, 0, Math.PI), 'webbing', [[NAMES.indexOf('Neck'), 0.45], [NAMES.indexOf('Spine2'), 0.55]]),
  /** Capuz do moletom vestido por cima da balaclava. */
  hood(m) {
    return shell(m, { on: [1], planes: [TEMPLE, [0, 0, 1, 152.4]], out: 2.2, swatch: 'hood', span: 34, puff: (p) => Math.max(0, p.z - 170) * 0.16 + Math.max(0, -22 - p.y) * 0.22 });
  },
  /** Lenço que cobre a cabeça e o pescoço, com a ponta caída nas costas. */
  shemagh(m) {
    const fold = (p) => 0.55 * Math.abs(Math.sin(p.z * 0.62 + p.y * 0.34)) + 0.3 * Math.abs(Math.sin(p.z * 1.5 - p.y * 0.8));
    const crown = [0, 0, 1, 172.4];
    const cloth = (planes) => shell(m, { on: [1], planes, out: 1.7, swatch: 'scarf', span: 30, puff: fold });
    const tail = pouch(17, 14, 2.6, 1.1, 1);
    const pos = tail.getAttribute('position');
    // A ponta afina embaixo, e acaba antes do escudo das costas.
    for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (0.62 + 0.38 * THREE.MathUtils.smoothstep(pos.getY(i), -7, 4)));
    tail.computeVertexNormals();
    return [
      // Em dois pedaços, para a borda passar em volta da fresta dos olhos: por cima da testa e por trás da têmpora.
      ...cloth([crown]), ...cloth([crown.map((x) => -x), TEMPLE, brow(173.4, 153)]), ...WEAR.scarf(m),
      ...stick(m, tail, { face: 'back', x: 2, z: 145, lean: 0.4, swatch: 'scarf', sink: -0.6 }),
    ];
  },
  /** Bolsa a tiracolo atrás do quadril, com a alça cruzando o tronco. */
  satchel(m) {
    const at = { face: 'back', x: 6.5, z: 99, lean: 0.25 };
    const slope = 1.62;
    return [
      ...stick(m, pouch(27, 20, 9.5, 2.6, 2), { ...at, swatch: 'webbing', sink: 0.6 }), ...stick(m, pouch(28, 11, 11, 2.4), { ...at, up: 5.4, swatch: 'cloth', sink: 0.6 }),
      // Nas costas a alça passa por baixo do remendo: por cima, ela riscava o nick.
      ...[[[0, 1, 0, -14]], [[0, -1, 0, 14], [0, 0, 1, 137.2]], [[0, -1, 0, 14], [0, 0, -1, -124.2]]].flatMap((where) => (
        shell(m, { planes: [[slope, 0, 1, 124], [-slope, 0, -1, -133], [0, 0, 1, 97], [0, 0, -1, -152], ...where], out: 1.3, swatch: 'harness' }))),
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
  CT: { always: ['crest'], loose: ['knees', 'visor', 'mask', 'radio'] }, CT2: { always: ['crest'], loose: ['nvg', 'guards', 'collar'] },
  TR: { always: ['rig', 'thigh', 'neck', 'crest'], loose: ['knees', 'beanie', 'cap', 'headset', 'shemagh'] }, TR2: { always: ['rig', 'thigh', 'neck', 'crest'], loose: ['pack', 'hood', 'satchel', 'scarf'] },
};

// ─── O corpo no atlas ────────────────────────────────────────────────────────

/** Árvore de caixas sobre os triângulos. O que ela devolve diz a que distância um raio bate, ou `far` se não bate antes. */
function tree(position, index) {
  const n = index.length / 3;
  const [tri, mid] = [new Float32Array(n * 9), new Float32Array(n * 3)];
  for (let i = 0; i < n * 9; i++) {
    const x = position[index[Math.floor(i / 3)] * 3 + (i % 3)];
    tri[i] = x;
    mid[Math.floor(i / 9) * 3 + (i % 3)] += x / 3;
  }
  const order = Uint32Array.from({ length: n }, (_, i) => i);
  const [boxes, from, count, right] = [[], [], [], []];
  const grow = (a, b) => {
    const me = from.length;
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = a; i < b; i++) for (let k = 0; k < 9; k++) {
      const x = tri[order[i] * 9 + k];
      if (x < box[k % 3]) box[k % 3] = x;
      if (x > box[3 + (k % 3)]) box[3 + (k % 3)] = x;
    }
    boxes.push(...box);
    from.push(a);
    count.push(b - a <= 4 ? b - a : 0);
    right.push(0);
    if (b - a <= 4) return me;
    const size = [0, 1, 2].map((k) => box[3 + k] - box[k]);
    const axis = size.indexOf(Math.max(...size));
    order.subarray(a, b).sort((p, q) => mid[p * 3 + axis] - mid[q * 3 + axis]);
    const half = (a + b) >> 1;
    grow(a, half);
    right[me] = grow(half, b);
    return me;
  };
  grow(0, n);
  const box = Float32Array.from(boxes);
  const stack = new Int32Array(64);
  const [nodes, first, size, other] = [box, Int32Array.from(from), Int32Array.from(count), Int32Array.from(right)];
  // São milhões de raios: aqui dentro nada cria objeto.
  return (ox, oy, oz, dx, dy, dz, reach) => {
    const ix = 1 / dx; const iy = 1 / dy; const iz = 1 / dz;
    let far = reach;
    let top = 1;
    stack[0] = 0;
    while (top) {
      const k = stack[--top];
      const b = k * 6;
      let p = (nodes[b] - ox) * ix; let q = (nodes[b + 3] - ox) * ix;
      let enter = Math.min(p, q); let leave = Math.max(p, q);
      p = (nodes[b + 1] - oy) * iy; q = (nodes[b + 4] - oy) * iy;
      enter = Math.max(enter, Math.min(p, q)); leave = Math.min(leave, Math.max(p, q));
      p = (nodes[b + 2] - oz) * iz; q = (nodes[b + 5] - oz) * iz;
      enter = Math.max(enter, Math.min(p, q)); leave = Math.min(leave, Math.max(p, q));
      if (enter > leave || leave < 0 || enter > far) continue;
      if (!size[k]) { stack[top++] = other[k]; stack[top++] = k + 1; continue; }
      for (let i = first[k]; i < first[k] + size[k]; i++) {
        const t = order[i] * 9;
        const ax = tri[t]; const ay = tri[t + 1]; const az = tri[t + 2];
        const ux = tri[t + 3] - ax; const uy = tri[t + 4] - ay; const uz = tri[t + 5] - az;
        const vx = tri[t + 6] - ax; const vy = tri[t + 7] - ay; const vz = tri[t + 8] - az;
        const hx = dy * vz - dz * vy; const hy = dz * vx - dx * vz; const hz = dx * vy - dy * vx;
        const det = ux * hx + uy * hy + uz * hz;
        if (Math.abs(det) < 1e-9) continue;
        const sx = ox - ax; const sy = oy - ay; const sz = oz - az;
        const u = (sx * hx + sy * hy + sz * hz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * uz - sz * uy; const qy = sz * ux - sx * uz; const qz = sx * uy - sy * ux;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const hit = (vx * qx + vy * qy + vz * qz) / det;
        if (hit > 1e-3 && hit < far) far = hit;
      }
    }
    return far;
  };
}

/**
 * Tira o triângulo que nenhum lado de fora vê: a nuca dentro do capacete, a barriga atrás dos bolsos. Olha do meio e perto dos
 * três cantos; o que se abre quando o corpo dobra (axila, virilha) está aberto na pose em T, então fica.
 */
function hollowed(m, index, probe = m.index) {
  const hit = tree(m.position, probe);
  const [a, b, c, n, p, side, up, d] = Array.from({ length: 8 }, () => new THREE.Vector3());
  const seen = (t) => {
    [a, b, c].forEach((v, k) => v.fromArray(m.position, index[t + k] * 3));
    n.subVectors(b, a).cross(p.subVectors(c, a));
    if (n.lengthSq() < 1e-10) return false;
    n.normalize();
    side.set(Math.abs(n.z) < 0.9 ? 0 : 1, 0, Math.abs(n.z) < 0.9 ? 1 : 0).cross(n).normalize();
    up.crossVectors(n, side);
    for (const [u, v] of [[1 / 3, 1 / 3], [0.06, 0.06], [0.88, 0.06], [0.06, 0.88]]) {
      p.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v).addScaledVector(n, 0.05);
      for (let k = 0; k < RAYS * 3; k += 3) {
        d.copy(side).multiplyScalar(FAN[k]).addScaledVector(up, FAN[k + 1]).addScaledVector(n, FAN[k + 2]);
        if (hit(p.x, p.y, p.z, d.x, d.y, d.z, 60) >= 60) return true;
      }
    }
    return false;
  };
  // Quem encosta num triângulo à vista também fica: o corpo dobra, a peça de cima anda, e sem ele se via o céu por dentro do boneco.
  const spot = (i) => [0, 1, 2].map((k) => m.position[i * 3 + k].toFixed(2)).join();
  const open = Array.from({ length: index.length / 3 }, (_, t) => seen(t * 3));
  const edge = new Set(index.filter((_, i) => open[Math.floor(i / 3)]).map(spot));
  return index.filter((_, i) => { const t = i - (i % 3); return open[t / 3] || [0, 1, 2].some((k) => edge.has(spot(index[t + k]))); });
}

/** Que ponto do corpo cai em cada texel do atlas: posição e normal em cm do Soldier. Quem pinta sabe onde está no corpo. */
function chart(m, W, H) {
  const at = new Float32Array(W * H * 3);
  const normal = new Float32Array(W * H * 3);
  const seen = new Uint8Array(W * H);
  for (let t = 0; t < m.skin; t += 3) {
    const [a, b, c] = [m.index[t], m.index[t + 1], m.index[t + 2]];
    const [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((i) => [m.uv[i * 2] * W - 0.5, m.uv[i * 2 + 1] * H - 0.5]);
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    // Um texel de folga em volta: a borda da ilha também precisa saber onde está.
    const slack = 1.1 * Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)) / Math.abs(area);
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1)); y <= Math.min(H - 1, Math.ceil(Math.max(ay, by, cy) + 1)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1)); x <= Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx) + 1)); x++) {
        const v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area;
        const w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
        const u = 1 - v - w;
        const out = Math.min(u, v, w);
        const i = y * W + x;
        // Dentro do triângulo manda; na folga, só onde ninguém passou.
        if (out < -slack || (out < 0 && seen[i])) continue;
        seen[i] = out < 0 ? 1 : 2;
        for (let k = 0; k < 3; k++) {
          at[i * 3 + k] = u * m.position[a * 3 + k] + v * m.position[b * 3 + k] + w * m.position[c * 3 + k];
          normal[i * 3 + k] = u * m.normal[a * 3 + k] + v * m.normal[b * 3 + k] + w * m.normal[c * 3 + k];
        }
      }
    }
  }
  return { W, H, at, normal, seen };
}

/** Raios em volta da normal, mais juntos perto dela, e até onde procuram, em cm. */
const RAYS = 28;
const REACH = 11;
const FAN = Float32Array.from({ length: RAYS * 3 }, (_, k) => {
  const [r, a] = [Math.sqrt((Math.floor(k / 3) + 0.5) / RAYS), Math.floor(k / 3) * 2.399963];
  return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)][k % 3];
});

/** Quanto do entorno próximo cada ponto do corpo vestido vê, de 0 a 1: embaixo do bolso, do cinto e da gola é escuro. */
function contact({ W, H, at, normal, seen }, hit) {
  const open = new Float32Array(W * H).fill(1);
  for (let i = 0; i < W * H; i++) {
    if (!seen[i]) continue;
    const j = i * 3;
    const l = Math.hypot(normal[j], normal[j + 1], normal[j + 2]) || 1;
    const nx = normal[j] / l; const ny = normal[j + 1] / l; const nz = normal[j + 2] / l;
    // Base em volta da normal, girada por ponto para o grão não formar desenho.
    const s = nz >= 0 ? 1 : -1;
    const a = -1 / (s + nz); const b = nx * ny * a;
    const spin = (Math.sin(i * 12.9898) * 43758.5453) % 6.2832;
    const c = Math.cos(spin); const d = Math.sin(spin);
    const ox = at[j] + nx * 0.3; const oy = at[j + 1] + ny * 0.3; const oz = at[j + 2] + nz * 0.3;
    let shut = 0;
    for (let k = 0; k < RAYS * 3; k += 3) {
      const x = FAN[k] * c - FAN[k + 1] * d; const y = FAN[k] * d + FAN[k + 1] * c; const z = FAN[k + 2];
      shut += 1 - hit(ox, oy, oz, x * (1 + s * nx * nx * a) + y * b + z * nx, x * s * b + y * (s + ny * ny * a) + z * ny, z * nz - x * s * nx - y * ny, REACH) / REACH;
    }
    open[i] = 1 - shut / RAYS;
  }
  return open;
}

/**
 * Sombra de quem está por baixo de outra peça: gola na pele, colete na camisa, bota na calça. A distância é medida no corpo,
 * e não na foto, porque quase sempre a peça de cima está em outra ilha da textura.
 */
const TUCK = 2.4;
function tucked(map, layer) {
  const { W, H, at, normal, seen } = map;
  const shade = new Float32Array(W * H).fill(1);
  const cell = (x) => Math.floor(x / TUCK) + 512;
  const grid = new Map();
  for (let i = 0; i < W * H; i++) {
    if (seen[i] !== 2 || layer[i] < 2) continue;
    const key = (cell(at[i * 3]) * 1024 + cell(at[i * 3 + 1])) * 1024 + cell(at[i * 3 + 2]);
    const box = grid.get(key);
    if (box) { box.ids.push(i); box.top = Math.max(box.top, layer[i]); } else grid.set(key, { ids: [i], top: layer[i] });
  }
  for (let i = 0; i < W * H; i++) {
    if (!seen[i]) continue;
    const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
    let near = TUCK * TUCK;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      const box = grid.get(((cell(x) + a) * 1024 + cell(y) + b) * 1024 + cell(z) + c);
      // Ali só tem pano da mesma altura ou mais baixo: ninguém faz sombra.
      if (!box || box.top <= layer[i]) continue;
      for (const j of box.ids) {
        if (layer[j] <= layer[i]) continue;
        const d = (at[j * 3] - x) ** 2 + (at[j * 3 + 1] - y) ** 2 + (at[j * 3 + 2] - z) ** 2;
        if (d < near && normal[i * 3] * normal[j * 3] + normal[i * 3 + 1] * normal[j * 3 + 1] + normal[i * 3 + 2] * normal[j * 3 + 2] > -0.3) near = d;
      }
    }
    shade[i] = 1 - 0.62 * (1 - Math.sqrt(near) / TUCK) ** 1.6;
  }
  return shade;
}

/** Tira o grão da sombra e a espalha para fora das ilhas: na borda, a textura lê o vizinho. */
function spread({ W, H, seen }, shade) {
  const known = Uint8Array.from(seen, (x) => (x ? 1 : 0));
  for (let pass = 0; pass < 8; pass++) {
    const [next, grown] = [shade.slice(), known.slice()];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // Uma volta alisa; as outras só enchem a margem.
      if (known[i] && pass > 0) continue;
      let [sum, n] = [0, 0];
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) if (known[v * W + u]) { sum += shade[v * W + u]; n++; }
      if (!n) continue;
      next[i] = sum / n;
      grown[i] = 1;
    }
    shade = next;
    known.set(grown);
  }
  return shade;
}

/** Ponto solto da foto não vira remendo: cada texel fica com o material da maioria em volta. */
function settle(kinds, size) {
  const out = kinds.slice();
  const votes = new Uint8Array(KINDS.length);
  for (let y = 2; y < size - 2; y++) for (let x = 2; x < size - 2; x++) {
    votes.fill(0);
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) votes[kinds[(y + v) * size + x + u]]++;
    let best = kinds[y * size + x];
    for (let k = 0; k < votes.length; k++) if (votes[k] > votes[best]) best = k;
    out[y * size + x] = best;
  }
  return out;
}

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
  glass: () => 0.6,
  hard: (x, y) => 0.12 * noise(x / 14, y / 14) + 0.05 * noise(x / 1.3, y / 5),
  club: (x, y) => 0.5 + 0.22 * Math.abs(Math.sin(((x + y) * Math.PI) / 4)) + 0.12 * noise(x / 1.6, y / 1.6),
  crest: (x, y) => 0.62 + 0.1 * noise(x / 1.4, y / 1.4),
  hood: (x, y) => 0.8 * noise(x / 14, y / 20) + 0.3 * noise(x / 5, y / 7) + 0.1 * noise(x / 1.5, y / 1.5),
};
const DARK = { glass: () => [0.03, 0.037, 0.047], harness: (side) => (side === 'CT' ? [0.028, 0.03, 0.037] : [0.043, 0.036, 0.024]), hard: () => [0.036, 0.036, 0.038] };
/** Alfa do que é do clube. Nunca zero: aí o WebP jogaria a cor fora. */
const CLUB_ALPHA = 128;
/** Poeira do mapa, que sobe da sola: [quanto pega, até que altura em cm]. */
const DUST = { boot: [0.24, 11], pants: [0.28, 44], black: [0.18, 50] };
const SAND = [0.33, 0.275, 0.195];

/** Fitas costuradas no colete liso do TR, onde se prendem os bolsos: altura de 0 a 1 por ponto do corpo. */
function webbing(x, y, z, facing) {
  if (z < 101 || z > 139 || Math.abs(facing) < 0.5) return 0;
  const row = ((z - 101) / 4) % 1;
  if (row > 0.64) return 0;
  const seam = Math.abs(((x / 4 + 40.5) % 1) - 0.5) * 4;
  return THREE.MathUtils.clamp(Math.min(row, 0.64 - row) * 4 / 0.3, 0, 1) * (0.45 + 0.55 * THREE.MathUtils.smoothstep(seam, 0.12, 0.4));
}

/**
 * O que é do clube e vai pintado no próprio corpo, pelo lugar dele e não pela foto: quantos cm faltam para a borda da faixa,
 * negativo fora dela. A braçadeira fica no meio do braço, abaixo do escudo; no camuflado, a fita dá a volta no pano do capacete;
 * na cabeça sem gorro, a faixa vai na testa; no colete do CT, na alça do ombro.
 */
const [BROW_LOW, BROW_HIGH] = [brow(173.4, 165), brow(175.8, 167.4)];
const above = ([, ny, nz, d], y, z) => (ny * y + nz * z - d) / Math.hypot(ny, nz);
function ribbon(name, kind, x, y, z) {
  if (kind === 'top') return 3.1 - Math.abs(Math.abs(x) - 37.4);
  if (kind === 'shell' && name === 'CT2') return Math.min(above(HELMET_LOW, y, z), -above(HELMET_HIGH, y, z));
  if (kind === 'gear' && z > 150 && name.startsWith('TR')) return Math.min(above(BROW_LOW, y, z), -above(BROW_HIGH, y, z));
  if (kind === 'gear' && z > SHOULDER && z < 150 && name.startsWith('CT')) return Math.min(z - SHOULDER, 2.3 - Math.abs(Math.abs(x) - 11));
  return -1;
}
const [HELMET_LOW, HELMET_HIGH] = [brow(174.2, 166.6), brow(177, 169.4)];

/** Cor, relevo e máscara do atlas de um corpo. `worn` são os triângulos do corpo com o que ele nunca tira. */
async function paint(name, parts, side, m, worn) {
  const [W, H] = ATLAS;
  const { clamp, smoothstep } = THREE.MathUtils;
  const color = Buffer.alloc(W * H * 4, 34);
  const bump = Buffer.alloc(W * H * 3);
  const cover = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) { bump.set([128, 128, 255], i * 3); cover[i * 3 + 1] = 215; color[i * 4 + 3] = 255; }
  const put = (to, rgb, n, dye, rough, club = false) => {
    for (let k = 0; k < 3; k++) color[to * 4 + k] = toByte(rgb[k]);
    color[to * 4 + 3] = club ? CLUB_ALPHA : 255;
    bump.set(n, to * 3);
    cover.set([dye[0] * 255, Math.round(rough * 255), dye[1] * 255], to * 3);
  };
  // Primeiro, o que é cada texel de cada foto: a sombra entre as peças precisa de todas.
  const photos = [];
  const layer = new Uint8Array((W * H) / 4);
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
    const loose = new Uint8Array(size * size);
    for (let i = 0; i < size * size; i++) {
      const [r, g, b] = [rgb[i * 3] / 255, rgb[i * 3 + 1] / 255, rgb[i * 3 + 2] / 255];
      loose[i] = KINDS.indexOf(REGION[part](u0 + ((i % size) + 0.5) / size * (u1 - u0), v0 + (Math.floor(i / size) + 0.5) / size * (v1 - v0), r, g, b));
    }
    const kinds = settle(loose, size);
    const mean = KINDS.map(() => [0, 0]);
    for (let i = 0; i < size * size; i++) {
      if (rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2] < 8) continue;
      mean[kinds[i]][0] += luma(LINEAR[rgb[i * 3]], LINEAR[rgb[i * 3 + 1]], LINEAR[rgb[i * 3 + 2]]);
      mean[kinds[i]][1]++;
    }
    for (let y = 0; y < size; y += 2) for (let x = 0; x < size; x += 2) layer[((ay + y) / 2) * (W / 2) + (ax + x) / 2] = LAYER[KINDS[kinds[y * size + x]]];
    photos.push({ part, ax, ay, size, rgb, nor, spec, flat, kinds, mean: mean.map(([sum, n]) => sum / (n || 1) || 1) });
  }
  const [body, half, quarter] = [1, 2, 4].map((k) => chart(m, W / k, H / k));
  /** Lê um mapa menor que o atlas no lugar de um texel dele, com mistura entre os vizinhos. */
  const reader = ({ W: w, H: h }, data) => (x, y) => {
    const [fx, fy] = [clamp(((x + 0.5) * w) / W - 0.5, 0, w - 1.001), clamp(((y + 0.5) * h) / H - 0.5, 0, h - 1.001)];
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
    const at = iy * w + ix;
    return (data[at] * (1 - fx + ix) + data[at + 1] * (fx - ix)) * (1 - fy + iy) + (data[at + w] * (1 - fx + ix) + data[at + w + 1] * (fx - ix)) * (fy - iy);
  };
  // A sombra do entorno é larga e cabe num mapa pequeno; a de contato é um fio e pede o dobro.
  const [openAt, tuckAt] = [reader(quarter, spread(quarter, contact(quarter, tree(m.position, worn)))), reader(half, spread(half, tucked(half, layer)))];
  // Pano liso e aberto fica em 1; o fundo da dobra, embaixo do bolso e debaixo do cinto descem.
  const shadeAt = (x, y) => (0.34 + 0.66 * smoothstep(openAt(x, y), 0.3, 0.9)) * tuckAt(x, y);
  let sole = Infinity;
  for (let i = 2; i < m.position.length; i += 3) sole = Math.min(sole, m.position[i]);
  const strips = name === 'TR' ? (to) => (body.seen[to] ? webbing(body.at[to * 3], body.at[to * 3 + 1], body.at[to * 3 + 2], body.normal[to * 3 + 1]) : 0) : null;
  for (const { part, ax, ay, size, rgb, nor, spec, flat, kinds, mean } of photos) {
    const n = [0, 0, 0];
    // Do rosto só se vê a fresta dos olhos: a pele dela fica acesa, para a cabeça ter frente de longe, e o olho não.
    const skin = (r, b) => 1 + (part === HEAD.part ? 0.42 * smoothstep(r / Math.max(b, 0.01), 1.3, 1.9) : 0);
    for (let i = 0; i < size * size; i++) {
      const [x, y] = [i % size, Math.floor(i / size)];
      const to = (ay + y) * W + ax + x;
      const edge = body.seen[to] ? ribbon(name, KINDS[kinds[i]], body.at[to * 3], body.at[to * 3 + 1], body.at[to * 3 + 2]) : -1;
      const kind = edge > 0 ? 'club' : KINDS[kinds[i]];
      const dye = DYE[kind];
      const [r, g, b] = [LINEAR[rgb[i * 3]], LINEAR[rgb[i * 3 + 1]], LINEAR[rgb[i * 3 + 2]]];
      const photo = luma(r, g, b) / mean[kinds[i]];
      // Embaixo do capacete a sombra é funda: na cabeça ela pega menos, para a máscara não virar um buraco.
      const dark = shadeAt(ax + x, ay + y) ** (part === HEAD.part ? 0.5 : 1);
      let detail = flat[i] ? 0.95 : clamp(photo ** 0.85, 0.14, 2.2);
      // A faixa é outro pano por cima deste: da dobra de baixo sobra pouco, e a borda tem costura.
      if (edge > 0) detail = (0.7 + 0.3 * detail) * (KINDS[kinds[i]] === 'top' ? 0.2 + 0.8 * smoothstep(edge, 0.3, 0.55) : 0.5 + 0.5 * smoothstep(edge, 0, 0.4)) * (1 - 0.22 * smoothstep(edge, 0.75, 0.85) * (1 - smoothstep(edge, 0.95, 1.05)));
      else if (edge > -0.5) detail *= 1 - 0.4 * (1 + edge / 0.5);
      const [dull, shine, least] = ROUGH[kind];
      let rough = Math.max(least, dull - shine * (spec[i * 3] / 255));
      for (let k = 0; k < 3; k++) n[k] = nor[i * 3 + k] / 127.5 - 1;
      const [px, py, pz] = [body.at[to * 3], body.at[to * 3 + 1], body.at[to * 3 + 2] - sole];
      const spots = body.seen[to] ? noise(px / 5 + pz / 9 + 40, py / 5 - pz / 4 + 90) * 0.6 + noise(px / 1.7 + 70, pz / 1.7 + py / 2 + 20) * 0.4 : 0.5;
      if (strips && kind === 'gear' && x > 0 && x < size - 1 && y > 0 && y < size - 1) {
        const here = strips(to);
        // Degrau de 2 mm: a inclinação sai da distância de verdade entre os texels vizinhos.
        const slope = (a, c) => (body.seen[a] && body.seen[c] ? (0.18 * (strips(c) - strips(a))) / Math.max(0.05, Math.hypot(...[0, 1, 2].map((k) => body.at[c * 3 + k] - body.at[a * 3 + k]))) : 0);
        n[0] -= clamp(slope(to - 1, to + 1), -1, 1) * 1.2;
        n[1] += clamp(slope(to - W, to + W), -1, 1) * 1.2;
        detail *= 0.9 + 0.2 * here;
      }
      const relief = dye && kind !== 'shell' ? 1.3 : 1.1;
      n[0] *= relief; n[1] *= relief;
      const length = Math.hypot(...n) || 1;
      // Quina gasta: onde o relevo salta, o náilon desbota e o metal aparece.
      if (!flat[i] && ['gear', 'shell', 'black', 'metal', 'boot', 'glove'].includes(kind) && x > 0 && x < size - 1 && y > 0 && y < size - 1) {
        const bulge = (nor[(i + 1) * 3] - nor[(i - 1) * 3] - nor[(i + size) * 3 + 1] + nor[(i - size) * 3 + 1]) / 255;
        const worn = smoothstep(bulge, 0.1, 0.5) * smoothstep(spots, 0.25, 0.7);
        detail *= 1 + worn * (kind === 'gear' ? 0.6 : 1.3);
        rough = Math.min(1, rough + worn * 0.1);
      }
      // Sujeira mora na dobra: escura e puxada para o marrom.
      const grime = clamp((1 - photo) * 0.5 + (1 - dark) * 0.5, 0, 0.7);
      const light = detail * dark;
      const base = kind === 'skin' ? [r * 0.6, g * 0.76, b * 0.76].map((c) => c * skin(r, b) * dark) : (dye ? [CLOTH_GREY, CLOTH_GREY, CLOTH_GREY] : FIXED[kind](side)).map((c, k) => c * light * (1 - grime * [0.06, 0.14, 0.24][k]));
      const [most, high] = DUST[kind] ?? [0, 1];
      const dust = body.seen[to] ? most * clamp(1 - pz / high, 0, 1) ** 1.3 * (0.35 + 0.65 * smoothstep(spots, 0.2, 0.75)) * (0.55 + 0.45 * dark) : 0;
      const mix = base.map((c, k) => c + (SAND[k] * (0.5 + 0.5 * light) - c) * dust);
      put(to, mix, n.map((v) => Math.round(127.5 + (127.5 * v) / length)), (dye ?? [0, 0]).map((c) => c * (1 - Math.min(0.8, dust * 1.7))), Math.min(1, rough + dust * 0.4), kind === 'club');
    }
  }
  for (const [key, [x0, y0, w, h]] of Object.entries(SWATCH)) {
    const relief = RELIEF[key];
    const dye = { webbing: DYE.gear, cloth: DYE.gear, scarf: DYE.pants, knit: DYE.pants, hood: DYE.top }[key] ?? [0, 0];
    const tint = (d) => (DARK[key] ? DARK[key](side).map((x) => x * d) : [0, 0, 0].fill(CLOTH_GREY * d));
    // Bolso, mochila e casco têm a borda escura, onde encostam no pano, e um vivo claro logo depois.
    const sewn = !['scarf', 'knit', 'hood', 'glass'].includes(key);
    const hem = (x, y) => {
      if (!sewn) return 1;
      const edge = Math.min(x, w - 1 - x, y, h - 1 - y);
      return (0.45 + 0.55 * smoothstep(edge, 0, 6)) * (1 + 0.28 * smoothstep(edge, 5, 7) * (1 - smoothstep(edge, 8, 11)));
    };
    if (relief) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const here = relief(x, y);
        const n = new THREE.Vector3((here - relief(x + 1, y)) * 2.4, (relief(x, y + 1) - here) * 2.4, 1).normalize();
        const rough = key === 'hard' ? 0.4 + 0.16 * noise(x / 9, y / 9) : { cloth: 0.88, scarf: 0.96, knit: 0.98, club: 0.86, crest: 0.8, hood: 0.95, glass: 0.12 }[key];
        put((y0 + y) * W + x0 + x, tint((0.62 + 0.55 * here) * hem(x, y)), n.toArray().map((v) => Math.round(127.5 + 127.5 * v)), dye, rough, key === 'club');
      }
      continue;
    }
    // Fitas do colete do soldado, com a costura de verdade.
    const p = { avatar: SOLDIER, part: 'sm005_body', crop: [0.35, 0.575, 0.46, 0.7] };
    const long = Math.max(w, h);
    const [rgb, nor] = await Promise.all(['color', 'normal'].map((k) => readPart(p, k, long)));
    const l = (i) => luma(LINEAR[rgb[i * 3]], LINEAR[rgb[i * 3 + 1]], LINEAR[rgb[i * 3 + 2]]);
    let mean = 0;
    for (let i = 0; i < long * long; i++) mean += l(i) / long ** 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = Math.floor((y / h) * long) * long + Math.floor((x / w) * long);
      put((y0 + y) * W + x0 + x, tint(clamp((l(i) / mean) ** 0.8, 0.2, 2) * hem(x, y)), nor.subarray(i * 3, i * 3 + 3), dye, 0.78);
    }
  }
  const image = (data, w, h, channels = 3) => sharp(data, { raw: { width: W, height: H, channels } }).resize(w, h);
  return {
    color: await image(color, W, H, 4).webp({ quality: 84, alphaQuality: 100 }).toBuffer(),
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
  const m = Object.assign(build(parts), { name });
  shed(m, parts);
  // As peças saem só da pele do corpo, nunca uma da outra.
  m.skin = m.index.length;
  if (name.startsWith('TR')) seat(m, police, [2, 3]);
  const { always, loose } = PIECES[name];
  const worn = [...m.index, ...always.flatMap((k) => WEAR[k](m))];
  const look = await paint(name, parts, name.slice(0, 2), m, worn);
  const shown = hollowed(m, worn, worn);
  console.log(name, 'escondidos', (worn.length - shown.length) / 3, 'triângulos');
  const meshes = new Map([[name, shown], ...loose.map((k) => [`${name}-${k}`, WEAR[k](m)])]);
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
