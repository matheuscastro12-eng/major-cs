import type { LiveMatchState } from "../types";
import { canHappen, prepViews } from "../engine/prep";
import type { PrepView } from "../engine/prep";

const ROWS = 4;

/** As fichas que cabem na tela neste round: as que podem valer, e nenhuma que esteja valendo fica de fora. */
export function prepRows(m: LiveMatchState): PrepView[] {
  if (m.finished) return [];
  const all = prepViews(m).filter((v) => Math.abs(v.pp) >= 1 && (canHappen(m, v) || (m.roundPhase === "ended" && v.counted))),
    shown = all.slice(0, ROWS);
  for (const v of all.slice(ROWS)) {
    const idle = shown.findLastIndex((s) => !s.live && !s.counted);
    if (v.live && idle >= 0) shown.splice(idle, 1, v);
  }
  return shown;
}
