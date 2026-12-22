import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import { Logo } from "../PlayerJerseyPortrait";
import { clubOf } from "./fmText";

/** Fotografia local do mapa, com a mesma composição na agenda, no pré-jogo e no relatório. */
export function MapScene({ mapId }: { mapId: F.FmMatchRecord["mapId"] }) {
  return <img className="fm-scene" alt="" src={`/maps/${mapId.slice(3)}.${mapId === "de_inferno" ? "webp" : "jpg"}`} />;
}

/** Os dois lados do confronto. No meio, o ×, ou o placar quando o jogo acaba. */
export default function FmDuel({
  s,
  opponentId,
  opponentName,
  children,
  ranks = false,
}: {
  s: F.FmCareerState;
  opponentId: string;
  /** Nome gravado no registro, para quando o clube não existe mais. */
  opponentName?: string;
  children?: ReactNode;
  ranks?: boolean;
}) {
  const me = F.getUserClub(s),
    rival = clubOf(s, opponentId);
  return (
    <div className="fm-duel">
      <span className="fm-duel-side">
        <b title={me.name}>{me.tag}</b>
        {ranks && <small>VRS #{me.vrsRank}</small>}
        <span className="fm-crest">
          <Logo id={me.id} clubs={s.clubs} />
        </span>
      </span>
      <span className="fm-duel-mid">{children ?? <span className="fm-cross" aria-hidden="true">×</span>}</span>
      <span className="fm-duel-side">
        <span className="fm-crest">
          {rival ? <Logo id={rival.id} clubs={s.clubs} /> : <b>{(opponentName ?? "—").slice(0, 3)}</b>}
        </span>
        <b title={rival?.name ?? opponentName}>{rival?.tag ?? opponentName}</b>
        {ranks && rival && <small>VRS #{rival.vrsRank}</small>}
      </span>
    </div>
  );
}
