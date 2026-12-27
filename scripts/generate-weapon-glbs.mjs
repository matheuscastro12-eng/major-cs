// Gera public/models/weapons/*.glb a partir do mesmo desenho que o jogo usa como reserva síncrona (arsenal/), já com a oclusão assada.
// Uso: node scripts/generate-weapon-glbs.mjs [ak47 gear ...]   (Node 23.6+ lê os .ts direto; sem nome, gera todos)
// Cada malha leva `userData.part` = "parte|material"; os materiais finais são os da WeaponLibrary. Cada arma sai em duas versões:
// a de 1ª pessoa e a de longe, com menos triângulos, que os outros jogadores carregam.
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { ARSENAL } from '../src/v3/engine/render3d/arsenal/draws.ts';
import { Kit } from '../src/v3/engine/render3d/arsenal/kit.ts';
import { modelName, parseModelGlb, WEAPON_GLB } from '../src/v3/engine/render3d/weaponModels.ts';
import { WeaponLibrary } from '../src/v3/engine/render3d/weapons3d.ts';

// O exportador só usa FileReader para ler Blob, e o Node não tem.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onloadend?.();
    });
  }
};

const OUT = new URL('../public/models/weapons/', import.meta.url);

// ─── Oclusão ─────────────────────────────────────────────────────────────────

/** Até onde uma peça sombreia a outra, em metros, e quantos raios por vértice. */
const REACH = 0.055;
const RAYS = 48;

/** Árvore de caixas sobre todos os triângulos da arma, para o raio só visitar o que está no caminho. */
function treeOf(parts) {
  const tris = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { geometry, material } of parts) {
    // Vidro deixa a luz passar.
    if (material === 'bottle') continue;
    const [p, index] = [geometry.getAttribute('position'), geometry.index];
    for (let i = 0; i < index.count; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, index.getX(i + k)));
      tris.push([a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z]);
    }
  }
  const build = (list) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const t of list) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], t[k], t[k] + t[k + 3], t[k] + t[k + 6]);
      max[k] = Math.max(max[k], t[k], t[k] + t[k + 3], t[k] + t[k + 6]);
    }
    if (list.length <= 6) return { min, max, list };
    const axis = [0, 1, 2].reduce((best, k) => (max[k] - min[k] > max[best] - min[best] ? k : best), 0);
    const mid = (t) => t[axis] * 3 + t[axis + 3] + t[axis + 6];
    list.sort((p, q) => mid(p) - mid(q));
    const half = list.length >> 1;
    return { min, max, left: build(list.slice(0, half)), right: build(list.slice(half)) };
  };
  return build(tris);
}

/** O último raio parou nas costas de um triângulo: partiu de dentro de uma peça fechada. */
let fromInside = false;

/** Distância até o primeiro triângulo, ou `far` se não bate em nada antes disso. */
function cast(node, o, d, far) {
  let [near, exit] = [0, far];
  for (let k = 0; k < 3; k++) {
    const inv = 1 / d[k];
    const [t0, t1] = [(node.min[k] - o[k]) * inv, (node.max[k] - o[k]) * inv];
    near = Math.max(near, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
  }
  if (!(near <= exit)) return far;
  if (!node.list) {
    const hit = cast(node.left, o, d, far);
    return cast(node.right, o, d, hit);
  }
  for (const [ax, ay, az, ux, uy, uz, vx, vy, vz] of node.list) {
    const [px, py, pz] = [d[1] * vz - d[2] * vy, d[2] * vx - d[0] * vz, d[0] * vy - d[1] * vx];
    const det = ux * px + uy * py + uz * pz;
    if (Math.abs(det) < 1e-14) continue;
    const [tx, ty, tz] = [o[0] - ax, o[1] - ay, o[2] - az];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const [qx, qy, qz] = [ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux];
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    if (t > 0 && t < far) [far, fromInside] = [t, det < 0];
  }
  return far;
}

/** Direções no hemisfério, mais juntas no topo (cosseno), em espiral de Fibonacci. */
const DOME = Array.from({ length: RAYS }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / RAYS);
  const a = i * 2.399963;
  return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)];
});

