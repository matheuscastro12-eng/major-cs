// Plano de evolução na ficha do jogador: escolher o que ele trabalha, vendo antes o que sobe, e acompanhar até o fim.
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { RealPlayer } from "../../data/realTeams";
import { formatNumber, td, tk, useI18n } from "../../i18n";
import { nickOf } from "./fmText";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void; p: RealPlayer };

/** Os nove atributos, na ordem do vetor. */
export const ATTRS = [
  tk("roster.mira"), tk("roster.reflexo"), tk("roster.posicionamento"), tk("roster.utilitaria"), tk("roster.clutch"),
  tk("roster.comunicacao"), tk("roster.lideranca"), tk("roster.consistencia"), tk("roster.mental"),
];
const TOPICS = Object.keys(F.GROW_TOPICS) as F.GrowTopic[];
/** O plano leva o nome do atributo que mais puxa. */
const topicName = (topic: F.GrowTopic) => td(ATTRS[F.GROW_TOPICS[topic][0]]);

export default function GrowPlan({ s, set, p }: Props) {
  const { t } = useI18n();
  const plan = F.growPlanOf(s, p.id),
    [picked, pick] = useState<F.GrowTopic>(),
    // Sem escolha, mostra o que mais falta para ele.
    weakest = TOPICS.reduce((a, b) => (p.attributes[F.GROW_TOPICS[b][0]] < p.attributes[F.GROW_TOPICS[a][0]] ? b : a)),
    topic = picked ?? plan?.topic ?? weakest,
    after = F.growResult(p, topic),
    blocker = F.growBlocker(s, p.id, topic),
    slots = F.growSlots(s),
    others = F.growPlans(s).filter((x) => x.playerId !== p.id),
    sessions = F.weekBlocks(s).filter((d) => d.block.playerId === p.id).length,
    running = plan?.topic === topic,
    weeks = running ? Math.max(1, Math.ceil((plan.weeks - plan.done) / F.growPace(s, p.id, sessions))) : F.growWeeks(p);
  return (
    <section className="fm-grow">
      <h3>{t("evo.title")} {plan && <small>{t("evo.left", { topic: topicName(plan.topic), weeks: Math.max(1, Math.ceil((plan.weeks - plan.done) / F.growPace(s, p.id, sessions))) })}</small>}</h3>
      {plan && (
        <div className="fm-grow-bar" role="progressbar" aria-label={t("evo.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((plan.done / plan.weeks) * 100)}>
          <i style={{ transform: `scaleX(${Math.min(1, plan.done / plan.weeks)})` }} />
        </div>
      )}
      <div className="fm-grow-topics" role="group" aria-label={t("evo.title")}>
        {TOPICS.map((x) => <button key={x} aria-pressed={x === topic} onClick={() => pick(x)}>{topicName(x)}</button>)}
      </div>
      <dl className="fm-grow-gains">
        {after.overall > p.overall && <div><dt>OVR</dt><dd>{p.overall} → <b>{after.overall}</b></dd></div>}
        {F.GROW_TOPICS[topic].map((i) => (
          <div key={i}><dt>{td(ATTRS[i])}</dt><dd>{p.attributes[i]} → <b>{after.attributes[i]}</b></dd></div>
        ))}
      </dl>
      <p className="fm-note">
        {t("evo.terms", { weeks, fatigue: F.GROW_FATIGUE })} {after.overall === p.overall && t("evo.ceiling")} {t("evo.session", { weeks: formatNumber(F.GROW_SESSION) })}
      </p>
      {running
        ? <button onClick={() => set(F.stopGrowPlan(s, p.id))}>{t("evo.stop")}</button>
        : <button className="action" disabled={!!blocker} onClick={() => { set(F.startGrowPlan(s, p.id, topic)); pick(undefined); }}>{t(plan ? "evo.swap" : "evo.start", { topic: topicName(topic) })}</button>}
      {plan && !running && <p className="fm-note">{t("evo.swapCost")}</p>}
      {blocker === "MAXED" && <p className="fm-note">{t("evo.maxed")}</p>}
      {blocker === "BUSY" && (
        <p className="fm-note">
          {t("evo.busy", { nick: others.map((x) => nickOf(s, x.playerId)).join(", ") })} {slots < 2 && t("evo.second", { level: F.SECOND_PLAN_LEVEL })}
        </p>
      )}
    </section>
  );
}
