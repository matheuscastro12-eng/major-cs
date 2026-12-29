// Quem sobe de nível. A chance de ganhar um ponto de overall no fim da semana sai dos treinos feitos nela, e o que mais
// puxou fica guardado para a tela citar.
import type { Rng } from '../../../engine/rng.ts';
import type { RealPlayer } from '../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import type { PlayerRole } from '../../types.ts';
import { ATTR } from '../career.ts';
import { FOCUS_SHARE, SAME_AGAIN } from './depth/staff.ts';
import type { TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import { getDiary } from './diary.ts';
import { absWeek, ageGrowthFactor, changeOverall, getUserClub } from './shared.ts';
import { growthPull } from './story/effects.ts';
import { playedSunday } from './sundayCup.ts';
import { trainingEdge } from './base/rules.ts';
import type { FmCareerState, FmGrowth, FmLevelChange } from './types.ts';

/** Chance semanal de qualquer profissional, só por jogar. É a dos rivais. */
export const PLAYING = 0.05;
/** A temporada de treino na Europa puxa o elenco inteiro. */
const ABROAD = 0.15;
/** Quem não é titular aprende menos. */
const BENCH = 0.7;

/** Quanto um dia do treino soma à chance da semana: para quem tem a função dele e para o resto. Sem função, puxa o time todo igual. */
interface Lesson { roles: readonly PlayerRole[]; own: number; rest: number; attributes?: readonly number[] }
const roleLesson = (roles: PlayerRole[], ...attributes: number[]): Lesson => ({ roles, own: 0.03, rest: 0.003, attributes });
const LESSONS: Partial<Record<TrainingBlockKind, Lesson>> = {
  AIM_DM: roleLesson(['AWP', 'ENTRY'], ATTR.AIM, ATTR.REFLEXO, ATTR.CONSISTENCIA),
  UTILITARIO: roleLesson(['IGL', 'ANCHOR'], ATTR.UTILITARIO, ATTR.COMUNICACAO, ATTR.POSICIONAMENTO),
  RETAKE: roleLesson(['ANCHOR', 'LURKER'], ATTR.POSICIONAMENTO, ATTR.CLUTCH, ATTR.COMUNICACAO),
  DEMO_REVIEW: roleLesson(['IGL', 'LURKER'], ATTR.LIDERANCA, ATTR.MENTAL, ATTR.COMUNICACAO),
  SCRIM: { roles: [], own: 0, rest: 0.01 },
  BOOTCAMP: { roles: [], own: 0, rest: 0.02 },
};
/** Este treino é dos que ensinam a função? */
export const teaches = (kind: TrainingBlockKind, role: PlayerRole): boolean => !!LESSONS[kind]?.roles.includes(role);
/** Contra outro time a scrim ensina mais que a interna. */
const REAL_SCRIM = 1.5;

export interface GrowthOdds {
  /** Chance de subir um ponto quando a semana fechar, 0..1. */
  chance: number;
  /** A mesma chance numa semana sem treino. */
  idle: number;
  /** Já está no teto: treino nenhum sobe. */
  capped: boolean;
  /** O treino que mais puxa, e se foi a sessão individual dele. */
  by?: TrainingBlockKind;
  solo?: true;
}

/** Os treinos já feitos nesta semana, ou nada num save que treinou antes de o diário existir. */
const doneBlocks = (state: FmCareerState): readonly TrainingBlock[] | null => {
  const { weekTraining } = getDiary(state);
  return weekTraining?.weekAbs === absWeek(state) ? weekTraining.applied : null;
};

/** A chance de um jogador do clube com estes treinos na semana. A tela mostra a mesma que decide. */
export function growthOdds(state: FmCareerState, player: RealPlayer, blocks: readonly TrainingBlock[], extra = 0): GrowthOdds {
  if (player.overall >= player.potential) return { chance: 0, idle: 0, capped: true };
  const pace = ageGrowthFactor(player.age) * (player.isStarter || playedSunday(state, player.id) ? 1 : BENCH) * growthPull(state, player.id);
  const base = PLAYING + (state.europeBootcamp.activeWeeks > 0 ? ABROAD : 0) + trainingEdge(state) + extra;
  const days = new Map<TrainingBlockKind, number>();
  const learned = new Map<string, { by: TrainingBlockKind; solo: boolean; sum: number }>();
  let sum = 0;
  for (const { kind, playerId, opponentId } of blocks) {
    const lesson = LESSONS[kind];
    const nth = (days.get(kind) ?? 0) + 1;
    days.set(kind, nth);
    if (!lesson) continue;
    const solo = playerId === player.id;
    const worth = (solo || lesson.roles.includes(player.role) ? lesson.own : lesson.rest)
      * (solo ? FOCUS_SHARE.focus : playerId ? FOCUS_SHARE.others : 1)
      * (nth >= SAME_AGAIN.from ? SAME_AGAIN.learn : 1) * (kind === 'SCRIM' && opponentId ? REAL_SCRIM : 1);
    const key = `${kind}${solo ? '*' : ''}`;
    learned.set(key, { by: kind, solo, sum: (learned.get(key)?.sum ?? 0) + worth });
    sum += worth;
  }
  const [top] = [...learned.values()].sort((a, b) => b.sum - a.sum);
  return { chance: (base + sum) * pace, idle: base * pace, capped: false, ...(top && { by: top.by }), ...(top?.solo && { solo: true }) };
}

/** O fim da semana de um jogador do clube: subiu ou não, em quê e por qual treino. */
export function growPlayer(state: FmCareerState, player: RealPlayer, rng: Rng): { player: RealPlayer; growth?: FmGrowth } {
  const blocks = doneBlocks(state);
  const { weeklyPlan } = state;
  // Save antigo que treinou sem deixar registro dos dias: vale a semana comum.
  const extra = !blocks && weeklyPlan.lastTrainedAbsWeek === absWeek(state) && weeklyPlan.focus !== 'DESCANSO' ? PLAYING : 0;
  const { chance, capped, by, solo } = growthOdds(state, player, blocks ?? [], extra);
  if (capped || rng() >= chance) return { player };
  const next = changeOverall(player, 1, rng, by && LESSONS[by]!.attributes);
  return { player: next, growth: { weekAbs: absWeek(state), playerId: player.id, overall: next.overall, ...(by && { by }), ...(solo && { solo }) } };
}

/** Quantas subidas o save guarda: cabe o ano inteiro de um elenco cheio e bem treinado. */
export const KEPT = 40;
export const fileGrowth = (state: FmCareerState, list: FmGrowth[]): FmCareerState => (list.length ? { ...state, grown: [...list, ...(state.grown ?? [])].slice(0, KEPT) } : state);

/** Na virada do ano, quem já tem esta idade pode perder um ponto. */
export const DECLINE = { age: 31, chance: 0.45 } as const;

/** Quem do elenco subiu no ano que fecha, com o overall de antes e o de agora. */
export function risenThisYear(state: FmCareerState): FmLevelChange[] {
  const rises = (state.grown ?? []).filter((g) => Math.ceil(g.weekAbs / SEASON_WEEKS) === state.season);
  return getUserClub(state).players.flatMap(({ id, nick, overall }) => {
    const points = rises.filter((g) => g.playerId === id).length;
    return points ? [{ playerId: id, nick, from: overall - points, to: overall }] : [];
  });
}
/** Quem perdeu overall de um elenco para o outro. */
export const fallen = (before: readonly RealPlayer[], after: readonly RealPlayer[]): FmLevelChange[] => before.flatMap(({ id, nick, overall }) => {
  const to = after.find((p) => p.id === id)?.overall ?? overall;
  return to < overall ? [{ playerId: id, nick, from: overall, to }] : [];
});
