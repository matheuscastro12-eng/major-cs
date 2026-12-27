// Orientar um jogador: ele cumpre o que foi pedido no tempo que o botão disse, e o que ele treinou muda esse tempo.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { GuideDuty, LiveMatchState, MapMeta, PlayerAttributes, PlayerRole } from '../types.ts';
import { Ground } from './cs/ground.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { guideBlocker, guideNow, guideOf, readGuide } from './guide.ts';
import { applyGuide, applyLiveQuickCall, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const mapId = 'de_mirage';
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${mapId}_engine.bin`)))), trianglesOf(file(`${mapId}.bin`)));
const meta: MapMeta = { ...JSON.parse(readFileSync(`public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta, stage: { world, ground: new Ground(world, mapId) } };
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const fresh = (seed: number) => createLiveMatchFromLineups({ id: `g${seed}`, mapId, seed, opponent: { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'], stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 });
const run = (m: LiveMatchState, sec: number, each?: (m: LiveMatchState) => void) => { for (let t = 0; t < sec && m.roundPhase !== 'ended'; t += 0.1) { m = tickLiveMatch(m, 0.1, meta); each?.(m); } return m; };
const attrs = (over: Partial<Record<number, number>> = {}) => Array.from({ length: 9 }, (_, i) => over[i] ?? 78) as PlayerAttributes;
/** Metros andados por quem recebeu a orientação, enquanto ele cumpre. Sem `duty`, o mesmo jogador nos mesmos segundos. */
function walked(seed: number, duty?: GuideDuty): number {
  const start = run(fresh(seed), 14);
  const u = start.units.find((x) => x.side === start.userSide && x.alive && !x.hasC4)!;
  const i = start.units.indexOf(u);
  let last = start.sim!.bots[i], sum = 0;
  const [from, to] = [start.roundElapsedSec + 2.5, start.roundElapsedSec + 9];
  run(duty ? applyGuide(start, u.id, duty) : start, 9, (m) => {
    const b = m.sim!.bots[i];
    if (b.alive && m.roundElapsedSec > from && m.roundElapsedSec < to) sum += Math.hypot(b.x - last.x, b.z - last.z);
    last = { ...b };
  });
  return sum;
}

describe('orientar um jogador', () => {
  it('quem segura para, e quem avança anda mais do que andaria sozinho', () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const sum = (duty?: GuideDuty) => seeds.reduce((t, s) => t + walked(s, duty), 0);
    const [free, hold, push] = [sum(), sum('SEGURA'), sum('AVANCA')];
    expect(hold).toBeLessThan(free * 0.5);
    expect(push).toBeGreaterThan(free * 1.2);
  });

  it('começa na hora dita, vale só no round, e a chamada do time derruba', () => {
    const m = run(fresh(3), 14);
    const u = m.units.find((x) => x.side === m.userSide && x.alive && !x.hasC4)!;
    const given = applyGuide(m, u.id, 'SEGURA');
    expect(guideNow(given, given.units.find((x) => x.id === u.id)!)).toBeNull();
    const { react } = readGuide(m, u, 'SEGURA');
    const later = run(given, react + 0.2);
    expect(guideNow(later, later.units.find((x) => x.id === u.id)!)).toBe('SEGURA');
    expect(guideOf(applyLiveQuickCall(later, later.userSide, 'SEGURAR_BOMB'), u.id)?.over).toBe('KEPT');
    expect(guideOf({ ...later, round: later.round + 1 }, u.id)).toBeUndefined();
  });

  it('comunicação e mental encurtam a reação, posicionamento segura mais tempo, e o treino da semana corta a reação', () => {
    const read = (a: PlayerAttributes, duty: GuideDuty, topic?: 'TRADES') => readGuide({ board: topic && { focus: { topic, logit: 0.1 } } }, { attributes: a }, duty);
    expect(read(attrs({ 5: 90, 8: 90 }), 'AVANCA').react).toBeLessThan(read(attrs(), 'AVANCA').react);
    expect(read(attrs({ 2: 92 }), 'SEGURA').lasts).toBeGreaterThan(read(attrs(), 'SEGURA').lasts);
    expect(read(attrs({ 2: 92 }), 'SEGURA').fit).toBeGreaterThan(0);
    expect(read(attrs(), 'APOIA', 'TRADES').react).toBeCloseTo(read(attrs(), 'APOIA').react / 2, 5);
    expect(read(attrs(), 'SEGURA', 'TRADES').react).toBe(read(attrs(), 'SEGURA').react);
  });

  it('quem leva a C4 não pode segurar, e ninguém orienta o adversário', () => {
    let m = fresh(1);
    if (m.userSide !== 'TR') m = { ...m, userSide: 'TR' };
    m = run(m, 5);
    const carrier = m.units.find((u) => u.hasC4)!;
    expect(guideBlocker(m, carrier, 'SEGURA')).toBe('BOMB');
    expect(applyGuide(m, carrier.id, 'SEGURA')).toBe(m);
    const foe = m.units.find((u) => u.side === 'CT')!;
    expect(applyGuide(m, foe.id, 'AVANCA')).toBe(m);
  });
});
