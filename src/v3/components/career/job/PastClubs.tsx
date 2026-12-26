// Os clubes por onde o técnico já passou: o que fez em cada um, da passagem mais recente à mais antiga.
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { Logo } from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import "./job.css";

export default function PastClubs({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  if (!s.past?.length) return null;
  return (
    <section className="job-past">
      <h2>{t("job.past")}</h2>
      <ol>
        {s.past.map((x) => (
          <li key={x.from}>
            <a href={fmHref("hltv", "time", x.clubId)}><Logo id={x.clubId} clubs={s.clubs} /> <b>{x.name}</b></a>
            <span>{t("job.stint", { weeks: x.to - x.from, wins: x.wins, series: x.series })}</span>
            <span>#{x.fromRank} → #{x.toRank}</span>
            {x.titles.length > 0 && <span>{x.titles.map((name) => td(name)).join(", ")}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
