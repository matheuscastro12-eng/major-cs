import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import NumberShift from "../motion/NumberShift";
import { dayShort } from "./fmText";
import { mapName } from "./fmWeek";
import { weekPoints } from "./prepText";

/** Os cinco dias de treino: o que já foi, o de hoje e o que vem, com o que cada um soma no próximo jogo. */
export default function TrainingWeek({ s, w }: { s: F.FmCareerState; w: F.WeekWorth | null }) {
  const { t } = useI18n();
  const { blocks } = F.getWeeklySchedule(s),
    done = F.trainedDays(s),
    { day } = F.getDiary(s),
    nick = (id?: string) => F.getUserClub(s).players.find((p) => p.id === id)?.nick,
    worth = (i: number) => w?.days.find((d) => d.day === i)?.points;
  return (
    <ol className="train-week" aria-label={t("tactics.treinoDaSemana")}>
      {blocks.map((b, i) => (
        <li key={i} data-kind={b.kind} data-state={done & (1 << i) ? "done" : i === day ? "now" : i < day ? "missed" : undefined}>
          <small>{dayShort(i)}</small>
          <b>{td(F.TRAINING_BLOCKS[b.kind].label)}</b>
          <span>{nick(b.playerId) ?? (b.mapId && b.kind !== "DEMO_REVIEW" ? mapName(b.mapId) : "")}</span>
          {worth(i) !== undefined && <strong><NumberShift value={worth(i)!} digits={1} format={weekPoints} bare /></strong>}
        </li>
      ))}
    </ol>
  );
}
