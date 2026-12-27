import * as F from "../../../engine/career/fmCareer";
import { go } from "../../motion/screen";
import { fmHref } from "../fmRoutes";

/** Senta para negociar e abre a mesa. Já sentado, só abre. */
export function sit({ s, set }: { s: F.FmCareerState; set: (next: F.FmCareerState) => void }, playerId: string, kind?: F.TableKind) {
  const next = F.openTable(s, playerId, kind),
    table = F.tableFor(next, playerId),
    sat = () => {
      if (next !== s) set(next);
    };
  if (table) go(fmHref("mercado", table.id), sat);
  else sat();
}
