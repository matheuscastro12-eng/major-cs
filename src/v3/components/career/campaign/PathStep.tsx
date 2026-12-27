// Etapa 1, a campanha: cada série na ordem em que foi jogada, da estreia à taça ou à queda, e o que ela deixou no clube.
import type { ReactNode } from "react";
import { stageArt, VENUE_THEMES } from "../../../data/tournaments";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../../engine/career/fmCareer";
import { cupsPlayed } from "../../account/gate";
import KeepRun from "../../account/KeepRun";
import ClubLink from "../../ClubLink";
import { Logo } from "../../PlayerJerseyPortrait";
import { mapsOf } from "../bracket";
import { campaignResultText } from "../entry/entryText";
import { fmHref } from "../fmRoutes";
import { clubOf, placeText, signed, tagOf } from "../fmText";
import { mapName, moneyK } from "../fmWeek";
import { bestWin, mapRecord, runSteps } from "./campaignText";
import type { RunStep } from "./campaignText";
import ShareTitle from "./ShareTitle";

function Series({ s, x, last }: { s: F.FmCareerState; x: RunStep; last: boolean }) {
  const body = (
    <>
      <small>{x.label}</small>
      <span className="fm-crest"><Logo id={x.opponentId!} clubs={s.clubs} /></span>
      <b>{tagOf(s, x.opponentId!)}</b>
      {x.score && <strong>{x.score.join("–")}</strong>}
      {/* Jogo de um mapa só já tem o placar em cima: embaixo entra só o nome dele. */}
      <span className="run-maps">
        {x.match && mapsOf(x.match).map((m, i, all) => (
          <span key={i}>{mapName(m.mapId)}{all.length > 1 && <> <em>{m.scoreUser}–{m.scoreOpponent}</em></>}</span>
        ))}
      </span>
    </>
  );
  return (
    <li data-state={x.state} data-last={last || undefined}>
      {x.matchId ? <a href={fmHref("resultado", x.matchId)}>{body}</a> : <div>{body}</div>}
    </li>
  );
}

function Fact({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd>{note && <dd>{note}</dd>}</div>;
}

export default function PathStep({ s, v }: { s: F.FmCareerState; v: FmCompetitionView }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    venue = VENUE_THEMES[v.tournament.venue],
    steps = runSteps(v, club.id),
    title = v.status === "CHAMPION",
    run = F.campaignOf(s, v.id, v.season),
    [won, lost] = mapRecord(v),
    top = bestWin(v, club.id),
    outcome = campaignResultText(s, v),
    champion = !title && v.championId ? clubOf(s, v.championId) : undefined,
    fell = title ? undefined : steps.findLast((x) => x.state === "lost");
  return (
    <div className="arr-club run" data-title={title || undefined}>
      <img src={`/art/arena/${stageArt(v.tournament.venue)}.webp`} alt="" />
      <div className="arr-club-head">
        <div className="run-head">
          <span className="fm-crest"><Logo id={club.id} clubs={s.clubs} /></span>
          <div>
            <h1 data-fm-focus tabIndex={-1}>{title ? t("stage.champions") : v.status === "RUNNER_UP" ? t("fm.status.runnerUp") : v.place ? placeText(v.place) : td(v.name)}</h1>
            <p><b>{td(v.name)}</b> {v.tournament.lan ? `${td(venue.arena)}, ${td(venue.city)}` : t("landing.online")}</p>
            {champion && (
              <p>
                {fell?.opponentId && fell.opponentId !== champion.id && `${t("balanco.parou", { club: clubOf(s, fell.opponentId)?.name ?? "—", round: fell.label })} `}
                {t("balanco.taca", { club: champion.name })}
              </p>
            )}
            {outcome && <p>{outcome}</p>}
          </div>
          {title && <img src={`/art/arena/trophy-${v.tournament.kind === "MAJOR" ? "major" : "cup"}.webp`} alt="" />}
        </div>
        <h2>{t(title ? "balanco.caminho" : "balanco.ateOnde")}</h2>
        <ol className="run-path" data-long={steps.length > 8 || undefined}>
          {steps.map((x, i) => <Series key={x.key} s={s} x={x} last={i === steps.length - 1} />)}
        </ol>
        {title && <ShareTitle s={s} v={v} />}
        <KeepRun id={`${v.season}-${v.id}`} club={club.name} moment={title ? "titulo" : v.tournament.kind === "MAJOR" ? "major" : "campeonato"} played={cupsPlayed(s).length} />
      </div>
      <dl className="arr-facts">
        <Fact label={t("balanco.series")} note={t("balanco.emMapas", { record: `${won}–${lost}` })}>{run ? `${run.wins}–${run.series - run.wins}` : "—"}</Fact>
        <Fact label={t("fm.record.prize")} note={!!run?.stickersK && t("balanco.adesivos", { money: moneyK(run.stickersK) })}>{moneyK(run?.prizeK ?? 0)}</Fact>
        <Fact label="VRS" note={t("balanco.agora", { rank: club.vrsRank })}>{signed(run?.vrs ?? 0)}</Fact>
        {top && <Fact label={t("balanco.maiorVitoria")} note={t("balanco.seed", { seed: top.seed })}><Logo id={top.clubId} clubs={s.clubs} /> <ClubLink id={top.clubId} clubs={s.clubs}>{clubOf(s, top.clubId)?.name}</ClubLink> {top.score?.join("–")}</Fact>}
      </dl>
    </div>
  );
}
