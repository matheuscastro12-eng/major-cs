// Encaixe dos seis sistemas na partida e na semana. O resto da carreira só fala com este arquivo.
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek } from '../../../data/tournaments.ts';
import type { Tournament } from '../../../data/tournaments.ts';
import { ageGrowthFactor, getUserClub, mean, rngFor, startersOf, updateUserPlayers } from '../shared.ts';
import type { FmCareerState, FmMatchRecord } from '../types.ts';
import { rustCalls } from '../callDrill.ts';
import { openAcademyWeek } from '../academy/week.ts';
import { advanceDeals, payMajorBonuses, payPrizeShares, settleBenchCuts } from './deals.ts';
import { advanceLockerRoom, evaluatePromisesWeekly, getLanguageAdaptation, growPairs, languagePenalty } from './lockerRoom.ts';
import { advanceGrowPlans } from './growPlan.ts';
import { advanceRolePlans, roleDip } from './rolePlan.ts';
import { closeAntiStrat, rustPlays } from './playbook.ts';
import { coolRivalries, recordRivalryMatch, sendPreMatchPress } from './press.ts';
import { advanceScouts, getPersonalityTraits } from './scouting.ts';
import { chargeRiders, payGoalBonuses, pruneTies } from './signing.ts';
import { settleStay } from './squadCalls.ts';
import { advanceCondition, applyTravel, conditionSkillDelta, endRest, refreshStaffMarket } from './staff.ts';
import { markChemWeek } from '../chem/chem.ts';
import { openScrimWeek, returnDays } from '../scrim/room.ts';
import { closeStoryWeek, openStoryWeek } from '../story/story.ts';

export type { BlockGain } from './blockGains.ts';
export { FOCUS_WEEKS, focusCostK, focusDone, focusGain, giveScoutOrder, orderBlocker, watchPlan } from './academy.ts';
export type { OrderBlocker } from './academy.ts';
export * from './deals.ts';
export { contractEnd, deskOpenedToday, deskPending, hasNames, heldContract, isQueued, monthEnd, queueTalk, termEnd, unqueueTalk, whoWaits } from './desk.ts';
export * from './growPlan.ts';
export * from './rolePlan.ts';
export * from './lockerRoom.ts';
export * from './designPlays.ts';
export { droppedPlays, livePlay, ownPlays, playOf, poolOf } from './ownPlays.ts';
export * from './playbook.ts';
export * from './press.ts';
export * from './radar.ts';
export * from './scouting.ts';
export * from './selling.ts';
export { hasLeft, inheritedNote, inheritedNotes, shelfOf } from './shelf.ts';
export * from './signing.ts';
export { huntsOf, STAY, stayToll, stayUntil } from './squadCalls.ts';
export type { Hunt, StayToll } from './squadCalls.ts';
export * from './staff.ts';
export * from './lineDeal.ts';
export * from './teamBond.ts';
export * from './table.ts';
export * from './transfers.ts';
export * from './valuation.ts';
export * from './window.ts';
export { findPlayer, getDepth, hydrateDepth } from './state.ts';
export * from '../story/effects.ts';
export * from '../story/people.ts';
export { fromOutside, voiceOfArc } from '../story/scenes.ts';
export { activeArcs, answerStory, storyGone, storyOptions, voiceOf, WARNING, whoOf } from '../story/story.ts';
export type { StoryOption } from '../story/story.ts';

// ─── Na partida ──────────────────────────────────────────────────────────────

/** Pontos de força que a personalidade dá ou tira no palco. */
const lanDelta = (player: RealPlayer, lan: boolean) => (lan ? ((getPersonalityTraits(player.id).lanClutch - 50) / 50) * 1.5 : 0);
/** Quanto um golpe ruim pesa no humor: 1,35 para quem tilta fácil, 0,65 para o frio. */
export const tiltFactorOf = (playerId: string) => 1.35 - getPersonalityTraits(playerId).tiltResilience * 0.007;

/** Pontos de força de um titular do usuário hoje: condição, idioma, palco e a função que ele está aprendendo. */
export const userSkillDelta = (state: FmCareerState, player: RealPlayer, lan: boolean): number =>
  conditionSkillDelta(state, player) - languagePenalty(getLanguageAdaptation(state, player)) + lanDelta(player, lan) - roleDip(state, player.id);
export const rivalSkillDelta = lanDelta;

/** Condição, idioma e palco dos dois quintetos, em pontos de força. O preparo do time e o vestiário estão nas fichas. */
export function conditionStrengthGap(state: FmCareerState, opponent: RealClub): number {
  const lan = getActiveTournamentForWeek(state)?.lan ?? false;
  return mean(startersOf(getUserClub(state)).map((p) => userSkillDelta(state, p, lan))) - mean(startersOf(opponent).map((p) => rivalSkillDelta(p, lan)));
}

/** Depois do placar: premiação dividida, rivalidade, duplas e plano gasto. */
export function recordDepthMatch(state: FmCareerState, record: FmMatchRecord, tournament: Tournament): FmCareerState {
  const paid = recordRivalryMatch(payPrizeShares(state, record), record, tournament);
  const next = growPairs(paid, startersOf(getUserClub(paid)).map((p) => p.id), record.result === 'V' ? 0.6 : 0.3);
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
  returnDays(rustCalls(rustPlays(coolRivalries(pruneTies(advanceDeals(advanceScouts(breakThrough(advanceRolePlans(advanceGrowPlans(advanceCondition(advanceLockerRoom(closeStoryWeek(chargeRiders(endRest(settleStay(evaluatePromisesWeekly(state)))))))))))))))));

/** Começo da semana nova, com adversário definido. */
export function openDepthWeek(state: FmCareerState, isNewMonth: boolean): FmCareerState {
  let next = markChemWeek(state);
  next = payGoalBonuses(payMajorBonuses(applyTravel(refreshStaffMarket(closeAntiStrat(next, 'EXPIRADO')))));
  if (isNewMonth) next = settleBenchCuts(next);
  next = openScrimWeek(openAcademyWeek(openStoryWeek(next)));
  return sendPreMatchPress(next, getActiveTournamentForWeek(next), next.clubs.find((c) => c.id === next.nextOpponentId) ?? null);
}
