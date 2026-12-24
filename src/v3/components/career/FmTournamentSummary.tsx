import { useState } from "react";
import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import { MAJOR_FIELD } from "../../data/tournaments";
import { CampaignLine } from "./Balance";
import { stageName, stageSize, stakeText } from "./bracket";
import { CupStage, StageTabs } from "./CupBoard";
import { boardStage, focusStage, wholeCup } from "./cupLayout";
import { roundShort } from "./cupText";
import FmDuel, { MapScene } from "./FmDuel";
import { fmHref } from "./fmRoutes";
import { dayFull, stakes } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { nextWindow } from "./overview";
import { cardName } from "./prepText";
import { statusText } from "./statusText";

/** Na reta final do corte do Major: onde o clube está em relação à linha. */
function CutNote({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const cut = F.cutLine(s, s.week) ?? F.cutLine(s, s.week + 1);
  return cut && (
    <p className="fm-cup-cut">
      <a href={fmHref("torneio", cut.id)}>
        {t(cut.inside ? "cut.lineIn" : "cut.lineOut", { name: td(cut.name), week: cut.week, rank: cut.rank, points: cut.points, last: MAJOR_FIELD })}
      </a>
    </p>
  );
}

/** O jogo do clube: quando, contra quem e o que ele muda. Depois do jogo, o placar e onde a campanha ficou. */
function ClubGame({ s, w, v }: { s: F.FmCareerState; w: FmWeek; v: FmCompetitionView }) {
  const { t } = useI18n();
  const { record, day } = w.context,
    fixture = w.context.fixture!,
    { node, bestOf } = fixture,
    map = mapName(w.mapId),
    at = record ? null : F.fixtureStakes(s),
    status = v.status === "UPCOMING" ? "" : statusText(v.status),
    run = record && F.campaignOf(s, record.competitionId ?? record.tournamentId),
    // O preparo que mais ajudou no jogo, com casos bastantes para dizer alguma coisa.
    paid = record?.prep?.find((r) => r.total >= F.FEW_CASES && r.pp > 0),
    round = node && `${v.stages.length > 1 ? `${stageName(v.stages[node.stage ?? 0])} · ` : ""}${roundShort(node.round)}`,
    chance = record ? null : w.chance;
  return (
    <div className="cup-next">
      <MapScene mapId={w.mapId} />
      <p className="cup-next-when">
        <b>{!record && day >= F.MATCH_DAY ? t("fm.overview.today") : dayFull(record?.day ?? F.MATCH_DAY)}</b>
        {round && <span>{round}</span>}
        <span>
          BO{bestOf} · {w.mapConfirmed ? map : t("fm.match.predicted", { map })}
        </span>
      </p>
      <div className="cup-next-duel">
        <FmDuel s={s} opponentId={fixture.opponentId} opponentName={record?.opponentName} ranks>
          {record && (
            <b className="fm-duel-score" data-result={record.result}>
              {record.scoreUser}–{record.scoreOpponent}
            </b>
          )}
        </FmDuel>
        {chance !== null && (
          <div className="fm-estimate">
            <b>{chance}%</b>
            <span>{t("fm.match.estimate")}</span>
            <b>{100 - chance}%</b>
            <progress value={chance} max={100} aria-label={t("fm.match.estimate") + " · " + w.club.tag} />
          </div>
        )}
      </div>
      {at ? (
        <dl className="cup-stakes">
          <div data-tone="up">
            <dt>{t("cup.ifWin")}</dt>
            <dd>{stakeText(at.win)}</dd>
          </div>
          <div data-tone="down">
            <dt>{t("cup.ifLose")}</dt>
            <dd>{stakeText(at.lose)}</dd>
          </div>
        </dl>
      ) : (
        <div className="cup-stakes">
          <p>
            {status && <b data-status={v.status}>{status}</b>}
            {record ? run && <CampaignLine c={run} /> : stakes(s)}
          </p>
          {record && paid && (
            <a className="fm-cup-paid" href={fmHref("resultado", record.id)}>{t("prep.fired.line", { name: cardName(paid), won: paid.won, total: paid.total })}</a>
          )}
        </div>
      )}
      <a className="cup-next-go" href={record ? fmHref("resultado", record.id) : fmHref("pre-jogo", fixture.key)}>
        {t(record ? "fm.overview.report" : "fm.match.preview")}
      </a>
    </div>
  );
}

function Cup({ s, w, v }: { s: F.FmCareerState; w: FmWeek; v: FmCompetitionView }) {
  const { t } = useI18n();
  const me = s.userClubId,
    [open, go] = useState(() => focusStage(v, me)),
    whole = v.hasBracket ? wholeCup(v, me) : null,
    shown = !v.hasBracket ? [] : (whole ?? [boardStage(v, open, me)]),
    st = v.stages[open];
  return (
    <section className="fm-ov-cup" aria-labelledby="fm-cup-title">
      <div className="cup-top">
        <div>
          <h2 id="fm-cup-title">{td(v.name)}</h2>
          <p className="fm-cup-where">
            {w.venue && <b className="fm-venue-name">{td(w.venue.arena)}</b>}
            {w.venue && ` · ${td(w.venue.city)}`}
            {v.hasBracket && !whole && <span> · {stageSize(st)}</span>}
          </p>
        </div>
        {v.hasBracket && !whole && v.stages.length > 1 && <StageTabs s={s} v={v} at={open} go={go} />}
        <a href={fmHref("torneio", v.id)}>{t("fm.overview.seeTournament")}</a>
      </div>
      <ClubGame s={s} w={w} v={v} />
      {shown.length > 0 && (
        <div id="cup-stage" className="cup-stage" {...(!whole && v.stages.length > 1 && { role: "tabpanel", "aria-labelledby": "cup-stage-" + open })}>
          {shown.map((x) => (
            <div key={x.stage}>
              {whole && whole.length > 1 && x.boards.length === 1 && <h3>{stageName(v.stages[x.stage])}</h3>}
              <CupStage s={s} v={v} stage={x} />
            </div>
          ))}
        </div>
      )}
      <CutNote s={s} />
    </section>
  );
}

/** O torneio da semana na Visão Geral: o próximo jogo, o que ele vale e a chave inteira da fase. */
export default function FmTournamentSummary({ s, w }: { s: F.FmCareerState; w: FmWeek }) {
  const { t } = useI18n();
  // Depois do jogo vale o registro: a queda no ranking já pode ter trocado o evento da semana.
  const id = w.context.record?.competitionId ?? F.currentCompetitionId(s),
    v = id ? F.getCompetitionView(s, id) : null;
  if (v && w.context.fixture) return <Cup key={`${v.id}-${v.focusId}-${v.status}`} s={s} w={w} v={v} />;
  const next = nextWindow(s),
    last = s.matchHistory[0];
  return (
    <section className="fm-ov-cup" aria-labelledby="fm-cup-title">
      <div className="fm-ov-head">
        <h2 id="fm-cup-title">{t(w.context.phase === "PAUSE" ? "career.pausaNoCircuito" : "fm.overview.noFixture")}</h2>
        <a href="#carreira/calendario">{t("career.calendario")}</a>
      </div>
      <div className="fm-ov-empty">
        {next && <p>{t("fm.overview.window", { name: next.event.name, week: next.week })}</p>}
        <CutNote s={s} />
        {last && (
          <a className="fm-outline" href={fmHref("resultado", last.id)}>
            {t("fm.overview.report")}
          </a>
        )}
      </div>
    </section>
  );
}
