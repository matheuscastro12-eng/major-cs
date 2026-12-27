// A atividade conduzida pelo técnico: o jogo ocupa a tela, e sair a qualquer hora deixa o resto com a comissão.
import { Component, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { pauseAudio } from "../../../audio/soundEngine";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import { outName } from "../chem/chemText";
import { hold } from "./kitText";
import { forgetGame, gameOf } from "./registry";
import "./dialog.css";

/** Jogo que não baixou, ou que quebrou, não derruba a carreira. */
class Guard extends Component<{ broke: ReactNode; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    return this.state.broken ? this.props.broke : this.props.children;
  }
}

/** Voltando da pergunta, a pista e o palco ficam parados este instante na tela: ninguém retoma um volante no susto. */
const BREATH: Partial<Record<F.OutingId, number>> = { kart: 900, karaoke: 900 };

export default function OutingDialog({ s, set, plan, close }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; plan: F.OutingPlan; close: () => void }) {
  const { t } = useI18n(), sheet = useRef<HTMLDialogElement>(null), over = useRef(false), table = useRef<HTMLDivElement>(null), last = useRef<HTMLElement | null>(null), [asking, ask] = useState(false), [{ Game, turn }, load] = useState(() => ({ Game: gameOf(plan.what), turn: 0 }));
  // O desafio nasce uma vez: nada que mude no save atrás troca o jogo no meio.
  const [setup] = useState(() => F.gameSetup(s, plan));
  useEffect(() => {
    const el = sheet.current!;
    if (!el.open) el.showModal();
  }, []);
  // A noite entra no save uma vez só: quando o resultado aparece, ou quando a pessoa deixa com a comissão.
  const settle = (result: Parameters<typeof F.runOuting>[2]) => {
    if (over.current) return;
    over.current = true;
    set(F.runOuting(s, plan, result));
  };
  const leave = () => (over.current ? close() : ask((x) => !x));
  // Com a pergunta na tela o jogo para de verdade, e some: parar não dá tempo de decorar nem de pensar.
  useLayoutEffect(() => {
    if (asking) {
      hold(true);
      pauseAudio(true);
      return;
    }
    const go = () => { hold(false); pauseAudio(false); };
    const id = setTimeout(go, last.current ? BREATH[plan.what] ?? 0 : 0);
    // O teclado volta para onde estava dentro do jogo.
    const back = last.current?.isConnected ? last.current : table.current?.querySelector<HTMLElement>("[tabindex]");
    if (last.current) back?.focus({ preventScroll: true });
    return () => clearTimeout(id);
  }, [asking, plan]);
  useEffect(() => () => { hold(false); pauseAudio(false); }, []);
  // Trocou de aba no meio: o jogo espera.
  useEffect(() => {
    const away = () => { if (document.hidden && !over.current && !table.current?.querySelector('[data-phase="ask"]')) ask(true); };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, []);
  return (
    <dialog ref={sheet} className="og-dialog" aria-label={outName(plan.what)} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); if (!e.repeat) leave(); } }}
      onCancel={(e) => { e.preventDefault(); leave(); }}
      // O navegador pode fechar à força no segundo "voltar" seguido. Sem isto a noite ficaria aberta sem ninguém ver.
      onClose={() => { if (over.current) return close(); sheet.current?.showModal(); ask(true); }}>
      <header>
        <b>{outName(plan.what)}</b>
        {!asking && <button type="button" onClick={(e) => { if (e.detail < 2) leave(); }}>{t("chem.leave")}</button>}
      </header>
      {asking && (
        <div className="og-dialog-note" role="alert">
          <p><b>{t("chem.paused")}</b> {t("chem.leaveAsk")}</p>
          <p><button type="button" autoFocus onClick={() => ask(false)}>{t("chem.leaveNo")}</button> <button type="button" onClick={(e) => { if (e.detail < 2) { settle(null); close(); } }}>{t("chem.leaveYes")}</button></p>
        </div>
      )}
      <div className="og-dialog-game" ref={table} data-held={asking || undefined} onFocus={(e) => { last.current = e.target; }}>
      <Guard key={turn} broke={<p className="og-dialog-note" role="alert">{t("chem.broken")} <button type="button" onClick={() => { forgetGame(plan.what); load({ Game: gameOf(plan.what), turn: turn + 1 }); }}>{t("chem.retry")}</button></p>}>
        <Suspense fallback={<p className="og-dialog-note" role="status">{t("chem.loading")}</p>}>{Game && <Game setup={setup} ended={settle} done={close} />}</Suspense>
      </Guard>
      </div>
    </dialog>
  );
}
