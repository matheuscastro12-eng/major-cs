import { useI18n, t as say, td, tk, formatDecimal } from "../../i18n";
import { Icon } from "../CsIcons";
import { lazy, Suspense, useState } from "react";
import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import { buildFragmovie, MAX_PLAYS } from "../../engine/immersion/fragmovie";
import type {
  FragmovieChapter,
  SavedPlay,
} from "../../engine/immersion/fragmovie";
import type { GraffitiFeat } from "../../engine/immersion/graffiti";
import {
  getEquippedSticker,
  STICKER_SLOTS,
} from "../../engine/immersion/stickers";
import type { StickerTier } from "../../engine/render3d/stickers";
import ClubLink from "../ClubLink";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { calm } from "../motion/tokens";
import { headlineOf } from "./tale";
import type { PortalLife, PortalWorld } from "./worlds";
import "./portal.css";
const Theater = lazy(() => import("./ReplayTheater"));

const FEAT: Record<GraffitiFeat, string> = {
  ACE: "ACE",
  CLUTCH: tk("roster.clutch"),
  QUADRA: "4K",
  NOSCOPE: tk("hall.noscope"),
  DEFUSE_NINJA: tk("minigame.defuseNinja"),
};
const TIER: Record<StickerTier, string> = {
  PAPER: tk("hall.papel"),
  HOLO: tk("hall.holo"),
  GOLD: tk("hall.ouro"),
};
const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;

const games = (n: number) => say(n === 1 ? "hall.games.one" : "hall.games.other", { n });

