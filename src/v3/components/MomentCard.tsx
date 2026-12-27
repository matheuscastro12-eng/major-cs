import { useEffect, useEffectEvent } from "react";
import { useI18n } from "../i18n";
import type { TranslationKey } from "../i18n/types";
import type { LiveAsk, LiveMatchState, MomentKind } from "../types";
import * as audio from "../audio/soundEngine";
import { callTarget } from "../engine/liveMatch";
import { callName } from "../engine/callStory";
import { MOMENT_SECONDS, momentLine, momentResults, optionReady, readOption } from "../engine/roundDecision";
import { glue } from "./gotvView";

const TITLE: Record<MomentKind, TranslationKey> = {
  AHEAD: "moment.kind.ahead", BEHIND: "moment.kind.behind", SEEN: "moment.kind.seen",
};

/** A pergunta do round, com a partida em câmera lenta. Teclas 1, 2 e 3; sem resposta, o IGL decide. */
export function MomentCard({ m, ask, onPick }: { m: LiveMatchState; ask: LiveAsk; onPick: (index: number | null) => void }) {
  const { t } = useI18n(),
    side = m.userSide;
  useEffect(() => audio.playRadio(), []);
  // Antes das outras teclas da partida: aqui o número é a resposta, e não a câmera.
  const press = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || (e.target instanceof HTMLElement && e.target.closest("input,select,textarea"))) return;
    const index = Number(e.key) - 1;
    if (e.key !== "Escape" && !ask.options[index]) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) onPick(e.key === "Escape" ? null : index);
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => press(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const site = ask.options.find((o) => o.site)?.site;
  return (
    <section className={"gotv-ask " + side} aria-label={t("moment.ask")}>
      <h3 role="status">{t(TITLE[ask.kind], { us: ask.us, them: ask.them, site })}</h3>
      <div className="gotv-ask-options">
        {ask.options.map((o, i) => {
          const { fact, drill, sec, doubt } = readOption(m, o),
            name = callName({ side, call: o.call, planted: false, ...callTarget(m, side, o.call, o.site) });
          return (
            <button key={o.call + (o.site ?? "")} data-tone={fact?.tone} disabled={!optionReady(m, o)} aria-keyshortcuts={String(i + 1)} onClick={() => onPick(i)}>
              <kbd aria-hidden="true">{i + 1}</kbd>
              <strong>{glue(t(name.key, name.params))}</strong>
              {fact && <span>{t(fact.key, fact.params)}</span>}
              {drill !== null && <small>{t("moment.drill", { drill, sec })}</small>}
              {doubt.length > 0 && <small data-tone="bad">{t("moment.doubt", { who: doubt.join(", ") })}</small>}
            </button>
          );
        })}
      </div>
      <button className="gotv-ask-leave" aria-keyshortcuts="Escape" onClick={() => onPick(null)}>
        <kbd aria-hidden="true">Esc</kbd>
        {t("moment.leave")}
      </button>
      <i aria-hidden="true" style={{ transform: `scaleX(${Math.max(0, ask.until - m.roundElapsedSec) / MOMENT_SECONDS})` }} />
    </section>
  );
}

/** As decisões do mapa, no fim. */
export function MomentRecord({ m }: { m: LiveMatchState }) {
  const { t } = useI18n(),
    rows = momentResults(m);
  if (!rows.length) return null;
  return (
    <div className="gotv-styles gotv-asked">
      <h3>{t("moment.record", { won: rows.filter((r) => r.won).length, total: rows.length })}</h3>
      <ul>
        {rows.map((r) => {
          const call = m.calls!.find((c) => c.id === r.ask.callId)!, name = callName(call), line = momentLine(r);
          return (
            <li key={r.ask.round} data-won={r.won || undefined}>
              <small>{t("live.round", { round: r.ask.round })}</small>
              <b>{t(name.key, name.params)}</b>
              <span>{t(r.won ? "live.callWon" : "live.callLost")}. {t(line.key, line.params)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
