import { useMemo } from "react";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import NumberShift from "../../motion/NumberShift";
import { mapName } from "../fmWeek";
import { tenths } from "../prepText";

const percent = (n: number) => `${Math.round(n * 100)}%`;

/** O que a semana inteira vale no próximo jogo, a chance dele hoje e onde ela chega no sábado com o treino que está marcado. Sem jogo, nada. */
export default function WeekTotal({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    rival = F.getNextFmOpponent(s),
    worth = useMemo(() => F.weekWorth(s), [s]);
  if (!rival || !worth) return null;
  const { points, mapId, from, to, days } = worth,
    map = mapName(mapId),
    // Com todos os dias feitos, a chance de hoje já é a de sábado: a comparação fica com a semana sem treino.
    now = days.some((d) => !d.done) ? F.explainFmChance(s, mapId) : null;
  return (
    <div className="pl-total">
      <strong data-tone={points >= 0.05 ? "good" : points <= -0.05 ? "bad" : undefined}><NumberShift value={points} digits={1} format={tenths} bare /></strong>
      <div>
        <p>{t("plays.week.worth", { tag: rival.tag })}</p>
        <p>
          {now ? t("training.worth.saturday", { map, now: percent(now.chance), then: percent(to) }) : t("training.worth.chance", { map, from: percent(from), to: percent(to) })}
        </p>
      </div>
    </div>
  );
}
