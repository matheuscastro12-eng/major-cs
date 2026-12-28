// A chamada muda o jogo, e não o sorteio: quem chama A joga no A, quem empilha tem gente lá, e trocar no meio do round troca o fim.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { CtOpening, LiveMatchState, LiveQuickCall, MapId, MapMeta, RoundOrders, TrOpening } from '../types.ts';
import { Ground } from './cs/ground.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { applyLiveQuickCall, createLiveMatchFromLineups, pathMetres, siteLandmark, startNextRound, tickLiveMatch, WEAPONS } from './liveMatch.ts';
import type { LineupUnit } from './liveMatch.ts';
import { CT_OPENINGS, isOpening, openingsFor, TR_OPENINGS } from './openings.ts';
import { utClubInfo } from './ut/pvp.ts';

const MAP: MapId = 'de_mirage';
const file = (name: string) => readFileSync(new URL(`../../../public/maps3d/${name}`, import.meta.url));
const { buffer, byteOffset, byteLength } = file(`${MAP}.bin`);
const world = new EngineWorld(unpackWorld(gunzipSync(file(`${MAP}_engine.bin`))), trianglesOf(buffer.slice(byteOffset, byteOffset + byteLength)));
const meta = { ...(JSON.parse(file(`${MAP}_meta.json`).toString()) as MapMeta), stage: { world, ground: new Ground(world, MAP) } };

const ROLES = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const;
const five = (prefix: string): LineupUnit[] => ROLES.map((role, i) => ({ id: `${prefix}${i}`, nick: `${prefix}${i}`, role, skill: 80 }));
/** Times iguais, o mesmo sorteio, dinheiro para tudo: só a chamada muda. */
function open(seed: number, orders: RoundOrders): LiveMatchState {
  return createLiveMatchFromLineups({
    id: 'aberturas', mapId: MAP, opponent: utClubInfo('b', 'B', 'B', 1000), stageLabel: '', user: five('t'), rival: five('c'), userMorale: 70, startRound: 1, seed, orders,
  });
}
const step = (m: LiveMatchState) => tickLiveMatch(m, 0.4, meta);
function play(m: LiveMatchState, call?: { at: number; call: LiveQuickCall; wanted?: 'A' | 'B' }): LiveMatchState {
  while (m.roundPhase !== 'ended') {
    if (call && m.roundElapsedSec >= call.at) {
      m = applyLiveQuickCall(m, 'TR', call.call, call.wanted);
      call = undefined;
    }
    m = step(m);
  }
  return m;
}
/** Defensores mais perto deste bomb do que do outro. */
const holding = (m: LiveMatchState, site: 'A' | 'B') => m.units.filter((u) => u.side === 'CT'
  && pathMetres(MAP, u.route.at(-1) ?? u.targetLandmark, siteLandmark(MAP, site)) < pathMetres(MAP, u.route.at(-1) ?? u.targetLandmark, siteLandmark(MAP, site === 'A' ? 'B' : 'A'))).length;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const withCalls = (TR: TrOpening, CT: CtOpening): RoundOrders => ({ buy: { TR: 'ECO', CT: 'ECO' }, openings: { TR, CT } });

