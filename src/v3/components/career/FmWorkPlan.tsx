import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { causeText, TOPIC_NAME, topicInText } from "../causeText";
import { TallyPips } from "../MatchCauses";
import { answerLabel, VERDICT } from "./fmText";
import { weekOf } from "./prepText";

type Props = { s: F.FmCareerState; set?: (n: F.FmCareerState) => void };

/** O que o time está corrigindo, de onde veio e se já vale no próximo jogo. */
export default function FmWorkPlan({ s, set }: Props) {
  const { t } = useI18n();
  const plan = s.workPlan;
  if (!plan) return null;
  const { topic, before, after, answer, mapId, playerId } = plan,
    ready = F.isPlanReady(s, plan);
  return (
    <section className="fm-weekjob" aria-labelledby="fm-weekjob-title">
      <h2 id="fm-weekjob-title">{t("work.title")}</h2>
      <p className="fm-weekjob-topic">
        <b>{t(TOPIC_NAME[topic])}</b>
        <TallyPips {...before} />
      </p>
      <p>{causeText({ topic, ...before })} {t("work.against", { n: weekOf(plan.openedAbsWeek) })}</p>
      <p>
        {answerLabel(s, topic, answer, plan.schedule?.days ?? [], mapId, playerId)}
        <small data-ready={ready || undefined}>
          {after ? t("work.testing", { n: after.total, need: F.MIN_TEST }) : t(ready ? "work.ready" : "work.waiting")}
        </small>
      </p>
      {set && !s.liveMatch && <button className="fm-textlink" onClick={() => set(F.dropWorkPlan(s))}>{t("work.drop")}</button>}
    </section>
  );
}

/** O veredito, na partida que testou o trabalho: antes e depois na mesma escala. */
export function WorkVerdict({ work }: { work: F.FmWorkResult }) {
  const { t } = useI18n();
  return (
    <section className="fm-verdict" data-verdict={work.verdict}>
      <h3>{t("work.tested", { topic: topicInText(work.topic) })}</h3>
      <dl>
        {([[t("work.before"), work.before], [t("work.now"), work.after]] as const).map(([label, tally], i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd>{tally.won}<small>/{tally.total}</small></dd>
            <TallyPips {...tally} />
          </div>
        ))}
      </dl>
      <p>{t(VERDICT[work.verdict])}</p>
    </section>
  );
}
