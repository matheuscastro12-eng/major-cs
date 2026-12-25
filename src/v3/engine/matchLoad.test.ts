import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  beginLoad, coverLoad, currentStep, endLoad, goFlat, isReady, isStaged, isWaiting, lastLoad, loadBytes, loadedPart, loadFailed, loadStep, onMatchLoad, photosArrived, readMatchLoad, retryLoad, sceneSignal,
} from './matchLoad.ts';

afterEach(endLoad);

describe('carga da partida', () => {
  it('soma as etapas até 1, na ordem em que a pessoa vê', () => {
    beginLoad('m1');
    expect([loadedPart(readMatchLoad()), currentStep(readMatchLoad())]).toEqual([0, 'map']);
    const seen = [loadedPart(readMatchLoad())];
    for (const step of ['map', 'teams', 'light', 'round'] as const) {
      expect(currentStep(readMatchLoad())).toBe(step);
      loadStep(step, 0.5);
      loadStep(step);
      seen.push(loadedPart(readMatchLoad()));
    }
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[4]).toBeCloseTo(1);
    expect(isReady(readMatchLoad())).toBe(true);
  });

  it('nunca anda para trás, venha em que ordem vier', () => {
    beginLoad('m1');
    loadStep('light', 0.6);
    loadStep('light', 0.2);
    loadStep('light', Number.NaN);
    loadStep('light', 7);
    expect(readMatchLoad().parts.light).toBe(1);
    // A luz acabou antes do mapa: a etapa à vista continua sendo a que falta.
    expect(currentStep(readMatchLoad())).toBe('map');
  });

  it('o peso do mapa empurra a etapa dele, mas quem a termina é o carregador', () => {
    beginLoad('m1');
    loadBytes(5.5e6);
    expect(readMatchLoad().parts.map).toBeCloseTo(0.5);
    loadBytes(9e6, false);
    expect(readMatchLoad().parts.map).toBeCloseTo(0.5);
    loadBytes(40e6);
    expect(readMatchLoad().parts.map).toBeLessThan(1);
    expect(readMatchLoad().bytes).toBe(54.5e6);
  });

  it('cena pronta ainda espera o round', () => {
    beginLoad('m1');
    for (const step of ['map', 'teams', 'light'] as const) loadStep(step);
    expect([isStaged(readMatchLoad()), isReady(readMatchLoad())]).toEqual([true, false]);
  });

  it('falhou e tentou de novo: recomeça do zero e avisa quem carrega', () => {
    beginLoad('m1');
    loadStep('map');
    loadFailed();
    expect(readMatchLoad().failed).toBe(true);
    retryLoad();
    expect(readMatchLoad()).toMatchObject({ id: 'm1', failed: false, attempt: 1, bytes: 0, parts: { map: 0 } });
  });

  it('a tela está parada na frente até a partida abrir, menos durante a entrada dos times', () => {
    expect(isWaiting()).toBe(false);
    beginLoad('m1');
    expect(isWaiting()).toBe(true);
    coverLoad(true);
    expect(isWaiting()).toBe(false);
    coverLoad(false);
    for (const step of ['map', 'teams', 'light'] as const) loadStep(step);
    expect(isWaiting()).toBe(true);
    loadStep('round');
    expect(isWaiting()).toBe(false);
  });

  it('o minimapa no lugar do 3D corta o que a cena baixava, uma vez, e deixa ela baixar de novo depois', () => {
    beginLoad('m1');
    const before = sceneSignal();
    goFlat();
    const after = sceneSignal();
    goFlat();
    expect([before.aborted, after.aborted, sceneSignal() === after]).toEqual([true, false, true]);
  });

  it('o minimapa no lugar do 3D: o que chegou continua valendo, e tentar de novo não volta ao 3D', () => {
    beginLoad('m1');
    loadStep('map');
    loadFailed();
    goFlat();
    expect(readMatchLoad()).toMatchObject({ flat: true, failed: false, parts: { map: 1 } });
    loadFailed();
    retryLoad();
    expect(readMatchLoad()).toMatchObject({ flat: true, failed: false, attempt: 1, parts: { map: 0 } });
    beginLoad('m2');
    expect(readMatchLoad().flat).toBe(false);
  });

  it('marca quando cada ponto passou, uma vez só, e guarda depois de sair', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    beginLoad('m1');
    const pass = (ms: number, go: () => void) => { now.mockReturnValue(1000 + ms); go(); };
    pass(700, () => loadStep('teams'));
    pass(1600, () => loadStep('map'));
    pass(2300, () => loadStep('light', 0.35));
    pass(3900, photosArrived);
    pass(4800, () => loadStep('light', 0.9));
    pass(5000, () => loadStep('light', 0.9));
    endLoad();
    expect(lastLoad()).toEqual({ teams: 700, map: 1600, scene: 2300, photos: 3900, shaders: 4800 });
    beginLoad('m2');
    expect(lastLoad()).toEqual({});
    now.mockRestore();
  });

  it('fora de uma carga, aviso atrasado não mexe em nada nem acorda ninguém', () => {
    beginLoad('m1');
    endLoad();
    const tell = vi.fn(), stop = onMatchLoad(tell);
    loadStep('map');
    loadBytes(100);
    loadFailed();
    photosArrived();
    coverLoad(true);
    goFlat();
    expect(tell).not.toHaveBeenCalled();
    expect(lastLoad()).toEqual({});
    expect(loadedPart(readMatchLoad())).toBe(0);
    stop();
  });
});
