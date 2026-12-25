import { comparable, planOutcome, planVerdict, rateOf, usualRate } from "../engine/planRead";
import type { PlanFacts, PlanOutcome, PlanVerdict as Verdict } from "../engine/planRead";
import { formatDecimal, td, useI18n } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { MatchOdds, TopicTally, UpsetPath } from "../types";
import { TallyPips } from "./MatchCauses";
import "./planVerdict.css";

const TITLE = {
  DECIDED: "finale.plan.DECIDED", SHORT: "finale.plan.SHORT", DESPITE: "finale.plan.DESPITE", FAILED: "finale.plan.FAILED",
  LOWERED: "finale.plan.LOWERED", UNSURE: "finale.plan.UNSURE", NEVER: "finale.plan.NEVER",
  STAR_OUT: "finale.why.STAR_OUT", STAR_LESS: "finale.why.STAR_LESS", STAR_LOOSE: "finale.why.STAR_LOOSE",
} as const satisfies Record<Verdict, TranslationKey>;
/** O que houve com a jogada, quando os números deixam dizer. */
const WHY: Partial<Record<UpsetPath, Partial<Record<PlanOutcome, TranslationKey>>>> = {
  HOME: { WORKED: "finale.why.HOME_WORKED", FAILED: "finale.why.HOME_FAILED" },
  VICE: { WORKED: "finale.why.VICE_WORKED", FAILED: "finale.why.VICE_FAILED", NEVER: "finale.why.VICE_NEVER" },
  HIDDEN: { WORKED: "finale.why.HIDDEN_WORKED", FAILED: "finale.why.HIDDEN_FAILED", NEVER: "finale.why.HIDDEN_NEVER" },
};
/** Na correria o time já ouviu, no meio do jogo, se a aposta pegou: o fim só repete isso quando os rounds confirmam. */
function whyKey({ path, bets }: PlanFacts, outcome: PlanOutcome): TranslationKey | undefined {
  if (path !== "CHAOS" || !bets) return WHY[path]?.[outcome];
  const hit = bets.won * 2 >= bets.total;
  if (hit !== (outcome === "WORKED")) return undefined;
  return hit ? "finale.why.CHAOS_WORKED" : "finale.why.CHAOS_FAILED";
}
const rating = (n: number) => formatDecimal(n, 2);
const Tally = ({ won, total }: TopicTally) => <>{won}<small>/{total}</small></>;

/** No que o plano contra o favorito deu: o número que prova, o veredito, os dois lados da comparação e o que havia antes do jogo. */
export default function PlanVerdict({ plan, won, odds }: { plan: PlanFacts; won: boolean; odds?: MatchOdds }) {
  const { t } = useI18n();
  const { on, off, star, rehearsed, when } = plan,
    outcome = planOutcome(plan, odds),
    dropped = outcome === "LOWERED" ? odds : undefined,
    why = whyKey(plan, outcome),
    rates = { on: rateOf(on), off: rateOf(off) },
    usual = usualRate(when);
  const text: string[] = [
    ...(dropped ? [t("finale.plan.lowered", { without: dropped.without, chance: dropped.chance })] : []),
    ...(why ? [t(why)] : []),
  ];
  if (star) {
    text.push(dropped ? t("finale.why.starDid", { nick: star.nick, rating: rating(star.rating), usual: rating(star.usual) }) : t("finale.why.usual", { usual: rating(star.usual) }));
  } else if (on.total) {
    if (!off.total) text.push(t("finale.plan.always"));
    else if (usual !== null && outcome === "FAILED" && rates.on > rates.off) text.push(t("finale.plan.par", { on: rates.on, usual }));
    else text.push(t("finale.plan.rates", rates));
    if (outcome === "UNSURE" && off.total) {
      if (!comparable(plan)) text.push(t("finale.plan.few"));
      else if (odds) text.push(t("finale.plan.flat", { chance: odds.chance }));
    }
  }
  const facts: [TranslationKey, string][] = [
    ...(!star && dropped && on.total ? [["finale.plan.on", `${on.won}/${on.total}`] as [TranslationKey, string]] : []),
    ...(!star && off.total ? [["finale.plan.off", `${off.won}/${off.total}`] as [TranslationKey, string]] : []),
    ...(rehearsed ? [["finale.plan.days", `${rehearsed.done}/${rehearsed.of}`] as [TranslationKey, string]] : []),
    ...(odds && !dropped ? [["finale.plan.odds", odds.without === odds.chance ? `${odds.chance}%` : `${odds.without}% → ${odds.chance}%`] as [TranslationKey, string]] : []),
  ];
  return (
    <section className="plan-verdict" data-outcome={outcome}>
      <p className="plan-proof">
        <b>{dropped ? `−${dropped.without - dropped.chance}` : star ? rating(star.rating) : on.total ? <Tally {...on} /> : "–"}</b>
        <small>{dropped ? t("finale.plan.points") : star ? star.nick : t("finale.plan.on")}</small>
      </p>
      <div>
        <h3>{t(TITLE[planVerdict(plan, won, odds)], { nick: star?.nick ?? "" })}</h3>
        <p>
          <span>{td(plan.label)}.</span> {text.join(" ")}
        </p>
        {!star && !dropped && on.total > 0 && <TallyPips {...on} />}
        <dl>
          {facts.map(([key, value]) => <div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
