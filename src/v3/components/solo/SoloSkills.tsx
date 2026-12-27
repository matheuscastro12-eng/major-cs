// As nove habilidades e o caminho de cada uma até o próximo ponto.
import * as S from "../../engine/solo/soloCareer";
import { formatPercent, useI18n } from "../../i18n";
import Fill from "../motion/Fill";
import { skillName } from "./soloText";
import "./solo.css";

export default function SoloSkills({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  return (
    <div className="solo-skills">
      <h2>{t("training.skill")}</h2>
      <ul>
        {S.getSoloAttributes(s.player).map((v, i) => (
          <li key={i}>
            <span>{skillName(i)}</span> <b>{v}</b>
            {v < 99 && <Fill value={s.player.progress[i]} max={1} label={t("solo.skill.next", { name: skillName(i), value: v + 1, pct: formatPercent(s.player.progress[i]) })} />}
          </li>
        ))}
      </ul>
      <p>{t("solo.skill.legend")}</p>
    </div>
  );
}
