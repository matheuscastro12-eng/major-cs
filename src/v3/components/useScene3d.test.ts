import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResolutionGovernor } from '../engine/render3d/resolution.ts';
import { nextScene } from './useScene3d.ts';
import type { SceneEvent, SceneState } from './useScene3d.ts';
import { noteFall, readGraphics, saveGraphics, sceneQuality } from './viewPrefs.ts';

const START: SceneState = { phase: 'ON', quality: 'high', build: 0 };
const after = (...events: SceneEvent[]) => events.reduce(nextScene, START);
const FELL: SceneEvent = { kind: 'FELL', opening: false };

describe('a cena 3D cai e volta', () => {
  it('caiu na partida: monta de novo no leve, atrás do minimapa, e volta para a tela', () => {
    expect(after(FELL)).toEqual({ phase: 'BACK', quality: 'low', build: 1 });
    expect(after(FELL, { kind: 'UP' })).toEqual({ phase: 'ON', quality: 'low', build: 1 });
  });
  it('caiu abrindo: a tela de carregamento continua na frente, sem passar pelo minimapa', () => {
    expect(after({ kind: 'FELL', opening: true })).toEqual({ phase: 'ON', quality: 'low', build: 1 });
  });
  it('caiu até no leve: para de insistir, e só volta se a pessoa pedir', () => {
    const off = after(FELL, FELL);
    expect(off).toEqual({ phase: 'OFF', quality: 'low', build: 1 });
    expect(nextScene(off, { kind: 'ASK', quality: 'low' })).toEqual({ phase: 'BACK', quality: 'low', build: 2 });
  });
  it('navegador que recusa espera a vez, e o que aceita e recusa sem parar não monta a cena para sempre', () => {
    let s = after({ kind: 'REFUSED' });
    expect(s).toEqual({ phase: 'WAIT', quality: 'high', build: 0 });
    expect(nextScene(s, { kind: 'ALLOWED' })).toEqual({ phase: 'BACK', quality: 'high', build: 1 });
    for (let i = 0; i < 40 && s.phase !== 'OFF'; i++) s = nextScene(s, { kind: s.phase === 'WAIT' ? 'ALLOWED' : 'REFUSED' });
    expect(s).toEqual({ phase: 'OFF', quality: 'high', build: 5 });
  });
  it('medida pesada antes de aparecer: remonta no leve sem mudar a tela da frente, e no leve não insiste', () => {
    expect(after({ kind: 'HEAVY' })).toEqual({ phase: 'ON', quality: 'low', build: 1 });
    const light = after({ kind: 'HEAVY' });
    expect(nextScene(light, { kind: 'HEAVY' })).toBe(light);
  });
  it('cena que já está na tela não monta de novo ao avisar que abriu', () => {
    expect(nextScene(START, { kind: 'UP' })).toBe(START);
  });
});

describe('gráfico da próxima cena', () => {
  const box = new Map<string, string>();
  beforeEach(() => {
    box.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) });
    vi.stubGlobal('window', { innerWidth: 1440 });
    vi.stubGlobal('navigator', { hardwareConcurrency: 12 });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it('no automático a máquina boa abre no alto e, por três dias depois de uma queda, no leve', () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 24) });
    expect([readGraphics(), sceneQuality()]).toEqual(['AUTO', 'high']);
    noteFall();
    expect(sceneQuality()).toBe('low');
    vi.setSystemTime(Date.UTC(2026, 11, 28));
    expect(sceneQuality()).toBe('high');
  });
  it('quem escolheu manda, mesmo depois de uma queda', () => {
    noteFall();
    saveGraphics('HIGH');
    expect(sceneQuality()).toBe('high');
    saveGraphics('LIGHT');
    expect(sceneQuality()).toBe('low');
  });
});

describe('máquina que não aguenta', () => {
  const play = (gap: number, frames: number) => {
    const g = new ResolutionGovernor();
    for (let i = 0; i < frames; i++) g.frame(gap, 4);
    return g;
  };
  it('20 quadros por segundo sem parar é travar; um engasgo de dois segundos, ou 50 quadros, não', () => {
    expect(play(50, 300).drowning).toBe(true);
    expect(play(50, 40).drowning).toBe(false);
    expect(play(20, 2000).drowning).toBe(false);
  });
  it('voltou a andar, deixa de contar', () => {
    const g = play(50, 300);
    for (let i = 0; i < 60; i++) g.frame(16, 4);
    expect(g.drowning).toBe(false);
  });
});
