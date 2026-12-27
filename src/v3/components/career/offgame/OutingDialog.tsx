// A atividade conduzida pelo técnico: o jogo ocupa a tela, e sair a qualquer hora deixa o resto com a comissão.
import { Component, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import { outName } from "../chem/chemText";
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

export default function OutingDialog({ s, set, plan, close }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; plan: F.OutingPlan; close: () => void }) {
  const { t } = useI18n(), sheet = useRef<HTMLDialogElement>(null), over = useRef(false), [asking, ask] = useState(false), [{ Game, turn }, load] = useState(() => ({ Game: gameOf(plan.what), turn: 0 }));
  // O desafio nasce uma vez: nada que mude no save atrás troca o jogo no meio.
  const [setup] = useState(() => F.gameSetup(s, plan));
  useEffect(() => {
    const el = sheet.current!;
    if (!el.open) el.showModal();
  }, []);
  const end = (result: Parameters<typeof F.runOuting>[2]) => {
    if (over.current) return;
    over.current = true;
    set(F.runOuting(s, plan, result));
    close();
  };
  return (
    <dialog ref={sheet} className="og-dialog" aria-label={outName(plan.what)} onCancel={(e) => { e.preventDefault(); ask((x) => !x); }}>
      <header>
        <b>{outName(plan.what)}</b>
        {asking ? (
          <p role="alert"><span>{t("chem.leaveAsk")}</span><button type="button" autoFocus onClick={() => ask(false)}>{t("chem.leaveNo")}</button><button type="button" onClick={(e) => { if (e.detail < 2) end(null); }}>{t("chem.leaveYes")}</button></p>
        ) : <button type="button" onClick={(e) => { if (e.detail < 2) ask(true); }}>{t("chem.leave")}</button>}
      </header>
      <Guard key={turn} broke={<p className="og-dialog-note" role="alert">{t("chem.broken")} <button type="button" onClick={() => { forgetGame(plan.what); load({ Game: gameOf(plan.what), turn: turn + 1 }); }}>{t("chem.retry")}</button></p>}>
        <Suspense fallback={<p className="og-dialog-note" role="status">{t("chem.loading")}</p>}>{Game && <Game setup={setup} done={end} />}</Suspense>
      </Guard>
    </dialog>
  );
}
