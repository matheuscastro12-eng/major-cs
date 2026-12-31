// Desistência combinada: quando a vitória por abandono deixa de valer, e quando o par de contas vai para revisão.
// Só olha o que a partida já grava (quem, placar e hora). IP e aparelho não entram: hoje o servidor não os guarda.
import { voidsEarly } from '../src/v3/engine/ut/pvp.ts';
import type { VoidedReason } from '../src/v3/engine/ut/protocol.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Outra desistência do mesmo par neste prazo anula a vitória, não importa quem saiu. */
export const REPEAT_MS = DAY;
/** Os dois se revezando em sair: um de cada lado neste prazo. */
export const SWAP_MS = 7 * DAY;
/** Desistências do mesmo par que chamam revisão, e o prazo. */
export const PAIR_LIMIT = 3, PAIR_MS = 14 * DAY;
/** Dias diferentes com desistência do par na mesma hora do dia, e o prazo. */
export const CLOCK_DAYS = 3, CLOCK_MS = 30 * DAY;
/** Até onde o histórico do par é lido. */
export const LOOKBACK_MS = CLOCK_MS;
const MARKS_KEPT = 10;

/** PAIR: o par repete demais. SWAP: revezam quem ganha. CLOCK: sempre na mesma hora. */
export type ReviewReason = 'PAIR' | 'SWAP' | 'CLOCK';
/** `draft`: foi no UT Draft. Conta para a revisão do par, e nunca para anular a vitória de alguém. */
export interface PairForfeit { winner: string; at: number; draft?: boolean }
/** Para uma pessoa olhar. Não muda nada na conta. matches são ids de rtm_ult_matches. */
export interface ReviewMark { reasons: ReviewReason[]; firstAt: number; lastAt: number; matches: string[] }

/** Distância entre duas horas do dia: 23h50 e 0h10 estão a vinte minutos. */
function clockGap(a: number, b: number): number {
  const gap = Math.abs((a % DAY) - (b % DAY));
  return Math.min(gap, DAY - gap);
}

/**
 * past: as outras desistências ranqueadas do mesmo par, de qualquer lado. No Draft a vitória vale sempre: quem ficou pagou a
 * entrada e não escolheu ser abandonado. Lá a combinação só aparece na revisão.
 */
export function judgeForfeit(winner: string, rounds: number, now: number, past: PairForfeit[], draft = false): { voided?: VoidedReason; review: ReviewReason[] } {
  const within = (ms: number) => past.filter((p) => now - p.at < ms);
  const swaps = within(SWAP_MS).filter((p) => p.winner !== winner), swapped = swaps.length > 0;
  const days = new Set([now, ...within(CLOCK_MS).filter((p) => clockGap(p.at, now) <= HOUR / 2).map((p) => p.at)].map((at) => Math.round((at - now) / DAY)));
  const repeats = [...swaps, ...within(REPEAT_MS)].some((p) => !p.draft);
  const voided = draft ? undefined : repeats ? 'REPEAT' : voidsEarly(rounds) ? 'EARLY' : undefined;
  return {
    ...(voided && { voided }),
    review: [
      ...(within(PAIR_MS).length + 1 >= PAIR_LIMIT ? ['PAIR' as const] : []),
      ...(swapped ? ['SWAP' as const] : []),
      ...(days.size >= CLOCK_DAYS ? ['CLOCK' as const] : []),
    ],
  };
}

export const markReview = (mark: ReviewMark | undefined, reasons: ReviewReason[], matchId: string, now: number): ReviewMark => ({
  reasons: [...new Set([...(mark?.reasons ?? []), ...reasons])],
  firstAt: mark?.firstAt ?? now,
  lastAt: now,
  matches: [...(mark?.matches ?? []), matchId].slice(-MARKS_KEPT),
});
