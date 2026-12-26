import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import * as audio from "../audio/soundEngine";
import { getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";
import { stageArt } from "../data/tournaments";
import { coverLoad, isStaged, loadStep, readMatchLoad, stir } from "../engine/matchLoad";
import { mapDisplayName } from "../engine/simulation";
import { formatNumber, td, tk, useI18n } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { LiveMatchState, LiveUnit, VenueContext } from "../types";
import type { ClubBadge } from "../engine/render3d/clubKit";
import { NewShirt } from "./ClubShirt";
import { Icon } from "./CsIcons";
import { arenaImage } from "./matchWarmup";
import { ms as timeOf } from "./motion/tokens";
import Portrait, { Logo } from "./PlayerJerseyPortrait";

type Beat = "title" | "rival" | "home" | "duel";
/** Jogo grande tem a apresentação inteira; o resto, só o cartaz. */
const FULL: [Beat, number][] = [["title", 2600], ["rival", 2900], ["home", 3200], ["duel", 2300]];
const SHORT: [Beat, number][] = [["title", 1900], ["duel", 2500]];
/** Em quantos ms cada momento assenta: a última animação de `.walkout-title`, `.walkout-team` e `.walkout-duel` em cabine.css. */
const SETTLES: Record<Beat, number> = { title: 950, rival: 1540, home: 1540, duel: 760 };
const STAKES: Record<NonNullable<VenueContext["stakes"]>, TranslationKey> = { FINAL: tk("stage.final"), PLAYOFF: tk("stage.playoff") };
const ROLE: Record<string, TranslationKey | null> = { IGL: null, AWP: null, ENTRY: tk("roster.entry"), LURKER: tk("roster.lurker"), ANCHOR: tk("roster.support") };

/** `club`: o do save, quando quem joga criou o próprio. */
export interface StageSide { id: string; tag: string; club?: ClubBadge | null }
type StagePlayer = Pick<LiveUnit, "id" | "nick" | "role">;

const eventOf = (m: LiveMatchState) => m.venueContext?.event ?? m.stageLabel.split(" • ")[0];
const best = (units: LiveUnit[]) => units.reduce((a, b) => (b.skill > a.skill ? b : a));

/** A arena da sede em imagem pronta. Só transform e opacity se mexem: não engasga com o mapa carregando atrás. */
function Set({ venue, color, children, ...rest }: { venue: VenueContext; color?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  const art = stageArt(venue.venueId);
  return (
    <section
      {...rest}
      style={{ "--arena": `url(/art/arena/${art}.webp)`, "--arena-tall": `url(/art/arena/${art}-tall.webp)`, "--team": color ?? "#83bbff" } as CSSProperties}
    >
      <div className="walkout-set" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <span key={i} className="walkout-beam" style={{ "--i": i } as CSSProperties} />)}
      </div>
      {children}
    </section>
  );
}

function Five({ units, side, clubs }: { units: StagePlayer[]; side: StageSide; clubs?: RealClub[] }) {
  const { t } = useI18n();
  return (
    <ol className="walkout-five">
      {units.map((u, i) => {
        const role = ROLE[u.role];
        return (
          <li key={u.id} style={{ "--i": i } as CSSProperties}>
            <Portrait nick={u.nick} playerId={u.id} displayClubId={side.id} clubs={clubs} size="lg" />
            <NewShirt nick={u.nick} clubId={side.id} club={side.club} />
            <span><b>{u.nick}</b><small>{role ? t(role) : u.role}</small></span>
          </li>
        );
      })}
    </ol>
  );
}

