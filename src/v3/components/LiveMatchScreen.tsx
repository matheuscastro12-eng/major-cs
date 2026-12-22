import { getClubById } from "../data/realTeams";
import { useState, useEffect, useRef, useMemo } from "react";
import type {
  LiveMatchState,
  CoachTimeoutSpeech,
  HighlightClip,
} from "../types";
import * as E from "../engine/liveMatch";
import * as S from "../engine/solo/soloCareer";
import * as audio from "../audio/soundEngine";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import * as I from "./CsIcons";
import { MatchViewport3D } from "./MatchViewport3D";
import MatchMinigameModal from "./MatchMinigameModal";
import { mapDisplayName } from "../engine/simulation";
import { sprayHighlight, canSpray } from "../engine/immersion/graffiti";
import type { CareerGraffiti } from "../engine/immersion/graffiti";
import {
  getArenaAccentColor,
  getArenaChat,
} from "../engine/immersion/pickemArena";
import type { MatchPickem } from "../engine/immersion/pickemArena";
import { getEquippedSticker } from "../engine/immersion/stickers";
import type { StickerInventory } from "../engine/immersion/stickers";
import * as M from "../engine/minigames/matchMinigames";
import * as B from "../engine/render3d/broadcast";
import type { ViewportHandle } from "../engine/render3d/matchScene";
import type { WeaponSticker } from "../engine/render3d/stickers";
import Board from "./TacticsBoardModal";
/** Como a partida se liga à carreira: tinta, adesivo e aposta do público. */
export interface LiveLife {
  grafites: CareerGraffiti[];
  stickers: StickerInventory;
  pickem: MatchPickem | null;
  context: { season: number; week: number; majorName: string };
  spray: (g: CareerGraffiti) => void;
}
/** Um clipe esquecido ligado encheria a memória. */
const MAX_CLIP_MS = 60_000;
function clutchReward(r: M.MinigameResult): string {
  if (r.kind === "DEFUSE_NINJA")
    return r.success ? "C4 desarmada." : "O kit escapou. A bomba continua.";
  if (r.kind === "POP_FLASH") {
    const pct = Math.round((r.quality - 0.5) * 24);
    return `${pct >= 0 ? "+" : "−"}${Math.abs(pct)}% de força neste round.`;
  }
  if (r.kills) return r.kills > 1 ? `${r.kills} abates.` : "1 abate.";
  return r.quality < 0.35
    ? "O adversário atirou primeiro."
    : "Ninguém caiu. O duelo continua.";
}
export default function Live({
  initial,
  online,
  checkpoint,
  home,
  tag,
  solo,
  saveSolo,
  manager,
  finish,
  life,
  weaponSticker,
  muted,
  onToggleMute,
}: {
  initial: LiveMatchState;
  online?: {
    client: import("../engine/ut/onlineClient").UtOnlineClient;
    timeout: boolean;
  };
  checkpoint: (m: LiveMatchState) => void;
  home: string;
  tag: string;
  solo: S.SoloCareerState | null;
  saveSolo: (s: S.SoloCareerState) => void;
  manager: boolean;
  finish: (m: LiveMatchState) => void;
  /** null no Ultimate Team: não há mural nem apostas. */
  life: LiveLife | null;
  /** Sem sticker equipado, a arma leva o autógrafo de quem está na câmera. */
  weaponSticker?: WeaponSticker | null;
  muted: boolean;
  onToggleMute: () => void;
}) {
  const [local, set] = useState(initial),
    [timeout, board] = useState(false),
    [speech, speak] = useState<CoachTimeoutSpeech>("ACALMAR"),
    [view, look] = useState<B.CameraView>("GOTV_FPS"),
    [replay, play] = useState<HighlightClip | null>(null),
    [recording, record] = useState(false),
    [notice, tell] = useState(""),
    [cue, air] = useState<audio.CasterCue | null>(null),
    [voice, setVoice] = useState(audio.isCasterVoiceEnabled),
    [volume, setLevel] = useState(audio.getVolume),
    [shots, count] = useState({ pov: "", fired: 0 }),
    [choice, choose] = useState<string | null>(null),
    [chatOn, showChat] = useState(true);
  const m = online ? initial : local;
  const [pov, watch] = useState(() => B.defaultPov(m));
  const viewport = useRef<ViewportHandle>(null),
    beforeReplay = useRef({ view, pov }),
    caster = useRef(new audio.CasterQueue());
  const clip = m.highlights[0],
    star = m.units.find((u) => u.id === pov) ?? m.units[0],
    clubColor = (own: boolean) =>
      (own ? getClubById(home)?.primaryColor : m.opponent.primaryColor) ??
      "#ff6a1a",
    ownTeam = m.units.indexOf(star) < 5,
    // Na solo o adesivo é do seu jogador; no técnico, do time inteiro.
    own = m.solo ? star.id === m.solo.playerId : ownTeam,
    sticker = useMemo(
      () =>
        (own && life
          ? getEquippedSticker(life.stickers, star.weapon)
          : weaponSticker) ??
        B.defaultSticker(
          star,
          clubColor(ownTeam),
          m.venueContext?.arenaLabel ?? "Road to Major",
        ),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a partida muda 15x por segundo; o sticker só muda com o jogador, a arma e o inventário
      [weaponSticker, life?.stickers, star.id, star.weapon],
    ),
    comeback = B.underdogComeback(m),
    heartbeat = replay ? 0 : B.clutchIntensity(m, pov),
    crowd = m.venueContext?.crowdSize ?? 0,
    comm = m.liveComms.find((c) => c.speaker !== "CASTER"),
    moment = m.solo?.pending,
    offer = online || replay || timeout ? null : M.clutchOffer(m),
    clutcher = offer && m.units.find((u) => u.id === offer.unitId),
    accent =
      getArenaAccentColor(
        m,
        { user: clubColor(true), opponent: clubColor(false) },
        life?.pickem,
      ) ??
      (comeback && clubColor(comeback === "USER")),
    chat =
      chatOn && !online ? getArenaChat(m, life?.pickem).lines.slice(0, 3) : [],
    mine = (id: string) =>
      m.solo
        ? id === m.solo.playerId
        : m.units.findIndex((u) => u.id === id) < 5,
    // Só o lance mais recente que ainda não virou tinta.
    paint = life && m.highlights.find((h) => mine(h.playerId) && canSpray(h)),
    paintJob =
      life && paint
        ? sprayHighlight(m, paint, { ...life.context, color: clubColor(true) })
        : null,
    painted = !!paintJob && !!life?.grafites.some((g) => g.id === paintJob.id),
    fired = shots.pov === star.id ? shots.fired : 0,
    clock = Math.ceil(m.roundClockSec),
    result = m.finished ? E.computeHltvPostMatchSummary(m) : null;
  const patch = (data: Partial<LiveMatchState>) =>
    set((x) => ({ ...x, ...data }));
  const latest = useRef({ checkpoint, m });
  useEffect(() => {
    latest.current = { checkpoint, m };
  }, [checkpoint, m]);
  useEffect(() => {
    const save = () => latest.current.checkpoint(latest.current.m);
    const timer = setInterval(save, 5000);
    return () => {
      clearInterval(timer);
      save();
    };
  }, []);
  const { venueId, arenaLabel, city } = m.venueContext ?? {};
  useEffect(() => {
    audio.startArenaAmbience(
      audio.resolveArenaTheme({ venueId, arenaLabel, city }),
      crowd,
    );
    return audio.stopBroadcastAudio;
  }, [venueId, arenaLabel, city, crowd]);
  const previous = useRef(m),
    beep = useRef(0),
    scene = useRef({ view, pov });
  useEffect(() => {
    scene.current = { view, pov };
  }, [view, pov]);
  useEffect(() => {
    const last = previous.current;
    previous.current = m;
    if (last.round !== m.round || (last === m && m.roundElapsedSec === 0))
      audio.playRoundStart();
    const kills = m.roundKills ?? [],
      kill = kills[kills.length - 1];
    if (m.killFeed[0] && last.killFeed[0]?.id !== m.killFeed[0].id) {
      // Em 1ª pessoa o estalo é só de quem está na câmera, como na GOTV.
      if (
        scene.current.view !== "GOTV_FPS" ||
        kill?.killerId === scene.current.pov
      )
        audio.playKillDink(m.killFeed[0].headshot);
      const streak = kills.filter((k) => k.killerId === kill?.killerId).length;
      audio.reactArena(streak >= 5 ? "ACE" : "KILL", crowd);
    }
    if (m.c4State !== last.c4State) {
      if (m.c4State === "planted") audio.reactArena("PLANT", crowd);
      if (m.c4State === "defused") audio.reactArena("DEFUSE", crowd);
      if (m.c4State === "exploded") audio.reactArena("EXPLOSION", crowd);
    }
    if (m.roundLog.length > last.roundLog.length) {
      audio.playRoundEnd(E.getUserScore(m) > E.getUserScore(last));
      const best = m.highlights[0];
      audio.reactArena(
        B.underdogComeback(m)
          ? "UNDERDOG"
          : best?.kind === "CLUTCH" && best.id !== last.highlights[0]?.id
            ? "CLUTCH"
            : "ROUND",
        crowd,
      );
    }
    audio.setArenaTension(B.clutchIntensity(m, m.clutch?.unitId ?? null));
    if (m.c4State === "planted" && performance.now() > beep.current) {
      audio.playC4Beep(m.c4TimerSec);
      beep.current =
        performance.now() + 1000 * audio.c4BeepIntervalSec(m.c4TimerSec);
    }
    B.casterCuesBetween(last, m, Date.now()).forEach((c) =>
      caster.current.push(c),
    );
  }, [m, crowd]);
  useEffect(() => {
    const id = setInterval(() => {
      const next = caster.current.tick(Date.now());
      if (next.started && next.cue) audio.playCasterCue(next.cue);
      air(next.cue);
    }, 200);
    return () => clearInterval(id);
  }, []);
  const still = m.paused || timeout || !!online?.timeout || !!moment || !!offer,
    pulse = still ? 0 : Math.round(heartbeat * 10) / 10;
  useEffect(() => {
    if (!pulse) return;
    audio.playHeartbeat(pulse);
    const id = setInterval(
      () => audio.playHeartbeat(pulse),
      1000 * audio.heartbeatIntervalSec(pulse),
    );
    return () => clearInterval(id);
  }, [pulse]);
  // Na carreira solo, cada round volta para os olhos do seu jogador.
  const [seenRound, seeRound] = useState(m.round);
  if (seenRound !== m.round) {
    seeRound(m.round);
    if (m.solo && !replay) watch(m.solo.playerId);
  }
  function startReplay(next: HighlightClip | null) {
    if (!next) return;
    if (!replay) beforeReplay.current = { view, pov };
    look("GOTV_FPS");
    watch(next.playerId);
    play(next);
  }
  function endReplay() {
    if (!replay) return;
    look(beforeReplay.current.view);
    watch(beforeReplay.current.pov);
    play(null);
  }
  /** Resolve o momento-chave da carreira solo, com ou sem a nota do mini-game. */
  function decide(choiceId: string, performance?: M.MinigameResult) {
    if (!moment || !solo) return;
    const r = S.resolveSoloKeyMoment(m, solo, moment.id, choiceId, performance);
    choose(null);
    set(r.match);
    saveSolo({ ...r.state, liveMatch: r.match });
    if (r.result) tell(r.result.callout);
  }
  async function stopClip() {
    record(false);
    try {
      await viewport.current?.stopClip();
      tell("Clipe salvo nos downloads.");
    } catch {
      tell("A gravação falhou. Tente de novo.");
    }
  }
  async function startClip() {
    try {
      const kind = await viewport.current?.startClip();
      record(kind === "video");
      tell(
        kind === "video"
          ? ""
          : kind === "photo"
            ? "Este navegador não grava vídeo. Foto salva nos downloads."
            : "A cena 3D ainda não abriu.",
      );
    } catch {
      tell("Este navegador não conseguiu gravar.");
    }
  }
  useEffect(() => {
    if (!recording) return;
    const id = setTimeout(() => void stopClip(), MAX_CLIP_MS);
    return () => clearTimeout(id);
  }, [recording]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => tell(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);
  return (
    <div className="arena">
      <MatchViewport3D
        ref={viewport}
        view={view}
        povPlayerId={pov}
        onPovChange={watch}
        grafites={life?.grafites}
        onShots={(n) => count({ pov, fired: n })}
        weaponSticker={sticker}
        arenaAccentColor={accent}
        heartbeatIntensity={heartbeat}
        replay={replay}
        onReplayEnd={endReplay}
        match={timeout || moment || offer ? { ...m, paused: true } : m}
        onAdvance={
          online
            ? undefined
            : (dt, meta) =>
                set((x) =>
                  solo
                    ? S.tickSoloMatch(x, solo.player, dt, meta)
                    : E.tickLiveMatch(x, dt, meta),
                )
        }
      />
      <div className="score">
        <small className="venueInfo">
          {m.venueContext?.arenaLabel ?? "Online"} /{" "}
          {m.venueContext?.crowdSize ?? 0} · Pressão{" "}
          {m.venueContext?.pressure ?? "BAIXA"}
        </small>
        <div className="row">
          {(["TR", "CT"] as const).map((side) => {
            const c = m.userSide === side ? null : m.opponent;
            return (
              <strong key={side} className={side}>
                {c && getClubById(c.id)?.logoUrl ? (
                  <Logo id={c.id} />
                ) : c ? (
                  <I.ClubCrest club={c} size={40} />
                ) : (
                  home && <Logo id={home} />
                )}
                <span>
                  {c?.tag ?? tag} <small>{side}</small>
                </span>
                <b>{side === "TR" ? m.scoreTR : m.scoreCT}</b>
              </strong>
            );
          })}
          <div className="roundClock">
            <small>ROUND {m.round}</small>
            <strong>
              {Math.floor(clock / 60)}:{String(clock % 60).padStart(2, "0")}
            </strong>
          </div>
        </div>
        <small className="winChance">
          {tag} {E.estimateRoundWinProbability(m)}% /{" "}
          {m.activeCalloutLabel || m.stageLabel}
        </small>
        <div className="callout">
          {comm ? comm.speaker + " / " + comm.text : mapDisplayName(m.mapId)}
        </div>
        {m.c4State === "planted" && (
          <div className="alert">
            <I.C4Icon /> C4 PLANTADA • {m.c4Site} {Math.ceil(m.c4TimerSec)}s
          </div>
        )}
      </div>
      <div className="camera">
        <div className="row views" role="group" aria-label="Câmera">
          <small>GOTV</small>
          {B.CAMERA_VIEWS.map((v) => (
            <button
              key={v.id}
              className={view === v.id ? "on" : ""}
              aria-pressed={view === v.id}
              onClick={() => look(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="row quick" role="group" aria-label="Troca rápida">
          {m.units.map((u, i) =>
            i < 5 === ownTeam ? (
              <button
                key={u.id}
                className={u.id === pov ? "on" : ""}
                aria-pressed={u.id === pov}
                disabled={!u.alive && !replay && u.id !== pov}
                onClick={() => {
                  watch(u.id);
                  look("GOTV_FPS");
                }}
              >
                {(i + 1) % 10}
                <span>{u.nick}</span>
              </button>
            ) : null,
          )}
        </div>
        <div className="row povSwitch">
          <button
            aria-label="Jogador anterior"
            onClick={() => watch(B.stepPov(m.units, pov, -1) ?? pov)}
          >
            ‹
          </button>
          <select
            aria-label="Jogador na câmera (teclas 1 a 0)"
            value={pov}
            onChange={(e) => {
              watch(e.target.value);
              e.target.blur();
            }}
          >
            {m.units.map((u, i) => (
              <option
                key={u.id}
                value={u.id}
                disabled={!u.alive && !replay && u.id !== pov}
              >
                {(i + 1) % 10} {u.nick} ({u.side})
              </option>
            ))}
          </select>
          <button
            aria-label="Próximo jogador"
            onClick={() => watch(B.stepPov(m.units, pov, 1) ?? pov)}
          >
            ›
          </button>
        </div>
        <div className="row production">
          <button
            className={recording ? "rec" : ""}
            aria-label={recording ? "Parar e salvar" : "Gravar clipe"}
            aria-pressed={recording}
            onClick={() => void (recording ? stopClip() : startClip())}
          >
            <span className="fullLabel">
              {recording ? "■ Parar e salvar" : "● Gravar clipe"}
            </span>
            <span className="briefLabel" aria-hidden="true">
              {recording ? "■ Salvar" : "● REC"}
            </span>
          </button>
          <details className="sound">
            <summary aria-label="Som e chat">
              Som<span className="fullLabel"> e chat</span>
            </summary>
            <div className="audioPanel">
              <button aria-pressed={!muted} onClick={onToggleMute}>
                {muted ? "Ligar som" : "Silenciar"}
              </button>
              <label>
                Volume {Math.round(volume * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={volume}
                  disabled={muted}
                  onChange={(e) => {
                    audio.setVolume(Number(e.target.value));
                    setLevel(audio.getVolume());
                  }}
                />
              </label>
              {!online && (
                <button aria-pressed={chatOn} onClick={() => showChat(!chatOn)}>
                  Chat {chatOn ? "ligado" : "desligado"}
                </button>
              )}
              {audio.isCasterVoiceAvailable() && (
                <button
                  className={voice ? "on" : ""}
                  aria-pressed={voice}
                  onClick={() => setVoice(audio.setCasterVoiceEnabled(!voice))}
                >
                  Voz do caster
                </button>
              )}
            </div>
          </details>
        </div>
      </div>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {(replay || cue) && (
        <p className="caster" data-hype={replay ? undefined : cue?.hype}>
          <b>{replay ? "Replay" : "Caster"}</b>{" "}
          {replay ? `${replay.label}, round ${replay.round}` : cue?.text}
        </p>
      )}
      {recording && (
        <span className="recording" role="status">
          REC
        </span>
      )}
      {view === "GOTV_FPS" && !m.finished && !replay && (
        <div className={"hud " + star.side} aria-label={"HUD de " + star.nick}>
          <div>
            <small>{star.nick}</small>
            <b className={star.hp <= 25 ? "bad" : ""}>{star.hp}</b>
            <span>HP</span>
          </div>
          <div>
            <small>Colete</small>
            <b>{star.armor === "none" ? 0 : 100}</b>
            <I.ArmorIcon armor={star.armor} />
          </div>
          <div className="gear">
            {star.utilities.map((type, i) => (
              <I.UtilityIcon key={i} type={type} />
            ))}
            {star.hasKit && <I.DefuseKitIcon />}
            {star.hasC4 && <I.C4Icon />}
          </div>
          <div>
            <small>
              <I.WeaponIcon weapon={star.weapon} /> {star.weapon}
            </small>
            <b>{B.bulletsLeft(star.weapon, fired)}</b>
            <span>/ {B.MAGAZINE[star.weapon]}</span>
          </div>
          <small className="stuck">
            Sticker {sticker.nick} / {sticker.tier.toLowerCase()}
          </small>
        </div>
      )}
      {chat.length > 0 && !replay && !m.finished && (
        <div className="chatter" aria-hidden>
          {chat.map((l) => (
            <p key={l.id}>
              <b>{l.user}</b> {l.text}
            </p>
          ))}
        </div>
      )}
      {(["TR", "CT"] as const).map((side) => (
        <div className={"strip " + side} key={side}>
          {m.units
            .filter((u) => u.side === side)
            .map((u) => (
              <div key={u.id} className={u.alive ? "" : "dead"}>
                <div className="row">
                  <b className={u.id === m.solo?.playerId ? "orange" : ""}>
                    {u.id === pov && "▸ "}
                    {u.nick}
                  </b>
                  <I.WeaponIcon weapon={u.weapon} />
                  <b>{u.hp} HP</b>
                </div>
                <div
                  style={{
                    background: "currentColor",
                    height: 3,
                    width: u.hp + "%",
                  }}
                />
                <div className="row">
                  <span>
                    <I.ArmorIcon armor={u.armor} />
                    {u.hasKit && <I.DefuseKitIcon />}
                    {u.hasC4 && <I.C4Icon />}{" "}
                    {u.utilities.map((type, i) => (
                      <I.UtilityIcon key={i} type={type} />
                    ))}
                  </span>
                  <small>
                    ${u.money} {u.emotionalState.replace("_", " ")} {u.kills}/
                    {u.deaths}
                  </small>
                </div>
              </div>
            ))}
        </div>
      ))}
      <div className="kills">
        {m.killFeed.slice(0, 5).map((k) => (
          <div key={k.id}>
            <b className={k.killerSide}>{k.killer}</b>{" "}
            <I.WeaponIcon weapon={k.weapon} />
            {k.headshot && <I.HeadshotIcon />}
            {k.wallbang && <I.WallbangIcon />}
            {k.throughSmoke && <I.SmokeKillIcon />}{" "}
            <b className={k.victimSide}>{k.victim}</b>
          </div>
        ))}
      </div>
      <footer aria-label="Comandos de partida">
        {!online && (
          <>
            <button
              className="pause"
              onClick={() => patch({ paused: !m.paused })}
            >
              {m.paused ? "▶ Retomar" : "Ⅱ Pausar"}
            </button>
            {([1, 2, 4] as const).map((speed) => (
              <button
                key={speed}
                className={speed === m.speed ? "on" : ""}
                onClick={() => patch({ speed })}
              >
                {speed}x
              </button>
            ))}
          </>
        )}
        <button
          className="timeout"
          onClick={() =>
            online ? online.client.requestTimeout() : board(true)
          }
        >
          Timeout / IGL
        </button>
        {(["ROTACIONAR", "FAKE", "SEGURAR_BOMB", "SAVE"] as const).map((k) => (
          <button
            key={k}
            onClick={() =>
              online
                ? online.client.quickCall(k)
                : set(E.applyLiveQuickCall(m, m.userSide, k))
            }
          >
            {k.replace("_", " ")}
          </button>
        ))}
        {paintJob && life && !replay && (
          <button
            className={painted ? "" : "on"}
            disabled={painted}
            onClick={() => {
              life.spray(paintJob);
              tell(
                `${paintJob.title} de ${paintJob.playerNick} pintado em ${mapDisplayName(m.mapId)}.`,
              );
            }}
          >
            {painted ? "Lance grafitado" : "Grafitar o " + paintJob.title}
          </button>
        )}
        {replay ? (
          <button className="on" onClick={endReplay}>
            Sair do replay
          </button>
        ) : (
          <>
            {(m.replayBuffer?.length ?? 0) > 1 && (
              <button
                className="replay"
                onClick={() => startReplay(B.buildRoundClip(m))}
              >
                Replay do round
              </button>
            )}
            {clip && (
              <button onClick={() => startReplay(clip)}>
                Replay / {clip.label}
              </button>
            )}
          </>
        )}
      </footer>
      {(timeout || online?.timeout) && (
        <Board
          m={m}
          close={() => (online ? online.client.resumeTimeout() : board(false))}
          apply={(next) => {
            if (online) online.client.resumeTimeout(next.activePlanId);
            else {
              set(manager ? E.applyCoachSpeech(next, speech) : next);
              board(false);
            }
          }}
        >
          {manager && (
            <label>
              Discurso{" "}
              <select
                value={speech}
                onChange={(e) => speak(e.target.value as CoachTimeoutSpeech)}
              >
                {["ACALMAR", "COBRAR", "MOTIVAR", "AJUSTE_FRIO"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          )}
        </Board>
      )}
      {offer && clutcher && (
        <MatchMinigameModal
          key={m.round}
          title={`${clutcher.nick} sozinho contra ${m.clutch?.against ?? 1}`}
          make={(pointer) => M.createClutchChallenge(m, offer, pointer)}
          skipLabel="Deixar com o time"
          onSkip={() => set(M.closeClutchOffer(m))}
          bonus={(r) => clutchReward(r)}
          onDone={(r) =>
            set(M.closeClutchOffer(M.applyMinigameResult(m, offer.unitId, r)))
          }
        />
      )}
      {moment && solo && choice && (
        <MatchMinigameModal
          key={moment.id + choice}
          title={moment.title}
          make={(pointer) =>
            S.createMomentMinigame(m, solo.player, moment, choice, pointer)
          }
          skipLabel="Decidir sem mini-game"
          onSkip={() => decide(choice)}
          bonus={(r) => {
            const swing = Math.round((r.quality - 0.5) * S.GESTURE_SWING_PCT);
            return `${swing >= 0 ? "+" : "−"}${Math.abs(swing)} pontos na chance da jogada.`;
          }}
          onDone={(r) => decide(choice, r)}
        />
      )}
      {moment && solo && !choice && (
        <section className="result">
          <strong>
            {solo.player.nick} / {moment.title}
          </strong>
          {moment.situation}
          {moment.choices.map((a) => (
            <button
              key={a.id}
              onClick={() =>
                S.minigameForChoice(m, moment, a.id)
                  ? choose(a.id)
                  : decide(a.id)
              }
            >
              {a.label} · {a.risk} / {a.successPct}%
              {S.minigameForChoice(m, moment, a.id) && (
                <small>Abre mini-game</small>
              )}
              <p>
                {a.reward} / {a.penalty}
              </p>
            </button>
          ))}
        </section>
      )}
      {result && !replay && (
        <section className="result">
          <strong>
            {result.scoreUser} × {result.scoreOpponent}
          </strong>
          <Portrait
            nick={result.mvp.nick}
            displayClubId={result.mvp.team === "USER" ? home : m.opponent.id}
          />{" "}
          MVP / {result.mvp.nick}
          <table>
            <thead>
              <tr>
                {["HLTV", "K/D", "ADR", "KAST", "Impact", "2.1"].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.players.map((l) => (
                <tr key={l.id}>
                  <td>{l.nick}</td>
                  <td>
                    {l.kills}/{l.deaths}
                  </td>
                  <td>{l.adr}</td>
                  <td>{l.kast}%</td>
                  <td>{l.impact}</td>
                  <td>{l.rating}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {clip && (
            <button onClick={() => startReplay(clip)}>
              Replay / {clip.label}
            </button>
          )}
          <button className="action" onClick={() => finish(m)}>
            Voltar ao hub
          </button>
        </section>
      )}
    </div>
  );
}
