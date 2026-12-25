// A frase do round: diz o que está acontecendo, não conta segredo do rival e dá um motivo só no fim.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { setLocale, t } from '../i18n';
import type { HighlightClip, LiveMatchState, MapMeta, PlayerRole, RoundKill, Side } from '../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { readLeap, readOpening, readRound, readVerdict } from './roundRead.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const meta: MapMeta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8'));
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 82 }));
const match = (seed = 3): LiveMatchState => ({
  ...createLiveMatchFromLineups({
    id: 'l', mapId: 'de_mirage', seed, opponent: { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'],
    stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'),
  }),
  paused: false,
});
/** A partida vista do lado `side`, com estes vivos. */
function scene(side: Side, ours: number, theirs: number, over: Partial<LiveMatchState> = {}): LiveMatchState {
  const m = match(), foe: Side = side === 'TR' ? 'CT' : 'TR';
  return {
    ...m, userSide: side, roundPhase: 'execute', targetSite: 'B', trSaving: false,
    units: m.units.map((u, i) => { const alive = i % 5 < (i < 5 ? ours : theirs); return { ...u, side: i < 5 ? side : foe, alive, hp: alive ? 100 : 0, hasC4: i === (side === 'TR' ? 0 : 5) }; }), ...over,
  };
}
const head = (m: LiveMatchState) => readRound(m).head.key;

beforeAll(() => setLocale('pt-BR'));

describe('o round agora', () => {
  it('mão na bomba vem antes de tudo', () => {
    expect(head(scene('TR', 5, 5, { plantProgressSec: 1.2 }))).toBe('read.plant');
    const defusing = { c4State: 'planted', c4Site: 'B', c4TimerSec: 12, defuseProgressSec: 1 } as const;
    expect(readRound(scene('TR', 3, 1, { ...defusing, defuserId: 'r0' }))).toMatchObject({ tone: 'bad', head: { key: 'read.foeDefuse', params: { nick: 'r0' } } });
    const mine = scene('CT', 1, 1, { ...defusing, defuserId: 'u0' });
    // Sem kit são dez segundos: já foi um, sobram três dos doze.
    mine.units[0].hasKit = false;
    expect(readRound(mine)).toMatchObject({ tone: 'edge', sub: { key: 'read.spare', params: { sec: 3 } } });
    expect(readRound({ ...mine, c4TimerSec: 6 }).sub).toEqual({ key: 'read.tooLate' });
  });

  it('sozinho, mano a mano e o último deles', () => {
    expect(readRound(scene('TR', 1, 3))).toMatchObject({ alive: [1, 3], tone: 'edge', head: { key: 'read.clutch', params: { nick: 'u0', count: 3 } } });
    expect(head(scene('TR', 1, 1))).toBe('read.duel');
    expect(readRound(scene('CT', 3, 1))).toMatchObject({ tone: 'good', head: { key: 'read.lastFoe', params: { nick: 'r0' } } });
  });

  it('com um lado no chão, diz o que falta para acabar', () => {
    const planted = { c4State: 'planted', c4Site: 'A', c4TimerSec: 20 } as const;
    expect(head(scene('CT', 2, 0, planted))).toBe('read.justDefuse');
    expect(readRound(scene('CT', 0, 2, planted))).toMatchObject({ tone: 'bad', head: { key: 'read.bombDecides' } });
    expect(readRound(scene('TR', 0, 2, planted))).toMatchObject({ tone: 'good', head: { key: 'read.bombDecides' } });
  });

  it('de CT, o bomb que eles querem não aparece enquanto ninguém chegou perto dele', () => {
    let m: LiveMatchState = { ...match(9), userSide: 'CT' };
    m = { ...m, units: m.units.map((u, i) => ({ ...u, side: i < 5 ? 'CT' : 'TR' })) };
    const quiet = readRound(m);
    expect(quiet.head.key).toBe('read.hold');
    expect(JSON.stringify([quiet.head, quiet.sub])).not.toContain('site');
  });

  it('o bomb em jogo aceso no minimapa: de TR é o alvo do time, de CT só com eles chegando, e com a C4 no chão é o dela', () => {
    const near = (m: LiveMatchState, count: number): LiveMatchState => {
      const spot = MAP_UNIT_POSITIONS.de_mirage.siteA;
      let left = count;
      return { ...m, units: m.units.map((u) => (u.side === 'TR' && left-- > 0 ? { ...u, originLandmark: spot, targetLandmark: spot, progress: 1, route: [] } : u)) };
    };
    const site = (m: LiveMatchState) => readRound(m).site;
    const opening = { roundPhase: 'setup', targetSite: 'A' } as const;
    expect(site(scene('TR', 5, 5, opening))).toBe('A');
    expect(site(scene('TR', 5, 5, { ...opening, trSaving: true }))).toBeNull();
    const ct = scene('CT', 5, 5, opening);
    expect([site(near(ct, 0)), site(near(ct, 1)), site(near(ct, 2))]).toEqual([null, null, 'A']);
    expect(site(scene('CT', 3, 3, { c4State: 'planted', c4Site: 'B', c4TimerSec: 20, targetSite: 'A' }))).toBe('B');
  });

  it('em uma partida inteira toda frase existe, tem os dados dela e cabe no painel', () => {
    let m = match(21), said = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 30_000 && !m.finished; i++) {
      m = tickLiveMatch(m, 0.3, meta);
      const end = readVerdict(m);
      const lines = end ? [end.why] : [readRound(m).head, readRound(m).sub, ...(m.roundPhase === 'setup' ? [readOpening(m).plan, readOpening(m).stake] : [])];
      for (const text of lines) {
        if (!text) continue;
        const name = text.key + JSON.stringify(text.params ?? 0);
        if (seen.has(name)) continue;
        seen.add(name);
        const said = t(text.key, text.params);
        expect(said, name).not.toMatch(/[{}]|undefined|NaN/);
        expect(said.length, said).toBeLessThanOrEqual(52);
      }
      expect(Boolean(end)).toBe(m.roundPhase === 'ended');
      said++;
    }
    expect(m.finished).toBe(true);
    expect(said).toBeGreaterThan(500);
    expect(seen.size).toBeGreaterThan(15);
  }, 60_000);
});