/** Entrada dos times antes do primeiro round. Pula com um toque, com Esc ou com Enter. */
export function MatchEntrance({ m, venue, sides, onDone }: { m: LiveMatchState; venue: VenueContext; sides: [StageSide, StageSide]; onDone: () => void }) {
  const { t } = useI18n();
  const beats = venue.stakes || venue.pressure === "MAXIMA" ? FULL : SHORT,
    [at, go] = useState(0),
    // O tempo só corre com a arena na tela: o mapa carrega junto e a imagem pode demorar.
    [ready, open] = useState(false),
    [away, fade] = useState<"quick" | "slow" | null>(null),
    [beat, ms] = beats[at],
    leave = useRef<(quick?: boolean) => void>(() => {}),
    // Quem pulou já decidiu: a saída é a curta.
    left = useRef(0),
    skip = useRef<HTMLButtonElement>(null),
    clubs = sides.map((s) => getClubById(s.id)),
    color = (i: 0 | 1) => (i ? m.opponent.primaryColor : clubs[0]?.primaryColor),
    five = [m.units.slice(0, 5), m.units.slice(5)] as const,
    side = beat === "rival" ? 1 : 0;
  useEffect(() => {
    leave.current = (quick) => {
      if (left.current) return;
      const staged = isStaged(readMatchLoad());
      // Cena pronta: a entrada se desfaz por cima dela. Senão, a tela de carregamento volta pela frente.
      if (staged) {
        loadStep("round");
        fade(quick ? "quick" : "slow");
      } else coverLoad(false);
      left.current = window.setTimeout(onDone, timeOf(staged && !quick ? "--m-count" : "--m-move"));
    };
  });
  useEffect(() => () => {
    window.clearTimeout(left.current);
    left.current = 0;
  }, []);
  useEffect(() => {
    const image = new Image();
    image.src = arenaImage(venue.venueId);
    const start = () => {
      open(true);
      coverLoad(true);
    };
    image.decode().then(start, start);
  }, [venue]);
  useEffect(() => {
    if (!ready) return;
    stir(SETTLES[beat]);
    if (beat === "rival") audio.playCrowdRoar(0.45);
    if (beat === "home") audio.playCrowdRoar(0.95);
    if (beat === "duel") audio.playMapDecided();
    const id = setTimeout(() => (at + 1 < beats.length ? go(at + 1) : leave.current()), ms);
    return () => clearTimeout(id);
  }, [ready, at, beat, ms, beats]);
  useEffect(() => {
    skip.current?.focus({ preventScroll: true });
    // Antes dos atalhos da partida: aqui Esc pula a entrada, não pausa o jogo.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      leave.current(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const name = (i: 0 | 1) => (i ? m.opponent.name : (clubs[0]?.name ?? sides[0].tag));
  return (
    <Set venue={venue} color={beat === "title" || beat === "duel" ? undefined : color(side)} className="walkout" data-beat={ready ? beat : "wait"} data-leaving={away ?? undefined} aria-label={t("stage.label")}>
      {ready && beat === "title" && (
        <div className="walkout-title" key="title">
          <p>{venue.arenaLabel}, {td(venue.city)}</p>
          <h2>{td(eventOf(m))}</h2>
          <p>{venue.stakes && <b>{t(STAKES[venue.stakes])}</b>}{venue.series && <b>BO{venue.series.bestOf}</b>}<span>{t("stage.crowd", { n: formatNumber(venue.crowdSize) })}</span></p>
        </div>
      )}
      {(beat === "rival" || beat === "home") && (
        <div className="walkout-team" key={beat}>
          {getClubById(sides[side].id) && <Logo id={sides[side].id} />}
          <h2 style={{ "--len": Math.max(6, [...name(side)].length) } as CSSProperties}>{name(side)}</h2>
          <Five units={five[side]} side={sides[side]} />
        </div>
      )}
      {beat === "duel" && (
        <div className="walkout-duel" key="duel">
          {([0, 1] as const).map((i) => {
            const star = best(five[i]);
            return (
              <figure key={i} data-side={i ? "them" : "us"} style={{ "--team": color(i) } as CSSProperties}>
                <Portrait nick={star.nick} playerId={star.id} displayClubId={sides[i].id} size="lg" />
                <NewShirt nick={star.nick} clubId={sides[i].id} club={sides[i].club} />
                <figcaption>{clubs[i] && <Logo id={sides[i].id} />}<b>{sides[i].tag}</b><small>{star.nick}</small></figcaption>
              </figure>
            );
          })}
          <h2>{mapDisplayName(m.mapId)}</h2>
        </div>
      )}
      <div className="walkout-crowd" aria-hidden="true" />
      <button className="walkout-skip" ref={skip} onClick={() => leave.current(true)}>{t("stage.skip")} <Icon name="Avançar" size={18} /></button>
    </Set>
  );
}

/** Papel picado: posição, giro e tempo saem do índice, sem sorteio a cada desenho. */
const PAPER = Array.from({ length: 64 }, (_, i) => {
  const r = (k: number) => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
  return { "--x": `${Math.abs(r(1)) * 100}%`, "--w": `${6 + Math.abs(r(2)) * 8}px`, "--d": `${3.4 + Math.abs(r(3)) * 3.2}s`, "--wait": `${-Math.abs(r(4)) * 6}s`, "--turn": `${r(5) * 900}deg`, "--drift": `${r(6) * 16}vw`, "--tone": i % 3 } as CSSProperties;
});

/** A taça no palco, com os cinco, antes dos números da partida. */
export function TrophyScene({ five, venue, side, clubs, mvp, onDone }: { five: StagePlayer[]; venue: VenueContext; side: StageSide; clubs?: RealClub[]; mvp: string; onDone: () => void }) {
  const { t } = useI18n();
  const club = getClubById(side.id, clubs) ?? getClubById(side.id),
    go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    go.current?.focus({ preventScroll: true });
    // Título online: sala fechada, sem coro para inventar.
    if (!venue.crowdSize) return void audio.playMapDecided();
    // Três ondas: o ponto final, a taça subindo e o time inteiro.
    const waves = [0, 900, 2300].map((ms, i) => setTimeout(() => audio.playCrowdRoar(1 - i * 0.15), ms));
    audio.reactArena("ACE", venue.crowdSize);
    return () => waves.forEach(clearTimeout);
  }, [venue.crowdSize]);
  return (
    <Set venue={venue} color={club?.primaryColor} className="walkout walkout-cup" data-major={venue.major || undefined} aria-labelledby="cup-title">
      <div className="walkout-paper" aria-hidden="true">{PAPER.map((style, i) => <i key={i} style={style} />)}</div>
      <Five units={five} side={side} clubs={clubs} />
      <div className="walkout-crowd" aria-hidden="true" />
      <img className="walkout-trophy" alt="" src={`/art/arena/trophy-${venue.major ? "major" : "cup"}.webp`} />
      <div className="walkout-win">
        <p>{venue.event && td(venue.event)}</p>
        <h2 id="cup-title">{t("stage.champions")}</h2>
        <p>{t("stage.take", { team: club?.name ?? side.tag })} {t("fm.sim.mvp")}: <b>{mvp}</b></p>
        <button className="call-go" ref={go} onClick={onDone}>{t("stage.numbers")} <Icon name="Avançar" size={20} /></button>
      </div>
    </Set>
  );
}
