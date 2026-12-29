import { formatNumber, useI18n } from "../i18n";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { CallRecord, GuideDuty, LiveMatchState } from "../types";
import { INTERMISSION_SECONDS } from "../engine/liveMatch";
import { callLines, callName } from "../engine/callStory";
import { momentLine, resultOf } from "../engine/roundDecision";
import { CALL_BOOK } from "../engine/callBook";
import type { BookCall } from "../types";
import type { CallKeys } from "./callKeys";
import { GUIDE_KEYS } from "./callKeys";
import type { CallsView, GuideView } from "./callsView";
import * as I from "./CsIcons";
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
export function CallsPanel({ view, side, keys, pledge, onCall, onBook, onKeys, onClose, children }: {
  view: CallsView;
  side: "TR" | "CT";
  pledge?: Pledge;
  keys: CallKeys;
  /** A chamada de um botão, ou uma do livro pela escolha. */
  onCall: (key: string) => void;
  onBook: (open: boolean) => void;
  onKeys: () => void;
  /** Fecha a gaveta de chamadas no celular. */
  onClose?: () => void;
  /** A orientação de um jogador só, em cima dos botões do time. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { shut, wait, options, lines, more, book, direct } = view;
  if (book)
    return (
      <section className={"gotv-orders gotv-book " + side} aria-label={t("calls.book")}>
        <div className="gotv-book-head">
          <h3>{t(side === "TR" ? "calls.bookTR" : "calls.bookCT")}</h3>
          <button aria-label={t("calls.close")} aria-keyshortcuts="Escape" onClick={() => onBook(false)}><kbd>Esc</kbd></button>
        </div>
        <Book rows={book} keys={keys[side]} onCall={onCall} />
        {wait > 0 && <p className="gotv-book-wait">{t("live.callAgain", { sec: wait })}</p>}
        <button className="gotv-book-keys" onClick={onKeys}>{t("calls.keys")}</button>
      </section>
    );
  return (
    <section className={"gotv-orders " + side} aria-label={t("live.calls")} data-waiting={wait > 0 || undefined} data-direct={direct.length > 0 || undefined}>
      {onClose && (
        <div className="gotv-orders-head">
          <span>{t("live.callsShort")}</span>
          <button type="button" className="gotv-orders-close" aria-label={t("live.callsClose")} onClick={onClose}><I.Icon name="Fechar" size={14} /></button>
        </div>
      )}
      {children}
      <div className="gotv-orders-grid" title={shut ? t("live.callClosed") : undefined}>
        {options.map((o) => (
          <button key={o.key} aria-keyshortcuts={keys.MAIN[o.key]} aria-pressed={o.on} data-tone={o.fact?.tone} disabled={!o.ready} onClick={() => onCall(o.key)}>
            <kbd aria-hidden="true">{keys.MAIN[o.key]}</kbd>
            <span>
              {glue(t(o.name.key, o.name.params))}
              {o.fact && <small>{t(o.fact.key, o.fact.params)}</small>}
            </span>
            {o.guns !== null && <b>${formatNumber(o.guns)}</b>}
          </button>
        ))}
        {direct.map((o) => (
          <button key={o.id} aria-keyshortcuts={o.key} aria-pressed={o.on} disabled={!o.ready} onClick={() => onCall(o.id)}>
            <kbd aria-hidden="true">{o.key}</kbd>
            <span>{glue(t(o.name.key, o.name.params))}</span>
          </button>
        ))}
        {more > 0 && (
          <button className="gotv-more" aria-keyshortcuts={keys.MAIN.BOOK} onClick={() => onBook(true)}>
            <kbd aria-hidden="true">{keys.MAIN.BOOK}</kbd>
            <span>{t("calls.more")}</span>
            <b>{more}</b>
          </button>
        )}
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

/** O livro aberto: uma linha por chamada, com a letra dela. A que pede bomb tem um botão para cada um. */
function Book({ rows, keys, onCall }: { rows: NonNullable<CallsView["book"]>; keys: Record<string, string>; onCall: (id: string) => void }) {
  const { t } = useI18n();
  const calls = [...new Set(rows.map((r) => r.call))];
  /** O motivo da linha: o do bomb em que ela vale a pena, depois o do que custa caro. */
  const why = (call: BookCall) => {
    const own = rows.filter((r) => r.call === call && r.fact), best = own.find((r) => r.fact!.tone === "good") ?? own[0];
    if (!best) return null;
    const text = t(best.fact!.key, best.fact!.params), alone = !best.site || own.length === rows.filter((r) => r.call === call).length && own.every((r) => r.fact!.key === best.fact!.key);
    return { tone: best.fact!.tone, text: alone ? text : `${best.site}: ${text}` };
  };
  return (
    <ul className="gotv-book-list">
      {calls.map((call) => {
        const own = rows.filter((r) => r.call === call), note = why(call);
        const label = <span>{glue(t(`calls.name.${call}`))}{note && <small data-tone={note.tone}>{note.text}</small>}</span>;
        if (!CALL_BOOK[call].sites) {
          const [r] = own;
          return (
            <li key={call}>
              <button aria-keyshortcuts={keys[r.id]} data-tone={r.fact?.tone} disabled={!r.ready} onClick={() => onCall(r.id)}><kbd aria-hidden="true">{keys[r.id]}</kbd>{label}</button>
            </li>
          );
        }
        return (
          <li key={call} className="gotv-book-pair">
            {label}
            {own.map((r) => (
              <button key={r.id} aria-label={[t(`calls.at.${call as "EXECUTAR"}`, { site: r.site }), r.fact && t(r.fact.key, r.fact.params)].filter(Boolean).join(". ")} aria-keyshortcuts={keys[r.id]} data-tone={r.fact?.tone} disabled={!r.ready} onClick={() => onCall(r.id)}>
                <kbd aria-hidden="true">{keys[r.id]}</kbd>{r.site}
              </button>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

const DUTY = { AVANCA: "guide.push", SEGURA: "guide.hold", APOIA: "guide.support" } as const;
const OVER = { KILL: "guide.kill", DEAD: "guide.dead", KEPT: "guide.kept" } as const;

/** Orientar um jogador só: quem, o que ele faz, e como ele responde. */
export function GuidePanel({ view, keys, onPick, onGuide }: { view: GuideView; keys: CallKeys["MAIN"]; onPick: (id: string) => void; onGuide: (id: string, duty: GuideDuty) => void }) {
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
          <button key={o.duty} aria-pressed={o.on} disabled={!o.ready} data-drilled={view.drilled.includes(o.duty) || undefined} title={view.drilled.includes(o.duty) ? t("guide.drilled") : undefined} aria-keyshortcuts={keys[GUIDE_KEYS[o.duty]]} onClick={() => onGuide(view.id, o.duty)}>
            {t(DUTY[o.duty])}

            <small data-tone={o.fit > 0 ? "good" : o.fit < 0 ? "bad" : undefined}><kbd aria-hidden="true">{keys[GUIDE_KEYS[o.duty]]}</kbd> {o.fit > 0 ? "+" : o.fit < 0 ? "−" : ""}{Math.abs(o.fit)}%</small>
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
  // A troca que veio depois já sai na última linha de quem respondeu à pergunta.
  const asked = call && m.asks?.some((a) => a.callId === call.id);
  const steps = call ? [...(call.rehearsed ? [{ id: `${call.id}:own`, tone: undefined, key: "live.callRehearsed" as const, params: undefined }] : []), { id: call.id, tone: undefined, ...callName(call) }, ...callLines(m, call).filter((l) => l.tone !== "wait" && !(asked && l.id.endsWith(":why")))] : [],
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
  // A que respondeu a uma pergunta do round fecha dizendo como estava e o que veio depois.
  const ask = m.asks?.find((a) => a.callId === call.id), result = step.id.endsWith(":end") && ask ? resultOf(m, ask) : null, after = result && momentLine(result);
  return (
    <p key={step.id} className={"gotv-shout " + call.side} data-tone={step.tone} role="status">
      {step.tone && <small>{t(name.key, name.params)}</small>}
      <strong>{t(step.key, step.params)}</strong>
      {after && <small>{t(after.key, after.params)}</small>}
    </p>
  );
}

/** Um botão, sempre no mesmo lugar, para ir ao próximo round. No intervalo ele mostra quanto falta para ir sozinho. */
export function NextRound({ m, busy, onNext }: { m: LiveMatchState; busy: boolean; onNext: () => void }) {
  const { t } = useI18n();
  const ended = m.roundPhase === "ended";
  return (
    <button className="gotv-next" data-ended={ended || undefined} aria-label={t("live.nextRound")} aria-keyshortcuts="N" disabled={busy} onClick={onNext}>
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
    <button className="gotv-next gotv-rest" aria-label={t("live.simularResto")} title={t("live.simularNota")} disabled={busy} onClick={onGo}>
      <span>{t("live.simularResto")}</span>
      <svg viewBox="0 0 18 16" width="16" height="14" aria-hidden="true">
        <path fill="currentColor" d="M1.500 2.500 8 8l-6.500 5.500zM8 2.500 14.500 8 8 13.500zM15 2.500h2v11h-2z" />
      </svg>
    </button>
  );
}
