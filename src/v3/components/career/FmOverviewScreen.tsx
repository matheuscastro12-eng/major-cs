import { t, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { PortalWorld } from "../portal/worlds";
import type { AdvanceView } from "./advanceController";
import { DayLog, DayNotes } from "./FmAdvanceStrip";
import FmHltvLeaders from "./FmHltvLeaders";
import FmLineup from "./FmLineup";
import { FormMark } from "./FormMark";
import FmPriorityInbox from "./FmPriorityInbox";
import FmResults from "./FmResults";
import { fmHref, REST, RIVAL } from "./fmRoutes";
import FmTournamentSummary from "./FmTournamentSummary";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { formSlots, suggestionFor } from "./overview";
import "./overview.css";

/** Com tempo livre, o que vale fazer agora. O jogo, a decisão e o resultado já estão no comando da barra, na caixa e no torneio. */
function tipFor(s: F.FmCareerState, w: FmWeek): { note: string; href: string; verb: string } | null {
  if (F.getAdvanceStops(s).length) return null;
  const map = mapName(w.mapId);
  switch (suggestionFor(s, w.fatigue)) {
    case "REST":
      return { note: t("fm.overview.tired"), href: fmHref("staff", REST), verb: t("fm.overview.planRest") };
    case "VETO":
      return { note: t("fm.overview.vetoLeft"), href: fmHref("tatica", w.mapId, "veto"), verb: t("fm.match.finishVeto") };
    case "TRAIN":
      return { note: t("fm.overview.agenda", { map }), href: fmHref("tatica", w.mapId, "treino"), verb: t("fm.overview.prepareMap", { map }) };
    case "STUDY":
      return { note: t("fm.overview.ready"), href: fmHref("sala", RIVAL), verb: t("fm.overview.study", { tag: w.opponent?.tag ?? "" }) };
    case "PAUSE":
      return F.canRunSchedule(s) ? { note: t("fm.overview.noFixture"), href: fmHref("tatica", w.mapId, "treino"), verb: t("inbox.planejarTreino") } : null;
    default:
      return null;
  }
}

/** Ao lado do título: os dias que estão passando ou a sugestão. */
function DayLine({ s, w, view }: { s: F.FmCareerState; w: FmWeek; view: AdvanceView }) {
  const { t } = useI18n(),
    halted = view.halt === "PAUSED" || view.halt === "LIMIT";
  if (view.running || (halted && view.days > 0))
    return (
      <div className="fm-day-line">
        <DayNotes s={s} view={view} limit={2} />
        {!view.running && !view.notes.length && <p>{t("fm.advance.noNews")}</p>}
      </div>
    );
  const tip = tipFor(s, w);
  return tip && (
    <div className="fm-day-line">
      <p>{tip.note}</p>
      <a className="fm-outline" href={tip.href}>{tip.verb}</a>
    </div>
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
        <DayLine s={s} w={w} view={view} />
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
