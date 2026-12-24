// Quanto um lado da prancheta muda a chance contra o próximo adversário, antes de salvar, e o que renderia mais.
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId, Side } from '../../types.ts';
import { averagePp } from '../prep.ts';
import { boardLean, CROWD, leanCards, theirHabit } from './boardCards.ts';
import type { BoardLean, Bomb } from './boardCards.ts';
import { matchChance } from './chance.ts';
import { FAMILIARITY_PP, getMapPlaybook, MOVE_COST } from './depth/playbook.ts';
import { pointsFor } from './moves.ts';
import { PP_STRENGTH } from './prepCards.ts';
import type { WeekCard } from './prepCards.ts';
import { movedMen, resolveFmSidePlan, setFmSidePlan } from './tactics.ts';
import type { FmCareerState, FmSidePlan } from './types.ts';

export interface BoardWorth extends BoardLean {
  /** O que eles fazem no bomb da prancheta (ou, sem ela pender, no que mais foge do normal), e o normal do mapa. */
  habit: { site: Bomb; theirs: number; usual: number };
  cards: WeekCard[];
  /** Plano salvo: pontos de chance que saem das posições. Rascunho: quanto a chance muda ao salvar, com o custo dentro. */
  points: number;
  /** Rascunho: quantos mudam de posição e a familiaridade que o mapa perde. */
  moved: number;
  familiarity: number;
  /** Sem pender para lado nenhum: o bomb em que valeria a pena, e quanto, já com o custo. */
  hint: { site: Bomb; points: number } | null;
}

const strengthOf = (cards: readonly WeekCard[]): number => cards.reduce((sum, c) => sum + averagePp(c), 0) * PP_STRENGTH;
/** Menos que isto não vale mexer. */
const MIN_HINT = 1;

/** Um homem a mais (CT) ou três na entrada (TR): o bomb em que isso rende mais. */
function bestSite(state: FmCareerState, opponent: RealClub, mapId: MapId, side: Side, chance: number, men: BoardLean['count']): { site: Bomb; points: number } {
  const of = (site: Bomb) => {
    const moves = side === 'CT' ? 1 : Math.max(0, CROWD - men[site]);
    const cards = leanCards(state, opponent, mapId, side, { site, men: 1, count: men });
    return { site, points: pointsFor(chance, strengthOf(cards) - moves * MOVE_COST * FAMILIARITY_PP * PP_STRENGTH) };
  };
  const [a, b] = [of('A'), of('B')];
  return b.points > a.points ? b : a;
}

/** null sem adversário marcado. `draft`: o que está na tela e ainda não foi salvo. */
export function boardWorth(state: FmCareerState, mapId: MapId, side: Side, draft?: FmSidePlan): BoardWorth | null {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent) return null;
  const plan = draft ?? resolveFmSidePlan(state, mapId, side);
  const lean = boardLean(mapId, side, plan);
  const cards = leanCards(state, opponent, mapId, side, lean);
  const { chance } = matchChance(state, opponent, mapId);
  const after = draft && setFmSidePlan(state, mapId, side, draft);
  const best = bestSite(state, opponent, mapId, side, chance, lean.count);
  const site = lean.site ?? best.site;
  return {
    ...lean, cards, habit: { site, ...theirHabit(state, opponent, mapId, side, site) },
    points: after ? 100 * (matchChance(after, opponent, mapId).chance - chance) : cards.length ? -pointsFor(chance, -strengthOf(cards)) : 0,
    moved: after ? movedMen(state, mapId, side, plan) : 0,
    familiarity: after ? Math.round(getMapPlaybook(state, mapId).familiarity - getMapPlaybook(after, mapId).familiarity) : 0,
    hint: !lean.site && best.points >= MIN_HINT ? best : null,
  };
}
