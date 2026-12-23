// Tabela de visão dos mapas e a fase de contato: ninguém troca tiro através da parede.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_LANES, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../types.ts';
import { LANE_METRES } from '../data/laneLengths.ts';
import { createLiveMatchFromLineups, findPath, getUnitPosition, laneMetres, tickLiveMatch } from './liveMatch.ts';
import { NavPaths } from './render3d/navPaths.ts';
import type { MapNavData } from './render3d/navPaths.ts';
import { sightLevel } from './sight.ts';
import { mirrorMatch } from './ut/pvp.ts';

const metaOf = (id: MapId) => JSON.parse(readFileSync(new URL(`../../../public/maps3d/${id}_meta.json`, import.meta.url), 'utf8')) as MapMeta;
const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
const live = (mapId: MapId, seed = 11): LiveMatchState => createLiveMatchFromLineups({
  id: `visao-${mapId}`, mapId, seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'),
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

describe('comprimento dos corredores', () => {
  it.each(MAP_IDS)('%s: mede todo corredor pelo caminho que o boneco anda, e a rota é a mais curta em metros', (id) => {
    const meta = metaOf(id);
    const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
    const nav = new NavPaths(meta, JSON.parse(readFileSync(new URL(`../../../public/maps3d/${id}_nav.json`, import.meta.url), 'utf8')) as MapNavData);
    expect(Object.keys(LANE_METRES[id])).toHaveLength(MAP_LANES[id].length);
    const names = [...new Set(MAP_LANES[id].flat())];
    const best = new Map(names.flatMap((a) => names.map((b) => [`${a}|${b}`, a === b ? 0 : Infinity] as [string, number])));
    for (const [a, b] of MAP_LANES[id]) {
      expect(LANE_METRES[id][`${a}|${b}`]).toBeCloseTo(nav.laneLength(a, b) / metre, 0);
      best.set(`${a}|${b}`, laneMetres(id, a, b)).set(`${b}|${a}`, laneMetres(id, b, a));
    }
    for (const k of names) for (const a of names) for (const b of names) {
      best.set(`${a}|${b}`, Math.min(best.get(`${a}|${b}`)!, best.get(`${a}|${k}`)! + best.get(`${k}|${b}`)!));
    }
    for (const a of names) for (const b of names) {
      const path = [a, ...findPath(id, a, b)];
      const total = path.slice(1).reduce((sum, to, i) => sum + laneMetres(id, path[i], to), 0);
      expect(total).toBeCloseTo(best.get(`${a}|${b}`)!, 6);
    }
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

  it.each(MAP_IDS)('%s: quem se vê sem fumaça não fica se encarando, e bala que erra não tira vida', (id) => {
    const meta = metaOf(id);
    let m = live(id);
    let misses = 0;
    const since = new Map<string, number>();
    for (let i = 0; i < 5 * 300 && m.round <= 4; i++) {
      const before = m;
      m = tickLiveMatch(m, 0.2, meta);
      if (m.round !== before.round || m.roundPhase === 'ended' || m.activeSmokes.length) {
        since.clear();
        continue;
      }
      const fresh = m.activeTracers.filter((t) => !before.activeTracers.includes(t));
      if (fresh.length === 1 && m.units[fresh[0][1]].hp === before.units[fresh[0][1]].hp) misses++;
      const busy = (u: number) => (m.contacts ?? []).some((c) => c.tr === u || c.ct === u);
      m.units.forEach((tr, a) => m.units.forEach((ct, b) => {
        const key = `${a}|${b}`;
        if (tr.side !== 'TR' || ct.side !== 'CT' || !tr.alive || !ct.alive || busy(a) || busy(b) || sightLevel(meta, tr, ct) !== 2) return void since.delete(key);
        since.set(key, (since.get(key) ?? 0) + 0.2);
        expect(since.get(key)).toBeLessThan(3);
      }));
    }
    expect(misses).toBeGreaterThan(0);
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

describe('smoke no meio da briga', () => {
  /** Partida parada num contato prestes a atirar, com um ponto de smoke exatamente entre os dois. */
  const facing = () => {
    const meta = metaOf('de_mirage');
    let m = live('de_mirage');
    for (let i = 0; i < 5 * 300 && !(m.contacts?.length && m.roundPhase !== 'ended'); i++) m = tickLiveMatch(m, 0.2, meta);
    const c = m.contacts![0];
    const [a, b] = [m.units[c.tr], m.units[c.ct]].map((u) => getUnitPosition(u, meta));
    const middle = { ...meta.landmarks.BombsiteA, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    const due = { ...m, contacts: [{ ...c, in: 0.05, left: 3 }] };
    return { due, meta: { ...meta, landmarks: { ...meta.landmarks, Meio: middle } } as MapMeta };
  };
  const shotsAfter = (m: LiveMatchState, meta: MapMeta) => tickLiveMatch(m, 0.2, meta).activeTracers.filter((t) => !m.activeTracers.includes(t)).length;

  it('sem smoke o tiro sai; com smoke entre os dois o contato acaba sem tiro', () => {
    const { due, meta } = facing();
    expect(shotsAfter(due, meta)).toBeGreaterThan(0);
    const smoked = { ...due, activeSmokes: ['Meio'], smokeTimerSec: 10 };
    expect(shotsAfter(smoked, meta)).toBe(0);
    expect((tickLiveMatch(smoked, 0.2, meta).contacts ?? []).some((c) => !c.smoked)).toBe(false);
  });

  it('quem já atirava às cegas pela smoke continua', () => {
    const { due, meta } = facing();
    const blind = { ...due, activeSmokes: ['Meio'], smokeTimerSec: 10, contacts: due.contacts.map((c) => ({ ...c, smoked: true })) };
    expect(shotsAfter(blind, meta)).toBeGreaterThan(0);
  });
});

describe('granadas da execução', () => {
  it.each(MAP_IDS)('%s: só voam com a entrada chegando no bomb, e ainda estão no ar no plant', (id) => {
    const meta = metaOf(id);
    let [thrown, plants, covered] = [0, 0, 0];
    // Três partidas: numa só pode haver um único plant.
    for (const seed of [11, 12, 13]) for (let i = 0, m = live(id, seed); i < 6000 && !m.finished; i++) {
      const before = m;
      m = tickLiveMatch(m, 0.2, meta);
      if (m.round !== before.round) continue;
      if (before.c4State === 'carried' && m.c4State === 'planted') {
        plants++;
        if (m.activeSmokes.length) covered++;
      }
      const waiting = before.utilityPending || before.roundPhase === 'setup';
      if (!waiting || m.utilityPending || m.roundPhase !== 'execute') continue;
      thrown++;
      expect(m.activeSmokes.length).toBeGreaterThan(0);
      const site = MAP_UNIT_POSITIONS[id][m.targetSite === 'A' ? 'siteA' : 'siteB'];
      // Conta quem estava vivo no lançamento: alguém pode cair nesse mesmo instante.
      const left = m.units.filter((u, i) => before.units[i].alive && u.side === 'TR').map((u) => {
        const path = [u.originLandmark, u.targetLandmark, ...findPath(id, u.targetLandmark, site)];
        return path.slice(1).reduce((sum, to, k) => sum + laneMetres(id, path[k], to) * (k ? 1 : 1 - u.progress), 0);
      }).sort((a, b) => a - b);
      // A dupla da frente está chegando, ou o relógio obrigou quem estava lá a entrar.
      expect(left[m.roundClockSec > 35 ? Math.min(1, left.length - 1) : 0]).toBeLessThanOrEqual(28);
    }
    expect(thrown).toBeGreaterThan(5);
    expect(covered / plants).toBeGreaterThan(0.4);
  });
});
