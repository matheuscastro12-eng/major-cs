/**
 * Rounds para a vitrine 3D: joga uma partida de verdade entre dois times do topo do ranking de 2026
 * e para no primeiro round que vale a pena assistir.
 */
import { DEFAULT_PLAN, createLiveMatch, simulateNextRound } from '../matchEngine';
import { createRng, hashSeed } from '../rng';
import type { CareerState, FMTeam, MapId, RoundLog } from '../types';
import { hydrateRealWorld } from '../worldGen';
import { selectKeyRounds, type KeyRound } from './mapLayouts3d';

export type RealWorld = Pick<CareerState, 'teams' | 'players'>;

let cached: RealWorld | null = null;

/** Os 80 times reais, gerados uma vez por sessão. Somente leitura. */
export function realWorld(): RealWorld {
  cached ??= hydrateRealWorld(createRng(2026));
  return cached;
}

/** Os 80 clubes em ordem de ranking. */
export const realTeams = (): FMTeam[] => Object.values(realWorld().teams).sort((a, b) => a.worldRank - b.worldRank);

export interface ShowcaseRound {
  mapId: MapId;
  teams: [FMTeam, FMTeam];
  round: RoundLog;
  highlight: KeyRound | null;
}

const MAX_MATCHES = 6;
const FIELD = 12;

/** Emoção do round para quem assiste: precisa de plant, tiroteio e granada na tela. */
function spectacle(round: RoundLog): number {
  const key = selectKeyRounds([round], 1)[0];
  const utility = round.frames.reduce((sum, frame) => sum + frame.utility.length, 0);
  return (key?.importance ?? 0) + (round.planted ? 25 : 0) + Math.min(round.kills.length, 9) * 3 + Math.min(utility, 8) * 2;
}

const isMustWatch = (round: RoundLog): boolean =>
  round.planted && round.kills.length >= 6 && (round.clutch?.versus ?? 0) >= 2;

/** Mesma seed e mesmo mapa devolvem sempre o mesmo round. A take 0 é sempre #1 contra #2. */
export function createShowcaseRound(mapId: MapId, take = 0): ShowcaseRound {
  const world = realWorld();
  const field = realTeams().slice(0, FIELD);
  const rng = createRng(hashSeed('showcase', mapId, take));
  const pair = (take === 0 ? field : rng.shuffle(field)).slice(0, 2).sort((a, b) => a.worldRank - b.worldRank) as [FMTeam, FMTeam];
  const [home, away] = pair.map((team) => ({ team, players: team.rosterIds.slice(0, 5).map((id) => world.players[id]) }));

  let best: RoundLog | null = null;
  for (let game = 0; game < MAX_MATCHES; game++) {
    let match = createLiveMatch(home, away, mapId, DEFAULT_PLAN, rng, true);
    while (match.status === 'live') {
      match = simulateNextRound(match);
      const round = match.rounds[match.rounds.length - 1];
      if (best === null || spectacle(round) > spectacle(best)) best = round;
      if (isMustWatch(round)) return { mapId, teams: pair, round, highlight: selectKeyRounds([round], 1)[0] ?? null };
    }
  }
  const round = best as RoundLog;
  return { mapId, teams: pair, round, highlight: selectKeyRounds([round], 1)[0] ?? null };
}
