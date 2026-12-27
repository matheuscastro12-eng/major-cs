import { assetUrl } from "../../assets";
import { useI18n, td } from "../../i18n";
import { MAP_IDS } from "../../data/maps";
import { RADAR_POINTS } from "../../data/radarPoints";
import * as F from "../../engine/career/fmCareer";
import type { MapId } from "../../types";
import { topicInText } from "../causeText";
import { STYLE_LABEL, styleWhy } from "../coachText";
import NumberShift from "../motion/NumberShift";
import ClubLink from "../ClubLink";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { mapName } from "./fmWeek";
import { oftenText, points, pp, whenText } from "./prepText";
import { ROLE } from "./roles";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };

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
    read = F.rivalStyle(rival),
    { style, lead } = read,
    gain = F.prepMoves(opened, map).reduce((n, m) => (m.kind === "STUDY" ? m.gain : n), 0),
    known = F.getRevealedVices(s, "ADVERSARIO"),
    total = F.getHiddenVices(rival, s.season).length,
    left = F.demoSessionsLeft(s),
    met = s.matchHistory.filter((m) => m.opponentId === rival.id),
    wins = met.filter((m) => m.result === "V").length,
    heat = F.rivalryHeat(s, rival.id),
    star = [...rival.players].filter((p) => p.isStarter).sort((a, b) => b.overall - a.overall)[0],
    answers = F.rivalAnswers(opened, rival, map),
    chosen = F.chosenAnswer(opened, rival, map),
    others = s.veto.completed ? series.filter((m) => m !== map) : [];
  return (
    <section className="study" aria-labelledby="study-title">
      <div className="study-head">
        <Logo id={rival.id} clubs={s.clubs} />
        <div>
          <h2 id="study-title"><ClubLink id={rival.id} clubs={s.clubs}>{rival.name}</ClubLink></h2>
          <p>
            {met.length ? t("study.met", { wins, losses: met.length - wins }) : t("fm.pre.first")}
            {heat >= F.CLASSIC_HEAT && <b> {t("study.classic")}</b>}
          </p>
        </div>
        <div className="study-go">
          <button className="fm-cta" disabled={!F.canStudyRival(s)} onClick={() => set(F.studyRival(s))}>
            {F.canStudyRival(s) ? t(plan ? "study.again" : "study.go") : known.length >= total ? t("demo.demoEsgotada") : t("study.closed")}
          </button>
          {gain >= 0.5 && <p>{t("study.gain", { n: points(gain), map: mapName(map) })}</p>}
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
            <image href={assetUrl(`maps3d/${map}_radar.png`)} width="100" height="100" />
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
            <Portrait nick={(lead ?? star).nick} playerId={(lead ?? star).id} displayClubId={rival.id} clubs={s.clubs} size="sm" />
            {plan ? (
              <div>
                <h3>{t("fm.pre.rivalStyle", { tag: rival.tag, style: t(STYLE_LABEL[style]) })}</h3>
                <p>
                  {styleWhy(read)} {lead && t("study.lead", { nick: lead.nick, role: td(ROLE[lead.role]) })}{" "}
                  {t("study.asks", { theirs: topicInText(F.rivalDrill(s, rival).topic), topic: topicInText(F.rivalAsk(s, rival)) })}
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
          {t("study.answers")} <small>{t("study.onlyOne", { count: known.length, total })} {!plan && t("study.blind")}</small>
        </h3>
        {answers.map(({ id, label, text, habit, card }, i) => {
          const on = chosen?.id === id,
            often = oftenText(card);
          return (
            <button key={id} aria-pressed={on} disabled={!!s.liveMatch || F.hasPlayedThisWeek(s)} onClick={() => set(F.chooseAnswer(opened, id, map))}>
              <strong><NumberShift value={card.pp} digits={1} format={pp} bare /></strong>
              <span>
                <b>{td(label)}</b>
                <span className="study-when">{whenText(card)}{often && ` · ${often}`}</span>
                <span>{td(text)}</span>
                <small>
                  {[
                    i === 0 && t("study.top"),
                    habit ? t("study.fromHabit", { title: td(habit.title) }) : t("study.fromMap"),
                    others.length > 0 && (habit?.mapId ? t("study.onlyHere", { map: mapName(map) }) : t("study.seriesWide", { n: others.length + 1 })),
                  ].filter(Boolean).join(" · ")}
                </small>
              </span>
              <em>{t(on ? "study.rehearsed" : "study.rehearse")}</em>
            </button>
          );
        })}
      </div>
    </section>
  );
}
