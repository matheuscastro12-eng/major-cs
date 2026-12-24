// O que a prancheta salva vale contra este adversário: quantos homens ficam em cada bomb, e se é para lá que eles vão.
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId, Side } from '../../types.ts';
import { BOARD_ROUNDS } from '../liveMatch.ts';
import { demoAttackShare } from '../tactics/demoPlaybooks.ts';
import { readHeatmap, usualDefense, zoneOf } from './demo.ts';
import type { WeekCard } from './prepCards.ts';
import { hasFmSidePlan, resolveFmSidePlan } from './tactics.ts';
import type { FmCareerState, FmSidePlan, MapZone } from './types.ts';

export type Bomb = 'A' | 'B';
export const otherBomb = (site: Bomb): Bomb => (site === 'A' ? 'B' : 'A');
const round1 = (n: number) => Math.round(n * 10) / 10 + 0;

/** Pontos por round que um homem a mais dá no bomb reforçado, e os que o outro bomb perde. O segundo homem ajuda menos e custa mais. */
const HELD = [0, 10, 14] as const;
const OPENED = [0, 10, 22] as const;
/** Entre um homem e outro, em linha reta: quem está no meio cobre metade de cada bomb. */
const along = (steps: readonly number[], men: number): number => {
  const n = Math.min(men, steps.length - 1), low = Math.floor(n);
  return steps[low] + (n - low) * ((steps[low + 1] ?? steps[low]) - steps[low]);
};
/** Por ponto percentual de defesa que falta (ou sobra) no bomb em que o time entra. */
const GAP_PP = 0.6;
/** Homens do mesmo lado para a entrada ir para lá, e em que parte dos rounds com a prancheta ela vai. É o que a partida faz. */
export const CROWD = 3;
const AIMED = 0.75;
/** Parte dos rounds do mapa em que há entrada num bomb, de um lado só. */
const RUSHED = 0.4;

const countOf = (mapId: MapId, spots: readonly string[]): Record<MapZone, number> => {
  const men = { A: 0, MID: 0, B: 0 };
  for (const spot of spots) men[zoneOf(mapId, spot)]++;
  return men;
};
const usualAttack = (mapId: MapId, site: Bomb): number => (site === 'A' ? demoAttackShare(mapId) : 1 - demoAttackShare(mapId));
/** Parte dos ataques deles neste bomb, pelo mapa de calor. */
function theirAttack(state: FmCareerState, opponent: RealClub, mapId: MapId, site: Bomb): number {
  const { attackRates } = readHeatmap(state, opponent, mapId);
  return attackRates[site] / (attackRates.A + attackRates.B);
}
/** Com três no mesmo lado, parte das entradas do time que vai para aquele bomb. */
export const aimShare = (mapId: MapId, site: Bomb): number => {
  const aimed = BOARD_ROUNDS.TR * AIMED;
  return aimed + (1 - aimed) * usualAttack(mapId, site);
};

/** Para onde um lado da prancheta pende, salvo ou em rascunho. */
export interface BoardLean {
  /** CT: o bomb com gente a mais do que o normal. TR: o bomb que recebe a entrada. */
  site: Bomb | null;
  /** CT: homens a mais, contando meio por quem está no meio. */
  men: number;
  /** Homens em cada zona. */
  count: Record<MapZone, number>;
}
export function boardLean(mapId: MapId, side: Side, { assignments }: Pick<FmSidePlan, 'assignments'>): BoardLean {
  const count = countOf(mapId, Object.values(assignments));
  if (side === 'TR') return { site: (['A', 'B'] as const).find((z) => count[z] >= CROWD) ?? null, men: 0, count };
  const base = countOf(mapId, MAP_UNIT_POSITIONS[mapId].ct);
  const tilt = (count.A - count.B - (base.A - base.B)) / 2;
  return { site: tilt > 0 ? 'A' : tilt < 0 ? 'B' : null, men: Math.abs(tilt), count };
}

/** O que o adversário faz naquele bomb e o normal do mapa, em porcentagem: ataques com o clube de CT, defesa com o clube de TR. */
export function theirHabit(state: FmCareerState, opponent: RealClub, mapId: MapId, side: Side, site: Bomb): { theirs: number; usual: number } {
  return side === 'CT'
    ? { theirs: Math.round(100 * theirAttack(state, opponent, mapId, site)), usual: Math.round(100 * usualAttack(mapId, site)) }
    : { theirs: readHeatmap(state, opponent, mapId).defenseRates[site], usual: usualDefense(mapId)[site] };
}

const FULL_NAME: Record<Bomb, string> = { A: 'Prancheta cheia no A', B: 'Prancheta cheia no B' };
const OPEN_NAME: Record<Bomb, string> = { A: 'Prancheta aberta no A', B: 'Prancheta aberta no B' };
const HIT_NAME: Record<Bomb, string> = { A: 'Prancheta entra no A', B: 'Prancheta entra no B' };

/**
 * CT: reforçar um bomb abre o outro. Contra um time que ataca como o normal do mapa a troca empata; o ganho e a perda vêm
 * de quanto este adversário foge disso. TR: a entrada rende onde eles deixam menos gente do que o normal.
 */
export function leanCards(state: FmCareerState, opponent: RealClub, mapId: MapId, side: Side, { site, men }: BoardLean, day?: number): WeekCard[] {
  if (!site) return [];
  const more = day === undefined ? {} : { day };
  if (side === 'TR') {
    const { theirs, usual } = theirHabit(state, opponent, mapId, side, site);
    return [{ id: 'board-hit', source: 'BOARD', when: `HIT_${site}`, pp: round1((usual - theirs) * GAP_PP), label: HIT_NAME[site], share: RUSHED * aimShare(mapId, site), ...more }];
  }
  const open = otherBomb(site), here = theirAttack(state, opponent, mapId, site), usual = usualAttack(mapId, site);
  return [
    { id: `board-${site}`, source: 'BOARD', when: `SITE_${site}`, pp: round1(along(HELD, men) * 2 * (1 - usual)), label: FULL_NAME[site], share: RUSHED * here, ...more },
    { id: `board-${open}`, source: 'BOARD', when: `SITE_${open}`, pp: -round1(along(OPENED, men) * 2 * usual), label: OPEN_NAME[open], share: RUSHED * (1 - here), ...more },
  ];
}

/** As fichas dos lados que o técnico salvou neste mapa. Sem plano salvo, o IGL decide e a prancheta não pesa. */
export const boardCards = (state: FmCareerState, opponent: RealClub, mapId: MapId): WeekCard[] =>
  (['CT', 'TR'] as const).filter((side) => hasFmSidePlan(state, mapId, side)).flatMap((side) =>
    leanCards(state, opponent, mapId, side, boardLean(mapId, side, resolveFmSidePlan(state, mapId, side)), state.prepDays?.[`board-${mapId}-${side}`]));
