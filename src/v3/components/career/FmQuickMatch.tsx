import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { td, useI18n } from "../../i18n";
import { SEASON_CALENDAR, VENUE_THEMES } from "../../data/tournaments";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Icon } from "../CsIcons";
import { matchStory } from "../../engine/matchStory";
import { TrophyScene } from "../MatchStage";
import { ChanceChart, ShareMatch, StoryNotes } from "../MatchFinale";
import { useHeadline } from "../matchHeadline";
import type { FinaleMatch } from "../MatchFinale";
import FmDuel, { MapScene } from "./FmDuel";
import { clubOf, signed } from "./fmText";
import { fmHref } from "./fmRoutes";
import { decimal, mapName, moneyK } from "./fmWeek";
import { openPressMail } from "./overview";
import MatchCauses from "../MatchCauses";
import { WorkVerdict } from "./FmWorkPlan";

type Match = { s: F.FmCareerState; m: F.FmMatchRecord };
type Report = Match & { report: F.FmQuickMatch };
type Round = ReturnType<typeof F.quickRounds>[number];

/** Cada coluna mostra o placar após o round. Só o ponto conquistado recebe a cor do lado. */
function Timeline({ rounds, tags }: { rounds: Round[]; tags: string[] }) {
  const { t } = useI18n();
  return (
    <div className="fm-timeline">
      {Array.from({ length: Math.ceil(Math.max(F.REGULATION_ROUNDS, rounds.length) / F.HALF_ROUNDS) }, (_, half) => (
        <div className="fm-half" key={half}>
          <div>
            <small>{half ? t("fm.sim.swap") : "#"}</small>
            {F.quickSides(half * F.HALF_ROUNDS + 1).map((side, i) => <b key={side} data-side={side}>{tags[i]} <em>{side}</em></b>)}
          </div>
          {Array.from({ length: F.HALF_ROUNDS }, (_, i) => {
            const index = half * F.HALF_ROUNDS + i, r = rounds[index],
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
  return (
    <div className="fm-stat-block">
      <h3>{t(final ? "fm.sim.matchStats" : "fm.sim.career")}</h3>
      <div className="fm-stat-pair">
        {[s.userClubId, m.opponentId].map((id, i) => {
          const club = clubOf(s, id), team = report.lines.filter(p => p.mine === (i === 0));
          if (final) team.sort((a, b) => b.rating - a.rating);
          return (
            <table key={id}>
              <thead>
                <tr>
                  <th scope="col"><Logo id={id} clubs={s.clubs} /> {club?.tag}</th>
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
                      <th scope="row">
                        <div>
                          <Portrait size="sm" playerId={p.playerId} nick={p.nick} displayClubId={id} clubs={s.clubs} />
                          <b title={p.nick}>{p.nick}</b>
                        </div>
                      </th>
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

export function MatchEffects({ s, m, report }: Match & { report?: F.FmQuickMatch }) {
  const { t } = useI18n();
  const best = report?.lines.find(p => p.playerId === report.mvpId);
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
        <div><dt>{t("fm.record.title")}</dt><dd className={m.result === "V" ? "good" : "bad"}>{t(m.result === "V" ? "ut.vitoria" : "ut.derrota")}</dd></div>
        <div><dt>VRS</dt><dd>{signed(m.vrsDelta)}</dd></div>
        <div><dt>{t("fm.record.prize")}</dt><dd>{moneyK(m.prizeK)}</dd></div>
        {report && <div><dt>{t("career.moral")}</dt><dd>{signed(report.moraleDelta)}</dd></div>}
      </dl>
    </div>
  );
}

export function MatchLinks({ s, m, close }: Match & { close?: () => void }) {
  const { t } = useI18n();
  const event = SEASON_CALENDAR.flatMap(w => w.tournaments).find(e => e.id === m.tournamentId),
    press = m.season === s.season && m.week === s.week ? openPressMail(s) : undefined;
  return (
    <div className="fm-actions">
      {press && <a className="fm-outline" href={fmHref("inbox", press.id)} onClick={close}>{t("fm.overview.press")}</a>}
      {event && <a className="fm-outline" href={fmHref("torneio", F.competitionIdOf(m.season, event))} onClick={close}>{t("fm.overview.seeTournament")}</a>}
      {close ? (
        <a className="fm-cta" href="#carreira/hub" onClick={close}>{t("hall.continuar")} <Icon name="Avançar" size={18} /></a>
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
  const total = report.rounds.length,
    [count, reveal] = useState(close ? 0 : total),
    [speed, setSpeed] = useState(1),
    [paused, pause] = useState(false),
    done = count >= total,
    rounds = F.quickRounds(report).slice(0, count),
    last = rounds.at(-1),
    tags = [F.getUserClub(s).tag, clubOf(s, m.opponentId)?.tag ?? m.opponentName],
    venue = VENUE_THEMES[m.venue],
    story = done ? matchStory(rounds) : null,
    score = (last?.scoreUser ?? 0) + "–" + (last?.scoreOpponent ?? 0),
    [lifted, lift] = useState(false),
    // A mesma conta do jogo ao vivo: playoffs do Major ganhos na semana valem a taça.
    title = SEASON_CALENDAR.flatMap((w) => w.tournaments).find((e) => e.id === m.tournamentId && e.majorStage === "LEGENDS"),
    cup = close && done && !lifted && m.result === "V" ? title : undefined,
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
            venue={{ venueId: m.venue, arenaLabel: venue.arena, city: venue.city, crowdSize: cup.crowdSize, pressure: cup.pressure, event: m.tournamentName, stakes: "FINAL", major: true }}
            side={{ id: s.userClubId, tag: tags[0] }}
            clubs={s.clubs}
            mvp={report.lines.find((l) => l.playerId === report.mvpId)?.nick ?? ""}
            onDone={() => lift(true)}
          />
        </div>
      )}
      <div className="fm-sim-head">
        <h2 ref={heading} id={close ? "fm-sim-title" : undefined} tabIndex={-1}>
          {t(done ? "fm.sim.final" : "fm.sim.title")}
        </h2>
        <small>{td(m.tournamentName)} · {td(venue.arena)} · {td(venue.city)}</small>
        {close && <button aria-label={t("backstage.fechar")} onClick={close}><Icon name="Fechar" size={20} /></button>}
      </div>
      <p className="fm-sr" role="status">
        {done ? t("fm.sim.final") + " " + tags[0] + " " + score + " " + tags[1] : t(paused ? "fm.sim.paused" : "fm.sim.running")}
      </p>
      <div className="fm-sim-stage">
        <MapScene mapId={m.mapId} />
        <FmDuel s={s} opponentId={m.opponentId} opponentName={m.opponentName}>
          <b className="fm-duel-score" data-result={done ? m.result : undefined}>{score}</b>
        </FmDuel>
        <div className="fm-call">
          <b>{mapName(m.mapId)}</b>
          {last && <>
            <span>{t("live.round", { round: count })}</span>
            <span>{t("fm.sim.winner", { tag: tags[last.mine ? 0 : 1] })} · {last.winnerSide}</span>
            {!done && (last.mapPoint || last.pistol || count === F.HALF_ROUNDS) &&
              <b>{last.mapPoint ? t("fm.sim.point") : last.pistol ? t("playbook.pistol", { side: last.winnerSide }) : t("fm.sim.swap")}</b>}
          </>}
        </div>
      </div>
      <div className="fm-sim-body">
        {story && (
          <Story m={{
            mapId: m.mapId, event: td(m.tournamentName), clubs: s.clubs, story, mvpId: report.mvpId,
            sides: [{ id: s.userClubId, tag: tags[0] }, { id: m.opponentId, tag: tags[1] }],
            lines: report.lines.map((l) => ({ ...l, id: l.playerId })),
          }} />
        )}
        {done && <MatchCauses tallies={m.tallies ?? null} won={m.result === "V"} />}
        {done && m.work && <WorkVerdict s={s} work={m.work} />}
        <small>{t(report.reasons ? "finale.rounds" : "fm.sim.timeline")}</small>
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
