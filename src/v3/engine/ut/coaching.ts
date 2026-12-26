// O técnico e a leitura do rival nas partidas contra a casa. A chance que a tela mostra antes do clique sai das mesmas
// escalações e fichas que entram em campo.
import type { CoachPlan, PrepCard, Side, TeamStyle, TeamworkBonus } from '../../types.ts';
import { mean, winProbability } from '../career/shared.ts';
import { counterOf, matchupPp, TEAM_STYLES } from '../coach.ts';
import type { LineupUnit } from '../liveMatch.ts';
import { averageCard, STRENGTH_PER_PP, STYLE_KEPT } from '../rivalCards.ts';
import { readTeam } from '../teamStyle.ts';
import type { StyleRead } from '../teamStyle.ts';
import { computeCsChemistry, findCoach, lineupTeamwork, UT_COACHES, UT_SPECIAL_COACHES } from './chemistry.ts';
import type { UtCoach } from './chemistry.ts';
import { utLineup } from './pvp.ts';
import type { LineupContext } from './pvp.ts';
import type { UtCard, UtState } from './types.ts';

// ─── Leitura do rival ────────────────────────────────────────────────────────

/** Como o quinteto joga. A carta é a pessoa: vale a mesma leitura da Carreira e do Solo. */
export const readSquad = (squad: UtCard[]): StyleRead => readTeam(squad.map(({ playerId: id, nick, role, attributes }) => ({ id, nick, role, attributes })));

// ─── Técnico ─────────────────────────────────────────────────────────────────

/** O que um técnico livre rende contra quem não ganha nem perde do estilo dele, em pontos por round na média do mapa. */
export const COACH_PP = 1.5;
/**
 * O que cada estilo rende sozinho na engine, contra jogar o padrão: correr e esperar custam ritmo. O treino paga essa
 * conta e ainda entrega COACH_PP, senão estudar seria a resposta para tudo. Medido em 3.200 mapas, ±1 ponto por técnico.
 */
const STYLE_YIELD: Record<TeamStyle, number> = { PADRAO: 0, AGRESSIVO: -2.8, LENTO: -3.3, ANTI_STRAT: 0 };
/**
 * O banco da casa, em força. Paga o treino do nosso técnico e a vantagem de quem lê o rival antes de jogar: a média de
 * vitórias, que é o que vira moeda, fica onde estava.
 */
export const HOUSE_BENCH = 1.7;
/** O auxiliar responde pelas decisões que o jogador deixa passar, e a casa não tem quem responda. Em pontos por round. */
const ASSISTANT_PP = 2.6;

/** Os técnicos que o clube pode chamar: os livres e os que já saíram em DME. */
export const coachesOf = (state: Pick<UtState, 'unlockedCoaches'>): UtCoach[] =>
  [...UT_COACHES, ...UT_SPECIAL_COACHES.filter((c) => state.unlockedCoaches?.includes(c.id))];

const planOf = (style: TeamStyle): CoachPlan => ({ style, economy: 'EQUILIBRADA' });

/** O plano dos dois lados no primeiro round. Sem técnico, o time joga o padrão. */
export function coachPlans(coachId: string | null | undefined): Partial<Record<Side, CoachPlan>> {
  const coach = findCoach(coachId);
  return coach ? { TR: planOf(coach.style), CT: planOf(coach.style) } : {};
}

const trainingPp = (coach: UtCoach): number => COACH_PP + (coach.extraPp ?? 0);

/** A ficha do técnico em campo. Vem de estudo: com ela o IGL já entra sabendo como o rival joga. */
export function coachCards(coachId: string | null | undefined): PrepCard[] {
  const coach = findCoach(coachId);
  return coach ? [averageCard('coach', 'STUDY', coach.work.when, trainingPp(coach) - STYLE_YIELD[coach.style], coach.work.label, { trained: true })] : [];
}

// ─── Chance ──────────────────────────────────────────────────────────────────

/** O que os três bônus de duelo valem na média do mapa, em pontos por round para cada ponto do bônus. */
const TEAMWORK_PP: Required<TeamworkBonus> = { tradeKillBonus: 0.3, flashAssistBonus: 0.2, clutchBonus: 0.05 };
const teamworkPp = (bonus: TeamworkBonus) =>
  (Object.keys(TEAMWORK_PP) as (keyof TeamworkBonus)[]).reduce((sum, key) => sum + (bonus[key] ?? 0) * TEAMWORK_PP[key], 0);

/** Força média como entra em campo: a engine não passa de 100. */
const strengthOf = (units: LineupUnit[]) => mean(units.map((u) => Math.min(100, u.skill)));

/**
 * Quanto um quinteto vale em campo, na régua do overall: as cartas, os selos, a química, as Em Chamas da semana informada e o
 * que os bônus de duelo rendem. São as parcelas de `fieldChance`: a diferença entre dois quintetos vira pontos em `evenPoints`.
 */
export const squadPower = (squad: UtCard[], context: LineupContext = {}): number =>
  strengthOf(utLineup(squad, 'u', context)) + teamworkPp(lineupTeamwork(squad, context)) * STRENGTH_PER_PP;

/** Os dois lados de uma partida contra a casa, prontos para a engine. */
export interface UtField {
  user: LineupUnit[];
  rival: LineupUnit[];
  teamwork: TeamworkBonus;
  rivalTeamwork: TeamworkBonus;
}

/** O que o técnico põe na média do mapa, em pontos por round: o treino e o estilo dele contra o do rival. */
const benchPp = (coach: UtCoach | undefined, matchup: number) => (coach ? trainingPp(coach) + matchup * STYLE_KEPT : 0);

/** Chance de ganhar o mapa, 0..1. */
export function fieldChance({ user, rival, teamwork, rivalTeamwork }: UtField, coachId: string | null | undefined, style: TeamStyle): number {
  const coach = findCoach(coachId);
  const pp = teamworkPp(teamwork) - teamworkPp(rivalTeamwork) + ASSISTANT_PP + benchPp(coach, coach ? matchupPp(coach.style, style) : 0);
  return winProbability(strengthOf(user) - strengthOf(rival) + pp * STRENGTH_PER_PP);
}

/** Pontos de chance que esta vantagem de força põe num jogo parelho. */
export const evenPoints = (strength: number): number => (winProbability(strength) - 0.5) * 100;

/** O que o técnico põe na chance de um jogo parelho, em pontos, contra jogar sem nenhum. */
export interface CoachValue {
  /** Contra quem não ganha nem perde do estilo dele. */
  even: number;
  /** Contra o estilo que ele vence, e contra o que vence o dele. */
  beats: { style: TeamStyle; points: number };
  loses: { style: TeamStyle; points: number };
  /** Para quem ele traduz as calls, pronto para exibir. */
  translates: string | null;
}

export function coachValue(coach: UtCoach, squad: UtCard[], context: LineupContext): CoachValue {
  const mine = { ...context, coachId: coach.id };
  const calls = squadPower(squad, mine) - squadPower(squad, { ...context, coachId: null });
  const against = (style: TeamStyle) => ({ style, points: evenPoints(calls + benchPp(coach, matchupPp(coach.style, style)) * STRENGTH_PER_PP) });
  return {
    even: against('PADRAO').points, beats: against(TEAM_STYLES.find((s) => counterOf(s) === coach.style)!), loses: against(counterOf(coach.style)),
    translates: computeCsChemistry(squad, mine).bonuses.find((b) => b.code === 'COACH_BILINGUE')?.message ?? null,
  };
}
