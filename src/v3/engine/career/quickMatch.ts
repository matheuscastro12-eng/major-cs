import type { HltvStatLine } from '../hltv/hltvEngine.ts';
import { isPistolRound } from '../liveMatch.ts';
import { HALFTIME_AFTER_ROUND, isMapPoint, opensHalf, OVERTIME_HALF, REGULATION_ROUNDS, ROUNDS_TO_WIN, swapsBy } from '../overtime.ts';
import type { Rng } from '../../../engine/rng.ts';
import type { PrepCard } from '../../types.ts';
import { getUserClub, mean, startersOf } from './shared.ts';
import type { FmCareerState, FmMapResult, FmQuickMatch } from './types.ts';

export const HALF_ROUNDS = HALFTIME_AFTER_ROUND;
export { OVERTIME_HALF, REGULATION_ROUNDS };
export const quickSides = (round: number) => (swapsBy(round) % 2 === 0
  ? ['TR', 'CT'] as const : ['CT', 'TR'] as const);
const morale = (s: FmCareerState) => Math.round(mean(startersOf(getUserClub(s)).map((p) => p.morale)));

/**
 * Sequência de um mapa sem 3D: reserva o ponto decisivo e distribui os demais sem reposição, até o placar que já está
 * fechado. Não simula compras, abates nem rounds. `play`: a jogada guardada para uma hora certa pende o round dela.
 */
export function drawRounds(rng: Rng, scoreUser: number, scoreOpponent: number, play?: Pick<PrepCard, 'when' | 'pp'> | null): string {
  // Prorrogação: os 24 primeiros acabam empatados.
  if (Math.max(scoreUser, scoreOpponent) > ROUNDS_TO_WIN)
    return shuffleRounds(rng, HALF_ROUNDS, HALF_ROUNDS, play) + drawRounds(rng, scoreUser - HALF_ROUNDS, scoreOpponent - HALF_ROUNDS);
  const won = scoreUser > scoreOpponent;
  return shuffleRounds(rng, scoreUser - Number(won), scoreOpponent - Number(!won), play) + (won ? 'U' : 'O');
}

function shuffleRounds(rng: Rng, user: number, opponent: number, play?: Pick<PrepCard, 'when' | 'pp'> | null): string {
  let left = user;
  let rounds = '';
  for (let n = user + opponent; n > 0; n--) {
    const round = rounds.length + 1;
    const lean = play && (play.when === 'PISTOL' ? isPistolRound(round) : play.when === 'LAST' && opensHalf(round + 1)) ? play.pp / 100 : 0;
    const roll = rng();
    const mine = left > 0 && (left === n || roll < left / n + lean);
    rounds += mine ? 'U' : 'O';
    if (mine) left--;
  }
  return rounds;
}

/** Números da série: média dos mapas, com clutches, abates, assistências e mortes somados. */
export function seriesLines(maps: Pick<FmMapResult, 'lines'>[]): HltvStatLine[] {
  const all = maps.flatMap((m) => m.lines ?? []);
  return [...new Set(all.map((l) => l.playerId))].map((playerId) => {
    const mine = all.filter((l) => l.playerId === playerId);
    const of = (key: 'rating' | 'adr' | 'kast' | 'impact') => mean(mine.map((l) => l[key]));
    const sum = (value: (l: HltvStatLine) => number) => mine.reduce((total, l) => total + value(l), 0);
    const kills = sum((l) => l.kills ?? 0);
    return {
      playerId, rating: of('rating'), adr: of('adr'), kast: of('kast'), impact: of('impact'), clutches: sum((l) => l.clutches),
      // Série começada antes do TAB: um mapa sem a conta deixaria a soma pela metade.
      ...(mine.every((l) => l.kills !== undefined) && {
        kills, assists: sum((l) => l.assists!), deaths: sum((l) => l.deaths!), hs: kills ? Math.round(sum((l) => l.kills! * l.hs!) / kills) : 0,
      }),
    };
  });
}

/** O relatório do último jogo, mapa a mapa. */
export function quickMatchReport(before: FmCareerState, after: FmCareerState, lines: HltvStatLine[], maps: FmMapResult[]): FmQuickMatch {
  const [m] = after.matchHistory;
  const last = maps[maps.length - 1];
  const players = [getUserClub(before), before.clubs.find((c) => c.id === m.opponentId)!].flatMap(startersOf);
  // Assim como no 3D, o destaque é o maior rating da equipe vencedora.
  const winners = lines.filter((line) => players.some((p) =>
    p.id === line.playerId && p.clubId === (m.result === 'V' ? before.userClubId : m.opponentId)));
  const mvp = winners.reduce((a, b) => b.rating > a.rating ? b : a);
  const named = (list: HltvStatLine[]) => list.map((line) => {
    const player = players.find((p) => p.id === line.playerId)!;
    return { ...line, nick: player.nick, mine: player.clubId === before.userClubId };
  });
  return {
    matchId: m.id, mvpId: mvp.playerId, rounds: last.rounds, moraleDelta: morale(after) - morale(before),
    ...(last.reasons && { reasons: last.reasons }),
    ...(maps.length > 1 && { maps: maps.map((x) => ({ mapId: x.mapId, rounds: x.rounds, ...(x.reasons && { reasons: x.reasons }), ...(x.lines && { lines: named(x.lines) }) })) }),
    lines: named(lines),
  };
}

/** Mesmo lado inicial e mesma virada do jogo da carreira em 3D. */
export function quickRounds(report: Pick<FmQuickMatch, 'rounds' | 'reasons'>) {
  let scoreUser = 0, scoreOpponent = 0;
  return [...report.rounds].map((winner, i) => {
    const round = i + 1, mine = winner === 'U';
    if (mine) scoreUser++;
    else scoreOpponent++;
    const [userSide, rivalSide] = quickSides(round);
    const winnerSide = mine ? userSide : rivalSide;
    return {
      round, mine, userSide, winnerSide, reason: report.reasons?.[i], scoreUser, scoreOpponent,
      pistol: isPistolRound(round), mapPoint: isMapPoint(scoreUser, scoreOpponent),
    };
  });
}
