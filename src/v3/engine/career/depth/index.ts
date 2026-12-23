// Encaixe dos seis sistemas na partida e na semana. O resto da carreira só fala com este arquivo.
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek } from '../../../data/tournaments.ts';
import type { Tournament } from '../../../data/tournaments.ts';
import type { LiveMatchState, MapId } from '../../../types.ts';
import { ageGrowthFactor, getUserClub, mean, rngFor, startersOf, updateUserPlayers } from '../shared.ts';
import type { FmCareerState, FmMatchRecord } from '../types.ts';
import { advanceDeals, payMajorBonuses, payPrizeShares, settleBenchCuts } from './deals.ts';
import { advanceLockerRoom, evaluatePromisesWeekly, getLanguageAdaptation, getTeamworkBonus, growPairs, languagePenalty } from './lockerRoom.ts';
import { averagePlaybookPct, closeAntiStrat, getPlaybookMods, growFamiliarity } from './playbook.ts';
import { coolRivalries, recordRivalryMatch, sendPreMatchPress } from './press.ts';
import { advanceScouts, getPersonalityTraits } from './scouting.ts';
import { advanceCondition, applyTravel, conditionSkillDelta, refreshStaffMarket } from './staff.ts';

export * from './deals.ts';
export * from './lockerRoom.ts';
export * from './playbook.ts';
export * from './press.ts';
export * from './scouting.ts';
export * from './staff.ts';
export { getDepth, hydrateDepth } from './state.ts';

// ─── Na partida ──────────────────────────────────────────────────────────────

/** Pontos de força que a personalidade dá ou tira no palco. */
const lanDelta = (player: RealPlayer, lan: boolean) => (lan ? ((getPersonalityTraits(player.id).lanClutch - 50) / 50) * 1.5 : 0);
/** Quanto um golpe ruim pesa no humor: 1,35 para quem tilta fácil, 0,65 para o frio. */
export const tiltFactorOf = (playerId: string) => 1.35 - getPersonalityTraits(playerId).tiltResilience * 0.007;

/** Pontos de força de um titular do usuário hoje: condição, idioma e palco. */
export const userSkillDelta = (state: FmCareerState, player: RealPlayer, lan: boolean): number =>
  conditionSkillDelta(state, player) - languagePenalty(getLanguageAdaptation(state, player)) + lanDelta(player, lan);
export const rivalSkillDelta = lanDelta;

/** O que vai para createLiveMatchFromLineups além da escalação. */
export const getMatchBonuses = (state: FmCareerState, opponent: RealClub, mapId: MapId): Required<Pick<LiveMatchState, 'teamwork' | 'playbook'>> =>
  ({ teamwork: getTeamworkBonus(state), playbook: getPlaybookMods(state, opponent, mapId) });

/** Um ponto percentual por round vale um quarto de ponto de força, como no anti-strat. */
const PCT_TO_STRENGTH = 0.25;
/** Parte dos duelos que são troca ou entrada no bomb. */
const TEAMWORK_SHARE = 0.3;

/** O mesmo que a partida ao vivo aplica, em pontos de força, para quem simula. */
export function depthStrengthGap(state: FmCareerState, opponent: RealClub, mapId: MapId): number {
  const lan = getActiveTournamentForWeek(state)?.lan ?? false;
  const { teamwork, playbook } = getMatchBonuses(state, opponent, mapId);
  return mean(startersOf(getUserClub(state)).map((p) => userSkillDelta(state, p, lan))) - mean(startersOf(opponent).map((p) => rivalSkillDelta(p, lan)))
    + ((teamwork.tradeKillBonus + teamwork.flashAssistBonus) * TEAMWORK_SHARE + averagePlaybookPct(playbook)) * PCT_TO_STRENGTH;
}

/** Depois do placar: premiação dividida, rivalidade, duplas, familiaridade e plano gasto. */
export function recordDepthMatch(state: FmCareerState, record: FmMatchRecord, tournament: Tournament): FmCareerState {
  let next = recordRivalryMatch(payPrizeShares(state, record), record, tournament);
  next = growPairs(next, startersOf(getUserClub(next)).map((p) => p.id), record.result === 'V' ? 1.2 : 0.6);
  for (const mapId of record.maps?.map((m) => m.mapId) ?? [record.mapId]) next = growFamiliarity(next, mapId, 1);
  return closeAntiStrat(next, 'CONSUMIDO', record.opponentId);
}

// ─── Na semana ───────────────────────────────────────────────────────────────

/** Quem chegou ao potencial publicado, mas tem teto maior, às vezes descobre mais um degrau. */
function breakThrough(state: FmCareerState): FmCareerState {
  const rng = rngFor(state, 'teto');
  return updateUserPlayers(state, (p) => (p.overall >= p.potential && getPersonalityTraits(p.id).hiddenPotential > p.potential
    && rng() < 0.05 * ageGrowthFactor(p.age) ? { ...p, potential: p.potential + 1 } : p));
}

/** Fim da semana, ainda no calendário dela. */
export const closeDepthWeek = (state: FmCareerState): FmCareerState =>
  coolRivalries(advanceDeals(advanceScouts(breakThrough(advanceCondition(advanceLockerRoom(evaluatePromisesWeekly(state)))))));

/** Começo da semana nova, com adversário definido. */
export function openDepthWeek(state: FmCareerState, isNewMonth: boolean): FmCareerState {
  let next = payMajorBonuses(applyTravel(refreshStaffMarket(closeAntiStrat(state, 'EXPIRADO'))));
  if (isNewMonth) next = settleBenchCuts(next);
  return sendPreMatchPress(next, getActiveTournamentForWeek(next), next.clubs.find((c) => c.id === next.nextOpponentId) ?? null);
}
