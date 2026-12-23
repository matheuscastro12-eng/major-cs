import { useI18n, td, formatNumber } from "../../i18n";
import { MAP_IDS } from "../../data/maps";
import { RADAR_POINTS } from "../../data/radarPoints";
import * as F from "../../engine/career/fmCareer";
import type { MapId } from "../../types";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { mapName } from "./fmWeek";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };

interface Answer {
  id: string;
  source: string;
  label: string;
  text: string;
  on: boolean;
  /** Pontos por round que ela rende num mapa. */
  at: (map: MapId) => number;
  choose: () => F.FmCareerState;
}
/** O pedaço do radar em que se joga: a sobra preta em volta fica de fora. */
function frameOf(map: MapId, points: { rx: number; ry: number }[]): string {
  const all = [...Object.values(RADAR_POINTS[map]), ...points.map((p) => [p.rx, p.ry] as const)],
    edge = (axis: 0 | 1) => {
      const list = all.map((p) => p[axis] * 100),
        from = Math.max(0, Math.min(...list) - 9);
      return [from, Math.min(100, Math.max(...list) + 9) - from];
    },
    [x, width] = edge(0),
    [y, height] = edge(1);
  return [x, y, width, height].map((n) => n.toFixed(1)).join(" ");
}
const pp = (n: number) => "+" + formatNumber(n, { maximumFractionDigits: 1 });

