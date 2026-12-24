// Por que a chance é essa: cada parcela da conta, no mesmo lugar em que a conta é feita. O assistente joga com ela e as
// telas abrem a mesma lista.
import { MAP_IDS } from '../../data/maps.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId } from '../../types.ts';
import { averagePp } from '../prep.ts';
import { currentFixtureNode } from './competition.ts';
import { conditionStrengthGap, hasStudied } from './depth/index.ts';
import { winsNeeded } from './formats.ts';
import { livingMoraleShift, livingSkillBonus, metaStrengthGap } from './living.ts';
import { PP_STRENGTH, prepStrength, STYLE_HOLD, styleCards } from './prepCards.ts';
import { getUserClub, lineupStrength, mean, teamRatingParts, winProbability } from './shared.ts';
import type { FmBestOf, FmCareerState } from './types.ts';

/**
 * SQUAD: os cinco de cada lado e o patch. MAP: domínio do mapa. MOOD: moral, entrosamento e pressão de fora.
 * BODY: cansaço, condição, idioma e palco. STAFF: comissão. PREP: as fichas da semana. STYLE: o ritmo contra o jeito deles.
 */
export type ChancePart = 'SQUAD' | 'MAP' | 'MOOD' | 'BODY' | 'STAFF' | 'PREP' | 'STYLE';
const CHANCE_PARTS: readonly ChancePart[] = ['SQUAD', 'MAP', 'MOOD', 'BODY', 'STAFF', 'PREP', 'STYLE'];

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
  const user = getUserClub(state);
  const team = teamRatingParts(state);
  return {
    SQUAD: team.squad + team.roles - lineupStrength(opponent) + metaStrengthGap(state, opponent),
    MAP: (user.mapWinrates[map] - opponent.mapWinrates[map]) / 10,
    MOOD: team.chemistry + team.morale + livingMoraleShift(state) * 0.04,
    BODY: team.fatigue + conditionStrengthGap(state, opponent),
    STAFF: livingSkillBonus(state),
    PREP: prepStrength(state, opponent, map, false, known),
    STYLE: known ? styleCards(state, opponent, map).reduce((sum, c) => sum + averagePp(c), 0) * STYLE_HOLD * PP_STRENGTH : 0,
  };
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
 * Chance de levar a série a partir do placar dela. Contra o próximo adversário valem o mapa da semana e os do veto;
 * contra os outros ninguém sabe o mapa, e vale a média dos sete.
 */
export function seriesChance(state: FmCareerState, opponent: RealClub, from: { bestOf: FmBestOf; user: number; opponent: number }, full = false): number {
  const next = opponent.id === state.nextOpponentId;
  const chance = (mapId: MapId) => matchChance(state, opponent, mapId, full).chance;
  if (next && from.bestOf === 1) return chance(mapOfWeek(state));
  const average = mean(MAP_IDS.map(chance));
  const need = winsNeeded(from.bestOf);
  const win = (user: number, rival: number): number => {
    if (user === need) return 1;
    if (rival === need) return 0;
    const map = next && state.veto.completed ? state.veto.pickedMaps[user + rival] : undefined;
    const p = map ? chance(map) : average;
    return p * win(user + 1, rival) + (1 - p) * win(user, rival + 1);
  };
  return win(from.user, from.opponent);
}

/** Chance contra qualquer clube, do zero e no formato do próximo jogo. */
export const rivalChance = (state: FmCareerState, rival: RealClub): number =>
  seriesChance(state, rival, { bestOf: currentFixtureNode(state)?.bestOf ?? 1, user: 0, opponent: 0 });
