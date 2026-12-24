import * as F from "../../../engine/career/fmCareer";
import { fmHref, goTo } from "../fmRoutes";

/** Senta para negociar e abre a mesa. Já sentado, só abre. */
export function sit({ s, set }: { s: F.FmCareerState; set: (next: F.FmCareerState) => void }, playerId: string, kind?: F.TableKind) {
  const next = F.openTable(s, playerId, kind),
    table = F.tableFor(next, playerId);
  if (next !== s) set(next);
  if (table) goTo(fmHref("mercado", table.id));
}
