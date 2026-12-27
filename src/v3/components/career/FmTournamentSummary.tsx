import { useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { canRushDebut, rushDebut } from "../../engine/career/firstMatch";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import { getCalendarWeek, MAJOR_FIELD, VENUE_THEMES } from "../../data/tournaments";
import ClubLink from "../ClubLink";
import { Icon } from "../CsIcons";
import { go } from "../motion/screen";
import { Logo } from "../PlayerJerseyPortrait";
import { CampaignLine } from "./Balance";
import { stageName, stageSize, stakeText } from "./bracket";
import { CupStage, StageTabs } from "./CupBoard";
import { boardStage, focusStage, wholeCup } from "./cupLayout";
import { useCupMoment } from "./cupMoment";
import { firstNames, roundShort } from "./cupText";
import FmDuel, { MapScene } from "./FmDuel";
import { fmHref, stopHref } from "./fmRoutes";
import { clubOf, dayFull, placeText, stakes, tagOf } from "./fmText";
import { mapName, moneyK, saturdayPct } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { nextEvent } from "./nextEvent";
import { cardName } from "./prepText";
import EntryNote from "./entry/EntryNote";
import SundayCup from "./entry/SundayCup";
import { winsText } from "./entry/entryText";
import SpotNote from "./SpotNote";
import { spotLines } from "./spotText";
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
      {!cut.inside && " " + winsText(s, cut.points)}
    </p>
  );
}

/** O jogo do clube: quando, contra quem e o que ele muda. Depois do jogo, o placar e onde a campanha ficou. */
function ClubGame({ s, set, w, v }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; w: FmWeek; v: FmCompetitionView }) {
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
    // O comando da barra já é o pré-jogo.
    led = F.getAdvanceStops(s)[0]?.kind === "FIXTURE",
    round = node && `${v.stages.length > 1 ? `${stageName(v.stages[node.stage ?? 0])} · ` : ""}${roundShort(node.round)}`,
    chance = record ? null : w.chance,
    // Até sábado o treino marcado ainda mexe nela.
    saturday = useMemo(() => saturdayPct(s), [s]),
    debut = canRushDebut(s),
    estimate = t(saturday === null ? "fm.match.estimate" : "fm.match.estimateToday");
  const play = () => {
    const { state, stop } = rushDebut(s);
    go(stop ? stopHref(state, stop) : fmHref("pre-jogo", fixture.key), () => set(state));
  };
  return (
    <div className="cup-next" data-travel-from="jogo">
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
            <b className="fm-duel-score" data-result={record.result} data-travel="placar">
              {record.scoreUser}–{record.scoreOpponent}
            </b>
          )}
        </FmDuel>
        {chance !== null && (
          <div className="fm-estimate" style={saturday === null ? undefined : ({ "--then": `${saturday}%` } as CSSProperties)}>
            <b>{chance}%</b>
            <span>{estimate}</span>
            <b>{100 - chance}%</b>
            <progress value={chance} max={100} aria-label={`${estimate} · ${w.club.tag}`} />
            {saturday !== null && <p>{t("chance.saturday", { pct: saturday })}</p>}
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
      {!led && (
        <a className="cup-next-go" href={record ? fmHref("resultado", record.id) : fmHref("pre-jogo", fixture.key)}>
          {t(record ? "fm.overview.report" : "fm.match.preview")}
        </a>
      )}
      {debut && (
        <div className="cup-debut">
          <button type="button" className="fm-cta" onClick={play}>{t("debut.play")} <Icon name="Avançar" size={20} /></button>
          <p>{t("debut.note")}</p>
        </div>
      )}
    </div>
  );
}

