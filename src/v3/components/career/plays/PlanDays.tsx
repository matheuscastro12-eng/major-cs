import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import { TallyPips } from "../../MatchCauses";
import { fmHref } from "../fmRoutes";
import { planName } from "./playText";

/** O plano contra o favorito, do lado da agenda: qual é, quantos ensaios já saíram, quantos não cabem mais, e onde mexer nele. */
export default function PlanDays({ s, plan }: { s: F.FmCareerState; plan: F.PlanWeek }) {
  const { t } = useI18n(),
    { opponent, days, need } = plan,
    done = days.filter((d) => d.state === "DONE").length,
    late = need - days.length;
  return (
    <section className="fm-weekjob" aria-labelledby="pl-plan-title">
      <h2 id="pl-plan-title">{t("plays.plan.title", { tag: opponent.tag })}</h2>
      <p className="fm-weekjob-topic">
        <b>{planName(plan)}</b>
        <TallyPips won={done} total={need} />
      </p>
      <p>
        {t("plays.plan.done", { n: done, need })}
        {late > 0 && ` · ${!days.length ? t("upset.noDays") : t(late === 1 ? "upset.late.one" : "upset.late.many", { n: late })}`}
      </p>
      <a className="fm-textlink" href={fmHref("pre-jogo", F.getDayContext(s).fixture?.key ?? "")}>{t("plays.plan.open")}</a>
    </section>
  );
}
