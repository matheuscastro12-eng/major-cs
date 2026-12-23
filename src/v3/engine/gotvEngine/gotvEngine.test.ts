import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { engineAllowed } from './allowed.ts';
import { paletteOf, skinMatrix } from './bodies.ts';
import { paintSkin, tga } from './images.ts';
import { halfFloat, MAX_TRIANGLES, splitMesh, writeMdl } from './mdl.ts';
import type { MdlMesh } from './mdl.ts';
import { packLight, unpackLight } from './mapFile.ts';
import { anglesOf, AT, BONES, engineFov, FrameWriter, ITEMS, LIGHTS, STATE_FLOATS, VERSION } from './protocol.ts';

const header = readFileSync(new URL('../../../../gotv-engine/src/shared.h', import.meta.url), 'utf8');
const define = (name: string) => Number(new RegExp(`#define ${name} (\\d+)`).exec(header)?.[1]);

/** Fileira de triângulos soltos, todos no osso 0. */
function strip(triangles: number): MdlMesh {
  const n = triangles * 3;
  return {
    texture: 'corpo', position: Float32Array.from({ length: n * 3 }, (_, i) => i % 7), normal: new Float32Array(n * 3).fill(0.577), uv: new Float32Array(n * 2).fill(0.5),
    index: Array.from({ length: n }, (_, i) => i), skinIndex: new Float32Array(n * 4), skinWeight: Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)),
  };
}

describe('memória dividida com a engine', () => {
  it('os dois lados contam o mesmo tamanho', () => {
    expect([define('RTM_VERSION'), define('RTM_ITEMS'), define('RTM_LIGHTS'), define('RTM_BONES')]).toEqual([VERSION, ITEMS, LIGHTS, BONES]);
    expect(STATE_FLOATS).toBe(20 + ITEMS * 8 + LIGHTS * 7 + BONES * 12);
  });

  it('a pose chega sem escala, com a frente e o alto no eixo certo', () => {
    const state = new Float32Array(STATE_FLOATS);
    const writer = new FrameWriter(state);
    // Meio metro para cima e um para a direita, malha duas vezes maior, cena com 45 unidades da engine por unidade.
    const pose = new THREE.Matrix4().compose(new THREE.Vector3(1, 0.5, -2), new THREE.Quaternion(), new THREE.Vector3(2, 2, 2));
    writer.reset();
    expect(writer.item(3, [pose.elements], { x: 1, y: 0, z: -2 }, 45, 90, [80, 100])).toBe(true);
    const rows = [0, 4, 8].map((o) => [...state.subarray(AT.bones + o, AT.bones + o + 4)]);
    expect(rows).toEqual([[1, 0, 0, 45], [-0, -0, -1, 90], [0, 1, 0, 22.5]]);
    expect([...state.subarray(AT.items, AT.items + 8)]).toEqual([3, 0, 1, 45, 90, 0, 80, 100]);
  });

  it('corpo que não cabe fica de fora em vez de escrever por cima dos outros', () => {
    const writer = new FrameWriter(new Float32Array(STATE_FLOATS));
    writer.reset();
    const bone = new THREE.Matrix4().elements;
    expect(writer.item(0, Array(BONES).fill(bone), { x: 0, y: 0, z: 0 }, 1, 1, [0, 0])).toBe(true);
    expect(writer.item(0, [bone], { x: 0, y: 0, z: 0 }, 1, 1, [0, 0])).toBe(false);
    expect(writer.state[AT.itemCount]).toBe(1);
  });

  it('a câmera aponta para o mesmo lado nos dois', () => {
    /** Eixos de uma câmera do three girada nesta ordem: yaw, pitch, roll. */
    const camera = (yaw: number, pitch: number, roll: number) => {
      const [right, up, back] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...[pitch, yaw, roll].map((v) => v * Math.PI / 180) as [number, number, number], 'YXZ')).extractBasis(right, up, back);
      return anglesOf(back.negate(), right, up).map((v) => Math.round(v * 1000) / 1000 + 0);
    };
    // A câmera do three nasce olhando para -z, que é o +y da engine: yaw 90.
    expect(camera(0, 0, 0)).toEqual([0, 90, 0]);
    expect(camera(-90, 0, 0)).toEqual([0, 0, 0]);
    expect(camera(0, -30, 0)).toEqual([30, 90, 0]);
    expect(camera(20, 10, 25)).toEqual([-10, 110, -25]);
    expect(engineFov(90, 1)).toBeCloseTo(90);
  });
});

