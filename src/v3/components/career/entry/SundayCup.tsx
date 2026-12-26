// Domingo de quem caiu no sábado: a copa online de hoje, com os titulares ou com o banco em campo. Sem resposta, o time descansa.
import { useMemo } from "react";
import * as F from "../../../engine/career/fmCareer";
import { formatPercent, td, useI18n } from "../../../i18n";
import Portrait from "../../PlayerJerseyPortrait";
import { signed } from "../fmText";
import { cash } from "../spotText";
import Field from "./Field";
import "./entry.css";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void };

/** A copa de hoje e o que esperar dela com cada um dos times: o de sempre e, com reserva no elenco, o do banco. */
function readSunday(s: F.FmCareerState) {
  const offer = F.sundayCup(s),
    fives = offer && !offer.shut ? [s, ...(offer.subs.length ? [F.fielded(s, offer)] : [])] : [];
  return { offer, teams: fives.map((team) => ({ team, read: F.forecastSunday(team, offer!.event) })) };
}

export default function SundayCup({ s, set }: Props) {
  const { t } = useI18n(),
    { offer, teams } = useMemo(() => readSunday(s), [s]);
  if (!offer) return null;
  const { event, subs, shut } = offer;
  if (shut) return <p className="en-sunday-shut">{t("entry.sunday.shut", { event: td(event.name), week: shut, count: F.DIP_WEEKS })}</p>;
  return (
    <section className="en-sunday" aria-labelledby="en-sunday">
      <h2 id="en-sunday">{t("entry.sunday.ask", { event: td(event.name) })}</h2>
      <p>
        {t("entry.sunday.rest")}
        {!F.deskLock(s) && " " + t("entry.sunday.market")}
      </p>
      <Field s={s} read={teams[0].read} />
      <ul>
        {teams.map(({ team, read }, i) => (
          <Team key={i} s={team} read={read} subs={i ? subs : []} was={s} onPlay={() => set(F.playSundayCup(s, i > 0))} />
        ))}
      </ul>
    </section>
  );
}

/** Um dos dois times que poderiam ir a campo: os cinco, o que esperar da copa e o que o reserva leva dela. */
function Team({ s, was, read, subs, onPlay }: { s: F.FmCareerState; was: F.FmCareerState; read: F.EventForecast; subs: F.SundaySub[]; onPlay: () => void }) {
  const { t } = useI18n(),
    id = `en-sun-${subs.length ? "banco" : "cinco"}`,
    inside = new Set(subs.map((x) => x.in.id)),
    blocks = F.weekBlocks(s).map((d) => d.block),
    odds = (state: F.FmCareerState, playerId: string) => F.growthOdds(state, F.getUserClub(state).players.find((p) => p.id === playerId)!, blocks).chance;
  return (
    <li className="en-act">
      <button className="fm-outline" aria-describedby={id} onClick={onPlay}>{t(subs.length ? "entry.sunday.bench" : "entry.sunday.five")}</button>
      <ul className="en-five" aria-label={F.orderedStarters(s).map((p) => p.nick).join(", ")}>
        {F.orderedStarters(s).map((p) => (
          <li key={p.id} data-in={inside.has(p.id) || undefined} aria-hidden="true">
            <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
            <small>{p.nick}</small>
          </li>
        ))}
      </ul>
      <dl id={id}>
        <div><dt>{t("entry.col.title")}</dt><dd>{formatPercent(read.title)}</dd><dd className="en-more">{cash(read.titlePrizeK)}</dd></div>
        <div><dt>{t("entry.col.early")}</dt><dd>{formatPercent(read.early)}</dd><dd className="en-more">{t(`entry.exit.${read.exit}`)}</dd></div>
        <div>
          <dt>{t("entry.col.points")}</dt>
          <dd>{t("entry.range", { low: signed(Math.round(read.earlyPoints)), high: signed(Math.round(read.titlePoints)) })}</dd>
          <dd className="en-more">{t("entry.series", { win: signed(read.series.win), loss: signed(read.series.loss) })}</dd>
        </div>
        <div><dt>{t("entry.col.fatigue")}</dt><dd>{signed(Math.round(read.mean.fatigue))}</dd></div>
      </dl>
      {subs.map((x) => (
        <p key={x.in.id}>
          {t("entry.sunday.sub", { in: x.in.nick, out: x.out.nick })}
          {x.in.overall < x.in.potential && " " + t("entry.sunday.grow", { nick: x.in.nick, from: formatPercent(odds(was, x.in.id)), to: formatPercent(odds(s, x.in.id)) })}
        </p>
      ))}
    </li>
  );
}
