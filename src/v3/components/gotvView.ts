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

/** A letra do bomb anda com a palavra anterior, para não sobrar sozinha na linha de baixo. */
export const glue = (text: string) => text.replace(/ ([AB])\b/g, "\u00a0$1");

/** Dano por round até aqui, com o round em andamento na conta. */
export const adrOf = (m: LiveMatchState, u: LiveUnit) =>
  Math.round(u.stats.damage / Math.max(1, m.roundLog.length + (m.roundPhase === "ended" || m.finished ? 0 : 1)));

/** O cartão já traz o nome em cima: a frase embaixo começa pelo que ele faz. `nicks` são os dez em campo, para não mudar a grafia do nome que vier em seguida. */
export function bareLine(line: string, nick: string, nicks: readonly string[] = []): string {
  if (!line.startsWith(nick)) return line;
  const rest = line.slice(nick.length).replace(/^\s*[がは]?[\s:、,–-]*/u, "");
  return !rest || nicks.some((n) => rest.startsWith(n)) ? rest || line : rest[0].toLocaleUpperCase() + rest.slice(1);
}
