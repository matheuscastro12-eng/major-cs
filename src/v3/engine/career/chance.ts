// Por que a chance é essa: cada parcela da conta, no mesmo lugar em que a conta é feita. O assistente joga com ela e as
// telas abrem a mesma lista.
import { MAP_IDS } from '../../data/maps.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId, MatchOdds } from '../../types.ts';
import { averagePp } from '../prep.ts';
import { currentFixtureNode } from './competition.ts';
import { conditionStrengthGap, hasStudied } from './depth/index.ts';
import { winsNeeded } from './formats.ts';
import { livingMoraleShift, livingSkillBonus } from './living.ts';
import { PP_STRENGTH, prepStrength, STYLE_HOLD, styleCards } from './prepCards.ts';
import { huntOf, rivalMood } from './rivalForm.ts';
import { mean, raceChance, teamRatingParts, winProbability } from './shared.ts';
import type { FmBestOf, FmCareerState } from './types.ts';
import { drawnStrength, expectedVeto, paperParts, planStrength, UNDERDOG } from './upset.ts';

/**
 * SQUAD: os cinco de cada lado e o patch. MAP: domínio do mapa. MOOD: moral, entrosamento e pressão de fora, menos o que eles têm.
 * BODY: cansaço, condição, idioma e palco. STAFF: comissão. PREP: as fichas da semana. STYLE: o ritmo contra o jeito deles.
 * PLAN: o plano para ganhar do favorito. HUNT: o quanto o circuito estuda um time que só ganha.
 */
export type ChancePart = 'SQUAD' | 'MAP' | 'MOOD' | 'BODY' | 'STAFF' | 'PREP' | 'STYLE' | 'PLAN' | 'HUNT';
const CHANCE_PARTS: readonly ChancePart[] = ['SQUAD', 'MAP', 'MOOD', 'BODY', 'STAFF', 'PREP', 'STYLE', 'PLAN', 'HUNT'];

export interface MatchChance {
  /** 0..1. */
  chance: number;
  /** Pontos de chance de cada parcela, a partir de 50. A soma dá a chance. */
  parts: Record<ChancePart, number>;
  /** O ritmo entrou na conta? Sem estudo fica fora: a chance entregaria o segredo. */
  styleKnown: boolean;
}

/** As parcelas em pontos de força, a favor do usuário. `known`: o ritmo, o que eles treinaram e o que isso pede entram na conta. */
export function strengthParts(state: FmCareerState, opponent: RealClub, map: MapId, known: boolean): Record<ChancePart, number> {
  const team = teamRatingParts(state);
  const parts = {
    ...paperParts(state, opponent, map),
    MOOD: team.chemistry + team.morale + livingMoraleShift(state) * 0.04 - rivalMood(state, opponent),
    BODY: team.fatigue + conditionStrengthGap(state, opponent),
    STAFF: livingSkillBonus(state),
    PREP: prepStrength(state, opponent, map, false, known),
    STYLE: known ? styleCards(state, opponent, map).reduce((sum, c) => sum + averagePp(c), 0) * STYLE_HOLD * PP_STRENGTH : 0,
    PLAN: 0,
    HUNT: -huntOf(state, map).strength,
  };
  return { ...parts, PLAN: planStrength(state, opponent, map, known, sumParts(parts)) };
}
export const sumParts = (parts: Record<ChancePart, number>): number => CHANCE_PARTS.reduce((sum, part) => sum + parts[part], 0);

/** Chance de vencer este mapa com o assistente no comando. `full` conta o que só o estudo mostra, mesmo sem estudo. */
export function matchChance(state: FmCareerState, opponent: RealClub, map: MapId, full = false): MatchChance {
  const styleKnown = full || hasStudied(state, opponent.id);
  const gap = strengthParts(state, opponent, map, styleKnown);
  const total = sumParts(gap);
  const chance = winProbability(total);
  // Quanto cada ponto de força pesou nesta chance. Perto de zero a razão tende ao declive da curva em 50%.
  const each = Math.abs(total) < 1e-6 ? 100 / 24 : ((chance - 0.5) * 100) / total;
  return { chance, styleKnown, parts: Object.fromEntries(CHANCE_PARTS.map((part) => [part, gap[part] * each])) as Record<ChancePart, number> };
}

/** A chance deste mapa depois que a aposta do jogo sem controle já saiu. */
export function drawnChance(state: FmCareerState, opponent: RealClub, map: MapId, hit: boolean): number {
  const parts = strengthParts(state, opponent, map, true);
  return winProbability(sumParts(parts) - parts.PLAN + drawnStrength(state, opponent, map, hit));
}

/** Uma chance em %, com o plano e sem ele. O favorito é quem era antes do plano: ele muda o resultado, e não quem entra na frente. */
export function oddsOf(state: FmCareerState, chance: (state: FmCareerState) => number): MatchOdds {
  const now = Math.round(chance(state) * 100);
  return { chance: now, without: state.upsetPlan ? Math.round(chance({ ...state, upsetPlan: null }) * 100) : now };
}
export const isUnderdog = ({ without }: MatchOdds): boolean => without < UNDERDOG * 100;

/** As parcelas em pontos inteiros, da maior à menor, sem as que não pesam. A soma fecha com a chance que a tela escreve. */
export function chancePoints({ chance, parts }: MatchChance): [part: ChancePart, points: number][] {
  const rows = CHANCE_PARTS.map((part) => ({ part, exact: parts[part], points: Math.floor(parts[part]) }));
  const left = Math.round(chance * 100) - 50 - rows.reduce((sum, r) => sum + r.points, 0);
  [...rows].sort((a, b) => (b.exact - b.points) - (a.exact - a.points)).slice(0, Math.max(0, left)).forEach((r) => { r.points += 1; });
  return rows.filter((r) => r.points !== 0).sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).map((r) => [r.part, r.points]);
}

/** Mapa do confronto da semana: o do veto fechado ou o escolhido. */
export const mapOfWeek = (state: FmCareerState): MapId => (state.veto.completed ? state.veto.pickedMaps[0] : state.selectedMapId);

/**
 * Chance de levar a série a partir do placar dela. Contra o próximo adversário valem os mapas do veto e, com ele aberto,
 * os que saem se o assistente terminar. Contra os outros ninguém sabe o mapa, e vale a média dos sete.
 */
export function seriesChance(state: FmCareerState, opponent: RealClub, from: { bestOf: FmBestOf; user: number; opponent: number }, full = false): number {
  const next = opponent.id === state.nextOpponentId;
  const chance = (mapId: MapId) => matchChance(state, opponent, mapId, full).chance;
  if (next && from.bestOf === 1) return chance(mapOfWeek(state));
  const maps = Array<number>(from.bestOf);
  if (next) {
    const { pickedMaps } = expectedVeto(state, opponent);
    for (let i = 0; i < maps.length; i++) maps[i] = chance(pickedMaps[i] ?? state.selectedMapId);
  } else maps.fill(mean(MAP_IDS.map(chance)));
  return raceChance(maps, winsNeeded(from.bestOf), from.user, from.opponent);
}

/** Chance contra qualquer clube, do zero e no formato do próximo jogo. */
export const rivalChance = (state: FmCareerState, rival: RealClub): number =>
  seriesChance(state, rival, { bestOf: currentFixtureNode(state)?.bestOf ?? 1, user: 0, opponent: 0 });
