import { useI18n } from "../../i18n";
import { getActiveTournamentForWeek } from "../../data/tournaments";
import * as F from "../../engine/career/fmCareer";
import type { MatchAsk } from "./MatchDialog";
import FmMapRates from "./FmMapRates";
import { Icon } from "../CsIcons";
import FmMatchHero from "./FmMatchHero";
import FmResultScreen from "./FmResultScreen";
import { fmHref, stopHref } from "./fmRoutes";
import { dayFull, stopTitle } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { FormMark } from "./FormMark";
import FmFaceOff from "./FmFaceOff";
import FmGamePlan from "./FmGamePlan";
import ChanceWhy from "./ChanceWhy";
import EventPath from "./EventPath";
import PrepCards from "./PrepCards";
import PrepMoves from "./PrepMoves";
import SeriesMaps from "./SeriesMaps";
import UpsetPlan from "./UpsetPlan";
import { weekSpotLines } from "./spotText";
import WatchChoice from "../WatchChoice";
import { readScreen } from "../viewPrefs";
import { useState } from "react";

/** Preparação do confronto da semana. Só abre a partida no dia dela, e só pelo botão. */
export default function FmPreMatchScreen({
  s,
  set,
  w,
  fixtureKey,
  onAsk,
  onVeto,
  covered = false,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  fixtureKey: string;
  onAsk: (ask: MatchAsk) => void;
  /** Abre o veto antes do dia do jogo, sem começar a partida. */
  onVeto: () => void;
  /** O veto está aberto por cima desta tela. */
  covered?: boolean;
}) {
  const { t } = useI18n();
  const [screen, look] = useState(readScreen);
  const past = s.matchHistory.find(
    (m) => F.fixtureKeyOf(m.season, m.tournamentId, m.opponentId, m.nodeId) === fixtureKey,
  );
  if (past) return <FmResultScreen s={s} id={past.id} />;
  const { fixture, day } = w.context,
    o = w.opponent;
  if (!fixture || fixture.key !== fixtureKey || !o)
    return (
      <div className="fm-record">
        <h1>{t("fm.match.preview")}</h1>
        <p role="status">
          {t("fm.match.gone")} <a href="#carreira/hub">{t("fm.advance.home")}</a>
        </p>
      </div>
    );
  const ready = F.canPlayFixture(s, fixtureKey),
    today = day >= F.MATCH_DAY,
    [first] = F.getAdvanceStops(s),
    blocker = today && !ready ? first : undefined,
    competition = F.currentCompetitionId(s),
    cup = competition ? F.getCompetitionView(s, competition) : null,
    met = s.matchHistory.filter((m) => m.opponentId === o.id),
    wins = met.filter((m) => m.result === "V").length,
    series = w.series,
    label = series && series.bestOf > 1 && s.veto.completed ? t("cup.playMap", { map: series.maps.length + 1, name: mapName(w.mapId) }) : t("fm.match.play"),
    heat = F.rivalryHeat(s, o.id),
    event = getActiveTournamentForWeek(s),
    pressure = event && F.matchPressure(s, o.id, event.pressure),
    // De baixa para média nada muda em campo.
    tight = !!event && pressure !== event.pressure && pressure !== "MEDIA",
    // Contra o favorito o assunto da tela é por onde ganhar, e o resto desce.
    upset = F.upsetView(s),
    // Antes do dia do jogo o plano ainda não foi ensaiado: o "hoje" do quadro é o mesmo da conta dele.
    plain = upset && !today ? { s: F.withoutUpset(s), w: { ...w, chance: F.upsetSum(upset, null).now } } : { s, w },
    notes = [...weekSpotLines(s).map((x) => x.text), ...(tight ? [t("study.classicPressure")] : [])],
    path = cup?.hasBracket && <EventPath key={fixtureKey} s={s} v={cup} />,
    facts = (
      <dl className="fm-facts">
        <div>
          <dt>{t("fm.match.vetoFormat", { format: s.veto.format })}</dt>
          <dd>{s.veto.completed ? t("fm.match.vetoDone") : w.vetoStarted ? t("career.vetoIncompleto") : "—"}</dd>
        </div>
        <div>
          <dt>{t("fm.pre.last")}</dt>
          <dd>{met.length ? <a href={fmHref("resultado", met[0].id)}>{met[0].scoreUser}–{met[0].scoreOpponent} · {met[0].tournamentName}</a> : t("fm.pre.first")}</dd>
        </div>
        {met.length > 1 && (
          <div>
            <dt>{t("cup.h2h")}</dt>
            <dd>{wins}–{met.length - wins}</dd>
          </div>
        )}
        {heat > 0 && (
          <div>
            <dt>{t("press.rivalidade")}</dt>
            <dd>{heat >= F.CLASSIC_HEAT ? t("study.classic") : `${Math.round(heat)}/100`}</dd>
          </div>
        )}
        {w.crowd && (
          <div>
            <dt>{t("fm.match.crowd")}</dt>
            <dd>{w.crowd.userPct}%</dd>
          </div>
        )}
        {[w.club, o].map((c) => (
          <div key={c.id}>
            <dt>{t("fm.pre.form", { tag: c.tag })}</dt>
            <dd className="fm-form-run">{c.form.slice(-5).map((r, i) => <FormMark key={i} r={r} />)}</dd>
          </div>
        ))}
      </dl>
    );
  return (
    <div className="fm-prematch" data-upset={!!upset || undefined}>
      <div className="fm-page-head">
        <h1 tabIndex={-1} data-fm-focus>
          {t("fm.match.preview")}
        </h1>
        <small>
          {!today
            ? t("fm.match.early", { day: dayFull(F.MATCH_DAY) })
            : day > F.MATCH_DAY
              ? t("fm.match.late")
              : t("fm.overview.matchToday", { tag: o.tag })}
        </small>
      </div>
      {!upset && path}
      <section className="fm-prematch-card">
        <FmMatchHero s={s} w={w} rival={o} covered={covered} />
        {series && s.veto.completed && <SeriesMaps bestOf={series.bestOf} maps={series.maps} order={s.veto.pickedMaps} />}
        {(!upset || notes.length > 0 || blocker || ready) && <div className="fm-kickoff">
        {!upset && facts}
        {notes.map((x) => <p key={x} className="fm-note">{x}</p>)}
        {blocker && (
          <p className="fm-blocker">
            <span>{stopTitle(s, blocker)}</span>
            <a className="fm-outline" href={stopHref(s, blocker)}>
              {t("fm.advance.resolve")}
            </a>
          </p>
        )}
        {ready && (
          <div className="fm-kickoff-go">
          <WatchChoice onScreen={look} map={s.liveMatch?.mapId ?? (s.veto.completed ? w.mapId : null)} venue={w.venue?.id} />
          <div className="fm-actions">
            <button className="fm-cta" onClick={() => onAsk("PLAY")}>
              {s.veto.completed ? `${label} · ${screen === "3D" ? "3D" : t("live.minimapa")}` : t("fm.veto.go")} <Icon name="Avançar" size={20} />
            </button>
            <button className="fm-outline" onClick={() => onAsk("DELEGATE")}>
              {t("fm.sim.title")}
            </button>
            {cup && (
              <button className="fm-textlink" onClick={() => onAsk("REST")}>
                {t("cup.simRest")}
              </button>
            )}
          </div>
          </div>
        )}
        </div>}
      </section>
      {upset && (
        <>
          <UpsetPlan s={s} set={set} view={upset} onVeto={onVeto} />
          {path}
          {facts}
        </>
      )}
      <div className="fm-matchday">
        <div>
          <ChanceWhy {...plain} />
          <FmFaceOff s={s} w={w} />
          <FmMapRates w={w} />
        </div>
        <div className="fm-matchday-prep">
          <PrepCards s={s} map={w.mapId} />
          <PrepMoves s={s} set={set} w={w} onVeto={onVeto} />
          {/* Quem escolheu bagunçar o jogo já escolheu o ritmo. */}
          {upset?.chosen?.path !== "CHAOS" && <FmGamePlan s={s} set={set} w={w} />}
          {competition && <a href={fmHref("torneio", competition)}>{t("fm.overview.seeTournament")}</a>}
        </div>
      </div>
    </div>
  );
}
