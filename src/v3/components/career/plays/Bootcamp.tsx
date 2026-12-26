import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import { moneyK } from "../fmWeek";

/** As duas semanas fora: o que custam, o que sobra no caixa e o que o time traz de volta. */
export default function Bootcamp({ s, set }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void }) {
  const { t } = useI18n(),
    { activeWeeks, cooldownWeeks, costK } = s.europeBootcamp,
    left = F.getUserClub(s).balanceK - costK,
    { maps, attributes, chemistry, fatigue } = F.BOOTCAMP_GAIN,
    lives = F.baseOf(s).region === "EU",
    whole = (n: number) => n * F.BOOTCAMP_WEEKS;
  return (
    <div className="pl-camp">
      <button type="button" disabled={lives || activeWeeks > 0 || cooldownWeeks > 0 || left < 0} onClick={() => set(F.startEuropeBootcamp(s))}>
        {activeWeeks <= 0 && lives ? t("tactics.bootcampMorando")
          : activeWeeks > 0 ? t("tactics.bootcampEmAndamentoSem", { activeWeeks })
          : cooldownWeeks > 0 ? t("tactics.proximoBootcampEmSem", { cooldownWeeks })
            : left < 0 ? t("tactics.bootcampNaEuropaFaltam", { costK: moneyK(-left) })
              : t("tactics.bootcampNaEuropa2SemanasSobra", { costK: moneyK(costK), balanceK: moneyK(left) })}
      </button>
      <p>{t("tactics.bootcampRende", { maps: whole(maps), cap: F.BOOTCAMP_CAP, attributes: whole(attributes), chemistry: whole(chemistry), fatigue: whole(fatigue) })}</p>
    </div>
  );
}