/**
 * Escreve a oclusão no primeiro canal de `surf`. Quem está perto tapa mais do que quem está no limite do alcance.
 * Triângulo comprido mede um pouco para dentro da face: o canto escuro de uma junta não pode tomar o cano inteiro. Ponto enterrado
 * em outra peça não conta, e quem só tem pontos enterrados herda dos vizinhos.
 */
function occlude(parts) {
  const whole = treeOf(parts);
  // O carregador sai da arma na recarga: a sombra do poço não pode ir com ele.
  const mags = parts.filter((p) => p.slot === 'mag');
  const alone = mags.length ? treeOf(mags) : whole;
  let tree = whole;
  const [n, u, v, a, b, c, at] = Array.from({ length: 7 }, () => new THREE.Vector3());
  /** Quanto do céu está tapado neste ponto, ou -1 quando ele está enterrado. */
  const shutAt = () => {
    const lift = 2.5e-4;
    const o = [at.x + n.x * lift, at.y + n.y * lift, at.z + n.z * lift];
    let [sum, buried] = [0, 0];
    for (const [x, y, z] of DOME) {
      fromInside = false;
      const far = cast(tree, o, [u.x * x + v.x * y + n.x * z, u.y * x + v.y * y + n.y * z, u.z * x + v.z * y + n.z * z], REACH);
      sum += (1 - far / REACH) ** 0.7;
      if (fromInside) buried++;
    }
    return buried > RAYS * 0.4 ? -1 : sum / RAYS;
  };
  for (const { slot, geometry } of parts) {
    tree = slot === 'mag' ? alone : whole;
    const [position, normal, surf] = ['position', 'normal', 'surf'].map((k) => geometry.getAttribute(k));
    const index = geometry.index.array;
    const faces = Array.from({ length: position.count }, () => []);
    for (let i = 0; i < index.length; i += 3) {
      [a, b, c].forEach((p, k) => p.fromBufferAttribute(position, index[i + k]));
      const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      const middle = [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3];
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length();
      for (let k = 0; k < 3; k++) faces[index[i + k]].push({ longest, middle, area });
    }
    const shut = new Float32Array(position.count);
    for (let i = 0; i < position.count; i++) {
      n.fromBufferAttribute(normal, i);
      u.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize();
      v.crossVectors(n, u);
      const wide = faces[i].filter((f) => f.longest > 0.012).sort((p, q) => q.area - p.area).slice(0, 4);
      let [sum, weight] = [0, 0];
      for (const f of wide) {
        at.fromBufferAttribute(position, i).lerp(a.fromArray(f.middle), 0.4);
        const s = shutAt();
        if (s >= 0) { sum += s * f.area; weight += f.area; }
      }
      if (!weight) {
        at.fromBufferAttribute(position, i);
        const s = shutAt();
        if (s >= 0) [sum, weight] = [s, 1];
      }
      shut[i] = weight ? sum / weight : -1;
    }
    // Dois passeios pelos vizinhos: um preenche o que estava enterrado, o outro tira o grão sem borrar a quina, que tem vértices próprios.
    for (let pass = 0; pass < 9; pass++) {
      const total = Float32Array.from(shut, (s) => (s < 0 ? 0 : s * 2));
      const weight = Float32Array.from(shut, (s) => (s < 0 ? 0 : 2));
      for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
        const [p, q] = [index[i + k], index[i + ((k + 1) % 3)]];
        if (shut[q] >= 0) { total[p] += shut[q]; weight[p]++; }
        if (shut[p] >= 0) { total[q] += shut[p]; weight[q]++; }
      }
      const last = pass === 8;
      for (let i = 0; i < shut.length; i++) if (last || shut[i] < 0) shut[i] = weight[i] ? total[i] / weight[i] : last ? 0.8 : -1;
    }
    for (let i = 0; i < position.count; i++) surf.setX(i, Math.min(0.92, shut[i]));
  }
}

// ─── Arquivo ─────────────────────────────────────────────────────────────────

const library = new WeaponLibrary();
const plain = new Map();
/** Cor e PBR sem textura: o arquivo abre com cara de arma em qualquer visualizador. */
function plainMaterial(key) {
  if (!plain.has(key)) {
    const { color, metalness, roughness } = library.materials[key];
    plain.set(key, new THREE.MeshStandardMaterial({ name: key, color: key === 'gun' ? 0x3a3c40 : color, metalness, roughness }));
  }
  return plain.get(key);
}

