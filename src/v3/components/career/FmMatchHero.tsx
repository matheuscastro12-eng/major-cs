import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { MAP_IDS } from "../../data/maps";
import { isEventPhoto, playerPhoto } from "../../data/playerPhotos";
import type { RealClub, RealPlayer } from "../../data/realTeams";
import * as F from "../../engine/career/fmCareer";
import { MAP_THEMES } from "../../engine/render3d/mapThemes";
import type { VetoScene } from "../../engine/render3d/vetoScene";
import { td, useI18n } from "../../i18n";
import type { MapId } from "../../types";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { stakes } from "./fmText";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { ROLE } from "./roles";

const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Quanto cada mapa fica na vitrine enquanto o veto não decidiu. */
const SHOW_MS = 5200;

/** O craque do time que tem recorte de estúdio. Foto de evento tem fundo e não vai para o cartaz. */
function star(starters: RealPlayer[]): RealPlayer | undefined {
  const best = [...starters].sort((a, b) => b.overall - a.overall);
  return best.find((p) => {
    const url = playerPhoto(p.nick, false);
    return url && !isEventPhoto(url);
  }) ?? best[0];
}

/** Cartaz do jogo: as duas siglas, o craque de cada lado e o mapa em maquete girando no meio. */
export default function FmMatchHero({ s, w, rival, covered }: {
  s: F.FmCareerState;
  w: FmWeek;
  rival: RealClub;
  /** O veto está aberto por cima: a cena 3D daqui sai da memória. */
  covered: boolean;
}) {
  const { t } = useI18n();
  const table = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null),
    scene = useRef<VetoScene | null>(null),
    [solid, setSolid] = useState(false),
    [turn, next] = useState(0),
    gone = s.veto.steps.filter((x) => x.action === "BAN").map((x) => x.mapId),
    left = MAP_IDS.filter((id) => !gone.includes(id)),
    reel = (w.mapConfirmed ? [w.mapId] : left).join(),
    show: MapId = w.mapConfirmed ? w.mapId : left[(Math.max(0, left.indexOf(w.mapId)) + turn) % left.length];

  const start = useRef({ reel, show });
  useEffect(() => {
    start.current = { reel, show };
  });
  useEffect(() => {
    if (covered) return;
    let off = false,
      eye: IntersectionObserver | undefined,
      fit: ResizeObserver | undefined;
    void import("../../engine/render3d/vetoScene").then(({ VetoScene: Scene }) => {
      const host = table.current,
        box = stage.current;
      if (off || !host || !box) return;
      try {
        const it = new Scene(host, getComputedStyle(host).getPropertyValue("--accent").trim() || "#78b4ff", { calm: calmMotion(), solo: true, onMarks: () => {} });
        scene.current = it;
        const measure = () => {
          const a = host.getBoundingClientRect(),
            b = box.getBoundingClientRect();
          it.setStage({ x: b.x - a.x, y: b.y - a.y, width: b.width, height: b.height }, host.clientWidth, host.clientHeight);
        };
        measure();
        fit = new ResizeObserver(measure);
        fit.observe(host);
        eye = new IntersectionObserver(([e]) => it.pause(!e.isIntersecting));
        eye.observe(host);
        it.setReel(start.current.reel.split(",") as MapId[]);
        it.focus(start.current.show);
        setSolid(true);
      } catch (error) {
        console.warn("Pré-jogo sem 3D:", error);
      }
    }, () => {});
    return () => {
      off = true;
      eye?.disconnect();
      fit?.disconnect();
      scene.current?.dispose();
      scene.current = null;
      setSolid(false);
    };
  }, [covered]);
  useEffect(() => {
    scene.current?.setReel(reel.split(",") as MapId[]);
    scene.current?.focus(show, 3.2);
  }, [reel, show]);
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
    tags = Math.max(w.club.tag.length, rival.tag.length, 3);
  return (
    <div
      className="fm-hero"
      onPointerMove={lean}
      style={{ "--map": `#${MAP_THEMES[show].horizon.color.toString(16).padStart(6, "0")}`, "--tag": tags } as CSSProperties}
    >
      {sides.map(({ club, side }) => (
        <b key={side} className="fm-hero-tag" data-side={side} title={club.name}>{club.tag}</b>
      ))}
      <div className="fm-hero-table" ref={table} />
      <div className="fm-hero-stage" ref={stage}>
        {!solid && <img className="fm-mini" alt="" src={`/maps/mini/${show}.webp`} />}
      </div>
      {sides.map(({ club, who, side }) => who && (
        <figure key={side} className="fm-hero-star" data-side={side}>
          <Portrait nick={who.nick} playerId={who.id} displayClubId={club.id} clubs={s.clubs} size="lg" />
        </figure>
      ))}
      <header>
        {sides.map(({ club, side }) => (
          <span key={side} className="fm-hero-club" data-side={side}>
            <Logo id={club.id} clubs={s.clubs} />
            <small>VRS #{club.vrsRank}</small>
          </span>
        ))}
        <div>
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
          <span>{t("tactics.mapa")}</span>
          <b>{w.mapConfirmed ? mapName(w.mapId) : t("fm.veto.tbd")}</b>
          {w.chance !== null && <small>{t("fm.match.estimate")}</small>}
        </p>
      </div>
      {w.chance !== null && <span className="fm-hero-bar" aria-hidden="true" style={{ "--at": w.chance / 100 } as CSSProperties} />}
    </div>
  );
}
