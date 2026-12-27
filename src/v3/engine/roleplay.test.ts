import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { MAP_PLAYS, playById, playsOf } from '../data/plays.ts';
import type { BoardPlay, LiveMatchState, MapId, MapMeta, PlayerAttributes, TeamBoard } from '../types.ts';
import { applyLiveQuickCall, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { attributeEdge, castHolds, SITUATION_WEIGHTS } from './roleplay.ts';
import type { Hold, Situation } from './roleplay.ts';

const files = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (id: MapId) => files[`/public/maps3d/${id}_meta.json`];
const ROLES = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const;
const flat = Array(9).fill(82) as unknown as PlayerAttributes;
const line = (side: string, attributes: PlayerAttributes = flat) => ROLES.map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82, attributes }));
const start = (mapId: MapId, seed: number, extra: { board?: TeamBoard; user?: PlayerAttributes } = {}): LiveMatchState => ({
  ...createLiveMatchFromLineups({
    id: `r-${seed}`, mapId, seed, stageLabel: 't', userMorale: 70, user: line('u', extra.user), rival: line('r'),
    opponent: { id: 'x', name: 'X', tag: 'X' } as never, ...(extra.board && { board: extra.board }),
  }),
});
const finish = (m: LiveMatchState, each: (m: LiveMatchState, before: LiveMatchState) => void = () => {}) => {
  while (!m.finished) {
    const before = m;
    m = tickLiveMatch(m, 0.6, metaOf(m.mapId));
    each(m, before);
  }
  return m;
};

