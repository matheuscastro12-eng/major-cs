import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { HltvReportLine } from "../../engine/hltv/hltvEngine";
import { VENUE_THEMES } from "../../data/tournaments";
import { useState } from "react";
import FmQuickMatch, { MatchBoard, MatchEffects, MatchLinks } from "./FmQuickMatch";
import FmDuel, { MapScene } from "./FmDuel";
import OfferCard from "../account/OfferCard";
import MatchCauses from "../MatchCauses";
import { WorkVerdict } from "./FmWorkPlan";
import PlanVerdict from "../PlanVerdict";
import PlayRecap from "../PlayRecap";
import PrepReceipts from "./PrepReceipts";
import EventPath from "./EventPath";
import SeriesMaps from "./SeriesMaps";
import { mapsOf } from "./bracket";
import { dayFull } from "./fmText";
import { mapName } from "./fmWeek";

const boardLine = ([playerId, nick, mine, kills, assists, deaths, adr, kast, rating, hs]: HltvReportLine) =>
  ({ playerId, nick, mine: mine === 1, kills, assists, deaths, adr, kast, rating, ...(hs !== undefined && { hs }) });

/** Registro imutável de uma partida da carreira. */
export default function FmResultScreen({ s, id }: { s: F.FmCareerState; id: string }) {
  const { t } = useI18n();
  const m = s.matchHistory.find((x) => x.id === id),
    [picked, pick] = useState<number | null>(null);
  if (!m)
    return (
      <div className="fm-record">
        <h1>{t("fm.record.title")}</h1>
        <p role="status">
          {t("fm.record.missing")} <a href="#carreira/calendario">{t("fm.record.calendar")}</a>
        </p>
      </div>
    );
  const venue = VENUE_THEMES[m.venue],
    report = s.hltv.reports?.find((r) => r.matchId === m.id),
    boards = report?.maps?.map((lines, i) => ({ mapId: m.maps?.[i]?.mapId ?? m.mapId, score: m.maps?.[i] && ([m.maps[i].scoreUser, m.maps[i].scoreOpponent] as [number, number]), lines: lines.map(boardLine) })),
    cup = m.competitionId ? F.getCompetitionView(s, m.competitionId) : null;
  return (
    <div className="fm-record">
      <div className="fm-page-head">
        <h1 tabIndex={-1} data-fm-focus>
          {t("fm.record.title")}
        </h1>
        <small>
          {t("fm.stamp.week", { season: m.season, week: m.week })}
          {m.day !== undefined && ` · ${dayFull(m.day)}`}
        </small>
      </div>
      {cup?.hasBracket && <EventPath key={`chave-${m.id}`} s={s} v={cup} match={m.id} />}
      {s.quickMatch?.matchId === m.id ? (
        <FmQuickMatch key={m.id} s={s} m={m} report={s.quickMatch} />
      ) : (
      <section className="fm-record-card">
        <div className="fm-match-stage">
        <MapScene mapId={m.mapId} />
        <div className="fm-card-head">
          <b className="fm-venue-name">{td(m.tournamentName)}</b>
          <small>
            {td(venue.arena)} · {td(venue.city)} · {m.bestOf ? `BO${m.bestOf}` : mapName(m.mapId)}
            {!m.playedLive && ` · ${t("fm.overview.assistant")}`}
          </small>
        </div>
        <FmDuel s={s} opponentId={m.opponentId} opponentName={m.opponentName}>
          <b className="fm-duel-score" data-result={m.result}>
            {m.scoreUser}–{m.scoreOpponent}
          </b>
        </FmDuel>
        </div>
        <SeriesMaps bestOf={m.bestOf ?? 1} maps={mapsOf(m)} at={picked ?? undefined} pick={boards ? pick : undefined} />
        {report && <MatchBoard s={s} m={m} lines={report.lines.map(boardLine)} maps={boards} at={picked} pick={pick} />}
        {s.matchHistory[0]?.id === m.id && <OfferCard key={m.id} s={s} src="v3-resultado" />}
        {m.upset?.plan && <PlanVerdict plan={m.upset.plan} won={m.result === "V"} odds={m.upset} />}
        <PlayRecap rows={m.plays} s={s} />
        <PrepReceipts s={s} list={F.listedReceipts(m)} />
        <MatchCauses tallies={m.tallies ?? null} won={m.result === "V"} />
        {m.work && <WorkVerdict work={m.work} />}
        <MatchEffects s={s} m={m} />
        <MatchLinks s={s} m={m} />
      </section>
      )}
    </div>
  );
}
