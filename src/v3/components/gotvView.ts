import type { LiveMatchState, LiveUnit } from "../types";

/** Abates de cada um no round, por id. */
export function roundStreaks(m: LiveMatchState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of m.roundKills ?? []) out[k.killerId] = (out[k.killerId] ?? 0) + 1;
  return out;
}

/** Segundos de round em que o cartão de quem caiu ainda pisca. */
const FELL_SECONDS = 2.5;
export const justFell = (m: LiveMatchState, id: string) => (m.roundKills ?? []).some((k) => k.victimId === id && m.roundElapsedSec - k.t < FELL_SECONDS);

/** Dano por round até aqui, com o round em andamento na conta. */
export const adrOf = (m: LiveMatchState, u: LiveUnit) =>
  Math.round(u.stats.damage / Math.max(1, m.roundLog.length + (m.roundPhase === "ended" || m.finished ? 0 : 1)));
