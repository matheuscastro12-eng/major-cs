import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import FmDuel, { MapScene } from "./FmDuel";
import { roundsOf, slotName } from "./bracket";
import { fmHref } from "./fmRoutes";
import { dayShort, signed, stakes } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { nextWindow } from "./overview";
import { statusText } from "./statusText";

/** Challengers — Legends — Título, com o ponto em que a campanha está. */
function MajorPath({ v }: { v: FmCompetitionView }) {
  const { t } = useI18n();
  const legends = v.tournament.majorStage === "LEGENDS",
    at = v.status === "CHAMPION" ? 2 : legends || v.status === "QUALIFIED" ? 1 : 0,
    out = v.status === "ELIMINATED" || v.status === "RUNNER_UP";
  return (
    <ol className="fm-milestones" data-out={out || undefined}>
      {["Challengers", "Legends", t("fm.bracket.title")].map((label, i) => (
        <li key={label} aria-current={i === at ? "step" : undefined} data-past={i < at || undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** Dois ramos curtos até a final, só com classificados reais. */
function ShortBracket({ s, v }: { s: F.FmCareerState; v: FmCompetitionView }) {
  const { t } = useI18n();
  const [a, b] = roundsOf(v, "SF"),
    [final] = roundsOf(v, "F");
  if (!a || !b || !final) return <MajorPath v={v} />;
  const branch = (n: typeof a) => (
    <span>
      {([0, 1] as const).map((i) => (
        <b key={i} data-won={(!!n.winnerId && n.slots[i] === n.winnerId) || undefined} data-mine={n.slots[i] === s.userClubId || undefined}>
          {slotName(s, v, n, i)}
        </b>
      ))}
    </span>
  );
  return (
    <div className="fm-short-bracket">
      {branch(a)}
      <strong>
        {t("fm.bracket.final")}
        <small>{final.winnerId ? t("fm.bracket.won", { name: s.clubs.find((c) => c.id === final.winnerId)?.tag ?? "—" }) : t("fm.bracket.toTitle.one")}</small>
      </strong>
      {branch(b)}
    </div>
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
    status = v.status === "UPCOMING" ? "" : statusText(v.status);
  return (
    <section className="fm-ov-cup" aria-labelledby="fm-cup-title">
      <div className="fm-match-stage">
        <MapScene mapId={w.mapId} />
      <div className="fm-ov-head">
        <h2 id="fm-cup-title">{v.format === "WEEK" ? td(v.tournament.name) : v.name}</h2>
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
        {v.format === "MAJOR" ? v.phase === "ENTRY" || v.status === "QUALIFIED" || v.status === "ELIMINATED" ? <MajorPath v={v} /> : <ShortBracket s={s} v={v} /> : v.format === "LEGACY" ? <MajorPath v={v} /> : null}
        <p>
          {record ? (
            <>
              {status && <b>{status}. </b>}
              {t("fm.overview.vrs", { delta: signed(record.vrsDelta) })}
              {v.record && ` · ${v.record.wins}–${v.record.losses}`}
            </>
          ) : (
            <>
              {v.format === "WEEK" && <b>{t("fm.overview.weekRound")}. </b>}
              {stakes(s)}
              {v.tournament.majorStage === "CHALLENGERS" && ` ${t("fm.bracket.toTitle.other", { count: 2 })}.`}
            </>
          )}
        </p>
      </div>
    </section>
  );
}
