import type { CSSProperties, ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import { td, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { TeamStyle } from "../../types";
import { Icon } from "../CsIcons";
import NumberShift from "../motion/NumberShift";
import Portrait from "../PlayerJerseyPortrait";
import { fmHref, RIVAL } from "./fmRoutes";
import { dayShort } from "./fmText";
import { mapName } from "./fmWeek";
import { points } from "./prepText";
import "./upset.css";

type SetState = (n: F.FmCareerState) => void;

const MOMENTS: readonly F.HiddenMoment[] = ["PISTOL", "LAST", "POINT"];
const MOMENT = { PISTOL: "upset.moment.PISTOL", LAST: "upset.moment.LAST", POINT: "upset.moment.POINT" } as const satisfies Record<F.HiddenMoment, TranslationKey>;
/** O que o jeito deles faz com uma partida sem ritmo. */
const AGAINST = {
  LENTO: "upset.against.LENTO", PADRAO: "upset.against.PADRAO", AGRESSIVO: "upset.against.AGRESSIVO", ANTI_STRAT: "upset.against.ANTI_STRAT",
} as const satisfies Record<TeamStyle, TranslationKey>;
const NADE = { flash: "upset.nade.flash", molotov: "upset.nade.molotov", smoke: "upset.nade.smoke", he: "upset.nade.he" } as const;
const ACT = { BAN: "tactics.ban", PICK: "tactics.pick", DECIDER: "upset.veto.left" } as const satisfies Record<string, TranslationKey>;
/** Fim da régua, em %: azarão não chega perto dos 100, e assim o meio a meio fica à vista. */
const RULER = 60;
const HALF = 12;
/** Rounds em que a jogada escondida sai, numa partida de 24. */
const SHOWS: Record<F.HiddenMoment, readonly number[]> = { PISTOL: [1, 13], LAST: [12, 24], POINT: [24] };
/** De cada dez jogos, em quantos a correria pega. */
const inTen = (hit: number): number => Math.round(hit * 10);

/** O desenho de cada caminho: a sorte, a pessoa, o mapa ou a hora em que ele acontece. */
function Sign({ s, offer: { detail: d }, rivalId }: { s: F.FmCareerState; offer: F.UpsetOffer; rivalId: string }) {
  switch (d.path) {
    case "CHAOS": return <span className="upset-sign" data-sign="odds">{Array.from({ length: 10 }, (_, i) => <span key={i} data-on={i < inTen(d.hit) || undefined} />)}</span>;
    case "STAR": return <span className="upset-sign"><Portrait nick={d.star.nick} playerId={d.star.id} displayClubId={rivalId} clubs={s.clubs} size="sm" /></span>;
    case "HOME": return <span className="upset-sign"><img alt="" src={`/maps/table/${d.maps[0]}.webp`} /></span>;
    case "VICE": return <span className="upset-sign"><Icon name="Filme" size={34} /></span>;
    case "HIDDEN": return <span className="upset-sign" data-sign="rounds">{Array.from({ length: HALF * 2 }, (_, i) => <span key={i} data-on={SHOWS[d.moment].includes(i + 1) || undefined} />)}</span>;
  }
}

/** O nome do caminho, o que o time faz em campo e onde ele arrisca. */
function useUpsetText(tag: string) {
  const { t } = useI18n();
  return ({ detail: d }: F.UpsetOffer): { name: string; what: string; risk: string } => {
    switch (d.path) {
      case "CHAOS": return { name: t("upset.CHAOS"), what: t("upset.CHAOS.what"), risk: t("upset.CHAOS.risk", { n: 10 - inTen(d.hit) }) };
      case "STAR": return { name: t("upset.STAR", { star: d.star.nick }), what: t("upset.STAR.what", { marker: d.marker.nick, star: d.star.nick }), risk: t("upset.STAR.risk") };
      case "HOME": {
        const [map, other] = d.maps.map(mapName);
        return { name: t("upset.HOME", { map }), what: t("upset.HOME.what"), risk: other && other !== map ? t("upset.HOME.riskTwo", { map, other }) : t("upset.HOME.risk", { map }) };
      }
      case "VICE": return {
        name: t("upset.VICE"),
        what: d.answer ? td(d.answer.habit?.title ?? d.answer.text) : t("upset.VICE.study", { tag }),
        risk: t("upset.VICE.risk"),
      };
      case "HIDDEN": return { name: t("upset.HIDDEN"), what: t("upset.HIDDEN.what"), risk: t("upset.HIDDEN.risk") };
    }
  };
}

/** Os treinos que o plano pede: os feitos, os marcados e os que já não cabem na semana. */
function Days({ offer: { days, need } }: { offer: F.UpsetOffer }) {
  const { t } = useI18n(),
    late = need - days.length;
  return (
    <span className="upset-days">
      {days.map(({ day, kind, state }) => (
        <span key={day} data-state={state}>
          <b>{dayShort(day)}</b>
          <small>{td(F.TRAINING_BLOCKS[kind].label)}</small>
        </span>
      ))}
      {late > 0 && <small>{!days.length ? t("upset.noDays") : t(late === 1 ? "upset.late.one" : "upset.late.many", { n: late })}</small>}
    </span>
  );
}

/** O que o caminho escolhido tem de próprio, e o que ainda se decide nele. */
function Detail({ s, set, offer: { detail: d }, tag, onVeto }: { s: F.FmCareerState; set: SetState; offer: F.UpsetOffer; tag: string; onVeto: () => void }) {
  const { t } = useI18n();
  const body = (): ReactNode => {
    switch (d.path) {
      case "CHAOS": return <p>{d.style ? t(AGAINST[d.style]) : t("upset.against.unknown", { tag })} {t("upset.CHAOS.pace")}</p>;
      case "STAR": return (
        <>
          <Portrait nick={d.marker.nick} playerId={d.marker.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
          <p>{t(NADE[d.nade], { star: d.star.nick })} {t("upset.STAR.stands", { star: d.star.nick, n: Math.round(d.stands) })}</p>
        </>
      );
      case "HOME": return s.veto.completed ? null : (
        <>
          <ol className="upset-veto">
            {d.steps.map(({ mapId, action, by }) => (
              <li key={mapId} data-act={action} data-us={(by === "TR" && action !== "DECIDER") || undefined}>
                <img alt="" src={`/maps/table/${mapId}.webp`} />
                <b>{mapName(mapId)}</b>
                <small>{t(ACT[action])}{action !== "DECIDER" && ` · ${by === "TR" ? F.getUserClub(s).tag : tag}`}</small>
              </li>
            ))}
          </ol>
          <button className="fm-outline" onClick={onVeto}>{t("prep.move.vetoGo")}</button>
        </>
      );
      case "VICE": return d.answer && (
        <p>
          <b>{td(d.answer.label)}</b> {td(d.answer.text)} <a href={fmHref("sala", RIVAL)}>{t("upset.VICE.change")}</a>
        </p>
      );
      case "HIDDEN": return (
        <span className="upset-when" role="group" aria-label={t("upset.HIDDEN")}>
          {MOMENTS.map((moment) => (
            <button key={moment} aria-pressed={d.moment === moment} onClick={() => set(F.chooseUpset(s, "HIDDEN", moment))}>
              {t(MOMENT[moment])} <b>{points(d.points[moment])}</b>
            </button>
          ))}
        </span>
      );
    }
  };
  const inside = body();
  return inside && <div className="upset-detail">{inside}</div>;
}

/** Como dá para ganhar de quem é favorito: a chance de hoje, quanto ela vira por cada caminho, o que ele pede da semana e o que arrisca. */
export default function UpsetPlan({ s, set, view, onVeto }: { s: F.FmCareerState; set: SetState; view: F.UpsetView; onVeto: () => void }) {
  const { t } = useI18n(),
    { opponent: { id, tag }, chosen, offers } = view,
    textOf = useUpsetText(tag),
    sum = F.upsetSum(view, chosen),
    early = F.getDayContext(s).day < F.MATCH_DAY,
    rows: [name: string, value: number][] = [[t("upset.training"), sum.training], ...(chosen ? [[textOf(chosen).name, sum.plan] as [string, number]] : [])];
  return (
    <section className="upset" aria-labelledby="upset-title">
      <div className="upset-sum">
        <h2 id="upset-title">{t("upset.title")}</h2>
        <p className="upset-turn">
          <span><b>{sum.now}<span>%</span></b><small>{t("upset.today")}</small></span>
          {sum.total !== sum.now && (
            <>
              <Icon name="Avançar" size={26} />
              <strong><b><NumberShift value={sum.total} bare /><span>%</span></b><small>{t(early ? "upset.onDay" : "upset.withPlan")}</small></strong>
            </>
          )}
        </p>
        <dl>
          {rows.filter(([, n]) => n).map(([name, n]) => <div key={name} data-bad={n < 0 || undefined}><dt>{name}</dt><dd>{points(n)}</dd></div>)}
        </dl>
        {chosen
          ? <button className="fm-textlink" onClick={() => set(F.dropUpset(s))}>{t("upset.drop")}</button>
          : <p className="upset-best">{t("upset.upTo", { pct: F.upsetSum(view, offers[0]).total })}</p>}
      </div>
      <div className="upset-paths">
        <ul>
          {offers.map((o) => {
            const { name, what, risk } = textOf(o),
              { plan, total } = F.upsetSum(view, o);
            return (
              <li key={o.path} data-on={o.chosen || undefined} data-bad={plan < 0 || undefined}>
                <button aria-pressed={o.chosen} onClick={() => set(F.chooseUpset(s, o.path))}>
                  <Sign s={s} offer={o} rivalId={id} />
                  <span className="upset-what">
                    <strong>{name}</strong>
                    <span>{what}</span>
                    <small><Icon name="Risco" size={14} /> {risk}</small>
                  </span>
                  <Days offer={o} />
                  <span className="upset-worth">
                    <b>{total}<span>%</span></b>
                    <small>{points(plan)}</small>
                    <span aria-hidden="true" style={{ "--from": (total - plan) / RULER, "--to": total / RULER, "--even": 50 / RULER } as CSSProperties} />
                  </span>
                </button>
                {o.chosen && <Detail s={s} set={set} offer={o} tag={tag} onVeto={onVeto} />}
              </li>
            );
          })}
        </ul>
        {!F.hasStudied(s, id) && F.canStudyRival(s) && (
          <p className="upset-guess">{t("upset.guess", { tag })} <a href={fmHref("sala", RIVAL)}>{t("fm.overview.study", { tag })}</a></p>
        )}
      </div>
    </section>
  );
}
