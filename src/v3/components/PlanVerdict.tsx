import { planOutcome, planVerdict } from "../engine/planRead";
import type { PlanFacts, PlanOutcome, PlanVerdict as Verdict } from "../engine/planRead";
import { formatNumber, td, useI18n } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { MatchOdds, TopicTally, UpsetPath } from "../types";
import { TallyPips } from "./MatchCauses";
import "./planVerdict.css";

const TITLE = {
  DECIDED: "finale.plan.DECIDED", SHORT: "finale.plan.SHORT", DESPITE: "finale.plan.DESPITE", FAILED: "finale.plan.FAILED", NEVER: "finale.plan.NEVER",
} as const satisfies Record<Verdict, string>;
/** Só a hora certa ou o costume deles podem não aparecer num mapa: o resto vale em qualquer um. */
const WHY: Record<UpsetPath, Record<PlanOutcome, TranslationKey>> = {
  CHAOS: { WORKED: "finale.why.CHAOS_WORKED", FAILED: "finale.why.CHAOS_FAILED", NEVER: "finale.why.CHAOS_FAILED" },
  STAR: { WORKED: "finale.why.STAR_WORKED", FAILED: "finale.why.STAR_FAILED", NEVER: "finale.why.STAR_FAILED" },
  HOME: { WORKED: "finale.why.HOME_WORKED", FAILED: "finale.why.HOME_FAILED", NEVER: "finale.why.HOME_FAILED" },
  VICE: { WORKED: "finale.why.VICE_WORKED", FAILED: "finale.why.VICE_FAILED", NEVER: "finale.why.VICE_NEVER" },
  HIDDEN: { WORKED: "finale.why.HIDDEN_WORKED", FAILED: "finale.why.HIDDEN_FAILED", NEVER: "finale.why.HIDDEN_NEVER" },
};
const rating = (n: number) => formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const Tally = ({ won, total }: TopicTally) => <>{won}<small>/{total}</small></>;

/** No que o plano contra o favorito deu: o número que prova, o veredito, o porquê e o que havia antes do jogo. */
export default function PlanVerdict({ plan, won, odds }: { plan: PlanFacts; won: boolean; odds?: MatchOdds }) {
  const { t } = useI18n();
  const { on, off, star, rehearsed } = plan,
    outcome = planOutcome(plan),
    facts: [TranslationKey, string][] = [
      ...(!star && off.total ? [["finale.plan.off", `${off.won}/${off.total}`] as [TranslationKey, string]] : []),
      ...(rehearsed ? [["finale.plan.days", `${rehearsed.done}/${rehearsed.of}`] as [TranslationKey, string]] : []),
      ...(odds ? [["finale.plan.odds", odds.without === odds.chance ? `${odds.chance}%` : `${odds.without}% → ${odds.chance}%`] as [TranslationKey, string]] : []),
    ];
  return (
    <section className="plan-verdict" data-outcome={outcome}>
      <p className="plan-proof">
        <b>{star ? rating(star.rating) : on.total ? <Tally {...on} /> : "–"}</b>
        <small>{star ? star.nick : t("finale.plan.on")}</small>
      </p>
      <div>
        <h3>{t(TITLE[planVerdict(plan, won)])}</h3>
        <p>
          <span>{td(plan.label)}.</span> {t(WHY[plan.path][outcome], { nick: star?.nick ?? "", usual: star ? rating(star.usual) : "" })}
        </p>
        {!star && on.total > 0 && <TallyPips {...on} />}
        <dl>
          {facts.map(([key, value]) => <div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
