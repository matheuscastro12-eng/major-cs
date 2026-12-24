// O lance que decide o round: quem é, quando a tela desacelera e o replay que sai dele.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { HighlightClip, HighlightKind, LiveMatchState, MapMeta, PlayerRole, RoundKill } from '../types.ts';
import { climaxOf, inSpotlight, NINJA_SECONDS, rateAt, roundSeconds, SLOW_RATE } from './climax.ts';
import type { Climax } from './climax.ts';
import { Ground } from './cs/ground.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { createLiveMatchFromLineups, INTERMISSION_SECONDS, playEpilogue, tickLiveMatch } from './liveMatch.ts';
import { advanceAhead, climaxSoon } from './lookAhead.ts';
import { buildClimaxClip, REPLAY_TAIL_SECONDS } from './render3d/broadcast.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const bare: MapMeta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8'));
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 82 }));
const match = (seed = 7): LiveMatchState => ({
  ...createLiveMatchFromLineups({
    id: 'c', mapId: 'de_mirage', seed, opponent: { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'],
    stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'),
  }),
  paused: false,
});
const kill = (t: number, killerId: string, victimId: string, headshot = false) => ({ t, killerId, victimId, assistId: null, weapon: 'AK-47', headshot, traded: false }) as unknown as RoundKill;

/** Um round que acabou de fechar: o time do usuário é o TR. */
function ended(kills: RoundKill[], over: Partial<LiveMatchState> = {}, star?: { kind: HighlightKind; id: string }, reason = 'ELIMINACAO'): LiveMatchState {
  const m = match();
  const side = star && (star.id.startsWith('u') ? 'TR' : 'CT');
  const clip = star && { round: m.round, kind: star.kind, side, playerId: star.id, kills: kills.filter((k) => k.killerId === star.id), label: `${star.kind} de ${star.id}` } as unknown as HighlightClip;
  return {
    ...m, userSide: 'TR', roundPhase: 'ended', roundElapsedSec: 60, intermissionSec: INTERMISSION_SECONDS, roundKills: kills, highlights: clip ? [clip] : [],
    roundLog: [{ round: m.round, winner: 'USER', winnerSide: 'TR', reason }] as unknown as LiveMatchState['roundLog'], ...over,
  };
}
const three = [kill(20, 'u2', 'r0'), kill(31, 'u2', 'r1'), kill(44, 'u2', 'r2')];

describe('que lance decide o round', () => {
  it('ACE e clutch vencido, dos dois lados', () => {
    const five = [0, 1, 2, 3, 4].map((i) => kill(20 + i, 'u1', `r${i}`, i === 4));
    expect(climaxOf(ended(five, {}, { kind: 'ACE', id: 'u1' }))).toMatchObject({ kind: 'ACE', unitId: 'u1', victimId: 'r4', t: 24, mine: true, kills: 5, headshot: true });
    const theirs = [kill(50, 'r3', 'u4')];
    expect(climaxOf(ended(theirs, { clutch: { unitId: 'r3', against: 2 } as LiveMatchState['clutch'] }, { kind: 'CLUTCH', id: 'r3' }))).toMatchObject({ kind: 'CLUTCH', mine: false, against: 2 });
  });

  it('três abates só valem quando o terceiro acaba com o round', () => {
    expect(climaxOf(ended(three, {}, { kind: '3K', id: 'u2' }))).toMatchObject({ kind: '3K', t: 44 });
    // Outro fechou a conta depois dele.
    expect(climaxOf(ended([...three, kill(52, 'u3', 'r3')], {}, { kind: '3K', id: 'u2' }))).toBeNull();
    // O round acabou na bomba.
    expect(climaxOf(ended(three, {}, { kind: '3K', id: 'u2' }, 'BOMBA'))).toBeNull();
  });

  it('quatro do rival não ganham câmera lenta', () => {
    const four = [0, 1, 2, 3].map((i) => kill(20 + i, 'r1', `u${i}`));
    expect(climaxOf(ended(four, {}, { kind: '4K', id: 'r1' }))).toBeNull();
  });

  it('bomba desarmada no fio entra; com folga no relógio, não', () => {
    const defused = (left: number) => ended([], { defuserId: 'u4', c4TimerSec: left, userSide: 'CT' }, undefined, 'DEFUSE');
    expect(climaxOf(defused(NINJA_SECONDS - 1))).toMatchObject({ kind: 'DEFUSE', unitId: 'u4', victimId: null, t: 60, mine: true });
    expect(climaxOf(defused(NINJA_SECONDS + 4))).toBeNull();
  });

  it('o abate que fecha o mapa entra mesmo sem ninguém ter brilhado; no meio do mapa, não', () => {
    const one = [kill(55, 'u0', 'r4')];
    expect(climaxOf(ended(one))).toBeNull();
    expect(climaxOf(ended(one, { finished: true }))).toMatchObject({ kind: 'MAP', unitId: 'u0', victimId: 'r4', mine: true });
  });
});

describe('o tempo em volta do lance', () => {
  const climax = climaxOf(ended(three, {}, { kind: '3K', id: 'u2' })) as Climax;
  it('desacelera só em volta dele e devolve a velocidade escolhida', () => {
    for (const speed of [1, 2]) {
      expect(rateAt(climax, climax.t - 3, speed)).toBe(speed);
      expect(rateAt(climax, climax.t, speed)).toBe(SLOW_RATE);
      expect(rateAt(climax, climax.t + 2, speed)).toBe(speed);
    }
    // Desarmar não tem tiro para ver devagar.
    expect(rateAt({ ...climax, victimId: null }, climax.t, 1)).toBe(1);
    expect(rateAt(null, 10, 2)).toBe(2);
  });
  it('a tela já é dele antes de o tempo desacelerar', () => {
    let first = -1, slow = -1;
    for (let t = climax.t - 5; t < climax.t; t += 0.05) {
      if (first < 0 && inSpotlight(climax, t)) first = t;
      if (slow < 0 && rateAt(climax, t, 1) !== 1) slow = t;
    }
    expect(slow - first).toBeGreaterThan(1);
  });
  it('o relógio do round continua no intervalo, que é onde o replay entra', () => {
    const m = ended(three);
    expect(roundSeconds(m)).toBe(60);
    expect(roundSeconds({ ...m, intermissionSec: 1 })).toBe(60 + INTERMISSION_SECONDS - 1);
    expect(roundSeconds({ ...m, roundPhase: 'execute' })).toBe(60);
  });
});

describe('com a engine', () => {
  const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file('de_mirage_engine.bin')))), trianglesOf(file('de_mirage.bin')));
  const meta = { ...bare, stage: { world, ground: new Ground(world, 'de_mirage'), record: 130 } } as MapMeta;
  const tick = (m: LiveMatchState, sec: number) => tickLiveMatch(m, sec / m.speed, meta);

  it('o mapa inteiro sabe do lance antes de ele chegar na tela, e o replay mostra o lance e o que vem depois', () => {
    // O round que fecha o mapa, a 12 a 5, até um deles acabar com o abate que decide.
    let m = match(), warned = Infinity, found: Climax | null = null;
    for (let seed = 11; seed < 30 && !(m.finished && found); seed++) {
      m = { ...match(seed), round: 18, scoreTR: 12, scoreCT: 5 };
      found = null;
      for (let i = 0; i < 2000 && !m.finished && m.round === 18; i++) {
        const next = advanceAhead(m, 1, tick);
        const climax = climaxSoon(next);
        if (climax && !found) [found, warned] = [climax, climax.t - next.roundElapsedSec];
        m = next;
      }
    }
    expect(found).toMatchObject({ round: 18 });
    expect(warned).toBeGreaterThan(2.2);
    const was = JSON.stringify(m);
    const before = m.sim!.log!.frames;
    expect(playEpilogue(m, meta)).toBe(m);
    expect(JSON.stringify(m)).toBe(was);
    expect(m.sim!.log!.frames).toBeGreaterThan(before + 60);
    const clip = buildClimaxClip(m, found!)!;
    const last = clip.frames[clip.frames.length - 1].t + REPLAY_TAIL_SECONDS;
    expect(clip.outside).toBe(true);
    expect(clip.frames[0].t).toBeLessThan(found!.t - 1.5);
    expect(last).toBeGreaterThan(found!.t + 0.8);
    // O registro cobre o clipe inteiro: sem isto a cena congelaria no último abate do mapa.
    expect(clip.demo!.times[clip.demo!.frames - 1]).toBeGreaterThanOrEqual(last);
    if (found!.victimId) expect(clip.kills.at(-1)).toMatchObject({ killerId: found!.unitId, victimId: found!.victimId });
  }, 60_000);
});