export default function HallOfFame({
  life,
  world,
  base,
}: {
  life: PortalLife;
  world: PortalWorld;
  base: string;
}) {
  const { t } = useI18n();
  const { hall, graffiti, stickers } = life.immersion,
    [play, watch] = useState<SavedPlay | null>(null),
    [chapter, turn] = useState<number | null>(null),
    [held, hold] = useState(false),
    movie = buildFragmovie(hall, world.protagonist),
    scene = chapter === null ? null : movie.chapters[chapter],
    showing = scene?.kind === "LANCE" ? scene.play : play,
    next = () =>
      turn((c) =>
        c === null || c + 1 >= movie.chapters.length ? null : c + 1,
      ),
    // Camisa atual ou, sem clube, a última que vestiu.
    club = world.clubId ?? hall.jerseys.at(-1)?.clubId ?? "";
  return (
    <>
      <div className="banner hallArt">
        <div className="honors">
          <Icon name="MAJOR" size={76} />
          <strong>
            {hall.jerseys.reduce((n, j) => n + j.trophies.length, 0)}
          </strong>
          <small>{t("hall.titulos")}</small>
        </div>
        <small>{t("app.hallDaFama")}</small>
        <h1>{td(movie.title)}</h1>
        <p>{t("hall.capitulosSegundos", { count: movie.chapters.length, totalSec: Math.round(movie.totalSec) })}</p>
        <button
          className="action"
          onClick={() => {
            hold(false);
            turn(0);
          }}
        >{t("hall.assistirAoFragmovie")}</button>
      </div>
      {scene && scene.kind !== "LANCE" && (
        <Chapter
          key={chapter}
          scene={scene}
          place={`${chapter! + 1}/${movie.chapters.length}`}
          world={world}
          held={held}
          hold={hold}
          next={next}
          stop={() => turn(null)}
        />
      )}
      {showing && (
        <Suspense fallback={<p role="status">{t("hall.abrindoOReplay")}</p>}>
          <Theater
            key={showing.id}
            play={showing}
            jersey={hall.jerseys.find((j) => j.fromSeason <= showing.season && showing.season <= j.toSeason) ?? null}
            grafites={graffiti}
            weaponSticker={getEquippedSticker(stickers, "AK-47")}
            onDone={scene ? next : undefined}
            onClose={() => {
              watch(null);
              turn(null);
            }}
          />
        </Suspense>
      )}
      <section>
        <h2>{t("hall.maioresLances")}{" "}<small>
            {hall.plays.length}/{MAX_PLAYS}
          </small>
        </h2>
        {!hall.plays.length && (
          <p>{t("hall.vazioPorEnquantoAceClutchE")}</p>
        )}
        <div className="grid">
          {hall.plays.map((p, i) => (
            <div className="play" key={p.id}>
              <Portrait nick={p.clip.nick} displayClubId={club} showOrgBadge />
              <div>
                <small>{t("hall.round", { value: i + 1, mapId: mapName(p.clip.mapId), round: p.clip.round })}</small>
                <strong>{td(p.clip.label)}</strong>
                <p>{t("hall.contra", { tournamentName: td(p.tournamentName), scoreline: p.scoreline, name: p.opponent.name })}</p>
                <button onClick={() => watch(p)}>{t("hall.assistirReplay3d")}</button>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>{t("hall.grafitesEternizados")}{" "}<small>{graffiti.length}</small>
        </h2>
        {!graffiti.length && (
          <p>{t("hall.nenhumaParedePintadaDepoisDeUm")}</p>
        )}
        <div className="wall">
          {graffiti.map((g) => (
            <div key={g.id} style={{ borderColor: g.color }}>
              <b>{td(g.title)}</b>
              <span>{g.playerNick}</span>
              <small>
                {td(FEAT[g.feat])} / {mapName(g.mapId)} / {g.majorName} / S
                {g.season}
              </small>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>{t("hall.stickersColecionados")}{" "}<small>{stickers.owned.length}</small>
        </h2>
        <div className="grid">
          {STICKER_SLOTS.map((slot) => (
            <label key={slot}>
              {slot}
              <select
                value={stickers.equipped[slot] ?? ""}
                onChange={(e) => life.equip(slot, e.target.value || null)}
              >
                <option value="">{t("roster.semSticker")}</option>
                {stickers.owned.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nick} / {td(TIER[o.tier])}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="wall">
          {stickers.owned.map((o) => (
            <div key={o.id} className={"sticker " + o.tier}>
              <b>{o.nick}</b>
              <span>{td(TIER[o.tier])}</span>
              <small>
                {o.majorLabel} / {td(o.source)}
              </small>
            </div>
          ))}
        </div>
        <p>{t("hall.oStickerEquipadoApareceColadoNa")}</p>
      </section>
      <div className="split">
        <section>
          <h2>{t("hall.camisasDaCarreira")}</h2>
          {!hall.jerseys.length && (
            <p>{t("hall.aPrimeiraCamisaEntraNaSua")}</p>
          )}
          {hall.jerseys.map((j) => (
            <div className="row line" key={j.clubId + j.fromSeason}>
              <span>
                <Portrait
                  size="sm"
                  nick={
                    world.id === "solo"
                      ? world.protagonist
                      : (world.clubs.find((c) => c.id === j.clubId)?.players[0]
                          ?.nick ?? j.tag)
                  }
                  displayClubId={j.clubId}
                />{" "}
                <Logo id={j.clubId} clubs={world.clubs} /> <ClubLink id={j.clubId} clubs={world.clubs} base={base}>{j.clubName}</ClubLink>
              </span>
              <small>{t("hall.sMapasVitorias", { fromSeason: j.fromSeason, toSeason: j.toSeason > j.fromSeason && "–" + j.toSeason, maps: games(j.maps), wins: t(j.wins === 1 ? "ut.wins.one" : "ut.wins.other", { n: j.wins }), count: j.trophies.length > 0 && " / " + j.trophies.join(", ") })}</small>
            </div>
          ))}
        </section>
        <section>
          <h2>{t("hall.capasQueVoceRendeu")}</h2>
          {!hall.covers.length && <p>{t("hall.seuNomeAindaNaoFoiCapa")}</p>}
          {hall.covers.slice(0, 6).map((c) => (
            <article key={c.id}>
              <small>{t("hall.sSemana", { season: c.season, week: c.week })}</small>
              <b>{headlineOf(c)}</b>
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
/** Passa sozinho no tempo prometido. Quem pediu menos movimento no sistema passa no botão. */
function Chapter({
  scene,
  place,
  world,
  held,
  hold,
  next,
  stop,
}: {
  scene: Exclude<FragmovieChapter, { kind: "LANCE" }>;
  /** "2/6" */
  place: string;
  world: PortalWorld;
  held: boolean;
  hold: (held: boolean) => void;
  next: () => void;
  stop: () => void;
}) {
  const { t } = useI18n(),
    [auto] = useState(() => !calm());
  return (
    <div className="decision fragmovie-card" role="dialog" aria-label={td(scene.title)}>
      {auto && (
        <span className="fragmovie-time" aria-hidden="true">
          <span style={{ animationDuration: `${scene.durationSec}s`, animationPlayState: held ? "paused" : "running" }} onAnimationEnd={next} />
        </span>
      )}
      <strong>{td(scene.title)}</strong>
      {"text" in scene && <p>{td(scene.text)}</p>}
      {scene.kind === "CAMISAS" &&
        scene.jerseys.map((j) => (
          <p key={j.clubId + j.fromSeason}>
            <Logo id={j.clubId} clubs={world.clubs} />{" "}{t("hall.mapasDeVitoriasRating", { clubName: j.clubName, maps: games(j.maps), winPct: Math.round(j.winPct), averageRating: formatDecimal(j.averageRating, 2) })}</p>
        ))}
      {scene.kind === "CAPAS" &&
        scene.covers.map((c) => (
          <p key={c.id}>
            <b>{headlineOf(c)}</b>
          </p>
        ))}
      <div className="flex">
        <button className="action" autoFocus onClick={next}>{auto ? t("tactics.proximo") : t("hall.continuar")}</button>
        {auto && <button onClick={() => hold(!held)}>{held ? t("live.retomar") : t("live.pausar")}</button>}
        <button onClick={stop}>{t("live.sair")}</button>
        <small>{place}</small>
      </div>
    </div>
  );
}
