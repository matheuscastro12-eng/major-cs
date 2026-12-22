import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import Portrait from "../PlayerJerseyPortrait";
import type { MatchAsk } from "./MatchDialog";
import FmMapRates from "./FmMapRates";
import { Icon } from "../CsIcons";
import FmDuel, { MapScene } from "./FmDuel";
import FmResultScreen from "./FmResultScreen";
import { fmHref, stopHref } from "./fmRoutes";
import { dayFull, stakes, stopTitle } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { ROLE } from "./roles";

/** Preparação do confronto da semana. Só abre a partida no dia dela, e só pelo botão. */
export default function FmPreMatchScreen({
  s,
  w,
  fixtureKey,
  onAsk,
}: {
  s: F.FmCareerState;
  w: FmWeek;
  fixtureKey: string;
  onAsk: (ask: MatchAsk) => void;
}) {
  const { t } = useI18n();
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
    map = mapName(w.mapId);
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
        <div className="fm-match-stage">
        <MapScene mapId={w.mapId} />
        <div className="fm-card-head">
          <b className="fm-venue-name">{w.tournament?.name ?? fixture.tournamentName}</b>
          {w.venue && (
            <small>
              {td(w.venue.arena)} · {td(w.venue.city)}
            </small>
          )}
        </div>
        <FmDuel s={s} opponentId={o.id} ranks />
        <p className="fm-stakes">{stakes(s)}</p>
        </div>
        <div className="fm-kickoff">
        <dl className="fm-facts">
          <div>
            <dt>{t("tactics.mapa")}</dt>
            <dd>{w.mapConfirmed ? map : t("fm.match.predicted", { map })}</dd>
          </div>
          <div>
            <dt>{t("fm.match.vetoFormat", { format: s.veto.format })}</dt>
            <dd>{s.veto.completed ? t("career.confirmado") : w.vetoStarted ? t("career.vetoIncompleto") : "—"}</dd>
          </div>
          {w.chance !== null && (
            <div>
              <dt>{t("fm.match.estimate")}</dt>
              <dd>{w.chance}%</dd>
            </div>
          )}
          {w.crowd && (
            <div>
              <dt>{t("fm.match.crowd")}</dt>
              <dd>{w.crowd.userPct}%</dd>
            </div>
          )}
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
          <div className="fm-actions">
            <button className="fm-cta" onClick={() => onAsk("PLAY")}>
              {t("fm.match.play")} · 3D <Icon name="Avançar" size={20} />
            </button>
            <button className="fm-outline" onClick={() => onAsk("DELEGATE")}>
              {t("fm.sim.title")}
            </button>
          </div>
        )}
        </div>
      </section>
      <section className="fm-prep" aria-labelledby="fm-prepare-title">
        <div>
        <h2 id="fm-prepare-title">{t("fm.match.prepare")}</h2>
        <ul className="fm-prematch-five">
          {F.orderedStarters(s).map((p) => (
            <li key={p.id}>
              <Portrait nick={p.nick} playerId={p.id} displayClubId={w.club.id} clubs={s.clubs} size="sm" />
              <a href={fmHref("elenco", p.id)}>{p.nick}<small>{td(ROLE[p.role])}</small></a>
              <span data-high={p.fatigue > 65 || undefined}>
                {t("roster.fadiga")} <b>{Math.round(p.fatigue)}</b>
              </span>
            </li>
          ))}
        </ul>
        <div className="fm-actions">
          <a className="fm-outline" href={fmHref("tatica", w.mapId, "veto")}>
            {t(w.vetoPending ? "fm.match.finishVeto" : "fm.choice.veto")}
          </a>
          <a className="fm-outline" href="#carreira/sala">
            {t("fm.overview.study", { tag: o.tag })}
          </a>
          <a className="fm-outline" href="#carreira/elenco">
            {t("career.elenco")}
          </a>
          {competition && (
            <a className="fm-outline" href={fmHref("torneio", competition)}>
              {t("fm.overview.seeTournament")}
            </a>
          )}
        </div>
        </div>
        <FmMapRates w={w} />
      </section>
    </div>
  );
}
