import type { CSSProperties, ReactNode } from "react";
import { useI18n, td } from "../../i18n";
import { PLAY_STYLES, sealsOf } from "../../engine/ut/utEngine";
import type { UtCard, UtCardTemplate } from "../../engine/ut/types";
import { getClubById } from "../../data/realTeams";
import type { PlayerRole } from "../../types";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { roleName } from "./adapters";
import Seals from "./Seal";
import "./carta.css";

/** O alto de toda carta: a foto até o metal, o número, a função, o clube e o nome. */
export function CardPortrait({ nick, club, metric, role }: { nick: string; club: string; metric: ReactNode; role: PlayerRole }) {
  const { t } = useI18n(),
    // Time de lenda é "navi-2021": o escudo é o do clube, e o ano vai embaixo dele.
    [, home, year] = /^(.+?)(?:-(\d{4}))?$/.exec(club) ?? [club, club];
  return (
    <>
      <div className="foilPhoto">
        <Portrait ut nick={nick} displayClubId={home} />
        <div className="foilRating">
          <b aria-label={`${t("ut.ovrLabel")} ${metric}`}>{metric}</b>
          <span>{roleName(role)}</span>
          {getClubById(home) && <Logo id={home} />}
          {year && <span>{year}</span>}
        </div>
      </div>
      {/* --len: o nome comprido encolhe até caber numa linha. */}
      <strong style={{ "--len": nick.length } as CSSProperties}>{nick}</strong>
    </>
  );
}

/** Partidas em que a carta de veterano para de juntar risco. */
const WORN_OUT = 80;

/** A carta, do clube ou ainda na vitrine: sem dono ela só não tem número de série, estado nem história. */
export default function Foil({ c, children }: { c: UtCardTemplate & Partial<UtCard>; children?: ReactNode }) {
  const { t } = useI18n(),
    evo = c.evo,
    seals = sealsOf(c),
    veteran = seals.find((s) => s.id === "VETERAN"),
    worn = veteran && c.log && Math.min(1, (c.log.games - veteran.target) / (WORN_OUT - veteran.target));
  return (
    <div className={"foil " + c.rarity + (c.isOnFire ? " fire" : "") + (evo ? (evo.completed ? " evolved" : " evolving") : "")}>
      <CardPortrait nick={c.nick} club={c.realClubId} metric={c.overall + (c.fireBoost ?? 0)} role={c.role} />
      {worn !== undefined && <span className="ut-wear" style={{ "--worn": worn } as CSSProperties} />}
      {seals.length > 0 && <Seals seals={seals} />}
      <div className="edition">
        <span>{c.nationality}</span>
        <b>{c.editionTitle ? td(c.editionTitle) : td(c.rarity)}</b>
        {c.serial && <span>{c.serial.replace("#", "")}</span>}
      </div>
      {c.playStyles?.map((id) => (
        <small key={id} title={td(PLAY_STYLES[id].description)}>
          {td(PLAY_STYLES[id].name)}
        </small>
      ))}
      {evo && <b className="mark">{evo.completed ? t("ut.evo.done", { n: evo.baseOverall }) : t("ut.evo.at", { n: evo.stage + 1 })}</b>}
      {c.isOnFire && <b className="mark">{t("ut.emChamas", { fireBoost: c.fireBoost })}</b>}
      {children}
    </div>
  );
}
