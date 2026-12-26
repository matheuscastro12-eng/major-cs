import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { td, useI18n } from "../../i18n";
import { SEASON_CALENDAR, VENUE_THEMES } from "../../data/tournaments";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Icon } from "../CsIcons";
import { matchStory } from "../../engine/matchStory";
import { zebraSize } from "../../engine/planRead";
import { TrophyScene } from "../MatchStage";
import { ChanceChart, ShareMatch, StoryNotes } from "../MatchFinale";
import { useHeadline } from "../matchHeadline";
import type { FinaleMatch } from "../MatchFinale";
import FmDuel, { MapScene } from "./FmDuel";
import { clubOf, placeText, signed, tagOf } from "./fmText";
import { cupStepHref, fmHref } from "./fmRoutes";
import { decimal, mapName, moneyK } from "./fmWeek";
import { openPressMail } from "./overview";
import MatchCauses from "../MatchCauses";
import SeriesMaps from "./SeriesMaps";
import { mapsOf } from "./bracket";
import type { VenueContext } from "../../types";
import { WorkVerdict } from "./FmWorkPlan";
import PlanVerdict from "../PlanVerdict";
import PrepReceipts from "./PrepReceipts";
import ScoreTable from "../ScoreTable";
import { readTab, saveTab } from "../viewPrefs";

type Match = { s: F.FmCareerState; m: F.FmMatchRecord };
type Report = Match & { report: F.FmQuickMatch };
type Round = ReturnType<typeof F.quickRounds>[number];

