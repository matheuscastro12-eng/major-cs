import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { MAJOR_FIELD } from "../../data/tournaments";
import { CampaignLine } from "./Balance";
import FmDuel, { MapScene } from "./FmDuel";
import EventPath from "./EventPath";
import { fmHref } from "./fmRoutes";
import { dayShort, stakes } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { nextWindow } from "./overview";
import { cardName } from "./prepText";
import SpotNote from "./SpotNote";
import { spotLines } from "./spotText";
import { statusText } from "./statusText";

/** Na reta final do corte do Major: onde o clube está em relação à linha. */
function CutNote({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const cut = F.cutLine(s, s.week) ?? F.cutLine(s, s.week + 1);
  return cut && (
    <p className="fm-cup-cut">
      <a href={fmHref("torneio", cut.id)}>
        {t(cut.inside ? "cut.lineIn" : "cut.lineOut", { name: td(cut.name), week: cut.week, rank: cut.rank, points: cut.points, last: MAJOR_FIELD })}
      </a>
    </p>
  );
}

/** Onde o clube está, contra quem joga e o que muda se ganhar. */
export default function FmTournamentSummary({ s, w }: { s: F.FmCareerState; w: FmWeek }) {
  const { t } = useI18n();
  const id = F.currentCompetitionId(s),
    v = id ? F.getCompetitionView(s, id) : null,
    { fixture, record } = w.context;
  if (!id || !v || !fixture) {
    const next = nextWindow(s),
      last = s.matchHistory[0];
    return (
      <section className="fm-ov-cup" aria-labelledby="fm-cup-title">
        <div className="fm-ov-head">
          <h2 id="fm-cup-title">{t(w.context.phase === "PAUSE" ? "career.pausaNoCircuito" : "fm.overview.noFixture")}</h2>
          <a href="#carreira/calendario">{t("career.calendario")}</a>
        </div>
        <div className="fm-ov-empty">
          {next && <p>{t("fm.overview.window", { name: next.event.name, week: next.week })}</p>}
          <SpotNote lines={spotLines(s).slice(0, 1)} />
          <CutNote s={s} />
          {last && (
            <a className="fm-outline" href={fmHref("resultado", last.id)}>
              {t("fm.overview.report")}
            </a>
          )}
        </div>
      </section>
    );
  }
  const map = mapName(w.mapId),
    status = v.status === "UPCOMING" ? "" : statusText(v.status),
    run = record && F.campaignOf(s, record.competitionId ?? record.tournamentId),
    // O preparo que mais ajudou no jogo, com casos bastantes para dizer alguma coisa.
    paid = record?.prep?.find((r) => r.total >= F.FEW_CASES && r.pp > 0);
  return (
    <section className="fm-ov-cup" aria-labelledby="fm-cup-title">
      <div className="fm-match-stage">
        <MapScene mapId={w.mapId} />
      <div className="fm-ov-head">
        <h2 id="fm-cup-title">{td(v.name)}</h2>
        <a href={fmHref("torneio", id)}>{t("fm.overview.seeTournament")}</a>
      </div>
      <p className="fm-cup-where">
        {w.venue && <b className="fm-venue-name">{td(w.venue.arena)}</b>}
        {w.venue && ` · ${td(w.venue.city)}`} · {dayShort(record?.day ?? F.MATCH_DAY)} ·{" "}
        {w.mapConfirmed ? map : t("fm.match.predicted", { map })}
      </p>
      <FmDuel s={s} opponentId={fixture.opponentId} opponentName={record?.opponentName} ranks>
        {record && (
          <b className="fm-duel-score" data-result={record.result}>
            {record.scoreUser}–{record.scoreOpponent}
          </b>
        )}
      </FmDuel>
        {!record && w.chance !== null && (
          <div className="fm-estimate">
            <b>{w.chance}%</b>
            <span>{t("fm.match.estimate")}</span>
            <b>{100 - w.chance}%</b>
            <progress value={w.chance} max={100} aria-label={t("fm.match.estimate") + " · " + w.club.tag} />
          </div>
        )}
      </div>
      <div className="fm-cup-foot">
        {v.hasBracket && <EventPath s={s} v={v} compact />}
        <p>
          {record ? (
            <>
              {status && <b>{status}. </b>}
              {run && <CampaignLine c={run} />}
            </>
          ) : (
            stakes(s)
          )}
        </p>
        <SpotNote lines={spotLines(s).slice(0, 1)} />
        <CutNote s={s} />
        {record && paid && (
          <a className="fm-cup-paid" href={fmHref("resultado", record.id)}>{t("prep.fired.line", { name: cardName(paid), won: paid.won, total: paid.total })}</a>
        )}
      </div>
    </section>
  );
}
