// Quem pode jogar com quem na fila. O servidor de WebSocket e a função da Vercel pareiam pela mesma conta.
import type { OnlineOpponent } from '../src/v3/engine/ut/protocol.ts';

type Profile = Pick<OnlineOpponent, 'elo' | 'division'>;
export const eloGap = (a: Profile, b: Profile): number => Math.abs(a.elo - b.elo);
/** A janela começa em 100 pontos e abre 15 por segundo de quem espera há mais tempo; na mesma divisão, abre mais 100. */
export const canMeet = (a: Profile, b: Profile, waitedMs: number): boolean =>
  eloGap(a, b) <= 100 + (waitedMs / 1000) * 15 + (a.division === b.division ? 100 : 0);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Código de sala: sem letras e números que se confundem ao ditar. */
export const roomCode = (pick: (n: number) => number): string => Array.from({ length: 6 }, () => ALPHABET[pick(ALPHABET.length)]).join('');

/** Pareamento da Weekend Major por forma (vitórias - derrotas), abrindo o leque conforme a espera. */
export function canMeetWeekend(formA: number, formB: number, waitedMs: number): boolean {
  if (waitedMs >= 25_000) return true;
  const limit = 2 + Math.floor(Math.max(0, waitedMs) / 8_000);
  return Math.abs(formA - formB) <= limit;
}

/** Pareamento do UT Draft por rodada do mata-mata (0..3), expandindo após 10s e liberando após 25s. */
export function canMeetDraft(roundA: number, roundB: number, waitedMs: number): boolean {
  if (waitedMs >= 25_000) return true;
  const limit = waitedMs >= 10_000 ? 1 : 0;
  return Math.abs(roundA - roundB) <= limit;
}
