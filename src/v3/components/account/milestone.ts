import type { FmRound } from "../../engine/career/types";
import * as F from "../../engine/career/fmCareer";

/** Jogos que, vencidos, põem o clube na fase seguinte. A final não: título fala no balanço do campeonato. */
const DOORS: readonly FmRound[] = ["WINNERS", "DECIDER", "R16", "QF", "SF"];

/** O que o último jogo marcou na carreira: a primeira vitória dela, ou uma fase vencida. */
export function milestone(s: F.FmCareerState): "vitoria" | "fase" | null {
  const m = s.matchHistory[0];
  if (m?.result !== "V") return null;
  if (s.matchHistory.filter((x) => x.result === "V").length === 1) return "vitoria";
  const node = m.competitionId && m.nodeId ? F.getCompetitionView(s, m.competitionId)?.stages.flatMap((x) => x.nodes).find((n) => n.id === m.nodeId) : null;
  return node && DOORS.includes(node.round) ? "fase" : null;
}
