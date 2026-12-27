// A jornada: os anos, os clubes, os feitos, a escada do mix ao topo do mundo e o rival da geração.
import * as S from "../../../engine/solo/soloCareer";
import type { SoloFeat, SoloSeasonView, SoloSpell } from "../../../engine/solo/glory/types";
import { getClubById, REAL_CLUBS } from "../../../data/realTeams";
import { formatDecimal, formatNumber, formatPercent, td, useI18n } from "../../../i18n";
import { SOLO_PORTAL } from "../../clubHref";
import ClubLink from "../../ClubLink";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { Bar } from "../../ui";
import "./glory.css";

const times = (name: string, n: number) => (n > 1 ? `${name} ×${n}` : name);
const nameOf = (id: string) => getClubById(id)?.name ?? id;

function Club({ id }: { id: string | null }) {
  const { t } = useI18n();
  return id ? (
    <span className="rg-club"><Logo id={id} /><b><ClubLink id={id} base={SOLO_PORTAL} clubs={REAL_CLUBS}>{nameOf(id)}</ClubLink></b></span>
  ) : <span className="rg-club"><b>{t("rp.glory.ladder")}</b></span>;
}

function Season({ p }: { p: SoloSeasonView }) {
  const { t } = useI18n();
  const prizes = [
    ...p.trophies.map((name) => ({ cup: true, text: td(name) })),
    ...(p.mvps ? [{ cup: true, text: times("MVP", p.mvps) }] : []), ...(p.evps ? [{ cup: false, text: times("EVP", p.evps) }] : []),
    ...(p.top20 ? [{ cup: true, text: `DRAFT5 Top 20 #${p.top20}` }] : []),
  ];
  return (
    <li data-live={p.live || undefined}>
      <div className="rg-year">
        <b>{p.season}</b>
        {p.live && <span>{t("rp.glory.live")}</span>}
      </div>
      <div>
        <h3 className="fm-sr">{t("app.temporada")} {p.season}</h3>
        {p.clubIds.length > 0 && <p className="rg-clubs">{p.clubIds.map((id, i) => <Club key={i} id={id} />)}</p>}
        {p.maps > 0 ? (
          <dl className="rg-line">
            <div><dt>{t("rp.glory.maps")}</dt><dd>{p.maps}</dd></div>
            <div><dt>{t("rp.glory.wins")}</dt><dd>{p.wins}</dd></div>
            <div><dt>{t("rp.glory.kd")}</dt><dd>{p.kills}–{p.deaths}</dd></div>
            <div><dt>{t("solo.rc.rating")}</dt><dd>{formatDecimal(p.ratingSum / p.maps, 2)}</dd></div>
            {p.overall !== undefined && <div><dt>OVR</dt><dd>{Math.round(p.overall)}</dd></div>}
          </dl>
        ) : <p>{t(p.live ? "rp.glory.season.none" : "rp.glory.season.lost")}</p>}
        {p.best && <p>{t("rp.glory.season.best", { name: td(p.best.opponentName), rating: formatDecimal(p.best.rating, 2), week: p.best.week })}</p>}
        {prizes.length > 0 && <ul className="rg-prizes">{prizes.map(({ cup, text }, i) => <li key={i} data-cup={cup || undefined}>{text}</li>)}</ul>}
      </div>
    </li>
  );
}

function Spell({ x }: { x: SoloSpell }) {
  const { t } = useI18n();
  return (
    <li>
      <Club id={x.clubId} />
      <span>{x.from.season === x.to.season ? `${t("app.temporada")} ${x.from.season}` : t("rp.glory.span", { from: x.from.season, to: x.to.season })}</span>
      <span>{x.maps ? t("rp.glory.shirts.line", { maps: x.maps, wins: x.wins }) : t("rp.glory.spell.new")}</span>
      <b className="rg-num">{x.maps ? formatDecimal(x.ratingSum / x.maps, 2) : "–"}</b>
    </li>
  );
}

function Feat({ f }: { f: SoloFeat }) {
  const { t } = useI18n();
  const value = f.id === "RATING" || f.id === "ESTREIA" ? formatDecimal(f.value!, 2) : f.id === "CLUTCH" ? `1v${f.value}` : f.value,
    when = f.season !== undefined && t("rp.glory.when", { season: f.season, week: f.week ?? 0 });
  return (
    <div>
      <dt>{t(`rp.glory.feat.${f.id}`)}</dt>
      <dd>
        {f.id === "TITULO" ? <b>{td(f.name ?? "")}</b> : <b>{value}</b>}
        {f.night && <span>{t("rp.glory.versus", { name: td(f.night.opponentName), score: f.night.score })}</span>}
        {when && <span>{when}</span>}
      </dd>
    </div>
  );
}

