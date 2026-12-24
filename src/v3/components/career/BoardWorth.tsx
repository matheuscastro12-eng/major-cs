import * as F from "../../engine/career/fmCareer";
import type { FmSidePlan } from "../../engine/career/types";
import { useI18n } from "../../i18n";
import type { MapId, Side } from "../../types";
import { mapName } from "./fmWeek";
import { points, pp } from "./prepText";
import "./pins.css";

/** Quanto as posições valem contra o próximo rival. Muda a cada peça movida, antes de salvar. */
export default function BoardWorth({ s, map, side, plan, saved }: { s: F.FmCareerState; map: MapId; side: Side; plan: FmSidePlan; saved: boolean }) {
  const { t } = useI18n();
  const rival = F.getNextFmOpponent(s),
    worth = F.boardWorth(s, map, side, saved ? undefined : plan);
  if (!rival || !worth) return null;
  const { site, cards, habit, hint, moved, familiarity } = worth,
    n = Math.round(worth.points),
    ct = side === "CT";
  return (
    <div className="fm-pins" aria-live="polite">
      <p className="fm-pins-sum">
        <b data-tone={n > 0 ? "up" : n < 0 ? "down" : undefined}>{n ? points(n) : "0"}</b>
        <span>{t(saved || !site ? "pins.now" : "pins.draft", { tag: rival.tag, map: mapName(map) })}</span>
      </p>
      <p>{t(ct ? "pins.attack" : "pins.defense", { ...habit })}</p>
      <p>
        {site
          ? ct
            ? t("pins.tilt", { site, up: pp(cards[0].pp), other: F.otherBomb(site), down: pp(cards[1].pp) })
            : t("pins.hit", { site, n: Math.round(F.aimShare(map, site) * 10), pp: pp(cards[0].pp) })
          : t(hint ? (ct ? "pins.addCT" : "pins.addTR") : ct ? "pins.flatCT" : "pins.flatTR", { site: hint?.site ?? "", n: points(hint?.points ?? 0) })}
      </p>
      {familiarity > 0 && <p>{t(moved === 1 ? "pins.costOne" : "pins.cost", { men: moved, n: familiarity })}</p>}
    </div>
  );
}
