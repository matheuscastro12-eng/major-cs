import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { openingsFor } from "../../engine/openings";
import { MAP_THEMES } from "../../engine/render3d/mapThemes";
import type { ServerMessage } from "../../engine/ut/protocol";
import { formatNumber, useI18n } from "../../i18n";
import type { BuyType, LiveMatchState, OpeningCall } from "../../types";
import { mapName } from "../career/fmWeek";
import { WeaponIcon } from "../GearIcons";
import type { OnlineRoom } from "./onlineText";
import { canPause, ONLINE_BUYS, openingName, openingNote } from "./onlineText";
import "./freezeScene.css";

const BUY_KEYS = ["Q", "W", "E", "R"];
/** Rifle e colete com capacete, para dizer quantos dos cinco conseguem a compra completa. */
const RIFLE_KIT = 3700;

export interface FreezeChoice { opening: OpeningCall; buy: BuyType }

/** O começo de cada round do PvP, com o relógio rodando ou em pausa: a chamada de abertura, a compra e o pronto. */
export default function FreezeScene({ freeze, sec, match, room, choice, sent, rivalReady, onChoice, onReady, onPause, onResume }: {
  freeze: Extract<ServerMessage, { type: "FREEZE_START" }>;
  sec: number;
  match?: LiveMatchState;
  room: OnlineRoom | null;
  choice: FreezeChoice;
  /** A decisão deste round já está trancada no servidor. */
  sent: boolean;
  rivalReady: boolean;
  onChoice: (next: FreezeChoice) => void;
  onReady: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const { t } = useI18n();
  const scene = useRef<HTMLElement>(null);
  useEffect(() => scene.current?.focus({ preventScroll: true }), []);
  const { duel } = freeze,
    book = openingsFor(freeze.mapId, freeze.side),
    name = (call: OpeningCall) => { const n = openingName(call); return t(n.key, n.params); };
  const mine = match?.units.slice(0, 5),
    bank = mine ? mine.reduce((sum, u) => sum + u.money, 0) : null,
    rifles = mine?.filter((u) => u.money >= RIFLE_KIT).length;
  const pause = room?.phase === "TIMEOUT" ? room.pause : null,
    waiting = pause?.ready.you === true;
  const line = pause ? t(pause.by === "YOU" ? "online.pausedMine" : "online.pausedTheirs")
    : sent ? t("freeze.sent") : rivalReady ? t("freeze.rivalReady")
    : duel ? t("freeze.last", { them: name(duel.opening.opponent), you: name(duel.opening.you) }) : t("freeze.ask");
  const go = pause ? onResume : onReady, canGo = pause ? !waiting : !sent;
  const act = useRef<(key: string) => boolean>(() => false);
  useLayoutEffect(() => {
    act.current = (key) => {
      const call = book[Number(key) - 1], buy = ONLINE_BUYS[BUY_KEYS.indexOf(key)]?.buy;
      if (key === "ENTER") { if (canGo) go(); }
      else if (key === "P") { if (room && canPause(room)) onPause(); }
      else if (!sent && call) onChoice({ ...choice, opening: call });
      else if (!sent && buy) onChoice({ ...choice, buy });
      else return false;
      return true;
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
      // Enter num botão focado já é o clique dele.
      if (e.key === "Enter" && e.target instanceof HTMLElement && e.target.closest("button")) return;
      if (!act.current(e.key.toUpperCase())) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  // Por cima da partida e também antes de ela carregar: o relógio do servidor não espera o 3D.
  return createPortal(
    <div className="gotv gotv-over">
      <section
        ref={scene}
        tabIndex={-1}
        className="call"
        role="dialog"
        aria-modal="true"
        aria-labelledby="freeze-title"
        data-kind="freeze"
        data-side={freeze.side}
        data-sent={sent || undefined}
        data-paused={pause ? "" : undefined}
        style={{ "--map": `#${MAP_THEMES[freeze.mapId].horizon.color.toString(16).padStart(6, "0")}` } as CSSProperties}
      >
        <img className="call-table" alt="" src={`/maps/table/${freeze.mapId}.webp`} />
        <div className="call-head">
          <p className="call-where"><b>{mapName(freeze.mapId)}</b><span>{freeze.side}</span><span>{freeze.scoreYou}–{freeze.scoreOpponent}</span></p>
          <h2 id="freeze-title">{pause ? t("online.pauseTitle") : t("live.round", { round: freeze.round })}</h2>
          <p role="status">{line}</p>
        </div>
        <p className="call-clock" role="timer" aria-label={t(pause ? "online.pauseClock" : "freeze.left", { n: sec })} data-low={(!pause && sec <= 3) || undefined}>{sec}</p>
        <div className="call-orders">
          <div role="group" aria-label={t("freeze.opening")}>
            <h3>{t("freeze.opening")}</h3>
            <div>
              {book.map((call, i) => (
                <button key={call} disabled={sent} aria-pressed={choice.opening === call} aria-keyshortcuts={String(i + 1)} onClick={() => onChoice({ ...choice, opening: call })}>
                  <kbd aria-hidden="true">{i + 1}</kbd>{name(call)}
                </button>
              ))}
            </div>
            <p>{t(openingNote(choice.opening))}</p>
          </div>
        </div>
        <div className="call-options" role="group" aria-label={t("freeze.buy")}>
          {ONLINE_BUYS.map(({ buy, guns, name: label, note }, i) => (
            <button key={buy} disabled={sent} aria-pressed={choice.buy === buy} aria-keyshortcuts={BUY_KEYS[i]} style={{ "--i": i } as CSSProperties} onClick={() => onChoice({ ...choice, buy })}>
              <span className="call-bar" aria-hidden="true"><span className="call-plot call-guns">{guns.map((w) => <WeaponIcon key={w} weapon={w} />)}</span></span>
              <span className="call-text"><b><kbd aria-hidden="true">{BUY_KEYS[i]}</kbd>{t(label)}</b><span className="call-note">{t(note)}</span></span>
            </button>
          ))}
        </div>
        <div className="freeze-foot">
          {bank !== null && <p className="call-bank">{t("freeze.bank", { value: `$${formatNumber(bank)}` })}<span>{t("freeze.rifles", { n: rifles ?? 0 })}</span></p>}
          {room && !pause && (
            <button className="freeze-pause" aria-keyshortcuts="P" disabled={!canPause(room)} onClick={onPause}>
              <kbd aria-hidden="true">P</kbd>{t("online.pause")}<b aria-label={t("online.pausesLeft", { n: room.timeoutsLeft.you })}>{room.timeoutsLeft.you}</b>
            </button>
          )}
          <button className="freeze-go" aria-keyshortcuts="Enter" disabled={!canGo} onClick={go}>
            {t(pause ? (waiting ? "online.resumeWait" : "online.resume") : sent ? "freeze.locked" : "freeze.ready")}<kbd aria-hidden="true">↵</kbd>
          </button>
        </div>
      </section>
    </div>,
    document.querySelector(".rtm") ?? document.body,
  );
}
