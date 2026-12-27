// Etapa 3, o campeonato inteiro: os primeiros em cada número, o melhor jogador, a final e a zebra.
import { useState } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { CupLine, CupStat, FmCompetitionView } from "../../../engine/career/fmCareer";
import type { FmCupRun } from "../../../engine/career/types";
import ClubLink from "../../ClubLink";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { clubOf, tagOf } from "../fmText";
import { decimal } from "../fmWeek";
import { biggestUpset, eventSize, finalGame } from "./campaignText";
import type { Told } from "./campaignText";

const TOP = 10;
const STATS = [["rating", "ut.rating"], ["kills", "tab.kills"], ["adr", "roster.adr"], ["clutches", "hltv.clutches"]] as const satisfies readonly (readonly [CupStat, string])[];

function Game({ s, label, game: { winnerId, loserId, score } }: { s: F.FmCareerState; label: string; game: Told }) {
  return (
    <section className="run-game">
      <h2>{label}</h2>
      <p>
        <Logo id={winnerId} clubs={s.clubs} /> <b><ClubLink id={winnerId} clubs={s.clubs}>{clubOf(s, winnerId)?.name}</ClubLink></b>
        <strong>{score?.join("–")}</strong>
        <span><ClubLink id={loserId} clubs={s.clubs}>{clubOf(s, loserId)?.name}</ClubLink></span> <Logo id={loserId} clubs={s.clubs} />
      </p>
    </section>
  );
}

export default function StatsStep({ s, v, run }: { s: F.FmCareerState; v: FmCompetitionView; run: FmCupRun }) {
  const { t } = useI18n(),
    [by, sort] = useState<CupStat>("rating"),
    all = F.leadersOf(run, by),
    mine = (l: CupLine) => l.clubId === s.userClubId,
    top = all.slice(0, TOP).map((l, i) => ({ l, rank: i + 1 as number | null })),
    // O melhor do clube aparece sempre: longe do topo, com a posição; com poucos mapas para a média (ou em evento antigo, que só guarda os primeiros), sem ela.
    ours = all.find(mine) ?? Object.entries(run.rows).map(([id, row]) => F.cupLine(id, row)).filter(mine).sort((a, b) => b[by] - a[by] || b.rating - a.rating)[0],
    rows = !ours || top.some(({ l }) => mine(l)) ? top : [...top, { l: ours, rank: run.slim || !all.includes(ours) ? null : all.indexOf(ours) + 1 }],
    mvp = run.mvpId && run.rows[run.mvpId] ? F.cupLine(run.mvpId, run.rows[run.mvpId]) : null,
    final = finalGame(v),
    upset = biggestUpset(v),
    size = eventSize(v);
  return (
    <div className="run-stats">
      <div className="run-table">
        <div>
          <h1 data-fm-focus tabIndex={-1}>{t("balanco.numerosDe", { event: td(v.name) })}</h1>
          <div role="group" aria-label={t("balanco.ordenar")}>
            {STATS.map(([id, label]) => <button key={id} type="button" aria-pressed={by === id} onClick={() => sort(id)}>{t(label)}</button>)}
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col">#</th><th scope="col">{t("balanco.jogador")}</th><th scope="col">{t("balanco.colMapas")}</th>
              {(["kills", "adr", "clutches", "rating"] as const).map((id) => (
                <th key={id} scope="col" data-by={by === id || undefined}>{t(STATS.find(([x]) => x === id)![1])}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ l, rank }) => (
              <tr key={l.playerId} data-mine={mine(l) || undefined} data-far={!top.some((x) => x.l === l) || undefined}>
                <td>{rank ?? "—"}</td>
                <th scope="row">
                  <Logo id={l.clubId} clubs={s.clubs} /> <a href={fmHref("hltv", "jogador", l.playerId)}>{l.nick}</a> <small><ClubLink id={l.clubId} clubs={s.clubs}>{tagOf(s, l.clubId)}</ClubLink></small>
                </th>
                <td>{l.maps}</td>
                <td data-by={by === "kills" || undefined}>{l.kills}</td>
                <td data-by={by === "adr" || undefined}>{decimal(l.adr, 1)}</td>
                <td data-by={by === "clutches" || undefined}>{l.clutches}</td>
                <td data-by={by === "rating" || undefined}>{decimal(l.rating, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <aside>
        {mvp && (
          <section className="run-mvp" data-mine={mine(mvp) || undefined}>
            <Portrait nick={mvp.nick} playerId={mvp.playerId} displayClubId={mvp.clubId} clubs={s.clubs} size="lg" />
            <div>
              <h2>{t("balanco.mvp")}</h2>
              <b>{mvp.nick}</b>
              <p>{clubOf(s, mvp.clubId)?.name}</p>
              <p><strong>{decimal(mvp.rating, 2)}</strong> {t("ut.rating")}</p>
              {/* A maior nota pode estar com quem caiu antes: sem esta frase, o prêmio pareceria errado. */}
              {F.leadersOf(run, "rating")[0].playerId !== mvp.playerId && <p>{t("balanco.finalista")}</p>}
            </div>
          </section>
        )}
        {final && <Game s={s} label={t("fm.bracket.final")} game={final} />}
        {upset && <Game s={s} label={t("balanco.zebra")} game={upset} />}
        <p>{t("balanco.tamanho", size)} <a href={fmHref("torneio", v.id)}>{t("fm.overview.seeTournament")}</a></p>
      </aside>
    </div>
  );
}
