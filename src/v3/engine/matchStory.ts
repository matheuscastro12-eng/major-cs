// O que aconteceu numa partida, tirado só da ordem dos rounds: chance de vencer a cada placar, o round que virou o
// jogo, a maior sequência e o tamanho da virada. Serve à partida ao vivo e à simulada.
import type { RoundEndReason, Side } from '../types.ts';
import { HALFTIME_AFTER_ROUND, roundsToWin } from './overtime.ts';

export interface StoryRound {
  round: number;
  mine: boolean;
  winnerSide: Side;
  reason?: RoundEndReason;
  scoreUser: number;
  scoreOpponent: number;
  /** Chance de o usuário vencer a partida depois deste round, 0..1, com os dois times iguais dali em diante. */
  chance: number;
}

export type StoryKind = 'COMEBACK' | 'STOMP' | 'THRILLER' | 'SOLID';

export interface MatchStoryline {
  won: boolean;
  rounds: StoryRound[];
  /** O round que mais empurrou a partida para quem venceu. Com `sealed`, o round que matou um jogo ganho de ponta a ponta. */
  turning: StoryRound;
  sealed: boolean;
  /** Maior sequência de rounds de um lado só. */
  streak: { mine: boolean; from: number; to: number };
  /** Maior desvantagem que o vencedor teve de tirar. */
  deficit: number;
  kind: StoryKind;
}

/** Virada só conta como tal com esta desvantagem. */
const COMEBACK_ROUNDS = 4;
const STOMP_MAX = 4;
/** Placar empatado só nos primeiros rounds não é disputa: ninguém virou nada. */
const OPENING_ROUNDS = 4;
/** Daqui para cima o jogo está morto. */
const SEALED_CHANCE = 0.9;
const THRILLER_MIN = 11;

const known = new Map<number, number>();
/** Chance de chegar primeiro ao placar final com cada round valendo meio a meio. */
export function raceChance(mine: number, theirs: number): number {
  const need = roundsToWin(mine, theirs);
  if (mine >= need) return 1;
  if (theirs >= need) return 0;
  // Dali em diante os dois são iguais: empate na prorrogação vale meio a meio, mesmo que abra outra.
  if (mine === theirs && mine >= HALFTIME_AFTER_ROUND) return 0.5;
  const key = mine * 100 + theirs;
  const seen = known.get(key);
  if (seen !== undefined) return seen;
  const p = (raceChance(mine + 1, theirs) + raceChance(mine, theirs + 1)) / 2;
  known.set(key, p);
  return p;
}

/** null enquanto não houver round jogado. */
export function matchStory(log: readonly { mine: boolean; winnerSide: Side; reason?: RoundEndReason }[]): MatchStoryline | null {
  if (!log.length) return null;
  let [scoreUser, scoreOpponent] = [0, 0];
  const rounds = log.map((r, i): StoryRound => {
    if (r.mine) scoreUser++;
    else scoreOpponent++;
    return { ...r, round: i + 1, scoreUser, scoreOpponent, chance: raceChance(scoreUser, scoreOpponent) };
  });
  const won = scoreUser > scoreOpponent;
  const swing = (i: number) => Math.abs(rounds[i].chance - (i ? rounds[i - 1].chance : 0.5));
  let turning = -1;
  let streak = { mine: rounds[0].mine, from: 1, to: 1 };
  let from = 0;
  let deficit = 0;
  rounds.forEach((r, i) => {
    if (r.mine === won && (turning < 0 || swing(i) >= swing(turning))) turning = i;
    if (i && r.mine !== rounds[i - 1].mine) from = i;
    if (i - from > streak.to - streak.from) streak = { mine: r.mine, from: from + 1, to: i + 1 };
    deficit = Math.max(deficit, (r.scoreOpponent - r.scoreUser) * (won ? 1 : -1));
  });
  // Quem venceu nunca mais ficou empatado nem atrás depois da abertura: o round que conta é o que fechou a porta.
  const sealed = !rounds.some((r) => r.round >= OPENING_ROUNDS && (r.scoreUser - r.scoreOpponent) * (won ? 1 : -1) <= 0);
  if (sealed) turning = rounds.findLastIndex((r) => (won ? r.chance : 1 - r.chance) < SEALED_CHANCE) + 1;
  const loser = Math.min(scoreUser, scoreOpponent);
  return {
    // Partida salva por uma versão antiga pode chegar ao fim sem o histórico dos primeiros rounds.
    won, rounds, turning: rounds[Math.min(Math.max(0, turning), rounds.length - 1)], streak, deficit, sealed,
    kind: deficit >= COMEBACK_ROUNDS ? 'COMEBACK' : loser <= STOMP_MAX ? 'STOMP' : loser >= THRILLER_MIN ? 'THRILLER' : 'SOLID',
  };
}
