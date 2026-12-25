// Como dá para ganhar do favorito, do jeito que a tela mostra: a chance de hoje e, de cada caminho, quanto ela vira, o
// que ele pede da semana e onde arrisca. A conta é a da partida, numa cópia do save com a semana já jogada.
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { MapId, TeamStyle, UpsetPath, VetoStep } from '../../types.ts';
import { matchChance } from './chance.ts';
import { demoSessionsLeft } from './depthMechanics.ts';
import { hasStudied } from './depth/playbook.ts';
import { canRunSchedule, finishScheduleWeek, runScheduleDay } from './depth/staff.ts';
import type { TrainingBlockKind } from './depth/types.ts';
import { freeDays, getDiary, MATCH_DAY } from './diary.ts';
import { rivalStyle, viceAnswer } from './prepCards.ts';
import type { RivalAnswer } from './prepCards.ts';
import { absWeek, raceChance } from './shared.ts';
import type { FmCareerState, FmUpsetPlan, FmWorkday, HiddenMoment } from './types.ts';
import {
  chaosHit, expectedVeto, homeMaps, homeRoute, markerOf, planDays, plannedDays, programOf, rehearsedDays, STAR_NADE, starOf, starStands, takeUpsetPath, UNDERDOG, UPSET_PATHS, upsetPlanFor,
} from './upset.ts';

/** O que cada caminho tem de próprio para contar. */
export type UpsetDetail =
  /** `hit`: em quantos jogos a correria pega. `style`: o jeito deles, quando o estudo já mostrou. */
  | { path: 'CHAOS'; hit: number; style: TeamStyle | null }
  /** `stands`: quanto o craque passa dos companheiros. */
  | { path: 'STAR'; star: RealPlayer; marker: RealPlayer; nade: (typeof STAR_NADE)[RealPlayer['role']]; stands: number }
  /** `steps`: o veto daqui em diante, com a resposta deles. */
  | { path: 'HOME'; maps: MapId[]; steps: VetoStep[] }
  /** null: só o estudo mostra o costume. */
  | { path: 'VICE'; answer: RivalAnswer | null }
  /** `points`: o que a jogada vale em cada hora. */
  | { path: 'HIDDEN'; moment: HiddenMoment; points: Record<HiddenMoment, number> };

export interface UpsetDay { day: number; kind: TrainingBlockKind; state: 'DONE' | 'BOOKED' | 'NEW' }
export interface UpsetOffer {
  path: UpsetPath;
  /** Chance no confronto, no dia do jogo, com o plano e a agenda que ele pede, 0..1. */
  chance: number;
  /** O que o treino da semana e o plano somam à chance de hoje, em pontos. */
  training: number;
  plan: number;
  days: UpsetDay[];
  /** Quantos dias de ensaio ele pede. */
  need: number;
  chosen: boolean;
  detail: UpsetDetail;
}
export interface UpsetView {
  opponent: RealClub;
  /** Chance no confronto hoje, sem plano, 0..1. */
  now: number;
  /** A mesma no dia do jogo, com a agenda como estava, sem plano. */
  base: number;
  /** Do que mais rende ao que menos rende. */
  offers: UpsetOffer[];
  chosen: UpsetOffer | null;
}

/** A conta que a tela mostra, em pontos inteiros que fecham: a chance de hoje, o que a semana soma, o que o plano soma e onde chega. */
export interface UpsetSum { now: number; training: number; plan: number; total: number }
export function upsetSum({ now: today, base }: UpsetView, offer: UpsetOffer | null): UpsetSum {
  const now = Math.round(today * 100);
  const total = Math.round((offer ? offer.chance : base) * 100);
  const training = offer ? Math.round(offer.training) + 0 : total - now;
  return { now, training, plan: total - now - training, total };
}

/** A semana jogada até a véspera, como a agenda está. */
const weekPlayed = (state: FmCareerState): FmCareerState =>
  (canRunSchedule(state) && getDiary(state).day < MATCH_DAY ? finishScheduleWeek((freeDays(state) as FmWorkday[]).reduce(runScheduleDay, state)) : state);

/** Chance de levar o confronto, com o veto como ele deve terminar e os mapas já jogados. */
function fixtureChance(state: FmCareerState, opponent: RealClub): number {
  const { pickedMaps } = expectedVeto(state, opponent);
  const maps = (pickedMaps.length ? pickedMaps : [state.selectedMapId]).map((map) => matchChance(state, opponent, map).chance);
  const played = state.series?.maps ?? [];
  const won = played.filter((m) => m.scoreUser > m.scoreOpponent).length;
  return raceChance(maps, Math.ceil(maps.length / 2), won, played.length - won);
}
/** O mesmo save, sem contar o plano: a chance de hoje. */
export const withoutUpset = (state: FmCareerState): FmCareerState => (state.upsetPlan ? { ...state, upsetPlan: null } : state);