/** KHR_mesh_quantization: posição (0,03 mm) e normal em 16 bits, `surf` em 8. Tudo mede menos de 1 m a partir da empunhadura. */
function quantize(geometry) {
  const v = new THREE.Vector3();
  const normal = geometry.getAttribute('normal');
  // O glTF exige normal de tamanho 1; ponta de tampa pode vir com zero.
  for (let i = 0; i < normal.count; i++) {
    v.fromBufferAttribute(normal, i);
    if (v.lengthSq() < 1e-8) v.set(0, 1, 0);
    normal.setXYZ(i, ...v.normalize().toArray());
  }
  const pack = (name, Type, max) => {
    const { array, itemSize } = geometry.getAttribute(name);
    const packed = new Type(array.length);
    for (let i = 0; i < array.length; i++) {
      if (Math.abs(array[i]) > 1.0001) throw new Error(`${name} fora de -1..1.`);
      packed[i] = Math.round(array[i] * max);
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(packed, itemSize, true));
  };
  pack('position', Int16Array, 32767);
  pack('normal', Int16Array, 32767);
  pack('surf', Uint8Array, 255);
  // Índice de 16 bits sempre que couber: metade do tamanho.
  if (geometry.getAttribute('position').count < 65536) geometry.setIndex(new THREE.Uint16BufferAttribute(geometry.index.array, 1));
}

function model(id, fine) {
  const kit = new Kit(fine);
  ARSENAL[id](kit);
  const parts = kit.build();
  occlude(parts);
  const group = new THREE.Group();
  group.name = modelName(id, fine);
  group.userData.model = group.name;
  for (const { slot, material, geometry } of parts) {
    quantize(geometry);
    const mesh = new THREE.Mesh(geometry, plainMaterial(material));
    mesh.name = `${slot}-${material}`;
    mesh.userData.part = `${slot}|${material}`;
    group.add(mesh);
  }
  return group;
}

/** Confere cabeçalho, tamanho, partes e medidas relendo pelo mesmo caminho do jogo. */
async function check(name, data, groups) {
  const [magic, version, length] = new Uint32Array(data, 0, 3);
  if (magic !== 0x46546c67 || version !== 2 || length !== data.byteLength) throw new Error(`${name}: cabeçalho .glb inválido.`);
  const read = await parseModelGlb(data);
  return groups.map((group) => {
    const parts = read.get(group.name);
    if (parts?.length !== group.children.length) throw new Error(`${name}: ${group.name} perdeu partes.`);
    const box = new THREE.Box3();
    let triangles = 0;
    for (const { geometry } of parts) {
      triangles += geometry.index.count / 3;
      box.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position')));
    }
    const size = Math.max(...box.getSize(new THREE.Vector3()).toArray());
    if (!(size > 0.05 && size < 2.5)) throw new Error(`${name}: ${group.name} mede ${size} m.`);
    return `${group.name} ${triangles}`;
  });
}

const only = process.argv.slice(2);
const files = new Map();
for (const [id, file] of Object.entries(WEAPON_GLB)) if (!only.length || only.includes(file)) files.set(file, [...(files.get(file) ?? []), model(id, true), model(id, false)]);

await mkdir(OUT, { recursive: true });
let bytes = 0;
for (const [name, groups] of files) {
  const scene = new THREE.Scene();
  scene.name = name;
  scene.add(...groups);
  const data = await new GLTFExporter().parseAsync(scene, { binary: true });
  const triangles = await check(name, data, groups);
  await writeFile(new URL(`${name}.glb`, OUT), Buffer.from(data));
  bytes += data.byteLength;
  console.log(`${name}.glb  ${(data.byteLength / 1024).toFixed(0)} KB  triângulos: ${triangles.join(', ')}`);
}
// Arquivo de um desenho que não existe mais só ocuparia espaço.
const wanted = new Set(Object.values(WEAPON_GLB));
for (const file of await readdir(OUT)) if (file.endsWith('.glb') && !wanted.has(file.slice(0, -4))) { await rm(new URL(file, OUT)); console.log(`${file} removido`); }
console.log(`total ${(bytes / 1048576).toFixed(2)} MB`);
library.dispose();
