import { formatNumber, td, useI18n } from "../../i18n";
import type { Side, TeamStyle } from "../../types";
import * as F from "../../engine/career/fmCareer";
import { matchupPp, PLANT_SHIFT, TEAM_STYLES } from "../../engine/coach";
import { STYLE_LABEL, STYLE_NOTE } from "../coachText";
import { fmHref } from "./fmRoutes";
import type { FmWeek } from "./fmWeek";
import { pp } from "./prepText";
import { ROLE } from "./roles";

const SIDES = [["TR", "fm.pre.sideT"], ["CT", "fm.pre.sideCT"]] as const;

/** Com que cara o time entra em cada lado. É a mesma prancheta da tela de tática, e vale no primeiro round. */
export default function FmGamePlan({ s, set, w }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; w: FmWeek }) {
  const { t } = useI18n();
  const rival = w.opponent;
  if (!rival) return null;
  // Quem estudou a demo sabe como eles jogam. Quem não estudou lê a escalação e aposta.
  const { style: theirs, lead, age } = F.rivalStyle(rival),
    known = F.hasStudied(s, rival.id),
    // Contra o padrão não há confronto a favor nem contra: mostrar zeros não ajuda ninguém a escolher.
    even = TEAM_STYLES.every((style) => !matchupPp(style, theirs)),
    maps = s.veto.completed ? s.veto.pickedMaps.slice(w.series?.maps.length ?? 0) : [w.mapId],
    choose = (side: Side, pace: TeamStyle) =>
      set(maps.reduce((n, map) => F.setFmSidePlan(n, map, side, { ...F.resolveFmSidePlan(n, map, side), pace }), s)),
    who = lead && { nick: lead.nick, role: td(ROLE[lead.role]) },
    years = formatNumber(age, { maximumFractionDigits: 0 });
  return (
    <section className="fm-gameplan" aria-labelledby="fm-gameplan-title">
      <h2 id="fm-gameplan-title">{t("fm.pre.gamePlan")}</h2>
      <p>
        {known
          ? [t("fm.pre.rivalStyle", { tag: rival.tag, style: t(STYLE_LABEL[theirs]) }), even && t("fm.pre.paceEven"), t("fm.pre.paceHold")].filter(Boolean).join(" ")
          : who ? t("fm.pre.rivalClue", { ...who, age: years }) : t("fm.pre.rivalClueNone", { age: years })}
      </p>
      {SIDES.map(([side, label]) => {
        const { pace } = F.resolveFmSidePlan(s, w.mapId, side),
          shift = side === "TR" ? PLANT_SHIFT[pace] : 0;
        return (
          <fieldset key={side} data-side={side}>
            <legend>{t(label)}</legend>
            <div>
              {TEAM_STYLES.map((style) => {
                const edge = known ? matchupPp(style, theirs) : 0;
                return (
                  <button key={style} aria-pressed={pace === style} disabled={!!s.liveMatch} onClick={() => choose(side, style)}>
                    {t(STYLE_LABEL[style])}
                    {known && !even && <b data-edge={edge > 0 ? "good" : edge < 0 ? "bad" : undefined}>{edge ? pp(edge) : "0"}</b>}
                  </button>
                );
              })}
            </div>
            <small>
              {t(STYLE_NOTE[pace])} {shift !== 0 && t(shift < 0 ? "fm.pre.plantSooner" : "fm.pre.plantLater", { s: Math.abs(shift) })}
            </small>
          </fieldset>
        );
      })}
      <p>
        {maps.length > 1 && t("fm.pre.paceSeries", { n: maps.length })}{" "}
        <a href={fmHref("tatica", w.mapId)}>{t("fm.pre.board")}</a>
      </p>
    </section>
  );
}
