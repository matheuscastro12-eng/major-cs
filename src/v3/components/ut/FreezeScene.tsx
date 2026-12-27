import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { findPlan, MAP_TACTICAL_PLANS } from "../../data/maps";
import { TEAM_STYLES } from "../../engine/coach";
import { MAP_THEMES } from "../../engine/render3d/mapThemes";
import type { ServerMessage } from "../../engine/ut/protocol";
import { formatNumber, td, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { BuyType, LiveMatchState, TeamStyle, WeaponId } from "../../types";
import { mapName } from "../career/fmWeek";
import { STYLE_LABEL, STYLE_NOTE } from "../coachText";
import { WeaponIcon } from "../GearIcons";
import { signed } from "./adapters";
import "./freezeScene.css";

const BUYS: [Exclude<BuyType, never>, WeaponId[], TranslationKey, TranslationKey][] = [
  ["FULL", ["AK-47", "AWP"], tk("freeze.full"), tk("freeze.fullNote")],
  ["FORCE", ["Galil", "MP9"], tk("coach.buyForce"), tk("freeze.forceNote")],
  ["ECO", ["Glock-18"], tk("coach.buyEco"), tk("freeze.ecoNote")],
];

/** Os dez segundos antes de cada round do PvP: estilo e plano em cima, e a compra embaixo, que confirma tudo. */
export default function FreezeScene({ freeze, sec, match, style, plan, sent, onStyle, onPlan, onBuy }: {
  freeze: Extract<ServerMessage, { type: "FREEZE_START" }>;
  sec: number;
  match?: LiveMatchState;
  style: TeamStyle;
  plan: string;
  /** Compra já enviada neste round. */
  sent: BuyType | null;
  onStyle: (style: TeamStyle) => void;
  onPlan: (plan: string) => void;
  onBuy: (buy: BuyType) => void;
}) {
  const { t } = useI18n();
  const scene = useRef<HTMLElement>(null);
  useEffect(() => scene.current?.focus({ preventScroll: true }), []);
  const { duel, rivalStyle } = freeze,
    rivalPlan = duel && findPlan(freeze.mapId, duel.plan.opponent);
  // O que valeu no round passado, já contando os dois planos e as duas formas de jogar.
  const pp = duel ? duel.plan.pp + duel.style.pp : 0,
    last = duel ? t(pp === 0 ? "freeze.duel.even" : Math.abs(pp) === 1 ? "freeze.duel.one" : "freeze.duel.other", { style: t(STYLE_LABEL[duel.style.opponent]), plan: rivalPlan ? td(rivalPlan.name) : t("ut.automatico"), pp: signed(pp) })
    : rivalStyle ? t("coach.rivalLast", { style: t(STYLE_LABEL[rivalStyle]) }) : t("freeze.ask");
  const bank = match ? match.units.slice(0, 5).reduce((sum, u) => sum + u.money, 0) : null;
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
        data-sent={sent ? "" : undefined}
        style={{ "--map": `#${MAP_THEMES[freeze.mapId].horizon.color.toString(16).padStart(6, "0")}` } as CSSProperties}
      >
        <img className="call-table" alt="" src={`/maps/table/${freeze.mapId}.webp`} />
        <div className="call-head">
          <p className="call-where"><b>{mapName(freeze.mapId)}</b><span>{freeze.side}</span><span>{freeze.scoreYou}–{freeze.scoreOpponent}</span></p>
          <h2 id="freeze-title">{t("live.round", { round: freeze.round })}</h2>
          <p role="status">{sent ? t("freeze.sent") : last}</p>
        </div>
        <p className="call-clock" role="timer" aria-label={t("freeze.left", { n: sec })} data-low={sec <= 3 || undefined}>{sec}</p>
        <div className="call-orders">
          {freeze.rivalStyle !== undefined && (
            <div role="group" aria-label={t("coach.style")}>
              <h3>{t("coach.style")}</h3>
              <div>{TEAM_STYLES.map((s) => <button key={s} disabled={!!sent} aria-pressed={style === s} onClick={() => onStyle(s)}>{t(STYLE_LABEL[s])}</button>)}</div>
              <p>{t(STYLE_NOTE[style])}</p>
            </div>
          )}
          <div role="group" aria-label={t("freeze.plan")}>
            <h3>{t("freeze.plan")}</h3>
            <div>
              <button disabled={!!sent} aria-pressed={!plan} onClick={() => onPlan("")}>{t("ut.automatico")}</button>
              {MAP_TACTICAL_PLANS[freeze.mapId].map((a) => <button key={a.id} disabled={!!sent} aria-pressed={plan === a.id} onClick={() => onPlan(a.id)}>{td(a.name)}<small>{signed(a.winProbBonus)}</small></button>)}
            </div>
          </div>
        </div>
        <div className="call-options">
          {BUYS.map(([buy, guns, label, note], i) => (
            <button key={buy} disabled={!!sent} data-chosen={sent === buy || undefined} style={{ "--i": i } as CSSProperties} onClick={() => onBuy(buy)}>
              <span className="call-bar" aria-hidden="true"><span className="call-plot call-guns">{guns.map((w) => <WeaponIcon key={w} weapon={w} />)}</span></span>
              <span className="call-text"><b>{t(label)}</b><span className="call-note">{t(note)}</span></span>
            </button>
          ))}
        </div>
        {bank !== null && <p className="call-bank">{t("freeze.bank", { value: `$${formatNumber(bank)}` })}</p>}
      </section>
    </div>,
    document.querySelector(".rtm") ?? document.body,
  );
}
