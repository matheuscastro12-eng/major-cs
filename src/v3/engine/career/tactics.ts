// Prancheta do treinador: posições por mapa e lado, e o ritmo.
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { MapId, Side, TeamBoard } from '../../types.ts';
import { getMapPlaybook, relearnSpots } from './depth/playbook.ts';
import { stampPrep } from './diary.ts';
import { getUserClub, startersOf } from './shared.ts';
import type { FmCareerState, FmSidePlan, FmTactics } from './types.ts';

const ROLE_ORDER = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const;

/** Save sem prancheta começa vazio. */
const getFmTactics = (state: FmCareerState): FmTactics => state.tactics ?? { byMap: {} };

/** Titulares na ordem do motor: IGL, AWP, ENTRY, LURKER, ANCHOR; empate pelo nick. */
export function orderedStarters(state: FmCareerState) {
  return [...startersOf(getUserClub(state))].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.nick.localeCompare(b.nick),
  );
}

/** Posições padrão do mapa por índice de função, com o que o treinador salvou por cima. Só titulares atuais. */
export function resolveFmSidePlan(state: FmCareerState, mapId: MapId, side: Side): FmSidePlan {
  const base = MAP_UNIT_POSITIONS[mapId][side === 'CT' ? 'ct' : 'tr'];
  const saved = getFmTactics(state).byMap[mapId]?.[side];
  const valid = new Set([...MAP_UNIT_POSITIONS[mapId].ct, ...MAP_UNIT_POSITIONS[mapId].tr, ...Object.keys(saved?.assignments ?? {})]);
  const assignments: Record<string, string> = {};
  orderedStarters(state).forEach((p, i) => {
    const custom = saved?.assignments[p.id];
    assignments[p.id] = custom && valid.has(custom) ? custom : base[i % base.length];
  });
  return { assignments, pace: saved?.pace ?? 'PADRAO' };
}

/** O técnico já mexeu neste lado? Sem isso o IGL varia as posições como nas demos. */
export const hasFmSidePlan = (state: FmCareerState, mapId: MapId, side: Side): boolean => !!getFmTactics(state).byMap[mapId]?.[side];

/** Onde cada um joga e quem é dono de cada bomb na partida 3D deste mapa. O que isso rende está nas fichas. */
export function resolveTeamBoard(state: FmCareerState, mapId: MapId): TeamBoard {
  const { ctSetup, trSetup, ctAnchors } = getMapPlaybook(state, mapId);
  const sides = (['TR', 'CT'] as const).filter((side) => hasFmSidePlan(state, mapId, side));
  return {
    ctSetup, trSetup, anchors: ctAnchors,
    ...(sides.length > 0 && { spots: Object.fromEntries(sides.map((side) => [side, resolveFmSidePlan(state, mapId, side).assignments])) }),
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