/** Cada coluna mostra o placar após o round. Só o ponto conquistado recebe a cor do lado. */
function Timeline({ rounds, tags }: { rounds: Round[]; tags: string[] }) {
  const { t } = useI18n();
  // Tempo normal em duas metades; cada prorrogação, em duas de três.
  const extra = Math.ceil(Math.max(0, rounds.length - F.REGULATION_ROUNDS) / (F.OVERTIME_HALF * 2)) * 2,
    halves = Array.from({ length: 2 + extra }, (_, i) => i < 2
      ? { from: i * F.HALF_ROUNDS, size: F.HALF_ROUNDS } : { from: F.REGULATION_ROUNDS + (i - 2) * F.OVERTIME_HALF, size: F.OVERTIME_HALF });
  return (
    <div className="fm-timeline">
      {halves.map(({ from, size }, half) => (
        <div className="fm-half" key={half}>
          <div>
            <small>{half % 2 ? t("fm.sim.swap") : half ? t("live.overtime") : "#"}</small>
            {F.quickSides(from + 1).map((side, i) => <b key={side} data-side={side}>{tags[i]} <em>{side}</em></b>)}
          </div>
          {Array.from({ length: size }, (_, i) => {
            const index = from + i, r = rounds[index],
              label = r && [t("live.round", { round: r.round }), t("fm.sim.winner", { tag: tags[r.mine ? 0 : 1] }),
                r.winnerSide, r.scoreUser + "–" + r.scoreOpponent].join(" · ");
            return (
              <div key={index} data-current={r && index === rounds.length - 1 || undefined}
                role={r ? "img" : undefined} aria-hidden={!r} aria-label={label} title={label}>
                <small>{index + 1}</small>
                <span data-side={r?.mine ? r.winnerSide : undefined}>{r?.scoreUser}</span>
                <span data-side={r && !r.mine ? r.winnerSide : undefined}>{r?.scoreOpponent}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Numbers({ s, m, report, final }: Report & { final: boolean }) {
  const { t } = useI18n();
  const [tab, setTab] = useState(readTab),
    show = (on: boolean) => {
      saveTab(on);
      setTab(on);
    },
    rounds = (report.maps ?? [report]).reduce((sum, x) => sum + x.rounds.length, 0),
    lines = final && tab ? F.withKills(report.lines, (l) => l.mine, rounds) : report.lines;
  return (
    <div className="fm-stat-block">
      <div>
        <h3>{t(final ? "fm.sim.matchStats" : "fm.sim.career")}</h3>
        {final && (
          <div role="group" aria-label={t("fm.sim.matchStats")}>
            <button aria-pressed={!tab} onClick={() => show(false)}>{t("tab.usual")}</button>
            <button aria-pressed={tab} onClick={() => show(true)}>{t("tab.board")}</button>
          </div>
        )}
      </div>
      <div className="fm-stat-pair">
        {[s.userClubId, m.opponentId].map((id, i) => {
          const club = clubOf(s, id), team = lines.filter(p => p.mine === (i === 0)),
            head = <><Logo id={id} clubs={s.clubs} /> {club?.tag}</>,
            name = (p: { playerId: string; nick: string }) => (
              <div>
                <Portrait size="sm" playerId={p.playerId} nick={p.nick} displayClubId={id} clubs={s.clubs} />
                <b title={p.nick}>{p.nick}</b>
              </div>
            );
          if (final && tab)
            return <ScoreTable key={id} head={head} name={name} lines={team.map((l) => ({ ...l, id: l.playerId, kills: l.kills!, assists: l.assists!, deaths: l.deaths! }))} />;
          if (final) team.sort((a, b) => b.rating - a.rating);
          return (
            <table key={id}>
              <thead>
                <tr>
                  <th scope="col">{head}</th>
                  {final && <th scope="col" title={t("hltv.clutches")}>1vX</th>}
                  <th scope="col">{t("roster.adr")}</th>
                  <th scope="col">{t("roster.kast2")}</th>
                  <th scope="col">{t("hltv.impact")}</th>
                  <th scope="col">{t("ut.rating")}</th>
                </tr>
              </thead>
              <tbody>
                {team.map(p => {
                  const stats = final ? p : club?.players.find(x => x.id === p.playerId)?.stats;
                  return (
                    <tr key={p.playerId}>
                      <th scope="row">{name(p)}</th>
                      {final && <td>{p.clutches}</td>}
                      <td>{stats && decimal(stats.adr, 1)}</td>
                      <td>{stats && decimal(stats.kast, 1) + "%"}</td>
                      <td>{stats && decimal(stats.impact, 2)}</td>
                      <td>{stats && decimal(stats.rating, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          );
        })}
      </div>
    </div>
  );
}

/** A chance que havia antes de uma vitória de zebra, em %. undefined quando não foi zebra. */
const zebraOf = (m: F.FmMatchRecord) => (zebraSize(m.upset, m.result === "V") > 0 ? m.upset!.without : undefined);

export function MatchEffects({ s, m, report }: Match & { report?: F.FmQuickMatch }) {
  const { t } = useI18n();
  const best = report?.lines.find(p => p.playerId === report.mvpId),
    won = m.result === "V",
    // Jogo de save antigo só guardava as duas na vitória de zebra.
    { board = report?.spoils?.board, fans = report?.spoils?.fans } = m;
  return (
    <div className="fm-outcome">
      {best && (
        <div className="fm-best">
          <Portrait size="sm" nick={best.nick} playerId={best.playerId} displayClubId={best.mine ? s.userClubId : m.opponentId} clubs={s.clubs} />
          <small>{t("fm.sim.mvp")}</small>
          <b>{best.nick} · {decimal(best.rating, 2)}</b>
        </div>
      )}
      <dl className="fm-facts">
        <div><dt>{t("fm.record.title")}</dt><dd className={won ? "good" : "bad"}>{t(!won ? "ut.derrota" : zebraOf(m) === undefined ? "ut.vitoria" : "finale.zebraWin")}</dd></div>
        <div><dt>VRS</dt><dd>{signed(m.vrsDelta)}</dd></div>
        {m.place && <div><dt>{t("cup.prizes")}</dt><dd>{placeText(m.place)} · {moneyK(m.prizeK)}</dd></div>}
        {!m.place && m.prizeK > 0 && <div><dt>{t("fm.record.prize")}</dt><dd>{moneyK(m.prizeK)}</dd></div>}
        {report && <div><dt>{t("career.moral")}</dt><dd>{signed(report.moraleDelta)}</dd></div>}
        {([["mesa.close.board", board], ["mesa.close.fans", fans], ["mesa.willCome", report?.spoils?.will]] as const).map(([key, n]) => !!n && (
          <div key={key}><dt>{t(key)}</dt><dd>{signed(n)}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export function MatchLinks({ s, m, close }: Match & { close?: () => void }) {
  const { t } = useI18n();
  const event = SEASON_CALENDAR.flatMap(w => w.tournaments).find(e => e.id === m.tournamentId),
    // O evento continua: o próximo jogo desta semana já tem adversário.
    { fixture, phase } = F.getDayContext(s),
    next = phase !== "PLAYED" && m.id === s.matchHistory[0]?.id && m.season === s.season && m.week === s.week ? fixture : null,
    press = m.season === s.season && m.week === s.week ? openPressMail(s) : undefined,
    // O último jogo do clube num evento que já tem campeão leva ao balanço dele.
    ended = m.place && m.competitionId && F.cupRunOf(s, m.competitionId)?.done ? m.competitionId : null;
  return (
    <div className="fm-actions">
      {press && <a className="fm-outline" href={fmHref("inbox", press.id)} onClick={close}>{t("fm.overview.press")}</a>}
      {event && <a className="fm-outline" href={fmHref("torneio", F.competitionIdOf(m.season, event))} onClick={close}>{t("fm.overview.seeTournament")}</a>}
      {next ? (
        <a className="fm-cta" href={fmHref("pre-jogo", next.key)} onClick={close}>{t("cup.playNext", { tag: tagOf(s, next.opponentId) })} <Icon name="Avançar" size={18} /></a>
      ) : ended ? (
        <a className="fm-cta" href={cupStepHref(ended)} onClick={close}>{t("balanco.titulo")} <Icon name="Avançar" size={18} /></a>
      ) : close ? (
        <a className="fm-cta" href="#carreira/hub" onClick={close}>{t("fm.advance.home")} <Icon name="Avançar" size={18} /></a>
      ) : (
        <a className="fm-textlink" href={fmHref("calendario", ...(m.season === s.season ? [String(m.week)] : []))}>{t("fm.record.calendar")}</a>
      )}
    </div>
  );
}

/** A história do mapa, com o card para postar. */
function Story({ m }: { m: FinaleMatch }) {
  const headline = useHeadline(m.story);
  return (
    <section className="fm-story">
      <h3>{headline}</h3>
      <ChanceChart story={m.story} />
      <StoryNotes story={m.story} tags={[m.sides[0].tag, m.sides[1].tag]} />
      <ShareMatch m={m} />
    </section>
  );
}

/** O relógio só revela o que já foi salvo. A página de resultado usa o mesmo quadro aberto no fim. */
export default function FmQuickMatch({ s, m, report, close }: Report & { close?: () => void }) {
  const { t } = useI18n();
  // Mapa a mapa, na ordem em que a série foi jogada. O relógio passa por todos eles.
  const maps = report.maps ?? [{ mapId: m.mapId, rounds: report.rounds, reasons: report.reasons }],
    ends = maps.map((_, i) => maps.slice(0, i + 1).reduce((sum, x) => sum + x.rounds.length, 0)),
    total = ends[ends.length - 1],
    // O que já foi jogado ao vivo não passa de novo: o relógio começa no primeiro mapa do assistente.
    [count, reveal] = useState(close ? ends[(m.maps ?? []).findIndex((x) => !x.playedLive) - 1] ?? 0 : total),
    [speed, setSpeed] = useState(1),
    [paused, pause] = useState(false),
    [picked, pick] = useState(maps.length - 1),
    done = count >= total,
    at = done ? picked : ends.findIndex((end) => count <= end),
    map = maps[at],
    shown = done ? map.rounds.length : count - (ends[at - 1] ?? 0),
    rounds = F.quickRounds(map).slice(0, shown),
    last = rounds.at(-1),
    tags = [F.getUserClub(s).tag, clubOf(s, m.opponentId)?.tag ?? m.opponentName],
    venue = VENUE_THEMES[m.venue],
    story = done ? matchStory(rounds) : null,
    bestOf = m.bestOf ?? 1,
    score = done ? m.scoreUser + "–" + m.scoreOpponent : (last?.scoreUser ?? 0) + "–" + (last?.scoreOpponent ?? 0),
    // Mapas que já fecharam no relógio.
    closed = mapsOf(m).slice(0, done ? maps.length : ends.filter((end) => count >= end).length),
    zebra = zebraOf(m),
    [lifted, lift] = useState(false),
    event = SEASON_CALENDAR.flatMap((w) => w.tournaments).find((e) => e.id === m.tournamentId),
    stage: VenueContext | null = event && m.place?.[1] === 1
      ? { venueId: m.venue, arenaLabel: venue.arena, city: venue.city, crowdSize: event.crowdSize, pressure: event.pressure, event: m.tournamentName, stakes: "FINAL", major: event.kind === "MAJOR" } : null,
    // Todo título tem a taça na tela, do Cash Cup ao Major.
    cup = close && done && !lifted ? stage : null,
    heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (done || paused) return;
    const timer = window.setTimeout(() => reveal(count + 1), 1050 / speed);
    return () => window.clearTimeout(timer);
  }, [count, done, paused, speed]);
  useEffect(() => {
    if (!close) return;
    heading.current?.focus({ preventScroll: true });
    if (done) heading.current?.closest("dialog")?.scrollTo(0, 0);
  }, [done, close]);
  return (
    <div className="fm-sim">
      {cup && (
        <div className="gotv gotv-over">
          <TrophyScene
            five={report.lines.filter((l) => l.mine).map((l) => ({ id: l.playerId, nick: l.nick, role: F.getUserClub(s).players.find((p) => p.id === l.playerId)?.role ?? "IGL" }))}
            venue={cup}
            side={{ id: s.userClubId, tag: tags[0] }}
            clubs={s.clubs}
            mvp={report.lines.find((l) => l.playerId === report.mvpId)?.nick ?? ""}
            onDone={() => lift(true)}
          />
        </div>
      )}
      <div className="fm-sim-head">
        <h2 ref={heading} id={close ? "fm-sim-title" : undefined} tabIndex={-1}>
          {done && m.place?.[1] === 1 ? t("week.champion", { name: td(m.tournamentName) }) : done && zebra !== undefined ? t("finale.zebra", { pct: zebra }) : t(done ? "fm.sim.final" : "fm.sim.title")}
        </h2>
        <small>{td(m.tournamentName)} · {td(venue.arena)} · {td(venue.city)}</small>
        {close && <button aria-label={t("backstage.fechar")} onClick={close}><Icon name="Fechar" size={20} /></button>}
      </div>
      <p className="fm-sr" role="status">
        {done ? t("fm.sim.final") + " " + tags[0] + " " + score + " " + tags[1] : t(paused ? "fm.sim.paused" : "fm.sim.running")}
      </p>
      <div className="fm-sim-stage">
        <MapScene mapId={map.mapId} />
        <FmDuel s={s} opponentId={m.opponentId} opponentName={m.opponentName}>
          <b className="fm-duel-score" data-result={done ? m.result : undefined}>{score}</b>
        </FmDuel>
        <div className="fm-call">
          <b>{mapName(map.mapId)}</b>
          {bestOf > 1 && <span>{t("cup.map", { map: at + 1, bestOf })}</span>}
          {last && !done && <>
            <span>{t("live.round", { round: shown })}</span>
            <span>{t("fm.sim.winner", { tag: tags[last.mine ? 0 : 1] })} · {last.winnerSide}</span>
            {(last.mapPoint || last.pistol || shown === F.HALF_ROUNDS) &&
              <b>{last.mapPoint ? t("fm.sim.point") : last.pistol ? t("playbook.pistol", { side: last.winnerSide }) : t("fm.sim.swap")}</b>}
          </>}
        </div>
      </div>
      <div className="fm-sim-body">
        <SeriesMaps bestOf={bestOf} maps={closed} order={done ? [] : maps.slice(0, at + 1).map((x) => x.mapId)} at={at} pick={done ? pick : undefined} />
        {done && m.upset?.plan && <PlanVerdict plan={m.upset.plan} won={m.result === "V"} odds={m.upset} />}
        {story && (
          <Story m={{
            mapId: map.mapId, event: td(m.tournamentName), clubs: s.clubs, story, mvpId: report.mvpId,
            sides: [{ id: s.userClubId, tag: tags[0] }, { id: m.opponentId, tag: tags[1] }],
            lines: report.lines.map((l) => ({ ...l, id: l.playerId })), zebra,
          }} />
        )}
        {done && <PrepReceipts s={s} list={F.listedReceipts(m)} />}
        {done && <MatchCauses tallies={m.tallies ?? null} won={m.result === "V"} />}
        {done && m.work && <WorkVerdict work={m.work} />}
        <small>{t(map.reasons ? "finale.rounds" : "fm.sim.timeline")}</small>
        <Timeline rounds={rounds} tags={tags} />
        {done && <MatchEffects s={s} m={m} report={report} />}
        <Numbers s={s} m={m} report={report} final={done} />
      </div>
      <div className="fm-sim-foot">
        {done ? <MatchLinks s={s} m={m} close={close} /> : (
          <div className="fm-playback">
            <button onClick={() => pause(!paused)}>{t(paused ? "live.retomar" : "live.pausar")}</button>
            <div role="group" aria-label={t("live.velocidade")}>
              {[1, 2, 4].map(n => <button key={n} aria-pressed={n === speed} onClick={() => setSpeed(n)}>{n}×</button>)}
            </div>
            <button className="action" onClick={() => reveal(total)}>{t("fm.sim.skip")}</button>
          </div>
        )}
      </div>
    </div>
  );
}
