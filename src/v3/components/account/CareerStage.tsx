// O palco de quem parou na trava: o campeonato que vem e a carreira que segue até ele. Só entra o que o save tem.
import { useMemo } from "react";
import * as F from "../../engine/career/fmCareer";
import { td, useI18n } from "../../i18n";
import { placeText } from "../career/fmText";
import { nextEvent } from "../career/nextEvent";
import Portrait from "../PlayerJerseyPortrait";
import { cupsPlayed } from "./gate";
import { PLANS } from "./plan";
import SaveFace from "./SaveFace";
import { managerCard } from "./slots";

/** O jogo que está marcado, ou o próximo evento do calendário. */
function waiting(s: F.FmCareerState): { name: string; season: number; week: number } | null {
  const { fixture, record } = F.getDayContext(s);
  if (fixture && !record) return { name: fixture.tournamentName, season: s.season, week: s.week };
  const next = nextEvent(s);
  return next && { name: next.event.name, season: next.season, week: next.week };
}

export default function CareerStage({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    next = useMemo(() => waiting(s), [s]),
    runs = cupsPlayed(s).slice(0, PLANS.free.cups).flatMap((r) => F.getCompetitionView(s, r.id) ?? []),
    wins = s.matchHistory.filter((m) => m.result === "V").length,
    titles = F.careerTitles(s);
  return (
    <aside className="enter-stage" data-career aria-label={t("gate.stage", { club: club.name })}>
      {next && (
        <div className="stage-next">
          <p>{t("gate.next")}</p>
          <h2>{td(next.name)}</h2>
          <p>{t("gate.when", { season: next.season, week: next.week })}</p>
        </div>
      )}
      <div className="stage-career">
        <SaveFace slot="manager" card={managerCard(s)} />
        <dl className="stage-facts">
          {s.matchHistory.length > 0 && <div><dt>{t("balanco.series")}</dt><dd>{t("hub.recorde", { wins, losses: s.matchHistory.length - wins })}</dd></div>}
          <div><dt>{t("saves.rank")}</dt><dd>#{club.vrsRank}</dd></div>
          {titles > 0 && <div><dt>{t("saves.titles")}</dt><dd>{titles}</dd></div>}
        </dl>
        <ul className="stage-five">
          {F.orderedStarters(s).map((p) => (
            <li key={p.id}><Portrait nick={p.nick} playerId={p.id} displayClubId={club.id} clubs={s.clubs} /><b>{p.nick}</b></li>
          ))}
        </ul>
        {!!runs.length && (
          <dl className="stage-runs" aria-label={t("saves.gateRuns")}>
            {runs.map((v) => (
              <div key={v.id}><dt>{td(v.name)}</dt><dd>{v.status === "CHAMPION" ? t("stage.champions") : v.status === "RUNNER_UP" ? t("fm.status.runnerUp") : v.place ? placeText(v.place) : "—"}</dd></div>
            ))}
          </dl>
        )}
      </div>
    </aside>
  );
}
