// Prancheta do treinador: posições por mapa e lado, e o ritmo.
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { RADAR_POINTS } from '../../data/radarPoints.ts';
import type { MapId, PlayerRole, Side, TeamBoard } from '../../types.ts';
import { getMapPlaybook, relearnSpots } from './depth/playbook.ts';
import { stampPrep } from './diary.ts';
import { getUserClub, startersOf } from './shared.ts';
import type { FmCareerState, FmSidePlan, FmTactics } from './types.ts';

const ROLE_ORDER: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

/** Padrão de CT de antes, com homem parado na base, na ordem das funções. */
const FIRST_CT: Record<MapId, string[]> = {
  de_mirage: ['Jungle', 'SnipersNest', 'Stairs', 'CTSpawn', 'BombsiteB'],
  de_inferno: ['Library', 'Arch', 'Pit', 'Ruins', 'BombsiteB'],
  de_dust2: ['CTSpawn', 'MidDoors', 'ARamp', 'UnderA', 'BombsiteB'],
  de_ancient: ['CTSpawn', 'TopofMid', 'House', 'Alley', 'BombsiteB'],
  de_anubis: ['Heaven', 'TunnelStairs', 'Tunnel', 'PalaceInterior', 'BombsiteB'],
  de_nuke: ['Heaven', 'Garage', 'Hell', 'Ramp', 'BombsiteB'],
  de_train: ['CTSpawn', 'Tunnels', 'Connector', 'Entrance', 'BombsiteB'],
};
/** Trocar só o ritmo já gravava as posições junto: save com o padrão de antes, na mesma ordem, nunca mexeu nelas. Quem foi vendido some da lista. */
function untouchedCt(mapId: MapId, spots: readonly string[]): boolean {
  let from = 0;
  return spots.every((spot) => (from = FIRST_CT[mapId].indexOf(spot, from) + 1) > 0);
}

/** Save sem prancheta começa vazio. */
const getFmTactics = (state: FmCareerState): FmTactics => state.tactics ?? { byMap: {} };

/** Titulares na ordem do motor: IGL, AWP, ENTRY, LURKER, ANCHOR; empate pelo nick. */
export function orderedStarters(state: FmCareerState) {
  return [...startersOf(getUserClub(state))].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.nick.localeCompare(b.nick),
  );
}

/** Cada titular na posição da função dele. Quem repete a função de outro cobre a que ficou sem ninguém. */
function spotsByRole(starters: readonly { id: string; role: PlayerRole }[], spots: readonly string[]): Record<string, string> {
  const open = new Set(ROLE_ORDER);
  const jobs = new Map(starters.filter((p) => open.delete(p.role)).map((p) => [p.id, p.role]));
  const uncovered = [...open];
  return Object.fromEntries(starters.map((p) => [p.id, spots[ROLE_ORDER.indexOf(jobs.get(p.id) ?? uncovered.shift() ?? p.role)]]));
}

/** Posições padrão do mapa pela função de cada um, com o que o treinador salvou por cima. Só titulares atuais. */
export function resolveFmSidePlan(state: FmCareerState, mapId: MapId, side: Side): FmSidePlan {
  const saved = getFmTactics(state).byMap[mapId]?.[side];
  const moved = !saved || (side === 'CT' && untouchedCt(mapId, Object.values(saved.assignments))) ? {} : saved.assignments;
  const assignments = spotsByRole(orderedStarters(state), MAP_UNIT_POSITIONS[mapId][side === 'CT' ? 'ct' : 'tr']);
  // Vale qualquer ponto que o radar oferece.
  for (const id of Object.keys(assignments)) if (RADAR_POINTS[mapId][moved[id]]) assignments[id] = moved[id];
  return { assignments, pace: saved?.pace ?? 'PADRAO' };
}

/** O técnico já mexeu neste lado? Sem isso as posições são as do mapa e não pesam nas fichas. */
export const hasFmSidePlan = (state: FmCareerState, mapId: MapId, side: Side): boolean => !!getFmTactics(state).byMap[mapId]?.[side];

/**
 * Onde cada um joga e quem é dono de cada bomb na partida 3D deste mapa. O que isso rende está nas fichas.
 * O CT sai sempre do que a prancheta mostra, mexida ou não. O TR sem plano se espalha conforme a jogada do round.
 */
export function resolveTeamBoard(state: FmCareerState, mapId: MapId): TeamBoard {
  const { ctSetup, trSetup, ctAnchors } = getMapPlaybook(state, mapId);
  const sides = (['TR', 'CT'] as const).filter((side) => side === 'CT' || hasFmSidePlan(state, mapId, side));
  return {
    ctSetup, trSetup, anchors: ctAnchors,
    spots: Object.fromEntries(sides.map((side) => [side, resolveFmSidePlan(state, mapId, side).assignments])),
  };
}

/** Quantos titulares saem de onde estão hoje com este plano. */
export const movedMen = (state: FmCareerState, mapId: MapId, side: Side, { assignments }: Pick<FmSidePlan, 'assignments'>): number => {
  const now = resolveFmSidePlan(state, mapId, side).assignments;
  return Object.keys(now).filter((id) => assignments[id] !== undefined && assignments[id] !== now[id]).length;
};

/** Grava o plano de um lado. IDs que não são titulares saem do plano. Cada homem que muda de posição custa familiaridade no mapa. */
export function setFmSidePlan(state: FmCareerState, mapId: MapId, side: Side, plan: FmSidePlan): FmCareerState {
  const ids = new Set(orderedStarters(state).map((p) => p.id));
  const assignments = Object.fromEntries(Object.entries(plan.assignments).filter(([id]) => ids.has(id)));
  const tactics = getFmTactics(state);
  const next: FmCareerState = {
    ...state,
    tactics: {
      ...tactics,
      byMap: { ...tactics.byMap, [mapId]: { ...tactics.byMap[mapId], [side]: { ...plan, assignments } } },
    },
  };
  const men = movedMen(state, mapId, side, plan);
  const paced = plan.pace === resolveFmSidePlan(state, mapId, side).pace ? next : stampPrep(next, `style-${mapId}-${side}`);
  return men || !hasFmSidePlan(state, mapId, side) ? relearnSpots(stampPrep(paced, `board-${mapId}-${side}`), mapId, men) : paced;
}

/** Volta o lado ao padrão do mapa. */
export function resetFmSidePlan(state: FmCareerState, mapId: MapId, side: Side): FmCareerState {
  const tactics = getFmTactics(state);
  const sides = { ...tactics.byMap[mapId] };
  delete sides[side];
  return { ...state, tactics: { ...tactics, byMap: { ...tactics.byMap, [mapId]: sides } } };
}
