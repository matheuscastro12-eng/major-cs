import { useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import type { MapId } from "../../../types";

export type Plan = Omit<F.ScrimSetup, "hour" | "calls">;

/** O plano com o que falta preenchido: a jogada mais crua, a dupla menos afinada, o melhor reserva. */
function filled(s: F.FmCareerState, map: MapId, plan: Plan): Plan {
  const { aim, open } = plan;
  if (aim === "PLAY") {
    const book = F.getMapPlaybook(s, map),
      all = [...book.plays.TR, ...book.plays.CT];
    return { aim, open: true, playId: plan.playId && all.includes(plan.playId) ? plan.playId : F.weakestPlay(s, map) };
  }
  if (aim === "PAIR") return { aim, open, pair: plan.pair ?? [...F.getStarterPairs(s)].sort((a, b) => a.affinity - b.affinity).map(({ aId, bId }): [string, string] => [aId, bId])[0] };
  if (aim === "BENCH") {
    const five = F.getUserClub(s).players.filter((p) => p.isStarter);
    return { aim, open, bench: plan.bench ?? { inId: [...F.scrimBench(s)].sort((a, b) => b.overall - a.overall)[0].id, outId: [...five].sort((a, b) => b.fatigue - a.fatigue)[0].id } };
  }
  return { aim, open };
}

export function useScrimPlan(s: F.FmCareerState, map: MapId, first: Plan = { aim: "BOOK", open: true }) {
  const [raw, change] = useState<Plan>(first);
  return { plan: filled(s, map, raw), change };
}
