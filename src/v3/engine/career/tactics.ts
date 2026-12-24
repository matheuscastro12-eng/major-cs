// Prancheta do treinador: posições por mapa e lado, ritmo, economia e diretrizes de veto.
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { MapId, Side, TeamBoard } from '../../types.ts';
import { getMapPlaybook } from './depth/playbook.ts';
import { stampPrep } from './diary.ts';
import { getUserClub, startersOf } from './shared.ts';
import type { FmCareerState, FmMapTag, FmSidePlan, FmTactics } from './types.ts';

const ROLE_ORDER = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const;

/** Save sem prancheta começa vazio. */
export const getFmTactics = (state: FmCareerState): FmTactics => state.tactics ?? { byMap: {}, tags: {} };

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
  return { assignments, pace: saved?.pace ?? 'PADRAO', economy: saved?.economy ?? 'EQUILIBRADA' };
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

/** Grava o plano de um lado. IDs que não são titulares saem do plano. */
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
  return plan.pace === resolveFmSidePlan(state, mapId, side).pace ? next : stampPrep(next, `style-${mapId}-${side}`);
}

/** Volta o lado ao padrão do mapa. */
export function resetFmSidePlan(state: FmCareerState, mapId: MapId, side: Side): FmCareerState {
  const tactics = getFmTactics(state);
  const sides = { ...tactics.byMap[mapId] };
  delete sides[side];
  return { ...state, tactics: { ...tactics, byMap: { ...tactics.byMap, [mapId]: sides } } };
}

/** Diretrizes sugeridas: Pick no melhor domínio, Permaban no pior, Conforto nos dois seguintes. Empate pela ordem do pool. */
export function suggestFmMapTags(state: FmCareerState): Partial<Record<MapId, FmMapTag>> {
  const rates = getUserClub(state).mapWinrates;
  if (MAP_IDS.every((id) => rates[id] === rates[MAP_IDS[0]])) return {};
  const sorted = [...MAP_IDS].sort((a, b) => rates[b] - rates[a] || MAP_IDS.indexOf(a) - MAP_IDS.indexOf(b));
  const worst = [...MAP_IDS].sort((a, b) => rates[a] - rates[b] || MAP_IDS.indexOf(a) - MAP_IDS.indexOf(b))[0];
  const out: Partial<Record<MapId, FmMapTag>> = { [sorted[0]]: 'PICK', [worst]: 'PERMABAN' };
  sorted.filter((id) => !out[id]).slice(0, 2).forEach((id) => { out[id] = 'CONFORTO'; });
  return out;
}

/** Um Pick e um Permaban no máximo: a nova marca substitui a anterior. Conforto aceita vários. */
export function setFmMapTag(state: FmCareerState, mapId: MapId, tag: FmMapTag): FmCareerState {
  const tactics = getFmTactics(state);
  const tags = { ...tactics.tags };
  if (tag === 'PICK' || tag === 'PERMABAN') {
    for (const id of MAP_IDS) if (tags[id] === tag) tags[id] = 'NEUTRO';
  }
  // NEUTRO fica gravado: é a forma de recusar a sugestão automática.
  tags[mapId] = tag;
  return { ...state, tactics: { ...tactics, tags } };
}
