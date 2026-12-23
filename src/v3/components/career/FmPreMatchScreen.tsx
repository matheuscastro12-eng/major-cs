import { useI18n } from "../../i18n";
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
import FmWorkPlan from "./FmWorkPlan";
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
    (m) => F.fixtureKeyOf(m.season, m.tournamentId, m.opponentId) === fixtureKey,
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
    met = s.matchHistory.find((m) => m.opponentId === o.id),
    review = s.demoReview?.opponentId === o.id ? s.demoReview : null,
    checks = [
      { label: t("fm.pre.check.veto"), done: s.veto.completed, href: "" },
      { label: t("fm.pre.check.demo"), done: !!review, href: "#carreira/sala" },
      { label: t("fm.pre.check.antiStrat"), done: !!review?.selectedAntiStratId, href: "#carreira/sala" },
      { label: t("fm.pre.check.rest"), done: F.orderedStarters(s).every((p) => p.fatigue <= 65), href: "#carreira/elenco" },
    ];
  return (
    <div className="fm-prematch">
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
      <section className="fm-prematch-card">
        <FmMatchHero s={s} w={w} rival={o} covered={covered} />
        <div className="fm-kickoff">
        <dl className="fm-facts">
          <div>
            <dt>{t("fm.match.vetoFormat", { format: s.veto.format })}</dt>
            <dd>{s.veto.completed ? t("career.confirmado") : w.vetoStarted ? t("career.vetoIncompleto") : "—"}</dd>
          </div>
          <div>
            <dt>{t("fm.pre.last")}</dt>
            <dd>{met ? `${met.scoreUser}–${met.scoreOpponent} · ${mapName(met.mapId)}` : t("fm.pre.first")}</dd>
          </div>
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
          <WatchChoice onScreen={look} />
          <div className="fm-actions">
            <button className="fm-cta" onClick={() => onAsk("PLAY")}>
              {s.veto.completed ? `${t("fm.match.play")} · ${screen === "3D" ? "3D" : t("live.minimapa")}` : t("fm.veto.go")} <Icon name="Avançar" size={20} />
            </button>
            <button className="fm-outline" onClick={() => onAsk("DELEGATE")}>
              {t("fm.sim.title")}
            </button>
          </div>
          </div>
        )}
        </div>
      </section>
      <div className="fm-matchday">
        <div>
          <FmFaceOff s={s} w={w} />
          <FmMapRates w={w} />
        </div>
        <div>
          <FmWorkPlan s={s} set={set} />
          <FmGamePlan s={s} set={set} w={w} />
          <section className="fm-checks" aria-labelledby="fm-prepare-title">
            <h2 id="fm-prepare-title">{t("fm.match.prepare")}</h2>
            <ul>
              {checks.map(({ label, done, href }) => (
                <li key={label} data-done={done || undefined}>
                  {href ? <a href={href}>{label}</a> : done ? <b>{label}</b> : <button onClick={onVeto}>{label}</button>}
                  <span>{t(done ? "fm.pre.done" : "fm.pre.todo")}</span>
                </li>
              ))}
            </ul>
            {competition && <a href={fmHref("torneio", competition)}>{t("fm.overview.seeTournament")}</a>}
          </section>
        </div>
      </div>
    </div>
  );
}
