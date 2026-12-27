import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_IDS } from '../../data/maps.ts';
import type { MapId } from '../../types.ts';

const { build, dropStage, bake, mesh } = vi.hoisted(() => ({ build: vi.fn(), dropStage: vi.fn(), bake: vi.fn(), mesh: vi.fn() }));
vi.mock('../../data/maps.ts', async (original) => ({ ...await original<object>(), loadMapAssets: mesh }));
vi.mock('./navPaths.ts', async (original) => ({ ...await original<object>(), loadMapBake: bake }));
vi.mock('./matchScene.ts', () => ({ makeSceneParts: build }));
vi.mock('../cs/stage.ts', () => ({ loadStage: async () => null, dropStage }));
const { MODEL_FILES, photoFiles, startScene, takeScene } = await import('./sceneAhead.ts');
const { beginLoad, endLoad, goFlat } = await import('../matchLoad.ts');

const TRAIN = 'de_train' as MapId, NUKE = 'de_nuke' as MapId;
const made = async (scene: ReturnType<typeof takeScene>) => (await scene)[1] as unknown as string;

beforeEach(() => {
  vi.useFakeTimers();
  let n = 0;
  build.mockReset().mockImplementation(async (id: string, _a: unknown, _b: unknown, quality: string) => `${id} ${quality} ${++n}`);
  dropStage.mockReset();
  mesh.mockReset().mockImplementation(async (id: string) => ({ id }));
  // Faltando arquivo: nada fica guardado de uma prova para a outra.
  bake.mockReset().mockResolvedValue({ gi: null });
});
afterEach(async () => {
  // A cena guardada é do módulo: sem levar esta embora, a próxima prova herdaria ela.
  await takeScene(TRAIN, 'high').catch(() => {});
  await vi.runAllTimersAsync();
  vi.useRealTimers();
});

describe('cena começada no veto', () => {
  it('a partida pega o que o veto começou, uma vez só', async () => {
    startScene(TRAIN, 'high')();
    expect(await made(takeScene(TRAIN, 'high'))).toBe('de_train high 1');
    // A cena ficou com a memória das peças: abrir de novo pede outras.
    expect(await made(takeScene(TRAIN, 'high'))).toBe('de_train high 2');
  });

  it('pedir de novo o mapa que já está em montagem não monta outro', async () => {
    startScene(TRAIN, 'high')();
    startScene(TRAIN, 'high');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(build).toHaveBeenCalledTimes(1);
    expect(dropStage).not.toHaveBeenCalled();
  });

  it('guarda só a do mapa da vez, no gráfico da vez', async () => {
    startScene(TRAIN, 'high');
    startScene(NUKE, 'high');
    expect(await made(takeScene(TRAIN, 'high'))).toBe('de_train high 3');
    startScene(TRAIN, 'high');
    expect(await made(takeScene(TRAIN, 'low'))).toMatch(/^de_train low/);
  });

  it('a placa pesou: a cena leve usa o assado que a do alto já abriu, e a de outro mapa não', async () => {
    const whole = { nav: {}, light: {}, solids: {}, shape: {}, gi: {}, dress: {} };
    bake.mockResolvedValue(whole);
    startScene(NUKE, 'high');
    await made(takeScene(NUKE, 'high'));
    await made(takeScene(NUKE, 'low'));
    expect(bake).toHaveBeenCalledTimes(1);
    expect(build.mock.calls.map(([id, , used, quality]) => [id, used === whole, quality])).toEqual([[NUKE, true, 'high'], [NUKE, true, 'low']]);
    await made(takeScene(TRAIN, 'low'));
    expect(bake).toHaveBeenCalledTimes(2);
  });

  it('assado que chegou faltando um arquivo é pedido de novo', async () => {
    await made(takeScene(NUKE, 'high'));
    await made(takeScene(NUKE, 'low'));
    expect(bake).toHaveBeenCalledTimes(2);
  });

  it('falhou no veto: a partida tenta de novo, e a falha dela chega em quem abriu', async () => {
    build.mockRejectedValueOnce(new Error('rede'));
    startScene(TRAIN, 'high');
    expect(await made(takeScene(TRAIN, 'high'))).toMatch(/^de_train high/);
    build.mockRejectedValue(new Error('rede'));
    startScene(TRAIN, 'high');
    await expect(takeScene(TRAIN, 'high')).rejects.toThrow('rede');
  });

  it('trocou o 3D pelo minimapa: nada mais dele começa, nem o que o veto já tinha pedido', async () => {
    let arrive: (assets: unknown) => void = () => {};
    mesh.mockImplementation(() => new Promise((done) => { arrive = done; }));
    startScene(TRAIN, 'high');
    const parts = takeScene(TRAIN, 'high');
    beginLoad('m1');
    goFlat();
    arrive({ id: TRAIN });
    await expect(parts).rejects.toThrow();
    expect([mesh.mock.calls.length, bake.mock.calls.length, build.mock.calls.length]).toEqual([1, 0, 0]);
    endLoad();
    // Voltou ao 3D no meio da partida: começa de novo.
    mesh.mockImplementation(async (id: string) => ({ id }));
    expect(await made(takeScene(TRAIN, 'high'))).toBe('de_train high 1');
  });

  it('saiu do veto sem jogar: a malha e o mundo saem da memória', async () => {
    const leave = startScene(TRAIN, 'high');
    leave();
    leave();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dropStage.mock.calls).toEqual([[TRAIN]]);
    await made(takeScene(TRAIN, 'high'));
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('saiu para a partida: nada é solto', async () => {
    const leave = startScene(TRAIN, 'high');
    leave();
    await made(takeScene(TRAIN, 'high'));
    leave();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dropStage).not.toHaveBeenCalled();
  });
});

describe('arquivos pedidos no veto', () => {
  it.each(MAP_IDS)('todos existem em %s, sem repetir', (id) => {
    const files = [...MODEL_FILES, ...photoFiles(id)];
    expect(files.filter((file) => !existsSync(join('public', file)))).toEqual([]);
    expect(new Set(files).size).toBe(files.length);
  });
});
