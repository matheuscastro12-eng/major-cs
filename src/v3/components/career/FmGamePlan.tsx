import { useI18n } from "../../i18n";
import type { Side, TeamStyle } from "../../types";
import * as F from "../../engine/career/fmCareer";
import { matchupPp, rivalHomeStyle, TEAM_STYLES } from "../../engine/coach";
import { STYLE_LABEL, STYLE_NOTE } from "../coachText";
import { fmHref } from "./fmRoutes";
import type { FmWeek } from "./fmWeek";

const SIDES = [["TR", "fm.pre.sideT"], ["CT", "fm.pre.sideCT"]] as const;

/** Com que cara o time entra em cada lado. É a mesma prancheta da tela de tática, e vale no primeiro round. */
export default function FmGamePlan({ s, set, w }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; w: FmWeek }) {
  const { t } = useI18n();
  const rival = w.opponent;
  if (!rival) return null;
  // Quem estudou a demo sabe como eles jogam antes do primeiro round.
  const read = s.demoReview?.opponentId === rival.id ? rivalHomeStyle(rival.id) : null;
  const choose = (side: Side, pace: TeamStyle) => set(F.setFmSidePlan(s, w.mapId, side, { ...F.resolveFmSidePlan(s, w.mapId, side), pace }));
  return (
    <section className="fm-gameplan" aria-labelledby="fm-gameplan-title">
      <h2 id="fm-gameplan-title">{t("fm.pre.gamePlan")}</h2>
      <p>
        {read ? (
          t("fm.pre.rivalStyle", { tag: rival.tag, style: t(STYLE_LABEL[read]) })
        ) : (
          <a href="#carreira/sala">{t("fm.pre.rivalUnknown", { tag: rival.tag })}</a>
        )}
      </p>
      {SIDES.map(([side, label]) => {
        const { pace } = F.resolveFmSidePlan(s, w.mapId, side),
          pp = read ? matchupPp(pace, read) : 0;
        return (
          <fieldset key={side} data-side={side}>
            <legend>{t(label)}</legend>
            <div>
              {TEAM_STYLES.map((style) => (
                <button key={style} aria-pressed={pace === style} disabled={!!s.liveMatch} onClick={() => choose(side, style)}>
                  {t(STYLE_LABEL[style])}
                </button>
              ))}
            </div>
            <small>
              {t(STYLE_NOTE[pace])}{" "}
              {pp !== 0 && <b data-edge={pp > 0 ? "good" : "bad"}>{t(pp > 0 ? "coach.edgeGood" : "coach.edgeBad", { pp: Math.abs(pp) })}</b>}
            </small>
          </fieldset>
        );
      })}
      <a href={fmHref("tatica", w.mapId)}>{t("fm.pre.board")}</a>
    </section>
  );
}