/** Um evento: nome, fases e a chave da fase aberta. `line` vai embaixo do nome; `children`, entre o nome e a chave. */
function CupEvent({ s, v, start, line, children }: { s: F.FmCareerState; v: FmCompetitionView; start: number; line?: ReactNode; children?: ReactNode }) {
  const { t } = useI18n();
  const me = s.userClubId,
    [open, go] = useState(start),
    whole = v.hasBracket ? wholeCup(v, me) : null,
    shown = !v.hasBracket ? [] : (whole ?? [boardStage(v, open, me)]),
    tabs = v.hasBracket && !whole && v.stages.length > 1,
    root = useRef<HTMLElement>(null);
  useCupMoment(root, s, v, shown);
  return (
    <section ref={root} aria-labelledby="cup-name">
      <div className="cup-top">
        <div>
          <h2 id="cup-name">{td(v.name)}</h2>
          <p className="fm-cup-where">
            {line ?? (
              <>
                <Venue id={v.tournament.venue} />
                {v.hasBracket && !whole && <span> · {stageSize(v.stages[open])}</span>}
              </>
            )}
          </p>
        </div>
        {tabs && <StageTabs s={s} v={v} at={open} go={go} />}
        <a href={fmHref("torneio", v.id)}>{t("fm.overview.seeTournament")}</a>
      </div>
      {children}
      {shown.length > 0 && (
        <div id="cup-stage" className="cup-stage" {...(tabs && { role: "tabpanel", "aria-labelledby": "cup-stage-" + open })}>
          {shown.map((x) => (
            <div key={x.stage}>
              {shown.length > 1 && x.boards.length === 1 && <h3>{stageName(v.stages[x.stage])}</h3>}
              <CupStage s={s} v={v} stage={x} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const Venue = ({ id }: { id: keyof typeof VENUE_THEMES }) => (
  <>
    <b className="fm-venue-name">{td(VENUE_THEMES[id].arena)}</b> · {td(VENUE_THEMES[id].city)}
  </>
);

/** Semana sem jogo: o próximo evento do clube, o que garante o lugar dele, a taça e quem deve estar lá. */
function Ahead({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const next = useMemo(() => nextEvent(s), [s]),
    door = F.nextDoor(s);
  if (!next) return null;
  const { event, week } = next,
    { size, stages } = F.FORMATS[event.format!],
    invited = event.kind === "MAJOR" && s.majorInvites?.cycle === event.majorCycle,
    // O lugar que saiu de um qualificatório vale mais que a conta do ranking.
    held = F.heldSpots(s).find((x) => x.event.id === event.id && x.spot.season === next.season);
  return (
    <section aria-labelledby="cup-ahead" style={{ "--fm-venue": VENUE_THEMES[event.venue].accent } as CSSProperties}>
      <div className="cup-top">
        <div>
          <h2 id="cup-ahead">{td(event.name)}</h2>
          <p className="fm-cup-where">
            <Venue id={event.venue} />
            <span> · {t("cup.size.title", { teams: size })}</span>
          </p>
        </div>
        <p className="cup-plan-line">{stages.map(stageName).join(" › ")}</p>
        {next.season === s.season && <a href={fmHref("torneio", next.id)}>{t("fm.overview.seeTournament")}</a>}
      </div>
      <div className="cup-next" data-ahead>
        <p className="cup-next-when">
          <b>{t("calendar.semana2", { week })}</b>
          <span>{next.season > s.season ? `${t("fm.overview.seasonBasis")} ${next.season}` : next.ahead === 1 ? t("cup.next.soon") : t("cup.next.weeks", { weeks: next.ahead })}</span>
          <span>{td(getCalendarWeek(week).label)}</span>
        </p>
        <div className="cup-field">
          <small id="cup-field">{t("cup.next.field")}</small>
          <ol aria-labelledby="cup-field" data-size={next.field.length}>
            {next.field.map((id) => (
              <li key={id} title={clubOf(s, id)?.name} data-me={id === s.userClubId || undefined}>
                <span aria-hidden="true"><Logo id={id} clubs={s.clubs} /></span>
                <b><ClubLink id={id} clubs={s.clubs} row>{tagOf(s, id)}</ClubLink></b>
              </li>
            ))}
          </ol>
        </div>
        <dl className="cup-stakes">
          <div data-tone="up">
            <dt>{t("cup.next.spot")}</dt>
            <dd>
              {held ? t("spot.from", { from: td(held.spot.from.name), week: held.spot.from.week })
                : invited ? t("cup.next.invited")
                : event.maxVrsRank < s.clubs.length ? t("cup.next.byRank", { rank: F.getUserClub(s).vrsRank, last: event.maxVrsRank })
                : t("cup.next.open")}
            </dd>
          </div>
          <div>
            <dt>{t("fm.bracket.title")}</dt>
            <dd>{moneyK(F.clubPrizeK(event, [1, 1]))}</dd>
          </div>
        </dl>
        <a className="cup-next-go" href={fmHref("calendario", String(week))}>{t(next.season === s.season && F.weekEntry(s, week) ? "entry.change" : "career.calendario")}</a>
      </div>
      {door && (
        <p className="fm-cup-cut">{t(door.points === 1 ? "entry.doorOne" : "entry.door", { rank: door.rank, points: door.points, events: firstNames(door.events) })}</p>
      )}
      <SpotNote lines={spotLines(s).slice(0, 1)} />
      <EntryNote s={s} after={next.season === s.season ? week : undefined} />
      <CutNote s={s} />
    </section>
  );
}

/** O evento que o clube acabou de jogar: até onde foi, o que levou e quem ficou com a taça. */
function LastEvent({ s, v }: { s: F.FmCareerState; v: FmCompetitionView }) {
  const { t } = useI18n();
  const run = F.campaignOf(s, v.id, v.season),
    champion = v.championId && v.championId !== s.userClubId ? clubOf(s, v.championId) : undefined;
  return (
    <CupEvent
      s={s}
      v={v}
      // Evento em andamento sem o clube abre na fase que se joga agora; o encerrado, onde a campanha acabou.
      start={v.phase === "CLOSED" ? focusStage(v, s.userClubId) : v.stage}
      line={
        <>
          <b className="fm-venue-name" data-status={v.status}>{statusText(v.status)}{v.place && v.place[1] > 2 && ` · ${placeText(v.place)}`}</b>
          {run && <> · <CampaignLine c={run} /></>}
          {champion && ` · ${t("fm.status.champion")}: ${champion.name}`}
        </>
      }
    />
  );
}

/** O torneio na Visão Geral. Com jogo na semana: o próximo jogo e a chave da fase. Sem jogo: o próximo evento e a chave do último. */
export default function FmTournamentSummary({ s, set, w }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; w: FmWeek }) {
  const { t } = useI18n();
  // Depois do jogo vale o registro: a queda no ranking já pode ter trocado o evento da semana.
  const id = w.context.record?.competitionId ?? F.currentCompetitionId(s),
    v = id ? F.getCompetitionView(s, id) : null;
  if (v && w.context.fixture)
    return (
      <div className="fm-ov-cup">
        <SundayCup s={s} set={set} />
        <CupEvent key={`${v.id}-${v.focusId}-${v.status}`} s={s} v={v} start={focusStage(v, s.userClubId)}>
          <ClubGame s={s} set={set} w={w} v={v} />
        </CupEvent>
        <SpotNote lines={spotLines(s).slice(0, 1)} />
        <EntryNote s={s} />
        <CutNote s={s} />
      </div>
    );
  const last = s.matchHistory[0],
    seen = last?.competitionId ? F.getCompetitionView(s, last.competitionId) : null;
  return (
    <div className="fm-ov-cup">
      <Ahead s={s} />
      {seen?.hasBracket ? <LastEvent key={seen.id} s={s} v={seen} /> : last && (
        <a className="fm-outline" href={fmHref("resultado", last.id)}>
          {t("fm.overview.report")}
        </a>
      )}
    </div>
  );
}
