import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta, PlayerAttributes, TeamBoard } from '../types.ts';
import { BOARD_ROUNDS, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { attributeEdge, castHolds, drillEdge, SITUATION_WEIGHTS } from './roleplay.ts';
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

  it('o treino da semana só pesa na hora dele', () => {
    const m = { ...start('de_mirage', 1), board: { drills: { retake: 90, utility: 30, antiEco: 30 } } };
    expect(drillEdge({ ...m, userSide: 'CT', c4State: 'planted', ecoSide: null })).toBeGreaterThan(0.2);
    expect(drillEdge({ ...m, userSide: 'TR', roundPhase: 'execute', ecoSide: null })).toBeLessThan(0);
    expect(drillEdge({ ...m, userSide: 'CT', c4State: 'carried', ecoSide: null })).toBe(0);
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

describe('a prancheta em campo', () => {
  it.each<MapId>(['de_mirage', 'de_nuke'])('%s: com o plano salvo, o time sai das posições dele na maioria dos rounds', (mapId) => {
    const { ct, tr } = MAP_UNIT_POSITIONS[mapId];
    const spots = { CT: Object.fromEntries(ROLES.map((_, i) => [`u${i}`, ct[i]])), TR: Object.fromEntries(ROLES.map((_, i) => [`u${i}`, tr[i]])) };
    const seen = { CT: [0, 0], TR: [0, 0] };
    const check = (m: LiveMatchState) => {
      seen[m.userSide][1]++;
      if (m.units.filter((u) => u.id.startsWith('u')).every((u) => (u.route.at(-1) ?? u.targetLandmark) === spots[m.userSide][u.id])) seen[m.userSide][0]++;
    };
    for (let seed = 1; seed <= 4; seed++) {
      const first = start(mapId, seed * 71, { board: { spots } });
      check(first);
      // Logo na virada do round, antes de alguém trocar de posição.
      finish(first, (m, before) => { if (m.round !== before.round) check(m); });
    }
    for (const side of ['CT', 'TR'] as const) {
      const share = seen[side][0] / seen[side][1];
      expect(share).toBeGreaterThan(BOARD_ROUNDS[side] - 0.2);
      expect(share).toBeLessThan(1);
    }
  });

  it('quatro no B levam a execução para o B', () => {
    const count = (board?: TeamBoard) => {
      let [b, all] = [0, 0];
      for (let seed = 1; seed <= 6; seed++) {
        finish(start('de_mirage', seed * 53, { board }), (m, before) => {
          if (before.roundPhase === 'setup' && m.roundPhase === 'execute' && m.userSide === 'TR') {
            all++;
            b += Number(m.targetSite === 'B');
          }
        });
      }
      return b / all;
    };
    const { siteB, tr } = MAP_UNIT_POSITIONS.de_mirage;
    expect(count({ spots: { TR: { u0: siteB, u1: siteB, u2: siteB, u4: siteB, u3: tr[0] } } })).toBeGreaterThan(count() + 0.15);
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
