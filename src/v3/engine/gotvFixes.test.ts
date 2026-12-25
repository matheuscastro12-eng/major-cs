import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { LiveMatchState, MapMeta } from '../types.ts';
import { createFmCareer, startFmCareerMatch } from './career/fmCareer.ts';
import { currentComm, isPistolRound, PLANT_SECONDS, startNextRound, tickLiveMatch } from './liveMatch.ts';
import { MAP_DRESS } from './render3d/mapSkins.ts';
import { MAP_THEMES } from './render3d/mapThemes.ts';
import { createSurfaceTextures } from './render3d/textures.ts';

describe('contagem do pistol', () => {
  const opened = startFmCareerMatch({ ...createFmCareer('furia'), week: 12 }).liveMatch!;
  const pistol = (m: LiveMatchState) => m.liveComms.filter((c) => c.text.includes('contagem do pistol')).map((c) => c.round);
  /** Começa os rounds seguintes sem simular os duelos: o que importa é a abertura de cada um. */
  const rounds = Array.from({ length: 13 }).reduce<LiveMatchState[]>(
    (list) => [...list, startNextRound({ ...list[list.length - 1], roundPhase: 'ended' })], [opened],
  );

  it('sai no round 1 e no 13, e em nenhum outro', () => {
    expect(rounds.map((m) => m.round)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(pistol(opened)).toEqual([1]);
    expect(pistol(rounds[13])).toEqual([13, 1]);
    expect([1, 2, 4, 12, 13, 14].filter(isPistolRound)).toEqual([1, 13]);
  });

  it('a legenda não repete no round 4 a fala do round 1', () => {
    expect(currentComm(opened)?.text).toContain('contagem do pistol');
    expect(rounds[3].round).toBe(4);
    expect(currentComm(rounds[3])).toBeUndefined();
    expect(currentComm(rounds[12])?.text).toContain('contagem do pistol');
  });

  it('a fala sai da legenda depois de alguns segundos e não volta quando o relógio da tela muda', () => {
    const said = 70, spoken = { ...opened, liveComms: opened.liveComms.map((c) => ({ ...c, at: said, clock: '0:45' })) };
    const at = (roundElapsedSec: number, rest: Partial<LiveMatchState> = {}) => currentComm({ ...spoken, roundElapsedSec, ...rest });
    expect(at(said + 5)).toBeDefined();
    expect(at(said + 12)).toBeUndefined();
    // Plantada logo depois da fala: o relógio da C4 não encurta nem estica a legenda.
    expect(at(said + 5, { c4State: 'planted', c4TimerSec: 38 })).toBeDefined();
    expect(at(said + 12, { c4State: 'planted', c4TimerSec: 31 })).toBeUndefined();
    // A C4 explode ou é desarmada e a tela volta ao relógio do round, parado em 0:45: a fala velha não reaparece.
    expect(at(said + 45, { c4State: 'exploded', roundClockSec: 45 })).toBeUndefined();
    expect(at(said + 30, { c4State: 'defused', roundClockSec: 45 })).toBeUndefined();
    // Fala guardada por uma versão anterior.
    expect(currentComm({ ...opened, liveComms: opened.liveComms.map((c) => ({ ...c, at: undefined })) })).toBeUndefined();
  });
});

it('C4 plantada no mesmo passo em que cai o último defensor: a partida segue', () => {
  const opened = startFmCareerMatch({ ...createFmCareer('furia'), week: 12 }).liveMatch!;
  const meta = JSON.parse(readFileSync(new URL(`../../../public/maps3d/${opened.mapId}_meta.json`, import.meta.url), 'utf8')) as MapMeta;
  const carrier = opened.units.find((u) => u.side === 'TR')!;
  // Bomba na mão, em cima do bomb, a um passo de completar o plant, e nenhum CT de pé.
  const m: LiveMatchState = {
    ...opened, userSide: 'CT', roundPhase: 'execute', targetSite: 'A', roundClockSec: 40, plantProgressSec: PLANT_SECONDS - 0.01, sim: undefined,
    units: opened.units.map((u) => ({
      ...u, alive: u === carrier, hasC4: u === carrier,
      ...(u === carrier && { fromLandmark: 'BombsiteA', targetLandmark: 'BombsiteA', progress: 1, route: [] }),
    })),
  };
  const next = tickLiveMatch(m, 0.1, meta);
  expect(next.c4State).toBe('planted');
  expect(next.roundPhase).toBe('ended');
  expect(next.liveComms.filter((c) => c.speaker === 'IGL' && c.text.startsWith('Só você'))).toEqual([]);
});

describe('tijolo da Inferno', () => {
  const hsl = (hex: number) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);

  it('é terracota quente, com as duas cores próximas e a foto acalmada', () => {
    const { wall } = MAP_THEMES.de_inferno;
    const { brick } = MAP_DRESS.de_inferno.skins;
    const [base, accent] = [hsl(wall.color), hsl(wall.accent)];
    for (const c of [base, accent, hsl(brick.color)]) {
      // Laranja-terra: nem vermelho (abaixo de 15°) nem marrom-escuro.
      expect(c.h * 360).toBeGreaterThan(15);
      expect(c.h * 360).toBeLessThan(35);
      expect(c.s).toBeLessThan(0.5);
      expect(c.l).toBeGreaterThan(0.45);
    }
    expect(Math.abs(base.l - accent.l)).toBeLessThan(0.08);
    // Da cor da própria foto (peças queimadas e vermelhas) fica no máximo 40%.
    expect(brick.photo).toBe('brick_4');
    expect(brick.own).toBeLessThanOrEqual(0.4);
  });

  it('a textura procedural não tem peça muito mais escura que a média', () => {
    const { data } = createSurfaceTextures('brick', 128, 7).detail.image as unknown as { data: Uint8Array };
    // Só a face do tijolo (relevo alto): a junta é mais escura de propósito.
    const light = Array.from({ length: 128 * 128 }, (_, i) => i * 4).filter((o) => data[o + 3] > 190).map((o) => data[o]).sort((a, b) => a - b);
    expect(light.length).toBeGreaterThan(3000);
    const accent = Array.from({ length: 128 * 128 }, (_, i) => data[i * 4 + 1]);
    const mean = light.reduce((s, v) => s + v, 0) / light.length;
    expect(light[Math.floor(light.length * 0.02)] / mean).toBeGreaterThan(0.85);
    expect(Math.max(...accent) / 255).toBeLessThan(0.65);
  });
});
