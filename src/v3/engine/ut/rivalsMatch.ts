// Division Rivals contra a casa, para quem está sem servidor ou sem adversário: conta na semana, mas não mexe em ELO.
import { makeRng, pick, shuffle } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { hashSeed } from '../career.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { buildUtMatch, playUtMatch, refuseMatch, settleUtMatch } from './matchFlow.ts';
import type { UtMatchResult, UtRival } from './matchFlow.ts';
import { getRivalsWeek, RIVALS_STREAK_MULTIPLIER, rivalsStreak } from './rivals.ts';
import type { UtState } from './types.ts';

/** Por vitória contra a casa. Os pontos, sem sequência. */
export const RIVALS_HOUSE_COINS = 1_800;
export const RIVALS_HOUSE_POINTS = 18;

export interface RivalsFixture {
  matchId: string;
  mapId: MapId;
  rival: UtRival;
}

const matchIdOf = (state: UtState, now: number) => {
  const w = getRivalsWeek(state, now);
  return `rv-${state.seed}-${w.week}-${w.wins + w.losses + 1}`;
};

/** Próximo adversário, do nível da divisão. */
export function rivalsFixture(state: UtState, now = Date.now()): RivalsFixture {
  const matchId = matchIdOf(state, now);
  const rng = makeRng(hashSeed(matchId));
  const [name, tag, color] = shuffle(rng, BOT_CLUBS)[0];
  const squad = buildBotSquad(71 + UT_DIVISIONS.indexOf(state.division) * 2.1, rng, 'rvx');
  return { matchId, mapId: pick(rng, MAP_IDS), rival: { id: 'rivals', name, tag, color, squad } };
}

/** Partida para assistir no 3D, no mapa do veto ou, sem ele, no do sorteio. Guarde em state.liveMatch e feche com finishUtMatch. */
export function createRivalsMatch(state: UtState, now = Date.now(), vetoed?: MapId): LiveMatchState | null {
  const { matchId, mapId, rival } = rivalsFixture(state, now);
  return buildUtMatch({
    id: matchId, mapId: vetoed ?? mapId, stageLabel: `DIVISION RIVALS • ${state.division.replace('DIV_', 'DIVISÃO ')}`, squad: getActiveSquad(state),
    context: chemistryContext(state), rival, elo: state.elo, now,
  });
}

export function finishRivalsMatch(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  if (!match.finished || match.id !== matchIdOf(state, now)) return refuseMatch(state, 'Esta partida não é da sua semana no Rivals.');
  const won = match.winner === 'USER';
  const streak = rivalsStreak(state);
  // Menos que no PvP ao vivo, que paga 3.500 moedas e 30 pontos. A sequência dobra só os pontos, nunca as moedas.
  const points = won ? RIVALS_HOUSE_POINTS * (streak.bonusActive ? RIVALS_STREAK_MULTIPLIER : 1) : -6;
  const settled = settleUtMatch(state, match, 'RIVALS', { coins: won ? RIVALS_HOUSE_COINS : 500, points }, now);
  return won && streak.bonusActive ? { ...settled, message: `${settled.message} Sequência de ${streak.current + 1}: pontos em dobro.` } : settled;
}

/** meta é o do mapa de rivalsFixture. */
export const playRivalsMatch = (state: UtState, meta: MapMeta, now = Date.now()): UtMatchResult =>
  playUtMatch(state, createRivalsMatch(state, now), meta, (s, m) => finishRivalsMatch(s, m, now));