/** Tudo o que se sabe do próximo adversário e a resposta que o time vai ensaiar. É o único lugar em que ele é estudado. */
export default function RivalStudy({ s, set }: Props) {
  const { t } = useI18n();
  const rival = F.getNextFmOpponent(s);
  if (!rival)
    return (
      <section className="study">
        <h2>{t("study.none")}</h2>
        <p>{t("demo.semPartidaNestaSemanaAproveitePara")}</p>
      </section>
    );
  const series = s.veto.completed && s.veto.pickedMaps.length ? s.veto.pickedMaps : MAP_IDS,
    opened = s.demoReview?.opponentId === rival.id && series.includes(s.demoReview.mapId) ? s : F.openDemoReview(s, series.includes(s.selectedMapId) ? s.selectedMapId : series[0]),
    review = opened.demoReview!,
    map = review.mapId,
    plan = F.antiStratFor(s, rival.id, map),
    known = F.getRevealedVices(s, "ADVERSARIO"),
    total = F.getHiddenVices(rival, s.season).length,
    left = F.demoSessionsLeft(s),
    met = s.matchHistory.filter((m) => m.opponentId === rival.id),
    wins = met.filter((m) => m.result === "V").length,
    heat = F.rivalryHeat(s, rival.id),
    star = [...rival.players].filter((p) => p.isStarter).sort((a, b) => b.overall - a.overall)[0],
    answers: Answer[] = [
      ...review.options.map((o) => ({
        id: o.id, source: t("study.fromMap"), label: td(o.label), text: td(o.description), on: review.selectedAntiStratId === o.id,
        at: (m: MapId) => F.optionOnMap(s, rival.id, o.id, m)?.bonusPct ?? 0,
        choose: () => F.selectAntiStrat(opened, o.id),
      })),
      ...known.map((v) => {
        const on = s.demoRoom.activeCounterId === v.id;
        return {
          id: v.id, source: t("study.fromHabit", { title: td(v.title) }), label: td(v.counterLabel), text: td(v.counterPlan), on,
          at: (m: MapId) => (v.mapId === null || v.mapId === m ? F.counterBonusPct(s, v) : 0),
          choose: () => F.prepareCounter(s, on ? null : v.id),
        };
      }),
    ].sort((a, b) => b.at(map) - a.at(map)),
    others = s.veto.completed ? series.filter((m) => m !== map) : [];
  return (
    <section className="study" aria-labelledby="study-title">
      <div className="study-head">
        <Logo id={rival.id} clubs={s.clubs} />
        <div>
          <h2 id="study-title">{rival.name}</h2>
          <p>
            {met.length ? t("study.met", { wins, losses: met.length - wins }) : t("fm.pre.first")}
            {heat >= F.CLASSIC_HEAT && <b> {t("study.classic")}</b>}
          </p>
        </div>
        <div className="study-go">
          <button className="fm-cta" disabled={!F.canStudyRival(s)} onClick={() => set(F.studyRival(s))}>
            {F.canStudyRival(s) ? t(plan ? "study.again" : "study.go") : known.length >= total ? t("demo.demoEsgotada") : t("study.closed")}
          </button>
          <small>{left ? t("demo.deAnaliseNestaSemana", { left, value: left > 1 ? t("demo.sessoes") : t("demo.sessao") }) : t("demo.asSessoesDestaSemanaAcabaramVoltam")}</small>
        </div>
      </div>
      <div className="study-maps" role="group" aria-label={t(s.veto.completed ? "study.series" : "study.pool")}>
        {series.map((id) => (
          <button key={id} aria-pressed={id === map} onClick={() => set(F.openDemoReview(opened, id))}>
            <img alt="" src={`/maps/table/${id}.webp`} />
            <span>{mapName(id)}</span>
            <small>{rival.mapWinrates[id]}%</small>
          </button>
        ))}
      </div>
      <div className="study-body">
        <figure>
          <svg viewBox={frameOf(map, review.points)} role="img" aria-label={t("demo.radarComAsPosicoesDoAdversario")}>
            <defs>
              {(["TR", "CT"] as const).map((side) => (
                <radialGradient key={side} id={"study-" + side} className={side}>
                  <stop offset="0" stopColor="currentColor" stopOpacity="0.9" />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </radialGradient>
              ))}
            </defs>
            <image href={"/maps3d/" + map + "_radar.png"} width="100" height="100" />
            {review.points.map((p, i) => (
              <circle key={i} cx={p.rx * 100} cy={p.ry * 100} r={5 + p.weight * 4} fill={`url(#study-${p.side})`} opacity={0.35 + p.weight * 0.65} />
            ))}
          </svg>
          <figcaption>
            <span data-side="TR">{t("fm.pre.sideT")}</span>
            <span data-side="CT">{t("fm.pre.sideCT")}</span>
            <small>{t("demo.confiancaDe", { confidencePct: review.confidencePct })}</small>
          </figcaption>
        </figure>
        <div className="study-read">
          <div className="fm-rates study-zones">
            <div><b>{t("study.attack")}</b><span>{mapName(map)}</span><b>{t("study.defense")}</b></div>
            {(["A", "MID", "B"] as const).map((z) => (
              <div key={z}>
                <b>{review.attackRates[z]}%</b>
                <progress className="TR" max={60} value={review.attackRates[z]} aria-label={t("demo.ataque", { value: z === "MID" ? t("demo.peloMeio") : z })} />
                <span>{z === "MID" ? t("study.mid") : z}</span>
                <progress className="CT" max={60} value={review.defenseRates[z]} aria-label={t("demo.defesa", { value: z === "MID" ? t("demo.noMeio") : z })} />
                <b>{review.defenseRates[z]}%</b>
              </div>
            ))}
          </div>
          <p>{t("demo.forcaCompraEmDosEcosRush", { forceBuyPct: review.forceBuyPct, ecoRushPct: review.ecoRushPct })}</p>
          <div className="study-plan" data-open={!!plan || undefined}>
            <Portrait nick={star.nick} playerId={star.id} displayClubId={rival.id} clubs={s.clubs} size="sm" />
            {plan ? (
              <div>
                <h3>{td(plan.label)}</h3>
                <p>{td(plan.description)}</p>
                <p className="study-edge">
                  <b data-side="CT">CT {pp(plan.bonusPct.CT)}</b> <b data-side="TR">T {pp(plan.bonusPct.TR)}</b> <span>{t("study.perRound")}</span>
                </p>
                <ul>
                  {[...plan.strengths, ...plan.tendencies].map((x) => <li key={x}>{td(x)}</li>)}
                </ul>
              </div>
            ) : (
              <div>
                <h3>{t("study.lockedTitle", { nick: star.nick })}</h3>
                <p>{t("study.locked")}</p>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="study-answers" role="group" aria-labelledby="study-answers-title">
        <h3 id="study-answers-title">
          {t("study.answers")} <small>{t("study.onlyOne", { count: known.length, total })}</small>
        </h3>
        {answers.map((a) => {
          const here = a.at(map);
          return (
            <button key={a.id} aria-pressed={a.on} disabled={!!s.liveMatch} onClick={() => set(a.choose())}>
              <strong data-off={!here || undefined}>{here ? pp(here) : "0"}</strong>
              <span>
                <small>{a.source}</small>
                <b>{a.label}</b>
                <span>{a.text}</span>
                {others.length > 0 && <small>{others.map((m) => `${mapName(m)} ${a.at(m) ? pp(a.at(m)) : "0"}`).join(" · ")}</small>}
              </span>
              <em>{t(a.on ? "study.rehearsed" : "study.rehearse")}</em>
            </button>
          );
        })}
      </div>
    </section>
  );
}
