import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, LiveQuickCall, MapMeta, PlayerRole, Side } from '../types.ts';
import { MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { CALL_COOLDOWN_SECONDS, callInForce, callWait, isBait, openCall } from './calls.ts';
import { callLines, callName, callOptions, callTag } from './callStory.ts';
import { applyLiveQuickCall, applyTacticalTimeout, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const meta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8')) as MapMeta;
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const start = (seed = 7): LiveMatchState => createLiveMatchFromLineups({ id: `c${seed}`, mapId: 'de_mirage', seed, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 });
const { siteA, siteB } = MAP_UNIT_POSITIONS.de_mirage;
const siteOf = (site: 'A' | 'B') => (site === 'A' ? siteA : siteB);
const other = (site: 'A' | 'B') => (site === 'A' ? 'B' : 'A');
/** Joga até o round acabar, ou até `stop`. */
function finish(m: LiveMatchState, stop: (m: LiveMatchState) => boolean = () => false): LiveMatchState {
  const { round } = m;
  for (let k = 0; k < 2_000 && m.round === round && m.roundPhase !== 'ended' && !stop(m); k++) m = tickLiveMatch(m, 0.2, meta);
  return m;
}

describe('a ordem', () => {
  it('trocar de bomb manda o time inteiro; o fake manda dois fazerem barulho e a C4 para o outro lado', () => {
    const m = { ...start(), targetSite: 'A' as const };
    const rotate = openCall(applyLiveQuickCall(m, 'TR', 'ROTACIONAR'), 'TR')!;
    expect(rotate).toMatchObject({ site: 'B', decoy: null, planted: false, won: null });
    expect(rotate.orders.map((o) => [o.duty, o.to])).toEqual(Array(5).fill(['GO', siteB]));
    const fake = applyLiveQuickCall(m, 'TR', 'FAKE');
    const call = openCall(fake, 'TR')!;
    expect(call).toMatchObject({ site: 'B', decoy: 'A' });
    expect(call.orders.filter((o) => o.duty === 'BAIT')).toHaveLength(2);
    const carrier = fake.units.find((u) => u.hasC4)!;
    expect(call.orders.find((o) => o.unitId === carrier.id)).toMatchObject({ duty: 'GO', to: siteB });
  });

  it('de CT dá para escolher o bomb que se reforça, e nunca vai o time inteiro', () => {
    for (const wanted of ['A', 'B'] as const) {
      const call = openCall(applyLiveQuickCall(start(), 'CT', 'ROTACIONAR', wanted), 'CT')!;
      expect(call.site).toBe(wanted);
      expect(call.orders.length).toBeGreaterThan(0);
      expect(call.orders.length).toBeLessThan(5);
      expect(call.orders.every((o) => o.to === siteOf(wanted))).toBe(true);
    }
  });

  it('o time precisa de tempo entre uma chamada e outra, e cada round começa do zero', () => {
    const m = applyLiveQuickCall(start(), 'TR', 'ROTACIONAR');
    expect(callWait(m, 'TR')).toBe(CALL_COOLDOWN_SECONDS);
    expect(callWait(m, 'CT')).toBe(0);
    const later = tickLiveMatch(m, 4, meta);
    expect(callWait(later, 'TR')).toBeCloseTo(CALL_COOLDOWN_SECONDS - 4, 0);
    expect(callWait({ ...m, round: m.round + 1 }, 'TR')).toBe(0);
    expect(openCall({ ...m, round: m.round + 1 })).toBeUndefined();
  });

  it('com os dois lados chamando no mesmo round, cada time cumpre a sua', () => {
    let [asked, tested] = [0, 0];
    for (let seed = 1; seed <= 16; seed++) {
      let m = tickLiveMatch(start(seed), 22, meta);
      if (m.roundPhase === 'ended' || m.c4State !== 'carried') continue;
      m = tickLiveMatch(applyLiveQuickCall(m, 'TR', 'FAKE'), 1, meta);
      if (m.roundPhase === 'ended') continue;
      m = applyLiveQuickCall(m, 'CT', 'SEGURAR_BOMB');
      expect([callInForce(m, 'TR'), callInForce(m, 'CT')]).toEqual(['FAKE', 'SEGURAR_BOMB']);
      const noisy = openCall(m, 'TR')!.orders.filter((o) => o.duty === 'BAIT').map((o) => m.units.find((u) => u.id === o.unitId)!);
      expect(noisy.every((u) => !u.alive || isBait(m, u))).toBe(true);
      m = finish(m, (x) => openCall(x, 'TR')!.testedAt !== null);
      asked++;
      tested += Number(openCall(m, 'TR')!.testedAt !== null);
    }
    expect(asked).toBeGreaterThan(8);
    // Só fica sem prova o round que acaba antes da hora dela.
    expect(tested).toBeGreaterThan(asked * 0.6);
  });

  it('a pausa troca a chamada de quem parou, e só ela', () => {
    const m = applyLiveQuickCall(applyLiveQuickCall(start(), 'TR', 'ROTACIONAR'), 'CT', 'SEGURAR_BOMB');
    const plan = MAP_TACTICAL_PLANS.de_mirage[1].id;
    const orders = (x: LiveMatchState) => [callInForce(x, 'TR'), callInForce(x, 'CT'), x.hushed];
    expect(orders(m)).toEqual(['ROTACIONAR', 'SEGURAR_BOMB', true]);
    expect(orders(applyTacticalTimeout({ ...m, userSide: 'CT' }, plan))).toEqual(['ROTACIONAR', null, true]);
    expect(orders(applyTacticalTimeout({ ...m, userSide: 'TR' }, plan))).toEqual([null, 'SEGURAR_BOMB', false]);
  });
});

describe('no que deu', () => {
  it('toda chamada fecha com um desfecho, e a tela conta do começo ao fim', () => {
    const cases: [Side, LiveQuickCall][] = [['TR', 'ROTACIONAR'], ['TR', 'FAKE'], ['TR', 'SEGURAR_BOMB'], ['TR', 'SAVE'], ['CT', 'ROTACIONAR'], ['CT', 'FAKE'], ['CT', 'SEGURAR_BOMB'], ['CT', 'SAVE']];
    for (const [side, call] of cases) {
      const base = tickLiveMatch({ ...start(), userSide: side } as LiveMatchState, 12, meta);
      const called = applyLiveQuickCall(base, side, call);
      const id = called.calls!.at(-1)!.id;
      const [first] = callLines(called, called.calls!.at(-1)!);
      expect(first.tone).toBe('wait');
      const end = finish(called);
      const record = end.calls!.find((c) => c.id === id)!;
      const lines = callLines(end, record);
      expect(lines.length).toBeGreaterThan(0);
      if (call === 'SAVE') expect(record.saved).not.toBeNull();
      else {
        expect(record.won).toBe(end.roundLog.at(-1)!.winnerSide === side);
        expect(lines.at(-1)!.key).toBe(record.won ? 'live.callWon' : 'live.callLost');
      }
      expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
      expect(callName(record).key).toMatch(/^live\./);
    }
  });

  it('o fake tira gente do bomb de verdade em parte das vezes, e a âncora fica', () => {
    let [tested, bitten] = [0, 0];
    for (let seed = 1; seed <= 24; seed++) {
      let m = tickLiveMatch(start(seed), 22, meta);
      if (m.roundPhase === 'ended' || m.c4State !== 'carried') continue;
      m = finish(applyLiveQuickCall(m, 'TR', 'FAKE'), (x) => openCall(x, 'TR')?.testedAt !== null);
      const call = openCall(m, 'TR')!;
      if (call.testedAt === null) continue;
      tested++;
      if (call.fooled.length) bitten++;
      expect(call.fooled.length).toBeLessThan(5);
      expect(call.site).toBe(other(call.decoy!));
      for (const id of call.fooled) expect(m.units.find((u) => u.id === id)!.side).toBe('CT');
    }
    expect(tested).toBeGreaterThan(8);
    expect(bitten).toBeGreaterThan(0);
    expect(bitten).toBeLessThan(tested);
  });

  it('quem recebeu ordem leva a etiqueta dela, e ninguém mais', () => {
    const m = applyLiveQuickCall({ ...start(), userSide: 'TR' as const }, 'TR', 'FAKE');
    const tags = m.units.map((u) => callTag(m, u)?.key ?? null);
    expect(tags.filter((t) => t === 'live.tagBait')).toHaveLength(2);
    expect(tags.filter((t) => t === 'live.tagGo')).toHaveLength(3);
    expect(m.units.filter((u, i) => u.side === 'CT' && tags[i])).toEqual([]);
  });
});

describe('os botões', () => {
  it('cada tecla faz uma coisa, e as opções mudam com a bomba no chão', () => {
    for (const side of ['TR', 'CT'] as const) {
      for (const m of [start(), { ...start(), c4State: 'planted' as const, c4Site: 'A' as const, roundPhase: 'postplant' as const }]) {
        const options = callOptions(m, side);
        expect(new Set(options.map((o) => o.key)).size).toBe(options.length);
        expect(options.some((o) => o.call === 'SAVE')).toBe(true);
        expect(options.length).toBeLessThanOrEqual(5);
      }
    }
    expect(callOptions(start(), 'CT').flatMap((o) => o.wanted ?? [])).toEqual(['A', 'B']);
  });
});
