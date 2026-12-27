// O que o time leva da sala de tática para dentro do servidor: o livro do mapa e o ritmo de cada lado.
import { isOwnPlay } from '../../data/plays.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId, Side, TeamBoard } from '../../types.ts';
import { callDrills } from './callDrill.ts';
import { getMapPlaybook } from './depth/playbook.ts';
import { stampPrep } from './diary.ts';
import { boardPlays } from './playCards.ts';
import { playsAgainst } from './prepCards.ts';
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

/** O ritmo de um lado do mapa. */
export const resolveFmSidePlan = (state: FmCareerState, mapId: MapId, side: Side): FmSidePlan => ({ pace: getFmTactics(state).byMap[mapId]?.[side]?.pace ?? 'PADRAO' });

export function setFmSidePlan(state: FmCareerState, mapId: MapId, side: Side, { pace }: FmSidePlan): FmCareerState {
  if (pace === resolveFmSidePlan(state, mapId, side).pace) return state;
  const { byMap } = getFmTactics(state);
  return stampPrep({ ...state, tactics: { byMap: { ...byMap, [mapId]: { ...byMap[mapId], [side]: { pace } } } } }, `style-${mapId}-${side}`);
}

/** O livro deste mapa contra este adversário, e quem é dono de cada bomb. O que isso rende está nas fichas. */
export function resolveTeamBoard(state: FmCareerState, mapId: MapId, opponent: RealClub): TeamBoard {
  const book = getMapPlaybook(state, mapId);
  const plays = playsAgainst(state, opponent, mapId);
  // As do técnico vão junto no quadro: a partida roda noutra thread e só conhece o catálogo da casa.
  const own = plays.filter((p) => p.inBook && isOwnPlay(p.play.id)).map((p) => p.play);
  return { plays: boardPlays(plays, book), anchors: book.ctAnchors, drills: callDrills(state), ...(own.length && { own }) };
}