/** Os ensaios do plano escolhido: os feitos e os que a agenda ainda tem. */
const chosenDays = (state: FmCareerState, opponent: RealClub, plan: FmUpsetPlan): UpsetDay[] => [
  ...rehearsedDays(state, opponent, plan).map((d) => ({ ...d, state: 'DONE' as const })), ...plannedDays(state).map((d) => ({ ...d, state: 'BOOKED' as const })),
];

/** O plano escolhido contra o próximo adversário, do lado da agenda. */
export interface PlanWeek extends Pick<UpsetOffer, 'path' | 'days' | 'need'> {
  opponent: RealClub;
  /** STAR: quem o time marca. HOME: para onde leva o jogo. */
  star?: RealPlayer;
  mapId?: MapId;
}
/** null sem plano. Não faz conta de chance: a tela pode ler a cada clique. */
export function planWeek(state: FmCareerState): PlanWeek | null {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  const plan = opponent && upsetPlanFor(state, opponent.id);
  if (!plan) return null;
  const { path } = plan;
  return {
    opponent, path, days: chosenDays(state, opponent, plan), need: programOf(state, opponent, path).length,
    ...(path === 'STAR' && { star: starOf(opponent) }), ...(path === 'HOME' && { mapId: homeMaps(state, opponent)[0] }),
  };
}

const MOMENTS: readonly HiddenMoment[] = ['PISTOL', 'LAST', 'POINT'];

function detailOf(state: FmCareerState, opponent: RealClub, path: UpsetPath, played: FmCareerState, without: number): UpsetDetail {
  const known = hasStudied(state, opponent.id);
  const plan = upsetPlanFor(played, opponent.id)!;
  switch (path) {
    case 'CHAOS': return { path, hit: chaosHit(played, opponent, plan, known), style: known ? rivalStyle(opponent).style : null };
    case 'STAR': {
      const star = starOf(opponent);
      return { path, star, marker: markerOf(state), nade: STAR_NADE[star.role], stands: starStands(opponent) };
    }
    case 'HOME': return { path, maps: homeMaps(state, opponent), steps: homeRoute(state, opponent).veto.steps.slice(state.veto.steps.length) };
    case 'VICE': return { path, answer: viceAnswer(state, opponent, state.selectedMapId) };
    case 'HIDDEN': return {
      path, moment: plan.moment ?? 'PISTOL',
      points: Object.fromEntries(MOMENTS.map((moment) => [moment, (fixtureChance({ ...played, upsetPlan: { ...plan, moment } }, opponent) - without) * 100])) as Record<HiddenMoment, number>,
    };
  }
}

function offerOf(state: FmCareerState, opponent: RealClub, path: UpsetPath, now: number): UpsetOffer {
  const current = upsetPlanFor(state, opponent.id);
  const chosen = current?.path === path;
  const days: UpsetDay[] = chosen
    ? chosenDays(state, opponent, current)
    : planDays(state, opponent, path).map(({ day, kind, booked }) => ({ day, kind, state: booked ? 'BOOKED' as const : 'NEW' as const }));
  const played = weekPlayed(takeUpsetPath(state, opponent, path));
  const chance = fixtureChance(played, opponent);
  const without = fixtureChance(withoutUpset(played), opponent);
  return {
    path, chance, training: (without - now) * 100, plan: (chance - without) * 100, days, need: programOf(state, opponent, path).length, chosen,
    detail: detailOf(state, opponent, path, played, without),
  };
}

const views = new WeakMap<FmCareerState, UpsetView | null>();
/** null sem jogo pela frente ou com o time favorito. Com um plano escolhido, a lista fica mesmo que ele vire a chance. */
export function upsetView(state: FmCareerState): UpsetView | null {
  const seen = views.get(state);
  if (seen !== undefined) return seen;
  const view = readView(state);
  views.set(state, view);
  return view;
}
function readView(state: FmCareerState): UpsetView | null {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent || state.liveMatch || state.lastMatchAbsWeek === absWeek(state)) return null;
  const now = fixtureChance(withoutUpset(state), opponent);
  if (now >= UNDERDOG && !upsetPlanFor(state, opponent.id)) return null;
  // Sem estudo nem sessão para fazê-lo, não há costume para punir.
  const paths = UPSET_PATHS.filter((path) => path !== 'VICE' || hasStudied(state, opponent.id) || demoSessionsLeft(state) > 0);
  const offers = paths.map((path) => offerOf(state, opponent, path, now)).sort((a, b) => b.chance - a.chance);
  return { opponent, now, base: fixtureChance(weekPlayed(withoutUpset(state)), opponent), offers, chosen: offers.find((o) => o.chosen) ?? null };
}
