import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { RealPlayer } from "../../data/realTeams";
import Portrait from "../PlayerJerseyPortrait";
import { fmHref } from "./fmRoutes";
import { decimal } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { ROLE } from "./roles";

const byRole = (list: RealPlayer[]) =>
  (["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"] as const).flatMap((role) => list.filter((p) => p.role === role));
const average = (list: RealPlayer[]) => Math.round(list.reduce((sum, p) => sum + p.overall, 0) / Math.max(1, list.length));

/** Os dois quintetos, função contra função. O número maior de cada linha é o que chama. */
export default function FmFaceOff({ s, w }: { s: F.FmCareerState; w: FmWeek }) {
  const { t } = useI18n();
  const rival = w.opponent;
  if (!rival) return null;
  const mine = F.orderedStarters(s),
    theirs = byRole(rival.players.filter((p) => p.isStarter)),
    [a, b] = [average(mine), average(theirs)],
    again = F.reunionOf(s, rival.id);
  return (
    <section className="fm-faceoff" aria-labelledby="fm-faceoff-title">
      <h2 id="fm-faceoff-title">{t("fm.pre.faceOff")}</h2>
      {again && (
        <p className="fm-face-again">
          {[again.weeks !== undefined && t("fm.reunion.weeks", { club: again.clubName, weeks: again.weeks }), again.close.length > 0 && t("fm.reunion.close", { nicks: again.close.join(", ") }),
            again.cold.length > 0 && t("fm.reunion.cold", { nicks: again.cold.join(", ") })].filter(Boolean).join(" ")}
        </p>
      )}
      <ol>
        {mine.map((p, i) => {
          const foe = theirs[i];
          return (
            <li key={p.id}>
              <Portrait nick={p.nick} playerId={p.id} displayClubId={w.club.id} clubs={s.clubs} size="sm" />
              <span className="fm-face-who">
                <a href={fmHref("elenco", p.id)}>{p.nick}</a>
                <small data-high={p.fatigue > F.TIRED || undefined}>{t("roster.fadiga")} {Math.round(p.fatigue)}</small>
              </span>
              <b data-lead={(foe && p.overall > foe.overall) || undefined} aria-label={t("fm.pre.overallOf", { nick: p.nick })}>{p.overall}</b>
              <span className="fm-face-role">{td(ROLE[p.role])}</span>
              {foe && (
                <>
                  <b data-lead={foe.overall > p.overall || undefined} aria-label={t("fm.pre.overallOf", { nick: foe.nick })}>{foe.overall}</b>
                  <span className="fm-face-who">
                    <strong>{foe.nick}</strong>
                    <small>{F.formerOf(s, foe.id) ? t("story.former") : `DRAFT5 ${decimal(foe.stats.rating, 2)}`}</small>
                  </span>
                  <Portrait nick={foe.nick} playerId={foe.id} displayClubId={rival.id} clubs={s.clubs} size="sm" />
                </>
              )}
            </li>
          );
        })}
      </ol>
      <p className="fm-face-total">
        <b data-lead={a > b || undefined}>{a}</b>
        <span>{t("fm.pre.average")}</span>
        <b data-lead={b > a || undefined}>{b}</b>
      </p>
    </section>
  );
}
