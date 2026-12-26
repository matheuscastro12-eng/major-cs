// A inscrição de uma semana que ainda vem: um quadro por evento aberto, com quem joga, até onde dá para ir e o que isso custa. O padrão já vem marcado.
import { useMemo, useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { formatPercent, td, useI18n } from "../../../i18n";
import { VENUE_THEMES } from "../../../data/tournaments";
import Portrait from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { placeText, signed } from "../fmText";
import { aheadSpot, cash } from "../spotText";
import { adviceText, homeText, signedCash } from "./entryText";
import Field from "./Field";
import "./entry.css";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void; entry: F.WeekEntry };
interface Reads { events: (F.EventForecast | null)[]; usual: F.EventForecast; home: F.HomeForecast; best: number | null }

export default function EntryChoice({ s, set, entry }: Props) {
  const { t } = useI18n(),
    { season, week, options, pending } = entry,
    [touched, touch] = useState(0),
    reads = useMemo((): Reads => {
      const events = options.map((o) => (o.event ? F.forecastEvent(s, o.event, { season, week }) : null)),
        usual = events[0]!;
      return { events, usual, home: F.forecastHome(s, usual), best: F.bestUse(events.map((read, i) => (options[i].shut ? undefined : read))) };
    }, [s, options, season, week]);
  function choose(event: F.EntryOption["event"]) {
    const next = F.chooseEntry(s, week, event?.id ?? null);
    if (next === s) return;
    set(next);
    touch(week);
  }
  return (
    <div className="en" role="group" aria-labelledby="en-ask">
      <h3 id="en-ask">{t("entry.ask")}</h3>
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
          <Option key={o.event?.id ?? "casa"} s={s} option={o} read={reads.events[i]} reads={reads} best={reads.best === i} week={week} fresh={touched === week} onPick={() => choose(o.event)} />
        ))}
      </ul>
    </div>
  );
}

function Option({ s, option, read, reads: { usual, home }, best, week, fresh, onPick }: {
  s: F.FmCareerState; option: F.EntryOption; read: F.EventForecast | null; reads: Reads; best: boolean; week: number; fresh: boolean; onPick: () => void;
}) {
  const { t } = useI18n(),
    { event, chosen } = option,
    id = `en-${event?.id ?? "casa"}`,
    swapped = chosen && !option.usual,
    // Uma fala por quadro: para que ele serve, ou o que a troca tem de fora do comum.
    voice = best ? { ...F.entryVoice(s), text: t(event ? "entry.use.CLIMB" : "entry.use.HOME", { points: signed(Math.round(read?.mean.points ?? 0)) }) } : null,
    advice = !voice && swapped ? F.entryAdvice(s, option, read) : null,
    said = voice ?? (advice && { ...advice, text: adviceText(advice, week) }),
    venue = event && VENUE_THEMES[event.venue],
    // De onde veio o lugar nele, quem levou, ou o que o título abre.
    door = option.shut ? t("entry.shut", { week: option.shut, count: F.DIP_WEEKS }) : event && aheadSpot(s, event, true),
    toll = event ? null : F.homeToll(s, week),
    held = F.heldSpots(s).find((x) => x.spot.season === s.season && x.spot.week === week),
    seat = swapped && held?.event.id !== event?.id ? held : undefined;
  return (
    <li className="en-option" data-chosen={chosen || undefined} data-home={!event || undefined} data-shut={option.shut ? true : undefined}>
      {!event && <span className="en-or">{t("entry.or")}</span>}
      <button aria-pressed={chosen} aria-describedby={option.shut ? `${id}-porta` : `${id}-faz`} disabled={!!option.shut} onClick={onPick}>{event ? td(event.name) : t("entry.home")}</button>
      {event && venue && (
        <small>
          {event.lan ? `${td(venue.arena)}, ${td(venue.city)}` : t("landing.online")} · Tier {event.tier}
          {" · "}<a href={fmHref("torneio", F.competitionIdOf(s.season, event))}>{t("fm.overview.seeTournament")}</a>
          {option.usual && <b>{t("entry.usual")}</b>}
        </small>
      )}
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
              <dd className="en-more">{t(`entry.exit.${read.exit}`)}</dd>
            </div>
            <div>
              <dt>{t("entry.col.likely")}</dt>
              <dd>{placeText(read.likely.place)} <small>{cash(read.likely.prizeK)}</small></dd>
              {read.likely.place[1] > 1 && <dd className="en-more">{t("entry.cup", { prize: cash(read.titlePrizeK) })}</dd>}
            </div>
            <div>
              <dt>{t("entry.col.points")}</dt>
              <dd>{t("entry.range", { low: signed(Math.round(read.earlyPoints)), high: signed(Math.round(read.titlePoints)) })}</dd>
              <dd className="en-more">{t("entry.series", { win: signed(read.series.win), loss: signed(read.series.loss) })}</dd>
            </div>
            <div>
              <dt>{t("entry.col.fatigue")}</dt>
              <dd>{signed(Math.round(read.mean.fatigue))}</dd>
            </div>
          </dl>
          {door && <p className="en-door" id={`${id}-porta`}>{door}</p>}
        </>
      ) : (
        <p className="en-door" id={`${id}-faz`}>
          {homeText(home)}{" "}
          {t("entry.homeMiss", { event: td(usual.event.name), prize: cash(usual.mean.prizeK), points: signed(Math.round(usual.mean.points)) })}
          {!!toll?.loss && " " + t("entry.toll", { count: toll.count, weeks: F.HOME_HABIT.weeks, loss: toll.loss })}
        </p>
      )}
      {(swapped || said) && (
        <div className="en-answer" data-fresh={(swapped && fresh) || undefined} role={swapped ? "status" : undefined}>
          {swapped && (
            <dl>
              <dt>{t("entry.instead", { event: td(usual.event.name) })}</dt>
              <Change label={t("entry.prize")} value={(read?.mean.prizeK ?? 0) - usual.mean.prizeK} text={signedCash} />
              <Change label={t("entry.col.points")} value={Math.round(read?.mean.points ?? 0) - Math.round(usual.mean.points)} text={signed} />
              <Change label={t("entry.col.fatigue")} value={Math.round(read?.mean.fatigue ?? home.fatigue) - Math.round(usual.mean.fatigue)} text={signed} worse />
              {!event && <Change label={t("entry.col.lift")} value={Math.round(home.lift * 100)} text={signed} />}
            </dl>
          )}
          {seat && <p>{t(F.spotFeeK(seat.event) ? "entry.seatLost" : "entry.seatOnly", { event: td(seat.event.name), fee: cash(F.spotFeeK(seat.event)) })}</p>}
          {said && (
            <p className="en-said">
              {said.playerId && <Portrait nick={said.name} playerId={said.playerId} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />}
              <span><b>{td(said.name)}</b> {said.text}</span>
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
