// O CT padrão da prancheta: ninguém parado na base, os dois bombs com dono, cada função no lugar dela e o 3D igual à tela.
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../../data/maps';
import { RADAR_POINTS } from '../../data/radarPoints';
import { REAL_CLUBS } from '../../data/realTeams';
import type { MapId, PlayerRole } from '../../types';
import { career, quiet, setPlayers, starters } from './depth/testKit';
import * as F from './fmCareer';
import type { FmCareerState } from './types';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const AWP_POST: Record<MapId, string> = {
  de_mirage: 'SnipersNest', de_inferno: 'Arch', de_dust2: 'MidDoors', de_ancient: 'TopofMid', de_anubis: 'Middle', de_nuke: 'Garage', de_train: 'Tunnels',
};
/** Save que só trocou o ritmo antes de 24/12/2026 gravou estas posições junto. */
const BEFORE: Record<MapId, string[]> = {
  de_mirage: ['Jungle', 'SnipersNest', 'Stairs', 'CTSpawn', 'BombsiteB'], de_inferno: ['Library', 'Arch', 'Pit', 'Ruins', 'BombsiteB'],
  de_dust2: ['CTSpawn', 'MidDoors', 'ARamp', 'UnderA', 'BombsiteB'], de_ancient: ['CTSpawn', 'TopofMid', 'House', 'Alley', 'BombsiteB'],
  de_anubis: ['Heaven', 'TunnelStairs', 'Tunnel', 'PalaceInterior', 'BombsiteB'], de_nuke: ['Heaven', 'Garage', 'Hell', 'Ramp', 'BombsiteB'],
  de_train: ['CTSpawn', 'Tunnels', 'Connector', 'Entrance', 'BombsiteB'],
};
const far = (map: MapId, a: string, b: string) => Math.hypot(RADAR_POINTS[map][a][0] - RADAR_POINTS[map][b][0], RADAR_POINTS[map][a][1] - RADAR_POINTS[map][b][1]);
const s0 = quiet(career('furia'));
const plan = (s: FmCareerState, map: MapId) => F.resolveFmSidePlan(s, map, 'CT');
const byRole = (s: FmCareerState, map: MapId) => {
  const { assignments } = plan(s, map);
  return Object.fromEntries(starters(s).map((p) => [p.role, assignments[p.id]])) as Record<PlayerRole, string>;
};
const saved = (map: MapId, spots: string[], pace = 'LENTO'): FmCareerState =>
  ({ ...s0, tactics: { byMap: { [map]: { CT: { assignments: Object.fromEntries(F.orderedStarters(s0).slice(0, spots.length).map((p, i) => [p.id, spots[i]])), pace } } } } } as FmCareerState);

describe('posições de CT que já vêm prontas', () => {
  it.each(MAP_IDS)('%s: ninguém na base, um dono em cada bomb e o AWP no lugar dele', (map) => {
    const { siteA, siteB, ct } = MAP_UNIT_POSITIONS[map], at = byRole(s0, map);
    expect(new Set(ct).size).toBe(5);
    for (const role of ROLES) expect(far(map, at[role], 'CTSpawn'), `${role} em ${at[role]}`).toBeGreaterThanOrEqual(0.1);
    expect(far(map, at.LURKER, siteA)).toBeLessThanOrEqual(0.12);
    expect(far(map, at.ANCHOR, siteB)).toBeLessThanOrEqual(0.12);
    expect(at.AWP).toBe(AWP_POST[map]);
  });

  it('é a função que decide o lugar, em qualquer clube e em qualquer ordem da lista', () => {
    for (const { id } of REAL_CLUBS) {
      const s = quiet(career(id)), turned = { ...s, clubs: s.clubs.map((c) => (c.id === id ? { ...c, players: [...c.players].reverse() } : c)) };
      for (const map of MAP_IDS) for (const x of [s, turned]) expect(byRole(x, map), `${id} ${map}`).toEqual(Object.fromEntries(ROLES.map((role, i) => [role, MAP_UNIT_POSITIONS[map].ct[i]])));
    }
  });

  it('quem entra assume o lugar da função dele, e função repetida cobre a que ficou sem ninguém', () => {
    const [lurker, bench] = [starters(s0).find((p) => p.role === 'LURKER')!, s0.clubs.find((c) => c.id === s0.userClubId)!.players.find((p) => !p.isStarter)!];
    const swap = (role: PlayerRole) => setPlayers(s0, (p) => (p.id === lurker.id ? { isStarter: false } : p.id === bench.id ? { isStarter: true, role } : {}));
    expect(plan(swap('LURKER'), 'de_train').assignments[bench.id]).toBe('BombsiteA');
    const twoAwps = swap('AWP'), spots = plan(twoAwps, 'de_train').assignments;
    expect(Object.values(spots).sort()).toEqual([...MAP_UNIT_POSITIONS.de_train.ct].sort());
    for (const p of starters(twoAwps)) if (p.role === 'IGL' || p.role === 'ENTRY' || p.role === 'ANCHOR') expect(spots[p.id]).toBe(MAP_UNIT_POSITIONS.de_train.ct[ROLES.indexOf(p.role)]);
  });

  it('qualquer ponto do radar fica onde o técnico pôs', () => {
    const id = F.orderedStarters(s0)[3].id;
    for (const map of MAP_IDS) for (const side of ['CT', 'TR'] as const) for (const spot of Object.keys(RADAR_POINTS[map])) {
      const now = F.resolveFmSidePlan(s0, map, side);
      const next = F.setFmSidePlan(s0, map, side, { ...now, assignments: { ...now.assignments, [id]: spot } });
      expect(F.resolveFmSidePlan(next, map, side).assignments[id]).toBe(spot);
    }
  });
});

describe('save antigo', () => {
  it('quem só trocou o ritmo recebe o padrão novo e mantém o ritmo, mesmo depois de vender um titular', () => {
    for (const map of MAP_IDS) {
      expect(plan(saved(map, BEFORE[map]), map)).toEqual({ ...plan(s0, map), pace: 'LENTO' });
      const sold = saved(map, BEFORE[map]);
      delete sold.tactics!.byMap[map]!.CT!.assignments[F.orderedStarters(s0)[3].id];
      expect(plan(sold, map).assignments).toEqual(plan(s0, map).assignments);
    }
  });

  it('quem mexeu num homem só fica com os cinco como deixou', () => {
    for (const map of MAP_IDS) {
      const mine = [...BEFORE[map].slice(0, 3), 'BombsiteA', BEFORE[map][4]];
      expect(Object.values(plan(saved(map, mine), map).assignments)).toEqual(mine);
    }
  });
});

it('a partida começa de onde a prancheta mostra, e os donos dos bombs são os mesmos', () => {
  for (const map of MAP_IDS) {
    const { spots, anchors } = F.resolveTeamBoard(s0, map), at = plan(s0, map).assignments;
    expect(spots).toEqual({ CT: at });
    expect([at[anchors!.A!], at[anchors!.B!]]).toEqual([MAP_UNIT_POSITIONS[map].ct[3], MAP_UNIT_POSITIONS[map].ct[4]]);
  }
});
