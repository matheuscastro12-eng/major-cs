import { useI18n, td } from "../../i18n";
import { useMemo, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { getActiveTournamentForWeek, getCalendarWeek, planFor, SEASON_CALENDAR, VENUE_THEMES } from "../../data/tournaments";
import { regionGate } from "./base/baseText";
import { fmHref } from "./fmRoutes";
import { mapName } from "./fmWeek";
import { DeskStrip } from "./Desk";
import { deskLine, placeText } from "./fmText";
import SpotNote from "./SpotNote";
import { entryLines, spotLines } from "./spotText";
import EntryChoice from "./entry/EntryChoice";
import { resultText, winsText } from "./entry/entryText";
import EventPath from "./EventPath";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { EventMark } from "../Marks";

/** Nomes que cabem na linha: os maiores primeiro, e quantos ficam de fora. */
const doorEvents = (names: string[]) => names.slice(0, 3).map((n) => td(n)).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");

const PLAN = { ABERTA: "desk.openWeek", SABADO: "desk.plan.SABADO", PLAYOFFS: "desk.plan.PLAYOFFS", CONTINUA: "desk.plan.CONTINUA" } as const satisfies Record<F.DeskPlan, string>;

/** Agenda da temporada. Consultar outra semana nunca avança o relógio. */
export default function FmCalendarScreen({
  s,
  set,
  focusWeek,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  focusWeek: number | null;
}) {
  const { t } = useI18n();
  const [week, pick] = useState(
    focusWeek && focusWeek >= 1 && focusWeek <= SEASON_CALENDAR.length
      ? focusWeek
      : s.week,
  );
  const cal = getCalendarWeek(week),
    pause = cal.tournaments.some((event) => event.kind === "PAUSA"),
    [door, doorWins] = useMemo(() => {
      const next = F.nextDoor(s);
      return [next, next ? winsText(s, next.points) : ""];
    }, [s]),
    { fixture, phase } = F.getDayContext(s),
    spots = new Set(F.heldSpots(s).filter(({ spot }) => spot.season === s.season).map(({ spot }) => spot.week)),
    played = s.matchHistory.filter(
      (m) => m.season === s.season && m.week === week,
    ),
    campaigns = (s.honours ?? []).filter((h) => h.place),
    titles = campaigns.filter((h) => h.place![1] === 1).length,
    active = getActiveTournamentForWeek(s),
    current = week === s.week ? F.currentCompetitionId(s) : null,
    events = [...new Set([...played.map((m) => m.competitionId), current])].flatMap((id) => {
      const v = id ? F.getCompetitionView(s, id) : null;
      return v?.hasBracket ? [v] : [];
    }),
    // Partida de save antigo, ou de edição que já saiu do arquivo.
    loose = played.filter((m) => !events.some((v) => v.id === m.competitionId)),
    when = week < s.week ? "passado" : week === s.week ? "atual" : "futuro",
    // Os eventos em que dá para se inscrever viram quadros; os outros seguem na lista, com o motivo.
    entry = F.weekEntry(s, week),
    // O canto diz onde o clube está naquela semana. O nome da semana é do circuito e fica com os torneios.
    where = when === "passado" ? cal.tournaments.find((event) => event.id === played[0]?.tournamentId) : F.likelyEvent(s, week),
    corner = where ? (where.lan ? td(VENUE_THEMES[where.venue].city) : t("landing.online")) : planFor(s, week)?.tournamentId === null ? t("entry.at.home") : "",
    outcome = resultText(s, week),
    listed = entry ? cal.tournaments.filter((event) => !entry.options.some((o) => o.event?.id === event.id)) : cal.tournaments;
  return (
    <div className="fm-calendar">
      <h1>{t("career.calendario")}</h1>
      <p className="fm-lede">{t("calendar.temporadaSemanaDeSemanasFuturasSao", { season: s.season, week: s.week, count: SEASON_CALENDAR.length })}</p>
      {door && <p className="fm-lede">{t(door.points === 1 ? "entry.doorOne" : "entry.door", { rank: door.rank, points: door.points, events: doorEvents(door.events) })} {doorWins} {t("entry.keep")}</p>}
      <SpotNote lines={spotLines(s)} />
      <div className="fm-weeks" role="group" aria-label={t("calendar.semanasDaTemporada")}>
        {SEASON_CALENDAR.map((w) => {
          const res = s.matchHistory.find(
              (m) => m.season === s.season && m.week === w.week,
            ),
            isPause = w.tournaments.some((event) => event.kind === "PAUSA"),
            major = w.tournaments.some((event) => event.kind === "MAJOR"),
            spot = spots.has(w.week),
            plan = planFor(s, w.week),
            // A semana que o técnico mudou, enquanto ela não tem resultado.
            mark = plan && (plan.tournamentId === null ? "HOME" : "SWAP"),
            // Evento terminado mostra a colocação; no meio dele, o último resultado.
            place = campaigns.find((h) => h.season === s.season && h.week === w.week)?.place;
          return (
            <button
              key={w.week}
              aria-pressed={week === w.week}
              aria-current={s.week === w.week ? "date" : undefined}
              aria-label={t("calendar.semana", { week: w.week, label: td(w.label), value: res ? `, ${res.result === "V" ? t("calendar.vitoria") : t("calendar.derrota")}` : mark ? `, ${t(`entry.mark.${mark}`)}` : spot ? `, ${t("spot.mark")}` : "" })}
              data-kind={
                isPause ? "pausa" : major ? "major" : "circuito"
              }
              data-spot={(spot && !place) || undefined}
              data-plan={mark}
              data-title={place?.[1] === 1 || undefined}
              data-result={place ? undefined : res?.result}
              onClick={() => pick(w.week)}
            >
              <b>{w.week}</b>
              <small>
                {isPause ? t("calendar.pausa") : place ? placeText(place) : mark && !res ? t(`entry.mark.${mark}`) : spot && !res ? t("spot.mark") : major ? t("calendar.major") : res ? res.result === "V" ? t("data.enum.v") : t("data.enum.d") : ""}
              </small>
            </button>
          );
        })}
      </div>
      <section className="fm-week-detail" aria-live="polite">
        <h2>{t("calendar.semana2", { week })}{" "}<small>
            {corner && `${corner} · `}{t(when === "passado" ? "calendar.passado" : when === "futuro" ? "calendar.futuro" : "calendar.atual")}
          </small>
        </h2>
        {when === "atual" ? <><p>{deskLine(s)}</p><DeskStrip s={s} /></>
          : when === "futuro" && <p>{t(PLAN[F.deskPlan(s, week)], { week: week + 1 })}</p>}
        {events.map((v) => (
          <EventPath key={v.id} s={s} v={v} next={fixture && phase !== "PLAYED" && v.id === current ? fmHref("pre-jogo", fixture.key) : undefined} />
        ))}
        {loose.map((m) => (
          <p key={m.id}>
            <b className={m.result === "V" ? "V" : "D"}>
              {m.result === "V" ? "W" : "L"}
            </b>{" "}{t("calendar.vs", { scoreUser: m.scoreUser, scoreOpponent: m.scoreOpponent, opponentName: m.opponentName, mapId: mapName(m.mapId), tournamentName: td(m.tournamentName), value: !m.playedLive && (" " + t("calendar.assistente")) })}{" "}<a href={fmHref("resultado", m.id)}>{t("fm.overview.report")}</a></p>
        ))}
        {outcome && <p className="en-outcome">{outcome}</p>}
        {entry && <EntryChoice s={s} set={set} entry={entry} />}
        {pause ? (
          <p>{t("calendar.pausaNoCircuitoSemPartidaOficial")}</p>
        ) : (
          <>
          {/* O nome da semana é do circuito, e não de onde o clube joga: fica com os torneios. */}
          <h3 className="fm-events-title">{t("calendar.events")} <small>{td(cal.label)}</small></h3>
          <ul className="fm-events">
            {listed.map((event) => {
              const second = !!event.opensAt || event.majorStage === "LEGENDS",
                mine = played.some((m) => m.tournamentId === event.id) || (when === "atual" && active?.id === event.id),
                ok = when === "futuro" ? F.entryBar(s, event) === null : mine,
                id = F.competitionIdOf(s.season, event),
                // Semana de playoffs de um evento em que o clube já caiu.
                out = !mine && second && when !== "futuro" && F.getCompetitionView(s, id)?.status === "ELIMINATED",
                venue = VENUE_THEMES[event.venue],
                gate = when === "futuro" ? regionGate(s, event) : null;
              return (
                <li key={event.id} data-eligible={ok || undefined}>
                  <EventMark name={event.name} />
                  <b><a href={fmHref("torneio", id)}>{event.name}</a></b>
                  <small>{[second ? t("fm.bracket.playoffs") : "", event.lan ? `${td(venue.arena)}, ${td(venue.city)}` : t("landing.online"), `Tier ${event.tier}`].filter(Boolean).join(" · ")}</small>
                  <span>
                    {mine ? <b>{t("fm.bracket.campaign")}</b>
                      : out ? t("fm.status.eliminated")
                      : gate ? <><span>{gate.text}</span>{gate.href && <a href={gate.href}>{t("sede.hintLink")}</a>}</>
                      : when === "futuro" ? entryLines(s, event, week).map((x) => <span key={x}>{x}</span>) : ""}
                  </span>
                </li>
              );
            })}
          </ul>
          </>
        )}
      </section>
      <section>
        <h2>{t("cup.trophies")} {titles > 0 && <small>{t("cup.titles", { count: titles })}</small>}</h2>
        {campaigns.length ? (
          <ol className="cup-past">
            {campaigns.slice(0, 8).map((h) => (
              <li key={h.id} data-mine={h.place![1] === 1 || undefined}>
                <strong>{placeText(h.place!)}</strong>
                <ClubLink id={h.championId} clubs={s.clubs} crest><Logo id={h.championId} clubs={s.clubs} /></ClubLink>
                <a href={fmHref("torneio", h.id)}><b>{td(h.name)}</b></a>
                <small>{t("calendar.semana2", { week: h.week })} · {t("fm.overview.seasonBasis")} {h.season}</small>
              </li>
            ))}
          </ol>
        ) : (
          <p>{t("cup.noCampaign")}</p>
        )}
      </section>
      {s.brazilMilestones.length > 0 && (
        <section>
          <h2>{t("calendar.jornadaBrasil")}</h2>
          <ol className="ladder">
            {s.brazilMilestones.map((b, i) => (
              <li
                key={b.id}
                className={
                  b.completed
                    ? "done"
                    : s.brazilMilestones.findIndex((x) => !x.completed) === i
                      ? "now"
                      : ""
                }
              >
                {td(b.label)}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
