// Tabela de visão dos mapas e a fase de contato: ninguém troca tiro através da parede.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_LANES } from '../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../types.ts';
import { createLiveMatchFromLineups, getUnitPosition, tickLiveMatch } from './liveMatch.ts';
import { sightLevel } from './sight.ts';
import { mirrorMatch } from './ut/pvp.ts';

const metaOf = (id: MapId) => JSON.parse(readFileSync(new URL(`../../../public/maps3d/${id}_meta.json`, import.meta.url), 'utf8')) as MapMeta;
const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
const live = (mapId: MapId): LiveMatchState => createLiveMatchFromLineups({
  id: `visao-${mapId}`, mapId, seed: 11, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'),
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'],
});

describe('tabela de visão', () => {
  it.each(MAP_IDS)('%s: cobre todos os corredores, vale nos dois sentidos e separa os spawns', (id) => {
    const meta = metaOf(id);
    const spots = MAP_LANES[id].flatMap(([a, b]) => [0, 0.5, 1].map((progress) => ({ originLandmark: a, targetLandmark: b, progress })));
    for (const [a, b] of MAP_LANES[id]) expect(meta.sight!.lanes[`${a}|${b}`]).toBeGreaterThan(1);
    const seen = [0, 0, 0];
    for (const p of spots) {
      // Quem está no mesmo ponto se vê, andando em qualquer sentido.
      expect(sightLevel(meta, p, { originLandmark: p.targetLandmark, targetLandmark: p.originLandmark, progress: 1 - p.progress })).toBe(2);
      for (const q of spots) {
        const level = sightLevel(meta, p, q);
        expect(sightLevel(meta, q, p)).toBe(level);
        seen[level]++;
      }
    }
    expect(Math.min(...seen)).toBeGreaterThan(0);
    const at = (name: string) => ({ originLandmark: name, targetLandmark: name, progress: 1 });
    expect(sightLevel(meta, at('TSpawn'), at('CTSpawn'))).toBe(0);
  });

  it('mapa sem tabela continua valendo só pela distância', () => {
    const meta = { ...metaOf('de_mirage'), sight: undefined };
    const at = (name: string) => ({ originLandmark: name, targetLandmark: name, progress: 1 });
    expect(sightLevel(meta, at('TSpawn'), at('CTSpawn'))).toBe(1);
  });
});

describe('contato', () => {
  it.each(MAP_IDS)('%s: todo tiro vem de um contato anunciado antes, e os dois param para brigar', (id) => {
    const meta = metaOf(id);
    let m = live(id);
    let shots = 0;
    for (let i = 0; i < 5 * 300 && m.round <= 4; i++) {
      const before = m;
      m = tickLiveMatch(m, 0.2, meta);
      if (m.round !== before.round || m.roundPhase === 'ended') continue;
      const inContact = (state: LiveMatchState) => (state.contacts ?? []).flatMap((c) => [c.tr, c.ct]);
      const held = inContact(before).filter((u) => inContact(m).includes(u));
      // Pode receber outra ordem, mas não sai do lugar.
      for (const u of held) {
        const [p, q] = [getUnitPosition(m.units[u], meta), getUnitPosition(before.units[u], meta)];
        if (m.units[u].alive) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1e-6);
      }
      for (const [a, b] of m.activeTracers.filter((t) => !before.activeTracers.includes(t))) {
        shots++;
        expect((before.contacts ?? []).some((c) => (c.tr === a && c.ct === b) || (c.tr === b && c.ct === a))).toBe(true);
      }
    }
    expect(shots).toBeGreaterThan(15);
  });

  it('o adversário online vê os mesmos contatos, com os índices trocados', () => {
    const meta = metaOf('de_mirage');
    let m = live('de_mirage');
    while (!m.contacts?.length) m = tickLiveMatch(m, 0.2, meta);
    const twice = mirrorMatch(mirrorMatch(m, m.opponent), m.opponent);
    expect(twice.contacts).toEqual(m.contacts);
    const seen = mirrorMatch(m, m.opponent);
    seen.contacts!.forEach((c, i) => {
      expect(seen.units[c.tr].id).toBe(m.units[m.contacts![i].tr].id);
      expect(seen.units[c.ct].side).toBe('CT');
    });
  });
});
