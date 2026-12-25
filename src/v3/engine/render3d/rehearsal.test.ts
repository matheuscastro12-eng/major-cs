import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { beginLoad, coverLoad, endLoad, stir } from '../matchLoad.ts';
import type { LightUniforms } from './environment.ts';
import { VolumePass } from './fx/volume.ts';
import { Rehearsal } from './rehearsal.ts';
import type { Pace } from './warmup.ts';

interface Program { id: number; name: string; usedTimes: number; at: number; isReady: () => boolean }

/** Placa de mentira: cada programa leva `cost` quadros para ficar pronto, e o diário conta quem foi pedido e quem foi desenhado. */
function stand({ cost = () => 3, careful = false, parallel = true }: { cost?: (name: string) => number; careful?: boolean; parallel?: boolean } = {}) {
  let [frame, target, alive, most] = [0, null as THREE.WebGLRenderTarget | null, true, 0];
  const programs: Program[] = [], diary: string[] = [];
  const kept = new Map<object, { currentProgram?: Program }>();
  const of = (key: object) => kept.get(key) ?? kept.set(key, {}).get(key)!;
  const renderer = {
    info: { programs }, extensions: { has: () => parallel }, shadowMap: { needsUpdate: false }, properties: { get: of },
    getRenderTarget: () => target, setRenderTarget: (to: typeof target) => { target = to; }, setScissorTest() {}, setScissor() {}, initTexture: () => { diary.push('sobe'); },
    state: { bindTexture() {}, unbindTexture() {}, pixelStorei() {} },
    getContext: () => ({ fenceSync: () => ({}), flush() {}, getSyncParameter: () => 1, SIGNALED: 1, deleteSync() {}, texSubImage3D: () => { diary.push('camada'); }, generateMipmap: () => { diary.push('níveis'); } }),
    compile(root: THREE.Object3D) {
      const piece = (root instanceof THREE.Mesh ? root : root.children[0]) as THREE.Mesh, m = piece.material as THREE.Material, name = piece.name || 'passo';
      if (!of(m).currentProgram) {
        const at = frame + cost(name), program: Program = { id: programs.length, name, usedTimes: 1, at, isReady: () => frame >= at };
        programs.push(program);
        of(m).currentProgram = program;
        diary.push(`pede ${name}`);
        most = Math.max(most, programs.filter((p) => p.usedTimes && !p.isReady()).length);
      }
      return new Set([m]);
    },
    render(scene: THREE.Scene, eye: THREE.Camera) {
      scene.traverse((o) => {
        if (!('material' in o) || !o.layers.test(eye.layers)) return;
        const program = of((o as THREE.Mesh).material as THREE.Material).currentProgram;
        diary.push(`${program?.isReady() === false ? 'trava em' : 'desenha'} ${o.name || 'passo'}`);
      });
    },
  };
  const pace = Object.assign(async (force?: boolean) => { if (force) { frame++; await new Promise((done) => { setTimeout(done); }); } }, { run: null }) as unknown as Pace;
  const rehearsal = new Rehearsal(renderer as unknown as THREE.WebGLRenderer, pace, () => alive, careful);
  const stage = (...names: string[]) => {
    const scene = new THREE.Scene();
    // Cada peça com material e malha dela: nenhuma pega carona na combinação da outra.
    scene.add(...names.map((name) => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), { name })));
    return { scene, camera: new THREE.PerspectiveCamera(), target: null };
  };
  const drop = (name: string) => { programs.find((p) => p.name === name)!.usedTimes = 0; };
  return { rehearsal, renderer: renderer as unknown as THREE.WebGLRenderer, stage, diary, drop, most: () => most, quit: () => { alive = false; } };
}

