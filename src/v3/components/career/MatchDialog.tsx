import { useI18n } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { afterExit } from "../motion/afterExit";
import { go } from "../motion/screen";
import FmQuickMatch from "./FmQuickMatch";
import { confirmQuickMatch } from "./managerSave";
import type { ManagerSave } from "./managerSave";
import { fmHref } from "./fmRoutes";
import type { FmWeek } from "./fmWeek";

/** REST = o assistente joga tudo o que resta do evento na semana. */
export type MatchAsk = "PLAY" | "DELEGATE" | "REST";

/** Só aqui o assistente assume uma partida, ou o resto do evento. Cancelar não muda nada. */
export default function MatchDialog({
  s,
  save,
  w,
  ask,
  close,
}: {
  s: F.FmCareerState;
  save: ManagerSave;
  w: FmWeek;
  ask: MatchAsk;
  close: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    [shown] = useState(s),
    [key] = useState(w.context.fixture?.key ?? ""),
    [matchId, watch] = useState<string | null>(null);
  useEffect(() => {
    const leave = () => sheet.current?.close();
    if (!sheet.current?.open) sheet.current?.showModal();
    // O Voltar do navegador leva a outra tela: a janela não pode ficar na frente dela.
    addEventListener("hashchange", leave);
    return () => removeEventListener("hashchange", leave);
  }, []);
  const run = () => {
    if (ask === "REST") {
      const next = F.delegateRestOfWeek(shown);
      sheet.current?.close();
      if (next === shown || save.read().state !== shown) return;
      save.commit(F.syncDecisions(next));
      // A campanha inteira de uma vez: quem conta a história é a chave, por cima da semana que ela mudou.
      go(fmHref("hub"));
      // Com o campeão conhecido, o balanço já abre no lugar da Visão Geral.
      if (!F.cupWaits(next)) go(fmHref("torneio", next.matchHistory[0].competitionId ?? ""));
      return;
    }
    const id = confirmQuickMatch(save, shown, key);
    if (id) watch(id);
    else sheet.current?.close();
  };
  const m = s.matchHistory[0];
  if (matchId && m?.id === matchId && s.quickMatch?.matchId === matchId)
    return (
      <dialog
        ref={sheet}
        className="sheet fm-watch"
        aria-labelledby="fm-sim-title"
        onClose={afterExit(close)}
        // Qualquer link do resultado, e não só os do rodapé. Quem troca a tela é a raiz da página, sem avisar por "hashchange".
        onClick={(e) => { if ((e.target as Element).closest('a[href^="#"]')) sheet.current?.close(); }}
      >
        <FmQuickMatch s={s} m={m} report={s.quickMatch} close={() => sheet.current?.close()} />
      </dialog>
    );
  return (
    <dialog ref={sheet} className="sheet fm-ask" aria-labelledby="fm-ask-title" onClose={afterExit(close)}>
      <h2 id="fm-ask-title">{t(ask === "REST" ? "cup.simRest" : "fm.match.delegateTitle")}</h2>
      <p>{ask === "REST" ? t("cup.simRestBody") : t("fm.match.delegateConfirm", { tag: w.opponent?.tag ?? "" })}</p>
      {F.staffLevel(s, "ASSISTENTE_TATICO") === 0 && <p>{t("fm.match.noAssistant")}</p>}
      <div className="fm-ask-actions">
        <button autoFocus onClick={() => sheet.current?.close()}>
          {t("depth.cancelar")}
        </button>
        {/* O segundo clique de um duplo, no botão que abriu a pergunta ou neste, não simula nada. */}
        <button className="action" onClick={(e) => { if (e.detail < 2) run(); }} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}>
          {t(ask === "REST" ? "cup.simRest" : "fm.sim.start")}
        </button>
      </div>
    </dialog>
  );
}