/** Os dez degraus, com o que falta. */
function Ladder({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const goal = S.getSoloNextGoal(s),
    done = (step: S.SoloLadderStep) => s.milestones.includes(step.id) || step.done(s),
    count = S.SOLO_LADDER.filter(done).length;
  return (
    <section>
      <h2>{t("solo.doMixAoTopoDoMundo")}</h2>
      <Bar label={t("solo.degrausDaJornada")} value={count} max={S.SOLO_LADDER.length} text={`${count}/${S.SOLO_LADDER.length}`} />
      <ol className="rg-steps">
        {S.SOLO_LADDER.map((step) => {
          const state = done(step) ? "done" : step.id === goal?.id ? "now" : undefined;
          return (
            <li key={step.id} data-state={state} aria-current={state === "now" ? "step" : undefined}>
              <b>{td(step.label)}</b>
              <span>+{formatNumber(step.xp)} XP</span>
              <p>{state === "done" ? t("solo.feito") : td(step.hint)}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Nemesis({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const wait = S.soloDuelIn(s),
    { won, lost } = s.duels ?? { won: 0, lost: 0 },
    mine = S.getSoloOverall(s.player),
    last = s.history.filter((r) => r.duel).slice(0, 5);
  return (
    <section>
      <h2>{t("solo.oRivalDaSuaGeracao")}</h2>
      <div className="rg-duel">
        <div><Portrait size="sm" nick={s.player.nick} displayClubId={s.contract?.clubId ?? ""} /><b>{s.player.nick}</b><span>OVR {mine}</span></div>
        <strong aria-label={t("rp.glory.duel.score", { won, lost })}>{won}–{lost}</strong>
        <div><Portrait size="sm" nick={s.nemesis.nick} displayClubId={s.nemesis.clubId ?? ""} /><b>{s.nemesis.nick}</b><span>OVR {Math.round(s.nemesis.overall)}</span></div>
      </div>
      <p>{t("solo.ovrContraOsSeusSobeJunto", { overall: Math.round(s.nemesis.overall), soloOverall: mine })}</p>
      <p>{s.duels ? t("solo.duel.score", { ...s.duels }) : t("solo.duel.none")}</p>
      {last.length > 0 && (
        <ul className="rg-list" data-cols="duel">
          {last.map((r) => (
            <li key={r.id}>
              <span>{t("rp.glory.when", { season: r.season, week: r.week })}</span>
              <span>{t(r.duel!.won ? "rp.glory.duel.won" : "rp.glory.duel.lost")}</span>
              <b className="rg-num">{formatDecimal(r.rating, 2)} × {formatDecimal(r.duel!.rating, 2)}</b>
            </li>
          ))}
        </ul>
      )}
      <p>
        {S.getSoloFixture(s)?.duel && !S.hasPlayedSoloWeek(s) ? t("solo.duel.now")
          : wait === null ? t("solo.duel.table") : t(wait === 1 ? "solo.duel.nextOne" : "solo.duel.next", { n: wait })}{" "}
        {t("solo.duel.rule")}
      </p>
    </section>
  );
}

export default function CareerBook({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const { maps, wins, ratingSum, momentsWon, momentsPlayed } = s.careerStats,
    feats = S.getSoloFeats(s),
    foes = S.getSoloRivalries(s),
    seasons = S.getSoloSeasons(s),
    short = seasons.filter((p) => p.partial && p.maps > 0).map((p) => p.season).reverse();
  return (
    <div className="rg">
      <div className="rg-head">
        <h1 data-fm-focus tabIndex={-1}>{t("solo.jornada")}</h1>
        <p>{maps ? t("rp.glory.book.sum", { nick: s.player.nick, seasons: s.season, clubs: s.immersion.hall.jerseys.length }) : t("rp.glory.book.empty")}</p>
      </div>
      {maps > 0 && (
        <dl className="rg-totals">
          <div><dt>{t("rp.glory.maps")}</dt><dd>{formatNumber(maps)}</dd></div>
          <div><dt>{t("rp.glory.winrate")}</dt><dd>{formatPercent(wins / maps)}</dd></div>
          <div><dt>{t("rp.glory.avg")}</dt><dd>{formatDecimal(ratingSum / maps, 2)}</dd></div>
          {momentsPlayed > 0 && <div><dt>{t("rp.glory.moments")}</dt><dd>{momentsWon}/{momentsPlayed}</dd></div>}
        </dl>
      )}
      <div className="rg-book">
        <div>
          <section>
            <h2>{t("rp.glory.seasonsTitle")}</h2>
            <ol className="rg-time" reversed>{seasons.map((p) => <Season key={p.season} p={p} />)}</ol>
            {short.length > 0 && <p>{t("rp.glory.season.partial", { list: short.join(", ") })}</p>}
          </section>
          <section>
            <h2>{t("rp.glory.spells")}</h2>
            <ul className="rg-list" data-cols="spell">{S.getSoloSpells(s).map((x, i) => <Spell key={i} x={x} />)}</ul>
          </section>
          {foes.length > 0 && (
            <section>
              <h2>{t("rp.glory.foes")}</h2>
              <ul className="rg-list" data-cols="foe">
                {foes.map((f) => (
                  <li key={f.clubId}>
                    <Club id={f.clubId} />
                    <span>{t("rp.glory.foes.line", { n: f.played })}{f.worst && ` · ${t("rp.glory.foes.worst", { score: f.worst })}`}</span>
                    <b className="rg-num">{f.won}–{f.lost}</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div>
          {feats.length > 0 && (
            <section>
              <h2>{t("rp.glory.feats")}</h2>
              <dl className="rg-feats">{feats.map((f) => <Feat key={f.id} f={f} />)}</dl>
            </section>
          )}
          <Nemesis s={s} />
          <Ladder s={s} />
        </div>
      </div>
    </div>
  );
}
