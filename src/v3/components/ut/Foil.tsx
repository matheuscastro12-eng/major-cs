import { PLAY_STYLES } from "../../engine/ut/utEngine";
import type { ReactNode } from "react";
import type { UtCard } from "../../engine/ut/types";
import Portrait from "../PlayerJerseyPortrait";

/** Cabeçalho comum às cartas do clube e às edições semanais. */
export function CardPortrait({
  nick,
  club,
  metric,
  role,
  weekly,
}: {
  nick: string;
  club: string;
  metric: string | number;
  role: string;
  weekly?: boolean;
}) {
  return (
    <>
      <div className="foilPhoto">
        <Portrait
          ut
          nick={nick}
          originalClubId={club}
          displayClubId={club}
          showOrgBadge
        />
        <div className="foilRating">
          <small>{weekly ? "Rating" : "OVR"}</small>
          <b>{metric}</b>
          <span>{role}</span>
        </div>
      </div>
      <strong>{nick}</strong>
    </>
  );
}
export default function Foil({
  c,
  children,
}: {
  c: UtCard;
  children?: ReactNode;
}) {
  return (
    <div className={
        "foil " +
        c.rarity +
        (c.isOnFire ? " fire" : "") +
        (c.evo ? (c.evo.completed ? " utv2-evolved" : " utv2-evolving") : "")
      }
    >
      <CardPortrait
        nick={c.nick}
        club={c.realClubId}
        metric={c.overall + (c.fireBoost ?? 0)}
        role={c.role}
      />
      <div className="edition">
        {c.nationality} / {c.rarity} <span>{c.serial}</span>
      </div>
      {c.edition && (
        <b>
          {c.edition === "MAJOR_MVP"
            ? "Major MVP"
            : c.edition === "LEGEND"
              ? "ICON · Legend"
              : c.edition}
        </b>
      )}
      {c.playStyles?.map((id) => (
        <small key={id} title={PLAY_STYLES[id].description}>
          ◆ {PLAY_STYLES[id].name}
        </small>
      ))}
      {c.evo && (
        <b className="utv2-evo-mark">
          {c.evo.completed
            ? `EVO completa, era ${c.evo.baseOverall}`
            : `EVO etapa ${c.evo.stage + 1}`}
        </b>
      )}
      {c.isOnFire && <b>Em chamas +{c.fireBoost}</b>}
      {children}
    </div>
  );
}
