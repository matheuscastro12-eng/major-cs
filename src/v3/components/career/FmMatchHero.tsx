import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { MAP_IDS } from "../../data/maps";
import { isEventPhoto, playerPhoto } from "../../data/playerPhotos";
import type { RealClub, RealPlayer } from "../../data/realTeams";
import * as F from "../../engine/career/fmCareer";
import { MAP_THEMES } from "../../engine/render3d/mapThemes";
import { td, useI18n } from "../../i18n";
import type { MapId } from "../../types";
import ClubLink from "../ClubLink";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { stakes } from "./fmText";
import { mapName, saturdayPct } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { ROLE } from "./roles";
import { EventMark } from "../Marks";

const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Quanto cada mapa fica na vitrine enquanto o veto não decidiu. */
const SHOW_MS = 5200;

/** O craque do time que tem recorte de estúdio. Foto de evento tem fundo e não vai para o cartaz. */
function star(starters: RealPlayer[]): RealPlayer | undefined {
  const best = [...starters].sort((a, b) => b.overall - a.overall);
  return best.find((p) => {
    const url = playerPhoto(p.nick);
    return url && !isEventPhoto(url);
  }) ?? best[0];
}

/** Largura de uma sigla, em partes do tamanho da letra: W e M pedem mais, I e 1 quase nada. */
const widthOf = (tag: string): number => [...tag].reduce((sum, c) => sum + (c === "W" ? 0.72 : c === "M" ? 0.57 : "I1".includes(c) ? 0.3 : 0.5), 0);

/** Cartaz do jogo: as duas siglas, o craque de cada lado e o mapa em maquete no meio. */
export default function FmMatchHero({ s, w, rival, covered }: {
  s: F.FmCareerState;
  w: FmWeek;
  rival: RealClub;
  /** O veto está aberto por cima: a vitrine daqui para. */
  covered: boolean;
}) {
  const { t } = useI18n();
  const saturday = useMemo(() => saturdayPct(s), [s]);
  const [turn, next] = useState(0),
    gone = s.veto.steps.filter((x) => x.action === "BAN").map((x) => x.mapId),
    left = MAP_IDS.filter((id) => !gone.includes(id)),
    at = Math.max(0, left.indexOf(w.mapId)) + turn,
    show: MapId = w.mapConfirmed ? w.mapId : left[at % left.length],
    // A que sai termina de sumir e a próxima já baixa; as outras esperam a vez.
    near = w.mapConfirmed ? [show] : left.filter((_, i) => [at, at + 1, at + left.length - 1].some((n) => n % left.length === i));

  useEffect(() => {
    if (w.mapConfirmed || covered || calmMotion()) return;
    const id = setInterval(() => {
      if (!document.hidden) next((n) => n + 1);
    }, SHOW_MS);
    return () => clearInterval(id);
  }, [w.mapConfirmed, covered]);

  const lean = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--lean", String(((e.clientX - r.x) / r.width - 0.5) * 2));
  };
  const sides = [
      { club: w.club, who: star(F.orderedStarters(s)), chance: w.chance, side: "us" },
      { club: rival, who: star(rival.players.filter((p) => p.isStarter)), chance: w.chance === null ? null : 100 - w.chance, side: "them" },
    ],
    // As duas cabem lado a lado sem se encostar, da mais curta à mais larga.
    tags = Math.max(w.club.tag.length, rival.tag.length, 3, widthOf(w.club.tag) + widthOf(rival.tag));
  return (
    <div
      className="fm-hero"
      onPointerMove={lean}
      style={{ "--map": `#${MAP_THEMES[show].horizon.color.toString(16).padStart(6, "0")}`, "--tag": tags } as CSSProperties}
    >
      {sides.map(({ club, side }) => (
        <b key={side} className="fm-hero-tag" data-side={side} title={club.name}>{club.tag}</b>
      ))}
      <div className="fm-hero-stage">
        {near.map((id) => <img key={id} alt="" src={`/maps/table/${id}.webp`} data-on={id === show || undefined} data-travel={id === show && w.mapConfirmed ? "mapa" : undefined} />)}
      </div>
      {sides.map(({ club, who, side }) => who && (
        <figure key={side} className="fm-hero-star" data-side={side}>
          <Portrait nick={who.nick} playerId={who.id} displayClubId={club.id} clubs={s.clubs} size="lg" />
        </figure>
      ))}
      <header>
        {sides.map(({ club, side }) => (
          <span key={side} className="fm-hero-club" data-side={side}>
            <span data-travel={`escudo-${club.id}`}><ClubLink id={club.id} clubs={s.clubs} crest><Logo id={club.id} clubs={s.clubs} /></ClubLink></span>
            <small>VRS #{club.vrsRank}</small>
          </span>
        ))}
        <div>
          <EventMark name={w.tournament?.name ?? w.context.fixture?.tournamentName} />
          <b>{w.tournament?.name ?? w.context.fixture?.tournamentName}</b>
          {w.venue && <small>{td(w.venue.arena)} · {td(w.venue.city)}</small>}
          <small className="fm-stakes">{stakes(s)}</small>
        </div>
      </header>
      <div className="fm-hero-foot">
        {sides.map(({ who, chance, side }) => (
          <p key={side} className="fm-hero-odds" data-side={side} data-lead={(chance !== null && chance > 50) || undefined}>
            {who && <span><strong>{who.nick}</strong> {td(ROLE[who.role])}</span>}
            {chance !== null && <b>{chance}<span>%</span></b>}
          </p>
        ))}
        <p className="fm-hero-map">
          <span>{w.series && w.series.bestOf > 1 ? t("cup.map", { map: w.series.maps.length + 1, bestOf: w.series.bestOf }) : t("tactics.mapa")}</span>
          <b>{w.mapConfirmed ? mapName(w.mapId) : t("fm.veto.tbd")}</b>
          {w.chance !== null && <small>{t(saturday === null ? "fm.match.estimate" : "fm.match.estimateToday")}</small>}
          {w.chance !== null && saturday !== null && <small>{t("chance.saturday", { pct: saturday })}</small>}
        </p>
      </div>
      {w.chance !== null && <span className="fm-hero-bar" aria-hidden="true" style={{ "--at": w.chance / 100, "--then": `${saturday ?? 0}%` } as CSSProperties} />}
    </div>
  );
}
