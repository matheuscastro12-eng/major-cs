// O leilão anda sozinho, e é a única coisa que muda o clube sem a pessoa tocar em nada. Por isso espera a conta: com um save mais
// novo lá, mudar o daqui antes da resposta faria a pessoa escolher entre dois saves sem ter jogado.
import { useEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../../engine/ut/utEngine";
import { useAnswer } from "../account/cloud";

export function useAuctions(tab: string, set: Dispatch<SetStateAction<U.UtState | null>>) {
  const answer = useAnswer("ut");
  useEffect(() => {
    if (answer === "asking") return;
    if (tab === "mercado") {
      // Aqui a pessoa está olhando o relógio: ele anda mesmo sem rede, e para com a aba escondida.
      const sync = () => {
        if (!document.hidden) set((v) => (v ? U.resolveExpiredAuctions(v).state : v));
      };
      sync();
      const timer = setInterval(sync, 1000);
      return () => clearInterval(timer);
    }
    if (tab !== "hub" || answer !== "clear") return;
    // A Casa só quer saber do que fechou para a pessoa. Sem nada disso, a visita não muda uma letra do save.
    set((v) => {
      if (!v) return v;
      const { state, events } = U.resolveExpiredAuctions(v);
      return events.length ? state : v;
    });
  }, [tab, set, answer]);
}