describe('ensaio da partida', () => {
  it('os grupos são pedidos de saída, e cada peça é desenhada assim que o programa dela fica pronto', async () => {
    const { rehearsal, stage, diary } = stand({ cost: (name) => (name === 'mapa' ? 2 : 12) });
    const world = rehearsal.ask(stage('mapa', 'grade')), hand = rehearsal.ask(stage('luva'));
    await world();
    await hand();
    expect(diary).toEqual(['pede mapa', 'pede grade', 'pede luva', 'desenha mapa', 'desenha grade', 'desenha luva']);
  });

  it('nunca passa do teto de programas em montagem, e pede o próximo quando abre vaga', async () => {
    const names = Array.from({ length: 60 }, (_, i) => `p${i}`), { rehearsal, stage, diary, most } = stand();
    await rehearsal.run(stage(...names));
    expect(most()).toBe(8);
    expect(diary.filter((x) => x.startsWith('desenha'))).toEqual(names.map((name) => `desenha ${name}`));
  });

  it.each([['depois de uma queda de vídeo', { careful: true }], ['no navegador que não avisa quando o programa fica pronto', { parallel: false }]])('%s, espera o grupo inteiro antes de desenhar', async (_, how) => {
    const { rehearsal, stage, diary } = stand({ ...how, cost: (name) => (name === 'mapa' ? 1 : 9) });
    expect(rehearsal.careful).toBe(true);
    await rehearsal.run(stage('mapa', 'grade'));
    await rehearsal.run(stage('luva'));
    expect(diary).toEqual(['pede mapa', 'pede grade', 'desenha mapa', 'desenha grade', 'pede luva', 'desenha luva']);
  });

  it('com a entrada dos times em movimento, os programas são pedidos mas ninguém estreia', async () => {
    const { rehearsal, stage, diary } = stand();
    beginLoad('m1');
    coverLoad(true);
    stir(60_000);
    const play = rehearsal.run(stage('mapa', 'grade'));
    await new Promise((done) => { setTimeout(done, 20); });
    expect(diary).toEqual(['pede mapa', 'pede grade']);
    // Pulou a entrada: nada mais se mexe na frente.
    coverLoad(false);
    await play;
    expect(diary.slice(2)).toEqual(['desenha mapa', 'desenha grade']);
    endLoad();
  });

  it('com a entrada dos times em movimento, foto em camadas também espera', async () => {
    const { rehearsal, diary } = stand();
    beginLoad('m1');
    coverLoad(true);
    stir(60_000);
    const job = rehearsal.uploadLayers(new THREE.DataArrayTexture(new Uint8Array(12), 1, 1, 3));
    await new Promise((done) => { setTimeout(done, 20); });
    expect(diary).toEqual([]);
    coverLoad(false);
    await job;
    expect(diary).toEqual(['sobe', 'camada', 'camada', 'níveis']);
    endLoad();
  });

  it('montar a fumaça não usa a placa: o ruído dela é desenhado no ensaio, antes dos seis passos', async () => {
    const { rehearsal, renderer, diary } = stand();
    const volume = new VolumePass(renderer, { metre: 1, sun: new THREE.DirectionalLight(), light: {} as LightUniforms, fog: new THREE.Fog(0), dust: 0, ground: new THREE.Texture() });
    expect(diary).toEqual([]);
    await volume.rehearse(rehearsal)();
    expect(diary).toEqual(['sobe', ...Array(7).fill('pede passo'), ...Array(64 + 6).fill('desenha passo')]);
  });

  it('com `fresh`, a combinação que já apareceu não é desenhada de novo', async () => {
    const { rehearsal, stage, diary } = stand(), world = stage('mapa');
    await rehearsal.run(world);
    world.scene.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), { name: 'soldado' }));
    await rehearsal.run(world, [world.scene], true);
    expect(diary).toEqual(['pede mapa', 'desenha mapa', 'pede soldado', 'desenha soldado']);
  });

  it('peça que foi embora no meio não prende o ensaio: o programa dela nunca fica pronto', async () => {
    const { rehearsal, stage, diary, drop } = stand({ cost: (name) => (name === 'provisória' ? Infinity : 2) }), world = stage('provisória', 'mapa'), draw = rehearsal.ask(world);
    await new Promise((done) => { setTimeout(done, 5); });
    drop('provisória');
    world.scene.children[0].removeFromParent();
    await draw();
    expect(diary).toEqual(['pede provisória', 'pede mapa', 'desenha mapa']);
  });

  it('saiu da partida: ninguém mais é pedido nem desenhado', async () => {
    const { rehearsal, stage, diary, quit } = stand({ cost: () => Infinity }), draw = rehearsal.ask(stage('mapa', 'grade'));
    await new Promise((done) => { setTimeout(done, 5); });
    const later = rehearsal.ask(stage('luva'));
    quit();
    await Promise.all([draw(), later()]);
    expect(diary).toEqual(['pede mapa', 'pede grade']);
  });

  it('o pedido que quebra chega em quem vai desenhar, e não trava os outros', async () => {
    const { rehearsal, stage, diary } = stand();
    const broken = rehearsal.pass(rehearsal.request(null, () => { throw new Error('placa'); }), () => {}, new THREE.WebGLRenderTarget(4, 4));
    await expect(broken).rejects.toThrow('placa');
    await rehearsal.run(stage('mapa'));
    expect(diary).toEqual(['pede mapa', 'desenha mapa']);
  });
});
