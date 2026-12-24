import { td, useI18n } from "../../i18n";
import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import type { PortalWorld } from "../portal/worlds";
import type { AdvanceView } from "./advanceController";
import { CampaignLine } from "./Balance";
import { StopLine } from "./FmDecisionFocus";
import { DayLog, DayNotes } from "./FmAdvanceStrip";
import FmHltvLeaders from "./FmHltvLeaders";
import FmLineup from "./FmLineup";
import { FormMark } from "./FormMark";
import FmPriorityInbox from "./FmPriorityInbox";
import FmResults from "./FmResults";
import { fmHref, RIVAL, stopHref } from "./fmRoutes";
import FmTournamentSummary from "./FmTournamentSummary";
import { dayFull, signed, stopDetail, stopTitle } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { formSlots, nextWindow, openPressMail, suggestionFor } from "./overview";

/** Faixa Hoje: o motivo da parada, os dias que passaram ou o que cabe fazer agora. */
function Today({ s, w, view }: { s: F.FmCareerState; w: FmWeek; view: AdvanceView }) {
  const { t } = useI18n();
  const stops = F.getAdvanceStops(s),
    [stop] = stops,
    tag = w.opponent?.tag ?? "",
    map = mapName(w.mapId);
  if (view.running || (!stop && (view.halt === "PAUSED" || view.halt === "LIMIT")))
    return (
      <>
        <div>
          <b>{view.running ? t("fm.overview.today") : t("fm.advance.resume", { day: dayFull(w.context.day) })}</b>
          <DayNotes s={s} view={view} limit={2} />
          {!view.notes.length && <p>{view.running ? "" : t("fm.advance.noNews")}</p>}
        </div>
      </>
    );
  if (stop) {
    const play = stop.kind === "FIXTURE";
    return (
      <>
        <div>
          {play ? <small>{t("fm.overview.today")}</small> : <StopLine s={s} stops={stops} stop={stop} halted={view.halt === "STOP"} />}
          <b>{play ? t("fm.overview.matchToday", { tag }) : stopTitle(s, stop)}</b>
          <p>{stopDetail(s, stop)}</p>
        </div>
        <a className="fm-outline" href={stopHref(s, stop)}>
          {t(play ? "fm.match.preview" : "fm.advance.resolve")}
        </a>
      </>
    );
  }
  const kind = suggestionFor(s, w.fatigue),
    next = kind === "PAUSE" ? nextWindow(s) : null,
    last = w.context.record,
    run = last ? F.campaignOf(s, last.competitionId ?? last.tournamentId) : null,
    press = kind === "RESULT" ? openPressMail(s) : undefined,
    fixtureLine = t(s.matchHistory.length ? "fm.overview.nextMatch" : "fm.overview.opener", { day: dayFull(F.MATCH_DAY), tag }),
    canTrain = F.canRunSchedule(s),
    row: { title: string; note: ReactNode; href: string; verb: string } =
      kind === "RESULT" && last
        ? {
            title: run && F.isTitle(run) ? t("week.champion", { name: td(run.name) })
              : t(last.result === "V" ? "fm.note.won" : "fm.note.lost", { score: `${last.scoreUser}–${last.scoreOpponent}`, name: last.opponentName }),
            note: run ? <CampaignLine c={run} /> : t("fm.overview.vrs", { delta: signed(last.vrsDelta) }),
            href: press ? fmHref("inbox", press.id) : fmHref("resultado", last.id),
            verb: t(press ? "fm.overview.press" : "fm.overview.report"),
          }
        : kind === "REST"
          ? { title: fixtureLine, note: t("fm.overview.tired"), href: "#carreira/staff", verb: t("fm.overview.planRest") }
          : kind === "VETO"
            ? { title: fixtureLine, note: t("fm.overview.vetoLeft"), href: fmHref("tatica", w.mapId, "veto"), verb: t("fm.match.finishVeto") }
            : kind === "TRAIN"
              ? { title: fixtureLine, note: t("fm.overview.agenda", { map }), href: fmHref("tatica", w.mapId, "treino"), verb: t("fm.overview.prepareMap", { map }) }
              : kind === "STUDY"
                ? { title: fixtureLine, note: t("fm.overview.ready"), href: fmHref("sala", RIVAL), verb: t("fm.overview.study", { tag }) }
                : {
                    title: t("fm.overview.noFixture"),
                    note: next ? t("fm.overview.window", { name: next.event.name, week: next.week }) : "",
                    href: canTrain ? fmHref("tatica", w.mapId, "treino") : "#carreira/calendario",
                    verb: canTrain ? t("inbox.planejarTreino") : t("career.verAgenda"),
                  };
  return (
    <>
      <div>
        <small>{t("fm.overview.today")}</small>
        <b>{row.title}</b>
        <p>
          {row.note} {kind !== "RESULT" && <span className="fm-hint">{t("fm.advance.hint")}</span>}
        </p>
      </div>
      <a className="fm-outline" href={row.href}>
        {row.verb}
      </a>
    </>
  );
}

/** Início do Manager: onde o clube está, quem precisa de atenção e o que espera resposta. */
export default function FmOverviewScreen({
  s,
  w,
  world,
  view,
}: {
  s: F.FmCareerState;
  w: FmWeek;
  world: PortalWorld;
  view: AdvanceView;
}) {
  const { t } = useI18n();
  return (
    <div className="fm-overview">
      <div className="fm-ov-title">
        <h1 data-fm-focus tabIndex={-1}>{t("fm.overview.title")}</h1>
        <section className="fm-today" data-active={view.running || undefined} aria-label={t("fm.overview.today")}>
          <Today s={s} w={w} view={view} />
        </section>
        {F.getDiary(s).log.length > 0 && <DayLog s={s} />}
        <span className="fm-ov-form" title={t("fm.overview.formHelp")}>
          {t("roster.forma")}
          <span className="fm-formline" role="group" aria-label={t("inbox.formaRecenteMaisRecenteADireita")}>
            {formSlots(w.club.form).map((r, i) => (
              <FormMark key={i} r={r} />
            ))}
          </span>
        </span>
      </div>
      <div className="fm-ov-grid">
        <FmTournamentSummary s={s} w={w} />
        <FmPriorityInbox s={s} />
        <FmLineup s={s} w={w} />
        <FmResults s={s} w={w} />
        <FmHltvLeaders world={world} />
      </div>
    </div>
  );
}
