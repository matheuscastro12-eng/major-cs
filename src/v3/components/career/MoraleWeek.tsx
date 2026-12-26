// A moral da semana em duas partes: o que os jogos deram e o que a rotina leva de volta ao normal.
import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { signed } from "./fmText";

export function MoraleWeek({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    { now, games, routine } = F.moraleWeek(s);
  return (
    <>
      <dl className="fm-facts">
        <div><dt>{t("morale.now")}</dt><dd>{now}</dd></div>
        {games !== null && <div><dt>{t("morale.games")}</dt><dd>{signed(games)}</dd></div>}
        <div><dt>{t("morale.routine")}</dt><dd>{signed(routine)}</dd></div>
      </dl>
      <p>{t("morale.why", { calm: F.CALM_MORALE })}</p>
    </>
  );
}
