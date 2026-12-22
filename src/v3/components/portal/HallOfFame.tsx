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
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import type { PortalLife, PortalWorld } from "./worlds";
const Theater = lazy(() => import("./ReplayTheater"));

const FEAT: Record<GraffitiFeat, string> = {
  ACE: "ACE",
  CLUTCH: "Clutch",
  QUADRA: "4K",
  NOSCOPE: "Noscope",
  DEFUSE_NINJA: "Defuse ninja",
};
const TIER: Record<StickerTier, string> = {
  PAPER: "Papel",
  HOLO: "Holo",
  GOLD: "Ouro",
};
const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;

export default function HallOfFame({
  life,
  world,
}: {
  life: PortalLife;
  world: PortalWorld;
}) {
  const { hall, graffiti, stickers } = life.immersion,
    [play, watch] = useState<SavedPlay | null>(null),
    [chapter, turn] = useState<number | null>(null),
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
          <small>Títulos</small>
        </div>
        <small>Hall da Fama</small>
        <h1>{movie.title}</h1>
        <p>
          {movie.chapters.length} capítulos / {Math.round(movie.totalSec)}{" "}
          segundos
        </p>
        <button className="action" onClick={() => turn(0)}>
          ▶ Assistir ao fragmovie
        </button>
      </div>
      {scene && scene.kind !== "LANCE" && (
        <Chapter
          scene={scene}
          world={world}
          next={next}
          stop={() => turn(null)}
        />
      )}
      {showing && (
        <Suspense fallback={<p role="status">Abrindo o replay…</p>}>
          <Theater
            key={showing.id}
            play={showing}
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
        <h2>
          Maiores lances{" "}
          <small>
            {hall.plays.length}/{MAX_PLAYS}
          </small>
        </h2>
        {!hall.plays.length && (
          <p>
            Vazio por enquanto. ACE, clutch e 4K das suas partidas 3D entram
            aqui sozinhos, com replay.
          </p>
        )}
        <div className="grid">
          {hall.plays.map((p, i) => (
            <div className="play" key={p.id}>
              <Portrait nick={p.clip.nick} displayClubId={club} showOrgBadge />
              <div>
                <small>
                  #{i + 1} / {mapName(p.clip.mapId)} / round {p.clip.round}
                </small>
                <strong>{p.clip.label}</strong>
                <p>
                  {p.tournamentName} / {p.scoreline} contra {p.opponent.name}
                </p>
                <button onClick={() => watch(p)}>Assistir Replay 3D</button>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>
          Grafites eternizados <small>{graffiti.length}</small>
        </h2>
        {!graffiti.length && (
          <p>
            Nenhuma parede pintada. Depois de um ACE, clutch ou 4K seu, use
            “Grafitar o lance” na partida.
          </p>
        )}
        <div className="wall">
          {graffiti.map((g) => (
            <div key={g.id} style={{ borderColor: g.color }}>
              <b>{g.title}</b>
              <span>{g.playerNick}</span>
              <small>
                {FEAT[g.feat]} / {mapName(g.mapId)} / {g.majorName} / S
                {g.season}
              </small>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>
          Stickers colecionados <small>{stickers.owned.length}</small>
        </h2>
        <div className="grid">
          {STICKER_SLOTS.map((slot) => (
            <label key={slot}>
              {slot}
              <select
                value={stickers.equipped[slot] ?? ""}
                onChange={(e) => life.equip(slot, e.target.value || null)}
              >
                <option value="">Sem sticker</option>
                {stickers.owned.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nick} / {TIER[o.tier]}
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
              <span>{TIER[o.tier]}</span>
              <small>
                {o.majorLabel} / {o.source}
              </small>
            </div>
          ))}
        </div>
        <p>O sticker equipado aparece colado na arma em 1ª pessoa.</p>
      </section>
      <div className="split">
        <section>
          <h2>Camisas da carreira</h2>
          {!hall.jerseys.length && (
            <p>A primeira camisa entra na sua próxima partida.</p>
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
                <Logo id={j.clubId} clubs={world.clubs} /> {j.clubName}
              </span>
              <small>
                S{j.fromSeason}
                {j.toSeason > j.fromSeason && "–" + j.toSeason} / {j.maps} mapas
                / {j.wins} vitórias
                {j.trophies.length > 0 && " / " + j.trophies.join(", ")}
              </small>
            </div>
          ))}
        </section>
        <section>
          <h2>Capas que você rendeu</h2>
          {!hall.covers.length && <p>Seu nome ainda não foi capa.</p>}
          {hall.covers.slice(0, 6).map((c) => (
            <article key={c.id}>
              <small>
                S{c.season} semana {c.week}
              </small>
              <b>{c.headline}</b>
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
function Chapter({
  scene,
  world,
  next,
  stop,
}: {
  scene: Exclude<FragmovieChapter, { kind: "LANCE" }>;
  world: PortalWorld;
  next: () => void;
  stop: () => void;
}) {
  return (
    <div className="decision" role="dialog" aria-label={scene.title}>
      <strong>{scene.title}</strong>
      {"text" in scene && <p>{scene.text}</p>}
      {scene.kind === "CAMISAS" &&
        scene.jerseys.map((j) => (
          <p key={j.clubId + j.fromSeason}>
            <Logo id={j.clubId} clubs={world.clubs} /> {j.clubName}: {j.maps}{" "}
            mapas, {Math.round(j.winPct)}% de vitórias, rating{" "}
            {j.averageRating.toFixed(2)}
          </p>
        ))}
      {scene.kind === "CAPAS" &&
        scene.covers.map((c) => (
          <p key={c.id}>
            <b>{c.headline}</b>
          </p>
        ))}
      <div className="flex">
        <button className="action" onClick={next}>
          Continuar
        </button>
        <button onClick={stop}>Sair</button>
      </div>
    </div>
  );
}
