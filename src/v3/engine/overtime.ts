// Regra de fim de mapa: MR12 e, no 12 a 12, prorrogação em MR3. Vale no 3D, na simulação e nos jogos dos outros times.

import type { Rng } from '../../engine/rng.ts';

export const ROUNDS_TO_WIN = 13;
export const HALFTIME_AFTER_ROUND = 12;
export const REGULATION_ROUNDS = HALFTIME_AFTER_ROUND * 2;
/** Prorrogação: metades de três rounds, quatro para vencer. */
export const OVERTIME_HALF = 3;
/** Todo mundo recomeça cada metade da prorrogação com isto. */
export const OVERTIME_MONEY = 10_000;
/** Dinheiro inicial dos rounds pistol (Round 1 e Round 13). */
export const PISTOL_MONEY = 800;

/** Rounds pistol em MR12: abertura de cada tempo (1 e 13). Prorrogação abre com $10.000, não pistol. */
export const isPistolRound = (round: number): boolean => round === 1 || round === HALFTIME_AFTER_ROUND + 1;

/** Placar que fecha o mapa a partir deste. Empate no fim de uma prorrogação abre outra. */
export function roundsToWin(a: number, b: number): number {
  const low = Math.min(a, b);
  if (low < HALFTIME_AFTER_ROUND) return ROUNDS_TO_WIN;
  return HALFTIME_AFTER_ROUND + OVERTIME_HALF * Math.floor((low - HALFTIME_AFTER_ROUND) / OVERTIME_HALF) + OVERTIME_HALF + 1;
}

export const isMapOver = (a: number, b: number): boolean => Math.max(a, b) >= roundsToWin(a, b);
/** Falta um round para alguém. No empate não falta: o próximo round não fecha o mapa. */
export const isMapPoint = (a: number, b: number): boolean => a !== b && Math.max(a, b) === roundsToWin(a, b) - 1;

/** O round abre uma metade: 13, e na prorrogação 25, 28, 31… */
export const opensHalf = (round: number): boolean =>
  round === HALFTIME_AFTER_ROUND + 1 || (round > REGULATION_ROUNDS && (round - REGULATION_ROUNDS - 1) % OVERTIME_HALF === 0);

/** Com quanto cada jogador abre a metade: $800 no pistol, $10.000 na prorrogação. null nos outros rounds, que seguem com o que sobrou. */
export const freshMoney = (round: number): number | null => (isPistolRound(round) ? PISTOL_MONEY : opensHalf(round) ? OVERTIME_MONEY : null);

/** Perdeu este, acabou o mapa ou a metade: a arma guardada não chega ao round seguinte, então é tudo ou nada. */
export const isLastChance = (round: number, mine: number, theirs: number): boolean => opensHalf(round + 1) || theirs + 1 >= roundsToWin(mine, theirs);

/** Trocas de lado feitas até este round. A prorrogação começa do lado em que o tempo normal acabou e troca no meio. */
export const swapsBy = (round: number): number =>
  Number(round > HALFTIME_AFTER_ROUND) + (round > REGULATION_ROUNDS ? Math.floor((round - REGULATION_ROUNDS + 2) / (OVERTIME_HALF * 2)) : 0);

const OVERTIME_SHARE = 0.6;
/** Placar de um mapa sem 3D, com quem venceu primeiro. Parte dos 13 a 11 vira prorrogação. */
export function mapScore(rng: Rng, loser: number): [high: number, low: number] {
  return loser === HALFTIME_AFTER_ROUND - 1 && rng() < OVERTIME_SHARE
    ? [HALFTIME_AFTER_ROUND + OVERTIME_HALF + 1, HALFTIME_AFTER_ROUND + Math.floor(rng() * OVERTIME_HALF)] : [ROUNDS_TO_WIN, loser];
}

/** O lado do clube e o do rival num round. start: o clube começou o mapa de CT. */
export const quickSides = (round: number, start?: 'CT') => ((swapsBy(round) % 2 === 0) === !start
  ? ['TR', 'CT'] as const : ['CT', 'TR'] as const);
