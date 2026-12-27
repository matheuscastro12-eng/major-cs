import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Logo } from "../PlayerJerseyPortrait";
import FmMapRates from "./FmMapRates";
import { FormMark } from "./FormMark";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { fmHref, RIVAL } from "./fmRoutes";
import { clubOf, dayFull, dayShort, signed } from "./fmText";

/** As cinco últimas do registro. Scrim e rodada resumida ficam fora. */
export default function FmResults({ s, w }: { s: F.FmCareerState; w: FmWeek }) {
  const { t } = useI18n();
  const last = s.matchHistory.slice(0, 5);
  return (
    <section className="fm-ov-results" aria-labelledby="fm-results-title">
      <div className="fm-ov-head">
        <h2 id="fm-results-title">{t("fm.overview.lastMatches")}</h2>
        <a href="#carreira/calendario">{t("career.calendario")}</a>
      </div>
      {last.length ? (
        <ol className="fm-results">
          {last.map((m) => {
            const rival = clubOf(s, m.opponentId);
            return (
              <li key={m.id} data-result={m.result}>
                <a href={fmHref("resultado", m.id)}>
                  {rival ? <Logo id={rival.id} clubs={s.clubs} /> : <span />}
                  <span className="fm-result-who">
                    <b>{m.opponentName}</b>
                    <small>
                      {t("fm.stamp.week", { season: m.season, week: m.week })}
                      {m.day !== undefined && ` ${dayShort(m.day)}`} · {td(m.tournamentName)}
                    </small>
                  </span>
                  <span className="fm-result-map">
                    {m.bestOf ? `BO${m.bestOf}` : mapName(m.mapId)}
                    <small title={m.playedLive ? undefined : `${signed(m.vrsDelta)} VRS · ${t("fm.overview.assistant")}`}>
                      {signed(m.vrsDelta)} VRS{!m.playedLive && ` · ${t("fm.overview.assistant")}`}
                    </small>
                  </span>
                  <b className="fm-result-score">
                    {m.scoreUser}–{m.scoreOpponent}
                  </b>
                  <FormMark r={m.result} />
                </a>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="fm-ov-empty">
          {w.opponent && !w.played && <FmMapRates w={w} limit={3} />}
          <p>
            {w.opponent && !w.played
              ? t("fm.overview.opener", { day: dayFull(F.MATCH_DAY), tag: w.opponent.tag })
              : t("fm.overview.noMatches")}
          </p>
          <a className="fm-outline" href={w.opponent ? fmHref("sala", RIVAL) : "#carreira/calendario"}>
            {w.opponent ? t("fm.overview.study", { tag: w.opponent.tag }) : t("inbox.verCalendario")}
          </a>
        </div>
      )}
    </section>
  );
}
