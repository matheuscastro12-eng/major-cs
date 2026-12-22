import type { Props } from "../RoadToMajorV3";
import type { LiveMatchState, MapId } from "../types";
import { MAP_IDS } from "../data/maps";
import * as E from "../engine/simulation";
import * as I from "./CsIcons";
import { MatchViewport3D } from "./MatchViewport3D";
import Board from "./TacticsBoardModal";
export default function LiveMatchScreen({
  s,
  set,
  timeout,
}: Props & { timeout: boolean }) {
  const m = s.liveMatch!,
    clock = Math.ceil(m.roundClockSec);
  const patch = (data: Partial<LiveMatchState>) =>
    set((x) => ({ ...x, liveMatch: { ...x.liveMatch!, ...data } }));
  const result = m.finished ? E.finishMatchAndApplyRewards(s, m) : null;
  return (
    <div className="arena">
      <MatchViewport3D
        match={timeout ? { ...m, paused: true } : m}
        onAdvance={(dt, meta) =>
          set((x) =>
            !x.liveMatch || timeout || x.liveMatch.mapId !== m.mapId
              ? x
              : { ...x, liveMatch: E.tickLiveMatch(x.liveMatch, dt, meta) },
          )
        }
      />
      <div className="score">
        <div className="row">
          {(["TR", "CT"] as const).map((side) => {
            const c = m.userSide === side ? s.userClub : m.opponent;
            return (
              <strong key={side} className={side}>
                <I.ClubCrest club={c} size={48} />
                {c.tag} {side} {side === "TR" ? m.scoreTR : m.scoreCT}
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
          {s.userClub.tag} {E.estimateRoundWinProbability(m)}% /{" "}
          {m.activeCalloutLabel || m.stageLabel}
        </small>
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
                  <b>{u.nick}</b>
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
                    ${u.money} {u.kills}/{u.deaths}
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
        <select
          aria-label="Mapa (reinicia a partida)"
          title="Alterar mapa reinicia a partida"
          disabled={m.finished}
          value={m.mapId}
          onChange={(e) => {
            const id = e.target.value as MapId;
            set({
              ...s,
              selectedMapId: id,
              liveMatch: E.createLiveMatch(s, id, { startRound: 1 }),
            });
          }}
        >
          {MAP_IDS.map((id) => (
            <option key={id} value={id}>
              {E.mapDisplayName(id)}
            </option>
          ))}
        </select>
        {(["tactical", "broadcast"] as const).map((t) => (
          <button
            key={t}
            className={m.cameraMode === t ? "on" : ""}
            onClick={() => patch({ cameraMode: t })}
          >
            {t === "tactical" ? "Tática" : "Broadcast"}
          </button>
        ))}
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
        <button
          className="cta"
          onClick={() => (location.hash = "partida?timeout=1")}
        >
          Timeout tático • Prancheta IGL
        </button>
      </footer>
      {result ? (
        <section className="result">
          <strong>
            {m.winner === "USER" ? "Vitória" : "Derrota"} {E.getUserScore(m)} ×{" "}
            {E.getOpponentScore(m)}
          </strong>
          <p>
            Premiação ${result.history[0].prizeK}k / Δ VRS{" "}
            {result.userClub.vrsPoints - s.userClub.vrsPoints}
          </p>
          <button
            className="cta"
            onClick={() => {
              set(result);
              location.hash = "hub";
            }}
          >
            Aplicar recompensas e voltar ao Hub
          </button>
        </section>
      ) : (
        timeout && <Board m={m} apply={patch} />
      )}
    </div>
  );
}
