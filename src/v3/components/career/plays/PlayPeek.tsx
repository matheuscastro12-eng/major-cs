import { useMemo, useState } from "react";
import { playById } from "../../../data/plays";
import * as F from "../../../engine/career/fmCareer";
import type { PlayerRole } from "../../../types";
import PlayDetail from "./PlayDetail";
import PlayRadar from "./PlayRadar";
import { usePlayBoard } from "./usePlayBoard";
import "../prep.css";
import "./plays.css";

/** Uma jogada aberta por cima de outra tela: o desenho, o que ela vale e o treino dela, sem sair de onde a pessoa está. */
export default function PlayPeek({ s, set, id }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; id: string }) {
  const play = playById(id)!,
    [lit, light] = useState<PlayerRole | null>(null),
    { rival, on } = useMemo(() => {
      const rival = F.getNextFmOpponent(s) ?? null;
      return { rival, on: F.playsAgainst(s, rival, play.mapId).find((p) => p.play.id === play.id)! };
    }, [s, play]),
    { spots, theirs, men, stops } = usePlayBoard(s, play, rival);
  return (
    <div className="pl-peek">
      <PlayDetail s={s} set={set} on={on} men={men} spots={spots} stops={stops} light={light}>
        <PlayRadar
          play={play}
          mastery={on.mastery}
          men={men}
          spots={spots}
          allowed={F.sideSpots(play.mapId, play.side)}
          theirs={theirs}
          clubId={s.userClubId}
          clubs={s.clubs}
          cue={1}
          lit={lit}
          onMove={(slot, to) => set(F.movePlay(s, play.id, slot, to))}
        />
      </PlayDetail>
    </div>
  );
}
