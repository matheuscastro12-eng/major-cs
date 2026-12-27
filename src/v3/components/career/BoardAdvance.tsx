import { useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { SEASON_WEEKS } from "../../data/tournaments";
import { weekOf } from "./fmWeek";
import { cash, when } from "./spotText";
import "./advance.css";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };

/** O crédito que a confiança dá: quanto entra hoje, o que o conselho pede e os dois finais, antes do clique. */
export default function BoardAdvance({ s, set }: Props) {
  const { t } = useI18n();
  const a = F.boardAdvance(s),
    { from, floor, cost, penalty } = F.ADVANCE,
    money = cash(a.amountK),
    whenAbs = (abs: number) => when(s, { season: Math.ceil(abs / SEASON_WEEKS), week: weekOf(abs) });
  return (
    <section className="fm-advance" aria-labelledby="advance-title">
      <h2 id="advance-title" data-fm-focus tabIndex={-1}>
        {t("advance.title")}
      </h2>
      <p className="fm-advance-sum" data-off={!!a.blocked || undefined}>
        <b>{money}</b>
        <span>{t("advance.worth", { floor, point: cash(a.pointK) })}</span>
      </p>
      {a.blocked ? (
        <p>
          {a.blocked === "ULTIMATUM" ? t("advance.ultimatum") : a.blocked === "SPLIT" ? t("advance.split", { when: whenAbs(a.opensAbsWeek) }) : t("advance.low", { from, missing: from - s.board.confidence })}
        </p>
      ) : (
        <>
          <dl>
            <div>
              <dt>{t("advance.now")}</dt>
              <dd>{t("advance.nowTerms", { money, cost })}</dd>
            </div>
            <div>
              <dt>{t("advance.ask")}</dt>
              <dd>{t("advance.askTerms", { wins: a.wins, when: whenAbs(a.deadlineAbsWeek), pace: a.pace })}</dd>
            </div>
            <div>
              <dt>{t("advance.met")}</dt>
              <dd>{t("advance.metTerms", { cost })}</dd>
            </div>
            <div>
              <dt>{t("advance.failed")}</dt>
              <dd>{t("advance.failedTerms", { money, penalty })}</dd>
            </div>
          </dl>
          <button className="fm-cta" onClick={() => set(F.askAdvance(s))}>
            {t("advance.do", { money })}
          </button>
        </>
      )}
    </section>
  );
}