describe('chamadas de abertura', () => {
  it('o TR planta onde o técnico mandou', () => {
    for (const site of ['A', 'B'] as const) {
      const plants = SEEDS.flatMap((seed) => play(open(seed, withCalls(`VAI_${site}`, 'DEFAULT'))).c4Site ?? []);
      expect(plants.length).toBeGreaterThan(1);
      expect(new Set(plants)).toEqual(new Set([site]));
    }
  }, 60_000);

  it('o rush chega ao bomb bem antes da entrada combinada', () => {
    const contact = (call: TrOpening) => {
      const times = SEEDS.map((seed) => {
        let m = open(seed, withCalls(call, 'RECUADO'));
        while (m.roundPhase !== 'ended' && !m.killFeed.length) m = step(m);
        return m.roundElapsedSec;
      });
      return times.reduce((a, b) => a + b, 0) / times.length;
    };
    expect(contact('RUSH_B')).toBeLessThan(contact('SPLIT_B') - 5);
  }, 60_000);

  it('empilhar põe quatro no bomb e deixa um no outro', () => {
    for (const seed of SEEDS.slice(0, 4)) {
      const [a, b] = (['STACK_A', 'STACK_B'] as const).map((call) => open(seed, withCalls('DEFAULT', call)));
      expect([holding(a, 'A'), holding(a, 'B')]).toEqual([4, 1]);
      expect([holding(b, 'A'), holding(b, 'B')]).toEqual([1, 4]);
    }
  });

  it('a defesa agressiva sai do posto na direção deles; a recuada, não', () => {
    // Na média dos sorteios: num deles alguém pode parar no caminho para segurar um ângulo.
    const nearest = (call: CtOpening) => SEEDS.map((seed) => {
      let [m, metres] = [open(seed, withCalls('DEFAULT', call)), Infinity];
      while (m.roundPhase !== 'ended' && m.roundElapsedSec < 24) {
        m = step(m);
        for (const u of m.units) if (u.side === 'CT' && u.alive) metres = Math.min(metres, pathMetres(MAP, u.targetLandmark, 'TSpawn'));
      }
      return metres;
    }).reduce((sum, metres) => sum + metres, 0) / SEEDS.length;
    expect(nearest('AGRESSIVO')).toBeLessThan(nearest('RECUADO') - 10);
  }, 60_000);

  it('o mesmo round com outra chamada acaba de outro jeito, e com a mesma, igual', () => {
    const end = (TR: TrOpening, CT: CtOpening, seed: number) => {
      const m = play(open(seed, withCalls(TR, CT)));
      return JSON.stringify([m.roundLog.at(-1)!.winner, m.c4Site, Math.round(m.roundElapsedSec), m.units.map((u) => u.alive)]);
    };
    expect(end('VAI_A', 'STACK_B', 5)).toBe(end('VAI_A', 'STACK_B', 5));
    const winners = SEEDS.map((seed) => [end('VAI_A', 'STACK_A', seed), end('VAI_A', 'STACK_B', seed)].map((x) => (JSON.parse(x) as string[])[0]));
    expect(winners.some(([read, missed]) => read !== missed)).toBe(true);
  }, 60_000);

  it('nenhuma chamada soma chance escondida', () => {
    for (const [TR, CT] of [['RUSH_A', 'STACK_A'], ['MEIO', 'AGRESSIVO'], ['SPLIT_B', 'RECUADO']] as const) {
      expect(open(1, withCalls(TR, CT))).toMatchObject({ tacticalBonus: 0, activePlanId: null, roundBonus: 0 });
    }
  });

  it('só vale a do lado e do mapa', () => {
    expect(isOpening(MAP, 'TR', 'STACK_A')).toBe(false);
    expect(isOpening(MAP, 'CT', 'RUSH_A')).toBe(false);
    expect(openingsFor(MAP, 'TR')).toEqual(Object.keys(TR_OPENINGS));
    expect(openingsFor(MAP, 'CT')).toEqual(Object.keys(CT_OPENINGS));
  });
});

describe('meia compra', () => {
  it('fica entre a forçada e a eco', () => {
    const spent = (buy: 'FORCE' | 'HALF' | 'ECO') => {
      const first = play(open(2, {})), next = { ...first, units: first.units.map((u) => ({ ...u, alive: false, weapon: 'Glock-18' as const, armor: 'none' as const, money: 3000 })) };
      const units = startNextRound(next, { buy: { TR: buy, CT: buy } }).units.filter((u) => u.side === 'TR');
      return { left: units.reduce((sum, u) => sum + u.money, 0) / 5, guns: units.filter((u) => WEAPONS[u.weapon].price >= 1700).length };
    };
    const [force, half, eco] = [spent('FORCE'), spent('HALF'), spent('ECO')];
    expect(force.left).toBeLessThan(half.left);
    expect(half.left).toBeLessThan(eco.left);
    // Sobra metade para o próximo round.
    expect(half.left).toBeGreaterThanOrEqual(1400);
  });
});

describe('chamada no meio do round', () => {
  it('rodar troca o bomb em que a C4 é plantada, no mesmo round', () => {
    const run = (call?: LiveQuickCall) => SEEDS.map((seed) => play(open(seed, withCalls('SPLIT_A', 'DEFAULT')), call && { at: 12, call }).c4Site);
    const [stayed, turned] = [run(), run('ROTACIONAR')];
    expect(stayed.filter((s) => s === 'B')).toEqual([]);
    expect(turned.filter((s) => s === 'A')).toEqual([]);
    expect(turned.filter((s) => s === 'B').length).toBeGreaterThan(0);
  }, 60_000);

  it('salvar guarda gente viva que a execução perderia', () => {
    const alive = (call: LiveQuickCall, wanted?: 'A') => SEEDS.reduce((sum, seed) => sum + play(open(seed, withCalls('DEFAULT', 'DEFAULT')), { at: 12, call, wanted }).units.filter((u) => u.side === 'TR' && u.alive).length, 0);
    expect(alive('SAVE')).toBeGreaterThan(alive('EXECUTAR', 'A'));
  }, 60_000);
});
