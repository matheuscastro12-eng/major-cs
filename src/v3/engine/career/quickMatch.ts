import type { HltvStatLine } from '../hltv/hltvEngine.ts';
import { HALFTIME_AFTER_ROUND, isPistolRound, ROUNDS_TO_WIN } from '../liveMatch.ts';
import { getUserClub, mean, rngFor, startersOf } from './shared.ts';
import type { RoundResult } from '../../types.ts';
import type { FmCareerState, FmQuickMatch } from './types.ts';

export const HALF_ROUNDS = HALFTIME_AFTER_ROUND;
export const REGULATION_ROUNDS = HALF_ROUNDS * 2;
export const quickSides = (round: number) => (Math.floor((round - 1) / HALF_ROUNDS) % 2 === 0
  ? ['TR', 'CT'] as const : ['CT', 'TR'] as const);
const morale = (s: FmCareerState) => Math.round(mean(startersOf(getUserClub(s)).map((p) => p.morale)));

/**
 * O assistente resolve o mapa inteiro, sem simular compras, abates ou rounds.
 * Condiciona a sequência ao placar já fechado: reserva o ponto decisivo e
 * distribui os demais sem reposição. A seed é isolada do placar e da HLTV.
 */
export function quickMatchReport(before: FmCareerState, after: FmCareerState, lines: HltvStatLine[], log?: RoundResult[]): FmQuickMatch {
  const [m] = after.matchHistory;
  const draw = rngFor(before, 'rounds-' + m.id);
  const won = m.scoreUser > m.scoreOpponent;
  let left = m.scoreUser - Number(won);
  let rounds = '';
  for (let n = m.scoreUser + m.scoreOpponent - 1; n > 0; n--) {
    const mine = draw() < left / n;
    rounds += mine ? 'U' : 'O';
    if (mine) left--;
  }
  rounds += won ? 'U' : 'O';
  // Jogada ao vivo, a sequência é a que aconteceu.
  if (log) rounds = log.map((r) => (r.winner === 'USER' ? 'U' : 'O')).join('');
  const players = [getUserClub(before), before.clubs.find((c) => c.id === m.opponentId)!].flatMap(startersOf);
  // Assim como no 3D, o destaque é o maior rating da equipe vencedora.
  const winners = lines.filter((line) => players.some((p) =>
    p.id === line.playerId && p.clubId === (won ? before.userClubId : m.opponentId)));
  const mvp = winners.reduce((a, b) => b.rating > a.rating ? b : a);
  return {
    matchId: m.id, mvpId: mvp.playerId, rounds, moraleDelta: morale(after) - morale(before),
    ...(log && { reasons: log.map((r) => r.reason) }),
    lines: lines.map((line) => {
      const player = players.find((p) => p.id === line.playerId)!;
      return { ...line, nick: player.nick, mine: player.clubId === before.userClubId };
    }),
  };
}

/** Mesmo lado inicial e mesma virada do jogo da carreira em 3D. */
export function quickRounds(report: FmQuickMatch) {
  let scoreUser = 0, scoreOpponent = 0;
  return [...report.rounds].map((winner, i) => {
    const round = i + 1, mine = winner === 'U';
    if (mine) scoreUser++;
    else scoreOpponent++;
    const [userSide, rivalSide] = quickSides(round);
    const winnerSide = mine ? userSide : rivalSide;
    return {
      round, mine, userSide, winnerSide, reason: report.reasons?.[i], scoreUser, scoreOpponent,
      pistol: isPistolRound(round), mapPoint: Math.max(scoreUser, scoreOpponent) === ROUNDS_TO_WIN - 1,
    };
  });
}