describe('atributos por situação', () => {
  it('quem é igual em tudo não ganha nem perde em situação nenhuma, e a soma do especialista não dá força de graça', () => {
    const situations = Object.keys(SITUATION_WEIGHTS) as Situation[];
    for (const s of situations) {
      expect(Object.values(SITUATION_WEIGHTS[s]).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
      expect(attributeEdge(flat, s)).toBeCloseTo(0);
    }
    const clutcher = [80, 80, 80, 80, 95, 80, 80, 80, 90] as PlayerAttributes;
    expect(attributeEdge(clutcher, 'CLUTCH')).toBeGreaterThan(0.1);
    expect(attributeEdge(clutcher, 'OPEN')).toBeLessThan(0);
    expect(situations.reduce((sum, s) => sum + attributeEdge(clutcher, s), 0)).toBeCloseTo(0);
    expect(attributeEdge(undefined, 'CLUTCH')).toBe(0);
  });
});

describe('cada função no seu lugar', () => {
  const holds: Hold[] = [
    { zone: 'A', landmark: 'a1' }, { zone: 'A', landmark: 'a2' }, { zone: 'M', landmark: 'm' }, { zone: 'A', landmark: 'a3' }, { zone: 'B', landmark: 'b' },
  ];
  const units = ROLES.map((role, i) => ({ id: `${i}`, role }));
  const far = { bomb: (h: Hold) => (h.landmark === 'a1' || h.landmark === 'b' ? 0 : 20), enemy: (h: Hold) => (h.landmark === 'a3' ? 20 : 60) };

  it('a âncora segura o bomb sozinha, o AWP pega o meio e o entry joga na frente', () => {
    const cast = castHolds(units, holds, far);
    expect(cast.get('4')).toBe('b');
    expect(cast.get('1')).toBe('m');
    expect(cast.get('2')).toBe('a3');
    expect(new Set(cast.values()).size).toBe(5);
  });

  it('o dono de bomb do livro passa na frente', () => {
    const cast = castHolds(units, holds, far, { A: '4', B: '0' });
    expect(cast.get('4')).toBe('a1');
    expect(cast.get('0')).toBe('b');
  });
});

describe('a jogada em campo', () => {
  const bookOf = (mapId: MapId, extra: Partial<BoardPlay> = {}): TeamBoard => ({ plays: MAP_PLAYS[mapId].map((p) => ({ id: p.id, mastery: 'DRILLED', ...extra })) });
  const mine = (m: LiveMatchState) => m.units.filter((u) => u.id.startsWith('u'));
  const goalOf = (u: LiveMatchState['units'][number]) => u.route.at(-1) ?? u.targetLandmark;

  it.each(MAP_IDS)('%s: cada um sai para o lugar dele, a execução vai para o bomb dela, e pistol e eco não têm jogada', (mapId) => {
    const seen = new Set<string>();
    const check = (m: LiveMatchState) => {
      const poor = ['pistol', 'eco'].includes(m.roundBuy![m.userSide]);
      expect(Boolean(m.play)).toBe(!poor);
      if (!m.play) return;
      const play = playById(m.play.id)!;
      seen.add(play.id);
      expect([play.mapId, play.side, m.play.side]).toEqual([mapId, m.userSide, m.userSide]);
      expect(new Set(Object.values(m.play.men)).size).toBe(5);
      for (const u of mine(m)) expect(goalOf(u)).toBe(play.men[m.play.men[u.id]][0]);
    };
    for (const seed of [71, 142]) {
      const first = start(mapId, seed, { board: bookOf(mapId) });
      check(first);
      // Logo na virada do round, antes de alguém trocar de posição.
      finish(first, (m, before) => {
        if (m.round !== before.round) check(m);
        const play = playById(m.play?.id);
        if (before.roundPhase === 'setup' && m.roundPhase === 'execute' && play?.side === 'TR' && play.site) expect(m.targetSite).toBe(play.site);
      });
    }
    expect(seen.size).toBeGreaterThan(7);
  });

  it('o lugar e o homem que o técnico trocou valem na jogada, e os donos de bomb seguram os deles', () => {
    const [play] = MAP_PLAYS.de_mirage.filter((p) => p.kind === 'EXEC');
    const board: TeamBoard = { plays: [{ id: play.id, mastery: 'DRILLED', who: { ENTRY: 'u4', ANCHOR: 'u2' }, spots: { LURKER: 'Underpass' } }] };
    let tr = 0;
    finish(start('de_mirage', 9, { board }), (m, before) => {
      if (m.round === before.round || m.play?.id !== play.id) return;
      tr++;
      expect([m.play.men.u4, m.play.men.u2]).toEqual(['ENTRY', 'ANCHOR']);
      expect(goalOf(m.units.find((u) => u.id === 'u3')!)).toBe('Underpass');
      expect(m.units.find((u) => u.hasC4)?.id).toBe('u2');
    });
    expect(tr).toBeGreaterThan(3);
    const hold = MAP_PLAYS.de_mirage.find((p) => p.kind === 'HOLD')!;
    const { siteA, siteB } = MAP_UNIT_POSITIONS.de_mirage;
    let ct = 0;
    finish(start('de_mirage', 9, { board: { plays: [{ id: hold.id, mastery: 'DRILLED' }], anchors: { A: 'u0', B: 'u2' } } }), (m, before) => {
      if (m.round === before.round || m.play?.id !== hold.id) return;
      ct++;
      expect(['u0', 'u2'].map((id) => goalOf(m.units.find((u) => u.id === id)!))).toEqual([siteA, siteB]);
    });
    expect(ct).toBeGreaterThan(3);
  });

  it('o IGL varia: a mesma jogada sai menos a cada vez, e o banco que manda outra coisa larga a do round', () => {
    const ids = playsOf('de_nuke', 'TR').slice(0, 4).map((p) => p.id);
    const out = Object.fromEntries(ids.map((id) => [id, 0]));
    for (let seed = 1; seed <= 6; seed++) finish(start('de_nuke', seed * 31, { board: bookOf('de_nuke') }), (m, before) => { if (m.round !== before.round && m.play && m.play.id in out) out[m.play.id]++; });
    expect(Math.min(...Object.values(out))).toBeGreaterThan(0);
    let m = start('de_nuke', 31, { board: bookOf('de_nuke') });
    while (m.play?.side !== 'TR' || m.roundPhase !== 'setup' || m.roundElapsedSec < 3) m = tickLiveMatch(m, 0.6, metaOf('de_nuke'));
    expect(m.play.dropped).toBeUndefined();
    expect(applyLiveQuickCall(m, 'TR', 'ROTACIONAR').play?.dropped).toBe(true);
  });
});

describe('funções na partida', () => {
  it('o entry abre mais rounds de TR que a âncora, e a âncora de CT morre menos na abertura que o AWP', () => {
    const open: Record<string, number> = {};
    MAP_IDS.forEach((mapId, i) => {
      for (const seed of [1, 2]) {
        let counted = 0;
        finish(start(mapId, seed * 91 + i), (m) => {
          const [k] = m.roundKills;
          if (!k || counted === m.round) return;
          counted = m.round;
          for (const id of [k.killerId, k.victimId]) {
            const u = m.units.find((x) => x.id === id)!;
            open[`${u.side} ${u.role}`] = (open[`${u.side} ${u.role}`] ?? 0) + 1;
          }
        });
      }
    });
    expect(open['TR ENTRY']).toBeGreaterThan(open['TR ANCHOR'] * 1.4);
    expect(open['CT AWP']).toBeGreaterThan(open['CT ANCHOR']);
  });

  it('partida salva antes destes campos continua', () => {
    const m = start('de_inferno', 5);
    const old = { ...m, board: undefined, units: m.units.map((u) => ({ ...u, attributes: undefined })) } as LiveMatchState;
    expect(finish(old).finished).toBe(true);
  });
});
