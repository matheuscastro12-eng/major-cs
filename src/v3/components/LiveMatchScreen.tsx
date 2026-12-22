import { getClubById } from "../data/realTeams";
import { useState, useEffect, useRef, useMemo } from "react";
import type { LiveMatchState, CoachTimeoutSpeech } from "../types";
import * as E from "../engine/liveMatch";
import * as S from "../engine/solo/soloCareer";
import * as audio from "../audio/soundEngine";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import * as I from "./CsIcons";
import { MatchViewport3D } from "./MatchViewport3D";
import Board from "./TacticsBoardModal";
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
}) {
  const [local, set] = useState(initial),
    [timeout, board] = useState(false),
    [speech, speak] = useState<CoachTimeoutSpeech>("ACALMAR"),
    [index, frame] = useState(-1);
  const m = useMemo(
    () => (online ? { ...initial, cameraMode: local.cameraMode } : local),
    [initial, local, !!online],
  );
  const clip = m.highlights[0],
    shot = clip?.frames[index],
    moment = m.solo?.pending,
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
  const previous = useRef(m),
    beep = useRef(0);
  useEffect(() => {
    const last = previous.current;
    previous.current = m;
    if (last.round !== m.round || (last === m && m.roundElapsedSec === 0))
      audio.playRoundStart();
    if (m.killFeed[0] && last.killFeed[0]?.id !== m.killFeed[0].id)
      audio.playKillDink(m.killFeed[0].headshot);
    if (m.roundLog.length > last.roundLog.length) {
      audio.playRoundEnd(E.getUserScore(m) > E.getUserScore(last));
      audio.playCrowdRoar((m.venueContext?.crowdSize ?? 0) / 15000);
    }
    if (m.c4State === "planted" && performance.now() > beep.current) {
      audio.playC4Beep(m.c4TimerSec);
      beep.current =
        performance.now() + 1000 * audio.c4BeepIntervalSec(m.c4TimerSec);
    }
  }, [m]);
  useEffect(() => {
    if (!shot) return;
    const next = clip.frames[index + 1];
    const id = setTimeout(
      () => frame(next ? index + 1 : -1),
      next ? (next.t - shot.t) * 1000 : 450,
    );
    return () => clearTimeout(id);
  }, [shot, clip, index]);
  return (
    <div className="arena">
      <MatchViewport3D
        match={
          shot
            ? {
                ...m,
                paused: true,
                replayFrame: shot,
                units: m.units.map((u, i) => ({
                  ...u,
                  side: clip.unitSides[i],
                  alive: shot.units[i][3] > 0,
                })),
              }
            : timeout || moment
              ? { ...m, paused: true }
              : m
        }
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
        <small>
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
                {c?.tag ?? tag} {side} {side === "TR" ? m.scoreTR : m.scoreCT}
              </strong>
            );
          })}
          <div>
            <small>ROUND {m.round}</small>
            <strong>
              {Math.floor(clock / 60)}:{String(clock % 60).padStart(2, "0")}
            </strong>
          </div>
        </div>
        <small>
          {tag} {E.estimateRoundWinProbability(m)}% /{" "}
          {m.activeCalloutLabel || m.stageLabel}
        </small>
        <div>
          {m.liveComms[0]
            ? m.liveComms[0].speaker + " / " + m.liveComms[0].text
            : m.mapId}
        </div>
        {m.c4State === "planted" && (
          <div className="alert">
            <I.C4Icon /> C4 PLANTADA • {m.c4Site} {Math.ceil(m.c4TimerSec)}s
          </div>
        )}
      </div>
      {(["TR", "CT"] as const).map((side) => (
        <div className={"strip " + side} key={side}>
          {m.units
            .filter((u) => u.side === side)
            .map((u) => (
              <div key={u.id} className={u.alive ? "" : "dead"}>
                <div className="row">
                  <b className={u.id === m.solo?.playerId ? "orange" : ""}>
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
                    ${u.money} {u.emotionalState} {u.kills}/{u.deaths}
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
      <footer>
        {(["tactical", "broadcast"] as const).map((t) => (
          <button
            key={t}
            className={m.cameraMode === t ? "on" : ""}
            onClick={() => patch({ cameraMode: t })}
          >
            {t === "tactical" ? "Tática" : "Broadcast"}
          </button>
        ))}
        {!online && (
          <>
            <button onClick={() => patch({ paused: !m.paused })}>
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
        {clip && (
          <button onClick={() => frame(shot ? -1 : 0)}>
            {shot ? "Sair" : "Replay"} / {clip.label}
          </button>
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
      {moment && solo && (
        <section className="result">
          <strong>
            {solo.player.nick} / {moment.title}
          </strong>
          {moment.situation}
          {moment.choices.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                const r = S.resolveSoloKeyMoment(m, solo, moment.id, a.id);
                set(r.match);
                saveSolo({ ...r.state, liveMatch: r.match });
              }}
            >
              {a.label} · {a.risk} / {a.successPct}%
              <p>
                {a.reward} / {a.penalty}
              </p>
            </button>
          ))}
        </section>
      )}
      {result && !shot && (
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
            <button onClick={() => frame(0)}>Replay / {clip.label}</button>
          )}
          <button className="action" onClick={() => finish(m)}>
            Voltar ao hub
          </button>
        </section>
      )}
    </div>
  );
}
