import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { openingsFor } from "../../engine/openings";
import { freshMoney, isPistolRound } from "../../engine/overtime";
import { MAP_THEMES } from "../../engine/render3d/mapThemes";
import type { ServerMessage } from "../../engine/ut/protocol";
import { formatNumber, useI18n } from "../../i18n";
import type { BuyType, LiveMatchState, OpeningCall } from "../../types";
import { mapName } from "../career/fmWeek";
import { ArmorIcon, DefuseKitIcon, UtilityIcon, WeaponIcon } from "../GearIcons";
import type { OnlineRoom } from "./onlineText";
import { buysForRound, canPause, openingName, openingNote } from "./onlineText";
import "./freezeScene.css";

const BUY_KEYS = ["Q", "W", "E", "R"];
/** Rifle e colete com capacete, para dizer quantos dos cinco conseguem a compra completa. */
const RIFLE_KIT = 3700;

export interface FreezeChoice { opening: OpeningCall; buy: BuyType }

const siteBadge = (call: OpeningCall): string | null => {
  if (call.endsWith("_A")) return "A";
  if (call.endsWith("_B")) return "B";
  if (call === "MEIO") return "MID";
  return null;
};

/** O começo de cada round do PvP, com o relógio rodando ou em pausa: placar broadcast, chamada de abertura, compra e pronto. */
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
  const { duel } = freeze;
  const pistol = isPistolRound(freeze.round);
  const buys = buysForRound(freeze.round, freeze.side);
  const effectiveBuy: BuyType = pistol && choice.buy === "FULL" ? "FORCE" : choice.buy;
  const book = openingsFor(freeze.mapId, freeze.side);
  const name = (call: OpeningCall) => { const n = openingName(call); return t(n.key, n.params); };
  const mine = match?.units.slice(0, 5);
  // Metade nova zera o dinheiro ($800 no pistol, $10.000 na prorrogação): o que a partida ainda mostra é do round que acabou.
  const fresh = freshMoney(freeze.round);
  const bank = fresh !== null ? fresh * 5 : mine ? mine.reduce((sum, u) => sum + u.money, 0) : null;
  const rifles = fresh !== null ? (fresh >= RIFLE_KIT ? 5 : 0) : mine?.filter((u) => u.money >= RIFLE_KIT).length;
  const pause = room?.phase === "TIMEOUT" ? room.pause : null;
  const waiting = pause?.ready.you === true;
  const line = pause ? t(pause.by === "YOU" ? "online.pausedMine" : "online.pausedTheirs")
    : sent ? t("freeze.sent") : rivalReady ? t("freeze.rivalReady")
    : duel ? t("freeze.last", { them: name(duel.opening.opponent), you: name(duel.opening.you) }) : t("freeze.ask");
  const go = pause ? onResume : onReady;
  const canGo = pause ? !waiting : !sent;
  const timerPct = Math.max(0, Math.min(100, (sec / (pause ? 30 : 15)) * 100));
  const halfLabel = pistol ? t(freeze.round === 1 ? "freeze.pistolHalf1" : "freeze.pistolHalf2") : t("freeze.buyPhase");

  const act = useRef<(key: string) => boolean>(() => false);
  useLayoutEffect(() => {
    act.current = (key) => {
      const call = book[Number(key) - 1], buy = buys[BUY_KEYS.indexOf(key)]?.buy;
      if (key === "ENTER") { if (canGo) go(); }
      else if (key === "P") { if (room && canPause(room)) onPause(); }
      else if (!sent && call) onChoice({ opening: call, buy: effectiveBuy });
      else if (!sent && buy) onChoice({ ...choice, buy });
      else return false;
      return true;
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.key === "Enter" && e.target instanceof HTMLElement && e.target.closest("button")) return;
      if (!act.current(e.key.toUpperCase())) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return createPortal(
    <div className="gotv gotv-over">
      <section
        ref={scene}
        tabIndex={-1}
        className="call freeze-console"
        role="dialog"
        aria-modal="true"
        aria-labelledby="freeze-title"
        data-kind="freeze"
        data-side={freeze.side}
        data-pistol={pistol ? "true" : undefined}
        data-sent={sent || undefined}
        data-paused={pause ? "" : undefined}
        style={{ "--map": "#" + MAP_THEMES[freeze.mapId].horizon.color.toString(16).padStart(6, "0") } as CSSProperties}
      >
        <div className="freeze-broadcast">
          <div className="call-head">
            <p className="call-where">
              <b className="freeze-map-pill">{mapName(freeze.mapId)}</b>
              <span className="freeze-side-pill" data-side={freeze.side}>{freeze.side}</span>
              <span className="freeze-score-pill">{freeze.scoreYou}–{freeze.scoreOpponent}</span>
              <span className="freeze-phase-pill" data-pistol={pistol ? "true" : undefined}>{pistol ? t("freeze.pistolBadge") : halfLabel}</span>
            </p>
            <h2 id="freeze-title">
              {pause ? t("online.pauseTitle") : t("live.round", { round: freeze.round })}
              {!pause && pistol && <small className="freeze-half-sub">{halfLabel}</small>}
            </h2>
            <p role="status">{line}</p>
          </div>

          <div className="freeze-timer-box">
            <span className="freeze-rival-pill" data-ready={rivalReady || undefined}>
              <i aria-hidden="true" />
              {t(rivalReady ? "freeze.rivalDone" : "freeze.rivalWait")}
            </span>
            <p className="call-clock" role="timer" aria-label={t(pause ? "online.pauseClock" : "freeze.left", { n: sec })} data-low={(!pause && sec <= 3) || undefined}>{sec}</p>
            <div className="freeze-timer-track" aria-hidden="true">
              <span style={{ width: timerPct + "%" }} data-low={(!pause && sec <= 3) || undefined} />
            </div>
          </div>
        </div>

        <div className="freeze-stage">
          <div className="freeze-radar-card">
            <div className="freeze-radar-viewport">
              <img className="call-table" alt="" src={"/maps/table/" + freeze.mapId + ".webp"} />
            </div>
            {mine && mine.length > 0 && (
              <ul className="freeze-roster" aria-label={t("freeze.bank", { value: "$" + formatNumber(bank ?? 0) })}>
                {mine.map((u) => {
                  const cash = fresh ?? u.money;
                  return (
                    <li key={u.id}>
                      <span className="freeze-role">{u.role}</span>
                      <strong className="freeze-pname">{u.nick}</strong>
                      <span className="freeze-pcash">{"$" + formatNumber(cash)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="call-orders">
            <div role="group" aria-label={t("freeze.opening")}>
              <h3>{t("freeze.opening")}</h3>
              <div>
                {book.map((call, i) => {
                  const site = siteBadge(call);
                  return (
                    <button
                      key={call}
                      disabled={sent}
                      aria-pressed={choice.opening === call}
                      aria-keyshortcuts={String(i + 1)}
                      data-site={site ?? undefined}
                      onClick={() => onChoice({ opening: call, buy: effectiveBuy })}
                    >
                      <kbd aria-hidden="true">{i + 1}</kbd>{name(call)}
                    </button>
                  );
                })}
              </div>
              <p>{t(openingNote(choice.opening))}</p>
            </div>
          </div>
        </div>

        <div className="freeze-dock">
          <div className="call-options" data-cols={buys.length} role="group" aria-label={t("freeze.buy")}>
            {buys.map(({ buy, guns, gear, name: label, note, cost }, i) => (
              <button
                key={buy}
                disabled={sent}
                aria-pressed={effectiveBuy === buy}
                aria-keyshortcuts={BUY_KEYS[i]}
                style={{ "--i": i } as CSSProperties}
                onClick={() => onChoice({ ...choice, buy })}
              >
                <span className="call-bar" aria-hidden="true">
                  <span className="call-plot call-guns">{guns.map((w) => <WeaponIcon key={w} weapon={w} />)}
                    {gear?.armor && <ArmorIcon armor={gear.armor} size={26} />}
                    {gear?.kit && <DefuseKitIcon size={26} />}
                    {gear?.utilities?.map((u) => <UtilityIcon key={u} type={u} size={26} />)}
                  </span>
                  {cost !== undefined && <span className="freeze-cost-pill">{"$" + formatNumber(cost)}</span>}
                </span>
                <span className="call-text">
                  <b><kbd aria-hidden="true">{BUY_KEYS[i]}</kbd>{t(label)}</b>
                  <span className="call-note">{t(note)}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="freeze-foot">
            {bank !== null && (
              <p className="call-bank">
                <strong>{t("freeze.bank", { value: "$" + formatNumber(bank) })}</strong>
                <span>{pistol ? t("freeze.pistolBankNote") : t("freeze.rifles", { n: rifles ?? 0 })}</span>
              </p>
            )}
            {room && !pause && (
              <button className="freeze-pause" aria-keyshortcuts="P" disabled={!canPause(room)} onClick={onPause}>
                <kbd aria-hidden="true">P</kbd>{t("online.pause")}<b aria-label={t("online.pausesLeft", { n: room.timeoutsLeft.you })}>{room.timeoutsLeft.you}</b>
              </button>
            )}
            <button className="freeze-go" aria-keyshortcuts="Enter" disabled={!canGo} onClick={go}>
              {t(pause ? (waiting ? "online.resumeWait" : "online.resume") : sent ? "freeze.locked" : "freeze.ready")}<kbd aria-hidden="true">↵</kbd>
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.querySelector(".rtm") ?? document.body,
  );
}