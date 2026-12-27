import { useMemo } from "react";
import type { Play } from "../../../data/plays";
import type { RealClub } from "../../../data/realTeams";
import * as F from "../../../engine/career/fmCareer";
import type { PlayerRole } from "../../../types";
import type { Man } from "./PlayRadar";
import { stopsOf } from "./ways";
import type { Bomb } from "./ways";

/** O que o quadro desenha de uma jogada: quem faz cada parte, de onde sai, por onde passa, e o bomb que eles mais atacam. */
export function usePlayBoard(s: F.FmCareerState, play: Play, rival: RealClub | null) {
  return useMemo(() => {
    const book = F.getMapPlaybook(s, play.mapId),
      cast = F.playCast(s, play, book),
      spots = F.playSpotsNow(play, book),
      heat = rival && F.readHeatmap(s, rival, play.mapId).attackRates,
      theirs: Bomb = heat && heat.B > heat.A ? "B" : "A",
      men = F.orderedStarters(s).flatMap((p, i): Man[] => {
        const slot = (Object.keys(cast) as PlayerRole[]).find((k) => cast[k] === p.id);
        return slot ? [{ id: p.id, nick: p.nick, slot, n: i + 1 }] : [];
      });
    return { spots, theirs, men, stops: stopsOf(play, spots, theirs) };
  }, [s, play, rival]);
}
