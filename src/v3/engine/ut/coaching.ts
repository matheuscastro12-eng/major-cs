// O técnico e a leitura do rival nas partidas contra a casa. A chance que a tela mostra antes do clique sai das mesmas
// escalações e fichas que entram em campo.
import type { CoachPlan, PlayerRole, PrepCard, Side, TeamStyle, TeamworkBonus } from '../../types.ts';
import { winProbability } from '../career/shared.ts';
import { counterOf, matchupPp, TEAM_STYLES } from '../coach.ts';
import type { LineupUnit } from '../liveMatch.ts';
import { averageCard, STRENGTH_PER_PP, STYLE_KEPT } from '../rivalCards.ts';
import { UT_CARD_CATALOG } from './cards.ts';
import { computeCsChemistry, findCoach, lineupTeamwork, UT_COACHES, UT_SPECIAL_COACHES } from './chemistry.ts';
import type { ChemistryContext, UtCoach } from './chemistry.ts';
import type { UtCard, UtState } from './types.ts';

// ─── Leitura do rival ────────────────────────────────────────────────────────

/** Quem puxa cada jeito de jogar, e os atributos em que ele aparece. O padrão é o time que ninguém puxa. */
const PULL: { style: TeamStyle; role: PlayerRole; attributes: readonly number[] }[] = [
  { style: 'AGRESSIVO', role: 'ENTRY', attributes: [0, 1] },
  { style: 'LENTO', role: 'LURKER', attributes: [4, 8] },
  { style: 'ANTI_STRAT', role: 'IGL', attributes: [5, 6] },
];
/** Desvios acima do normal para a carta mandar no estilo do time. Assim os quatro estilos aparecem em todo nível. */
const OWN_STYLE = 0.4;

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const partOf = (card: Pick<UtCard, 'attributes'>, attributes: readonly number[]) => mean(attributes.map((i) => card.attributes[i]));

/** O que uma carta daquela função costuma ter naqueles atributos, pelo overall dela. */
const USUAL = PULL.map(({ role, attributes }) => {
  const cards = UT_CARD_CATALOG.filter((c) => c.role === role);
  const [level, part] = [mean(cards.map((c) => c.overall)), mean(cards.map((c) => partOf(c, attributes)))];
  const slope = mean(cards.map((c) => (c.overall - level) * (partOf(c, attributes) - part))) / mean(cards.map((c) => (c.overall - level) ** 2));
  const at = (overall: number) => part + slope * (overall - level);
  return { at, spread: Math.sqrt(mean(cards.map((c) => (partOf(c, attributes) - at(c.overall)) ** 2))) };
});

export interface SquadRead {
  style: TeamStyle;
  /** A carta que dá a cara do time. null no padrão. */
  lead: UtCard | null;
}

/** Como o quinteto joga: ENTRY de mira acima do próprio overall corre; LURKER frio espera; IGL que comanda estuda. */
export function readSquad(squad: UtCard[]): SquadRead {
  const [top] = PULL.flatMap(({ style, role, attributes }, i) =>
    squad.filter((c) => c.role === role).map((card) => ({ style, lead: card, edge: (partOf(card, attributes) - USUAL[i].at(card.overall)) / USUAL[i].spread })))
    .sort((a, b) => b.edge - a.edge);
  return top && top.edge >= OWN_STYLE ? { style: top.style, lead: top.lead } : { style: 'PADRAO', lead: null };
}

// ─── Técnico ─────────────────────────────────────────────────────────────────

/** O que um técnico rende contra quem não ganha nem perde do estilo dele, em pontos por round na média do mapa. */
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

/** A ficha do técnico em campo. Vem de estudo: com ela o IGL já entra sabendo como o rival joga. */
export function coachCards(coachId: string | null | undefined): PrepCard[] {
  const coach = findCoach(coachId);
  return coach ? [averageCard('coach', 'STUDY', coach.work.when, COACH_PP - STYLE_YIELD[coach.style], coach.work.label, { trained: true })] : [];
}

// ─── Chance ──────────────────────────────────────────────────────────────────

/** O que os três bônus de duelo valem na média do mapa, em pontos por round para cada ponto do bônus. */
const TEAMWORK_PP: Required<TeamworkBonus> = { tradeKillBonus: 0.3, flashAssistBonus: 0.2, clutchBonus: 0.05 };
const teamworkPp = (bonus: TeamworkBonus) =>
  (Object.keys(TEAMWORK_PP) as (keyof TeamworkBonus)[]).reduce((sum, key) => sum + (bonus[key] ?? 0) * TEAMWORK_PP[key], 0);

/** Força média como entra em campo: a engine não passa de 100. */
const strengthOf = (units: LineupUnit[]) => mean(units.map((u) => Math.min(100, u.skill)));

/** Os dois lados de uma partida contra a casa, prontos para a engine. */
export interface UtField {
  user: LineupUnit[];
  rival: LineupUnit[];
  teamwork: TeamworkBonus;
  rivalTeamwork: TeamworkBonus;
}

/** O que o técnico põe na média do mapa, em pontos por round: o treino e o estilo dele contra o do rival. */
const benchPp = (coach: UtCoach | undefined, matchup: number) => (coach ? COACH_PP + matchup * STYLE_KEPT : 0);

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

export function coachValue(coach: UtCoach, squad: UtCard[], context: ChemistryContext): CoachValue {
  const [mine, none] = [coach.id, null].map((coachId) => {
    const at = { ...context, coachId };
    return { ...computeCsChemistry(squad, at), pp: teamworkPp(lineupTeamwork(squad, at)) };
  });
  const against = (style: TeamStyle) =>
    ({ style, points: evenPoints(mine.boost - none.boost + (mine.pp - none.pp + benchPp(coach, matchupPp(coach.style, style))) * STRENGTH_PER_PP) });
  return {
    even: against('PADRAO').points, beats: against(TEAM_STYLES.find((s) => counterOf(s) === coach.style)!), loses: against(counterOf(coach.style)),
    translates: mine.bonuses.find((b) => b.code === 'COACH_BILINGUE')?.message ?? null,
  };
}
