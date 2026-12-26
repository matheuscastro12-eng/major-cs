import * as F from "../../engine/career/fmCareer";

type Reach = { day: F.FmWorkday; block: F.TrainingBlock };

/** O dia que vira individual: o que já é dele, depois um de mira, depois um de jogada. Dia de outro jogador não se mexe. */
export function soloDay(s: F.FmCareerState, playerId: string): Reach | undefined {
  const { blocks } = F.getWeeklySchedule(s),
    days = F.openDays(s).map((day): Reach => ({ day, block: blocks[day] })),
    free = (kind: F.TrainingBlock["kind"]) => days.find(({ block }) => block.kind === kind && !block.playerId);
  return days.find(({ block }) => block.playerId === playerId) ?? free("AIM_DM") ?? free("UTILITARIO");
}
