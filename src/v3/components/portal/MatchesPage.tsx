// Partidas: a temporada numa faixa de semanas e, embaixo, os jogos da escolhida, por campeonato, fase e rodada.
import { useEffect, useRef } from "react";
import { td, useI18n } from "../../i18n";
import { SEASON_WEEKS } from "../../data/tournaments";
import { absOf, byEvent, byRound, lastRound, seasonWeekOf } from "../../engine/hltv/desk";
import type { MatchGroup, PortalEvent, PortalMatch } from "../../engine/hltv/desk";
import { recordOf, roundName, stageName } from "../career/bracket";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { MatchRow } from "./bits";
import { Block } from "./Front";
import { eventLine, stageText } from "./text";
import type { PortalWorld } from "./worlds";

/** Uma linha por fase e uma coluna por rodada, a mais nova na frente. */
function Rounds({ stages, world, base }: { stages: PortalMatch[][][]; world: PortalWorld; base: string }) {
  return stages.map((rounds) => {
    const { stage } = rounds[0][0],
      many = stages.length > 1 && !!stage;
    return (
      <div className="hl-stage" key={stage?.key ?? ""}>
        {many && <h3>{stageName(stage)}</h3>}
        <div className="hl-rounds">
          {rounds.map((list) => {
            const name = many ? roundName(list[0].stage!.round) : stageText(list[0]);
            return (
              <div className="hl-group" key={name}>
                {name && <div className="hl-event"><b>{name}</b></div>}
                {list.map((m) => <MatchRow key={m.id} m={m} clubs={world.clubs} base={base} />)}
              </div>
            );
          })}
        </div>
      </div>
    );
  });
}

/** Quem está inscrito, enquanto os pares não saem. */
export const Field = ({ event, world, base }: { event: PortalEvent; world: PortalWorld; base: string }) => (
  <div className="hl-field-crests">
    {event.field.map((c) => (
      <span key={c.clubId} title={`${c.name}, #${c.rank}`} data-mine={c.clubId === world.clubId || undefined}><ClubLink id={c.clubId} clubs={world.clubs} base={base} crest><Logo id={c.clubId} clubs={world.clubs} /></ClubLink></span>
    ))}
  </div>
);

/** A temporada: o que o clube fez em cada semana, e a escolhida acesa. */
function Weeks({ world, base, picked, all }: { world: PortalWorld; base: string; picked: number; all: PortalMatch[] }) {
  const { t } = useI18n(),
    bar = useRef<HTMLElement>(null),
    now = world.absWeek,
    { season } = seasonWeekOf(picked),
    first = absOf({ season, week: 1 });
  // Faixa mais larga que a tela: a semana aberta aparece no meio.
  useEffect(() => {
    const nav = bar.current,
      on = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && on) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [picked]);
  return (
    <nav className="hl-weeks" aria-label={t("pickem.temporada", { season })} ref={bar}>
      {season > 1 && all.some((m) => m.absWeek < first) && <a href={`${base}partidas/${first - 1}`} aria-label={t("pickem.temporada", { season: season - 1 })}>‹</a>}
      {Array.from({ length: SEASON_WEEKS }, (_, i) => first + i).map((abs) => {
        const ours = all.filter((m) => m.absWeek === abs && m.mine),
          done = ours.filter((m) => m.won !== null),
          name = t("hltv.week", { week: abs - first + 1 }),
          label = done.length ? `${name}: ${recordOf({ wins: done.filter((m) => m.won === 0).length, losses: done.filter((m) => m.won === 1).length })}` : name;
        return (
          <a key={abs} href={`${base}partidas/${abs}`} aria-current={abs === picked ? "page" : undefined} aria-label={label} title={label} data-now={abs === now || undefined}
            data-empty={abs < now && !all.some((m) => m.absWeek === abs) || undefined}>
            <b>{abs - first + 1}</b>
            <span className="hl-marks" aria-hidden="true">{ours.slice(0, 5).map((m) => <span key={m.id} data-won={m.won === null ? "?" : String(m.won)} />)}</span>
          </a>
        );
      })}
      {first + SEASON_WEEKS <= now && <a href={`${base}partidas/${first + SEASON_WEEKS}`} aria-label={t("pickem.temporada", { season: season + 1 })}>›</a>}
    </nav>
  );
}

export default function MatchesPage({ world, base, week }: { world: PortalWorld; base: string; week: string }) {
  const { t } = useI18n(),
    desk = world.desk(),
    now = desk.absWeek,
    picked = Number(week) > 0 && Number(week) <= now + SEASON_WEEKS ? Number(week) : now,
    at = seasonWeekOf(picked),
    all = [...desk.agenda, ...desk.results],
    groups = byEvent(all.filter((m) => m.absWeek === picked)),
    named = new Set(groups.map((g) => g.event.name)),
    // O calendário só conhece a temporada de agora.
    waiting = at.season !== world.season || picked < now ? [] : desk.events.filter((e) => e.weeks[0] <= at.week && e.weeks[1] >= at.week && (e.tier < 3 || e.mine) && !named.has(e.name) && !e.champion),
    // A semana de agora sem jogo encerrado ainda deve o que aconteceu por último.
    last = picked === now && !desk.results.some((m) => m.absWeek === now) ? lastRound(desk) : null,
    // newest: só a fase mais nova. note: o que aparece ao lado do nome, no lugar da ficha do campeonato.
    event = (g: MatchGroup, newest = false, note?: string) => {
      const e = desk.events.find((x) => x.id === g.event.competitionId),
        stages = byRound(g.matches).slice(0, newest ? 1 : undefined);
      return (
        <Block key={g.event.name} title={td(g.event.name)} note={note ?? (e && eventLine(e))} wide={stages[0].length > 2 || stages.length > 1}
          href={newest ? `${base}partidas/${last}` : g.event.competitionId ? world.eventHref?.(g.event.competitionId) : undefined} more={t(newest ? "hltv.allMatches" : "fm.overview.seeTournament")}>
          <Rounds stages={stages} world={world} base={base} />
        </Block>
      );
    };
  return (
    <div className="hl-page">
      <Weeks world={world} base={base} picked={picked} all={all} />
      <div className="hl-week">
        {groups.map((g) => event(g))}
        {waiting.map((e) => (
          <Block key={e.id} title={td(e.name)} note={eventLine(e)} href={world.eventHref?.(e.id)} more={t("fm.overview.seeTournament")}>
            <Field event={e} world={world} base={base} />
          </Block>
        ))}
      </div>
      {!groups.length && !waiting.length && <p className="hl-none">{t("hltv.noMatches")}</p>}
      {last !== null && (
        <div className="hl-week">
          {byEvent(desk.results.filter((m) => m.absWeek === last)).slice(0, 2).map((g) => event(g, true, t("hltv.week", { week: seasonWeekOf(last).week })))}
        </div>
      )}
    </div>
  );
}
