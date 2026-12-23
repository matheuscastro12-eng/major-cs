import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { dayShort } from "./fmText";
import { mapName } from "./fmWeek";

/** Os cinco dias de treino: o que já foi, o de hoje e o que vem. */
export default function TrainingWeek({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const { blocks } = F.getWeeklySchedule(s),
    done = F.trainedDays(s),
    { day } = F.getDiary(s),
    nick = (id?: string) => F.getUserClub(s).players.find((p) => p.id === id)?.nick;
  return (
    <ol className="train-week" aria-label={t("tactics.treinoDaSemana")}>
      {blocks.map((b, i) => (
        <li key={i} data-kind={b.kind} data-state={done & (1 << i) ? "done" : i === day ? "now" : i < day ? "missed" : undefined}>
          <small>{dayShort(i)}</small>
          <b>{td(F.TRAINING_BLOCKS[b.kind].label)}</b>
          <span>{nick(b.playerId) ?? (b.mapId && b.kind !== "DEMO_REVIEW" ? mapName(b.mapId) : "")}</span>
        </li>
      ))}
    </ol>
  );
}
