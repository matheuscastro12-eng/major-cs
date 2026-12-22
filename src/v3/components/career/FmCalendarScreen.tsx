import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import {
  getCalendarWeek,
  getEligibleTournamentsForClub,
  SEASON_CALENDAR,
  VENUE_THEMES,
} from "../../data/tournaments";
import { mapName } from "./fmWeek";

/** Agenda da temporada. Consultar outra semana nunca avança o relógio. */
export default function FmCalendarScreen({
  s,
  focusWeek,
}: {
  s: F.FmCareerState;
  focusWeek: number | null;
}) {
  const [week, pick] = useState(
    focusWeek && focusWeek >= 1 && focusWeek <= SEASON_CALENDAR.length
      ? focusWeek
      : s.week,
  );
  const club = F.getUserClub(s),
    cal = getCalendarWeek(week),
    pause = cal.tournaments.some((t) => t.kind === "PAUSA"),
    eligible = pause
      ? []
      : getEligibleTournamentsForClub(
          club.tier,
          club.vrsRank,
          week,
          s.careerMode === "BRASIL_MAJOR",
          club.region,
        ),
    played = s.matchHistory.filter(
      (m) => m.season === s.season && m.week === week,
    ),
    when = week < s.week ? "passado" : week === s.week ? "atual" : "futuro";
  return (
    <div className="fm-calendar">
      <h1>Calendário</h1>
      <p className="fm-lede">
        Temporada {s.season} · semana {s.week} de {SEASON_CALENDAR.length}.
        Semanas futuras são previsão: o convite depende do VRS na época.
      </p>
      <div className="fm-weeks" role="group" aria-label="Semanas da temporada">
        {SEASON_CALENDAR.map((w) => {
          const res = s.matchHistory.find(
              (m) => m.season === s.season && m.week === w.week,
            ),
            isPause = w.tournaments.some((t) => t.kind === "PAUSA"),
            major = w.tournaments.some((t) => t.kind === "MAJOR"),
            rmr = w.tournaments.some((t) => t.kind === "RMR");
          return (
            <button
              key={w.week}
              aria-pressed={week === w.week}
              aria-current={s.week === w.week ? "date" : undefined}
              aria-label={`Semana ${w.week}: ${w.label}${res ? `, ${res.result === "V" ? "vitória" : "derrota"}` : ""}`}
              data-kind={
                isPause ? "pausa" : major ? "major" : rmr ? "rmr" : "circuito"
              }
              data-result={res?.result}
              onClick={() => pick(w.week)}
            >
              <b>{w.week}</b>
              <small>
                {isPause
                  ? "Pausa"
                  : major
                    ? "Major"
                    : rmr
                      ? "RMR"
                      : res
                        ? res.result === "V"
                          ? "W"
                          : "L"
                        : ""}
              </small>
            </button>
          );
        })}
      </div>
      <section className="fm-week-detail" aria-live="polite">
        <h2>
          Semana {week}{" "}
          <small>
            {cal.label} · {when}
          </small>
        </h2>
        {played.map((m) => (
          <p key={m.id}>
            <b className={m.result === "V" ? "V" : "D"}>
              {m.result === "V" ? "W" : "L"}
            </b>{" "}
            {m.scoreUser}–{m.scoreOpponent} vs {m.opponentName} ·{" "}
            {mapName(m.mapId)} · {m.tournamentName}
            {!m.playedLive && " · assistente"}
          </p>
        ))}
        {pause ? (
          <p>
            Pausa no circuito. Sem partida oficial: semana para treino, descanso
            e mercado.
          </p>
        ) : (
          <ul className="fm-events">
            {cal.tournaments.map((t) => {
              const ok = eligible.some((e) => e.id === t.id),
                venue = VENUE_THEMES[t.venue];
              return (
                <li key={t.id} data-eligible={ok || undefined}>
                  <b>{t.name}</b>
                  <small>
                    {t.kind}
                    {t.majorStage ? ` · ${t.majorStage}` : ""} ·{" "}
                    {t.lan ? `${venue.arena}, ${venue.city}` : "Online"} · Tier{" "}
                    {t.tier}
                  </small>
                  <span>
                    {ok
                      ? when === "futuro"
                        ? "Previsão: elegível"
                        : "Elegível"
                      : "Fora do alcance pelo VRS"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {week === s.week && s.nextOpponentId && (
          <a href="#carreira/tatica">Preparar o confronto da semana</a>
        )}
      </section>
      {s.brazilMilestones.length > 0 && (
        <section>
          <h2>Jornada Brasil</h2>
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
                {b.label}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