describe('modelo da engine', () => {
  it('nenhuma peça passa do vetor do motor, e nenhum triângulo se perde', () => {
    const parts = splitMesh(strip(MAX_TRIANGLES * 2 + 10));
    expect(parts).toHaveLength(3);
    for (const p of parts) expect(p.index.length).toBeLessThanOrEqual(16384);
    expect(parts.reduce((sum, p) => sum + p.index.length / 3, 0)).toBe(MAX_TRIANGLES * 2 + 10);
  });

  it('o cabeçalho aponta para dentro do arquivo', () => {
    const file = writeMdl('teste', 22, [strip(12)], 40);
    const view = new DataView(file.buffer);
    expect(String.fromCharCode(...file.subarray(0, 4))).toBe('IDST');
    expect([view.getInt32(4, true), view.getInt32(72, true), view.getInt32(140, true)]).toEqual([10, file.length, 22]);
    const model = view.getInt32(view.getInt32(208, true) + 72, true);
    expect([view.getInt32(model + 72, true), view.getInt32(model + 80, true)]).toEqual([1, 36]);
    const mesh = view.getInt32(model + 76, true);
    const commands = view.getInt32(mesh + 4, true);
    expect(view.getInt16(commands, true)).toBe(3);
    expect(view.getInt16(commands + 12 * 26, true)).toBe(0);
  });

  it('meio float guarda o UV', () => {
    expect([halfFloat(0), halfFloat(0.5), halfFloat(1), halfFloat(-2)]).toEqual([0, 0x3800, 0x3c00, 0xc000]);
  });

  it('a matriz do osso é a do skinning do three', () => {
    const bone = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    bone.position.set(0, 2, 0);
    mesh.updateMatrixWorld(true);
    expect(new THREE.Vector3(1, 0, 0).applyMatrix4(skinMatrix(mesh, 0, new THREE.Matrix4())).toArray()).toEqual([1, 2, 0]);
  });
});

describe('imagens da engine', () => {
  it('TGA de cima para baixo, em BGR', () => {
    expect([...tga(1, 2, [1, 2, 3, 255, 4, 5, 6, 255]).subarray(12)]).toEqual([1, 0, 2, 0, 24, 0x20, 3, 2, 1, 6, 5, 4]);
  });

  it('a foto na cor média devolve a cor da pele', () => {
    const skin = { photo: 'gravelly_sand', color: 0xc6a573 } as const;
    const srgb = [0.256, 0.142, 0.067].map((v) => Math.round(255 * (1.055 * v ** (1 / 2.4) - 0.055)));
    const out = new Uint8ClampedArray(4);
    paintSkin(skin, Uint8ClampedArray.from([...srgb, 255]), null, out);
    [0xc6, 0xa5, 0x73].forEach((v, i) => expect(Math.abs(out[i] - v)).toBeLessThanOrEqual(2));
  });

  it('cada cor por vértice ganha o pixel dela', () => {
    const { uv, rgba, size } = paletteOf(new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 0, 1, 1, 0, 0]), 3));
    const at = (v: number) => { const o = ((Math.floor(uv[v * 2 + 1] * size) * size) + Math.floor(uv[v * 2] * size)) * 4; return [...rgba.subarray(o, o + 3)]; };
    expect([at(0), at(1), at(2)]).toEqual([[255, 0, 0], [0, 0, 255], [255, 0, 0]]);
  });
});

describe('arquivo do mapa', () => {
  it('a luz volta com erro de um degrau, e o resto do arquivo intacto', () => {
    const file = Uint8Array.from({ length: 400 }, (_, i) => (i * 37) % 251);
    const view = new DataView(file.buffer);
    view.setInt32(4 + 8 * 8, 130, true);
    view.setInt32(4 + 8 * 8 + 4, 240, true);
    const back = unpackLight(packLight(file));
    expect([...back.subarray(0, 130), ...back.subarray(370)]).toEqual([...file.subarray(0, 130), ...file.subarray(370)]);
    expect(Math.max(...back.subarray(130, 370).map((v, i) => Math.abs(v - file[130 + i])))).toBeLessThanOrEqual(3);
  });
});

describe('pesos do corpo', () => {
  it('somam 255 em todo vértice: um a mais, com osso em posição de mundo, arranca o vértice do corpo', () => {
    const mesh = strip(40);
    mesh.skinIndex = Float32Array.from({ length: 480 }, (_, i) => i % 4);
    mesh.skinWeight = Float32Array.from({ length: 480 }, (_, i) => [0.5, 0.3, 0.15, 0.05][(i + (i >> 2)) % 4]);
    const file = writeMdl('teste', 22, [mesh], 1);
    const view = new DataView(file.buffer);
    const model = view.getInt32(view.getInt32(208, true) + 72, true);
    const weights = view.getInt32(model + 104, true);
    for (let v = 0; v < 120; v++) expect(file.slice(weights + v * 8, weights + v * 8 + 4).reduce((sum, n) => sum + n, 0)).toBe(255);
  });
});

describe('onde a engine pode subir', () => {
  it('fica fora do site que cobra até alguém liberar no build', () => {
    expect(['roadtomajor.com.br', 'www.roadtomajor.com.br', 'major-cs.vercel.app', 'x-git-y.vercel.app.outro.com'].some((host) => engineAllowed(host, undefined))).toBe(false);
    expect(engineAllowed('roadtomajor.com.br', '1')).toBe(true);
    expect(['localhost', 'major-cs-git-feat-gotv-time.vercel.app'].every((host) => engineAllowed(host, undefined))).toBe(true);
  });
});
