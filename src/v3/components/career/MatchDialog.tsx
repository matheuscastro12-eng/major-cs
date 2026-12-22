import { useI18n } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import FmQuickMatch from "./FmQuickMatch";
import { confirmQuickMatch } from "./managerSave";
import type { ManagerSave } from "./managerSave";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";

export type MatchAsk = "PLAY" | "DELEGATE";

/** Só aqui uma partida começa: ao vivo ou pelas mãos do assistente. Cancelar não muda nada. */
export default function MatchDialog({
  s,
  set,
  save,
  w,
  ask,
  close,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  save: ManagerSave;
  w: FmWeek;
  ask: MatchAsk;
  close: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    // Com o veto pela metade, a primeira pergunta é o mapa.
    [mapAgreed, agree] = useState(!w.vetoPending),
    [shown] = useState(s),
    cancel = useRef<HTMLButtonElement>(null),
    [key] = useState(w.context.fixture?.key ?? ""),
    [matchId, watch] = useState<string | null>(null),
    map = mapName(w.mapId);
  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
    cancel.current?.focus();
  }, [mapAgreed]);
  const play = () => {
      const next = F.playCurrentFixture(s, key);
      sheet.current?.close();
      if (!next.liveMatch) return;
      set(next);
      location.hash = "carreira/partida";
    },
    delegate = () => {
      const id = confirmQuickMatch(save, shown, key);
      if (id) watch(id);
      else sheet.current?.close();
    };
  const m = s.matchHistory[0];
  if (matchId && m?.id === matchId && s.quickMatch?.matchId === matchId)
    return (
      <dialog ref={sheet} className="sheet fm-watch" aria-labelledby="fm-sim-title" onClose={close}>
        <FmQuickMatch s={s} m={m} report={s.quickMatch} close={() => sheet.current?.close()} />
      </dialog>
    );
  return (
    <dialog ref={sheet} className="sheet fm-ask" aria-labelledby="fm-ask-title" onClose={close}>
      <h2 id="fm-ask-title">{t(mapAgreed ? "fm.match.delegateTitle" : "fm.match.vetoTitle")}</h2>
      <p>
        {mapAgreed
          ? t("fm.match.delegateConfirm", { tag: w.opponent?.tag ?? "" })
          : t("fm.match.vetoBody", { map })}
      </p>
      <div className="fm-ask-actions">
        <button ref={cancel} autoFocus key={String(mapAgreed)} onClick={() => sheet.current?.close()}>
          {t("depth.cancelar")}
        </button>
        {mapAgreed ? (
          <button className="action" onClick={delegate}>
            {t("fm.sim.start")}
          </button>
        ) : (
          <>
            <a
              className="fm-outline"
              href={`#carreira/tatica/${w.mapId}/veto`}
              onClick={() => sheet.current?.close()}
            >
              {t("fm.match.finishVeto")}
            </a>
            <button className="action" onClick={() => (ask === "PLAY" ? play() : agree(true))}>
              {t("fm.match.useMap", { map })}
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