describe('o começo e o que foi pulado', () => {
  it('diz o que está em jogo no round', () => {
    const stake = (over: Partial<LiveMatchState>) => readOpening({ ...match(), userSide: 'TR', ...over }).stake?.key;
    expect(stake({ round: 1 })).toBe('read.stake.pistol');
    expect(stake({ round: 18, scoreTR: 12, scoreCT: 5 })).toBe('read.stake.win');
    expect(stake({ round: 18, scoreTR: 5, scoreCT: 12 })).toBe('read.stake.lose');
    expect(stake({ round: 12, scoreTR: 6, scoreCT: 5 })).toBe('read.stake.lastOfHalf');
    expect(stake({ round: 5, scoreTR: 2, scoreCT: 2 })).toBeUndefined();
  });

  it('conta quem caiu dos dois lados e a bomba que foi plantada no trecho', () => {
    const from = scene('TR', 5, 5, { roundElapsedSec: 20 }), to = scene('TR', 4, 3, { roundElapsedSec: 38.6, c4State: 'planted', c4Site: 'A' });
    expect(readLeap(from, to)).toEqual({ sec: 19, lost: ['u4'], got: ['r3', 'r4'], planted: 'A' });
    expect(readLeap(from, from)).toEqual({ sec: 0, lost: [], got: [], planted: null });
  });
});

describe('por que o round acabou assim', () => {
  const over = (winner: 'USER' | 'OPPONENT', reason: string, facts: object = {}, more: Partial<LiveMatchState> = {}): LiveMatchState => ({
    ...scene('TR', 3, 3), roundPhase: 'ended', ecoSide: null, highlights: [],
    roundLog: [{ round: 1, winner, winnerSide: winner === 'USER' ? 'TR' : 'CT', reason, facts: { site: 'B', planted: false, fallen: 3, avenged: 1, opener: null, ...facts } }] as unknown as LiveMatchState['roundLog'], ...more,
  });
  const why = (m: LiveMatchState) => readVerdict(m)!;

  it('um motivo só, o que mais pesou', () => {
    const star = { round: 1, side: 'TR', kind: 'CLUTCH', playerId: 'u2', nick: 'u2', kills: [{} as RoundKill] } as unknown as HighlightClip;
    expect(why(over('USER', 'ELIMINACAO', {}, { highlights: [star], clutch: { unitId: 'u2', against: 3 } as LiveMatchState['clutch'] })))
      .toMatchObject({ mine: true, why: { key: 'why.clutch', params: { nick: 'u2', count: 3 } }, star: { unitId: 'u2', kind: 'CLUTCH', against: 3 } });
    expect(why(over('USER', 'BOMBA')).why.key).toBe('why.boom');
    expect(why(over('OPPONENT', 'TEMPO')).why.key).toBe('why.outOfTime');
    expect(why(over('OPPONENT', 'ELIMINACAO', { fallen: 5, avenged: 0 })).why.key).toBe('why.noTrade');
    expect(why(over('OPPONENT', 'ELIMINACAO', { opener: { mine: false, killerId: 'r1', victimId: 'u3' } })).why).toEqual({ key: 'why.openedOn', params: { nick: 'u3', foe: 'r1' } });
  });

  it('o herói do lado que perdeu não vira o motivo do round', () => {
    const theirs = { round: 1, side: 'CT', kind: '3K', playerId: 'r1', nick: 'r1', kills: [1, 2, 3] } as unknown as HighlightClip;
    expect(why(over('USER', 'BOMBA', {}, { highlights: [theirs] })).why.key).toBe('why.boom');
  });

  it('round em jogo não tem motivo', () => {
    expect(readVerdict(scene('TR', 3, 3))).toBeNull();
  });
});
