import { formatNumber, useI18n } from "../i18n";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { CallRecord, GuideDuty, LiveMatchState } from "../types";
import { INTERMISSION_SECONDS } from "../engine/liveMatch";
import { callLines, callName } from "../engine/callStory";
import type { CallsView, GuideView } from "./callsView";
import { glue } from "./gotvView";
import * as audio from "../audio/soundEngine";

/** Quanto um aviso fica na tela, em ms: o último, e o que já tem outro esperando a vez. */
const SHOUT_MS = 2800;
const SHOUT_LEAST_MS = 1300;

/** Combinado de chamar pouco: quantas já saíram do banco neste mapa. */
export interface Pledge { nick: string; limit: number; used: number }
export function PledgeLine({ pledge }: { pledge: Pledge }) {
  const { t } = useI18n();
  return (
    <p className="gotv-pledge" data-tone={pledge.used > pledge.limit ? "bad" : pledge.used === pledge.limit ? "edge" : undefined}>
      {t(pledge.used > pledge.limit ? "live.pledgeBroken" : pledge.used === pledge.limit ? "live.pledgeLast" : "live.pledge", { ...pledge })}
    </p>
  );
}

/** Chamadas do round, sempre à mão: o que dá para pedir, o que pesa em cada uma agora e no que a última deu. */
export function CallsPanel({ view, side, pledge, onCall, children }: {
  view: CallsView;
  side: "TR" | "CT";
  pledge?: Pledge;
  onCall: (key: string) => void;
  /** A orientação de um jogador só, em cima dos botões do time. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { shut, wait, options, lines } = view;
  return (
    <section className={"gotv-orders " + side} aria-label={t("live.calls")} data-waiting={wait > 0 || undefined}>
      {children}
      <div className="gotv-orders-grid" title={shut ? t("live.callClosed") : undefined}>
        {options.map((o) => (
          <button key={o.key} aria-keyshortcuts={o.key} aria-pressed={o.on} data-tone={o.fact?.tone} disabled={!o.ready} onClick={() => onCall(o.key)}>
            <kbd aria-hidden="true">{o.key}</kbd>
            <span>
              {glue(t(o.name.key, o.name.params))}
              {o.fact && <small>{t(o.fact.key, o.fact.params)}</small>}
            </span>
            {o.guns !== null && <b>${formatNumber(o.guns)}</b>}
          </button>
        ))}
      </div>
      {(lines.length > 0 || wait > 0) && (
        <ol className="gotv-track">
          {lines.slice(wait > 0 ? -3 : -1).map((line) => (
            <li key={line.id} data-tone={line.tone}>{t(line.key, line.params)}</li>
          ))}
          {wait > 0 && <li className="gotv-track-wait">{t("live.callAgain", { sec: wait })}</li>}
        </ol>
      )}
      {pledge && <PledgeLine pledge={pledge} />}
    </section>
  );
}

const DUTY = { AVANCA: "guide.push", SEGURA: "guide.hold", APOIA: "guide.support" } as const;
const OVER = { KILL: "guide.kill", DEAD: "guide.dead", KEPT: "guide.kept" } as const;

/** Orientar um jogador só: quem, o que ele faz, e como ele responde. */
export function GuidePanel({ view, onPick, onGuide }: { view: GuideView; onPick: (id: string) => void; onGuide: (id: string, duty: GuideDuty) => void }) {
  const { t } = useI18n(), { now, options } = view;
  const line = now
    ? now.over ? t(OVER[now.over], { nick: view.nick }) : now.wait ? t("guide.wait", { nick: view.nick, sec: now.wait }) : t("guide.doing", { nick: view.nick, duty: t(DUTY[now.duty]) })
    : options.some((o) => o.blocker === "BOMB") ? t("guide.bomb", { nick: view.nick }) : t("guide.react", { nick: view.nick, sec: formatNumber(view.react) });
  return (
    <div className="gotv-guide" role="group" aria-label={t("guide.title", { nick: view.nick })}>
      <div className="gotv-guide-who" role="group" aria-label={t("guide.who")}>
        {view.mates.map((x) => <button key={x.id} aria-label={x.nick} title={x.nick} aria-pressed={x.id === view.id} onClick={() => onPick(x.id)}>{x.n}</button>)}
      </div>
      <div className="gotv-guide-do">
        {options.map((o) => (
          <button key={o.duty} aria-pressed={o.on} disabled={!o.ready} data-drilled={view.drilled.includes(o.duty) || undefined} title={view.drilled.includes(o.duty) ? t("guide.drilled") : undefined} onClick={() => onGuide(view.id, o.duty)}>
            {t(DUTY[o.duty])}
            <small data-tone={o.fit > 0 ? "good" : o.fit < 0 ? "bad" : undefined}>{o.fit > 0 ? "+" : o.fit < 0 ? "−" : ""}{Math.abs(o.fit)}%</small>
          </button>
        ))}
      </div>
      <p role="status" data-tone={now?.over === "KILL" ? "good" : now?.over === "DEAD" ? "bad" : undefined}>{line}</p>
    </div>
  );
}

/** A chamada e cada virada dela, grandes, no meio da tela: quem chamou vê sair e vê no que deu. */
export function CallShout({ m, call }: { m: LiveMatchState; call: CallRecord | undefined }) {
  const { t } = useI18n();
  const steps = call ? [...(call.rehearsed ? [{ id: `${call.id}:own`, tone: undefined, key: "live.callRehearsed" as const, params: undefined }] : []), { id: call.id, tone: undefined, ...callName(call) }, ...callLines(m, call).filter((l) => l.tone !== "wait")] : [],
    // Os que já passaram. Cada um tem a sua vez, mesmo que o seguinte chegue junto; no PvP a verdade chega no fim do round.
    [seen, pass] = useState<string[]>([]),
    waiting = steps.filter((s) => !seen.includes(s.id)),
    [step] = waiting,
    last = waiting.length === 1;
  useEffect(() => {
    if (!step) return;
    // O rádio já tocou no clique, e o fim do round tem o som dele.
    if (step.tone && !step.id.endsWith(":end")) audio.playCallTurn(step.tone);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- o passo só muda junto com o id
  }, [step?.id]);
  useEffect(() => {
    if (!step || !call) return;
    const next = () => pass((ids) => [...ids.slice(-20), step.id]);
    const timer = window.setTimeout(next, last ? SHOUT_MS : SHOUT_LEAST_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idem
  }, [step?.id, last]);
  if (!call || !step) return null;
  const name = callName(call);
  return (
    <p key={step.id} className={"gotv-shout " + call.side} data-tone={step.tone} role="status">
      {step.tone && <small>{t(name.key, name.params)}</small>}
      <strong>{t(step.key, step.params)}</strong>
    </p>
  );
}

/** Um botão, sempre no mesmo lugar, para ir ao próximo round. No intervalo ele mostra quanto falta para ir sozinho. */
export function NextRound({ m, busy, onNext }: { m: LiveMatchState; busy: boolean; onNext: () => void }) {
  const { t } = useI18n();
  const ended = m.roundPhase === "ended";
  return (
    <button className="gotv-next" data-ended={ended || undefined} aria-keyshortcuts="N" disabled={busy} onClick={onNext}>
      <kbd aria-hidden="true">N</kbd>
      <span>{t("live.nextRound")}</span>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path fill="currentColor" d="M3 2.500 10.500 8 3 13.500zM11 2.500h2.200v11H11z" />
      </svg>
      {ended && <i aria-hidden="true" style={{ transform: `scaleX(${1 - Math.max(0, m.intermissionSec) / INTERMISSION_SECONDS})` }} />}
    </button>
  );
}

/** Do lado do próximo round: o resto da partida de uma vez. */
export function SimulateRest({ busy, onGo }: { busy: boolean; onGo: () => void }) {
  const { t } = useI18n();
  return (
    <button className="gotv-next gotv-rest" title={t("live.simularNota")} disabled={busy} onClick={onGo}>
      <span>{t("live.simularResto")}</span>
      <svg viewBox="0 0 18 16" width="16" height="14" aria-hidden="true">
        <path fill="currentColor" d="M1.500 2.500 8 8l-6.500 5.500zM8 2.500 14.500 8 8 13.500zM15 2.500h2v11h-2z" />
      </svg>
    </button>
  );
}
