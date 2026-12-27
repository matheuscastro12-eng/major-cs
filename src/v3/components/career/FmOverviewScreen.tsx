import { useState } from "react";
import { t, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { PortalWorld } from "../portal/worlds";
import { useCloud } from "../account/cloud";
import OfferCard, { CloudLink, OfferPlate } from "../account/OfferCard";
import SupportCard from "../invite/SupportCard";
import StartCard from "./start/StartCard";
import { DayLog } from "./FmAdvanceStrip";
import FmHltvLeaders from "./FmHltvLeaders";
import FmLineup from "./FmLineup";
import { FormMark } from "./FormMark";
import FmNews from "./FmNews";
import FmPriorityInbox from "./FmPriorityInbox";
import FmResults from "./FmResults";
import { placeName } from "./base/baseText";
import { BASE, fmHref, REST, RIVAL } from "./fmRoutes";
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
    case "UPSET": {
      const view = F.upsetView(s)!,
        early = F.getDayContext(s).day < F.MATCH_DAY;
      // Os dois números são do dia do jogo: o plano não leva o crédito do treino que já está marcado.
      return { note: t(early ? "upset.tipSaturday" : "upset.tip", { tag: view.opponent.tag, now: Math.round(view.base * 100), pct: F.upsetSum(view, view.offers[0]).total }), href: fmHref("pre-jogo", F.getDayContext(s).fixture?.key ?? ""), verb: t("upset.tipGo") };
    }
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

/**
 * Ao lado do título, a sugestão. Com os dias correndo ela fica: o que cada um trouxe sai na barra, embaixo da data. O tempo parou
 * num assunto com a página aberta: a linha espera a tela mudar, e nada pula embaixo do dedo.
 */
function Tip({ s, w }: { s: F.FmCareerState; w: FmWeek }) {
  const now = tipFor(s, w),
    held = F.getAdvanceStops(s).length > 0,
    [last, keep] = useState(now);
  if (!held && last?.note !== now?.note) keep(now);
  const tip = held ? last : now;
  return tip && (
    <div className="fm-day-line">
      <p>{tip.note}</p>
      <a className="fm-outline" href={tip.href}>{tip.verb}</a>
    </div>
  );
}

/** Onde a carreira está gravada agora. Quando a gravação falha, quem fala é o aviso no alto da página. */
export function SavedLine() {
  const { t } = useI18n(),
    phase = useCloud((c) => c.views.manager.phase);
  return <p className="fm-note">{t(phase === "saved" ? "fm.saved.account" : phase === "waiting" || phase === "sending" ? "fm.saved.going" : "fm.saved.here")} {(phase === "off" || phase === "none") && <CloudLink />}</p>;
}

/** Início do Manager: onde o clube está, quem precisa de atenção e o que espera resposta. */
export default function FmOverviewScreen({
  s,
  set,
  w,
  world,
  saved = false,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  world: PortalWorld;
  /** A última mudança já está gravada. */
  saved?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="fm-overview">
      <div className="fm-ov-title">
        <h1 data-fm-focus tabIndex={-1}>{t("fm.overview.title")}</h1>
        <Tip s={s} w={w} />
        {F.getDiary(s).log.length > 0 && <DayLog s={s} />}
        <a className="fm-textlink fm-ov-base" href={BASE}>{t("sede.short", { place: placeName(s, F.baseOf(s).city) })}</a>
        <span className="fm-ov-form" title={t("fm.overview.formHelp")}>
          {t("roster.forma")}
          <span className="fm-formline" role="group" aria-label={t("inbox.formaRecenteMaisRecenteADireita")}>
            {formSlots(w.club.form).map((r, i) => (
              <FormMark key={i} r={r} />
            ))}
          </span>
        </span>
        <OfferPlate s={s} chip />
      </div>
      <StartCard s={s} set={set} />
      <OfferCard s={s} src="v3-visao" />
      <SupportCard s={s} />
      <div className="fm-ov-grid">
        <FmTournamentSummary s={s} set={set} w={w} />
        <FmPriorityInbox s={s} />
        <FmNews world={world} />
        <FmLineup s={s} w={w} />
        <FmResults s={s} w={w} />
        <FmHltvLeaders world={world} />
      </div>
      {saved && <SavedLine />}
    </div>
  );
}
