// Etapa 2, os jogadores do clube: a nota de cada um no campeonato contra a que ele costuma ter, e o melhor mapa dele.
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { CupLine, FmCompetitionView } from "../../../engine/career/fmCareer";
import type { FmCupRun } from "../../../engine/career/types";
import Portrait from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { findPlayer, signedDecimal, tagOf } from "../fmText";
import { decimal, mapName } from "../fmWeek";
import { ROLE } from "../roles";
import { mapRecord } from "./campaignText";

function Card({ s, run, line: l, first }: { s: F.FmCareerState; run: FmCupRun; line: CupLine; first: boolean }) {
  const { t } = useI18n(),
    p = findPlayer(s, l.playerId),
    usual = p && "stats" in p ? Math.round((l.rating - p.stats.rating) * 100) / 100 : null,
    best = run.best[l.playerId];
  return (
    <li className="arr-player" data-first={first || undefined}>
      <div className="arr-photo">
        <Portrait nick={l.nick} playerId={l.playerId} displayClubId={l.clubId} clubs={s.clubs} size="lg" />
        {run.mvpId === l.playerId && <p><b>{t("balanco.mvp")}</b></p>}
      </div>
      <div className="arr-who">
        <h2>{p ? <a href={fmHref("hltv", "jogador", l.playerId)}>{l.nick}</a> : l.nick}</h2>
        <p>{[p && td(ROLE[p.role]), t("balanco.mapas", { maps: l.maps })].filter(Boolean).join(" · ")}</p>
        <p className="arr-level">
          <span className="fm-sr">{t("ut.rating")} </span>
          <b>{decimal(l.rating, 2)}</b>
        </p>
      </div>
      {!!usual && <p className="run-usual"><b data-tone={usual > 0 ? "up" : "down"}>{signedDecimal(usual)}</b> {t("balanco.costume")}</p>}
      <dl className="run-line">
        <div><dt><abbr title={t("balanco.kda")}>K/A/D</abbr></dt><dd>{l.kills}/{l.assists}/{l.deaths}</dd></div>
        <div><dt>{t("roster.adr")}</dt><dd>{decimal(l.adr, 1)}</dd></div>
        <div><dt>{t("roster.kast2")}</dt><dd>{decimal(l.kast, 0)}%</dd></div>
        <div><dt><abbr title={t("tab.hs")}>HS</abbr></dt><dd>{l.hs}%</dd></div>
        <div><dt>{t("hltv.clutches")}</dt><dd>{l.clutches}</dd></div>
      </dl>
      {best && (
        <p className="run-best">
          <span>{t("balanco.melhorMapa")}</span>
          <b>{decimal(best.rating, 2)}</b> {t("balanco.mapaContra", { map: mapName(best.mapId), tag: tagOf(s, best.opponentId) })}
          {best.kills !== undefined && ` · ${best.kills}–${best.deaths}`}
        </p>
      )}
    </li>
  );
}

export default function PlayersStep({ s, v, run }: { s: F.FmCareerState; v: FmCompetitionView; run: FmCupRun }) {
  const { t } = useI18n(),
    lines = Object.entries(run.rows).map(([id, row]) => F.cupLine(id, row)).filter((l) => l.clubId === s.userClubId).sort((a, b) => b.rating - a.rating),
    top = (by: "rating" | "kills" | "clutches") => [...lines].sort((a, b) => b[by] - a[by])[0],
    [won, lost] = mapRecord(v);
  if (!lines.length) return null;
  const reads = [
    ["balanco.melhorNota", top("rating"), decimal(top("rating").rating, 2)],
    ["balanco.maisAbates", top("kills"), top("kills").kills],
    ...(top("clutches").clutches ? [["balanco.maisClutches", top("clutches"), top("clutches").clutches] as const] : []),
  ] as const;
  return (
    <div className="arr-squad">
      <div className="arr-read">
        <div>
          <h1 data-fm-focus tabIndex={-1}>{t("balanco.jogadores")}</h1>
          <p>{td(v.name)} · {t("balanco.emMapas", { record: `${won}–${lost}` })}</p>
        </div>
        <ul>
          {reads.map(([label, who, figure]) => (
            <li key={label}><span>{t(label)}</span><b>{who.nick} <em>{figure}</em></b></li>
          ))}
        </ul>
      </div>
      <ul className="arr-five">{lines.map((l, i) => <Card key={l.playerId} s={s} run={run} line={l} first={!i} />)}</ul>
    </div>
  );
}
