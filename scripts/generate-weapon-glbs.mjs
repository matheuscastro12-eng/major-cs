// Gera public/models/weapons/*.glb a partir do mesmo desenho que o jogo usa como reserva síncrona (weapons3d.ts).
// Uso: node scripts/generate-weapon-glbs.mjs   (Node 23.6+ lê os .ts direto)
// Cada malha leva `userData.part` = "parte|material"; os materiais finais são os da WeaponLibrary, com textura e desgaste.
import { mkdir, writeFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARMS_GLB, armsNode, parseModelGlb, WEAPON_GLB } from '../src/v3/engine/render3d/weaponModels.ts';
import { drawHands, drawWeapon, WEAPON_MODEL_IDS, WeaponLibrary } from '../src/v3/engine/render3d/weapons3d.ts';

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
const library = new WeaponLibrary();
const plain = new Map();
/** Cor e PBR sem textura: o arquivo abre com cara de arma em qualquer visualizador. */
function plainMaterial(key) {
  if (!plain.has(key)) {
    const { color, metalness, roughness } = library.materials[key];
    // A madeira tira a cor da textura; aqui vai o tom médio.
    const tint = key === 'wood' ? new THREE.Color(0x9a552b) : color;
    plain.set(key, new THREE.MeshStandardMaterial({ name: key, color: tint, metalness, roughness }));
  }
  return plain.get(key);
}

/** O glTF exige normal de tamanho 1; ponta de tampa pode vir com zero. */
function unitNormals(geometry) {
  const normal = geometry.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    v.fromBufferAttribute(normal, i);
    if (v.lengthSq() < 1e-8) v.set(0, 1, 0);
    normal.setXYZ(i, ...v.normalize().toArray());
  }
  return geometry;
}

/** KHR_mesh_quantization: posição em 16 bits (0,03 mm) e normal também. Tudo mede menos de 1 m a partir da empunhadura. */
function quantize(geometry) {
  const pack = (name, Type, max) => {
    const source = geometry.getAttribute(name);
    const target = new THREE.BufferAttribute(new Type(source.count * 3), 3, true);
    for (let i = 0; i < source.array.length; i++) {
      if (Math.abs(source.array[i]) > 1.0001) throw new Error(`${name} fora de -1..1.`);
      target.array[i] = Math.round(source.array[i] * max);
    }
    geometry.setAttribute(name, target);
  };
  pack('position', Int16Array, 32767);
  pack('normal', Int16Array, 32767);
}

function model(name, parts) {
  const group = new THREE.Group();
  group.name = name;
  group.userData.model = name;
  for (const { slot, material, geometry } of parts) {
    // Vértices repetidos saem; quina viva continua, porque a normal faz parte da comparação.
    const merged = mergeVertices(unitNormals(geometry), 1e-5);
    // Índice de 16 bits sempre que couber: metade do tamanho.
    if (merged.getAttribute('position').count < 65536) merged.setIndex(new THREE.Uint16BufferAttribute(merged.index.array, 1));
    quantize(merged);
    const mesh = new THREE.Mesh(merged, plainMaterial(material));
    mesh.name = `${slot}-${material}`;
    mesh.userData.part = `${slot}|${material}`;
    group.add(mesh);
  }
  return group;
}

const files = new Map();
const add = (file, group) => files.set(file, [...(files.get(file) ?? []), group]);
for (const [id, file] of Object.entries(WEAPON_GLB)) add(file, model(id, drawWeapon(id)));
for (const [side, file] of Object.entries(ARMS_GLB)) {
  for (const id of WEAPON_MODEL_IDS) {
    if (!WEAPON_GLB[id] || armsNode(id, 'right') !== `${id}|right`) continue;
    const { right, left } = drawHands(id, side);
    add(file, model(armsNode(id, 'right'), right));
    if (left) add(file, model(armsNode(id, 'left'), left));
  }
}

/** Confere cabeçalho, tamanho, partes e medidas relendo pelo mesmo caminho do jogo. */
async function check(name, data, groups) {
  const [magic, version, length] = new Uint32Array(data, 0, 3);
  if (magic !== 0x46546c67 || version !== 2 || length !== data.byteLength) throw new Error(`${name}: cabeçalho .glb inválido.`);
  const read = await parseModelGlb(data);
  let triangles = 0;
  for (const group of groups) {
    const parts = read.get(group.name);
    if (parts?.length !== group.children.length) throw new Error(`${name}: ${group.name} perdeu partes.`);
    const box = new THREE.Box3();
    for (const { geometry } of parts) {
      triangles += geometry.index.count / 3;
      box.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position')));
    }
    const size = Math.max(...box.getSize(new THREE.Vector3()).toArray());
    if (!(size > 0.05 && size < 2.5)) throw new Error(`${name}: ${group.name} mede ${size} m.`);
  }
  return triangles;
}

await mkdir(OUT, { recursive: true });
for (const [name, groups] of files) {
  const scene = new THREE.Scene();
  scene.name = name;
  scene.add(...groups);
  const data = await new GLTFExporter().parseAsync(scene, { binary: true });
  const triangles = await check(name, data, groups);
  await writeFile(new URL(`${name}.glb`, OUT), Buffer.from(data));
  console.log(`${name}.glb  ${(data.byteLength / 1024).toFixed(0)} KB  ${triangles} triângulos  [${groups.map((g) => g.name).join(', ')}]`);
}
library.dispose();
