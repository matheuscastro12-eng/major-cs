// A inscrição de uma semana que ainda vem: um quadro por evento aberto, com quem joga, até onde dá para ir e o que isso custa. O padrão já vem marcado.
import { useMemo, useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { formatPercent, td, useI18n } from "../../../i18n";
import { VENUE_THEMES } from "../../../data/tournaments";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { clubOf, placeText, signed } from "../fmText";
import { cash, when } from "../spotText";
import { adviceText, signedCash } from "./entryText";
import "./entry.css";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void; entry: F.WeekEntry };

export default function EntryChoice({ s, set, entry }: Props) {
  const { t } = useI18n(),
    { season, week, options, pending } = entry,
    [touched, touch] = useState(0),
    reads = useMemo(() => options.map((o) => (o.event ? F.forecastEvent(s, o.event, { season, week }) : null)), [s, options, season, week]),
    usual = reads[0]!;
  function choose(event: F.EntryOption["event"]) {
    const next = F.chooseEntry(s, week, event?.id ?? null);
    if (next === s) return;
    set(next);
    touch(week);
  }
  return (
    <div className="en" role="group" aria-labelledby="en-ask">
      <h3 id="en-ask">{t("entry.ask", { week })}</h3>
      <p>
        {t("entry.until", { week: week - 1 })}
        {pending && " " + t("entry.pending", { event: td(pending.name), week })}
      </p>
      <ul className="en-list">
        <li className="en-cols" aria-hidden="true">
          <span>{t("entry.col.title")}</span>
          <span>{t("entry.col.early")}</span>
          <span>{t("entry.col.likely")}</span>
          <span>{t("entry.col.points")}</span>
          <span>{t("entry.col.fatigue")}</span>
        </li>
        {options.map((o, i) => (
          <Option key={o.event?.id ?? "casa"} s={s} option={o} read={reads[i]} usual={usual} week={week} fresh={touched === week} onPick={() => choose(o.event)} />
        ))}
      </ul>
    </div>
  );
}

function Option({ s, option, read, usual, week, fresh, onPick }: {
  s: F.FmCareerState; option: F.EntryOption; read: F.EventForecast | null; usual: F.EventForecast; week: number; fresh: boolean; onPick: () => void;
}) {
  const { t } = useI18n(),
    { event, chosen } = option,
    id = `en-${event?.id ?? "casa"}`,
    advice = chosen ? F.entryAdvice(s, option, read) : null,
    venue = event && VENUE_THEMES[event.venue],
    opens = event && F.qualifierPrize(s, event);
  return (
    <li className="en-option" data-chosen={chosen || undefined} data-home={!event || undefined}>
      {!event && <span className="en-or">{t("entry.or")}</span>}
      <button aria-pressed={chosen} aria-describedby={`${id}-faz`} onClick={onPick}>{event ? td(event.name) : t("entry.home")}</button>
      <small>
        {event && venue && (
          <>
            {event.lan ? `${td(venue.arena)}, ${td(venue.city)}` : t("landing.online")} · Tier {event.tier}
            {" · "}<a href={fmHref("torneio", F.competitionIdOf(s.season, event))}>{t("fm.overview.seeTournament")}</a>
          </>
        )}
        {option.usual && <b>{t("entry.usual")}</b>}
      </small>
      {read ? (
        <>
          <Field s={s} read={read} />
          <dl id={`${id}-faz`}>
            <div>
              <dt>{t("entry.col.title")}</dt>
              <dd>{formatPercent(read.title)}</dd>
            </div>
            <div>
              <dt>{t("entry.col.early")}</dt>
              <dd>{formatPercent(read.early)}</dd>
            </div>
            <div>
              <dt>{t("entry.col.likely")}</dt>
              <dd>{placeText(read.likely.place)} <small>{cash(read.likely.prizeK)}</small></dd>
              <dd className="en-top">{t("entry.cup", { prize: cash(read.titlePrizeK) })}</dd>
            </div>
            <div>
              <dt>{t("entry.col.points")}</dt>
              <dd>{t("entry.range", { low: signed(Math.round(read.earlyPoints)), high: signed(Math.round(read.titlePoints)) })}</dd>
            </div>
            <div>
              <dt>{t("entry.col.fatigue")}</dt>
              <dd>{signed(Math.round(read.mean.fatigue))}</dd>
            </div>
          </dl>
          {opens && <p className="en-door">{t("spot.opens", { event: td(opens.event.name), when: when(s, opens) })}</p>}
        </>
      ) : (
        <p className="en-door" id={`${id}-faz`}>
          {t("entry.homeWork")}{" "}
          {t("entry.homeMiss", { event: td(usual.event.name), prize: cash(usual.mean.prizeK), points: signed(Math.round(usual.mean.points)) })}
        </p>
      )}
      {chosen && !option.usual && (
        <div className="en-answer" data-fresh={fresh || undefined} role="status">
          <dl>
            <dt>{t("entry.instead", { event: td(usual.event.name) })}</dt>
            <Change label={t("entry.prize")} value={(read?.mean.prizeK ?? 0) - usual.mean.prizeK} text={signedCash} />
            <Change label={t("entry.col.points")} value={Math.round(read?.mean.points ?? 0) - Math.round(usual.mean.points)} text={signed} />
            <Change label={t("entry.col.fatigue")} value={Math.round(read?.mean.fatigue ?? 0) - Math.round(usual.mean.fatigue)} text={signed} worse />
          </dl>
          {advice && (
            <p className="en-said">
              {advice.playerId && <Portrait nick={advice.name} playerId={advice.playerId} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />}
              <span><b>{td(advice.name)}</b> {adviceText(advice, week)}</span>
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/** Um número que mudou contra o padrão. `worse` = subir é ruim. */
function Change({ label, value, text, worse }: { label: string; value: number; text: (n: number) => string; worse?: boolean }) {
  const tone = Math.sign(value) * (worse ? -1 : 1);
  return (
    <dd data-tone={tone > 0 ? "up" : tone < 0 ? "down" : undefined}>
      {label} <b>{text(value)}</b>
    </dd>
  );
}

/** Os inscritos do mais forte ao mais fraco, com o clube no lugar dele. */
function Field({ s, read }: { s: F.FmCareerState; read: F.EventForecast }) {
  const { t } = useI18n(),
    above = F.seedAmong(read) - 1,
    order = [...read.rivals.slice(0, above).map((r) => r.clubId), s.userClubId, ...read.rivals.slice(above).map((r) => r.clubId)];
  return (
    <div className="en-field">
      <ol aria-hidden="true" data-size={order.length > 12 ? "many" : undefined}>
        {order.map((id) => (
          <li key={id} data-me={id === s.userClubId || undefined} title={clubOf(s, id)?.name}><Logo id={id} clubs={s.clubs} /></li>
        ))}
      </ol>
      <p>{t("entry.field", { above, below: read.rivals.length - above })}</p>
    </div>
  );
}
