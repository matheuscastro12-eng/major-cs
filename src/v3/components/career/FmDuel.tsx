import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { clubOf } from "./fmText";

/** Mapas com fotografia grande em jpg. Os outros usam a vista aérea da maquete, em webp. */
const PHOTO = new Set(["de_ancient", "de_anubis"]);

/** Imagem local do mapa, com a mesma composição na agenda, no torneio e no relatório. */
export function MapScene({ mapId }: { mapId: F.FmMatchRecord["mapId"] }) {
  return <img className="fm-scene" alt="" src={`/maps/${mapId.slice(3)}.${PHOTO.has(mapId) ? "jpg" : "webp"}`} />;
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
        <span className="fm-crest" data-travel={`escudo-${me.id}`}>
          <ClubLink id={me.id} clubs={s.clubs} crest><Logo id={me.id} clubs={s.clubs} /></ClubLink>
        </span>
      </span>
      <span className="fm-duel-mid">{children ?? <span className="fm-cross" aria-hidden="true">×</span>}</span>
      <span className="fm-duel-side">
        <span className="fm-crest" data-travel={`escudo-${opponentId}`}>
          {rival ? <ClubLink id={rival.id} clubs={s.clubs} crest><Logo id={rival.id} clubs={s.clubs} /></ClubLink> : <b>{(opponentName ?? "—").slice(0, 3)}</b>}
        </span>
        <b title={rival?.name ?? opponentName}>{rival?.tag ?? opponentName}</b>
        {ranks && rival && <small>VRS #{rival.vrsRank}</small>}
      </span>
    </div>
  );
}
