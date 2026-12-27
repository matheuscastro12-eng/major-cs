import * as F from "../../engine/career/fmCareer";
import { zebraSize } from "../../engine/planRead";

/** A vitória que acabou de sair, quando é das grandes: ganhou de quem era favorito ou passou da semifinal. Título não: ali fala o card dele. */
export function bigWin(s: F.FmCareerState): string | null {
  const m = s.matchHistory[0],
    { day } = F.getDayContext(s);
  if (!m || m.result !== "V" || m.place?.[1] === 1 || m.season !== s.season || m.week !== s.week || (m.day !== undefined && m.day !== day)) return null;
  if (zebraSize(m.upset, true) > 0) return "zebra";
  const node = m.competitionId && m.nodeId ? F.getCompetitionView(s, m.competitionId)?.stages.flatMap((x) => x.nodes).find((n) => n.id === m.nodeId) : null;
  return node?.round === "SF" ? "semifinal" : null;
}
